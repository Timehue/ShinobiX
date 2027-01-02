# Continuous integration operations

This guide describes the repository-owned Phase 1 CI contract. The workflow
files are the executable source of truth:

- [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) owns build, test,
  certification, smoke, and browser checks.
- [`.github/workflows/codeql.yml`](../.github/workflows/codeql.yml) owns the two
  CodeQL analyses.
- [`required-branch-protection.md`](operations/required-branch-protection.md) defines the
  desired external protection for `main`. Its presence does not prove that the
  GitHub setting has been applied.

## Triggers and cancellation

`CI` runs on GitHub-hosted runners for pull requests, pushes to `main`, and
manual dispatches. Every job that sets up Node reads the version from `.nvmrc`,
the repository's single Node pin, and `scripts/ci-workflow-contract.test.mjs`
fails on any workflow that hardcodes one instead. One concurrency group is
maintained per workflow and ref, and a newer run cancels an older run for that
same ref.

A superseded run may be expected operationally, but a cancelled job is never a
pass. Branch protection must use the completed replacement run. A missing final
summary, zero-test discovery, missing required artifact, or timed-out job is also
a failure.

## Stable CI checks

The job display names below are the workflow-declared GitHub check contexts.
Their first hosted emission is still an external verification item. Rename one
only with the branch-protection migration procedure in this guide.

`scripts/ci-doc-contract.test.mjs` fails when this section stops matching
ci.yml: a row's check name or timeout, a job it leaves out, a matrix's check
names or shard counts, or the number of live Express steps. Change the doc in the
same commit as the workflow.

| Required check context | Job ID | Timeout | Responsibility |
| --- | --- | ---: | --- |
| `CI / server-contracts` | `server_contracts` | 15 min | Fail-closed aggregate over the three root test shards (see below). Locked root install; deployment, rollback, mission, asset, pet-breeding, and tooling contracts; then requires every shard to have succeeded. |
| `CI / server-build-security` | `server_build_security` | 30 min | Locked root install; backup/restore contract, root audit, one server build, checksum/provenance generation, and server artifact production. A high-severity advisory fails the audit at once; only an audit endpoint that returns no verdict is retried, for up to three attempts. |
| `CI / pg-integration` | `pg_integration` | 30 min | Locked root install; runs `kv.compareSetMany` (the multi-key compare-and-set every currency-moving save write commits through) against a real `postgres:16` service container: jsonb equality, `ON CONFLICT ... WHERE`, `FOR SHARE` holds, rollback, opposite-order batches, and lock-lease fencing. The schema is read from `supabase-migrations/supabase-schema.sql`. `PG_INTEGRATION_REQUIRED=1` fails the job if the suite would skip. Required through `CI / test-build` (see below), not yet as its own context. |
| `CI / client-quality` | `client_quality` | 35 min | Locked root/client installs; shipped pet rig/animation, Warfront/Rally LOD, and Warfront impostor certification; pet shape-review receipts (see below); lint, the visual-baseline-size gate, and the client audit (with the same retry rule as the root audit). It does not build: `client_build` does, in parallel. |
| `CI / avatar-recognition` | `avatar_recognition` | 8 min | Pinned Python recognition and dispatcher dependencies; offline portrait-lineup, private-journal, duplicate-request, package delivery, revocation, erasure/CDN-failure and worker recovery tests. Provider keys are empty. Required by the final `CI / test-build` aggregate. |
| `CI / release-certification` | `release_certification` | 15 min | Downloads and verifies the exact compiled release artifacts, then runs the fresh-account/combat certification against them. |
| `CI / concurrency-smoke` | `concurrency_smoke` | 15 min | Downloads and verifies the release artifacts, then runs the short real-server concurrent-player smoke. It is not a database capacity test. |
| `CI / e2e-responsive` | `e2e_responsive` | 5 min | Fail-closed aggregate requiring every responsive smoke slice (`e2e_responsive_matrix`) and all nineteen flow jobs with the CSP, Stronghold, and dedicated suites (`e2e_responsive_flows`), and the WebKit Chronicle Snare lane (`e2e_responsive_chronicle_webkit`) to succeed. |
| `CI / e2e-combat` | `e2e_combat` | 5 min | Fail-closed stable aggregate requiring all three combat browser shards to succeed. |
| `CI / e2e-warfront` | `e2e_warfront` | 5 min | Fail-closed aggregate requiring both Warfront browser shards (`e2e_warfront_matrix`) to succeed. |
| `CI / e2e-village-stores` | `e2e_village_stores` | 5 min | Requires all three gameplay shards; sixteen live Express player-journey steps retain separate real servers and all existing cases. |
| `CI / e2e-compact` | `e2e_compact` | 5 min | Fail-closed aggregate requiring both Compact projects (`e2e_compact_matrix`): the story campaign, hideout entry and extraction, fight resume and recovery, and the weekly review on the real Express handlers. |
| `CI / e2e-missions` | `e2e_missions` | 5 min | Fail-closed aggregate requiring all six mission shards (`e2e_missions_matrix`): the Field assignments, the weekly operation, the merchant run and the five world events, played to their endings on a desktop and a phone. |

