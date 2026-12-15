# Codex brief: coast goods icons and the Tide Coin

Written by Claude, 2026-12-08, for the Coast of Exiles (`docs/coast-of-exiles-plan.md`).

## Part 1: confirm the coast is laid out as the game needs it

Claude checked `codex/coast-wave-5-saltstair` (13f281835a), which carries Waves 2, 3
and 4. Every site the game code opens is there with the role it expects:

- Hideouts, role `Faction hideout`, one floor with four stations each:
  `saltstair-hideout-101`, `-104`, `-109`, `brackwater-hideout-116`, `-119`.
- `brackwater-checkpoint-118`, role `Freight checkpoint`.
- Expedition gates, role `Expedition gate`, three act floors each:
  `saltstair-gate-107` (requires `crossing-war-1`), `brackwater-gate-113`,
  `briarwood-gate-121`, `whitecrown-gate-131`, `hushcrown-gate-147`.
- Tide Run sites, role `Tide Run site`: `brackwater-camp-117`, `brackwater-slip-111`.
- Hill markers, role `Hill marker`: `saltstair-hill-110-a`, `-b`, `-c`.
- Trials, role `Warlord trial`: `hushcrown-trial-141`, `-143`, `-145`;
  `hushcrown-throne-150`, role `Warlord throne`.
- `shinobij.client/public/coast-map/markers/rematch-depot-v1.webp`.

Please confirm in your reply, without changing anything:
1. Wave 5 keeps every id, role, approach tile and footprint above (diff
   `shared/coast-world.json` against `codex/coast-wave-4` for these ids).
2. Which branch should land first, and whether Waves 2 to 5 land as one or one by one.

## Part 2: paint the icons that do not exist yet

Seven icons. Nothing for these exists anywhere in the repo, so the broker shows
these rows as text with no picture.

| File (under `shinobij.client/public/items/coast/`) | What it is | What it is used for in the game |
|---|---|---|
| `cartographers-seal.webp` | A wax seal pressed on a folded coast chart | Broken Banner good. Shows the next act's fights on an expedition. |
| `illuminated-page.webp` | A single painted manuscript page, gilt edge | Nameless good. The expedition shrine offers one more blessing. |
| `fate-cord.webp` | A braided iron-grey cord with a small forged knot | Iron Sovereigns good. Fixes how many tags a named weapon rolls. |
| `trait-cord.webp` | A braided cord of fur and leather with a bone bead | Wild Ascendants good. Carries one parent's trait to a bred egg. |
| `tracked-whistle.webp` | A carved bone hunting whistle on a thong | Wild Ascendants good. Marks a wild beast's trail. |
| `blind-stock.webp` | A sealed, unmarked crate bound with black cord | Black Veil good. A crate with one random good inside. |
| `tide-coin.webp` | One coin: dark bronze, a wave stamped on its face | The coast currency, shown beside a Tide Coin count. |

Rules:
- Match the existing item icons: 256x256 WebP, painted, the object alone on a
  transparent background, lit from the upper left, like
  `shinobij.client/public/items/relic-conquerors-war-seal.webp` (22,318 B). The
  item folder averages about 18 KB a file; stay near that.
- Painted art only. No text, letters, numbers or faction names on the object.
  No modern objects (no striped tape, printed labels or zips).
- Each icon must read at 44x44, which is how big the broker draws it. Check that
  before you stop.
- Work on a new local branch from `main`, named `codex/coast-goods-icons`. Commit
  only the seven files. Do not touch code, `coast-world.json` or other art.
- Report each file's bytes and the total, and whether `npm run verify:dist`
  (runtime asset ceiling) still passes. If it does not, stop and say by how much.
- Show all seven side by side at 256 and at 44, beside two existing item icons, then
  stop for the owner. No push, merge or deploy.

Claude wires them into the broker, the Tide Coin counts and the inventory after they land.
