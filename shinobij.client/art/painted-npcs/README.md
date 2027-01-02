# World NPC artwork

The 72 original world appearances, 14 mission and event appearances and 30 Cinderhold residents use a shared painted movement style. The appearance key follows the costume. Dialogue, challenges and post duties still belong to the actor wearing it.

The [mission and event paintings](../mission-events/README.md) have their own combat batch, place registrations and delivery receipt. Their turn sheets live here. `sources.json` records the turn and likeness digests in `eventReferences`. The two hired guards and the buyer have new designs, so only their turn digests are present.

## Paintings

- `turns/<kind>.webp` holds five 200 × 216 cells, facing south, southeast, east, northeast and north. The artwork provides the head, clothing, insignia and gear. The indigo starter supplies the original arm, coat and boot movement. The per-pose landmarks and costume swatches are in `scripts/painted-npcs/registration.mjs` and `wardrobe.mjs`.
- `creatures/<kind>.webp` holds independent paintings for five views. Each row has one reference pose, eight walk and eight run cells at 144 × 144. The wraith uses four of its hovering poses at rest. The other four creatures use `rest/<kind>.webp` for blinks, breaths and changes of stance. Each row has four frames with the same paw contacts.
- `sources.json` records the user-supplied reference, the starter template, portrait bindings and the original image generation batches. Each character guide paired the existing standing figure with its portrait. The source portrait hash follows the game's registry. `displaySha256` records the displayed file where it differs. For a human batch, concatenate the shared prompt named by `template` with each row prefixed by a newline and `ROW `. The creature and room prompts are complete. The room guide used the new front poses.
- The normalized WebP paintings here are the rebuild inputs. The contact sheets, generated originals and review captures stay outside the build. Street residents share their standing files with the world map. The three high-resolution room paintings are under `public/coast-map/residents`. The matching gesture sheets load from `public/world-figures/room-gestures` when the character is on duty indoors. The seated pose moves the head and upper body while keeping the lap on the cushion.

## Rebuild

Run from the repository root with the locked dependencies installed.

```sh
node --import tsx scripts/painted-npcs/bake.mjs merchant tracker
node --import tsx scripts/generate-world-standing-figures.mjs . --only=starter-one --only=starter-two
node --import tsx scripts/bake-post-gestures.mjs
node --import tsx --test scripts/painted-npcs.test.mjs shinobij.client/src/lib/painted-npc.test.ts scripts/post-gestures.test.mjs
npm run build
```

Omit the costume names to rebuild every appearance. Check the measured size of the three delivered page sets against the receipt in `scripts/verify-dist.mjs` after an art edit. Recheck the room crop when editing the merchant or tracker.

The two starters have separate eight-direction sheets under `public/sector-starters`. Outdoor, indoor and journey views share these sheets. The standing generator takes the centred first pose from the movement sheet. Rebuild the gestures after changing the starters. Equipped player models keep their own artwork.

## Transparent sheets

For art review or use in an editor, export the entire cast to a separate directory. Append costume names to export a selection.

```sh
node --import tsx scripts/painted-npcs/export.mjs .ci-evidence/painted-npc-sheets
```

Each 2,000 × 1,000 PNG has 125 px square cells. Rows face south, southeast, east, northeast, north, northwest, west and southwest. The first eight columns walk and the last eight run. Use the foot position and frame ranges in `atlas.json` when importing a sheet. The game loads the smaller WebP pages directly.

## Runtime

A 144 px cell places the ground at (72, 139). A stationary actor loads only the small idle page. Walking and running share a separate page with eight columns and two rows per view. The data saver tier has 96 px movement cells at the same logical scale. The three westward views mirror their eastward counterparts with a half-cycle shift to keep the leading leg in phase. The game uses the same oriented cell for the sector and journey canvases. The standing figures and post gestures use the front view.

The dedicated roster test checks the immutable client build in a browser. From `shinobij.client`, set `SECTOR_MODEL_CINDERHOLD_QA=1` and run the following command.

```sh
npm run test:e2e -- -c playwright.sector-model-roster.config.ts --project=chromium-desktop --grep "completed NPC roster|Cinderhold presence"
```

The optional strict inventory check uses the independently staged portrait inventory. The separate player decoder checks require the corresponding staged objects.

## Projected rooms and weekly encounters

After changing either starter or the painted expedition cast, run these from the repository root.

```sh
node scripts/painted-npcs/expedition.mjs
node --import tsx --import ./scripts/test-asset-hooks.mjs --test shinobij.client/src/components/underground/actor-motion.test.ts
```

The rooms use a southwest strip and an uphill northwest strip. The 15 matching appearances reuse the detailed field art. Humanoid idle frames follow the near arm as the actor shifts weight. The four walk cells sample alternating steps from the eight-frame walk, and both starters keep the full run. The script updates the two art receipts and the cache key for each outfit. Check the exact shared walk size against the delivery receipt in `scripts/verify-dist.mjs`.

The five built-in weekly figures use cells 8 through 11 from their combat pages. Their stride follows ground distance. A custom figure keeps its own artwork. From the client directory, exercise the chase and both motion preferences with `npm run test:e2e -- -c playwright.weekly-model.config.ts`.

## Keeping the same character in combat

The combat importer reads the eastward run from the world sheet. After changing a starter or a resident, rebuild the corresponding action art too. Match the costume key in the source batch to the world key. The starter keys are `starter-one` for indigo and `starter-two` for the red dungeon outfit.

With the combat source archive unpacked at `combat-source/` in the repository root, run the following commands from that root.

```sh
node scripts/combat-motion/import.mjs combat-source/batch.json
node scripts/combat-motion/catalog.mjs
node --import tsx --import ./scripts/test-asset-hooks.mjs --test shinobij.client/src/lib/battlefield-motion.test.ts
```

This refreshes the starter fallback images, the action pages and their cache keys. Combat uses 160 px cells facing right and mirrors them for attacks to the left. Each starter has 40 cells, a resident has 20 and a dedicated combatant has 12. Check the pose order in `battlefield-poses.ts` when changing a page.

For a four-hex cast, check the hand seals and the release at 240 ms. The projectile should hit at 464 ms in an uncompressed replay. Health bars, hit numbers and recoil should change together. Keep targeting on the original tiles. Run the painted combat cases in `e2e/arena-authenticated.spec.ts` with both graphics settings after a timing change.

Equipped personal models use their own verified Vanguard, Jutsu, Healer and Travel pages. Each action has a separate source cell in `battlefield-model-poses.ts`. These pages face left, so the renderer turns them once before applying the battlefield facing. A delayed page joins the current pose at the current replay time. Missing pages fall back to the guard or the equipped still. The arena tests exercise late delivery and an invalid digest using public fixture artwork.

```sh
node --import tsx --test shinobij.client/src/lib/battlefield-model-poses.test.ts
cd shinobij.client
npm run test:e2e -- e2e/arena-authenticated.spec.ts --grep "painted combat"
```
