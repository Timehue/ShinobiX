# The merchant's horse and cart

The merchant run's cart, painted in the style of the new painted NPCs (their
merchant was the style reference). Three files are served from
`public/world-figures/cart/`. The first two are named by content hash:

- `cart-*.webp`: the painted parts. The wagon and the horse's body in five views,
  a wheel, and loose horse legs. `src/lib/merchant-cart-art.ts` puts them
  together and moves them: each wheel turns by the distance rolled, and each hoof
  stays planted while it carries weight.
- `roads-*.json`: the middle of the painted road between every two exits of each
  sector he can cross, and up to each village gate. The cart, the messenger's
  couriers and the migrating herd all travel along these lines.
- `cart-robbed.webp`: the empty wagon left on the road after a robbery, one still
  picture with no moving parts.

## Repacking the parts

`prompts/` holds the prompts. Paint with `../compact-v1/paint.py`, then run
`pack.py`. It prints the rectangles `merchant-cart-art.ts` needs.

The guard on the wagon comes from `roll-guard-*.png`, which are painted on a plain
ground. `pack.py` wants them cut out, under the same names, beside the other
paintings. The one seen from behind is not packed: his legs hang the wrong way,
and the load would hide him anyway.

## Tracing the roads again

**Do this whenever the world is repainted or its roads move.**
`shared/merchant-road.test.ts` fails when the lines no longer belong to the world
art and walk masks in the tree.

`python trace_roads.py REPO_ROOT EXITS_JSON OUT_DIR PROOF_DIR` needs numpy, scipy
and Pillow. `EXITS_JSON` is a list of `{ sector, art, exits: [[tile, destination], ...] }`
made from `sectorExits`, with a village's gate as one more `[approach, 0]`. Look at
every proof sheet it draws. The four village sectors and three sectors of standing stones
are set by hand in `BY_HAND`, because the walls and stones cover the walk mask's road:
move those turns if their paint moves. Last, then put the new file name in
`src/lib/merchant-cart-road.ts`.
