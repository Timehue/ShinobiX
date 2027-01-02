# First Pact world plan

Status: every place in section 4 is built, including the recut of the six main roads. This file describes
the world as the data has it on 2026-12-26. The data is in `shared/first-pact-frontier/` (89 areas in seven
files), and each area has a painted plate in `shinobij.client/public/first-pact-plates/`. Where this file
and the data disagree, the data is right.

Not verified yet: nobody has seen the recut roads, the field-art scenes or the talk box running in a browser
or on a phone. No production build has been measured with them. Section 9 lists what is open.

## 1. The brief

First Pact should play like a classic handheld monster-catching adventure: you leave a small home,
walk numbered roads through tall grass, get stopped by trainers who see you coming, reach a town
with a healer, a shop and a shrine keeper, and find that the cave you could not enter an hour ago
opens with something you have since earned. It is drawn in our painted style and set in our
shinobi world. Every place, name, layout, person and line is our own.

What makes that kind of world feel designed rather than assembled:

1. **One connected map.** Every road goes somewhere. Districts join at more than one point, so the
   map folds back on itself and opens shortcuts.
2. **Roads are corridors, not fields.** A road is narrow and long, walled by trees, cliffs or water,
   and every screen of it holds a decision: cross the grass or skirt it, face the trainer or find
   the way round.
3. **Ways you notice first.** The five field arts open ways you have already walked past.
4. **Towns are small and full.** Every door opens. Everyone says one thing worth hearing.
5. **One rule set for looks.** The same tall grass, ledge, fence, signpost and door mean the same
   thing everywhere.

## 2. What the world is made of

| Part | State |
|---|---|
| Six shrine towns, their shrines, Tournament City | From the earlier work. The towns are painted whole. |
| Six main roads | Recut as corridors of 80 to 84 tiles by 28 to 30, and repainted. They were open fields of 160 by 96 tiles. The map is the same before and after the shrine opens. |
| Side places off the main roads (Ropewalk, Moth Orchard, Fry Pools, Tile Kiln, Salt Pans, Signal Notch and the places beyond them) | Kept. |
| Frontier areas | 83 beside the six main roads: 15 outdoor roads, 6 hamlets and towns, 31 rooms, 31 cave and dungeon floors. |

The six main roads are frontier areas too. Their row in the district file carries a `road` entry that says
which shrine road it is.

## 3. Rules every place follows

### Roads
- New roads are 22 to 28 tiles across and 52 to 84 long, or the same turned sideways. They are walled by a tree
  line, a cliff or water, never by empty dark.
- **Tall grass** lies on the line of travel. Wild companions live in it and can be seen moving in it. On every
  main road the short way crosses it and a longer way round stays out of it.
- **Ledges** are one-way drops that shorten the walk back. Each main road has at least two. None is on the way
  out, and none is a trap.
- **Trainers** stand at narrow points and look along a lane that reaches four tiles outdoors and two in a shrine.
  Each main road has four or five that cannot be avoided, the handler included, and three that can. All three can
  be missed on one walk. On Millrace and Chain Coast, Fen must also be beaten before the shrine opens.
  No lane covers a door, a bed or a place where a traveler arrives.
- **Finds** sit in dead ends and behind field-art ways, never on the main line.
- A **signpost** near each end names the road and where it leads.
- One **landmark** a road, which the people on it talk about.

`shared/first-pact-road-cut.test.ts` checks these rules on the six main roads.

### Towns
- The new hamlets and towns are 30 to 46 tiles across, each with a healer house, a supply seller, three to five
  other houses and a signpost.
- Every door opens onto a small room with one or two people in it.
- Shrine towns keep their shrine and keeper.

### Caves and dungeons
- One to four floors joined by ladders or stairs.
- Rock walls with painted faces, not a dark void. Lamps, cart rails, pools and props say what
  the place was for.
- Wild companions on every floor except the Seventh Shrine. The deepest room holds the reason to come: a great
  companion's resting place, a camp of the Severed Hand, or a request's end.

### Field arts
Any companion of the element knows its art and uses it wherever it fits (owner ruling: five arts, one per
element, and they just know it). There are 40 ways: 34 in the byways, caves and dungeons, and one on each
main road, which hides a find.

