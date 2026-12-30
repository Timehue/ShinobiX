# Woodcutting art

Painted 2026-12-23 on the Higgsfield website (GPT Image 2.6 Sunburst, 2K) for
the woodcutting job and its Skysplit minigame
(`docs/plans/gear-schematics-plan.md`, Part A). The prompt of every render is in
`art-v1-provenance.json`.

## Runtime assets

| File | Size | Use |
| --- | --- | --- |
| `public/assets/woodcutting/skysplit-grove.webp` | 1200 × 800 | Skysplit backdrop and the Outpost Felling tab header |
| `public/assets/woodcutting/log-whole-v1.webp` | 480 × 116 | The log before its first split |
| `public/assets/woodcutting/log-half-v1.webp` | 480 × 95 | A half |
| `public/assets/woodcutting/log-quarter-v1.webp` | 480 × 66 | A quarter |
| `public/assets/woodcutting/log-billet-v1.webp` | 480 × 38 | A finished billet |
| `public/assets/woodcutting/log-knot-v1.webp` | 96 × 96 | The knot a swipe glances off |
| `public/assets/woodcutting/skysplit-ring-v1.webp` | 420 × 420 | The launch ring, and the faint mark it closes on |
| `public/assets/woodcutting/skysplit-slash-v1.webp` | 520 × 50 | The blade trail of a swipe |
| `public/assets/woodcutting/skysplit-chips-v1.webp` | 528 × 144 | Twelve chips, one to a cell, thrown when a piece is cut across the grain |
| `public/items/gather-timber-v1.webp` | 320 × 320 | Pine Timber, and the tree marker on the map |
| `public/items/gather-timber-fine-v1.webp` | 320 × 320 | Cedar Timber |
| `public/items/gather-timber-superior-v1.webp` | 320 × 320 | Ironwood Timber |
| `public/items/gather-timber-pristine-v1.webp` | 320 × 320 | Elderwood Timber |
| `public/items/tool-basic-felling-axe-v1.webp` | 320 × 320 | Basic Felling Axe |
| `public/items/tool-golden-felling-axe-v1.webp` | 320 × 320 | Golden Felling Axe |

All of it ships under the client size ceiling in `scripts/verify-dist.mjs`
(`maxWoodcuttingArtBytes`). Re-encoding any file larger means updating that
number.

## How the backdrop is framed

The render is 2048 × 1360. The backdrop is the crop `(49, 0, 1999, 1300)` scaled
to 1200 × 800, which puts the stump's top face at about 85% of the height. The
minigame rests the log with its underside at 88% (`SKYSPLIT_GROUND_Y`), so the
log sits on the stump. The middle and top are open sky on purpose: that is where
the pieces tumble and where the grain lines have to read.

## The log pieces

Every piece lies along x, left to right along the grain, because the canvas
turns each sprite to the scorer's angle (`skysplit-renderer.ts`). They are drawn
at the piece's length and keep their own proportions, so they are a little
slimmer than the hit area the scorer uses.

## The effects

Painted 2026-12-25 with Seedream 4.5 on the website's Unlimited mode (no
credits). The ring and the blade trail are pale brushwork on black, so their
brightness becomes their transparency. `cutout-effects.py` cuts all three.

- The ring sprite is centred on its painted circle. The middle of its band runs
  at 0.877 of half the sprite's width (`RING_BAND` in `skysplit-renderer.ts`).
  Changing the crop means changing that number, or the ring stops matching the
  moment the scorer counts as clean.
- The blade trail lies along x with its bright point on the right, where the
  swipe ends.
- The chips are cut from the painted burst, `skysplit-splinters-v1.webp` in this
  folder, by `split-chips.py`. The canvas throws each one on its own path and
  snaps the log sprite in two along a torn edge.
- The canvas still draws plain shapes if a sprite has not loaded.

## Cutting out

`cutout.py` in this folder. The log sheet came back with real transparency, so it
only needed splitting into its four objects. The icon sheet was asked for on flat
magenta and keyed there. Every cut-out was checked at 2× or more on magenta.
