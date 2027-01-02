# Mission and world event artwork

Use the [painted cast](../painted-npcs/README.md) for field movement and the registered paintings here for battle and changes on the map. All authoring plates stay outside the client build.

## Sources

The field roster is the set of keys under `eventReferences` in `../painted-npcs/sources.json`. Each outfit has five painted views. The two six-cell strips `dispatch-kit.webp` and `traveller-kit.webp`, and the three-cell strip `sentry-keys.webp`, hold small belt details at 32 px per cell. The sentry's keys come from his own turn sheet. Equipment sits behind the swinging forearm.

The profile and diagonal walks use `scripts/painted-npcs/footing.mjs`. The map moves 48.9 px per cycle at the 144 px pose scale. The nearer leg passes over the planted boot. Check both half-cycles against the same road contact at each resolution, including the mirrored western views.

`combat/batch.json` lists the rows in each pair of six-column plates. Each cell is 192 px square. The first plate holds guard, crouch, punch, palms, recoil and fall. The second adds overhead, slam, knee, kick, seal and kneel. For Kurogane the last four cells are strides. The resident run comes from the eastward field row. The three changes of gear use the short combat layout. Their stills have a common foot line at y = 369.

`places/` includes the two original map cutouts alongside their change paintings. The bake keeps their canvas dimensions and registers the foreground gate and the marker stones. The gate swings open only in the ruin. The tent and roadside stand are independent cutouts. Keep all seven new sites in `shared/world-gesture-exclusions.json`. A place has no articulated body.

`sources.json` records the painting prompts, guide digests and normalized source files. The four field turn batches are recorded with the rest of the cast. The guard offsets are measured from the upper left of the unscaled wagon painting. The loose RGB cutouts use a pure green key. They are authoring inputs for the cart packer. The separate stopped wagon uses the original wheel painting at the packed scale.

## Rebuild

From the repository root, with the locked dependencies installed, run the following commands in order. The field bake rebuilds all field costumes, the standing revision and post gestures. To work on one costume, append its key.

```sh
node scripts/mission-events/places.mjs
node --import tsx scripts/painted-npcs/bake.mjs
node scripts/painted-npcs/expedition.mjs
node scripts/combat-motion/import.mjs shinobij.client/art/mission-events/combat/batch.json
node scripts/combat-motion/catalog.mjs
node scripts/mission-events/receipt.mjs
```

The portraits, cropped combat stills, cart still, cards, icons and cellar props are finished WebPs. The receipt hashes them together with the new standing figures, gestures, places and sentry clips. It does not re-encode them. Check the field, combat and mission byte totals in `scripts/verify-dist.mjs` after an art change.

```sh
node --import tsx --import ./scripts/test-asset-hooks.mjs --test scripts/mission-events/art.test.mjs scripts/painted-npcs.test.mjs scripts/painted-npcs/event-fit.test.mjs scripts/post-gestures.test.mjs shinobij.client/src/lib/painted-npc.test.ts shinobij.client/src/lib/battlefield-motion.test.ts shinobij.client/src/components/underground/actor-motion.test.ts
npm run build
```

Review moving arms at the shoulder, then step through the plant, pass and push of both legs at 144 px and 96 px. Inspect the idle and step strips over the stone floor. The sentry uses the walk half of the field atlas even when pursuing a target. The two chalk cells are already projected. Rotate each by half a turn for the opposite direction.
