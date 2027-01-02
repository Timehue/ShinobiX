# Walkable villages

Walkable is the default in FrostFang, Stormveil, Ashen Leaf, Moonshadow, Central and Sunscar Festival. **Settings → Village view → Classic menu** switches all six places on that device. Existing choices are preserved. The scene uses the current character and the same destination actions as the directory.

## Playing

- Tap or click a building, a nameplate or the objective marker. Tap the ground to change direction. Drag to steer on touchscreens. A long drag runs. Pinch the street to zoom.
- Use arrows or WASD to walk, Shift to run, E to enter or interact, and T to talk. M toggles the overview. F opens Destinations. Escape cancels street movement or leaves a room. The focused street also accepts the wheel and the +, − and 0 keys for zoom.
- **Destinations → Street settings** remembers zoom, nameplates, effects, environmental audio, objective markers and automatic walking. Turning off automatic walking marks the selected building. The separate **Approach the host automatically** control applies after entry.
- **Visit** skips the street walk for a previously entered building. Visit history is local to the named character and location. The visit still uses the ordinary service and its access rules.
- The host and the marked workstations open the full existing service. For example, Sova, the war table and the treasury ledger all lead to Town Hall. The cook and the counter lead to the Noodle Den. Home opens idle practice immediately. Pet Home has its own keeper.
- World Map remains in the toolbar. The gate uses the normal travel flow to the local outskirts or North Gate Plaza. When the game admits the player through a gate, a short, cancellable walk brings them onto the street.

## What belongs where

| Location | Defining view | Local details |
| --- | --- | --- |
| FrostFang | Lantern Crossing | A red lantern bridge and two cedar footbridges, Icefall spray, river mist, drifting snow, roof powder, breath, warm spring steam and aurora |
| Stormveil | First Thunder | Harbor steps, rope bridges, puddles, wind, eave runoff, sparring and thunder after lightning |
| Ashen Leaf | The Rootfire Grove | Shifting canopy shade, a gust at the ancient tree, roosting birds, forge work and muddy banks |
| Moonshadow | The Dye Canal | Bridge rails, moonlight on the canal, parting mist, bamboo, roof silhouettes and fireflies |
| Central | The Thousand Gates | The avenue to Celestial Tower, lotus fountains, the court procession and distinct details for all twelve institutions |
| Sunscar Festival | The Sun Terrace | Lantern Market, a fountain in Sunwell Square, a raised racecourse and four festival services |

The scene has no resident network traffic. Time of day comes from the device clock. Weather, greetings and routines are presentation only. The objective reads current Academy, first contract and Logbook progress. The scene grants no travel permissions, rewards, ranks or currency.

## Physical streets and working residents

The walking grid is baked in world units. `atlas/foundations.js` measures plinths, trunks, gates and other footprints from the bottom of the art. `atlas/street-fixtures.mjs` places solids directly on the terrain in source pixels and separately records upright contours for the railing, rigging or lamp above each base. The bake scales them once. Set each foot in `fitStreet` so its shadow, column and solid base share one position. A path can pass beneath a lantern crossbar or behind a statue but cannot cross its pedestal. Place counters on dry, level ground and leave clear approaches on both sides of each bridge.

`atlas/pavement.mjs` builds a single street texture per location. The build uses the original map coordinates for the paving, masonry, sockets and contact shadows. The client draws the finished ground once, with the projected buildings, actors and moving light above it. The full-resolution fixtures in `atlas/art/fixtures/` stay on the build machine unless a scene uses them directly.

- In FrostFang, `winter-paving.mjs` seats Lantern Bridge and both cedar spans in the quays. Keep the rail profiles in `frost-bridges.js` and the ends of the stone walls in `snow-banks.mjs` aligned. Lamp sockets sit in the coping.
- In Ashen Leaf, keep the orchard, cedar and mill decks square to their banks. The approach paths in `grove-paving.mjs` turn beyond the level thresholds. Match both rails and the water to the same straight runs in `ashen-leaf.js`.
- In Stormveil, `harbor-paving.mjs` joins the pier stairs to the landing and the upper flight to the stone wall. The openings, mooring ropes, posts and patrol routes must agree with the stair edges.
- In Moonshadow, `canal-paving.mjs` fits the arched bridges to both quays. The dock, dye rack and bridge lamps have separate contours. Leave clear lanes behind the silk and through the center of each span.
- In Central, `royal-paving.mjs` seats the sun staircase, seal and turrets on one axis. The curved steps change the stride. The flat inlay in Lion Court does not. The lotus basins, lamps, lion plinths and tower walls have individual footprints.
- In Sunscar, `festival-paving.mjs` fits the viewing terrace to the course, the star basin to the square and the chalk to the exhibition finish. The flight up to the terrace and the Exchange steps use `stairTread` in `sunscar-grounds.js`.

