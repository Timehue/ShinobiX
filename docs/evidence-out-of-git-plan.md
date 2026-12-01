# Plan: move the review evidence out of git

Status: **plan only, nothing executed.** Written 2026-11-30 at `main` 97338d1dc4.
The owner chose "plan it, ask before rewriting" on 2026-11-29. The decisions the
owner must make are listed at the end.

## The numbers (measured 2026-11-30)

| What | Size |
|---|---|
| GitHub's reported repo size | 11.4 GB (`gh api repos/Timehue/ShinobiX` → `size` 11,432,387 KB) |
| Tree at `main` (all files, one copy) | 11.0 GB |
| `docs/screenshots` at `main` | 8.47 GB, 16,237 files (7,955 PNG = 6.5 GB, 5,793 WebP = 1.7 GB, 2,039 JSON = 270 MB) |
| `docs/evidence` at `main` | 495 MB, 2,713 files (PNG 329 MB, WebP 86 MB, JSON 60 MB, 16 GLB 17 MB) |
| `docs/audits` at `main` | 180 MB, 1,165 files (480 PNG = 144 MB, 388 JSON = 24 MB, 52 MD, 130 TXT) |
| Tree **without** the three folders | about 1.9 GB (`shinobij.client/public` 727 MB, `art-source` 596 MB, other `docs/` 164 MB) |
| Lean `railway-deploy` tree today | about 1.1 GB (it also drops all of `docs/`, `art-source`, `mobile`, ...) |
| All blobs reachable from `main`'s history | 10.9 GB on disk, of which the three folders are **7.9 GB** |
| Local object store (main checkout, shared by 73 worktrees) | 29 GB in 15 packs, plus 380 MB of temp-pack garbage |

So the evidence is about 82% of today's tree and about 72% of main's history.
The game never reads it: `.dockerignore` already drops `docs`, and no `api/`
file reads it (four hits are comments that cite an audit `.md`).

## 1. What must stay in git

### The pet shape review gate

`shinobij.client/scripts/check-pet-shape-review.mjs` (`npm run check:pet-shape-review`)
has two halves:

1. **Receipt half (needs no screenshots).** For every pet in the runtime roster it
   hashes the `.glb`, the warfront LOD `.glb`, the impostor `.webp` and five
   renderer source files, then compares them with
   `docs/audits/pet-animation-shape-reviews.json`. It also checks the receipt has a
   reviewer, a date, all 13 clips, front and side views and the body, skull and
   transition flags. CI runs this half on every run in `client-quality` with
   `--skip-evidence`.
2. **Evidence half (the 7 GB).** `petReviewEvidenceFailures` reads every path in each
   receipt's `evidence` list from the repo and compares its SHA-256 with
   `evidenceSha256[path]`. 161 receipts cite **12,903 unique paths, 7.55 GB**.
   Nearly all of them are under `docs/screenshots/` (largest folders:
   `pet-independent-face-2026-10-15` 3,053 files, `pet-parallel-review-a/b/c-2026-10-20`
   3,508, `pet-dune-viper-lean-no-coil-review-2026-10-21` 1,248). A handful are game
   assets under `shinobij.client/public/pet-models/`, which stay where they are. CI
   runs this half only in `CI / pet-review-evidence`, when `CI / changes` sees a
   change under `docs/{screenshots,evidence,audits,asset-sources}/`, the gate or
   `ci.yml`.

**What the gate really needs:** the receipt file in git, and proof that each cited
file still exists with the recorded hash. The receipt already stores every hash, so
the file *contents* do not have to be in git. They only have to be retrievable by
hash. If the store is content-addressed (each file found by its SHA-256), the file
cannot "change after inspection" at all. The evidence half then becomes "every cited
hash is in the archive index", and a full byte re-hash of the archive becomes an
occasional check rather than a per-PR one.

### Everything that reads or writes these folders

Readers that run in CI or `npm test` (these must keep working):

