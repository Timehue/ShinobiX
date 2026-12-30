# Writing First Pact frontier content

The six shrine roads are the spine of First Pact. Everything that hangs off them (byways, back
lanes, caves, hamlets, the people and trainers in them, the requests they give) is data in
`shared/first-pact-frontier/<road>.json`. This page is the contract for that data.
`shared/first-pact-frontier.ts` holds the types, `shared/first-pact-frontier.test.ts` enforces
the rules, and `shared/first-pact-frontier/floodbell.json` has a worked example
(The Backwater and Bellfoot Sump).

## Tools

```
node --import tsx scripts/first-pact-area.mts --list            # every area and its size
node --import tsx scripts/first-pact-area.mts <area> [x0 y0 x1 y1]   # print the walk map
$env:FRONTIER_ONLY='<road>'; node --import tsx --test shared/first-pact-frontier.test.ts
```

The area printer shows `.` walkable, `#` blocked, `*` feeding grounds and a letter for each
site, with a legend. Print every area you write and read it. A map that validates can still be
ugly: check that rooms are roomy, paths are not one tile wide for long, and nothing important
is jammed against an edge.

## File shape

```jsonc
{ "district": 0,            // index of the road: floodbell 0, lanternwood 1, reedglass 2,
                            // embervault 3, saltwake 4, skyweir 5
  "areas": [ ... ], "links": [ ... ], "requests": [ ... ] }
```

### Areas

```jsonc
{ "id": "the-backwater",          // kebab-case, unique in the whole game, 3 to 30 letters
  "name": "The Backwater",        // shown in the header
  "look": "marsh",                // cave | mine | ruin | wood | hamlet | marsh | fen | shore | ridge | heath | house
  "size": [28, 66],               // tiles. A road is 20 to 28 wide and 50 to 90 long.
  "blurb": "One sentence for the atlas.",
  "carve": [ ... ], "props": [ ... ],
  "people": [ ... ], "trainers": [ ... ], "finds": [ ... ], "signs": [ ... ],
  "wild": { ... } }
```

**Looks.** `cave`, `mine`, `ruin`: dark rock with a lit floor. `wood`, `hamlet`: a clearing in
undergrowth, with trees scattered on the blocked ground for you. `marsh`, `shore`: islands in
water; join them with `boards`. `fen`: the same over still water with no tide, for a stilt
hamlet or a reed fen. `ridge`: snow shelves in dark rock with snow pines. `heath`: dry quarry upland, spoil banks and gorse with no timber; use it for open ground in Embervault, never `ridge`, which is snow. `house`: a
room indoors, plank floor and plaster walls.

**Carving.** The area starts as solid blocked ground. Each step cuts or fills, in order:

| Step | Meaning |
|---|---|
| `["room", cx, cy, rx, ry]` | an oval of floor with a rough edge |
| `["rect", x, y, w, h]` | a square-cornered block of floor |
| `["path", [[x,y],[x,y],...], radius]` | a corridor of floor along the line. Radius 1 is three tiles wide. |
| `["trail", [[x,y],...], 0]` | a worn footpath painted on floor that already exists. It cuts nothing. |
| `["boards", [[x,y],...], 0]` | a plank walk. Walkable over water or a pool. |
| `["water", cx, cy, rx, ry]` | a pool. Blocked. |
| `["meadow", cx, cy, rx, ry]` | a patch of grass or moss. Walkable. |
| `["rock", cx, cy, rx, ry]` | fills back in with blocked ground, for a pillar or the footprint of a building |
| `["block", x, y, w, h]` | a square-cornered block of blocked ground: pinches a bank to a neck |
| `["grass", x, y, w, h]` | tall grass on floor that is already there. Walkable. Wild companions feed in it. |
| `["ledge", [[x,y],[x,y]], "s"]` | a low bank, one tile thick. A traveler drops off it the way it faces (`s`, `e` or `w`) and cannot climb back. |
| `["fence", [[x,y],...]]` | a rail fence on floor. Blocked. |
| `["foot", x, y, w, h]` | blocks floor without changing its paint: the foot of a tree or a rock |

Leave two blocked tiles round the outside. Cut with `rect` so edges are where you mean them.
Put `trail` steps before `grass`, `ledge` and `fence`: a later cut clears what stood there.

**A road** is a corridor, not a field. It is built from reaches three to five tiles wide, joined
by necks two or three tiles wide, and it follows these rules:

- Each long reach has two lanes with blocked ground between them: one of tall grass, and one
  that a ledge closes on the way out. A traveler heading out goes through the grass. Coming
  home they drop off the ledge. Face the ledge toward home (`w` on a reach that runs east).
