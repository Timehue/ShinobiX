# Cleanup, refactor and performance plan (2026-12-12)

Scope: the whole repo at `main` 53ec23594e. About 3,700 source files and 2,600 test files.
Every finding below was read from source. Nothing was load-tested. Each wave ships as
its own small PR and passes the normal gates before it merges (root `npm test`, client
lint, the e2e suites for any screen change, and the size gates in
`scripts/check-build-size.mjs`).

Ground rules from CLAUDE.md that apply to every wave:

- no change to behaviour, balance, rewards, cooldowns, schema or storage layout;
- anything touching auth, rate limits, IP tracking or currency locks gets a written
  risk note and an owner yes **before** it is built;
- big files are split by **verbatim moves**, keeping the old export names as re-exports.

---

## Wave 0: dead code, done in this PR

Found with two throwaway scans (an import-graph walk and an unused-export walk). Each
hit was then confirmed by hand with `git grep -w`.

**Removed: 29 unused exports** in 26 files, -113 lines. Each one is named only by its
own declaration anywhere in the repo (code, tests, scripts and docs). They are helpers,
aliases and display constants, for example `groundEffectKind`, `catacombsBossTile`,
`clanOwnedTerritories`, `isFriend`/`isFollowing`, `mirrorPetTile`, `livingActors` and
`HOLLOW_GATE_SERVER_DEPTH`. The PvE-only gear comment that sat on the removed
`PVE_BONUS_FIELDS` was kept and now documents `DerivedPveBonuses`.

## Wave 1: unused code that may be hiding a bug (owner rulings needed)

These are also referenced only by their own declaration. Deleting them would hide a
possibly broken feature, so each needs a call: **wire it back in, or delete it.**

| Symbol | File | Why it matters |
|---|---|---|
| `mintRankedMatchToken` | `api/_ranked-match-token.ts:244` | The ranked match token is never minted. Check what the consumer accepts. |
| `petPveHpMult`, `petAlphaBond` | `shinobij.client/src/lib/profession-mastery.ts:267-270` | Profession-mastery pet bonuses are never applied on the client. Is the server authoritative? |
| `turnInInfilCaches`, `INFIL_CACHE_ITEM_IDS` | `shinobij.client/src/lib/hush-infiltration-api.ts` | The client never calls the Anbu cache turn-in. Can players turn caches in at all? |
| `CLAN_EXCHANGE_WEEKLY_CAP` | `api/clan/_exchange.ts:8` | A weekly cap that nothing enforces. |
| `canActAsClanLeadership` | `api/clan/war/_storage.ts:219` | A clan-war permission helper that nothing calls. |
| `SEASON_REWARDED_PREFIX` | `api/cron/_ranked-season.ts:79` | Its comment calls it the double-payout marker, and no code writes it. |
| `clearTravelLease` | `api/_realtime/travel-lease.ts:308` | Leases may only ever expire by TTL. |
| `postClanTerritoryAssignment` | `shinobij.client/src/lib/player-api.ts:355` | The client caller is gone; check the server route. |
| `visitFirstPactAftermathForPlayer`, `raisedBossHoldProof`, `storyKageTransformation`, `ROLL_WR_WEIGHT`, `QUEST_SITE_TOOL_SLOT`, `HILL_DEPOSIT_NODE`, `WAR_BATTLE_RECEIPT_TTL_SEC`, `fetchBattleLockStatus` | various | Gameplay-adjacent; each one wants a quick look before it goes. |
| `stop*` NPC drivers, `reset*ForTest`, `__testing` | `api/_npc-*.ts` and others | Shutdown and test hooks with no caller. Keep them if graceful shutdown is planned, otherwise delete. |
| `TEBEX_STATUS_REFUND`, `TEBEX_STATUS_CHARGEBACK` | `api/tebex/_webhook-core.ts` | Payments: are refunds and chargebacks actually handled? |

Also found: 377 exports used **only by tests**, about 2,800 exports used only inside their
own file (the `export` keyword can go), and about 1,850 used by tests plus their own
file. The scan scripts can be rerun to list them. They are low value apart from shrinking
the public surface, so do them opportunistically while touching those files.

## Wave 2: retired files (owner ruling needed)

- **`shinobij.client/src/screens/FirstPact.tsx` (343 KB) is retired from the game.** App
  loads `screens/FirstPactJourney.tsx`. The old screen is reached only from
  `firstpactpreview.html`, three source-pin tests, `e2e/gamepad-navigation.spec.ts` and
  about 8 capture scripts, and it drags along `first-pact-interiors.ts` and
  `first-pact-interior-render.ts`. Before deleting, check whether the preview page
  is still used as a review stage (the Make Model review uses a First Pact slipway house).
- **21 QA and preview pages** (`*preview.tsx`, `*-qa.tsx`, `towerfx`, `iconsheet` …, 168 KB)
  are reached only through their `*.html` dev entries. They are tooling, not dead, but
  each one should either have a script that opens it or be removed.
