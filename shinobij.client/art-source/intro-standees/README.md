# Intro standees (2026-12)

**Retired 2026-12-17.** The opening is now the owner's film for each starter
look, and the shrine stage is footage from it, so a painted figure no longer
stands in the scene. The files below are no longer shipped; this is a record.

Full-body painted figures for the two starter looks, shown standing in the
intro cinematic instead of the framed portrait card. Picked by
`introStandeeFor()` in `src/features/intro-cinematic/introPlayerScene.ts`;
a player with their own uploaded portrait keeps the portrait card.

| File | Look |
| --- | --- |
| `public/intro-standees/starter-one.webp` | navy jacket, black hair, headband tails |
| `public/intro-standees/starter-two.webp` | crimson armor, black ponytail |

## How they were made

1. Painted with Figma `generate_image` at 1024×1536 on a flat magenta
   (#FF00FF) background (Figma's own transparency comes out as a baked
   checkerboard, so it is never used). Prompts below.
2. Keyed with `key_magenta.py` (in this folder):
   `python key_magenta.py raw.png out.webp review.png`. It keys magenta to
   alpha, pulls magenta spill out of edge pixels, erodes the matte by one
   pixel, trims to the figure and scales to 900 px tall (WebP q88).
3. Checked on magenta AND on black (the review sheet) for fringe before use.

## Prompts

Shared tail for both: *"Painterly digital fantasy illustration, rich
brushwork, … dark moody palette. Background: plain solid flat pure magenta
(#FF00FF) chroma-key background, completely uniform, no shadow on the ground,
no floor, no gradient, no texture."*

**starter-one:** Full-body standing illustration of a young male ninja, head
to boots fully in frame with margin above the hair and below the feet,
three-quarter view facing slightly left, calm ready stance, weight on back
foot, arms relaxed at sides with hands loosely open. Spiky black hair, steel
forehead-protector headband with a plain plate and long dark navy tails, black
cloth mask over nose and mouth, determined brown eyes. Dark navy-blue
high-collared shinobi jacket with thin gold trim, layered navy armor plates on
shoulders, navy wrapped trousers, dark shin guards and tabi boots. No weapon in
hands, no symbols or logos. Cool moonlit rim light from the right, warm subtle
bounce light.

**starter-two:** Full-body standing illustration of a young female ninja, head
to boots fully in frame with margin above the hair and below the feet,
three-quarter view facing slightly left, calm ready stance, weight on back
foot, arms relaxed at sides with hands loosely open. Long black hair in a high
ponytail with loose strands, steel forehead-protector headband with a plain
plate, black cloth mask over nose and mouth, determined amber eyes.
Crimson-red lacquered chest armor and shoulder plates with thin gold trim over
a black high-collared bodysuit, crimson sash at the waist, black wrapped
trousers, crimson shin guards and dark tabi boots. No weapon in hands, no
symbols or logos. Warm lantern rim light from the right, ember tones.