The `e2e_missions_matrix` checks are `CI / e2e-missions / assignments-desktop`,
`CI / e2e-missions / assignments-mobile`, `CI / e2e-missions / events-desktop`,
`CI / e2e-missions / events-mobile`, `CI / e2e-missions / endings-desktop` and
`CI / e2e-missions / endings-mobile`. Each has a 35-minute ceiling and its own
server, because a world event stands once per server. The fights are real, so a
journey that can fairly lose one starts over with another player.

The pet shape-review gate compares each pet's asset, LOD, atlas and renderer
hashes, clips and views with its review receipt, and runs in `CI / client-quality`
on every run. The review captures themselves are not kept in git; a reviewer who
has them on disk can re-hash them with `--verify-evidence`. `client-quality` and
the `server-contracts` shards check out without `docs/screenshots` and
`docs/evidence`.

`CI / client-build` (`client_build`, 20 minutes) is where the client release
artifact is built: locked installs, the story-content/TypeScript/production
build, the build-size gate, then the checksum-backed artifact. It is separate
from `CI / client-quality` so the browser jobs, which consume that artifact, can
start about 15 minutes sooner instead of waiting for the pet certifications and
lint. Both are required through `CI / test-build`, so a red `client_quality`
still fails the run; the cost is that a PR failing those checks also spends its
browser minutes. Railway builds from source, so the artifact is for the browser
jobs only.

`CI / release-artifact` (`release_artifact`, 20 minutes) is an internal join that
assembles and verifies the server and client outputs and distribution contract
for downstream jobs. Its ceiling was raised from 10 minutes because downloading,
verifying, packaging, and uploading the joined outputs sometimes took longer on
hosted runners. The build-size contract lives in `CI / client-build`, ahead of
the artifact upload. The join is not a separately required context because every
required artifact consumer fails closed if that join or its inputs fail.

Building player journeys run as two `e2e_sector_buildings` shards, named
`CI / e2e-sector-buildings / 1-of-2` through `CI / e2e-sector-buildings / 2-of-2`,
each with a 29-minute ceiling. The desktop and phone shards each boot a fresh
real Express server from the verified release artifact. They cover repair
escrow and shared artwork, junior stronghold reception, connected-road courier
delivery and reconnect, ruin evidence, tea recovery and saved receipts, all six
shrine registers, canonical workshop crafting, distinct festival duties and
contact/watch work. Separate servers retain the real registration allowance.
The compatibility `test_build` aggregate requires both shards to succeed.

