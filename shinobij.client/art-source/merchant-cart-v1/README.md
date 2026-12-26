# The merchant's horse and cart

The merchant run's cart, painted in the style of the new painted NPCs (their
merchant was the style reference). Two files are served from
`public/world-figures/cart/`, both named by content hash:

- `cart-*.webp`: the painted parts. The wagon and the horse's body in five views,
  a wheel, and loose horse legs. `src/lib/merchant-cart-art.ts` puts them
  together and moves them: each wheel turns by the distance rolled, and each hoof
  stays planted while it carries weight.
- `roads-*.json`: the middle of the painted road between every two exits of each
  sector he can cross, and up to each village gate. The cart, the messenger's
  couriers and the migrating herd all travel along these lines.

## Repacking the parts

`prompts/` holds the prompts. Paint with `../compact-v1/paint.py`, then run
`pack.py`. It prints the rectangles `merchant-cart-art.ts` needs.

## Tracing the roads again

**Do this whenever the world is repainted or its roads move.**
`shared/merchant-road.test.ts` fails when the lines no longer belong to the world
art and walk masks in the tree.

`python trace_roads.py REPO_ROOT EXITS_JSON OUT_DIR PROOF_DIR` needs numpy, scipy
and Pillow. `EXITS_JSON` is a list of `{ sector, art, exits: [[tile, destination], ...] }`
made from `sectorExits`, with a village's gate as one more `[approach, 0]`. Look at
every proof sheet it draws, then put the new file name in
`src/lib/merchant-cart-road.ts`.
