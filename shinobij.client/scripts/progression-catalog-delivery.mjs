import { packStaticCatalog, packStaticCatalogLiteral, staticCatalogValue } from './pack-static-catalog.mjs';
import { packWarfrontOrigins } from './pack-warfront-origins.mjs';
import { packCastSockets, packPetMeasurements } from './pack-pet-measurements.mjs';

/** Keep identical synchronous data in app and worker builds without duplicating
 * the full literal payload. The authoritative source registry stays readable. */
export function progressionCatalogDelivery(supportCards, petPool, rigRevisions) {
    return {
        name: 'progression-catalog-delivery',
        apply: 'build',
        enforce: 'pre',
        transform(source, id) {
            const file = id.split('?')[0].replace(/\\/g, '/');
            // Use the evaluated map so historical overrides and spread order
            // survive packing. The derived model URLs still use the same suffixes.
            if (rigRevisions && file.endsWith('/src/lib/pet-proper-animation-assets.ts')) {
                return { code: packStaticCatalog(source, 'REPAIRED_RIG_REVISIONS', rigRevisions), map: null };
            }
            if (petPool && file.endsWith('/src/data/pet-pool.ts')) {
                const flavor = staticCatalogValue(source, 'wildPetFlavor');
                const kits = packStaticCatalogLiteral(source, 'mythicTemplates');
                return { code: packStaticCatalog(kits, 'speciesDescriptions', petPool.map(pet => flavor[pet.name] ?? null)), map: null };
            }
            if (file.endsWith('/shared/wanderer-roster.ts')) return { code: packStaticCatalogLiteral(source, 'WANDERER_ARCHETYPES'), map: null };
            if (file.endsWith('/shared/pet-ability-progression.ts')) return { code: packStaticCatalogLiteral(source, 'SPECIES_ABILITIES'), map: null };
            if (file.endsWith('/shared/pet-tactics-catalog.ts')) return { code: packStaticCatalogLiteral(source, 'PET_TACTICS_IDENTITIES'), map: null };
            if (file.endsWith('/shared/pet-tactics-kits.ts')) return { code: packStaticCatalogLiteral(source, 'PET_TACTICS_KITS'), map: null };
            if (file.endsWith('/shared/chronicle-painted-art.ts')) return { code: packStaticCatalogLiteral(packStaticCatalogLiteral(source, 'CHRONICLE_PAINTED_ART'), 'CHRONICLE_PAINTED_FIGURES'), map: null };
            // Keep the expansion's repeated stat fields out of the runtime budget.
            if (file.endsWith('/shared/chronicle-expansion-monsters.ts')) return { code: packStaticCatalogLiteral(source, 'CHRONICLE_COMMON_EXPANSION'), map: null };
            if (file.endsWith('/shared/chronicle-village-monsters.ts')) return { code: packStaticCatalogLiteral(source, 'rosters'), map: null };
            if (file.endsWith('/shared/tile-cards.ts')) return { code: packStaticCatalogLiteral(source, 'shinobiTileCards'), map: null };
            if (file.endsWith('/shared/chronicle-duel.ts')) {
                const code = packStaticCatalogLiteral(source, 'REVIEWED_MONSTER_EFFECTS');
                return { code: supportCards ? packStaticCatalog(code, 'SUPPORT_CARDS', supportCards) : code, map: null };
            }
            if (file.endsWith('/src/data/story-reckonings.ts')) return { code: packStaticCatalogLiteral(source, 'storyReckonings'), map: null };
            if (file.endsWith('/shared/story-card-sources.ts')) return { code: packStaticCatalogLiteral(source, 'CHRONICLE_STORY_SOURCES'), map: null };
            if (file.endsWith('/shared/clan-exchange-catalog.ts')) return { code: packStaticCatalogLiteral(source, 'CLAN_EXCHANGE_ITEMS'), map: null };
            // Plain eager technique prose gzips better than the binary payload.
            // Compact these on-demand catalogs instead to fund its raw bytes.
            if (file.endsWith('/src/lib/pet-tutorial.ts')) return { code: packStaticCatalogLiteral(source, 'PET_TUTORIAL_LESSONS'), map: null };
            if (file.endsWith('/src/lib/legacy-rumors.ts')) return { code: packStaticCatalogLiteral(source, 'RUMORS'), map: null };
            if (file.endsWith('/src/lib/pet-portrait-assets.generated.ts')) {
            // Compact generators share the URL prefix. Pack their revision
            // literal and leave the path builder to run in the client.
            const table = /^\s*const revisions\s*=/m.test(source) ? 'revisions' : 'PET_SCENIC_PORTRAITS';
            return { code: packStaticCatalogLiteral(source, table), map: null };
        }
            if (file.endsWith('/src/generated/pet-travel.ts')) return { code: packPetMeasurements(source, ['PET_TRAVEL_MS', 'PET_FIELD_CONTACTS']), map: null };
            if (file.endsWith('/src/generated/pet-field-strikes.ts')) return { code: packPetMeasurements(source, ['PET_FIELD_STRIKES']), map: null };
            if (file.endsWith('/src/generated/pet-warfront-cast.ts')) return { code: packWarfrontOrigins(source), map: null };
            if (file.endsWith('/src/generated/pet-atlas-pivots.ts')) return { code: packPetMeasurements(source, ['PET_ATLAS_PIVOTS'], 128), map: null };
            if (file.endsWith('/src/generated/pet-cast-sockets.ts')) return { code: packCastSockets(source), map: null };
            if (file.endsWith('/src/generated/pet-landing-range.ts')) return { code: packStaticCatalogLiteral(source, 'PET_LANDING_RANGE'), map: null };
            if (file.endsWith('/src/generated/pet-pose-cast.ts')) return { code: packStaticCatalogLiteral(source, 'PET_IDLE_MOUTH'), map: null };
            if (file.endsWith('/src/generated/pet-windup-bounds.ts')) {
                const bounds = ['PET_WINDUP_BOUNDS', 'PET_CONTACT_DEPTH', 'PET_RUSH_OUTLINE'];
                // The sparse lift table holds one number per form. The other
                // three tables use measured rows with a shared order.
                const measured = packPetMeasurements(source, bounds, 100);
                const code = /\bconst\s+PET_RUSH_LIFT\b/.test(source)
                    ? packStaticCatalogLiteral(measured, 'PET_RUSH_LIFT') : measured;
                return { code, map: null };
            }
            if (file.endsWith('/shared/pet-showdown-kits.ts')) return { code: packStaticCatalogLiteral(source, 'SHOWDOWN_KIT_OVERRIDES'), map: null };
            // The five kit tables share the existing synchronous catalog decoder.
            // Keep the move builders and their fallback order intact.
            if (file.endsWith('/src/lib/pet-balance.ts')) {
                const kits = ['elementalSpecialByRarityElement', 'signatureByRarityElement', 'flagshipSignatureByName',
                    'ARCHETYPE_KIT', 'mythicMechByName'];
                return { code: kits.reduce(packStaticCatalogLiteral, source), map: null };
            }
            if (file.endsWith('/src/data/pet-elements.ts')) return { code: packStaticCatalogLiteral(source, 'petElementByName'), map: null };
            if (file.endsWith('/src/generated/pet-preview-fit.ts')) return { code: packPetMeasurements(source, ['PET_PREVIEW_FIT']), map: null };
            if (file.endsWith('/shared/pet-element-history.ts')) {
                return { code: ['names', 'original', 'formerArts'].reduce(packStaticCatalogLiteral, source), map: null };
            }
            if (file.endsWith('/src/generated/pet-warfront-lod-manifest.ts')) return { code: packStaticCatalogLiteral(source, 'modelRows'), map: null };
            if (file.endsWith('/src/data/legacy-jutsu.ts')) return { code: packStaticCatalogLiteral(source, 'ROWS'), map: null };
        },
    };
}
