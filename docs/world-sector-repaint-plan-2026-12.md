# Every sector, one world: repaint plan (2026-12-17)

This plan covers all 74 mainland sectors, 1–74 (54 Cactus Flats is not
walkable), plus the isolated Lavafront Gate arena (99). Every sector keeps its
biome and its points of interest. Each one gets more detail and something to
discover. Above all, the whole map should read as one country joined by one
road network. How and why we got here is in [world-cohesion-plan-2026-12.md](world-cohesion-plan-2026-12.md).

Sources:
- **Sector data** comes from live data:
  - `shared/sector-geo.ts`: names, regions and biomes.
  - `shared/sector-links.ts`: map positions and the 105 road pairs.
  - `shared/sector-floor-layout-data.json`: walk masks, exits, sites, villages and
    water.
- **"Keep" lists** are what I saw in the current 480 px previews
  (`public/sector-map/previews/p<id>.webp`). Small details may have been missed,
  so check each sector at full size before its block guide is made.

Road audit, done on the live data:
- All 105 roads have an exit on both sides.
- Every exit faces its neighbour on the world map.
- 34 roads cross a region border. Those are the places where one world can break,
  so each one gets its own transition below.

## How every sector is made

1. **Block guide.** Build it from the sector's real 12×12 walk mask in the
   35° oblique view from `docs/art/overworld-art-direction.md`. Ground tiles stay
   square, and blocked cells rise as height. Draw roads as smooth curves through
   their road cells, not as square steps. Round off the rock and tree masses.
2. **Paint it.** Use GPT Image 2.6 Sunburst with Unlimited on, in the owner's
   Chrome. The references:
   1. the block guide;
   2. the approved master (sector 36 Variant A), for **style only**;
   3. the sector's current painting, for content;
   4. the two starter run grids and the raccoon, for the figures' look.

   The prompt names every item on the sector's keep list. It also says "take only
   the style from image 2, no objects", because the trial copied 36's stone ring.
3. **Run the seam check** (`seam_check.py`, see "Seamless biome merges"), then
   **check the borders** against every neighbour that is already finished. Road
   centre lines must meet, and the ground colour must match for two to three
   cells across each border.
4. **Pick one of the two tries**, and record which one in a log
   (`.ci-evidence/world-repaint/<id>.txt`).
