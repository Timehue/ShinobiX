import { shareParents } from './scripts/shared-style-parents.mjs';
import { Features } from 'lightningcss';
import { ShaderChunk } from 'three';
import { minifyRuntimeSource } from './scripts/runtime-asset-minifier.mjs';
import retiredSectorArt from './scripts/retired-sector-art.json';
import { journeyRoadRuntimeData, sectorRuntimeData } from './scripts/sector-runtime-data.mjs';
import { sectorModelPins } from './scripts/sector-model-pins.ts';
import { journeyArtCatalog } from './scripts/journey-art-catalog.ts';
import { incrementalPreloads } from './scripts/journey-preload.ts';
import { jutsuFxFrames } from './scripts/jutsu-fx-frames.ts';
import { villageWalkArt } from './scripts/village-walk-art.mjs';
import { paintedDistrictData } from './scripts/painted-district-data.mjs';
import { worldArtWebp } from './scripts/world-art-webp.mjs';
import { packedWorldData } from './scripts/packed-world-data.mjs';
import { packStaticCatalog, packStaticCatalogLiteral } from './scripts/pack-static-catalog.mjs';
import { packedPoseDecoder } from './scripts/packed-pose-decoder.mjs';

/** Pure-literal tables shipped packed (values unchanged; see pack-static-catalog.mjs).
 *  Lazy chunks only: packed data gzips worse, so startup modules stay literal. */
const STATIC_LITERAL_TABLES: ReadonlyArray<readonly [string, readonly string[]]> = [
    ['/src/lib/cinder-bank-returns.ts', ['cinderBankReturns']],
    ['/src/data/event-items.ts', ['authoredEventItems']],
    ['/shared/quest-sites.ts', ['QUEST_SITES']],
    ['/src/lib/painted-place-roofs.ts', ['paintedPlaceRoofs']],
    ['/shared/sunscar/rally-rivals.ts', ['RALLY_RIVALS']],
    ['/src/data/combat-missions.ts', ['COMBAT_MISSIONS']],
    ['/src/constants/clan.ts', ['clanMissionDefinitions']],
    ['/src/lib/bloodline-templates.ts', ['ARCHETYPE_SPECS']],
    ['/src/data/vn-events.ts', ['elementalDungeonPages']],
    // The journal, mission lists and walkable map landmarks are opened on demand.
    ['/src/lib/hollow-rifts.ts', ['REPEAT_REPORTS', 'FIRST_CLEAR_REACTIONS']],
    ['/src/data/hollow-gate-flavor.ts', ['hollowGateFlavorPool', 'hollowGateIntroPages']],
    ['/src/lib/hollow-gate-presentation.ts', ['legacyDepths', 'prisonDepths', 'deepFloors']],
    ['/src/lib/rift-stories.ts', ['riftStories']],
    ['/shared/hollow-pursuit.ts', ['pursuitGuides']],
    ['/shared/catacombs-tactics.ts', ['catacombsTactics']],
    ['/shared/stronghold-siege.ts', ['ORDERS']],
    ['/shared/stone-vault.ts', ['plans']],
    ['/shared/storm-temple.ts', ['patterns']],
    ['/src/lib/vn-presentation.ts', ['ASHEN_CHAPTER', 'ASHEN_INTERLUDE']],
    ['/src/lib/coast-journal-art.ts', ['rewards']],
    ['/shared/coast-broker-catalog.ts', ['POOLS']],
    ['/shared/coast-cast-portraits.ts', ['COAST_CAST_NAMES']],
    ['/shared/road-duties.ts', ['roadDuties']],
    ['/src/components/WorldRoadsOverlay.tsx', ['POI_PLATES']],
    ['/src/components/SceneCritters.tsx', ['RECIPES']],
    ['/src/lib/journey-guide.ts', ['COMPANION_STEP_DEFINITIONS']],
    ['/src/lib/first-contract.ts', ['FIRST_CONTRACT_COPY']],
    ['/shared/keeper-path-contract.ts', ['KEEPER_BOONS']],
    ['/shared/career-milestones.ts', ['CAREER_MILESTONES']],
    ['/shared/sunscar/prestige.ts', ['SUNSCAR_PRESTIGE']],
    ['/src/data/clan-lore.ts', ['clanLore']],
    ['/src/lib/vn-secondary-artwork.ts', ['ECHOES_CUTOUTS']],
    ['/src/lib/chronicle-figure-facing.ts', ['FIGURE_FACING']],
    ['/src/lib/live-service-notice.ts', ['FEATURE_COPY']],
    ['/src/screens/start/GameplayGallery.tsx', ['SCENES']],
    ['/src/lib/nindo-backgrounds.ts', ['NINDO_BACKGROUNDS']],
    ['/src/lib/pet-warfront-garden.ts', ['GARDEN_MASKS']],
    ['/src/lib/combat-vfx.ts', ['COMBAT_VFX_REGISTRY']],
    ['/shared/chronicle-duel.ts', ['HIGH_RARITY_DEFAULT_EFFECTS', 'CHRONICLE_FIELD_DEFINITIONS', 'TRAP_ELEMENT_REQUIREMENT_BY_ID', 'CHRONICLE_FIXED_FALLBACK_DECK', 'STORY_BOSS_LORE']],
    ['/shared/compact-world.ts', ['WORLD_LEADS']],
    ['/shared/compact-hideouts.ts', ['COMPACT_HIDEOUTS']],
    ['/shared/pet-witness-card-sources.ts', ['CHRONICLE_PET_WITNESS_SOURCES']],
    ['/src/lib/cinder-earthworks.ts', ['cinderEarthworks', 'cinderGraves']],
    ['/src/data/missions.ts', ['builtinFetchMissions', 'builtinHuntMissions']],
    ['/src/lib/first-pact-world.ts', ['FIRST_PACT_ARCHITECTURE', 'FIRST_PACT_KENNEL_STRUCTURES', 'FIRST_PACT_NPCS']],
    ['/shared/era-chapters.ts', ['ERA_CHAPTERS']],
    ['/src/lib/legacy-emissaries.ts', ['EMISSARY_DEFS']],
    ['/src/lib/pet-signature-performance.ts', ['FAMILY_DIRECTION']],
    ['/src/lib/pet-projectile-vfx.ts', ['ELEMENT_BASE']],
    ['/src/lib/pet-combat-family.ts', ['FAMILY_PRESENTATION']],
    ['/shared/first-pact-drills.ts', ['FIRST_PACT_DRILLS']],
    ['/shared/first-pact-contract.ts', ['FIRST_PACT_DISTRICT_WRITS', 'FIRST_PACT_MAIN_ENCOUNTERS', 'EXHIBITION_ROUNDS', 'FIRST_PACT_TOURNAMENT', 'FIRST_PACT_VOWS']],
    ['/shared/first-pact-meadows.ts', ['meadowSpecies', 'scaleByName', 'meadows', 'habitats']],
    ['/src/screens/first-pact/journey-figures.ts', ['cast']],
    ['/src/screens/first-pact/journey-room-paint.ts', ['paintedRooms', 'frontierPlates', 'roadPlates']],
    ['/src/data/pet-field-notes.ts', ['PET_FIELD_NOTES']],
    ['/src/lib/pet-arena-style.ts', ['directions']],
    ['/src/data/story-epilogues.ts', ['storyEpiloguesByVillage']],
    ['/src/lib/first-pact-interiors.ts', ['FIRST_PACT_INTERIORS']],
    ['/src/lib/vn-retired-portraits.ts', ['groups']],
    ['/src/lib/vn-retired-backgrounds.ts', ['groups']],
    ['/src/components/underground/coast-cast.ts', ['units']],
    ['/src/lib/chronicle-portrait.ts', ['mythicPortraits']],
    ['/shared/wick-hollow.ts', ['WICK_HOLLOW_ROWS']],
    ['/src/data/pet-evolutions.ts', ['LINE_COPY']],
    ['/src/data/pet-config.ts', ['petPvpGear', 'petPveGear', 'petCollars', 'petConsumables']],
    ['/src/lib/pet-sfx.ts', ['PET_CUES']],
    ['/src/components/PetShowdownVfx.tsx', ['STATUS_AURA', 'SUPER_SET_PIECES']],
    ['/src/lib/showdown-post.ts', ['SHOWDOWN_POST_FRAGMENT']],
    ['/src/lib/showdown-technique-geometry.ts', ['VERTEX', 'FRAGMENT']],
    ['/src/lib/showdown-signature-trails.ts', ['INK_FRAGMENT']],
    ['/src/components/PetEvolutionCutscene.tsx', ['CUTSCENE_CSS']],
    ['/shared/fracture-chain.ts', ['FRACTURE_TEMPLATES']],

    ['/src/lib/combat-action-display.ts', ['COMBAT_REJECTION_COPY']],
    ['/src/lib/spire-catalog.ts', ['SPIRE_BOSS_META']],
    ['/src/lib/academy-narrative.ts', ['CEREMONIES', 'ACADEMY_VOWS']],
    ['/src/lib/legacy-rumors.ts', ['TAVERN_GOSSIP', 'FALLBACK']],
    ['/shared/shrines.ts', ['ORIGINAL_SHRINE_DEFS']],
    ['/src/lib/pet-moves.ts', ['KIND_SPECS', 'BATTLE_STATUS_DEFS']],
    ['/src/lib/pet-gauntlet.ts', ['GAUNTLET_RELICS', 'GAUNTLET_ITEMS']],
    ['/src/lib/pet-breeding-api.ts', ['BREEDING_ERROR_COPY']],
    ['/src/components/pet-showdown/team-panel.tsx', ['STATUS_TITLE']],
    ['/src/components/pet-showdown/presentation-tokens.ts', ['KIND_FAMILY']],
    ['/shared/first-pact-road-walks.ts', ['ROAD_WALKS']],
    ['/shared/first-pact-wildlife.ts', ['HABITATS']],
    ['/src/screens/first-pact/JourneyAtlas.tsx', ['tracks']],
    ['/src/screens/first-pact/JourneyMap.tsx', ['fieldNotes']],
    ['/src/generated/pet-skin-repair-revisions.ts', ['PET_SKIN_REPAIR_REVISIONS']],
    ['/shared/first-pact-journey-world.ts', ['towns']],
    ['/shared/first-pact-town-errands.ts', ['TOWN_WORKERS', 'TOWN_ERRANDS']],
    ['/shared/resource-nodes.ts', ['placements']],
    ['/shared/coast-resource-nodes.ts', ['placements']],
    ['/shared/sector-geo.ts', ['SECTOR_PLACES']],
    ['/shared/sector-links.ts', ['SECTOR_POINTS', 'SECTOR_ROAD_PAIRS']],
    ['/shared/sector-life-standing.ts', ['LIFE_STANDING_CODES']],
    ['/shared/gear-step-names.ts', ['GEAR_STEP_NAMES']],
    ['/shared/gear-step-art-ready.ts', ['GEAR_STEP_ART_READY']],
    ['/src/data/starter-pets.ts', ['STARTER_PETS']],
    ['/shared/resource-node-terrain.ts', ['RESOURCE_MEADOW_TILES', 'RESOURCE_ROCK_TILES']],
    ['/src/lib/gathering-vn.ts', ['FIND_SCENES']],
    ['/src/components/OutpostResourcePanel.tsx', ['PANEL']],
    ['/src/data/professions.ts', ['PROFESSION_INFO']],
    ['/src/lib/hunt-encounter.ts', ['SIGNS']],
    ['/src/lib/wanderers.ts', ['WANDERER_QUEST_CATALOG']],
    ['/src/data/sector-structure-placements.ts', ['STRONGHOLD_BY_ART', 'RIFT_BY_ART']],
    // 2026-11-30 headroom pass: the remaining pure-literal tables of any size in lazy chunks.
    ['/shared/world-boss-event.ts', ['WORLD_BOSS_DEFINITIONS']],
    ['/shared/underground-floor-features.ts', ['BASE_PLANS', 'STRONGHOLD_BAYS']],
    ['/src/lib/game-audio.ts', ['SFX_DEFINITIONS']],
    ['/src/lib/save-ownership.ts', ['CONFLICT_AREA_PATHS']],
    ['/src/lib/legacy.ts', ['TRIAL_STAT_LABELS']],
    ['/src/lib/chronicle-scribe.ts', ['SCRIBE_PAGES']],
    ['/src/lib/questbook.ts', ['QUEST_BOSSES', 'QUEST_BOOK']],
    ['/src/components/ChroniclePackGallery.tsx', ['BASIC_PACKS']],
    ['/src/components/ScreenHint.tsx', ['HINTS']],
    // 2026-12-24 mission variety trim: the Compact's lazy tables and the coast cast.
    ['/shared/compact-case.ts', ['COMPACT_LEADS']],
    // 2026-12-25 travelling merchant trim.
    ['/src/lib/post-actions.ts', ['duties']],
    ['/src/lib/chronicle-techniques.ts', ['families']],
    ['/src/lib/chronicle-choreography.ts', ['signatures']],
    ['/src/lib/chronicle-effects.ts', ['chronicleGestures']],
    ['/src/data/admin-icons.ts', ['adminIconOptions']],
    // 2026-12-26, after main's schematics and story rewrite came in: more lazy tables.
    ['/src/generated/story-content/manifest.ts', ['STORY_TRIGGER_GATES']],
];
import { progressionCatalogDelivery } from './scripts/progression-catalog-delivery.mjs';
import { rawPetPool } from './src/data/pet-pool.ts';
import { REPAIRED_RIG_REVISIONS } from './src/lib/pet-proper-animation-assets.ts';
import { compactJsonPostInit, JSON_POST_INIT_MODULE } from './scripts/json-post-init.mjs';
import { jsx as singleChild, jsxs as multipleChildren } from 'react/jsx-runtime';
import { compactJsxProps, intrinsicBindings } from './scripts/compact-jsx-props.mjs';
import { CHRONICLE_LEGACY_SOURCES } from '../shared/legacy-card-sources.ts';
import { artVersions } from '../shared/sector-floor-layouts.ts';
import { SUPPORT_CARDS } from '../shared/chronicle-duel.ts';
import { hollowRifts } from './src/data/hollow-rifts.ts';
import { CARAVAN_EVENTS } from '../shared/sunscar/caravan-events.ts';
import { ECHOES_OPPONENTS } from './src/data/echoes-of-war.ts';
import {
    MAJOR_STORY_DIRECTIONS, SIDE_STORY_ENVIRONMENTS, STORYWIDE_ACTORS, STORYWIDE_ACTOR_VARIANTS,
    STORYWIDE_CHARACTER_GENDERS, STORYWIDE_CLIMAX_ENVIRONMENTS, STORYWIDE_ENVIRONMENTS, STORYWIDE_ENVIRONMENT_VARIANTS,
} from './src/lib/vn-storywide-direction.ts';
import { fileURLToPath, URL } from 'node:url';
import { companionAssets, paintDelivery } from './scripts/painted-companions/http.mjs';
import { petModelDelivery } from '../api/_pet-model-delivery.ts';

