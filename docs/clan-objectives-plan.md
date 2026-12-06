# Clan Objectives: build plan

Status 2026-12-04: Phases 1–4 are built and in PR #198. Left for the Catacombs
merge: its boss-kill credit call and the Clear the Catacombs objective (section
6). Owner to confirm: the Beast Cloak numbers. The sections below are the plan
as written, with the names corrected to what was built.

Source: the 9-page "Clan & Co-op Design" deck (objective board, three bars,
finale fight, tiered rewards, hideout ladder, new systems, co-op fights).
This plan checks every "the game already has this" claim in the deck against
the code, corrects the ones that are wrong, and orders the work so the first
release ships the whole loop on systems that already exist.

## 1. What the deck gets right, and what it gets wrong

| Deck claim | Code says | Effect on the plan |
|---|---|---|
| Five hall tiers with names and art | True. `clanHallTier(level)` in `shinobij.client/src/lib/clan-math.ts:50`, art in `src/assets/clan-hall/`. | Reuse. |
| A clan **earns** the next tier through Claim New Ground | False. The tier is computed from clan level on the client. The server stores no tier. | Needs a stored `hallTier` and a migration (Phase 2, owner decision D1). |
| Exchange shelves at levels 7/15/25/40 | True. `shared/clan-exchange-catalog.ts`, enforced at `api/clan/_exchange.ts:296`. | Untouched, as the deck says. |
| Restore the Hall is a smaller version of this | True. `shared/clan-program.ts:9`, `api/clan/_program.ts`, `_program-rules.ts`. Funds with herb, fiber or iron sand only; pays 500 clan XP; no personal reward. | Objectives extend the program row, not a new system. |
| Weekly reset Monday 00:00 UTC | True. `clanPointWeekKey` (`api/_clan-points.ts:77`), `weekClock` (`_program.ts:20`). | Reuse. |
| Clan Points caps 250 per award, 1,000 per week | True (`_clan-points.ts:6-8`). Sources are an allowlist. | Add one source, `clanObjective`. |
| Clan Boss payout 2,500 ryo + 1/2/3 Fate Shards by tier | True (`api/clan-boss/_storage.ts:98-159`, score in `_contribution.ts:66-86`). | Finale scoring reuses it. **The personal tiers would pay this a second time each week (D2).** |
| "Active in the last 7 days" member count | Partly. No timestamp on the roster. `player:registry[name].lastSeen` is used for clan wars (`api/clan/war/_campaign-declare.ts:29-48`). | Count members from the registry. |
| Every activity on the points table exists | True for 12 of 13. **Guard duty has no settlement**: `village-guard/queue.ts:69` is only a 300 s heartbeat. | Guard duty is left off the bars until it has a server-side settlement (Phase 2). |
| Donate fish or a rare crystal | Not accepted. The program takes `COMMON_GATHER_IDS` only. | Widen the accepted list for objective bars only. |
| Explore 5 tiles | Only sector exploration is tracked server-side (`world/_explore.ts`, 100 a day). | Count sector explores, not plain movement. |
| Parties of 1–4 with one AI ally | Partly. Clan Boss accepts 1–4 humans; an AI ally exists only in Story towers (`towers/_party.ts:679-692`). | The finale adds one ownerless AI member when the party is 1 (small). |
| Shared Clan Boss HP pool | True (`clan-boss/_storage.ts:248-271`), keyed by week. | Per D5, tailed beasts join the Clan Boss rotation and use this weekly pool. No 24 h pool. |
| Rage at half HP, charged strike, seal stones | All exist: HP phases, `towers/_boss-forms.ts` charged strike, pylons with `disrupt`. **Disrupt only works where `towerTactics` is set, which Clan Boss floors do not set.** | Turn `towerTactics` on for finale floors. |
| Heal or shield a teammate; Guard action | **False.** Every targeted action rejects allies (`_engine.ts:3108`), heal is self-only, and there is no guard action. | New engine work (Phase 3). |
| Shared turn timer is a "small change" | **False.** Turns are strictly one actor at a time (`_engine.ts:2588`, `turnQueue`/`activeIndex`). | A core engine rewrite. Deferred (D6). |
| World Boss queue knows the clan | True. Tickets carry `clan` (`world-boss-event/queue.ts:100`). Matching is first-come. | Small change in `planQueueTick`. |
| Summons can reuse pet companions | True: 20 AP, 4 rounds, `towers/_companion.ts`. **But the board has one companion slot** (`companion-0`), and Clan Boss and World Boss seal no companion. | A second slot plus sealing for party fights. |
| Clan jutsu in the Legacy signature format | Partly. Legacy jutsu are injected in `hydrateCharacterFromSave`, **which PvP also uses** (`pvp/session.ts:1648`). | Inject after hydration in `towers/_seal.ts` so 1v1 PvP never sees it. |
| Protect the smith, survive waves | Engine yes, content no. Objectives `protect-npc`, `survive`, `reach-tile` and enemy waves exist, but no floor uses them. | Finales are content work, not engine work. |
| Carry the scroll to the exit while chased | False. There is no carry-item mechanic, and NPCs cannot move. | New engine work. Deferred. |
| A legendary blade one member "carries" each week | False. There is no transferable item and no PvE-only gear for players. | Per D3: a clan legendary with legendary named-weapon stats, wielded by the weekly holder and injected in PvE seals only. Not an inventory item. |
| Hollow Gate runs on Battle Towers party fights | **False.** Hollow Gate is its own solo system (`hollow-gate/`, `SoloPveSession`). | Replaced by a new 3-player dungeon, **The Catacombs** (section 6). Hollow Gate stays solo. |
| Clan-only boosts through boost events | True. `game:boost-event` is applied at `training/start.ts:186` and `claim-mission.ts:842`. Training must stay under `MAX_SEALED_STAT_GAIN = 2500` (current worst case 2,145). | A per-clan multiplier at the same two places. |

