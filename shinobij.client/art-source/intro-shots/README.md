# Intro film shots (2026-12)

**Retired 2026-12-17, except `foxfire.webp`.** The owner made one opening
video per starter look and asked for them "instead of the still clips we have
now". The videos and the stills cut from them live in `public/intro-film/`
(see `src/features/intro-cinematic/introShots.ts`, and the note at the end of
`docs/intro-cutscene-plan.md` for how they were encoded). The painted shots
below are kept here as a record; their files are no longer shipped.

Painted shots for the opening cutscene. Plan, shot list and the exact prompts:
`docs/intro-cutscene-plan.md`. Approved by the owner on 2026-12-07 (scene B
was repainted so Shiranui appears in deity form, not as a plain fox).

| File (`public/intro-shots/`) | Shot | Figma node |
| --- | --- | --- |
| `pull.webp` | A, the road splits (shot 2) | 19:2 |
| `waking.webp` | B, Shiranui beside your pack (shot 3) | 20:2 (19:3 was the rejected plain fox) |
| `gate.webp` | C, the Hollow Gate (shot 5) | 19:4 |
| `blank.webp` | D, the record goes blank (shot 6) | 19:5 |
| `foxfire.webp` | E, farewell foxfire overlay | 19:6 |
| `mist.webp` | F, mist band overlay | 19:7 |
| `taken-stormveil.webp` | G, travellers lose their light (Stormveil road) | 21:2 |
| `taken-ashen-leaf.webp` | G, the same on the Ashen Leaf road | 21:3 |
| `taken-frostfang.webp` | G, the same on the Frostfang road | 22:4 |
| `taken-moonshadow.webp` | G, the same on the Moonshadow road | 22:5 |
| `hold.webp` | H, a hand closes around its light | 22:6 |

G and H came with the story rewrite (2026-12-07): the Gate reads travellers
and quietly takes something; Shiranui asks what matters most so you can hold
on to it. G is painted once per village so the Gate sits under the player's
own road (`INTRO_TAKEN_SHOT_BY_VILLAGE`).

G prompt (village details swapped per road): *"An old stone road leading into
[village]. In the road, a faint ring of ancient carved stone glows violet
beneath the paving. Three ordinary travellers in simple shinobi-era clothing
walk away from the ring toward the village, calm and smiling, but each one has
a small hollow, dim space glowing faintly at the chest where a light used to
be; tiny motes of pale light drift backward from them and sink into the violet
ring in the road. Unsettling and quiet, not gory."* + the shared style tail.

H prompt: *"Close-up of a young shinobi's hand, wrapped in worn cloth
bandages, slowly closing around a small warm golden light, held protectively
against the chest. Behind it, out of focus, a mossy waterfall shrine at night
and a faint violet glow of ancient stone rings reaching toward the light but
held back. No face visible."* + the shared style tail.

Figma file `FHz1za66qbhAnzx3ygfTHa`, model gpt-image-2.5-flare, 1536×1024.

`process.py` (in this folder) made the WebPs:
`python process.py <raw-png-dir> <out-dir>`. Scenes are WebP q82. Overlays
were painted on flat magenta and un-mixed to straight alpha (so translucent
mist and glow keep their soft edges), then re-tinted to white-blue, because
un-mixing bluish paint off magenta pushes it toward teal.
