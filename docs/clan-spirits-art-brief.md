# Codex art brief: the four clan spirits

Phase 3 summons in `docs/clan-objectives-plan.md`. On 2026-12-03 the owner
ruled that the four summons are painted fresh and are legendary spirits, not
ordinary animals ("make the animals more extraordinary", then "go even
bigger"). A clan wins all four at once from the Summoning Contract objective,
and each member calls one of them into a PvE party fight. They fight beside
the players for four rounds.

The Summoning Contract stays locked on the objective board until this art is
painted and the owner has reviewed it (`CLAN_SPIRIT_ART_PAINTED` in
`shared/clan-spirit-art.ts`).

The spirit data (names, roles, blurbs) is in `shared/clan-spirits.ts`. The file
paths below come from `clanSpiritArtFor()` in `shared/clan-spirit-art.ts`. Do
not rename them.

## Style

Match the painted creature art already in the game:

- **Portrait:** `shinobij.client/public/portraits/towers/beasts/eclipse-wolf.webp`
  and the other tailed beast portraits. These are painted creatures in a dark,
  moody scene. Each has one strong accent colour, a glowing eye, and a clear
  silhouette that reads at thumbnail size.
- **Sprite:** `shinobij.client/public/combat-actors/beasts/eclipse-wolf-idle.webp`.
  The same creature as the portrait, cut out cleanly, posed for the
  battlefield and filling the frame. **Face left**, like every other
  battlefield sprite; the game flips it toward its target.
- **Summon effect:** a painted plate of the spirit's arrival, for example a
  spiral of ink, a temple bell's ring, a lightning column or a cloud of lantern
  light. It plays once when the spirit is called. Paint it on pure black so it
  can be screen-blended. It is painted art, never CSS shapes.

Hard rules:

- **Painted art only.** No flat vector shapes and no text in the image.
- **Legendary, not ordinary.** Each one should look like a spirit out of
  legend: huge, ancient and a little impossible. They must look grander than
  the hunt beasts and pets players already know.
- **Allies, not monsters.** They fight for the players. They should look
  awe-inspiring and noble rather than menacing. A tailed beast is a threat; a
  spirit is a guardian.
- **Original designs.** Do not base a spirit on any existing game, show or
  franchise.
- **Not a tailed beast.** The tailed beasts already include a stag, boar,
  heron, mantis, ram, serpent, owl, bear and wolf. The spirits must not look
  like any of them.

## Files (12 spirit images, plus the scroll)

For each spirit, produce these three files:

| File | Size | Background | Weight |
|---|---|---|---|
| `shinobij.client/public/portraits/spirits/<id>.webp` | 512×512 | painted scene | 15–55 KB |
| `shinobij.client/public/combat-actors/spirits/<id>-idle.webp` | 384×384 | transparent | 30–75 KB |
| `shinobij.client/public/combat-actors/spirits/<id>-summon.webp` | 384×384 | pure black | 15–45 KB |

If the generator cannot produce real transparency, paint the sprite on flat
magenta (`#FF00FF`) so it can be keyed out. Never deliver a baked
checkerboard.

One more image, the 13th: **the Summoning Contract scroll**, which a member
equips in the inventory's Scroll slot to call the spirits.

| File | Size | Background | Weight |
|---|---|---|---|
| `shinobij.client/public/portraits/spirits/summoning-contract.webp` | 256×256 | dark painted backdrop | 10–35 KB |

An old contract scroll, part unrolled, sealed with a clan seal in vermilion
wax. Faint silhouettes of the four spirits (tortoise, tiger, koi, moth) glow in
the paper in their accent colours. It must read as a scroll at 48 px, beside
the Forbidden Scroll's card art
(`shinobij.client/public/chronicle/cards/chronicle-sealing-circle-painted-v2-512.webp`).
No readable text on the scroll.

## The spirits

| id | Name | Role in a fight | What it is | Accent | Scene | Summon effect |
|---|---|---|---|---|---|---|
| `templeshell` | Templeshell, the World-Bearing Tortoise | Guardian: shields the party, hard to kill | A tortoise the size of a hill. A whole mountain temple stands on its shell, with pines, stone lanterns and a great bronze bell. Moss and waterfalls run down its sides. | Jade and old bronze | Misty mountain pass at dawn | The bell's ring as rings of jade light |
| `inkstorm` | Inkstorm, the Brush-Born Tiger | Striker: hunts the weakest, strikes twice | A tiger made of living ink, as if poured from a god's inkstone. Its stripes are brushstrokes, and ink spatters trail from its claws. A second ink shadow of the tiger splits from it mid-stride. | Black ink with vermilion seal-red | A torn scroll landscape | A spiral of ink splashing open |
| `skyriver` | Skyriver, the Thunder Koi | Breaker: strikes from afar, breaks charged strikes | A vast koi climbing the sky on lightning, halfway to becoming a dragon: whiskers lengthening into a dragon's, fins turning to wings of cloud. | Gold scales and electric blue | A storm over a waterfall | A column of lightning rising from water |
| `lanternqueen` | Lanternqueen, the Moth of a Thousand Lights | Poisoner: dust poisons and weakens enemies | An enormous moth whose wings hold a thousand small lanterns, the lights of the dead. Pale, glittering dust drifts from her wings. | Pale gold lantern light on violet night | A festival of floating lanterns on a dark river | A cloud of lantern light and dust |

## Review

Before batch work, send the owner one spirit with all three images, at real
game size on PC and on mobile. Wait for approval, then do the other three. The
owner reviews every spirit before it enters the game.

## When the art lands

In the same change that adds the images:

1. Flip `CLAN_SPIRIT_ART_PAINTED` to `true` in `shared/clan-spirit-art.ts`.
   The Summoning Contract then opens on the objective board, and a test fails
   if any file named above is missing.
2. Size the battle body: `inferSpriteKind` in
   `shinobij.client/src/lib/battlefield-sprite.ts` sizes creatures by file
   name, so add a rule for `/combat-actors/spirits/` (the tortoise should read
   as the biggest thing on the board after a boss).
3. Play `<id>-summon.webp` when a spirit is called. Pets use the summon flag
   on `BattlefieldActor`; reuse that path.
