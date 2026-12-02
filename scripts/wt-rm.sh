#!/usr/bin/env bash
# Remove an agent worktree after merge (and its branch). Refuses to delete
# uncommitted or unmerged work unless --force is passed.
#
# Usage: scripts/wt-rm.sh <issue-number> [--force]
set -euo pipefail

n="${1:?usage: wt-rm.sh <issue-number> [--force]}"
force="${2:-}"
root="$(git -C "$(dirname "$0")/.." rev-parse --show-toplevel)"

wt="$(git -C "$root" worktree list --porcelain | awk -v pat="/${n}-" '
	/^worktree / { path = substr($0, 10) }
	/^branch / && index(path, pat) { print path }
')"

if [ -z "$wt" ]; then
	echo "no worktree for issue $n" >&2
	exit 1
fi

branch="$(git -C "$wt" rev-parse --abbrev-ref HEAD)"

if [ "$force" != "--force" ]; then
	if [ -n "$(git -C "$wt" status --porcelain)" ]; then
		echo "worktree $wt has uncommitted changes; commit/stash or pass --force" >&2
		exit 1
	fi
	if ! git -C "$root" merge-base --is-ancestor "$branch" origin/main; then
		echo "branch $branch is not merged into origin/main; pass --force to discard" >&2
		exit 1
	fi
fi

git -C "$root" worktree remove --force "$wt"
if [ "$force" = "--force" ]; then
	git -C "$root" branch -D "$branch"
else
	git -C "$root" branch -d "$branch"
fi
git -C "$root" worktree prune
echo "removed $wt ($branch)"
