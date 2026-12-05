# Elemental Relic Dungeons — build plan

Status: DRAFT for owner review (2026-12-03). Replaces the Hidden Relic Dungeon
(`api/dungeon/*`, `shinobij.client/src/screens/Dungeon.tsx`).

## Owner rulings (2026-12-03)

- Rebuild the Relic Dungeon first.
- Five dungeons, one per nature: **Fire, Water, Wind, Earth, Lightning**, each
  opened by its own key.
- Every run uses all three fight types: **card, pet and combat**. The answer
  was "Both": card and pet guardian rooms on a map, **and** card and pet
  interrupt phases inside the boss fight.
- The boss is a combat fight **with mechanics**.
- Elemental keys (sources revised in the Phase 1 rulings below).
- **Rewards stay exactly as they are**: relic + 10 Bone Charms + 5 Aura Stones
  + 2 Fate Shards + the boss gear roll. Nothing in `DUNGEON_CLEAR_REWARD`
  changes, and `scripts/dungeon-reward-parity.test.ts` keeps pinning it.
- Make any art needed; raise the size cap or trim as needed.

Phase 1 rulings (2026-12-03):
- Key names: **Ember Key** (Fire), **Tide Key** (Water), **Gale Key** (Wind),
  **Stone Key** (Earth), **Storm Key** (Lightning).
- Weekly boss / war crate / Hollow Beast Cache drop an elemental key whose
  element is a **random server roll** (same drop rates as today).
- The 2% free find while exploring opens a **random** element (server roll), not
  the weather or biome element.
- The Crafter's five biome relic-dungeon buttons become **five element doors**,
  each showing the matching keys and wildcard keys held.
- No player is partway through an old-style run, so the old Warden → card → pet
  flow is **replaced outright**; no compatibility path for old runs.

## What exists today (and what we keep)

| Piece | Today | Kept? |
|---|---|---|
| Run token + receipts | `activeDungeonRun`, `redeemedDungeonRuns`, `mutateDungeonRun` | Kept; the run gains an `element` and room/hold state |
| Warden fight | Arena `solo-pve`, profile `boss-hollow-gate-warden`, level 50/75/100 by hash | Replaced by five elemental bosses on the same engine |
| Card seal | Chronicle AI match, stock medium deck, bound by `dungeonCardMatchId` | Kept; the opponent gets an elemental deck via `createAiMatch`'s `opponent` |
| Pet seal | Showdown 1v1, always `rare-2` (Earth) stats | Kept; the beast becomes the dungeon's element |
| Presentation | VN pages, `craft-dungeon-*` ids, admin art slots | Replaced by the room map; VN stays for the intro/outro lines |
| Entry | Crafter relic-dungeon buttons + 2% free find while exploring (lvl 50) | Kept; both now pick an element |
| Rewards | as above | **Unchanged** |

## The five dungeons

The advantage wheel is the one cards and pets already use
(`shared/chronicle-duel.ts:106`, `shared/pet-showdown-contract.ts:34`):
Fire > Wind > Lightning > Earth > Water > Fire. Each boss is weak to the
element that beats it.

| Dungeon | Key | Boss (working name) | Weak to | Room look |
|---|---|---|---|---|
| Fire | Ember Key | Cinder Warden | Water | basalt, lava channels, braziers |
| Water | Tide Key | Drowned Warden | Earth | flooded crypt, falling water, kelp |
| Wind | Gale Key | Howling Warden | Fire | open cliff vaults, torn banners, wind chimes |
| Earth | Stone Key | Bedrock Warden | Lightning | cracked pillars, roots, quartz |
| Lightning | Storm Key | Thunder Warden | Wind | copper rods, storm glass, scorch marks |

The owner kept these names (2026-12-04).

## Run shape

```
Gate hall ──► side chambers (optional chests that pay nothing new: lore + a
   │          pre-boss elemental ward, see below)
   ├──► Card Shrine  ── Card guardian: Chronicle duel vs an elemental deck
   ├──► Beast Den    ── Pet guardian: Showdown 1v1 vs an elemental beast
   └──► Boss Sanctum (sealed until both guardians fall)
            Combat boss fight (solo-pve) with three phases:
            100–66% HP  combat, boss form 1
             66%        CARD HOLD: the boss raises a seal; the fight pauses,
                        a short Chronicle duel vs the boss's own deck breaks it
             66–33%     combat, boss form 2 (charged strikes)
             33%        BEAST HOLD: the boss calls its beast; a Showdown 1v1
                        breaks it
             33–0%      combat, final form (limit burn)
```

