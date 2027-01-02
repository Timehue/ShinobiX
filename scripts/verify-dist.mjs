/**
 * Post-build sanity check for the cPanel/Passenger bundle.
 *
 * `dist/` is committed and served by Passenger (app.js → require('./dist/server.js')),
 * and `tsconfig.server.json` sets noEmitOnError:false so a broken or empty
 * compile can still leave a half-written server.js behind. This guard runs at
 * the end of `npm run build` and fails the build LOUDLY if the server bundle is
 * missing or obviously truncated — far better than committing a stale/broken
 * dist and discovering it only when cPanel serves 502s.
 *
 * It is a smoke check, not a full validation: it verifies the file exists, is
 * non-trivial in size, and contains the expected Express wiring markers.
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findCollapsedPrefixes } from './lib/css-prefix-collapse.mjs';
import { assertNoRetiredPetUi } from './lib/retired-pet-ui.mjs';
import { deliveries, verifyDelivery } from '../shinobij.client/scripts/painted-companions/manifest.mjs';
import { checkIllustration, legacyCard } from './lib/painted-portraits.mjs';
import { measureSectorSpriteDelivery, SECTOR_SPRITE_DELIVERY_LIMIT } from './lib/sector-sprite-delivery-budget.mjs';
import { MAX_VILLAGE_WALK_CODE, villageWalkCodeBytes } from './lib/village-walk-budget.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const serverJs = join(root, 'dist', 'server.js');
const clientDist = join(root, 'shinobij.client', 'dist');
const vercelJson = join(root, 'vercel.json');
const forbiddenClientPrefixes = [
    'pet-models/qa/',
    'pet-models/sources/',
    'pet-models/proofs/',
    'pet-models/roster-concepts/',
    'pet-models/roster-references/',
];
const forbiddenClientPaths = [
    'ui/village-war/manifest.json',
    'assets/warfront/elemental-impact-atlas-source.png',
    'pet-models/roster-manifest.json',
    'pet-models/roster-reference-report.json',
    'pet-models/warfront-lod/manifest.json',
    'pet-models/warfront-impostors/manifest.json',
];
// Authoring/intermediate formats that must never reach the runtime artifact.
// The public/ copy filter is a DENYLIST of five `pet-models/*` prefixes, so an
// authoring folder added anywhere else in public/ ships by default and nothing
// upstream objects; this extension gate is the format-level backstop for that.
//
// Deliberately NOT listed: `.wav`. The 25 SFX/ambience masters under
// sfx/production are a real runtime fallback — src/lib/audio-delivery.ts serves
// the .ogg (gapless Vorbis) or .m4a (WebKit) sibling and falls back to the
// master when a browser decodes neither, or when a deploy is missing siblings.
// Players fetch ~1.1 MB of .ogg, not the 13.6 MB of masters. Banning .wav here
// would delete a documented safety net to save deploy size only.
const forbiddenClientExtensions = new Set([
    // 2D authoring
    '.psd', '.kra', '.xcf', '.ai', '.sketch', '.afphoto', '.afdesign',
    '.tif', '.tiff', '.exr', '.tga', '.dng', '.cr2',
    // 3D authoring
    '.blend', '.blend1', '.blend2', '.fbx', '.obj', '.mtl', '.dae',
    '.max', '.ma', '.mb', '.c4d', '.ztl',
    // audio/video authoring projects and lossless intermediates
    '.aiff', '.aif', '.flac', '.als', '.flp', '.rpp', '.aup3', '.aep', '.prproj',
]);
// 2026-09-30: Reviewed high-resolution pet-pose repairs bring the production
// artifact to 548,713,084 B (523.3 MiB). Reserve 528 MiB for the shipped runtime
// art, leaving 4.7 MiB of headroom. JavaScript/CSS startup and product budgets
// remain independently gated by sizecheck.
// 2026-10-07: the 110 upgrade gear pictures (public/items/step-*-v1.webp, 1.16 MiB
// in all, 11 KB each on average) took the production artifact to 528.9 MiB, 0.9 MiB
// over. They land in the small catch all Docker layer, so the layer split is
// unaffected. Reserve 530 MiB, leaving about 1.1 MiB of headroom.
// 2026-10-11: art landed on main since then used that headroom up. The
// production image build of main passed with a few KB to spare, and the ~3 KB
// currency-ledger evidence box in Admin Diagnostics (PR #338) crossed it. Any
// client change would have. A local build of that tree measures 555,606,760 B
// (529.9 MiB); the image build runs higher because it bakes in the production
// VITE_* settings. Reserve 532 MiB, about 2 MiB of headroom again.
// 2026-10-12: continuous four-influence bindings replace hard anatomical cuts
// across 155 pet models, with refreshed LODs and matching animated atlases.
// The final double-checked client measures 536.2 MiB. Retain full UNORM8 weights
// and reserve 539 MiB (2.8 MiB headroom); the exact 483-file roster, hashes,
// authoring exclusions, and independent JS/CSS budgets remain enforced.
// 2026-10-14: art landed on main since then used that headroom up, and the 12
// new Chronicle cards (24 WebPs with their 512 px variants, 0.92 MiB in all,
// 56 KB per full card against 207 KB for the existing set) took the production
// image build of PR #399 to 539.4 MiB, 0.4 MiB over. Reserve 541 MiB, about
// 1.6 MiB of headroom.
// 2026-10-15: all 404 faces now have individual painted art and 150 matching
// two-view figures. The verified set is 142.59 MiB; 790 obsolete files removed
// 89.98 MiB. Keep that intentional replacement in its own 144 MiB partition.
// The prior non-Chronicle client measured 449.35 MiB against a 451 MiB ceiling.
// The completed pet shape review grows certified GLB delivery by 5,745,888 B
// while matching animated atlases shrink by 50,338 B. Credit only that fixed
// 5,695,550 B increase; preserve the existing non-art headroom and JS/CSS gates.
// The exact selected 483-file pet inventory and delivery hashes remain enforced.
// The expansion adds 8,445,908 B of card art and 7,021,754 B of duel figures.
// Credit the measured delivery bytes within Chronicle's partition.
// Front and back sprites for the remaining 148 summonable cards add 9,540,968 B.
// The village commons add 110 illustrated faces and 100 two-view figures.
const maxChronicleArtBytes = 144 * 1024 * 1024 + 8_445_908 + 7_021_754 + 9_540_968 + 42_521_078;
const maxPetShapeReviewGrowthBytes = 5695550;
// 2026-11-06: the harvesting minigame (docs/harvesting-minigame-plan.md) adds
// public/assets/harvesting (the Kama Reaping backdrop, four plant sprites and
// four world-map meadow patches) and the two Harvest Kama icons: 407,568 B,
// already trimmed to their display sizes (from 640,146 B as generated; the fiber
// and bark sprites were then re-made without baked-in checkerboard). The prior
// client sat about 120 KB under this ceiling. Credit exactly those bytes, so the
// headroom left for everything else is unchanged.
const maxHarvestingArtBytes = 407_568;
// 2026-12-23, owner request: woodcutting and its Skysplit minigame (docs/plans/gear-schematics-plan.md,
// Part A; shinobij.client/art-source/woodcutting). public/assets/woodcutting holds the backdrop, four log
// pieces and the knot (170,242 B); public/items gains one Timber icon per wood (Pine, Cedar, Ironwood,
// Elderwood: owner ruling the same day) and the two Felling Axe icons (116,638 B). Credit exactly those
// 286,880 B so the headroom left for everything else is unchanged.
// 2026-12-25, owner request ("Paint them"): the painted launch ring, blade trail and splinter burst replace
// the shapes the canvas drew (104,176 B more, 391,056 B in all).
const maxWoodcuttingArtBytes = 391_056;
// 2026-12-24, owner request ("make any artwork you need", "Paint them first"): the gear schematics' art
// (shinobij.client/art-source/schematics/art-v1-provenance.json). public/items gains twelve 320px icons:
// four basic schematics, four Inscribed ones, the Stat Seal, and the three armor pieces that had no art
// (rare gloves, epic feet, epic gloves). Credit exactly those 318,472 B so the headroom left for
// everything else is unchanged.
// 2026-12-24, theme pass: four armor schematics (97,170 bytes), which had borrowed the weapon scroll.
const maxSchematicArtBytes = 318_472 + 97_170;
// 2026-12-16, owner request: the Compact's own art (shinobij.client/art-source/compact-v1/provenance.json):
// eleven chapter and hideout scenes, VN portraits for Ritsu, the three commanders, Kat and the carter, Ritsu's avatar and battle figure, and each hideout's room and
// corridor floor. Credit exactly those bytes so the headroom left for everything else is unchanged.
const maxCompactArtBytes = 3_198_363;
// 2026-11-07: multi-stage boss transformations (docs/boss-transformations.md)
// add 14 files of form art: seven portraits (four final-Kage forms in
// public/portraits/cinematic/storywide at 640x983, three tower forms in
// public/portraits/towers/forms at their native size) and seven 384px battle
// sprites in public/combat-actors/forms. 664,320 B in all. Main had no room
// under this ceiling. Owner approved crediting exactly those bytes ("Raise both
// caps", then "they need new sprites as well"), so the headroom left for
// everything else is unchanged. Delete to drop the allowance.
const maxBossFormArtBytes = 664_320;
// 2026-12-02: the nine tailed beasts and the Clan Boss map walk
// (docs/clan-objectives-plan.md Phase 4, docs/clan-boss-walk-art-brief.md).
// 36 beast files (portrait, rage portrait, idle and rage idle each, in
// public/portraits/towers/beasts and public/combat-actors/beasts, 2,276,346 B)
// and 13 four-frame walk sheets with their .txt specs in public/clan-boss
// (1,918,472 B). Every file is at most 150 KB and none is in the startup
// download. The owner ruled each beast gets its own painted art, and for this
// project said "trim if you can, raise if you have to"; re-encoding painted
// sheets already at the brief's 150 KB cap could not recover 3.9 MB. Credited
// exactly, so the headroom left for everything else is unchanged.
const maxClanBeastArtBytes = 2_276_346 + 1_918_472;
// 2026-12-03: the four clan spirits (Summoning Contract objective) and the
// contract's scroll icon, painted from docs/clan-spirits-art-brief.md and
// approved by the owner: 5 portraits (public/portraits/spirits) plus an idle
// and a summon plate each (public/combat-actors/spirits), 701,110 B in all.
// The summon plates were painted on black; they are keyed to alpha (alpha = the
// brightest channel) at 320 px, so they need no CSS blend. Credited exactly.
const maxClanSpiritArtBytes = 701_110;
// 2026-11-08: Cinderhold (the NPC fifth village) adds eight composed sector
// floors (public/sector-map/s67-s74.webp, each under 205 KB), their eight card
// thumbnails, the map crest (src/assets/map-landmarks/cinderhold.webp), and new
// road climbs painted into s7 and s66 (both re-encoded no larger than before).
// Net 1,764,766 B, measured against the pre-Cinderhold tree. Owner approved
// crediting exactly those bytes (2026-11-08), so the headroom left for
// everything else is unchanged. Delete to drop the allowance.
// 2026-11-09: the walled village painted into Cinderhold Gates (s67) grows that
// floor by 12,644 B and shrinks its thumbnail by 232 B: +12,412 B, credited the
// same way after the owner asked for the village ("Yes, paint it").
const maxCinderholdArtBytes = 1_764_766 + 12_412;
// Measured WebP totals for all five coast regions. Room and quest art load on demand.
//
// The owner approved the first four regions on 2026-11-19 (9,769,700 B of floors
// and 14,657,724 B of site art) and, on 2026-11-20, asked for the rest to be
// decided for the game and its players. Decided: allow all of it, 33.5 MB in
// these three lines plus the six Clan Landing paintings below. The reasons:
//   - It is the art of the fifty sectors the owner asked for. Region five cannot
//     open without its ten floors, and a quest cannot show a tool with no icon.
//   - Nothing here is in the startup download. A player fetches one sector floor
//     (none over 250 KB, the same ceiling as a home sector) and one room at a
//     time, and only on the coast.
//   - Every floor, building painting and standee is inside the plan's per-file
//     ceiling; the totals grew because there are fifty sectors, not because any
//     painting is oversized.
// The numbers are exact, so any further art still fails here until it is named.
// Owner approved 2026-12-07. Briarwood native crossings move this measured ledger from 11,039,724 B to 11,007,566 B.
// Owner approved 2026-12-07. Brackwater native crossings move this measured ledger from 11,007,566 B to 10,983,056 B.
// Owner approved 2026-12-07. Saltstair native crossings move this measured ledger from 10,983,056 B to 10,946,554 B.
// 2026-12-08. Owner approved 2026-12-07. Hushcrown painted edges take the measured ledger from 10,946,554 to 10,941,908 B.
// Neutral terrain grade. Measured bytes after re-encoding.
const maxCoastFloorArtBytes = 10_872_830;
// Coast state paintings: six atlas markers, eight standees and two scenes add exactly
// 592,558 B. Owner-approved 2026-11-20: shown the sixteen files and their total in the
// server session, the owner kept the allowance ("Yes, keep both").
// The 112 Saltstair crossing paintings add 4,735,846 B to the prior 29,189,946 B.
// Owner approved 2026-12-07. Brackwater crossing art takes the measured site ledger from 33,920,280 to 36,927,080 B.
// 2026-12-07 owner approval for measured art increases: Briarwood raises the site ledger from 36,927,080 B to 39,779,296 B.
// Owner approval, 2026-12-07. The coast site and crossing ledger was 41,867,328 B before the Whitecrown sharpness pass and now measures 54,252,910 B.
// Owner ruling 2026-12-07. The Hushcrown ledger measures 67,318,696 B after the 54,252,910 B Whitecrown allowance.
// Owner approved 2026-12-07. Briarwood native crossings move this measured ledger from 67,318,696 B to 77,425,756 B.
// Owner approved 2026-12-07. Brackwater native crossings move this measured ledger from 77,425,756 B to 92,124,316 B.
// Owner approved 2026-12-07. Saltstair native crossings move this measured ledger from 92,124,316 B to 111,325,186 B.
// 2026-12-08. Owner approved 2026-12-07. Hushcrown painted edges take the measured ledger from 111,325,186 to 112,218,774 B.
// 2026-12-08. Registered prop pieces add 121,940 B to the measured Coast art ledger.
// 2026-12-08. Briarwood foregrounds add 857,884 B, from 112,340,714 to 113,198,598 B.
// 2026-12-08. Sectors 101–110 add 265,290 B of painted foregrounds (113,198,598 to 113,463,888 B).
// 2026-12-08. Sectors 111–120 add 308,000 B of painted foregrounds (113,463,888 to 113,771,888 B).
// 2026-12-08. Sectors 131–140 add 111,988 B of painted foregrounds (113,771,888 to 113,883,876 B).
// 2026-12-08. Sectors 141–150 add 1,258,962 B of painted foregrounds (113,883,876 to 115,142,838 B).
// 2026-12-09. Twelve Warlord interiors replace four arenas, adding 1,901,150 B to the 115,142,838 B site ledger.
// Native-resolution coastal approaches add another 736,616 B after WebP encoding.
// Neutral terrain grade. Measured bytes after re-encoding.
const maxCoastSiteArtBytes = 115_634_490;
// Four approved Stair Houses paintings, including the versioned floor.
// 2026-12-08. Owner approved 2026-12-07. The admitted Stair Houses sector floor takes settlement art from 626,550 B to 626,130 B.
// Neutral terrain grade. Measured bytes after re-encoding.
const maxCoastSettlementArtBytes = 620_406;
// Settlement and hall pass. Owner: "Apply the measured allowances" (2026-11-21). Includes the courtyard, halls, rooms and residents.
// In the server session the owner was shown 660,368 B of this (courtyard and halls) and said "i approve the size increase".
// The rooms and residents (281,344 B) were added after that figure was quoted; they stand on the sentence above.
// 2026-12-09: the old starters' room close-ups (41,910 B) were deleted with the remade starters, so the last term drops by that much.
// The street now reuses the world figures. The final terms cover the four
// street masks with their 1,384 B reserve, then the three room close-ups.
const maxCoastStreetAndHallsArtBytes = 364_914 + 295_454 + 131_860 + 7_340 + 100_062;
// The owner saw the exact production partition increase of 641,986 B and delegated the decision:
// "do what is best for the game" (2026-11-21). Only these three backdrop files count as town art.
const maxCoastTownArtBytes = 576_374;
// Remaining 65,612 B of that measured distribution excess. Owner: "do what is best for the game".
const maxCoastTownProductionRuntimeBytes = 65_612;
// Six Clan Landing exteriors and standees are counted in the separate building receipt.
const maxCoastQuestArtBytes = 2_909_350;
// 2026-11-21: 25 painted cut-out portraits for the coast's quest scenes, one per
// speaking character, in public/portraits/cinematic/coast (733 x 1100 with alpha,
// the largest 117,386 B). Before them 26 speakers shared 13 square wanderer
// paintings. Owner asked for them ("improve the portraits to bespoke") and
// approved the bytes in the server session before any were painted: "Yes, up to
// 3 MB". Credited: exactly the 2,817,854 B delivered, so the headroom left for
// everything else is unchanged. A portrait loads only when its scene opens.
// shared/coast-cast-portraits.test.ts holds each file to its size and its list.
// Same day, three more: the beast bosses of Untamed Coast (Old Brinejaw, Thornmother,
// Whitemane). They do not speak, so they were not in the first list, and their fights
// showed two initials where the boss should be. The owner approved them separately
// ("Yes, add them", for about 350 KB): 325,678 B delivered. Old Brinejaw was then
// repainted as a head-and-chest cut-out that reads in the small combat frame
// (brinejaw-v2.webp, 100,502 B, replacing v1): 9,814 B smaller, so the three now
// come to 315,864 B and all 28 portraits to 3,133,718 B, credited exactly.
const maxCoastPortraitArtBytes = 2_817_854 + 315_864 + 370_930;
// 2026-11-21: eight painted badges for the coast quest achievements, in
// public/badges (256 x 256, each at most 36,250 B). Owner asked for them and
// raised the badge limit: "raise the badge limit and give codex the handoff for
// achievements/art". The eight files total 208,432 bytes.
// See output/coast/CODEX-BADGE-PASS.md.
const maxCoastQuestBadgeBytes = 208_432;
// 2026-12-07: the intro cutscene (docs/intro-cutscene-plan.md). Owner approved the
// shot list ("Approve, start painting"), the deity repaint and the build. Six
// painted shots and overlays in public/intro-shots (991,652 B) and the two
// full-body starter standees in public/intro-standees (127,508 B), as delivered.
// The story rewrite added the "hold on to it" shot and one "taken" shot per
// village (owner: "Yes, paint them / and make sure theres one for each
// village", "dont worry about size for this"), 931,936 B.
// The owner's own song for the intro (public/music/vn/intro-cleave-the-shadow.mp3,
// "use this song for it"), re-encoded to 128 kbps without its cover art: 2,381,156 B.
// 2026-12-17: the owner made an opening video for each starter look and asked for
// them "instead of the still clips we have now". public/intro-film holds the two
// videos (1280x726 H.264, silent since the owner's "mute the videos and use this
// song": 10,959,365 B and 10,554,498 B), the 20 stills cut from them (1,354,148 B)
// and the eight clips of Shiranui at the shrine (two idle loops, his nod and his
// farewell for each film: 5,513,309 B), plus the spirit fox shown over the
// village (still and loop, 367,059 B): 28,748,379 B. The painted shots
// (1,796,420 B) and the standees
// (127,508 B) they replace are gone; only the foxfire overlay (127,168 B) is kept.
const maxIntroCutsceneArtBytes = 28_748_379 + 127_168 + 2_381_156;
// The 20 new backdrops named in the Six Shrines scene book are part of the
// owner's 8,000,000-byte campaign art allowance (2026-11-22). Only their
// delivered bytes get a separate backdrop partition.
// 2026-12-24: the three story-ending backdrops add 251,616 B.
const maxSixShrinesBackdropBytes = 2_401_960 + 251_616;
// 2026-12-24: every First Pact place outdoors and underground is one painting
// (public/first-pact-plates). A road or frontier place ships one file for every screen; the older towns
// and six side places also ship a phone size. They are AVIF, and a visit loads only the place it enters.
// The two WebP pieces beside them (ink-sweep, name-board) count as general art. The old map
// art they replaced was removed first, on the owner's "trim what you can then
// raise the cap if theres nothing left to trim". Exact delivered bytes.
const maxFirstPactPlateBytes = 22_100_000;
// Only the new, reviewed map files qualify for this partition. Older map art
// stays in the general budget. The campaign size check still counts all images.
const reviewedJourneyArt = [
    'floodbell-wharf',
    'slipway-casks', 'slipway-light', 'slipway-rail', 'slipway-reeds',
    'slipway-studies', 'slipway-stump', 'slipway-heron', 'slipway-rabbit', 'slipway-family-room',
    'slipway-crow', 'slipway-fox', 'slipway-hawk', 'slipway-otter', 'slipway-turtle',
    'lowbank-groundmask', 'lowbank-overview', 'lowbank-quay', 'lowbank-rope-loft',
    'lowbank-tide', 'lowbank-weigh-house', 'lowbank-infirmary', 'wickbridge-lamp-ward', 'two-wells-wash-house',
    'chalkstep-rescue-ward', 'salt-quay-dry-berth',
    'north-sill-stove-room', 'lowbank-punt-bowls', 'wickbridge-wick-chest',
    'embervault-rescue-gallery', 'embervault-rockfall', 'skyweir-weather-hall', 'skyweir-pass-bar', 'skyweir-chart-desk', 'lanternwood-lamp-gallery', 'lanternwood-pear-lamp', 'lanternwood-west-shutter', 'siv-pear-kitchen', 'siv-pear-table', 'siv-place-settings', 'orchard-picker-bunk', 'kiln-night-watch', 'reedglass-sluice-house', 'reedglass-inspection-deck', 'saltwake-pilot-station', 'saltwake-rescue-berth', 'sheet-loft-room', 'kozo-wet', 'kozo-pressed', 'kozo-dry', 'court-register-hall', 'salt-quay-bulkhead', 'echo-cut-blocks', 'echo-gorse', 'echo-haul-cart', 'echo-haul-ground', 'echo-spoil', 'millrace-headrace',
    // Individually reviewed fields and rooms.
    'cartwright-slate-yard', 'chain-shell-bank', 'chalkstep-cut-yard', 'chalkstep-dressed-blocks', 'chalkstep-lintel-frame',
    'chalkstep-trough', 'chalkstep-verge', 'court-plaza-furniture', 'family-launch-slip',
    'floodbell-wharf-preview', 'gull-rock-shelf', 'hatchery-nursery-banks',
    'kiln-drying-rack', 'kiln-firing-yard',
    'letter-mail-jetty', 'letter-post-terrace', 'moth-orchard-map', 'moth-orchard-open',
    'moth-orchard-soil', 'moth-orchard-wear', 'north-sill-apron', 'notch-scout-ledges',
    'orchard-hampers', 'orchard-lean-pear', 'orchard-lean-return', 'orchard-old-pear',
    'orchard-picking-banks', 'orchard-picking-ladder', 'orchard-propped-pear', 'orchard-young-pear',
    'rag-mill-vat-house',
    'ropewalk-landing',
    'ropewalk-spinning-run', 'salt-evaporation-beds', 'salt-loading-apron',
    'salt-loading-shed',
    'salt-weaving-stool',
    'shepherd-steps-tracks', 'shepherds-cut-benches',
    'sill-brake-bench', 'sill-kettle', 'siv-espalier', 'siv-graft-pear',
    'siv-orchard-floor', 'siv-press-yard', 'siv-yard-map', 'siv-yard-open',
    'siv-yard-soil', 'siv-yard-wear',
    'switchback-sun-shelf', 'tile-oven',
    'tournament-arrivals', 'two-wells-paper-bank', 'wickbridge-wick-yard',
    'wick-dripstone-pool', 'shaft-speaking-gallery', 'salt-quay-rescue-deck',
];
// 161 visit-loaded sheets shared by Home and the maps, each 8 directions × 3 clips × 8 poses.
const maxReviewedJourneyArtBytes = 30_765_174 + 63_818_356 + 64 * 1024;
// 2026-12-03 CATACOMBS (step C-1): the lazy Catacombs screen (ready room and run view) is
// code, not art. With the production VITE_* settings the tree read 11,382 B over this
// ceiling. The owner was shown the figure and approved "a 12 KiB asset step". Revert to drop it.
// 2026-12-04 (C-2 bosses, mobs, run summary): the owner answered "Yes, raise 12 KiB"; that is the
// second term. The tree then read 1,129 B over. The owner was asked whether to raise both gates
// by 2 KiB more and answered "Yes raise the cap". That is the third term.
// 2026-12-04 (owner approved, "shouldnt you do bosses androoms?"): the Catacombs' own paintings
// (24 rooms, 3 passages, 2 stairs, nine bosses with portraits, the ready-room painting;
// receipt in shinobij.client/art-source/catacombs-art.json). Credit exactly the bytes delivered.
// The title painting was then re-encoded 2,204 B smaller so the screen code fits; the credit stays.
// 2026-12-04 (owner: "build what you think we need on those for sure a new fighting sprite for
// bone gambler or bell wraith"): the Bell Wraith sprite and portrait, the Shrine Keeper prop and
// the burial chest closed and open (docs/catacombs-mob-art-brief.md), 125,418 B as delivered.
const maxCatacombsArtBytes = 5611820 + 125418;
const maxCatacombsScreenBytes = 12 * 1024 + 12 * 1024 + 2 * 1024 + maxCatacombsArtBytes;
// The owner approved a one-percent release margin for Brackwater on 2026-12-07.
// After trimming, general client assets measured 549,247,725 B against the old ceiling of 546,488,776 B.
// The admitted paintings account for their exact bytes. The remaining 5,361,153 B takes the ceiling to 554,740,203 B.
// Briarwood uses the existing release margin for its exact admitted art bytes.
// Owner approved 2026-12-07. General client assets previously allowed 554,740,203 B. The final Whitecrown build measures 566,126,541 B. The ceiling with 1% headroom is 571,787,807 B.
// Owner approved 2026-12-07. Hushcrown measures 579,172,813 B after trimming. The old ceiling of 571,787,807 B moves to 584,964,542 B with 1% headroom.
// 2026-12-08. Owner approved measured growth on 2026-12-07. Briarwood: 579,172,871 to 589,247,715 B, ceiling 584,964,542 to 595,039,386 B.
// 2026-12-08. Owner approved measured growth on 2026-12-07. Brackwater: 589,247,715 to 603,921,765 B, ceiling 595,039,386 to 609,713,436 B.
// 2026-12-08. Owner approved measured growth on 2026-12-07. Saltstair: 603,921,765 to 623,085,302 B, ceiling 609,713,436 to 628,876,973 B.
// 2026-12-08. Owner approved 2026-12-07. Painted edge assets measure 623,974,865 B including the existing coast, formerly 623,085,855 B. Ceiling 628,876,973 to 629,765,983 B.
const coastReleaseMarginBytes = 5_660_861;
// 2026-12-08 (owner: "now that you have the artwork needed can you finish to build"): the Coast
// characters, bosses, crests, trial badges and Regalia (docs/coast-character-art-brief.md), 39 files
// listed with size and hash in shinobij.client/art-source/coast-character-art.json, and the seven
// broker goods icons in public/items/coast (128,606 B). Credit exactly the bytes delivered.
const maxCoastCharacterArtBytes = 1_868_170 + 128_606;
// Owner approved 2026-12-07. The previous ceiling was 525,801,080 B.
// The 46-sector build measured 530,237,804 B after trimming boards and thumbnails.
// A 1% margin brought the ceiling to 535,540,183 B, a world-art increase of 9,739,103 B.
const maxPaintedWorldGrowthBytes = 9_739_103;
// 2026-12-09. Owner approved the native WebP fallback after the phone pilot.
// Previous ceiling 648,816,268 B. Measured 693,171,763 B plus 1% gives 700,103,481 B.
// 2026-12-09. Owner approved measured art growth plus 1% on 2026-12-07.
// The terrain pass measured 706,009,706 B after trimming. Previous ceiling 700,103,481 B.
// The coast ledger accounts for 736,616 B. The remaining increase sets the ceiling to 713,069,804 B.
const nativePaintingFallbackGrowthBytes = 51_287_213;
const worldGroundQualityGrowthBytes = 12_229_707;
// 2026-12-11 (owner: "raise the size its fine"). The seamless-world pass softened, joined and
// re-toned 336 district paintings and kept them at a higher AVIF quality so the edits did not
// cost sharpness. The build measured 717,619,189 B against the ceiling of 714,970,954 B:
// 2,648,235 B over. Merged with #228, whose tower plates used the margin main had left,
// the build measured 718,318,935 B: 3,347,981 B over. That plus 512 KiB of slack takes
// the ceiling to 718,843,223 B.
const seamlessWorldPaintingGrowthBytes = 3_347_981 + 512 * 1024;
// 2026-12-12 INK RESTYLE (#232): owner-approved runtime art allowance. The
// new landing, guides and creator art measured 726,164,347 B with a ceiling of
// 718,843,223 B. Revisit this allowance with the planned UI cleanup.
const inkRestyleArtGrowthBytes = 7 * 1024 * 1024 + 256 * 1024;
// 2026-12-12 CHRONICLE MOTION (#234): the Card Hall's bone rigs for all 428 Monsters,
// public/chronicle/motion/rigs.json (296,976 B, already compact: one card per line, whole
// pixels only). The repainted Drake figures saved 35,804 B. With main merged the Production
// Image read 726,523,583 B, 78,184 B over. Shrinking the rigs further means a new format and
// more engine code against a full JS budget. The owner said "trim what you can then raise".
const chronicleMotionRigGrowthBytes = 80 * 1024;
// 2026-12-12 (owner: "Trim and then raise what you have to"): pet move takes (bite, swipe, slam,
// roar, blast, rise) appended to every pet GLB, and 25 painted battle plates. The plates were
// trimmed from 768px to 512px first (5,021,374 B to 2,575,324 B). A file-by-file diff of the
// built client against main's build measures 11,351,624 B more: source GLBs +4.0 MB and battle
// LODs +3.3 MB (the takes; main's LODs also carry dead data the build compacts away, so their
// git size understates the growth), plates and projectiles +3.3 MB. That plus 256 KiB of slack.
const petMoveTakeGrowthBytes = 11_351_624 + 256 * 1024;
// 2026-12-17 (owner: "make this one the default starter 1 and the red female version of this as the
// default starter 2", then "Raise the ceiling"): the painted open-world starters in
// public/sector-starters, two sheets, a standing still and two manifests each. The tree read
// 405,045 B over with them. Credit exactly the 2,948,350 B delivered.
const paintedStarterArtBytes = 2_948_350;
// 2026-12-24 (owner: "yeah the assest size check doesnt matter we can raise it if the walk test
// passes"): the one continuous world painting in public/world-canvas, 2,014 ground sheets and
// 12,446 walk-behind cut-outs. The walk test passed on a slowed low-budget phone (median 41 fps).
// The built tree read exactly this much over with it; credit that and no slack.
// 2026-12-26: the half-sector gate villages and 447 road/seam repaints (2,075 sheets, 12,581
// cut-outs) read 1,031,367 B over; credited exactly, still no slack.
// 2026-12-26 later: the four remade walled gate villages and 32 more road/seam repaints
// (12,586 cut-outs) read 173,421 B over; credited exactly, still no slack.
// 2026-12-27: Codex repaint rounds 2 and 3 (59 seams, road joins and placeholder clean-ups,
// 12,578 cut-outs) read 1,694,094 B over; credited exactly, still no slack.
// 2026-12-27: sweep 9 (24 repairs, 13 woodcutting trunks). The local build read 38,140 B
// under, but CI's Production Image reads 89,111 B above a local build, which would leave
// it 50,971 B over; credited exactly.
// 2026-12-27 merge of main: main's own new general art (First Pact pieces and story
// scenes) used the room this credit had been measured against, and the merged tree read
// 1,409,438 B over. Credit that plus the same 89,111 B CI reads above a local build.
// A second merge of main the same day brought 566,333 B more of main's own general art, which
// also used up the CI margin, so the 89,111 B CI reads above a local build is credited again.
// 2026-12-28: 1,056 more walk-behind cut-outs for the painted houses, walls, towers, fences and
// trees the 3D layout never had, less 212 retired outlines that covered bare ground (2,460,099 B).
const worldCanvasArtBytes = 204_662_249 + 1_409_438 + 89_111 + 566_333 + 89_111 + 2_460_099;
// 2026-12-28 (owner, on this work's size limits: "Trim and then raise"): the mission and world
// event art. All 82 general files (2,128,472 B) are loaded by the game, so none was left to trim.
// The world canvas credit above has no slack, and the merged local build read 2,135,240 B over.
// Credit that, plus the 89,111 B CI's Production Image reads above a local build.
// 2026-12-30 merge of main (world depth art, walkable villages): CI's Production Image read 95,173 B
// above a local build, not 89,111 B, and the merge added 4,299 B of shared runtime files, so the
// image was 9,762 B over. Credit that, plus 4 KiB for encoder differences.
const missionEventArtBytes = 2_135_240 + 89_111 + 9_762 + 4 * 1024;
const maxOtherClientBytes = maxCoastCharacterArtBytes + maxCatacombsScreenBytes + 451 * 1024 * 1024 + maxPetShapeReviewGrowthBytes + maxHarvestingArtBytes + maxBossFormArtBytes + maxClanBeastArtBytes + maxClanSpiritArtBytes + maxCinderholdArtBytes + maxCoastFloorArtBytes + maxCoastSiteArtBytes + maxCoastSettlementArtBytes + maxCoastStreetAndHallsArtBytes + maxCoastTownArtBytes + maxCoastTownProductionRuntimeBytes + maxCoastQuestArtBytes + maxCoastPortraitArtBytes + maxCoastQuestBadgeBytes + coastReleaseMarginBytes + maxIntroCutsceneArtBytes + maxPaintedWorldGrowthBytes + nativePaintingFallbackGrowthBytes + worldGroundQualityGrowthBytes + seamlessWorldPaintingGrowthBytes + inkRestyleArtGrowthBytes + chronicleMotionRigGrowthBytes + petMoveTakeGrowthBytes + paintedStarterArtBytes + maxCompactArtBytes + maxWoodcuttingArtBytes + maxSchematicArtBytes + worldCanvasArtBytes + missionEventArtBytes;
// The 161 scenic companion portraits share their subjects with the painted
// battle models. Keep these files and their cutouts in their own partition.
const maxPetPortraitBytes = 16 * 1024 * 1024;
// Thirty-nine reviewed building illustrations/sprites have a fixed 2,581,396-byte
// receipt (shared/sector-building-art.test.ts verifies its hashes).
// Give these assets their own partition so they cannot consume or relax the
// existing non-building runtime allowance when merged with newer main assets.
// 2026-11-07 (owner approved): ten painted ruin restorations and their last-day
// weathered paintings (restored-*.webp and weathered-*.webp, 936,968 B;
// scripts/bake-ruin-restorations.mjs) joined the same exact receipt.
// 2026-11-07: +147,622 B for three road-place counter headers (Flower-Pickers'
// Shelter, South Watch Post, Old Toll Booth), resized from each place's own
// campaign painting instead of borrowing a stronghold, gorge or boathouse scene;
// +86,024 B for the Flower-Pickers' Shelter map sprite (a 2x2-tile building),
// which replaces its signpost.
// 2026-11-11: -7,560 B. Ashbrook Hills (60) became Midlands ground, so its two
// ruins' restorations were re-baked to clear their plots to its new grass.
// The Clan Landing adds three entry paintings and their three map standees.
const sectorBuildingArtCount = 45;
// Festival Grounds' two repaired houses now leave the public lane clear.
const maxSectorBuildingArtBytes = 3_211_096;
// The 116 painted NPCs each have a small rest page and two motion resolutions.
// Account only for the delivered pages. Authoring sources stay outside public.
const paintedNpcBytes = 58_137_280;
// Per-fighter sheets are fetched on first appearance. The combat renderer
// chooses one of the two sizes of the painted effects atlas.
// Both starters include the painted hit reactions and healing poses.
const combatMotionBytes = 34_071_698;
// 2026-11-04 (owner approved): the painted Hollow Gate cave set (five chamber
// floors, the passage floor and three decals; shinobij.client/art-source/hollow-gate-cavern-chambers.json)
// gets the same exact-byte partition, so it neither consumes nor relaxes the
// general runtime allowance. Repackaging the set means updating this receipt.
// Projected architecture draws its own closed bays. Keep the authoring
// receipts exact and charge the smaller delivered sets to their own budgets.
function projectedRooms(receipt, total, closedBytes, figureSets) {
    const { records, totalBytes } = JSON.parse(readFileSync(join(root, 'shinobij.client', 'art-source', receipt), 'utf8'));
    const files = [];
    let size = 0, closed = 0, omitted = 0;
    for (const { output, bytes } of records) {
        if (!output.startsWith('shinobij.client/public/') || output.includes('..')) fail('unexpected room path: ' + output);
        const actual = statSync(join(root, output)).size;
        if (bytes !== undefined && bytes !== actual) fail('room source mismatch: ' + output);
        size += actual;
        if (output.endsWith('-sealed.webp')) {
            closed++;
            omitted += actual;
        } else files.push(output.slice('shinobij.client/public/'.length));
    }
    if (closed !== 25 || omitted !== closedBytes || size !== total || (totalBytes !== undefined && totalBytes !== total)) {
        fail('room source receipt mismatch: ' + receipt);
    }
    let delivered = total - closedBytes;
    for (const [name, count, bytes] of figureSets) {
        files.push(...paintedFigures(name, count, bytes));
        delivered += bytes;
    }
    return { files, delivered };
}
function paintedFigures(receipt, count, total, allowed = /^shinobij\.client\/public\/underground\/(?:actors\/)?[a-z0-9-]+\.webp$/) {
    const { files } = JSON.parse(readFileSync(join(root, 'shinobij.client', 'art-source', receipt), 'utf8'));
    if (files.length !== count || new Set(files.map(f => f.file)).size !== count ||
        files.reduce((n, f) => n + f.bytes, 0) !== total) fail('figure receipt mismatch: ' + receipt);
    return files.map(({ file, sha256, bytes }) => {
        if (!allowed.test(file)) fail('unexpected figure path: ' + file);
        const source = readFileSync(join(root, file));
        if (source.length !== bytes || createHash('sha256').update(source).digest('hex') !== sha256) fail('figure source mismatch: ' + file);
        return file.replace('shinobij.client/public/', '');
    });
}
const { files: CAVERN_ART_FILES, delivered: maxCavernArtBytes } = projectedRooms(
    'hollow-gate-cavern-chambers.json', 8_839_476, 4_050_206, [
        ['hollow-depths.json', 21, 997_962],
        ['rift-sentries.json', 12, 684_506],
        ['war-orders.json', 11, 241_374],
        ['catacombs-tablets.json', 1, 16_784],
    ]);
// 2026-12-04: the Elemental Relic Dungeon art (five room sets with sealed
// copies and passages, five key icons, five Wardens with three forms each;
// shinobij.client/art-source/elemental-relic-dungeons.json) gets the same
// exact-byte partition. The owner asked for the art up front ("make any
// artwork you need to we will raise the size or trim if needed"). Re-run
// `node scripts/gen-elemental-dungeon-art.mjs --manifest` and update this
// receipt after any repaint.
// 100 files: rooms and sealed copies re-encoded at WebP 74 and standees at
// 600x900 / WebP 72 (13,649,666 B as first packaged): 10,580,918 B. Then 25 more
// (owner 2026-12-04, "Paint 5 new" intro scenes and "Paint 5 sets" of map
// markers): five intro scenes at WebP 70 and twenty 256 px markers, 847,134 B.
const maxRelicArtBytes = 10_120_122;
// The independently capped bootstrap is 75,463 B with the complete roster.
// Sprite pages remain on the art host, outside this browser bootstrap.
// The 161 on-demand capture strips are rendered from their species' idle clips.
const maxCaptureArtBytes = 5_388_726;
// Only the delivered rooms and figures count toward the production limit.
const { files: RELIC_ART_FILES, delivered: maxRelicDeliveryBytes } = projectedRooms(
    'elemental-relic-dungeons.json', maxRelicArtBytes, 3_369_070, [['relic-wardens.json', 5, 297_606]]);
// Five on-demand town maps, interiors, props, manifests and license plus
// the display font. Allow 4 KiB for encoder and line-ending differences.
// Sunscar adds one on-demand painting, three directional race sheets,
// a marker and a compact street manifest. The other art caps stay fixed.
const maxSunscarStreetBytes = 1_280 * 1024;
// 77 registered work sheets across the street and room catalogs, plus
// per-town alpha masks, collision runs and foreground contours.
const villageWorkArtBytes = 2_240_254;
const villageDepthMapsBytes = 64 * 1024;
const maxVillageWalkArtBytes = 26_546_800 + 15_220 + 4 * 1024 + maxSunscarStreetBytes
    + villageWorkArtBytes + villageDepthMapsBytes;
const maxClientArtifactBytes = combatMotionBytes + paintedNpcBytes + maxChronicleArtBytes + maxOtherClientBytes + maxReviewedJourneyArtBytes + maxSixShrinesBackdropBytes + maxFirstPactPlateBytes + maxPetPortraitBytes + maxCaptureArtBytes + maxSectorBuildingArtBytes + maxCavernArtBytes + maxRelicDeliveryBytes + SECTOR_SPRITE_DELIVERY_LIMIT
    + maxVillageWalkArtBytes + MAX_VILLAGE_WALK_CODE;
const maxRallyAtlasBytes = 4 * 1024 * 1024;

function fail(msg) {
    console.error(`\n[verify:dist] FAILED — ${msg}\n`);
    process.exit(1);
}

let st;
try {
    st = statSync(serverJs);
} catch {
    fail(`dist/server.js not found. Run "npm run build:server" — the cPanel bundle was never produced.`);
}

if (!st.isFile() || st.size < 1024) {
    fail(`dist/server.js is suspiciously small (${st?.size ?? 0} bytes) — the build likely produced an empty/truncated bundle.`);
}

const src = readFileSync(serverJs, 'utf8');
// The compiled server must wire Express and start listening. If these are
// missing the bundle is broken even though the file exists.
const markers = ['express', 'listen'];
const missing = markers.filter((m) => !src.includes(m));
if (missing.length) {
    fail(`dist/server.js is missing expected markers: ${missing.join(', ')}. The compile is incomplete.`);
}

if (existsSync(vercelJson)) {
    fail('vercel.json must not be present. Vercel is retired for this project.');
}

if (!existsSync(clientDist)) {
    fail('shinobij.client/dist is missing. Run the client build before release verification.');
}

function walkFiles(dir) {
    const files = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) files.push(...walkFiles(full));
        else files.push(full);
    }
    return files;
}

const clientFiles = walkFiles(clientDist);
const clientManifest = JSON.parse(readFileSync(join(clientDist, '.vite', 'manifest.json'), 'utf8'));
const journeyArtFiles = new Set();
const wildSheets = readdirSync(join(root,'shinobij.client/src/assets/first-pact/journey'))
    .filter(name=>/^wild-[a-z0-9-]+\.webp$/.test(name)).map(name=>name.slice(0,-5));
for (const name of [...reviewedJourneyArt,...wildSheets]) {
    const source = 'src/assets/first-pact/journey/' + name + '.webp';
    const emitted = clientManifest[source]?.file;
    if (!emitted || !emitted.startsWith('assets/') || !existsSync(join(clientDist, emitted))) {
        fail('Missing reviewed map art: ' + source);
    }
    if (!readFileSync(join(clientDist, emitted)).equals(readFileSync(join(root, 'shinobij.client', source)))) {
        fail('Reviewed map art differs from its source: ' + source);
    }
    journeyArtFiles.add(emitted);
}
// Tile packs share the same reviewed allowance as their former full painting.
// Validate both resolutions and their content-addressed directory, including candidate areas.
const plateIndex=JSON.parse(readFileSync(join(root,'shinobij.client/src/screens/first-pact/journey-plate-index.json'),'utf8'));
const expectedTiles=new Set();
for(const [name,[version,lowWidth,lowHeight,highWidth,highHeight]] of Object.entries(plateIndex)){
    const hash=createHash('sha256');
    for(const [tier,[width,height]] of [[lowWidth,lowHeight],[highWidth,highHeight]].entries()){
        for(let row=0;row<Math.ceil(height/1024);row++)for(let col=0;col<Math.ceil(width/1024);col++){
            const file=tier+'-'+col+'-'+row+'.webp',path='scenes/first-pact/plates/'+name+'/'+version+'/'+file;
            if(!existsSync(join(clientDist,path)))fail('Missing journey plate tile '+path);
            hash.update(file).update(readFileSync(join(clientDist,path)));expectedTiles.add(path);
            if(reviewedJourneyArt.includes(name))journeyArtFiles.add(path);
        }
    }
    if(hash.digest('hex').slice(0,12)!==version)fail('Journey plate hash differs for '+name);
}
for(const file of walkFiles(join(clientDist,'scenes/first-pact/plates'))){
    const path=relative(clientDist,file).replaceAll('\\','/');
    if(!expectedTiles.has(path))fail('Stale journey plate tile '+path);
}
const reviewedJourneyBytes = [...journeyArtFiles].reduce((bytes, file) => bytes + statSync(join(clientDist, file)).size, 0);
if (reviewedJourneyBytes > maxReviewedJourneyArtBytes) fail('Reviewed map art exceeds its measured allowance: ' + reviewedJourneyBytes);
console.log('[verify:dist] Reviewed Six Shrines map art: ' + reviewedJourneyBytes + ' B across ' + journeyArtFiles.size + ' files.');
const shrineBook = clientManifest['../shared/first-pact-scenes.json']?.file;
if (!shrineBook || !/^assets\/first-pact-scenes-[\w-]+\.json$/.test(shrineBook)) fail('Six Shrines scene book is missing from the client manifest');
const shrineScenes = JSON.parse(readFileSync(join(clientDist, shrineBook), 'utf8'));
const shrineBackdrops = new Set(shrineScenes.flatMap(scene => [scene, ...scene.vnPages])
    .map(page => page.image).filter(url => typeof url === 'string' && /^\/scenes\/story\/first-pact-[a-z0-9-]+\.webp$/.test(url)));
let shrineBackdropBytes = 0;
for (const url of shrineBackdrops) {
    const rel = url.slice(1);
    const delivered = join(clientDist, rel);
    if (!existsSync(delivered)) fail(`Six Shrines scene backdrop missing: ${rel}`);
    const painting = readFileSync(delivered);
    if (!painting.equals(readFileSync(join(root, 'shinobij.client', 'public', rel)))) fail(`Six Shrines backdrop differs from source: ${rel}`);
    shrineBackdropBytes += painting.length;
}
if (shrineBackdropBytes > maxSixShrinesBackdropBytes) fail(`Six Shrines scene backdrops total ${shrineBackdropBytes} B; limit ${maxSixShrinesBackdropBytes} B`);
console.log(`[verify:dist] Six Shrines: ${shrineBackdrops.size} scene backdrops / ${shrineBackdropBytes} B of ${maxSixShrinesBackdropBytes} B.`);
try {
    assertNoRetiredPetUi(clientFiles);
} catch (error) {
    fail(error.message);
}
console.log('[verify:dist] Retired pet battle UI is absent from executable client assets.');
const clientRelativeFiles = clientFiles.map((file) => relative(clientDist, file).replaceAll('\\', '/'));
const clientRelativeFileSet = new Set(clientRelativeFiles);
const closedRoom = /^underground\/(?:crypt|relic|catacombs)-.*-v1-sealed\.webp$/;
const roomLeak = clientRelativeFiles.find(file => closedRoom.test(file));
if (roomLeak) fail('retired room closure in production: ' + roomLeak);
const undergroundArt = new Set([...CAVERN_ART_FILES, ...RELIC_ART_FILES]);
if (undergroundArt.size !== CAVERN_ART_FILES.length + RELIC_ART_FILES.length) fail('duplicate underground delivery receipt');

// Motion strips, fallback figures and puzzle illustrations also use runtime
// URLs. The bundler cannot warn us about a missing frame or a stale sheet.
// Leave each file in its existing size budget and count the whole set once.
const publicRoot = join(root, 'shinobij.client', 'public');
// The field pages and combat motions have separate revision manifests.
// Also check each on-demand portrait, still, gesture, prop and cellar clip.
const eventFiles = paintedFigures('mission-events.json', 72, 1_763_646,
  /^shinobij\.client\/public\/(?:world-figures\/(?:v1|cart|gestures)|portraits|combat-actors\/(?:named|forms)|underground\/actors|infiltration|ui\/(?:game-icons|missions))\/[a-z0-9-]+\.webp$/);
for (const file of eventFiles) {
    if (!clientRelativeFileSet.has(file) || !readFileSync(join(clientDist, file)).equals(readFileSync(join(publicRoot, file)))) {
        fail('missing or stale mission art: ' + file);
    }
}
console.log('[verify:dist] Mission and world event art: ' + eventFiles.length + ' files.');
// These sheets are already included in the client budget. Check the full
// manifest without adding a second allowance for the shared walking poses.
const coastSheets = paintedFigures('coast-runs.json', 3, 1_247_992,
  /^shinobij\.client\/public\/coast\/runs\/(?:ground|scenery|stations)-v1\.webp$/);
const coastClips = [
  ...paintedFigures('coast-outposts.json', 24, 1_023_272),
  ...paintedFigures('coast-reserves.json', 24, 1_078_156),
  ...paintedFigures('coast-champions.json', 9, 674_414),
  ...paintedFigures('expedition-walk.json', 2, 102_892),
];
if (new Set(coastClips).size !== coastClips.length) fail('duplicate Coast motion receipt');
for (const file of coastSheets) {
  if (!clientRelativeFileSet.has(file) || !readFileSync(join(clientDist, file)).equals(readFileSync(join(publicRoot, file)))) {
    fail('missing or stale Coast sheet: ' + file);
  }
}
const extraSheet = clientRelativeFiles.find(file => file.startsWith('coast/runs/') && !coastSheets.includes(file));
if (extraSheet) fail('unregistered Coast sheet: ' + extraSheet);
console.log('[verify:dist] Coast travel: 3 landscape sheets and 59 motion strips / 4,126,726 B including shared walks.');
const undergroundFiles = new Set(clientRelativeFiles.filter(file => file.startsWith('underground/') && file.endsWith('.webp')));
const undergroundCount = undergroundFiles.size;
let undergroundBytes = 0, retiredBytes = 0;
for (const path of walkFiles(join(publicRoot, 'underground'))) {
    if (!path.endsWith('.webp')) continue;
    const file = relative(publicRoot, path).replaceAll('\\', '/');
    if (closedRoom.test(file)) {
        retiredBytes += statSync(path).size;
        continue;
    }
    if (!undergroundFiles.delete(file)) fail('missing underground art: ' + file);
    undergroundBytes += statSync(path).size;
    // The two reviewed room sets have separate byte comparisons below.
    if (!undergroundArt.has(file) && !readFileSync(join(clientDist, file)).equals(readFileSync(path))) {
        fail('underground delivery differs from source: ' + file);
    }
}
if (undergroundFiles.size) fail('stale underground art: ' + [...undergroundFiles].join(', '));
console.log(`[verify:dist] Underground art: ${undergroundCount} files / ${undergroundBytes} B shipped, ${retiredBytes} B of unused backgrounds excluded.`);
let sectorSpriteDelivery;
try {
    sectorSpriteDelivery = measureSectorSpriteDelivery(clientRelativeFiles, file => statSync(join(clientDist, file)).size);
} catch (error) {
    fail(String(error));
}
console.log(`[verify:dist] Sprite bootstrap: ${sectorSpriteDelivery.files.length} objects / ${sectorSpriteDelivery.bytes} B (${SECTOR_SPRITE_DELIVERY_LIMIT} B ceiling).`);
const npcVersions = JSON.parse(readFileSync(join(root, 'shinobij.client/src/data/painted-npcs.json'), 'utf8'));
const npcPages = clientRelativeFiles.filter(file => file.startsWith('world-figures/painted/'));
if (Object.keys(npcVersions).length !== 116 || npcPages.length !== 348) fail('Incomplete painted NPC roster');
let deliveredNpcBytes = 0;
for (const [id, revision] of Object.entries(npcVersions)) {
    const hash = createHash('sha256');
    for (const tier of ['idle', 'motion', 'motion-1x']) {
        const path = 'world-figures/painted/' + tier + '/' + id + '.webp';
        if (!clientRelativeFileSet.has(path)) fail('Missing NPC page ' + path);
        const bytes = readFileSync(join(clientDist, path));
        deliveredNpcBytes += bytes.length;
        hash.update(bytes);
    }
    if (hash.digest('hex').slice(0, 16) !== revision) fail('Painted NPC revision mismatch for ' + id);
}
if (deliveredNpcBytes !== paintedNpcBytes) fail('Painted NPC pages differ from their receipt: ' + deliveredNpcBytes + ' B');
console.log('[verify:dist] Painted NPCs: ' + npcPages.length + ' pages / ' + deliveredNpcBytes + ' B.');
const roomGestures = JSON.parse(readFileSync(join(root, 'shinobij.client/src/data/post-joints.json'), 'utf8')).rooms;
const roomPages = clientRelativeFiles.filter(file => file.startsWith('world-figures/room-gestures/'));
if (roomPages.length !== 3 || Object.keys(roomGestures).length !== 3) fail('Incomplete room gesture set');
for (const [id, { revision }] of Object.entries(roomGestures)) {
    const path = 'world-figures/room-gestures/' + id + '.webp';
    if (!clientRelativeFileSet.has(path)) fail('Missing room gestures for ' + id);
    const bytes = readFileSync(join(clientDist, path));
    if (bytes.length > 128_000 || createHash('sha256').update(bytes).digest('hex').slice(0, 12) !== revision)
        fail('Room gesture size or revision mismatch for ' + id);
}
const motionVersions = JSON.parse(readFileSync(join(root, 'shinobij.client/src/data/combat-motion.json'), 'utf8'));
const motionPages = clientRelativeFiles.filter(file => file.startsWith('combat-motion/'));
if (Object.keys(motionVersions).length !== 290 || motionPages.length !== 290) fail('Incomplete combat sprite roster');
let deliveredMotionBytes = 0;
for (const [id, revision] of Object.entries(motionVersions)) {
    const file = 'combat-motion/' + id + '.webp';
    if (!clientRelativeFileSet.has(file)) fail('Missing combat sprite ' + file);
    const bytes = readFileSync(join(clientDist, file));
    if (createHash('sha256').update(bytes).digest('hex').slice(0, 16) !== revision) fail('Combat sprite revision mismatch for ' + id);
    deliveredMotionBytes += bytes.length;
}
// Vite assigns opaque filenames. Check the actual bytes of both brush sets.
const brushes = new Map();
for (const file of ['combat-strokes.webp', 'combat-strokes-lite.webp']) {
    const bytes = readFileSync(join(root, 'shinobij.client/src/assets', file));
    brushes.set(bytes.length, bytes);
}
if (brushes.size !== 2) fail('Expected two resolutions of the combat effects atlas');
for (const file of clientRelativeFiles) {
    if (!brushes.size) break;
    if (!file.startsWith('assets/') || !file.endsWith('.webp')) continue;
    const target = join(clientDist, file);
    const size = statSync(target).size;
    if (!brushes.get(size)?.equals(readFileSync(target))) continue;
    deliveredMotionBytes += size;
    brushes.delete(size);
}
if (brushes.size) fail('Missing combat effects atlas');
if (deliveredMotionBytes !== combatMotionBytes) fail('Combat sheets differ from their receipt: ' + deliveredMotionBytes + ' B');
console.log('[verify:dist] Combat sprites: ' + motionPages.length + ' pages and two effects atlases / ' + deliveredMotionBytes + ' B.');
const sectorBuildingFiles = clientRelativeFiles.filter((file) => file.startsWith('sector-buildings/'));
if (sectorBuildingFiles.length !== sectorBuildingArtCount || sectorBuildingFiles.some((file) => !/^sector-buildings\/[a-z0-9-]+\.webp$/.test(file))) {
    fail(`sector buildings must ship exactly the ${sectorBuildingArtCount} reviewed WebP assets`);
}
let sectorBuildingArtBytes = 0;
for (const file of sectorBuildingFiles) {
    const delivered = readFileSync(join(clientDist, file));
    const source = readFileSync(join(root, 'shinobij.client', 'public', file));
    if (createHash('sha256').update(delivered).digest('hex') !== createHash('sha256').update(source).digest('hex')) {
        fail(`sector-building delivery differs from its reviewed source: ${file}`);
    }
    sectorBuildingArtBytes += delivered.length;
}
if (sectorBuildingArtBytes !== maxSectorBuildingArtBytes) fail(`sector-building art differs from its ${maxSectorBuildingArtBytes}-byte receipt`);
console.log(`[verify:dist] Sector buildings: ${sectorBuildingArtCount} reviewed assets / ${sectorBuildingArtBytes} B, matching source delivery bytes.`);
let cavernArtBytes = 0;
for (const file of CAVERN_ART_FILES) {
    if (!clientRelativeFileSet.has(file)) { fail(`cavern art is missing from the client: ${file}`); continue; }
    const delivered = readFileSync(join(clientDist, file));
    if (!delivered.equals(readFileSync(join(root, 'shinobij.client', 'public', file)))) fail(`cavern art delivery differs from its reviewed source: ${file}`);
    cavernArtBytes += delivered.length;
}
if (cavernArtBytes !== maxCavernArtBytes) fail(`cavern art differs from its ${maxCavernArtBytes}-byte receipt (${cavernArtBytes} B)`);
console.log(`[verify:dist] Cavern art: ${CAVERN_ART_FILES.length} reviewed assets / ${cavernArtBytes} B, matching source delivery bytes.`);
let relicArtBytes = 0;
for (const file of RELIC_ART_FILES) {
    if (!clientRelativeFileSet.has(file)) { fail(`relic dungeon art is missing from the client: ${file}`); continue; }
    const delivered = readFileSync(join(clientDist, file));
    if (!delivered.equals(readFileSync(join(root, 'shinobij.client', 'public', file)))) fail(`relic dungeon art delivery differs from its reviewed source: ${file}`);
    relicArtBytes += delivered.length;
}
if (relicArtBytes !== maxRelicDeliveryBytes) fail(`relic dungeon art differs from its ${maxRelicDeliveryBytes}-byte receipt (${relicArtBytes} B)`);
console.log(`[verify:dist] Relic dungeon art: ${RELIC_ART_FILES.length} reviewed assets / ${relicArtBytes} B, matching source delivery bytes.`);
const portraitProduction = JSON.parse(readFileSync(join(root, 'shinobij.client', 'art-source', 'pet-portrait-refresh', 'production.json'), 'utf8'));
const portraitEntries = portraitProduction.entries;
if (!portraitProduction.symbolPolicy?.required) fail('scenic companion artwork must require a current visual symbol review');
if (portraitEntries?.length !== 161 || portraitEntries.some((entry) => entry.status !== 'reviewed')) {
    fail('all 161 scenic companion portraits must have a completed visual review');
}
const expectedPortraitFiles = new Set();
const portraitBodies = new Map([...deliveries().values()].filter(body => !body.low).map(body => [body.id, body.expected.sha256]));
let petPortraitBytes = 0;
for (const entry of portraitEntries) {
    const file = entry.output;
    try {
        checkIllustration(entry, portraitBodies);
    } catch (error) {
        fail(`scenic portrait does not match the delivered companion: ${entry.id} (${error.message})`);
    }
    if (!/^pet-portraits\/shinobi-v1\/[a-z0-9-]+\.webp$/.test(file) || expectedPortraitFiles.has(file)) {
        fail(`invalid or duplicate scenic portrait path: ${file}`);
    }
    expectedPortraitFiles.add(file);
    if (!entry.qualityReview?.passed || entry.qualityReview.sourceSha256 !== entry.sourceSha256
        || entry.qualityReview.outputSha256 !== entry.outputSha256) {
        fail(`missing or stale scenic portrait review: ${entry.id}`);
    }
    if (!entry.symbolReview?.passed || entry.symbolReview.sourceSha256 !== entry.sourceSha256
        || entry.symbolReview.outputSha256 !== entry.outputSha256) {
        fail(`missing or stale scenic portrait symbol review: ${entry.id}`);
    }
    if (!clientRelativeFileSet.has(file)) fail(`client dist is missing scenic portrait ${entry.id}`);
    const bytes = readFileSync(join(clientDist, file));
    if (bytes.length !== entry.bytes || createHash('sha256').update(bytes).digest('hex') !== entry.outputSha256) {
        fail(`scenic portrait ${entry.id} differs from its reviewed delivery bytes`);
    }
    const alias = legacyCard(entry.id);
    if (alias && (!clientRelativeFileSet.has(alias) || !bytes.equals(readFileSync(join(clientDist, alias))))) {
        fail(`stale alternate card for ${entry.id}`);
    }
    if (/^starter-[a-z]+$/.test(entry.id)) {
        const speaker = `academy-companions/${entry.id}.webp`;
        if (!clientRelativeFileSet.has(speaker) || !readFileSync(join(clientDist, speaker)).equals(readFileSync(join(publicRoot, speaker)))) {
            fail(`missing or stale Academy dialogue artwork for ${entry.id}`);
        }
    }
    petPortraitBytes += bytes.length;
}
const unexpectedPortraitFile = clientRelativeFiles.find((file) =>
    file.startsWith('pet-portraits/shinobi-v1/') && !expectedPortraitFiles.has(file));
if (unexpectedPortraitFile) fail(`client dist copied an obsolete scenic portrait: ${unexpectedPortraitFile}`);
// The illustrated cards and skinned board cutouts share their existing 16 MiB allowance.
const summonIds = new Set(portraitEntries.map(entry => entry.id));
let summonBytes = 0;
for (const file of clientRelativeFiles.filter(file => file.startsWith('combat-actors/pets/'))) {
    const id = /^combat-actors\/pets\/(?:humanoid|quadruped|flying|serpentine)\/([\w-]+)-guard\.webp$/.exec(file)?.[1];
    if (!summonIds.delete(id)) fail(`unrecognized or duplicate summon sprite: ${file}`);
    summonBytes += statSync(join(clientDist, file)).size;
}
if (summonIds.size) fail(`missing summon sprites: ${[...summonIds].join(', ')}`);
const companionArtBytes = petPortraitBytes + summonBytes;
if (companionArtBytes > maxPetPortraitBytes) {
    fail(`companion portraits and cutouts use ${companionArtBytes} B; ceiling is ${maxPetPortraitBytes} B`);
}
console.log(`[verify:dist] Scenic companions: 161 reviewed portraits and combat cutouts / ${(companionArtBytes / 1024 / 1024).toFixed(1)} MiB (16 MiB ceiling).`);
let captureArtBytes = 0;
for (const { id } of portraitEntries) {
    const file = `pet-capture/${id}.webp`;
    if (!clientRelativeFileSet.has(file)) fail(`missing capture animation for ${id}`);
    const released = readFileSync(join(clientDist, file));
    if (!released.equals(readFileSync(join(root, 'shinobij.client', 'public', file)))) fail(`stale capture animation for ${id}`);
    captureArtBytes += released.length;
}
if (captureArtBytes > maxCaptureArtBytes) fail(`capture animations exceed their ${maxCaptureArtBytes}-byte allowance`);
console.log(`[verify:dist] Capture animations: ${portraitEntries.length} forms / ${captureArtBytes} B.`);
const rallyAtlasFiles = clientFiles.filter((file) =>
    relative(clientDist, file).replaceAll('\\', '/').startsWith('pet-rally/'));
if (rallyAtlasFiles.length !== 161 || rallyAtlasFiles.some((file) => !file.endsWith('.webp'))) {
    fail('Rally must ship exactly 161 WebP atlases');
}
const rallyAtlasBytes = rallyAtlasFiles.reduce((bytes, file) => bytes + statSync(file).size, 0);
if (rallyAtlasBytes > maxRallyAtlasBytes) {
    fail(`Rally atlases use ${rallyAtlasBytes} B; ceiling is ${maxRallyAtlasBytes} B`);
}
console.log(`[verify:dist] Rally: ${rallyAtlasFiles.length} atlases / ${rallyAtlasBytes} B (4 MiB ceiling).`);
// The public copy is filtered by Vite. Verify the actual artifact against the
// approved runtime manifests, including bytes, and reject retired full GLBs.
const petLodManifest = JSON.parse(readFileSync(join(root, 'shinobij.client', 'public', 'pet-models', 'warfront-lod', 'manifest.json'), 'utf8'));
const petImpostorManifest = JSON.parse(readFileSync(join(root, 'shinobij.client', 'public', 'pet-models', 'warfront-impostors', 'manifest.json'), 'utf8'));
if (petLodManifest.entries?.length !== 161 || petImpostorManifest.entries?.length !== 161) {
    fail('pet runtime manifests must each contain 161 selected models');
}
const expectedPetFiles = new Map();
const shippedPetPaths = new Set();
function addExpectedPetFile(url, bytes, sha256) {
    const relativePath = url.split('?', 1)[0].replace(/^\//u, '');
    if (!relativePath.startsWith('pet-models/') || relativePath.includes('..') || expectedPetFiles.has(relativePath)) {
        fail(`invalid or repeated pet runtime URL: ${url}`);
    }
    expectedPetFiles.set(relativePath, { bytes, sha256 });
}
const impostorBySource = new Map(petImpostorManifest.entries.map((entry) => [entry.sourceUrl, entry]));
for (const entry of petLodManifest.entries) {
    addExpectedPetFile(entry.sourceUrl, entry.sourceBytes, entry.sourceSha256);
    addExpectedPetFile(entry.lodUrl, entry.lodBytes, entry.lodSha256);
    const impostor = impostorBySource.get(entry.sourceUrl);
    const painted = deliveries().get(entry.lodUrl.split('?')[0].slice(1));
    if (!painted?.low || !impostor || impostor.lodSha256 !== entry.lodSha256 || impostor.paintedLodSha256 !== painted.expected.sha256) {
        fail(`missing or stale pet impostor for ${entry.sourceUrl}`);
    }
    addExpectedPetFile(impostor.atlasUrl, impostor.atlasBytes, impostor.atlasSha256);
}
if (expectedPetFiles.size !== 483) fail(`expected 483 selected pet assets, found ${expectedPetFiles.size}`);
let compressedBytes = 0, modelBytes = 0;
for (const [relativePath, expected] of expectedPetFiles) {
    const model = deliveries().get(relativePath);
    if (relativePath.endsWith('.glb') && !model) fail(`no reviewed model for ${relativePath}`);
    const emitted = model ? relativePath + '.gz' : relativePath;
    if (!clientRelativeFileSet.has(emitted)) fail(`client dist is missing ${emitted}`);
    shippedPetPaths.add(emitted);
    const file = join(clientDist, emitted);
    const source = readFileSync(join(root, 'shinobij.client', 'public', relativePath));
    if (source.length !== expected.bytes || createHash('sha256').update(source).digest('hex') !== expected.sha256) {
        fail(`${relativePath} authoring source differs from its certified manifest`);
    }
    const delivery = readFileSync(file);
    if (model) {
        const decoded = gunzipSync(delivery, { maxOutputLength: model.expected.bytes });
        verifyDelivery(relativePath, source, decoded);
        modelBytes += decoded.length;
        compressedBytes += delivery.length;
    } else if (!delivery.equals(source)) fail(`${relativePath} differs from its exact certified delivery bytes`);
}
if (modelBytes <= compressedBytes) fail('companion compression did not reduce the download');
console.log(`[verify:dist] Companion GLBs: ${modelBytes} B of reviewed geometry and motion in ${compressedBytes} B.`);
const unexpectedPetFile = clientRelativeFiles.find((file) =>
    file.startsWith('pet-models/') && /\.(?:glb|webp|gz)$/iu.test(file) && !shippedPetPaths.has(file));
if (unexpectedPetFile) fail(`client dist copied an unselected pet asset: ${unexpectedPetFile}`);
console.log(`[verify:dist] Pets: ${expectedPetFiles.size} runtime files match exact certified delivery bytes.`);
const clientIndex = readFileSync(join(clientDist, 'index.html'), 'utf8');
// A local asset URL may have a cache key or fragment; only its path exists on disk.
const referencedClientAssets = [...clientIndex.matchAll(/(?:src|href)=["']\/([^"']+)["']/g)]
    .map((match) => match[1].split(/[?#]/u, 1)[0]);
const missingReferencedClientAsset = referencedClientAssets.find((file) => !clientRelativeFileSet.has(file));
if (missingReferencedClientAsset) fail(`client index references a missing built asset: ${missingReferencedClientAsset}`);
/*
 * Compressed delivery siblings must survive into the SHIPPED dist, not merely
 * exist in public/. The unit tests assert the public/ side; only this check sees
 * what the build actually emitted, which is where an ignore rule or a copy step
 * would silently drop them — the same shape as the prod-only GLB 404s.
 *
 * A missing sibling is never silence at runtime (the loaders fall back), but it
 * costs a player up to 12x the bytes for audio and ~3.5x for card art, which is
 * exactly the kind of regression nothing else would surface.
 */