- At least two ledges and three beds of tall grass. Put each feeding ground inside a bed.
- Five to eight trainers. Stand the strongest in a neck with `watch` across it. About a third
  should be avoidable: stand them at the end of a footpath that runs beside a grass bed.
- A find in every dead end. A signpost (`signs`) at each end naming the road and what lies ahead.
- A refuge (bedroll, hut or porch) about halfway along, and one landmark nobody else has.

**Signs** are boards to read: `{ "id": "north-board", "at": [6, 4], "text": "ROAD 2 · THE BACKWATER. ..." }`.
They stand on their tile like a person does.

**Props** are painted pieces: `[art, x, y, width, height]`. `x, y` is the tile the piece
stands on (bottom centre) and the size is in tiles. Props never block walking. Put anything
solid (a building, a big rock, a cart) on blocked ground, or `rock` its footprint first.
Use only these, at about these sizes:

- Trees and plants: `cedar` 3.7×4.5, `broadleaf` 3.9×4.6, `maple` 3.6×4.4, `snow-pine` 2.7×3.8,
  `hatchery-willow` 4.2×4.8, `hatchery-alder` 3.6×4.4, `hatchery-sedge` 1.6×1.2,
  `hatchery-stones` 1.6×1.1, `echo-gorse` 1.6×1.3
- Buildings (footprint about 6 wide, 3 deep, blocked): `home` 6×6, `healer` 6×6,
  `workshop` 6×5.5, `mill` 6×6, `market` 5×4, `siv-house` 6×6
- Road kit: `kit:bush` 1.5×1.5, `kit:boulder` 1.4×1.4, `kit:daisies` 0.8×0.8, `kit:violets` 0.8×0.8,
  `kit:gate` 1.6×1.6, `kit:steps` 1.6×1.6, `kit:cave` 2.4×2.4, `kit:ladder-down` 1.3×1.3,
  `kit:ladder-up` 1.8×1.8, `kit:post` 1×1. Width and height are equal: the piece sits in a square.
- Fittings: `bell` 1.6×1.9, `lantern` 1×1.6, `lamp` 0.9×1.9, `waypost` 0.8×1.5, `hoist` 2×2.4,
  `cart` 2×1.5, `rack` 2×1.6, `vat` 1.6×1.4, `net` 2.2×1.7, `sail` 2.4×2.6, `capstan` 1.6×1.4,
  `mail` 1.6×1.2 (sacks), `windsocks` 1.6×2.4, `bowl-table` 2×1.5, `ferry-boat` 5×3,
  `echo-cut-blocks` 2.2×1.5, `echo-spoil` 2.4×1.4, `echo-haul-cart` 2.2×1.5
- Underground: `/underground/cavern-stalagmites-v1.webp` 2.4×2.4,
  `/underground/cavern-crystals-v1.webp` 2.2×2.2, `/underground/cavern-broken-pillar-v1.webp` 1.8×2.6,
  `/underground/cavern-lantern-v1.webp` 1.2×1.8, `/underground/cavern-crypt-rubble-v1.webp` 2.2×1.4,
  `/underground/cavern-arch-v1.webp` 3.4×3.2, `/underground/cavern-offering-v1.webp` 1.8×1.8,
  `/underground/cavern-prop-chest-v1.webp` 1.2×1.2, `/underground/cavern-prop-shard-vein-v1.webp` 1.4×1.4,
  `/underground/cavern-prop-shrine-v1.webp` 1.4×1.8, `/underground/war-wagon-v1.webp` 2.4×1.8,
  `/underground/war-bell-v1.webp` 1.6×2

Dress every area: eight to sixteen props that say what work is done there.

### Where things stand

A place reads as thrown together when its pieces have no reason to be where they are. Before
you place anything, say in one line what the place is for and how water, people and goods move
through it. Then:

- **The world is walked through.** A way on foot stands against a wall or the map edge, so a
  traveler who keeps walking passes through it without pressing anything. A road leaves by the
  edge it runs to. Boats and field-art ways wait to be asked. The validator checks this.
- **No pocket of floor nobody can reach.** Behind a pool or a row of crates, make the leftover
  tiles `foot`. The validator checks this.
- **Nothing stands in the walking ground.** Every prop stands on a wall tile or on a `foot`
  tile, against a wall, on a deck edge or in a corner. The test fails a prop on open floor.
- **A way out has a painted piece beside it**, within three tiles: a stair, a cave mouth, a
  moored boat, a gate. Never a bare tile at the edge of the floor. The test fails a way out
  with nothing near it. Stairs up are `/underground/cavern-prop-exit-v1.webp` on the wall tile
  north of the door tile; a way down is `/underground/cavern-prop-descend-v1.webp` on a `foot`
  tile south of it; a cellar or cave mouth outdoors is `kit:cave` on a `foot` tile north of it.
