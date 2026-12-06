# Codex art brief: the Bell Wraith, the Shrine Keeper and the chest

The third Catacombs brief. `docs/catacombs-art-brief.md` covers the rooms and
stairs, and `docs/catacombs-boss-art-brief.md` the nine bosses. This one covers
five small images the owner asked for on 2026-12-04.

Remember the owner's note from the boss brief: this is a ninja/shinobi game.

## Why these five

- **The Bell Wraith** is one of the mobs that walk a floor. In its fight it
  borrows the sprite of a Tower boss, so a player meets the same figure in two
  places. It needs its own.
- **The Shrine Keeper** heals each member once. On the floor it is drawn with
  the Hollow Gate's shrine prop, which is a shrine and not a person.
- **The chest** is the Hollow Gate's cavern chest, and an opened chest is the
  same picture dimmed.

The Bone Gambler is a card duel and shows no sprite, so it needs nothing.

## Files (5 images)

Open the stand-ins first and match how they are built.

| File | Size | Weight | Stand-in to match |
|---|---|---|---|
| `shinobij.client/public/underground/catacombs-bell-wraith-idle.webp` | 384 x 384, transparent | 50-80 KB | `catacombs-ash-palm-shinobi-idle.webp` |
| `shinobij.client/public/underground/catacombs-bell-wraith.webp` | 512 x 512, dark painted ground | 20-35 KB | `catacombs-ash-palm-shinobi.webp` |
| `shinobij.client/public/underground/catacombs-prop-keeper-v1.webp` | 256 x 256, transparent | 8-14 KB | `catacombs-prop-descend-v1.webp` |
| `shinobij.client/public/underground/catacombs-prop-chest-v1.webp` | 256 x 256, transparent | 8-12 KB | `cavern-prop-chest-v1.webp` |
| `shinobij.client/public/underground/catacombs-prop-chest-open-v1.webp` | 256 x 256, transparent | 8-12 KB | `cavern-prop-chest-v1.webp` |

Deliver them into `.ci-evidence/catacombs-art/` first, not into `public/`. The
owner reviews them at real game size before they enter the game.

## What each one is

**The Bell Wraith** (sprite and portrait). A dead shrine bell-ringer of the
Catacombs who still walks his round. A lean shinobi in a rotted grey burial
wrap and a deep hood, carrying a cracked bronze hand bell on a short chain in
one hand and a short blade in the other. Pale limestone dust on him, a faint
cold glow inside the hood where the face should be. He is a man-sized mob, not
a boss: no crown, no armour, nothing towering. The sprite is the whole figure,
standing, facing left as the stand-in does. It must read at 96 px tall. The
portrait is head and shoulders, the bell raised beside the hood.

**The Shrine Keeper** (floor prop). A small old shinobi monk kneeling at a
low stone lantern, hands folded, a plain travelling pack beside him. Calm and
alive, the one warm light in the Catacombs. Seen from the same three-quarter
view above as the stair props. It is drawn one tile tall, so the figure and
the lantern must be read as one shape at 64 px.

**The chest** (floor prop, closed and open). A low burial coffer of pale
limestone bound in dark iron, the kind a body's goods were sealed in. Closed:
lid down, an iron hasp. Open: the same coffer from the same view with the lid
thrown back and the inside empty and dark. The two must line up exactly, so
swapping one for the other does not move the coffer on its tile.

## Repaint of the chest (2026-12-05)

The owner looked at the first chest on a floor and said it should "look like a
treasure chest that [was] made for the room, not just thrown there". The first
one is a grey coffer at a low side angle with no shadow, sitting loose on a
warm sandstone floor seen from almost straight above. Repaint both files.

- **A treasure chest, set in place.** A heavy burial treasure chest of dark
  aged wood with bronze bands, corner caps and a bronze lock, on a low worn
  sandstone plinth one step high. The plinth is the same stone as the room's
  floor and wall trim, so the chest reads as built into the room. A few small
  offerings on the plinth (a clay lamp, a coin string) are welcome.
- **Match the room.** Open `.ci-evidence/catacombs/chromium-mobile-chest.png`
  for the floor it stands on. Same high camera as the floor (looking down
  steeply, lid mostly visible, a short front face), same warm lamp light, same
  sandstone palette. Paint a soft contact shadow under the plinth and the
  chest into the image.
- **Layout on the canvas.** 256 x 256, transparent. The plinth is centred and
  about 200 px wide. The chest sits on the back half of it, leaving the front
  edge of the plinth clear: a player stepping onto the tile stands there.
- **Open version.** Same plinth, same chest, same position; lid thrown back and
  a little gold light and a few coins inside. The two files must line up
  exactly.
- **Weight.** 8-14 KB each. Deliver to `.ci-evidence/catacombs-art/chest-v2/`
  as `catacombs-prop-chest-v1.webp` and `catacombs-prop-chest-open-v1.webp`,
  plus a PNG of each. Do not write into `public/`.

## Hard rules

- **Painted art only.** No flat vector shapes, no text and no UI marks.
- **Real transparency, or flat magenta.** If the generator cannot produce real
  transparency, paint on flat magenta (`#FF00FF`) so it can be keyed out. Never
  deliver a baked checkerboard.
- **Not the Hollow Gate.** The Hollow Gate is violet and bone. The Catacombs is
  older and plainer: pale limestone, dark iron, lamp light.
- **Original designs.** Do not base anything on an existing game, show or
  franchise.
- **Do not touch any other file.** In particular, leave the nine bosses and
  the player avatars alone.

## Review

Send the owner the Bell Wraith sprite alone first, with a view of it at real
size on PC and on mobile. Then the rest.

## How the art is wired (done by the Claude session, not by Codex)

- `shared/catacombs-mobs.ts`: the wraith's `visual` becomes
  `catacombs-bell-wraith`, which `battlefield-actor-art.ts` and
  `ai-fight-art.ts` already turn into the two files by name.
- `CatacombsScreen.tsx` draws the Keeper and the two chest props on their
  tiles.
- Each file, its size and its hash go into
  `shinobij.client/art-source/catacombs-art.json`.