const deliveryGaps = [];
for (const file of clientRelativeFiles) {
    if (file.startsWith('sfx/production/') && file.endsWith('.wav')) {
        for (const ext of ['.ogg', '.m4a']) {
            const sibling = file.replace(/\.wav$/, ext);
            if (!clientRelativeFileSet.has(sibling)) deliveryGaps.push(sibling);
        }
    } else if (file.startsWith('music/') && file.endsWith('.ogg')) {
        // WebKit decodes no Ogg container at all, so the .m4a is the only thing
        // standing between an iOS player and silence.
        const sibling = file.replace(/\.ogg$/, '.m4a');
        if (!clientRelativeFileSet.has(sibling)) deliveryGaps.push(sibling);
    } else if (file.startsWith('chronicle/cards/') && file.endsWith('.webp') && !file.endsWith('-512.webp')) {
        const sibling = file.replace(/\.webp$/, '-512.webp');
        if (!clientRelativeFileSet.has(sibling)) deliveryGaps.push(sibling);
    }
}
if (deliveryGaps.length) {
    fail(
        `client dist is missing ${deliveryGaps.length} compressed delivery file(s), e.g. ${deliveryGaps.slice(0, 3).join(', ')}. `
        + 'Regenerate with `npm run gen:audio` / `npm run gen:card-variants` in shinobij.client.',
    );
}