The root suite runs as the `server_contracts_matrix` job, with the emitted names
`CI / server-contracts / 1` through `CI / server-contracts / 3`, each with a
29-minute ceiling. Each shard runs `npm run test:ci`, the same runner as
`npm test` without repeating the already-completed client install hook. With
`TEST_SHARD_INDEX` and `TEST_SHARD_TOTAL` set, the runner deals the sorted,
auto-discovered test files round-robin, so every file runs in exactly one shard
and a shard that matches no files fails. A local `npm test` sets neither and runs
everything. The split replaced a single job whose suite took 17 minutes on a fast
runner and was cancelled at 29 minutes on a slow one, before its trailing
contracts ran. On run `32454050576` the slowest shard took 15.9 minutes,
9.6 of them in one Warfront parity test. Runner speed varies by about 1.7x, so
the shards keep the 29-minute ceiling rather than a tighter one. The contracts
run once, in the aggregate: each takes under a minute, and running them in every
shard would only triple them. Require the stable `CI / server-contracts`
aggregate rather than individual shards.

Responsive coverage runs as sixteen `e2e_responsive_matrix` shards, named
`CI / e2e-responsive / 1-of-16` through `CI / e2e-responsive / 16-of-16`. Each has a
35-minute ceiling and runs only its slice of the complete Playwright suite,
partitioned with `--shard=N/16`. The smoke step has its own 31-minute limit, so a
hung slice fails while there is still time to upload its evidence. On main in
October 2026 a slice took 12 to 26 minutes and setup about 2.

The four WebKit Chronicle Snare cases (390x844 and 1366x768, each in the mobile
and the desktop WebKit project) are not in those slices. They run in
`CI / e2e-responsive-chronicle-webkit` (`e2e_responsive_chronicle_webkit`,
20 minutes): one worker on a fresh runner, against the same verified release
artifact. The job records runner and browser diagnostics. On main run
`44654347768` the 1366x768 case lost its WebKit page ("Target crashed") inside a
crowded smoke slice, on a tree that had passed on its PR. Only the mobile copies
moved at first. On main run `44818321539` the `webkit-desktop` copy of the same
1366x768 case then failed in slice 4: the page crashed, and on the retry it hung
right after the board rendered. The desktop copies moved into the lane as well.
The same lane runs the four WebKit copies of the bandit pace test
(`npc-prompt-event-copy.spec.ts`, with and without reduced motion, in the mobile
and the desktop WebKit project) and the `webkit-desktop` copy of the Moonshadow
mist test (`landing-reveal-stability.spec.ts`), so it fails unless `--list` shows
exactly nine cases in three files and all nine ran and passed. The bandit pace
test times the bandit in real elapsed time against fixed limits. On run
`49874275127` (slice 6) the `webkit-desktop` copy measured 102.8 against the 104
minimum while a World Map test ran on the slice's other worker, and it passed on
its retry. Its limits and its wall-time rule are unchanged. The Moonshadow mist
test opens the village panels, the heaviest screen in the game, with full
motion. On PR #260 its desktop WebKit copy lost the page on every attempt inside
a crowded smoke slice, while the mobile WebKit copy and the other browsers
passed. Both tests are unchanged; only where those copies run moved.
The smoke steps set `E2E_EXCLUDE_CHRONICLE_WEBKIT_LANE=1` to drop the lane's five
projects, and `webkit-mobile` and `webkit-desktop` always skip those cases, so each
runs exactly once. `CI / e2e-responsive` requires this job too.

The CSP check, the Stronghold modes and the dedicated suites run beside the
slices in nineteen `e2e_responsive_flows` jobs, named `CI / e2e-responsive-flows / 1`
through `CI / e2e-responsive-flows / 19`, each with a 29-minute ceiling:

- Flow 1: the built CSP in Chromium and WebKit; all three Stronghold modes,
  in order, because they build into the same disposable fixture directory;
  sector controls and spectator integration; era campaigns and admission
  refresh; the profession scroll purchase and change flow; village transfer
  purchase and recovery.
- Flow 2: Chronicle pack purchase and recovery; Hollow Gate terminal-card return
  and retry.
