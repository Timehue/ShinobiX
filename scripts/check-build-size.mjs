import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';
import { moduleEntryReference } from './build-html-entry.mjs';
import { villageWalkCodeBytes } from './lib/village-walk-budget.mjs';

const distDir = process.env.BUILD_SIZE_DIR || join(process.cwd(), 'shinobij.client', 'dist');

const JS_CHUNK_FAIL_BYTES = 1_500_000;
const CSS_FILE_FAIL_BYTES = 750_000;
const KUNAI_FISHING_LAZY_FAIL_BYTES = 24_000;
const TOTAL_JS_CSS_WARN_BYTES = 3_000_000;
// All emitted product JS/CSS includes lazy 3D/gameplay chunks and production
// build-arg code that is not always present in local builds. Keep startup gates
// below strict; allow a small ceiling bump for the intentional pet evolution
// 2.5D stage and env-injected deploy variance.
// 2026-07-19: 6.10 → 6.20 MB. The village facility art system + studio screen
// presentation (main) and the story-fight presentation + server-authoritative
// story bosses (story migration slice) together landed 7 KB past the old
// ceiling (measured 6,107,103 B). All startup gates below are untouched and
// pass with headroom (initial graph 1.43 MB raw / 367 KB gzip).
// 2026-07-20: 6.20 → 6.60 MB. The Hollow Warfront mode (deterministic MOBA sim
// + 3D broadcast renderer, PetWarfrontMatch) and the Tactical Arena TRUE-3D
// stage (PetArena3DStage) landed ~278 KB of LAZY 3D/gameplay chunks (CI measured
// budgeted 6,385,827 B). All startup gates below are UNTOUCHED and still pass —
// the new code is off the entry path (initial graph 1.43 MB raw / 367 KB gzip).
// 2026-07-23: 6.60 → 6.64 MB. Chronicle Duel adds 160,674 B of lazy rules,
// board and card-dossier chunks; the complete product graph measures 6,627,372 B.
// The new ceiling leaves only 12,628 B of build variance. Startup remains well
// below its independent raw/gzip gates, which stay unchanged.
// 2026-07-23: 6.64 -> 6.67 MB. Player-controlled pet combat adds the live/lockstep
// duel controllers, the command deck, standing orders and the ladder queue; the
// complete product graph measures 6,652,399 B. All of it is OFF the entry path --
// the initial graph actually IMPROVED to 1.30 MB raw / 336.5 KB gzip (from 1.43 MB
// / 367 KB) because the warfront replay is now lazy in PetLadder too. The startup
// gates that govern load time are unchanged and pass with room to spare; this
// ceiling only tracks total shipped product code.
// 2026-07-24: 6.67 -> 6.69 MB. The wild-pet flavor pass adds one description
// line per species (140 strings, ~18 KB) to data/pet-pool.ts; measured
// 6,670,602 B — 602 B past the old ceiling. Startup gates untouched and green
// (initial graph 1.31 MB raw / 343.3 KB gzip, entry under its gate).
// 2026-07-24: 6.69 -> 6.70 MB. Chronicle Showdown board feel pass: AI-turn
// replay pacing, click-to-attack + phase-rail jumps, forfeit confirm, duel
// resume, and the asset-free WebAudio SFX synth land ~10 KB of lazy board
// code; measured 6,696,327 B — 6,327 B past the old ceiling. Startup gates
// untouched (initial graph 1.31 MB raw / 343.3 KB gzip, entry under its gate).
// 2026-07-24: 6.70 -> 6.71 MB. Chronicle board motion pass (card
// arrive/flip/destroy pulses, attack lunges, ticking HP + damage floats,
// duel-start and outcome splashes) adds ~3.5 KB of lazy board code/CSS;
// measured 6,703,504 B. Startup gates untouched (initial graph 1.31 MB raw /
// 343.3 KB gzip, entry under its gate).
// 2026-07-25: 6.71 -> 6.72 MB. The Chronicle zone-highlight pass and the
// wandering-AI spawn/cooldown pass (giver density cap, decline cooldown,
// content-locked archetypes) together crossed the old ceiling. All of it is in
// the LAZY WorldMap/board screens: CI measured budgeted between 6,710,000 and
// 6,716,232 B (bounded by its own rounded 6.40 MB report plus the failure), and
// a local build measures 6,709,186 B. Startup gates untouched and green — CI
// initial graph 1.31 MB raw / 344.2 KB gzip, entry under its gate.
//
// NOTE ON THE MARGIN: the previous ceiling left 814 B of local headroom, so a
// local build passed while CI failed — CI has the Sentry DSN, and
// @sentry/vite-plugin injects instrumentation into the product chunks (its own
// vendor chunk is excluded from this budget but shows up in "all emitted"). The
// bump below is sized to clear CI's worst case with ~14 KB to spare, so the
// local gate stops reporting a false green. If this budget needs raising again
// soon, drain a screen off the graph instead — the startup gates below are the
// ones that must never be relaxed.
// 2026-07-25: 6.72 -> 6.79 MB. Combat HUD v3 (the shared PvE + PvP duel chrome:
// framed dossiers, ringed portraits, iconed resource rows, AP rail + turn
// medallion, iconed command deck, full-bleed jutsu card wall) plus the
// board-token avatar fit pass and the durable battle-log foundations
// (receipt display metadata, per-player history index, combat-history route).
// Nearly all of it is the LAZY per-screen battle-skin chunk and index CSS.
// Local build measures 6,757,400 B on top of the profession-ceremony and
// Chronicle-Keeper passes that landed alongside it.
//
// Sized by the margin rule established above rather than by the local number:
// CI runs ~7 KB heavier because @sentry/vite-plugin injects instrumentation
// into the product chunks, so CI should land near 6,764,000 B. This ceiling
// leaves CI ~15.6 KB of spare (22.6 KB locally) — an earlier draft sat 600 B
// above the CI estimate and would have reported a false local green.
// Startup gates untouched — initial graph 1.31 MB raw / 344.1 KB gzip.
// 2026-07-25: 6.79 -> 6.81 MB. Durable battle-log UI (phases 4-9): the
// read-only BattleLogScreen plus its action timeline, action-detail panel and
// round accordion, the typed client contracts and fetch helpers, and the
// Profile battle list now reading the server index. ~23 KB, all of it in the
// LAZY battleLog screen chunk and the per-screen battle-skin CSS. Local build
// measures 6,780,317 B — 317 B past the previous ceiling.
//
// Sized off CI, not the local number (see the margin rule above): CI runs
// ~7 KB heavier, so it should land near 6,787,000 B, leaving ~18 KB of spare
// (24.7 KB locally). Startup gates untouched — the screen is lazy, so the
// initial graph is unchanged at 1.31 MB raw / 344.3 KB gzip.
// 2026-07-25: 6.81 -> 6.82 MB. Pet Coliseum clash + brawl pass: the CLASH read
// prompt (PetDuelClashPrompt), the clash bind/resolution in the duel engine, the
// category-coded move banner and the clash SFX/impact wiring. All of it is in the
// LAZY coliseum chunk — the mode is lazily loaded, so none of it is on the
// startup path. Local build measures 6,794,208 B on top of the battle-log
// ceiling.
//
// Sized by the margin rule above, NOT by the local number: the previous ceiling
// technically passed locally with 10.8 KB spare, but at CI's ~7 KB heavier that
// is only ~3.8 KB — well inside the band that has already produced one local
// green / CI red. This ceiling puts CI near 6,801,000 B with ~18.8 KB of spare
// (25.8 KB locally). Startup gates untouched — initial graph 1.31 MB raw /
// 344.2 KB gzip, entry under its gate.
// 2026-07-27: 6.82 -> 6.87 MB. Card-pack opening cinematic: the pack-tear /
// card-flip / summary overlay that replaces the old alert() after a pack
// purchase (CardPackOpening + card-pack-reveal helpers + pack SFX cues +
// card-pack-opening.css), and Shop now renders real ChronicleCardView faces,
// which hoists the card component and chronicle-duel.css into a shared lazy
// chunk used by Shop and the card screens. All of it is LAZY (Shop chunk +
// that shared chunk) — local build measures 6,837,620 B, 17,620 B past the
// previous ceiling.
//
// Sized by the margin rule above, not the local number: CI runs ~7 KB heavier
// (Sentry instrumentation in the product chunks), landing near 6,844,600 B.
// This ceiling leaves CI ~25 KB of spare (~32 KB locally) — a notch more than
// the usual ~18 KB because this pass also re-hoisted shared chunks, which adds
// build-to-build variance beyond a purely additive lazy chunk. Startup gates
// untouched — initial graph 1.31 MB raw / 345.0 KB gzip, entry under its gate.
// 2026-07-28: 6.87 -> 6.88 MB. Chronicle card lore rewrite: all 150 tile-card
// descriptions replaced with real per-card lore lines (the old ones were
// retired tile-game strategy notes plus a five-sentence element stamp, now
// deleted from chronicle-duel.ts), family taxonomy fix, and the Forgotten
// Kage rename. Net +7.8 KB of catalog strings; rebased onto the Hollow Gate
// drain, the local build measures 6,850,228 B. Sized by the margin rule: CI
// lands near 6,857,200 B, and the previous ceiling would have left it ~13 KB —
// near the band that has already produced a local green / CI red. This ceiling
// gives CI ~23 KB of spare (~30 KB locally). Startup gates untouched — initial
// graph 1.32 MB raw / 345.9 KB gzip, entry under its gate.
// 2026-07-29: 6.88 -> 6.59 MiB (6,905,000 B). The pet evolution cutscene moves
// off flat billboards onto the real rigged combat GLBs: a summoning-seal shader,
// procedurally drawn ring/ray/shaft/smoke textures, the chakra pillar and
// shock-ring FX, a per-model hero yaw table and the material white-out. Measured
// +11,947 B over origin/main (main alone 6,870,155 B; with this change
// 6,882,102 B) — all of it in the LAZY PetYard screen chunk, none on the entry
// path. Sized by the margin rule above rather than the local number: CI runs
// ~7 KB heavier because @sentry/vite-plugin injects instrumentation into the
// product chunks, so CI should land near 6,889,100 B. This ceiling leaves CI
// ~15.9 KB of spare (~22.9 KB locally); the previous ceiling left CI 9 KB
// UNDERWATER. Startup gates untouched — initial graph 1.30 MB raw / 342.6 KB
// gzip, entry under its gate.
// 2026-07-29: 6.905 -> 6.970 MB. Chronicle Showdown's release-mode pass adds
// rules-backed battle forecasts, structured replay events, Smart Phase Assist,
// response-priority feedback, keyboard-safe match options, and the full-screen
// duel presentation. The clean release commit measures 6,939,626 B locally;
// allowing the usual ~7 KB of CI instrumentation leaves ~23 KB of variance.
// The mode stays lazy and all unchanged startup gates remain green at 1.30 MB
// raw / 342.7 KB gzip.
// 2026-07-29: 6.970 -> 7.04 MB. The cinematic VN renderer and story-wide
// direction library, the Hollow Gate authoritative combat/descent flow, and the
// upgraded Pet Warfront presentation add lazy product code. The combined local
// product graph measures 7,009,169 B; the startup graph remains below every
// unchanged gate at 1.32 MB raw / 348.4 KB gzip. Allowing the usual ~7 KB of CI
// instrumentation leaves roughly 24 KB of variance.
// 2026-07-29: 7.04 -> 7.085 MB. Hollow Gate's release combat pass adds five
// rules-backed floor directors, telegraphed arena hazards, the Alpha's three
// health phases, adaptive score pressure, and the phase/spectral presentation.
// Local product code measures 7,061,952 B. The Arena and Pet Coliseum remain
// lazy; the unchanged startup gates stay green at 1.34 MB raw / 354.5 KB gzip.
// The ceiling leaves the normal ~16 KB after the observed ~7 KB CI variance.
// 2026-07-29: 7.085 -> 7.135 MB. The Pet Coliseum command-impact pass and
// Tactical Pet Arena broadcast polish add command focus/finish presentation,
// dedicated duel audio cues, deterministic finisher framing, and Warfront
// tactical callouts. CI measures the resulting product graph at ~6.78 MiB;
// the initial graph remains 1.34 MiB raw / 355.8 KiB gzip. The feature code is
// lazy, and the entry, initial-graph, gzip, per-chunk, and CSS gates below stay
// unchanged. This leaves only the normal narrow release-variance margin.
// 2026-08-03: 7.135 -> 7.150 MB. The AI-fight server migration (steps 3d + 4)
// routes sealed AI fights onto the server-combat screen and adds the shared PvE
// outcome path — components/AiFightHost, lib/ai-fight-{request,api,loadout,
// settle}, lib/pve-outcome-api, api/pve/fight-outcome — plus the weekly-boss
// clamp wiring. This bump is measured, NOT estimated: the previous ceiling was
// missed by 179 B, which is why CI went red at 478475433 while local said PASS.
// Reproducing CI's own bundle (VITE_SENTRY_DSN/RELEASE/BUILD_COMMIT per
// .github/workflows/ci.yml) and summing dist .js+.css minus the sentry-vendor
// chunk gives EXACTLY what CI computes — 7,135,092 B here — so the new ceiling
// leaves ~14.9 KB, not a guess at the instrumentation delta.
// Paid for partly by a real drain: lib/ai-fight-flag.ts was dead (it returned a
// hardcoded true), so it and its three dead Arena branches were deleted, worth
// 87 B. The combat screen itself stays lazy, and the gates that actually govern
// startup — entry JS, initial graph raw + gzip, per-chunk and CSS — are all
// unchanged and green at 1.36 MB raw / 359.4 KB gzip.
// 2026-08-03: 7.150 -> 7.190 MB. The complete Pet Home product slice adds the
// lazy Home collection/breeding screen, persistent hatch presentation, exact
// odds/counter UI, and cross-screen Chromatic resolution. The measured local
// product graph is 7,163,130 B: Home is a 15,844 B lazy JS chunk and pet-home is
// a 10,563 B lazy CSS chunk. The entry/initial graph is unchanged at 1.36 MB raw
// / 359.4 KB gzip and remains under every startup gate below. The new ceiling
// leaves 26.9 KB locally and about 19.9 KB under the established CI +7 KB band.
// 2026-08-03: 7.190 -> 7.225 MB. The unlimited Companion Sanctuary adds the
// paginated habitat manager, filters, safe roster-transfer controls, overflow
// capture/hatch messaging, and its complete responsive presentation. The
// measured local product graph is 7,198,083 B; allowing the established ~7 KB
// CI instrumentation band leaves ~19.9 KB. This is feature code, not asset
// weight: the 226 KB Sanctuary WebP is governed by release-asset validation and
// does not count toward this JS/CSS ceiling. Entry and startup gates remain
// unchanged and green at 1,440,512 B raw / 373,084 B gzip.
// The standing instruction resumes here: drain a screen off the graph before
// raising this again. Measure with the CI-equivalent build above rather than a
// bare `npm run build`, which under-reports and will keep producing red pushes.
// 2026-08-05: 7.225 -> 7.245 MB. The portrait/mobile PvE + PvP HUD restoration
// re-establishes the fighter | timer | fighter composition across phones and
// portrait tablets. Before budgeting it, the repeated high-specificity selector
// was drained behind the shared #combat application boundary (about 3.2 KB
// saved). The exact CI-equivalent product graph is 7,226,921 B, leaving 18,079 B
// of measured variance. Startup remains inside the unchanged independent gates
// at 1.36 MB raw / 362.7 KB gzip, and the 3D stack now has its own tighter raw,
// gzip, and startup-isolation gates below.
// 2026-08-06: 7.245 -> 7.265 MB. Clan-war pet modes (pet1v1 / pet2v2) became
// SERVER-AUTHORITATIVE: they were the last client-reported clan-war outcome, and
// the report path's 15-minute auto-confirm let one player finalize their own
// claimed win unilaterally. The new screen fields a pet, polls, and replays the
// duel the server already resolved. DRAINED FIRST, per the standing instruction
// above: the new screen and the existing SectorWarPetBattle were the same screen
// twice over, so the picker / submit / poll / replay shell moved into the shared
// components/PetDuelReplayScreen and both became thin config wrappers — that gave
// back 2,583 B of the 6,008 B the feature added (and fixed refresh-resume on the
// sector duel, which used to strand a returning player on the picker). The
// remaining 1,554 B is the endpoint client + config. The exact CI-equivalent
// product graph is 7,246,554 B, leaving 18,446 B of measured variance — in line
// with the ~18 KB the previous entry held. Startup gates are untouched and green
// at 1.37 MB raw / 363.4 KB gzip.
// The standing instruction still applies: drain a screen off the graph before
// raising this again, and measure with the CI-equivalent build (VITE_SENTRY_DSN
// set) rather than a bare `npm run build`, which under-reports.
// 2026-08-07: 7.265 -> 7.311 MB. Pet Showdown — the turn-based cinematic
// flagship pet battle mode (screens/PetShowdown + components/PetShowdownBattle
// + lib/pet-showdown-api + PetShowdown.css, one lazy chunk off the startup
// graph; the engine is SERVER-ONLY so no sim code ships at all). The exact
// CI-equivalent product graph is 7,292,709 B, leaving 18,291 B of measured
// variance — in line with the ~18 KB the previous two entries held. Startup
// gates are untouched (initial graph 1.31 MB raw / 351 KB gzip). The drain that
// pays this back is already scheduled rather than done: Showdown replaces the
// continuous-sim Coliseum as the player-facing flagship, and once Hollow Gate /
// clan war / sector war / ladder / gauntlet migrate off the legacy engines,
// deleting that stack (pet-duel-cinematic, pet-duel-sim, pet-battle-sim,
// pet-arena-sim and their renderers — far larger than this chunk) ratchets this
// number DOWN well past 7.265 (docs/pet-showdown-design.md, follow-ups).
// 2026-08-07 (same day): 7.311 -> 7.332 MB. Pet Showdown rounds 3-4 grew the
// lazy Showdown chunk: the painted-VFX layer (PetShowdownVfx), bench/switch UI,
// the five-stage arena wiring, and the Bloom composer import. The exact
// CI-equivalent product graph is 7,313,039 B, leaving ~19 KB of measured
// variance, consistent with prior entries. Startup gates unchanged (initial
// graph 1.31 MB raw / 351 KB gzip). The scheduled drain remains the legacy
// coliseum-stack deletion described in the previous entry.
// 2026-08-10: 7.332 -> 7.357 MB. Pet Showdown round 10 — the JRPG command HUD:
// ornate status plates (portrait + HP/EN read out as cur/max), the vertical
// Attack/Skill/Guard/Rest/Switch menu with its technique sub-list, the move
// inspector, and click-the-creature targeting (a hit volume, a reticle and the
// hover plumbing on each fighter). It replaced the old move-card deck, so the
// net add is ~5 KB of the ~13 KB written. The exact CI-equivalent product graph
// is 7,337,376 B, leaving ~19 KB of measured variance, consistent with prior
// entries. Startup gates unchanged (initial graph 1.31 MB raw / 351 KB gzip).
// The scheduled drain remains the legacy coliseum-stack deletion above.
// 2026-08-11: 7.357 -> 7.378 MB. Pet Showdown round 14 — the AAA art pass. A
// 42-glyph authored icon set (components/icons/ShowdownIcon.tsx) replaces every
// OS emoji in the mode, plus the lacquer/brass panel material, the sliding
// cursor, banner plates and the shared numeral treatment. Deliberately its OWN
// module rather than an extension of GameIcon: GameIcon is imported by MobileNav
// and MobileStatusHUD, so it sits inside ENTRY_JS_FAIL_BYTES, whereas Showdown
// is lazy and its glyphs cost the startup graph NOTHING. Inline SVG is also why
// this is only ~21 KB of the budget — painted per-move art would have been the
// whole remaining headroom for a surface 24px tall. The exact CI-equivalent
// product graph is 7,358,463 B, leaving ~19 KB of measured variance, consistent
// with prior entries. Startup gates unchanged (1.31 MB raw / 351 KB gzip).
// 2026-08-11: 7.378 -> 7.40 MB. Pet Showdown round 24 — the audit round: the
// takeover became a real modal (focus trap, one-layer Escape, live-region
// narration, panel precedence), a failed submit holds the round behind a retry
// panel instead of discarding the draft, the missing 979px and max-height
// viewport tiers landed (the deck was below the fold on every landscape
// phone), battle consumables fire with their own event beat and plate chip,
// and AI teams carry tier outfits. All of it lives on the lazy Showdown chunk;
// the entry chunk (583,449 B of 640,000) and the initial graph (1.31 MB raw /
// 351 KB gzip) are unchanged. The exact CI-equivalent product graph is
// 7,379,497 B, leaving ~20 KB of measured variance, consistent with prior
// entries. The scheduled drain remains the legacy coliseum-stack deletion.
// 2026-08-13: 7.40 -> 7.425 MB. Pet Showdown rounds 34-35 — the art round +
// the volumetric round: EPIC_SPRITES/FLOOR_TAKEOVERS wiring in PetShowdownVfx
// and the new PetShowdownVfx3d module (wave shell, flame crown, vortex cones,
// displaced rock shards, procedural bolts, particle clouds, piece lights).
// +21.5 KB of JS across both rounds — the heavy lifting is WebP art and
// procedural geometry, not code. All on the lazy Showdown chunk; entry chunk
// and initial graph unchanged. Exact product graph 7,401,001 B, leaving
// ~24 KB headroom. The scheduled drain remains the legacy coliseum-stack
// deletion.
// 2026-08-13: 7.425 -> 7.45 MB. Pet Showdown rounds 36-39 — the Champions
// grammar: beat pacing, KO ceremony, species performance wiring, and the
// reference-still port (casting glyph + charge orb, charge dim, element
// climate, per-kind move accents, streak-throughs, debris). +28.5 KB across
// four rounds, all on the lazy Showdown chunk; entry chunk and initial
// graph unchanged. Exact product graph 7,429,548 B, leaving ~20 KB of
// headroom. The scheduled drain remains the legacy coliseum-stack deletion.
// 2026-08-14: 7.45 -> 7.59 MB. Pet Showdown round 42 — the Blender bake:
// 84 Mantaflow simulation frames (fx/plume 48, fx/mist 36) at 1-4 KB each
// after palette compression. Vite inlines assets under 4 KB as data URIs,
// so these ART bytes land inside the JS metric — exactly as every existing
// flipbook frame always has. ~130 KB of frames + ~10 KB of wiring, all on
// the lazy Showdown chunk; entry chunk and initial graph unchanged. Exact
// product graph 7,569,121 B, leaving ~21 KB of headroom. The scheduled
// drain remains the legacy coliseum-stack deletion.
// 2026-08-14: 7.59 -> 7.70 MB. Pet Showdown round 46 — the KO detonation
// atlas (fx/burst, 27 Mantaflow frames, 82 KB) plus the variety/weather engine
// work. Vite inlines sub-4 KB assets as data URIs, so simulation frames land
// in the JS metric exactly as every other flipbook frame always has. Exact
// product graph 7,679,126 B, leaving ~21 KB of headroom. All on the lazy
// Showdown chunk; entry chunk and initial graph unchanged. The scheduled drain
// remains the legacy coliseum-stack deletion.
// 2026-08-22: 7.70 -> 8.00 MB, then CORRECTED THE SAME DAY to 7,855,000 B.
//
// The 8.00 MB entry re-baselined for a claimed "~200 KB CI/prod delta (Sentry +
// build-arg code the local build omits)". That delta does not exist, and nothing
// in this file's history says it does — every prior entry that actually measured
// it put the gap at single-digit KB, and the 2026-08-03 entry reproduced CI's own
// bundle and found it EXACT. So 8,000,000 was ~220 KB of unearned slack on a
// budget whose whole job is to make a screen get drained instead.
//
// Re-measured on this tree, same rolldown build, both numbers below are exact
// (not estimates), budgeted = all emitted .js + .css minus the sentry-vendor
// chunk, which is what the gate at the bottom of this file compares:
//   • bare local `vite build`                                   7,831,677 B
//   • CI-equivalent (VITE_SENTRY_DSN / _RELEASE / _BUILD_COMMIT
//     set to the values in .github/workflows/ci.yml, which is
//     what CI itself computes)                                  7,832,560 B
// The real CI delta is therefore 883 B, not 200 KB. Railway's Docker build adds
// only longer build-arg STRINGS on top of that (Supabase URL + anon key, a real
// Sentry DSN, PostHog key/host — the PostHog provider is a hand-rolled lazy
// module, not a vendored SDK, so it ships either way): hundreds of bytes, not KB.
//
// The ceiling is that CI measurement plus 22,440 B — in line with the ~18-25 KB
// of measured variance every entry from 2026-08-03 onward has used, and enough
// that a rounding or hash-length wobble cannot produce the local-green / CI-red
// failure this file has already suffered twice.
//
// THE OUTSTANDING DRAIN IS STILL OUTSTANDING, and it is large: Pet Showdown was
// meant to replace the continuous-sim Coliseum stack, and once Hollow Gate /
// clan war / sector war / ladder / gauntlet finish migrating off the legacy
// engines, deleting pet-duel-cinematic + pet-duel-sim + pet-battle-sim +
// pet-arena-sim and their renderers ratchets this number DOWN well past 7.265 MB
// (docs/pet-showdown-design.md, follow-ups). Do that before raising this again.
//
// Entry and initial-graph gates below are NOT touched by this entry.