## 2. Owner rulings (2026-12-01)

- **D1. Hall tiers are grandfathered.** Store `hallTier` on the clan record.
  Every existing clan starts at the tier its level already gives, so no clan
  loses art. From then on, moving up needs both the level and a Claim New
  Ground win.
- **D2. Fate Shards come only from the big objectives.** Every won objective
  pays ryo and Clan Points. Fate Shards come only from the finales of the
  new-build objectives (Blade, Summoning Contract, Forbidden Scroll, Tailed
  Beast seal, Avenge), at most once a week per member.
- **D3. The blade is a clan legendary, wielded by the top contributor in PvE.**
  - The leader names the blade and picks its picture from the legendary weapon
    art already in the game. There is no upload.
  - Its stats and tag percentages match a legendary named weapon.
  - Each week it goes to the top contributor who hasn't held it in the last
    4 weeks.
  - **Revised 2026-12-02 (owner): it works in PvP as well as PvE**, because
    PvE-only or PvP-only items are hard for players to manage. It is still not
    an inventory item, so it can't be traded, sold or dropped: the holder
    wields it through fight hydration, the same path every fight uses.
- **D4. PvE power ships at the deck's numbers, then gets tuned.** Clan jutsu,
  summons, Beast Cloak and the blade ship at the deck's numbers behind the
  existing balance gates, and are tuned from the sims. 1v1 PvP never sees any
  of them.
- **D5. Tailed beasts merge into the Clan Boss.** They join the weekly Clan
  Boss rotation, with its shared HP pool, party assaults and weekly payout.
  The **Seal a Tailed Beast** objective stays: its three bars unlock a sealing
  finale against that week's beast, which pays the building boost and Beast
  Host. Beasts and all other new art (contract animals, the trophy wall, the
  Catacombs rooms and bosses) are painted from **Codex art briefs**, one per
  phase. The owner reviews each set before it ships.
- **D6. The shared turn timer is dropped.** Party finales and Catacombs boss
  fights get a shorter AFK pass than 75 s instead. **Built 2026-12-04: 60 s**
  (owner), in `shared/tower-turn-afk.ts`, read by the server's AFK pass and the
  fight screen's countdown. Clan objective finales use it now; the Catacombs
  boss fights add their tower id to `PARTY_FINALE_TOWER_IDS` when they land.

## 3. Architecture

### Storage: no hot shared row

Activities settle many times a minute across a clan, and writing each one to
the clan record would put every member's play behind one lock. So points live
on the **player's own save**, and the bars are summed on read.

- **Clan objective row** `clan-objective:<clanSlug>`. Written only by
  leadership (pick or switch) and by the server (finale and payout), under
  `withKvLock(..., { failClosed: true })`:
  `{ runId, objectiveId, startedAt, weekKey, countedMembers, barSize, memberCap, status: 'filling' | 'finale' | 'won', finale?: {...}, rewardReceipts }`.
- **Member points** (as built, 2026-12-01) live in their own row per member
  per run, `clan-objective-pts:<runId>:<member>`, not on the save:
  `{ runId, clan, bars: [a, b, c], seen, daily }`. Each credit locks only that
  member's row. The plan first put points on the save in the activity's own
  transaction, but most settle sites build their save writes synchronously, so
  credits are taken right AFTER each activity commits, deduped by the
  activity's receipt id. A crash between the two can lose a credit; it can
  never forge one. Donations are the exception: they run through the
  save-debit saga (`clan-objective-donate`) with the points row as the shared
  side, so items and points move exactly once.
- **Bar totals** are the sum, over current roster members, of their rows for
  the live run, in one `mget`. They are computed on the Overview GET and again
  at finale start.
- This shape closes the clan-hopping hole by construction. Points belong to
  one clan's one run, and a member who leaves stops counting.

### One helper, many call sites

`api/clan/_objective-credit.ts` → `creditClanObjective(input: CreditClanObjectiveInput)`,
where the input is `{player, clan?, activity, points?, eventId, dailyLimit?,
opponentClan?, now?}`. It writes the member's points row for the live run
(`clan-objective-pts:<runId>:<slug>`), not the save. It reads the clan's
live run from a short in-process cache, maps `activity` to the bar or bars that
objective counts, applies the per-member cap and dedupe, and does nothing when
the player has no clan or the clan has no live run.

The helper goes next to the existing `addClanContrib` and Legacy calls:

