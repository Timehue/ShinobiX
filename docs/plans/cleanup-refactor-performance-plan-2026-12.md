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

**Wave 1 and Wave 2 outcome (owner rulings, 2026-12-12):**

- **Anbu vault-raid caches can now be turned in.** The raid dropped War Supply and War
  Resource Caches whose item text said "Turn in at your Clan Hall / Town Hall", but no
  screen had the button. `features/hushInfiltration/CacheTurnInButton.tsx` adds it to the
  Clan Hall territory view (War Supply, 2 caches per clan point) and the Town Hall
  treasury tab (War Resource, 1 cache per village merit). The existing server action does
  the exchange and its caps; the reply now also carries the committed character.
- **The old home-map territory route is retired.** `/api/clan/territory/assign-scrolls`
  was the only way to capture or repair a home sector, and the 2026-11-21 ruling moved
  clan land to the Unmapped Coast. Its screen was removed in the Coast commit; the route,
  its test, its NPC-guard entry and the client call are now gone too. `_assign-core.ts`
  stays because the Coast and PvP use its terrain constants.
- **`CLAN_EXCHANGE_WEEKLY_CAP` deleted.** The per-item limits already gate the shop.
- **The rest of the Wave 1 list was checked and deleted.** Each was a leftover whose job
  is done elsewhere: the server applies the Pet Tamer bonuses; the retired pet-ranked
  route stays fail-closed (that warning now sits at the check in `api/pvp/session.ts`);
  payouts and war battles are guarded by their own receipts and war rows; the Court
  aftermath helper belongs to the closed Court campaign. The NPC `stop*` and test-reset
  hooks had no callers.
- **The retired `FirstPact.tsx` screen is gone**, with its CSS, `firstpactpreview.*`,
  `FirstPactCrossingPanel.tsx`, `first-pact-interior-render.ts`, the five scripts that
  drove the preview page, and 18 art files nothing else names. The two source-pin tests
  keep every check that does not read the deleted screen. `narrative.ts` and
  `first-pact-interiors.ts` stay: the story corpus tooling still reads them.
  Follow-up: the live `FirstPactJourney` never sets `data-gamepad-mode`, so controller
  walking there is not wired the way it was on the old screen.
- **122 unreferenced scripts deleted, not archived.** About half locate files relative to
  their own folder and would have broken silently if moved. Scripts committed in the last
  30 days, `.d.mts` type files, and anything an art-source README or review JSON names as
  its source were kept. `docs/operations/retired-scripts-2026-12.md` lists them with the restore
  command.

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
- **Done:** AdminPanel memoizes `getAllJutsus` and `mergeBuiltinMissions`.
- **Dropped in the rebase onto #235:** making the 15s roaming-boss tick re-render the map
  only when the boss changes sector. #235 moved that code into `useWeeklyBossMap` and now
  relies on the 15s tick to re-check the boss backoff, and the gain was about 1% of a
  throttled core.
- **Dropped:**
  - The 360 ms NPC re-render lives only in the retired `FirstPact.tsx`. The live
    `FirstPactJourney` paints NPCs on a canvas from a rAF loop that reads refs.
  - `RestoredRuins` re-renders keyed `<img>`s that React reuses, so a tick costs a tiny
    list rebuild and no DOM or network work.

## Wave 5: server load structure (risk notes for owner sign-off)

Checked against the code on 2026-12-12. Each item says what changes, what could go wrong,
and what I recommend.

**Owner rulings (2026-12-12):** build items 1-3; fix the sector-war revision writer, then
switch PvP to the revision compare (item 4); leave the gains window failing open; skip
items 5-8.

**Do (low risk):**

1. **Membership checks read only the field they need.** About 25 handlers read a whole
   save to learn `character.village` (sometimes `clan`). `mgetProjected` reads the
   **same `kv_store` row** in the same query shape, so it cannot be staler than the full
   read; it only skips decompressing the rest of the save
   (`api/_storage.ts:996`). Rule: never swap in `player:registry` for this. That index is
   written after the save and can lag (see "found along the way").
   *Risk:* a non-object row reads as "no save", which every caller already handles.
2. **One scan-and-read for prefixes.** `keys()` then `mget()` is two round trips with a
   gap between them. A key created in the gap is missed. `world:war:*` alone is scanned
   from 16 places. The `text_pattern_ops` index already exists (`supabase-schema.sql:57`),
   so a `scanValues(prefix)` that does both in one query needs no schema change, and a
   shared active-wars reader removes most of the 16. *Risk:* none beyond the code move;
   it closes the gap rather than opening one.