import { defineConfig, loadEnv } from 'vite';
import plugin from '@vitejs/plugin-react';
import { ViteImageOptimizer } from 'vite-plugin-image-optimizer';
import fs from 'fs';
import path from 'path';
import child_process from 'child_process';
import { randomBytes, scryptSync, timingSafeEqual } from 'crypto';
import { env } from 'process';
import type { IncomingMessage, ServerResponse } from 'http';
import { playerPasswordPolicyError } from './src/lib/player-auth-policy.ts';
import { normalizeRecoveryCode, formatRecoveryCode } from './src/lib/recovery-code.ts';
import { arrivalStandTile, sectorExitById } from '../shared/sector-links.ts';
import { SHRINE_DEFS } from '../shared/shrines.ts';
import { COMPACT_ENABLED } from '../shared/compact-entry.ts';
import { compactScriptJson } from './scripts/compact-script-json.ts';
import { MAX_WILD_SECTOR } from '../shared/sector-geo.ts';
import { sectorContractFor, utcDayOf } from '../shared/sector-contracts.ts';
import { freshSectorChat, isSectorChatSector, sectorChatSince, SECTOR_CHAT_KEEP, SECTOR_CHAT_MAX_CHARS, type SectorChatMessage } from '../shared/sector-chat.ts';
import { issueSignedDevSessionToken, verifySignedDevSessionToken } from './dev-session-auth.ts';

// ── Cert setup (dev only — skipped on CI / production builds) ────────
const isBuildMode = process.argv.includes('build');

let httpsConfig: { key: Buffer; cert: Buffer } | undefined;

if (!isBuildMode && !env.VITE_SKIP_HTTPS) {
    try {
        const baseFolder =
            env.APPDATA !== undefined && env.APPDATA !== ''
                ? `${env.APPDATA}/ASP.NET/https`
                : `${env.HOME}/.aspnet/https`;

        const certificateName = "shinobij.client";
        const certFilePath = path.join(baseFolder, `${certificateName}.pem`);
        const keyFilePath = path.join(baseFolder, `${certificateName}.key`);

        if (!fs.existsSync(baseFolder)) {
            fs.mkdirSync(baseFolder, { recursive: true });
        }

        if (!fs.existsSync(certFilePath) || !fs.existsSync(keyFilePath)) {
            const result = child_process.spawnSync('dotnet', [
                'dev-certs', 'https',
                '--export-path', certFilePath,
                '--format', 'Pem',
                '--no-password',
            ], { stdio: 'inherit' });
            if (result.status !== 0) {
                console.warn('[vite] Could not create dev cert — running without HTTPS.');
            }
        }

        if (fs.existsSync(certFilePath) && fs.existsSync(keyFilePath)) {
            httpsConfig = {
                key: fs.readFileSync(keyFilePath),
                cert: fs.readFileSync(certFilePath),
            };
        }
    } catch {
        console.warn('[vite] Dev cert setup skipped — running without HTTPS.');
    }
}

function readBody(req: IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => resolve(Buffer.concat(chunks).toString()));
        req.on('error', reject);
    });
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
    const json = JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(json) });
    res.end(json);
}

type CharacterSummary = {
    level?: number;
    village?: string;
    specialty?: string;
};

type OpenAiImageResponse = {
    error?: { message?: string };
    data?: Array<{ b64_json?: string }>;
};

const PRESENCE_TTL_MS = 60_000;
const MAX_PROMPT_LENGTH = 1_500;
const MAX_LABEL_LENGTH = 120;
const MAX_DEV_IMAGE_CHARS = 3_000_000;
const MAX_DEV_AVATAR_BYTES = 2 * 1024 * 1024;
const CLIENT_ROOT = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC_ROOT = path.join(CLIENT_ROOT, 'public');
// The story portraits and battle cutouts can be edited independently. Share the
// public URL only while the imported image is exactly the same file.
const battlePortraits = new Map([
    ['clan-boss-golem-idle.webp', 'portraits/story-anchor-warden.webp'],
    ['hunt-ai-moon-serpent-idle.webp', 'portraits/story-sand-wyrm.webp'],
]);
function identicalPublicPortrait(names: string[], source: string | Uint8Array): string | undefined {
    for (const name of names) {
        const portrait = battlePortraits.get(name);
        if (portrait && fs.readFileSync(path.join(PUBLIC_ROOT, portrait)).equals(Buffer.from(source))) return portrait;
    }
}
const PUBLIC_AUTHORING_PREFIXES = [
    'pet-models/qa',
    'pet-models/sources',
    'pet-models/proofs',
    'pet-models/roster-concepts',
    'pet-models/roster-references',
] as const;
const PUBLIC_LOCAL_ONLY_ASSETS = new Set([
    // Original painting inputs remain available to the offline art tools.
    ...retiredSectorArt,
    // Generation prompts and production notes; the game loads only the artwork.
    'ui/village-war/manifest.json',
    // Elemental VFX loads the WebP export; retain its PNG master only for authoring.
    'assets/warfront/elemental-impact-atlas-source.png',
    // Approval and LOD generation records are read from public/ by the asset
    // pipeline and tests. Runtime model URLs come from the generated TS maps.
    'pet-models/roster-manifest.json',
    'pet-models/roster-reference-report.json',
    'pet-models/warfront-lod/manifest.json',
    'pet-models/warfront-impostors/manifest.json',
    // Trailer sources and service-worker test fixtures stay local-only.
    'landing-hero-keyart.webp',
    'landing-hero.webp',
    'shinobi-journey-title-art.webp',
    'shinobi-journey-logo-wide.webp',
    'assets/warfront/kage-fire-impact-burst-v1.png',
    'assets/warfront/kage-tactics-temple-court-v2-landscape.webp',
    'assets/warfront/kage-tactics-temple-court-v2-portrait.webp',
    // Kept as the authoring input for showdown-v2, which is the live resolver's
    // Raijin model. The top-level copy is never requested by the game.
    'pet-models/starter-lightning-l.glb',
    // These originals remain in the authoring tree, but production identities
    // resolve to their individually animated showdown-v2 variants.
    'pet-models/starter-fire-l.glb',
    'pet-models/roster/rare-1.glb',
    'pet-models/roster/standard-7.glb',
    'pet-models/mythic-10.glb',
    'pet-models/mythic-11.glb',
    'pet-models/mythic-12.glb',
    'pet-models/mythic-13.glb',
    'pet-models/mythic-14.glb',
]);

/**
 * Vite's default public copy is all-or-nothing. The pet pipeline intentionally
 * keeps QA turnarounds, Blender sources, proofs, and concept sheets beside the
 * reviewed runtime roster; copying that tree made a production artifact exceed
 * 6 GB. Disable the blanket copy and merge only runtime files into the output.
 * Authoring assets stay untouched in public/ for the local pipeline.
 */
function runtimePublicAssetsPlugin() {
    const companions: { path: string; destination: string }[] = [];
    const isRuntimePath = (sourcePath: string) => {
        const relative = path.relative(PUBLIC_ROOT, sourcePath).replace(/\\/g, '/');
        return !PUBLIC_LOCAL_ONLY_ASSETS.has(relative)
            // The projected rooms build closed bays from the board. Retain
            // the old painted closures for authoring and verify their receipts.
            && !/^underground\/catacombs-(?:gallery|charnel|deep)-(?:hall|room-[ab]|small)-v1-sealed\.webp$/.test(relative)
            && !/^underground\/(?:crypt|relic)-[a-z-]+-v1-sealed\.webp$/.test(relative)
            // Painted-sector edit receipts are authoring/test inputs, not runtime data.
            && !/^sector-life\/[^/]+\.json$/.test(relative)
            && !PUBLIC_AUTHORING_PREFIXES.some((prefix) => relative === prefix || relative.startsWith(`${prefix}/`));
    };
    const mergeRuntimePath = (sourcePath: string, destinationPath: string) => {
        if (!isRuntimePath(sourcePath)) return;
        // Read transformed runtime files directly: a prior path-based stat
        // would leave a check/use gap before reading their source bytes.
        // Minify only the two standalone, first-party browser runtime scripts.
        if (sourcePath === path.join(PUBLIC_ROOT, 'boot-watchdog.js') || sourcePath === path.join(PUBLIC_ROOT, 'sw.js')) {
            fs.writeFileSync(destinationPath, minifyRuntimeSource(fs.readFileSync(sourcePath, 'utf8')));
            return;
        }
        if (sourcePath.startsWith(path.join(PUBLIC_ROOT, 'pet-models') + path.sep) && sourcePath.endsWith('.glb')) {
            companions.push({ path: path.relative(PUBLIC_ROOT, sourcePath).replaceAll('\\', '/'), destination: destinationPath });
            return;
        }
        const stat = fs.statSync(sourcePath);
        if (stat.isDirectory()) {
            fs.mkdirSync(destinationPath, { recursive: true });
            for (const entry of fs.readdirSync(sourcePath)) {
                mergeRuntimePath(path.join(sourcePath, entry), path.join(destinationPath, entry));
            }
            return;
        }
        fs.copyFileSync(sourcePath, destinationPath);
    };
    return {
        name: 'runtime-public-assets',
        apply: 'build' as const,
        enforce: 'pre' as const,
        writeBundle(options: { dir?: string }) {
            const outputRoot = path.resolve(CLIENT_ROOT, options.dir ?? 'dist');
            for (const entry of fs.readdirSync(PUBLIC_ROOT, { withFileTypes: true })) {
                const sourcePath = path.join(PUBLIC_ROOT, entry.name);
                const destinationPath = path.join(outputRoot, entry.name);
                if (!isRuntimePath(sourcePath)) continue;
                mergeRuntimePath(sourcePath, destinationPath);
            }
            if (companions.length) {
                const batch = companions.splice(0);
                return paintDelivery(CLIENT_ROOT).then(({ writeCompanions }) => writeCompanions(batch));
            }
        },
    };
}

