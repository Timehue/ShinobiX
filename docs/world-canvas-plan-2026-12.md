# One world at character scale: plan (2026-12-21, v3)

Replaces v1 ("one giant AI painting") and v2 ("ground textures + separately painted objects").
v1 failed on scale and drift. v2 repeats the look the owner already rejected in the
Heartwood trial ("assets thrown together"), and a test sprite came out at the wrong camera
angle. v3 follows the standard production method for painted top-down worlds, checked
against every game system that touches the overworld (audit 2026-12-21).

## 1. What failed and why

- A character is drawn 0.72 × 0.94 tiles. Every painting so far draws a house about 1 tile
  tall, so villages read as miniatures.
- The image model decided the layout, scale and seams itself: it drifted (lava in snow,
  purple streaks), and every border between separately painted pictures showed.
- Walk masks and occlusion were cut out of finished paintings after the fact, so they never
  matched exactly.

## 2. The method: build in 3D, render, paint over, slice

This is the common pipeline for painted top-down and isometric game environments: block the
place out in 3D at correct scale, render it from the game camera, paint over the render, and
use the render's extra passes for depth and object masks.

1. **World description from game data.** One script reads the game's own data and writes a
   world description in tile units:
   - sector chunks, roads, frontier land, cliffs and walls (`continuous-world-layout`,
     `world-frontier`);
   - water and bridges (`hydrology`, `~` cells);
   - every site, village, landmark and exit (`sites`, `village`, `exits`, `structure placements`,
     `shrines`, `quest-sites`);
   - biome per sector (`SECTOR_PLACES`), with wide transitions only in land *between* sectors.
     A sector's own tiles stay its biome, because terrain gives +10% in combat.
2. **3D blockout in Blender**: Blender 4.5 is installed, and it runs headless from a script on
   the RTX 3080.
   - The terrain is one continuous mesh with procedural materials per biome. World-space
     noise drives colour and value, so **no texture ever repeats**. This is the fix for the
     "tiled ground" risk: there are no tiles to repeat.
   - Simple models are built to a fixed scale chart: character 0.94, house 2.2–3 tiles tall and
     2.5–4 wide, main hall up to 5, tree 2.5–4, forests as canopy masses, rocks 0.5–2.
   - Roads are one width everywhere, and bridges are real 3D bridges where roads cross water.
   - There is one sun from the top left for the whole world, and one orthographic camera at the
     game's viewing angle.
   - A blockout only needs shape, scale and light; the paint-over brings the detail.
3. **Render in world-aligned tiles with overlap.** For each tile:
   - a beauty pass;
   - a depth pass;
   - an object-ID pass, which outlines every upright object;
   - a footprint pass, the ground-contact line of every object.

   Neighbouring tiles share the same scene, so they line up exactly before any painting.
4. **Paint-over.** Each tile is restyled to the approved style master (sector 36 Variant A). The
   instruction is "repaint the surfaces, keep every shape and position".
   - Every tile is checked automatically against its render. Edges and object outlines must
     still match; one that moved things is redone.
   - Overlaps are colour-matched and feathered across a wide band. The structure underneath
     is identical, so only surface style has to blend.
   - Paint-over engine: Higgsfield GPT Image 2.6 Sunburst on Unlimited (free). If the pilot shows
     it moves shapes too much, the fallback is a local model with a depth guide on the RTX 3080.
     That fallback needs a ~7 GB model download, and I would ask before downloading.
5. **Slice for the game.** It's painted as one whole, then cut:
   - **Ground**: unique world tiles aligned to the world grid. These replace the mainland underlay,
     fringes, skirts, approach strips, border bands, per-sector floors, rim/verge atlas,
     overpass sprites and the floating bridges.
   - **Upright objects**: cut from the painting with the object-ID pass. Each object's foot line
     comes from the 3D model, so walking behind houses and trees, under gates and under
     bridges is exact. These feed the existing `Scenery` system (`anchorX/anchorY`, `posts`).
