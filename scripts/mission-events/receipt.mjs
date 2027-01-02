// Refresh the event stills and clips after the world, gesture and combat bakes.
// verify-dist already accounts for all tiered field pages and combat motion.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import sources from '../../shinobij.client/art/painted-npcs/sources.json' with { type: 'json' };

export const cast = Object.keys(sources.eventReferences);
export const opponents = [
    'weekly-captain', 'wandering-master', 'wandering-master-rokuro', 'wandering-master-toma',
    'manhunt-deserter', 'cellar-sentry', 'caravan-guard', 'messenger-guard',
];
export const forms = ['holdout-chief-stockade-guard', 'holdout-chief-breach-hammer', 'holdout-chief-powder-fury'];
export const holdout = ['bandit-holdout-tower-down', 'bandit-holdout-wrecked', 'bandit-holdout-ruin'];
export const rift = ['rift-mouth-closing', 'rift-mouth-narrow'];
export const places = [...holdout, ...rift, 'weekly-camp', 'relay-post'];
export const cards = [
    'smuggler-run', 'manhunt', 'infiltration', 'merchant-run', 'sealed-messenger',
    'bandit-holdout', 'rift-surge', 'beast-migration', 'wandering-master', 'weekly-operation',
];
const root = new URL('../../', import.meta.url);
const filesOf = (directory, ids) => ids.map(id => directory + '/' + id);
const paths = [
    ...filesOf('world-figures/v1', [...cast, ...places]),
    ...filesOf('world-figures/gestures', cast),
    'world-figures/cart/cart-robbed',
    'underground/actors/cellar-sentry-idle-v1', 'underground/actors/cellar-sentry-step-v1',
    ...filesOf('portraits', [...opponents, 'holdout-chief']),
    ...filesOf('combat-actors/named', opponents.map(id => id + '-idle')),
    ...filesOf('combat-actors/forms', forms),
    'infiltration/exit', 'infiltration/sight-mark',
    'ui/game-icons/condition-bare-handed', 'ui/game-icons/condition-unbroken',
    ...filesOf('ui/missions', cards),
];

export async function receipt() {
    const files = [];
    for (const path of paths.sort()) {
        const file = 'shinobij.client/public/' + path + '.webp';
        const data = await readFile(new URL(file, root));
        const { width, height } = await sharp(data).metadata();
        const sha256 = createHash('sha256').update(data).digest('hex');
        files.push({ file, width, height, bytes: data.length, sha256 });
    }
    return { totalBytes: files.reduce((sum, f) => sum + f.bytes, 0), files };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const result = await receipt();
    await writeFile(new URL('shinobij.client/art-source/mission-events.json', root), JSON.stringify(result, null, 2) + '\n');
    console.log(result.files.length + ' mission and event assets, ' + result.totalBytes + ' bytes');
}