function recordId(value: unknown) {
    return value && typeof value === 'object' && 'id' in value
        ? String((value as { id?: unknown }).id)
        : undefined;
}

function characterSummary(character: unknown): CharacterSummary {
    return character && typeof character === 'object' ? character as CharacterSummary : {};
}

function errorMessage(err: unknown, fallback = 'Request failed.') {
    return err instanceof Error ? err.message : fallback;
}

function safeName(name: string) {
    return name.toLowerCase().replace(/[^a-z0-9\-_]/g, '');
}

const RESERVED_DEV_AUTH_NAMES = new Set(['admin', 'admin1', 'admin2', 'system', 'server', 'player', 'kage', 'narrator']);
const RESERVED_DEV_AUTH_PREFIXES = ['clan-', 'admin-', 'system-', 'server-'];

type DevAuthRecord = {
    salt: string;
    hash: string;
    /**
     * Dev mirror of the production `auth-recovery:<slug>` row. Hashed here too,
     * even though this store never leaves the machine — a mock that keeps the
     * secret in the clear teaches the wrong shape to whoever reads it next.
     */
    recovery?: { salt: string; hash: string };
};

/** Crockford base32, matching api/_recovery-code.ts. */
const DEV_RECOVERY_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function generateDevRecoveryCode(): string {
    const bytes = randomBytes(20);
    let raw = '';
    for (let i = 0; i < 20; i += 1) raw += DEV_RECOVERY_ALPHABET[bytes[i] & 31];
    return formatRecoveryCode(raw);
}

function devRecoveryMatches(record: DevAuthRecord | undefined, supplied: unknown): boolean {
    const normalized = normalizeRecoveryCode(supplied);
    if (!normalized || !record?.recovery?.salt || !record.recovery.hash) return false;
    return devStringMatches(record.recovery.hash, hashDevPassword(normalized, record.recovery.salt));
}

function attachDevRecoveryCode(record: DevAuthRecord): string {
    const code = generateDevRecoveryCode();
    const salt = randomBytes(16).toString('hex');
    record.recovery = { salt, hash: hashDevPassword(normalizeRecoveryCode(code), salt) };
    return code;
}

type DevAuthStore = Record<string, DevAuthRecord>;

function isReservedDevAuthName(playerId: string) {
    return RESERVED_DEV_AUTH_NAMES.has(playerId)
        || RESERVED_DEV_AUTH_PREFIXES.some(prefix => playerId.startsWith(prefix));
}

function hashDevPassword(password: string, salt: string) {
    return scryptSync(password, salt, 32).toString('hex');
}

function createDevAuthRecord(password: string): DevAuthRecord {
    const salt = randomBytes(16).toString('hex');
    return { salt, hash: hashDevPassword(password, salt) };
}

// The production API returns a signed, revocable session token after register
// and verify. Local Vite middleware has no production SESSION_SECRET or shared
// epoch store, but the client still correctly refuses password-only sessions.
// Mint an opaque dev-only token so authenticated browser journeys exercise the
// same token-first client path. This value is accepted nowhere outside Vite.
function issueDevSessionToken(playerId: string) {
    return issueSignedDevSessionToken(playerId);
}

function devTokenPlayer(req: IncomingMessage): string | null {
    const token = req.headers['x-player-token'];
    const claimedName = req.headers['x-player-name'];
    if (typeof token !== 'string' || typeof claimedName !== 'string') return null;
    return verifySignedDevSessionToken(token, claimedName);
}

function validDevImage(image: string) {
    if (image.length > MAX_DEV_IMAGE_CHARS) return false;
    if (/^https?:\/\//i.test(image)) {
        try {
            const host = new URL(image).hostname.toLowerCase();
            return host.includes('.') && host !== 'localhost' && !/^127\./.test(host);
        } catch {
            return false;
        }
    }
    return /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(image);
}

function decodedDevImageBytes(image: string) {
    const b64 = image.slice(image.indexOf(',') + 1);
    const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
    return Math.floor((b64.length * 3) / 4) - padding;
}

type DevImageStore = Record<string, string>;
let devImageWriteChain = Promise.resolve();

function loadDevImages(imagePath: string): DevImageStore {
    if (!fs.existsSync(imagePath)) return {};
    try {
        const parsed = JSON.parse(fs.readFileSync(imagePath, 'utf8')) as unknown;
        return parsed && typeof parsed === 'object' ? parsed as DevImageStore : {};
    } catch {
        return {};
    }
}

function saveDevImages(imagePath: string, images: DevImageStore) {
    const tmpPath = `${imagePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(images), 'utf8');
    fs.renameSync(tmpPath, imagePath);
}

async function updateDevImages(imagePath: string, update: (images: DevImageStore) => void) {
    const write = devImageWriteChain.then(() => {
        const images = loadDevImages(imagePath);
        update(images);
        saveDevImages(imagePath, images);
    });
    devImageWriteChain = write.catch(() => undefined);
    await write;
}

function devPasswordMatches(record: DevAuthRecord, password: string) {
    const expected = Buffer.from(record.hash, 'hex');
    const actual = Buffer.from(hashDevPassword(password, record.salt), 'hex');
    return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function devStringMatches(expectedValue: string, actualValue: string) {
    const expected = Buffer.from(expectedValue);
    const actual = Buffer.from(actualValue);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function loadDevAuthStore(authPath: string): DevAuthStore {
    if (!fs.existsSync(authPath)) return {};

    try {
        const parsed = JSON.parse(fs.readFileSync(authPath, 'utf8')) as unknown;
        if (!parsed || typeof parsed !== 'object') return {};

        const store: DevAuthStore = {};
        for (const [playerId, value] of Object.entries(parsed as Record<string, unknown>)) {
            if (!value || typeof value !== 'object') continue;
            const record = value as Partial<DevAuthRecord>;
            if (typeof record.salt === 'string' && typeof record.hash === 'string') {
                store[playerId] = { salt: record.salt, hash: record.hash };
            }
        }
        return store;
    } catch {
        return {};
    }
}

function saveDevAuthStore(authPath: string, store: DevAuthStore) {
    const tmpPath = `${authPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
    fs.renameSync(tmpPath, authPath);
}

function sectorFrom(value: unknown, fallback: number): number {
    const sector = Math.floor(Number(value));
    return Number.isFinite(sector) && sector >= 0 ? sector : fallback;
}

type JsonBodyResult =
    | { ok: true; body: unknown }
    | { ok: false; error: string };

function parseJsonBody(rawBody: string): JsonBodyResult {
    const trimmed = rawBody.trim();
    if (!trimmed) return { ok: true, body: {} };

    try {
        return { ok: true, body: JSON.parse(trimmed) as unknown };
    } catch {
        return { ok: false, error: 'Malformed JSON body.' };
    }
}

function isImageField(key: string, value: unknown) {
    return (key === 'image' || key === 'avatarImage') && typeof value === 'string';
}

function mergePreservingImages(incoming: unknown, existing: unknown): unknown {
    if (Array.isArray(incoming)) {
        return incoming.map((item, index) => {
            const existingArray = Array.isArray(existing) ? existing : [];
            const itemId = recordId(item);
            const existingById = itemId
                ? existingArray.find(candidate => recordId(candidate) === itemId)
                : undefined;
            return mergePreservingImages(item, existingById ?? existingArray[index]);
        });
    }

    if (!incoming || typeof incoming !== 'object') return incoming;

    const incomingRecord = incoming as Record<string, unknown>;
    const existingRecord = existing && typeof existing === 'object' ? existing as Record<string, unknown> : {};
    const merged: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(incomingRecord)) {
        if (isImageField(key, value) && value === '' && typeof existingRecord[key] === 'string' && String(existingRecord[key]).startsWith('data:image')) {
            merged[key] = existingRecord[key];
            continue;
        }

        merged[key] = value && typeof value === 'object'
            ? mergePreservingImages(value, existingRecord[key])
            : value;
    }

    return merged;
}

// ── In-process multiplayer presence (dev server only) ──────────────────────
type PlayerPresence = {
    name: string;
    sector: number;
    tile: number;
    character: unknown;
    lastSeen: number;
    travelingUntil: number;
    destinationSector?: number;
    pendingAttacker: unknown | null;
};
const playerPresence = new Map<string, PlayerPresence>();
setInterval(() => {
    const cutoff = Date.now() - PRESENCE_TTL_MS;
    for (const [key, p] of playerPresence) {
        if (p.lastSeen < cutoff) playerPresence.delete(key);
    }
}, 10_000).unref();

// ── Village Guard store ────────────────────────────────────────────────────
type GuardEntry = { name: string; village: string; level: number; lastSeen: number };
const villageGuards = new Map<string, GuardEntry>();
setInterval(() => {
    const cutoff = Date.now() - 5 * 60_000;
    for (const [key, g] of villageGuards) {
        if (g.lastSeen < cutoff) villageGuards.delete(key);
    }
}, 30_000).unref();

// These modules load together on the same screens. Keep each group lazy and
// leave its imports in their existing chunks. Following dependencies here
// would pull React, the world tables and signed-in controls into new entry files.
const menuChunks = Object.entries({
    'crisis-updates': [
        '/src/lib/live-crisis-feed.ts',
        '/src/lib/world-crisis-herald.ts',
        '/src/lib/world-crisis.ts',
        '/src/lib/world-crisis-80.ts',
    ],
    'activity-milestones': [
        '/shared/gathering-supplies.ts',
        '/shared/coast-quest-badges.json',
        '/shared/career-milestones.ts',
    ],
    'kitchen': [
        '/shared/resource-material-cost.ts',
        '/shared/fish-recipes.ts',
        '/shared/cooking-recipes.ts',
        '/src/lib/cafeteria.ts',
    ],
    'player-messages': ['/shared/chat-push.ts', '/shared/player-name.ts', '/src/lib/match-alert-sfx.ts'],
    'activity-handoffs': [
        '/src/lib/academy-handoff.ts',
        '/src/lib/pet-expedition-navigation.ts',
        '/src/lib/catacombs-run-health.ts',
    ],
    'portrait': ['/src/components/AvatarBannerFrame.tsx', '/src/components/SmallPortrait.tsx'],
    'pvp-session': ['/src/lib/pvp-pending-fetch.ts', '/src/lib/pvp-session-runtime.ts'],
    'dialog': ['/src/components/ui/Modal.tsx', '/src/components/ui/CloseButton.tsx'],
    'game-icons': [
        '/src/components/icons/LightweightGameIcons.tsx',
        '/src/components/icons/GameIcon.tsx',
    ],
    'inbox': [
        '/src/lib/mail-unread.ts',
        '/src/lib/notifications.ts',
        '/src/lib/use-notifications.ts',
    ],
});

function withMenuChunks(runtimeChunk: (id: string) => string | undefined) {
    return {
        groups: [
            { name: runtimeChunk, debugName: 'Shared runtime' },
            {
                debugName: 'Menu screens',
                includeDependenciesRecursively: false,
                name(id: string) {
                    const normalizedId = id.replace(/\\/g, '/');
                    return menuChunks.find(([, paths]) => paths.some(file => normalizedId.endsWith(file)))?.[0] ?? null;
                },
            },
        ],
    };
}