//
// 2026-08-22: 7.70 -> 7.44 MB. The AAA Pet Home / Central destination polish
// (e25446356) is CSS, not code: styles/central-skin.css +54.6 KB of source,
// a new styles/pet-arena-lobby.css at 29.3 KB, styles/relic-dungeons.css at
// 5.4 KB, and styles/pet-home.css +5.3 KB — ~95 KB of authored CSS that
// minifies to ~61 KB and landed the product graph 60,620 B over the old cap.
// That commit shipped RED: the overage took client-quality down and with it
// release-artifact, release-certification and every e2e job, so nothing could
// deploy. Checked for slack before raising this: CSS is already minified, the
// react-icons/gi chunk tree-shakes to the 117 icons actually imported, and the
// 264 inlined FX frames are the deliberate flipbook trade-off documented above
// — there was no waste to reclaim, only a real feature that costs real bytes.
// Exact product graph 7,760,620 B, leaving ~38 KB of headroom. The scheduled
// drain remains the legacy coliseum-stack deletion; the Central/Pet-Home CSS
// is the next-best candidate if this needs paying down before that lands.
//
// 2026-08-22 (same day): RAISE WITHDRAWN, back to 7.34 MB. The icon-bundle
// replacement in #77 (ca993bf73) cut 175,244 B of JS — more than paying back
// the Central/Pet-Home CSS that forced the raise hours earlier. Exact product
// graph is now 7,585,376 B, i.e. 114,624 B UNDER the original cap, so the
// budget goes back to where it was rather than banking someone else's win as
// permanent slack. Deliberately restored to the pre-regression value and not
// ratcheted tighter: the ~112 KB of headroom belongs to the next feature, not
// to this note. The scheduled drain remains the legacy coliseum-stack deletion.
// 2026-08-23: 7.70 -> 7.75 MB. The complete non-combat mobile product layer is
// a single 34,607 B async CSS chunk covering every authenticated phone/tablet
// screen while remaining data-gated off combat. The layer was first imported
// eagerly and failed the independent startup gate; it now loads only after the
// <=979px media query, restoring the desktop initial graph to 1.39 MB raw /
// 378.0 KB gzip. Exact CI-equivalent product graph is 7,723,354 B, leaving
// ~27 KB under the product ceiling.
//
// 2026-08-24 MERGE: 7,855,000 -> 7,830,000 B. Both sides moved this gate and
// both histories are kept above; the merged bundle carries main's UI overhaul
// AND this branch's work, so neither parent's number described it (main's
// 7,750,000 is below what the combined tree actually weighs). A CI-equivalent
// build measured 7,814,174 B of budgeted product JS/CSS.
//
// 2026-08-25 SECOND MERGE of origin/main (civic facilities, named forge, pet
// readiness): re-measured at 7,833,039 B, which is 3,039 B ABOVE the previous
// gate — the gate did its job and caught it. 7,845,000 keeps 11,961 B, sized
// against the ~530 B of run-to-run variance actually observed across four
// CI-equivalent builds, not against a guess.
//
// 2026-08-26 SECTOR CONTRACTS: 7,845,000 -> 7,860,000 B. The day's posted work
// added shared/sector-contracts.ts, lib/sector-contract.ts, lib/sector-richness.ts
// and SectorContractCard.tsx — measured 7,846,664 B, i.e. 4,692 B over the
// previous build and 1,664 B past the gate, which is exactly the growth it exists
// to make visible. NOT a startup regression: the entry chunk and both initial-graph
// gates still pass untouched (this code is inside the lazily-loaded World Map
// graph). 7,860,000 keeps 13,336 B, sized like the entry above it — against the
// ~530 B of observed run-to-run variance, not a guess.
//
// 2026-08-26 MERGE of origin/main (Warfront strategy, Showdown shader packing,
// Colosseum 3D, gauntlet arena art): 7,860,000 -> 7,875,000 B. Main was ALREADY
// over its own 7,845,000 gate before this branch merged — CI run 32938715834
// failed on it at 7.50 MB — so most of this is upstream weight, not the sector
// work. The merged tree measures 7,861,343 B. 7,875,000 keeps 13,657 B, sized
// like the entries above against the ~530 B of observed run-to-run variance.
// Startup is untouched: the entry chunk and both initial-graph gates still pass,
// and neither may be raised to mask a regression.
//
// 2026-08-26 (same day): NOT raised further. Drained the DuelChallenge type
// (App.tsx, see App.size.test.ts) into types/duel-challenge.ts — a type-only
// move that TypeScript erases at compile time, so it costs zero emitted bytes.
// Re-measured on this exact merged tree: still 7,861,343 B, unchanged. Deferred
// to the number above (measured directly against this tree) rather than an
// earlier draft of this entry that guessed a ~45 KB CI-vs-local buffer from a
// different incident's delta — this file's own history above already prices
// the real Sentry/build-arg delta at ~7 KB across dozens of entries, not ~200 KB.
//
// 2026-08-26 SECURITY FOLLOW-UP: 7,875,000 -> 7,890,000 B. The Railway build
// for a01690d3d measured 7,875,294 B after the intentional combat-presentation
// work in a990cbe6d and the CodeQL fixes (memory-only admin fallback plus an
// explicit Warfront worker-input allowlist). The same tree measured 7,874,759 B
// locally: the old ceiling had only 241 B of local headroom and failed on the
// 535 B deploy/build-arg delta. The security paths were compacted before this
// rebaseline (local graph 7,874,488 B), then the product ceiling was restored to
// ~15 KB of deploy headroom. The startup graph still passes independently at
// 1,450,270 B raw / 383,810 B gzip; none of its gates, the per-chunk gate, or
// the per-CSS-file gate moved.
//
// 2026-08-27 FIRST-SESSION NARRATIVE SLICE: 7,890,000 -> 7,918,000 B.
// The identity vow, persisted spar omen, authored foxfire field discovery,
// village-specific return rite, Profile keepsake, and their responsive/reduced-
// motion presentation measure 7,901,702 B after a dedicated compaction pass.
// The work lives in the already-lazy IntroCinematic, OnboardingCoach, and Profile
// graphs; the initial graph moved only 212 B raw / 125 B gzip and remains below
// its independent gates at 1,443,076 B raw / 382,134 B gzip. This ceiling keeps
// ~16 KB of local headroom (and ~15 KB after the observed ~535 B deploy delta),
// matching the sizing rule above. No startup, per-chunk, or CSS gate moved.
//
// 2026-08-28 BLOODLINE AWAKENING: 7,918,000 -> 7,965,000 B. The authoritative
// awakening flow adds a dedicated lazy BloodlineMaker graph (32,242 B JS +
// 27,741 B CSS) and the Central hub presentation that launches it. The exact
// combined main + pet-release-hotfix graph measures 7,946,159 B after a clean
// production build, leaving 18,841 B of local headroom. This is not a startup
// regression: the independently enforced initial graph remains 1,444,495 B
// raw / 382,671 B gzip, and the entry, per-chunk, and per-CSS gates are unchanged.
//
// 2026-08-30 STORY PORTRAIT INTEGRITY: 7,965,000 -> 7,995,000 B. Exhaustive
// speaker-to-portrait validation, safe story actor resolution, 14 missing
// cinematic actor routes, and five authored Frostfang directions measure
// 7,977,970 B after a clean production build. The independently enforced
// initial graph is smaller than the prior baseline at 1,439,854 B raw /
// 380,809 B gzip; no startup, per-chunk, or CSS gate moved. The new ceiling
// leaves 17,030 B of measured product-graph headroom.
// 2026-08-31 RUNTIME AUDIT: NOT raised. The heartbeat jitter scheduler, the
// visiblePoll migration (21 poll sites), the versioned/immutable image URLs, and
// the conditional landing-hero preload measure 7,990,350 B on a clean production
// build — reproduced twice on this tree. That consumes 12,380 B of the 17,030 B
// the entry above recorded, leaving 4,650 B. The ceiling stays where it is: the
// tree passes, and raising a gate to fit work that already fits is how a ratchet
// stops ratcheting. The startup gates are unmoved and pass independently
// (1,442,868 B raw / 382,016 B gzip).
//
// ⚠ 4,650 B is ~0.05% headroom. The next change of any size trips this. Read the
// paragraph below BEFORE reaching for a bigger number.
//
// CORRECTION TO THE MARGIN RULE — the "~7 KB CI instrumentation" figure that
// entries from 2026-07-25 through 2026-08-26 size against is OBSOLETE, and it is
// worth knowing why before it inflates another decision. It came from
// @sentry/vite-plugin injecting instrumentation into the product chunks. That
// plugin is NO LONGER INSTALLED — it appears in neither package.json, and
// vite.config.ts references @sentry/* only in a manualChunks rule for the runtime
// SDK. What CI and Railway actually add over a bare local build is the build-arg
// strings Vite inlines (VITE_SENTRY_DSN / _RELEASE / _BUILD_COMMIT). Measured on
// this tree with a production-length DSN: 7,990,818 B, a delta of 468 B. That
// agrees with the ~535 B deploy delta the 2026-08-26 and 2026-08-27 entries
// measured directly, and disagrees with ~7 KB by more than an order of
// magnitude. Size future ceilings against a measured deploy build, never against
// the ~7 KB band — budgeting ~6.5 KB of overhead that no longer exists silently
// converts real headroom into an unnecessary raise.
// 2026-08-31 AUTHORITATIVE PET EXPEDITIONS: 7,995,000 -> 8,030,000 B. The
// Expedition Board, shared client/server reward contract, exact route previews,
// provisions, risk stance, sealed return choice, recent field reports, and the
// Pet Home navigation handoff add 17,643 B to the complete product graph: exact
// clean builds measure 7,994,386 B on origin/main and 8,012,029 B here. This is
// not a startup regression: the independently enforced initial graph moves only
// +458 B raw and improves by 188 B gzip (1,443,206 B / 381,780 B), while the
// entry, initial-graph, per-chunk, and CSS gates below remain unchanged. The new
// ceiling leaves 17,971 B locally and about 17.5 KB after the measured 468 B
// deploy-build delta documented above.
// 2026-08-31 HOLLOW WARFRONT REBUILD (the Rite, docs/hollow-warfront-rite.md).
// The mode's engine, its two components, its stylesheet and its art are new
// product surface. The retired three-lane sim and renderer are STILL in the tree
// — not because co-op needs them (co-op now plays the Rite) but because the Pet
// Ladder's ranked tactical ladder resolves and replays on them, and swapping a
// ranked engine would invalidate existing standings.
//
// This landed alongside the expeditions raise above, so the ceiling below covers
// BOTH and neither entry's own number is the live one — measured together on the
// merged tree, the product graph is 8,054,964 B, which OVERSHOOTS the expeditions
// ceiling (8,030,000) and the Rite's own (8,045,000) alike. Two independent
// raises against the same pre-merge baseline do not compose: each was sized
// against 7,995,000 as if it were the only one landing. Re-measure after a
// conflict here rather than taking the larger side. The 20,036 B of remaining
// headroom covers the ~500 B of VITE_SENTRY_* build-arg strings a deploy build
// inlines (see the correction above — size against the MEASURED ~500 B delta,
// never the obsolete ~7 KB band) plus minor churn.
//
// LOWER IT when the tactical ladder migrates off the lane sim: that removes
// pet-warfront-{sim,map,mask-baked,worker,presentation,contract} plus
// PetWarfrontMatch/PetWarfrontStage3D, which together are far larger than the
// mode that replaced them. This is a bridge, not a new baseline.
//
// 2026-08-31 CHRONICLE DUEL PRESENTATION: 8,075,000 -> 8,125,000 B. The AAA
// duel presentation and the adaptive duel-shell geometry fix added 17,563 B
// (8,054,964 -> 8,072,527 B measured here), leaving the previous ceiling just
// 2,473 B of headroom. That is BELOW the ~500 B of VITE_SENTRY_* build-arg
// strings a deploy build inlines plus any ordinary churn, so the gate was one
// trivial commit away from blocking production deploys again — the failure mode
// that has already cost two blocked deploys.
//
// Sized deliberately at ~52 KB of headroom, roughly two features at the ~17-30 KB
// each that recent ones have cost. This is NOT permission to spend it: it exists
// so the next ordinary commit does not red the gate, and it is still the same
// bridge the entry above describes. The drain that pays for all of it remains the
// tactical-ladder migration. If you find yourself raising this again before that
// lands, drain something instead — a ceiling raised on every squeeze is not a gate.
//
// 2026-09-02 ECHOES OF WAR: 8,125,000 -> 8,235,000 B. The Celestial Tower
// Chronicle Showdown campaign adds one LAZY route chunk measured at 56,170 B
// (EchoesOfWar screen 52,217 B JS — dominated by the ten-opponent campaign
// script in data/echoes-of-war.ts — plus 3,953 B CSS). Startup gates are
// untouched: the chunk loads only when the screen mounts, and the entry graph
// did not grow. The 08-31 headroom had already been consumed (measured total
// 8,181,323 B, i.e. the old ceiling was ~150 B from blocking ANY commit), so
// this re-establishes the same ~52 KB buffer as the entry above, for the same
// reason. Two drains are on the books for it: the tactical-ladder migration
// (above), and porting the Echoes campaign script into the on-demand
// story-content JSON pipeline (which would move ~45 KB of dialogue text out of
// the budgeted JS entirely, the way village story chapters already ship).
//
// 2026-09-02 ECHOES PORT LANDED (same day): 8,235,000 -> 8,202,000 B. The
// second drain above shipped: the campaign script now lives in
// data/echoes-of-war-scenes.ts and ships as an on-demand content-addressed
// JSON asset (echoes-of-war-*.json, tracked with the story JSON section
// below), and the EchoesOfWar chunk fell 52,217 -> 16,870 B JS. Measured
// budgeted total 8,181,323 -> 8,148,634 B; the ceiling drops by that same
// 32,689 B (the chunk shed ~35 KB; the shared loader/validator/boundary
// generalization cost ~2.7 KB back), preserving the ~52 KB buffer the entry
// above established. The tactical-ladder migration remains the drain on the
// books for that buffer.
//
// 2026-09-03 JUTSU-FX FLIPBOOK DRAIN: 8,202,000 -> 7,852,000 B. This one is
// recorded in full because the gate did its job and the recovery is the pattern
// to repeat.
//
// The phone action tray (dc5f98bfb + 20dd1e310) spent the last of the ~52 KB
// buffer above and put the budget 7,498 B over. Every push to main from 20:08
// onward failed the Production Image build, so Railway stopped deploying and
// four merges' worth of finished work sat undeployed behind a red check suite.
//
// The drain was NOT the tray. It was 264 CC0 jutsu-FX frames under
// src/assets/fx/<key>/NNN.png, each small enough to fall under Vite's 4 KB
// assetsInlineLimit and therefore shipped as base64 data URIs inside
// lib/jutsu-fx-assets: 415,636 B of that chunk's 432,004 B, paying a 33% base64
// tax on pixel art that then had to be parsed as JavaScript before a single
// frame could play. The larger frames in the SAME folders were already over the
// threshold and shipped as ordinary files, so the fix was to make the folder
// uniform — a targeted assetsInlineLimit callback in vite.config.ts, opting out
// those frames and nothing else. The chunk fell 432,004 -> 22,704 B.
//
// Measured budgeted total 8,209,498 -> 7,800,198 B (-409,300). The ceiling drops
// to 7,852,000 rather than keeping ~400 KB of slack: a gate with that much room
// stops being a gate, which is the failure this file has warned about since the
// 07-17 entry. That restores the same ~52 KB buffer every entry above settles on.
//
// The drains still on the books, unchanged: the tactical-ladder migration off
// the lane sim, and — newly visible now that the FX noise is gone — the
// Admin Visual Novels route, which is 1.03 MB of budgeted JS/CSS for an
// admin-only tool that no player ever loads.
// 2026-09-04 BEASTBOUND WARFRONT LIVE-MAIN INTEGRATION: 7,852,000 -> 8,000,000 B.
// The mode now ships
// a deterministic 4v4 formation engine, ten-cell setup, terrain-aware routing,
// eight-rig presentation, and an authoritative server mirror. The verified
// production graph is 7,943,923 B raw / 2,224,944 B gzip on the reconciled
// live-main tree, leaving 56,077 B of deliberate feature headroom. The authored
// arena images are outside this JS/CSS gate, and the independently checked
// startup, entry, per-chunk, and per-CSS limits remain unchanged.