- **207 scripts** in `scripts/` and `shinobij.client/scripts/` are named by no
  package.json script, workflow, doc or other code: one-off art bakers, rig repairs,
  QA probes. Proposal: move them to `scripts/archive/` (git history keeps them), or
  delete the ones whose output already shipped.

## Wave 3: quick performance wins (small, low risk)

| # | Change | Where | Impact |
|---|---|---|---|
| 3.1 | Move `PET_CRIT_MULT` (= 1.85) into a tiny module. StoryBoss imports the whole 178 KB pet battle sim for this one constant. | `screens/StoryBoss.tsx:9`, `lib/pet-battle-sim.ts:601` | Smaller Story Hall chunk |
| 3.2 | Load `countChronicleCards` with a dynamic import inside the Travelers-Codex accept handler. WorldMap statically pulls the 295 KB Chronicle catalog. Same for `STARTING_LIFE_POINTS` in `ClanWarManual.tsx:2`. | `screens/WorldMap.tsx:134` | Smaller World Map chunk |
| 3.3 | `use-shared-resource-nodes` polls every 5s on a raw `setInterval`, even in a hidden tab. Switch it to `visiblePoll`. | `lib/use-shared-resource-nodes.ts:32` | Server load, battery |
| 3.4 | Chat moderation compiles one RegExp per blocklist term on **every** message. Compile them once at module load. | `api/_text-moderation.ts:236,244,248,290,406` | CPU per chat line |
| 3.5 | World-state GET re-dispatches war and territory lock writes and `settleVillageWar` on every poll inside the 3s cache window, and re-hashes the ETag each time. Add an in-flight set and cache the payload with its ETag. | `api/world-state.ts:2074-2137,2172` | Lock storms when a war ends |
| 3.6 | Save GET runs two reads one after the other. Use `Promise.all`. | `api/save/[name].ts:829,840` | Latency |
| 3.7 | Clan-war poll stringifies the whole cache twice per tick. Compare a revision instead. | `App.tsx:1089-1092` | Client CPU |
| 3.8 | The idle-vitals 1s interval is rebuilt on 13 dependencies. Read them through a ref. | `App.tsx:3302-3310` | Client CPU |
| 3.9 | `pvp/move.ts` releases its lock only through `finish*()`, so a throw holds it for the 3s TTL. Wrap it in try/finally. | `api/pvp/move.ts:1708-1752` | Reliability |
| 3.10 | Short caches (2-3s) for the guard list and clan-boss standings, which rescan a prefix on every request. | `api/village-guard/list.ts:23`, `api/clan-boss/get.ts:47` | DB load |

Measure 3.1 and 3.2 with the production-env build and `check-build-size.mjs` before
claiming bytes.

**Wave 3 outcome (2026-12-12):**

- **Done:** 3.1 (`lib/pet-crit.ts`), 3.2 (count loaded on demand; `STARTING_LIFE_POINTS`
  moved to `shared/chronicle-life-points.ts` and re-exported), 3.4, 3.5 (one repair in
  flight per row, via `repairOnce`), 3.6 and 3.9.
- **Dropped on inspection:**
  - 3.3: the hook already returns before fetching while `document.hidden`, so a hidden
    tab costs a timer wake and no request.
  - 3.7 and 3.8: a 30s stringify of a small cache, and a cheap 1s timer rebuild. Not
    worth the churn.
  - 3.10: neither endpoint is polled. ClanHall re-fetches the guard list right after
    `guardQueued` changes and expects to see the new guard. The clan-boss read order is
    a documented consistency choice.

## Wave 4: render performance on the busiest screens

- **WorldMap re-renders the whole 4,900-line component every 5s** (`setMapClockTick`,
  `WorldMap.tsx:2566`) and every 15s (`roamBossTick`, `:901`). Move the clock readers into
  small child components that use `shared-now-store`, or memoize the marker layer.
- **FirstPactJourney / FirstPact NPC wander** sets state every 360 ms and re-renders the whole
  screen. Move NPC state and its JSX into a `<NpcLayer>` that hands the parent a ref.
- **SectorMap `RestoredRuins`** rebuilds every `<img>` every 5s. Memoize by restoration phase.
- **AdminPanel** (admin only): wrap `getAllJutsus`, the bloodline filter and
  `mergeBuiltinMissions` in `useMemo` (`:1727,1771,1865`), and lazy-load its separate panels.

Each needs the e2e smoke run for the screen, plus webkit for anything near combat layout.

**Wave 4 outcome (2026-12-12), measured rather than assumed:**

- **The idle World Map is cheap.** A Playwright run on chromium-mobile with the CPU
  throttled 4× read 600-740 ms of script per idle minute (about 1% of one core) and **no
  long tasks** (nothing at or above 50 ms) across three runs. The 5s clock tick was
  already a deliberate cut from 1s. Splitting the 4,900-line component to isolate it is
  not justified on performance grounds; do it later only as part of the Wave 6 refactor.