| Activity | Call site | Same save transaction? |
|---|---|---|
| Donate materials | `api/clan/_program-rules.ts:29` `applyClanProjectFunding` | yes (saga) |
| Sector explore | `api/world/_explore.ts` `applySectorExploreReward` | yes |
| Hunt | `missions/_mission-catalog.ts:332` `markHuntCompletedFields` | yes |
| Mission claim | `missions/claim-mission.ts:765`, `:1345` | yes |
| PvP fight | `pvp/claim-rewards.ts:930` (wins), reusing `pvpPairCounterKey` ordinals for the 3-per-opponent cap | after commit, `seen` dedupe |
| Sunscar caravan | `festival/_caravan.ts:71` `finishCaravan` | yes |
| Pet duel win | `pet/battle-result.ts:1416`, `:1662`; `pet/showdown.ts:1318` | after commit |
| Territory raid | `missions/_raid-progression.ts:124` | after commit |
| Tower floor | `towers/settle.ts:126` per `ownerSlug` | after commit |
| Anbu Vault win | `_hush-infiltration-store.ts:336` `settleInfiltrationWin` | after commit |
| Forge | `craft/forge.ts` (ryo from `deltas.fee`) | yes |
| Gather, mine, fish | `world/resource.ts:152`, `world/claim-gather.ts:35` | yes |
| Guard duty | none yet: see Phase 2 | — |
| Clan Boss assault (12 pts, 72/day) | `clan-boss/assault-settle.ts`, every active party member | after commit, `clanboss:<runId>` |
| World boss fight (10 pts, 60/day) | `world-boss-event/settle.ts`, every active member | after commit |
| Hollow Gate dive (12 pts) | `hollow-gate/settle.ts` on a qualifying clear | after commit |
| Dungeon clear (10 pts) | `dungeon/run.ts` on settle | after commit |
| Endless cash-out (8 pts, 40/day) | `endless/run.ts` when something was paid | after commit |
| Card Clash win (3 pts, 20/day) | `card-clash/ai-move.ts`, `card-clash/match.ts` | after commit |
| Pet expedition (1 pt) | `missions/report-pet-event.ts` | after commit |

The last seven rows (added 2026-12-04) count only toward the battle bars. Their
caps are in points, inside each activity's own existing daily limit, and every
one dedupes on the fight's own id, so a replayed settle credits once.

Points follow the deck's table. Each daily cap in the table rides on a cap
the activity already has; only "explore 20 a day" and "pet duel 20 a day" are
new counters, kept on `clanObjective`.

### Finale fights

A finale copies the Clan Boss shape exactly:

- a reserved floor in `towers/_floor-catalog.ts` (new id range, refused by
  public start);
- `POST api/clan/objective.ts` `{action: 'finale-start'}` (logic in
  `api/clan/_objective-finale.ts`): checks the bars under the lock, builds
  the encounter, and adds one ownerless AI ally when the party is a single
  player;
- a lobby record `clan-objective-finale:<clan slug>`;
- `{action: 'finale-settle'}`: reads the finished session, never the client,
  scores it with `clan-boss/_contribution.ts`, and on a win sets
  `status: 'won'` and pays through `api/clan/_objective-payout.ts`. Any
  current member may settle. A lost, lapsed or missing session puts the run
  back to `filling`, and the tower lapse paths settle it on their own.

Parties come from the existing Clan Boss lobby (`clan-boss/_party.ts`): same
clan, 1–4 players, invites, ready-up, solo fallback. Finale floors set
`towerTactics` so seal stones can be disrupted, and use the engine objectives
that already exist: `defeat-all` (Festival, Training Grounds),
`survive` + waves (Claim New Ground), `protect-npc` (Forge).

### Rewards

`api/clan/objective/_payout.ts`, run once per won run under the objective lock
with a receipt per member (the `clanBossWeeksPaid` pattern):

- clan payoff plus 1,000 clan XP through `addClanXpServer`;
- personal tier (Field 10+, Veteran 40+, Elite 80+, scored as bar points plus
  finale bonus) for **members still on the roster**;
- Clan Points through the new `clanObjective` source, inside the
  250-per-award and 1,000-per-week caps;
- a System notice using the sector-war pattern
  (`api/village/sector-war.ts:616`).

Clan-only boosts: `clan-boost:<clanSlug>` `{ target, multiplier, until }`,
multiplied in next to `eventBoost` at `training/start.ts:186` and
`claim-mission.ts:842`. A test pins the training worst case under
`MAX_SEALED_STAT_GAIN`.

### Client

Following "no new panels" and the App.tsx drain rule:

- **Overview tab:** objective card (3 bars, your share, action button), the
  contributor board (top 10 plus your own row), and the objective board for
  leadership when nothing is running. These are new components under
  `src/components/clan/`, mounted from `ClanOverview.tsx`.
- **Reward screens:** one gold "+N to <bar>" line, read from a
  `clanObjectiveCredit` field each settle response returns.
- **Bundle:** the budget is nearly full (cap 9,878,644). Lazy-load the
  objective card with the Clan Hall chunk, and measure against the
  production environment before each push.

## 4. Phases

Each phase ships on, with no flags and no Railway variables, and passes root
`npm test`, client lint, and both e2e gates.

### Phase 1: the loop (M–L)

The objective row, `creditClanObjective` at the 12 tracked call sites, bar sums,
the Overview card and board, the finale-start and finale-settle routes on the
Clan Boss lobby, payouts, the notice, and the reward-screen line.

Objectives: **Clan Festival** and **Hidden Training Grounds** (clan-only boosts).
Done means a 3-member test clan picks, fills, fights and is paid in a live
e2e journey under `e2e-live/`, which is added to the CI `e2e-village-stores`
job.