| File | Reads |
|---|---|
| `shinobij.client/scripts/check-pet-shape-review.mjs` | `docs/audits/pet-animation-shape-reviews.json`; the evidence half reads the cited screenshots |
| `shinobij.client/scripts/pet-parallel-reviewed-batch.test.mjs` | `docs/audits/pet-parallel-reviewed-batch-selection-2026-10-20.json`, `docs/audits/pet-final-six-integrated-validation-2026-10-21/summary.json` and `atlas-manifest.json` |
| `scripts/check-evidence-growth.mjs` (+ test) | the PR file list, prefixes `docs/screenshots/`, `docs/evidence/`, `docs/audits/` |
| `scripts/ci-workflow-contract.test.mjs` (lines 145-170) | asserts the sparse-checkout lines in `codeql.yml` and `ci.yml`, the `--skip-evidence` flag, and the shape of the `pet_review_evidence` job |
| `scripts/check-deployment-config.test.mjs` (lines 137-208) | asserts `.dockerignore` drops `docs`, the `production-image.yml` sparse checkout, and the `DROP=` list in the deploy-branch script |
| `scripts/refresh-railway-deploy-branch.test.mjs` | builds a fake repo with `docs/evidence.txt` and checks it is dropped |

CI already proved on 2026-10-28 that the three `server-contracts` shards pass with
`docs/screenshots` and `docs/evidence` absent (comment at the top of `ci.yml`).
`client-quality` and the server shards keep `docs/audits` only for the JSON above.

Local tools that read or write (not in CI, but they break or misplace output once
the folders go):

- Write into `docs/screenshots/`: `capture-screenshots.mjs`, `build-pet-shape-review-gallery.mjs`,
  `finalize-pet-shape-reviews.mjs`, `capture-pet-shape-audit.mjs`.
- Write into `docs/audits/`: `certify-oni-support-compatibility.mjs`,
  `certify-terminal-release-renderer-compatibility.mjs` (also reads two audit JSONs and
  `git show <base>:docs/audits/pet-animation-shape-reviews.json`), `chronicle-mobile-qa.mjs`,
  and the e2e specs `player-journey-ux.spec.ts`, `player-journey-ux-recheck.spec.ts`,
  `first-defeat-recovery-express.spec.ts` (only when their audit env var is set).
- Read receipts or ledgers: `build-pet-shape-review-gallery.mjs`, `finalize-pet-shape-reviews.mjs`
  (`docs/audits/pet-animation-visual-review-progress.json`).
- Data that cites evidence paths with hashes but is not checked by a test:
  `shinobij.client/scripts/fixtures/pet-omitted-limb-performances/*.json`,
  `shinobij.client/art-source/chronicle-refresh/**`,
  `shinobij.client/art-source/pet-portrait-refresh/production.json`,
  `shinobij.client/public/pet-models/roster-manifest.json`,
  `shinobij.client/public/sector-life/*.json`. These keep their path strings; the paths
  become archive keys.
- About 27,000 more path strings inside `docs/audits/*.json` cite screenshots. They
  stay as text.

### Proposed keep list

- **Keep in git:** every `.json`, `.md` and `.txt` under `docs/audits/` (about 25 MB),
  and the four `.mjs` in `docs/evidence/` if anything still runs them.
- **Move out:** all of `docs/screenshots/` and `docs/evidence/`, and the image files
  (PNG, WebP, JPG) in `docs/audits/` (about 155 MB).
- The JSON inside `docs/screenshots/` (270 MB) is manifests and logs written next to
  the captures. It moves with them; the receipts in `docs/audits` are the record.

## 2. Where the evidence goes

None of these needs a Railway variable: the running game never reads evidence.
Only CI and developers do. A GitHub Actions secret may be needed (see the table).

| Option | Cost | Access | Fit |
|---|---|---|---|
| **GitHub release assets** | Free; no storage or download charge. Each asset at most 2 GiB, up to 1,000 assets per release. | `gh release download`; `GITHUB_TOKEN` in the same repo. A different private repo needs a fine-grained read token as an **Actions secret**. | Good. Stays with GitHub, no new account. |
| Git LFS on GitHub | The free allowance is small (on the order of 10 GB of storage and 10 GB of download a month; check current pricing). One full evidence re-hash run downloads ~7 GB. Paid packs after that. | Transparent in git; `actions/checkout` needs `lfs: true`. | Poor. The bandwidth allowance runs out after about one CI run, LFS objects come back with every history rewrite, and Railway's builder would see pointer files. |
| Cloudflare R2 bucket | 10 GB free, then cents per GB a month; no download fees. | S3 API; needs an access key as an Actions secret and a Cloudflare account setting. | Workable, but it is a new credential to look after and 9 GB is right at the free line. |
| Railway bucket | Billed by GB stored. | Railway credentials. | Poor. It ties review data to the production host for no gain. |