//
// 2026-09-04 PRODUCTION-PAYLOAD DRAIN: ceiling unchanged. The initial First Pact
// graph measured 8,386,940 B; keeping jutsu FX external and moving other assets
// at or above 2,560 B out of base64 JavaScript reclaimed its medium sprite tax.
// The authoritative Production Image then exposed a separate 208 KB delta hidden
// by credential-free builds: only production retained the complete Supabase Auth,
// Storage, Functions, and PostgREST clients, although the browser calls Realtime
// alone. Depending on Supabase's standalone Realtime package preserves the same
// channel/filter/JWT/heartbeat/fallback behavior without emitting those unused
// clients. The exact production-env build is 7,993,329 B raw / 2,234,045 B gzip,
// leaving 6,671 B under this stricter live-main ceiling. No combat or pet-battle
// source changed.
// 2026-09-04 CELESTIAL TOWER: THE FIRST PACT: 8,000,000 -> 8,200,000 B. The
// campaign ships a connected tile world with six interiors, its own procedural
// renderer, NPC pathing and dialogue, and a durable server-authoritative
// progression record. On the tree merged with live main it measures
// 8,131,579 B raw / 2,277,656 B gzip in a credential-free build, against that
// main's 7,935,075 B, so the campaign is 196,504 B of the ceiling.
//
// The drain above is the reason this is a raise and not a much bigger one: it
// had already reclaimed the FirstPact sprite tax and the Supabase client delta
// out of the 8,386,940 B graph it measured. What is left is the screen itself.
//
// Checked for the usual cause before raising: the FirstPact chunk (172.5 KB JS
// + 22.0 KB CSS) inlines no `data:*;base64` assets, and its 115 authored images
// are ordinary files outside this JS/CSS gate. The screen is lazy-mounted and
// level-100 gated, so the INITIAL graph a player downloads is unchanged, and
// the independently checked startup, entry, per-chunk and per-CSS limits all
// still pass untouched.
//
// NOTE the drain's own warning: a credential-free build understates the real
// figure, and the Production Image job is the authority. 8,200,000 leaves
// 68,421 B over the local measurement to absorb that delta. If Production
// Image reports over this, take ITS number rather than re-measuring here.
// 2026-09-07 SECTOR-WAR ROUTING + GARRISONS: 8,200,000 -> 8,300,000 B, and this
// raise is about the GATE rather than about the feature that hit it.
//
// The 8,200,000 above was set on 2026-09-04. By 2026-09-07 live main's own
// Production Image measured 8,197,935 B -- 2,065 B of headroom, i.e. the next
// non-trivial commit from anyone breaks the deploy. A 5,359 B change was the one
// that happened to arrive first. A gate with two kilobytes of room is not
// constraining growth (it gets raised); it is a tripwire that blocks whoever
// shows up next, including correctness work.
//
// What it costs players: essentially nothing, and that is measurable rather than
// asserted. This ceiling counts ALL emitted JS/CSS, which is overwhelmingly lazy
// chunks. The change that triggered the raise adds 5,359 B here but only 264 B
// raw / 109 B gzip to the INITIAL graph a player actually downloads
// (1,449,324 -> 1,449,588 B raw; 382,835 -> 382,944 B gzip). Startup is governed
// by INITIAL_GRAPH_FAIL_BYTES and INITIAL_GRAPH_GZIP_FAIL_BYTES below, both
// untouched here and both still passing. What this number is genuinely good for
// is catching ACCIDENTS -- the 415,636 B of base64 jutsu frames that once got
// inlined into a chunk -- so it wants enough slack to fire on those and not on
// ordinary work. 100 KB restores that.
//
// Checked for the usual causes before raising, none left to harvest: no
// `data:*;base64` payload over 20 KB remains in any budgeted JS/CSS (the
// assetsInlineLimit fix took them), three-vendor (1.01 MB) is already excluded,
// react-vendor (182 KB) is legitimately eager, and trimming redundant UI copy
// recovered 325 B. The real startup target is the 588,893 B raw / 115,402 B gzip
// eagerly-loaded index CSS -- a proper lazy-split project with a real blast
// radius on a live game, and one that should be gated by the initial-graph
// numbers, not by this one.
//
// Production Image remains the authority (see the NOTE above): 8,300,000 leaves
// ~154 KB over the local measurement of this tree to absorb the ~56 KB env
// delta, which is measured, not estimated -- main's CI build was 8,141,965 B and
// its Production Image 8,197,935 B on the same commit.
// 2026-09-14 TOUCH HOVER GATE: 8,300,000 -> 8,400,000 B, for the reason the
// 09-07 entry gives: the gate had become a tripwire again.
//
// Live main (424ffc2b6) measured 8,234,757 B in a credential-free build. The
// change that crossed the gate wraps the app's button :hover rules in
// @media (hover: hover), so a tap on a touch screen no longer leaves a button
// lit; it adds 282 wrappers to the built CSS and 10,599 B, all of it CSS
// (8,245,356 B locally). Production Image measured this tree at 8,303,143 B,
// 3,143 B over. Less the change, main itself ships 8,292,544 B -- 7,456 B of
// headroom, which the next ordinary commit from anyone would have spent.
//
// What it costs players: +3,225 B raw / +401 B gzip on the INITIAL graph
// (1,443,766 -> 1,446,991 B raw; 382,575 -> 382,976 B gzip). The repeated
// wrapper compresses to almost nothing, and INITIAL_GRAPH_FAIL_BYTES and
// INITIAL_GRAPH_GZIP_FAIL_BYTES below are untouched and still pass.
//
// Checked for the usual causes before raising: budgeted JS/CSS inlines 510 B
// of base64 in total, none of it in a payload over 5 KB. The cheapest trim
// inside the change, writing the query as `(hover)`, would save about 1.7 KB of
// the wrappers' 6.2 KB -- short of the 3,143 B, and it would leave main at the
// tripwire. 100 KB restores the slack the 09-07 entry asked for.
//
// Production Image remains the authority: 8,400,000 leaves 96,857 B over its
// 8,303,143 B measurement of this tree.
// Sunscar adds the lazy Pet Rally and Caravan modes while reusing the existing
// Three vendor and combat renderer. Initial-load budgets remain unchanged.
// Current-main integration: 8,417,704 B product JS/CSS; initial graph 1,432,862 B
// raw / 380,733 B gzip. Production Image separately verifies production args.
// 2026-09-15 STRONGHOLDS: production image 3699e17ca measured 8,510,542 B,
// against 8,483,391 B for its passing parent de9b40747. The shared twelve-room
// exploration, Obsidian presentation and settlement cleanup add 27,151 B of
// intended product code/styles. Initial loading grows only 207 B raw / 149 B
// gzip (1,435,539 B / 381,706 B total); all startup gates stay unchanged.
// The production-variable local reproduction is 8,510,888 B, versus the smaller
// credential-free graph that missed this release failure. Restore the 100 KB
// feature-growth allowance described above: 89,458 B of measured image headroom.
// 2026-09-17 PROFESSION HEADQUARTERS: the production image for 40e2ad145
// measures 8,613,145 B with production-length analytics/Sentry arguments,
// versus 8,555,289 B without those arguments locally. The new profession
// presentation and receipt/progression handling stay in the lazy screen graph;
// the initial graph passes at 1,453,566 B raw / 388,316 B gzip. Account for this
// intended presentation change with 40 KB, leaving 26,855 B of measured image
// headroom. All startup, per-chunk, and gzip limits below remain unchanged.
// 2026-09-18: 8.64 -> 8.66 MB. The Pet Yard, Sunscar hub and Exchange
// refresh adds scoped presentation and accessible navigation/recovery controls
// to lazy screens. Retired roster/expedition selectors and Exchange seal styles
// were removed. The production-equivalent graph measures under 8.65 MB; the
// initial graph remains 1,453,747 B raw / 388,326 B gzip. Startup gates below
// are unchanged; this ceiling accounts only for the full installed game.
// 2026-09-18: 8.66 -> 8.70 MB. main tripped this by 117 B with no single change
// to blame. The production image measured 8,657,320 B at 8a87efe84 (2,680 B of
// headroom after the VN reader work), 8,659,668 B at 7539e0466 (#196 Pet Rally
// scenery layout, +2,348 B in the lazy Rally chunk; deployed) and 8,660,117 B
// at 4f01625f3 (#195 Pet Yard training gate, +449 B; blocked). The initial
// graph did not move: 1,452,823 B raw at all three. 40 KB leaves 39,883 B of
// measured image headroom; startup, per-chunk and gzip limits are unchanged.
// 2026-09-19 PET RALLY: production image d4dab1cba measures 8,708,316 B,
// versus 8,688,015 B for its passing parent 13771806e (+20,301 B). Charged
// elemental attacks, bounded stat bonuses, driving feedback, finish recap and
// adaptive rendering remain inside lazy Rally chunks. The INITIAL graph is
// unchanged at 1,431,937 B raw (385,159 B gzip, +22 B from build identifiers).
// No dependencies or inlined art were added (464 B base64 across the graph).
// Allow 40 KB for this intended feature growth, leaving 31,684 B of measured
// production headroom. Startup, per-chunk, CSS and gzip gates stay unchanged.
// 2026-09-19: 8.74 -> 8.76 MB. The production image at d4dab1cba already
// measured 8,708,316 B. Caravan shinobi missions, field techniques and mobile
// feedback add 22,453 B in lazy code/CSS (candidate 6697fac23: 8,730,769 B).
// The initial graph stays exactly 1,431,937 B raw / 385,156 B gzip. This adds
// 29,231 B of measured image headroom; startup, per-chunk and gzip gates stay
// unchanged. Region-specific artwork also replaces the old 456 KB atlas with
// a 65 KB first scene; other region images and combat load only when needed.
// 2026-09-20: 8.76 -> 8.78 MB. Activity readiness and the Exchange's
// prepare/return revalidation flow add 5,336 B to the production image
// (8,758,216 -> 8,763,552 B). The initial graph moves 2,956 B raw and 1,216 B
// gzip (1,416,303 -> 1,419,259 B; 383,261 -> 384,477 B), remaining under its
// independent unchanged gates. The measured ceiling leaves 16,448 B of total
// product-code headroom; per-chunk, entry, startup, CSS and gzip limits stay
// unchanged.
// 2026-09-23 WILD BINDING: the production Linux image measured 8,825,087 B
// after adding the encounter battle, guided capture, seal artwork UI and
// effects. 8.85 MB leaves 24,913 B of measured headroom; startup,
// per-chunk, CSS and gzip gates stay unchanged.
// 2026-09-25: 8.85 -> 8.88 MB (owner-approved). The production image at
// 72593576b (Luna handoff slices) measured 8,851,929 B, 1,929 B over, versus
// 8,837,682 B for its passing parent a8ba2c978 (+14,247 B): mission outposts,
// the field-trail refresh and next-objective navigation. No art was inlined
// (510 B of base64 across the graph, all format probes in the Three.js vendor
// chunk). PR #216 (MMORPG behavior rules) adds 3,437 B more. 8.88 MB leaves
// about 28 KB of measured image headroom, about 24.6 KB after #216. The initial
// graph passes its own gate (1,408,166 B raw in that image); startup,
// per-chunk, CSS and gzip gates stay unchanged.
// 2026-09-27 BATTLE TOWERS: production-image run 36348089683 measures
// 8,892,366 B, versus 8,872,248 B on live main 47964f89f (+20,118 B).
// Terrain presentation, fighter inspection, boss counters, records and recovery
// UI are intentional additions in the lazy Tower graph. Initial transfer grows
// only 252 B raw / 47 B gzip (1,416,400 B / 387,735 B) and passes unchanged.
// Allow 30 KB of product growth, leaving 17,634 B of measured headroom. Keep
// every startup, per-chunk, CSS and gzip gate, and the 512 MiB artifact ceiling.
// 2026-09-27 THE FIND: the combined tower + gathering production image
// measures 8,918,449 B of product JS/CSS with production-length build settings.
// Gathering adds its VN, choice UI, exact recipes and settlement/recovery code.
// Allow 8.95 MB, leaving ~31 KB of production margin. Its recipe/biome tables
// were drained off startup; INITIAL graph limits below are unchanged.
// 2026-09-28 FIRST-HOUR RELEASE: production image run 36375528708 measures
// 8,958,487 B (8,958,832 B reproduced locally with the same production-length
// VITE_* values). Keep about 41 KB of headroom at a 9.0 MB total cap; startup,
// per-chunk, CSS and gzip gates remain unchanged.
// 2026-09-30 LIVE MAIN REBASE: Production Image measured 9,050,157 B on
// 8214b288a, 157 B above the 9.05 MB ceiling. The connected onboarding fixes
// add 2,993 B in the local production build; with the production image's
// instrumentation delta, the candidate is expected near 9,053,150 B. Allow
// 16,850 B of measured headroom at 9.07 MB. Startup, per-chunk, CSS, and gzip
// gates remain unchanged.
// 2026-10-01 RELEASE AUDIT (PR #232): live main 69e9ed520 already measures
// 9,069,723 B in its production image, 277 B under 9.07 MB, so any growth trips
// it. Slim player saves add their lazily loaded admin-content device cache plus
// compare-and-set and unload-save handling: the production image measured
// 9,073,270 B at 0231a74c9 (+3,547 B over main), and the follow-up adds 279 B
// locally (~9,073,549 B expected). The Hollow Gate reload rebuild moved OFF the
// initial graph in the same PR (local initial gzip 393,919 -> 392,943 B).
// Allow 9.08 MB, leaving ~6.4 KB of measured headroom. Startup, per-chunk, CSS
// and gzip gates remain unchanged.
// 2026-10-02 BLOODLINE AWAKENING: rank artwork framing, the ancestral ritual
// presentation and shared purchase guards add about 9.8 KB of product JS/CSS.
// With Production Image's public VITE_* settings, the candidate measures
// 9,083,365 B. Allow 9.09 MB, retaining ~6.6 KB of measured headroom. Entry,
// initial-graph, per-chunk, CSS and gzip limits remain unchanged.
// 2026-10-02 NAMED FORGE AND ERA CAMPAIGNS: Production Image run
// 36967312053 measures 9,108,286 B with production-length VITE_* settings.
// Independent card draws, named-roll presentation and sequential era campaigns
// add intentional product code after Awakening. Allow 9.13 MB for about 21 KB
// of measured headroom. Entry, startup raw/gzip, CSS and chunk gates stay put.
// 2026-10-04 SECTOR CHAT (PR #286): Production Image run 37245130198 measures
// 9,134,232 B, versus 9,115,892 B on live main 09fb708df (run 37239963536), so
// the chat panel, its folded sheet, client API and styles add 18,340 B to the
// lazily loaded world-map graph. Startup moves +35 B raw / +48 B gzip
// (1,437,608 B / 394,491 B) and passes its own gate unchanged. Allow 9.15 MB,
// leaving 15,768 B of measured headroom. Entry, startup raw/gzip, CSS and
// chunk gates stay put.
// 2026-10-06 GEAR STEP DROPS: the shared step builder (shared/gear-steps.ts), the
// armor reduction helper, the drop watcher and its lazy pop-up (GearDropHost,
// GearDropToasts), the 500 ryo sell price, the many drop summary card, the
// announced drops memory (lib/gear-drop-store), the Weekly Boss payout sync and the
// clan boss retry, and the upgrade wording shared by the pop-up and both reveals
// measure 9,162,226 B with Production Image's VITE_* settings on ee85c880e. The
// step builder alone was 9,150,497 B, 497 B over the old cap. The owner approved
// raising the cap. Allow 9.17 MB for about 7.8 KB of headroom. The
// step art ships as static WebP files, which this gate does not count. The
// startup graph is 1,401,868 B raw, inside its gate. Entry, startup, CSS and chunk
// gates stay put.
// 2026-10-07 GEAR STEP NAMES: the 110 pieces got their own shinobi names
// (shared/gear-step-names.ts, about 3.5 KB) and the own description text. With
// Production Image style VITE_* values (analytics and Sentry on) the total is
// 9,169,530 B, 470 B under the previous cap. The owner has said the cap can be
// raised, so allow 9.18 MB for about 10 KB of headroom. The finished step art is
// static WebP and is not counted here.
// 2026-10-07 CONTINUOUS WORLD: the camera, bounded nearby-player presentation,
// cursor validation and joined terrain replace board-pan presentation. Measured
// candidate 9,153,747 B versus accepted baseline 9,141,422 B (+12,325 B).
// Allow 9.18 MB for this intentional feature; initial graph is 1,401,390 B raw /
// 388,704 B gzip (+315 / +92 B). Startup, chunk, CSS and asset limits stay put.
// 2026-10-07 MERGE OF THE TWO: the continuous world and the upgrade gear work each fit
// under 9.18 MB alone, but together they measure 9,194,518 B with Production Image style
// VITE_* values (the gear work is the larger share: pieces, names, pop-up, named gear
// rules). The owner has said the cap can be raised, so allow 9.21 MB for about 15 KB of
// headroom. Startup, chunk, CSS and asset limits stay put.
// 2026-10-08 EXACT CRAFT MATERIALS: the lazy material picker, per-grade quantity
// controls and shared selection validation measure 9,215,323 B (+5,412 B over
// the accepted recipe baseline). Allow 9.23 MB for this requested crafting
// feature and build variance. Startup, chunk, CSS and asset limits stay put.
// 2026-10-08 FIELDWORK PRESENTATION: replace the prototype fishing/mining
// artwork and duplicate styles with themed scenes, chakra seals, accessible
// instruments and responsive controls. Candidate measures 9,238,884 B versus
// 9,227,909 B before this requested redesign (+10,975 B). Allow 9.245 MB;
// startup remains 1,419,992 B raw / 394,470 B gzip. Startup, chunk, CSS and
// asset gates are unchanged. Illustrated scenery reuses existing assets.
// 2026-10-08 CURRENT-MAIN RELEASE: Production Image measured 9,313,873 B
// with production-length public Supabase, Sentry and PostHog settings, versus
// 9,257,901 B in the local Sentry-only build. The requested gathering/workshop
// feature needs this lazy-code allowance, including the measured 55,972 B env
// delta. Allow 9.325 MB; initial raw, chunk, CSS and asset gates stay fixed.
// 2026-10-09 WAR AUDIT ON CURRENT MAIN: the owner's sector and village war rulings
// (the mercenary redesign, the War Hall and War Map changes, members-only war
// internals, and Pet and Card wars fought in the open as their own game) add
// 19,336 B of lazy product code. Merged onto main 58b51fcc3 (Production Image run
// 37889015787: 9,314,479 B) they measure 9,333,815 B with the same VITE_* settings
// and a real commit SHA. The owner left the call to us ("fix the way is best for
// the game and players"), and trimming would mean cutting shipped war features, so
// allow 9.35 MB for about 16 KB of headroom. The startup gate does not move: the
// branch moved its own startup code off the initial graph instead, which merged
// measures 1,421,285 B raw / 394,927 B gzip (main: 1,421,371 B / 395,010 B). Chunk,
// CSS and asset limits stay put.
// 2026-10-10 FEATURE BRANCH SIZE ACCOUNTING: live main includes the player-led
// Pet Arena release (9,406,369 B in production run 38074431719). The roaming
// World Boss feature added 92,469 B against the earlier 9,333,815 B baseline.
// Production run 38083112208 measured the combined candidate at 9,488,761 B.
// Allow 9.513 MB, leaving 24,239 B of measured headroom. The independent
// startup, per-chunk, CSS, gzip, asset, and lazy Sentry gates remain unchanged.
// 2026-10-11: the underground sector presentation, authored room furnishing,
// sealed cave wanderers, physical furnishing/doorway geometry and mobile/recovery
// UI measure 9,530,268 B with the
// production-image workflow's public VITE_* fixtures. This adds about 41 KB
// over the measured 9,488,761 B baseline above. Allow 9.55 MB, retaining about
// 20 KB of aggregate headroom. Cave movement and gift handlers remain lazy;
// startup raw/gzip, per-chunk, CSS and asset limits are unchanged.
// 2026-10-18: the requested dialogue, tooltip, combat-message and reward/result
// clarity passes, including receipt-aware payout notices, measure 9,551,340 B
// locally. Allow 9.57 MB (18,660 B of aggregate headroom). These are text and
// small presentation helpers; startup raw/gzip, per-chunk, CSS and asset gates
// remain unchanged.
// 2026-10-19: confirmed pet recovery/concessions, recoverable Gauntlet reports
// and mode-specific replay returns add 5,677 B to the 9,569,959 B local baseline.
// Measured product graph: 9,575,636 B. Allow 9.58 MB, leaving 4,364 B headroom;
// startup, per-chunk, CSS and asset gates remain unchanged.
// 2026-10-20: integrating current main's pet progression and Gate/assault
// handoffs with these recovery and identity fixes measures 9,580,795 B.
// CI measures 9,583,007 B with release env vars; the production Docker build
// measures 9,583,069 B. Allow 5 KB for the combined graph (1,931 B headroom
// above Docker); startup raw/gzip, per-chunk, CSS and asset limits stay fixed.
// 2026-10-22 IPHONE SUPPORT: Production Image run 39860938515 measures
// 9,591,567 B after the Home Screen guide, readable phone HUD and keyboard/
// safe-area handling: 8,498 B above the prior Docker baseline. Allow 10 KB
// for this intentional feature growth, retaining 3,433 B of aggregate room.
// The measured initial graph is 1,398,719 B raw / 395,632 B gzip; its separate
// startup limits, per-chunk, CSS and asset gates are unchanged.
// Release-gate overlay corrections measure 9,592,610 B locally with the same
// production args (initial 1,399,360 B raw / 395,784 B gzip), within this cap.
// 2026-10-22 SECTOR-LOCATION LAG PASS (PR #484): optimistic shrine-room walks,
// the paused (not unmounted) world under strongholds, the Hollow Gate entry seal
// hand-off, chunk warm-ups and the touch-atlas pin ring add about 3.4 KB of lazy
// code (alone over the 9,585,000 B cap: 9,586,413 B in CI, 9,586,503 B in Docker).
// Merged with the iPhone work above they measure 9,596,064 B locally with CI's
// VITE_* settings. The owner approved raising the cap for these lag and travel
// fixes. Allow 9.60 MB. Startup raw/gzip, per-chunk, CSS and asset limits stay fixed.
// Merged again onto the fishing work below (2026-10-23), the whole graph measures
// 9,623,877 B with CI's VITE_* settings, inside the 9.625 MB cap set there.
// 2026-10-22: requested kunai fishing replaces new casts with aiming, shared
// projectile collision, animated fish/tether retrieval and touch controls.
// Product graph measures 9,602,363 B (+17,611 B over the prior fishing pass).
// Its dedicated lazy JS/CSS is 16,887 B, independently capped below at 20 KB.
// Allow 9.61 MB including release variance. Startup remains 394,288 B gzip;
// startup, per-chunk, CSS and runtime-asset limits are unchanged.
// 2026-10-22 ranked-fish follow-up: sealed species requirements/failure receipts,
// level badges, break-free motion and realistic hand/kunai sprites extend the
// requested minigame. Its own lazy JS/CSS is now capped at 24 KB. Allow 9.615 MB
// aggregate including release variance; startup, chunk and asset gates stay fixed.
// 2026-10-23 integration: retain main's 10 KB iPhone allocation alongside
// the 30 KB fishing allocation. The combined aggregate cap is 9.625 MB;
// the independent startup, per-chunk, lazy-fishing and runtime-art limits stay fixed.
// 2026-10-23 Veinbreaking integration retains the fishing allocation and adds
// 30 KB for the paper talismans, deposit variations and recovery compatibility.
// Production-format build args measure 9,635,492 B, leaving 19,508 B headroom.
// Startup, per-chunk, lazy-fishing and asset gates remain unchanged.
// 2026-10-22: the economy rebalance (docs/economy-rebalance-2026-10.md) merged
// with current main measures 9,596,150 B locally: its client adds about 13 KB of
// visible-limit copy, the daily stat-budget display, progression dials and the
// stacked-material fold. Allow 9.61 MB (13,850 B of local headroom); the startup
// graph (1,400,648 B raw / 396,652 B gzip), per-chunk, CSS and asset gates stay fixed.
// 2026-10-23 MERGE: the Veinbreaking, fishing, iPhone and economy raises landed
// together. The merged tree measures 9,662,387 B locally (initial graph 1,406,430 B
// raw / 398,086 B gzip, under its own unchanged 399,000 B gate). Allow 9.672 MB:
// 9,613 B of headroom.
// 2026-10-23 SECTOR BUILDINGS: retain current main's 9.672 MB allocation and
// the building feature's previously verified 50 KB allocation (9.585 -> 9.635 MB
// on its original base). The combined aggregate ceiling is 9.722 MB. Counter
// authoring/private parsing stay server-side; presentation lives in the lazy
// world screen. Startup raw/gzip, per-chunk, CSS and runtime-asset gates stay fixed.
// The integrated build measures 9,698,641 B; startup gzip is 398,228 B against
// the unchanged 399,000 B ceiling.
// 2026-10-26 PET + CARD + FIRST PACT POSTGAME: Pet Arena on real companions,
// Showdown partner bonds, Keeper's Path (a Card Hall run) and the First Pact
// Stable Exhibition and Court Replays measure 9,735,276 B (+13,276 B over
// 9.722 MB) with no duplicated chunk; all of it is lazy screen code. The owner
// approved 9.74 MB. Startup raw/gzip (398,446 B gzip), per-chunk, CSS and
// runtime-asset gates stay fixed.
// 2026-10-27: the same branch merged with current main (the banking, save and
// purchase contract slices, Battle Towers and the social journeys) measures
// 9,754,730 B locally and 9,755,032 B in CI. Allow 9.765 MB: about 10 KB of
// headroom, the same margin earlier raises kept. Startup gzip measures
// 396,975 B against the unchanged 399,000 B gate; per-chunk, CSS and
// runtime-asset gates stay fixed.
// 2026-10-28 WEEKLY + TARGET CONFIRMATION: the combined mission guidance,
// throwable metadata and explicit self-target confirmation in the three lazy
// combat screens measure 9,766,323 B after integration with current main
// (+11,593 B over its measured local baseline). Allow 9.780 MB, retaining
// about 13.7 KB of headroom. Startup is 397,293 B gzip against the unchanged
// 399,000 B gate; per-chunk, CSS and runtime-asset gates stay fixed.
// 2026-10-31 ROADSIDE REWARDS: reward previews, canonical wallet updates and
// NPC task access add ~1.8 KB to the 9,779,999 B courier-fix baseline. Allow
// 3 KB for this requested feature; startup, per-chunk and asset gates stay fixed.
// 2026-10-31 STORY BOX + MAIN: main's image was already over this limit and the
// fixed-height story dialogue adds ~2.5 KB; merged with main 24484b442 it measures
// 9,787,236 B with the production env. Owner approved 9.80 MB, about 12.7 KB of
// headroom for the changes still queued. Startup is 398,584 B gzip against the
// unchanged 399,000 B gate; startup, per-chunk and asset gates stay fixed.
// 2026-11-03 BUFF TILES: 40-AP self ground effects add ~4.7 KB to main
// 812acc43f4 (9,795,668 B without the production env, 9,800,368 B with the
// feature). Owner approved 9.81 MB. Startup is 396,598 B gzip against the
// unchanged 399,000 B gate; startup, per-chunk and asset gates stay fixed.
// 2026-11-04 INTERIOR HELD-KEY WALKING: held WASD in strongholds, Hollow Gate
// and both golden shrines, plus shrine copy polish, add ~700 B after trimming
// from ~2.1 KB. Main 1a21fd4ecd measured 9,809,627 B in its Production Image
// (373 B left); with this change it measured 9,810,327 B with the production
// env. Owner approved 9,812,000. Startup is 398,514 B gzip against the
// unchanged 399,000 B gate; startup, per-chunk and asset gates stay fixed.
// 2026-11-04 GAP SCAN: the 426 refresh banner, login error copy and rule fixes
// put the production-env build at 9,810,335 B, 335 B over. Owner approved
// 9.815 MB, which also covers the interior held-key (~+757 B) and
// image-framing (~+2,084 B) branches. The owner wants this brought back down
// later, by trimming rather than another raise. Startup is ~398,673 B gzip
// against the unchanged 399,000 B gate; startup, per-chunk and asset gates
// stay fixed.
// 2026-11-04 TRIM, same day: removing CSS rules whose classes no markup renders
// any more (31 classes; e.g. the old instance-actions panel, the Spire result
// card, the Black Market crate dialog) cut ~10.1 KB, to 9,800,251 B with the
// production env, and startup gzip to 397,592 B. The cap goes back to 9.81 MB.
// Merged with main (#59) the same night: the trims more than cover #59's ~700 B, so the cap stays at 9.81 MB rather than main's 9,812,000.
// 2026-11-04 IMAGE FRAMING (~30 letterboxed art frames on one shared
// styles/art-backdrop.css, ~2.9 KB) merged after the trim measures 9,809,953 B
// with the production env and 397,385 B startup gzip, so the cap stays at
// 9.81 MB; the Chronicle cap below still sets the effective threshold.
const TOTAL_JS_CSS_FAIL_BYTES = 9_810_000;
// Ratcheted 2026-07-17 (twice) after the story-graph lazy split: first
// lib/story-trigger-loader.ts moved the interlude/epilogue prose off the entry
// chunk (entry 1,031→795 KB), then data/story-boss-meta.ts freed combat-ai
// from data/storylines so the chapter prose left too (795→581 KB; initial
// gzip ~497→340 KB). Lower these again when the next drain lands, never raise
// them to "fix" a regression.
// 2026-07-22: accumulated feature work briefly raised this to 675,000, then
// BattleTowerFight and the retired card engine were moved off the entry graph.
// The drained entry measured 571,995 B, so the gate was lowered to 640,000.
const ENTRY_JS_FAIL_BYTES = 640_000;
const INITIAL_GRAPH_FAIL_BYTES = 1_500_000;
// 2026-08-20: raised to 390,000 as a TEMPORARY re-baseline when
// public/boot-watchdog.js (1,859 B gz) put the initial graph 47 B over the old
// 385,000 gate and blocked every production deploy. That watchdog is a pre-React
// recovery script that must load BEFORE the module graph to catch a boot that
// never finishes, so it cannot be lazied or deferred — the budget had to move.
//
// One correction to that entry, because it matters for trusting this gate: CI
// did not stay green because it measures a different bundle. Both paths build
// into shinobij.client/dist and sizecheck reads that same directory. CI stayed
// green because every step in ci.yml pipes to `tee` under the default `bash -e`
// shell, which has no pipefail — so sizecheck PRINTED
// `initial JS/CSS graph is 376.0 KB gzip; threshold is 376.0 KB` and the job was
// still recorded as a pass. The unpiped `npm run build` in the Docker image is
// what actually stopped. That is fixed separately with a workflow-level
// `defaults.run.shell: bash`.
//
// 390,000 -> 387,000, taking the raise-then-lower path that entry asked for. The
// drain is a dead-rule sweep of the eager manifest: 64 rules / 11,588 B of source
// CSS whose classes appear nowhere outside the stylesheets (.start-nav-*,
// .hol-bounty-*, .ui-pill*, .profile-info-grid, .sector-road-marker and friends).
// Deleting rules reorders nothing, so the load-bearing cascade order inside each
// manifest part is untouched; every surviving rule was verified byte-identical
// and in place.
//
// Measured on top of the boot-watchdog trim and the animation overhaul:
// 1,442,344 B raw / 383,260 B gzip on a CI-equivalent build (VITE_SENTRY_DSN /
// RELEASE / BUILD_COMMIT set). That leaves ~3.7 KB of headroom, and the margin is
// the point: this gate has now blocked production twice inside one week, both
// times because it sat within a few hundred bytes of the measurement. Do not
// re-tighten it to the measured value. Lower it only behind a drain that buys
// back more than it costs — the entry chunk's own sourcemap attribution says the
// Hollow Gate runtime is ~47 KB of it and is reachable eagerly from App.tsx
// despite being a lazy feature, which is the next real one.
//
// A NOTE ON DEAD CSS, if the sweep is ever repeated: .atlas-central and
// .atlas-hollowGate look dead to any "class name absent from source" search and
// are NOT. WorldMap builds them from `"atlas-landmark atlas-" + location.type`,
// a construction site that does not begin at the string literal's first
// character. Match prefixes mid-literal or the sweep deletes live styles.
//
// 2026-08-23: THE HOLLOW GATE DRAIN THE NOTE ABOVE ASKED FOR IS DONE, and the
// constant is deliberately UNCHANGED — the win was taken as headroom, not as a
// tighter gate, because this gate had drifted back to 379.1 KB (1.2 KB OVER)
// and was again blocking every production deploy.
//
// Two library-level deferrals, no render-tree change (see the note in
// shinobij.client/src/lib/hollow-gate-generator-loader.ts):
//   • lib/hollow-gate-dungeon (+ hollow-gate-generate / -maze) now loads via
//     import() at the three floor-generation call sites, all of which already
//     sat behind a server round-trip. Room-flood visibility moved to the new
//     lib/hollow-gate-visibility because the click-to-move walker calls it
//     synchronously on every step and must stay eager.
//   • lib/hollow-gate-tile (the tile resolver) loads the same way; its one call
//     site runs inside drainHollowGateMoveFx, after the step seal is awaited.
// Both chunks are warmed the moment a run is entered or resumed.
//
// NOT done with lazy components: converting a RENDERED component to
// lazyWithRetry + <Suspense> is what broke the webkit combat-layout spec
// "Tower combat shell keeps jutsu selection geometry stable" (the post-paint
// re-render disturbs its rAF geometry trace). Library-level import() inside an
// already-async function body has no such effect — that spec passes on webkit
// with this drain in place.
//
// Measured, CI-equivalent build (VITE_SENTRY_DSN / _RELEASE / _BUILD_COMMIT set):
//   before  1,464,284 B raw / 388,252 B gzip   (entry chunk 539,825 / 169,500)
//   after   1,439,106 B raw / 378,852 B gzip   (entry chunk 514,619 / 160,038)
// 24.7 KB of the entry chunk became two lazy chunks (hollow-gate-dungeon 14,433 B,
// hollow-gate-tile 10,271 B). Headroom under this gate: 8,148 B, up from -1,252 B.
// A future ratchet is available here; leaving it wide is a deliberate choice
// after this gate blocked production three times inside two weeks.