### Phase 2: the ladder and the pieces it needs (M)

- Stored `hallTier` with grandfathering (D1), and **Claim New Ground** (survive
  waves).
- Guard-duty settlement: accumulate server-verified minutes from
  queue heartbeats with a daily cap, then wire it to objectives and to the
  unused `guardDuty` Clan Points source.
- **Forge a Legendary Blade** (protect-npc finale). The clan legendary follows
  D3: the leader's name and art pick are stored on the clan record, the stats
  are a legendary named-weapon roll sealed when the blade is forged, and it is
  injected for the weekly holder in **every fight, PvE and PvP** (revised
  2026-12-02). Built: `api/clan/_clan-blade.ts` stores it as `clanBlade` on the
  clan record (server-owned in the save validator). `augmentSaveWithForgedDefs`,
  which every fight entry runs, puts it in the holder's hand slot and adds its
  definition to `creatorItems` for that fight only, so it never enters an
  inventory and cannot be traded or sold. Ranked PvP uses its neutral kit, so
  the blade is not used there. The holder must be level 90 (the named-item
  floor). The first win forges it; after that, a won objective passes it on once
  the current holder's 7 days are up. The finale is "Raid on the Forge" (floor
  9105): keep The Clan Smith alive for 10 rounds.
- **Avenge the Clan:** record "lost a war or land to clan X" on war end and
  land loss, then unlock the objective against that clan only.
- World Boss: group clanmates first in `planQueueTick` (S).

### Phase 3: fighting together (M–L)

- **Built:** ally heal and shield, plus a **Guard** action (30 AP: take the
  next single-target hit aimed at an adjacent teammate before your next turn).
  A self-cast Heal or Shield jutsu can name a teammate within 3 tiles. This
  works in co-op only; Tower PvP refuses it. Ownerless squad AI heals, shields
  and guards hurt teammates. The Guard button and hotkey G are in the tower
  command bar.
- **Built:** the clan jutsu, "Forbidden Scroll: Binding Circle"
  (`shared/clan-jutsu.ts`). It is in the Legacy signature format: 60 AP,
  cooldown 10, an area burst with Increase Damage Taken 35% and Wound 30%,
  effect power 36. It gets +10% for each other clanmate in the fight, up to
  +30%. It is injected **after** sealing, at the four party call sites
  (`towers/start`, `clan-boss/assault-start`, `clan/_objective-finale`,
  `world-boss-event/_encounter`), not in `towers/_seal.ts`. That sealer is
  shared with Tower PvP, so injecting there would leak the jutsu into PvP. A
  test fails if the sealer or either PvP builder ever imports it.
  A member carries it only while wearing it in the inventory's **Scroll slot**
  (`equipment.scroll`, `components/ClanScrollSlot.tsx`). The slot is not an
  inventory item: only `POST /api/clan/objective` `scroll-equip` /
  `scroll-unequip` writes it, both save sanitizers keep the stored value, and
  equipping needs the clan's grant to be live. The timer is the clan grant
  itself (`GET ?scroll=1`), so a new win extends every wearer at once.
- **Built:** **Recover a Forbidden Scroll** (Compound). Its bars are Intel
  (explore), Guard rotations (Anbu Vault or territory raids) and Gear up (a new
  `craft` activity: 3 points per forge craft, capped at 30 a day). The finale
  is "The Escape" (floor 9106), a `reach-tile` run to the far edge. The exit
  stays sealed until round 4 (`goalOpensRound`, a new optional floor field).
  Without that, a party could dash to it on turn one. A win grants
  `clanJutsu` on the clan record for 4 weeks; a win while it is live extends
  it. Every member at fight time carries it, so leaving the clan drops it. The
  carry-and-chase version is still deferred.
- **Summons: owner rulings 2026-12-03.**
  - **One per player:** each player can have their own summon **or** pet out,
    never both, so a party of four can field four animals. This replaces the
    deck's one-per-board reading, so summons need one companion slot per
    player, not the shared `companion-0`.
  - **One win unlocks all four.** A won Summoning Contract gives the clan all
    four spirits for 4 weeks; each member picks which one to bring to a fight.
  - **Paint all four fresh** from a Codex brief (portrait, combat body, a
    summon-in effect), reviewed by the owner before they ship.
  - **"Make the animals more extraordinary", then "go even bigger":** the four
    are legendary spirits, not animals. They keep the four roles:
    - **Templeshell, the World-Bearing Tortoise** (guardian): a tortoise the
      size of a hill with a temple and its pines on its back. Shields the
      party once, then hardens its shell (takes 25% less damage).
    - **Inkstorm, the Brush-Born Tiger** (striker): a tiger poured from a
      god's inkstone. Splits into two ink shadows for a double strike on the
      weakest enemy.
    - **Skyriver, the Thunder Koi** (ranged breaker): a koi climbing the sky
      on lightning, halfway to a dragon. Ranged bolts that can break a boss's
      charged strike.
    - **Lanternqueen, the Moth of a Thousand Lights** (poisoner): her wings
      carry the lanterns of the dead. Her dust poisons and weakens every enemy
      near her target.
  - Still PvE only (D4), at the deck's numbers, tuned later. The Summoning
    Contract finale pays Fate Shards (D2).
