# Coast of Exiles: plan for the coast world (levels 75-100)

The [NPC placement guide](plans/npc-world-placement-plan.md) maps the keepers, crews and faction bosses across all five regions.

Written 2026-12-06. Source: the 12-page "Coast of Exiles / owner review" deck posted in Discord #random on 2026-12-06, plus the owner's rulings on it the same day. Most of it was built on 2026-12-06 to 12-08; the italic notes under each phase in section 13 say what is built and what still waits for art.

This plan turns the deck into work on the coast world we already have (sectors 101-150, code namespace `coast`). It reuses the coast quests, cast, land contests, Landings, Clan Objectives, tournaments and the Hollow Gate run model wherever they fit, and says plainly where something new must be built.

## 1. Owner rulings this plan follows

These came from the owner on 2026-12-06 and are not open questions.

1. **Queues are merged across factions.** A faction is a label on an entry, not a separate queue.
2. **One shared currency for all five factions.** A player may only use the specialty shop of the faction they pledged to.
3. The summoning animals, Forbidden Scroll and Tailed Beast names stay.
4. Every payout, random draw and seizure roll is decided by the server.
5. Claude makes the first balance, UI and art decisions; the owner changes them if needed.
6. The coast is a new add-on world. Claude decides how it relates to Clan Objectives.
7. Named NPCs may reuse the existing 3D models. Claude may commission any artwork needed. Coast sectors are remade with Codex in the same way the home world rebuild is being done (trial sector first, then the rest).

Every number in this plan is a first decision by Claude and can be changed by the owner.

**Owner rulings 2026-12-07:** the specialty goods' prices and limits (Fate Cord and Trait Cord 120 Tide Coins, 2 a week; Tracked Whistle 90, 3 a week), the coast wild-pet table and the expedition numbers (Infamy costs, Spoils, blessings, shop prices, the 1,000 Tide Coin bank cap) are approved as drafted. In an expedition party every member's daily run counts. The champions' names and the faction job pay are still DRAFT.

**Owner rulings 2026-12-09:** champion names, trial boss names and titles, job pay (40 Tide Coins, 15 standing), clan lead pay (60/20), Rounds credit, the Standing Record's 50, the rematch depot numbers and The Folded Cut (Kakeya's name included) are approved as drafted. Job sizes about doubled (10 explores, 6 gathers, 2 patrols, 3 garrison wins, 10 materials). King of the Hill pays 12 iron sand, 8 binding fiber, 8 heartwood bark, 4 rime crystal and 120 Tide Coins, once a day per player. Each trial badge pays 2,000 ryo once. Still DRAFT: party health scaling, boss strength and the Warlord forms.

## 2. What already exists and gets reused

| Deck idea | What we already have | Where |
|---|---|---|
| Saltstair, Urabe, the boat | Region 1, Urabe at Saltstair Slip 101, "The Shuttered Boat" quest | `api/quests/_catalog.ts`, `shared/coast-cast.ts` |
| Reed Relay, Hagino, the courier | Hagino at the Relay House 113, courier ambush at The Folded Cut 119 in Crossing War II | `_catalog.ts`, `_coast-script.ts` |
| Regional rounds (four per region) | 20 Rounds lines, tiers I-IV per region | `api/quests/_coast-rounds.ts` |
| Land contests | Declare, 24 h notice, 48 h window, target 15, 75 scrolls | `api/coast/_land.ts` (`COAST_LAND`) |
| Landings | Founding Camp, Landing Hall, Defended Landing, works, clan town | `api/coast/_landing*.ts`, `_town-presence.ts` |
| Clan Hall projects, rewards table | Nine live Clan Objectives with the same bars, finales and Field/Veteran/Elite rewards | `shared/clan-objectives.ts`, `api/clan/_objective-*.ts` |
| Revenge rematch | "Avenge the Clan" already seals a recorded rival and pays a `rival-banner` | `api/clan/_clan-rival.ts` |
| Live brackets | Single-elimination tournaments (pet, 2v2, ranked, standard, tile-card) with signup and ready check | `api/tournaments/`, `shared/tournaments.ts` |
| Expeditions with blessings and banking | Hollow Gate run token, augments, weekly affixes, extract-or-continue | `api/hollow-gate/` |
| Standing | Choice options stamp `character.questStandings` strings, already read by quest lines | `api/quests/_engine.ts` |
| Broker shop | Clan Exchange and Catacombs shop (weekly limits, locked cards, server prices) | `ClanExchange.tsx`, `features/catacombs/CatacombsShop.tsx` |
| Announcements | `announce()` | `api/_announce.ts` |

Things that do **not** exist and must be built: factions, numeric standing, pledges, the shared currency, brokers and their stock, the faction actions, PvE expeditions on a coast sector, the Infamy budget, the weekly crossing, king of the hill, and the Warlord trials.

## 3. Relationship to Clan Objectives (owner item 6)