When a landmark changes, check the full length of the nearest barrier and walk the adjoining lane in both directions. The route checks in `scripts/village-streets.test.mjs` distinguish direct access from a long detour.

`atlas/projection.js` projects walls and roofs from the street, keeping their lower edge fixed. A small alpha mask built from each original crop determines which part is solid to a tap. A speaker hidden by a roof gets a soft cutaway. Hinged entrances reveal the already decoded room during approach. A passing resident can open the panels partway without requesting that room. Customers stop at open counters, leave the player a spot, then walk to a separate building before heading inside. `atlas/foreground.js` indexes terrain contours by location and clips only figures and tables behind them. When a roof, statue or lantern blocks the player, a gold outline follows the equipped character’s pose through the obstacle. Sunscar projects the tent peaks and domes separately from the thresholds. Reduced motion fixes the architectural projection and keeps the same collision and sight lines.

The 77 transparent sheets in `atlas/art/work/` include complete smith poses, service staff, performers and delivery work. Keep the ten smith frames on a common boot line. Contact starts at 55% of the swing, including the steel, sparks and sound. A delivery uses one tray throughout pickup, travel and handoff. The desk edge in each room is the mask for the worker behind it. The street requests its own cast. Interior work sheets decode on approach and release with the room.

## Sunscar Festival

The gate below Lantern Market returns to the World Map. Sunscar is a map point in Cactus Flats. Entering it does not issue an outskirts travel intent. At the fountain, the west branch leads to Kael’s race lodge, the east branch to Caravan Run and the central stairs to the grandstand. The Exchange and the Broker are on the lower market lane. Walking to a stall or selecting its attendant opens the same service as the corresponding Classic control. The four shortcuts below the street include current activity status. First Pact and pending Exchange returns still open the Exchange directly.

Tap the track, choose **Watch race**, or walk to the grandstand to follow a two-lap exhibition. **Back to street** returns the camera to the player. **Enter Pet Rally** opens the normal racing screen. The exhibition is local. It cannot enroll a pet, use an entry, place a trade, collect a reward or update championship standings. Reduced motion keeps the racers at rest until someone requests the spectator view. Suspending the street suspends its race clock.

The festival painting is 1536 × 1024. The racing lanes are entirely above the walkable space. The painting, walking grid and paths use the same coordinates from `sunscar-grounds.js`. `sunscar-race.js` reads the three handlers from the Rally roster. `sunscar.js` draws the audience, runners, dust, lamps, flowing water and foreground masks. Its CSS and renderer load only for this destination.

The festival uses the painted companion rigs for Rook (`rare-24`), Ribbon (`legendary-7`) and Saffron (`standard-0`). The wolf and fox use a four-beat gallop with two airborne phases, separate shoulder and hip motion, and solved paw placements. The serpent leans into a travelling spine wave. Two laps take each runner back to its own starting stance. The course clock controls the placings. The distance along each lane before projection controls each stride, with scuffs left at push-off points.

Each offline render in `atlas/art/sunscar/` has a 1440 × 540 WebP sheet. The first two rows of 90-pixel cells contain 24 side frames and eight poses from standing to launch. The next six rows contain two views per row with twelve 60-pixel cells per view. They cover 0 through 180 degrees at 15-degree intervals, skipping the side view. Pivot and stride calibration use the same ground plane for every pose and a 21-degree camera elevation. Mirroring gives the other half of the turn. Ribbon shifts half a cycle on the mirrored side to preserve the direction of her wave. Street spectators load only the sheets.

### Source ownership

- `shinobij.client/src/components/VillageScene.tsx` mounts the walking view on demand, supplies the real actions and handles Retry and Classic. `lib/walkable-village.ts` supplies the model, shared audio bus, preloading and character profile. The gate cue in `lib/village-view.ts` is single use.
- `prototypes/frostfang/atlas/game.js` is the engine imported by the game. `paint.js` and `path.js` in its parent folder own projection and navigation. `immersion.js` coordinates the enhanced street. No separate preview host is required.
- Layouts use painting coordinates. Multiply by the location scale once for world positions. Place sprites at the soles or foundations. `foundations.js` describes solids, `architecture.js` places the sill and moving doorway, and `surface.js` defines elevation and material. `routes.mjs` reserves the approaches and bakes reachable land, delivery counters and routes with the same navigation code as the client.
- `inside/room-depth.js` uses a 600 × 600 room plane. The desk lip, front clearance and staff center belong together. Free-standing furniture has a separate base, draw order and approach. Add service interactions through `inside/furnishings.js` and the existing destination callback in `game-room.js`.
- The street mixer connects to the existing effects master. Device mute, volume, backgrounding, reduced motion and the local effects choice remain in force. Suspending the scene stops its sounds and frame loop.

