# Full game audit — 2026-11-29

Read-only audit of `main` at `982e19fca1`, covering three areas: what loads at boot and in what order, performance, and the economy. Nothing was built, run or changed. The worktree has no `node_modules`, so byte figures come from the budget scripts, not a fresh `dist`. Findings marked **verified** were re-read in code by the lead reviewer. Findings marked *agent* were read in code by one audit pass only.

## 1. Boot and load order

| # | Finding | Where | Status |
|---|---|---|---|
| L1 | **A stale cached preview can override the real save.** On a refresh into a hub screen, the boot paints the cached preview and adopts its `_saveVersion`. When the real server save arrives with a *lower* version, `applySnapshot` rejects it silently. The restore still reports success, the sync overlay lifts, and the player keeps playing the old cached character until a 409 or a manual reload. Triggers: a server reset, a backup restore, an admin rollback, or a name re-created on another device. The pending reset makes this a realistic case. | `App.tsx:2855-2858` paints the preview. `App.tsx:3947-3949` adopts the version. `App.tsx:2469-2471` rejects the real save. `versioned-snapshot.ts:15` | **verified** |
| L2 | **A slow restore logs out a valid session.** The restore has a hard 12 s timeout, but the save pull has no per-request timeout. One hung fetch uses the whole budget, so the retry never runs, the late success is thrown away, and the player sees "session timed out". | `lib/boot-restore.ts:41-45`, `App.tsx:3093-3102`, `App.tsx:5317` | **verified** (timeout); *agent* (no per-request timeout) |
| L3 | **The restore chain has no `.catch`.** If `applySnapshot` throws (for example on a malformed save), `onFailure` never runs. `finally` still lifts the overlay, and the login form comes up empty with no notice. | `lib/boot-restore.ts:47-72` | **verified** structure; the throw itself is suspected |
| L4 | **17 fixed-name public images are cached as immutable for a year.** The hash regex `-[A-Za-z0-9_-]{8}\.` also matches names like `altar-v1`, `portrait` and `steel-v3`. This only matters if one of those files is repainted in place, but the server's own comment says these files must not be immutable. | `server.ts:955` | **Fixed 11-29:** a hash-looking name must also be in Vite's manifest, or be `.js`/`.css` (`api/_static-hashed-assets.ts`). The service worker's cache-first rule for `awakening-*` is unchanged. |
| L5 | **Six background jobs start at listen while `/health` is already green.** The post-deploy reconnect wave lands on a 15-connection pool at the same moment. Other sweeps are already deliberately delayed. | `api/cron/_scheduler.ts`, `_runtime-timeouts.ts:14` | **Fixed 11-29:** the five 5-minute sweeps make their first pass 20–60 s after boot, one at a time. The 15 s Kage clock still starts at once. |
| L6 | Three different "returning player?" checks disagree. Effects: a missed hero preload, and a model prefetch for an expired token. | `boot-watchdog.js:44-67`, `main.tsx:114,125`, `App.tsx:819-824` | **Fixed 11-29:** `main.tsx` and the boot watchdog now share one test for a restorable session: an active player whose token has not expired. A logged-out or expired player gets the landing hero preload and no model prefetch. Contract test keeps the watchdog's copied session keys in step with `authFetch.ts`. |
| L7 | `/boot-watchdog.js` is a blocking `<head>` script served with `max-age=0`. | `server.ts` static | **Fixed 11-29:** served `public, max-age=300, stale-while-revalidate=86400`, so a load no longer waits on a revalidation round trip. After a deploy a page may run the previous watchdog once. |

**Looked correct:**
- Middleware order: security headers, then body limits, then CORS, then compression.
- `/api` 404 before the SPA fallback, missing chunks returned as `no-store` 404, and `index.html` set to `no-cache`.
- Vite hashed chunks are correctly immutable.
- Service-worker page loads go network-first, and chunk-failure recovery is in place.
- Capabilities, save and battle lock are fetched in parallel.
- No eager+lazy double imports.

## 2. Performance

One player on the open-world sector screen makes about **64 requests a minute**. Nearly half of that is a single poll.