The coast does not get a second copy of the Clan Hall project engine. The eight projects on deck page 6 are the live Clan Objectives (PR #198), so coast clans use them as they are. The coast only adds:

- coast activities that credit the existing bars (coast explore, coast patrols, garrison wins, expedition clears, faction jobs);
- a coast form of **Avenge the Clan**, which is the deck's rematch (section 8);
- the faction parts that sit on top of the clan: banner, dojo specialty, faction actions.

The deck's "Fortified Dojo at clan level 7 after Claim New Ground" is the existing Hall tier Dojo, earned through the existing Claim New Ground objective.

## 4. The five factions on the map

Each faction gets a hideout and a broker in a real coast sector. Each one is tied to a coast story line that already fits it, so the current quests become each faction's introduction instead of being thrown away. All five hideouts are open by level 80 (regions 1 and 2), so nobody has to wait until level 90 to pick their faction.

| Faction | Theme | Hideout and sector | Broker (reuses an existing model) | Existing line it absorbs |
|---|---|---|---|---|
| **Broken Banner** | Scouts and soldiers who lost their lord | **Harbor Barracks**, a new point of interest at Needle Shoal 104 | **Iwao**, the gate captain beaten in First Footing. He stands down and leads them. | First Footing and The Crossing War |
| **Iron Sovereigns** | Smiths and artificers | **Forge Hall**, a new point of interest beside the Boatwright's Slip at 101 | **Urabe**, the boatwright | The Boatwright's Tools I-III |
| **Wild Ascendants** | Beast keepers and breeders | **Beast Sanctuary**, a new point of interest at The Hound Trace 109 | **Ashigara**, the trace keeper | Untamed Coast I-III |
| **The Nameless** | People struck off every roll, and the scribes who hide them | **Hidden Archive**, a new point of interest under Low Water Quay 116 | **Ukishi**, the quay defector | The Uncounted I-III |
| **Black Veil** | Smugglers and gamblers | **Smugglers' Den**, a new point of interest at The Folded Cut 119 (already the "concealed dispatch") | A new gambler character, placeholder name **Kakeya**, on a reused model | New series "The Folded Cut I-III" (section 6) |

The Barracks is not put inside the Unmoored Garrison (107), because First Footing and Crossing War I both fight there. Every hideout is a new point of interest (section 4a), so no existing quest site changes.

Neutral characters:

- **Orito** at the Record House 105 keeps the standing records for all five factions. Every faction's standing shows in the Coast journal.
- **Hagino** at the Reed Relay 113 sends players on expeditions and keeps the travelling shop where Spoils are spent.
- **Kusabi** (120) and **Haizumi** (136) post faction jobs in regions 3 and 4, so there is faction work in every region.

The Hound Trace (109) is a contestable sector. The Beast Sanctuary stays open to everyone whichever clan holds the sector.

The patrols already rename themselves "Masterless" once a region's Crossing War quest is done. That name stays; the Masterless are Broken Banner deserters who never came in.

Two cast details to check when the brokers are added:
- Iwao is a `boss` in `shared/coast-cast.ts`. The broker needs a `keeper` entry with his face, and the cast tests must allow one character to have both roles.
- Kakeya's model must not be worn by another named character met in sector 119. That is the cast rule now; the couriers there are foes.

## 4a. New points of interest

Owner item 7 lets Claude add points of interest for Codex to paint. A point of interest is a site in a region's `layouts.json`: id, name, role, verb, description, approach tile, footprint, sprite, scene and optional interior floors. It comes into the game through `scripts/admit-coast-world.mts`, and its art through `scripts/admit-coast-art.mts` within an art budget the owner has approved. Codex paints a site and its interior, and Claude writes the brief, admits it and wires the game to it.

Site ids follow the existing pattern `<region>-<kind>-<sector>`. Each point of interest goes in a sector that no current quest fights in, or in one that it can share without changing a quest. Every new site needs a matching shipped painting, or `test:release-assets` fails.

| New point of interest | Sector | Used by | What Codex paints |
|---|---|---|---|
| Harbor Barracks | 104 Needle Shoal | Broken Banner hideout and jobs | Building + 1 interior floor |
| Forge Hall | 101 Saltstair Slip | Iron Sovereigns hideout | Building + 1 interior floor |
| Beast Sanctuary | 109 The Hound Trace | Wild Ascendants hideout | Building + 1 interior floor |
| Hidden Archive | 116 Low Water Quay | Nameless hideout | Stair entrance + 1 interior floor |
| Smugglers' Den | 119 The Folded Cut | Black Veil hideout | Cave mouth + 1 interior floor |
| The Emptied Garrison (expedition gate) | 107 Unmoored Garrison | Region 1 expedition. It opens only after Crossing War I, so the quest fights there come first. | Breach in the garrison wall + 3 act floors |
| Relay Ford (expedition gate) | 113 The Reed Relay | Region 2 expedition, the first one built | Reed ford + 3 act floors |
| Antler Run (expedition gate) | 121 Antlerwash Ford | Region 3 expedition | Forest trail head + 3 act floors |
| Horned Rim Climb (expedition gate) | 131 The Horned Rim | Region 4 expedition | Pass gate + 3 act floors |
| Keelroot Descent (expedition gate) | 147 Keelroot Saddle | Region 5 expedition | Shadow trail + 3 act floors |
| Wreck Camp | 117 The Sounding Ledge | Tide Run: stranded crew and payroll chest | Camp site |
| Refit Slip | 111 The Brine Steps | Tide Run: boat refit and the crossing | Slipway |
| Three hill markers | 110 The High Sill | King of the hill | Three painted hill plates |
| Rematch depot plate | any contestable sector | Rematch depots (three per contest) | One depot plate, used three times |
| Watch checkpoint | 118 Reedwatch Rise (beside the Watch Post) | Black Veil freight inspection and the Folded Cut quests | Toll gate |
| Standard Breach | 143 Splitvein Ridge | Trial: The Shattered Standard (Iron Marshal) | Trial site + arena floor |
| Phantom Bell | 141 Bellroot Verge | Trial: The Nameless Hunt (Phantom Fang) | Trial site + arena floor |
| Covenant Pool | 145 Pool of the Second Sky | Trial: The Black Covenant (Dusk Arbiter) | Trial site + arena floor |
| Throne of Exiles | 150 The Last Crown | Final fight against the Warlord's Champion | Throne room floor |

New quests may add more points of interest of their own when a quest needs a place that does not exist. Each one is added to this table before Codex gets the brief.

## 5. Currency, standing and pledges

### 5.1 One shared currency: Tide Coin (owner named it 2026-12-06)

- New ledger currency field `tideCoins`, added the same way `hollowShards` was: `api/save/_state-ownership.ts`, `shinobij.client/src/lib/save-ownership.ts`, `api/_economy.ts` (`ECON_CURRENCIES`), the character type, and the tests that pin the list (`_currency-ledger.test.ts`, `_economy-writer-census.test.ts`, the ownership golden master, `_state-ownership-parity.test.ts`).
- Earned from faction jobs, Rounds, expeditions (banked Spoils convert to Tide Coins), the Tide Run and bracket prizes.
- Spent at brokers.
- Urabe's 3-for-1 exchange from the deck is dropped, because there is nothing to exchange.

### 5.2 Standing, one number per faction

- New server-owned field `character.coastStanding`: `{ banner, sovereigns, wild, nameless, veil }`. Each holds a number from 0 up, written only by the server. Built in Phase 0 as `server-mirror-char` in `_state-ownership.ts`: the existing mirror loop in `api/save/_sanitize-progression.ts` keeps the stored copy on every save, so no extra sanitizer block was needed. Helpers live in `shared/coast-factions.ts`.
- Ranks: **Known** (0), **Trusted** (100), **Proven** (300), **Sworn** (700).
- Standing comes from faction jobs, the faction's intro quests, expeditions and existing quest choices (5.4).
- Standing is kept when a player changes pledge.

### 5.3 Invitations and the pledge

- Reaching **Proven** with a faction earns its invitation. A player can hold several invitations.
- Proven needs one of two things:
  - the faction's introduction (its quest I) plus three of its faction jobs;
  - or one of its expeditions cleared at an effective level of at least the player's level minus 2 (deck page 2).
- Pledging is done at the broker. The new field `character.coastPledge` holds `{ faction, at }`, owned by the server.
- A player can change pledge once every 7 days, and not while their clan has a coast contest posted or open (deck: "between contests").
- The shop works as follows:
  - Anyone at Trusted standing can buy that broker's **common goods**.
  - **Specialty goods** and the faction action need the player's pledge to that faction (owner ruling).
  - The faction action also needs the player's clan banner to match and the clan Hall at Dojo tier or higher (deck page 3).

### 5.4 Giving existing choices faction meaning

Existing `questStandings` strings stay exactly as they are, so old saves do not break. A table maps some of them to one-time faction standing, applied when `coastStanding` is first computed for a player, so current players are credited for choices they already made:

| Existing standing | Faction credit |
|---|---|
| `tide-tallies-carried` | Nameless +25 |
| `uncounted-quay-pass`, `uncounted-salt-pass`, `tale-packet-opened` | Black Veil +25 each |
| `uncounted-watch-order`, `uncounted-dispatch-pass`, `rime-sentry-warmed` | Broken Banner +25 each |
| `tale-collar-cut` | Wild Ascendants +25 |
| `tale-runner-witnessed`, `tale-letter-carried`, `uncounted-runner-named` | Nameless +25 each |

The table lives in `shared/coast-factions.ts`. A test checks that every key in it is stamped by some choice.

As built in Phase 0, this credit (and the finished-quest credit in section 6) is never written to the save. `coastStandingTotals` adds it to the stored `coastStanding` each time standing is read, working from the server-owned `questStandings` and `questLines.done`. So each choice or quest counts exactly once whether it was finished before or after this ships, and no "first computed" step is needed. Stored `coastStanding` holds only standing earned from jobs, Rounds and expeditions.

## 6. Reworking the current coast quests

Nothing is deleted. The quest lines stay playable, keep their ids, and any rewards already claimed are kept. The changes are to wording, to where things happen, and to which faction gets standing.

**Main line: The Crossing War (unchanged spine).**
- First Footing: after Iwao's defeat, his last scene changes so that he stands down and says where the Harbor Barracks will be. Saves that already finished the quest see Iwao at the Barracks without replaying anything.
- Crossing War I already unlocks land contests. It now also adds one step that sends the player to Orito, who explains the five factions and records standing.

**New short neutral line: "The Standing Record" (Orito, level 75, after First Footing).**
- The player meets each broker that is open to them. Meeting a broker counts as discovering them (deck page 2, step 1).
- It pays a small amount of Tide Coins and no stat points, so the stat-point totals stay at what the owner set.

**The faction side series become faction introductions.**

| Series | Faction | Change |
|---|---|---|
| Boatwright's Tools I-III | Iron Sovereigns | Same quests. Urabe speaks as the Forge Hall's master. Each quest gives Sovereigns standing (+50, +75, +100). |
| Untamed Coast I-III | Wild Ascendants | Same quests. Each gives Wild standing (+50, +75, +100). III unlocks the Tracked Whistle recipe at the broker. |
| The Uncounted I-III | The Nameless | Same quests. Each gives Nameless standing (+50, +75, +100). Existing choices map as in 5.4. |
| Crossing War I-V | Broken Banner | Each finished main quest gives Banner standing +50, because the Banner is made of the soldiers who stood down. |
| **The Folded Cut I-III** (new) | Black Veil | Three new quests, levels 80, 85 and 90, given by Kakeya at the Smugglers' Den (119). I runs a freight load past the new Watch checkpoint at Reedwatch Rise (118). II smuggles a register out of the Chronicle Ruin at The Sunken Record (124). III ends in a two-Hold boss fight against the checkpoint's seizure captain at 118. The quests follow the house rules: a real tool made from coast sites, hard bosses, and lines an actor can say aloud. |

Standing for these series is credited the same way the 5.4 table credits choices: a quest that is already finished counts, once, when `coastStanding` is first computed. So a player who finished Boatwright's Tools before this ships still gets the Sovereigns standing.

The stat-point budget the owner set (505 in total) is not raised. The Folded Cut pays ryo, Tide Coins and standing only.

**Rounds (20 lines) become regional keeper jobs.**
- Their content stays the same. On claiming a Rounds tier, the player picks which faction gets the credit: standing plus Tide Coins, according to the job's weight. Once the player has pledged, their own faction is offered first.
- This must not be built as a `choice` stage with a `standing`. Rounds are kind `tale`, and `_catalog.test.ts` only lets a tale stamp `tale-*` standings, with the count pinned at 14. Instead, the claim action takes a `faction` field, and the server checks it and credits `coastStanding`.
- The deck asks that each job says who benefits, what completes it and which currency it pays. The quest view already sends the text, so this is a wording change on the server.

**New repeatable faction jobs.**
- Each broker offers three jobs a day, picked from the activities the coast already has: explore, gather or fish at a coast site, patrol fights, garrison fights, and delivering coast materials.
- Each job pays a fixed amount of Tide Coins and standing. A player can do up to 6 faction jobs a day in total.
- They are built as a small daily board on the broker, not as quest lines, so they do not take any of the 3 active quest slots.

**Tales (10 lines).** No change except the standing mapping in 5.4.

*Built 2026-12-07 (Claude):*
- *The Standing Record is `api/quests/_coast-standing-record.ts`: a tale in its own series `coast-record`, worth no marks, with no tool and no fight, gated on First Footing at level 75 in region 1. Orito names all five houses. Urabe (Forge Hall, at the slip), Iwao (Broken Banner, at Needle Shoal) and Ashigara (Wild Ascendants, at the Hound Trace) speak for their own. The Nameless and the Black Veil are only named, because their houses are in Brackwater. It pays ryo at weight 3 and 50 Tide Coins (DRAFT). Tide Coins are a new quest reward field (`rewards.tideCoins`), paid in the claim's own write and logged as `quest.tide-coins`. Until Wave 2 merges, each house is met at its keeper's own place, not at its hideout. It does not yet count as discovering a broker.*
- *First Footing's closing scene now opens with Iwao standing down. Crossing War I did not get a new step: inserting a step would move every in-progress player's position. Its closing scene instead gets one Orito line about the five houses, heard only until the Standing Record is done.*
- *The first quest of each faction series ends with its keeper naming the house: Urabe as the Forge Hall's master, Ukishi for the Nameless, Ashigara for the Wild Ascendants. Series standing (+50/+75/+100) was already built in Phase 0, as `COAST_QUEST_STANDING` in `shared/coast-factions.ts`.*
- *Built 2026-12-08, after the Wave 2-5 art merge: Iwao stands at the Harbor Barracks (`saltstair-hideout-104`) for every player who has finished First Footing (`api/quests/_coast-residents.ts`). Two resident groups may now share a sector without standing side by side. The hideouts, the Wreck Camp, the Refit Slip and the hills are opened from their own painted sites; the stand-ins are gone.*

## 7. Brokers and the faction actions

Each broker screen is a new tab inside the existing coast building view, built from the Clan Exchange card pattern (ready, locked and limit-reached states). It is not a new panel.

- Each broker shows 5-8 rotating offers priced in Tide Coins, with weekly stock limits (deck page 2).
- The rotation is decided on the server, seeded by week and broker.

| Faction | Specialty goods (pledged members only) | Faction action (needs pledge, matching banner and clan Dojo) |
|---|---|---|
| Broken Banner | Cartographer's Seal: shows the next act's route before you commit, in an expedition | **Rally Standard**: planted at an active clan objective finale or expedition lobby. Same-faction allies who already have access may join. Each arrival fills one party slot, and the call closes when full or finished. It never moves anyone across the world map. |
| The Nameless | Illuminated Page: adds one more blessing option at the first shrine, up to 4 | **Third route**: once per expedition, reveals a third route at a two-route fork. The party picks one and the others close. |
| Black Veil | Blind Stock: one random ordinary good from the stock of every broker the player has dealt with (any standing above zero), with every item equally likely | **Contraband freight**: load one paid freight slot on a Tide Run or an expedition. The direct checkpoint shows a 1-in-3 seizure chance. A detour adds an escort fight and skips the inspection. Seizure or a lost escort pays nothing. |
| Iron Sovereigns | Fate Cord: before forging a personal weapon, choose whether it rolls one or two effect tags | **Clan blade twice**: a Sovereign-banner clan may finish Forge a Legendary Blade twice and own two named blades. Two eligible members carry one each. Other banners can field one. |
| Wild Ascendants | Trait Cord: choose which parent's ordinary trait passes on in breeding | **Tracked Whistle**: blow it toward an unlocked coast region. One of that region's beasts answers from a den, rolled with Explore's rarity odds, and 0.05% of whistles call a legendary instead. The hunter travels to the den sector, sees the beast there and tries to capture it. One trail at a time per hunter. Capture uses the normal odds. (**OWNER 2026-12-08**: pick a region, not a species, and travel to the den.) |

Notes:

- The Fate Cord removes the luck from one or two tags, but it does not add a tag that forging cannot already roll. Named weapons already roll their tag count from `NAMED_WEAPON_TAG_COUNTS` in `api/craft/_named.ts`, and a single tag is stronger than each of two, so the choice is a real trade. Tag percentages are still rolled as normal, following the owner's named-weapon rule.
- **OWNER 2026-12-06: both Sovereign blades work in PvP**, like the single blade every clan has. This is a deliberate faction edge the owner chose.
- **Clan blade twice needs a data change.** The clan record holds one `clanBlade` (`api/clan/_clan-blade.ts`). Two blades means a second slot (`clanBlade2`), plus its holder rotation, sanitizer and the projection into fights. The blade's projection must never reach the client or the save, which is the trap found on 2026-12-02.
- The Trait Cord fits breeding as it works now: breeding seals an ordinary or apex trait at the start, with odds of 45/45 for the two parents, 9 for an alternate and 1 for a random trait (`api/pet/_breeding.test.ts`). The cord sets which parent's ordinary trait is used. It never touches the apex or chromatic odds.
- The coast wild-pet table is built (`shared/coast-wild-pets.ts`). A Tracked Whistle trail leads to a den sector in the chosen region. The server rolls the beast when the whistle is blown: rare at Explore's rare-to-standard ratio (0.85 : 2.8, about 23%), otherwise standard, then one of the region's beasts of that rarity. **OWNER 2026-12-08:** 0.05% of whistles call a legendary instead, drawn from the legendaries Explore can meet by day (`COAST_WHISTLE_LEGENDARIES`, wild-spawnable and not night-only; 28 today). No whistle finds a mythic. The encounter starts only while the hunter stands in the den sector (`sectorPresenceBlock` in `api/pet/encounter-start.ts`). In the coast world the den shows a Capture button beside Explore (`CoastWhistleDen.tsx`). Following it is a normal wild search: it counts against the daily search limit, and a whistle is refused before it is spent once that limit is used up.
- The Clan Objectives blade already works in PvP (owner ruling 2026-12-02). The deck's "PvE blade" wording is wrong and is not followed.
- Blind Stock, the seizure roll and the Whistle trail are all server rolls (owner item 4). The seizure chance shown to the player is the real one.

## 8. Clan banner and the rematch

**Banner.**
- The clan record gets `coastBanner: faction | null`.
- The leader sets it at the Clan Hall. It can change only after every active faction contest the clan is in has ended.
- Members pledged to the banner can represent it in faction events. Every member can still help build the dojo and use the clan's shared benefits (deck page 3).
- The clan town already shows the clan's logo on a painted banner. That banner gets a painted faction crest (art list, section 12). No CSS shapes are used for it.
- The roster check (deck: "lock the event roster") uses the frozen contest rosters that `_land.ts` already writes.

**Rematch (deck page 8) = the coast form of Avenge the Clan.**

- **Fix first:** `api/coast/_land.ts` never calls the clan-rival recorder, so losing a coast sector does not unlock Avenge the Clan, even though its lock text says "or takes your land". `settleCoastContest` should record the loss for the old holder with reason `'land'`. This is a small fix that stands on its own and should go in first.
- When the rival is a coast clan, the Avenge run gets **three rematch depots**:
  - The depots open 24 h after notice and stay open for 48 h.
  - **Avenge the Clan:** at each depot the raiders beat the rematch NPC guard. The first win at a depot gives 1 raid mark.
  - **Hold Your Ground** (given to the holder automatically): deliver 10 binding fiber to a depot and beat the NPC ambush. The first delivery there gives 1 defense mark.
  - When the depots close, more raid marks wins a copy of the rival's banner (the existing `rival-banner` payoff). A tie or more defense marks lets the holder keep it.
  - Supply runs give no land points. Land and revenge stay separate contests with separate results.
- This uses the existing Avenge objective, its finale floor and its payout. The new parts are the depot state and the defender side.
- Avenge the Clan needs Hall tier 3 (Fortress). The deck also calls the rematch a "War Fortress project", so the tier stays as it is.

## 9. Expeditions (deck pages 11-12)

Each of the five regions has one expedition. All five expeditions, three Warlord trials and the Throne use three-quarter maps for both scouting and active runs. See [the guide to all 27 floors](underground-expeditions.md#the-unmapped-coast) for the controls, routes and champions. Quest fights in the surrounding sector are separate.

| Region | Expedition gate | Opens when | Champion |
|---|---|---|---|
| 1 Saltstair | The Emptied Garrison, 107 | Crossing War I done | Commander Tsurugi |
| 2 Brackwater | Relay Ford, 113 | region 2 open | Sabaki of the Ford |
| 3 Briarwood | Antler Run, 121 | region 3 open | Kojika the Stag Mask |
| 4 Whitecrown | Horned Rim Climb, 131 | region 4 open | Iwakaze of the Rim |
| 5 Hushcrown | Keelroot Descent, 147 | region 5 open | Mother Nekko |

**Party size.** Go alone or form a group of two or three. A Rally Standard opens the room to the faction. Each member sees the same decisions, recommends a choice and keeps their own appearance on the floor. Only the leader commits a choice. The server seals the party, timer and shared run and keeps a payment record for each member.

**How an expedition runs.** The run row is owned by the server, entry is sealed, encounters are resolved on the server, and the run ends with extract or forfeit.

- **Acts.** An expedition has three acts of encounters in the sector, then a champion fight.
  - At the Reed Relay, act I is a choice: intercept the courier (beat him before delivery to recover the pouch; the act II convoy then loses an opening hazard) or follow him to the cache (let him go, finish the pursuit, and open a bigger cache and a different encounter).
  - **The Nameless third route** is a third option at that choice for pledged Nameless players: get ahead to the relay and defeat the escort there to enter act II with the courier's pouch.
  - Encounters are the existing world AI fights at the sector's level, so the existing boss forms and Holds can be used.
- **Infamy** is a budget from 0 to 8 that the player spends on penalties before entering:
  - reinforcements (more enemies);
  - the Hollow Gate weekly affix types: elites, enemy HP, traps, and the torch or threat clock.
  - Higher Infamy pays more and is needed for stamps.
- **At the shrine.** Choose a Shrine Blessing or take a school favour. The party can spend 10 Spoils once to reveal up to two more useful options. A healthy party draws from the five persistent blessings. A wounded party also has a chance to draw Second Wind for immediate healing.
- **Bank or continue.** At each checkpoint the player can bank the faction currency earned so far (Spoils turn into Tide Coins, and the player's standing goes to their pledged faction), or go on to the next act. Losing a fight ends the run and forfeits anything not yet banked. Hagino's travelling shop takes Spoils during the run for supplies or recovery.
- **Limits.**
  - One expedition run per day per player across all five (owner, 2026-12-06).
  - The deck's minimum effective level of 83 for a region-1 Proven clear uses the player's level minus 2.
  - Blessings expire when the run ends.

**Free exploration.** Enter a site to inspect landmarks and cross floors before setting out. Existing quest gates apply. The briefing displays the selected Infamy, time limit, Spoils rate and entry rule. The five expeditions share a daily allowance. The trials and Throne do not consume it.

## 10. Live and weekly competitions (deck pages 9-10)

All competitions use merged queues (owner item 1). Anyone pledged to any faction enters the same queue, and the entry is labelled with the faction.

### 10.1 Brackets (shinobi duels, pet bouts, tile cards)

- These reuse the tournament system in `api/tournaments/`. Coast brackets are tournaments with `coast: true` and a faction label on each entry.
- They have 8 entries and are cancelled below 4. Signup lasts 10 minutes, and each match has its existing ready check (30-300 s, set to 120). A no-show after seeding forfeits (`resolveNoShow`).
- **Ties are different from the deck.** The deck says to replay a drawn bout. The tournament system instead breaks a tie with a seeded coin flip (`tieWinner` from `matchSeed`). The owner chose the coin flip on 2026-12-06.
- **Only one tournament can run at a time** across the whole game (`game:tournaments:current`). A coast bracket and a home tournament cannot run at once. The admin screen picks which one runs.
- The champion picks two posted broker goods and the runner-up picks one. Each member of the champion's faction gets one free broker stock refresh within 24 hours. A repeat win renews that window but does not add extra refreshes.
- **Built 2026-12-07.** The prizes are paid by `api/coast/_bracket-prize.ts`: picks and the restock are claimed at any broker (`/api/coast/faction` `bracket-pick` and `bracket-restock`), each pick is one receipted save write, and an award row pays a bracket once. The admin screen has a "Coast bracket" box.
- **Tile-card mode built 2026-12-07** (`card` in `shared/tournaments.ts`, `api/card-clash/_tournament-duel.ts`). Any tournament can be tile-card, coast or not. A round is an ordinary Chronicle showdown opened from the board with each player's saved deck. It is bound to the bracket, so it pays no Legacy, Chronicle Points, Circuit or clan credit. The duel's own turn clock ends an abandoned duel. At the round deadline, a player who opened the duel beats one who never did; otherwise more life points wins, and the seed breaks an exact tie.
- Brackets are **created by an admin** (the Admin Tournaments screen), not on a timer. This follows the pre-launch rule that events are started by hand.

### 10.2 The Tide Run (the deck's "weekly crossing", renamed)

The deck calls it "the weekly crossing", but "The Crossing War" is already the main quest line, so this event is called **the Tide Run**.

- **Sides.** Each week the five factions are split into two sides, so there are always enough players (owner item 1). The split rotates so that over five weeks every faction has been on the opposite side from every other faction. One volunteer clan leads each side, and the lead rotates weekly among volunteers.
- **Places:** the crew and the payroll chest wait at the Wreck Camp (117). The boat is refitted and launched at the Refit Slip (111), which is also the crossing. Both are new points of interest in region 2, so any player who has reached region 2 can take part.
- **Three objectives**, each banked once per side, and different members can finish each step:
  - escort the stranded crew home;
  - refit and launch the boat;
  - recover the payroll and deliver it from camp to the crossing.
- **Raids.** While the payroll chest waits at camp, the other side can beat its NPC guard and carry it back to their hideout, once per operation. The owning side can win it back. A delivered chest is safe.
- **Scoring.** At the weekly deadline (Monday 00:00 UTC, the existing week clock):
  - The winning side's factions get 2 faction points each, a draw gives 1 each, and a loss gives 0.
  - No activity at all gives 0 to both sides.
  - The winning side's lead clan gets the next escort contracts, and the losing side's lead clan gets interception jobs (every pledged member of each, as built below).
- **Lead clans built 2026-12-07** (owner ruling: lead = banner + job board; `api/coast/_tide-leads.ts`). A founder or leader offers the clan under its banner's faction. Each week, each side's lead is taken in turn from the offered clans on that side and is then fixed for the week (a side nobody has offered for stays open until a clan does); its name shows on the Tide Run. The week after a decided run, each pledged member of the winning lead clan holds three escort contracts, and each member of the losing lead clan three interception jobs. **DRAFT:** 60 Tide Coins and 20 standing each; the needs are 2-5 activities. The Tide Run also opens from the painted Wreck Camp, the Refit Slip and the hideouts, by site id, once Codex's Wave 2 and Wave 4 art lands.
- **Faction points** are shown on Orito's record. They give a cosmetic weekly ranking only, never combat power.
- **Building it.** The fights are coast world AI fights. The objectives are server-owned bars like the Clan Objectives bars. The chest is one KV row with its holder, under a lock.

### 10.3 King of the hill

- **Format:** two clans of four players each, three marked hills, one hill active at a time for three minutes. A player standing alone on the active hill for five seconds captures it, and the holder scores 1 point every five seconds. If both sides are on the hill, scoring stops. The first clan to 60 points wins; otherwise the higher score after nine minutes wins.
- **Where:** three painted hill markers on The High Sill (110). It is in region 1, so every coast player can reach it, and it is not a contestable sector.
- **Why it is last:** nothing like it exists yet. Tower team PvP is 2v2 only, and the game has no hill capture. It is built **last**, on world presence in a coast sector (players standing on tiles) and the world duels the coast contests already use. It is not built as a new 4v4 battle engine.
- **Prize:** the winning clan gets the first harvest of the marked bonus deposit. A draw leaves the deposit open to both clans. A match nobody scored in (0 to 0) opens no deposit, so two clans cannot book empty matches against each other to collect (audit fix 2026-12-07; owner to confirm).
- **Built (2026-12-07, owner ruling "clan challenge"):** a clan's founder or a leader challenges another clan at any hill marker and names four members; the other clan's founder or a leader has 30 minutes to accept (naming four) or decline, and the match starts ten minutes after acceptance. Rules in `shared/coast-hill.ts`, matches in `api/coast/_hill.ts`, endpoint `/api/coast/hill`, view `CoastHill.tsx` behind a "King of the Hill" button at the three hill sites (those sites arrive with Codex's wave 4 art). The server scores from world presence every two seconds: a named player on the marker tile or a touching tile is on the hill, and the hills turn over West Cairn, Splitstone Crest, Tideward Rise. The deposit is the High Sill iron ledge: each named player of the winning clan (both clans on a draw) takes one harvest of **6 Iron Sand (DRAFT)**, standing within two tiles of the ledge, within a day of the bell.

## 11. Warlord trials at level 100 (deck page 12)

- **Stamps.** Each region (territory) has its own record.
  - A clear at level 100, at an effective level of 100 or more and Infamy 8, with all three acts and the champion beaten, earns one Conqueror's Seal.
  - The first such clear in a territory records its stamp. Five clears in one territory give five Seals and one stamp.
- **Stamps built 2026-12-07** (`api/coast/_warlord.ts`, row `coast:warlord:<slug>`). An expedition payout records the clear when the player and the run are both level 100, the run carried Infamy 8 and the champion fell. The journal shows the five stamps, the Seals and what is still needed. The Seals are only counted for now: nothing spends them yet. The trials and the Throne are built (see the Phase 7 note), on stand-in boss art.
- **Trials.** All five stamps open three trials, which can be done in any order. The first clear of each gives its title and emblem.
  - The Shattered Standard at the Standard Breach (143), ending with the Iron Marshal.
  - The Nameless Hunt at the Phantom Bell (141), ending with the Phantom Fang.
  - The Black Covenant at the Covenant Pool (145), ending with the Dusk Arbiter.
- **Throne of Exiles.** Once all three trials are clear, the player fights the Warlord's Champion in the Throne of Exiles at The Last Crown (150). That sector stays shut until The Crossing War V is done, as it is now. The first win gives the title Conqueror of Exiles, and every win gives one Warlord's Regalia pick (below). A failed run can be retried and the stamps are kept.
- **Bosses.** All four are new. They use reused models with new portraits and battle sprites, and boss forms made the same way as the coast quest bosses (forms are trades, never heals). The owner's ruling that bosses should be hard applies.
- **Where it shows.** The qualification view is a section of the Coast journal, not a new panel. It shows the five stamps and exactly which clear is still needed.
- **Regalia.** Regalia is a relic, so the existing relic roster rules apply: one bonus per relic, and no relic may be strictly worse than another.
  - **OWNER 2026-12-08:** there are five Regalia, one per element (Fire, Water, Wind, Earth, Lightning), each **+15% damage of its element against PvE enemies**, level 100, and a player can earn all five. Plan: each Throne win gives one Regalia the player does not yet own, of their choice, until they own all five; after that a win gives none. They are bound like the coast finale relics (source `quest`), so they cannot be listed, donated or dropped. This passes the roster rule: Worldroot Heart (+14% Earth) and Skybreak Prism (+12% Wind) stay unbeaten because they come at lower levels.
  - **Built 2026-12-08 (Claude).** The five are in `RELIC_ROSTER` (`shared/relics.ts`, `WARLORDS_REGALIA_IDS`) with their painted icons. The trial row counts every Throne win once per run (`throneWins`, `throneRuns`), and `claimWarlordRegalia` (`api/coast/_warlord.ts`, action `claim-regalia` on `/api/coast/faction`) spends one win on one Regalia not yet chosen, under the row lock and a save receipt. A Regalia already in the save is recorded and never given twice. The choice is made in the Warlord Trials record in the World Quests journal. A Throne clear recorded before this counts as one win.
  - Their five painted icons landed 2026-12-08 (`docs/coast-character-art-brief.md` section 6), so they are in the roster (built note below).

**Floors and boss forms built 2026-12-09.** A run on a site with three painted floors is now walked: the player clicks the marked spot to make the choice or start the fight (`shinobij.client/src/lib/coast-run-floor.ts`). All five expeditions, the three trials and the Throne have their floors (trial and Throne art by Codex). Owner ruling 2026-12-09: the four Warlord bosses cast a 40 AP buff and then a 60 AP blast that hits every shinobi, each turn, and every form winds up a strike for 30% of each shinobi's health (`api/coast/_warlord-forms.ts`). Blast power (60) and the break threshold (10% of the boss's health) are DRAFT. Measured with Rill, the owner's character (`scripts/coast-expedition-balance-sim.ts`; every sim fights with Rill): alone he loses every fight, because one fighter cannot break the strike; a party of three wins and ends at about 80% to 90% health. The owner wants these bosses hard.

## 12. Art and sector rebuild with Codex

The owner has allowed new art and asked that the coast sectors be remade with Codex. Every byte budget is quoted to the owner before it is admitted, following the existing allowance pattern in `scripts/verify-dist.mjs`.

**Sector rebuild order.** This follows the owner's ruling to do a trial sector first:

1. **Trial sector: The Reed Relay 113**, with the new Relay Ford gate and its three act floors. It holds the first expedition and the first faction route, so it tests the most at once. Codex paints the new version and the owner approves it before anything else.
2. The hideout sectors: 101 Forge Hall, 104 Harbor Barracks, 109 Beast Sanctuary, 116 Hidden Archive, 119 Smugglers' Den. Each gets a painted hideout building and an interior floor. 118 gets the Watch checkpoint for the Black Veil quests.
3. The other four expedition sectors: 107, 121, 131, 147.
4. The Tide Run sites (111, 117), the hills (110) and the trial sites (141, 143, 145, 150), each in the phase that uses it.
5. The rest of the coast, one region at a time.

Every Codex brief names each point of interest with its id, sector, approach tile, footprint and role from section 4a, so the art can be admitted without anyone guessing.

**Art list.**

| Piece | Count | Notes |
|---|---|---|
| Hideout buildings + interiors | 5 + 5 | Painted, the same format as the existing coast sites and floors |
| Faction crests | 5 | For brokers, the journal and the clan town banner |
| Broker scene portraits | 1 new (Kakeya) + new poses for Iwao, Urabe, Ashigara, Ukishi | 733 × 1100 cut-outs, the existing scene portrait format |
| World models | none new | Kakeya and the champions reuse existing 3D models under new names (owner item 7) |
| Tide Coin icon + specialty item icons | 1 + 7 | Cartographer's Seal, Illuminated Page, Blind Stock, Fate Cord, Trait Cord, Tracked Whistle, Rally Standard |
| Expedition champions | 5 portraits + battle sprites | Plus form art in the same style as the coast quest bosses |
| Warlord trial bosses | 4 portraits + sprites + forms | Iron Marshal, Phantom Fang, Dusk Arbiter, Warlord's Champion |
| Hill and depot markers | painted plates | Painted, no CSS shapes (owner VFX rule) |

*The characters, bosses, crests, icons and emblems are briefed in `docs/coast-character-art-brief.md` (DRAFT, 2026-12-07; it goes to Codex after the Saltstair work). The places are in `docs/coast-world-rebuild-waves-brief.md`.*

**Size budget.** The client bundle is almost at its cap. Every phase moves lookup tables to the server reply first, the way the coast quests did. Any step the cap still needs is measured with production settings and put to the owner with the exact bytes.

## 13. Build order

Each phase ends playable, tested and mergeable on its own.

**Phase 0: fixes and foundations.**
- Record a coast land loss as a clan rival (the bug in section 8).
- Add the `tideCoins` ledger currency.
- Add `coastStanding` and `coastPledge` as server-owned fields with sanitizer blocks.
- Add the one-time standing credit table from 5.4.
- Check that coast explore, patrol and garrison activities credit the Clan Objective bars. Add the credit calls where they are missing.

**Phase 1: the first playable milestone (deck's "First playable milestone").**
- The Reed Relay 113 trial sector rebuild with Codex.
- The Reed Relay expedition: three acts, Infamy, shrine, bank or continue, both courier routes, and Hagino's travelling shop.
- The clan check: an officer posts Hidden Training Grounds on the coast, two members on separate shifts finish the objectives within their caps, the finale unlocks once, a member who missed the fight gets the correct capped training gain, and the bonus ends after seven days. Hidden Training Grounds is live already, so this phase only proves it works with coast play and adds a live Express journey for it.

*Phase 1 as built (2026-12-06, not yet merged):*
- *Expedition: `shared/coast-expeditions.ts` (data), `api/coast/_expedition.ts` (run row, choices, payout), `api/coast/_expedition-fight.ts` (Tower arena fights, `session.catacombs` marks the outer run), `api/coast/expedition.ts` (endpoint), `CoastExpedition.tsx` (opened from the Relay House until Codex's Relay Ford gate is admitted). Solo for now; the run row is shaped for a party of 3. **Every number marked DRAFT in `shared/coast-expeditions.ts` (Infamy costs, Spoils, blessings, shop prices, the 1,000 Tide Coin bank cap) waits for the owner's approval.***
- *Clan check: `api/clan/_objective-coast.integration.test.ts` proves the whole Hidden Training Grounds run from coast activities. The live journey in `e2e-live/clan-objective-express.spec.ts` mines on the coast and watches the dojo bar move.*
- *Codex: `docs/art-and-ui/coast-reed-relay-rebuild-brief.md` (the 113 trial, sent), `docs/coast-world-rebuild-waves-brief.md` (waves 2 to 5, sent after the owner approves the trial).*

*Phase 2 started: `api/coast/_faction.ts` + `api/coast/faction.ts` (standing, invitations at Proven, the pledge with its 7-day wait and the between-contests rule), and a Faction standing section in the World Quests journal. Pledging gets its button on the broker tab, which comes with the painted hideouts.*

*Daily faction jobs built: `shared/coast-faction-jobs.ts` + `api/coast/_faction-jobs.ts` (actions `jobs`, `take-job`, `claim-job` on `/api/coast/faction`). Each broker posts 3 of 4 kinds a day (5 coast explores, 3 coast gathers, 1 patrol, 2 garrison wins); 6 taken a day at most; only activity after taking counts, once per event id, counted by the explore, gather, resource and AI-fight handlers. DRAFT pay: 40 Tide Coins + 15 standing a job. The board shows in the journal's Faction standing section until the broker tab exists; then it moves there. "Deliver coast materials" jobs come with the broker tab.*

*Delivery jobs built 2026-12-07 (Claude). A fifth job kind, `deliver`: each broker now posts 3 of the 5 kinds a day. A delivery has nothing to count; its claim ("Hand in" on the broker tab) takes the materials from the save in the same receipted write that pays, or refuses with `missing-materials`. DRAFT: 5 of the broker's material (Banner and Veil binding fiber, Sovereigns iron sand, Wild river fish, Nameless field herb), same 40 Tide Coins + 15 standing. A job taken today now stays taken even if a deploy changes the day's draw.*

*Broker common goods built (server): `shared/coast-broker-catalog.ts` + `api/coast/_broker-shop.ts` (actions `brokers` and `buy` on `/api/coast/faction`), on the Catacombs shop pattern. Each broker has a themed pool of six existing ordinary items (pills, consumables, materials, pet treats; no new items, no currency exchange) and shows five a week, picked by week and broker. Trusted standing (100) buys; price in Tide Coins; weekly limits per player; one save write per purchase with a receipt, so a replay charges nothing. DRAFT prices and limits. The screen is the broker tab inside the painted hideouts (Codex wave 2). Specialty goods come with the systems they change (expedition route reveal and shrine blessing, forging, breeding).*

*Rounds credit built: `api/quests/_coast-rounds-credit.ts`, called from the claim in `api/quests/lines.ts` inside the same save write. The claim takes a `faction` field; with none (or an unknown one) the pledge gets the credit, and with no pledge the tier pays as before. DRAFT: 10 Tide Coins and 5 standing per point of the tier's weight (3/5/7/10 → 30-100 coins, 15-50 standing). The journal shows a Credit picker beside Claim reward on Rounds tiers, and the claim sentence names the faction and what it paid.*

*Specialty goods built (three of five): Cartographer's Seal (Banner), Illuminated Page (Nameless) and Blind Stock (Veil), in `shared/coast-broker-catalog.ts`, sold by the broker shop to the faction's pledged members only. Seal and Page are kept in the new server-owned `character.coastGoods` (registered in both ownership lists) and used on an expedition with the `prep` action by any member: the good leaves the save with a receipt keyed to the run, so a retry never takes a second. The Page must be used before the shrine and makes it offer four blessings (up to six after revealing more); the Seal shows the next act's fights at every checkpoint. Blind Stock draws one item, every one equally likely, from the pools of brokers the player has any standing with; the draw is the server's and a replay returns the same item. DRAFT prices: Seal and Page 120, Blind Stock 70. The Fate Cord and Trait Cord wait for the forging and breeding changes they need.*

*Fate Cord built 2026-12-07 (Claude). Sold by the Iron Sovereigns broker to pledged members (DRAFT: 120 Tide Coins, 2 a week) and kept in `character.coastGoods['fate-cord']`. When rolling a named weapon at the forge, a player who holds one may choose 1 or 2 tags (`fateCord` on `/api/craft/named` action `roll`). The roll still costs its full price. One cord leaves the save in the same write as the roll, so a replayed request spends nothing more. Which tags, and every percentage, are rolled as normal (`rollNamedForge(..., { tagCount })`). Armor rolls refuse a cord, and an expedition refuses it as prep.*

*Trait Cord built 2026-12-07 (Claude). Sold by the Wild Ascendants broker to pledged members (DRAFT: 120 Tide Coins, 2 a week) and kept in `character.coastGoods['trait-cord']`. At the Shinobi Hatchery a player who holds one may pick a parent (`traitCord` on `/api/pet/breeding/start`); the egg then takes that parent's ordinary trait instead of the ordinary trait roll. Guardian cannot be carried and is refused before any roll, so nothing can be re-rolled for free. The species, Chromatic and egg rolls are unchanged and use the same draws. If the 0.5% apex trait wins, or no egg comes, the cord is kept; otherwise it leaves the save in the same write as the sealed result.*

*Expedition parties and the Rally Standard built 2026-12-07 (Claude). An expedition can now be played by a party of 2 or 3 from a ready room (`/api/coast/expedition-party`, the Tower party under its own `coast-exp-party` keys, as the Catacombs does). The host sets out with `start` plus `partyId`: every member must pass the expedition's level, region, quest and hospital gates and not be on another run, and every member's day counts the run. If any member is out of runs, the days already counted are given back and the room reopens. The room closes when the run ends. The Rally Standard is the Broken Banner's faction action (pledge, banner and a Fortified Dojo), free to plant, once per room. It lists the forming room for Banner-pledged players, who may join without an invitation while a slot is free. It never moves anyone. Not built: planting it at a clan objective finale (the finale has no party slots to fill).*

**Phase 2: factions.**
- The five hideouts and brokers, the Standing Record quest, invitations and the pledge.
- The broker shop tab with common and specialty goods.
- Daily faction jobs.
- The Rounds credit choice and the reworked wording of the existing lines.

**Phase 3: faction actions and banner.**
- The clan banner and the Dojo check.
- The five faction actions, including the coast wild-pet table for the Whistle.
- The Black Veil series The Folded Cut I-III.

*Banner and Dojo check built: `api/coast/_banner.ts`. The clan record's `coastBanner` (plus `coastBannerAt`) is written only there; the clan save validator keeps the stored value, so a client clan save cannot forge or clear it. The founder or a Leader sets or takes it down with the faction endpoint's `banner` action, never while the clan has a coast land contest posted or running. `coastFactionActionCheck(slug, faction)` is the one gate every faction action calls: pledged to that faction, the clan flies its banner, and the stored hall is Fortified Dojo (tier 1) or higher. The journal's Faction standing section shows the banner and the hall, with a picker for the founder and leaders. The painted crest on the clan town banner is still on the art list.*

*Broker tab built: `CoastBroker.tsx` opens from "Speak with the broker" at each Wave 2 hideout (`COAST_HIDEOUT_SITES` in `shared/coast-factions.ts`: Harbor Barracks 104 Banner, Forge Hall 101 Sovereigns, Beast Sanctuary 109 Wild, Hidden Archive 116 Nameless, Smugglers' Den 119 Veil). It shows the pledge, the week's goods, the pledged-only goods and that broker's jobs.*

*Third route (Nameless) now checks the full faction-action rule: a Nameless-pledged leader also needs their clan flying the Nameless banner and a Fortified Dojo, or the route is refused (`banner-mismatch`, `hall-tier`). Left: Rally Standard (needs expedition party support), Contraband freight (needs the 118 checkpoint), Clan blade twice (second blade slot), Tracked Whistle (needs the coast wild-pet table). Contraband freight and Clan blade twice were built on 2026-12-07 (notes below).*

*Contraband freight built 2026-12-07, on expeditions. A Black Veil member (pledge, Veil banner, Dojo) loads the run's one freight slot before the first checkpoint for 60 Tide Coins. The slot is held on the run before the charge, so two members never both pay. At the first checkpoint the leader must send it straight through the Watch (a server 1-in-3 seizure roll, the chance shown) or round by the back road (a new `detour` stage with a Watch Outrider fight). Delivered freight pays the loader 150 Tide Coins at once. Seized or lost freight pays nothing, and losing the escort fight costs only the freight, not the run. Cost and payout are DRAFT. The Tide Run slot waits for the Tide Run.*

*Tide Run freight built 2026-12-07 (Claude), in `api/coast/_tide-run.ts` (`load-freight` on `/api/coast/tide-run`). Each side has one freight slot a week, loaded by a Black Veil member (the same faction-action check) while the side's chest is at camp or carried, for the same 60 Tide Coins. Straight through: when the chest is delivered, the server's 1-in-3 roll seizes it or lets it through. Back road: no inspection, but the loader alone must win a Watch Outrider fight at the Crossing (a `tide-run` world fight, step `freight`). A raided chest loses its freight. Delivered freight pays the loader 150 once, with a receipt; a failed payout is retried on the next read. Ledger sources `coast.tide-freight.stake` and `coast.tide-freight`.*

*Clan blade twice built 2026-12-07 (Claude). The clan record has a second slot, `clanBlade2` (server-owned in the clan save validator). A clan flying the Iron Sovereigns banner at a Fortified Dojo or better (the faction-action rule, read from the clan record) forges its second blade on its next win of Forge a Legendary Blade; the first win still forges only the first (`clanBladePayoffPatch` in `api/clan/_clan-blade.ts`). Both pass weekly. One member never carries both, and the 4-week wait counts either blade, so the two spread across the clan. Fight projection, leaving or a permanent ban, the admin repair and naming (`bladeSlot`) all cover both. Under any other banner the second blade rests in the hall, shown as resting on the clan card, and does not fight; it comes back when the banner does.*

*Tracked Whistle built 2026-12-07 (Claude). The coast wild-pet table is `shared/coast-wild-pets.ts`: five species per region, three standard and two rare, no night-only, legendary or mythic pet (the Tracker trail's ceiling). The Wild Ascendants broker sells the whistle (DRAFT: 90 Tide Coins, 3 a week) to pledged members who have finished Untamed Coast III, and it is kept in `character.coastGoods['tracked-whistle']`. Blowing it (`blow-whistle` on `/api/coast/faction`) is the faction action: pledge, the clan's Wild banner, a Fortified Dojo. The hunter picks a region they have opened (**changed 2026-12-08 by the owner**: it was a species). The server rolls the beast (section 7) and the den sector in that region, writes the trail row `coast-whistle:<slug>`, then spends one whistle in one save write with a receipt. The beast stands at its den drawn from its 3D model (`CoastDenBeast` in `CoastWhistleDen.tsx`), and the encounter starts only in that sector. One trail at a time; it goes cold after 2 hours unless followed. Following it (`/api/pet/encounter-start` with `coastWhistleId`) mints that species in the den sector under the sealed request id, and the trail is the wild battle's discovery proof, so capture uses the normal odds. Coast sectors still have no ordinary Explore encounters. The Whistle panel sits on the Wild broker tab. DRAFT: the species table, price and weekly limit.*

**Phase 4: the rematch.** Coast depots for Avenge the Clan and Hold Your Ground.

> **Built 2026-12-07 (Claude).** `api/coast/_rematch.ts`, route `/api/coast/rematch`, client
> `CoastRematch.tsx`. A clan that loses coast land now has the sector on its rival row
> (`coastSector`). When it picks Avenge the Clan against that rival, a rematch opens on that
> sector: a day of notice, then two days with three depots (tiles in
> `shared/coast-rematch-depots.ts`, from Codex). Raiders take a depot by beating its guard.
> Holders deliver 10 binding fiber (a save-debit saga, `coast-rematch-supply`), then hold
> the depot by beating the ambush. Each depot keeps its first mark. Depot fights are world
> fights of kind `coast-rematch`, scored once per fight token, and pay no purse. At the close,
> more raid marks hang the holders' banner on the raiders' wall. A tie keeps it. For that run
> the finale no longer hangs the banner; the depots decide it, and the finale pays everything
> else. **DRAFT numbers:** 24h notice, 48h open, 3 depots, 10 fiber, depot foe statBonus 4.
> The depot plate art (`markers/rematch-depot-v1.webp`) is on Codex's branch; until that
> merges, the depots draw with the painted "contested" map marker
> (`markers/atlas-contested-v1.webp`), so a depot is never an invisible button.

**Phase 5: the other four expeditions and their champions.**

*Built 2026-12-07 in `shared/coast-expeditions.ts`: The Emptied Garrison (107, region 1, shut until The Crossing War I; server error `quest-gate`), Antler Run (121), Horned Rim Climb (131) and Keelroot Descent (147). Each has Relay Ford's shape: two open routes and a Nameless third at act I, a hazard the long way faces, two acts, a champion, and the Watch back road for freight. Hagino's travelling shop goes with all five. Champions, all DRAFT names on existing boss sprites: Commander Tsurugi (warden), Kojika the Stag Mask (ravager), Iwakaze of the Rim (stormcaller), Mother Nekko (revenant). Counts, shares and Spoils copy Relay Ford's DRAFT numbers. Until Codex's Wave 3 gates merge, each sets out from the site already in its sector (the 107 garrison, the 121, 131 and 147 traces); the gate ids are wired too. Champions still need their portraits.*

**Phase 6: competitions.**
- Coast brackets on the tournament system, plus a tile-card tournament mode.
- The Tide Run.
- King of the hill last.

*The Tide Run built 2026-12-07 (Claude). Rules in `shared/coast-tide-run.ts`, server in `api/coast/_tide-run.ts`, read through `/api/coast/tide-run`, shown as a Tide Run section in the World Quests journal under Faction standing (`CoastTideRun.tsx`). Sides: the Flood is two factions next to each other in the faction order, moving one place a week, and the Ebb is the other three, so every pair is split within five weeks. Only pledged players who have opened region 2 take part. Crew escort fills from coast patrol and garrison wins (20 needed), boat refit from coast gathers (40 needed), both through the faction jobs' activity hook, once per event. The payroll chest moves through world fights of kind `tide-run`, which pay nothing: a side member beats the Wreck Camp Guard (117) to carry it, then the Watch at the Crossing (111) to deliver it. While it waits at camp the other side may raid it once a week; it goes to the raider's faction hideout, where the owners beat the Chest Keeper to bring it back to camp. A week is scored the first time anyone reads the Tide Run after Monday 00:00 UTC: 2 faction points to each faction of the side with more objectives banked, 1 each for a draw, none for a week with no activity. Points are cosmetic and shown with last week's result. The volunteer lead clans and the escort and interception contracts that follow a win were built later the same day (`api/coast/_tide-leads.ts`, section 10.2). Not built yet: map markers at 117 and 111, which wait for Codex to paint the Wreck Camp and Refit Slip sites. Until then the fights start from the journal. The bar sizes (20 and 40) are Claude's first decision.*

**Phase 7: the Warlord trials and the Throne of Exiles.**

*Built 2026-12-07 (Claude). Every name, number and boss stand-in is DRAFT.*
- *Defined in `shared/coast-warlord-trials.ts`: The Shattered Standard (143, the Iron Marshal), The Nameless Hunt (141, the Phantom Fang), The Black Covenant (145, the Dusk Arbiter) and The Throne of Exiles (150, the Warlord's Champion). They run on the expedition engine, with a route (including the Nameless third), two acts, the shrine, Hagino's pack and a boss. The bosses are harder than any champion (230% health and 120% stats; the Throne 280% and 125%). They fight with existing kits and are drawn with existing sprites until their portraits and battle sprites are painted.*
- *Gates (`coastWarlordRunRefusal` in `api/coast/_warlord.ts`): level 100 and all five territory stamps open the trials. The Throne also needs The Crossing War V and all three trials cleared.*
- *A trial pays nothing repeatable. Spoils are earned only to spend at the shrine and the pack, a trial cannot be banked (`trial-no-bank`) or carry freight, and a won trial fills no clan bar and earns no Seal. So it does not use the day's expedition, and a lost trial can be tried again at once. The owner approved keeping trials separate from the daily expedition on 2026-12-07.*
- *First clear: winning the boss records the trial on the `coast:warlord:<slug>` row and writes its title to the server-owned title vault, under a receipt. Titles: Standard Sunderer, Bellward Hunter, Oathless, and Conqueror of Exiles for the Throne. They are registered as server-credited in `api/_titles-registry.ts`.*
- *Where: each is entered from a site already in its sector (`hushcrown-mine-143`, `hushcrown-shrine-141`, `hushcrown-fish-145`, `hushcrown-fort-150`) and from its own painted site once Codex's wave lands (`hushcrown-trial-143/141/145`, `hushcrown-throne-150`). The journal's Warlord section lists the trials and the Throne once the stamps are in.*
- *Balance sim, 2026-12-07 (Claude): `scripts/coast-expedition-balance-sim.ts` plays every expedition and trial through the real Tower engine with the Tower story reference builds, 4 seeds. "Fresh" is the boss alone at full health (best case); "whole run" is every fight on the Intercept route with health carried and no blessing or pack (worst case). Nothing was changed; three things wait for the owner:*
  - *A party of 3 met the same boss as one player. Expedition fights set `balanceFor` to the party's own size (`api/coast/_expedition-fight.ts`), so the Tower party scaling never applies. A party of 3 beat every trial boss in about 6 rounds and won every whole trial run with about 55% health left (the Throne 75% of runs, 34% left).*
  - ***Owner ruling 2026-12-07: "scale slightly for parties of 2 and 3, more of a reward for playing with people."** Built: every expedition and trial foe has +30% health for a party of 2 and +60% for a party of 3 (`COAST_PARTY_HP_PCT`, DRAFT); damage is not scaled, and a party never meets one boss's worth per member. After it, a party of 3 beats a trial boss in about 10 rounds, wins every whole trial run with about 30% health left, and beats the Throne's boss fresh every time but loses the worst-case whole Throne run. Solo is unchanged.*
  - *Infamy 8 at level 100 is never finished, even by a party of 3: every whole run was lost. The Warlord stamps need Infamy 8 clears, so the trials may be shut in practice. With blessings and the pack a real run does better than this worst case, but not by a known amount. **Owner ruling 2026-12-07: leave it hard.** Infamy 8 is not eased.*
  - ***Superseded 2026-12-08: the balance sim was wrong, not the expeditions.** The sim first said Infamy 8 could not be won, even by a careful party of 3, and that solo runs and some schools could not win at Infamy 0. Each finding came from a badly built sim fighter, not from the game:
    - *It used the Story progression fighter: a starter bloodline, six jutsu, one weapon tag, no relic and no items.*
    - *The replacement endgame fighter first spread its stat points evenly, leaving the four generals short of the cap.*
    - *It filled its utility slots by slot number (earth-1, lightning-1, and so on), which by chance gave Ninjutsu Lifesteal and left Taijutsu and Bukijutsu with no healing at all. Every school deals and takes about the same damage; healing decided who won.*
    - *The sim chose 40-AP utilities alphabetically and never cast self-target ones.*
    - *It gave each school only the two kit designs the PvP sim pairs with it. A forged jutsu's school is the player's choice, so any kit design can be forged for any school.*
  - ***The sim now (`scripts/endgame-fighter-fixture.ts`, owner's specification 2026-12-08).** Level 100. The strongest forged A-rank kit, which is Sustain for every school (all eight kit designs were tried as each school). 15 jutsu picked by one rule for every school: about nine 60-AP hits, two of them healing, and 40-AP utilities with two healing, a damage boost and a guard. Two builds: best (mastery 50) and typical (mastery 40). Stats cap the school's offence and defence and the four generals first. A named weapon with two average tags, Legendary named armour, the school's relic, and a full pouch. The simulated player chooses utilities for the moment and uses its items. Careful play: the best shrine blessing, a field dressing after acts I and II, a full mend before the champion. 8 seeds, all five expeditions.*
  - ***Result: the expeditions are easier than they looked, and the schools are even.** Without Lone Blade, and with Reinforcements at full strength:*

    | Party | Infamy 0, best / typical | Infamy 2 (Picked Men), best / typical | Infamy 4 (Picked Men, Hardened), best / typical | Infamy 8, best / typical |
    |---|---|---|---|---|
    | 3 players, mixed schools | 100% / 100% | 100% / 100% | 100% / 100% | 100% / 100% |
    | Solo Taijutsu | 93% / 95% | 90% / 73% | 75% / 35% | 0% / 0% |
    | Solo Ninjutsu | 98% / 95% | 88% / 78% | 93% / 48% | 0% / 0% |
    | Solo Bukijutsu | 98% / 100% | 95% / 93% | 95% / 80% | 0% / 0% |
    | Solo Genjutsu | 100% / 93% | 83% / 63% | 73% / 13% | 0% / 0% |

    *(The party rows at Infamy 2 and 4 were measured with Lone Blade on, which does not touch parties.) Reinforcements are back to a full copy of each foe (`COAST_REINFORCEMENT_HP_PCT` and `_STAT_PCT` = 100), as approved; it still joins as its own fighter, never a second champion. The lighter 45% / 80% and 70% / 90% versions were answers to the broken sim. Genjutsu's typical build falls off fastest because its catalog utilities have Drain but no Lifesteal; that is real game content, and small.*
  - ***Lone Blade: built and removed 2026-12-08.** A 20% solo cut to enemy health and stats, fading with Infamy, was added while the broken sim said solo Infamy 0 could not be won. Solo Infamy 0 is winnable without it (93-100%), so the owner had it removed. *
  - ***The maxed-character sim is kept in the repo:** `scripts/maxed-fighter-fixture.ts` (the copy of Rill's save is `scripts/fixtures/maxed-fighter-2026-12-08.json`) and `node --import tsx scripts/coast-maxed-sim.ts [seeds] [infamy sets] [party sizes] [pouch]`.*
  - ***Checked against Rill (owner, 2026-12-08).** A copy of Rill's live save (level 100, every stat 2,500, his own 15 jutsu, Branks Pegger bloodline and named gear, no relic), sealed the way an expedition fight seals a player, with a full pouch added because Rill carries none. Careful play, 8 seeds, all five expeditions. Solo Rill wins every run at Infamy 0, 2 (Picked Men), 4 (Picked Men, Hardened), and with Snares or the Tide added (98-100%). Any run with Reinforcements is lost solo (0%), even at 5 Infamy. Three Rills win every run, Infamy 8 included. The pouch made no difference to any of these. **Open for the owner:** Reinforcements is a wall for a solo player, and a full party is never in danger, so Infamy 8 asks nothing of a prepared party.*
  - *Solo: no whole run is won at any level, and the trial bosses fresh fall to a Taijutsu build but not a Ninjutsu one. Solo play leans on the shrine and the pack more than a party does.*
- *Art wired 2026-12-08 (Claude), from Codex's paintings (`shinobij.client/art-source/coast-character-art.json`). The five champions and four trial bosses fight as `coast-boss-<id>` (sprite `/coast/bosses/coast-boss-<id>-idle.webp`, portrait without `-idle`). Each trial and the Throne earns its badge as an achievement (`shared/coast-quest-badges.json`, written to `coastBadges` in the same save write as the title, so it pays the ordinary 2,000 ryo achievement reward). The broker card shows the faction crest, the Tide Coin and the goods icons, and Faction standing shows each crest. A trial cleared before 2026-12-08 earns its badge on the next clear of it. The trials, the Throne and the five expeditions are now entered only from their own painted sites (Standard Breach 143, Phantom Bell 141, Covenant Pool 145, Throne of Exiles 150 and the five expedition gates, all painted in Codex's wave 5). The sites that stood in for them (the Silver Seam, the Witness Bell, Stillwater Shelf, Hushcrown Garrison, and the five older expedition sites) no longer offer a run. The Emptied Garrison gate at 107 opens after Crossing War I, as Codex laid it out, so that expedition now needs it too. The Rally Standard icon is shown in the expedition ready room wherever a Rally Standard is planted or offered, and the clan town's painted standard carries the crest of the faction the clan flies (read through the faction endpoint, because the public clan view leaves `coastBanner` out).*

## 14. Rules every phase follows

- **Rewards are decided by the server.** Every payout is recomputed on the server or paid from a sealed, single-use token. Every Tide Coin change commits with the player save through the save commit path, in the same transaction as the ledger row.
- **Locks.** Shared state takes `withKvLock` with `failClosed: true` for currency, and locks the shared key. This covers the Tide Run chest, faction points, depots and broker stock.
- **Saves.** Old saves keep working. New fields default to empty, and nothing already earned is taken back.
- **No new panels.** Brokers are a tab in the building view. Standing, invitations, stamps and the Tide Run go in the Coast journal and Orito's record. Clan items go in the Clan Hall.
- **Tests before "done".**
  - `node --import tsx scripts/run-tests.mjs` and `npm run lint` in `shinobij.client/`.
  - For any screen change, the smoke e2e suite and the strict combat-layout suite, with webkit run locally.
  - A live Express journey for each phase's main flow. The coast had none in CI, and that gap was flagged on 2026-11-20. *2026-12-07: `e2e-live/coast-expedition-express.spec.ts` (CI, e2e-village-stores shard 2) runs a solo expedition (gates, a real Tower fight, a forfeit lost and unpaid, the day cap) and a party of two (the ready room, leader-only route, the party's extra foe health on the real server). `coast-faction-express.spec.ts` (same CI step) covers Phase 2: the pledge (invitation only, once a week), the broker (Trusted standing, pledged-only specialty goods, a retried purchase charged once) and the job board (no pay before done, a delivery paid once, the daily limit). The clan check's coast journey is in `clan-objective-express.spec.ts`. `coast-tide-run-express.spec.ts` (same CI step) covers the Tide Run's gates: an unpledged player gets no fights, each side is offered its own chest and the other side's to raid, a chest fight starts at the Wreck Camp and is refused from the Refit Slip, and freight is refused to anyone outside the Black Veil. Winning a chest fight is left to `api/coast/_tide-run.test.ts`, because a journey cannot win a Solo fight over the API. `coast-hill-express.spec.ts` (its own CI step, shard 1) runs King of the Hill between two QA fixture clans: only a founder or leader challenges or answers, with four of their own members, one open challenge a clan, and both rosters on the scheduled match. It also holds the rematch gates when no rival took coast land: no rematch on the board, a delivery to a missing one refused with the fiber kept, and no depot fight. An open rematch and a scored hill need a land loss and live world presence, which no API can arrange; they stay with `rematch.integration.test.ts` and `hill.integration.test.ts`. `coast-trials-express.spec.ts` (same step) covers the Warlord trials: shut with no stamps and with four, open with five while the Throne stays shut, a trial that starts a real fight, is lost on a forfeit, pays no title and spends none of the day's expeditions, and the Throne opening once all three trials are cleared. The Infamy 8 clears cannot be won over the API, so the test-only `/_qa/coast-warlord` route (`api/_qa-coast-warlord.ts`, mounted only under NODE_ENV=test with the memory store, admin-only) writes the row; it seeds stamps and trials, never the Throne, and writes no save.*
- **Balance.** Faction actions and clan rewards never give a PvP advantage that cannot be earned through play. The coast boss balance audit is re-run after any change to levels or kits.
- **Size.** Measured with production settings, trimmed first, and any raise approved by the owner with the exact bytes.

## 15. First decisions Claude made (owner may change any of them)

- Hideout placements and brokers (section 4), and the new gambler's name, Kakeya.
- Every new point of interest and its sector (section 4a).
- Expeditions for parties of up to 3, built on the Catacombs run model.
- Standing ranks 0/100/300/700, Proven as the invitation rank, and the 7-day re-pledge wait.
- 6 faction jobs a day; standing credit +25 for past choices.
- The Tide Run name, and its two sides rotating weekly.
- One expedition per region.

Decided by the owner on 2026-12-06, after this plan was first written: the currency is **Tide Coin**, both Sovereign blades work in PvP, bracket ties stay a seeded coin flip, and expeditions are one run a day.
- Brackets are started by an admin, not on a timer.
- King of the hill is built last, on world presence.
- Phase 1 rebuilds The Reed Relay as the trial sector.

## 16. Checked against the code (2026-12-06)

The first draft of this plan was checked against the code. These were wrong in it and are fixed above:

- The Harbor Barracks was inside the Unmoored Garrison (107), where First Footing and Crossing War I fight. It is now a new site at 104.
- The expedition sectors 110, 124, 134 and 149 all host quest fights or quest counters. Expeditions now start at new gates and run on their own floors.
- Expeditions were based on the Hollow Gate run token, which is solo only. They now use the Catacombs party run.
- Brackets were said to replay draws. The tournament system breaks ties with a seeded coin flip, and only one tournament can run at a time.
- Rounds credit was going to use choice standings. Tale lines may only stamp `tale-*` standings, so it is a claim field instead.
- A Sovereign clan's second blade needs a second blade slot on the clan record. One slot exists today.

These were checked and hold:

- The Clan Objectives defs, tiers and rewards.
- Avenge the Clan's recorded rival, and the missing coast land-loss record.
- `COAST_LAND` numbers and the six contestable sectors.
- The Landing tiers and the town.
- The ledger currency list and how a currency is added.
- Named weapon tag counts.
- Breeding trait odds.
- `questStandings` and its readers.
- The cast and quest sites at every sector named here.

Still to confirm when building:

- ~~Whether coast explore and patrol fights already credit Clan Objective bars.~~ Settled in Phase 0. Coast explore already credited `explore` through `/api/world/explore`. Patrol and garrison wins credited nothing. They now credit `hunt` and `raidWin` in `api/missions/report-ai-fight.ts`; garrison wins count at most 10 a day. Both are pinned in `api/clan/_objective-wiring.test.ts`.
- Whether the cast tests allow Iwao as both boss and keeper.
