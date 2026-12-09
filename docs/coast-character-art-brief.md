# Codex art brief: the coast characters, bosses and icons

**DRAFT, 2026-12-07. Not sent to Codex yet.** It goes once Codex has finished
the Saltstair work in `docs/coast-world-rebuild-waves-brief.md`. Nothing here
is admitted until the owner has seen it at real size.

`docs/coast-world-rebuild-waves-brief.md` covers the places: sites, floors and
hideout buildings. This brief covers everything else in the art list of
`docs/coast-of-exiles-plan.md` section 12: the people, the bosses, the crests,
the item icons and the trial emblems.

The game is a shinobi RPG. Every figure here is a shinobi, a soldier, a
smuggler or a beast keeper of the coast, not a monster, unless the table says
otherwise.

## 1. Scene portraits (2 new, 4 new poses)

These are the cut-outs that stand in coast quest scenes. Match the existing
ones in `shinobij.client/public/portraits/cinematic/coast/`. Open
`gate-captain-v1.webp` (Iwao) and `quay-defector-v1.webp` (Ukishi) first.

| File | Who | What they are |
|---|---|---|
| `coast/veil-gambler-v1.webp` | **Kakeya**, the Black Veil broker | A smuggler and gambler who keeps the Smugglers' Den at The Folded Cut (119). Easy, watchful, dice or tally sticks in one hand. Dark layered travelling clothes, a half veil pulled down below the chin. Not a noble and not a pirate. |
| `coast/seizure-captain-v1.webp` | **The seizure captain** of the Watch checkpoint at Reedwatch Rise (118) | The officer who takes smuggled freight. Plain Watch armour, a seizure tally on a cord, a long hooked staff for pulling cargo off a boat. The boss of The Folded Cut III. |
| `coast/gate-captain-v2.webp` | **Iwao**, Broken Banner broker | The same man as v1, after he stands down. No helmet, his gate captain's coat open, arms folded. He leads deserters now. |
| `coast/slip-boatwright-v2.webp` | **Urabe**, Iron Sovereigns broker | The same boatwright, now running the Forge Hall: leather apron, a smith's hammer, soot on the forearms. |
| `coast/trace-keeper-v2.webp` | **Ashigara**, Wild Ascendants broker | The same trace keeper, now at the Beast Sanctuary: a coil of soft lead in one hand, a young hound at the knee. |
| `coast/quay-defector-v2.webp` | **Ukishi**, Nameless broker | The same defector, now keeping the Hidden Archive: ink-stained hands, a bundle of struck-off rolls under one arm. |

A v2 must be recognisably the same face and build as its v1. Only the pose,
the clothes and what they hold change.

## 2. Expedition champions (5 portraits, 5 sprites)

Each of the five daily expeditions ends with a champion
(`shared/coast-expeditions.ts`). Today they fight as a stock silhouette (the
`visual` field). These give each one its own face and body.

| Champion id | Name | Expedition and sector | What they are |
|---|---|---|---|
| `relay-ford` | Sabaki of the Ford | Relay Ford, 113 | A ford keeper who fights for whoever pays. Light, quick, wet to the knee, two short blades and a toll purse. |
| `emptied-garrison` | Commander Tsurugi | Emptied Garrison, 107 | The officer who held this garrison when the war emptied it, and never stopped. Old full armour, kept polished, a long sword. |
| `antler-run` | Kojika the Stag Mask | Antler Run, 121 | A forest raider who wears the shrine's antlers as a crown and a carved stag mask. Wild, broad, heavy hooked spear. |
| `horned-rim-climb` | Iwakaze of the Rim | Horned Rim Climb, 131 | The tollkeeper of a high pass. Wind-scoured, wrapped against the cold, a sealing staff hung with rime charms. |
| `keelroot-descent` | Mother Nekko | Keelroot Descent, 147 | An old woman who has lived under the keelroot so long she says the tree answers her. Root-grown shawl, a bark mask, long fingers. Human, not a tree spirit. |

## 3. Warlord trial bosses (4 portraits, 4 sprites)

The trials and the Throne (`shared/coast-warlord-trials.ts`) are the hardest
fights on the coast. Each boss should look like it outranks every champion
above.

