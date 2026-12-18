# The Compact art

Painted 2026-12-16 at the owner's request, through the OpenAI image API with the model the NPC kit and the Make
Model worker use (`gpt-image-2.5-sunburst-2026-09-08`), so it comes from the same hand as the repainted NPCs.

- `paint.py`: one painting (edits with reference images, or a plain generation). The key is read from the NPC kit's
  `openai-key.txt` and never printed. Every request is logged to `~/shinobix-compact-art/log.jsonl`.
- `batch.py`: many paintings in parallel from a jobs list.
- `export.py`: turns the source PNGs (`~/shinobix-compact-art`, not in git) into the runtime files and writes
  `provenance.json` (source digest, output, bytes, model, request id and the exact prompt).

Style references: Mira Volt's VN portrait for Ritsu's portrait, Ritsu's finished portrait plus each character's avatar for the rest of the cast, the two starter battle figures for Ritsu's battle
figure, Kuroto's avatar for Ritsu's avatar, the Ashen register hall for the scenes, and the stronghold room and
corridor floors for the hideout floors. Ritsu is androgynous and the story uses they/them.

| Runtime file | Use |
| --- | --- |
| `public/portraits/cinematic/compact/ritsu.webp` | Ritsu in every VN line, including the Academy cameo |
| `public/portraits/cinematic/compact/{kuroto,renji,virath,kat,carter}.webp` | The three commanders, Kat and the carter whenever they speak, and each hideout's confrontation. Each keeps the face from that character's existing avatar (passed as the second reference). The square avatars in `npc-portraits` stay for the casebook |
| `public/npc-portraits/ritsu.avif` | Casebook face, field marker, duel card |
| `public/combat-actors/named/ritsu-idle.webp` | Ritsu's battle figure (`compact-ritsu` in `battlefield-actor-art.ts`) |
| `public/scenes/story/cinematic/compact/*.webp` | One scene per chapter place, plus the inside of each hideout |
| `public/underground/compact-<clan>-{room,corridor}-v1.webp` | Each hideout map's floors (`COMPACT_HIDEOUTS[clan].floorArt`) |

`scripts/verify-dist.mjs` credits exactly these bytes as `maxCompactArtBytes`; re-exporting larger means updating it.

Ritsu's world model (eight facings, walk and run) was painted over the `tracker` NPC's motion in the NPC kit
(`~/shinobix-npc-remake`, entry `ritsu` in `new-npcs.json`, package in `work/ritsu-repaint/package`). It was sealed
against the bundled portrait `src/assets/wanderers/compact/ritsu.webp` and published 2026-12-17 to
`img.shinobijourney.com/sector-models/ritsu/` (revision `0b6df62c…`, 601 objects, 6.1 MB). Its pin is
`src/data/sector-models/ritsu.json`, and its standing pose is `public/world-figures/v1/ritsu.webp` (from
`scripts/generate-world-standing-figures.mjs --only=ritsu`). Only Ritsu's folder was uploaded; no other model was re-released.