## Performance and recovery

**Destinations → Street settings** shows a local snapshot for this mount. The walking rate uses up to 180 consecutive moving-frame intervals. The count alongside it records intervals above 50 ms. Stops, menu pauses and room visits break the interval sequence. Input measures from a street movement request to JavaScript frame submission. The last room time spans entry through the first room draw, including the door animation. “Art ready” means the painting and actors had decoded before the door began to open. This time and the counts of delayed rooms, room fallbacks and graphics recoveries survive menu returns in memory for that character and location. These figures cannot measure display scanout or prove device-wide latency. They are never uploaded by the scene.

Targets are 60 FPS on desktop and recent phones, at least 30 FPS on slower phones, movement response below 50 ms and cached room entry below 300 ms. Treat these as release targets pending device measurements.

- Automatic effects shed particles before lowering resolution. Light mode uses the Canvas path. A change in resolution or phone orientation uses Canvas immediately. Once the size settles and the player is stationary, a new WebGL layer can take over at the new resolution. A graphics failure can force Light for the remainder of the mount. A lost street surface gets an opportunity to restore before Retry and Classic become available.
- The first draw of a visible character pose cuts its frame from the decoded sheet. The street and room use the same poses. The cache holds up to 8 MiB of RGBA frames, or 4 MiB in the lightweight mode or on devices reporting 4 GiB or less. It releases the frames on unmount and draws from the original sheet if offscreen rendering is unavailable.
- Equipped players use their own eight sector directions for idle, walk and run, including the selected sprint style. The model and heading come from the same source for street, room and occlusion draws. Facing follows actual displacement, so sliding along a railing turns the player parallel to it. Starter characters already have all eight views and remain playable while the complete equipped set loads or if a pose page is unavailable.
- The shared sector workers decode the three clips per heading. `lib/village-outfit.ts` returns the decoded pages to the sector cache after copying a maximum of four idle, 24 walk and 18 run frames per direction with the original foot anchors. The packed portrait uses the same standing height and direction-specific gait scales as the sector renderer. These strips have their own 4 or 8 MiB pixel cap. A short return from a service can reuse a single complete set keyed by model revision, style and detail level for up to 20 seconds. Hiding the page or changing the outfit releases that set. No model or character state goes into the public street cache.
- The terrain and contact shadows share a WebGL 2 batch where available. The same ground drawing list works on Canvas. The on-demand walking code allowance is 184 KiB plus 112 KiB for the expanded renderer, interiors, audio and controls. Sunscar adds a separate on-demand allowance of 18 KiB of code and 1.25 MiB of street art. The measured work sheets add 2,240,254 bytes across the full collection, with 64 KiB for the six locations’ silhouettes and terrain contours. The startup limit is unchanged.
- Only the approached room and one recently used room may be held on the street. On supported devices a service return can reuse one set of public street images for up to 20 seconds, capped at an estimated 32 MiB of decoded pixels. A different location, hiding the page or expiry releases it. Player models, room canvases and character data are excluded.
- If a room painting fails, Talk still opens the real service. A slow load offers the same choice after 2.6 seconds. Leaving cancels the pending approach.

## Release and rollback

The client build reads `VILLAGE_IMMERSION`. The Docker builder exposes the same argument. It determines which street and room plans are baked into the content-addressed manifests.

| Build value | Effect |
| --- | --- |
| `1` or `all` | Enable the upgrade at all five locations. This is the default. |
| `frostfang` | Enable only Lantern Crossing. |
| `frostfang,stormveil,ashen-leaf,moonshadow` | Enable the four villages while keeping the prior walking presentation in Central. |
| `0` | Keep the prior walking presentation everywhere. |

Any comma-separated subset of the five location keys is supported, including `central`. Sunscar has a separate open-air layout and no previous street version. The build switch affects only the original five locations. A change requires a fresh client build. Classic is independent and available immediately on a device.

Use the repository’s normal green-main release path. Railway receives the generated deployment branch. Leave that branch and generated distribution files alone. For a location-specific regression, omit that location from the build selection and rebuild. For a broader problem, use `0` or the established known-good release rollback. There is no save migration to reverse.

Run `node --import tsx --test scripts/village-streets.test.mjs` to exercise the navigation grids, interaction points, track separation and finish order. The browser checks in `e2e/village-view.spec.ts` and `e2e/sunscar-street.spec.ts` use the game shell with a local character fixture.

At release, monitor arrival failures, room fallbacks, walking frame gaps, response time and first-room timing by location and device. Compare repeated service returns with a cold visit. Investigate blocked entrances, missing menu actions, double activation, ungrounded actors and obscured controls as release blockers. No live release or device results are implied by this guide.
