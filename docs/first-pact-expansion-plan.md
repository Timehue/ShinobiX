# First Pact expansion: build spec and progress

The owner approved a 14-section plan for First Pact on 2026-12-21 and asked on
2026-12-23 for the whole of it to be built ("do not cut corners, make it the
best you can, make any artwork you need to"). This file is the working spec.
The owner's amendments are below and override the plan text.

Numbers here were read from the code and data on 2026-12-26. The places are
described in [the world plan](first-pact-world-plan.md) and the road scenes in
[the road book](design/first-pact-road-book.md).

## Owner amendments

- You start with the companion you chose in the main game. No starter choice.
- No evolution.
- Five field arts, one per element. A companion of that element just knows it.
- Shops use ryo.
- No legendary or mythic companions except at a very special spot with a low chance.
- Every championship win unlocks a harder difficulty.
- Activities use the game's existing systems (fishing, hatchery, house, market, arena).

## Targets

| Content | Target | Before | Built |
|---|---|---|---|
| Major towns | 8 to 12 | 7 | 10, plus 3 hamlets |
| Explorable routes | 25 to 35 | 6 roads, 6 detours | 27 |
| Dungeons and caves | 12 to 18 | 2 | 15 |
| Shrine challenges | 6 to 8 | 6 | 7 |
| Unique trainers | 150+ | 40 | 224 roadside and dungeon trainers beside the 40, and Fen's first bout |
| Side quests | 50+ | 6 errands | 61 requests beside the 6 errands |
| Recruitable companions | 161 | about 80 in pools | 141: all 50 standard, all 50 rare and all 30 legendary kinds, and 11 of 16 mythic |
| Techniques | 200+ | 753 | met |

The 20 kinds that cannot be met in the wild are the 15 starter forms and five
mythics.

## How the new world is built (the "frontier")

The six shrine districts are hard-wired in many places, so nothing adds a
seventh district. Each district instead gains frontier areas that hang off its
road and town through doors, the way West Shaft and Gull Rock already do.

- Data lives in `shared/first-pact-frontier/<road>.json`, one file per district
  and `crown.json` for the end of the road, read by `shared/first-pact-frontier.ts`.
- Every frontier area is a site-plan area of kind `visit` with a painted plate.
  The six main roads are frontier areas too, with a `road` entry.
- An area lists its people, trainers, finds, signs and an optional wild pool. The
  district file lists the links between areas, the field-art ways and the requests.
- Trainers are encounters of kind `trail`. A first win pays fighting XP under the
  normal training limit and never lifts it, so the extra fights cannot out-level a
  keeper. All but two are one against one. They bring one to six companions, and
  25 bring six.
- Requests have their own progress key (`requests`). Steps are talk, fetch (a
  find), win (a trainer), show (a field art) and deliver. Rewards are road
  supplies and companion XP under the training limit. No ryo is paid out.
- There are 40 field-art ways. An opened way stays open.
- Special spots share one daily roll, at the Cedar House odds the owner already
  approved (1% legendary, 0.01% mythic).

## The story: the Severed Hand

Told in the mode's own quiet voice. The keepers each asked the Hollow Gate to
hold one order for ever. A seventh person did too: a handler who lost a
companion and asked the Gate that no companion would ever be parted from its
keeper again. The Gate holds that order by keeping them. Her people wear a
glove with one finger cut away. They take companions "into keeping" from
anyone who signs in a bad hour: a flood, a cave-in, a closed pass.

- Companions in keeping do not answer their names. That is the "corrupted
  companion" beat. Winning the bout is how you get one to look up.
- Each shrine district has a Hand camp in one of its caves and a request chain
  that returns the taken companions to named townspeople.
- Wardens lead the camps from Lanternwood on. The seventh shrine sits below
  Tournament City.
- The founder's first partner is very old and has been kept past its time. It
  is the ancient companion of the plan.
- The championship stays the four sittings. Afterwards Fen waits at Stilt Row
  with six companions for one last match, and if he wins he gets to tie the knot.

## The ten improvements

Built on top of the world above. None of them has been seen in a browser yet.

### 1. How a fight starts
- A trainer who catches you in a lane walks up and starts the fight at once, with
  the line on the entrance card and the saved party order. If a companion in the
  party cannot fight, the team sheet opens instead.
- Trainers you walk up to, keepers, Court sittings, habitat bouts and rematches
  speak first, then open the team sheet.
- An ink curtain covers the change of screen. With Reduce Motion it is a plain fade.

### 2. Wild fights with the whole party
- Touching a wild companion starts the fight. Every party member that is ready
  comes along, and one fights at a time. After a faint the next choice is free.
- At the limit of 25 rounds the animal slips away. That is not a defeat, and it
  pays nothing. Seals already thrown stay spent.
- XP goes to the whole party, with a larger share for whoever did more. A win and
  a pact pay the same.
- A recruit joins at its wild level or the party's training limit, whichever is
  lower. It joins the main game at level 1.
- Seals can be bought in the fight only before the first order.

### 3. Fen's first bout
- A new journey starts with a one-against-one bout with Fen at Home Bank. The road
  opens whether you win or lose. Older journeys are not asked for it.
- Afterwards he gives three Worn Beast Seals, once per account.
- His first companion has the element that beats your starter. It is sealed into
  the journey once, it grows from Reedglass on. He sends it out last on the roads and at Stilt Row,
  and first in the tournament.

### 4. Fen on the road
- His bouts on Millrace and Chain Coast are required. They come after the road's
  handler, and the shrine stays shut until you win. A loss sends the party back to
  its refuge like any other, and he waits for another try.
- His bouts on the other four roads are optional.

### 5. The keepers' own teams
- Each keeper has a named team of six, the same every time, with an ace that fights
  last. Renn is the exception and leads with his.
- The keeper brings as many as you do, but never fewer than four (three for Eda).
- An acolyte in each shrine says what is coming.
- Hard and Unbroken use the same teams at level 100. Unbroken adds 5% for each
  clear. The weekly sitting still draws a new formation of one element.

| Keeper | Level | Team, in the order it fills | Ace |
|---|---|---|---|
| Eda (Water) | 10 | Tide Otter, Glacier Marten, Mist Lynx, Duskwings Bat, Frost Seal | Brine Cormorant |
| Leth (Fire) | 25 | Blaze Caracal, Ember Ocelot, Scoria Mongoose, Shrine Salamander, Cinder Weasel | Ember Phoenix |
| Renn (Lightning) | 40 | Steel Beetle, Surge Stoat, Glass Serpent, Static Meerkat, Thorn Stag | Thunder Raiju, first out |
| Oss (Earth) | 55 | Granite Wombat, Terra Porcupine, Stoneback Tapir, Quartz Aardvark, Bamboo Ape | Granite Gargoyle |
| Valeh (Water) | 70 | Frost Hare, Tidal Mink, Azure Toad, Coral Serval, Arc Buzzard | Abyss Kraken |
| Corre (Wind) | 85 | Zephyr Osprey, Pearl Crane, Gust Tern, Drift Albatross, Frostbite Cub | Storm Roc |

### 6. Sanctuary companions on the road
- Companions stored in the Sanctuary can join a First Pact party without being
  withdrawn. The list can be searched and shows 24 at a time.
- A companion cannot be released while it is in the party or in an open fight.
  The normal carry limit does not change.

### 7. Wild levels by place
- A wild companion's level comes from the ground it feeds on. The map hint, the
  field guide and the fight read the same number. The bands are in the world plan.

### 8. The talk box
- People speak in one box at the bottom of the map, with a face and text that types
  itself out. There are at most three choices. Longer matters still open the sheet.
- Options has a text speed.

### 9. Field-art scenes
- Clearing a way plays a short scene on the map and changes the painting. It can be
  skipped, and Reduce Motion goes straight to the open way.
- The party crosses an open way on foot.

### 10. The six main roads
- Recut from open fields of 160 by 96 tiles to corridors of 80 to 84 by 28 to 30,
  each with one new painting. They have 27 roadside trainers, new finds and signs,
  ledges home and one field-art way each.
- A journey saved on an old road is moved once to a safe door of the new one.

### Tuning
Strength was set by simulation, 100 fights a cell, with the computer playing both
sides. One cell is good to about 10 points either way. **No person has played these
numbers.** Win rates in percent, at the matched level, ordinary play then careful play:

| Fight | One companion | Four | Six |
|---|---|---|---|
| Eda | 35 / 68 | 85 / 92 | 84 / 95 |
| Leth | 14 / 30 | 49 / 76 | 69 / 86 |
| Renn | 15 / 48 | 60 / 86 | 66 / 94 |
| Oss | 19 / 31 | 53 / 86 | 65 / 91 |
| Valeh | 9 / 25 | 49 / 75 | 56 / 81 |
| Corre | 13 / 28 | 49 / 77 | 59 / 84 |
| Fen, Millrace | not measured | 72 / 93 | not measured |
| Fen, Chain Coast | not measured | 71 / 94 | not measured |
| 25 six-companion trainers, average | not measured | not measured | 60 / 82 |

- Fen's first bout, ordinary play, by starter: Fire 68, Wind 59, Lightning 77, Earth
  70, Water 80.
- On Slipway Road one starter wins every trainer more often than not. Later roads
  expect a party: a lone companion loses most of them.
- Hard is won 75 to 83% of the time by six companions in careful play. Unbroken falls
  to 49 to 62% after one clear and 16 to 34% after two. More clears were not simulated.
- Fen's first Court sitting is still far easier than the later ones (98 / 100 with four).
- Repeat with `node --import tsx scripts/sim-first-pact-keepers.mjs --fights 100`.

## Workstreams

- [x] W1 Frontier framework: data loader, world builder, `trail` kind, requests, finds, obstacles, server actions
- [x] W2 Content: seven data files (areas, trainers, people, requests, finds, pools)
- [x] W3 Story: scenes, wardens, seventh shrine, ancient companion, Fen's final, credits
- [x] W4 Wild: species coverage, colour variants, alphas, night and weather, special spots
- [x] W5 Travel: the courier carries you between towns you have reached
- [x] W6 Field records: techniques, lore, where and when first recruited, regional sections and rewards
- [x] W7 Shops: regional and specialist stock, hamlet pedlars, barter for finds
- [x] W8 Refuge: favourites, rename on the road, technique order as a four-art loadout
- [x] W9 Endgame: Hall record, weekly sitting, credits
- [x] W10 Shell: title card, trainer card, playtime, audio settings, save mark
- [x] W11 Sound: regional music, cries, footsteps, rare-encounter sting
- [x] W12 Art: a plate for every frontier area, field-art ways, curtain and name board. Installed, not reviewed in the running game.
- [x] W14 The ten improvements: code and data in place, with unit tests from each package
- [ ] W13 Gates: production build, size limits, e2e, and a full run of the unit tests and lint on the finished tree

## Not verified

- No browser has run any of the ten improvements: not Chromium, WebKit or a phone, and
  not with touch, keyboard, gamepad or a screen reader.
- No production build has been made with them, so the script, style and campaign art
  limits in `scripts/check-build-size.mjs` have not been tested against a real build.
- The seal gift and the release rules were tested on the in-memory store, not on
  Postgres.
- The difficulty has not been tried by a person.

## Held for the owner

These change shared systems that every pet mode uses, change what a loss costs, or
pay out currency. They are not built until the owner says so.

- A failed seal costing the turn.
- Wild companions returning on a timer.
- Critical hits, accuracy and limited-use techniques (shared Pet Showdown engine, ranked arena included).
- New seal types with their own capture odds.
- Selling items for ryo, or any new ryo payout.
- Wounds that carry over between fights.