- **Buildings stand on something.** On land that is ground. Over water it is a deck: lay
  `boards` under the whole footprint, then `foot` it. The door tile is the walk tile directly
  under the painted doorway, which is rarely the middle of the art.
  On a shore, fen or marsh a building whose plot is not land needs one: `rect` the footprint,
  then `foot` it, so the house stands on sand or bank and not in the sea.
- **A landmark is its own painting.** The `frontier-marks` sheet holds the pieces a place is
  named for: `#0` lighthouse, `#1` kiln, `#2` long kiln, `#3` tip crane, `#4` open cage, `#5`
  tally board, `#6` lock gate, `#7` water wheel, `#8` kite stand, `#9` fold bell, `#10`
  stranded ferry, `#11` charcoal stack, `#12` shrine altar, `#13` reed stack, `#14` chain drum,
  `#15` cage hoist. Use the piece, not a pillar or a rack standing in for it. A sign may take
  one as its `art`.
- **A way out of an older town or road is built, not marked.** The game stands something at
  the link tile by itself: stone steps when the label says stair or steps or the far side is a
  shore, a cave mouth when the far side is a cave, mine or ruin, and otherwise a gap in a rail
  fence with a signboard. On the painted roads it also wears a footpath from the nearest lane
  to the opening, along ground the traveler can walk. So put the link tile on open ground
  within about a dozen tiles of a lane, clear of any building, and name in the label only what
  stands there. `markA` and `markB` are no longer read.
- **Lamps come in pairs**, one each side of a way through, or one at each end of a quay. A
  single lamp in open floor is litter.
- **Group by work.** What a house makes stands by its door (nets by the Net House, a capstan
  by the Boat Shed). A workshop's stock stands together by the way the cart comes in.
- **Water has a source.** A pool in a cellar sits under a sluice or against the wall it seeps
  from. A hamlet over water is built out from a bank, and the road arrives on that bank.
- **Unworked rock gets rock.** Crystals, stalagmites and veins belong in side galleries and
  dead ends, not on a workshop floor.
- **No worn paths indoors.** Leave `trail` out of caves, cellars and ruins.

A prop key may name one frame of a four-column sheet as `sheet#frame`, counted from 0 along the
rows: `road-landmarks#1` (hanging lamp), `road-landmarks#2` (eel trap), `town-errands#2` (wash basket), `town-errands#4`
(crate), `town-errands#5` (well), `town-errands#6` (bench).

### People, trainers and finds

Each stands **on** the tile in `at`, which must be floor. The traveler talks from a neighbouring
floor tile (south first, then west, east, north) or from `face` if you give one. Nobody may
share a tile, and nobody may stand in a corridor so that they block it: put them against a wall
or in a room.

```jsonc
"people": [ { "id": "cutter", "name": "Reed cutter", "at": [8, 5], "figure": "angler",
              "text": "What they say.", "after": "What they say once the district shrine is restored.",
              "refuge": true,          // optional: a place to rest and save the rest point
              "stock": ["supplies"] } ],  // optional: sells road supplies
"trainers": [ { "id": "odo", "name": "Odo", "at": [25, 6], "figure": "angler",
                "level": 1,            // 0 to 14: how far into the district this fight sits
                "size": 2,             // companions, 1 to 6. Most are 2 or 3.
                "elements": ["Water"], // optional theme, at most one per companion
                "watch": "w",          // optional: stops a traveler who walks into their line of sight
                "format": "2v2",       // optional; default 1v1
                "tier": "champion",    // optional; one capstone per district at most
                "needs": { "cleared": ["the-backwater-odo"] },   // optional gate
                "intro": "Said before the fight.", "win": "Said after you beat them.",
                "loss": "Said when you lose." } ],
"finds": [ { "id": "eel", "name": "Smoked eel on a string", "at": [38, 23], "gives": "meal",
             "text": "What the traveler sees." } ]
```

- Encounter ids are `<area id>-<trainer id>`. `needs.cleared` uses those.
- A `watch` trainer needs at least two open tiles in front of them.
- A find with `"gives": "meal"` or `"charm"` is a small reward, taken once. A find with no
  `gives` is an object a request asks for: give it `"needs": { "started": ["<request id>"] }` so
  it appears only while that request is active.
