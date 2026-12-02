#!/usr/bin/env bash
# Drop-in proof for the static build: mount build/ as /web inside the pinned
# Jellyfin and Ferrofin images, then assert the app shell, every built asset and
# the server plugin-configuration endpoint answer over HTTP.
#
# Docker lives on the QA host (the Mac has none), so every container-side
# command runs over SSH. The build stays local.
#
# Usage:
#   qa/dropin/run.sh
#   DROPIN_HOST=thomo@10.50.20.12 qa/dropin/run.sh
#   DROPIN_SKIP_BUILD=1 qa/dropin/run.sh   # reuse build/ (negative test)
#
# Exit codes: 0 = both images pass, non-zero = a check failed or infrastructure
# was unavailable. Cleanup always runs (container, directory, residue check).
set -euo pipefail

HERE="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd -- "$HERE/../.." && pwd)"
BUILD="$ROOT/build"

HOST="${DROPIN_HOST:-thomo@10.50.20.12}"
SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=10)

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
RUN_ID="dropin-${STAMP}-$$"
REMOTE_DIR="${DROPIN_REMOTE_DIR:-/tmp/sveltefin-${RUN_ID}}"
LABEL_KEY="sveltefin.dropin"
LABEL="${LABEL_KEY}=${RUN_ID}"

JELLYFIN_IMAGE="jellyfin/jellyfin:12.4.20261026-211555@sha256:fea863d0cd9ec445985d9c75fc6ed64e38a1d2766cf0c250a33d553f4fc1b771"
FERROFIN_VERSION="v1.5.3"
FERROFIN_IMAGE="ghcr.io/mangoleaf/ferrofin:${FERROFIN_VERSION}@sha256:aa5d208621c8fffefd131753334dd17528d4a4240adc4a34e62c478876766135"
CONFIG_PAGE="AudioDb"

log() { printf '%s\n' "$*"; }
fail() { printf 'FAIL: %s\n' "$*" >&2; exit 1; }

ssh_run() { ssh "${SSH_OPTS[@]}" "$HOST" "$@"; }

cleanup() {
	local status=$?
	set +e
	# Remove whatever the run created, then prove nothing is left behind.
	ssh_run "docker rm -f \$(docker ps -aq --filter label='${LABEL}') >/dev/null 2>&1; rm -rf '${REMOTE_DIR}'" >/dev/null 2>&1
	local residue
	residue="$(ssh_run "docker ps -aq --filter label='${LABEL}'; docker volume ls -q --filter label='${LABEL}'; docker network ls -q --filter label='${LABEL}'; test -e '${REMOTE_DIR}' && echo directory-left" 2>/dev/null)"
	if [ -n "$residue" ]; then
		printf 'WARN: résidu après nettoyage:\n%s\n' "$residue" >&2
		[ "$status" -eq 0 ] && status=1
	else
		log "Nettoyage: 0 conteneur, 0 volume, 0 réseau, 0 répertoire (${RUN_ID})"
	fi
	exit "$status"
}
trap cleanup EXIT INT TERM

# ---------------------------------------------------------------- preflight --

log "== Hôte Docker: ${HOST}"
ssh_run 'docker --version' >/dev/null || fail "SSH ou Docker indisponible sur ${HOST}"

if [ "${DROPIN_SKIP_BUILD:-0}" = "1" ]; then
	log "== Build: réutilisé (DROPIN_SKIP_BUILD=1)"
else
	log "== Build: npm run build"
	(cd "$ROOT" && npm run build)
fi

[ -f "$BUILD/index.html" ] || fail "build/index.html absent (lance npm run build)"

index_count="$(find "$BUILD" -type f -name index.html | wc -l | tr -d ' ')"
[ "$index_count" = "1" ] || fail "build/ doit contenir un seul index.html (trouvé ${index_count})"

absolute_hits="$(grep -rInE '(href|src)="/[^/]|import\("/' "$BUILD" || true)"
if [ -n "$absolute_hits" ]; then
	printf '%s\n' "$absolute_hits" >&2
	fail "chemins absolus dans build/ (attendu: uniquement des URL relatives)"
fi

grep -q 'href="_app/' "$BUILD/index.html" || fail "les assets _app ne sont pas relatifs dans index.html"
grep -q 'import("\./_app/' "$BUILD/index.html" || fail "l'import SvelteKit n'est pas relatif dans index.html"
[ -f "$BUILD/favicon.svg" ] || fail "favicon.svg absent de build/"

# Crawl every relative reference in index.html and in the JS/CSS bundles. A
# removed chunk is a broken runtime request even when it is no longer listed in
# index.html, so this runs before any container starts.
if ! DROPIN_BUILD="$BUILD" node --input-type=module <<'NODE'
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const root = process.env.DROPIN_BUILD;
const files = [];
const walk = (dir) => {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) walk(path);
		else files.push(path);
	}
};
walk(root);