**Recommendation: GitHub release assets in a new private repository,
`Timehue/ShinobiX-evidence`.** Reasons:

- It costs nothing and adds no Railway variable.
- A separate repo survives any future rewrite or move of `ShinobiX`. The 11-01 move to
  a new repo would have left same-repo releases behind.
- `ShinobiX` goes public for release windows (it is **public right now**). Same-repo
  release assets would be public whenever the repo is.
- The cost is one fine-grained, read-only token stored as an Actions secret in
  `ShinobiX`, and only the archive re-hash job needs it.

Same-repo releases are the fallback if the owner does not want a second repo or a
secret (decision 1).

**Layout.** One release, `evidence-v1`, never edited afterwards (new evidence goes in
`evidence-v2`, and so on):

- Bundles: one `.tar` per top-level evidence folder, split so none passes 1.9 GiB. PNG
  and WebP are already compressed, so plain tar is enough.
- `evidence-index.json`, also committed to `ShinobiX` as `docs/evidence-index.json`
  (about 4 MB): for every file, its original repo path, SHA-256, size and bundle name.
- A short `README` naming the source commit (`main` SHA) the bundles were cut from.

The original paths stay the keys. No receipt, fixture or audit JSON has to be
rewritten.

## 3. Removing it

### Steps both options share (in order)

1. **Stop new writes.** Add `docs/screenshots/` and `docs/evidence/` to `.gitignore`,
   and point the local capture scripts at a gitignored folder (`.ci-evidence/` or a new
   `evidence-local/`). The `Evidence size guard` already blocks new evidence on PRs.
2. **Build the archive.** A new `scripts/evidence-archive.mjs` with `pack`, `verify` and
   `fetch`. `pack` writes the tars and the index from a full checkout of a named commit.
   `verify` downloads every bundle, re-hashes every file, and checks (a) the index and
   (b) every `evidenceSha256` in `docs/audits/pet-animation-shape-reviews.json`. Upload
   with `gh release upload`. Keep a second copy outside GitHub (decision 5).
3. **Teach the gate the archive.** In `petReviewEvidenceFailures`: when the file is not
   on disk, pass if `docs/evidence-index.json` holds that path with the same hash. Add
   `--from-archive=<dir>`, which re-hashes files from an unpacked archive instead. Keep
   the current "read from repo" path, so a developer with the files present gets the
   same check as today. Update `check-pet-shape-review.test.mjs`.
4. **Re-point CI.** `CI / pet-review-evidence` checks the cited hashes against the index
   on every relevant change (seconds, no download). A new `workflow_dispatch` plus
   weekly job runs `evidence-archive verify` (the 7 GB download). Update the asserts in
   `ci-workflow-contract.test.mjs` lines 150-170.

Steps 1-4 are additive. Nothing is deleted until the archive has passed `verify`.

### Option A: delete the folders in a normal commit (recommended first)

5. One commit on a branch: `git rm -r docs/screenshots docs/evidence` and the image files
   in `docs/audits`. That is about 19,000 deletions. The PR diff will be too large for
   GitHub's page to list, so review it by the commit's `--stat`. The size guard counts
   `removed` files as no growth, so it passes.
6. Merge in a release window. Check that the next `railway-deploy` refresh and deploy are
   green.

What A gives:

- **Every checkout shrinks to about 1.9 GB.** That covers CI, Railway's snapshot, fresh
  worktrees, Codex worktrees and `git status`.
- CI uses `actions/checkout` at its default depth 1 everywhere (nothing in the workflows
  sets `fetch-depth: 0`), so CI never downloads old history. **For CI and Railway, A
  alone gets the whole benefit.**
- What does not shrink: a full `git clone`, which stays about 11 GB because history keeps
  the 7.9 GB. The local object store stays at 29 GB.
