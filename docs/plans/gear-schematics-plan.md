# Gear Schematics and Woodcutting plan

Status: Part A and Part B are built on the branch (2026-12-24), uncommitted.
Written 2026-12-23. Section C6 lists what was built and where it differs from
the plan. The numbers are still proposals awaiting sign-off (C4).

Every number marked *proposed* is a starting value for the owner to change.
All of them will live in two shared files, one for schematics and one for
woodcutting, so a change is one edit.

## 1. Summary

The named forge idea comes down to the rare, epic, legendary and mythic tiers.

- A player gets a **Schematic**, takes it to the Crafter with gathered
  resources, and receives a piece of gear whose numbers are rolled by the
  server. Every roll is kept. There is no re-roll.
- Shops stop selling finished gear at these tiers and sell basic schematics.
  The Crafter's fixed recipes for this gear are retired.
- **Basic** schematics roll a random effect. **Inscribed** schematics
  guarantee one effect and only come from drops, clan caches and the Hollow
  Shard shop.
- A rolled piece keeps the art and name of the built-in piece that carries
  the same effect.
- Builds draw on every gathering job, including a new one, **woodcutting**,
  with its own minigame.

The work ships in two parts. Woodcutting goes first, because the schematic
recipes need timber.

## 2. Owner rulings (2026-12-23)

1. The fixed Crafter recipes for rare, epic and legendary weapons and rare
   armor are retired.
2. A rolled piece keeps the art and name of the built-in with the same effect.
3. Basic legendary and mythic schematics are sold for Fate Shards, with the
   exact odds shown before purchase.
4. Only legendary armor rolls a special. Rare and epic armor do not.
5. Armor protection is rolled, not fixed by tier.
6. A rolled weapon's stat is random. A drop item, the **Stat Seal** (working
   name), is added to a build to pick the stat. One item picks any of the
   four stats.
7. Rolled gear can be sold on the Sunscar Exchange if it was never equipped.
8. Missing armor art (rare gloves, epic feet, epic gloves) is painted before
   this ships. All new art is made with Higgsfield and matches existing art.
9. Clan Exchange caches and Ancient Chests give schematics, not finished gear.
10. Mythic weapons join this change. There is no mythic armor in the game.
11. The Hollow Shard shop sells schematics with no purchase limit.
12. Builds use resources from mining, harvesting, hunting and woodcutting.
13. Woodcutting is added as a gathering job with the Skysplit minigame.
14. The owner reviews the numbers before any code is written.

## 3. What the code does today

| Tier | Weapons | Armor |
| --- | --- | --- |
| Rare | 5 built-ins, 17 EP, one fixed effect at 15%. Not sold. Crafter recipe. | 5 pieces, 5% protection, +20 all stats, no special. Not sold. Crafter recipe and Ancient Chest drops. |
| Epic | 5 built-ins, 19 EP, effect at 20%. Not sold. Crafter recipe. | 4 pieces, 6% protection, +25 all stats, no special. Sold for 45,000 to 54,750 ryo. No feet or gloves exist. |
| Legendary | 5 built-ins, 22 EP, effect at 30%. Not sold. Crafter recipe. | 34 set pieces, 7% protection, +30 all stats, one fixed special each. Sold for 150 Fate Shards. |
| Mythic | 5 built-ins, 25 EP, effect at 35%. Sold for 100 Fate Shards. | None exist. |

- The shop rule is `isPurchasableItem` in `api/shop/_settlement.ts`, mirrored
  in `Shop.tsx`. It still sells 38 armor pieces and 5 mythic weapons at these
  tiers.
- The fixed recipes are in `api/craft/_forge.ts`, `shared/crafting-recipes.ts`
  and `shared/resource-forging.ts`, with fees in `shared/craft-fees.ts`.
- The named forge is the model: `api/craft/named.ts`, `api/craft/_named.ts`
  and `shared/named-forge-*.ts`.
- Gear already drops as "gear steps" (`api/_gear-drops.ts`) from nine hooks:
  missions, dungeon boss, weekly boss, world boss, towers, clan boss, clan
  caches, quest lines and Ancient Chests.
