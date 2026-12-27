import type { GatherFamily, ResourceNode, ResourceNodeLevel } from './resource-nodes.js';
import type { ResourceActivity } from './resource-gathering.js';
import { coastRegionOf } from './world-maps.js';

/** A natural node has its own map marker and no landmark panel. */
export type CoastResourceNode = ResourceNode & { siteId: string | null };

/** Reviewed work surfaces on the admitted coast floors. Keep these IDs stable for saved attempts. */
const placements: readonly [string, string, ResourceActivity, number, number, number, ResourceNodeLevel, GatherFamily, string | null][] = [
    ['slip-shoal', 'Slip-side shoal', 'fishing', 101, 85, 84, 1, 'gather-river-fish', 'saltstair-dock-101'],
    ['wrack-fibre', 'Wrack-line fibre', 'harvesting', 102, 56, 44, 1, 'gather-binding-fiber', 'saltstair-harvest-102'],
    ['splitstone', 'Splitstone outcrop', 'mining', 103, 39, 27, 1, 'gather-iron-sand', 'saltstair-mine-103'],
    ['needle-shoal', 'Needle Shoal rock pool', 'fishing', 104, 128, 116, 1, 'gather-river-fish', 'saltstair-fish-104'],
    ['bank-herbs', 'Bank herbs', 'harvesting', 106, 110, 98, 1, 'gather-field-herb', 'saltstair-harvest-106'],
    ['hound-trace-fibre', 'Hound Trace brambles', 'harvesting', 109, 110, 122, 1, 'gather-binding-fiber', null],
    ['high-sill-iron', 'High Sill iron ledge', 'mining', 110, 19, 7, 1, 'gather-iron-sand', null],
    ['brine-steps-shoal', 'Brine Steps shallows', 'fishing', 111, 110, 109, 1, 'gather-river-fish', null],
    ['sedge', 'Sedge bed', 'harvesting', 112, 51, 39, 1, 'gather-binding-fiber', 'brackwater-harvest-112'],
    ['glasswake-iron', 'Glasswake iron seam', 'mining', 114, 113, 101, 1, 'gather-iron-sand', 'brackwater-outcrop-114'],
    ['pitchwood-lashings', 'Tide-washed spar lashings', 'harvesting', 115, 68, 56, 1, 'gather-binding-fiber', 'brackwater-harvest-115'],
    ['quay-fish', 'Quayside shoal', 'fishing', 116, 63, 51, 1, 'gather-river-fish', 'brackwater-dock-116'],
    ['sounding-pool', 'Sounding pool shoal', 'fishing', 117, 88, 76, 1, 'gather-river-fish', 'brackwater-fish-117'],
    ['reedwatch-iron', 'Reedwatch shale ledge', 'mining', 118, 20, 8, 1, 'gather-iron-sand', null],
    ['witness-cedar-herbs', 'Witness Cedar understory', 'harvesting', 122, 86, 87, 4, 'gather-field-herb', null],
    ['cedar-bast', 'Split cedar bast', 'harvesting', 123, 53, 41, 4, 'gather-binding-fiber', 'briarwood-harvest-123'],
    ['sunken-record-iron', 'Sunken Record iron ledge', 'mining', 124, 61, 62, 4, 'gather-iron-sand', null],
    ['thorn-fibre', 'Thorn Brake fibre', 'harvesting', 125, 90, 78, 4, 'gather-binding-fiber', 'briarwood-harvest-125'],
    ['stillfang', 'Stillfang bank', 'fishing', 127, 76, 64, 4, 'gather-river-fish', 'briarwood-fish-127'],
    ['broken-collar-iron', 'Broken Collar outcrop', 'mining', 128, 55, 43, 4, 'gather-iron-sand', 'briarwood-outcrop-128'],
    ['foldwood-pool', 'Foldwood bank pool', 'fishing', 129, 122, 121, 4, 'gather-river-fish', null],
    ['horned-rim-herbs', 'Horned Rim herbs', 'harvesting', 131, 97, 109, 4, 'gather-field-herb', null],
    ['garrison-ascent-iron', 'Ascent iron seam', 'mining', 132, 32, 33, 4, 'gather-iron-sand', null],
    ['whitevein', 'Whitevein outcrop', 'mining', 133, 54, 42, 4, 'gather-iron-sand', 'whitecrown-outcrop-133'],
    ['wind-register-iron', 'Wind Register iron ledge', 'mining', 134, 27, 15, 1, 'gather-iron-sand', null],
    ['tarn', 'Open tarn water', 'fishing', 135, 79, 67, 4, 'gather-river-fish', 'whitecrown-fish-135'],
    ['cinder-assay-pool', 'Cinder Assay shallows', 'fishing', 136, 118, 119, 1, 'gather-river-fish', null],
    ['listening-saddle-herbs', 'Listening Saddle herbs', 'harvesting', 137, 112, 111, 4, 'gather-field-herb', null],
    ['rime-gate-fibre', 'Rime Gate brambles', 'harvesting', 138, 93, 105, 1, 'gather-binding-fiber', null],
    ['split-needle', 'Split Needle seam', 'mining', 139, 78, 66, 4, 'gather-iron-sand', 'whitecrown-outcrop-139'],
    ['sillward-pool', 'Sillward meltwater pool', 'fishing', 140, 109, 121, 4, 'gather-river-fish', null],
    ['bellroot-herbs', 'Bellroot Verge herbs', 'harvesting', 141, 124, 125, 7, 'gather-field-herb', null],
    ['windroot', 'Windroot herbs', 'harvesting', 142, 66, 54, 7, 'gather-field-herb', 'hushcrown-harvest-142'],
    ['silver-outcrop', 'Silver outcrop', 'mining', 143, 65, 53, 7, 'gather-iron-sand', 'hushcrown-mine-143'],
    ['root-pool', 'Root-sheltered pool', 'fishing', 145, 78, 66, 7, 'gather-river-fish', 'hushcrown-fish-145'],
    ['windfast-iron', 'Windfast iron ledge', 'mining', 146, 45, 33, 7, 'gather-iron-sand', null],
    ['keelroot-pool', 'Keelroot pool', 'fishing', 147, 122, 121, 7, 'gather-river-fish', null],
    ['unheard-march-fibre', 'Marchbank fibre', 'harvesting', 149, 42, 30, 7, 'gather-binding-fiber', null],
    // Skysplit trees (2026-12 woodcutting). Each target is a blocked cell with a
    // tree painted on it, checked by eye against the sector painting, and is
    // worked from the open ground just below it. Whitecrown is bare rock and has
    // none. APPEND ONLY.
    ['slipway-thicket', 'Slipway thicket oak', 'woodcutting', 101, 71, 59, 1, 'gather-timber', null],
    ['salt-road-oak', 'Salt Road scrub oak', 'woodcutting', 105, 107, 95, 1, 'gather-timber', null],
    ['hound-trace-oak', 'Hound Trace scrub oak', 'woodcutting', 109, 34, 22, 1, 'gather-timber', null],
    ['brine-steps-fir', 'Brine Steps fir', 'woodcutting', 111, 33, 21, 1, 'gather-timber', null],
    ['glasswake-pine', 'Glasswake shore pine', 'woodcutting', 114, 28, 16, 1, 'gather-timber', null],
    ['sounding-fir', 'Sounding Pool fir', 'woodcutting', 117, 58, 46, 1, 'gather-timber', null],
    ['reedwatch-fir', 'Reedwatch fir', 'woodcutting', 119, 23, 11, 1, 'gather-timber', null],
    ['briar-gate-cedar', 'Briar Gate cedar', 'woodcutting', 121, 93, 81, 4, 'gather-timber', null],
    ['sunken-record-birch', 'Sunken Record birch', 'woodcutting', 124, 40, 28, 4, 'gather-timber', null],
    ['stillfang-deadwood', 'Stillfang deadwood', 'woodcutting', 127, 50, 38, 4, 'gather-timber', null],
    ['foldwood-cedar', 'Foldwood cedar', 'woodcutting', 129, 42, 30, 4, 'gather-timber', null],
    ['bellroot-fir', 'Bellroot elder fir', 'woodcutting', 141, 94, 82, 7, 'gather-timber', null],
    ['hushcrown-fir', 'Hushcrown elder fir', 'woodcutting', 144, 56, 44, 7, 'gather-timber', null],
    ['keelroot-fir', 'Keelroot elder fir', 'woodcutting', 147, 81, 69, 7, 'gather-timber', null],
    ['marchbank-fir', 'Marchbank elder fir', 'woodcutting', 149, 98, 86, 7, 'gather-timber', null],
];

export const COAST_RESOURCE_NODES = placements.map(([slug, name, activity, sector, approach, target, difficulty, family, siteId]): CoastResourceNode => ({
    id: 'coast-resource-' + slug, name, activity, sector, approach, target, difficulty, family, siteId,
    layoutVersion: 'hushstone-saltstair-v1',
    ceiling: activity === 'harvesting' ? 0 : difficulty === 1 ? 1 : difficulty === 4 ? 2 : 3,
    ...(activity === 'mining' && (slug === 'whitevein' || slug === 'split-needle') ? { trace: 'gather-rime-crystal' as const } : {}),
    ...(activity === 'harvesting' && difficulty >= 4 && coastRegionOf(sector) !== 4 ? { trace: 'gather-heartwood-bark' as const } : {}),
    // As on the mainland: any tree above level 1 may shed Heartwood Bark.
    ...(activity === 'woodcutting' && difficulty >= 4 ? { trace: 'gather-heartwood-bark' as const } : {}),
}));