| Art | Opens | Ways | On a main road |
|---|---|---|---|
| Gust (Wind) | weed, cloud, fog, kite bridges, drifts | 9 | Switchback, the fogged gap |
| Kindle (Fire) | brambles, dark rooms, ice, a cold firing door | 9 | Lamp Walk, the bramble bank |
| Excavate (Earth) | rockfalls, sealed shafts, slides | 8 | Echo Cut, the fallen gallery |
| Undertow (Water) | currents and flooded passages | 8 | Slipway Road, the mill race; Chain Coast, the harbour race |
| Spark (Lightning) | lock gates, hoists, old machinery | 6 | Millrace, the stuck lock gate |

A way is painted shut and open. When a companion clears it, a short scene shows the companion walk up, call and
use its art while the painting changes. The scene can be skipped. With Reduce Motion on the painting changes at
once. An opened way stays open, and the party crosses it on foot.

No way asks for a seal or a request of its own. What makes one open later is where it stands and which
companions the party has by then.

### Travel
The courier runs between healer houses, starting from any healer house. It goes to Lowbank and to every town
whose road lies past a seal you hold. No separate seal opens it.

### Levels
Each district covers fifteen levels. The main-road handler stands at the bottom of the band, the second acolyte
six levels up and the keeper nine levels up: 10, 25, 40, 55, 70 and 85.

A wild companion's level belongs to the ground it feeds on, never to the party that finds it. The table is in
`shared/first-pact-wild-levels.ts`. Outdoor ground is two levels higher at night (one on Slipway Road), an elder
stands three above its ground and a legendary four. Once the championship is won, one old veteran of level 92 to
97 settles in the last clearing of each area in the six shrine districts.

### Look
- One painting per place, in one style, with people, animals and labels drawn live on top.
- People stay painted. No drawn shapes over painted art.

## 4. The map

Six districts in a ring round the central watershed, with Tournament City beyond the north-east.
The spine is the order of the story. The connectors close two loops, south and north.

```
            Charcoal Row        North Sill ---- Tournament City
                 |             /     |    \            |
   Wickbridge -- Lamp Walk    /   High Fold  Long Stair + Undercourt
       |    \   Root Stair --+
       |     Millrace -- Two Wells -- Echo Cut -- Chalkstep -- Underlode
       |        |          |                          |
    Lowbank ----+      Sluice End                Chain Coast
     /  |  \                                          |
 Stilt  |   Tideline ------ Wrack Flats --------- Salt Quay -- Outer Light
  Row  Home
```

Sizes are in tiles, width by height. Wild levels are the daytime range, without elders and great companions.

### Floodbell, the south-west harbour (levels 1 to 15)
| Place | Kind | Wild levels | What it is for |
|---|---|---|---|
| Road 1, Slipway Road | main road, 80 by 28 | 1 to 6 | The first walk. Teaches grass, a trainer's lane and a ledge. |
| Lowbank | shrine town | | First town, first shrine. The hub the south roads return to. |
| Road 2, The Backwater | road, 28 by 66 | 2 to 5 | Plank walks through reed marsh, off Slipway Road. Ends at Stilt Row. |
| Stilt Row | hamlet, four houses | | Eel smokers on stilts. A healer and a seller before the first cave. Fen's last match is here. |
| Bellfoot Sump | cave, 2 floors | 5 to 9 | Under the bell stair. The lower floor opens with Excavate. A great companion can rest there. |
| Drowned Stores | dungeon, 1 floor | 9 to 12 | Flooded harbour cellars. The first place the Severed Hand is found at work. Opens with a request at Stilt Row. |
| Road 3, Tideline | road, 66 by 24 | 7 to 10 | The coast beyond Stilt Row. Opens after a request there and the Bell seal. Undertow crosses the rip. Joins Wrack Flats after the Embervault seal. |

### Lanternwood, the north-west woods (levels 16 to 30)
| Place | Kind | Wild levels | What it is for |
|---|---|---|---|
| Road 4, Lamp Walk | main road, 30 by 80 | 16 to 21 | Spine road to Wickbridge. |
| Wickbridge | shrine town | | Second shrine. |
| Moth Orchard, Wick Hollow, Siv's yard | side places | | Kept as they were. |
| Road 5, Charcoal Track | road, 28 by 78 | 16 to 19 | Deep wood, off Lamp Walk. Ends at Charcoal Row. |
| Charcoal Row | hamlet, five houses | | Charcoal burners. Sells what the lamps need. |
| Lampblack Den | cave, 2 floors | 20 to 27 | A dark cave. Kindle lights its halls. Warden Corve. |
| Owl Cellars | cellars, 3 floors | 21 to 29 | Old lamp-oil cellars under Charcoal Row. A great companion can rest there. |
| Road 6, Root Stair | road in two parts, 26 by 58 and 26 by 54 | 18 to 25 | The climb from the wood to the snow ridge. Gust clears the way between the parts. Joins Fold Track after the Saltwake seal and closes the north loop. |

