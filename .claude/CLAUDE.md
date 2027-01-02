# CLAUDE.md

ShinobiX / "Shinobi Journey" — a shinobi RPG browser game. React 19 + Vite SPA
frontend, a set of `(req, res)` TypeScript handlers for the API, and
Supabase (Postgres) for storage. The handlers run under a single Express server
(`server.ts` → `dist/server.js`) that serves both the API and the SPA on one
port — deployed on Railway (Docker), the **only** host. (Vercel and cPanel are
both retired; the handlers keep the shape they were first written in for Vercel.)

## Architecture

- **`api/`** — the backend. Each `*.ts` file is one endpoint. Ranked lives in
  **root-level files**, not a folder: `api/ranked-season.ts` + the
  `api/_ranked-*.ts` helpers (there is no `api/ranked-queue/` directory).
- **Underscore-prefixed files in `api/` are shared helpers, NOT routes** —
  `_auth.ts`, `_utils.ts` (CORS, etc.), `_storage.ts`, `_ratelimit.ts`,
  `_lock.ts`, `_text-moderation.ts`, `_player-ips.ts`, and the `_*-validate.ts`
  validators. Import from these; don't add a route file starting with `_`.
- **`server.ts`** (repo root) — the Express server (Railway). Its
  `server-api-routes.ts` registration module imports the `api/**` handlers unchanged;
  the server's route adapter registers each on **both** the bare path and
  the `/api`-prefixed path (a harmless holdover from the retired cPanel host). It
  also serves the React SPA static build and provides `/health` and `/restart`.
  Compiles to `dist/server.js`.
- **`scripts/app.js`** (CommonJS) — local-run entry point only
  (`npm start`/`npm run dev`); Railway runs `node dist/server.js` directly. It
  loads `.env`, applies a Supabase DNS/IPv4 workaround left over from cPanel, then
  `require('./dist/server.js')`.
- **`shinobij.client/`** — React 19 + TypeScript + Vite SPA. `src/main.tsx` →
  `src/App.tsx`. `authFetch.ts` wraps authenticated API calls; `fingerprint.ts`
  produces the `x-client-fp` header.
- **Storage** — Supabase Postgres via `@supabase/supabase-js` (and `pg`). Schema in
  `supabase-migrations/supabase-schema.sql`. `api/_storage.ts` uses a direct `pg` pool when
  `DATABASE_URL` is set (Railway), the Supabase REST API otherwise, and an
  isolated in-memory store under `SHINOBIX_QA_MEMORY_KV=1` (tests only). Every
  key — `save:*` and `shared:images*` included — lives in the one `kv_store`
  table, so `saveStoreKind` is always `'base-store'` (`'memory-qa'` under the QA
  harness). The old cPanel disk overlay is gone (`docs/RETIRE_CPANEL_RUNBOOK.md`):
  `DISK_KV_DIR`, `KV_PROXY_URL` and `REQUIRE_DISK_OVERLAY` only log a boot
  warning, and `kv-backup.mjs` refuses to restore a pre-cutover backup whose
  saves lived on the overlay. `docs/archive/` holds historical migration notes, not current plans.
- **`scripts/`** — build/test tooling (incl. `run-tests.mjs`, the test auto-discoverer
  described under Conventions) plus one-off migration and balance-simulation scripts.
  Notably `gen-story-pdf.mjs` (+ `_story-pdf-build.py`): render the whole story
  (chapters/interludes/road events) to a review PDF from the LIVE data —
  `node --import tsx scripts/gen-story-pdf.mjs [out.pdf]` (needs `pip install reportlab`).
- **`docs/`** — design and security references. See
  **`docs/auth-and-anti-cheat-patterns.md`** for the token-first auth model and the
  server-minted single-use token pattern for client-reported rewards.
- **`*.slnx`, `*.esproj`** — Visual Studio solution scaffolding (client project only); not the runtime. (The unused `ShinobiJ.Server/` .NET WeatherForecast stub — which also exposed unauthenticated API mirrors — was removed 2026-06.)

## Deployment

**Railway is the sole live/production host.** It runs the Express server
(`dist/server.js`) serving the API **and** the React SPA on one port, plus the
in-process daily snapshot cron.

- **Railway** (`railway.json` → `Dockerfile`) — `node dist/server.js`. The Docker
  build runs `npm run build` fresh (server + client) on every push to `main`, so
  it **self-builds from source** — committed `dist/` is NOT used. Health check
  `/health`. **Do not commit `dist/`** — it is served by no one, and a source
  rebuild churns ~600 files on line-endings alone.