const missing = new Set();
const check = (from, spec) => {
	if (/^(?:[a-z]+:|\/\/|#)/i.test(spec)) return;
	const target = resolve(dirname(from), spec);
	if (!existsSync(target)) missing.add(`${relative(root, from)} → ${spec}`);
};

for (const file of files) {
	const text = readFileSync(file, 'utf8');
	if (file.endsWith('.html')) {
		for (const match of text.matchAll(/(?:href|src)="([^"]+)"/g)) check(file, match[1]);
		for (const match of text.matchAll(/import\("(\.[^"]+)"\)/g)) check(file, match[1]);
	}
	if (/\.(?:js|css)$/.test(file)) {
		for (const match of text.matchAll(/\.\.?\/[A-Za-z0-9_@./-]+\.(?:js|css|svg|json|png|jpe?g|webp|woff2?|ttf)/g)) {
			check(file, match[0]);
		}
	}
}

if (missing.size > 0) {
	console.error([...missing].join('\n'));
	process.exit(1);
}
NODE
then
	fail "références relatives cassées dans build/ (voir ci-dessus)"
fi

log "   build/index.html: relatif, ${index_count} index, références présentes"
log "   cibles:"
log "     jellyfin ${JELLYFIN_IMAGE}"
log "     ferrofin ${FERROFIN_VERSION} ${FERROFIN_IMAGE}"

# ---------------------------------------------------------------- staging ---

log "== Staging vers ${HOST}:${REMOTE_DIR}"
ssh_run "rm -rf '${REMOTE_DIR}' && mkdir -p '${REMOTE_DIR}/jellyfin/config' '${REMOTE_DIR}/jellyfin/cache' '${REMOTE_DIR}/ferrofin/data'"
COPYFILE_DISABLE=1 tar --no-xattrs -cf - -C "$ROOT" build | ssh_run "tar -xf - -C '${REMOTE_DIR}'"
ssh_run "test -f '${REMOTE_DIR}/build/index.html' && chmod -R a+rwX '${REMOTE_DIR}'" ||
	fail "staging du build incomplet"

if ssh_run "find '${REMOTE_DIR}/build' -name '._*' | grep -q ."; then
	fail "artefacts AppleDouble (._*) dans le build transféré"
fi

log "== Pull des images épinglées"
ssh_run "docker pull '${JELLYFIN_IMAGE}' >/dev/null && docker pull '${FERROFIN_IMAGE}' >/dev/null" ||
	fail "pull des images épinglées"

# ----------------------------------------------------------------- targets --

run_target() {
	local target="$1" image="$2" container="$3"
	log ""
	log "== ${target}"
	ssh "${SSH_OPTS[@]}" "$HOST" \
		"TARGET='${target}' IMAGE='${image}' CONTAINER='${container}' LABEL='${LABEL}' REMOTE_DIR='${REMOTE_DIR}' CONFIG_PAGE='${CONFIG_PAGE}' bash -s" <<'REMOTE'
set -euo pipefail

tmp="$REMOTE_DIR/verify-$TARGET"
mkdir -p "$tmp"
rm -f "$tmp/body"

container_cleanup() { docker rm -f "$CONTAINER" >/dev/null 2>&1 || true; }
trap container_cleanup EXIT

fail() { printf 'FAIL [%s]: %s\n' "$TARGET" "$*" >&2; exit 1; }

case "$TARGET" in
	jellyfin)
		mounts=(-v "$REMOTE_DIR/jellyfin/config:/config" -v "$REMOTE_DIR/jellyfin/cache:/cache")
		envs=(-e JELLYFIN_WEB_DIR=/web)
		;;
	ferrofin)
		mounts=(-v "$REMOTE_DIR/ferrofin/data:/data")
		envs=(-e FERROFIN_WEB_DIR=/web)
		;;
	*) fail "cible inconnue: $TARGET" ;;
esac

docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
started=$(date +%s)
# Run as the SSH user so the temporary config tree is removable without sudo
# (the official Jellyfin image defaults to root and would leave root-owned files).
docker run -d --name "$CONTAINER" --label "$LABEL" \
	--user "$(id -u):$(id -g)" \
	-p 127.0.0.1::8096 \
	-v "$REMOTE_DIR/build:/web:ro" \
	"${mounts[@]}" "${envs[@]}" \
	"$IMAGE" >/dev/null

port=$(docker inspect -f '{{(index (index .NetworkSettings.Ports "8096/tcp") 0).HostPort}}' "$CONTAINER" 2>/dev/null || true)
[ -n "$port" ] || { docker logs --tail 60 "$CONTAINER" >&2 || true; fail "port 8096 non publié"; }
base="http://127.0.0.1:${port}"

# /health can answer before the web client is mounted (Jellyfin serves 503 on
# /web/ during startup), so wait for /web/ itself.
ready=0
for _ in $(seq 1 120); do
	if ! docker inspect -f '{{.State.Running}}' "$CONTAINER" | grep -q true; then
		docker logs --tail 80 "$CONTAINER" >&2 || true
		fail "conteneur arrêté avant /web/"
	fi
	web_code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$base/web/" || true)
	health_code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$base/health" || true)
	if [ "$web_code" = 200 ] && [ "$health_code" = 200 ]; then
		ready=1
		break
	fi
	sleep 1
done
[ "$ready" = 1 ] || { docker logs --tail 80 "$CONTAINER" >&2 || true; fail "/web/ ou /health pas prêt en 120 s"; }
startup=$(( $(date +%s) - started ))

code() { curl -s -o "$tmp/body" -w '%{http_code}' --max-time 10 "$1"; }
expect() {
	local want="$1" url="$2" got
	got=$(code "$url")
	[ "$got" = "$want" ] || fail "$url → $got (attendu $want)"
}

# 1. The app shell is our fallback, with relative assets only.
expect 200 "$base/web/"
grep -q '__sveltekit' "$tmp/body" || fail "/web/ ne renvoie pas le shell SvelteKit"
grep -q '_app/immutable/entry/start' "$tmp/body" || fail "/web/ ne référence pas le fallback SvelteKit"
if grep -Eq '(href|src)="/[^/]' "$tmp/body"; then
	fail "/web/ contient un chemin absolu"
fi

redirect=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$base/web")
case "$redirect" in
	301 | 302 | 307 | 308) ;;
	*) fail "/web sans slash → $redirect (attendu une redirection)" ;;
