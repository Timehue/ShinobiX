# Codex art brief: the Catacombs bosses and title painting

The second Catacombs brief. `docs/catacombs-art-brief.md` covers the rooms,
passages and stairs. This one covers the nine bosses and the painting at the
top of the ready room.

The Catacombs is built and playable. Every floor holds two bosses, drawn at
random from the three that belong to its depth, so a party can split up.

**Status, 2026-12-04: all of this is painted and in the game.** The owner
steered the six later bosses in the Codex chat ("remember this is a
ninja/shinobi game") and had the Marrow Leech repainted as the Ash-Palm
Shinobi. The first three bosses were painted before that note and are
creatures, not shinobi; the owner ruled "Keep the monsters".

The owner reviews this art at real game size on PC and on mobile before it
enters the game.

## The nine bosses

Three depths, three bosses each. A boss must look like it belongs to the
palette of its depth (`gallery`, `charnel`, `deep` in the room brief), and its
signature move should be readable in how it is built.

### Upper galleries (floors 1 and 2, `gallery` palette)

| Boss id | Name | Signature move | What it is |
|---|---|---|---|
| `ossuary-warden` | The Ossuary Warden | Muster the Dead: its fallen guards rise again | The keeper of the upper galleries. A tall figure built of fitted bone and pale limestone, with bone guards beside it. Slow, and it shields itself. |
| `gravedigger` | The Gravedigger | Entomb: it pins the nearest fighter in place | A broad, stooped labourer of the dead with a long-handled grave spade and a coil of burial cloth, grave earth on everything. It is not a skeleton. |
| `shackled-abbot` | The Shackled Abbot | Grave Chain: it chains two fighters together | A gaunt monk in a rotted habit, bound in the heavy chains he was buried in, the loose ends in his hands. |

### Bone levels (floors 3 and 4, `charnel` palette)

| Boss id | Name | Signature move | What it is |
|---|---|---|---|
| `lamp-eater` | The Lamp Eater | Snuff the Lamps: the dark hurts anyone far from it | It hunts the bone levels and puts out the lamps. Lean and dark, with rust-red lamp light caught inside it. |
| `ash-palm-shinobi` | The Ash-Palm Shinobi | Ash Palm: he drains and heals from fighters beside him | A masked clan medic who drops into a low crouch and drains chakra through an ash-stained palm. |
| `hollow-choir` | The Hollow Choir | Sunder the Wards: its note breaks every shield | Several robed dead fused at the shoulder into one body, every mouth open in the same note. Reads as one figure, not a crowd. |

### The oldest vault (floor 5, `deep` palette)

| Boss id | Name | Signature move | What it is |
|---|---|---|---|
| `first-interred` | The First Interred | The Toll: a bell that hits harder each ring | The first body laid in the vault. Wrapped and armoured for burial, roots grown through it, the blue-green glow of Hollow Shard veins. |
| `pale-regent` | The Pale Regent | Death Mark: it marks one fighter for death | A tall ruler in white funeral dress and a plain crown, one hand raised to point. Still and cold, not monstrous. |
| `doorless-king` | The Doorless King | Grave Exchange: it swaps places with the farthest fighter | A king sealed in a vault with no door: stone has grown over half of him, and he carries a broken door slab as a shield. |

## Files (18 images)

Open the stand-ins first and match how they are built.

| File | Size | Weight | What it is |
|---|---|---|---|
| `shinobij.client/public/underground/catacombs-<id>-idle.webp` | 384 × 384, transparent | 50–80 KB | The fight sprite: the whole figure, standing, facing left as the stand-ins do. The same image stands on the boss's tile on the floor, drawn two tiles tall. |
| `shinobij.client/public/underground/catacombs-<id>.webp` | 512 × 512 | 20–35 KB | The portrait: head and shoulders on a dark painted ground, as `clan-boss-golem.webp` is. |

That is nine sprites and nine portraits, one pair for each boss id above.

The sprite must read at 96 px tall, which is how small it is on a phone
floor. If the generator cannot produce real transparency, paint the sprite on
flat magenta (`#FF00FF`) so it can be keyed out. Never deliver a baked
checkerboard.

## The ready-room painting (1 image)

| File | Size | Weight |
|---|---|---|
| `shinobij.client/public/underground/catacombs-title-v1.webp` | 1280 × 360 | 60–90 KB |

The way down: a stair cut into pale limestone under the Hollow Gate, burial
niches in the walls, one oil lamp. No figures and no text. It sits at the top
of the party card, 640 px wide on PC and the full card width on a phone, so
the middle third must hold the subject.

## Hard rules

- **Painted art only.** No flat vector shapes, no text and no UI marks.
- **Not the Clan Bosses or the Tower bosses.** A player who has fought those
  must see nine different creatures.
- **Nine silhouettes.** Two bosses share a floor, so each must be told from
  the others at 96 px by its outline alone.
- **Not the Hollow Gate.** The Hollow Gate is a ruined shrine in violet and
  bone. The Catacombs is older and plainer.
- **Original designs.** Do not base a boss on any existing game, show or
  franchise.

## Review

Send the owner the Ossuary Warden alone first: its sprite on a floor-1 room
and in a fight, and its portrait, at real size on PC and on mobile. Wait for
approval, then paint the others and the ready-room painting.

## How the art is wired

- The floor draws `/underground/catacombs-<id>-idle.webp` on the boss's tile
  (`bossArt` in `shinobij.client/src/features/catacombs/CatacombsScreen.tsx`).
- The fight is sealed with `visual: catacombs-<id>` (`api/catacombs/_bosses.ts`).
  `battlefield-actor-art.ts` turns that into the sprite and `ai-fight-art.ts`
  into the portrait, both by file name, so a new boss needs only its two files.
- The ready room shows `catacombs-title-v1.webp`.
- Every file, its size and its hash are in
  `shinobij.client/art-source/catacombs-art.json`; the asset gate in
  `scripts/verify-dist.mjs` credits exactly those bytes.