/*
 * Every emitted stylesheet must keep the standard `backdrop-filter` / `filter`
 * wherever it kept the -webkit- twin. lightningcss (the production CSS
 * minifier) merges the pair into one slot and keeps whichever came last, so a
 * hand-written `-webkit-backdrop-filter` after the standard property ships
 * alone, and Chromium and Firefox render no blur. That is how the lite-fx
 * backdrop kill was dead in Chrome. The client source is checked for the cause
 * in scripts/lib/css-prefix-collapse.test.mjs; this checks the shipped CSS,
 * whatever route that CSS took through the build.
 */
const collapsedPrefixes = clientRelativeFiles
    .filter((file) => file.endsWith('.css'))
    .flatMap((file) => findCollapsedPrefixes(readFileSync(join(clientDist, file), 'utf8'))
        .map(({ prelude, property }) => `${file} ${prelude.slice(0, 100)} (-webkit-${property} without ${property})`));
if (collapsedPrefixes.length) {
    fail(
        `${collapsedPrefixes.length} built CSS rule(s) lost the standard property and ship only the -webkit- form `
        + '(for backdrop-filter, Chromium and Firefox then render no blur), e.g.\n  '
        + collapsedPrefixes.slice(0, 5).join('\n  ')
        + '\nWrite only the standard property in source; see scripts/lib/css-prefix-collapse.mjs.',
    );
}

