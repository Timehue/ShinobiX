# Epic armor in the ryo shop (owner ruling 2026-11-29)

## Why

The full-game audit (E7, `docs/full-game-audit-2026-11-29.md`) found that ryo gear stops before the mid game. The ryo shop sells armor only up to Rare, which the item level gate enforces at level 30 (`shared/item-level-gate.ts`). Weapons go up to Epic, enforced at level 50. Everything from level 65 up costs Fate Shards. Ryo income keeps climbing past that point, to about 25,000 a day at level 50 and 35,000 at level 75 and above (estimates from the faucet formulas, before passive income). The owner chose two new ryo sinks: Epic armor in the ryo shop, and jutsu lessons from level 30 to 40 bought with ryo. The jutsu lessons shipped on 2026-11-29. This document is the armor half.

## The items (owner-approved numbers)

There are four pieces, one for each slot the ryo shop already sells. The shop has no feet armor below Legendary.

| id | Name | Slot | Authored cost | Shelf price (×75) | Stats |
|---|---|---|---|---|---|
| `epic-war-helm` | Tempered War Helm | head | 600 | 45,000 | +25 to all eight offense and defense stats |
| `epic-war-cuirass` | Tempered War Cuirass | body | 730 | 54,750 | +25 to all eight |
| `epic-war-obi` | Tempered War Obi | waist | 620 | 46,500 | +25 to all eight |
| `epic-war-greaves` | Tempered War Greaves | legs | 660 | 49,500 | +25 to all eight |

- `rarity: "epic"`, authored `levelReq: 25`. The rarity ladder enforces level 50, the same as Epic weapons.
- `armorQuality: "Elite"`, the existing armor tier between Rare and Legendary. Armor quality sets damage reduction per piece: Rare gives 5%, Elite 6% and Legendary 7% (`api/pvp/_multipliers.ts`). "Epic" is not an armor quality, so it would have given 0%.
- No set passive. Legendary sets stay the top tier at +30 with a passive.
- A full set costs about 196,000 ryo, roughly 8 days of level-50 income.
- Like every shop item, the pieces sell back from their pre-scale `saleBasis` (`shared/shop-pricing.ts`), so buying and selling cannot print ryo.

## Status: shipped 2026-11-29

Codex painted the four icons (`shinobij.client/public/items/shop-epic-war-*-v1.webp`). The owner approved them beside the Rare and Legendary pieces, and the items are now in `starter-items.ts` and the regenerated server catalog. To make room in the bundle, the 24 standard armor pieces now build their identical eight-stat bonuses with an `allStats(n)` helper. The generated catalog shows the values are unchanged. Epic armor has no gear steps and no craft recipe. The owner ruled on 2026-11-29 that it stays shop-only.

## Why the items were not added before the art (historical)

The owner rule is that new art must be painted. These four pieces have no art yet. Adding the items also reaches more systems than the shop, because several of them iterate the whole catalog:

- gear steps (`-sN` ids, `shared/gear-steps.ts`)
- crafting recipes (`shared/crafting-recipes.ts`)
- the NPC village roster generator (`scripts/gen-npc-village-roster.mts`)
- the PvP balance sims (`scripts/pvp-level-balance-sim.ts`)
- the generated server catalog (`api/pvp/_item-catalog.ts`)

So the items, the art and the price land in one change. When the art is ready:

1. Add the four rows to `shinobij.client/src/data/starter-items.ts`, under the Rare piece for each slot.
2. Regenerate the server catalog with `node --import tsx scripts/item-catalog-gen.mjs`.
3. Decide with the owner whether Epic armor gets gear steps and a craft recipe. Rare armor has both today; Epic weapons have steps.
4. Run `npm test`, then the two e2e suites (the Shop and Inventory screens change).

## Codex art brief

Paint four inventory icons in the style of the existing Rare shop armor: `shinobij.client/public/items/shop-iron-kabuto-v2.webp`, `shop-rare-chest-plate-v2.webp`, `shop-chain-obi-v2.webp` and `shop-rare-greaves-v2.webp`. Match their size, framing, lighting and background treatment exactly.

- **The set.** "Tempered War" is field armor for a seasoned shinobi: dark blued steel plates laced with deep red cord, brass rivets, and worn leather beneath. It should read clearly as a step above the Rare pieces (more plates, finer lacing) and clearly below the Legendary sets (no glow, no magic, no ornament motifs).
- **Pieces.** A helm with a short neck guard, a cuirass with layered chest plates, a wide armored obi, and a pair of greaves with knee plates.
- **Output.** `shop-epic-war-helm-v1.webp`, `shop-epic-war-cuirass-v1.webp`, `shop-epic-war-obi-v1.webp` and `shop-epic-war-greaves-v1.webp` in `shinobij.client/public/items/`, at the same pixel size and file weight as the Rare icons.
- **Rules.**
  - Painted, not vector or CSS.
  - No text, logos or watermarks.
  - No baked checkerboard: render on the same background treatment the Rare icons use.
- **Review.** Show the owner the four icons beside the Rare and Legendary pieces at actual inventory size before they are added.