- Flows 3 through 10 and 16 through 19: the complete living-sector source suite,
  split into twelve Playwright slices (`lifeShard: 1/12` through `12/12`).
  Run `40008030861` spent over fifteen minutes setting up slice 4-of-8, then
  reached the ceiling in its final case. Twelve slices leave setup and cleanup
  room while retaining every case and the same limit.
  Test-level sharding keeps the large sector-life spec from
  occupying a whole job; each slice still runs one worker. Flows 5 and 7
  also check pet-inspired ground wildlife on desktop (flow 5) and phone
  (flow 7), including player approaches, hidden/combat pauses, reduced motion,
  and missing-art recovery. These flows also check the actual owned walking
  companion, tracking-clue reactions, selection/away states, portrait fallback
  and connected road crossings, using the world's existing render frame. All source
  life shards also verify native paired training and cached crew departures,
  the existing Heartwood keeper sweeping two actual paved sections with an
  attached tool, pose-correct speech, weather/help interruption and cached night closure,
  plus shrine visitors keeping their arrival/visit/departure speech during API
  outages, hiding only at an actual road exit and starting the next wave at its entry,
  the existing Midlands workers tending two actual painted herb-row edges and
  checking the southern/eastern roads, including rain, cached exit, missing-garden
  recovery and reduced-motion tool/hidden/combat behavior,
  the original festival cook opening/serving/packing the attached counter and
  the existing guide/runner showing square steps in the clearing, including
  missing-floor presentation, rain, real road exits and cached closure,
  recurring travelers and the injured courier retaining the same figure during
  cached arrival/rest/departure, speaking about rest only at the actual stop,
  and hiding at their road exit before a fresh visit creates its new figure,
  plus existing tea-stop spectators reacting to the actual Chronicle turns and
  result with independently reachable Talk and work buttons on desktop and phone,
  the existing Hollow Road keeper and Lavafront scout checking protected painted
  gear details, keeping task/courier locations and original story quest givers,
  with cached rounds, weather/night waits, missing-floor dialogue, reduced-motion
  pause/resume and separated, readable native portraits,
  gulls over reviewed harbor water, and moths tied to the actually rendered lit
  Moonwell lamps, including image fallback, immediate sky changes on foreground
  resume and reduced motion. The supplied winter stop keeps the brazier and all
  shrine-light states, while its existing warming pair leaves around the sled
  and windbreak through actual road exits during API outages. All source
  fixtures use their dedicated Vite configurations, while the main smoke keeps
  using its immutable production preview. Their screenshots and geometry
  evidence are retained with the flow artifacts.
- Flows 11 and 12: dock shipments on desktop and phone respectively, including
  delivery, unattended recovery and cached aftermath during an outage, plus
  name/greeting separation from players, building titles and resource icons in
  portrait and landscape layouts. Flow 11 also runs the complete Chronicle
  tea-stop and daytime handover suite; flow 12 runs painted mining/fishing
  placement. Both companion suites retain their desktop and phone projects.
  These groups leave setup and cleanup room under the same ceiling while
  keeping every existing case and assertion.
- Flows 13 and 14: the complete fishing and Fracture Chain resource-gathering
  suite, split with `resourceShard: 1/2` and `resourceShard: 2/2`. Its 273 cases
  took 19.1 minutes before the other recovery suites even began, so it now has
  two dedicated jobs. The inventories contain 156 and 117 cases with no overlap
  or omissions.
- Flow 15: Pet Gauntlet playback and renderer recovery; named forge purchase and
  recovery; Rally renderer recovery; the Dojo Circuit gamepad flow. Run
  `39972028678` passed every recovery case but exhausted flow 2 during cleanup
  after a slow checkout. This split leaves setup and evidence-upload room
  under the existing 29-minute ceiling.

The original first two flow jobs measured 11 to 15 minutes of suite time on main. A failed step
skips every later check in its job, so a red flow job says nothing about the
suites after the failure. The suite moved from two shards to three when run
`35326317976` exhausted shard 2's budget at test entry 824 of 875, after its
Stronghold checks had passed. It moved to five when three-shard run
`36622735387` exhausted shards 1 and 2 before every browser case ran. The flow
suites left the slices after shards 2 and 5 reached 32 to 34 of their 35 minutes
on main, and PR #407's shard 2 was cancelled at the ceiling with every test
passing. Run `39433723955` exhausted the five-way first slice twice; its retry
reached 634 of 700 cases before cancellation, prompting seven slices. As the
inventory grew, run `39972028678` exhausted slice 3 at entry 485 of 547, prompting
twelve. After the painted mainland rebuild, main run `48477596274` was cancelled
at entry 477 of 504 of slice 5 with no test failed, so there are now sixteen.
The slices retain every test/project case exactly once with the same step and
job ceilings. Each change kept the whole suite. Require the stable
`CI / e2e-responsive` aggregate rather than individual matrix children.