| # | Finding | Cost (about 200 players) | Status |
|---|---|---|---|
| P1 | **The world-move poll runs every 2 s even when the socket is live.** Each poll scans every online player. This was held back on 11-04 because the socket does not push moves across sector edges. | 30 req/min per player, about 100 req/s | **Fixed 11-29:** accepted moves are pushed to neighbouring sector rooms within view (`api/_realtime/world-seam-rooms.ts`). With the socket live the poll is a 10 s reconcile (`lib/world-seam-peers.ts`), so about 6 req/min instead of 30. |
| P2 | **NEW: every token-authenticated request reads `auth-session:<name>` uncached.** The prefix is on the storage no-cache list. | at least 1 Postgres round trip per request, about 200+ reads/s before any handler work | **Fixed 11-29 (owner-approved):** the epoch is cached in memory for 10 s and updated the moment `rotatePlayerSessionEpoch` runs, so a revocation in this process takes effect at once. Accepted risk: a second process during a deploy overlap can serve a revoked token for up to 10 s. |
| P3 | **NEW: the resource-node poll every 5 s** costs a durable database rate-limit `incr`, an epoch read, a node mget and a lock check per claimed node. The answer is identical for everyone in a sector, so a short per-sector cache would remove most of it. | about 48 DB ops/min per player | **Partly fixed 11-29:** node rows are read once per sector a second and cleared on every write (`api/world/_shared-resource-nodes.ts`). Claim liveness is still checked per request. The rate limit is now in memory (P7) and the session read is cached (P2), so a poll costs about one cheap claim check. **Finished 11-29:** the per-claimant battle check in the node VIEW is cached for 1 s per player (`viewBattleActive`); starting and contesting a node keep the fresh check. |
| P4 | Socket move frames fan out one at a time to the whole sector. This is the O(N²) shape that set the 09-18 ceiling. | about 6.7 frames/s per walker × sector size | **Fixed 11-29:** world moves are batched per room every 100 ms into one `presence:worlds` frame per recipient, keeping each walker's newest step (`api/_realtime/world-move-batch.ts`). Tabs on an older bundle keep per-move frames. The legacy tile channel (`presence:move` from the socket) is unchanged. |
| P5 | Save compare-and-set sends and compares the whole JSON document. | 2 × 63 KB median, up to 2 × 609 KB per autosave | *agent*, still open (#6, 11-04) |
| P6 | Every statement inside `withKvLock` is its own fenced transaction, reads included. | 3 round trips per read | **Fixed 11-29 (proof pending in CI):** plain reads (get, mget, mgetProjected, keys, hkeys) under a lock go straight to the pool (`getPgReadDb` in `api/_storage.ts`). Every write keeps the fence, so a read after a takeover can at worst feed a refused write. A poisoned or closed lock context still refuses reads. A real-Postgres case was added to `_storage-compare-set-many.pg-integration.test.ts`; it runs only in `CI / pg-integration`. |
| P7 | 247 durable rate-limit sites; only about 12 are `local: true`. | 1 DB `incr` each | **Fixed for the hot polls 11-29 (owner-approved):** the resource `nodes` view now uses an in-memory limit. The other frequent polls were already in memory, and every write keeps its database window. |
| P8 | The public roster carries every registered account, not just who is online, and ships every 60 s. Its strip list is a blacklist, so every new character field ships too. | unmeasured payload | **Fixed 11-29.** First, 23 receipt and settlement fields that only grow with play were stripped. Then the owner ruled the roster should be an allow-list (`ROSTER_PUBLIC_CHAR_FIELDS` in `api/player/roster.ts`), with the old strip list kept as a second fence. Gear, jutsu and stats stay hidden. Pets show their looks only. The bloodline shows its name and lore only (`publicBloodline`). The story title is public. Polls now fetch only what changed since the client's revision (`?since=`, `api/player/_roster-delta.ts` + `lib/roster-delta.ts`; owner approved a +1 KB size step). The roster still lists every registered account on the first poll. |
| P9 | `/api/img` misses read the multi-MB legacy image rows, and the 404 is not remembered. The read cache is bounded by entry count, not bytes. | unauthenticated trigger | **Fixed 11-29:** a miss is answered from the memoised legacy id list (`legacyRowsMayHold` in `api/images.ts`), so it no longer reads the multi-MB rows. Phase 3 (dropping those rows) is still pending. |
| P10 | Client render loops: the once-a-second idle regen re-renders the whole App. The world animation loop reads `clientWidth` and writes `dataset` and style every frame, even when the player stands still. | 60 Hz style recalculation on phones | **Partly fixed 11-29:** the world loop reads the canvas size from a `ResizeObserver` and writes the marker's style and `data-*` only on change. The idle-regen App re-render is unchanged. |
| P11 | **Bundle headroom is gone.** Startup gzip is 397,780 of 400,000 B, and the JS/CSS cap has about 213 B left. `main.tsx` imports App statically, so the whole game is on the pre-login path. Trim candidates App imports eagerly: `data/starter-items.ts` (67 KB source), `lib/combat-ai.ts` (34 KB), `components/AiFightHost.tsx` (38 KB), and the Hollow Gate helpers (about 80 KB). | — | **Fixed 11-29:** the two fight hosts load as one lazy chunk (`components/fight-hosts.ts`). With the production env, startup went from 400,363 to about 383,000 B gzip and from 18 to 14 files. |
| P12 | Shrine-closing check runs on every presence change; it only matters during village-war shrine objectives. | low | **Fixed 11-29:** the war-shrine landmark (and its once-a-second clock) mounts only in a sector that has a shrine (`use-war-shrine.tsx`). |

**Looked fine:**
- 89 polls go through `visiblePoll`: they pause on a hidden tab and add jitter.
- The heartbeat backs off to 20 s with the socket up.
- The game-state frame has a 3 s cache plus an ETag.
- Autosave ignores regen-only ticks.
- Socket timers are cleaned up on disconnect.
- No catastrophic-backtracking regexes were found.

## 3. Economy

### Currencies

| Currency | Sources per day (approximate) | Main sinks |
|---|---|---|
| Ryo | Activity: min(300, 20+4L) per active minute. 90 minutes is 5.4k at L10, 12.6k at L30 and 27k at L70+. Login 500+100L (≤8k). Hunts, fetch missions, AI purse, PvP, bank ≤5k, expeditions, festival. | Shop gear up to L25, jutsu lessons (about 6.06M for the full ladder), crafts 24k/56k/140k, Treats, black market, Kage stake |
| Fate Shards (premium) | About 5–6 a day from L20 (25% per claim), streaks, Hollow Gate boss | Legendary and mythic gear (100–150 each), named forge, respec, packs, Golden Apple |
| Bone Charms | 1–2 **per claim** from L30, up to about 80 a day | B-rank forge (100), war prep |
| Aura Dust | 20–45 per claim from L50, up to about 1,700 a day | Aura Sphere only (about 115.7k total) |
| Aura Stones, Honor Seals, Chronicle Points, Hollow Shards | modest | forges, jutsu Lv30→40, packs, gate items |
| Mythic Seals | **no source** (standing ruling) | S-rank forge, unreachable |

Income against the main purchases:

| Stage | Income per day | What it buys |
|---|---|---|
| Early (L10) | About 7k ryo | One jutsu lesson (8–9k) |
| Mid (L30–50) | 16–25k ryo, about 5 Shards | The jutsu ladder alone takes about 300 days. A legendary armour piece takes about 30 days of Shard drops. |
| Late (L70+) | 35–63k ryo | Ryo has no gear sink left; all top gear costs Shards. |

### Findings (no reward-rate changes proposed; those are owner calls)

| # | Finding | Status |
|---|---|---|
| E1 | **Exchange purchases skip the outbound budget, unlike direct trade.** Trade has a 10% burn and a 200k ryo cap. An alt on a *different* connection (a VPN, a friend) can list junk at up to 1e9 ryo and move unlimited ryo to a main for a 5% fee. The only guard is the same-connection check, and it fails open. Separately, Fate Shards can be sold for ryo (the Shard side is budget-charged at escrow). Whether bought Shards turning into ryo is acceptable is a design call. | **Fixed 11-29 (owner: yes):** a purchase charges the buyer's rolling transfer budget atomically with the save, like trade. A listing priced above a buyer's whole daily budget (1,000,000 ryo or 1,000 Shards when trusted) can no longer be bought, and an auction whose winner is over budget closes without a sale. |
| E2 | **Money buys PvP power.** Supporter keeps 15 jutsu slots in human PvP against 14 for everyone else, and also gets 6 pets instead of 5 and 2 stored bloodlines instead of 1. The best gear can only be bought with Shards, which are sold for real money. This conflicts with the balanced-PvP pillar and is open owner item 14 in `launch-readiness-plan-2026-11.md`. | *agent* (`api/_entitlements.ts:26-27`, `api/pvp/session.ts:1284,1699`) |
| E3 | **Treats cost 1,600, not the documented 400.** The `item` shelf scale ×4 causes this. Feeding the 20-Treat daily allowance costs 32k per pet per day, and food-only pet levels 1→100 cost about 7.92M rather than 1.98M. Two docs say 400. | **Resolved 11-29 (owner: keep 1,600):** the client's 400 is the authored price, scaled x4 at load like the server, so players already saw 1,600. Both docs now say 1,600. |
| E4 | Aura Dust has no sink after about 70 days at L70; the dust piles up and can't be traded. | *agent* (`api/aura/_feed.ts:3-6`) |
| E5 | Bone Charms are paid on every claim (up to 20×), but the economy model labels them "per daily claim". The faucet is up to 20× larger than modelled. | *agent* (`api/missions/claim-mission.ts:1163,1202`) |
| E6 | Clan missions can be re-claimed every week from one month's progress (up to 5×; small rewards). Open item in the 10-rebalance, §10. | *agent* (`api/clan/mission/claim.ts:45-52,197-198`) |
| E7 | Ryo gear sinks end at L20–25. From then on, gear spending moves to the premium currency just as ryo income peaks. (Corrected 11-29: the item level gate enforces rare at L30 and epic at L50, so ryo armor stops at L30 and ryo weapons at L50.) | **Owner picked two sinks 11-29.** Jutsu lessons 30→40 can be bought with ryo, 45,000 + 6,000 a level (about 720k per jutsu; `jutsuHighRyoTrainingCost`), as an alternative to Honor Seals, shipped. Epic ryo armor (+25 all stats, no passive, 45k–55k a piece) waits for painted art: spec and Codex brief in `docs/epic-ryo-armor-plan.md`. |
| E8 | Mythic Seals have no source, so the S-rank forge can never be used. | known ruling |
| E9 | Older AI-fight tokens accept client-claimed XP and ryo up to a server-minted cap. | *agent*, low risk |
| E10 | `docs/sunscar-exchange.md` says there are no auctions, but the code accepts 6, 24 and 48-hour auctions. | **Resolved 11-29 (owner: auctions stay):** `docs/sunscar-exchange.md` now describes fixed-price and auction listings, bidding, and closing. |

**Checked and clean:**
- No buy-low/sell-high loop between shops: NPC buy-back is at most half the shelf price.
- No craft-then-sell profit.
- Card duplicate refunds stay under 25% of the pack price.
- Black-market pulls lose money on average.
- Shrine offerings are a pure sink, and the direct-trade tax is burned.
- A Hollow key returns fewer Shards than it costs.

## Owner decisions and follow-up work (11-29)

| Item | Ruling | What changed |
|---|---|---|
| E2 Supporter PvP slots | Keep Supporter at 15 | No change. |
| E3 Treat price | Keep 1,600 | Docs corrected; the code was already consistent. |
| E1 Exchange | Charge purchases to the budget | Done (see E1 above). |
| P2 / P7 auth and rate-limit performance | Do both | Done (see P2 and P7 above). |
| Restore battle-lock check | Retry, then fail | The lock check now has the save's deadline and one retry (`lib/save-pull.ts`). If it still can't answer, the restore fails instead of reading as "no lock". |
| Border-push e2e | Gate it in CI | `continuous-world-nearby.spec.ts` was added to the realtime step "Live Express two-client sector presence and tavern push". |
| Stale specs | Fix them | `connected-sector-journey` now checks the gate counter, `resource-recovery` walks the node into view on a phone, and the solo-PvE flee test centres and verifies the button before clicking. |
| Global chat | A Global tab beside Village in the Tavern | The `Global` room uses the tavern endpoint, so the same auth, guest lock, silence, moderation and blocks apply, with no membership check and a 50-line tail. Moderators can pick it in the chat panel. |
| Sectors that react | All four triggers, up to 2 slots, +25% ryo | Up to 2 of the 6 daily contracts follow the clan-boss sector (pressure above 25), the world boss's sector, active sector wars, and a quiet neighbour of ground gathered out yesterday. The list is sealed once per UTC day (`api/_sector-contract-reactive.ts`), and the card says why the sector is posted. |
| Size cap | Approve a +3 KB step | `AUDIT_2026_11_29_JS_CSS_FAIL_BYTES` on the lazy total. The startup gate is unchanged. With the production settings the branch reads 9,990,326 B against 9,990,523 B, about 100 B left after the Docker image's ~93 B. |
| E9 old AI-fight tokens | Do what's best | A token without a server-sealed reward is now refused instead of paid from the request body. Every current mint seals one. |
| E6 clan missions | Weekly on purpose | Each counter-mission claim records the counters it used, keyed by clan, month and mission, with its week. The next week's claim needs a full target of new progress. The claimed list shows a mission as claimed until that new progress lands. Guard and territory are state checks and are unchanged. |
| E5 Bone Charms | Once per claim type per day | Only the first field (fetch) claim and the first hunt claim each UTC day pay charms (`api/missions/_bone-charm-daily.ts`, stamped in the payout commit). Mission cards still list the charm. |
| E4 Aura Dust | Pet training boost | 200 dust makes one training run 25% shorter, at most 3 runs a day (`api/pet/_dust-boost.ts`). It buys time only; the sealed XP is unchanged. A "25% faster · 200 Aura Dust" button appears in the Pet Yard when the player has enough dust. |
| P5 save compare-and-set | Do what's best | Phase 1 only: `commitPlayerSaveRecord` now counts and logs (once a minute per call site) every commit that doesn't raise `_saveVersion`. The save tests alone hit 5, so a version-only compare would be unsafe today. The log names the first writer outside the save plumbing, and the tests point at two. `api/_elapsed-state.ts:555` settles a save without a version step, likely on purpose so the client's next autosave doesn't 409. `api/admin/slim-player-saves.ts` is an admin maintenance tool. So phase 2 needs its own write counter that every writer bumps (or one that the read-back settle is exempt from), not `_saveVersion`. That is a design change for a separate session. P6 was fixed separately (see its row). |

## Suggested order of work

1. **L1 + L2 + L3**: boot restore correctness. These are client-only and in the save path, so they need tests through the restore harness.
2. **P3**: a per-sector cache for resource nodes, plus a `local: true` rate limit for the read-only `nodes` action. The rate-limit part needs sign-off.
3. **L4**: tighten the hash regex to Vite's real output, or exclude `public/` names.
4. **E1, E2, E3**: owner decisions (Exchange purchase budget, Supporter slot parity, Treat price versus the docs).
5. **P2, P1, P4–P7**: the larger server items from 11-04. P2 and P7 touch auth and rate limits and need a risk write-up first.
6. **P11**: trim the startup chunk before the next feature needs bytes.

## Client-authority audit (architecture item 4, 2026-11-29)

A read-only sweep of every reward path and the generic save path. It found no high-severity hole: nothing pays unbounded currency, items or rating. Fixed in this pass:

| Finding | Fix |
|---|---|
| Clan-war `/report` still accepted a client-reported Chronicle card result, which auto-confirmed after 15 silent minutes (legacy, non-campaign wars). | `api/clan/war/report.ts` refuses `tilecards` like the pet modes; `tilecards.ts` settles them. Test: `report-tilecards-refused.test.ts`. |
| `storyTitle` was client-writable, unlocked the "Storied" achievement (3,000 ryo + 1 Fate Shard) and is now shown on the public roster. | Server-owned: a generic save keeps the stored copy and a first save brings none (`_sanitize-progression.ts`). Only story settlement and the Kage seat grant it. |
| The Academy gates (`academyIncidentSeen`, `academySectorVisited`, `academyFieldSeal`) were client-writable, so a forged autosave could claim the level-10 graduation floor without the path. | Server-owned (set only by `academy-narrative`), and `complete` also requires the server-latched Academy Trial. |

Still open, for a later pass:

- **Hollow Gate floors are built by the client** (`api/hollow-gate/floor-seal.ts`). The server checks structure only, so a forged client can place the stairs and chests next to spawn. Payout stays bounded per run and per day. Fix: regenerate from `run.seed` on the server and compare, or generate it there. This is the largest remaining item.
- The mentor "academy" milestone reads the client-owned `onboardingStep`, but the server `skip` action reaches the same state for free, so this is a design question, not forgery.
- Village `contributionPoints` and clan `activeWar` scores and `warHistory` are still client-credited. Nothing on the server reads them for rewards; they are cosmetic.
- Unknown character fields pass through a generic save by design; only the ownership ratchet test catches a new reward-bearing field.
