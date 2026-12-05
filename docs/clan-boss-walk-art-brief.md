# Codex art brief: Clan Boss world-map walk sheets

The owner ruled on 2026-12-02 that the week's Clan Boss should stand in its
operation sector on the world map and walk around it, like the world boss.
The code is built: `clanBossPatrol` in `shinobij.client/src/lib/world-boss-patrol.ts`
paces the boss across its own sector on the server's clock. Each boss walks only
once it has a walk sheet. Until then it stands still on its spot in its idle
battle painting. Sliding a still painting across the board reads as a cutout,
and creatures must be painted art.

This brief asks for four walk sheets, one per boss.

## Format

Match the world boss sheets exactly, for example
`shinobij.client/public/world-boss/hollow-beast-walk-v1.webp` and its spec
`hollow-beast-walk-v1.txt` beside it.

- **One horizontal row of four equal frames.** The sheet is four times as wide
  as one frame, with no gaps, borders or dividers.
- **Frame aspect is 3:4** (width to height). The board draws the figure at
  up to 150 CSS pixels wide, so the shipped world boss sheets (1086 × 362,
  four frames of about 271 × 362) are the minimum. Four frames of about
  540 × 720 (2160 × 720 overall) are better.
- **A shared foot anchor.** In every frame the feet sit on the same baseline at
  the bottom centre, at the same scale. The board lines the feet up with a
  tile, so a drifting anchor makes the boss bob or slide.
- **Transparent outside the creature.** No floor, cast shadow, scenery, text or
  labels. The game adds its own drop shadow and its ember-gold glow.
- **Facing.** Draw every frame facing **left**, in a forward three-quarter view.
  The game mirrors it to walk right. If one comes back facing right, say so and
  it can be registered that way instead.
- **A loop.** Frames 1 to 4 are a slow, heavy walk in place, and frame 4 leads
  naturally back into frame 1. Frame 1 doubles as the standing pose.
- **Lossy WebP with transparency**, under about 150 KB per sheet. The sheets
  live in `public/`, so they cost the startup bundle nothing.

## Style

Each boss must be the same creature as its existing battle art. Use that art as
the anchor for frame 1 and keep the silhouette, colours, proportions and
painted detail:

| Boss | Anchor art | Walk |
| --- | --- | --- |
| The Oni Warlord (`oni-warlord`) | `shinobij.client/src/assets/combat-actors/bosses/clan-boss-oni-idle.webp`, portrait `src/assets/clan-boss/clan-boss-oni.webp` | A horned titan on two legs. A heavy, stomping stride with a slight shoulder roll. |
| Abyssal Leviathan (`abyss-leviathan`) | `.../bosses/clan-boss-leviathan-idle.webp`, portrait `clan-boss-leviathan.webp` | It moves over land. Draw a slow, coiling surge, with the body rising and falling and the fins trailing. |
| The Fallen Kage (`fallen-kage`) | `.../bosses/tower-caster-idle.webp` (the battle body it borrows today) | A shinobi or warrior walk, measured and menacing. Assume no sword. Robes and hair lag slightly. Keep it to a walk, not a run. |
| Ancient Stone Golem (`stone-golem`) | `.../bosses/clan-boss-golem-idle.webp` | A lumbering two-legged walk. The heavy arms swing a little, and the glowing core stays in place. |

Hard rules:

- **Painted art only.** No flat vector shapes, CSS-style shapes or text.
- **Original designs.** Do not base any boss on an existing game, show or
  franchise.
- **Readable at small size.** The figure must still read at about 64 px wide on
  a phone.

## Files

Put each sheet in `shinobij.client/public/clan-boss/`:

- `oni-warlord-walk-v1.webp`
- `abyss-leviathan-walk-v1.webp`
- `fallen-kage-walk-v1.webp`
- `stone-golem-walk-v1.webp`

Put a short `.txt` spec beside each one, giving the canvas size, frame size,
facing and the prompt used, as the world boss sheets do.

## Review and wiring

1. The owner reviews each sheet at game size, in the actual PC and mobile
   views, walking. Check the limbs and the walk cycle, not just a still frame.
2. `shinobij.client/src/lib/clan-boss-map-art.ts` (`CLAN_BOSS_WALK_SHEETS`)
   lists every sheet with its facing. `clan-boss-sector-placement.test.ts`
   checks that each file exists.

Status 2026-12-02: Codex painted all 13 sheets (the four Clan Bosses and the
nine tailed beasts), all facing left. They are registered in the uncommitted
wiring change and step through all four frames (`steps(4, jump-none)`). The
owner still reviews them walking in the PC and phone views before they ship.