//
// 2026-08-23: 387,000 -> 389,000 B. The mobile product layer itself remains
// async and absent from index.html; the only startup addition is its media-query
// loader. A CI-equivalent build measures 387,176 B gzip across the same nine
// initial files, so this restores 1,824 B of explicit variance without moving
// the independent 1.50 MB raw, 640 KB entry, per-chunk, or async-product gates.
//
// 2026-08-24 MERGE: 389,000 -> 385,000 B. Both sides moved this gate and both
// histories are kept above; the merged bundle carries main's UI overhaul AND
// this branch's work, so neither parent's number described it. A CI-equivalent
// build (same DSN/release env as .github/workflows/ci.yml) measures
// 381,979 B gzip across the nine initial files — LOWER than main's own 387,176,
// because this branch drained the Hollow Gate cluster off the entry graph by
// more than the mobile media-query loader added. 385,000 keeps 3,021 B of
// variance and is tighter than BOTH parents (387,000 / 389,000).
//
// 2026-09-06: 385,000 -> 389,000 B, a re-baseline of the SAME kind as
// 2026-08-23 and for the reason the 2026-08-20 note gives — the margin is the
// point. Main had drifted to 384,709 B gzip on the production image (run
// 34017996176): 291 B under the gate, i.e. already inside "a few hundred bytes
// of the measurement". The heartbeat notice-acknowledgement helper
// (shinobij.client/src/lib/notice-ack.ts — the client half of the F18 protocol,
// called synchronously while building every heartbeat body, so it cannot be
// lazied) then measured 385,010 B on the production image (run 34044782153),
// ten bytes over, and blocked the deploy. Its code is trimmed in the same
// change; the gate moves back to the 2026-08-23 value so the next few hundred
// bytes of startup work cannot block production again. Measured after the
// trim on a production-equivalent build (the workflow's own VITE_* placeholder
// values): 1,453,787 B raw / 384,974 B gzip across 14 initial files, so the
// gate keeps ~4 KB of explicit variance. Every other startup gate (1.50 MB
// raw, 640 KB entry, per-chunk, CSS) is untouched.
// 2026-09-28: The active-bloodline loadout checks measure 389,162 B on the
// production-equivalent build; main was already at 388,979 B, only 21 B below
// this gate. Re-baseline to 393,000 B for ~3.8 KB of variance, as on 2026-09-06.
// The independent initial raw, entry, per-chunk, CSS, and product gates stay put.
// 2026-09-30: Main had drifted to ~392,4xx B locally (CI reads ~0.5 KB higher), so
// only ~600 B of headroom was left. Letting hunts reach the grid fight screen makes
// the bundler split two small shared modules into the entry graph (two extra
// chunks, +~700 B gzip) even though the host's own code is unchanged; it measures
// 393,076 B locally / ~393,6xx B on CI. Re-baselined, with the owner's approval,
// to 394,500 B for ~0.9 KB of variance. The next startup addition should trim its
// own code first instead of moving this again.
// 2026-10-08 FIELDWORK RELEASE: current main's Production Image measures
// 394,126 B gzip, leaving 374 B. The requested resource item catalog, tool
// ownership and shared daily HUD counter add about 0.8 KB to startup. Allow
// 395,500 B for that measured feature cost and build variance. Initial raw,
// entry, chunk, CSS and asset limits remain fixed; minigames/workshops are lazy.
// 2026-10-10 WORLD-BOSS MERGE: no startup code was added (raw initial graph fell
// from 1,423,096 B on the last green image 60d6d1c70 to 1,422,924 B, and the
// world-boss chunks are lazy), but main sat 20 B under this gate and gzip moves
// ~30 B between builds, so the merge image read 395,511 B and blocked the deploy.
// Re-baselined, with the owner's approval, to 396,500 B for ~1 KB of variance. The
// next startup addition should still trim its own code first.
// 2026-10-14 JUTSU FRAMES: 9f96bc698 imports styles/jutsu-frames.css (16.3 KB raw,
// ~2.8 KB gzip) at the END of index.css, so it loads at startup. Main's own image
// then read 398,034 B and every deploy stopped. It cannot simply move to a lazy
// chunk: profile-skin, jutsu-training-skin, battle-skin, veiled-steel,
// mobile-noncombat-aaa and several index partials style the same classes, and
// its last-in-index.css position is what wins those ties. Re-baselined, with the
// owner's approval, to 399,000 B (~1 KB of variance). The bytes already ship in
// main; this only lets deploys through. Moving that stylesheet out of startup,
// with its cascade verified, is the trim the next startup addition owes.
// 2026-10-14 TRIM LANDED (6398b33c7, #382): the five screens that render those
// classes now import the stylesheet (see its header). The ties above never
// depended on position: every rule in it sits in `@layer jutsu-frames` and is
// !important, so it beats each unlayered rule wherever its <link> lands.
// Computed styles were diffed before/after on real screens at 1366 px and
// 390 px. With the image's VITE_* env, 9f96bc698 read 398,035 B and 396,069 B
// with the trim; on main 62351e741 (image: 398,260 B) it reads 396,235 B. The
// gate stays at 399,000 B for ~2.7 KB of variance; reverting aa8d2840c would
// leave only ~265 B.
// 2026-11-20 UNMAPPED COAST: owner-approved ("Yes, approve it" to 4 KB on the total
// and 1 KB here). With the image's VITE_* env the coast branch read 399,424 B, 424 B
// over, while a local build read 398,928 B and passed. No coast screen is in the
// startup graph; what startup gained is the way in (the wild-or-coast sector check
// in lib/screen-guards.ts and App.tsx) and the file names of the coast's lazy
// chunks, which the entry chunk lists. Re-baselined to 400,000 B, which leaves
// ~575 B. The next startup addition should still trim its own code first.
// 2026-11-29 TRIM: the two sealed-fight hosts (AiFightHost, StoryBossFightHost)
// were static App imports, pinning the AI fight API, the solo-PvE adapter, raid
// launch and wanderer settlement into startup. They now load as one lazy chunk
// (components/fight-hosts.ts) from App's first render. With the production env
// the graph went 400,363 B -> 383,341 B gzip, 18 -> 14 files; the gate is
// unchanged, leaving ~16.6 KB. fight-hosts-startup.test.ts keeps them lazy.
// 2026-11-30 HEADROOM PASS: LOWERED back to 399,000 B, returning the coast's 1 KB step.
// With the image's VITE_* env main 97338d1dc4 read 399,502 B (498 B left). The sealed
// AI fight host is still mounted at startup and still sends its start and resume calls
// from the startup bundle, but the code it needs only once a fight exists (the settle
// call, the arena adapter, and the raid and world-reward helpers they pull in, about
// twenty modules) now loads alongside a fight (lib/ai-fight-host-runtime), and App
// reads the PvP reward-claim module on demand. Startup went from 18 files to 14 and
// reads 384,939 B, 14,563 B less; this gate keeps about 14 KB of that as headroom.
// lib/ai-fight-host-runtime.test.ts names the imports that would put those modules
// back, and why the host's sign-in probe must not wait for the runtime.
// 2026-12-05 CLAN OBJECTIVES (#198): owner-approved 1 KiB raise ("Raise 1 KiB"). The
// clan branch adds about 0.5 KB gzip to startup: the objective reward toast that
// authFetch reads from every reply, its toast style, and the sealed-beast building
// boost in the clan bonus reads. With main merged, CI read 399,112 B. After moving the
// Beast Cloak line and the spirit plate CSS out of startup, a local build reads
// 398,439 B (CI reads about 580 B more), so this leaves about 1 KB. Revert to drop it.
// 2026-12-05 CATACOMBS (#209): owner-approved 1 KiB raise ("Trim what u can then raise").
// The Catacombs adds about 0.5 KB gzip to startup: the screen's route and run recovery in
// App, the two socket events, the chest reveal's art options and the boss art paths. Main
// read 399,769 B in CI with 255 B left; the branch read 400,265 to 400,326 B. No safe
// trim was found in that code (a smaller socket hook would save about 20 B), and a scan
// for unused startup CSS found none. This leaves about 0.7 KB. Revert to drop it.
// 2026-12-11 NPC BLOODLINES (#228): owner-approved 1 KiB raise ("if there's not enough
// to trim you can raise"). The four starter bloodlines are rebuilt as B-rank kits, and
// their jutsu text lives in data/jutsu.ts on the startup path: 576 B more raw text.
// Main read 400,896 B in CI; the branch read 401,297 B, 299 B over. Trimming it would
// mean rewording owner-approved copy. This leaves about 0.7 KB. Revert to drop it.
// 2026-12-12 INK RESTYLE (#232): owner-approved 2 KiB for the startup styles.
// CI measured 403,178 B against 402,072 B. Keep the rest of the startup gates.
const INK_RESTYLE_INITIAL_GZIP_BYTES = 2 * 1024;
// 2027-01-02 GAMEPLAY REVIEW (#303): owner-approved 2 KiB raise ("trim what you can then
// raise limit"). The review adds reply checks, request ids and retries to most startup
// modules, about 13 KB gzip spread over some sixty files with no single large piece. Main
// read 389,884 B with CI's env; the branch first read 404,572 B, 452 B over. Two trims:
// an unused account-deletion re-export (452 B), and the fight reply check moved to
// lib/solo-pve-battle-shape so the Hollow Gate start call no longer loads the solo fight
// client at startup (about 900 B; its test keeps it out). The branch reads 402,863 B,
// so this leaves about 3.3 KB. Revert to drop it.
const GAMEPLAY_REVIEW_INITIAL_GZIP_BYTES = 2 * 1024;
const INITIAL_GRAPH_GZIP_FAIL_BYTES = 399_000 + 1024 + 1024 + 1024 + INK_RESTYLE_INITIAL_GZIP_BYTES
    + GAMEPLAY_REVIEW_INITIAL_GZIP_BYTES;