### Map
- One small floor per run, built from the painted crypt-room pipeline the
  Hollow Gate already uses (`shared/hollow-gate-crypt-layout.ts`): a fixed graph
  of 5–6 rooms, not the full 31×21 Hollow Gate board.
- Tile-by-tile movement, with each step checked on the server against the
  run's seed (the same idea as Hollow Gate's `floor-seal`).
- **No Torch, no Threat, no ambushes, no death clawback.** It is not a second
  Hollow Gate. The dungeon is a fixed set of fights, and the map is the way
  between them.
- Fog: explored-only (owner ruling for dungeons, 2026-11-04). No minimap.

### Card guardian and card hold
- The opponent deck is built from the elemental cards in `shared/tile-cards.ts`
  (filter by `element`) through `createAiMatch`'s `opponent: {name, deck,
  deckName}`, the same way Keeper's Path and Hall Ladder build theirs.
- The guardian match and the hold match get separate match ids derived from the
  run token (`dungeonCardMatchId` grows a `slot` argument). The current
  single-card proof becomes two proofs.

### Pet guardian and beast hold
- `buildDungeonCommandBeast` stops hard-coding `rare-2` (Earth) and takes the
  dungeon's element. The look comes from an **existing** pet species of that
  element, so no new 3D pet models are needed.
- Two Showdown sessions per run (guardian + hold), each with its own proof.

**Built in Phase 3 (2026-12-03).**
- **Card guardians**, `api/card-clash/_dungeon-guardian-decks.ts`: the Kiln, Tide,
  Gale, Stone and Storm Guardians. Each deck keeps the Medium deck's Level curve
  and 13 of its 16 support cards. Its Monsters are all of its element, and the
  other three slots are its Field Jutsu and two of its element's Snares. The
  guardian is still piloted at Medium. `ai-start` passes it as the `opponent`
  for any run with an element; a run without one keeps the Medium deck.
- **Pet guardians**, `api/pet/_dungeon-command-beast.ts`: a rare assassin of
  each element (Fire Ember Ocelot, Water Glacier Marten, Wind Pearl Crane,
  Earth Night Panther, Lightning Thunder Jerboa), named "Relic <species>", on
  the old beast's role and growth. The species is also its look, so no new
  models are needed. A run without an element keeps the old Earth beast.
- **Two proofs per kind**, `api/dungeon/_encounter-proof.ts`: every proof
  function takes a `slot`, `'guardian'` or `'hold'`. The guardian slot keeps
  today's match id and `card*` / `pet*` fields byte-identical. The hold slot
  has its own match id (`...:hold`) and `cardHold*` / `petHold*` fields. The
  card hold opens after both guardians, and the beast hold opens after the card
  hold. No endpoint asks for the hold slot yet; Phase 4 wires it to The Hold.
- **Run order is unchanged** (Warden, then card, then pet) until the Map
  (Phase 5) puts the guardian rooms before the Sanctum. The guardian gates
  move then.
- Gate: `scripts/dungeon-guardian-balance.test.ts`. Over the same seeds, the
  starter deck's win rate against each guardian must stay within 12 points of
  its win rate against the Medium deck, and within 6 on average. Players' win
  rate against each pet guardian must stay within 8 points of the old beast,
  with no full-health one-shot. The audits are
  `scripts/dungeon-guardian-deck-audit.ts` and
  `scripts/dungeon-pet-guardian-audit.ts`. At 400 games, the starter deck beat
  the Medium deck 44.5% of the time, and the guardians 39 to 48%. Players beat
  the old beast 75.4% of the time, and the pet guardians 72 to 76%. Wind uses
  the Pearl Crane because the Squall Plover won about 80% of its matches.

### Boss mechanics (Arena solo-pve, existing boss-form system)
`shared/boss-transformations.ts` already gives solo-pve:
- HP-threshold forms with portrait/sprite swaps, auras and cutscenes;
- `charged-strike`: a telegraphed charge the player can break, which staggers;
- `guard-stance`: a weakness by element. We set it to the counter element, so
  bringing the right jutsu matters;
- `limit-burn`.
(`summon` is refused in solo-pve and we do not need it: the beast hold replaces it.)

**Built in Phase 2 (2026-12-03)**, `api/dungeon/_elemental-bosses.ts`. Each boss
keeps the Warden's body (stats, health, armor, tiers 50/75/100 by hash), so the
dungeon is as hard as it was and pays what it paid. What changes:
- a kit of its own nature: one damaging technique per school, two utilities,
  Flicker; nothing that heals the boss (no Siphon, no Lifesteal);
- forms at **80% (stance)**, **50% (charge)** and **20% (burn)**, so they sit
  between the card and beast holds at 66% and 33%. The stance is weak to the
  counter element and one school (Fire: Water + Genjutsu, Water: Earth +
  Taijutsu, Wind: Fire + Bukijutsu, Earth: Lightning + Ninjutsu, Lightning:
  Wind + Taijutsu). The burn swaps a utility for a heavier signature.
- Gate: `scripts/dungeon-boss-balance-{50,75,100}.test.ts` holds each boss near
  the plain Warden at its tier; `scripts/dungeon-boss-balance.test.ts` pins
  the mechanics. Form art is Phase 6; until then the board uses the Warden's
  armored sprite and the client paints each form's aura.

The card and beast holds reuse **The Hold** (`api/solo-pve/_boss-hold.ts`):
a boss that cannot drop below its threshold until its breaker is satisfied, in
sequence. Today a Hold breaks on a quest item. We add a second breaker kind: a
server proof on the run (card-hold win, beast-hold win).

**Losing a hold duel:** each loss costs 20% of max HP in the paused fight, and
the player may retry (owner ruling 2026-12-04; see "Built in Phase 4").

**Losing the boss fight:** the run ends like today's key run does after a Warden
loss. The key is already spent; retrying the boss is allowed while the run token
lives, and guardian wins are kept.

## Keys

- Five new stackable items: `dungeon-key-fire`, `-water`, `-wind`, `-earth`,
  `-lightning`. They are server-minted only, so they go in
  `SERVER_OWNED_ITEM_IDS`.
- **The old `dungeon-key` stays as a wildcard** that opens any of the five.
  Nobody loses a key and no save migration is needed.
- Sources (the amounts do not change; only the element is added):
  - **Free find while exploring (lvl 50, 2%)**: opens a dungeon of a random
    element (server roll, sealed on the run), directly, as today.
  - **Weekly boss top 25, war crate 35%, Hollow Beast Cache 20%**: they drop an
    elemental key with the element chosen by a server roll.
- The Hollow Gate key forge (5 dungeon keys → 1 hollow-gate-key) accepts any mix
  of plain and elemental keys.
- The dungeon key is not sold in the shop today, and that does not change.

## Rewards
Unchanged. `DUNGEON_CLEAR_REWARD`, the relic id, the gear roll and the Legacy
`dungeonClears` bump stay byte-identical. Element changes the look, not the pay.

## Art (all painted, no CSS shapes over painted art)

| Set | Count | Notes |
|---|---|---|
| Room paintings | 5 elements × 5 rooms (gate, side, card shrine, beast den, sanctum) | gpt-image-2 edits of the existing crypt rooms as reference |
| Sealed-door copies | same count | same method Hollow Gate uses |
| Boss portrait + combat sprite | 5 × 3 forms | boss-form art lives in `public/portraits/towers/forms`, `public/combat-actors/forms` |
| Key icons | 5 | `public/items/` |
| Intro scene (VN) | 5 | replaces `craft-dungeon-*` scenes |

That is about 75 images. A rough estimate is 4–6 MB; the real figure gets
measured, and is then recorded as its own allowance in `scripts/verify-dist.mjs`
with owner approval. Trim first where possible.

## Phases

1. **Foundations** (built 2026-12-03): the dungeon catalog (`shared/elemental-dungeons.ts`), five
   keys + the wildcard rule, key sources, the forge change, presentation ids.
2. **Bosses** (built 2026-12-03): five boss profiles with three-form plans, and
   a balance sim against levels 50/75/100.
3. **Guardians** (built 2026-12-03): elemental card decks, elemental beasts,
   two-proof runs.
4. **Holds** (built 2026-12-04): proof breakers on The Hold; the boss fight
   pauses into a duel and resumes. See "Built in Phase 4" below.
5. **Map**: room graph, server step check, client board (reusing the Hollow Gate
   crypt renderer).
6. **Art**: generate, review with the owner, package, size step.
7. **Gates**: root `npm test`, client lint, root build + `verify:dist`, the
   e2e suite (dungeon specs rewritten), and the combat-layout matrix.

## Built in Phase 4 (2026-12-04)

- **Order.** An elemental run is fought Card guardian → Beast guardian →
  boss. `api/dungeon/_encounter-proof.ts` lets the Card guardian open with no
  proof and the Beast guardian after the Card guardian; the boss start
  (`api/dungeon/_ai-fight.ts`) refuses a run whose guardians are not both
  beaten. A run with no element keeps Warden → Card → Beast.
- **Holds on the boss.** `ai-fight-start` seals two proof Holds on the boss
  session: the Card Hold at 66% health and the Beast Hold at 33%
  (`api/solo-pve/_boss-hold.ts`). When a hit reaches the floor, the boss stops
  there and the Hold is `raised`. Every action except flee is refused with
  `boss-hold-raised` until the run's own hold proof exists.
- **Parked session.** A held boss session lives 2 hours
  (`DUNGEON_BOSS_ACTIVE_TTL_SECONDS`), and its fight token 150 minutes
  (`AI_FIGHT_HELD_TOKEN_TTL_SECONDS`, chosen by the server only: the token
  record accepts no other value). `api/solo-pve/_boss-hold-proof.ts` breaks a
  raised Hold from the run's `save:` record on the next action or state read.
- **Hold duels.** The Card duel is `/api/card-clash/ai-start` with
  `dungeon: { token, slot: "hold" }`; the beast duel is the `dungeon-seal`
  Showdown entry with `slot: "hold"`. They write separate `cardHold*` /
  `petHold*` proof fields and pay nothing (no Chronicle Points).
- **Lost hold duel** (owner ruling 2026-12-04). Each loss (or draw) costs 20%
  of the player's max HP in the paused fight (`DUNGEON_HOLD_LOSS_HP_PCT`), and
  the player may try again. A charge that reaches 0 HP loses the boss fight.
  The run counts losses (`cardHoldAttempt`, `petHoldLosses`); the boss session
  seals the counts at its start (`charged` on each Hold), so losses from an
  earlier fight on the same run are never charged twice. The charge lands on
  the next action or state read of the boss fight.
- **Hold duels open only while that Hold is raised** (owner ruling
  2026-12-04). `api/dungeon/_hold-gate.ts` reads the player's live AI fight and
  refuses a new hold duel unless its Hold is raised for this run. Replays and an
  unfinished duel stay reachable.
- **Client.** `MissionArenaFight` shows `renderBossHold` instead of the board
  while a Hold is raised; `AiFightHost` renders `screens/DungeonBossHold.tsx`
  for dungeon fights, which runs the duel and then re-reads the fight. The
  player can also give up the fight there, which counts as a forfeit.
  `Dungeon.tsx` reads the new stage order, and the five elemental events have
  their own three pages (Card Guardian, Beast Guardian, The Sanctum).
- **Rewards.** Unchanged.

## Built in Phase 5 (2026-12-04)
- **Floor**, `shared/elemental-dungeon-floor.ts`: five rooms on the Hollow Gate
  crypt grid (31×21, the same 7×5 / 5×5 / 15×5 prefabs and doorway spots), so
  the crypt paintings fit unchanged. Gate hall at the bottom, Card Shrine and
  Beast Den above it, a side chamber off one of them, and the Boss Sanctum on
  top. The run token picks the Card Shrine's side and the side chamber's side.
  The Sanctum's two doorways are walled (painted sealed) until the run holds
  both guardian wins.
- **Steps**, `api/dungeon/step.ts` (`POST /api/dungeon/step`): one tile per
  request from the stored position, onto a walkable tile, Sanctum doors only
  once both guardians fell; `action: 'resume'` returns the position. The
  position and the explored mask live on a `dungeon-map:<player>` row (6 h
  TTL, replaced by the next run), not on the save, so a step never rewrites
  the save. The fights do not read the position: their order is already
  enforced by the run's proofs, so the floor never becomes a second gate on
  them.
- **Board**, `shinobij.client/src/screens/DungeonMap.tsx` (lazy): the crypt
  renderer (`UndergroundSectorTerrain`), Hollow Gate's room-flood sight,
  explored-only fog rebuilt from the server's visited mask, tap-to-walk or
  arrow keys, and the walking avatar. Entering the room of the next fight opens
  that room's scene, whose last line starts the fight.
- Until the elemental paintings exist, rooms borrow Hollow Gate palettes by
  role (threshold hall, reliquary, kennels, ossuary, sanctum arena) and the
  fights are marked with existing cavern props. Phase 6 adds the elemental
  room set and five encounter markers.
- The side chamber holds the elemental ward (owner ruling 2026-12-04, built
  2026-12-04): standing in it, the player can touch the ward stone
  (`POST /api/dungeon/step` with `action: 'ward'`, refused anywhere else). The
  map row records it (`api/dungeon/_ward.ts`), and `ai-fight-start` seals
  `dungeonWard` on the boss session when the run took it, so the boss's own
  element hits 10% softer (`soloPveDamageMultiplier`). It pays nothing, and a
  ward taken after the boss fight started does not change that fight.

## Built in Phase 6 (2026-12-04, art)
- **Generator**, `scripts/gen-elemental-dungeon-art.mjs` (OpenAI images/edits,
  gpt-image-2, quality high). Raw PNGs land in the gitignored
  `.ci-evidence/elemental-dungeon-art/`; `--sheet` writes a review sheet per
  element there. Re-running skips anything already painted, so a bad picture
  is re-rolled by deleting its raw PNG.
- **Rooms** (`public/underground/relic-<element>-<room>-v1[-sealed].webp`): each
  is a repaint of the crypt room it replaced on the floor (gate = threshold
  hall, card = reliquary room, beast = kennels room, side = ossuary cave,
  sanctum = sanctum arena), so the footprint and doorway gaps are unchanged.
  Each `-sealed` copy is an edit of the new painting with Hollow Gate's own
  sealed prompt. One passage tile per element. `DungeonMap.tsx` builds each
  room's path from the run's element.
- **Keys** (`public/items/dungeon-key-<element>-v1.webp`): repaints of the old
  key icon. gpt-image-2 refuses a transparent background, so icons and
  cut-outs are painted on flat magenta and keyed out in the script.
- **Bosses**: each Warden keeps the armored Warden body, re-forged in its
  nature: a battle sprite (`public/combat-actors/relic/<element>-warden-idle.webp`),
  a standee named after the boss (`public/portraits/cinematic/relic/cinder-warden.webp`, ...; the profile's
  `avatarImage` and the Sanctum page's speaker), and both again for each of
  its three forms (`<element>-<stance|charge|burn>`), set on the form plan.
- **Intro scenes** (`--intros`, `public/scenes/story/cinematic/side-stories/relic-<element>-intro-v1.webp`):
  each dungeon's sealed outer gate, a repaint of the biome vault painting it
  grew out of. `vn-storywide-direction.ts` maps the `craft-dungeon-*` ids to
  them. The VN header reads "<Element> Relic Dungeon".
- **Map markers** (`--markers`, `public/underground/relic-<element>-marker-<card|beast|ward|sanctum>-v1.webp`):
  the card altar, the beast mark, the ward stone and the Warden's seal, in the
  cavern-prop style, replacing the borrowed cavern props.
- The whole set is 125 files, 11,428,052 B (`maxRelicArtBytes` in
  `scripts/verify-dist.mjs`, receipt `shinobij.client/art-source/elemental-relic-dungeons.json`).

## Owner rulings (2026-12-04)
1. Boss names: keep the working names (Cinder, Drowned, Howling, Bedrock,
   Thunder Warden).
2. A lost hold duel costs 20% of max HP per loss, with retries.
3. Hold duels only while that Hold is raised.
4. The 150-minute held fight token is approved.
5. The side chamber holds an elemental ward: touching it gives a small buff
   for this run's boss fight only, set and checked on the server. No new pay.
   The buff: the player takes 10% less damage from the boss's own element for
   the whole boss fight.
6. Paint five new intro scene backgrounds, one per element, and raise the art
   allowance by what they cost.
7. Paint five sets of encounter markers (a card altar and a beast marker per
   element) to replace the borrowed cavern props.
8. Art review: the owner does not need to see the sheets. Claude reviews them
   and re-rolls anything broken.
