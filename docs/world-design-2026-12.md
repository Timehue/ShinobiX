# Mainland world design: what goes where, and why (2026-12-21)

This replaces the random landmark scatter (`landmarks_plan.py`, one random site per 15-tile patch).
Every built place below has a reason tied to something already in the game: a village, a shrine,
a quest, a road event, a hideout, a hunt, a resident. Nature (trees, rocks, grass, flowers) is the
only thing still scattered by rule. Painting stays paused until this is approved.

Sources: `shared/sector-geo.ts` (names, regions, biomes), `shared/sector-links.ts` (roads),
`shared/sector-buildings.ts`, `shared/shrines.ts`, `shared/story-field-work.ts`,
`shinobij.client/src/lib/world-posts.ts`, `shared/compact-*.ts`, `shinobij.client/src/data/missions.ts`.
Sites marked **(new)** are design additions; everything else already exists in game data.

## 1. Rules

1. **Every site has a reason.** It belongs to a village, guards a road or pass, marks a story beat, or
   serves travellers. No site is placed because a patch of land was empty.
2. **Sites are composed groups, not single props.** A shrine comes with its torii, stepped approach,
   lanterns and keeper's hut. A battlefield comes with its broken palisade, banners and graves.
3. **One hero landmark per region,** big enough to recognise from the edge of the screen, with
   smaller sites that support it. A player should be able to name where they are from the view alone.
4. **Roads have reasons.** Village to gate, gate to shrine, pass to fort. A footpath only leaves a
   road to reach a site in this table.
5. **Empty land is allowed.** Fields, forest and snowfield between sites are what make the sites
   matter. Target: one built site group per sector, plus its gate or road posts, never more than two.
6. **Scale is fixed by the 1-tile character.** Doors 1.4+ tiles tall, house footprints 3-5 tiles,
   shrines 4-6, hero landmarks 8-14. Trees stay at 2-2.5 tiles across.
7. **Ruins look ruined in the blockout:** walls and columns no taller than 1.5 tiles, no roof slab
   above head height, rubble on the floor. A roof-shaped block anywhere makes the painter add a roof.
8. **Biomes meet in blend bands 8-12 tiles wide,** decided per border below, never on a straight line.

## 2. The shape of the world

Four shinobi villages hold the corners: **Stormveil** (harbour, Lightning), **Ashen Leaf** (forest,
Fire), **Moonshadow** (night canals, Wind) and **Frostfang** (glacier, Water). **Cinderhold**, the
closed fortress village, sits on the volcano. The **neutral castle keep (46-51)** is the centre, with
the **Midlands (36-45)** as farm and crossroads country around it. South of the keep the **Hollow
Road (55-57, 64)** runs through shadow country to the Hollow Gate, the way down to the Sunken Court.
The **Sunscar festival lands (52-54, 63)** lie between the Hollow Road and Stormveil's marsh. Between
Frostfang and the volcano lie the **Frost Border (34-35)** and the **Lavafront (58, 60, 66)**, where
the Compact keeps its hideouts.

The story the land tells: the villages are old rivals at peace under the keep. Their border country
is full of the marks of older wars (watch posts, a black bridge, ruined record houses). The Compact
is hiding in the hard country between the snow and the fire.

## 3. Region by region

Each line: **sector: site group (purpose / game tie)**. Roads listed are the game's own road pairs.

### Stormveil, harbour village (1-8). Hero: the Clocktower on its hill (4)
- 1 Harbor Gates: walled gatehouse with banners, barracks stronghold, the ridge path where Mira's journey starts.
- 2 North Docks: wharves, cranes and stacked cargo (dock shipment, Dockhand Ume), the cable span to Greycliff (62).
- 3 Upper Terraces: stepped flower terraces and the Flower-Pickers' Shelter (Mira journey).
- 4 Clocktower Hill: **the clocktower** and the Tidecaller Shrine below it; Mira's signal cairn on the crest.
- 5 Reedmarsh Boardwalk: plank walks over reeds, the rain-split cairn; marsh blends south into 53's scrub.
- 6 Eastern Stilts: stilt houses over the shallows, angler racks.
- 7 Western Piers: the long pier and the ship to the second world; the Boat Sage's hut at its foot.
- 8 Canal Heart: the Ryujin fountain square, the courier stronghold, canal bridges.