| Boss id | Name | Run and sector | What they are |
|---|---|---|---|
| `shattered-standard` | The Iron Marshal | The Shattered Standard, 143 | A marshal who led an army off this coast and kept its broken standard. Heavy black iron armour, the snapped standard pole carried as a weapon. |
| `nameless-hunt` | The Phantom Fang | The Nameless Hunt, 141 | A masked hunter who hunts whatever the bell names. Lean, pale wraps, a fang mask, a hunting bell at the belt. Fast, half seen. |
| `black-covenant` | The Dusk Arbiter | The Black Covenant, 145 | The judge of oaths sworn at a still pool. Long dusk-coloured robes, an oath scroll, storm light caught in one raised hand. |
| `throne-of-exiles` | The Warlord's Champion | The Throne of Exiles, 150 | The man who has sat in the throne so long the exiles think he is the warlord. Crowned helm, a great blade, a cloak of every banner he has taken. |

**Boss forms need no new art.** Their forms use the game's painted aura plates
(`api/quests/_coast-boss-forms.ts`), the same as the coast quest bosses.

## 4. Faction crests (5)

One crest for each faction in `shared/coast-factions.ts`. They are shown on
the broker's card, in the Coast journal and on the clan town banner.

| File | Faction | The mark |
|---|---|---|
| `coast-crest-banner-v1.webp` | Broken Banner | A torn war banner on a broken pole |
| `coast-crest-sovereigns-v1.webp` | Iron Sovereigns | A hammer across an anvil horn |
| `coast-crest-wild-v1.webp` | Wild Ascendants | A hound's head inside a ring of leash |
| `coast-crest-nameless-v1.webp` | The Nameless | A roll with its name struck through |
| `coast-crest-veil-v1.webp` | Black Veil | A pair of dice under a half veil |

Each crest is a painted emblem, like the coast badges. It is not a flat
vector logo, and it must read at 32 px.

## 5. Icons (1 currency, 7 goods)

| File | Item | What it is |
|---|---|---|
| `tide-coin-v1.webp` | Tide Coin | The coast's one shared currency: a worn bronze coin with a wave struck on it and a hole through the middle |
| `cartographers-seal-v1.webp` | Cartographer's Seal (Broken Banner) | A wax seal pressed on the corner of a folded chart |
| `illuminated-page-v1.webp` | Illuminated Page (The Nameless) | A single painted manuscript page |
| `fate-cord-v1.webp` | Fate Cord (Iron Sovereigns) | A braided red cord, knotted |
| `trait-cord-v1.webp` | Trait Cord (Wild Ascendants) | A braided cord with a beast tooth bead |
| `tracked-whistle-v1.webp` | Tracked Whistle (Wild Ascendants) | A bone hunting whistle on a thong |
| `blind-stock-v1.webp` | Blind Stock (Black Veil) | A sealed smuggler's crate, its marks scraped off |
| `rally-standard-v1.webp` | Rally Standard (Broken Banner) | A small rolled war standard on a short pole. *Not built yet; it waits on the Broken Banner shop step.* |

The goods ids match `COAST_SPECIALTY_GOODS` in
`shared/coast-broker-catalog.ts` without the faction prefix.

## 6. Trial emblems (4 badges) and the Regalia (5 icons)

Badges match the coast badges in `shinobij.client/public/badges/`
(`coast-crossing-war-v1.webp` and the rest).

| File | For |
|---|---|
| `badges/coast-trial-shattered-standard-v1.webp` | Clearing The Shattered Standard (title Standard Sunderer) |
| `badges/coast-trial-nameless-hunt-v1.webp` | Clearing The Nameless Hunt (title Bellward Hunter) |
| `badges/coast-trial-black-covenant-v1.webp` | Clearing The Black Covenant (title Oathless) |
| `badges/coast-throne-v1.webp` | Clearing the Throne of Exiles (title Conqueror of Exiles) |
| `items/warlords-regalia-fire-v1.webp` | Warlord's Regalia of Fire: a crown ring and a broken seal on a chain, the seal glowing ember red |
| `items/warlords-regalia-water-v1.webp` | The same crown ring and chain, the seal deep sea blue |
| `items/warlords-regalia-wind-v1.webp` | The same, the seal pale green with a wind-cut edge |
| `items/warlords-regalia-earth-v1.webp` | The same, the seal brown stone with ochre veins |
| `items/warlords-regalia-lightning-v1.webp` | The same, the seal violet-white with a crackle line |