- **Railway follows the `railway-deploy` branch, not `main`** (since 2026-10-26).
  The tree is ~10.5 GB (`docs/screenshots` alone is 8.4 GB) and Railway's
  builder could not fetch a snapshot that large: every build failed with
  `failed to fetch snapshot`. `railway-deploy` is the same commit as `main` with
  the folders `.dockerignore` already excludes removed, so the image is
  identical. `.github/workflows/railway-deploy-branch.yml` rebuilds it with
  `scripts/refresh-railway-deploy-branch.sh` after every CI run on `main`,
  publishing the newest green main commit. A revert merged into `main` needs
  nothing extra: its green CI publishes it. A **manual** run (Actions tab) is a
  rollback to the main commit it names and is **pinned by default**: automatic
  deploys then pause, with a warning on every run, until a manual run with `pin`
  unchecked. Use an unpinned manual run just to republish. **Never commit to
  `railway-deploy`** (it is force-pushed). If you add a large folder to
  `.dockerignore`, add it to `DROP` in that script too. The real fix is keeping
  the review evidence out of git; until then this branch is why deploys work.

**Do not add `vercel.json`**, Vercel routes, builds, env, cron, or runtime
settings back to this repo (`scripts/verify-dist.mjs` fails on a `vercel.json`).
If a retired Vercel project starts reporting GitHub statuses again, disconnect
or delete that project outside the repo instead.

There is **no folder-convention auto-routing** — every `api/**` handler must be
imported and `route()`-registered in `server-api-routes.ts`, or it is
unreachable. `scripts/server-routes.test.ts` enforces this both ways
(client call ↔ registration, and handler file ↔ wiring).

## Conventions

- Handlers default-export a `(req, res)` function (almost always `async function handler`) and check `req.method` directly (`GET`/`POST`/`DELETE`/`OPTIONS`); return early on `OPTIONS`.
- Handler req/res types come from the local shim `api/_vercel.d.ts` (`import type` only, no runtime dependency). **New code uses `ApiRequest` / `ApiResponse`**; they are aliases of the `VercelRequest` / `VercelResponse` names that existing handlers import, so the two mix freely. Don't mass-rename the existing imports.
- CORS lives in `api/_utils.ts` `cors()`; the Express server in `server.ts`
  mirrors the same origin allowlist and headers — **keep the two in sync** when
  changing allowed origins or custom headers (`x-admin-password`,
  `x-player-password`, `x-player-name`, `x-kv-token`, `x-client-fp`).
- Tests are colocated as `*.test.ts` next to the code under test and run with the
  built-in `node:test` runner via `tsx`. **`scripts/run-tests.mjs`** (the `test`
  script) **auto-discovers** them: it scans `api/`, `scripts/`, `shared/`,
  `shinobij.client/src/`, and `shinobij.client/scripts/` recursively for
  `*.test.{ts,mjs,cjs}` (skipping `node_modules/` and `dist/`), so a test
  colocated under one of those five roots runs with **no registration step**. Note
  each root is resolved from the repo root, so `shinobij.client/scripts` must be
  spelled out — a bare `scripts` means the repo-root one only. A test file
  **outside** those roots is invisible to the runner unless it is named in the
  short explicit list at the top of that script. Put new tests under a scan
  root, or they silently never run.
- **`*.pg-integration.test.ts` files run against a real Postgres** and skip
  unless `PG_INTEGRATION_DATABASE_URL` names a throwaway database, so `npm test`
  reports them as skipped. `CI / pg-integration` (a `postgres:16` service
  container, with `PG_INTEGRATION_REQUIRED=1` so a skip fails the job) runs
  **only the files named** in `.github/workflows/ci.yml` and
  `scripts/test-with-postgres.mjs`: `api/_storage-compare-set-many.pg-integration.test.ts`
  and `scripts/kv-backup.pg-integration.test.mjs` (the backup export/restore SQL). Put
  new real-Postgres tests in one of those files, or add a new file to both places;
  otherwise CI never runs it. Use it for any storage behaviour the `pg.Pool`
  shim tests cannot prove.