- **Built 2026-12-03 (uncommitted): summons, waiting on their art.**
  - `shared/clan-spirits.ts` holds the four spirits and their kits. Each runs
    the pet companion engine with its own moves; four move kinds exist only
    for them: `ward` (shield allies within 3 tiles for 15% of their health,
    once), `twin` (a second hit), `break` (stuns a boss that is charging its
    strike, which breaks the charge) and `miasma` (Poison and −15% damage
    dealt on the target and every enemy beside it). Inkstorm targets the
    weakest enemy; Skyriver reaches 4 tiles, Lanternqueen 3, and Templeshell
    and Inkstorm 2, like a pet.
  - A call costs 20 AP, holds the field 4 rounds and happens once per fight per
    player, with `{ type: 'summon', spiritId }`. A fighter's own pet or spirit
    is found by `summonerId`, and they can have only one out. The engine
    refuses spirits in Tower PvP.
  - The **Summoning Contract** objective (Compound hall). Bars: Find the
    shrines (explore, gather), Offerings (crafts, donations), Prove the clan
    (battles and missions). The finale is "The Keeper's Trial" (floor 9107):
    defeat the Keeper of the Contract, who calls lesser spirits as it bleeds.
    A win writes `clanSpirits {grantedAt, until}` on the clan record
    (server-owned), four weeks, extended by a later win.
  - **Both clan scrolls have 5 uses (owner ruling 2026-12-03).** Each member
    gets 5 uses of a scroll per clan win: a cast of Binding Circle from the
    Forbidden Scroll, or one spirit call from the Summoning Contract. A scroll
    ends when its uses run out or its 4 weeks end, whichever comes first, and a
    new win refills it. PvE party fights only. The save keeps
    `clanScrollUses {[scrollId]: {grantedAt, used}}` (server-owned, so a client
    save cannot reset it). A party start seals the uses left on the fighter,
    the engine refuses a use at zero (`scroll-spent`) and counts each use down,
    and `towers/action` debits the save after the session is written. An
    emptied scroll leaves the slot. The slot's badge shows the uses left
    (`3/5`). Code: `api/clan/_clan-scroll-uses.ts`.
  - **The contract is a scroll you equip (owner ruling 2026-12-03).** The
    Summoning Contract goes in the inventory's Scroll slot, the same slot as
    the Forbidden Scroll, and the slot holds one scroll. Like the Forbidden
    Scroll it is not an owned item: it lasts as long as the clan's grant, and
    only the server writes the slot (`scroll-equip` with `scrollId:
    'clan-summoning-contract'`). Clicking the slot steps through the scrolls
    the clan holds, then back to empty. A member therefore picks between the
    clan jutsu and the spirits.
  - `applyClanJutsuToParty` marks every fighter who wears the contract and
    whose clan holds live spirits with `clanSpiritsUntil`, and clears it from
    everyone else, at the four party call sites.
  - Client: the four spirits are cards in the fight's jutsu bar. A card arms
    the call; clicking your ninja confirms it, like the pet.
  - **Art landed 2026-12-03:** Codex painted all four spirits and the contract
    scroll from `docs/clan-spirits-art-brief.md`, and the owner approved each.
    `CLAN_SPIRIT_ART_PAINTED` is now true, so the objective is open. Templeshell
    stands in the `construct` box (just under a boss), the other three in the
    `flying` box (a size above a pet), and each arrives in its own painted
    summon plate instead of the Beast Seal.
  - **Tuned from the sims (2026-12-03),**
    `node --import tsx scripts/clan-spirit-balance-sim.ts [seeds] [--bosses=0,3] [--sizes=1,2]`.
    It runs every Clan Boss with the audited L100 squads and compares no
    summon, wearing the Forbidden Scroll, a level-100 pet and each spirit. The
    yardstick is the Forbidden Scroll, since the contract takes its place in the
    Scroll slot: a spirit should be about an equal trade, not an upgrade.
    - Before: the melee spirits (Templeshell, Inkstorm) reached 1 tile while
      every pet reaches 2, so Inkstorm spent its first two rounds walking. A
      spirit added about what a pet adds, mostly within seed noise.
    - Change: Templeshell and Inkstorm reach 2. Nothing else moved.
    - After: each spirit adds about what the Forbidden Scroll adds to boss
      damage (+1 to +4 points of the pool), and lifts the party's lowest health,
      because the boss swings at it. The summon's own hits are 0.5–1.7% of the
      assault pool; summon damage also falls sharply when the boss's defence
      rises late in the fight, for pets as much as spirits.
    - Every objective finale, the Keeper's Trial included, is a sure clear for
      L100 squads; the trial sits with its siblings, so it was left alone.

### Phase 4: Tailed Beasts in the Clan Boss rotation (L)

Per D5, beasts are Clan Bosses, not a separate 24-hour pool:

- Beast floors are added to `CLAN_BOSS_FLOORS` and picked in the weekly
  rotation. They use the existing weekly pool (`clan-boss/_storage.ts`), party
  lobby, assaults and cron payout.
- Beast mechanics: rage at half HP (an HP phase), the charged strike from
  `towers/_boss-forms.ts`, and seal stones with `disrupt`, which means turning
  `towerTactics` on for Clan Boss floors.
- Tail count is gated by `hallTier`: 1–3 at the Compound, 4–6 at the Fortress,
  7–9 at the Citadel.
