#!/usr/bin/env bash
# Create one git worktree per agent. Worktrees live OUTSIDE the repo so no agent
# ever shares a checkout with another, and `main` stays read-only for agents.
#
# Usage: scripts/wt-new.sh <issue-number> <slug>
set -euo pipefail

n="${1:?usage: wt-new.sh <issue-number> <slug>}"
slug="${2:?usage: wt-new.sh <issue-number> <slug>}"
root="$(git -C "$(dirname "$0")/.." rev-parse --show-toplevel)"
wt="$root/../sveltefin-web.wt/${n}-${slug}"
branch="feat/${n}-${slug}"

mkdir -p "$(dirname "$wt")"

if [ -d "$wt" ]; then
	echo "$wt"
	exit 0
fi

git -C "$root" fetch --quiet origin main
if git -C "$root" show-ref --verify --quiet "refs/heads/$branch"; then
	git -C "$root" worktree add --quiet "$wt" "$branch"
else
	git -C "$root" worktree add --quiet -b "$branch" "$wt" origin/main
fi

echo "$wt"