3. **Autosave: fewer round trips, one serialization.** A normal autosave does a 3-4 key
   mget, a village-state get, a gains-window get and set, then the commit. The gains
   window can join the first mget, and the new save is stringified at least twice per
   request (size cap, then SQL), which can become once. *Anti-cheat:* unchanged if the
   window keeps its current rules (60s window, same caps, same 429s).

**Fix first, then decide:**

4. **PvP session compare on `stateRevision`.** Every PvP writer bumps the revision except
   sector-war terrain registration (`api/village/sector-war.ts:943`). It rewrites the
   pristine session with a new `biome` and keeps revision 1, so a client already holding
   revision 1 classes the new row as a conflict. Comparing on the revision alone would
   make that write invisible. Fix that writer to bump the revision (a real fix on its
   own), then the switch is safe. *Benefit is modest:* it saves comparing the whole
   JSON row in SQL.

**Not recommended:**

5. **Heartbeat read gated on the write signal.** The write signal is in-process only
   (`api/_kv-write-signal.ts:10-12`), and 5 of the 11 keys decide **combat immunity**
   (battle state, battle lock, PvP pointer, AI fight, pet battle). A missed cross-process
   write during a deploy would leave immunity wrong for up to the safety interval. The
   read is one primary-key mget per beat, and the socket already stretches beats to 20s.
   Not worth the risk.
6. **Caching admin content on the shop, raid and Hollow Gate paths.** The shop charges
   whatever price its catalog read says; the client sends no price. With a 60s cache,
   players could buy at the old price, or buy a deleted item, for up to a minute after an
   admin edit, and no invalidation reaches other processes. These are purchase-rate
   paths, not hot loops.
7. **In-process queue in front of `withKvLock`.** The lock is a 5s DB lease with up to 5
   polls (about 0.4s fail-closed), re-entrant through AsyncLocalStorage, and almost every
   call site is fail-closed. A queue would have to skip re-entry, honour the non-waiting
   cleanup mode and still take the DB lock, and it only helps when the same key is
   contended. The `lock.contended` and `lock.waitMs` metrics already exist: **read them
   first.** Build this only if they show real contention.
8. **More local rate limits.** The hot ones (heartbeat, save attempt, save burst, village
   state, resource, crisis) are already local. The other ~240 DB-backed limiters
   survive restarts and deploy overlap, which local ones would not; long windows such as
   `clan-create` (3 per hour) would reset on every deploy. Leave them.

**Wave 5 outcome (2026-12-12):**

- **Item 4 done first.** Sector-war terrain registration now commits through
  `commitPvpSessionMutation`, so it bumps the revision and gets the active-row retention.
  The helper then compare-and-sets on `stateRevision` + `battleId` + `createdAt` (the
  `matchFields` compare player saves already use); a row without a revision keeps the
  whole-document compare.
- **Item 1.** `readSaveMembership` (`api/_save-membership.ts`) reads name, village and clan
  from the save row in one projected query; 22 checks in game-state, world-state and
  `village/` use it.
- **Item 2.** Postgres `scanValues` plus `scanKv` (`api/_storage-scan.ts`) read keys and
  values in one query; world-state's `getByPrefix` and six full-row war scans use it. There
  is no shared cache across requests: that would add staleness, and the world-state frame
  already caches for 3s.
- **Item 3.** The gain window rides in the save's batched read. Sharing one JSON
  serialization between the size cap and the SQL write was skipped: it needs a storage write
  API change through the currency-ledger commit path.

**Found along the way (existing behaviour, not caused by this plan):**

- **Sector-war terrain registration** keeps the PvP revision (item 4) and also writes
  with the plain session TTL rather than the active-row TTL the other writers use.
- **The autosave gains window fails open.** A failed read is treated as a fresh window,
  so the per-minute caps are off for that save (`api/save/[name].ts:250-259`). The
  window is also written before the commit, so a save that then fails still counts
  its gains. Making the read fail closed would 429 saves during a DB hiccup; owner call.
- **Admin item and jutsu edits are not invalidated.** Their 60s memos have no production
  reset (`api/_admin-item-catalog.ts`, `api/_admin-jutsu-catalog.ts`); a publish clears
  only the publishing process's content memo. Edits already show up within a minute.
- **`player:registry` lags the save.** It is written after the commit; `clan` is not an
  urgent field, so a clan change can take up to 60s, and a pending write is lost on
  restart (`api/save/_mutate-player-save.ts:151`, `api/player/_registry-reindex.ts:20-23`).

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