- The level ladder is `shared/item-level-gate.ts`: rare 30, epic 50,
  legendary 65, mythic 80, named 90.
- Fishing, mining and harvesting share one system (`api/world/resource.ts`,
  `shared/resource-gathering.ts`). There is no woodcutting: no tree node, no
  axe and no timber. The only wood is Heartwood Bark, a rare harvest
  by-product.

---

# Part A. Woodcutting

Woodcutting is a fourth gathering job beside fishing, mining and harvesting.
It copies the harvesting job. `docs/harvesting-minigame-plan.md` section 7
lists every file that job touched and is the checklist here.

## A1. Rules

The same as the other three jobs:

- A fourth `ResourceActivity`, `woodcutting`, with its own row in
  `RESOURCE_ACTIVITY_INFO`.
- 3 attempts per tree, then a 10-minute refill. A 90-second attempt window.
- 50 attempts a day on its own counter, and the shared sector pool.
- A 10-level Woodcutting skill: 5 XP for a success, 1 for a failure.
- Trees are level 1, 4 or 7. The skill must be at least the tree's level.
- Active mode plays the minigame. Relaxed mode skips it.

## A2. The tool

- A new loadout slot, `axe`, beside the fishing pole, pickaxe and kama.
- **Felling Axe**: the same price as the other basic tools, 125 uses, breaks
  on its last use. *Proposed.*
- **Golden Felling Axe**: 50 Fate Shards, never breaks. *Proposed.*
- Never usable in a fight. `combatEquipment()` strips the slot and both ids.
- The slot joins every allowlist the other tools sit in: shop settlement and
  `Shop.tsx`, equipment ownership, shop pricing, item presentation, the
  Inventory and Gathering Equipment screens, and the generated item catalog.

## A3. What it yields

| Item | Grades | Notes |
| --- | --- | --- |
| Timber (`gather-timber`) | Pine, Cedar, Ironwood, Elderwood | Owner ruling 2026-12-23: Timber grades are named for the wood. They map one to one onto Common, Fine, Superior and Pristine, and the item ids keep those suffixes. Ceiling by tree level: level 1 Cedar, level 4 Ironwood, level 7 Elderwood, as in mining. |
| Heartwood Bark (existing) | none | The by-product: 0% at level 1, 8% at level 4, 15% at level 7. *Proposed.* |

- A perfect run pays 2 Timber. Any other success pays 1.
- Heartwood Bark is scarce today, and this gives it a proper source without a
  second new item.
- Timber joins `RESOURCE_ITEMS`, so recipes that use it pay the standard 1.5x
  gathered-material cost.
- Pine Timber joins the forge and kitchen fuel list, so low-grade wood is
  never dead weight. Built 2026-12-24: it is the last entry in `FUEL_IDS`, so
  Heartwood Bark, Ember Ore and Ember Scale still burn first, and Cedar and
  better are never burned.

## A4. The minigame: Skysplit (working name)

The player launches the log into the air and cuts it into billets before it
lands. One attempt takes about ten seconds. It is unlike the three existing
games: the player times a cut against a spinning target, and the target
multiplies.

1. **Launch.** Hold to gather chakra while a ring closes on the trunk, and
   release on the mark. A clean release sends the log higher and buys more
   time in the air. A poor one still launches it, lower.
2. **Split.** The log tumbles with its grain showing as a pale line along its
   length. Swipe along that line while it is lined up and the log splits in
   two. Each half tumbles on its own and can be split again: one log, two
   halves, four quarters, eight billets. Each generation spins faster.
3. **Chain.** One swipe can pass through several pieces. Every piece that is
   lined up splits. Lining up a double or a triple is the skill shot. Only
   the piece the stroke is aimed at (the one whose centre it passes closest
   to) can splinter or turn the blade on its knot; any other piece it crosses
   that is not lined up is left alone. Found in play testing 2026-12-23: the
   two halves of a fresh split overlap, so without this a clean cut on one
   half ruined the other.
4. **Land.** The pieces drop into a stack. Clean billets count. A piece cut
   across the grain splinters and counts for nothing.

Tree level changes the log, not only the speed:

- Level 1: a slow tumble and a wide window.
- Level 4: a faster spin and one knot. A swipe that crosses the knot glances
  off and wastes the cut.
- Level 7: the fastest spin, two knots, and halves that fly apart, so a chain
  needs a longer and better aimed swipe.

Scoring is 0 to 10: up to 2 for the launch, plus 1 for each clean billet.

Fairness and access:

- Spin speeds, start angles, knots and fall time come from a seed fixed when
  the attempt starts, so reloading cannot re-roll an easier log.
- The flight is a fixed-step simulation in the shared scorer, so the server
  replays the same log from the same seed.
- With Reduce Motion on, pieces turn in quarter steps with a pause at each,
  and splits snap apart with no trail.
- It plays with one thumb on a phone and fits inside the existing node panel.
  No new panel.

## A5. Server authority

The same model as the other jobs, in `api/world/resource.ts` and
`api/world/_resource-gathering.ts`:

- `mintResourceSeal` draws the success, quality and by-product numbers when
  the attempt starts and keeps them in the server journal. The save never
  carries them.
- The client sends only raw inputs: the launch release time, and each swipe's
  start point, end point and time.
- A new pure scorer, `shared/skysplit.ts`, runs on both sides.
  `resolveResourceAttempt` re-scores the raw inputs and pays from the sealed
  draws. The client's own score is never trusted.
- The daily cap, the tool use and the sector pool are debited at admission.

## A6. Trees in the world

- A new reviewed tile table, `RESOURCE_TREE_TILES`, in
  `shared/resource-node-terrain.ts`, with a tree branch in
  `validResourceNodeTerrain`. A blocked tile can be a tree, a roof or a wall,
  so each tree tile is checked by hand against the painted sector art.
- A new append-only node table with `timber-N` ids. Node ids are save keys,
  so entries are only ever added.
