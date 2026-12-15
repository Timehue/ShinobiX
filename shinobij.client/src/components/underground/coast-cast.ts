/** Regional uniforms for the Coast. A reinforcement wears its own
 * detail's colours even during the champion fight. */
const units: Record<string, Record<string, string>> = {
    'relay-ford': {
        courier: 'pouch-runner', 'lookout-1': 'reed-scout', 'lookout-2': 'ford-warden', escort: 'reed-scout',
        hazard: 'reed-scout', convoy: 'ford-warden', 'ford-ambush': 'reed-scout', 'ford-wardens': 'ford-warden', support: 'ford-warden',
    },
    'emptied-garrison': {
        'breach-sentry': 'breach-sentry', 'muster-1': 'wall-scout', 'muster-2': 'keep-guard', gatehouse: 'keep-guard',
        hazard: 'breach-sentry', barracks: 'keep-guard', 'stair-archers': 'wall-scout', 'keep-guard': 'keep-guard', support: 'wall-scout',
    },
    'antler-run': {
        poacher: 'stag-scout', 'camp-1': 'stag-scout', 'camp-2': 'stag-scout', 'shrine-keepers': 'stag-guard',
        hazard: 'stag-scout', 'shrine-guard': 'stag-guard', 'wash-raiders': 'stag-scout', 'wash-wardens': 'stag-guard', support: 'stag-scout',
    },
    'horned-rim-climb': {
        'rope-runner': 'rope-runner', 'scree-1': 'rim-scout', 'scree-2': 'rim-guard', riggers: 'rope-runner',
        hazard: 'rope-runner', ledge: 'rope-runner', 'rim-archers': 'rim-scout', 'rim-guard': 'rim-guard', support: 'rim-scout',
    },
    'keelroot-descent': {
        lantern: 'lamp-bearer', 'roots-1': 'stag-scout', 'roots-2': 'lamp-bearer', 'hollow-keepers': 'hollow-acolyte',
        hazard: 'lamp-bearer', hollow: 'hollow-acolyte', 'saddle-blades': 'trail-stalker', 'saddle-guard': 'hollow-acolyte', support: 'lamp-bearer',
    },
    'shattered-standard': {
        bearer: 'standard-bearer', 'seam-1': 'wall-scout', 'seam-2': 'broken-line', escort: 'broken-line',
        hazard: 'broken-line', breach: 'broken-line', 'muster-archers': 'wall-scout', 'muster-blades': 'broken-line', support: 'standard-bearer',
    },
    'nameless-hunt': {
        ringer: 'bell-ringer', 'pack-1': 'pack-keeper', 'pack-2': 'trail-stalker', witnesses: 'trail-stalker',
        hazard: 'pack-keeper', verge: 'trail-stalker', 'den-keepers': 'bell-ringer', 'den-hounds': 'pack-keeper', support: 'trail-stalker',
    },
    'black-covenant': {
        oath: 'oath-runner', 'sworn-1': 'pool-keeper', 'sworn-2': 'pool-keeper', 'pool-keepers': 'pool-keeper',
        hazard: 'pool-keeper', shelf: 'pool-keeper', 'sky-blades': 'pool-keeper', 'sky-guard': 'pool-keeper', support: 'oath-runner',
    },
    'throne-of-exiles': {
        stair: 'throne-guard', 'cistern-1': 'wall-scout', 'cistern-2': 'throne-guard', 'roll-keepers': 'roll-keeper',
        hazard: 'throne-guard', wall: 'wall-scout', 'hall-wardens': 'roll-keeper', 'hall-champions': 'throne-guard', support: 'throne-guard',
    },
};

export const coastCrews = new Set(['coast-hagino', 'coast-outrider',
    ...Object.values(units).flatMap(detail => Object.values(detail).map(actor => 'coast-' + actor)),
]);

export function coastActor(expedition: string, key: string, support = false) {
    if (key === 'freight-escort') return 'coast-outrider';
    if (key === 'champion' && !support) return 'coast-boss-' + expedition;
    const actor = units[expedition]?.[support ? 'support' : key];
    return actor && 'coast-' + actor;
}