const leakedAuthoringPath = clientRelativeFiles.find((file) => forbiddenClientPrefixes.some((prefix) => file.startsWith(prefix)));
if (leakedAuthoringPath) fail(`client dist contains pet authoring output: ${leakedAuthoringPath}`);
const leakedAuthoringManifest = forbiddenClientPaths.find((file) => clientRelativeFileSet.has(file));
if (leakedAuthoringManifest) fail(`client dist contains an authoring manifest: ${leakedAuthoringManifest}`);
const leakedSectorReceipt = clientRelativeFiles.find((file) => /^sector-life\/[^/]+\.json$/.test(file));
if (leakedSectorReceipt) fail(`client dist contains a painted-sector authoring receipt: ${leakedSectorReceipt}`);
const retiredSectorArt = JSON.parse(readFileSync(join(root, 'shinobij.client/scripts/retired-sector-art.json'), 'utf8'));
const leakedSectorArt = retiredSectorArt.find(file => clientRelativeFileSet.has(file));
if (leakedSectorArt) fail(`client dist still ships retired sector art: ${leakedSectorArt}`);
const paintedBoards = JSON.parse(readFileSync(join(root, 'shinobij.client/src/data/painted-sector-previews.json'), 'utf8'));
for (const [id, version] of Object.entries(paintedBoards.versions)) {
    const file = `sector-map/previews/p${id}.webp`;
    if (!clientRelativeFileSet.has(file)) fail(`missing painted sector preview: ${file}`);
    const hash = createHash('sha256').update(readFileSync(join(clientDist, file))).digest('hex');
    if (hash.slice(0, 8) !== version) fail(`painted sector preview has the wrong version: ${file}`);
}
if (!clientRelativeFileSet.has('sector-map/previews/terrain.webp')) fail('missing sector preview terrain fallback');
const leakedSourceFile = clientRelativeFiles.find((file) => {
    const dot = file.lastIndexOf('.');
    return dot >= 0 && forbiddenClientExtensions.has(file.slice(dot).toLowerCase());
});
if (leakedSourceFile) fail(`client dist contains an authoring source file: ${leakedSourceFile}`);