6. **Masks and data from the scene, not from the paint.** The walk mask is computed from object
   footprints, water and cliffs. Following the owner's 2026-12-08 ruling ("masks follow the
   paintings"), these must stay walkable and reachable:
   - exits and site/village approaches;
   - NPC routes, harvest tiles, the world-boss patrol and wildlife spots.

   All data measured in 1024-pixel floor coordinates is regenerated from the scene. Since we
   placed every object, the numbers are exact:
   - banner cloth boxes;
   - roof boxes (labels go centred above roofs);
   - ruin-restoration boxes;
   - wildlife habitats;
   - meadow and rock harvest tiles.

## 2b. Issues found on the second check, and the adjustments

Owner 2026-12-21: walk masks will be remade, so the old masks do not constrain the design. The
goal is one seamless world.

1. **The layout is designed fresh, not copied from the old masks.** The old `T` and `#` cells
   place one tree or one rock per cell, at the old miniature scale. Copying them would bring
   back the clutter. The blockout keeps only what gameplay needs:
   - sector positions;
   - exits and roads;
   - points of interest at their tiles;
   - villages;
   - each sector's biome.

   Everything else is laid out at the new scale: forests as canopy masses, a few large rocks,
   open meadows, and clearings around sites. New walk masks come from that.
2. **Seam risk 1: each paint-over can vary in brushwork.** Feathering two different paintings
   together ghosts (doubled leaves and rocks). The fix has three parts:
   - Paint windows in order. Each new window gets the already-painted neighbour strip in its
     input, marked "keep exactly", so it continues that paint. This is the method that held
     overlap differences to 10–17 earlier.
   - Join overlaps along a **cut line** chosen through the pixels where the two paintings
     agree most (minimum-error boundary cut, as in texture quilting), not with a wide feather.
   - Colour-match each new window to its painted neighbours in the overlap before cutting.
3. **Seam risk 2: a seam running through a house or tree.** The object-ID pass marks every
   object. A cut line may never cross one, and each object is taken whole from the window where
   it sits most centrally.
4. **Seam risk 3: style drift across 100+ windows.** The style reference is not the old
   map-scale master: at a close camera it pulls things back towards miniatures. The pilot
   produces a **character-scale style master**, one approved painted window. Every window
   after it uses that master plus its painted neighbours.
5. **The paint-over can move shapes.** Every window is compared with its render: edges, object
   outlines and road position. A window that moved things beyond a set tolerance is repainted.
   If Higgsfield cannot hold shapes, the local depth-guided model is the fallback (I'll ask
   before the download).
6. **Cut-outs must follow the painted outline, not the render's.** The paint changes outlines
   slightly. The render's object mask is used as a seed, and the cut is refined on the painting
   with the local segmentation tool already installed.
7. **Camera angle must match the characters.** The oblique angle (how much of a house's front
   shows) is matched to the character sprites' view. In the pilot it is checked by standing a
   character next to a house in the real game.
8. **Work-state variants must not drift.** Only the changed object's region is composited onto
   the base painting, so the land around a shrine never changes between states.
9. **Light is neutral daytime.** The game's own day/night wash and weather sit on top.
10. **Off-road land the camera can see** (cliff tops and void edges up to about 8 tiles from any
    walkable cell) is painted as part of the world. That way the screen edge never shows
    unpainted ground.
11. **Throughput and the Unlimited window.** Measured 2026-12-21: Unlimited runs **2 jobs at a
    time** (extra submissions are silently dropped), about 10 minutes each, so roughly
    12 windows an hour when kept fed. The pilot measures windows per hour. Before scaling
    up, the full-world count is checked against the time left on Unlimited.

## 2b-2. Mainland numbers (measured 2026-12-21)

- The mainland is 72 sectors in x 18–378, y 26–358. That is 39,296 walkable cells, and 90,085
  cells within 8 tiles of one (what the camera can show).
- 24-tile windows, 20 tiles apart (a 4-tile / 340 px overlap for the cut line): **325 windows**
  hold visible land. At 2 jobs at a time, that is about 27 hours of painting plus repaints.