The actual combat work runs as the `e2e_combat_matrix` job with the emitted names
`CI / e2e-combat / chromium`, `CI / e2e-combat / firefox`, and
`CI / e2e-combat / webkit`. Each shard has a 29-minute ceiling and retains its own
Playwright and layout evidence. Require the stable `CI / e2e-combat` aggregate,
not each matrix child, so future safe sharding changes do not silently rename the
branch-protection contract.

Warfront runs as two `e2e_warfront_matrix` shards, named
`CI / e2e-warfront / 1-of-2` through `CI / e2e-warfront / 2-of-2`, each with a
29-minute ceiling. Playwright receives `--shard=N/2` over the same seven Chromium
viewport projects, including the eight real skinned rigs and adaptive-layout
evidence. The two inventories contain 127 and 97 of the original 224 cases,
without overlap or omissions. The original run passed all 52 applicable cases
in 18.6 minutes but exhausted its job during cleanup after setup; the split
retains that coverage and leaves room for evidence upload. Require the stable
`CI / e2e-warfront` aggregate, which fails unless both children succeed.

The Compact runs as two `e2e_compact_matrix` shards, named
`CI / e2e-compact / 1-of-2` (the `compact-desktop` project) and
`CI / e2e-compact / 2-of-2` (`compact-mobile`), each with a 30-minute ceiling.
Each starts its own real server from the release artifact: every spec registers
a fresh player, about 24 per project, and one server's registration budget of
25 per IP per 15 minutes fits one project, not both. Require the stable
`CI / e2e-compact` aggregate, which fails unless both children succeed.

`CI / e2e-village-stores` keeps the name of its first journey, the Village Stores
economy loop. Three `e2e_village_stores_matrix` shards, named
`CI / e2e-village-stores / 1-of-3` through `CI / e2e-village-stores / 3-of-3`,
each have a 35-minute ceiling. They partition the sixteen live Express steps in
Chromium without changing any command, project, assertion, or retry setting.
Shard 1 runs economy/Academy/routes, the clan objective, desktop recovery, and the coast hill and trials; shard 2 runs mobile
recovery, connected village outskirts/raids, fieldwork/crafting/binding, and the coast expedition and factions;
shard 3 runs MMO, authored missions, PvP, Exchange/sector war, presence/tavern,
Hollow Gate, and the Catacombs. The stable aggregate
requires every shard to succeed, and each shard retains uniquely named evidence. Each step
starts its own real server from the release artifact with a fresh in-memory
store, so each step gets its own budget under the real registration limit of 25
accounts per IP per 15 minutes. The steps are:

- Village Stores economy, Academy persistence, and server route wiring (desktop).
- The clan objective: picking, donating, a leaver dropping off the board, and
  no scroll without a win (desktop and mobile).
- Defeat, landing, and daily-login recovery: one step on desktop, one on mobile.
- Connected rival-village outskirts, raid launch, reload recovery, and walking
  after combat (desktop and mobile, socket and HTTP movement).
- The hospital ward and the roaming Weekly Boss (desktop and mobile).
- Authored missions (desktop and mobile).
- PvP cancellation and settlement, the ranked queue, and Kage challenges
  (desktop and mobile, realtime).
- Gathering and recipes (desktop and mobile, realtime).
- Crafting settlement and wild pet binding (desktop and mobile, realtime). This
  was one step with gathering and recipes until the four specs together
  registered 30 accounts, over the limit of 25.
- Exchange and sector-war player journeys (desktop).
- Two-client sector presence and tavern push (realtime). The desktop project
  drives a desktop client, and each spec opens its own phone client.
