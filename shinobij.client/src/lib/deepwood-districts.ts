import type { DistrictPainting } from './painted-districts';
import { gorgeviewPlateau } from './gorgeview-plateau';
import { canopyHeights } from './canopy-heights';
import { cliffsideDeepwood } from './cliffside-deepwood';
import { headlandWoods } from './headland-woods';
import { fernTerraces } from './fern-terraces';
import { ashenLeafGates } from './ashen-leaf-gates';

// Each independently reversible sector owns its entry. Empty entries use the ordinary floor.
const trials: readonly (DistrictPainting | undefined)[] = [
    gorgeviewPlateau, canopyHeights, cliffsideDeepwood, headlandWoods, fernTerraces, ashenLeafGates,
];
export const deepwoodDistricts = trials.filter((scene):scene is DistrictPainting=>scene!==undefined);