### Ashen Leaf, forest village (9-16). Hero: the Heartwood, a giant shrine tree (15)
- 9 Gates: timber gatehouse under the canopy, Toma's journey start, forager sheds.
- 10 Cliffside Deepwood: the collapsed footbridge over a ravine (Toma).
- 11 Blossom Grove: blossom trees, Tamer Tomoe's pet yard, the charcoal yard (Toma).
- 12 Canopy Heights: walkways in the treetops above the east channel (Toma).
- 13 Headland Woods: the silted sluice on the river (Toma).
- 14 Gorgeview Plateau: courier stronghold on the gorge edge; smoke-blackened border post (road event "border-smoke") facing North Reach.
- 15 Heartwood Shrine: **the giant tree** with the shrine at its roots and Ren's tea table.
- 16 Fern Terraces: terraced ferns, courier stronghold; a collapsed beast warren in the bank (rift site).

### Moonshadow, night canal village (17-24, 25). Hero: the Moonwell grotto (23)
- 17 Gates: gatehouse on the canal, Nyx's journey start.
- 18 Jade River Bridge: the dyers' footbridge with dye vats and cloth racks, courier stronghold.
- 19 Western Eaves: the night ferry landing.
- 20 Amethyst Canopy: the Shuttered Boathouse under violet trees.
- 21 Moonstone Rise: the Old Toll Booth on the rise.
- 22 Moonlit Cove Cliffs: sea cliffs, fishers' huts; no built group (rest sector).
- 23 Moongrotto: **the Moonwell**, a pool in a rock bowl with the shrine on its rim.
- 24 Crystal Plaza: crystal-paved square, courier stronghold; a shattered mirror stone (rift site).
- 25 Fallswood: waterfall wood outside the village; boar wallows. Blends shadow into festival (52) and Hollow Road (57).

### Frostfang, glacier village (26-33). Hero: Frostveil Shrine on Shrinefall Shelf (31)
- 26 Gates: stone gatehouse in the snow, Sova's journey start.
- 27 Far Glacier Shelf: South Watch Post and courier stronghold.
- 28 Needle Spires: ice spires; the Lower-Road Kitchen (Sova).
- 29 Highpass Peaks: the blue-ice gully (Sova).
- 30 Glacier Terraces: the sunlit drift (Sova); bear dens in the ice.
- 31 Shrinefall Shelf: **Frostveil Shrine** on a ledge under a frozen fall, the tea hut, and the shrine of two flags (road event).
- 32 Knife-Edge Summit: a lone scout cairn on the ridge.
- 33 Cinderfrost Divide: snow meeting black rock, steam vents, the ember mine. **Blend band** to Lavafront.

### Frost Border (34-35). Hero: the Glacier Bridge (35)
- 34 Icefall Cliffs: fishing holes and the frozen falls; no built group.
- 35 Glacier Bridge: **a great ice-and-timber bridge** over a crevasse, and the defector's shelter (Frostfang Defector quest).

### Midlands, crossroads country (36-45). Hero: the Great Bridge over the gorge (38)
- 36 North Reach: the village school yard (road event "second-teacher") and a muster ground ("emergency-powers").
- 37 Crossway Hills: **(new)** a hilltop waystation where the roads to 36 and 58 meet. No tied content, so kept small.
- 38 Great Bridge Gorge: **the Great Bridge** and the Gorgewatch Post ruin; the ledger house (road event "unsworn-ledger").
- 39 Falls Overlook: the black bridge, burned in an old war (road event "black-bridge").
- 40 Goatstone Terraces: goat pens on stone terraces; the alliance drill field (road event "alliance-drill").
- 41 Milestone Vale: **(new)** a carved milestone and a roadside jizo row. Rest sector otherwise.
- 42 Teahouse Fields: the Fieldside Tea House and the Chronicle stop; the gamblers' shed (Gambler's Debt).
- 43 Windmill Fields: **(new)** windmills and a granary, fitting the name. The farm country of the keep.
- 44 Watchruin Ridge: the Shrine of the Ancients among ridge ruins, the old seal stones (road events "three-footprints" and "four-seals-one-gate").
- 45 Southern Crossroads: a nameless grave marker at the crossroads (road event "legacy-without-a-name").

### The castle keep, neutral centre (46-51). Hero: the keep itself
- 46 North Gate Plaza: the north gate and plaza (road event "last-road").
- 47 West Gardens: formal gardens, the cache shed (Enemy Cache).
- 48 Walled Garden: walled garden and pond. No tied content: garden only.
- 49 South Terraces: terraced gardens down to the south gate.
- 50 Grand Esplanade: the Record House and Repair Yard ruins, the scribe's and road clerk's desks; a cracked engine in the yard (rift site).
- 51 East Ring Road: the ring road and its anchor post (road event "fifth-anchor").

### Sunscar festival lands (52-54, 63). Hero: the festival grounds (52)
- 52 Festival Grounds: the Sunscar welcome gate, lantern and performers' houses, the tea counter.
- 53 Boardwalk Scrub: a sealed cache under a lean-to (road event "withheld-cache"). Blend band to the Stormveil marsh.
- 54 Cactus Flats: the festival entrance only (not walkable).
- 63 Tallgrass Bend: tall grass meadow, no built group (rest sector).

