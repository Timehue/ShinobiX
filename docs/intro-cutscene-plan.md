# Intro cutscene plan (draft for owner approval, 2026-12-07)

Goal: the opening plays like a short directed film instead of a dialogue box
over one backdrop. The lines stay the ones already approved (the shortened
2026-12 script). This plan changes how they are **shown**, not what is said.

Nothing here is painted or built until the owner approves it.

## How it plays

- **Shots, not a stage.** Each beat is a framed shot with its own camera move:
  push-in, pan across a wide painting, or a hard cut. Foreground mist and
  background layers move at different speeds for depth.
- **Subtitles, not a text box.** Lines appear as captions over the picture
  and advance by themselves, timed to reading speed (about 180 words a
  minute plus a 1.2 s hold). Tapping skips to the next line; Skip still ends
  the scene. The vow and companion choices stay as their own screens.
- **Sound on the cuts.** The village score plays as now, plus a few one-shot
  effects: a hit on the pull, a rising swell into the white, quiet under
  Shiranui's lines.
- **Still about the player.** Their village opens the film, their bloodline
  art gets its own cut-in, and their full-body figure stands in the shrine
  shots (players with an uploaded portrait keep the portrait).
- **Reduce Motion / lite mode:** no camera moves or shakes, crossfades only,
  and the same captions. The e2e suites run this way, so it stays tested.

## Shot list

| # | Shot | Line(s) | Art | Camera |
|---|------|---------|-----|--------|
| 1 | Your village road at dusk, you walking out | "You were leaving {village}…" (first half) | **Existing**: `{village}-threshold.webp` (all 4 villages) + standee | Slow push down the road |
| 2 | **The pull**: the road splits, violet light from below seizes a traveller | "…something pulled you off the road. Then everything went white." | **NEW A** | Hard cut, short shake, flash to white |
| 3 | **Waking**: low view up through mist at the falls; a white fox beside a travel pack | "Cold spray wakes you…" | **NEW B** | Slow tilt up from the ground |
| 4 | Shrine two-shot: Shiranui and you | "Easy. Your {bloodline} chakra…" / "I am Shiranui…" | **Existing** shrine falls + Shiranui (blink/speak frames) + standee | Gentle drift |
| 4b | Bloodline cut-in, full screen | (on the "{bloodline}" line) | **Existing** bloodline card art | Fast zoom with a flare |
| 5 | **The Hollow Gate**: a vast machine-gate in a cavern under the road | "A machine beneath the road…" | **NEW C** (wide) | Long pan across the Gate |
| 6 | **The record goes blank**: the Gate's rune ring flickers dark while white foxfire pulls a thread of light away | "Its record kept going blank…" | **NEW D** | Push-in plus a rumble |
| 7 | Close on Shiranui | "You are safe for now. Tell me, what matters most to you?" | **Existing** Shiranui art, cropped | Slow push to the face |
| — | Vow choice, companion choice | (unchanged screens) | — | — |
| 8 | Village reveal through the veil | lore line + "Grow strong…" | **Existing** world reveal | As now |
| 9 | **Farewell**: Shiranui dissolves into foxfire over the falls | "My light is fading…" | Existing Shiranui + **NEW E** (foxfire overlay, keyed) | Hold, then the overlay rises |
| all | Foreground mist band for depth | — | **NEW F** (keyed overlay) | Parallax layer |

**New paintings: 6** (A–D full scenes, E and F keyed overlays). Same pipeline
as the standees: Figma image generation on the owner's credits, A–D painted
wide (1536×1024) with the subject kept in the centre third so phone portrait
crops still work, E and F on flat magenta and keyed. Each image is shown to
the owner before it goes in. Weight: about 1–1.5 MB of WebP in `public/`,
preloaded shot by shot (not in the JS bundle).

## Art prompts