5. **Once all the sectors are done:**
   - redraw every walk mask to fit the new art (owner's call, 2026-12-17);
   - cut the art back into the existing pieces;
   - run one shared colour grade;
   - check the size limit and real desktop and phone views.

Nothing goes into the game until that last step.

## What makes it one world

- **One painter.** Every sector uses the same master reference: warm gold light
  from the upper left, shadows falling down and right, and the same brushwork.
  Each biome changes the materials, never the light.
- **One road, everywhere.** Every wild road is the same *pilgrim road*: packed
  ochre earth with two wheel ruts, a low stone kerb on the downhill side, and the
  same width throughout. Only the wear changes with the land:
  - moss in the Deepwood;
  - violet petals in Moonshadow;
  - packed snow and grit in Frostfang;
  - ash and cinders in the Lavafront;
  - salt crust near the harbour.

  Near villages and the Castle City it becomes grey river cobble. In the marsh and
  the harbour it becomes plank boardwalk. On slopes it turns into cut stone
  stairs. These three changes happen only at a gate, a bridge or a stair, never
  mid-field.
- **One wayside kit.** The same craft is recognisable everywhere:
  - **Waystones** at every region border: knee-high carved posts with the region's
    crest and no lettering.
  - **Stone lanterns** in facing pairs on ceremonial approaches.
  - **Torii** only at shrines.
  - **Low dry-stone walls** around farmland.
  - **Small roofed road shrines** about every second sector on long roads.
- **Sights you can see from next door.** A few landmarks are painted so that their
  tops or smoke show at the edge of the neighbouring sectors:
  - the Castle City walls (46–51);
  - the Clocktower (4);
  - the Windmill (43);
  - Cinderhold's smoke (67/73);
  - the Glacier Bridge ice (35);
  - the Hollow Temple steps (57);
  - Heartwood's rope cedar (15);
  - the stone serpent at Lantern Vigil (64).

  That is how a traveller knows where they are heading.
- **Gameplay sites stay clear.** Almost every sector has a rift. Most also have a
  stronghold, and a few have a shrine or a cairn. The game draws those at fixed
  spots, so their footprints stay open, flat ground. Village gate sectors keep a
  visible walled village (owner rule, 2026-12-07).

## Seamless biome merges

### How the game joins sectors today

The paintings don't touch each other. They sit in one continuous world, with
open ground between them, and the game blends them in three layers:

1. **Painting edge.** Each sector painting fades out over its outer 1–1.5 cells
   along a wavy line (`world-floor-blend.ts`). Under that fade, a 2.5-cell strip
   made from the painting's own bare ground spills outward.
2. **Shared ground.** The open ground between paintings is painted from one
   shared texture per region (`world-floor-warm.ts`):

   | Region | Texture |
   |---|---|
   | Stormveil | `coastal-slate` |
   | Deepwood and Hollow Road | `cedar-floor` |
   | Moonshadow | `violet-wood` |
   | Frostfang and Frost Border | `snow-shelf` |
   | Midlands | `upland-grass` |
   | Castle | `garden-verge` |
   | Festival | `field-verge` |
   | Lavafront and Cinderhold | `ash-slope` |

   Where two regions meet, soft overlapping patches about 4 cells wide blend
   the two textures.
3. **Roads and trims.** Roads between paintings come from `road-surfaces.webp`.
   Around them sit the verge, the conifer rim, the five village fringes and the
   named approach scenes (`hollow-temple-crossing`, `lantern-approach`,
   `waymarker-road`, `moongrotto` and others).

**What follows:** repainting only the 74 sector paintings would leave a seam all
the way round each one, where new art fades into old ground. The shared textures
are part of the world and get repainted first.

### Border strips: the land between sectors (added 2026-12-18)

Walking real borders in the game (`e2e-live/sector-seams.spec.ts`) showed a
fourth layer that the list above misses, and it is the one players see most.

- **What it is.** 62 sectors are built from pieces (`src/lib/<sector>.ts`, art
  in `public/sector-map/<sector>/`): a `ground` image over an 18-cell plate (the
  12-cell sector plus a 3-cell shoulder), props, shadows, and **borders**. Each
  border is one painting of the road and land between this sector and one road
  neighbour, cut into slices (`toward-NN`, `from-NN`). There are **102 borders,
  264 slices**, all at 48 px a cell.
- **Where it shows.** The game draws a border painting only near its road
  (`painted-borders.ts` `blendAt`): fully within 4 cells of the road, fading out
  by 6. Further out, the shared regional ground shows.
- **Why it matters.** The gap between two sectors is often 10–20 cells. With the
  sectors repainted and the old strips hidden, that gap is plain shared grass and
  a pale road, and two regions' grounds can meet in a hard line (seen on 33→60).
  With the old strips kept, the gap is old-style art between two new paintings.
  Either way the walk from one sector to the next breaks.

**The step: one road-corridor painting per border.**

1. **Guide** (`strip_kit.py <dir> <owner> <neighbour>`). The canvas covers the
   union of the border's slices. Both finished sector paintings are pasted where
   the game draws them, the road is drawn as a pale band from the game's own road
   points, and everything else is flat grey.
2. **Paint** (Sunburst, Unlimited). References: the style master, the guide, and
   the two regions' grounds. The prompt says: keep the two paintings, paint the
   grey as land and the band as the road, join both road ends with no break, and
   change gradually from one region to the other.
3. **Cut** (`strip_cut.py`). Resize the result to the guide, crop each slice at
   its rect plus its gutter, keep the original slice alpha, and write
   `final/strips/<folder>/<file>`.
4. **Check in game.** `seam_candidate.py` + `seam_candidate_pieces.py` stage
   the art under `.ci-evidence/seams/candidate/`. Then, from `shinobij.client`:
   `SEAM_STAGE=after SEAM_IDS=a-b SEAM_REVISION=<tag> SEAM_ZOOM=0.05
   npm run test:e2e:live -- sector-seams.spec.ts --project=chromium-desktop-live`.
   It walks the real road with the art swapped in by request routing; no game
   file changes.

**Order.** A border can only be painted once both of its sectors are finished.
Paint them region by region, behind the sector work.

**Workload.** That is 102 more Unlimited jobs, plus retries. At a few minutes a
pair that is about 3–5 hours of queue. On 2026-12-18 the queue was holding jobs
for 3–4 hours each, which would make it days.

**Not covered yet.** About 12 sectors are drawn another way (for example 21
Moonstone Rise, `moonstone-rise/shrine-ground.avif`) and have no `borders`
entry. They need their own check before the strips are called done.

**Status (2026-12-18).** Trial queued for 47↔39 (Midlands into the castle).

### Measured seams today

I measured this on 2026-12-17 with `.ci-evidence/world-repaint/seam_check.py`.
It compares average colour (delta-E) on the outer 1.5 cells of bare ground in
each painting. The thresholds:
- **Under 6** reads as one surface.
- **6–12** is a visible tint change.
- **Over 12** is a hard seam.

| Check | One surface | Visible | Hard |
|---|---|---|---|
| Painting edge vs the shared ground it fades into (73 sectors) | 5 | 27 | **41** |
| Painting edge vs each road neighbour's facing edge (105 roads) | 26 | 41 | **38** |

**Worst painting edges:**
- 18 Jade River Bridge: 38.8
- 19 Western Eaves: 31.9
- 46 North Gate Plaza: 31.8
- 20 Amethyst Canopy: 27.0

**Worst road seams:**
- 58–59 Cinder Foothills / Northroad Saddle: 38.5
- 33–60 Cinderfrost Divide / Ashbrook Hills: 34.1
- 35–59 Glacier Bridge / Northroad Saddle: 33.0
- 9–10 Ashen Leaf Gates / Cliffside Deepwood: 28.1. This pair is inside one
  region, so it isn't a biome change at all; the paintings simply disagree.

The full per-sector baseline is in `.ci-evidence/world-repaint/seams-baseline.json`.

### Rules for seamless merges

1. **Shared ground first.** Before any region is repainted, repaint everything
   from the shared-ground layer in the master style:
   - the 8 regional ground textures;
   - `road-surfaces`, `verge-v1` and `conifer-rim-v1`;
   - the 5 village fringes;
   - the named approach scenes.

   That is 34 images; the list is under "Order of work". The game cuts these textures into soft round
   patches, so they need no exact tiling. They do need even lighting, with no
   single light spot, or the patches will show a repeating pattern.
2. **Every edge is plain ground.** The outer 1.5 cells of every painting are
   bare ground in its region's texture: same colour, same brightness, same grass
   or stone size. Only three things may cross the edge:
   - a road, at its real exit cell;
   - a river or cliff, where the world continues it;
   - the village wall of a gate sector.

   Trees, buildings and rocks stop short of the edge. The block guide paints this
   band flat grey so the model leaves it empty. The prompt shows the region's
   repainted ground texture as a reference.
3. **Region-crossing sectors start the blend.** On each of the 34 crossings, the
   side of the painting that faces the other region is already about one third
   of the way to the neighbour's ground at the edge. Examples:
   - ash thinning on 58's east side;
   - thaw patches on 35's west side;
   - blossom petals fading on 25's south side.

   The game's 4-cell soft patches finish the job. Both regions' ground textures
   go in as references for these sectors.
4. **One brightness range.** All the grass, earth and stone grounds sit in one
   band of brightness, so the eye reads a change of material, not a change of
   lighting:
   - **Snow** is the exception, because it is bright by nature. Snow shadows go
     cool blue, and snow appears in broken patches across the thaw.
   - **The thaw sectors** are 34, 35, 59 and 33's south and west sides. They
     carry that change inside the painting, so it never happens across a
     4-cell blend.
   - **Ash** is dark grey, and it brightens toward green over the same distance.
5. **Roads keep one width and colour across the edge.** A road leaving a
   painting must meet `road-surfaces` at the same width, the same wheel ruts and
   the same colour. Only the wear changes between regions, as listed under "One
   road, everywhere".

### How it is checked

**Per sector, before it is accepted:**
- Run `seam_check.py` on the new painting and its repainted ground.
- **Pass:**
  - every side's edge is under 6 against its own region's ground;
  - same-region road neighbours are under 8;
  - on a crossing, the facing side sits between the two grounds (closer to
    its own, but moved toward the neighbour).
- Anything that fails gets the edge band repainted, not a CSS fix.

**Per region, before showing the owner:**
- Draw the real world in the game, not a mock-up, with the new art loaded
  locally.
- Take screenshots of every border at real desktop and phone sizes, using
  Playwright, because the browser pane doesn't animate the world.
- Each screenshot shows a painting edge, the open ground and the next
  painting, so a seam can't hide behind a crop.

**At the end:**
- Re-run the whole-map check.
- The target is that no painting-to-ground edge is a hard seam and at least 90%
  read as one surface. If a snow crossing still shows a seam after the thaw
  painting, the 4-cell blend can be widened for snow borders only. That is a
  small renderer change, and it would be raised for approval first.

## The great roads

These eight routes are the backbone of the map. Every sector on one is painted so
the road visibly *continues* through it. All eight are built from real road pairs.

| Road | Route (sector ids) | Feel |
|---|---|---|
| **Harbor Road** | 1 → 8 → 3 → 4 → 40 → 39 → 47 (Castle west) | Cobble out of the harbour, then earth uphill past the Clocktower, then terraces down to the castle gardens. |
| **Deepwood Road** | 9 → 15 → 14 → 36 → 37 → 58 → 67 (Cinderhold) | Pilgrim road out of the forest, across the open Midlands, darkening into ash, ending at the volcano village. This is the main west–east journey. |
| **Moon Road** | 17 → 23 → 18 → 43 → 49 (Castle south) | Violet forest, the Jade River bridge, then farmland and the windmill into the castle terraces. |
| **Frost Road** | 26 → 35 → 34 → 44 → 51 (Castle east) | Glacier village, the ice bridge, the frozen falls, the watch ruin, the east ring road. |
| **Marsh Road** | 5 → 53 → 45 → 42 → 50 (Castle esplanade) | Boardwalk, then sandy scrub, then tea fields, ending at the grand esplanade. |
| **Hollow Road** | 50 → 55 → 57 → 56 → 52 | From the castle into the darkening lantern road, then the temple and the festival fields. |
| **Ember Road** | 58 → 60 → 66 → 74 / 72, plus 33 | The back road of the volcano: hills, then a spine of black rock, then Cinderhold's working yards. |
| **Furrow Road** | 16 → 61 → 62 → 2, plus 61 → 40 | The quiet farm road between the Deepwood and the harbour docks. |

The Castle City (46–51) is the hub where five great roads arrive. Its gates
should face them.

## Region looks

Each region gets its own palette and materials. The light, the brushwork and the
darkness range stay the same everywhere.

| Region (sectors) | Biome | Ground and materials | Atmosphere | Signature detail |
|---|---|---|---|---|
| **Stormveil Harbor** (1–8) | central | Grey harbour stone, tarred stilts, plank piers, salt-white edges, reed beds | Light sea mist low on the water, gulls' shadows | Moored boats, nets drying, the bell tower |
| **Ashen Leaf Deepwood** (9–16) | forest | Deep moss, cedar roots, fern, mossy stone steps | Dappled light shafts through the crowns, the darkest masses in the world | Giant cedars, rope-bound sacred trees, red maples near the village |
| **Moonshadow Wilds** (17–25) | shadow | Violet and pink blossom trees, mossy stone, crystal outcrops, teal pools | Cooler shadows (same sun), drifting petals, faint glow in the crystal | Amethyst crystals, carved serpent pools, blossom canopies |
| **Frostfang Reach** (26–33, 65) | snow | Wind-packed snow, blue ice, grey granite spires, frozen falls | Blowing powder off the ridges, crisp blue shadows | Ice spires, timber halls with snow-loaded roofs |
| **Frost Border** (34–35) | snow | Half-melted snow over green, ice river, wet rock | Mist where the ice meets warmer air | The frozen waterfall and the ice-river bridge |
| **The Midlands** (36–45, 59–62) | central | Olive grass, ochre earth, dry-stone walls, farm plots, lone pines | Long warm light, wind lines through the grass | Windmill, teahouse, wells, milestones, the gorge bridge |
| **The Castle City** (46–51) | central | Pale dressed stone, trimmed gardens, cobble, plaster walls, tiled roofs | The most ordered, best-lit place in the world | Gate lions, stepped terraces, banners, the esplanade statue |
| **Festival Grounds** (52–53, 63) | central | Trampled grass, sandy scrub, timber stalls, bunting posts | Dusk-warm haze, lantern glow on posts | Festival stalls, the dance floor, scrub pines |
| **The Hollow Road** (55–57, 64) | shadow | Grey-green grass, worn pale flagstones, weathered stone | It gets dimmer as you near the temple, with mist pooling in the low ground | Stone lanterns, guardian statues, the fallen stone serpent |
| **The Lavafront** (58, 66) | volcano | Ash-grey rock, dark cinder earth, ember-red shrubs, dry olive grass | Drifting ash, warm glow in the cracks | The carved stone face, standing stones, the black rock spine |
| **Cinderhold** (67–74) | volcano | Black basalt columns, slag, lava channels, soot-dark timber | Smoke plumes, orange underglow from the vents | Forge halls, the magma cistern, the slagwater bridge |

## Region borders (all 34)

At every crossing, the two to three cells on each side blend the two regions'
materials. Each one gets a **waystone** and one *reason* the land changes there,
such as a ridge, a river, a wall or a gate. Here is the reason each crossing uses.

| Crossing | Transition |
|---|---|
| 4 Clocktower Hill ↔ 40 Goatstone Terraces | Harbour cobble ends at a stone stair. Terrace walls start. |
| 5 Reedmarsh Boardwalk ↔ 53 Boardwalk Scrub | The boardwalk's last planks sink into sand, and the reeds thin into scrub. |
| 14 Gorgeview Plateau ↔ 36 North Reach | The forest edge breaks into lone pines on open grass. |
| 16 Fern Terraces ↔ 38 Great Bridge Gorge | Fern terraces step down to the gorge rim. |
| 16 Fern Terraces ↔ 61 Westfurrow Fields | The last trees give way to the first furrows, with a farm wall. |
| 18 Jade River Bridge ↔ 43 Windmill Fields | Blossom thins into field-edge hedges. The windmill sails show at the border. |
| 25 Fallswood ↔ 52 Festival Grounds | Violet woods open onto lantern posts and trampled grass. |
| 25 Fallswood ↔ 57 Hollow Temple | Blossom dims to grey-green. The first stone lanterns appear. |
| 25 Fallswood ↔ 63 Tallgrass Bend | Falls-mist woods give way to tall gold grass. |
| 23 Moongrotto ↔ 64 Lantern Vigil | Moss stone turns into weathered flagstone and lanterns. |
| 26 Frostfang Gates ↔ 35 Glacier Bridge | Packed snow road leads onto the ice-river bank. |
| 33 Cinderfrost Divide ↔ 35 Glacier Bridge | Ash-streaked snow becomes clean snow, with steam vents ending at the river. |
| 33 Cinderfrost Divide ↔ 60 Ashbrook Hills | A snow line on the slope, with grass coming through the melt. |
| 33 Cinderfrost Divide ↔ 66 Emberspine Ridge | Snow over black rock gives way to bare, warm basalt. |
| 34 Icefall Cliffs ↔ 44 Watchruin Ridge | Melting snow patches over green, and wet rock. |
| 35 Glacier Bridge ↔ 59 Northroad Saddle | The thaw edge: snow banks retreat into meadow. |
| 37 Crossway Hills ↔ 58 Cinder Foothills | Green grass greys under ash fall, and the first ember shrubs appear. |
| 58 Cinder Foothills ↔ 59 Northroad Saddle | Ash thins back to grass over a low saddle. |
| 58 Cinder Foothills ↔ 60 Ashbrook Hills | Cinder earth gives way to grass along the brook. |
| 60 Ashbrook Hills ↔ 66 Emberspine Ridge | Hills harden into black rock ridges. |
| 58 Cinder Foothills ↔ 67 Cinderhold Gates | Pilgrim earth becomes basalt cobble at Cinderhold's outer wall. |
| 66 Emberspine Ridge ↔ 72 Obsidian Drill Yard | A rock cut opens into the yard. |
| 66 Emberspine Ridge ↔ 74 Slagwater Crossing | The ridge descends to the slag channel. |
| 39 Falls Overlook ↔ 47 West Gardens | Wild grass becomes a clipped hedge at the castle's west gate. |
| 42 Teahouse Fields ↔ 50 Grand Esplanade | Tea rows end at the esplanade's cobble apron. |
| 43 Windmill Fields ↔ 49 South Terraces | Farm road climbs onto stone terrace steps. |
| 43 Windmill Fields ↔ 51 East Ring Road | Field wall meets the ring road's kerb. |
| 44 Watchruin Ridge ↔ 51 East Ring Road | The ruined watch wall lines up with the castle's outer wall. |
| 43 Windmill Fields ↔ 55 Waymarker Road | Farmland greys into hollow grass. The first waymarkers appear. |
| 50 Grand Esplanade ↔ 55 Waymarker Road | Castle cobble ends at a pair of lanterns. |
| 45 Southern Crossroads ↔ 53 Boardwalk Scrub | Green fields dry into sandy scrub. |
| 52 Festival Grounds ↔ 56 Lantern Approach | Festival posts give way to stone lanterns. |
| 52 Festival Grounds ↔ 57 Hollow Temple | Trampled grass leads onto pale temple flagstones. |
| 2 North Docks ↔ 62 Greycliff Landing | Harbour stone climbs onto a grassy cliff path. |

## Every sector

Each row lists what to **keep**, what to **add** to make the sector more detailed
and intriguing, and its road **links**. Adds stay within the biome, add no new
gameplay, and include no lettering or signboards.

### Stormveil Harbor (1–8)
| # | Name | Keep | Add | Links |
|---|---|---|---|---|
| 1 | Harbor Gates | Walled Stormveil Village, the bell tower, curving cobble roads | Sea wall with moored skiffs, lantern-lit village gate, gull-white rooftops | 7, 8 |
| 2 | North Docks | Dock house, harbour basin, two boats | Cargo cranes, stacked crates and nets, tide-stained pilings; cliff path to 62 | 3, 8, 62 |
| 3 | Upper Terraces | Shop house, watch tower, pavilion, stone stairs, waterfall pool | Terrace gardens on the steps, washing lines, the Clocktower roof visible east | 2, 4, 8 |
| 4 | Clocktower Hill | The Clocktower, bell shrine, pond, lanterns (shrine and cairn sites) | Taller tower that shows from 3, 8 and 40; hilltop wind-bent pines | 3, 40 |
| 5 | Reedmarsh Boardwalk | Stilt hut, winding boardwalk, reed beds, stream | Heron, fish traps, half-sunk punt, cairn on a dry hummock | 6, 53 |
| 6 | Eastern Stilts | Twin stilt houses on a plank platform, pond | Rope bridges between stilts, drying racks, lantern on a pole | 5, 8 |
| 7 | Western Piers | Pier house, harbour steps, boat, crane | Fishing fleet tied up, net sheds, harbour beacon | 1, 8 |
| 8 | Canal Heart | The canal, canal bridge, two houses, dragon fountain | Canal boats, stepped quays, market awnings; the hub of five harbour roads | 1, 2, 3, 6, 7 |

### Ashen Leaf Deepwood (9–16)
| # | Name | Keep | Add | Links |
|---|---|---|---|---|
| 9 | Ashen Leaf Gates | Walled Ashen Leaf Village, red maples, lanterns | Maple-lined approach, mossy village wall, leaf-strewn road | 10, 15 |
| 10 | Cliffside Deepwood | Forest hut, cliff edge, cedars | Sea-cliff drop on the west edge with spray, root-stairs | 9, 11 |
| 11 | Blossom Grove | Red shrine hut, blossom trees, stag statue | Petal-strewn clearing, moss lanterns, a hollow blossom tree | 10, 12, 15 |
| 12 | Canopy Heights | Treehouse with rope bridge and ladder, giant cedars | Second platform, hanging lanterns in the canopy, rope walkways | 11, 13 |
| 13 | Headland Woods | Hunter's hut, small road shrine | Headland lookout over the sea, fallen giant log, cliff ferns | 12, 14 |
| 14 | Gorgeview Plateau | Stone hut, crossroads, boulders, gorge edge | View down into the gorge, a wind-bent lone pine at the forest edge toward 36 | 13, 15, 16, 36 |
| 15 | Heartwood Shrine | Rope cedar, torii, shrine, watchhouse, stone walk | Nothing new: it is already the scale reference, so only bring its light and darkness to the master's | 9, 11, 14 |
| 16 | Fern Terraces | Ruined well-house, small waterfall, stone hut | Fern-covered terraces stepping down, a mossy stair toward the gorge | 14, 38, 61 |

### Moonshadow Wilds (17–25)
| # | Name | Keep | Add | Links |
|---|---|---|---|---|
| 17 | Moonshadow Gates | Moonshadow Village, blossom slopes, lantern pair, plaza | Violet canopy over the village wall, moon-pale flagstones | 23, 24, 25 |
| 18 | Jade River Bridge | Jade river, stone bridge, shrine house | River rapids, stepping stones, water lanterns | 19, 23, 43 |
| 19 | Western Eaves | House, great violet tree, pond, lantern | Petal carpet, a swing on the great tree, koi in the pond | 18, 20 |
| 20 | Amethyst Canopy | Ancient tree with face carving, house, pond | Crystal shards among the roots, glowing moss | 19, 21 |
| 21 | Moonstone Rise | Red torii, stone stairs, shrine house, pool | A moonstone altar at the top, mist on the stairs | 20, 22, 24 |
| 22 | Moonlit Cove Cliffs | Cove pool, rope fence, cliff house | Sea cove below the cliff, a cliff-edge rope walk | 21, 24 |
| 23 | Moongrotto | Serpent grotto pool, two shrine houses, crossroads (shrine site) | Glow from the grotto, carved serpent coils on the rocks | 17, 18, 25, 64 |
| 24 | Crystal Plaza | Giant amethyst crystal, pool, house, lantern | A crystal-flagged plaza, small crystal clusters along the road | 17, 21, 22 |
| 25 | Fallswood | Waterfall, crossroads | A real gorge for the falls, a spray rainbow, a rope bridge; 5 roads meet here | 17, 23, 52, 57, 63 |

### Frostfang Reach (26–33, 65)
| # | Name | Keep | Add | Links |
|---|---|---|---|---|
| 26 | Frostfang Gates | Walled Frostfang Village, curving road | Snow-loaded gate, smoke from chimneys, sled tracks | 31, 33, 35 |
| 27 | Far Glacier Shelf | Shrine hall, woodshed, ice crystals, crossroads | Glacier edge with blue crevasses, ice-trapped boulder | 31, 32, 65 |
| 28 | Needle Spires | Spires, cave hut, ice veins | Taller spires with snow cornices, a hidden ice cave mouth | 29, 30 |
| 29 | Highpass Peaks | Watch platform, pass road | Prayer-flag line on the watch post, avalanche debris | 28, 30, 32 |
| 30 | Glacier Terraces | Stone hut, frozen fall, pine | Stepped ice terraces, icicle curtains | 28, 29, 32 |
| 31 | Shrinefall Shelf | Two lodges, snow pines, small shrine (shrine site) | A frozen shrine fall behind the shrine, lantern path | 26, 27, 65 |
| 32 | Knife-Edge Summit | Stone tower, rock arch | A true knife-edge ridge on both sides of the road, wind-blown snow | 27, 29, 30 |
| 33 | Cinderfrost Divide | Lodge, steam vent, dark ridge | Snow streaked with ash, hot spring pool, half-melted ridge | 26, 35, 60, 66 |
| 65 | Eastwind Cirque | Curving road, frost-gold shrubs, cirque cliff | A frozen tarn in the cirque bowl, wind-carved ice, an old cairn (needs a feature) | 27, 31 |

### Frost Border (34–35)
| # | Name | Keep | Add | Links |
|---|---|---|---|---|
| 34 | Icefall Cliffs | Frozen waterfall, teal pool, ruined wall, pines | Melting icicles dripping into the pool, green moss on wet rock | 35, 44 |
| 35 | Glacier Bridge | Ice river, stone bridge, cairns | Ice floes in the river, a bridge shrine; visible from 26, 33, 59 | 26, 33, 34, 59 |

### The Midlands (36–45, 59–62)
| # | Name | Keep | Add | Links |
|---|---|---|---|---|
| 36 | North Reach | Stone ring, crossroads, lone tree, rocks | Nothing new: this is the approved master (Variant A); only its outer 1.5 cells are repainted to plain upland grass for the seam rule | 14, 37, 38 |
| 37 | Crossway Hills | Rolling hills, small cairn, bent trees | Hilltop standing stone visible from 36 and 58, sheep track | 36, 58 |
| 38 | Great Bridge Gorge | Gorge river, great stone bridge, watch tower | A deeper gorge with a waterfall upstream, bridge lanterns | 16, 36, 39 |
| 39 | Falls Overlook | Overlook platform, waterfall, autumn shrubs | A railing lookout facing the falls, castle walls glimpsed east | 38, 40, 47 |
| 40 | Goatstone Terraces | Shrine hut, goat stone, rocky terraces | Grazing goats, terrace walls, the Clocktower visible south | 4, 39, 41, 61 |
| 41 | Milestone Vale | Well, milestone, haystack, hedges | A small farm wall loop, crows on the haystack | 40, 42 |
| 42 | Teahouse Fields | Teahouse, tea rows, well | Pickers' baskets, a drying rack, a lantern at the teahouse | 41, 45, 50 |
| 43 | Windmill Fields | Windmill, cottage, grain sacks, fields | Windmill visible from 18, 49, 51, 55; a farm cart on the road | 18, 49, 51, 55 |
| 44 | Watchruin Ridge | Ruined gate, watch ruin, broken walls (shrine site) | A ruined watch tower stump, banners in tatters | 34, 51 |
| 45 | Southern Crossroads | Inn house, well, orchard, fields | A crossroads shrine, an orchard with fruit | 42, 53 |
| 59 | Northroad Saddle | Road shelter, standing stone | A saddle between two low hills, frost-touched grass to the east | 35, 58 |
| 60 | Ashbrook Hills | Two ruined houses, stone footbridge, brook | Ash-greyed grass on the east, a burned orchard | 33, 58, 66 |
| 61 | Westfurrow Fields | Farm house, patchwork furrows, scarecrow | Field walls, a threshing floor, geese | 16, 40, 62 |
| 62 | Greycliff Landing | Ruined hut, shrine block, grey cliff edge | A cliff stair down toward the docks, sea view | 2, 61 |

### The Castle City (46–51)
| # | Name | Keep | Add | Links |
|---|---|---|---|---|
| 46 | North Gate Plaza | Gate, guardian lions, plaza | The castle keep's roof visible over the walls, guards' banners | 47, 48, 51 |
| 47 | West Gardens | Pavilion, hedges, reflecting pool, garden wall | Koi pool, a raked gravel bed; the gate the Harbor Road arrives at | 39, 46, 48 |
| 48 | Walled Garden | Rock garden, winding path, stone lanterns, tea hut | A moss garden, a stone basin, maples | 46, 47, 49, 50 |
| 49 | South Terraces | Terraced steps, small house, balustrades | Terrace planters, a fountain; the Moon Road gate | 43, 48, 50, 51 |
| 50 | Grand Esplanade | Statue, banners, two shrines | A wider esplanade, flag poles; the Marsh and Hollow Roads meet here | 42, 48, 49, 55 |
| 51 | East Ring Road | Stable, ring road, wall stairs | The outer wall with a walkway, the Frost Road gate | 43, 44, 46, 49 |

### Festival Grounds (52–54, 63)
| # | Name | Keep | Add | Links |
|---|---|---|---|---|
| 52 | Festival Grounds | Stalls, dance floor, lantern posts, festival gate | Bunting between posts, a drum tower; dusk warmth | 25, 56, 57, 63 |
| 53 | Boardwalk Scrub | Stone stair, scrub pines, sand | Half-buried boardwalk planks toward the marsh | 5, 45 |
| 54 | Cactus Flats | Not walkable (map pin only) | Match the palette only | — |
| 63 | Tallgrass Bend | Road bend, small cairn, tall grass | A lone camphor tree with festival ribbons, a hidden grass hollow (needs a feature) | 25, 52 |

### The Hollow Road (55–57, 64)
| # | Name | Keep | Add | Links |
|---|---|---|---|---|
| 55 | Waymarker Road | Waymarker stones, lean-to, pines | A line of carved waymarkers that gets older eastward | 43, 50, 57 |
| 56 | Lantern Approach | Shrine, lantern rows, hut (shrine site) | A long lantern colonnade, moss on the lanterns | 52, 57, 64 |
| 57 | Hollow Temple | Temple steps, guardian statues, lanterns, forked road | Temple roof visible from 25, 52, 55; mist in the hollow | 25, 52, 55, 56 |
| 64 | Lantern Vigil | Fallen stone serpent, shrine hut, lanterns | Lichen over the serpent, offerings at its head | 23, 56 |

### The Lavafront (58, 66)
| # | Name | Keep | Add | Links |
|---|---|---|---|---|
| 58 | Cinder Foothills | Carved stone face, standing stones, rock ridges, forked path | Taller cliff ridges with deep cracks and light shafts, ash drifting in the light, ember glow in the cracks; the rock stays grey volcanic stone, not warm brown | 37, 59, 60, 67 |
| 66 | Emberspine Ridge | Black rock spine, lava crack, crossroads | A spine of basalt fins, ember glow in the cracks | 33, 60, 72, 74 |

### Cinderhold (67–74)
| # | Name | Keep | Add | Links |
|---|---|---|---|---|
| 67 | Cinderhold Gates | Walled Cinderhold Village, chimneys, ember shrubs | A basalt gate arch, smoke visible from 58 and 68 | 58, 68, 73 |
| 68 | Basalt Steps | Basalt columns, stair, shrine house, lava fall | Taller columns, glowing lava fall | 67, 69, 73 |
| 69 | Smokevent Terraces | Forge hall, smoke vents | Vents with steam plumes, terrace walls | 68, 73 |
| 70 | Magma Cistern | Hall, magma cistern | Glowing cistern with chains and a crane | 71, 73 |
| 71 | Ashfall Barracks | Barracks hall, ruined foundation, lava crack | Training posts, weapon racks | 70, 72, 74 |
| 72 | Obsidian Drill Yard | Drill hall, targets, yard | Obsidian shards stacked, a drill bell | 66, 71 |
| 73 | Caldera Rim | Caldera edge, forge, grate, smoke | Caldera glow over the rim, the tallest smoke | 67, 68, 69, 70 |
| 74 | Slagwater Crossing | Slag channel, bridge, hall | A cooling slag river with steam where it meets water | 66, 71 |

### Isolated
| # | Name | Keep | Add | Links |
|---|---|---|---|---|
| 99 | The Lavafront Gate | Arena (map travel only) | Match the Cinderhold palette | — |

## Order of work

Each region starts beside one that is already finished, so its borders are always
painted against real neighbours:

0. **Shared art, 34 images:**
   - the 8 regional ground textures;
   - 4 road-surface tiles;
   - the verge and conifer-rim sheets;
   - the overpass and the waystone;
   - the 5 village fringes;
   - the 13 road approach scenes.

   Each region's sectors then fade into ground that already matches them. See
   "Seamless biome merges".
1. **Midlands heart:** 36 (done), 37, 38, 39, 40, 41, 42, 43, 44, 45.
2. **Castle City:** 46–51. It sets the cobble and the gates.
3. **Lavafront and Cinderhold:** 58 (redo with the fixes), 59, 60, 66, 67–74.
4. **Deepwood:** 14, 16, 15, 13, 12, 11, 10, 9, then 61, 62.
5. **Harbor:** 4, 3, 8, 2, 1, 7, 6, 5.
6. **Frost:** 34, 35, 33, 26, 31, 27, 65, 29, 28, 30, 32.
7. **Moonshadow:** 18, 23, 17, 24, 21, 22, 20, 19, 25.
8. **Hollow and Festival:** 55, 57, 56, 64, 52, 63, 53.
9. **Last:** 54, 99.
10. **Border strips:** one road-corridor painting for each of the 102 borders,
    region by region, as soon as both of its sectors are finished. See "Border
    strips: the land between sectors".
11. **Depth cut-outs:** cut every upright object out of each finished painting
    so characters pass behind and under it. See "Depth: walking behind and
    under things".
12. **Shared steps:** redraw the walk masks, cut the art back into pieces, grade,
    and run the gates.

### Depth: walking behind and under things (added 2026-12-18)

A repaint is one flat picture, so a tree, house or gate painted into it would sit
under every character. The game already layers characters correctly against
**scenery pieces**: each piece has a foot line, and a character whose feet are
above (north of) that line is drawn behind it. So every upright object in a
repaint is cut out into its own piece.

- **How the cut is made:** Segment Anything (Meta's open model, run locally on
  the RTX 3080, nothing uploaded) is prompted at every blocked cell of the new
  walk mask. Cells that hit the same object merge into one object.
- **Foot lines follow the painting, not the mask:** the helpers often blocked a
  tree by its canopy, not its trunk. So each object is cut into narrow column
  strips, and a strip's foot line is the lowest painted point of the object
  within about a cell either side. A canopy therefore takes its trunk's base,
  and a long or diagonal wall still steps along its own base.
- **What is never cut:** a mask that covers the ground of a road level with or
  below the object, a mask that covers the ground of two walkable cells below
  the object, and specks of edge haze. A roof may still rise over the road
  behind it.
- **Gates and arbours:** a one- or two-cell walkable gap between two blocked
  cells, with a roof over it that leaves the ground of the opening clear, is a
  gateway. Both posts and the roof become one object with the posts' foot line.
  A character in the gateway then has the roof over their head and their legs
  below it.
- **Bridges:** a bridge you walk across stays part of the ground. A bridge you
  pass under (an overpass) is cut as a piece whose foot line is its far railing.
- **Scraps:** pieces smaller than about 450 pixels are dropped. Ground details
  such as flowers and stepping stones stay flat.
- **Trials (live game, desktop, sectors 47, 18 and 19):** under the West
  Gardens gate the roof covers the character's head and their legs show; south
  of it they stand in front. Beside a cherry tree's trunk the canopy hides them;
  south of the trees they stand in front. On the Jade River bridge they stand on
  it. The temporary code edits were reverted; the patches are kept with the
  cut-outs.
- **Known leftovers:** ponds, the lava river, chimney smoke and some decorative
  paths are cut too. They sit on cells nobody can stand on, so they cannot cover
  a character. Small props like lanterns are not cut. Phone size (chromium
  mobile) gives the same results as desktop for the same spots.
- **Output:** `final/occluders/sNN/piece-KK.webp` and `sNN.json`, with one
  scenery entry per piece, in the shape `DistrictPainting.scenery` already uses.
  Wiring them in happens with the art itself, not before.

Show the owner each region before moving on.

**The workload:**
- **Jobs:** the 34 shared images and 74 sectors, at 2 tries each, come to about
  216 Unlimited jobs. Allow extra for retries.
- **Queue time:** at 1–2 minutes a job, two at a time, that is roughly 4–7 hours
  of queue. Most of the real time goes to uploading references, typing prompts
  in short chunks, and checking each result.
- **The deadline:** the Unlimited window runs about 7 days from 2026-12-17. If
  it ends first, unfinished regions keep their current art. The seam rules still
  hold, because unpainted sectors fade into the same repainted shared ground.

## Ready to run (2026-12-17)

Everything a painting session needs is already built. It lives in
`.ci-evidence/world-repaint/`, which git ignores. Rebuild any of it from live
data with the scripts there.

| What | Where | Built by |
|---|---|---|
| Block guide for every sector (74; sector 54 has no walk mask) | `guides/block-NN.png` | `block_guide_v2.py shared/sector-floor-layout-data.json guides` |
| Review sheets: current painting beside its guide | `sheets/guides-1..5.png` | `guide_sheet.py` |
| A prompt for every sector, listing its reference images in upload order | `prompts/sector-NN.txt` | `make_prompts.py <world.json> <this doc> prompts` |
| Prompts for the 34 shared images | `prompts/ground-*`, `road-*`, `shared-*` | same |
| Finishing step for shared art (old size, old transparency, seamless tiles, evenness check) | `finish_shared.py` | n/a |
| Seam check and today's baseline | `seam_check.py`, `seams-baseline.json` | n/a |
| The live world data every script reads | `world.json` | regenerated from `shared/` by the parser |

**What the guides fix from the sector 58 trial:**
- Roads are smoothed centre lines at one fixed width. Steps in the grid become
  bends and diagonals, and each road runs out to its real exit edge.
- Rock and tree masses are rounded.
- The outer 1.5 cells are plain ground. Rocks and trees on the outermost row of
  cells are left out, so they stop short of the edge.
- Only real buildings get a roof. That means two or more building cells, or a
  baked stronghold or shrine site.
- A lone object cell is a plain low box. A baked rift or cairn is a flat marker.
  None of this invents houses.

**How the prompts are built:** they come straight from this doc's tables:
- the keep and add lists;
- the region looks;
- every crossing touching the sector, on the side it faces;
- the road wear for the region.

Changing a table and re-running `make_prompts.py` keeps the prompts in step with
the plan. `plan_check` confirmed that all 75 rows match the live data: names, and
road links both ways. All 34 crossings appear in both of their sectors' prompts.

**Known limits, stated plainly:**
- **Content detail:** the keep lists come from 480 px previews. Each prompt also
  sends the current painting as image 3, so the model sees the real content.
- **Masks vs paintings:** the guides follow the walk masks. Where a mask and its
  painting disagree today, the new painting follows the mask. Every mask gets
  redrawn after the art anyway (owner's call).
- **Shared ground textures:** today, `violet-wood`, `snow-shelf`, `ash-slope` and
  `cedar-floor` fail the even-light check. They have bright or dark patches that
  would repeat across the open ground. Their repaints must pass
  `finish_shared.py even`.
- **Road tiles:** `finish_shared.py seamless` makes them repeat with no join, at
  the cost of some soft doubling near the old edges. Check it on a 2×2 repeat
  before accepting.
- **Cut-outs:** these reuse the old file's transparency. A repaint that changes
  a cut-out's shape gets repainted again rather than having its outline
  stretched to fit.

## Where it stands (2026-12-18, uncommitted)

**In the game on this branch:** 65 sectors draw their repaint. Each one has:
- a new ground and baked shadows;
- cut-out objects that characters walk behind and under;
- a walk mask fitted to the new painting.

How the game reads it:
- `painted-districts.ts` lays `world-repaint-art.json` over the authored plans.
- That file is a packed copy, written by `finish_install.mts`.
- The editable list is `.ci-evidence/world-repaint/world-repaint-art.json`.
- The JS budget is why it's packed: the unpacked list was 207 KB, the packed one is 65 KB.

**How the walk masks were fitted:**
- Every repainted mask starts from the hand mask for its painting.
- `conform_masks.py` keeps every shipped road, water and solid cell. It only closes
  open cells the painting covers, and never a protected tile: exits, arrivals,
  sites, residents, resource and harvest nodes, the boss body.
- `accept_masks.py` and `bisect_masks.py` then keep the largest set of those cells
  that the gameplay tests still pass with. `install-tmp/gate-tests.txt` is the list
  of 62 test files.
- Most sectors keep every cell. A few cells were dropped, recorded in `install-tmp/bisect.json`.
  The most dropped: 52 kept 11 of 20, 60 kept 10 of 17, 62 kept 6 of 15.

**Held back:** sectors 16, 21, 22, 36, 43, 44 and 58 keep their shipped art.
- Their art is finished, saved in `install-tmp/held-art.json`.
- Installing it fails 18 tests that pin pieces of the old art. Examples: the windmill
  sails hiding a player, the Moonstone gates over the stair, Cinder's burial stones,
  and the arrival-loading tests built on those sectors' pieces.
- Each test has to be rewritten around the new painting's matching object before
  these 7 go in.

**Not installed:**
- Sector 15 is not a painted district, so the installer can't take it.
- Sector 54 is a map pin.
- Sector 99 keeps its art.

**Seams now:** 89 of 105 road borders read as one surface, 15 show a visible tint
change, and 1 is a hard seam. The hard one is 34 Icefall Cliffs ↔ 44, where snow
meets green grass. That crossing needs its border strip to carry the thaw.

**Border strips (2026-12-19):** every border on the strip list is painted and
installed. `install_strips.py` puts 100 bands into the game; each `owner → neighbour`
version is in `src/lib/world-repaint-borders.json`.
- Each strip was painted from its two neighbours' finished paintings plus their
  region ground textures (GPT Image 2.6 Sunburst, Unlimited). The prompt asks
  for one land that blends from the owner's look into the neighbour's.
- Job ids are listed in `higgsfield/strip-jobs.txt`, and the raw results are in `raw/`.
- `strip_cut.py` saves the slices at AVIF quality 82. That made them about twice
  their shipped size, so the client art went 28 MB over the `verify:dist` ceiling.
  Each slice is re-encoded with `encode.mjs` to at most 1.05× the size of the file
  it replaces, before `install_strips.py` runs.

## What this plan does not change

- It changes no gameplay: no rewards, no encounters, no site positions, and no road
  membership.
- It does not change the world graph's 105 road pairs. Roads are repainted, never
  rerouted.
- The art is not swapped in until the walk masks are redrawn and every gate passes.