// https://vitejs.dev/config/
export default defineConfig({
    // The Compact's one switch is COMPACT_ENABLED in shared/compact-entry.ts.
    // An imported constant does not let Rollup drop the lazy Compact chunks,
    // so the build folds it in as a literal. This is not an environment
    // variable: setting VITE_COMPACT_ENABLED anywhere has no effect.
    define: { 'import.meta.env.VITE_COMPACT_ENABLED': JSON.stringify(COMPACT_ENABLED ? '1' : '0') },
    // The supported browsers understand explicit & nesting. Keep adjacent
    // rules under their common parent instead of repeating it in every rule.
    css: isBuildMode ? {
        postcss: { plugins: [{ postcssPlugin: "share-style-parents", OnceExit(root) { shareParents(root); } }] },
        lightningcss: { exclude: Features.Nesting },
    } : undefined,
    plugins: [
        compactScriptJson(),
        incrementalPreloads(),
        paintedDistrictData(),
        villageWalkArt(CLIENT_ROOT),
        worldArtWebp(CLIENT_ROOT),
        // Compact alternatives for the combat tray on browsers without AVIF.
        worldArtWebp(CLIENT_ROOT, 'jutsu/ink', 128),
        worldArtWebp(CLIENT_ROOT, 'jutsu/global', 128),
        sectorModelPins(CLIENT_ROOT),
        jutsuFxFrames(CLIENT_ROOT),
        journeyArtCatalog(CLIENT_ROOT),
        {
            name: 'sector-runtime-data',
            enforce: 'pre',
            async resolveId(source, importer) {
                if ((source === './world-repaint-art.json' || source === './world-repaint-borders.json')
                    && importer?.replaceAll('\\', '/').endsWith('/src/lib/painted-districts.ts')) {
                    const resolved = await this.resolve(source, importer, { skipSelf: true });
                    if (resolved) return '\0packed-world:' + resolved.id + '.mjs';
                }
                // Keep the individual art revision keys and gesture coordinates lossless.
                if (/\/(?:combat-motion|painted-npcs|post-joints)\.json$/.test(source)) {
                    const resolved = await this.resolve(source, importer, { skipSelf: true });
                    if (resolved && path.dirname(path.resolve(resolved.id)) === path.resolve(CLIENT_ROOT, 'src/data')) {
                        return '\0packed-world:' + resolved.id + '.mjs';
                    }
                }
                if (source === './journey-plate-index.json' && importer?.replaceAll('\\', '/').endsWith('/first-pact/journey-plates.ts')) {
                    const resolved = await this.resolve(source, importer, { skipSelf: true });
                    if (resolved) return '\0packed-world:' + resolved.id + '.mjs';
                }
                if (!/\/(?:cinderhold-world-models|sector-floor-layout-data|continuous-world-layout|first-pact-roads|first-pact-site-tiles|first-pact-scenery|first-pact-scenes|first-pact-sittings|first-pact-frontier\/[a-z]+)\.json$/.test(source)) return;
                const resolved = await this.resolve(source, importer, { skipSelf: true });
                const folder = resolved && path.dirname(path.resolve(resolved.id));
                if (resolved && ['../shared', '../shared/first-pact-frontier'].some(at => folder === path.resolve(CLIENT_ROOT, at))) {
                    return '\0packed-world:' + resolved.id + '.mjs';
                }
            },
            load(id) {
                if (!id.startsWith('\0packed-world:')) return;
                const file = id.slice('\0packed-world:'.length, -'.mjs'.length);
                this.addWatchFile(file);
                let source = fs.readFileSync(file, 'utf8');
                if (file.endsWith('sector-floor-layout-data.json')) source = sectorRuntimeData(source);
                if (file.endsWith('first-pact-roads.json')) source = journeyRoadRuntimeData(source);
                return packedWorldData(source);
            },
            transform(source, id) {
                const file = id.split('?')[0].replace(/\\/g, '/');
                // Keep the battle renderer's shader library lazy. Rehydrate the
                // installed version's exact GLSL once, before Three builds ShaderLib.
                if (file.endsWith('/node_modules/three/build/three.module.js')) {
                    return { code: packStaticCatalog(source, 'ShaderChunk', ShaderChunk), map: null };
                }
                if (file.endsWith('/shared/legacy-card-sources.ts')) return { code: packStaticCatalog(source, 'CHRONICLE_LEGACY_SOURCES', CHRONICLE_LEGACY_SOURCES), map: null };
                if (file.endsWith('/shared/sector-floor-layouts.ts')) {
                    // Independent exports let the browser keep short image URL versions while
                    // validation tools can still import the complete painting fingerprints.
                    const registry = path.resolve(CLIENT_ROOT, '../shared/sector-floor-layout-data.json');
                    this.addWatchFile(registry);
                    const data = JSON.parse(sectorRuntimeData(fs.readFileSync(registry, 'utf8')));
                    const tables = { SECTOR_FLOOR_LAYOUTS: data.layouts, FLOOR_ART_SHA256: data.floors,
                        LANDMARK_ART_SHA256: data.landmarks, FLOOR_ART_VERSIONS: artVersions(data.floors),
                        LANDMARK_ART_VERSIONS: artVersions(data.landmarks) };
                    return { code: Object.entries(tables).reduce((code, [name, value]) =>
                        packStaticCatalog(code, name, value), source), map: null };
                }
                // Pack after the encounter helper has supplied its default values.
                if (file.endsWith('/shared/sunscar/caravan-events.ts')) return { code: packStaticCatalog(source, 'CARAVAN_EVENTS', CARAVAN_EVENTS), map: null };
                if (file.endsWith('/src/data/hollow-rifts.ts')) return { code: packStaticCatalog(source, 'hollowRifts', hollowRifts), map: null };
                if (file.endsWith('/src/data/echoes-of-war.ts')) return { code: packStaticCatalog(source, 'ECHOES_OPPONENTS', ECHOES_OPPONENTS), map: null };
                if (file.endsWith('/src/lib/vn-storywide-direction.ts')) {
                    // Portrait variants and scene directions reference other tables. Pack their
                    // resolved values while keeping the original pose selectors in the client.
                    const tables = {
                        MAJOR_STORY_DIRECTIONS, SIDE_STORY_ENVIRONMENTS, STORYWIDE_ACTORS, STORYWIDE_ACTOR_VARIANTS,
                        STORYWIDE_CHARACTER_GENDERS, STORYWIDE_CLIMAX_ENVIRONMENTS, STORYWIDE_ENVIRONMENTS, STORYWIDE_ENVIRONMENT_VARIANTS,
                    };
                    return { code: Object.entries(tables).reduce((code, [name, value]) =>
                        packStaticCatalog(code, name, value), source), map: null };
                }
                // Literal geography tables grew with Cinderhold (2026-11-08); ship them packed.
                const literalTables = STATIC_LITERAL_TABLES.find(([suffix]) => file.endsWith(suffix));
                if (literalTables) return { code: literalTables[1].reduce((code, name) => packStaticCatalogLiteral(code, name), source), map: null };
            },
        },
        progressionCatalogDelivery(SUPPORT_CARDS, rawPetPool, REPAIRED_RIG_REVISIONS),
        {
            // One shared helper call in place of several hundred identical JSON POST
            // option literals (scripts/json-post-init.mjs). Build only; sources unchanged.
            name: 'json-post-init',
            apply: 'build',
            enforce: 'pre',
            transform(source, id) {
                const file = id.split('?')[0].replace(/\\/g, '/');
                if (!/\/(?:src|shared)\/.*\.tsx?$/.test(file) || file.includes('/node_modules/') || file.endsWith(JSON_POST_INIT_MODULE)) return;
                const compacted = compactJsonPostInit(source, file);
                if (compacted) return { code: compacted.code, map: null };
            },
        },
        {
            // Let the production bundler use short local bindings for JSX calls
            // across the map, boss rooms and other TSX screens. Keep the actual
            // React runtime and development transform unchanged.
            name: 'jsx-runtime-bindings',
            transform(source, id) {
                if (id.replaceAll('\\', '/').endsWith('/src/lib/jsx-runtime.ts')) {
                    return { code: source + '\n' + intrinsicBindings(), map: null };
                }
            },
            apply: 'build',
            enforce: 'pre',
            resolveId(source, importer) {
                // Only application TS imports use the bridge. Its own .mjs
                // import and the React renderer still resolve the real package.
                if (source === 'react' && importer && /\.tsx?$/.test(importer)
                    && importer.replaceAll('\\', '/').startsWith(CLIENT_ROOT.replaceAll('\\', '/') + 'src/')) {
                    return path.resolve(CLIENT_ROOT, 'src/lib/react-bindings.mjs');
                }
                if (source === 'react/jsx-runtime' && importer?.endsWith('.tsx') && !importer.includes('node_modules/')) {
                    return path.resolve(CLIENT_ROOT, 'src/lib/jsx-runtime.ts');
                }
            },
        },
        {
            name: 'compact-jsx-props',
            apply: 'build',
            enforce: 'post',
            transform(source, id) {
                if (!id.endsWith('.tsx') || id.includes('node_modules/')) return;
                // React production uses one factory for both forms. When they
                // differ, keep the original calls and only compact props.
                const code = compactJsxProps(source, id, singleChild === multipleChildren);
                if (code) return { code, map: null };
            },
        },
        plugin(),
        {
            name: 'painted-companions',
            apply: 'serve',
            configurePreviewServer(server) {
                const { root, build } = server.config;
                server.middlewares.use(petModelDelivery(path.resolve(root, build.outDir)));
            },
            configureServer(server) {
                server.middlewares.use(companionAssets(CLIENT_ROOT));
            },
        },
        runtimePublicAssetsPlugin(),
        ViteImageOptimizer({
            // Skip SVGs (already tiny, svgo isn't installed) and WebP. The
            // background art is pre-converted to WebP q80 via scripts/to-webp.mjs;
            // re-encoding it here (the webp setting below is q70) would be a
            // needless second lossy pass. New WebP added by that script is final.
            // Pet QA turnarounds and generation proofs are already final review
            // artifacts. Processing thousands of them concurrently can exhaust
            // Windows' file-handle limit; none are shipped by the live build.
            // The sector AVIFs are final delivery encodes. A second, lossless
            // AVIF pass at bundle close kept all 639 originals and timed out CI.
            // The First Pact paintings are final too: the same pass kept them all and added 11 minutes.
            exclude: /(?:[\\/]pet-models[\\/](?:qa|roster-concepts|proofs|sources|roster-references)[\\/])|(?:[\\/](?:sector-map|first-pact-plates)[\\/].*\.avif$)|(?:\.(?:svg|webp)$)/i,
            // Compress PNGs — background images drop from ~2.5–3.5 MB to
            // ~250–600 KB. Quality dropped from 78 → 70: at 70 the visual
            // difference on decorative game art is imperceptible, but
            // payload shrinks ~15-20% more across the heavy sector PNGs.
            // If a future asset needs higher fidelity (UI sprites that look
            // muddy at 70), bump quality back up locally for that file.
            png: {
                quality: 70,
                compressionLevel: 9,
                adaptiveFiltering: true,
                effort: 10,          // pngquant searches harder for an optimal palette
            },
            // Same quality drop for JPGs (frostfang / moonshadow / stormveil
            // scene images). 70 is the standard "web high" preset.
            jpg: { quality: 70, mozjpeg: true },
            jpeg: { quality: 70, mozjpeg: true },
            // Sharp's webp encoder; sidecar emission isn't enabled here
            // (would require a separate plugin). Settings stay so any
            // .webp source assets we add later compress consistently.
            webp: { quality: 70, lossless: false, effort: 6 },
        }),
        {
            name: 'api-multiplayer',
            configureServer(server) {
                server.middlewares.use('/api/player/heartbeat', async (req: IncomingMessage, res: ServerResponse, next) => {
                    if (req.method !== 'POST') { next(); return; }
                    try {
                        const parsed = parseJsonBody(await readBody(req));
                        if ('error' in parsed) { sendJson(res, 400, { error: parsed.error }); return; }
                        const { name, sector, tile, character, travelingUntil } = parsed.body as { name?: string; sector?: number; tile?: number; character?: unknown; travelingUntil?: number };
                        if (!name) { sendJson(res, 400, { error: 'Missing name.' }); return; }
                        const playerId = safeName(name);
                        if (!playerId) { sendJson(res, 400, { error: 'Invalid name.' }); return; }
                        const existing = playerPresence.get(playerId) ?? { name: name.trim(), sector: sectorFrom(sector, 40), tile: sectorFrom(tile, 78), character, lastSeen: 0, travelingUntil: 0, pendingAttacker: null };
                        const pendingAttacker = existing.pendingAttacker;
                        const now = Date.now();
                        const travelFinished = existing.destinationSector !== undefined && existing.travelingUntil <= now;
                        const nextSector = existing.travelingUntil > now
                            ? existing.sector
                            : travelFinished ? existing.destinationSector! : sectorFrom(sector, existing.sector);
                        playerPresence.set(playerId, {
                            name: name.trim(),
                            sector: nextSector,
                            tile: sectorFrom(tile, existing.tile),
                            character: character ?? existing.character,
                            lastSeen: now,
                            travelingUntil: existing.travelingUntil > now ? existing.travelingUntil : Math.max(0, Number(travelingUntil) || 0),
                            pendingAttacker: null,
                        });
                        const sectorMates = [...playerPresence.values()]
                            .filter(p => safeName(p.name) !== playerId && p.sector === nextSector)
                            .map(({ name: n, sector: s, character: c }) => {
                                const summary = characterSummary(c);
                                return {
                                    name: n, sector: s, character: c,
                                    level: summary.level ?? 1,
                                    village: summary.village ?? '',
                                    specialty: summary.specialty ?? 'Ninjutsu',
                                };
                            });
                        sendJson(res, 200, { sectorMates, pendingAttacker });
                    } catch (err: unknown) {
                        sendJson(res, 500, { error: errorMessage(err) });
                    }
                });

                server.middlewares.use('/api/player/attack', async (req: IncomingMessage, res: ServerResponse, next) => {
                    if (req.method !== 'POST') { next(); return; }
                    try {
                        const parsed = parseJsonBody(await readBody(req));
                        if ('error' in parsed) { sendJson(res, 400, { error: parsed.error }); return; }
                        const { targetName, attacker } = parsed.body as { targetName?: string; attacker?: unknown };
                        if (!targetName) { sendJson(res, 400, { error: 'Missing targetName.' }); return; }
                        const targetId = safeName(targetName);
                        if (!targetId) { sendJson(res, 400, { error: 'Invalid targetName.' }); return; }
                        const target = playerPresence.get(targetId);
                        if (!target) { sendJson(res, 404, { error: 'Target not online.' }); return; }
                        playerPresence.set(targetId, { ...target, pendingAttacker: attacker ?? null });
                        sendJson(res, 200, { ok: true });
                    } catch (err: unknown) {
                        sendJson(res, 500, { error: errorMessage(err) });
                    }
                });

                server.middlewares.use('/api/player/clear-attack', async (req: IncomingMessage, res: ServerResponse, next) => {
                    if (req.method !== 'POST') { next(); return; }
                    try {
                        const parsed = parseJsonBody(await readBody(req));
                        if ('error' in parsed) { sendJson(res, 400, { error: parsed.error }); return; }
                        const { name } = parsed.body as { name?: string };
                        if (!name) { sendJson(res, 400, { error: 'Missing name.' }); return; }
                        const playerId = safeName(name);
                        if (!playerId) { sendJson(res, 400, { error: 'Invalid name.' }); return; }
                        const p = playerPresence.get(playerId);
                        if (p) playerPresence.set(playerId, { ...p, pendingAttacker: null });
                        sendJson(res, 200, { ok: true });
                    } catch (err: unknown) {
                        sendJson(res, 500, { error: errorMessage(err) });
                    }
                });

                // Development parity for the production-authoritative travel route.
                // Vite has no Socket.IO world store, so the edge tile comes from the
                // same movement frame included in this request; production ignores
                // that field and validates against its authoritative online store.
                server.middlewares.use('/api/player/travel', async (req: IncomingMessage, res: ServerResponse, next) => {
                    if (req.method !== 'POST') { next(); return; }
                    try {
                        const playerId = devTokenPlayer(req);
                        if (!playerId) { sendJson(res, 401, { error: 'Player authentication required.' }); return; }
                        const parsed = parseJsonBody(await readBody(req));
                        if ('error' in parsed) { sendJson(res, 400, { error: parsed.error }); return; }
                        const body = parsed.body as { destinationSector?: number; mode?: string; originSector?: number; originTile?: number; exitId?: string };
                        const destinationSector = sectorFrom(body.destinationSector, -1);
                        if (destinationSector < 1 || (destinationSector > MAX_WILD_SECTOR && destinationSector !== 99)) {
                            sendJson(res, 400, { error: 'Invalid travel destination.' }); return;
                        }
                        const player = playerPresence.get(playerId);
                        if (!player) { sendJson(res, 409, { error: 'World presence is not ready. Please try again.' }); return; }
                        const now = Date.now();
                        if (player.travelingUntil > now) {
                            sendJson(res, 409, { error: 'You cannot travel while moving or fighting.' }); return;
                        }
                        let arrivalTile: number | undefined;
                        if (body.mode === 'edge') {
                            const exit = sectorExitById(player.sector, String(body.exitId ?? ''));
                            if (!exit
                                || player.sector !== Number(body.originSector)
                                || exit.destinationSector !== destinationSector
                                || exit.tile !== Number(body.originTile)) {
                                sendJson(res, 409, { error: 'Move onto that road exit before crossing sectors.' }); return;
                            }
                            arrivalTile = arrivalStandTile(destinationSector, exit.destinationTile);
                        }
                        // Mirror api/player/travel.ts: edge crossings are instant
                        // (walking is free movement); only map fast-travel wears the
                        // 3s mask. Keep the response's travelMs in sync with prod.
                        const travelMs = body.mode === 'edge' ? 0 : 3_000;
                        const arrivalAt = now + travelMs;
                        playerPresence.set(playerId, { ...player, travelingUntil: arrivalAt, destinationSector });
                        sendJson(res, 200, { ok: true, destinationSector, arrivalAt, travelMs, arrivalTile });
                    } catch (err: unknown) {
                        sendJson(res, 500, { error: errorMessage(err) });
                    }
                });
            },
        },
        {
            // Dev parity for the production sector-traces endpoints (api/sector/
            // traces | trail-sign | shrine-offer): in-memory stores, same response
            // shapes, so the traces UI is exercisable without the Express server.
            name: 'api-sector-traces',
            configureServer(server) {
                type DevSign = { id: string; name: string; tile: number; text: string; at: number; sparks: number; sparkedBy: string[] };
                const devSigns = new Map<number, DevSign[]>();
                const devShrines = new Map<string, { total: number; weekTotal: number; topWeek: { name: string; amount: number }[] }>();
                const DEV_SHRINE_SECTORS = Object.fromEntries(
                    SHRINE_DEFS.map(({ sector, ...definition }) => [sector, definition]),
                );
                const devShrineTier = (total: number) => total >= 2_000_000 ? 4 : total >= 500_000 ? 3 : total >= 100_000 ? 2 : total >= 25_000 ? 1 : 0;
                const shrineView = (sector: number) => {
                    const def = DEV_SHRINE_SECTORS[sector];
                    if (!def) return undefined;
                    const state = devShrines.get(def.id) ?? { total: 0, weekTotal: 0, topWeek: [] };
                    return { ...def, tier: devShrineTier(state.total), total: state.total, weekTotal: state.weekTotal, topWeek: state.topWeek.slice(0, 5), lastWeek: null };
                };

                server.middlewares.use('/api/sector/traces', async (req: IncomingMessage, res: ServerResponse, next) => {
                    if (req.method !== 'GET') { next(); return; }
                    const url = new URL(req.url ?? '/', 'http://vite.local');
                    const sector = sectorFrom(url.searchParams.get('sector'), 0);
                    if (sector < 1 || sector > MAX_WILD_SECTOR) { sendJson(res, 400, { error: 'Invalid sector.' }); return; }
                    const player = safeName(url.searchParams.get('player') ?? '');
                    const signs = devSigns.get(sector) ?? [];
                    const shrine = shrineView(sector);
                    sendJson(res, 200, {
                        ok: true, sector, footfallToday: 0,
                        signs: signs.map(({ sparkedBy: _s, ...sign }) => sign),
                        mySparked: player ? signs.filter(s => s.sparkedBy.includes(player)).map(s => s.id) : [],
                        ...(shrine ? { shrine } : {}),
                        // Dev parity for sector scars: the prod endpoint folds
                        // them into this same payload. Always empty here — they
                        // are written from the PvP reward claim, which the dev
                        // server does not mirror — but the shape matches, so the
                        // card's empty state is what a quiet sector really shows.
                        scars: [],
                    });
                });

                server.middlewares.use('/api/sector/trail-sign', async (req: IncomingMessage, res: ServerResponse, next) => {
                    if (req.method !== 'POST') { next(); return; }
                    const playerId = devTokenPlayer(req);
                    if (!playerId) { sendJson(res, 401, { error: 'Authentication required.' }); return; }
                    const parsed = parseJsonBody(await readBody(req));
                    if ('error' in parsed) { sendJson(res, 400, { error: parsed.error }); return; }
                    const body = parsed.body as { sector?: number; tile?: number; text?: string; action?: string; signId?: string };
                    const sector = sectorFrom(body.sector, 0);
                    if (sector < 1 || sector > MAX_WILD_SECTOR) { sendJson(res, 400, { error: 'Invalid sector.' }); return; }
                    const signs = devSigns.get(sector) ?? [];
                    if (body.action === 'spark') {
                        const sign = signs.find(s => s.id === body.signId);
                        if (!sign) { sendJson(res, 200, { ok: false, reason: 'not-found' }); return; }
                        if (sign.name === playerId || sign.sparkedBy.includes(playerId)) { sendJson(res, 200, { ok: false, reason: 'already-sparked' }); return; }
                        sign.sparks += 1;
                        sign.sparkedBy.push(playerId);
                        sendJson(res, 200, { ok: true, sparks: sign.sparks });
                        return;
                    }
                    const text = String(body.text ?? '').trim().slice(0, 120);
                    if (!text) { sendJson(res, 400, { error: 'Write something on the sign first.' }); return; }
                    const tile = sectorFrom(body.tile, 77);
                    const sign: DevSign = { id: `ts-dev-${Date.now().toString(36)}`, name: playerId, tile: Math.min(143, tile), text, at: Date.now(), sparks: 0, sparkedBy: [] };
                    const next_ = [...signs.filter(s => s.name !== playerId), sign].slice(-8);
                    devSigns.set(sector, next_);
                    sendJson(res, 200, { ok: true, sign: { ...sign, sparkedBy: undefined }, signs: next_.map(({ sparkedBy: _s, ...rest }) => rest) });
                });

                // Sector Contracts (api/sector/contract). The contract itself is
                // recomputed from the SAME shared module the server uses, so dev
                // and prod agree on the board; only progress is in-memory here.
                // Progress stays 0 in dev: there is no dev mirror for
                // /api/world/explore, which is what ticks it in production. The
                // card, the board mark and the refusal paths are still exercisable.
                const devContractProgress = new Map<string, number>();
                const devContractClaims = new Set<string>();
                server.middlewares.use('/api/sector/contract', async (req: IncomingMessage, res: ServerResponse, next) => {
                    if (req.method !== 'GET' && req.method !== 'POST') { next(); return; }
                    const playerId = devTokenPlayer(req);
                    if (!playerId) { sendJson(res, 401, { error: 'Authentication required.' }); return; }
                    const url = new URL(req.url ?? '/', 'http://vite.local');
                    let sector = sectorFrom(url.searchParams.get('sector'), 0);
                    if (req.method === 'POST') {
                        const parsed = parseJsonBody(await readBody(req));
                        if ('error' in parsed) { sendJson(res, 400, { error: parsed.error }); return; }
                        sector = sectorFrom(String((parsed.body as { sector?: unknown }).sector ?? ''), 0);
                    }
                    const day = utcDayOf(Date.now());
                    const contract = sectorContractFor(sector, day);
                    if (!contract) { sendJson(res, 200, { ok: true, contract: null, progress: 0, claimed: false, claimable: false }); return; }
                    const key = `${playerId}:${sector}:${day}`;
                    const progress = devContractProgress.get(key) ?? 0;
                    const claimed = devContractClaims.has(key);
                    if (req.method === 'GET') {
                        sendJson(res, 200, { ok: true, contract, progress, claimed, claimable: !claimed && progress >= contract.target });
                        return;
                    }
                    if (claimed) { sendJson(res, 200, { ok: false, reason: 'already-claimed' }); return; }
                    if (progress < contract.target) { sendJson(res, 200, { ok: false, reason: 'incomplete', contract, progress, claimed, claimable: false }); return; }
                    const savePath = path.join(path.resolve(process.cwd(), 'saves'), `${playerId}.json`);
                    try {
                        const save = JSON.parse(fs.readFileSync(savePath, 'utf8'));
                        save.character.ryo = Math.floor(Number(save?.character?.ryo) || 0) + contract.ryo;
                        fs.writeFileSync(savePath, JSON.stringify(save));
                        devContractClaims.add(key);
                        sendJson(res, 200, { ok: true, contract, ryo: contract.ryo, totalRyo: save.character.ryo, progress, claimed: true, claimable: false });
                    } catch {
                        sendJson(res, 404, { error: 'Your save was not found.' });
                    }
                });

                // Sector chat (api/sector/chat). Same shared rules and response
                // shapes; in-memory, no presence gate (the dev server has no
                // presence store) and no socket hint, so dev runs on the panel's
                // fallback poll. The word filter, rate limit and reports are
                // production-only.
                const devSectorChat = new Map<number, SectorChatMessage[]>();
                server.middlewares.use('/api/sector/chat', async (req: IncomingMessage, res: ServerResponse, next) => {
                    if (req.method !== 'GET' && req.method !== 'POST') { next(); return; }
                    const playerId = devTokenPlayer(req);
                    if (!playerId) { sendJson(res, 401, { error: 'Authentication required.' }); return; }
                    const url = new URL(req.url ?? '/', 'http://vite.local');
                    const now = Date.now();
                    if (req.method === 'GET') {
                        const sector = Number(url.searchParams.get('sector'));
                        if (!isSectorChatSector(sector)) { sendJson(res, 400, { error: 'That place has no sector chat.' }); return; }
                        const live = freshSectorChat(devSectorChat.get(sector), now);
                        sendJson(res, 200, { messages: sectorChatSince(live, Number(url.searchParams.get('since') ?? 0)), now });
                        return;
                    }
                    const parsed = parseJsonBody(await readBody(req));
                    if ('error' in parsed) { sendJson(res, 400, { error: parsed.error }); return; }
                    const body = parsed.body as { sector?: unknown; text?: unknown };
                    const sector = Number(body.sector);
                    if (!isSectorChatSector(sector)) { sendJson(res, 400, { error: 'That place has no sector chat.' }); return; }
                    const text = String(body.text ?? '').trim().slice(0, SECTOR_CHAT_MAX_CHARS);
                    if (!text) { sendJson(res, 400, { error: 'Message is empty or contains blocked content.' }); return; }
                    const message: SectorChatMessage = { id: `${now}-dev${Math.random().toString(36).slice(2, 8)}`, name: playerId, text, ts: now };
                    devSectorChat.set(sector, [...freshSectorChat(devSectorChat.get(sector), now), message].slice(-SECTOR_CHAT_KEEP));
                    sendJson(res, 200, { ok: true, message });
                });

                server.middlewares.use('/api/sector/shrine-offer', async (req: IncomingMessage, res: ServerResponse, next) => {
                    if (req.method !== 'POST') { next(); return; }
                    const playerId = devTokenPlayer(req);
                    if (!playerId) { sendJson(res, 401, { error: 'Authentication required.' }); return; }
                    const parsed = parseJsonBody(await readBody(req));
                    if ('error' in parsed) { sendJson(res, 400, { error: parsed.error }); return; }
                    const body = parsed.body as { shrineId?: string; amount?: number };
                    const entry = Object.entries(DEV_SHRINE_SECTORS).find(([, def]) => def.id === body.shrineId);
                    if (!entry) { sendJson(res, 400, { error: 'Unknown shrine.' }); return; }
                    const amount = Math.floor(Number(body.amount) || 0);
                    if (amount < 10 || amount > 250_000) { sendJson(res, 400, { error: 'Offerings are 10–250,000 ryo.' }); return; }
                    const savePath = path.join(path.resolve(process.cwd(), 'saves'), `${playerId}.json`);
                    let ryo: number;
                    try {
                        const save = JSON.parse(fs.readFileSync(savePath, 'utf8'));
                        const onHand = Math.floor(Number(save?.character?.ryo) || 0);
                        if (onHand < amount) { sendJson(res, 400, { error: `Not enough ryo — you have ${onHand.toLocaleString()}.` }); return; }
                        save.character.ryo = onHand - amount;
                        fs.writeFileSync(savePath, JSON.stringify(save));
                        ryo = save.character.ryo;
                    } catch {
                        sendJson(res, 404, { error: 'Your save was not found.' });
                        return;
                    }
                    const state = devShrines.get(entry[1].id) ?? { total: 0, weekTotal: 0, topWeek: [] };
                    state.total += amount;
                    state.weekTotal += amount;
                    const mine = state.topWeek.find(o => o.name === playerId);
                    if (mine) mine.amount += amount; else state.topWeek.push({ name: playerId, amount });
                    state.topWeek.sort((a, b) => b.amount - a.amount);
                    devShrines.set(entry[1].id, state);
                    sendJson(res, 200, { ok: true, ryo, shrine: shrineView(Number(entry[0])) });
                });
            },
        },
        {
            name: 'api-village-guard',
            configureServer(server) {
                server.middlewares.use('/api/village-guard/queue', async (req: IncomingMessage, res: ServerResponse, next) => {
                    if (req.method !== 'POST') { next(); return; }
                    try {
                        const parsed = parseJsonBody(await readBody(req));
                        if ('error' in parsed) { sendJson(res, 400, { error: parsed.error }); return; }
                        const { name, village, level } = parsed.body as { name?: string; village?: string; level?: number };
                        if (!name || !village) { sendJson(res, 400, { error: 'Missing name or village.' }); return; }
                        const guardId = safeName(name);
                        if (!guardId) { sendJson(res, 400, { error: 'Invalid name.' }); return; }
                        villageGuards.set(guardId, { name: name.trim(), village, level: level ?? 1, lastSeen: Date.now() });
                        sendJson(res, 200, { ok: true });
                    } catch (err: unknown) { sendJson(res, 500, { error: errorMessage(err) }); }
                });

                server.middlewares.use('/api/village-guard/dequeue', async (req: IncomingMessage, res: ServerResponse, next) => {
                    if (req.method !== 'POST') { next(); return; }
                    try {
                        const parsed = parseJsonBody(await readBody(req));
                        if ('error' in parsed) { sendJson(res, 400, { error: parsed.error }); return; }
                        const { name } = parsed.body as { name?: string };
                        if (!name) { sendJson(res, 400, { error: 'Missing name.' }); return; }
                        const guardId = safeName(name);
                        if (!guardId) { sendJson(res, 400, { error: 'Invalid name.' }); return; }
                        villageGuards.delete(guardId);
                        sendJson(res, 200, { ok: true });
                    } catch (err: unknown) { sendJson(res, 500, { error: errorMessage(err) }); }
                });

                server.middlewares.use('/api/village-guard/list', async (req: IncomingMessage, res: ServerResponse, next) => {
                    if (req.method !== 'POST') { next(); return; }
                    try {
                        const parsed = parseJsonBody(await readBody(req));
                        if ('error' in parsed) { sendJson(res, 400, { error: parsed.error }); return; }
                        const { village } = parsed.body as { village?: string };
                        if (!village) { sendJson(res, 400, { error: 'Missing village.' }); return; }
                        const guards = [...villageGuards.values()]
                            .filter(g => g.village === village)
                            .map(({ name, level, village: v }) => ({ name, level, village: v }));
                        sendJson(res, 200, guards);
                    } catch (err: unknown) { sendJson(res, 500, { error: errorMessage(err) }); }
                });
            },
        },
        {
            name: 'api-save',
            configureServer(server) {
                const savesDir = path.resolve(process.cwd(), 'saves');
                if (!fs.existsSync(savesDir)) fs.mkdirSync(savesDir, { recursive: true });
                const authPath = path.join(savesDir, '_auth.json');
                const imagePath = path.join(savesDir, '_images.json');

                server.middlewares.use('/api/images', async (req: IncomingMessage, res: ServerResponse, next) => {
                    if (req.method === 'GET') {
                        const url = new URL(req.url ?? '/', 'http://vite.local');
                        const category = (url.searchParams.get('cat') ?? '').trim();
                        const images = loadDevImages(imagePath);
                        const filtered = category
                            ? Object.fromEntries(Object.entries(images).filter(([id]) => {
                                const prefix = id.split(':')[0];
                                const cat = prefix === 'vn'
                                    ? 'event'
                                    : ['petbody', 'petsheet', 'petlayers'].includes(prefix) ? 'pet' : prefix;
                                return cat === category;
                            }))
                            : images;
                        sendJson(res, 200, url.searchParams.has('ids') ? Object.keys(filtered) : filtered);
                        return;
                    }

                    if (req.method === 'POST') {
                        const playerName = devTokenPlayer(req);
                        const adminPassword = req.headers['x-admin-password'];
                        const isDevAdmin = typeof adminPassword === 'string'
                            && ((env.ADMIN_PASSWORD && devStringMatches(env.ADMIN_PASSWORD, adminPassword))
                                || (env.ADMIN_CONTENT_PASSWORD && devStringMatches(env.ADMIN_CONTENT_PASSWORD, adminPassword)));
                        if (!playerName && !isDevAdmin) {
                            sendJson(res, 401, { error: 'Authentication required.' });
                            return;
                        }
                        const parsed = parseJsonBody(await readBody(req));
                        if ('error' in parsed) { sendJson(res, 400, { error: parsed.error }); return; }
                        const { id, image } = parsed.body as { id?: string; image?: string };
                        if (!id || typeof image !== 'string' || id.length > 256 || !validDevImage(image)) {
                            sendJson(res, 400, { error: 'Invalid image id or image.' });
                            return;
                        }
                        const [prefix, ...rest] = id.split(':');
                        const imageOwner = safeName(rest.join(':'));
                        if (!isDevAdmin && prefix === 'avatar' && imageOwner !== playerName) {
                            sendJson(res, 403, { error: 'You can only set your own avatar.' });
                            return;
                        }
                        if (prefix === 'avatar' && (!image.startsWith('data:image/') || decodedDevImageBytes(image) > MAX_DEV_AVATAR_BYTES)) {
                            sendJson(res, 400, { error: 'Avatar image must be an uploaded image under 2 MB.' });
                            return;
                        }
                        const adminOnly = new Set(['jutsu', 'item', 'card', 'event', 'vn', 'ai', 'shrine', 'landmark', 'bloodline', 'leader']);
                        if (!isDevAdmin && adminOnly.has(prefix)) {
                            sendJson(res, 403, { error: `${prefix} images are admin-only.` });
                            return;
                        }
                        await updateDevImages(imagePath, images => { images[id] = image; });
                        res.writeHead(200);
                        res.end();
                        return;
                    }

                    next();
                });

                server.middlewares.use('/api/clans/list', async (req: IncomingMessage, res: ServerResponse, next) => {
                    if (req.method !== 'GET') { next(); return; }
                    try {
                        const clans = fs.readdirSync(savesDir)
                            .filter(file => file.startsWith('clan-') && file.endsWith('.json'))
                            .map(file => {
                                try {
                                    return JSON.parse(fs.readFileSync(path.join(savesDir, file), 'utf8'));
                                } catch {
                                    return null;
                                }
                            })
                            .filter(Boolean);
                        sendJson(res, 200, clans);
                    } catch (err: unknown) {
                        sendJson(res, 500, { error: errorMessage(err, 'Clan list failed') });
                    }
                });

                // The login gate reads this to decide which doors to show, and
                // hides a control on anything but "available". Without a dev
                // answer it 404s, both passwordless sign-in paths vanish
                // locally, and the gate looks broken when it is behaving
                // exactly as designed. Guest play works against the dev
                // player-auth below; Google needs a real OAuth round trip, so
                // it is reported unavailable here rather than offering a button
                // that cannot complete.
                server.middlewares.use('/api/player/capabilities', (req: IncomingMessage, res: ServerResponse, next) => {
                    if (req.method !== 'GET') { next(); return; }
                    const available = { state: 'available', reason: 'available' } as const;
                    const unavailable = { state: 'temporarily-unavailable', reason: 'configuration-unavailable' } as const;
                    sendJson(res, 200, {
                        ok: true,
                        capabilities: {
                            gameplay: available,
                            gameplayMutations: available,
                            registrations: available,
                            // Mirrors the server rule: offered only when a client
                            // id exists. Set GOOGLE_CLIENT_ID locally to render
                            // and style the button; the redirect itself still
                            // needs a real OAuth round trip.
                            googleSignIn: process.env.GOOGLE_CLIENT_ID ? available : unavailable,
                            guestPlay: available,
                            villageWar: available,
                            clanBoss: available,
                            clanBossParties: available,
                            legacy: available,
                            petBreedingStarts: available,
                            weeklyBossGuardCycle: available,
                        },
                    });
                });

                server.middlewares.use('/api/player-auth', async (req: IncomingMessage, res: ServerResponse, next) => {
                    if (req.method !== 'POST') { next(); return; }

                    try {
                        const parsed = parseJsonBody(await readBody(req));
                        if ('error' in parsed) { sendJson(res, 400, { ok: false, error: parsed.error }); return; }

                        const { action, name, password, oldPassword, newPassword, recoveryCode } = parsed.body as {
                            action?: string;
                            name?: string;
                            password?: string;
                            oldPassword?: string;
                            newPassword?: string;
                            recoveryCode?: string;
                        };
                        if (!name) { sendJson(res, 400, { ok: false, error: 'Missing name.' }); return; }

                        const playerId = safeName(name);
                        if (!playerId) {
                            sendJson(res, 400, { ok: false, error: 'Pick a name with at least one letter or number.' });
                            return;
                        }

                        const store = loadDevAuthStore(authPath);
                        const hasPlayerSave = () => fs.existsSync(path.join(savesDir, `${playerId}.json`));

                        if (action === 'register') {
                            if (!password) { sendJson(res, 400, { ok: false, error: 'Missing password.' }); return; }
                            const policyError = playerPasswordPolicyError(password);
                            if (policyError) { sendJson(res, 400, { ok: false, error: policyError }); return; }
                            if (isReservedDevAuthName(playerId)) {
                                sendJson(res, 403, { ok: false, error: 'That username is reserved. Pick a different name.' });
                                return;
                            }
                            if (store[playerId]) {
                                sendJson(res, 409, { ok: false, error: 'Account already has a password.' });
                                return;
                            }
                            if (hasPlayerSave()) {
                                sendJson(res, 409, {
                                    ok: false,
                                    error: 'This account is a legacy account without a server password. Ask an admin to set it for you.',
                                    legacyNeedsAdmin: true,
                                });
                                return;
                            }

                            store[playerId] = createDevAuthRecord(password);
                            saveDevAuthStore(authPath, store);
                            sendJson(res, 200, { ok: true, token: issueDevSessionToken(playerId) });
                            return;
                        }

                        if (action === 'verify') {
                            if (!password) { sendJson(res, 400, { ok: false, error: 'Missing password.' }); return; }
                            const record = store[playerId];
                            if (!record) {
                                if (hasPlayerSave()) {
                                    sendJson(res, 409, {
                                        ok: false,
                                        error: 'This legacy account requires authenticated admin recovery.',
                                        legacy: true,
                                        legacyNeedsAdmin: true,
                                    });
                                } else {
                                    sendJson(res, 200, { ok: false, unused: true });
                                }
                                return;
                            }
                            const ok = devPasswordMatches(record, password);
                            sendJson(res, 200, { ok, ...(ok ? { token: issueDevSessionToken(playerId) } : {}) });
                            return;
                        }

                        if (action === 'change') {
                            if (!oldPassword || !newPassword) {
                                sendJson(res, 400, { ok: false, error: 'Missing oldPassword or newPassword.' });
                                return;
                            }
                            const policyError = playerPasswordPolicyError(newPassword);
                            if (policyError) { sendJson(res, 400, { ok: false, error: policyError }); return; }
                            if (oldPassword === newPassword) {
                                sendJson(res, 400, { ok: false, error: 'New password must differ from the current password.' });
                                return;
                            }
                            const record = store[playerId];
                            if (!record) {
                                if (hasPlayerSave()) {
                                    sendJson(res, 409, {
                                        ok: false,
                                        error: 'This legacy account requires authenticated admin recovery.',
                                        legacyNeedsAdmin: true,
                                    });
                                } else {
                                    sendJson(res, 404, { ok: false, error: 'Account does not exist.' });
                                }
                                return;
                            }
                            if (!devPasswordMatches(record, oldPassword)) {
                                sendJson(res, 401, { ok: false, error: 'Incorrect current password.' });
                                return;
                            }

                            store[playerId] = createDevAuthRecord(newPassword);
                            saveDevAuthStore(authPath, store);
                            sendJson(res, 200, { ok: true });
                            return;
                        }

                        if (action === 'delete') {
                            if (!password) {
                                sendJson(res, 401, { ok: false, error: 'Authentication required.' });
                                return;
                            }
                            const record = store[playerId];
                            if (!record) {
                                sendJson(res, 404, { ok: false, error: 'Account does not exist.' });
                                return;
                            }
                            if (!devPasswordMatches(record, password)) {
                                sendJson(res, 401, { ok: false, error: 'Incorrect password.' });
                                return;
                            }

                            delete store[playerId];
                            saveDevAuthStore(authPath, store);
                            sendJson(res, 200, { ok: true });
                            return;
                        }

                        if (action === 'adminreset') {
                            const adminPassword = env.ADMIN_PASSWORD;
                            const suppliedAdminPassword = req.headers['x-admin-password'];
                            if (!adminPassword || typeof suppliedAdminPassword !== 'string' || !devStringMatches(adminPassword, suppliedAdminPassword)) {
                                sendJson(res, 401, { ok: false, error: 'Admin authentication required.' });
                                return;
                            }
                            if (!newPassword) { sendJson(res, 400, { ok: false, error: 'Missing newPassword.' }); return; }
                            const policyError = playerPasswordPolicyError(newPassword);
                            if (policyError) { sendJson(res, 400, { ok: false, error: policyError }); return; }
                            store[playerId] = createDevAuthRecord(newPassword);
                            saveDevAuthStore(authPath, store);
                            sendJson(res, 200, { ok: true });
                            return;
                        }

                        // ── Self-serve recovery (dev mirror) ─────────────────
                        // Mirrors api/player-auth.ts so the whole flow is
                        // exercisable under `npm run dev`, which otherwise
                        // answers "Unknown action" and makes a working feature
                        // look broken locally.
                        if (action === 'recovery-issue') {
                            const tokenPlayer = devTokenPlayer(req);
                            const record = store[playerId];
                            const authed = tokenPlayer === playerId
                                || (!!record && typeof password === 'string' && !!password
                                    && devStringMatches(record.hash, hashDevPassword(password, record.salt)));
                            if (!record || !authed) {
                                sendJson(res, 401, { ok: false, error: 'Authentication required.' });
                                return;
                            }
                            const code = attachDevRecoveryCode(record);
                            saveDevAuthStore(authPath, store);
                            sendJson(res, 200, { ok: true, recoveryCode: code });
                            return;
                        }

                        if (action === 'admin-recovery') {
                            const adminPassword = env.ADMIN_PASSWORD;
                            const suppliedAdminPassword = req.headers['x-admin-password'];
                            if (!adminPassword || typeof suppliedAdminPassword !== 'string' || !devStringMatches(adminPassword, suppliedAdminPassword)) {
                                sendJson(res, 401, { ok: false, error: 'Admin authentication required.' });
                                return;
                            }
                            const record = store[playerId];
                            if (!record) { sendJson(res, 404, { ok: false, error: 'Account does not exist.' }); return; }
                            const code = attachDevRecoveryCode(record);
                            saveDevAuthStore(authPath, store);
                            sendJson(res, 200, { ok: true, name: playerId, recoveryCode: code });
                            return;
                        }

                        if (action === 'recover') {
                            const policyError = playerPasswordPolicyError(newPassword);
                            if (policyError) { sendJson(res, 400, { ok: false, error: policyError }); return; }
                            const record = store[playerId];
                            // One answer for a wrong code, a codeless account and
                            // an account that does not exist — the production
                            // anti-enumeration rule, mirrored so the client is
                            // developed against the shape it will really meet.
                            if (!devRecoveryMatches(record, recoveryCode)) {
                                sendJson(res, 200, { ok: false, error: 'That recovery code is not valid for this shinobi.' });
                                return;
                            }
                            const next = createDevAuthRecord(newPassword as string);
                            store[playerId] = next;
                            const replacement = attachDevRecoveryCode(next);
                            saveDevAuthStore(authPath, store);
                            sendJson(res, 200, { ok: true, token: issueDevSessionToken(playerId), recoveryCode: replacement });
                            return;
                        }

                        sendJson(res, 400, { ok: false, error: 'Unknown action.' });
                    } catch (err: unknown) {
                        sendJson(res, 500, { ok: false, error: errorMessage(err, 'Auth failed') });
                    }
                });

                server.middlewares.use('/api/save', async (req: IncomingMessage, res: ServerResponse, next) => {
                    const rawName = (req.url ?? '').replace(/^\//, '').split('?')[0];
                    const name = safeName(rawName);
                    if (!name) { next(); return; }

                    const filePath = path.join(savesDir, `${name}.json`);

                    if (req.method === 'GET') {
                        if (!fs.existsSync(filePath)) { res.writeHead(404); res.end(); return; }
                        const data = fs.readFileSync(filePath, 'utf8');
                        res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) });
                        res.end(data);
                        return;
                    }

                    if (req.method === 'POST') {
                        try {
                            const parsed = parseJsonBody(await readBody(req));
                            if ('error' in parsed) { sendJson(res, 400, { error: parsed.error }); return; }
                            const incoming = parsed.body;
                            if (!incoming || typeof incoming !== 'object') { sendJson(res, 400, { error: 'Invalid save payload.' }); return; }
                            let payload: unknown = incoming;

                            if (fs.existsSync(filePath)) {
                                try {
                                    const existing = JSON.parse(fs.readFileSync(filePath, 'utf8'));
                                    payload = mergePreservingImages(incoming, existing);
                                    fs.copyFileSync(filePath, `${filePath}.bak`);
                                } catch {
                                    fs.copyFileSync(filePath, `${filePath}.corrupt-${Date.now()}.bak`);
                                }
                            }

                            const tmpPath = `${filePath}.tmp`;
                            fs.writeFileSync(tmpPath, JSON.stringify(payload), 'utf8');
                            fs.renameSync(tmpPath, filePath);
                            res.writeHead(200);
                            res.end();
                        } catch (err: unknown) {
                            res.writeHead(500);
                            res.end(JSON.stringify({ error: errorMessage(err, 'Write failed') }));
                        }
                        return;
                    }

                    next();
                });
            },
        },
        {
            name: 'api-generate-image',
            configureServer(server) {
                const apiKey = loadEnv(server.config.mode, server.config.envDir, 'OPENAI_API_KEY').OPENAI_API_KEY;
                server.middlewares.use('/api/generate-image', async (req: IncomingMessage, res: ServerResponse, next) => {
                    if (req.method !== 'POST') { next(); return; }

                    try {
                        const parsed = parseJsonBody(await readBody(req));
                        if ('error' in parsed) { sendJson(res, 400, { error: parsed.error }); return; }
                        const { prompt, label } = parsed.body as { prompt?: string; label?: string };

                        if (!prompt?.trim()) {
                            sendJson(res, 400, { error: 'Missing image prompt.' });
                            return;
                        }
                        if (prompt.length > MAX_PROMPT_LENGTH || (label?.length ?? 0) > MAX_LABEL_LENGTH) {
                            sendJson(res, 413, { error: 'Image prompt is too large.' });
                            return;
                        }

                        if (!apiKey) {
                            sendJson(res, 500, { error: 'OPENAI_API_KEY is not set. Add it to shinobij.client/.env' });
                            return;
                        }

                        const finalPrompt = `Create a polished 2D anime shinobi RPG game asset.\n\nUser request:\n${prompt}\n\nAsset label:\n${label ?? ''}\n\nStyle rules:\n- original shinobi RPG fantasy style\n- clean game asset composition\n- dramatic lighting\n- no text\n- no logos\n- no UI\n- no watermarks\n- high detail\n- suitable for a browser RPG`;

                        const openaiRes = await fetch('https://api.openai.com/v1/images/generations', {
                            method: 'POST',
                            headers: {
                                'Authorization': `Bearer ${apiKey}`,
                                'Content-Type': 'application/json',
                            },
                            body: JSON.stringify({
                                model: 'gpt-image-1',
                                prompt: finalPrompt,
                                size: '1024x1024',
                                quality: 'low',
                                n: 1,
                            }),
                        });

                        const data = await openaiRes.json() as OpenAiImageResponse;

                        if (!openaiRes.ok) {
                            sendJson(res, 502, { error: data?.error?.message ?? `OpenAI error ${openaiRes.status}` });
                            return;
                        }

                        const b64 = data?.data?.[0]?.b64_json;
                        if (!b64) {
                            sendJson(res, 502, { error: 'OpenAI did not return image data.' });
                            return;
                        }

                        sendJson(res, 200, { image: `data:image/png;base64,${b64}` });
                    } catch (err: unknown) {
                        sendJson(res, 500, { error: errorMessage(err, 'Image generation failed.') });
                    }
                });
            },
        },
    ],
    resolve: {
        alias: {
            '@': fileURLToPath(new URL('./src', import.meta.url))
        }
    },
    worker: {
        plugins: () => [progressionCatalogDelivery(SUPPORT_CARDS, rawPetPool, REPAIRED_RIG_REVISIONS), packedPoseDecoder()],
    },
    build: {
        // 2026-09-02 Railway parity drain: production-length public build args
        // exposed two repeated whole-environment objects and pushed the graph
        // 1,183 B over its ceiling. Direct env reads plus two constant-inlining
        // passes bring the equivalent graph to 8,123,588 B without raising any
        // size gate or changing the supported-browser floor.
        // This 2023 evergreen floor matches the browsers supported by the live
        // game and avoids emitting obsolete JS/CSS compatibility expansions.
        target: ['chrome120', 'firefox120', 'safari17'],
        cssTarget: ['chrome120', 'firefox120', 'safari17'],
        // Retained build metadata lets the size gate measure each lazy route's
        // real static closure instead of guessing from chunk filenames.
        manifest: true,
        // Use Vite's bundled production CSS minifier so the release stays under
        // the immutable startup and all-product budgets without relaxing them.
        // It also writes the vendor prefixes cssTarget needs (for example
        // -webkit-backdrop-filter for safari17), so source CSS declares only the
        // standard property; see scripts/lib/css-prefix-collapse.mjs for why.
        cssMinify: 'lightningcss',
        // runtimePublicAssetsPlugin performs the filtered copy. Leaving Vite's
        // blanket copy enabled would ship multi-gigabyte pet authoring sources.
        copyPublicDir: false,
        // The only chunk above Vite's generic default is the deliberately shared,
        // lazy Three.js stack. scripts/check-build-size.mjs enforces tighter named
        // raw + gzip budgets and proves it stays off the startup graph; keep Vite's
        // advisory ceiling aligned so a clean audited build is warning-free.
        chunkSizeWarningLimit: 1100,
        // 2026-09-03 JUTSU-FX FLIPBOOK DRAIN. The CC0 frame sequences under
        // src/assets/fx/<key>/NNN.png are mostly a few hundred bytes each, so
        // Vite's 4 KB default inlined 264 of them as base64 data URIs INSIDE
        // lib/jutsu-fx-assets — 415,636 B of that chunk's 432,004 B. That is the
        // worst of both worlds: base64 costs ~33% over the bytes it encodes, the
        // whole payload has to be parsed as JavaScript before any frame can play,
        // and every frame ships whether or not its element is ever cast.
        //
        // The larger frames in the SAME folders already exceed the threshold and
        // ship as ordinary file URLs, and THREE.TextureLoader (the only consumer,
        // via bundledJutsuFxFrames) has always loaded them that way — so opting
        // the folder out of inlining removes an inconsistency rather than adding
        // a new load path. Frames become cacheable files fetched per element on
        // first cast instead of a parse-blocking blob, and ~415 KB of pixel art
        // leaves the JS/CSS budget it never belonged in.
        //
        // Keep the FX flipbooks fully external, and also stop medium assets from
        // paying base64's one-third expansion inside lazy JavaScript. Returning
        // undefined below 2,560 B preserves Vite's built-in Git LFS safeguard.
        assetsInlineLimit: (filePath: string, content: Buffer) => {
            if (/\/src\/assets\/fx\/[^/]+\/[^/]+\.png$/.test(filePath.replace(/\\/g, '/'))) {
                return false;
            }
            return content.length >= 2_560 ? false : undefined;
        },
        rolldownOptions: {
            // Inline imported scalar constants across two passes. This removes
            // their lookup scaffolding while preserving normal property names
            // and public runtime contracts.
            optimization: {
                inlineConst: { mode: 'all', pass: 2 },
            },
            // The app does not use discarded property reads as an effect.
            // Let Rolldown eliminate those reads inside lazy game/vendor code
            // instead of shipping them to every browser.
            treeshake: {
                propertyReadSideEffects: false,
            },
            output: {
                // Repeated long import URLs add bytes to every dependent chunk.
                // Keep content hashes and the service worker's name-hash shape;
                // the manifest still maps source modules to their emitted files.
                // Vendor names remain visible to the independent size gates.
                // Static combat sprites, scene textures and lazy CSS names
                // repeat throughout JS/CSS. Keep identity/portrait filenames.
                // Keep content hashes and manifest source mappings with short
                // prefixes, preserving immutable caching and standalone HUD CSS names.
                assetFileNames: (asset) => identicalPublicPortrait(asset.names, asset.source) ?? (asset.originalFileNames.some((name) => /\/assets\/fx\/[^/]+\/[^/]+\.png$/.test(name.replace(/\\/g, '/')))
                    ? 'assets/f-[hash][extname]'
                    : asset.originalFileNames.some((name) => {
                        const source = name.replace(/\\/g, '/');
                        return /\.(?:png|webp|jpe?g|avif|svg|gif)$/i.test(source) && (
                            (/\/assets\/(?:combat-actors|fx)\//.test(source) && !/(?:^|\/)builtin-ai-/.test(source))
                            || /\/assets\/first-pact\/.*(?:atlas|key-art|architecture)/.test(source)
                            || /\/assets\/first-pact\/journey\/(?!ferry-boat\.|siv-house\.)/.test(source)
                            // These scenery and facility URLs are resolved by imports at build time.
                            || /\/assets\/(?:facilities|village-upgrades|towers|first-pact\/[^/]+-v\d+)\//.test(source)
                            || /\/assets\/coliseum\/arena-mode-/.test(source)
                        );
                    })
                        ? 'assets/i-[hash][extname]'
                        : asset.names.some((name) => name.endsWith('.css'))
                            && !asset.names.some((name) => /^(?:index|battle-skin|chronicle-duel|profile-skin|landing-home)\.css$/.test(name))
                            ? 'assets/s-[hash][extname]'
                    : 'assets/[name]-[hash][extname]'),
                chunkFileNames: (chunk) => chunk.name.endsWith('-vendor')
                    ? 'assets/[name]-[hash].js'
                    : 'assets/c-[hash].js',
                // Pull React + ReactDOM into their own vendor chunk so they
                // can be cached independently of app code. The app bundle
                // changes constantly; React itself rarely does, so users
                // re-download a much smaller diff between deploys.
                codeSplitting: withMenuChunks((id: string) => {
                    const normalizedId = id.replace(/\\/g, '/');
                    // Initial world tables use this decoder too. Keep their import
                    // from pulling the landscape catalog into the startup graph.
                    if (normalizedId.endsWith('/scripts/packed-data-runtime.mjs') ||
                        normalizedId.includes('/node_modules/fflate/')) return 'packed-data-runtime';
                    if (normalizedId.startsWith('\0virtual:painted-district/')) return 'painted-landscape-data';
                    // Keep Vite/Rolldown's dynamic-import preload helper out of
                    // large lazy vendor chunks. If it gets co-located with
                    // Supabase/Socket.IO, the entry has to preload that whole
                    // network stack just to warm route chunks.
                    if (normalizedId.includes('vite/preload-helper') || normalizedId.includes('importAnalysisBuild')) {
                        return 'preload-helper';
                    }
                    if (normalizedId.includes('node_modules/react-dom/') || normalizedId.includes('node_modules/react/')
                        || normalizedId.endsWith('/src/lib/react-bindings.mjs')
                        || normalizedId.endsWith('/src/lib/jsx-runtime.ts')) {
                        return 'react-vendor';
                    }
                    if (normalizedId.includes('node_modules/@sentry/')) {
                        return 'sentry-vendor';
                    }
                    // Live capability truth is an always-loaded control plane,
                    // but its store/admission/provider code changes on a slower
                    // cadence than App's large gameplay coordinator. Keep this
                    // small initial module family in one cacheable chunk so an
                    // unrelated App edit does not make players redownload it or
                    // push the monolithic entry past its audited ceiling.
                    if (
                        normalizedId.endsWith('/shared/public-capabilities.ts') ||
                        normalizedId.endsWith('/src/lib/live-capabilities.ts') ||
                        normalizedId.endsWith('/src/lib/live-capabilities-context.ts') ||
                        normalizedId.endsWith('/src/lib/live-capability-admission.ts') ||
                        normalizedId.endsWith('/src/lib/player-auth-policy.ts') ||
                        normalizedId.endsWith('/src/lib/session-load-authority.ts') ||
                        normalizedId.endsWith('/src/lib/release-safe-content.ts') ||
                        normalizedId.endsWith('/src/lib/use-capability-guarded-autosave.ts') ||
                        normalizedId.endsWith('/src/components/LiveCapabilitiesProvider.tsx') ||
                        normalizedId.endsWith('/src/components/PlayerSurfaceBlocker.tsx')
                    ) {
                        return 'live-capabilities';
                    }
                    // Co-locate the always-loaded world and character rules.
                    // Direct module imports otherwise fragment these shared pure
                    // helpers into tiny startup chunks with repeated import/export
                    // overhead. The full group remains in the aggregate budget.
                    // Pet art uses automatic placement: forcing its module into a
                    // manual group also hoisted lazy presentation dependencies.
                    if ([
                        '/src/lib/world-state.ts',
                        // The shell already uses each of these on its first paint.
                        // Keep seven tiny files out of the critical request chain.
                        '/src/lib/motion-preference.ts',
                        '/src/lib/onboarding-step.ts',
                        '/src/lib/trail-invite.ts',
                        '/src/lib/hollow-gate-path.ts',
                        '/shared/hollow-gate-board.ts',
                        '/src/lib/journey-tab.ts',
                        '/shared/sunscar-exchange.ts',
                        // These boot-loaded navigation/countdown helpers share
                        // the world lifetime; avoid separate tiny startup files.
                        '/src/lib/sector-return.ts',
                        '/src/lib/shared-now-store.ts',
                        '/src/lib/stats.ts',
                        '/src/lib/character-progress.ts',
                        '/src/lib/character-level-projection.ts',
                        // These already-eager character/encounter helpers are
                        // also shared by lazy screens. Keep them together to
                        // avoid tiny startup chunks and their import overhead.
                        '/src/lib/legacy-jutsu-id.ts',
                        '/src/lib/bloodline-swap.ts',
                        '/shared/hollow-gate-round-limit.ts',
                        '/src/lib/player-lens-discipline.ts',
                        '/src/lib/story-derive.ts',
                        '/src/lib/story-content-contract.ts',
                        '/src/lib/elements.ts',
                        '/src/data/jutsu.ts',
                        '/src/lib/jutsu-visuals.ts',
                        '/src/lib/battle-log-format.ts',
                        '/src/lib/hollow-gate-visibility.ts',
                        '/src/lib/hollow-gate-atlas.ts',
                        // A dependency-free supporter-perk helper imported by App
                        // and ~26 lazy screens. Left to automatic placement it
                        // flips between being folded into another chunk and
                        // becoming its own startup file whenever an unrelated
                        // screen's imports change (2026-10-04: +1 file, +121 B
                        // gzip on a startup graph with ~20 B of headroom).
                        '/src/lib/entitlements.ts',
                        // Portrait lookups, imported by App and ~20 lazy screens.
                        // Left alone they split into their own startup file,
                        // and every importer paid for the extra import
                        // (2026-11-11: +1 startup file, +1,245 B total).
                        '/src/lib/shared-avatar.ts',
                        '/src/lib/own-avatar.ts',
                        // The shell already loads these character rules and reward
                        // helpers. Share their existing startup chunk with field
                        // screens so every visit avoids the extra module requests.
                        '/shared/story-combat-identity.ts',
                        '/src/lib/profession-mastery.ts',
                        '/src/lib/gear-drop-watch.ts',
                        '/src/lib/gear-drop-store.ts',
                        '/src/lib/single-flight.ts',
                        '/src/lib/ambiguous-action.ts',
                        // The JSON POST options helper the build substitutes at
                        // ~240 call sites, eager and lazy alike.
                        '/src/lib/json-post-init.ts',
                    ].some((modulePath) => normalizedId.endsWith(modulePath))) {
                        return 'world-authority';
                    }
                    // Group the heavy 3D stack (three.js + three-stdlib + the
                    // @react-three/* renderer + postprocessing) into ONE cacheable
                    // vendor chunk. It's imported only by lazy 3D screens, so it
                    // stays out of the initial bundle; a single shared chunk avoids
                    // re-downloading three across screens and on every app-code deploy.
                    if (
                        normalizedId.includes('node_modules/three') ||
                        normalizedId.includes('node_modules/@react-three/') ||
                        normalizedId.includes('node_modules/postprocessing/')
                    ) {
                        return 'three-vendor';
                    }
                    return undefined;
                }),
            },
        },
    },
    server: {
        // Immutable test previews/results are not source. Watching snapshots
        // while another run removes them can terminate Vite's Windows watcher.
        watch: { ignored: ['**/.playwright-dist-*/**', '**/test-results/**'] },
        port: parseInt(env.DEV_SERVER_PORT || '50891'),
        ...(httpsConfig ? { https: httpsConfig } : {}),
    }
});