- Nothing breaks. No SHA changes, no PR number changes, and open PRs and worktrees stay
  valid. A branch that still edits a deleted file gets an ordinary modify/delete conflict.
  Of today's 6 open PRs (5 Dependabot, plus #83 on `codex/client-dependency-safe-subset-20261109`),
  none touches these folders.

### Option B: rewrite history with `git filter-repo`

Run after A, only if the full-clone size matters. `git filter-repo` is not installed
here (`git lfs` 3.7.1 is). Command, run on a fresh `--mirror` clone:

```
git filter-repo --invert-paths --path docs/screenshots/ --path docs/evidence/ \
  --path-glob 'docs/audits/*.png' --path-glob 'docs/audits/*.webp' --path-glob 'docs/audits/*.jpg'
```

Then all branches and tags are force-pushed. Expected result: history of about
3 GB instead of 11 GB.

What it breaks. This is the fourth rewrite (08-07, then two on 11-01), and every
one of these things happened last time:

- **Every clone and worktree dies.** All 73 local worktrees, all Codex worktrees
  (`.codex/worktrees/*`), `NinjaK-android` and any other machine's clone end up on
  dead history. Rule from 11-01: never push or merge from one. Copy files onto the new
  `origin/main`. Every sibling session working at the time must stop first. Today 6
  linked sessions are still working.
- **Open PRs and branches break.** All 20 remote branches get new SHAs. Each open PR has
  to be re-created or force-updated. Dependabot rebuilds its own. #83 has to be moved by
  hand.
- **SHAs everywhere go stale.** That covers commit SHAs in docs, memory, receipts and
  CLAUDE.md (for example the `main` SHAs in memory notes, and
  `certify-terminal-release-renderer-compatibility.mjs`, which `git show`s a base
  commit), the `.githooks/pre-push` guard hash (it refuses pushes without `e619cb78e`
  and must be updated), and Railway's deployment list.
- **PR numbers** do not restart with a same-repo force-push. They restart only if the
  owner moves to a new repo as on 11-01, which is the only way to also drop
  `refs/pull/*`.
- **GitHub keeps the old objects anyway.** `refs/pull/*` and public forks (one public
  fork of the archive exists) still reference them. The reported repo size
  may not fall without a GitHub Support request, which the owner declined on 09-27. Fresh
  clones do shrink, because they fetch only branches and tags.
- **Race with the deploy branch.** On 11-01 a `Railway deploy branch` run for the old
  `main` finished mid-rewrite and force-pushed old history back onto `railway-deploy`.
  Cancel or wait out that workflow first.
- **Push mechanics.** A plain push of rewritten history re-sends everything and GitHub
  answered HTTP 500 at about 100 s. Use the 11-01 trick (`shallow` file holding the root
  commit while pushing).

**Recommendation: do A now, and leave B unscheduled.** A fixes the problems that are
actually costing time (the Railway snapshot, CI checkouts, worktree size). B only
improves full clones, at the cost of everything listed above. If B is ever done, do it
in the same window as some other reason to rewrite, never on its own.

## 4. What can go once it is done

| Workaround | After A | Order |
|---|---|---|
| Sparse checkouts in `ci.yml` (17 checkouts), `codeql.yml`, `production-image.yml` | They become no-ops. Remove them, together with the asserts in `ci-workflow-contract.test.mjs` (145-170) and `check-deployment-config.test.mjs` (190-196), in one commit. Keep `nightly-backup.yml`'s and `world-boss-image-qualification.yml`'s, which pick small subsets for their own reasons. | Step 7, after A has been green on `main` for a few runs. |
| The `CI / changes` evidence trigger and the bounded, retried full checkout in `pet-review-evidence` | Replaced by the index check (step 4). | With step 4. |
| `Evidence size guard` (`evidence-size-guard.yml`, `check-evidence-growth.mjs`) | **Keep it, and retarget it.** Refuse any image, video or GLB added anywhere under `docs/`, and any file at all under the removed folders. Without it the folders grow back. | Step 8. |
| `railway-deploy` branch, its workflow and `refresh-railway-deploy-branch.sh` | Probably not needed: main's tree would be about 1.9 GB against today's lean 1.1 GB, but nobody knows Railway's limit. It worked before the tree grew and failed at about 10 GB. **Keep it until a test proves main builds.** The safe test is a second, throwaway Railway service (not the game service) pointed at `main` with the same Dockerfile. Only after it builds twice, switch the game service's branch back to `main` (the 11-01 note: check "Wait for CI" and the branch after any reconnect), then delete the workflow, the script, its tests and the CLAUDE.md section. | Last (step 9). It is cheap to keep and it is what makes deploys work today. |

