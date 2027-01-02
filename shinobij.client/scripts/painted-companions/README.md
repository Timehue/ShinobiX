# Painted companions

Each of the 161 form IDs resolves to one animal in `catalog.mjs`. The full and
battle meshes share a skeleton and the plates in
`art-source/painted-companions/plates/`. The smaller mesh thins the fur and
reduces cross sections. Its bone names and attachment points stay the same.

The files in `public/pet-models/` supply the signed animation banks. The Vite
build, dev server and pet QA fixtures use `delivery.mjs` to assemble each
requested GLB. A plain file server pointed at `public/` will show the earlier
bodies. Use the client build to inspect the shipped assets. The cache under
`node_modules/.cache/painted-companions/` is disposable.

The production build stores each reviewed model as a single `.glb.gz` file.
Use the game server or Vite preview for the built client. Both serve the
versioned `.glb` URLs and negotiate compression with the browser.
`npm run verify:dist` expands the shipped files and checks their geometry,
paint and animation fingerprints against the reviewed versions.

## Motion and paint

* Give a new body an animal-specific skeleton, skin weights, painted plate and
  motion family. Drive each hinge from its parent. Keep paws, tails and flight
  feathers attached through the entire stride.
* `bank.mjs` checks the source after `stripTechniqueTakes` and hashes the sampler
  bytes, formats, targets and channels for both the core and complete animation
  banks. The new tracks are `trail_idle`, `trail_walk`, `trail_gallop` and
  `greeting`. `companionAnimations` selects the travel takes at runtime.
* The travel clips include secondary joint rotation. Battle reactions use
  `pet-secondary-motion.ts` after the animation mixer. Restore the previous pose
  before sampling the next frame so rotations cannot accumulate.
* A field sheet has eight columns and 24 rows. Each direction has an idle,
  walk and run row, starting at south and turning towards east in 45° steps.
  Each of the 192 cells uses the same scale. The clock comes from the rig.

## Review a change

From the repository root, render a candidate and inspect both mesh sizes.
Replace the sample ID with any list of species. These commands write local
captures under `.ci-evidence/companions/<id>/`. Keep the previous review in a
separate local folder if it is needed for comparison.

```sh
node --import tsx shinobij.client/scripts/bake-painted-pets.mts rare-36 --proof --faces --compare
node --import tsx shinobij.client/scripts/painted-companions/review-deck.mjs rare-36
```

Open `dual-review.webp` and both contact sheets. Inspect each of the eight
walk and run frames per direction, then the eight head views, action sheets
and transitions. Use the raw 192 px cells for close inspection of a flagged
island. Wind and spark tips can cross a transparent pixel. Check the actual
attachment. Correct the sculpt, skin or movement at the source and repeat the
render if needed.

`candidate.json` records hashes and possible issues. Only after visual review
put its `hashes` and `delivery` in that form's entry in
`.ci-evidence/pet-pilot/inspections.json` with separate `notes`, `distance`,
`observedAt` and `distanceAt` fields. The times are ISO timestamps. Keep
unrelated entries intact.

## Rebuild the art

The model publication step checks the entire reviewed inventory, measures the
inspector camera and updates the shared cache revision. Use the preview flags
to render the small sizes into `.ci-evidence/pet-export/`.

```sh
node --import tsx shinobij.client/scripts/publish-painted-pets.mts --write
node shinobij.client/scripts/generate-warfront-pet-lods.mjs --manifest-only
node --import tsx shinobij.client/scripts/export-painted-pets.mts --field --cutouts --compare-models --preview
node --import tsx shinobij.client/scripts/generate-warfront-pet-impostors.mjs --capture-front --preview
node --import tsx shinobij.client/scripts/generate-warfront-pet-impostors.mjs --preview
```

The scenic cards are ink illustrations. The model views in
`.ci-evidence/pet-export/model-comparisons/` only help with visual review.
Keep the five transparent Academy speakers in `public/academy-companions/`
independent of the combat cutouts and scenic cards.

Inspect each full illustration against the original identity and the current
model. Check gear, anatomy, habitat and markings. Archive identity references
before changing their live paths. For a complete collection, stage the reviewed
`production.json`, masters and output paths below
`.ci-evidence/pet-export/illustrations/`. Record each pair with
`illustrationProof` from `scripts/lib/painted-portraits.mjs`. Include
`sourceSha256`, `outputSha256`, `identity` (the pair's `identitySha256`),
`reviewedAt`, `quality` and `symbols` per ID in
`.ci-evidence/pet-pilot/card-notes.json`. For a single revision, use
`accept`, then `record-reviews` with `id`, `notes` and `identity` (the
comparison notes), then `record-symbol-reviews` with `id` and `notes`.

Inspect all guard cutouts, idle poses, field sheets, Rally poses, capture
frames and Warfront frames. The corresponding `auxiliary-inspections.json`
entries carry the reviewed hashes for `atlas`, `capture`, `idle`, `guard`,
`field`, `rally`, the review page hashes, renderer fingerprint, notes and
time. A renderer change requires another review of its output.

```sh
node --import tsx scripts/pet-portrait-production.mjs archive-references
node --import tsx scripts/pet-portrait-production.mjs publish-illustrations --write
node --import tsx shinobij.client/scripts/export-painted-pets.mts --field --cutouts --write
node --import tsx shinobij.client/scripts/generate-warfront-pet-impostors.mjs --capture-front
node --import tsx shinobij.client/scripts/generate-warfront-pet-impostors.mjs
node --import tsx scripts/pet-portrait-production.mjs audit
node --import tsx shinobij.client/scripts/record-painted-pet-reviews.mjs --write
npm --prefix shinobij.client run check:pet-shape-review -- --verify-evidence
```

Commit the inputs, production records, delivered WebPs and the single review
receipt. Captures remain local. A clean checkout can run
`npm --prefix shinobij.client run check:pet-shape-review` without them. The
check regenerates both GLBs and verifies every recorded fingerprint.