- The Hollow Gate "Send pet" duel (desktop and mobile).
- The Catacombs party run: two clanmates form a party, start, walk a tile and
  leave unpaid (desktop and mobile).
- Coast of Exiles expeditions, faction pledge, broker and jobs, and the Tide Run
  gates (desktop and mobile).
- Coast of Exiles King of the Hill, the rematch gates, and the Warlord trials
  (desktop and mobile).

Realtime steps turn on the server's Socket.IO transport, which the other steps
leave off. The ceiling went from 30 to 35 minutes on 2026-10-10, after fifteen
green runs took 21.8 to 25.9 minutes, to make room for the presence step. On
2026-10-13 and 14, before the Hollow Gate step joined, 24 green runs took 23.3
to 28.5 minutes; that step's four cases took 1.6 minutes locally.

`CI / test-build` (`test_build`, 5 minutes) is the compatibility aggregate for
the former monolithic check. Keep it required while branch protection migrates
to the split contexts. It performs no substitute testing: it succeeds only when
all split jobs it depends on succeeded.

`CI / pg-integration` was added after the ten contexts above were made required.
It gates merges through `CI / test-build`, which lists it in `needs`. Adding it
to the protection rule directly is optional, and it follows the rollout below:
only after GitHub has observed the context on a real run. `CI / e2e-compact`
was added the same way and gates merges through `CI / test-build` too.

The separate path-filtered `Clan Boss operation certification / certify` and
manual-only `Visual regression (manual) / visual` workflows remain useful
evidence, but they must not be globally required on every pull request because
they do not run for every change.

## Real Postgres tests locally

