#!/usr/bin/env bash
# Refresh the `railway-deploy` branch from a commit that already passed CI.
#
# WHY THIS EXISTS. Railway builds from a snapshot of the whole repository at the
# deployed commit. Our tree is about 10.5 GB, almost all of it review evidence
# under docs/ (docs/screenshots alone is 8.4 GB). Railway's builder could not
# fetch a snapshot that size and every build failed with "failed to fetch
# snapshot" (2026-10-24..26). The Docker image never contained those folders
# (.dockerignore excludes them), so the deploy branch is the same commit with
# the same folders removed: identical image, roughly a tenth of the snapshot.
#
# The branch is rebuilt from git objects only. Nothing is checked out and no
# file contents are downloaded, so this runs against a blob:none shallow fetch.
#
# Usage: refresh-railway-deploy-branch.sh <commit-sha> [target-branch]
#        refresh-railway-deploy-branch.sh --pick <main-tip> <deployed-source|""> [green-sha...]
#        refresh-railway-deploy-branch.sh --deployed-source <railway-deploy-commit>
#        refresh-railway-deploy-branch.sh --pinned <railway-deploy-commit>
#        refresh-railway-deploy-branch.sh --on-main <main-tip> <commit>
#
# EXPECT_DEPLOY_TIP, when set (even to ""), turns the force-push into a
# --force-with-lease against that value ("" = the branch must not exist yet), so
# a publish decided against a stale view of the branch is refused, not applied.
#
# RAILWAY_DEPLOY_PIN=1 marks the deploy commit with a `Railway-Deploy-Pinned:`
# trailer. A manual (rollback) run pins by default; while the served deploy
# commit is pinned, automatic runs publish nothing (and warn on every run), so a
# rollback is not silently undone by the next green CI run. A publish without
# the variable writes no trailer, which is how a pin is cleared.
#
# The folders dropped here must stay in step with .dockerignore. A folder the
# image needs must NOT be listed: .github stays so the commit never touches a
# workflow file (a GITHUB_TOKEN push is refused if it does).
set -euo pipefail

# The source main commit a railway-deploy commit was built from: its
# Railway-Deploy-Source trailer, or its first parent for commits made before the
# trailer existed (the deploy commit has always been parented on its source).
if [ "${1:-}" = "--deployed-source" ]; then
  DEPLOY_COMMIT="${2:?usage: --deployed-source <railway-deploy-commit>}"
  src="$(git log -1 --format='%(trailers:key=Railway-Deploy-Source,valueonly)' "$DEPLOY_COMMIT" | tr -d '[:space:]')"
  if [ -z "$src" ]; then
    src="$(git cat-file commit "$DEPLOY_COMMIT" | sed -n 's/^parent //p' | head -n 1)"
  fi
  echo "$src"
  exit 0
fi

# Whether a railway-deploy commit was published as a pinned (manual rollback)
# deploy: prints "true" if so, nothing otherwise.
if [ "${1:-}" = "--pinned" ]; then
  DEPLOY_COMMIT="${2:?usage: --pinned <railway-deploy-commit>}"
  pinned="$(git log -1 --format='%(trailers:key=Railway-Deploy-Pinned,valueonly)' "$DEPLOY_COMMIT" | tr -d '[:space:]')"
  if [ "$pinned" = "true" ]; then echo "true"; fi
  exit 0
fi

# A manual run may publish only a commit that is on main: equal to, or an
# ancestor of, <main-tip>. Prints the full SHA, or fails with the reason. A
# commit that is not in the fetched main history (a feature branch) is refused.
if [ "${1:-}" = "--on-main" ]; then
  TIP="${2:?usage: --on-main <main-tip> <commit>}"
  WANT="${3:?usage: --on-main <main-tip> <commit>}"
  full="$(GIT_NO_LAZY_FETCH=1 git rev-parse -q --verify "$WANT^{commit}" 2>/dev/null || true)"
  if [ -z "$full" ] || ! git merge-base --is-ancestor "$full" "$TIP" 2>/dev/null; then
    echo "refusing to publish $WANT: it is not on main (not an ancestor of, or equal to, main's tip $TIP)" >&2
    exit 1
  fi
  echo "$full"
  exit 0
fi

# Which green commit to publish. Prints the newest candidate that is on main
# (an ancestor of, or equal to, <main-tip>) and strictly newer than what
# railway-deploy already serves; prints nothing if there is none. Needs only
# commit objects, so a --filter=tree:0 history fetch is enough.
if [ "${1:-}" = "--pick" ]; then
  TIP="${2:?usage: --pick <main-tip> <deployed-source|\"\"> [green-sha...]}"
  DEPLOYED="${3-}"
  shift; shift; [ "$#" -gt 0 ] && shift
  is_ancestor() { git merge-base --is-ancestor "$1" "$2" 2>/dev/null; }
  best=""
  for cand in "$@"; do
    [[ "$cand" =~ ^[0-9a-f]{40}$ ]] || continue
    is_ancestor "$cand" "$TIP" || continue
    if [ -z "$best" ] || is_ancestor "$best" "$cand"; then best="$cand"; fi
  done
  [ -n "$best" ] || exit 0
  # Equal to, or older than, what is already deployed: nothing to do.
  if [ -n "$DEPLOYED" ] && is_ancestor "$best" "$DEPLOYED"; then exit 0; fi
  echo "$best"
  exit 0
fi

SHA="${1:?usage: refresh-railway-deploy-branch.sh <commit-sha> [target-branch]}"
TARGET="${2:-railway-deploy}"