- The whole mainland is built as **one** Blender scene, and each window is rendered from that
  scene. Trees and rocks in an overlap are then the same objects in both windows. Building
  regions separately would scatter different trees on either side of a join.
- Road ends at sector exits stay fixed. Roads between them are smoothed (corner-cutting), and
  every village gate gets a path to the nearest road.

## 2c. How it goes into the game (found 2026-12-21)

The Coast already runs on this model, so the mainland reuses it instead of a new renderer path:

- **`space.borderBands`** (`shared/coast-border-index.ts`): square painted sheets at grid positions,
  each with a per-row coverage bitmask, image `${imagePrefix}${x}-${y}.webp`.
  `continuous-world-renderer.ts` draws them into the cached ground tiles, and `paintedGroundAt()`
  already suppresses the old rims, forest edges and rock lines under them.
- **`space.marginGround`**: walkable spans outside the sector floors, row by row, read by
  `world-frontier.ts` and `continuous-world-navigation.ts`. The remade walk map for the land
  between sectors goes here.

Mainland changes needed:
1. The mainland space gets `borderBands` with an `/world-canvas/` prefix, drawn **over** the sector
   floors (on the Coast they sit under them).
2. `paintedGroundAt()` reads the band's own prefix instead of the hard-coded `/coast-map/`.
3. Sector floor paintings are sliced from the same canvas, so a sector and the land around it are
   one picture.
4. Upright objects go to `Scenery` cut-outs with foot lines from the 3D scene, for occlusion.

## 3. Every game system, and what happens to it

