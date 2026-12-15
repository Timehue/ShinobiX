# Codex brief: rebuild The Reed Relay (coast sector 113) as the coast trial sector

Written by Claude, 2026-12-06, for Phase 1 of `docs/coast-of-exiles-plan.md`
(sections 4a, 9 and 12). The owner asked for the coast sectors to be remade the
same way the home world is being remade, one trial sector first. This is that
trial for the coast. Stop after it and wait for the owner.

## 1. What the place is

The Reed Relay is a courier station on a raised road across the Brackwater reed
fields. Dispatches are sealed in the Relay House and carried south over a ford
to the rest of the coast. Smugglers and deserters use the same road. It is
region 2 (Brackwater Fields, levels 80-85), terrain `coastal`, combat biome
`central`.

Landmarks (name these, do not paint an empty field):
1. **The Relay House** (existing site `brackwater-counter-113`): a shuttered
   dispatch building on the road. It keeps its place and its interior.
2. **Relay Ford** (new site `brackwater-gate-113`): where the road drops into
   the water in the south-east and a line of stepping stones and posts crosses
   it. The first coast expedition starts here.
3. The **raised relay road** itself: the `=` tiles, running west to east across
   row 4, then south down column 3, with a branch east at rows 3 and 5. Mile
   posts and a dispatch bell post along it, not signboards.

## 2. What must not change

- The walk mask, the water tiles and the exits of sector 113 stay as they are
  in `shared/coast-world.json` (`layouts["113"]`). Design inside them. A change
  to the walk mask is the owner's call.
- The Relay House keeps its approach tile (53), footprint `[4, 2, 2]` and its
  interior floor (`brackwater-fields/interiors/relay-v1.webp`).
- No destination signboards (owner, 2026-12-05). Show the place with what is in
  it: posts, a bell, reed bundles, carts, the ford stones.
- No CSS or SVG shapes over painted art. Everything you see is painted.

Current mask of 113 (`#` blocked, `.` open, `=` road, `B` the Relay House,
`T` tree, `~` water):

```
T.#.#T.##.TT
............
#...BB.....T
....BB...===
==========.#
T..=.....===
...=........
#..=.......T
...=........
#..=......~~
T..=.....~~~
###=T.##.~~~
```

## 3. The new point of interest: Relay Ford

| Field | Value |
|---|---|
| id | `brackwater-gate-113` |
| name | Relay Ford |
| role | Expedition gate |
| verb | Wade out to Relay Ford |
| description | Two lines, plain words: where the road drops into the water and what waits across it. |
| approach | suggested tile 105 (row 8, column 9). Pick a `.` tile beside the water if 105 reads badly. |
| footprint | suggested `[9, 9, 3]`, over the water corner |
| sprite | `brackwater-fields/landmarks/s113-ford-v1.webp` |
| scene | `brackwater-fields/scenes/s113-ford-entry-v1.webp` (the entry picture shown in the building sheet) |
| floors | three act floors, below |

### The three act floors

Same format as the existing coast interiors: a 12x12 mask, a spawn tile, door
tiles and stations, each with a painted floor. The expedition runs on these, not
on the sector map, so no quest fight in 113 is touched.

1. **The Courier's Road** (act I). A reed-lined causeway where the courier is
   caught or followed. Stations: `Courier's track`, `Lookout's hide`,
   `Smuggler's cache` (the cache the long way opens).
2. **The Convoy Road** (act II). The rutted road the convoy holds, with a small
   wayside shrine. Stations: `Tripwire`, `Convoy carts`, `Wayside shrine`
   (where the party takes a Shrine Blessing), `Hagino's pack` (the keeper's checkpoint camp).
3. **The Ford** (act III and the champion). The crossing itself at evening,
   stepping stones and posts, the far bank. Stations: `Ambush shallows`,
   `Wardens' post`, `Sabaki's stone` (the champion stands here).

## 4. How to paint it

Follow the method the owner accepted for Heartwood
(`HEARTWOOD-PASS3.md` in the world seam review): design the place first, one
scale chart (player 1, door 1.3, house about 3), three value bands (walkable
ground calmest, reeds and water edge darker, the Relay House and the ford the
strongest contrast), one sun direction with shadows that agree, paint the whole
sector as one picture and then slice the tall things into the overlay. No
rectangular inset ground patches; they leave straight edges.

Reeds here play the part trees play in Heartwood: dense reed mass seen from
above where you cannot walk, an irregular edge of individual stems where you
can, never rows of one clump.

Paint 113 so its edges meet the sectors around it (108, 112, 114, 118) as they
are today. Those are not rebuilt yet.

## 5. How it comes into the game

- Deliver into the coast art delivery (`output/coast/brackwater-fields/`) in the
  same shape as the existing region: the floor painting, the landmark sprite,
  the scene, the act floor paintings, and the site in `layouts.json`.
- `scripts/admit-coast-world.mts` admits the site and floors into
  `shared/coast-world.json`; `scripts/admit-coast-art.mts` admits the
  paintings. Every new site needs its shipped painting or
  `test:release-assets` fails.
- Report the bytes of every new file and the total for 113 against today's
  `s113.webp`. The owner approves sizes on a middle-of-the-road phone check.

## 6. What to show the owner

Old beside new, at real game size, desktop 1366x768 and phone 390x844: the
sector from the road, the Relay House approach, the ford, and each act floor.
Plus the scale chart. Then stop. No other coast sector until the owner says go.

Work on a local branch. Do not push, merge or deploy.

## 7. Already wired on the game side (Claude)

- `shared/coast-expeditions.ts`: the Relay Ford expedition (routes, acts, foes,
  Infamy, blessings, Hagino's pack).
- `api/coast/expedition.ts`: the server run. Fights use the Tower arena.
- `shinobij.client/src/screens/world-map/CoastWorld.tsx`: `EXPEDITION_AT`
  already lists `brackwater-gate-113`, so the gate opens the expedition as soon
  as the site is admitted. Until then it opens from the Relay House.