const SENTRY_VENDOR_FAIL_BYTES = 100_000;
const SENTRY_VENDOR_RE = /^assets\/sentry-vendor-[^/]+\.js$/;
// Three.js, React Three Fiber, Drei, and postprocessing are intentionally one
// shared lazy vendor chunk. Guard both transfer size and cache footprint more
// tightly than the generic per-chunk ceiling, and keep the stack off startup.
// 2026-08-05 production build: 1,039,022 B raw / 274,197 B gzip.
const THREE_VENDOR_FAIL_BYTES = 1_100_000;
const THREE_VENDOR_GZIP_FAIL_BYTES = 300_000;
const THREE_VENDOR_RE = /^assets\/three-vendor-[^/]+\.js$/;
const STORY_CONTENT_RE = /^assets\/(stormveil|ashen-leaf|frostfang|moonshadow)-[a-f0-9]{12}-[A-Za-z0-9_-]{8}\.json$/;
const STORY_CONTENT_VILLAGES = new Set(['stormveil', 'ashen-leaf', 'frostfang', 'moonshadow']);
// 2026-09-02: the Echoes of War campaign script joined the on-demand story
// JSON set (ported out of the EchoesOfWar route chunk), so it is tracked here
// under the same per-asset caps and the totals below grew to hold it
// (raw 600,000 -> 640,000; gzip 160,000 -> 176,000; measured with it:
// 597,800 B raw / 153,785 B gzip).
const ECHOES_CONTENT_RE = /^assets\/echoes-of-war-[a-f0-9]{12}-[A-Za-z0-9_-]{8}\.json$/;
const STORY_CONTENT_PER_ASSET_RAW_FAIL_BYTES = 160_000;
const STORY_CONTENT_PER_ASSET_GZIP_FAIL_BYTES = 45_000;
const STORY_CONTENT_TOTAL_RAW_FAIL_BYTES = 640_000;
const STORY_CONTENT_TOTAL_GZIP_FAIL_BYTES = 176_000;
const STORY_EPILOGUE_RE = /^assets\/epilogues-(stormveil|ashen-leaf|frostfang|moonshadow)-[a-f0-9]{12}-[A-Za-z0-9_-]{8}\.json$/;
const STORY_EPILOGUE_TOTAL_RAW_FAIL_BYTES = 50_000;
const STORY_EPILOGUE_TOTAL_GZIP_FAIL_BYTES = 20_000;
const STORY_FIELD_CONTENT_RE = /^assets\/field-scenes-[a-f0-9]{12}-[A-Za-z0-9_-]{8}\.json$/;
const STORY_FIELD_CONTENT_RAW_FAIL_BYTES = 100_000;
const STORY_FIELD_CONTENT_GZIP_FAIL_BYTES = 30_000;
const STORY_ROAD_CONTENT_RE = /^assets\/road-events-[a-f0-9]{12}-[A-Za-z0-9_-]{8}\.json$/;
const STORY_ROAD_CONTENT_RAW_FAIL_BYTES = 64_000;
const STORY_ROAD_CONTENT_GZIP_FAIL_BYTES = 24_000;

function walk(dir) {
    const out = [];
    for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        const st = statSync(full);
        if (st.isDirectory()) out.push(...walk(full));
        else out.push({ path: full, size: st.size });
    }
    return out;
}