### Hollow Road, shadow country (55-57, 64). Hero: the Hollow Temple (57)
- 55 Waymarker Road: caravan waystones and a burned caravan (Hollow Caravan).
- 56 Lantern Approach: the Hollow Gate Shrine and a lane of stone lanterns leading to it; the rift site off the lane.
- 57 Hollow Temple: **the great temple ruin** with the bell that doesn't ring. The temple ruin belongs here and only here.
- 64 Lantern Vigil: the Compact's Hidden Sanctuary, a hermitage behind a screen of trees.

### Lavafront and the Compact (58-62, 66). Hero: the Iron Citadel on Emberspine Ridge (66)
- 58 Cinder Foothills: the Compact entry and its walled War Compound.
- 59 Northroad Saddle: the Compact toll checkpoint across the road; a rival's training stump (road event).
- 60 Ashbrook Hills: Obsidian Road Station and North Watch ruins, the Ashbound memorial.
- 61 Westfurrow Fields: ploughed fields with an abandoned iron cart (Compact clues).
- 62 Greycliff Landing: Relay House and Witness Enclosure ruins at the cable landing from 2.
- 66 Emberspine Ridge: **the Iron Citadel**, a black-iron fortress on the ridge.

### Cinderhold, the closed fortress village (67-74). Hero: the barred gate (67)
- 67 Gates: the barred gatehouse and its garrison.
- 68 Basalt Steps: garrison posts up the basalt stair.
- 69-74: volcano country outside the walls, seen but not entered: smoke vents, a magma cistern (70), barracks roofs over a wall (71), a drill yard (72), the caldera rim (73), a slag ford (74). Kept to one group each.

### Death's Gate (99)
- Map travel only, no roads. Not part of the walkable canvas.

## 4. Battlefields and ruins

The scatter put 24 battlefields and 60 ruins on the map. With this design, each old fight has a story place:
- **The black bridge (39)** and **Gorgewatch Post (38):** the old war across the gorge.
- **North Watch and Obsidian Road Station (60), Relay House (62), Record House (50):** the ruins the game already names.
- **Watchruin Ridge (44):** the Shrine of the Ancients among the oldest ruins.
- **(new) One battlefield per village border:**
  - 14/36, Ashen Leaf to the Midlands
  - 18/43, Moonshadow to the Midlands
  - 35/59, Frostfang to the Lavafront
  - 5/53, Stormveil to Sunscar

  Each has a broken palisade, banners in both colours and a grave mound, and sits on the road where the two sides meet. That gives four battlefields with reasons, instead of 24 without.

## 5. Biome blends (where regions meet)

| Border | Blend |
|---|---|
| Harbour marsh to festival scrub (5-53) | reeds thin into sand and dry grass |
| Forest to Midlands (14-36, 16-38/61) | forest edge breaks into hedgerows and copses |
| Shadow to Midlands (18-43) | violet trees give way to windbreaks of dark pine, then fields |
| Shadow to festival (25-52/57/63) | the waterfall wood opens into tall grass |
| Snow to volcano (33-60/66, 35-59) | snow patches over black rock, steam, ash-grey grass |
| Midlands to volcano (37-58) | dry grass reddening into scree |
| Keep to Midlands (all edges) | gardens to orchards to fields |

## 6. How this replaces the scatter

- `landmarks_plan.py` reads a site table built from section 3 (sector, site kind, anchor: sector centre, beside road X, or at a named post) instead of rolling a kind per patch.
- Site kinds reuse the existing blockout pieces where they fit (gatehouse, shrine, pagoda, ruins, tea house, stronghold, watchtower, graves, battleground). New pieces are needed for: clocktower, giant tree, Moonwell, great bridge, Glacier Bridge, windmill, docks and cranes, boardwalk, Iron Citadel, keep.
- Footpaths only lead to sites in the table. Nature fill stays rule-based.
- The 9 windows painted so far are discarded; their landmarks came from the scatter.

## 7. Open questions for the owner

1. The battlefields marked (new) on the four village borders: yes or no?
2. The sectors with no tied content (37, 41, 43, 48, 49, 63, 65, 69-74) get either a small fitting site or plain land. Plain land is the default above except 37, 41 and 43.
3. Hero landmarks: clocktower (Stormveil), giant tree (Ashen Leaf), Moonwell (Moonshadow), Frostveil Shrine (Frostfang), keep (centre), Hollow Temple (Hollow Road), Iron Citadel (Lavafront). Change any?