### Reedglass, the central watershed (levels 31 to 45)
| Place | Kind | Wild levels | What it is for |
|---|---|---|---|
| Road 7, Millrace | main road, 84 by 28 | 31 to 36 | Spine road to Two Wells. Fen's required bout. |
| Two Wells | shrine town | | Third shrine. |
| Fry Pools, Rag Mill, Sheet Loft | side places | | Kept. |
| Road 8, Lock Ladder | road, 78 by 26 | 31 to 34 | A canal that climbs by locks, from Two Wells. Spark works the gates. Ends at Sluice End. |
| Sluice End | hamlet, four houses | | Lock keepers. |
| Road 9, Reed Maze | road, 28 by 52 | 34 to 37 | Reeds taller than you, between Millrace and Sluice End. |
| Wheel Pit | dungeon, 3 floors | 36 to 43 | The machinery off the Lock Ladder. Warden Coll. |
| Glasswater Grotto | cave, 2 floors | 38 to 44 | Behind the summit fall. A great companion can rest there. |

### Embervault, the northern quarry (levels 46 to 60)
| Place | Kind | Wild levels | What it is for |
|---|---|---|---|
| Road 10, Echo Cut | main road, 80 by 28 | 46 to 51 | Spine road to Chalkstep. |
| Chalkstep | shrine town | | Fourth shrine. |
| Tile Kiln, West Shaft | side places | | Kept. |
| Road 11, Spoil Road | road, 28 by 72 | 46 to 49 | Slag heaps cut into terraces, from Chalkstep to Underlode. |
| Road 12, Kiln Line | road, 72 by 26 | 49 to 52 | The ash track to the dead kilns, off Echo Cut. |
| Underlode | town, six houses | | A miners' town inside the hill, lit by lamps. The only town underground. |
| Deep Levels | dungeon, 3 floors | 51 to 58 | Cart rails and flooded cuts. Warden Brecca. |
| Knocker's Gallery | cave, 2 floors | 54 to 59 | Off the Kiln Line. A great companion can rest there. |

### Saltwake, the south-east shore (levels 61 to 75)
| Place | Kind | Wild levels | What it is for |
|---|---|---|---|
| Road 13, Chain Coast | main road, 84 by 28 | 61 to 66 | Spine road to Salt Quay. Fen's required bout. |
| Salt Quay | shrine town | | Fifth shrine. |
| Salt Pans, the rescue skiff | side places | | Kept. |
| Road 14, Breakwater | road, 72 by 22 | 61 to 65 | The sea wall out to the light. |
| Outer Light | town, six houses | | A lighthouse town on a rock. |
| Road 15, Wrack Flats | road, 74 by 22 | 63 to 67 | Tidal flats and pools. Joins Tideline and closes the south loop. |
| Chainlocker | cave, 2 floors | 68 to 73 | The sea cave where the old chain is kept. Warden Corvane. |
| Under Light | cave, 2 floors | 70 to 74 | The storm cave below the lighthouse. Spark opens its door. A great companion can rest there. |

### Skyweir, the north-east snow ridge (levels 76 to 90)
| Place | Kind | Wild levels | What it is for |
|---|---|---|---|
| Road 16, Switchback | main road, 30 by 80 | 76 to 81 | Spine road to North Sill, five shelves up. |
| North Sill | shrine town | | Sixth shrine. |
| Signal Notch, Cart Yard | side places | | Kept. |
| Road 17, Cornice Walk | road, 24 by 72 | 76 to 80 | Cliff ledges in wind, off Switchback. Gust raises the kite bridges. |
| Road 18, Fold Track | road, 76 by 24 | 77 to 81 | The shepherds' way from North Sill. Joins Root Stair. |
| High Fold | town, six houses | | A shepherd town above the snow line. |
| Ice Stair | cave, 3 floors | 79 to 87 | A frozen fall you climb inside. Warden Sorrel. |
| Weir Vault | cave, 2 floors | 82 to 89 | Off the Cornice Walk. A great companion can rest there. |