| System (from the audit) | What the plan does |
|---|---|
| Terrain gives +10% in combat (`terrainMultiplier`) | Biome per sector unchanged; transitions only between sectors |
| Weather, ambience, chests and resource nodes by biome | Unchanged (same biome data) |
| Walk masks (`sector-floor-layout-data.json`) and the frontier kind grid | Remade from the new scene (owner 2026-12-21); audited for exits, approaches, no pockets, NPC/harvest/boss tiles |
| Layout hash (`world-position`) | Changes with the masks. Saved world cursors fall back to the player's saved sector tile, as the code already does. Called out in the PR |
| Movement server checks (speed gate, walked tile, seams) | Unchanged logic; tests rerun |
| Sites, shrines, strongholds, cairns, rifts, quest sites | Kept at their tiles, rebuilt at full scale as hero landmarks; rift overlay art re-pinned |
| Village outskirts 1, 9, 17, 26, Cinderhold 67 | Walled villages in each village's theme (owner 2026-12-07) |
| Village buildings (`B` cells), plaza (`P`), Cinderhold NPCs | Fewer, bigger buildings. `B` cells redrawn from the new footprints, NPC roster tiles kept reachable |
| Castle sectors 46–51 | Castle kit at full scale |
| Work and shrine states (10 stateful sectors, `/sector-life/*` floors) | Each state is the same 3D scene with only the changed object swapped, rendered and painted as a variant of the same tile |
| World boss (3.36 tiles tall) and its road patrol; weekly boss | Patrol tiles kept walkable; bosses now stand between buildings of believable size |
| Wanderers, NPC journeys, bounty hunters, peers | Routes re-checked against new masks |
| Only the local player is redrawn in front of scenery | **Must fix.** With 2–3-tile houses, NPCs and peers would otherwise draw over buildings they walk behind. Extend the foreground redraw to NPCs and peers |
| Labels (`painted-place-roofs`) | Roof boxes from the scene, label centred above the roof |
| Banners / territory (`sector-banner`) | Cloth boxes from the scene |
| Day/night wash, weather particles, lite-fx, reduced motion | Overlays unchanged; check they still sit right |
| Compact (clue props such as the "empty blue wagon", the woodcutter's lantern asset) | Those props are placed on purpose in the scene; the lantern asset is kept or swapped together |
| Previews `p<id>.webp`, thumbs, mission cards, village panel, raid dialog | Regenerated from the new art with the existing generator scripts; hashes updated |
| World atlas (`world_map-v2.webp`) | Separate art, unchanged |
| Coast 101–150 (same renderer, own art) | Untouched here. The renderer keeps its Coast path. Making the Coast match is a follow-up |
| Sectors 54 and 99 (standalone boards) | Unchanged in this pass |
| Underground, catacombs, Hollow Gate | Separate renderers, unaffected |
| Size gates (`verify-dist.mjs`, `check-build-size.mjs`) | Measured on the pilot; trim dead old art first, then raise the ceiling to the measured total + ~1% (owner ruling 2026-12-07) |
| Phone arrival, lookahead, ground cache | Unique ground tiles use the existing 256 px cache; arrival time measured against main on a throttled phone and a real mid-range handset |
| Tests that pin art (`sector-art-integrity`, district and renderer tests, the e2e specs listed in the audit) | Updated on purpose with the new hashes and names; full e2e suites and the live journeys (seams, outskirts, gathering, compact) must pass |

## 4. Pilot first (one area, owner approves before anything else)

The area is sector 36, the land to 37 and 38, one village, a river with a bridge, a gate and
a forest edge. It's free on Unlimited.

1. Build the world description and Blender blockout for the area.
2. Render the tiles and passes.
3. Paint over, blend and slice.
4. Generate masks, then run it in the real game.

The pilot passes only if all of these are true, judged on full-size screenshots on PC and phone:
- a house is clearly 2–3 characters tall;
- the old sector edge cannot be seen;
- the road is one road with one width;
- the ground shows no repeats;
- the character walks behind trees and houses and under the gate and bridge correctly;
- NPCs do the same;
- the exits, the village and the site are reachable;
- the measured bytes and phone arrival time are reported.

If the paint-over moves shapes, I report that and stop. Before trying the local model, I
ask about the download.

## 5. After approval

1. Region by region: Midlands, castle, Deepwood, snow, Cinder, shadow. Every region is shown at
   real size before moving on.
2. Renderer switch for the mainland, plus the NPC/peer occlusion fix.
3. Masks and regenerated data, then the audits.
4. Previews, size gates, tests, both e2e suites and the live journeys.
5. Real handset check, then the PR.

Old paintings and the 68 world-canvas squares are kept only as layout reference.

## 6. Landmarks and paths (owner 2026-12-21)

- 260 landmarks planned once for the whole world (`landmarks_plan.py` → `world/landmarks.json`): statues,
  ruins, training grounds, old battlegrounds, temple ruins, monoliths, pagodas, graveyards,
  watchtowers, jizo shrines, teahouses. The kind follows the biome.
- Every landmark has a footpath to the road network; every village door has a path to a street or
  the plaza. Paths are stamped into the road raster before the ground is coloured, so trees keep off
  them and the painter paints them.
- A landmark stands wholly on one level (lowland or plateau), never across a cliff edge.

## 7. Real-time light and motion layer (owner approved 2026-12-21, after the painting)

The painting gives the detail. What a still image cannot give is changing light and movement, which is
most of what makes a modern action RPG world look alive. Add it as layers over the painted ground
(the 2.5D method), keeping the painting as the base:

1. **Lighting.** Blender also renders a height and a surface-normal pass for every window from the same
   layout the painting follows. A small WebGL shader lights the painting from them: day and night,
   lanterns and village windows glowing at night, a light around the player, spell flashes lighting
   the ground. The current renderer is plain 2D canvas, so this is new work, about a week, plus a
   phone performance check.
2. **Water.** Ripples and a foam edge on the water mask.
3. **Wind.** The tree and grass cut-outs (already made for walk-behind sorting) sway gently.
4. **Particles.** Fireflies, falling leaves, ash in the Cinder region, snow in the north, embers at
   campfires.
5. **Combat light.** Combat effects light the ground. Effects stay painted art (owner rule: no CSS shapes).

Rules: everything fits the phone performance budget and the bundle cap; Reduce Motion (lite-fx)
turns the moving parts off; no new Railway variables. Not a full 3D rebuild: that would need hundreds
of models and a new renderer for a smaller gain.
