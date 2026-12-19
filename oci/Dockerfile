# Image de déploiement de Sveltefin : uniquement le client web statique.
#
# Pas de runtime, pas de shell : Ferrofin sert ces fichiers depuis
# FERROFIN_WEB_DIR (montage en lecture seule). Le contexte est préparé par
# `scripts/release.mjs --oci` : `web/` est le contenu exact de l'archive de
# release (index.html, version.json, licence, NOTICE, SBOM).
FROM scratch

ARG VERSION=dev
ARG REVISION=unknown

LABEL org.opencontainers.image.title="sveltefin-web" \
	org.opencontainers.image.description="Jellyfin-compatible web client (static assets only)" \
	org.opencontainers.image.version="$VERSION" \
	org.opencontainers.image.revision="$REVISION" \
	org.opencontainers.image.source="https://github.com/otomotho/sveltefin-web" \
	org.opencontainers.image.licenses="GPL-2.0-or-later"

# Utilisateur non privilégié par défaut (aucun compte dans l'image).
USER 65532:65532

COPY web/ /web/