- Forest sectors carry the most trees and other biomes a few. The Unmapped
  Coast gets entries in `shared/coast-resource-nodes.ts`. Built 2026-12-24:
  fifteen stands, each checked by eye against its sector painting (the coast
  mask's tree cells do not always match the art). Saltstair and Brackwater
  are level 1, Briarwood level 4, Hushcrown level 7. Whitecrown is bare rock
  and has none.
- Levels re-deal every 10 minutes under the existing `resourceNodeOffer` rule.
- `api/world/_shared-resource-nodes.ts` gains a woodcutting branch.

## A7. Client

- `components/Skysplit.tsx`, its renderer and stylesheet, lazy-loaded from
  `ResourceMinigames.tsx` as Kama Reaping is, so it stays out of the main
  bundle.
- A Woodcutting tab in the Outpost resource panel.
- The tree marker and node panel in `ResourceWorld.tsx`.

## A8. Known traps

- Several places use a two-way check where anything that is not mining falls
  through to fishing. Each must read `RESOURCE_ACTIVITY_INFO`.
- Tests that list the three jobs by name fail until woodcutting is added: the
  node offer tests, the tool slot test, the gathering caps authority test,
  the startup and settled-writer tests, and the weekly board.

---

# Part B. Gear Schematics

## B1. The items

All are catalog items stored as counted stacks, so they use no inventory slot.

- **Basic schematics**, seven: weapon and armor at rare, epic and legendary,
  plus a mythic weapon. Sold in shops. The effect is random.
- **Inscribed schematics**, one per tier, kind and effect. The effect is part
  of the item id (`schematic-legendary-armor-reflect`), so the server reads
  the guarantee from what the player owns, never from the request.
- **Stat Seal**, one item. Added to a weapon build to pick the stat.

An armor schematic lets the player pick the slot when building: head, body,
waist, legs, feet or gloves.

## B2. Building

Building happens on the Crafter's existing forge screen, and the result uses
the existing reveal modal. No new panel.

One build spends, in a single save write: one schematic, the resources below,
a ryo fee, and a Stat Seal if the player adds one.

Rules copied from the named forge:

- Every roll is kept. No re-roll, no discard.
- A full inventory refuses before anything is spent.
- A lost response replays the same item and charges nothing.
- The level gate applies to building, not only to wearing: 30, 50, 65 and 80.

**Weapon recipes** (gathered counts approved by the owner on 2026-12-25; shown
before the 1.5x gathered-material cost)

| | Rare | Epic | Legendary | Mythic |
| --- | --- | --- | --- | --- |
| Iron Sand (mining) | 24 Fine | 42 Superior | 24 Pristine | 30 Pristine |
| Timber (woodcutting) | 24 Cedar | 30 Ironwood | 30 Elderwood | 42 Elderwood |
| Binding Fiber (harvesting) | 16 | 24 | 32 | 40 |
| Forge fuel | 2 | 2 | 3 | 4 |
| Catalyst | none | 1 Superior elemental mineral or Weekly Boss Core | 1 relic or Weekly Boss Core | 1 relic and 1 Legendary Material |
| Ryo fee | 24,000 | 56,000 | 140,000 | 220,000 |

**Armor recipes** (gathered counts approved the same day; body / legs / smaller
slots, or one count for every slot)

| | Rare | Epic | Legendary |
| --- | --- | --- | --- |
| Iron Sand (mining) | 24 / 20 / 16 Fine | 36 / 28 / 24 Superior | 18 / 14 / 12 Pristine |
| Hide (hunting) | 8 / 6 / 4 any hide | 8 / 6 / 4 Frost or Shadow Pelt | 8 / 6 / 4 Shadow Pelt |
| Binding Fiber (harvesting) | 12 | 16 | 24 |
| Timber (woodcutting) | 12 Cedar | 16 Ironwood | 16 Elderwood |
| Shadow Thread (harvesting) | none | 1 | 2 |
| Catalyst | none | none | 1 relic or Weekly Boss Core |
| Ryo fee | 24,000 | 56,000 | 140,000 |

- The rare, epic and legendary fees are today's Crafter fees.
- Owner ruling 2026-12-25: rare and epic iron, and Timber and Binding Fiber at
  every tier, were raised because the builds were too easy. Pristine Iron Sand
  kept its counts.
- For a maxed player using every daily limit, with no pet expeditions, one rare
  build is now up to 1 day of gathering, epic armor 1.5 to 2.5 days, an epic
  weapon about 4 (its elemental mineral is the slow part), a legendary piece 3
  to 6 and a mythic weapon 7.
- A higher grade always stands in for a lower one, spent lowest first.
- Fishing is left out: nothing a fish yields belongs in a blade or a plate.
- Every tier costs less than a named roll in Fate Shards. It is not always
  quicker to gather for: a legendary weapon needs 36 Pristine Iron Sand and a
  named weapon roll 30. Named costs were left alone.

## B3. What gets rolled

Each tier rolls around the built-in value it replaces.

**Weapons** (one effect, never two; two tags stays named-only) *Proposed.*

| | Rare | Epic | Legendary | Mythic |
| --- | --- | --- | --- | --- |
| Level | 30 | 50 | 65 | 80 |
| EP (fixed, existing) | 17 | 19 | 22 | 25 |
| Effect percent | 12 to 18 | 17 to 23 | 26 to 34 | 30 to 35 |
| Built-in effect today | 15 | 20 | 30 | 35 |
| Shield amount | none | none | 250 to 350 | 350 to 400 |
| Offense in one stat | 80 to 92 | 110 to 124 | 124 to 138 | 154 to 170 |
| Built-in offense today | about 88 | about 118 | about 134 | about 163 |
| Range | 3 to 5 | 3 to 5 | 3 to 5 | 3 to 5 |

- EP stays fixed, so the gear step ladder keeps its meaning and a rolled rare
  never beats an epic.
- Percent effects stay under the 35% cap non-named weapons already answer to.
- The stat (ninjutsu, taijutsu, bukijutsu or genjutsu) rolls at 25% each. A
  Stat Seal lets the player pick it.

**Armor** *Proposed.*

| | Rare | Epic | Legendary |
| --- | --- | --- | --- |
| Level | 30 | 50 | 65 |
| Protection | 4.5%, 5% or 5.5% | 5.5%, 6% or 6.5% | 6.5%, 7% or 7.5% |
| Built-in protection today | 5% | 6% | 7% |
| All stats | 17 to 23 | 22 to 28 | 27 to 33 |
| Built-in stats today | 20 | 25 | 30 |
| Absorb, Reflect, Life Steal | none | none | 0.08% to 1.20% |
| Increase Damage | none | none | 0.60% to 1.10% |
| Shield | none | none | 70 to 120 |

- Protection has a one-in-three chance per value. It is stored on the piece
  as `armorReduction`, the field gear step items already use.
- The best legendary roll (7.5%) stays under the best named armor (8%).
  Legendary specials top out under named gear (2%, Shield 150) and average
  near the fixed 1% the sets carry now.
- A gear step drop of a built-in rare piece reaches 6.5%, above the best
  rolled rare. That is intended: steps stay worth finding.
- Gloves keep the built-in rule: stats and, at legendary, a special. Never
  protection.

## B4. Looks follow the effect

The minted piece stores the id of the built-in it looks like, and the client
draws that item's existing art and uses its name. A legendary weapon that
rolls Absorb is an Elderbranch Katana with rolled numbers.

**Weapons**

| Effect | Rare | Epic | Legendary | Mythic |
| --- | --- | --- | --- | --- |
| Increase Damage Given | Mistfang Tanto | Ashglass Katana | | |
| Decrease Damage Taken | Ashen Leaf Saber | Stormcoil Kusarigama | | |
| Decrease Damage Given | Riverbone Spear | Frostbite Cleaver | | |
| Increase Damage Taken | Iron Fang Knuckles | Moonshadow Needleblade | | |
| Wound | Blue Thread Dagger | Spirit Leech Wakizashi | | |
| Absorb | | | Elderbranch Katana | Ashen Dragon Katana |
| Reflect | | | Tempest Fang Blade | Worldsplitter Katana |
| Shield | | | Frostfang Oathblade | Glacier King Cleaver |
| Life Steal | | | Black Lotus Dagger or Embercoil Scythe | Eclipse Fang Dagger or Void Leech Nodachi |

- Each tier rolls only the effects its built-ins carry: five at rare and epic
  (20% each), four at legendary and mythic (25% each). Life Steal has two
  looks, picked at random.
- Siphon, Poison, Drain, Ignition, Heal and Increase Generals have no
  built-in look at these tiers and stay named-only.
- An Inscribed weapon schematic guarantees one effect from its own tier's
  column.

**Legendary armor.** The special picks the set and the slot picks the piece.

| Special | Set |
| --- | --- |
| Increase Damage | Void Sovereign |
| Absorb | Bulwark |
| Life Steal | Crimson |
| Shield | Ironwall |
| Reflect | Mirror |
| PvE Damage (Inscribed only) | Sennin, which has no gloves |

**Rare and epic armor.** One set of art each and no special, so the slot
alone picks the piece.

## B5. Where schematics come from

**Shops** (*proposed prices*)

| | Rare | Epic | Legendary | Mythic weapon |
| --- | --- | --- | --- | --- |
| Basic schematic | 12,000 ryo | 25,000 ryo | 50 Fate Shards | 60 Fate Shards |
| Sold at | Village Shop | Village Shop | Grand Marketplace | Grand Marketplace |

The Fate Shard shelves show the exact odds of every effect and every range
before purchase, read from the shared roll file.

**Hollow Shard shop** in the Catacombs, no purchase limits (*proposed prices*)

| Shelf | Hollow Shards |
| --- | --- |
| Rare schematic (weapon or armor) | 150 |
| Epic schematic (weapon or armor) | 300 |
| Legendary schematic (weapon or armor) | 600 |
| Mythic weapon schematic | 900 |
| Inscribed legendary schematic, effect picked by the buyer | 1,500 |
| Stat Seal | 200 |

- Every shelf in that shop carries a limit today, so
  `CatacombsShopItem.limit` becomes optional and the purchase handler and
  shop card skip the limit when it is absent.
- With no limit, the price is the only brake. For scale, a named roll there
  is 4,200 and five Pristine Iron Sand is 150.
- Each shelf is refused below its tier's level.

**Drops.** A schematic roll sits beside the gear step roll at the same nine
hooks and reuses the salted roll and once-only receipt, so a retry never pays
twice and a player cannot predict which run drops.

Tier by character level, read from the stored save:

| Character level | Schematic tier |
| --- | --- |
| Under 30 | none |
| 30 to 49 | rare |
| 50 to 64 | epic |
| 65 to 79 | legendary |
| 80 and up | mythic weapon, or legendary armor |

Where the content has its own level (a dungeon, a tower floor, a Hollow Gate
depth), the drop uses the lower of the two tiers.

| Source | Basic | Inscribed | Stat Seal |
| --- | --- | --- | --- |
| Normal fight | 1% | never | never |
| Ancient Chest | 6% | 1% | 0.5% |
| Dungeon, tower, clan and world boss | 8% | 3% | 1.5% |
| Weekly boss | 10% | 5% | 2.5% |
| Quest line gear reward | 20% | never | never |
| Clan cache (weapon or armor) | never | always, of the cache's tier and kind | never |

*All proposed.* Ancient Chests stop dropping finished rare gear.

## B6. What leaves, and what stays

- The 38 armor pieces and 5 mythic weapons stop being sold. The Crafter stops
  forging rare, epic and legendary weapons and rare armor by recipe.
- **Every one of those items stays in the catalog with its cost.** Deleting
  them would break saves that own them, the NPC village loadouts, the ranked
  format kit and about a dozen fixtures. Zeroing a weapon's cost would also
  silently delete its gear steps (`isWeaponBase` requires `cost > 0`).
- Gear a player already owns keeps working unchanged.
- `applyForge` refuses the `weapon` and `armor` kinds. Supply and relic
  crafts are unchanged.
- The Weekly Boss Core keeps its use as a stand-in catalyst.
- The per-weapon recipe extras (bark for the Elderbranch, thread for the
  Black Lotus, the three elemental catalysts) go away with the recipes.
- The shop swap and the recipe retirement ship as one change, so there is
  never a moment with no way to get this gear.

## B7. Selling and trading

- Rolled pieces cost 0, so the half-cost rule pays nothing. The shop buys
  them at a flat price by tier: 1,500, 4,000, 10,000 and 20,000 ryo
  (*proposed*), always below the build fee so no loop exists.
- Rolled gear can be listed on the Sunscar Exchange until it is first
  equipped, the named gear rule. The same lock applies to treasury donation.
- Schematics can be listed on the Exchange (owner ruling 2026-12-25). Stat Seals
  follow the same rule.
- Players do not name these pieces. Custom names stay a level 90 privilege,
  so no new moderation surface is added.

## B8. Server work

- **Shared roll file** `shared/schematic-roll.ts`: tiers, effect pools,
  ranges, look mapping, level bands and odds helpers. The server and the odds
  display both read it.
- **Build endpoint** `api/craft/schematic.ts`, registered in
  `server-api-routes.ts`. It follows `api/craft/named.ts`: token-first auth,
  rate limit, `mutatePlayerSave`, `requestId` replay, inventory check before
  spend, registry write before commit, clan objective credit.
- **Item id.** Rolled pieces get their own server-minted prefix,
  `forged-<tier>-<weapon|armor>-<uuid>`. The tier in the id sets the level
  floor and the stat budget, so a tampered save cannot change either. They do
  not reuse the `named-` prefix, which carries the level 90 gate, the
  as-rolled tag rule and the larger named budgets.
- **Seventeen files test for the named id.** Each needs a ruling between "any
  server-minted gear" and "named only":
  - Both: definition preservation and stripping, the registry, the equip-slot
    check, the sale path, the Exchange, treasury donation, the equipped-once
    record.
  - Named only: the level 90 floor, as-rolled tag percents, the named weapon
    and gauntlet budgets.
- **Level gate.** `effectiveItemLevelReq` skips cost 0 items, so minted gear
  needs an explicit floor by tier, as named gear has.
- **Budget.** `api/_item-budget.ts` clamps to 280 for armor, 420 for hand
  items and 2% for passives. Every proposed range fits. A test pins the top
  roll of each tier under the clamp.
- **Shield on a minted weapon.** Built-ins read an authored flat Shield from
  the catalog, which a minted item lacks, so the rolled amount is read from
  the minted item.
- **Gear step unlocks.** Building a schematic raises `gearTierUnlocks` as
  buying and crafting did, or players lose step drops.
- **Catalog.** Add the schematics, the Stat Seal, Timber and the axes to
  `starter-items.ts`, regenerate `api/pvp/_item-catalog.ts`, and add the
  stackable ones to the stacked-material list.
- **Drops.** A `rollSchematicDrop` beside `rollGearDrop`, wired at the nine
  hooks, plus the clan cache and Ancient Chest swaps.
- **Save ownership.** New server-owned fields go through the state ownership
  contract and its golden master snapshot. No schema or migration change.

---

# Part C. Shared concerns

## C1. Art (painted, made with Higgsfield, matching existing art)

- Schematic icons: one per tier, with a mark for Inscribed.
- Stat Seal icon.
- Armor pieces with no art today: rare gloves, epic feet, epic gloves.
- Timber icons in four grades, the Felling Axe and the Golden Felling Axe.
- A tree node marker for the world.
- The Skysplit scene: the trunk and launch ring, the log, its halves,
  quarters and billets, a splintered piece, the knot, the blade trail and the
  landing stack.

No CSS or SVG shapes over painted art. Rolled gear needs no new art.

## C2. Risks

- **Bundle size.** The client budget has almost no headroom. Skysplit is its
  own lazy chunk, but the roll tables, scorer and item rows are measured
  against the production build, and the owner may need to raise the budget.
- **Paid random rolls.** Legendary and mythic schematics bought with Fate
  Shards are paid random rolls. The odds display is a store requirement, not
  a nicety, and the draws must be exactly uniform.
- **Unlimited Hollow Shard shelves.** The shard price is the only control on
  how fast a Catacombs player gears up.
- **Balance.** Rolled protection, legendary specials and mythic weapons all
  touch PvP. A balance run, fought with Rill, comes before release.
- **A server reset is pending.** Owned legacy gear needs no migration.

## C3. Order of work

**Part A, woodcutting**

1. Shared rules: the activity, Timber, the axe, the Skysplit scorer, tests.
2. Server: admission, seal, resolve, shared node state, caps.
3. Tree tiles and node placement, reviewed sector by sector.
4. Art.
5. Client minigame, Outpost tab and world markers.
6. Lint, the smoke e2e suite, a live woodcutting spec, guides text.

**Part B, schematics**

1. Shared roll file, odds helpers and tests, with the owner's numbers.
2. Minted id, sanitizers, level floor, budget and Shield handling.
3. The build endpoint and its tests: replay, short materials, full bag, level
   gate, tampered guarantee, Stat Seal.
4. Catalog items, the shop swap, the recipe retirement and the Hollow Shard
   shelves, as one change. Update the shop and forge tests that pin the old
   behaviour.
5. Drop hooks with level bands, clan caches and Ancient Chests.
6. Crafter UI, odds display and reveal.
7. Art for schematics, the Stat Seal and the three missing armor pieces.
8. Lint, `npm test`, the smoke e2e suite and the combat layout suite.
9. Guides text and the balance run.

## C4. Numbers awaiting owner review

- Recipe counts and ryo fees (B2).
- Weapon and armor roll ranges, protection included (B3).
- Rare and epic shop prices, and Hollow Shard prices (B5). The Fate Shard prices
  are ruled: legendary 50, mythic 60 (owner, 2026-12-25).
- Drop chances for basic, Inscribed and Stat Seal (B5).
- Flat shop sell prices for rolled gear (B7).
- Woodcutting: tool prices, by-product chance, daily cap, trees per biome
  (A2, A3, A6).

## C5. Still open

- Final names for the Stat Seal and for Skysplit.

## C6. What was built (2026-12-24)

**Where the code is**

- Rules and numbers: `shared/schematic-roll.ts` (roll tables, odds, drop
  chances, item ids) and `shared/schematic-recipes.ts` (materials, fees,
  prices). Every number in C4 is in one of those two files.
- Build endpoint: `api/craft/schematic.ts` and `api/craft/_schematic.ts`.
- Drops: `api/_schematic-drops.ts`, called from the chest, tower, clan boss,
  dungeon, weekly boss, world boss, AI fight and quest line settlements.
- Catalog: `shinobij.client/src/data/schematic-items.ts`.
- Crafter UI: `shinobij.client/src/components/SchematicForge.tsx`, shown on
  the Crafter's Weapons and Armor tabs.
- Art: `shinobij.client/art-source/schematics/`.

**Differences from the plan**

- One rule, `isSchematicOnlyGear`, decides what left the shop and the Crafter.
  It also covers the epic "Tempered War" armor and the legendary gloves.
- Ancient Chests: the rare weapon and rare armor rolls now give the matching
  rare schematic. The bonus schematic roll in B5 is on top of that.
- Clan caches give an Inscribed schematic of the cache's kind, held to the
  buyer's level tier, never below rare and never mythic. Epic armor has no
  special, so an epic armor cache gives a basic schematic.
- Schematics and Stat Seals are counted stacks, capped at 99 each. A basic
  schematic sells back to the shop for a small price (rare 500 ryo, epic 1,250
  ryo, legendary 25 and mythic 30), because the standing rule is that anything
  the shop sells can be sold back. Inscribed schematics and Stat Seals cost
  nothing and cannot be sold to the shop.
- The schematic build fee is recorded in the ledger under its own source,
  `craft.schematic`.
- Rare and epic armor now build all six slots. The three missing pieces were
  painted and added to the catalog: Rare Handwraps, Tempered War Sabatons and
  Tempered War Gauntlets. Glove offense is proposed at 45 to 55 (rare) and 56
  to 68 (epic), in the same proportion to the tier's stats as legendary.
- A dropped schematic is announced by the existing gear drop card, on every
  screen. A purchase is not announced.
- The Inscribed PvE Damage special rolls 1.2% to 1.8% (proposed).
- The drop level cap in B5 applies to AI fights (the opponent's level) and
  dungeon bosses (50, 75 and 100). Tower, clan and world bosses are all level
  80 or higher, so a cap would never change their drops. Ancient Chests and the
  weekly boss have no level of their own.
- A fight reads the rolled protection from the piece and holds it to the
  tier's range (`mintedArmorReduction`), so a rewritten save gains nothing.
- A build counts as one craft toward Legacy trials, as the retired recipes did.
- A piece gifted from a clan or village treasury brings its definition with it,
  for named gear too. The treasury list names it by tier and kind.

**Balance run, fought with Rill**

`node --import tsx scripts/schematic-balance-sim.ts` fights Rill against
herself in the party engine with different gear, 24 fights a row, seats
swapped. The result is the health she has left over her mirror, in percent of
full health. The seat decides who wins a mirror match, so win rate says little.
Each side swings its hand weapon one or two times a fight. (An earlier run never
swung it, so its weapon figures were wrong; these replace them.)

| Tier | Average rolls against the old built-ins | Best rolls | Worst rolls |
| --- | --- | --- | --- |
| Rare (level 45) | -0.4 | +2.1 | -2.3 |
| Epic (level 60) | -0.4 | +2.0 | -2.1 |
| Legendary (level 75) | -0.8 | +2.4 | -4.3 |
| Mythic weapon, legendary armor (level 100) | -1.2 | +11.8 (wins every fight) | -3.8 |

- The four other armor specials land between -0.6 and +4.8 against Absorb.
  Increase Damage is the strongest.
- Shield weapons are weak. Rolled Shield against rolled Absorb is -13.0 at
  legendary and -15.6 at mythic. The old built-ins were further apart, at -24.5
  and -20.4, so schematics narrow a gap that was already there. Reflect and Life
  Steal are close to Absorb, except Life Steal at legendary (+6.8). The owner
  ruled on 2026-12-25 to leave Shield as it is.
- Rill's own named gear is +10.8 against average rolls and wins every fight. It
  is -2.0 against a set with every roll at its best, gloves included. At level
  100 her stats are capped, so named gear's larger stat rolls add nothing there.

**Not done**

- Mainland trees need placing again when the world repaint lands.