Shared style tail for A–D: *"Painterly digital fantasy illustration, rich
brushwork, cinematic wide composition, main subject in the centre third of
the frame, dark moody palette, no text, no symbols or logos."*

**A: The pull.** A lone young shinobi traveller with a travel pack on a stone
mountain road at dusk, seen from behind at mid-distance, a silhouette with no
visible face. The road splits open beneath them, and violet light and thin
ribbons of glowing script rise from the crack and wrap around their legs and
arms, pulling them down. Dust and small stones lifting into the air.
Violet-and-amber contrast, strong backlight from the crack.

**B: Waking.** Ground-level view, as if just opening your eyes: blurred wet
grass and a dropped travel pack in the near foreground. Beyond it, mist rolls
off a tall waterfall into a pool beside a small weathered shrine with a
wooden torii. A small white fox with red markings sits calmly beside the
pack, looking toward the viewer. Pale dawn light, cold blue-green tones, fine
spray in the air.

**C: The Hollow Gate.** A vast ancient machine-gate inside a cavern beneath a
road: a ring of interlocking stone and dark bronze segments, carved with
geometric script, three times the height of a house. Violet light pools at
its centre. Roots and the underside of a cobbled road show in the cavern
ceiling far above. Tiny lantern-lit figures of carved stone stand along the
walkways for scale. Eerie, silent, enormous.

**D: The record goes blank.** Close view of one segment of the same
stone-and-bronze ring. Its carved script flickers and goes dark in patches,
like a page being erased. A thread of white foxfire (soft white flame with a
faint blue edge) pulls a small glowing figure-shaped light out of the ring
and away to the right. Violet glow failing and stuttering, white light
winning.

**E: Foxfire overlay.** Many small drifting white foxfire flames and sparks
with faint blue edges, rising upward and fading, scattered loosely over the
frame, more dense at the bottom. Plain solid flat pure magenta (#FF00FF)
background, completely uniform, no gradient.

**F: Mist band.** A soft horizontal band of white-blue morning mist and fine
water spray across the lower third, wispy edges, translucent. Plain solid
flat pure magenta (#FF00FF) background, completely uniform, no gradient.

## Build notes (after approval)

- One shot list in `introCinematicScript.ts`: each line names its shot. The
  shot table (art, camera move, layers) lives in a new
  `features/intro-cinematic/introShots.ts`.
- Camera moves are CSS transforms on the shot layer. The light and energy
  effects are the painted plates above, never CSS shapes.
- Auto-advance timing is pure and unit-tested (words → hold time).
- The capture spec reruns at phone portrait, phone landscape and PC, and
  the owner sees real captures before anything is pushed.

## 2026-12-17: the owner's films replace the painted shots

The owner made a 44 s opening video for each starter look (starter one and
starter two) and asked for them "instead of the still clips we have now", with
the fox scenes raised to match.

- **The film opens the scene**, with its own sound. The three narrator lines
  ride it as subtitles. Skip jumps to Shiranui's first words. The owner's song
  starts when the film ends.
- **Shiranui's stage is footage**: the wide shrine shot, his face for his
  first words, and his eyes closing for the farewell, all cut from the
  player's own film. The cutout deity, the painted shrine and the standees
  are retired.
- **His explanation replays the film.** Each Gate line shows the matching
  moment again, slowed and silent (`INTRO_FILMS[...].clips`).
- **Reduce Motion, or a film that will not load**, tells the same story with
  one still per shot, cut from the same footage. The e2e suites run this way.
- A player with their own portrait gets starter one's film.

Files: `public/intro-film/<starter>.mp4` (1280x726 H.264 CRF 26, one keyframe
a second so replays seek cleanly, AAC 96 kbps, faststart) and
`public/intro-film/<starter>/<shot>.webp`. Shot table and timings:
`features/intro-cinematic/introShots.ts`.

## Possible later step (not in this plan)

Voice-over for Shiranui (an AI voice or a voice actor). It is a separate
decision because of cost and casting.