### The end of the road (levels 91 to 99)
| Place | Kind | Wild levels | What it is for |
|---|---|---|---|
| Road 19, The Long Stair | road, 26 by 84 | 91 to 94 | The last road, after the Pass seal. Eight trainers with six companions each. |
| Tournament City | city | | The championship. Each win opens a harder one. |
| The Undercourt | dungeon, 4 floors | 93 to 98 | The seventh shrine, under the city, after the Pass seal. The end of the Severed Hand story. |
| Road 20, The Unfenced | road, 84 by 26 | 96 to 99 | Opens after the championship. The one road where a mythic companion can appear, rarely. |
| Cedar House | side place | 96 to 100 | One visitor a day in the clearing, after the championship. |

### Totals against the targets
| Target | Aim | Built |
|---|---|---|
| Major towns | 8 to 12 | 10 (six shrine towns, Tournament City, Underlode, Outer Light, High Fold), plus 3 hamlets |
| Explorable roads | 25 to 35 | 27 (6 main, 14 new, 7 side places) |
| Dungeons and caves | 12 to 18 | 15 (13 new with 31 floors, plus the West Shaft and Wick Hollow) |
| Shrine challenges | 6 to 8 | 7 |
| Trainers | 150+ | 224 in the frontier files, 27 of them on the main roads, plus the 40 handler, acolyte, keeper and Court fights and Fen's first bout |
| Side requests | 50+ | 61, plus the 6 town errands |
| Great companions' resting places | 8 to 12 | 8 (7 in the frontier, plus Cedar House), each one low chance |

## 5. Wild companions
Each new road and cave floor has a table of three to seven common kinds and two to four rare ones, chosen to fit
the country. The Unfenced has nine rare kinds, and the six main roads have a table for each of their three
clearings. An area shows five wild companions at a time. A rare one takes each place 4% of the time.

All 50 standard and 50 rare kinds feed somewhere in First Pact. The 30 legendary kinds wait at the six district
resting places, and 11 of the 16 mythic kinds at The Unfenced. The other five mythic kinds, and the fifteen
starter forms, do not appear in the wild here.

One draw a day covers every resting place, at the Cedar House odds: 1% for a legendary and 0.01% for a mythic.
Wild companions stay visible in the tall grass rather than appearing at random.

## 6. Story
The Severed Hand runs alongside the shrine story: a first sighting in the Drowned Stores, wardens in Lampblack
Den, the Wheel Pit, the Deep Levels, the Chainlocker and the Ice Stair, Warden Kesh on the Long Stair, and Oriel,
the founder, in the Undercourt. Fen's last match comes after the championship, at Stilt Row.

## 7. Art
All 89 frontier areas have a plate, the six main roads among them, and each uses one file for desktop and phone.
Fourteen older places, the towns included, still ship a smaller second file. Every way has art for its shut or opened state, and the
curtain and the name board are painted.

The plates folder holds 159 files and 21,013,671 bytes. The campaign art gate has not been run on a build that
contains them. How the art looks in the running game, seams and prop alignment included, has not been checked.

## 8. Build order as it happened
1. The road rules in the engine, then Floodbell, then the other five districts.
2. The Long Stair, the Undercourt and The Unfenced, with the end of the story.
3. The ten improvements: how a fight starts, the wild party fight, Fen's first bout and his bouts on the road,
   the keepers' own teams, Sanctuary companions on the road, wild levels by place, the talk box, field-art
   scenes, the recut of the six main roads, and tuning.
4. Still to do: the browser suites, the size gates on a real build, and a look at every place on a desktop and a
   phone.

## 9. Open points
Answered since the plan was written: the six main roads were recut, and wild companions stay visible in the
grass.

For the owner:
1. **Campaign art limit.** `scripts/check-build-size.mjs` holds the approved limit. Raising it is the owner's
   decision if a real build goes over.
2. **Field-art pictures.** The pilot ways and the rest are installed. The owner has not signed them off on the real
   map.
3. **Three free Worn Beast Seals.** Fen gives them once per account after his first bout.

Known small gaps:
- A tap anywhere on the packet at Chain Coast's landing asks for the crossing. The tap area was measured on the
  painting and has not been tried in the running game.
- On Echo Cut, the live field note is not drawn before the Embervault seal.
- The small map does not mark Home Bank's road door as shut while Fen is waiting for his first bout.