## 5. Risks and rollback

| Risk | Mitigation |
|---|---|
| The archive is the only copy after B (after A, history still holds everything) | Run `verify` before deleting anything. Keep a second copy: the existing `C:\Users\Tyler R\shinobix-history-backup-2026-11-01` pattern, or a drive outside GitHub. |
| A release asset over 2 GiB, or a failed upload | `pack` splits bundles under 1.9 GiB, and `verify` downloads everything back before step 5. |
| Local tools keep writing to `docs/screenshots` and a later `git add -A` commits them | `.gitignore` (step 1) plus the retargeted guard (step 8). |
| A test reads an audit file that moved | Only images leave `docs/audits`. The JSON the tests read stays. Run root `npm test` and the `client-quality` gates on the branch before merging. |
| The repo goes public with same-repo releases | That is why the recommendation is a separate private repo. |
| Railway cannot fetch even the 1.9 GB tree | The `railway-deploy` branch stays until a throwaway service proves otherwise. |
| The deploy-branch workflow races a rewrite (B only) | Cancel it first, as noted under Option B. |

**Rollback.**

- Steps 1-4 are additive. Revert the commits; the release can stay or be deleted.
- Option A: `git revert <delete-commit>` brings back every file byte for byte, because
  history still has them. Nothing is lost.
- Workflow clean-up (step 7): revert that commit. The `railway-deploy` branch is removed
  last, so a deploy never depends on an untested path.
- Option B: before the rewrite, take a `git clone --mirror` and `git bundle create --all`,
  and save the old ref list. To roll back, force-push the old refs from the mirror, as on
  11-01. Work committed on the new history after that has to be copied across by hand.

## Decisions for the owner

1. **Where the evidence goes:** GitHub release assets in a new private repo
   `Timehue/ShinobiX-evidence` (recommended; needs one read-only token as a GitHub
   Actions secret, no Railway variable), releases on `ShinobiX` itself (no secret, but
   public whenever the repo is public), or a Cloudflare R2 bucket?
2. **What leaves:** all of `docs/screenshots` and `docs/evidence`, plus only the images
   in `docs/audits`, keeping its JSON, MD and TXT (recommended)? Or all three folders
   whole (then the pet receipts and the three JSON files the tests read have to move
   somewhere else first)?
3. **Option A only (recommended), or A followed by the B history rewrite?** If B: in
   which window, and same repo (SHAs change, PR numbers stay) or a new repo as on 11-01
   (PR numbers restart again)?
4. **How often the full 7 GB re-hash runs:** weekly plus on demand (recommended), only on
   demand, or on every evidence-related PR as today?
5. **A second copy of the archive outside GitHub: yes or no, and where?** (The 11-01
   ruling against archiving old build files was about removing names. This is review
   evidence, but it is still the owner's call.)
6. **The Railway test:** may a throwaway Railway service be created to prove `main`
   builds, before the game service leaves the `railway-deploy` branch? Or keep that
   branch indefinitely?
7. **Commit this plan doc to the repo, or keep it local?**

## Owner answers (2026-11-30)

Nothing has been executed. The removal has no start date; it changes nothing a
player sees, so player-facing work comes first.

| # | Decision | Answer |
|---|---|---|
| 1 | Where the evidence goes | **Open.** |
| 2 | What leaves | **Open.** |
| 3 | Option A or A then B | Delete now (A), rewrite later (B). B has no window yet. |
| 4 | Full 7 GB re-hash | Weekly, plus on demand. |
| 5 | Second copy outside GitHub | Yes, on the owner's PC. |
| 6 | Railway test service | No. Keep the `railway-deploy` branch. |
| 7 | This document | Commit it. |