const clientArtifactBytes = clientFiles.reduce((total, file) => total + statSync(file).size, 0);
// chronicle/fx holds the duel board's painted effect plates (the direct-attack
// strike and impact, art-source/chronicle-direct-strike). They are Chronicle
// duel art, so they count against Chronicle's partition and its unchanged
// ceiling, not the general runtime-asset one.
const chronicleArtBytes = clientFiles
    .filter((file) => /^chronicle\/(?:cards|figures|fx)\//.test(relative(clientDist, file).replace(/\\/g, '/')))
    .reduce((total, file) => total + statSync(file).size, 0);
if (chronicleArtBytes > maxChronicleArtBytes) {
    fail(`Chronicle art is ${(chronicleArtBytes / 1024 / 1024).toFixed(1)} MiB; ceiling is ${(maxChronicleArtBytes / 1024 / 1024).toFixed(1)} MiB`);
}
const firstPactPlateBytes = clientFiles
    .filter((file) => /^first-pact-plates\/[a-z0-9-]+\.avif$/.test(relative(clientDist, file).replace(/\\/g, '/')))
    .reduce((total, file) => total + statSync(file).size, 0);
if (firstPactPlateBytes > maxFirstPactPlateBytes) {
    fail(`First Pact place paintings total ${firstPactPlateBytes} B; limit ${maxFirstPactPlateBytes} B`);
}
const villageFont = clientManifest['../prototypes/frostfang/cinzel-latin-700-normal.woff2']?.file;
const villageWalkArtBytes = clientRelativeFiles
    .filter(file => file === villageFont || /^village-walk\/(?:[a-f0-9]{20}\.(?:webp|json)|Cinzel-OFL\.txt)$/.test(file))
    .reduce((total, file) => total + statSync(join(clientDist, file)).size, 0);
if (villageWalkArtBytes > maxVillageWalkArtBytes) {
    fail(`Walkable village art totals ${villageWalkArtBytes} B, limit ${maxVillageWalkArtBytes} B`);
}
const villageWalkCode = villageWalkCodeBytes(clientDist, clientManifest);
console.log(`[verify:dist] Walkable villages: ${villageWalkArtBytes} B artwork, ${villageWalkCode} B code.`);
const otherClientBytes = clientArtifactBytes - deliveredMotionBytes - deliveredNpcBytes - chronicleArtBytes - companionArtBytes - captureArtBytes - sectorBuildingArtBytes - cavernArtBytes - relicArtBytes - sectorSpriteDelivery.bytes - shrineBackdropBytes - reviewedJourneyBytes - firstPactPlateBytes
    - villageWalkArtBytes - villageWalkCode;
if (otherClientBytes > maxOtherClientBytes) {
    fail(`general client assets total ${otherClientBytes} B (${(otherClientBytes / 1024 / 1024).toFixed(3)} MiB); ceiling is ${maxOtherClientBytes} B; over by ${otherClientBytes - maxOtherClientBytes} B`);
}
console.log(`[verify:dist] Chronicle art ${(chronicleArtBytes / 1024 / 1024).toFixed(1)} / ${(maxChronicleArtBytes / 1024 / 1024).toFixed(1)} MiB; other runtime assets ${otherClientBytes} / ${maxOtherClientBytes} B.`);
if (clientArtifactBytes > maxClientArtifactBytes) {
    fail(`client dist is ${(clientArtifactBytes / 1024 / 1024).toFixed(1)} MB; runtime artifact ceiling is ${maxClientArtifactBytes / 1024 / 1024} MB`);
}

console.log(`[verify:dist] OK — server ${(st.size / 1024).toFixed(1)} KB; client ${(clientArtifactBytes / 1024 / 1024).toFixed(1)} MB with no authoring sources and no -webkit-only (backdrop-)filter rules; Vercel config absent.`);