**OWNER 2026-12-08:** there is one Regalia for each element, each giving +15% damage of that element against PvE enemies, and a player can earn all five. The five share one design and differ only in the seal's colour and mark, so they read as a set. Each must be its own painted file: the relic art test fails on shared or identical images. Inventory icons are at least 256 px square on transparency, like the other relics in `shinobij.client/public/items/`.

## 7. Hill and depot markers

These are painted ground plates for King of the Hill on The High Sill (110) and
the rematch depots. Paint them as part of the waves brief's sector work, not
here, so they sit on the same painted ground.

## Files

| Kind | Path | Size | Weight |
|---|---|---|---|
| Scene portrait | `shinobij.client/public/portraits/cinematic/coast/<file>` | 733 × 1100, transparent | about 100 KB |
| Fight sprite | `shinobij.client/public/coast/bosses/coast-boss-<id>-idle.webp` | 384 × 384, transparent, facing left | 50–80 KB |
| Fight portrait | `shinobij.client/public/coast/bosses/coast-boss-<id>.webp` | 512 × 512 on a dark painted ground | 20–35 KB |
| Crest, icon | `shinobij.client/public/coast/icons/<file>` | 128 × 128, transparent | 8–15 KB |
| Badge | `shinobij.client/public/badges/<file>` | 256 × 256 | about 25 KB |

That is 6 scene portraits, 9 sprites, 9 fight portraits, 5 crests, 8 icons,
4 badges and 1 relic icon: 42 images.

The sprite must read at 96 px tall. If the generator cannot produce real
transparency, paint on flat magenta (`#FF00FF`) so it can be keyed out.
**Never deliver a baked checkerboard.**

**Size.** The client bundle is close to its cap. These images are served
files, not bundle code, but each is still credited by byte in the asset
gate. The owner sees the total bytes before anything is admitted.

## Hard rules

- **Painted art only.** No flat vector shapes, no text and no UI marks.
- **Original designs.** Do not base a figure, crest or icon on any existing
  game, show or franchise.
- **Shinobi world.** These are people of a shinobi coast. No western knights,
  no pirates and no fantasy elves.
- **Nine silhouettes.** The five champions and four trial bosses must each be
  told apart from the others by outline alone at 96 px.
- **Not the Catacombs and not the Tower bosses.** A player who has fought
  those must see new figures.
- **A v2 keeps its face.** The four broker poses are the same people as their
  v1 portraits.

## Review

Send the owner one piece of each kind first: Kakeya's scene portrait, Commander
Tsurugi's sprite and portrait, the Tide Coin icon and the Broken Banner crest.
Show them in the game at real size on PC and on mobile, not as a zoomed sheet.
Wait for approval, then paint the rest.

## How the art is wired

- **Scene portraits.** `shared/coast-cast-portraits.ts` maps a cast id to
  `/portraits/cinematic/coast/<id>-v<rev>.webp`. Kakeya (`veil-gambler`) and
  the seizure captain (`seizure-captain`) are added to `COAST_CAST_NAMES` with
  The Folded Cut. The broker poses need a second, broker-only lookup, because
  the quest scenes keep using v1.
- **Champions and trial bosses.** The fight takes its look from the foe's
  `visual`. Each champion's and trial boss's `visual` becomes
  `coast-boss-<id>`, and `shinobij.client/src/lib/battlefield-actor-art.ts`
  gets one line, like the Catacombs one: `coast-boss-` →
  `/coast/bosses/${id}-idle.webp`.
  `ai-fight-art.ts` gets the portrait the same way.
- **Crests, icons, badges.** They are wired with the screens that show them: the
  broker card, the Coast journal, the travelling shop and the title list.
- **Asset gate.** Every file, its size and its hash are listed in a new
  `shinobij.client/art-source/coast-character-art.json`, which
  `scripts/verify-dist.mjs` credits, as `catacombs-art.json` is.
- Work on a local branch only. Do not push.