- Figures (all adults; there are no children or animals): `angler` (straw hat, fisher),
  `courier` (young woman, tan wrap), `merchant` (aproned trader), `medic`, `patrol` (guard),
  `pilgrim` (straw hat, beads), `wandering-sage` (wide hat, grey cloak), `sage` (old, bearded),
  `tracker` (hooded, rope coil), `rival-miner` (stocky, bearded), `elder-mori` (old man, red
  robe), `elder-sova` (white-haired elder, blue), `elder-vanta` (grey elder),
  `chronicle-scribe` (old woman with a satchel), `mapless-ojii` (cheerful old man),
  `lantern-warden-mei` (woman, russet), `pet-mentor-tomoe` (woman, pouches), `toma-reed`
  (young man), `underground-wayfarer` (young woman with a pack), `underground-medic`
  (grey-haired woman), `iron-pilgrim-daigo` (big man, fur collar), `coast-wild-beastkeeper`
  (woman, greens), `coast-wild-tracker` (hooded archer), `coast-nameless-scribe` (pale robe),
  `coast-sovereign-artificer` and `coast-sovereign-smith` (smiths in orange leather),
  `gambler` (man, red scarf), `kite-harrow` (red-haired woman), `mira-volt` (blue-haired
  woman), `storm-caller-ryn` (grey topknot), `captain-yura` (woman in grey armour),
  `blade-keeper-hana` (woman in dark armour), `bounty-hunter`, `hunter-shirakawa` (masked
  hunter), `duel-broker-kesshi`. Vary them. Do not use any other figure.

### Wild companions

```jsonc
"wild": { "standard": ["Mud Toad", "Brook Newt"], "rare": ["Mossback Toad"],
          "meadows": [[20, 22], [26, 20], [24, 9]] }   // exactly three walkable tiles, well apart
```

Names come from the companion catalog (run
`node --import tsx -e "import('./api/pet/_catalog.ts').then(m=>console.log(Object.values(m.PET_CATALOG).map(p=>p.rarity+' '+p.element+' '+p.name).join('\n')))"`).
Standard and rare only. Give each feeding ground a few tiles of open floor round it.

### Links

```jsonc
{ "a": ["floodbell-road", 18, 53], "b": ["the-backwater", 2, 7],
  "out": "Go through the field gate into the Backwater",   // the door's name at a
  "back": "Climb back up to the Slipway Road",         // the door's name at b
  "needs": { "done": ["some-request"] }, "lock": "What the traveler reads while it is shut.",
  "obstacle": { "element": "Wind", "name": "Weed-choked channel",
                "text": "What blocks the way.", "opened": "What happens when the art clears it." } }
```

Both tiles must be walkable and on the map; on a road or in a town the tile must be at least two
steps from any other site and six from a trainer's lane (the test says which). A link whose two
ends are in the **same** area is a crossing: the right place for an obstacle. An obstacle is
cleared for good by a party companion of that element (Fire Kindle, Water Undertow, Earth
Excavate, Wind Gust, Lightning Spark). Every area must be reachable.

### Requests

```jsonc
{ "id": "backwater-jar", "name": "The Frog Jar", "giver": ["the-backwater", "boy"],
  "offer": "What the giver says when asking.",
  "log": "One line for the journal.",
  "steps": [
    { "kind": "find", "at": ["the-backwater", "jar"], "hint": "Where to look.", "text": "What happens when you take it." },
    { "kind": "talk", "at": ["the-backwater", "boy"], "hint": "Who to see next.", "text": "What they say when you arrive." } ],
  "thanks": "What the giver says ever after.",
  "reward": { "meals": 1, "charms": 0, "xp": 0.25, "keepsake": "A name for a kept thing" } }
```

- Step kinds: `talk` (a person), `find` (a find with no `gives`), `win` (beat a trainer; `at` names
  the trainer), `art` (use a field art at a person or find; add `"element"`).
- The last step is always `talk`. One to six steps. One request per giver.
- Rewards: at most 3 meals, 2 charms, `xp` up to 1 (a share of a level for each party member).
  A request never pays ryo.
- Do not put `gone` on anyone a request points at.

## Voice

First Pact is quiet and concrete. People talk about work, weather, food and their animals.
Nobody explains the plot or the rules. Read `shared/first-pact-roads.json` for your district
and the scene script for the cast and tone before writing a word.

- Whole sentences that an actor could say aloud. No fragments, no stage directions in speech.
- Speech goes in curly quotes: `“Like this.”` Use `’` for apostrophes. No dashes as pauses and
  no double hyphens. Descriptions (finds, obstacles, blurbs) are plain prose with no quotes.
- One or two sentences a line. A trainer's three lines are one sentence each.
- Names are short and invented, in the family of Fen, Mara, Siv, Hal, Eda, Tovin, Odo, Wren.
  Never reuse a name inside the file, and never use a name from the scene script for a new person.
- They are "companions", never "pets" or "monsters". The item is a "Beast Seal". Money is ryo.
- No jokes about games, no modern slang, no references to any other game, show, book or brand.
- Each trainer needs a reason to be standing there: a job, a habit, a grudge about a plank.
- Each request is a small human errand with a turn in it. Avoid "fetch three of something".