Use Postgres 16 binaries (`initdb` and `pg_ctl`) to match the hosted service.
An existing installation or the [official Windows portable binaries](https://www.enterprisedb.com/download-postgresql-binaries)
work; this command does not install software or register a system service.
From the repository root, after installing the root and client dependencies:

```powershell
npm run test:ci:postgres -- --pg-bin=.tmp/pg-local/pgsql/bin
```

Replace `--pg-bin` with your binaries directory. The helper creates a fresh
cluster beneath workspace `.tmp`, uses a random password with SCRAM authentication,
binds only `127.0.0.1` on an automatically selected port, and runs the same full,
unsharded runner as `test:ci` with `PG_INTEGRATION_REQUIRED=1`. It stops the server
and removes its temporary cluster afterward. It never uses an existing database
URL. Add `--integration-only` to run just the 14 storage integration tests.

Two additional modes use the same isolated cluster and the canonical KV table
and function definitions from `supabase-migrations/supabase-schema.sql`:

```powershell
npm run test:ci:postgres -- --pg-bin=.tmp/pg-local/pgsql/bin --stronghold-multiplayer
npm run test:ci:postgres -- --pg-bin=.tmp/pg-local/pgsql/bin --underground-api
```

The multiplayer mode exercises separately authenticated mobile browsers, both
strongholds, reward settlement/replay, and 24 concurrent players per stronghold.
It requires the existing client Playwright dependencies and browsers.
`--output=PATH` selects its evidence directory relative to `shinobij.client`.
The API mode runs the eight Hush async/queue cases and seven cave traveler/collision
cases in separate fresh databases. Direct SQL checks prove persistence;
queued telemetry drains before storage closes. Ordinary auto-discovered API
tests retain their isolated memory mode unless this dedicated fixture is enabled.

The ordinary `npm run test:ci` still skips these optional local tests unless
`PG_INTEGRATION_DATABASE_URL` is supplied. The hosted `CI / pg-integration` job
already supplies its disposable service and requires the tests; its workflow
and assertions are unchanged.

## CodeQL checks

The advanced CodeQL workflow has two independent, stable contexts:

- `CodeQL / Analyze (javascript-typescript)`
- `CodeQL / Analyze (actions)`

Both run on pull requests and pushes to `main`, on manual dispatch, and on the
weekly schedule. Both are required by the desired branch policy. A green workflow
run is evidence for that revision; it is not proof that the repository's default
setup, ruleset, or alert inventory is configured correctly. Those are external
GitHub settings and must be inspected by an authorized operator.

The check is green when the analysis succeeds, whether or not GitHub accepts the
upload. On 2026-10-10 the repo was private on a free plan for about an hour, and
code scanning was switched off: every upload got a 403, the check went red, and
Railway cancelled every rollout. Since then the analysis runs with `upload: never`, and
a separate `continue-on-error` step tries the upload. That step resumes on its
own when code scanning is available again. Each run also keeps its SARIF as a
`codeql-sarif-*` artifact for 7 days, best effort, so a full storage quota
cannot redden the check. A red upload step inside a green check
means code scanning is still off. Check it with
`gh api repos/Timehue/ShinobiX/code-scanning/default-setup`.

If production Python is added outside the excluded offline script area, add a
Python analysis deliberately and migrate branch protection only after its check
context has completed successfully at least once.

## Build reuse and evidence retention

CI builds the server and client once, packages each output as a tar archive, and
records a SHA-256 sidecar. Artifact consumers verify the digest before running.
The names bind revision, run, and run attempt:

- `server-dist-${{ github.sha }}-${{ github.run_id }}-${{ github.run_attempt }}`
- `client-dist-${{ github.sha }}-${{ github.run_id }}-${{ github.run_attempt }}`
- `release-dist-${{ github.sha }}-${{ github.run_id }}-${{ github.run_attempt }}`

Build artifacts are retained for 14 days. Every split, internal, and aggregate
job uploads an always-produced evidence bundle named
`evidence-<job>-${{ github.sha }}-${{ github.run_id }}-${{ github.run_attempt }}`
for 14 days. Combat shards use
`evidence-e2e-combat-<shard>-${{ github.sha }}-${{ github.run_id }}-${{ github.run_attempt }}`.
The stable combat aggregate uses
`evidence-e2e-combat-aggregate-${{ github.sha }}-${{ github.run_id }}-${{ github.run_attempt }}`.
Dependency jobs run with `always()` and explicit upstream-result guards, so an
upstream red becomes an explicit downstream red with retained provenance instead
of silently skipping the required context.
Browser evidence includes the relevant Playwright reports and `test-results`;
Warfront additionally retains the repository-root
`.playwright-mcp/aaa-adaptive`. Combat retains its layout captures. Evidence
upload does not turn a failed test into a pass.

Fourteen-day Actions retention is a triage window, not a release archive or a
backup. Evidence needed for an incident, release decision, or audit must be copied
to the approved durable evidence store before expiry, without credentials or
player data.

## Triage procedure

1. Confirm the exact SHA and run attempt. Do not combine steps from different
   attempts or treat a superseded/cancelled run as green.
2. Open the first failed required job and verify that its test command produced a
   non-zero test count and a final summary. A timeout or missing summary is the
   primary failure, even when earlier steps were green.
3. Download that job's evidence bundle. For artifact-consuming jobs, also verify
   that the expected server/client archive and SHA-256 sidecar exist.
4. Reproduce with the command printed by the failed step, using the Node
   version pinned in `.nvmrc` and the locked install for that package. Do not
   weaken, skip, or silently move the failing gate.
5. For browser failures, inspect the Playwright report, trace, screenshots, video
   when present, and the job-specific layout evidence before changing a baseline.
   Snapshot regeneration requires a diagnosed, intentional UI change.
6. For an apparent runner or network failure, rerun the failed job as a new run
   attempt and retain both attempts. Repeated infrastructure failures still need
   a workflow fix; they are not a product pass. **On `main`, a green rerun does
   deploy.** Railway builds the `railway-deploy` branch, and the `Railway deploy
   branch` workflow runs on every CI completion on `main`, reruns included,
   publishing the newest green main commit that is newer than what is deployed.
   While main's tip is red, that workflow fails with `main is not green;
   production is behind`. If production is still behind after a green run, run
   the workflow manually on `main` with `pin` **unchecked** (a pinned manual run
   is a rollback and pauses automatic deploys). `/health` reports the
   `railway-deploy` commit, whose `Railway-Deploy-Source:` trailer names the main
   commit it serves. Confirm with `curl -fsS https://shinobijourney.com/health`. `Post-deploy health` runs only when Railway posts a
   deployment status, so a skipped rollout never starts it. Without the
   `HEALTH_DEEP_TOKEN` secret it checks only the public `/health` (commit and
   `ok`) against `PRODUCTION_URL` or, by default, `https://shinobijourney.com`,
   and warns that the deep storage check was skipped.
7. After a fix, require the entire affected stable check to finish. Use the
   compatibility aggregate only as migration protection, never as evidence that
   an omitted split job ran.

Useful read-only commands for an authorized GitHub session are:

```text
gh run list --workflow CI --limit 20
gh run view <run-id> --log-failed
gh run download <run-id> --dir <empty-evidence-directory>
```

## Time-budget policy

Every ordinary job has a hard timeout below 36 minutes, and
`scripts/ci-workflow-contract.test.mjs` fails on any that is not. Each timeout is
a ceiling, not a target. If a required job nears its ceiling, split or shard the
work and preserve coverage; do not restore the old 45-minute serial job or raise
a timeout without a measured, documented reason.

`e2e-warfront` moved from 20 to 29 minutes on 2026-09-09 under that rule. Its
measurement: green runs took 14m09s and 16m50s, and the run that carried the
change took 19m09s, leaving 51 seconds under the old ceiling. Within it,
`model-resource-lifecycle.spec.ts` costs 170s, 208s and 218s across those runs
on `desktop` and `phone` because every one of its ~40 samples is gated on eight
rendered frames of eight skinned rigs, so its budget is 360s rather than 180s.
Both numbers are ceilings over a rising measurement, not targets; if the spec
passes ~250s again, shard or reduce its cycles rather than raise them further.

The bound itself was 30 minutes until 2026-09-04, when both npm audit steps
gained a three-attempt retry. One failing attempt can spend about 5 minutes in
npm's own retrying, so `server-build-security` went from 15 to 30 minutes and
`client-quality` from 20 to 35, and the bound moved to 36 to fit them. The
responsive shards and `e2e-village-stores` have since reached 35 for the measured
reasons recorded under [Stable CI checks](#stable-ci-checks). The root test
shards, the combat shards, and `e2e_warfront_matrix` remain at 29. The Warfront
aggregate uses 5 minutes, like the other browser aggregates.

The compatibility aggregate and the responsive and combat aggregates are
intentionally short, at 5 minutes, because they only read upstream results. The
internal artifact join has 20 minutes because it downloads, verifies,
repackages, and uploads both build outputs. Staging/database capacity, restore,
and multi-human exercises remain operator gates outside this credential-free
workflow and must not be inferred from the local concurrency smoke.

## Required-check rollout

1. Land the split workflow while retaining `CI / test-build`.
2. On a pull request, verify that every split context in
   [Stable CI checks](#stable-ci-checks) and both CodeQL contexts appear and
   complete with their exact documented names.
3. Add the new contexts to the `main` protection rule while retaining
   `CI / test-build`. Do not add a context before GitHub has observed it, or pull
   requests can remain stuck at “Expected”.
4. Require the branch to be up to date, and observe at least one normal pull
   request and one `main` run through the new policy.
5. Remove `CI / test-build` from the required list only after the split contexts
   are proven stable, and only after adding `CI / pg-integration`, which is
   required solely through it today. The compatibility job can be removed in a
   later reviewed workflow change.
6. Record the ruleset/protection identifier, operator, date, and resulting exact
   required contexts in [`required-branch-protection.md`](operations/required-branch-protection.md).

## Required-check rollback

If the migration itself blocks merges because a context was renamed, never
emitted, or wired incorrectly, keep or restore `CI / test-build`, remove only the
broken new context from the external required list, repair the workflow, obtain a
real green run, and repeat the rollout. Do not remove a required context merely
because its underlying tests fail.

If the split workflow must be reverted, revert workflow and protection changes as
one coordinated operation so `main` is never left requiring a context that no
workflow emits. Emergency administrator bypass is reserved for repository
recovery, must be narrowly scoped, and must be recorded. It is not a substitute
for green evidence.