- **The Node version lives in exactly one file: `.nvmrc`** (currently `24.21.0`).
  Every workflow reads it through `node-version-file`, `scripts/run-tests.mjs`
  reads it to warn when your local major differs, and the Dockerfile repeats it
  as a literal only because a `FROM` line cannot read a file — a repetition
  `scripts/check-deployment-config.test.mjs` fails on if the two ever disagree.
  `scripts/ci-workflow-contract.test.mjs` fails on any workflow that hardcodes a
  version instead. **A Node bump means editing `.nvmrc` and both Dockerfile
  stages in one commit**, and nothing else.
- **A test FILE going red with every subtest green** (`✖ api/x.test.ts` + the bare
  `'test failed'` at `1:1`) means the child process exited non-zero, not that a test
  failed. The runner prints `child process exited with code N (0xHEX)` under it;
  a code in the `0xC0000000` range is a native node.exe crash. That crash is real
  and was reproduced in 2026-09 over 500+ instrumented runs, but it is **upstream,
  Windows-only, and rare**: roughly 1 run in 700, only under heavy parallel load
  (nodejs/node#62991 for 24.15.0 specifically, #56645 for the libuv abort).
  **Linux is unaffected, so CI and Railway never see it.** A clean run disproves
  nothing — 11,515 of 11,515 passed on Windows on 2026-09-19. Read the printed
  exit code first, and do not "fix" the test file.
- Frontend conventions (the App.tsx drain rule and its line-budget ratchet) live
  in `shinobij.client/CLAUDE.md`, loaded when working under that directory.

## Security & Anti-Cheat

Full details in `docs/auth-and-anti-cheat-patterns.md`. The load-bearing invariants:

- **Auth is token-first.** A 24h HMAC session token (minted by `/api/player-auth`,
  requires `SESSION_SECRET`) is the preferred credential; the password is the
  fallback. The client (`shinobij.client/src/authFetch.ts`) must **not persist the
  plaintext password once a token exists**, and must keep working when the server
  issues no token (`SESSION_SECRET` unset). Online login always mints a fresh
  token, so the worst failure is a re-login, never a lockout.
- **Some accounts have no password at all** — Google sign-in
  (`api/_google-auth.ts`, `api/auth/google/*`) and guest play. They are extra
  doors to the same slug-keyed account, not a second identity system. Two rules
  follow: every password comparison must **fail closed** on a missing
  `hash`/`salt` (see the explicit guard in `verifyAgainst`, and do not reduce it
  to optional chaining), and those accounts must be **refused at creation** when
  `SESSION_SECRET` is unset, since they would have no way back in. Guests are
  reclaimed after 14 days by `api/cron/_guest-sweep.ts`, which rotates the
  session epoch rather than deleting it.
- **Never trust the client for rewards/currency/XP/outcomes.** Recompute them
  server-side, or gate them on a **server-minted, single-use token**: a `*-start`
  endpoint mints a token (daily cap, reward params *sealed in*), and the report
  endpoint requires it, atomically deletes it on use, and pays out from the sealed
  values — not the client body. Examples: `expedition-start` → `report-pet-event`
  (pet expeditions), `raid-start` → `report-ai-fight` (AI raids). PvP cross-validates
  the real `PvpSession` instead.
- **Shared-state read-modify-write** (treasury, seal pool, bank, territory) goes
  through `withKvLock` (`api/_lock.ts`) with `{ failClosed: true }` for currency
  paths, locking the **shared resource** key — not just the actor's `save:`.
- **Every player-save write commits through `commitPlayerSaveRecord`**
  (`api/save/_commit-player-save.ts`), directly (`commitPlayerSave`,
  `commitPlayerSaveExact`) or via `mutatePlayerSave` / `writeVersionedPlayerSave`
  / `writeSaveProjected`. A write that moves currency commits the
  `ledger:currency:<name>` row in the SAME transaction (`kv.compareSetMany`);
  never `store.compareSet` / `kv.set` a `save:<player>` key yourself. The raw-write
  ratchet (`api/save/_versioned-save-writes.test.ts`) and the runtime guard
  (`api/_save-write-guard.ts`) catch it. Sequence and gates:
  `docs/runbooks/currency-ledger-cutover.md`.

## Hard Rules

- Never name, cite or describe another shinobi browser game anywhere in this
  repository, including stand-ins. `AGENTS.md` has the full rule, and
  `scripts/ip-hygiene.test.mjs` enforces it.
- Do not rewrite large systems unless explicitly asked. Prefer small, incremental changes.
- Do not change Supabase schema, SQL migration files, or storage structure without approval.
- Do not modify auth, password, admin, rate-limit, or IP-tracking logic without explaining the risk first.
- Keep player auth **token-first**: never reintroduce durable plaintext-password storage on the client, and never break the no-token (`SESSION_SECRET` unset) fallback path.
- A new client-reported reward/currency endpoint must be **server-authoritative** — recompute the reward, or use the mint-token pattern (see `docs/auth-and-anti-cheat-patterns.md`); never pay out from client-supplied amounts/outcomes.
- Do not remove Railway support when changing API handlers.
- When adding a new API endpoint, you must BOTH create the `api/**` handler AND
  import + `route()`-register it in `server-api-routes.ts` — there is no auto-routing, so an
  unregistered handler is unreachable.
- **Do NOT commit `dist/`.** Railway self-builds from source on every push to
  `main`, so a committed `dist/` is served by no one, and a source rebuild only
  churns it on line-endings.
- Keep CORS headers in `api/_utils.ts` and `server.ts` synchronized.
- **Do not commit bulk review evidence** (screenshots, renders, audit dumps) to
  `docs/screenshots/`, `docs/evidence/` or `docs/audits/`. Those folders once held 9 GB
  and were cleared out of the tree (the sparse checkouts in
  `ci.yml` and the `railway-deploy` branch exist only because of them). Write
  evidence to the gitignored `.ci-evidence/` and attach what a reviewer needs to
  the PR. The `Evidence size guard` workflow fails a PR that adds more than 20
  files or any image/video there. `npm run check:pet-shape-review` checks every
  pet's asset and renderer hashes against its review receipt; it re-hashes the
  cited captures only with `--verify-evidence`, and they are not kept in git.
  `client-quality` and the `server-contracts` shards check out
  without `docs/screenshots` and `docs/evidence`, so a test that starts reading
  those fails there; read it from `docs/audits` or ship the data elsewhere.
- Do not commit secrets, API keys, Supabase service keys, passwords, or `.env` contents.
- Always run the relevant tests before saying a task is complete.
- For frontend changes, run `npm run lint` inside `shinobij.client/`.
- For backend/API changes, run `npm test` from the repo root.
- **For any change to a SCREEN or COMPONENT, run the two e2e suites CI gates on.**
  Root `npm test` is `node:test` only — it never opens a browser — so a change
  that lints, typechecks and passes 6,300 unit tests can still redden CI. That
  is not hypothetical: it is how a pet-duel branch reached `main` in 2026-08 and
  failed the release gate on a screen it never touched. Both run from
  `shinobij.client/`, and both need a **client build first** (CI runs the root
  `npm run build` ahead of them) plus browsers once via
  `npm run test:e2e:install`:
  - `npm run test:e2e` — the cross-browser responsive + accessibility smoke
    (`e2e/`, 5 browser projects). It has grown to ~2,000 cases: **~37 min
    locally** (measured 2026-09-27 on Windows: 1,330 passed, ~700 skipped by
    project); CI splits it across 5 shards. For a narrow change, run the
    affected specs first (see below).
  - `npm run test:e2e:combat-layout` — the combat layout / jutsu-arming matrix
    (`e2e-live/combat-layout-matrix.spec.ts`). **30–50 min locally**, depending
    on what else is running (measured 2026-09-10) — budget for it; it is much
    slower than its CI wall time suggests. It starts
    `node ../dist/server.js`, so it needs `npm run build:server` as well as the
    client build. Run it as
    `COMBAT_LAYOUT_CAPTURE_PHASE=after COMBAT_LAYOUT_STRICT=1 npm run
    test:e2e:combat-layout`; without those two you are running a laxer check
    than the gate does.

  For a narrow change, `npx playwright test <spec> --project=<name>` is seconds
  rather than minutes and is enough to clear a specific suspicion — but only the
  full suites match what CI will actually say.

  **The e2e suites run with Reduce Motion on** (`use.contextOptions.reducedMotion:
  'reduce'`; a bare top-level `reducedMotion` key is silently ignored by
  Playwright, and `scripts/playwright-context-options.test.mjs` fails on one). In
  this app that selects the lite presentation: `html.lite-fx`, no WebGL
  backdrops, trimmed combat VFX, and cinematics hidden or jumped to their end.
  A spec that certifies motion itself must opt out with
  `test.use({ contextOptions: { reducedMotion: 'no-preference' } })`, as the
  Awakening Stone cinematic and the mobile UI gallery capture do. The visual
  suite and warfront run full motion.

  Two things that will stop you before any test runs, both verified 2026-08-16:
  - **Delete `shinobij.client/.playwright-dist-*` between runs.** The preview
    harness refuses to overwrite its own snapshot ("Refusing to overwrite
    pre-existing immutable snapshot"), so a previous run's leftover makes the
    webServer fail to start and every spec reports as failed without executing.
    It is gitignored, so `rm -rf shinobij.client/.playwright-dist-*` is free.
  - **WebKit DOES run here now** (re-verified 2026-08-17, Playwright 1.61.1 /
    WebKit 26.5). This entry used to say the opposite — `browserType.launch:
    Target page, context or browser has been closed` on every webkit project —
    and that stale note cost real money: two consecutive `main` CI failures were
    webkit-only regressions that nobody reproduced locally because everyone
    believed webkit was unlaunchable. **Run webkit before pushing anything that
    touches combat layout**; it is the browser CI fails on:
    ```bash
    npx playwright test --config=playwright.combat-layout.config.ts --project=webkit-layout
    ```
    It is minutes, not seconds: on Windows, WebKit takes 2–8 min for the Solo
    matrix and 4–11 for the Tower sweep, far slower than Linux CI (see the
    comments on `layoutRetryBudget` and the Tower test). That is still no excuse
    for shipping blind. If webkit ever does fail to launch again, re-check this
    before believing it — the failure below is far more common and looks
    identical.
  - **A leftover preview server masquerades as a browser failure.** The harness
    dies with `http://127.0.0.1:<port>/health is already used` before a single
    spec executes — which reads exactly like a catastrophic browser regression.
    Since 2026-08-20 the local ports are **per-worktree** (derived in
    `shinobij.client/e2e-ports.ts`; the runner prints `[e2e] ... server port
    NNNN for this worktree` at startup — CI keeps the fixed
    4173/4183/4174/4176), so a
    sibling session's run can no longer hold your port. A held port therefore
    means a process from **this** worktree. Before killing it, check its start
    time — a process that started minutes ago is probably a live run (yours or
    a sibling agent's in this same worktree), not an orphan; killing it made a
    live run's tests reconnect to the wrong server on 2026-08-20:
    ```bash
    netstat -ano | grep ":<port>.*LISTENING"   # note the PID, then:
    powershell -Command "Get-Process -Id <PID> | Select-Object StartTime, Path"
    ```
    Stop-Process only if it predates every run you know about; otherwise wait
    for the live run to finish (or override with `COMBAT_LAYOUT_PORT` /
    `PLAYWRIGHT_PORT` / `LIVE_E2E_PORT` / `VISUAL_E2E_PORT` /
    `WARFRONT_E2E_PORT` / `ADAPTIVE_DPR_E2E_PORT`).

  **These are flaky under load.** A single red e2e is not yet a regression: check
  whether the same spec passes on the other browser projects in that run, and
  re-run it locally before reverting anything. Two consecutive `main` runs in
  2026-08 failed on two *different* unrelated specs, and the first one passed on
  re-run. Read the failing assertion before believing the failure is yours.
  CI also runs `test:e2e:warfront` and every live Express journey named in the
  `e2e-village-stores` job of `.github/workflows/ci.yml` (economy, Academy,
  routes, recovery, PvP, fieldwork, Exchange/war, two-client sector presence
  and the Hollow Gate pet duel, among others), plus the mission board and world
  event journeys in its `e2e-missions` job. Any other `test:e2e:live` case and
  `:visual` are local checks; run them when touching what they cover.

## Refactoring Rules

- Preserve existing behavior unless the task explicitly asks for a behavior change.
- Keep old function signatures as wrappers when extracting logic.
- After refactoring, summarize:
  - what changed
  - what stayed compatible
  - what tests were run
  - any files that need manual deployment attention

## Game-Specific Priorities

- Shinobi Journey is a live browser RPG project, so avoid changes that break existing player saves.
- Be careful with balance-sensitive systems: jutsu, bloodlines, pets, PvP, ranked queue, village guard, missions, professions, inventory, and premium currency.
- Do not change reward rates, rarity odds, combat formulas, cooldowns, AP costs, or currency payouts unless explicitly asked.
- When changing UI, preserve mobile responsiveness and avoid overlapping side panels.
- When changing battle logic, verify AP costs, targeting, cooldowns, damage tags, and turn resolution.
