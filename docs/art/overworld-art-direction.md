# The pilgrim roads of Shinobi Journey

Heartwood Shrine is the trial for a country linked by roads. When a player comes out of the trees, they should be able to pick out the path, the threshold and the place it serves before reading a label.

## Paint from the journey

Trace each exit to its actual neighbour first. Draw the road through both approaches in world coordinates, keeping the wheel ruts, verge and width continuous. Change the surface at something a traveller would feel underfoot, such as a bridge, gate or stair. Paint transitions over two to three cells. Let a few crowns, outcrops or distant slopes from the next biome appear before the crossing. Heartwood's three roads stay in the Deepwood. They call for changes in how the land is used rather than a new climate at every exit.

The upper-left sun throws shadows down and right. The open walking surface has the broadest, quietest light. Forest interiors are the darkest masses. Reserve the strongest local contrast for a region's landmark. Use the same light, edge softness and final colour treatment on the buildings, objects and ground. At Heartwood's drawing scale the player is 40 px, a doorway is 52 px, a stone lantern is 40 px, the shrine is 120 px and the watchhouse is 140 px. A torii's **opening** is 80 px wide and 120 px high. Young cedars are 80 px high and mature trees reach 160–200 px.

Build the route from a common set of road materials, lanterns, torii, low walls and waystones. Moss grows in the Deepwood's shaded stone joints. Snow lodges on the Reach's windward faces. Salt eats the harbour stone near the waterline and soot clings under the Lavafront eaves. Preserve the outline and construction so a traveller recognises the same craft across the country. Give construction, wear and damage a reason in the landscape.

Across a village region, give working land, guards and roads a place in the settlement's geography. Each sector follows its own placement card. In a stand of trees, show connected crowns over its interior and rooted silhouettes where the stand opens. A facing pair of lamps marks a ceremonial approach.

Walk a road at normal speed to judge its pace. A new sight about every 30–40 seconds is a starting point for long routes. Let a distant roof or distinctive tree draw the eye, then let a gate, outcrop or lantern lead the traveller through a turn. A short link can borrow a sight from either end. Adding an object to every fixed interval would undo the sense of wilderness.

## Shared painting references and depth

Use the approved Heartwood court as the style reference. Its ground, cedars, shrine, watchhouse and wayside pieces are kept together in the Heartwood art directory. Pair the relevant cutout with the painted ground and a game-size view of the court. Keep the source resolution, camera angle, upper-left light and brush scale consistent. [Heartwood art](../../shinobij.client/public/sector-map/heartwood/)

Construct the art with the camera looking down **35° from horizontal**. One unit of ground depth projects to 0.574 units vertically. An upright of the same length projects to 0.819. These are drawing guides for a single oblique view. The existing navigation grid owns all foot positions. Show the height of blocked banks with darker faces, strata and roots, then use steps, overlapping silhouettes and cooler low ground to establish distance. A walkable upper deck would require an explicit navigation tier and owner approval.

Register finished exterior ground on the art board before painting the space between two finished approaches. Keep those exterior pixels and the centre lines of the paths fixed. On a boundary between biomes, paint a transition mask and use relative material height offline so that grass rises through grit and earth remains between the stones. For shared ground, choose from a matched-edge set using world coordinates. The two cells on either side obtain the same edge key. A small tile set can conceal its period while individual details can still recur. [Exterior-boundary inpainting](https://arxiv.org/abs/2409.14184) · [Wang tiles for image and texture generation](https://doi.org/10.1145/1201775.882265) · [Height-aware texture blending](https://gamedev.net/tutorials/programming/graphics/advanced-terrain-texture-splatting-r3287)

Store a clean colour-and-shadow ground layer and depth for each approved composition. Use each upright's foot to order the actor and the scenery. Heartwood's review build uses solid, foot-sorted objects. For a later depth study, keep trunks and walls solid and soften only needles or roof tiles directly over the player. The great cedar is the candidate for moving a crown a few screen pixels against its rooted trunk. Compare frame times on a phone before adopting either effect.

## Sector placement

Each sector has one main landmark and up to two small supporting places. Wayside pieces belong along roads. Keep statues rare and place each one where its history belongs. Check a mythic creature's element, silhouette and lore against its in-game art before painting its statue. [Pet catalogue](../../shinobij.client/src/data/pet-pool.ts)

### Heartwood Shrine · sector 15

- **Headline** — the living shrine and its rope cedar.
- **Supporting place** — the watchhouse at the crossroads. The torii and paired lanterns mark the pilgrim walk to the shrine steps.
- **Deliberately absent** — statues, practice targets, ornamental rock groupings and fallen-log displays.

Record the landmark, supporting places and deliberate absences in the owner's working notes before painting a sector. Use the shared place directory for region boundaries and sector names. [Place directory](../../shared/sector-geo.ts)