# Mirrors .dockerignore: none of these end up in the image.
DROP=(docs release-audit mobile android shinobij.client/art-source shinobij.client/art-references .ci-evidence
  output outputs shinobij.client/dist-perf 'shinobij.client/.playwright-dist-*' workers/avatar-model)
# verify:dist checks delivered art against these review records, so they ship
# (each mirrors a `!` exception in .dockerignore).
KEEP=(-e 'shinobij.client/art-source/pet-portrait-refresh/production.json'
  -e 'shinobij.client/art-source/painted-companions/production.json'
  -e 'shinobij.client/art-source/hollow-gate-cavern-chambers.json'
  -e 'shinobij.client/art-source/hollow-depths.json'
  -e 'shinobij.client/art-source/relic-wardens.json'
  -e 'shinobij.client/art-source/rift-sentries.json'
  -e 'shinobij.client/art-source/war-orders.json'
  -e 'shinobij.client/art-source/catacombs-tablets.json'
  -e 'shinobij.client/art-source/coast-runs.json'
  -e 'shinobij.client/art-source/coast-outposts.json'
  -e 'shinobij.client/art-source/coast-reserves.json'
  -e 'shinobij.client/art-source/coast-champions.json'
  -e 'shinobij.client/art-source/expedition-walk.json'
  -e 'shinobij.client/art-source/mission-events.json'
  -e 'shinobij.client/art-source/elemental-relic-dungeons.json'
  -e 'workers/avatar-model/requirements-dispatch.txt'
  -e 'workers/avatar-model/dispatch_read.py'
  -e 'workers/avatar-model/dispatch_stage.py'
  -e 'workers/avatar-model/dispatch_result.py'
  -e 'workers/avatar-model/browser_motion.py'
  -e 'workers/avatar-model/publish_sprite.py'
  -e 'workers/avatar-model/recognition_worker.py'
  -e 'workers/avatar-model/cleanup_sprite.py')

INDEX_FILE="$(mktemp -u)"
PATH_LIST="$(mktemp)"
export GIT_INDEX_FILE="$INDEX_FILE"
trap 'rm -f "$INDEX_FILE" "$PATH_LIST"' EXIT

git read-tree "$SHA"

# Vite assembles both companion sizes from the exported WebPs. Exclude
# just those direct children from removal without reading any blobs.
for dir in "${DROP[@]}"; do
  git ls-files -z -- "$dir" ':(exclude,glob)shinobij.client/art-source/painted-companions/plates/*.webp' |
    { grep -zvxF "${KEEP[@]}" || true; } > "$PATH_LIST"
  # A folder that does not exist at this commit yields an empty list, and
  # `git rm` with no pathspec is an error, so skip it.
  if [ -s "$PATH_LIST" ]; then
    # --sparse: a sparse checkout (as in a developer clone) would otherwise
    # refuse to remove index entries that sit outside its cone.
    git rm --cached --sparse -q --pathspec-from-file="$PATH_LIST" --pathspec-file-nul
  fi
done

# The index came from the source commit and only had paths removed. Its retained
# blobs already exist on origin, but a blob:none clone deliberately lacks them.
# The default existence check would lazy-fetch those blobs before publishing.
TREE="$(git write-tree --missing-ok)"

# A tree without these cannot build, whatever else is true. Refuse to publish it.
for required in Dockerfile railway.json package.json server.ts api shinobij.client/src; do
  if [ -z "$(git ls-tree "$TREE" -- "$required")" ]; then
    echo "refusing to publish: $required is missing from the lean tree" >&2
    exit 1
  fi
done

# Railway's deployment list shows this commit's message, so the first line is the
# source commit's own subject ("Merge pull request #526 from ...") and a deploy
# can be matched to its PR at a glance. The explanation goes in the body.
SUBJECT="$(git log -1 --format=%s "$SHA")"
[ -n "$SUBJECT" ] || SUBJECT="Railway deploy branch: $SHA"

TRAILERS="Railway-Deploy-Source: $SHA"
if [ "${RAILWAY_DEPLOY_PIN:-}" = "1" ]; then
  TRAILERS="$TRAILERS
Railway-Deploy-Pinned: true"
fi

COMMIT="$(git commit-tree "$TREE" -p "$SHA" -m "$SUBJECT

Railway deploy of $SHA minus folders the Docker image already excludes.
Same code as $SHA: docs/, release-audit, mobile, android and the art sources
are in .dockerignore, so the built image is unchanged; the source snapshot
Railway fetches shrinks from about 10 GB to about 1 GB.

Generated by scripts/refresh-railway-deploy-branch.sh. Do not edit by hand.

$TRAILERS")"

# The branch is rebuilt on top of whatever main commit just passed CI, so it is
# not a fast-forward of its previous tip. Forcing is the point.
#
# push.negotiate: a push leaves out only the objects of refs the server
# advertises. When $SHA is main's tip, main covers every retained blob. When it
# is an older commit (a manual run for a specific SHA), no advertised ref points
# at it, so git would pack the whole tree and lazy-fetch every blob first. On
# 2026-11-17 two manual runs hung that way until the 10-minute timeout. A
# negotiation round trip finds $SHA on the server first, so only new trees go.
#
# With EXPECT_DEPLOY_TIP the force is leased: if the branch moved since the
# caller decided to publish, the push is refused instead of overwriting it.
if [ -n "${EXPECT_DEPLOY_TIP+set}" ]; then
  FORCE="--force-with-lease=refs/heads/$TARGET:$EXPECT_DEPLOY_TIP"
else
  FORCE="--force"
fi
git -c push.negotiate=true push "$FORCE" origin "$COMMIT:refs/heads/$TARGET"

echo "branch=$TARGET commit=$COMMIT source=$SHA"