- **Done:** the 15s roaming-boss tick now re-renders the map only when the boss changes
  sector. The in-sector presence gate reads the clock at render, and the 5s tick already
  covers it. AdminPanel memoizes `getAllJutsus` and `mergeBuiltinMissions`.
- **Dropped:**
  - The 360 ms NPC re-render lives only in the retired `FirstPact.tsx`. The live
    `FirstPactJourney` paints NPCs on a canvas from a rAF loop that reads refs.
  - `RestoredRuins` re-renders keyed `<img>`s that React reuses, so a tick costs a tiny
    list rebuild and no DOM or network work.

## Wave 5: server load structure (owner sign-off needed)

- **Heartbeat signal read.** Each beat does one mget of about 11 signal keys
  (`api/player/heartbeat.ts:230-239`). Cadence is 1s in combat, 3s in the field, 15s in a
  village and 20s with the socket up. Gate the read on the existing write signal
  (`api/_kv-write-signal.ts`), with a 5-10s safety re-read. Risk: a cross-process write
  during deploy overlap shows up one safety interval late.
- **Membership checks read whole saves** at about 25 sites (`game-state.ts:228,459`,
  `world-state.ts:2234,2497,2692`, `village/*`). Use the projected readers
  (`mgetProjected`, `village/_membership-reader.ts`).
- **Prefix scans**: about 80 call sites, two round trips each, and `world:war:*` is scanned
  from six or more places. Add one `kv.scanValues(prefix)` (the index already exists, so no
  schema change) and one shared active-wars reader.
- **Admin content saves read uncached** on shop, raid and Hollow Gate paths
  (`api/shop/_catalog.ts:84-96` and others). Route them through `_admin-content-records.ts`.
  ⚠ Owner: shop prices could then be up to 60s stale after an admin edit.
- **In-process lock queue** in front of `withKvLock` (Railway runs one process), keeping the
  DB lock for deploy overlap. ⚠ Touches currency-path locking, so it needs a risk note.
- **PvP session CAS on `stateRevision`** instead of the whole row
  (`api/pvp/_session-mutation.ts:97`). First confirm every writer bumps `stateRevision`.
- **Autosave**: fold the gains-window read into the batched read and compute the save
  length once. ⚠ The gains window is anti-cheat, so it needs a risk note.
- **Rate limits** without `local: true` cost a DB increment per request. ⚠ This is
  rate-limit logic, so it needs a risk note.

## Wave 6: structural refactors (verbatim moves, one PR each)

In order of payoff:

1. **App.tsx drain: Hollow Gate** (about 390 references, eager imports at `:499-532`). Move it
   behind a `useHollowGateController` and keep `recoverHollowGateRunOnBoot` eager. This is the
   biggest line-budget win and probably a startup-gzip win. Then the PvP session block
   (`:2007-2305`), the image-category loader (`:3312-3390`) and the clan-war poll. Lower
   `MAX_LINES` after each one.
2. **`api/world-state.ts`**: extract `_village-war-store.ts` (`getByPrefix`, the active-wars
   readers, settlement, decay). Ten modules import the 180 KB route file just for those.
3. **`api/towers/_engine.ts`** (4,801 lines): grid/pathing, damage, `applyAction`, turn
   lifecycle, AI, floor runner.
4. **`api/pvp/session.ts`** and **`api/pvp/move.ts`**: split the poll path, hydration,
   authorisation, publication, and each action.
5. **`api/save/[name].ts`**: separate GET, player POST pipeline, clan POST, admin POST and delete.
6. **AdminPanel** (208 `useState`, one 6,000-line function): one section per PR, starting
   with visualNovels.
7. **FirstPact painters** (if the screen stays): move the roughly 60 pure `draw*` functions
   (`:413-4368`) to `first-pact/world-paint.ts`.
8. **Generated mirrors to `shared/`**: `api/_pet-sim/*` (about 460 KB copied by
   `scripts/gen-pet-sim.mjs`), plus `api/pvp/_jutsu-catalog.ts`, `_item-catalog.ts` and
   `api/_ai-profile-catalog.ts`. Make `shared/` the single source and delete the generator
   and its parity test. Blocker: the client sources import client-only types and config,
   which have to move first. L effort. The hand-written ports (`pet-board-sim`,
   `pet-synergies`, `gauntlet-sim`) can drift and should get parity tests in the meantime.

## Already in good shape (no work)

The startup graph is heavily lazy (88 `lazyWithRetry` screens). Story data ships as hashed
JSON, and `storylines.ts` and `story-interludes.ts` are preview-only. Dead CSS and catalog
packing are exhausted. The combat screens isolate their timers. Server caches on
game-state and world-state, the field-only compare on save writes, the epoch cache in
`_auth.ts` and the shared PvP stream read are all in place.