- The **Seal a Tailed Beast** objective's finale is a sealing fight against
  that week's beast. A win pays the building boost (+1 effective level per
  tail for 4 weeks, read on top of `clanUpgradeLevels` on the server and the
  client) and the weekly Beast Host with Beast Cloak.
- Painted beast art comes from a Codex brief (D5).

Status 2026-12-02. The owner ruled for **nine distinct beasts**, from one tail
to nine, each with its own painted art. The mechanics are built now, and the
beasts join the rotation only in the change that adds their art.

- **Built:**
  - The catalog, `shared/tailed-beasts.ts`.
  - `tailedBeastForClan(hallTier, weekId)`. Compound and below face 1–3 tails,
    the Fortress 4–6 and the Citadel 7–9. The week varies the pick within the
    band.
  - `tailedBeastFloor` (ids 9201–9209). More tails means more phase gates,
    guards and Seal Stones (disruptable pylons in the beast's element), and a
    faster strike.
  - `tailedBeastRagePlan`: at 50% the beast rages, hits harder, takes more
    damage, and charges a breakable strike.
  - The Codex brief, `docs/tailed-beasts-art-brief.md` (36 images).
  - Tests in `api/towers/_tailed-beasts.test.ts`, which now pin that every
    beast is playable and every image it names exists.
  - **Seal a Tailed Beast** (`seal-beast`, Compound hall, pays Fate Shards).
    Bars: Track it (explore, hunts), Prepare the seals (crafts, donations),
    Wear it down (battles and missions). It shows on the board locked until a
    beast floor is registered, so it opens by itself in the art change. The
    finale fights `tailedBeastForClan(hall, week)` with the Seal Stones on and
    the floor's round budget as the deadline. The settle records the tails of
    the beast actually fought, so a week turning mid-fight cannot change it.
  - **The building boost** (`shared/beast-seal.ts`). The clan record keeps
    `beastSeal {tails, beastId, from, until, hosts}` (server-owned). Every built
    building counts one level higher per tail for 4 weeks, capped at 50. The
    real levels never change, so upgrade costs are untouched. Members carry the
    mirror `clanBeastBoost {tails, until}`, checked against the clan record like
    `clanUpgradeLevels`. Every server read of a building level goes through the
    boost (a test lists them), and so do
    the client bonus helpers. A smaller sealing never shrinks a bigger live
    beast; a new sealing restarts the four weeks.
  - **Beast Host and Beast Cloak.** The sealing fixes the host order from the
    contributor ranking: week 1 is the top contributor, week 2 the next, and so
    on. Nobody hosts twice when four or more contributed, and no cron is needed.
    The host's sealed fighter gets +30% PvE damage and −20% PvE damage taken,
    within the existing 100/75 caps, applied with the clan jutsu at the four
    party fight starts. Never in 1v1 PvP or Tower PvP.
- **Wired 2026-12-02 (uncommitted), after Codex painted the art:**
  - Art: `public/portraits/towers/beasts/` (portrait and rage portrait),
    `public/combat-actors/beasts/` (idle and rage idle) and
    `public/clan-boss/<id>-walk-v1.webp` (four-frame map walk). The four Clan
    Bosses got walk sheets in the same pass.
  - Fights: enemy templates `beast-<id>` (stat lines copied from the Clan Boss
    with the same mechanic), floors 9201–9209 in `getFloor`, and rage forms
    `beast-rage-<id>` in `TOWER_BOSS_TRANSFORMATIONS`. Seal a Tailed Beast is
    therefore open.
  - Rotation: one more slot, `tailed-beasts`, in `clanBossPickId`. In that week
    every clan fights `tailedBeastForClan(hall, week)` through
    `resolveClanBossForClan`. The beast is pinned on the clan's progress at its
    first assault, and assault-start refuses (no attempt used) if the pin and
    the party's view disagree. Every clan meets its beast in one Clan Boss
    sector (`beastWeekSector`), so the operation pressure stays shared.
  - Client: portraits, battle bodies, the lobby portrait and the map standee
    resolve from `tailedBeastArt`. Clan Boss sheets step through all four
    frames (`steps(4, jump-none)`).
- **Owner to confirm:** the Beast Cloak numbers (+30% dealt, −20% taken), per D4.
- **Gap audit 2026-12-03** (fixed, each with a test):
  - The weekly spawn announcement read "A great foe" in a beast week; it now
    names The Tailed Beasts.
  - A party formed before its hall grew was refused at start; any beast party
    now starts against the clan's beast (`clanBossPartyFits`).
  - A progress row recreated by settle carried the rotation slot, which would
    have refused every later start that week; settle now uses the assault's
    own beast, and the first assault heals such a row (`pinClanBeast`).
  - Beast battle bodies were sized by their animal name (the nine-tails wolf
    smaller than the one-tail stag); every beast now uses the boss box.
  - Clans fighting different beasts share one ranking board. **Done
    2026-12-03 (owner: "Give bonus points to stronger bosses"):** a clan's
    whole score is raised by its beast's strength band, +0% for one to three
    tails, +10% for four to six and +20% for seven to nine
    (`CB_BEAST_BAND_BONUS_PCT`; owner lowered it from +25%/+50% on 2026-12-03).
    A clan that slays its beast still ranks above every clan that did not.
    The named Clan Bosses carry no bonus, since every clan fights the same
    one. The Clan Boss screen shows the bonus in the score note and on the
    standings.
- **Done 2026-12-03 (owner):** the world bosses' walk used `steps(3, end)`
  over the same 0→100% strip, so it never showed frame 4 (Codex found this).
  One shared rule now plays all four frames for every boss on the map, world
  and clan alike.

### Phase 5: replaced by The Catacombs

"Hollow Gate with friends" is dropped. Hollow Gate stays solo, and the 3-player
dungeon is a new place, The Catacombs (section 6). It is its own track: it needs
no objective-board work, so it can be built in parallel with Phase 1. Its clan
tie-ins land after Phase 1.

Not planned: the shared turn timer (D6) and carry-and-chase escapes.

## 5. Risks

- **Rewards:** project rules say reward rates do not change without the
  owner, so every number on pages 5 and 7 needs the owner's yes (D2).
- **PvE power creep** from jutsu, summons, the beast host and the blade (D4).
  The jutsu, summons and beast host are injected after sealing at the four
  party call sites, and the blade through `augmentSaveWithForgedDefs`. A test
  proves 1v1 PvP hydration never includes them.
- **Abuse:** points pay only from server settle paths, are capped per member,
  and count only for current members on the live run. Leaving before the
  finale forfeits the personal reward.
- **Load:** the bar sum is up to 50 projected save reads per Overview poll.
  Cache it per clan for about 15 s and invalidate on credit.
- **Tests:** every new route is registered in `server-api-routes.ts`
  (`server-routes.test.ts` enforces it). Currency moves sit next to their
  ledger rows. The raw-write ratchet must stay green.

## 6. The Catacombs (new 3-player dungeon)

Owner brief, 2026-12-01: a Hollow Gate-style dungeon for three players,
yourself included. Very strong bosses with mechanics, fought by all three
together or by one player alone. Floors go up and down like Hollow Gate.
There is no threat meter, only the floor map. A run lasts 30 minutes. Points
earned in the run are paid out in **Hollow Shards** (C5), which players save
up and spend on materials, cards and expensive named rolls.

### The run

- **Who can enter:** level 50 and up (C3), at most **2 runs a day** per
  player, by UTC day (C2).
- **Party:** 2 or 3 players (C1). One forms the party and invites the others,
  from friends, clanmates or a join code. The invite and join-code code comes
  from the Tower party (`towers/_party.ts`). Everyone must be ready to start.
  Two-player runs get bosses scaled for two.
- **Timer:** 30 minutes, sealed on the run as `endsAt` when it starts, and
  checked by every endpoint. At `endsAt` the run settles by itself: a sweep
  settles runs nobody closed. Hollow Gate has no time limit today
  (`start.ts:407`), so this is new.
- **Floors:** one seed for the run, so all three see the same boards
  (`shared/hollow-gate-seeded-floor.ts` is already pure and seeded). Each
  floor has a down-stair and an up-stair, and a floor keeps its state when
  the party leaves it. Bosses killed and chests opened stay that way, so going
  back up is safe. Deeper floors pay more points and hold harder bosses.
- **No threat or torch:** the torch, threat, ambush and ward fields and their
  per-step drain are left out. The run shows the whole floor map, in fog until
  someone in the party has seen it.
- **Moving:** each member walks alone, using Hollow Gate's server-checked
  one-tile steps (`step.ts`), so the party can split up across floors. Each
  step is broadcast to a party socket room (the `_realtime/chat-rooms.ts` room
  pattern), so members see each other move. Positions live on each member's
  own row, and the floor state lives on a shared run row. That way a step never
  waits behind a teammate's lock.

### Bosses

- One boss room per floor, plus a guardian on the deepest floor. Bosses run on
  the Tower engine with Clan Boss-style mechanics, which already exist: HP
  phases, enrage, summons, telegraphed strikes, and charged strikes that break
  on damage or a stun. Each boss is a reserved floor in
  `towers/_floor-catalog.ts`, a new id range refused by public start.
- **Party or solo:** stepping onto a boss tile opens a 20-second call. Party
  members on the same floor can join, and whoever joined fights. A lone player
  can decline the call and fight 1v1.
- **Real solo scaling:** `clampPartySize` scales a lone player as a party of
  two (`_floor-catalog.ts:791`). Catacomb bosses get their own HP and damage
  table for 1, 2 and 3 fighters. Solo must stay winnable, and much harder.
- **A solo kill pays more:** each fighter gets the boss's points, and a solo
  kill pays ×1.5, because winning alone is harder. A dead boss is dead for
  the whole party.
- **Losing a fight (C7):** you are knocked out, **lose a share of the points
  you have earned so far** (draft: 20%, set in the numbers table), and wake
  at that floor's stairs 60 seconds later. Your run continues, and the
  teammates who won keep their points. Points already lost stay lost. There
  is no hospital.
- **HP** carries between fights within the run. Heal tiles are reused from
  Hollow Gate's Keeper.

### Points and coins

- Each member has their own points ledger, which credits each source once.
  Hollow Gate's `_ledger.ts` does this per source id, so it is reused per
  member. Sources are bosses (most of the points), chests and events. Nothing
  comes from the client.
- **No new currency (C5).** When the run settles, each member's points
  convert to **Hollow Shards** (`hollowShards`, already a ledger currency) at
  a fixed rate, under a weekly cap. It is one `commitPlayerSave` that writes
  the `ledger:currency:hollowShards` row, plus `recordEconomyTxn`, plus new
  rows in `_economy-coverage.test.ts` for the Catacombs faucet and the shop
  sinks. Never raise the census `PENDING_BUDGET`.
- Catacombs becomes a second Hollow Shards faucet, beside Hollow Gate. Hollow
  Gate's own sinks (for example the key forge, 120 shards) get cheaper in
  real terms, so the numbers table must price both together.

### The Hollow Shard shop

The shop copies the Clan Exchange: a server-owned catalog, `itemId` in,
period limits, and one `mutatePlayerSave`
(`shared/clan-exchange-catalog.ts`, `api/clan/exchange/purchase.ts`). It sits
on the Catacombs entrance screen, not a new panel.

- **Materials:** graded gathered materials and hunt materials. No shop sells
  materials today, so this is a new source for them. Weekly limits per item.
- **Cards:** a Hollow Shard pack that calls `applyCardPackOpen`
  (`card-clash/_pack.ts`) with its own pack type.
- **Named rolls:** a shop reward that runs the existing roll: `rollNamedForge`,
  `buildNamedItem` and `registerNamedItem`, with the `requestId` replay.
  Monthly limit.

### Numbers (C4)

Target: **a named roll costs about 3 weeks of quality runs.** A quality run is
a full party of 3 that clears most bosses on the floors it reaches, without
being knocked out. At 2 runs a day that is about 42 runs.

Before C-3 ships, a numbers table goes to the owner for approval:
- points per boss by floor and party size, and the ×1.5 solo bonus;
- chest and event points;
- the knockout loss share;
- the points-to-shards rate and the weekly shard cap;
- every shop price, checked against Hollow Gate's shard earn rate and sinks.

### Clan tie-ins (after Phase 1)

- A Catacombs boss kill fills objective bars like any other activity.
  **Clan side built (2026-12-04):** the `catacombsBoss` activity, 12 points
  per kill, capped at 72 points (6 kills) a day, counted by every "Win battles
  or finish missions" bar. The call itself belongs in the Catacombs boss settle
  (`api/catacombs/boss.ts`, on the Catacombs branch): for each settled `won`
  boss, credit every fighter with eventId `catacombs:<runId>:boss:<floor>` and
  return the requester's `clanObjectiveCredit`. It lands once both branches
  are in one tree.
  **Catacombs side built (2026-12-05):** `settleCatacombsBossFight`
  (`api/catacombs/_boss-fight.ts`) credits each fighter of a won boss with
  eventId `catacombs:<runId>:boss:<bossKey>`. What the kills added is kept on
  the member's run row (`clanCredit`) and shown as one line on the run summary
  (owner ruling: "Run summary", no toast during the run).
- A **Clear the Catacombs** objective (`clear-catacombs`, built 2026-12-05).
  Hall tier 1. Bars: explore; Catacombs bosses, Hollow Gate dives and Relic
  Dungeon clears; crafts and donations. The second bar counts dives and
  dungeons too, so a clan whose members are under level 50 can still finish.
  Finale: The Deepest Guardian, an ordinary finale floor (9108), not a sealed
  Catacombs boss fight. Payoff (owner ruling 2026-12-05: "Third daily run, 7
  days"): every member may enter 3 times a day for 7 days
  (`api/catacombs/_clan-pass.ts`, row `catacombs-pass:<clanSlug>`). A run still
  pays at most 150 shards; the weekly cap of a member paid by a run under the
  pass is 3,150, not 2,100. It pays no Fate Shards.
- ~~Bonus points when all three members are clanmates.~~ Dropped: a Catacombs
  party can only be formed from one clan, so every party would get it.

### Size and order

Hollow Gate is about 15.7k lines of code and 11k lines of tests. Roughly half
of the Catacombs is new: the party run row, ascend, the timer and auto-settle,
the socket party room, Tower-engine bosses with solo scaling, the coin, the
shop, and a new HUD. Reused: the floor generator, the step checks, events,
the ledger and the terrain renderer (made themeable).

1. **C-1:** party, run row and timer, shared seeded floors with up and down
   stairs, the party room, the HUD, the level-50 gate and the 2-a-day limit.
2. **C-2:** three Tower bosses with 1/2/3-fighter scaling, the boss call, and
   knockout with point loss and respawn.
3. **C-3:** points and the conversion to Hollow Shards at settle, after the
   owner approves the numbers table.
4. **C-4:** the Hollow Shard shop: materials, cards, named rolls.
5. **C-5:** a live e2e journey with three clients, then the clan tie-ins.

### Owner rulings (2026-12-01)

- **C1. Party size:** 2 or 3 players. Two-player runs are scaled for two.
- **C2. Runs a day:** 2 per player.
- **C3. Level gate:** level 50.
- **C4. Numbers:** a named roll costs about 3 weeks of quality runs. The full
  table goes to the owner before C-3.
- **C5. Currency:** no new currency. Pay and price in Hollow Shards.
- **C6. Art:** Codex art briefs: a painted room set (about 12 rooms × 2 views
  plus props) and painted bosses, reviewed by the owner. The terrain
  renderer's hardcoded room map becomes a theme.
- **C7. Losing a boss fight:** knocked out, lose a share of the run's points,
  respawn at the stairs.

Still open: the knockout loss share (draft 20%) and every number in the C4
table.