function fmt(bytes) {
    if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${bytes} B`;
}

function exact(bytes) {
    return `${fmt(bytes)} (${bytes.toLocaleString('en-US')} B)`;
}

let files;
try {
    files = walk(distDir);
} catch (err) {
    console.error(`[sizecheck] Could not read ${distDir}. Run the client build first.`);
    console.error(`[sizecheck] ${err.message}`);
    process.exit(1);
}

const withRel = files
    .map((file) => ({ ...file, rel: relative(distDir, file.path).replaceAll('\\', '/') }))
    .sort((a, b) => b.size - a.size);

console.log('[sizecheck] Top 20 dist assets:');
for (const file of withRel.slice(0, 20)) {
    console.log(`  ${fmt(file.size).padStart(9)}  ${file.rel}`);
}

const js = withRel.filter((file) => file.rel.endsWith('.js'));
const css = withRel.filter((file) => file.rel.endsWith('.css'));
const jsCssTotal = [...js, ...css].reduce((sum, file) => sum + file.size, 0);
const failures = [];
const sentryChunks = js.filter((file) => SENTRY_VENDOR_RE.test(file.rel));
const threeChunks = js.filter((file) => THREE_VENDOR_RE.test(file.rel));
const budgetedJsCssTotal = [
    ...js.filter((file) => !SENTRY_VENDOR_RE.test(file.rel)),
    ...css,
].reduce((sum, file) => sum + file.size, 0);
const budgetedJsCssFiles = [...js.filter((file) => !SENTRY_VENDOR_RE.test(file.rel)), ...css];
const budgetedJsCssGzipTotal = budgetedJsCssFiles.reduce((sum, file) => sum + gzipSync(readFileSync(file.path), { level: 9 }).length, 0);
const jsCssGzipTotal = [...js, ...css].reduce((sum, file) => sum + gzipSync(readFileSync(file.path), { level: 9 }).length, 0);
const storyContentAssets = withRel.filter((file) => STORY_CONTENT_RE.test(file.rel));
const echoesContentAssets = withRel.filter((file) => ECHOES_CONTENT_RE.test(file.rel));
const storyContentVillages = storyContentAssets.map((file) => file.rel.match(STORY_CONTENT_RE)?.[1]).filter(Boolean);
const storyContentGzip = [...storyContentAssets, ...echoesContentAssets].map((file) => ({ ...file, gzip: gzipSync(readFileSync(file.path), { level: 9 }).length }));
const storyContentRawTotal = storyContentGzip.reduce((sum, file) => sum + file.size, 0);
const storyContentGzipTotal = storyContentGzip.reduce((sum, file) => sum + file.gzip, 0);
const storyEpilogueAssets = withRel.filter((file) => STORY_EPILOGUE_RE.test(file.rel));
const storyEpilogueVillages = storyEpilogueAssets.map((file) => file.rel.match(STORY_EPILOGUE_RE)?.[1]).filter(Boolean);
const storyEpilogueGzip = storyEpilogueAssets.map((file) => ({ ...file, gzip: gzipSync(readFileSync(file.path), { level: 9 }).length }));
const storyEpilogueRawTotal = storyEpilogueGzip.reduce((sum, file) => sum + file.size, 0);
const storyEpilogueGzipTotal = storyEpilogueGzip.reduce((sum, file) => sum + file.gzip, 0);
const storyFieldContentAssets = withRel.filter((file) => STORY_FIELD_CONTENT_RE.test(file.rel));
const storyFieldContentGzip = storyFieldContentAssets.map((file) => ({ ...file, gzip: gzipSync(readFileSync(file.path), { level: 9 }).length }));
const storyFieldContentRawTotal = storyFieldContentGzip.reduce((sum, file) => sum + file.size, 0);
const storyFieldContentGzipTotal = storyFieldContentGzip.reduce((sum, file) => sum + file.gzip, 0);
const storyRoadContentAssets = withRel.filter((file) => STORY_ROAD_CONTENT_RE.test(file.rel));
const storyRoadContentGzip = storyRoadContentAssets.map((file) => ({ ...file, gzip: gzipSync(readFileSync(file.path), { level: 9 }).length }));
const storyRoadContentRawTotal = storyRoadContentGzip.reduce((sum, file) => sum + file.size, 0);
const storyRoadContentGzipTotal = storyRoadContentGzip.reduce((sum, file) => sum + file.gzip, 0);
const shrineBooks = withRel.filter(file => /^assets\/first-pact-scenes-[\w-]+\.json$/.test(file.rel));
const shrineBookRaw = shrineBooks.reduce((sum, file) => sum + file.size, 0);
const shrineBookGzip = shrineBooks.reduce((sum, file) => sum + gzipSync(readFileSync(file.path), {level:9}).length, 0);
if (shrineBooks.length !== 1 || shrineBookRaw > 80_000 || shrineBookGzip > 20_000) {
    failures.push(`expected one Six Shrines conversation book under 80,000 raw and 20,000 gzip bytes; found ${shrineBooks.length} (${shrineBookRaw} raw, ${shrineBookGzip} gzip)`);
}
console.log(`[sizecheck] Six Shrines conversations: ${exact(shrineBookRaw)} raw / ${exact(shrineBookGzip)} gzip.`);

if (storyContentAssets.length !== STORY_CONTENT_VILLAGES.size) failures.push(`expected exactly four content-addressed story JSON assets; found ${storyContentAssets.length}`);
if (new Set(storyContentVillages).size !== STORY_CONTENT_VILLAGES.size || storyContentVillages.some((village) => !STORY_CONTENT_VILLAGES.has(village))) {
    failures.push(`story JSON assets must contain one hashed payload for each village; found ${storyContentVillages.join(', ') || 'none'}`);
}
if (echoesContentAssets.length !== 1) failures.push(`expected exactly one content-addressed Echoes of War JSON asset; found ${echoesContentAssets.length}`);
for (const file of storyContentGzip) {
    if (file.size > STORY_CONTENT_PER_ASSET_RAW_FAIL_BYTES) failures.push(`${file.rel} is ${fmt(file.size)}; per-village story JSON threshold is ${fmt(STORY_CONTENT_PER_ASSET_RAW_FAIL_BYTES)}`);
    if (file.gzip > STORY_CONTENT_PER_ASSET_GZIP_FAIL_BYTES) failures.push(`${file.rel} is ${fmt(file.gzip)} gzip; per-village story JSON gzip threshold is ${fmt(STORY_CONTENT_PER_ASSET_GZIP_FAIL_BYTES)}`);
}
if (storyContentRawTotal > STORY_CONTENT_TOTAL_RAW_FAIL_BYTES) failures.push(`story JSON total is ${fmt(storyContentRawTotal)}; threshold is ${fmt(STORY_CONTENT_TOTAL_RAW_FAIL_BYTES)}`);
if (storyContentGzipTotal > STORY_CONTENT_TOTAL_GZIP_FAIL_BYTES) failures.push(`story JSON total is ${fmt(storyContentGzipTotal)} gzip; threshold is ${fmt(STORY_CONTENT_TOTAL_GZIP_FAIL_BYTES)}`);
console.log(`[sizecheck] On-demand story JSON: ${exact(storyContentRawTotal)} raw / ${exact(storyContentGzipTotal)} gzip across ${storyContentAssets.length} village routes + the Echoes of War script.`);
for (const file of [...storyContentGzip].sort((a, b) => b.gzip - a.gzip)) console.log(`  ${file.rel}: ${fmt(file.size)} raw / ${fmt(file.gzip)} gzip`);
if (storyEpilogueAssets.length !== STORY_CONTENT_VILLAGES.size
    || new Set(storyEpilogueVillages).size !== STORY_CONTENT_VILLAGES.size
    || storyEpilogueVillages.some((village) => !STORY_CONTENT_VILLAGES.has(village))) {
    failures.push(`epilogue JSON assets must contain one hashed payload for each village; found ${storyEpilogueVillages.join(', ') || 'none'}`);
}
if (storyEpilogueRawTotal > STORY_EPILOGUE_TOTAL_RAW_FAIL_BYTES) failures.push(`epilogue JSON total is ${fmt(storyEpilogueRawTotal)}; threshold is ${fmt(STORY_EPILOGUE_TOTAL_RAW_FAIL_BYTES)}`);
if (storyEpilogueGzipTotal > STORY_EPILOGUE_TOTAL_GZIP_FAIL_BYTES) failures.push(`epilogue JSON total is ${fmt(storyEpilogueGzipTotal)} gzip; threshold is ${fmt(STORY_EPILOGUE_TOTAL_GZIP_FAIL_BYTES)}`);
console.log(`[sizecheck] Post-finale epilogue JSON: ${exact(storyEpilogueRawTotal)} raw / ${exact(storyEpilogueGzipTotal)} gzip across ${storyEpilogueAssets.length} village routes.`);
if (storyFieldContentAssets.length !== 1) failures.push(`expected exactly one content-addressed field journey JSON asset; found ${storyFieldContentAssets.length}`);
if (storyFieldContentRawTotal > STORY_FIELD_CONTENT_RAW_FAIL_BYTES) failures.push(`field journey JSON is ${fmt(storyFieldContentRawTotal)}; threshold is ${fmt(STORY_FIELD_CONTENT_RAW_FAIL_BYTES)}`);
if (storyFieldContentGzipTotal > STORY_FIELD_CONTENT_GZIP_FAIL_BYTES) failures.push(`field journey JSON is ${fmt(storyFieldContentGzipTotal)} gzip; threshold is ${fmt(STORY_FIELD_CONTENT_GZIP_FAIL_BYTES)}`);
console.log(`[sizecheck] On-demand field journey JSON: ${exact(storyFieldContentRawTotal)} raw / ${exact(storyFieldContentGzipTotal)} gzip across ${storyFieldContentAssets.length} payload.`);
if (storyRoadContentAssets.length !== 1) failures.push(`expected exactly one content-addressed road-event JSON asset; found ${storyRoadContentAssets.length}`);
if (storyRoadContentRawTotal > STORY_ROAD_CONTENT_RAW_FAIL_BYTES) failures.push(`road-event JSON is ${fmt(storyRoadContentRawTotal)}; threshold is ${fmt(STORY_ROAD_CONTENT_RAW_FAIL_BYTES)}`);
if (storyRoadContentGzipTotal > STORY_ROAD_CONTENT_GZIP_FAIL_BYTES) failures.push(`road-event JSON is ${fmt(storyRoadContentGzipTotal)} gzip; threshold is ${fmt(STORY_ROAD_CONTENT_GZIP_FAIL_BYTES)}`);
console.log(`[sizecheck] On-demand road-event JSON: ${exact(storyRoadContentRawTotal)} raw / ${exact(storyRoadContentGzipTotal)} gzip across ${storyRoadContentAssets.length} payload.`);
if (storyRoadContentAssets.length === 1) {
    try {
        const payload = JSON.parse(readFileSync(storyRoadContentAssets[0].path, 'utf8'));
        const proseMarker = payload?.events?.[0]?.pages?.[0]?.dialogue?.[0];
        if (typeof proseMarker === 'string' && proseMarker.length >= 24
            && js.some((file) => readFileSync(file.path, 'utf8').includes(proseMarker))) {
            failures.push('road-event authored prose is still embedded in emitted JavaScript instead of loading only from its JSON asset');
        }
    } catch (err) {
        failures.push(`could not inspect road-event JSON for duplicate authored prose: ${err.message}`);
    }
}

// Sentry is observability, not product code. Allow one tightly capped chunk only
// when it stays off the initial graph; do not weaken the product-code budget.
if (sentryChunks.length > 1) failures.push(`expected at most one lazy Sentry vendor chunk; found ${sentryChunks.length}`);
for (const file of sentryChunks) {
    if (file.size > SENTRY_VENDOR_FAIL_BYTES) {
        failures.push(`${file.rel} is ${fmt(file.size)}; lazy Sentry threshold is ${fmt(SENTRY_VENDOR_FAIL_BYTES)}`);
    }
}
if (threeChunks.length !== 1) failures.push(`expected exactly one shared Three.js vendor chunk; found ${threeChunks.length}`);
for (const file of threeChunks) {
    const gzipBytes = gzipSync(readFileSync(file.path), { level: 9 }).length;
    console.log(`[sizecheck] Lazy Three.js vendor: ${fmt(file.size)} raw / ${fmt(gzipBytes)} gzip.`);
    if (file.size > THREE_VENDOR_FAIL_BYTES) {
        failures.push(`${file.rel} is ${fmt(file.size)}; Three.js vendor threshold is ${fmt(THREE_VENDOR_FAIL_BYTES)}`);
    }
    if (gzipBytes > THREE_VENDOR_GZIP_FAIL_BYTES) {
        failures.push(`${file.rel} is ${fmt(gzipBytes)} gzip; Three.js vendor gzip threshold is ${fmt(THREE_VENDOR_GZIP_FAIL_BYTES)}`);
    }
}
for (const file of js) {
    if (file.size > JS_CHUNK_FAIL_BYTES) failures.push(`${file.rel} is ${fmt(file.size)}; JS chunk threshold is ${fmt(JS_CHUNK_FAIL_BYTES)}`);
}
for (const file of css) {
    if (file.size > CSS_FILE_FAIL_BYTES) failures.push(`${file.rel} is ${fmt(file.size)}; CSS file threshold is ${fmt(CSS_FILE_FAIL_BYTES)}`);
}

// Budget what every player must download before the first lazy screen. Generic
// per-chunk ceilings missed regressions in the entry + render-blocking CSS graph.
let initialRefs = [];
try {
    const html = readFileSync(join(distDir, 'index.html'), 'utf8');
    initialRefs = [...new Set(
        [...html.matchAll(/(?:src|href)="\/([^"?]+\.(?:js|css))(?:\?[^" ]*)?"/g)].map((match) => match[1]),
    )];
    const initialFiles = initialRefs.map((rel) => ({ rel, path: join(distDir, rel), size: statSync(join(distDir, rel)).size }));
    const initialRaw = initialFiles.reduce((sum, file) => sum + file.size, 0);
    const initialGzip = initialFiles.reduce((sum, file) => sum + gzipSync(readFileSync(file.path), { level: 9 }).length, 0);
    const entryRef = moduleEntryReference(html);
    const entryFile = initialFiles.find((file) => file.rel === entryRef);

    console.log(`[sizecheck] Initial JS/CSS graph: ${fmt(initialRaw)} (${initialRaw.toLocaleString("en-US")} B) raw / ${fmt(initialGzip)} (${initialGzip.toLocaleString("en-US")} B) gzip across ${initialFiles.length} files.`);
    if (initialRefs.some((rel) => SENTRY_VENDOR_RE.test(rel))) {
        failures.push('lazy Sentry vendor is referenced by index.html and would delay healthy-player startup');
    }
    if (initialRefs.some((rel) => THREE_VENDOR_RE.test(rel))) {
        failures.push('lazy Three.js vendor is referenced by index.html and would delay startup');
    }
    if (!entryRef || !entryFile) {
        failures.push('could not identify the type="module" Vite entry in index.html');
    } else if (entryFile.size > ENTRY_JS_FAIL_BYTES) {
        failures.push(`${entryFile.rel} is ${fmt(entryFile.size)}; entry JS threshold is ${fmt(ENTRY_JS_FAIL_BYTES)}`);
    }
    if (initialRaw > INITIAL_GRAPH_FAIL_BYTES) {
        failures.push(`initial JS/CSS graph is ${fmt(initialRaw)}; threshold is ${fmt(INITIAL_GRAPH_FAIL_BYTES)}`);
    }
    if (initialGzip > INITIAL_GRAPH_GZIP_FAIL_BYTES) {
        failures.push(`initial JS/CSS graph is ${fmt(initialGzip)} gzip; threshold is ${fmt(INITIAL_GRAPH_GZIP_FAIL_BYTES)}`);
    }
} catch (err) {
    failures.push(`could not measure initial index.html graph: ${err.message}`);
}

// Report what each on-demand consumer transfers after startup. Story Hall loads
// one village payload; the admin VN editor intentionally loads all four. The
// Vite manifest provides the real static JS/CSS closure, including shared chunks.
let villageViewBytes = 0;
try {
    const manifest = JSON.parse(readFileSync(join(distDir, '.vite', 'manifest.json'), 'utf8'));
    villageViewBytes = villageWalkCodeBytes(distDir, manifest);
    const entries = Object.entries(manifest);
    const journeyImages = new Set(entries.filter(([source]) => source.startsWith('src/assets/first-pact/journey/'))
        .map(([, asset]) => asset.file));
    const campaignArt = withRel.filter(({rel}) => /\.(?:avif|gif|ico|jpe?g|png|svg|webp)$/i.test(rel) &&
        (journeyImages.has(rel) || rel.startsWith('assets/field/') || rel.startsWith('scenes/first-pact/') ||
            rel.startsWith('scenes/story/first-pact-') || rel.startsWith('portraits/first-pact-') ||
            rel.startsWith('first-pact-plates/')));
    const campaignBytes = campaignArt.reduce((sum, file) => sum + file.size, 0);
    // Both regional tile tiers plus 161 visit-loaded wildlife sheets, with the usual 64 KiB margin.
    // 2026-12-24 FIRST PACT FRONTIER: the road kit and the landmark sheet (two 1024px atlases,
    // 543,784 B together; re-encoding at lower quality saved under 80 KB and softened them) and the
    // rest of the frontier art read 48,981,745 B. It is all loaded on a visit. The owner said
    // "trim what you can then raise the cap if theres nothing left to trim".
    // 2026-12-24 PAINTED FRONTIER: the 83 frontier places are now one painting each, and this count
    // includes them (public/first-pact-plates). AVIF took them from 24,951,064 B to 13,320,633 B with
    // no difference visible side by side. A visit loads only the painting of the place it enters.
    // Three story backdrops and one portrait add 324,937 B. The owner asked for the places to be
    // painted, and to "fix and finish" the open size question.
    // The same day Echo Cut, the first of the older roads, was painted whole after the owner said its stamped
    // trees looked "just thrown there". The other five followed (4,917,851 B) on "Yes use the credits make
    // sure the first pact world all looks the same". All six shipped at two sizes then. They have since been
    // recut and repainted at one size for every screen, so their two terms below are more than they use.
    // Six older towns followed under the same request, also at two sizes (3,728,260 B).
    // The last two towns and six side places followed (5,777,187 B). The 48 old map files the paintings
    // replaced were removed first (2,947,500 B).
    const campaignArtLimit = 62_627_315 + 920_910 + 4_917_851 + 3_728_260 + 5_777_187 - 2_947_500 + 64 * 1024;
    console.log(`[sizecheck] Six Shrines art: ${exact(campaignBytes)} across ${campaignArt.length} delivered images.`);
    if (campaignBytes > campaignArtLimit) failures.push(`Six Shrines art is ${exact(campaignBytes)}; approved limit is ${exact(campaignArtLimit)}`);
    const byFile = new Map(entries.map(([key, value]) => [value.file, { key, ...value }]));
    const kunai = entries.find(([, value]) => value.src === 'src/components/KunaiFishing.tsx')?.[1];
    if (!kunai?.isDynamicEntry) throw new Error('kunai fishing must remain a lazy entry');
    const kunaiFiles = [kunai.file, ...(kunai.css ?? [])];
    const kunaiBytes = kunaiFiles.reduce((sum, file) => sum + statSync(join(distDir, file)).size, 0);
    console.log(`[sizecheck] Lazy kunai fishing: ${exact(kunaiBytes)} JS/CSS (${KUNAI_FISHING_LAZY_FAIL_BYTES.toLocaleString('en-US')} B ceiling).`);
    if (kunaiFiles.some(file => initialRefs.includes(file))) failures.push('kunai fishing entered the startup graph');
    if (kunaiBytes > KUNAI_FISHING_LAZY_FAIL_BYTES) failures.push(`kunai fishing is ${kunaiBytes} B; lazy JS/CSS threshold is ${KUNAI_FISHING_LAZY_FAIL_BYTES.toLocaleString('en-US')} B`);
    const routeClosure = (source) => {
        const found = entries.find(([, value]) => value.src === source);
        if (!found) throw new Error(`manifest entry for ${source} was not emitted`);
        const visited = new Set();
        const transfer = new Set();
        const visit = (key) => {
            if (visited.has(key)) return;
            visited.add(key);
            const item = manifest[key] ?? byFile.get(key);
            if (!item) throw new Error(`manifest dependency ${key} is missing`);
            if (/\.(?:js|css)$/.test(item.file)) transfer.add(item.file);
            for (const cssFile of item.css ?? []) transfer.add(cssFile);
            for (const imported of item.imports ?? []) visit(imported);
        };
        visit(found[0]);
        for (const initial of initialRefs) transfer.delete(initial);
        const routeFiles = [...transfer].map((rel) => ({ rel, path: join(distDir, rel), size: statSync(join(distDir, rel)).size }));
        return {
            raw: routeFiles.reduce((sum, file) => sum + file.size, 0),
            gzip: routeFiles.reduce((sum, file) => sum + gzipSync(readFileSync(file.path), { level: 9 }).length, 0),
            count: routeFiles.length,
        };
    };
    const storyHall = routeClosure('src/screens/StoryBoss.tsx');
    const villageJson = storyContentGzip.filter((content) => STORY_CONTENT_RE.test(content.rel));
    for (const content of [...villageJson].sort((a, b) => a.rel.localeCompare(b.rel))) {
        const village = content.rel.match(STORY_CONTENT_RE)?.[1] ?? content.rel;
        console.log(`[sizecheck] Story Hall / ${village}: ${exact(storyHall.raw + content.size)} raw / ${exact(storyHall.gzip + content.gzip)} gzip (${storyHall.count} incremental JS/CSS + one village JSON).`);
    }
    const echoesRoute = routeClosure('src/screens/EchoesOfWar.tsx');
    for (const content of storyContentGzip.filter((entry) => ECHOES_CONTENT_RE.test(entry.rel))) {
        console.log(`[sizecheck] Echoes of War: ${exact(echoesRoute.raw + content.size)} raw / ${exact(echoesRoute.gzip + content.gzip)} gzip (${echoesRoute.count} incremental JS/CSS + the campaign script JSON).`);
    }
    const admin = routeClosure('src/screens/AdminPanel.tsx');
    const villageJsonRawTotal = villageJson.reduce((sum, file) => sum + file.size, 0);
    const villageJsonGzipTotal = villageJson.reduce((sum, file) => sum + file.gzip, 0);
    console.log(`[sizecheck] Admin Visual Novels: ${exact(admin.raw + villageJsonRawTotal)} raw / ${exact(admin.gzip + villageJsonGzipTotal)} gzip (${admin.count} incremental JS/CSS + four village JSON).`);
} catch (err) {
    failures.push(`could not measure on-demand routes from Vite manifest: ${err.message}`);
}

if (budgetedJsCssTotal > TOTAL_JS_CSS_WARN_BYTES) {
    console.warn(`[sizecheck] WARN budgeted product JS/CSS is ${fmt(budgetedJsCssTotal)} (all emitted: ${fmt(jsCssTotal)}).`);
}
// 2026-11-03 CHRONICLE EXPANSION: 32 card definitions, art paths, and the two
// new effects bring the built product total to 9,812,645 B. Allow the measured
// ~12.3 KB feature growth with the existing margin. The initial graph is
// 396,681 B gzip against its 399,000 B ceiling.
const CHRONICLE_JS_CSS_FAIL_BYTES = 9_822_500;
// 2026-11-06 HARVESTING (Kama Reaping): a third gathering minigame, its meadow
// blooms and the Outpost Harvesting tab. Trimmed first, at the owner's request:
// the retired cast-and-reel fishing UI (~20 KB), the duplicate harvest Outpost
// panel, and a packed meadow table. Even so, merged with main 6ce0a88e4e it
// measures ~9,828,000 B with the production env. Owner: "do what makes most
// sense for the game and the players". The rest is the minigame itself: the
// server re-scoring module, the canvas, and the keyboard/tap mode that makes
// it playable without a swipe. All of it is lazy, loaded when a meadow opens.
// Startup is ~397,470 B gzip against the unchanged 399,000 B gate. Revert this
// line to drop the allowance.
const HARVESTING_JS_CSS_FAIL_BYTES = 9_832_500;
// 2026-11-07 BOSS TRANSFORMATIONS (docs/boss-transformations.md): tower floors
// 5/10/15 and the four final Kage transform mid-fight, with a phase chip, aura
// and a visual-novel cut-scene. Main 8a29d447be measured 9,832,138 B; merged
// with it the branch measures 9,841,332 B with the production env (+9.2 KB: the
// form reveal, chip, aura and lazy cut-scene; its stylesheet already compacted).
// Owner approved the raise ("Raise both caps"); this keeps a ~2.2 KB margin.
// Startup is 398,490 B gzip against the unchanged 399,000 B gate. Revert this
// line to drop the allowance.
const BOSS_FORMS_JS_CSS_FAIL_BYTES = 9_843_500;
// 2026-11-09 NPC ROSTER: the shared, retrying registry loader and eight local
// model pins measure 9,833,269 B, 769 B above the previous total-code ceiling.
// Allow 2 KiB for this lazy map feature. Per-NPC revisions live in a separate
// hashed JSON asset (currently 673 B), rather than growing executable code.
// Startup, per-chunk and on-demand-route ceilings remain independently enforced.
const NPC_ROSTER_JS_CSS_FAIL_BYTES = HARVESTING_JS_CSS_FAIL_BYTES + 2048;
// 2026-11-11 CHRONICLE DIRECT STRIKE: the card duel's painted direct-attack
// animation (lunge, strike and impact plates) and the shorter Tribute Summon
// (auto-offered Tributes, the summon taking the Tribute's zone, a TRIBUTE
// badge). Trimmed first: ~3.5 KB of dead CSS (tower score dossier, pet arena
// takeover, profession respec panel, spire result title, caravan objective).
// Even so it measures 9,845,265 B with the production env; the Docker image
// read ~93 B more than a local build on 2026-11-09.
// All of it is lazy, loaded with the duel board; startup is 398,270 B gzip
// against the unchanged 399,000 B gate. Owner approved this raise. Revert this
// line to drop the allowance.
const DIRECT_STRIKE_JS_CSS_FAIL_BYTES = 9_846_000;
// 2026-11-10 INTERIOR AVATARS: fitted player movement in Strongholds, the
// Hollow Gate default-style path and the weekly actor add renderer code.
// Keep the 26.5 KB avatar allowance relative to main's approved product limit
// so joining the two releases retains both independently measured allowances.
// Sprite pixels and revision metadata are loaded separately. Startup,
// per-chunk and on-demand-route limits are unchanged.
const INTERIOR_AVATAR_JS_CSS_FAIL_BYTES = DIRECT_STRIKE_JS_CSS_FAIL_BYTES + 26_500;
// The CI build with Sentry enabled emits 9,875,818 B of product JS/CSS.
// Allow 4 KiB for the equipped-model sprite loader and battle rendering code.
const COMBAT_SPRITE_JS_CSS_FAIL_BYTES = INTERIOR_AVATAR_JS_CSS_FAIL_BYTES + 4 * 1024;
// Owner-approved 2026-11-12. The open-world player-model pass (paced walk/run,
// WASD turns that pivot instead of braking, turn-page warming, retry backoff,
// Reduce Motion facing) added about 1.5 KB of lazy world code; the Production
// Image read 9,877,458 B against the combat-sprite threshold. A dead-rule scan
// of the shipped CSS found only 90 B to remove. The startup gzip gate is unchanged.
const PLAYER_GAIT_JS_CSS_FAIL_BYTES = COMBAT_SPRITE_JS_CSS_FAIL_BYTES + 2 * 1024;
// Owner-approved 2026-11-12: the 2D/3D world avatar setting adds about 590 B
// with dead CSS already exhausted. Allow 1 KiB on top of the player-gait pass.
const AVATAR_MODE_JS_CSS_FAIL_BYTES = PLAYER_GAIT_JS_CSS_FAIL_BYTES + 1024;
// Owner-approved 2026-11-13 (PR #106): main measured 9,879,115 B with the CI
// Sentry build args (553 B left), and the world-figure loading work adds
// 2,445 B: fast presentation-flag retry, boot prefetch, give-up reporting, and
// own-figure decode and fetch priority. Allow 3 KiB.
const FIGURE_LOADING_JS_CSS_FAIL_BYTES = AVATAR_MODE_JS_CSS_FAIL_BYTES + 3 * 1024;
// Owner-approved 2026-11-17. Main d813e1214c's Production Image read 9,883,287 B, 547 B
// over, after #118 (payment reversals list) and #120 (Awakening odds before purchase), so
// those fixes could not deploy. The sector-arrival + launch-compliance PR adds about 600 B
// more: the first frame painted during the position round trip, the travel-wait floor
// decode, a neutral age screen, and the privacy/DSA text. Dead CSS is exhausted (one 165 B
// rule left); that PR already folded 17 duplicate screen-reader-only rules into .ui-sr-only.
// Allow 2 KiB. The startup gzip gate is unchanged.
const LAUNCH_COMPLIANCE_JS_CSS_FAIL_BYTES = FIGURE_LOADING_JS_CSS_FAIL_BYTES + 2 * 1024;
// Owner-approved 2026-11-18. Main c4a0c3281c's Production Image read 9,884,479 B (309 B
// left), and the NPC arrival + depth-layer fix adds 2,168 B with the production env: the
// arrival step off residents' tiles (shared with the server), one depth-sorted NPC layer
// per board, and the resident tile table splitting into its own chunk. Either half alone
// is still over, and dead CSS is exhausted. Allow 3 KiB; 2 KiB would leave under 100 B
// after the Docker image's extra ~93 B. The startup gzip gate is unchanged.
const NPC_ARRIVAL_LAYER_JS_CSS_FAIL_BYTES = LAUNCH_COMPLIANCE_JS_CSS_FAIL_BYTES + 3 * 1024;
// Owner-approved 2026-11-19: the Unmapped Coast, the second world at level 50. Its first
// client slice is the quest-line panel (World Quests tab, Sector Info, the Sage's dialog),
// the boat on the world map, the coast's own atlas and sector screen, and the Hold chip.
// A local build measures 9,910,637 B, 28,557 B more than before; the production env reads
// about 2 KB above a local build. None of it is in the startup graph (398,396 B gzip
// against the unchanged 399,000 B gate), and the coast's map data is served by
// /api/coast/world rather than bundled. Allow 30 KiB. Revert this line to drop it.
// Re-based 2026-11-22 when main merged in: the coast steps below were measured on a main
// that did not yet have the NPC arrival step above, so they stack on it. Both were
// approved by the owner for their own cost; this adds no allowance of its own.
const COAST_JS_CSS_FAIL_BYTES = NPC_ARRIVAL_LAYER_JS_CSS_FAIL_BYTES + 30 * 1024;
// Owner-approved 2026-11-19 ("Yes, approve it" to a 16 KB step so the remaining quests
// fit). The coast's quest catalogue grew from three quests to nine, and the interiors,
// journal paintings and Hold art were wired in: a local build reads 9,915,240 B, 268 B
// under the step above. Each further quest adds about 500 B, all of it the names and
// descriptions of its quest items (shared/quest-items.ts), which load only on screens
// that show a quest item. Eleven of the plan's twenty quests are still to come. None of
// this is in the startup graph (398,453 B gzip against the unchanged 399,000 B gate).
// Allow 16 KiB. Revert this line to drop it.
const COAST_QUESTS_JS_CSS_FAIL_BYTES = COAST_JS_CSS_FAIL_BYTES + 16 * 1024;
// Owner-approved 2026-11-20 ("Yes, approve it" to 4 KB here and 1 KB on the startup
// gate). The coast's remaining screens landed: patrols, exploring, the clan and
// Landing screen, and the choice of dock. A local build read 9,931,698 B, 194 B under
// the step above, but the image's VITE_* env adds about 2 KB and read 9,934,296 B,
// 2,404 B over, so no deploy could pass. All of it loads only on the coast. Allow
// 4 KiB, which leaves ~1.7 KB with the image's env. Revert this line to drop it.
const COAST_SCREENS_JS_CSS_FAIL_BYTES = COAST_QUESTS_JS_CSS_FAIL_BYTES + 4 * 1024;
// Owner: "Let Codex apply final measured allowances" for the coast works, journal, map states and full-admin screen.
// With production-length settings product JS/CSS went from 9,934,662 to 9,945,965 B.
// The owner was also shown, in the server session, that the step covers more than the
// works and admin screens first agreed to, and kept it (2026-11-20, "Yes, keep both").
const COAST_WORKS_ADMIN_JS_CSS_FAIL_BYTES = COAST_SCREENS_JS_CSS_FAIL_BYTES + 11_303;
// 2026-11-21: the coast's quests named people and places the screen never showed. Each keeper now stands in
// the doorway of the counter they keep, a quest's boss stands where it is fought, and the game's own painted
// scroll marks the sectors and sites where a quest has something to do (api/quests/_coast-presence.ts decides
// who and where; CoastWorld and CoastPatrols draw it). Owner approved a step for exactly this in the server
// session, shown the estimate first: "Yes, up to 3 KB". With production-length settings product JS/CSS went
// from 9,946,911 to 9,947,740 B, so the step is the 829 B it cost and not the 3 KB offered. All of it loads
// only on the coast; the startup graph did not change. Revert this line to drop it.
const COAST_FIGURES_JS_CSS_FAIL_BYTES = COAST_WORKS_ADMIN_JS_CSS_FAIL_BYTES + 829;
// 2026-11-21: a finished coast quest can be heard again from its first line ("Hear it again" in the journal,
// the server's read-only `recall`), and a coast scene plays a story theme the game already ships, picked by
// region on the server (REGION_SCORES in api/quests/_views.ts), over road ambience. No music file was added.
// Owner was shown both as work that needs client bytes and said "build the rest of them", then for the music
// "pick music currently in the game". With production-length settings product JS/CSS went from 9,947,740 to
// 9,948,282 B, so the step is the 542 B it cost. The replay loads with the journal; the startup graph grew by
// 2 B gzip. Revert this line to drop it.
const COAST_REPLAY_SCORE_JS_CSS_FAIL_BYTES = COAST_FIGURES_JS_CSS_FAIL_BYTES + 542;
// The eight coast achievement rows and their journal art lookup add 1,069 bytes with production settings.
// Measured 9,948,525 to 9,949,594 bytes. Owner approved the measured code allowance on 2026-11-21.
const COAST_ACHIEVEMENT_JS_CSS_FAIL_BYTES = COAST_REPLAY_SCORE_JS_CSS_FAIL_BYTES + 1_069;
// 2026-11-21: the people of the coast. The story speaks of families, fishers and sixty people waiting at a cairn,
// and the map showed nobody. The server now says who stands where for each player and the one line each says
// (api/quests/_coast-residents.ts); the client draws them with the figure the keepers already use and shows the
// line where patrol messages show. Owner approved the plan with its size step named ("Yes, start"). With
// production-length settings product JS/CSS went from 9,949,594 to 9,949,818 B, so the step is the 224 B it
// cost. Loads only on the coast. Revert this line to drop it.
const COAST_PEOPLE_JS_CSS_FAIL_BYTES = COAST_ACHIEVEMENT_JS_CSS_FAIL_BYTES + 224;
// Settlement and hall pass. Owner: "Apply the measured allowances" (2026-11-21).
// Shown the figure in the server session as well (16,336 B), the owner said "i approve the size increase".
// With production-length settings the tree then read 9,961,299 B, 4,992 B under this cap.
const COAST_STREET_AND_HALLS_JS_CSS_FAIL_BYTES = COAST_PEOPLE_JS_CSS_FAIL_BYTES + 14_176 + 1_968 + 192;
// Measured with the production-image VITE_* values and HEAD. The owner was shown the exact 2,728 B excess
// (9,969,019 B total) and delegated the decision: "do what is best for the game" (2026-11-21).
const COAST_TOWN_JS_CSS_FAIL_BYTES = COAST_STREET_AND_HALLS_JS_CSS_FAIL_BYTES + 2_728;
// 2026-11-22: the rest of the clan town, the Attack button for players met on the coast, and the
// clues found inside the Hollow Sentinel and the Leash Garrison. With production-length settings
// product JS/CSS read 9,973,578 B after the town and 9,974,371 B after the attack and the clues.
// The story-fight overlay then moved out of the startup download (StoryBossFightView, -3,363 B
// gzip at startup, now 397,780 of 400,000) at a cost of 1,420 B here, reading 9,975,791 B,
// 6,772 B over. No unused CSS was found in any new or changed stylesheet. The owner was shown
// the figure and a step of about 7 KB and said "I accept the size decision". Allow 7 KiB, which
// leaves 396 B with the production settings. All of it loads only on the coast or with a story
// fight. Revert this line to drop it.
const COAST_CLUES_JS_CSS_FAIL_BYTES = COAST_TOWN_JS_CSS_FAIL_BYTES + 7 * 1024;
// 2026-11-26: the Hall Tower, the Card Hall's six-duelist ladder (the tower view, its lessons and
// bout table, and the Card Hall result and resume wiring). Main's own production image read
// 9,976,769 B, 2,490 B under the cap, and the tower adds about 9.7 KB, so the merge read
// 9,986,452 B, 7,193 B over. A fresh dead-class scan of the build found nothing removable (every
// hit was a class built at runtime). The owner was shown the figure and approved "a named 8 KiB
// size-limit step for the Hall Tower". With the production settings the merge then read
// 9,988,661 B; the tower's own trims (compacted styles, lessons read from the Card Clash
// tutorial pages instead of copied, art paths built from ids, deck names kept server-side,
// shorter status lines) brought it to 9,987,238 B, 213 B under, after main's #169 (+~240 B).
// All of it loads only inside the Card Hall. Revert this line to drop it.
const HALL_LADDER_JS_CSS_FAIL_BYTES = COAST_CLUES_JS_CSS_FAIL_BYTES + 8 * 1024;
// 2026-11-29: the full-game audit branch. It cut the STARTUP graph ~17 KB gzip (the two fight
// hosts now load as one lazy chunk, 400,363 -> 383,630 B with the production settings), and
// that split costs lazy-chunk overhead; the Tavern's Global/Village tabs, the restore's
// battle-lock deadline and the moderation room option add ~2.4 KB more. With the production
// settings the branch read 9,989,274 B, 1,823 B over. Dead CSS was already exhausted (the
// 11-17 scan). The owner approved "a +3 KB step" (AUDIT_2026_11_29). The startup gate above is
// unchanged. Revert this line to drop it.
const AUDIT_2026_11_29_JS_CSS_FAIL_BYTES = HALL_LADDER_JS_CSS_FAIL_BYTES + 3 * 1024;
// Roster deltas (architecture item 2, 2026-11-29): clients fetch only the players that
// changed instead of the whole roster each minute (lib/roster-delta.ts). The branch read
// 9,990,773 B, 250 B over (about 340 B with the production image). A dead-code hunt found
// nothing safe: dead CSS is exhausted, the duplicate rules are deliberate overrides, and
// unused exports are already tree-shaken. The owner approved "a +1 KB step". Revert to drop it.
const ROSTER_DELTA_JS_CSS_FAIL_BYTES = AUDIT_2026_11_29_JS_CSS_FAIL_BYTES + 1024;
// 2026-12-03: Keeper's Path as the Card Hall's game mode (the entrance card shows the
// route, the run in progress and the record; the path gains Oaths, elite boons, Second
// Wind, a score and a Keepers-ahead row). With the production settings the branch read
// 9,986,288 B, 4,741 B over the 9,981,547 B limit, while main had 324 B left. The owner
// was shown the figure and approved the raise ("Raise", a named 6 KiB step). The same day
// the run screen became a drawn path (every act's stops, links and Keepers up front) and
// three blessings that set the board were added; that read 9,989,787 B after trimming,
// 2,096 B over the 6 KiB step. The owner was shown what cutting would remove and approved
// "Raise it to 8 KiB". More style trims then brought it to 9,989,607 B, 132 B under. All
// of it loads only inside the Card Hall; the startup gate is unchanged. It stacks on the
// Building Activities step below, which landed on main first from the same base. Merged
// with that main (47b8c8b9d1) and with redundant button rules removed, it reads
// 9,995,781 B, 102 B under. Revert its line to drop it.
// 2026-11-30 HEADROOM PASS: the first step DOWN. With the image's VITE_* env main
// 97338d1dc4 read 9,980,216 B, 7,235 B under the 9,987,451 B the steps above add up to.
// Two trims, neither of which changes what any screen does, took about 26 KB out:
//   - the build now replaces the JSON POST options literal, written out at 239 fetch()
//     call sites, with a call to one shared helper (shinobij.client/scripts/
//     json-post-init.mjs; the source files are unchanged): about 16.8 KB;
//   - twelve more pure-literal tables in lazy chunks ship packed
//     (STATIC_LITERAL_TABLES in vite.config.ts): about 9.1 KB.
// Moving the AI fight host's runtime out of startup (see the startup gzip gate) gave
// about 4 KB of that back as new chunk boundaries. Net the tree reads 9,958,621 B,
// 21,595 B less. This takes 10,000 B of that off the limit for good, so the win
// cannot be spent without a new owner-approved step, and leaves the rest as headroom
// (about 19 KB, up from 7.2 KB). It is subtracted from the largest step so that a later
// approved step still stacks on top of it. A future trim should grow this number.
const HEADROOM_PASS_TRIM_BYTES = 10_000;
// Six world-map counter activities measure 9,987,604 B with the CI build settings.
// The approved 6 KiB allocation covers the 6,057 B above the prior ceiling.
const BUILDING_ACTIVITIES_JS_CSS_FAIL_BYTES = ROSTER_DELTA_JS_CSS_FAIL_BYTES + 6 * 1024;
// Keeper's Path game mode: the owner-approved 8 KiB step (see the 2026-12-03 note above).
const KEEPER_PATH_MODE_JS_CSS_FAIL_BYTES = BUILDING_ACTIVITIES_JS_CSS_FAIL_BYTES + 8 * 1024;
// Tempest Crown, the wider Warden burst and pet cast origins measure 9,997,066 B with the CI
// build settings, 1,183 B above the prior ceiling. Owner-approved 2 KiB step (2026-12-04).
const TEMPEST_CROWN_JS_CSS_FAIL_BYTES = KEEPER_PATH_MODE_JS_CSS_FAIL_BYTES + 2 * 1024;
// Academy tutorial + first session (#199, with one-round-trip sector arrival) measures
// 10,002,754 B with the CI build settings, 4,823 B above the prior ceiling; Clan
// Objectives (#198) needs about 2.4 KB more. Owner-approved 8 KiB step covering both
// (2026-12-04), after the tutorial's startup-chunk split was removed.
const FIRST_SESSION_JS_CSS_FAIL_BYTES = TEMPEST_CROWN_JS_CSS_FAIL_BYTES + 8 * 1024;
// Owner-approved 2026-12-04 ("trim what you can then raise the cap"). The Elemental
// Relic Dungeons (docs/elemental-relic-dungeons-plan.md) add the element-aware dungeon
// map, the card and pet room flows, the five Wardens' forms, their VN lines and portrait
// routing. A local build read 10,004,146 B. Moving the five key ids into
// shared/elemental-dungeon-keys.ts kept the dungeon catalog out of the item tables and
// the pet worker, which saved 802 B, so a local build reads 10,003,344 B, 7,461 B over.
// The production env reads about 2 KB above a local build. Allow 10 KiB. The startup
// gzip gate is unchanged. The Tempest Crown, first-session and this step were each
// measured without the others, so this one stacks on the first-session step. Revert
// this line to drop it.
const ELEMENTAL_DUNGEONS_JS_CSS_FAIL_BYTES = FIRST_SESSION_JS_CSS_FAIL_BYTES + 10 * 1024;
// Owner-approved 2026-12-04 ("trim then raise if needed"). The Hollow Gate depth tiers
// (deep stair to floor 20, weekly affix, Deepest Floor boards) and the one tower hub
// (Endless Tower in the Battle Towers lobby, the Spire board) took the branch to
// 10,022,465 B with the CI build env, 14,294 B over. A trim pass found nothing left:
// every pure-literal lazy table is already packed and dead CSS was used up earlier.
// Allow 16 KiB. The startup gzip gate is unchanged. Revert this line to drop it.
const HOLLOW_GATE_DEPTH_JS_CSS_FAIL_BYTES = ELEMENTAL_DUNGEONS_JS_CSS_FAIL_BYTES + 16 * 1024;
// 2026-12-01 CLAN OBJECTIVES (docs/clan-objectives-plan.md, Phase 1): the objective card on
// the Clan Hall Overview (three bars, donations, contributor board, finale lobby and fight).
// With the production settings it adds 8,555 B (9,985,736 B against 9,981,547 B) after a
// 4.3 KB trim: the server sends the display text so the card imports no catalog, and its
// CSS uses short class names. All of it loads with the Clan Hall; the startup graph does
// not change. The owner approved "Raise cap ~8 KiB" (CLAN_OBJECTIVES). Revert to drop it.
// Merged with main (Building Activities, Keeper's Path, Tempest Crown, First Session), the
// clan steps stack on FIRST_SESSION, the last step main landed first from the same base.
// Merged again with Elemental Dungeons and Hollow Gate depth (#201), they stack on
// HOLLOW_GATE_DEPTH, main's last step, since each was measured without the other.
const CLAN_OBJECTIVES_JS_CSS_FAIL_BYTES = HOLLOW_GATE_DEPTH_JS_CSS_FAIL_BYTES + 8 * 1024;
// 2026-12-02 CLAN OBJECTIVES Phases 2-3: the Legendary Blade panel, Guard and ally
// heal/shield in the tower command bar, the clan jutsu and the inventory Scroll slot
// (components/ClanScrollSlot.tsx). With the production settings they came to about 3.5 KB
// over after trims: dead CSS (the warfront roster role rules, an achievement style, a
// tower pan rule) and the inventory slot's inline image and count styles moved to CSS.
// Nothing reaches the startup graph. The owner said "trim if you can, raise if you have
// to" (CLAN_PHASE_3). Revert to drop it.
// Phase 4 (Seal a Tailed Beast) added the sealed-beast line on the objective card, the
// boosted level on the Upgrades tab and the boost helpers (shared/beast-seal.ts): about
// 1.6 KB, 1.2 KB past the step. The remaining dead-CSS candidates were all false
// positives (`:not(.is-x)` and `is-${x}` rules), so the step grew 4 KiB → 6 KiB.
const CLAN_PHASE_3_JS_CSS_FAIL_BYTES = CLAN_OBJECTIVES_JS_CSS_FAIL_BYTES + 6 * 1024;
// 2026-12-02 CLAN BOSS ON THE MAP + TAILED BEASTS (Phase 4): the Clan Boss stands and
// patrols its operation sector for clan members (components/SectorClanBossStandee,
// ClanBossMapOverlay, clanBossPatrol in lib/world-boss-patrol), and the nine beasts'
// portraits, battle bodies, lobby portraits and walk sheets resolve on the client. With
// the production settings that read 10,000,056 B, 4,173 B over, after a 2.9 KB trim: the
// client imports a nine-id art module (shared/tailed-beast-art.ts) instead of the beast
// catalog and its lore, and the standee's idle-sprite fallback and its two CSS rules went
// once every boss had a walk sheet. Nothing reaches the startup graph. The owner said
// "trim if you can, raise if you have to" (CLAN_BEAST_MAP). Revert to drop it.
const CLAN_BEAST_MAP_JS_CSS_FAIL_BYTES = CLAN_PHASE_3_JS_CSS_FAIL_BYTES + 5 * 1024;
// 2026-12-03 CLAN SPIRITS (the Summoning Contract objective): the four spirit cards in the
// tower jutsu bar, the spirit summon in the fight, the painted arrival plate in
// PetSummonEntrance, and the Scroll slot holding either clan scroll with its uses left
// (5 per clan win). With the production settings that read 10,004,904 B, 3,901 B over,
// after a 1 KB trim: the client imports the
// spirits' names and blurbs only (CLAN_SPIRIT_INFO) and the combat kits tree-shake away.
// Nothing reaches the startup graph. The owner said "trim if you can, raise if you have
// to" (CLAN_SPIRITS). Revert to drop it.
const CLAN_SPIRITS_JS_CSS_FAIL_BYTES = CLAN_BEAST_MAP_JS_CSS_FAIL_BYTES + 4608;
// 2026-12-03 CLAN OBJECTIVE FIXES (the audit pass): the won-run picker, lock reasons, the
// boost/scroll/trophy line on the objective card, donation and finale toasts, uses badges
// and the 0-uses note in the fight, the Scroll slot's loading and no-clan states, and the
// Training preview reading the clan's training boost. With the production settings that
// read 10,007,331 B, 1,720 B over, after the card's local view type was folded into the
// shared one. Nothing reaches the startup graph. Same owner rule (CLAN_SPIRITS). Revert to drop it.
const CLAN_OBJECTIVE_FIXES_JS_CSS_FAIL_BYTES = CLAN_SPIRITS_JS_CSS_FAIL_BYTES + 2048;
// 2026-12-04 CLAN OBJECTIVE TIE-IN: the member's own reward line on a won objective,
// the Beast Cloak note in the tower fight, and the admin clan-objective view and
// repairs in the operations section. Locally that read 10,008,667 B, 1,008 B over,
// after the admin tools were cut from about 2.2 KB to 1 KB. Nothing reaches the startup
// graph. Same owner rule (CLAN_SPIRITS). Revert to drop it.
const CLAN_OBJECTIVE_TIE_IN_JS_CSS_FAIL_BYTES = CLAN_OBJECTIVE_FIXES_JS_CSS_FAIL_BYTES + 2048;
// 2026-12-04 CLAN + MAIN MERGE: with main's Building Activities, Keeper's Path and Tempest
// Crown merged in, the combined tree read 10,029,584 B, 3,493 B over the stacked steps
// (each branch's steps were measured against its own base, and the shared chunks the
// two now both reach grew). The dead-CSS candidates were already spent in the earlier
// clan passes. CI's production build (PR #198, run 47458833640) then read 10,032,079 B,
// 2,495 B more than that local build and 1,892 B over a 4 KiB step, so the step is
// 7 KiB, about 1.2 KB of margin over the CI reading. Same owner rule (CLAN_SPIRITS).
// Merged again with main's First Session step (#199), which the clan chain now stacks on,
// the local build read 10,034,832 B (about 10,037,330 B on CI). Stacking on First Session
// carried its full 8 KiB, more than the merge needed, so this step came DOWN from 7 KiB to
// 4.5 KiB, leaving about 1.5 KB over the expected CI reading.
// Merged a third time with Elemental Dungeons and Hollow Gate depth (#201), the clan chain
// stacks on HOLLOW_GATE_DEPTH and the local build read 10,063,142 B, 2,373 B under a
// 4.5 KiB step: less than CI's usual ~2.5 KB extra. A 6 KiB step then failed on CI
// (run 47555110263), which read 10,068,323 B, 5.1 KB above the local build and 1,272 B
// over. The step is 9 KiB, about 1.8 KB of margin over that CI reading. Same owner rule
// (CLAN_SPIRITS). Revert to drop it.
const CLAN_MAIN_MERGE_JS_CSS_FAIL_BYTES = CLAN_OBJECTIVE_TIE_IN_JS_CSS_FAIL_BYTES + 9 * 1024;
// 2026-12-03 CATACOMBS (step C-1 of docs/clan-objectives-plan.md): the party dungeon's
// ready room and run screen. With the production settings the branch read 10,015,793 B,
// 19,910 B over, while main had 102 B left. The lazy Catacombs chunk is 16.1 KB of JS and
// 2.0 KB of CSS; the socket listener, the gate menu entry and the room-art theme add about
// 1.8 KB. Under 1 KB could be cut from the new code without removing labels or controls.
// The owner was shown the figure and approved "a 20 KiB JS/CSS step". All of the screen
// loads only when it is opened. (The startup gzip gate took its own 1 KiB step for the entry
// code on 2026-12-05; see INITIAL_GRAPH_GZIP_FAIL_BYTES.) Revert this line to drop it.
// 2026-12-04 CATACOMBS bosses, roaming mobs and the run summary (C-2): the owner was asked and
// answered "Yes, raise 12 KiB" for this gate and the asset gate. That is the second term.
// The branch then read 10,029,664 B, still 1,013 B over. The owner was asked whether to raise
// both gates by 2 KiB more and answered "Yes raise the cap". That is the third term.
// 2026-12-04 CATACOMBS floor routes (owner: "Build 3 to 4 routes"): the code that opens the
// walled-up doorways is 724 B and left the branch 715 B over. The owner was shown the figure
// and answered "Raise 1 KiB". That is the fourth term. The asset gate needed no change.
// 2026-12-04 CATACOMBS Hollow Shard shop, chests and the Shrine Keeper (C-4): the branch read
// 10,035,518 B, 3,795 B over. The owner was offered 4,500 B, a trim, or 10,000 B and answered
// "Raise by 10,000 B". That is the fifth term.
// Merged with main 2026-12-05 (Tempest Crown through the clan chain): the same five
// owner-approved terms now stack on CLAN_MAIN_MERGE, the last step main landed.
const CATACOMBS_JS_CSS_FAIL_BYTES = CLAN_MAIN_MERGE_JS_CSS_FAIL_BYTES + 20 * 1024 + 12 * 1024 + 2 * 1024 + 1024 + 10_000;
// 2026-12-07 INTRO FILM: the opening cutscene rewrite (docs/intro-cutscene-plan.md), with
// clearer story lines, a painted "taken" shot per village and a "hold" shot. After a CSS trim
// the local build read 10,117,126 B, 1,163 B over. The owner said "dont worry about size for
// this we need it to open up and hook players". Allow 4 KiB, which leaves room for the
// production image's ~2 KB of VITE_* env. The startup gzip gate is unchanged. Revert to drop it.
// Same day, same opening: the owner's Crystal Bear ambush on the first trip out ("a 1v1 pet
// battle that the player cannot lose", AcademyAmbush + its coaching bubble) read 10,125,171 B,
// 5,112 B over. It loads lazily, so it costs no startup bytes. Allow 8 KiB more.
// 2026-12-08: merged with main after #216 (pet capture + crisis popup) the build read
// 10,130,318 B, 2,067 B over, because the 8 KiB was sized against the older base. CI then
// read 10,132,808 B and the production image 10,132,929 B: the VITE_* env adds ~2.5 KB that
// a local build does not show. The ambush allowance becomes 14 KiB, leaving ~1.4 KB in the
// production image, still under the owner's ruling for the opening.
const INTRO_FILM_JS_CSS_FAIL_BYTES = CATACOMBS_JS_CSS_FAIL_BYTES + 4 * 1024 + 14 * 1024;
// 2026-12-06 COAST OF EXILES PHASE 1 (docs/coast-of-exiles-plan.md): the Relay Ford
// expedition screen (screens/world-map/CoastExpedition.tsx, a lazy chunk of about 7.5 KB,
// 2 KB of it the shared fight screen's dependency list) and its entry in the coast site
// sheet. Locally that read 10,116,956 B, 993 B over, before the client's unused error class
// was cut. CI has read up to 5.1 KB above a local build, so the step is 8 KiB. Nothing
// reaches the startup graph. The owner said "you can raise if there's nothing left to
// trim" (COAST_EXILES_PHASE_1). Revert to drop it.
// Merged 2026-12-08 after the intro film: the coast steps stack on that allowance.
const COAST_EXILES_PHASE_1_JS_CSS_FAIL_BYTES = INTRO_FILM_JS_CSS_FAIL_BYTES + 8 * 1024;
// 2026-12-07 COAST OF EXILES, THE REST (docs/coast-of-exiles-plan.md): the faction
// brokers, faction jobs and standing record, the Tide Run, King of the Hill, the rematch
// depots, the Tracked Whistle, the Warlord trials record and the expedition ready room.
// All of it is lazy; the startup graph read 399,520 B gzip against its 400,000 gate.
// A bare local build read 10,191,580 B, 67,425 B over. CI has read up to 5.1 KB above a
// local build, so the step is 80 KiB (about 9 KB to spare in CI). The owner said "raise
// the cap and continue" (COAST_EXILES_FULL). Revert to drop it.
const COAST_EXILES_FULL_JS_CSS_FAIL_BYTES = COAST_EXILES_PHASE_1_JS_CSS_FAIL_BYTES + 80 * 1024;
const PREVIOUS_JS_CSS_FAIL_BYTES = Math.max(
    TOTAL_JS_CSS_FAIL_BYTES, CHRONICLE_JS_CSS_FAIL_BYTES, HARVESTING_JS_CSS_FAIL_BYTES,
    BOSS_FORMS_JS_CSS_FAIL_BYTES, NPC_ROSTER_JS_CSS_FAIL_BYTES, INTERIOR_AVATAR_JS_CSS_FAIL_BYTES,
    DIRECT_STRIKE_JS_CSS_FAIL_BYTES, COMBAT_SPRITE_JS_CSS_FAIL_BYTES, PLAYER_GAIT_JS_CSS_FAIL_BYTES,
    AVATAR_MODE_JS_CSS_FAIL_BYTES, FIGURE_LOADING_JS_CSS_FAIL_BYTES, LAUNCH_COMPLIANCE_JS_CSS_FAIL_BYTES,
    NPC_ARRIVAL_LAYER_JS_CSS_FAIL_BYTES,
    COAST_JS_CSS_FAIL_BYTES, COAST_QUESTS_JS_CSS_FAIL_BYTES, COAST_SCREENS_JS_CSS_FAIL_BYTES, COAST_WORKS_ADMIN_JS_CSS_FAIL_BYTES,
    COAST_FIGURES_JS_CSS_FAIL_BYTES, COAST_REPLAY_SCORE_JS_CSS_FAIL_BYTES, COAST_ACHIEVEMENT_JS_CSS_FAIL_BYTES, COAST_PEOPLE_JS_CSS_FAIL_BYTES, COAST_STREET_AND_HALLS_JS_CSS_FAIL_BYTES, COAST_TOWN_JS_CSS_FAIL_BYTES, COAST_CLUES_JS_CSS_FAIL_BYTES,
    HALL_LADDER_JS_CSS_FAIL_BYTES, AUDIT_2026_11_29_JS_CSS_FAIL_BYTES, ROSTER_DELTA_JS_CSS_FAIL_BYTES, BUILDING_ACTIVITIES_JS_CSS_FAIL_BYTES,
    KEEPER_PATH_MODE_JS_CSS_FAIL_BYTES, TEMPEST_CROWN_JS_CSS_FAIL_BYTES, FIRST_SESSION_JS_CSS_FAIL_BYTES,
    ELEMENTAL_DUNGEONS_JS_CSS_FAIL_BYTES, HOLLOW_GATE_DEPTH_JS_CSS_FAIL_BYTES,
    CLAN_OBJECTIVES_JS_CSS_FAIL_BYTES, CLAN_PHASE_3_JS_CSS_FAIL_BYTES, CLAN_BEAST_MAP_JS_CSS_FAIL_BYTES, CLAN_SPIRITS_JS_CSS_FAIL_BYTES, CLAN_OBJECTIVE_FIXES_JS_CSS_FAIL_BYTES,
    CLAN_OBJECTIVE_TIE_IN_JS_CSS_FAIL_BYTES, CLAN_MAIN_MERGE_JS_CSS_FAIL_BYTES, CATACOMBS_JS_CSS_FAIL_BYTES, INTRO_FILM_JS_CSS_FAIL_BYTES,
    COAST_EXILES_PHASE_1_JS_CSS_FAIL_BYTES, COAST_EXILES_FULL_JS_CSS_FAIL_BYTES,
) - HEADROOM_PASS_TRIM_BYTES;
// 2026-12-07. After packing the district plans, the production build measured
// 10,159,979 B against the previous 10,070,123 B ceiling. The owner approved
// the measured total plus 1% on 2026-12-07. Reassess after the next ring.
const EIGHTH_RING_JS_CSS_FAIL_BYTES = 10_261_579;
// 2026-12-09. The combined build measured 10,346,664 B after packing the mainland plans.
// Carry the Coast's approved 8 + 80 KiB onto the 10,261,579 B mainland ceiling
// approved on 2026-12-07. Both releases share the existing startup limits.
const coastExilesGrowthBytes = COAST_EXILES_FULL_JS_CSS_FAIL_BYTES - INTRO_FILM_JS_CSS_FAIL_BYTES;
// 2026-12-10 UNIFIED TERRAIN (#225): the painted ground transitions between districts,
// the coastal tidal shore and the sector crossing dots. With main merged, the CI-env
// build read 10,354,136 B, 2,445 B over. Packing the tidal-shore table saved 344 B; a
// dead-CSS scan found nothing left (the 12-05 sweep took it). The Production Image reads
// about 93 B above the client build, so the step is 4 KiB. The owner said "trim what you
// can raise if needed" (UNIFIED_TERRAIN). Revert to drop it.
const UNIFIED_TERRAIN_JS_CSS_FAIL_BYTES = 4 * 1024;
// 2026-12-11 SEAMLESS WORLD: the multi-terrain border blend drawn through one mask per
// tile, the light and shade drifts over open land, and the night vignette on figure covers.
// Main read 10,355,153 B in CI before #228 and this branch read 10,359,364 B, so the pass
// costs 4,211 B after four rounds of trimming (about 1,100 B saved). On top of #228's
// 10,357,875 B that is about 10,362,086 B, and the Production Image reads about 93 B
// more. The owner said "raise the size its fine" (2026-12-11). The step was 3 KiB.
// #230 (NPC gait and patrol pace) merged minutes before this pass and used the room that
// was left: the Production Image on main read 10,363,043 B, 88 B over. The step is 4 KiB.
// Revert to drop it.
const SEAMLESS_WORLD_JS_CSS_FAIL_BYTES = 4 * 1024;
// 2026-12-11 NPC BLOODLINES + SQUAD STRIKES (#228): the rebuilt starter bloodline kits
// (their new wording is owner-approved) and the tower squad strikes (soak and channel
// banners, board zones, the tower-only painted plates). Main read 10,355,153 B in CI;
// the branch read 10,357,875 B, 2,088 B over. Packing the plate table and reusing the
// server's strike names already cut about 660 B. The owner said "if there's not enough
// to trim you can raise". Revert to drop it.
const NPC_SQUAD_STRIKES_JS_CSS_FAIL_BYTES = 4 * 1024;
// 2026-12-12 INK RESTYLE (#232): owner-approved allowance for the landing,
// login, guides, leaderboard and creator UI. The local build measured
// 10,417,280 B against 10,363,979 B. Revisit with the planned UI cleanup.
const INK_RESTYLE_JS_CSS_FAIL_BYTES = 54 * 1024;
// 2026-12-12 CHRONICLE MOTION: Card Hall duel animation. The bone-mesh engine that
// moves the painted Monsters (lib/chronicle-motion.ts, ~55 KB of logic before
// minifying), the summon cut-in and clash (lib/chronicle-clash.ts) and their duel CSS
// (~12.5 KB). The client build read 10,393,945 B, 38,158 B over. A dead-code check
// found nothing to cut: no unused CSS classes, no uncalled functions, no literal
// tables to pack (the rigs already ship as public/chronicle/motion/rigs.json), and
// removing the yellow element glow is already counted. The owner said "trim what you
// can then raise" (CHRONICLE_MOTION). All of it loads only inside the Card Hall; the
// startup gate is unchanged. Revert to drop it.
const CHRONICLE_MOTION_JS_CSS_FAIL_BYTES = 40 * 1024;
// 2026-12-12 PET MOVE TAKES (#235): the faint pose (KO landmarks measured from each rig),
// move-take selection, per-pet ward fit, mouth anchors and the painted plate layer.
// The Production Image read 10,428,686 B, 9,411 B over (a local build read 6,812 B over).
// The code is in PetModel3D, which the 161 pet review receipts pin, so a trim would mean
// re-receipting every pet. All of it is lazy (pet screens only). The owner said "Trim and
// then raise what you have to"; the plates were trimmed 2.4 MB first. Allow 12 KiB, about
// 2.9 KB of margin in the image. Revert to drop it.
const PET_MOVE_TAKES_JS_CSS_FAIL_BYTES = 12 * 1024;
// 2026-12-14. The three-quarter rooms, elemental puzzles, party controls and
// nine Coast runs share their field UI and movement code. After consolidating
// the puzzle styles and removing superseded map and menu rules, the combined
// production build measured 10,653,508 B against 10,472,523 B. The owner
// approved trimming first and covering the remaining gap. This adds 180 KiB
// to the product total only, with about 3 KiB for build variation.
const UNDERGROUND_COAST_JS_CSS_FAIL_BYTES = 180 * 1024;
// 2026-12-15. Dependabot's minor client updates (PR #249) first measured
// 10,722,484 B against 10,656,843 B, 65,641 B over, and the owner chose to raise
// the limit. React, three and the react-three libraries were then held back
// (a Pet Gauntlet nameplate went missing with them), which removes most of that
// growth; main already sat within a few KB of the limit. This keeps 70 KiB of
// room on the product total only. Revert to drop it.
const DEPENDENCY_MINOR_UPDATES_JS_CSS_FAIL_BYTES = 70 * 1024;
// 2026-12-16 THE COMPACT (docs/compact-preview.md): the optional Cinderhold
// investigation, its casebook, the three rival hideouts and the weekly review.
// A local build read 10,794,263 B with it on and 10,719,512 B with
// COMPACT_ENABLED false, 65,740 B over. Before that, its fixed scenes moved,
// word for word, into an on-demand JSON asset (scripts/compact-script-json.ts),
// which cut about 7 KB; no unused Compact CSS was left. The owner chose "trim,
// then raise" for the rest. The production image reads about 2.5 KB above a
// local build, so the step is 70 KiB. Set COMPACT_ENABLED false and revert this
// line to drop it.
const COMPACT_JS_CSS_FAIL_BYTES = 70 * 1024;
// 2026-12-24 MISSION VARIETY: the four Field assignments, the six world events and the
// weekly Operation. A local build read 10,835,405 B, 35,202 B over. The world repaint's
// art index was still shipping written out (86 KB): packing it with the other world data,
// plus three Compact tables and the coast cast, cut 46,757 B, to 10,788,648 B. The owner
// said "Trim and then raise" (MISSION_VARIETY). The production image has read up to about
// 7 KB above a local build, so the step is 4 KiB, for margin only. Revert to drop it.
// 2026-12-25: the merchant's rolling cart, and couriers and a herd that walk the roads, add
// 8 KiB more after packing five more lazy tables. Their art and traced roads are data files.
// 2026-12-26: with main's schematics, woodcutting and story rewrite merged in, a local build
// read 10,864,334 B. Packing the story directions, figure joints, story gates and boss lore cut
// 14,323 B, to 10,850,011 B. The jutsu text (16 KB) loads at startup, so it stays written out.
// Same ruling, "Trim and then raise": 44 KiB more, about 7.5 KB of it margin.
// 2026-12-27: with the missions' painted art wired in, and main's NPC actions and weapon
// medallions merged, a local build read 10,923,295 B. Packing the caravan events and the
// Echoes opponents cut 25,531 B, to 10,897,764 B. Same ruling: 48 KiB more, about 9 KB margin.
const MISSION_VARIETY_JS_CSS_FAIL_BYTES = 4 * 1024 + 8 * 1024 + 44 * 1024 + 48 * 1024;
// 2026-12-27 ONE-WORLD CANVAS (PR #280): the world painting's sheet loader and cut-out
// depth sorting (lib/world-canvas.ts) and the lighting, water and wind layer the owner
// asked for ("build the lighting water and wind layer", lib/world-ambient.ts). Main's CI
// read 10,796,668 B; this branch's local build read 10,812,147 B, 11,944 B over. All of
// it loads with the world map only; the startup graph is unchanged at 1.23 MB. The
// production image reads about 2.5 KB above a local build, so the step is 16 KiB.
// Revert to drop it.
// 2026-12-27: main's later merges used the room, and the production image read 535 B over
// (11,282,018 vs 11,281,483 B), so the step is 20 KiB, again with ~2.5 KB for the image.
const WORLD_CANVAS_JS_CSS_FAIL_BYTES = 20 * 1024;
// 2026-12-23 FIRST PACT: the six-companion party, experience and bond, the field
// menu, supplies, camps, the sprite battle, the training record and the court
// records. A local build read 10,907,783 B against 10,800,203 B, 107,580 B over.
// Most of that is the mode's own styles (seven new sheets under
// screens/first-pact, 111 KB of source). A check found nothing to cut: no First Pact CSS class is
// unreferenced, no rule body is repeated, there is no inline image data, and the
// scenes already ship as an on-demand JSON asset. The owner said "trim what you
// can then raise the cap if theres nothing left to trim". All of it loads only
// inside First Pact; the startup gate is unchanged. This is 112 KiB, about 7 KB
// above the local reading for the production image. Revert to drop it.
const FIRST_PACT_JS_CSS_FAIL_BYTES = 112 * 1024;
// 2026-12-24 FIRST PACT FRONTIER: seven district files (83 areas, 196 trainers, 61
// requests, 565 KB of JSON source) compile into the First Pact chunk. A local build
// read 11,268,063 B against 10,914,891 B, 353,172 B over. The text is the content
// itself, so there is nothing to cut; moving the districts to on-demand files like
// the scenes would take them out of this budget and is the follow-up. Same owner
// instruction as the step above. 360 KiB leaves about 15 KB for the production image.
// 2026-12-26: vite.config.ts now packs the district files, which saved about 260 KB. A local
// build reads 11,192,137 B, so the step comes down from 360 KiB to 226 KiB and keeps about 11 KB.
const FIRST_PACT_FRONTIER_JS_CSS_FAIL_BYTES = 226 * 1024;
// 2026-12-25 FIRST PACT RECORDS: the traveler's card, district records, requests, barter, camps,
// day and night, weather and the painted-place tables. A local build read 11,324,265 B against
// 11,283,531 B, 40,734 B over. The only code the paintings replaced is the drawn ground (under
// 20 KB), and it stays: it is what a player sees when a painting fails to download. Same owner
// instruction as the two steps above. 56 KiB leaves about 16 KB for the production image.
const FIRST_PACT_RECORDS_JS_CSS_FAIL_BYTES = 56 * 1024;
// 2026-12-26 FIRST PACT MERGE: the steps above were measured while main still had about 60 KB
// spare under its own limit. Main has since used that room: its CI build reads 10,796,668 B
// against 10,800,203 B. Merged, a local build reads 11,254,110 B, 50,451 B over. The district
// files are already packed (about 260 KB saved the same day), so there was nothing sizeable left
// to cut. Same owner instruction as the steps above. 60 KiB leaves about 11 KB.
const FIRST_PACT_MERGE_JS_CSS_FAIL_BYTES = 60 * 1024;
// 2026-12-27 FIRST PACT HEALING: half healing, agility critical hits and the point reset, on a main
// that had gained the dungeon puzzle paintings. The production image read 11,269,527 B against
// 11,265,099 B, 4,428 B over. Removing styles for 13 classes nothing uses saved about 3 KB, which
// leaves about 1.4 KB. Same owner instruction as the steps above. 6 KiB leaves about 5 KB.
const FIRST_PACT_HEALING_JS_CSS_FAIL_BYTES = 6 * 1024;
// 2026-12-30: walking villages measured 186,175 B across their own chunks.
// Credit only the measured files plus 2 KiB for the selectors and callbacks
// inside Settings, Village, Central and World Map. Startup limits stay fixed.
const villageViewAllowance = villageViewBytes ? villageViewBytes + 2 * 1024 : 0;
const EFFECTIVE_JS_CSS_FAIL_BYTES = Math.max(PREVIOUS_JS_CSS_FAIL_BYTES,
    EIGHTH_RING_JS_CSS_FAIL_BYTES + coastExilesGrowthBytes + UNIFIED_TERRAIN_JS_CSS_FAIL_BYTES
    + NPC_SQUAD_STRIKES_JS_CSS_FAIL_BYTES + SEAMLESS_WORLD_JS_CSS_FAIL_BYTES + INK_RESTYLE_JS_CSS_FAIL_BYTES
    + CHRONICLE_MOTION_JS_CSS_FAIL_BYTES + PET_MOVE_TAKES_JS_CSS_FAIL_BYTES + UNDERGROUND_COAST_JS_CSS_FAIL_BYTES
    + DEPENDENCY_MINOR_UPDATES_JS_CSS_FAIL_BYTES + COMPACT_JS_CSS_FAIL_BYTES
    + MISSION_VARIETY_JS_CSS_FAIL_BYTES
    + FIRST_PACT_JS_CSS_FAIL_BYTES + FIRST_PACT_FRONTIER_JS_CSS_FAIL_BYTES + FIRST_PACT_RECORDS_JS_CSS_FAIL_BYTES
    + FIRST_PACT_MERGE_JS_CSS_FAIL_BYTES + FIRST_PACT_HEALING_JS_CSS_FAIL_BYTES + WORLD_CANVAS_JS_CSS_FAIL_BYTES
    + villageViewAllowance);
if (budgetedJsCssTotal > EFFECTIVE_JS_CSS_FAIL_BYTES) {
    failures.push(`budgeted product JS/CSS is ${fmt(budgetedJsCssTotal)} (${budgetedJsCssTotal} B); threshold is ${fmt(EFFECTIVE_JS_CSS_FAIL_BYTES)} (${EFFECTIVE_JS_CSS_FAIL_BYTES} B)`);
}

if (failures.length) {
    console.error('[sizecheck] Build size budget failed:');
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exit(1);
}

const sentryNote = sentryChunks.length ? `; lazy Sentry: ${fmt(sentryChunks[0].size)}` : '';
const threeNote = threeChunks.length ? `; lazy Three.js: ${fmt(threeChunks[0].size)}` : '';
console.log(`[sizecheck] PASS. Budgeted product JS/CSS: ${exact(budgetedJsCssTotal)} raw / ${exact(budgetedJsCssGzipTotal)} gzip; story JSON: ${exact(storyContentRawTotal)} raw / ${exact(storyContentGzipTotal)} gzip; epilogue JSON: ${exact(storyEpilogueRawTotal)} raw / ${exact(storyEpilogueGzipTotal)} gzip; field journey JSON: ${exact(storyFieldContentRawTotal)} raw / ${exact(storyFieldContentGzipTotal)} gzip; road-event JSON: ${exact(storyRoadContentRawTotal)} raw / ${exact(storyRoadContentGzipTotal)} gzip; combined tracked product: ${exact(budgetedJsCssTotal + storyContentRawTotal + storyEpilogueRawTotal + storyFieldContentRawTotal + storyRoadContentRawTotal + shrineBookRaw)} raw / ${exact(budgetedJsCssGzipTotal + storyContentGzipTotal + storyEpilogueGzipTotal + storyFieldContentGzipTotal + storyRoadContentGzipTotal + shrineBookGzip)} gzip; all emitted JS/CSS: ${exact(jsCssTotal)} raw / ${exact(jsCssGzipTotal)} gzip${sentryNote}${threeNote}.`);
