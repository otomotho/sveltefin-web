#!/usr/bin/env bash
# Mark an issue as being worked on (visible in the issue list, not only in a PR).
# Idempotent: re-running does not duplicate the comment.
#
# Usage: scripts/issue-start.sh <issue-number> [slug]
set -euo pipefail

n="${1:?usage: issue-start.sh <issue-number> [slug]}"
slug="${2:-}"
root="$(git -C "$(dirname "$0")/.." rev-parse --show-toplevel)"

gh label create status/in-progress \
	--color 'FBCA04' \
	--description 'Un agent travaille dessus (worktree actif)' >/dev/null 2>&1 || true

labels="$(gh issue view "$n" --json labels --jq '[.labels[].name] | join(",")')"
if [[ ",$labels," == *",status/in-progress,"* ]]; then
	echo "#$n already marked in progress"
	exit 0
fi

gh issue edit "$n" --add-label status/in-progress >/dev/null

if [ -n "$slug" ] && [ -d "$root/../sveltefin-web.wt/${n}-${slug}" ]; then
	gh issue comment "$n" --body "Démarré : worktree \`${n}-${slug}\`, branche \`feat/${n}-${slug}\`. La PR arrivera en revue ; l'issue se ferme au merge." >/dev/null
fi

echo "#$n marked in progress"
