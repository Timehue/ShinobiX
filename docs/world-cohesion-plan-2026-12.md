# Make the sectors read as one world (plan, 2026-12-17)

## What I looked at

- **Starter world models**: `starter-one` and `starter-two`, the painted player figures
  (`shinobij.client/src/data/sector-models/starter-*.json`; run sheets in the Codex
  worktree `.codex/worktrees/28a1`, branch `codex/painted-starter-two-28a1`).
- **Rill's raccoon**: the December 2026 model in Equip Model. It is an upright
  raccoon in red lacquered armour with gold trim, a fur collar and a ringed tail.
  It was painted in the same ink-and-gold style as the starters. The owner showed
  it in a screenshot. Its worker code is
  `workers/avatar-model/armored_raccoon.py`. Its full-size sheets are on the art
  host, not in this checkout. (The blue-coat "rill" sheets in `stocky-proof` are a
  different, older model, so ignore them.)
- **Sector art**: 73 mainland folders in `shinobij.client/public/sector-map/`
  (about 59 MB). They were rebuilt one at a time in the 12-05 to 12-09 pass (#225,
  #229).

## Why it doesn't read as one world

The figures have one clear look, and the raccoon has it too. They are dark ink-and-bronze, with deep red and gold, with strong contrast,
painted cloth and armour, a warm light from upper left, and saturated earth tones.

The sectors use at least three different looks:

| Sector | Look now |
|---|---|
| 15 Heartwood | Detailed painted game map with strong colour. This one is closest to the figures. |
| 36 Midlands | Pale and washed out, like a photo taken from the air. The figures would look pasted on. |
| 58 Cinder Foothills | Muddy grey-brown with soft noise and no clear light. |

Each sector was judged by itself, so each one is fine alone. But each was painted
with its own light, its own colours and its own amount of detail. Smooth borders
between sectors don't fix that. The eye still sees different paintings.

## What makes it read as one world (the rules every sector must follow)

1. **One light.** Sun from the upper left at the same angle everywhere, with
   shadows of the same length and colour.
2. **One way of painting.** Use the same brushwork and the same amount of detail
   as the figures. Nothing should look like a photo.
3. **One value range.** The ground stays a little darker and less saturated than
   the figures, so a player always stands out. The figures are the brightest thing
   in the picture.
4. **One master colour grade, with regional variation on top.** Each region (Ashen
   Leaf woods, Midlands, frost, Cinderhold ash) keeps its own colours, but they
   change gradually and sit inside one shared grade.
5. **Shared materials.** The same dirt road, stone, grass and water everywhere.
   Only the amount changes between regions.
6. **The same scale.** A doorway, a tree and a torii keep the same size compared
   with a figure in every sector.

## The steps, cheapest first

**Step 1: a shared colour grade, run by a script (no Higgsfield, costs nothing).**
Measure the starter figures and Heartwood, then build one colour table (a LUT) plus
a separate adjustment for each region. Bake it into every sector image file. This is
not a CSS filter, because the owner rule is no CSS over painted art. Roads,
buildings and walk masks stay exactly where they are, so no gameplay can break. This
step alone removes most of the "different paintings" feeling. Show a trial first:
36, 15 and 58 together, at real game size, on desktop and on phone.

**Step 2: repaint only the sectors that still look wrong, with Higgsfield.** Use
image-to-image. The sector's current painting goes in as the layout reference, and
the starter sheets plus Heartwood go in as style references (one call takes up to
14 references). Repaint the photo-looking and muddy sectors first. After every
image:
- Overlay the walk mask and the old painting to check for drift. AI moves roads
  and buildings by a few pixels, and then the mask no longer matches.
- Where a sector meets its neighbours, repaint the joins with a masked edit, so
  the borders still line up.

**Step 3: points of interest and set dressing, in the shared style.** This follows
the WORLD-PLACEMENT plan, with one headline place per sector.

The owner rules still apply: trial first, show real desktop and phone views, no
signboards, no CSS on painted art, and the size ceiling (trim before raising it).

## Model and production path (decided 2026-12-17, after two tests)

**Model: GPT Image 2.6 Sunburst, with the website's Unlimited switch on.**
- Run it in the owner's Chrome. Unlimited does not work through the connector
  (MCP/CLI).
- The site marks Sunburst and Flare as UNLIMITED. With the switch on, the button
  shows no price.
- Nano Banana 3 is not unlimited. It runs on a small allowance of free generations
  (9 were left before the test), so don't use it.
- The plan page says the unlimited models last 7 days, so the whole run has to fit
  inside that window.

Settings and limits:
- Output is 2048×2048. Quality shows Medium under Unlimited.
- Every reference image must be at least 300 px on its shortest side.
- Its width-to-height ratio must be between 0.4 and 2.5. The 8×2 run sheets were
  rearranged into 4×4 grids to fit.
- Unlimited jobs wait in a queue and take about 1-2 minutes each. The page shows
  nothing while a job is queued, so don't click Generate twice.

**Test results on sector 36.** Both Nano Banana 3 and Sunburst kept the layout
exactly: the roads, the stone ring, the rocks and the tree stayed in place. Both
painted it better than the current art. Both came out too bright and sunny to match
the figures, so the prompt needs a stronger push toward a dark, rich, ink-and-gold
look.

**Style master approved (owner, 2026-12-17): sector 36 "Variant A".** It is the
darker pass, made with the prompt in
`.ci-evidence/world-cohesion-trial/style-master-prompt-v2.txt`, and it is in the
owner's Higgsfield library, created 2026-12-17 20:30. The owner picked it over the
even darker Variant B because it has more detail. Every other sector uses it as
the shared style reference.

**Block-guide pipeline (trial 2026-12-17, after the owner shared a
block-out → painting → props reference).**

How it works:
- A script draws a gray block guide from the sector's real 12×12 walk mask
  (`shared/sector-floor-layout-data.json`):
  - the open ground,
  - the road cells,
  - the blocked cells, drawn as raised rock.
- The projection is the classic RPG 3/4 view. Ground tiles stay square and in
  place, so the walk grid does not change. That is why a true perspective view
  like the reference's (one vanishing point) can't be used: our sectors scroll
  as one continuous world, and a vanishing point would break at every edge.
- Sunburst paints the guide using Variant A for style and the current sector
  for content.

Result on sector 58:
- Real cliff height, light shafts and contact shadows, much closer to the
  reference.
- The rocks sit on the blocked cells and the main road matches.

Problems to fix:
- The roads come out as right angles, because the guide draws them as square
  cells. They should be drawn as smooth curves.
- It copied 36's stone ring from the style reference. The prompt must say
  "style only from image 2".
- One of the two tries lost the carved stone face.

Sheet: `.ci-evidence/world-cohesion-trial/sector-58-block-guide-compare.png`.

**How a sector is built today.** The rebuilt sectors are not one painting each.
They are made of 928 pieces (55 MB): 47 shared ground materials, about 330 large
paintings that belong to single sectors, and prop sprites. The game stacks these
pieces on top of each other. So "restyle the shared pieces once" is not enough, and
repainting all ~850 pieces one by one would drift apart.

**The efficient path (about 73 images plus retries, with no change to the game
engine):**
1. **Style master first.** Restyle one sector over and over until the owner
   approves it. That one approved image becomes the style reference for every
   other sector. One shared reference is what makes the sectors read as one world.
2. **Full-size input.** For each sector, render the full picture (ground plus
   props) at game resolution with the game's own renderer. Use that as image 1,
   not the 480 px preview.
3. **One call per sector.** Use image 1 plus the approved master plus Heartwood.
   Work ring by ring, so every border is painted next to a neighbour that is
   already done.
4. **Cut back into pieces.** Cut the restyled picture back into the existing
   pieces, using the current pieces' own outlines. The engine, the walk masks and
   the depth order stay the same.
5. **Final colour grade.** Run one shared colour grade (a LUT) over all outputs to
   even out drift between calls.
6. **Same gates as before.** The walk-mask overlay check, the size ceiling, and
   real desktop and phone views.

## What Higgsfield can and cannot do (checked 2026-12-17)

What I can do from here:
- Generate images from a text prompt, or from an image plus up to 14 reference
  images.
- Edit one part of an image with a mask (inpaint), and extend an image past its
  edges (outpaint).
- Upscale images.

What it cannot do on its own:
- Keep roads and buildings on the exact pixels where they were. I have to check
  every output.
- Make 73 tiles line up with each other automatically.
- Produce game-ready slices. Our scripts do the slicing, export and walk-mask
  check.

None of it runs in CI, and none of it is free.

## Budget (live numbers from the account, not from my notes)

- **67.25 credits** are left this month. My notes said 270 a month, so most of it
  has already been spent.
- **Unlimited generations show as not available right now** (`unlim.available:
  false`). My notes said Seedream and Flux.2 Pro were unlimited. The tool does not
  show that today, so check the plan page.
- Price per 2K image: Flux.2 Pro 1.5 credits, Seedream 5.5 1.5 credits, Nano
  Banana 2 2 credits.
- That buys about 33 to 45 images this month. That is enough for a trial and
  around 10 sectors with retries. It is not enough for all 73 sectors. This is why
  Step 1 (free) comes first, and Higgsfield is only for the sectors that still look
  wrong.
