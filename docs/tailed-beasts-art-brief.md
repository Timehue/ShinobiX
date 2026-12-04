# Codex art brief: the nine tailed beasts

Phase 4 of `docs/clan-objectives-plan.md`. The owner ruled on 2026-12-02 that
there are nine distinct beasts, from one tail to nine tails, and each gets its
own painted art. No beast joins the weekly Clan Boss rotation until its art is
painted and the owner has reviewed it.

The beast data (names, elements, rage forms) is in `shared/tailed-beasts.ts`.
The file paths below come from `tailedBeastArt()` in that file. Do not rename
them.

## Style

Match the existing Clan Boss art exactly:

- **Portrait:** `shinobij.client/src/assets/clan-boss/clan-boss-leviathan.webp`
  and `clan-boss-oni.webp`. These are painted creatures in a dark, moody scene.
  Each has one strong accent colour that comes from its element, a glowing eye,
  and a clear silhouette that reads at thumbnail size.
- **Sprite:** `shinobij.client/src/assets/combat-actors/bosses/clan-boss-leviathan-idle.webp`.
  It is the same creature as the portrait, cut out cleanly on a transparent
  background, posed for the battlefield and filling the frame.
- **Rage forms:** `shinobij.client/public/portraits/towers/forms/regent-storm-hermit.webp`
  and `shinobij.client/public/combat-actors/forms/regent-storm-hermit-idle.webp`.
  A rage form is the same beast as its base art, plainly recognisable, but
  transformed: brighter accent, flared or burning features, and an aura.

Hard rules:

- **Painted art only.** No flat vector shapes and no text in the image.
- **Tails are counted.** Each beast shows exactly its number of tails, and
  they must be countable in both the portrait and the sprite. This is how
  players tell the beasts apart.
- **Original designs.** Do not base a beast on any existing game, show or
  franchise. The animals below were chosen to avoid that.
- **More tails, more menace.** Size, scale and threat should rise from one
  tail to nine, so the nine-tails reads as the apex.

## Files (36 images)

For each beast, produce these four files:

| File | Size | Background | Weight |
|---|---|---|---|
| `shinobij.client/public/portraits/towers/beasts/<id>.webp` | 512×512 | painted scene | 15–55 KB |
| `shinobij.client/public/combat-actors/beasts/<id>-idle.webp` | 384×384 | transparent | 30–75 KB |
| `shinobij.client/public/portraits/towers/beasts/<id>-rage.webp` | 512×512 | painted scene | 15–55 KB |
| `shinobij.client/public/combat-actors/beasts/<id>-rage-idle.webp` | 384×384 | transparent | 30–75 KB |

If the generator cannot produce real transparency, paint the sprite on flat
magenta (`#FF00FF`) so it can be keyed out. Never deliver a baked
checkerboard.

## The beasts

| Tails | id | Name | What it is | Element / accent | Scene | Rage form |
|---|---|---|---|---|---|---|
| 1 | `ashmane-stag` | Ashmane | A stag of smouldering ash; ember-lit antlers | Fire / orange-red embers | Volcanic forest | Ashmane Ablaze: antlers and mane fully aflame |
| 2 | `thornhide-boar` | Thornhide | A boar armoured in briar and bark | Earth / moss green | Deep forest | Thornhide Uprooted: thorns erupt, roots trail behind |
| 3 | `mirewing-heron` | Mirewing | A heron of the black marsh, wings dripping mire | Water / teal | Night marsh | Mirewing Unfurled: wings spread wide, rain of black water |
| 4 | `galeblade-mantis` | Galeblade | A mantis with wind-honed scythe arms | Wind / pale jade | Ruined plaza | Galeblade Whirlwind: blades blurred in a cyclone |
| 5 | `rimehorn-ram` | Rimehorn | A ram of glacier ice with spiralled horns | Water (ice) / icy blue | Snowfield | Rimehorn Avalanche: cracked ice armour, snow storm |
| 6 | `gloomcoil-serpent` | Gloomcoil | A coiled serpent of the deep shadow | Earth / violet | Shadow ruins | Gloomcoil Shed: shedding skin, moonlit violet glow |
| 7 | `thunderveil-owl` | Thunderveil | An owl that nests in storm clouds | Lightning / electric yellow | Storm sky over a plaza | Thunderveil Ascendant: lightning crown, wings of storm |
| 8 | `ironpelt-bear` | Ironpelt | A bear with a hide of forged iron plates | Earth / forge orange on dark steel | Volcanic forge | Ironpelt Molten: plates glowing molten at the seams |
| 9 | `eclipse-wolf` | Eclipsefang | A wolf that swallows the light | Fire / black flame with a corona rim | Shadowed eclipse | Eclipsefang Totality: an eclipse halo, tails of black fire |

## Review

Before batch work, send the owner one beast with all four images, at real game
size on PC and on mobile. Wait for approval, then do the other eight. The owner
reviews every beast before it enters the game.

## When the art lands

In the same change that adds the images:

1. Add `beast-<id>` enemy templates (`api/towers/_enemy-templates.ts`), with
   `visual` keys, portraits (`src/lib/tower-art-manifest.ts`) and battlefield
   sprites (`src/lib/battlefield-actor-art.ts`).
2. Register `tailedBeastFloor(...)` in `getFloor` and `tailedBeastRagePlan(...)`
   in `TOWER_BOSS_TRANSFORMATIONS`.
3. Add the beasts to the Clan Boss rotation, with each clan fighting
   `tailedBeastForClan(hallTier, weekId)`.
4. Flip the "no beast is playable before its painted art lands" test in
   `api/towers/_tailed-beasts.test.ts`.
