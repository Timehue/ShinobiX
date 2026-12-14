import { isHollowHoundEncounterId, type HollowGateHoundKind } from './hollow-gate-contract.js';

// The same encounter must keep its identity on the floor, in either type of
// fight and on a reconnect. Only a quest id can select one of these casts.
export const riftCast = {
    'rift-legacy-echo': ['chalk-witness', 'Chalk Witness', 'rift-boss-legacy-echo', 'The Unremembered'],
    'rift-hollow-stalker': ['briar-seeker', 'Briar Seeker', 'rift-boss-hollow-stalker', 'Hollow Stalker'],
    'rift-beast-warren': ['collar-thief', 'Collar Thief', 'rift-boss-warren-alpha', 'Warren Alpha'],
    'rift-engine-echo': ['drain-tender', 'Drain Tender', 'rift-boss-engine-echo', 'Engine-Echo'],
    'rift-hollow-name': ['husk-dancer', 'Husk Dancer', 'rift-boss-hollow-legacy', 'The Hollowed Name'],
    'rift-mirror-shard': ['rift-sentry', 'Glass Double', 'rift-boss-mirror-shard', 'Mirror-Shard Warden'],
    'rift-gate-heir': ['fourfold-vessel', 'Fourfold Vessel', 'rift-boss-gate-heir', 'Hollow Gate Heir'],
} as const;

export type RiftId = keyof typeof riftCast;
export type RiftCast = typeof riftCast[RiftId];

export function questRift(id?: string | null): RiftId | undefined {
    return id && Object.hasOwn(riftCast, id) ? id as RiftId : undefined;
}

export function riftStandee(cast: RiftCast) {
    return '/portraits/cinematic/side-stories/' + cast[3].toLowerCase().replaceAll(' ', '-') + '.webp';
}

export function riftFoe(id: RiftId, kind: HollowGateHoundKind) {
    const cast = riftCast[id];
    if (kind === 'boss') return { name: cast[3], visual: cast[2], avatarImage: riftStandee(cast) };
    const prefix = kind === 'elite' ? 'Elite ' : kind === 'ambush' ? 'Ambushing ' : '';
    return { name: prefix + cast[1], visual: cast[0], avatarImage: '/underground/' + cast[0] + '-v1.webp' };
}

export function riftDuelArt(id: string, name: string) {
    if (!isHollowHoundEncounterId(id)) return;
    const sentry = name.replace(/^(Ambushing|Elite) /, '').replace(/ [ABC]$/, '');
    for (const cast of Object.values(riftCast)) {
        if (cast[3] === name) return riftStandee(cast);
        if (cast[1] === sentry) return '/underground/' + cast[0] + '-v1.webp';
    }
}