esac

# 2. Every file in build/ is served with 200: assets, chunks, CSS, favicon.
files=0
while IFS= read -r rel; do
	[ -n "$rel" ] || continue
	expect 200 "$base/web/$rel"
	files=$((files + 1))
done < <(cd "$REMOTE_DIR/build" && find . -type f | sed 's|^\./||' | LC_ALL=C sort)
app_files=$(cd "$REMOTE_DIR/build" && find _app -type f | wc -l | tr -d ' ')
[ "$app_files" -gt 0 ] || fail "aucun asset _app dans build/"

# 3. Server plugin configuration page (the iframe contract, ADR-0001).
expect 200 "$base/web/configurationpage?name=$CONFIG_PAGE"
grep -qi 'configPage\|configurationpage' "$tmp/body" || fail "page de configuration ${CONFIG_PAGE} inattendue"

# An unknown plugin is a server 404; the SPA fallback must not swallow it.
unknown=$(code "$base/web/configurationpage?name=sveltefin-missing")
[ "$unknown" = 404 ] || fail "plugin inconnu → $unknown (attendu 404 serveur)"
if grep -q '__sveltekit' "$tmp/body"; then
	fail "le fallback SPA intercepte /web/configurationpage"
fi

elapsed=$(( $(date +%s) - started ))
printf 'PASS %-9s port %-5s démarrage %2ss  %2s fichiers (%2s _app)  configurationpage %-7s  total %ss\n' \
	"$TARGET" "$port" "$startup" "$files" "$app_files" "$CONFIG_PAGE" "$elapsed"
REMOTE
}

run_target jellyfin "$JELLYFIN_IMAGE" "sveltefin-dropin-jellyfin-${RUN_ID}"
run_target ferrofin "$FERROFIN_IMAGE" "sveltefin-dropin-ferrofin-${RUN_ID}"

log ""
log "== Résultat"
log "   Jellyfin  : ${JELLYFIN_IMAGE}"
log "   Ferrofin  : ${FERROFIN_IMAGE}"
log "   Les deux images servent build/ sous /web sans requête cassée."
