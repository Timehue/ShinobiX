# Codex art brief: the Catacombs room set

Section 6 of `docs/clan-objectives-plan.md` (step C-1, decision C6). The
Catacombs is the dungeon for a party of two or three. It is built and playable.
**Status, 2026-12-04: this set is painted and in the game.** This brief
covers the rooms, the passage cells and the two stair props. The floor bosses
(step C-2) get their own brief.

The owner reviews this art at real game size on PC and on mobile before it
enters the game.

## What the game draws

A Catacombs floor is a 31 by 21 tile board of rooms joined by passages, seen
from straight above. The board is the same one the Hollow Gate uses, so the
pieces are the same shapes:

| Piece | Tiles (w × h) | Pixels | Current stand-in |
|---|---|---|---|
| `room-a` | 7 × 5 | 980 × 700 | `shinobij.client/public/underground/crypt-threshold-room-a-v1.webp` |
| `room-b` | 7 × 5 | 980 × 700 | `crypt-threshold-room-b-v1.webp` |
| `small` | 5 × 5 | 700 × 700 | `crypt-threshold-small-v1.webp` |
| `hall` | 15 × 5 | 2100 × 700 | `crypt-threshold-hall-v1.webp` |
| `passage` | 1 × 1, tiles in every direction | 256 × 256 | `crypt-threshold-passage-v1.webp` |

Open those files first and match how they are built. Each room painting
includes its own walls as a rim around the floor, and every doorway position is
painted open. The game stretches a painting over its room, so the tile grid
must stay even: a prop that sits on the floor must sit inside one tile.

**Two views of every room.** Each room has a second painting with the same
name plus `-sealed`. It is the same room with every doorway bricked up or
fallen in. The game shows the open painting and patches the sealed one over
any doorway the floor does not use, so the two must match pixel for pixel
everywhere except inside the doorways.

## Palettes

A run has five floors. Paint three palettes, shallow to deep:

| Palette id | Floors | Look |
|---|---|---|
| `gallery` | 1 and 2 | Dry upper galleries. Pale limestone, burial niches cut into the walls in rows, cold daylight grey with a few oil lamps. |
| `charnel` | 3 and 4 | The bone levels. Stacked bone walls, black water standing in the low corners, rust-red lamp light. |
| `deep` | 5 | The oldest vault. Dark basalt, roots breaking through the ceiling line, a faint blue-green glow from Hollow Shard veins in the stone. |

Each palette needs one clear accent colour so a player knows the depth at a
glance. The floor must stay readable under the fog: the game dims rooms the
party has seen but is not standing in to about half brightness.

## Files (27 room images and 2 props)

For each palette `<p>` in `gallery`, `charnel`, `deep`, in
`shinobij.client/public/underground/`:

| File | Size | Weight |
|---|---|---|
| `catacombs-<p>-room-a-v1.webp` and `catacombs-<p>-room-a-v1-sealed.webp` | 980 × 700 | 120–190 KB each |
| `catacombs-<p>-room-b-v1.webp` and `catacombs-<p>-room-b-v1-sealed.webp` | 980 × 700 | 120–190 KB each |
| `catacombs-<p>-small-v1.webp` and `catacombs-<p>-small-v1-sealed.webp` | 700 × 700 | 90–125 KB each |
| `catacombs-<p>-hall-v1.webp` and `catacombs-<p>-hall-v1-sealed.webp` | 2100 × 700 | 220–270 KB each |
| `catacombs-<p>-passage-v1.webp` | 256 × 256 | 8–12 KB |

That is 12 rooms in two views (24 images) and 3 passage cells. `room-a` and
`room-b` alternate on a floor, so they must look like different rooms and not
the same room mirrored.

Two stair props, on a transparent background, in the same folder:

| File | Size | Weight | What it is |
|---|---|---|---|
| `catacombs-prop-descend-v1.webp` | 256 × 256 | 7–11 KB | A stair cut down into the floor, seen from above. |
| `catacombs-prop-exit-v1.webp` | 256 × 256 | 7–11 KB | The stair the party came down, rising to a lit landing. |

A floor has up to three stairs down and three up, so a party can split up. The
game sets each one on the middle tile of a room, which can be any room on the
floor. Keep the middle tile of every room painting clear of props, so a stair
never lands on a painted coffin or pillar.

The two must be easy to tell apart at 48 px, which is how small a tile gets on
a phone. If the generator cannot produce real transparency, paint the props on
flat magenta (`#FF00FF`) so they can be keyed out. Never deliver a baked
checkerboard.

## Hard rules

- **Painted art only.** No flat vector shapes, no text and no UI marks in any
  image. The game adds its own labels.
- **Seen from straight above**, like the stand-in rooms. No perspective walls.
- **No figures.** No players, creatures or bosses in the rooms. The bosses are
  a later brief and stand on top of these paintings.
- **Not the Hollow Gate.** The Hollow Gate is a ruined shrine in violet and
  bone. The Catacombs is older and plainer: a burial maze under it. A player
  who knows the Hollow Gate should see a different place.
- **Original designs.** Do not base a room on any existing game, show or
  franchise.

## Review

Before batch work, send the owner the `gallery` palette alone: its four rooms
in both views, its passage cell and the two stair props. Show them in the game
at real size on PC and on mobile, not as a zoomed sheet. Wait for approval,
then paint `charnel` and `deep`.

## How the art is wired

- `CATACOMBS_ART_THEME` in `shinobij.client/src/lib/catacombs-floor.ts` names the
  set and the palette of each floor. The room map is a theme (`CryptArtTheme` in
  `shinobij.client/src/lib/hollow-gate-presentation.ts`), so the renderer is the
  Hollow Gate's.
- The two stair props are in the game as `catacombs-prop-descend-v1.webp` and
  `catacombs-prop-exit-v1.webp` (the tile kinds), so
  `shinobij.client/src/features/catacombs/CatacombsScreen.tsx` builds the path
  from the tile.
- Every file, its size and its hash are in
  `shinobij.client/art-source/catacombs-art.json`.
