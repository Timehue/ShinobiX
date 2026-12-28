import { hollowGateWandererDistance, hollowGateWandererFriendly, type HollowGateWanderer } from '../../../shared/hollow-gate-wanderers';
import { nextPursuitBeat } from '../../../shared/hollow-pursuit';

// Read only the shared clock and active effects. A single beat from an
// older run cannot tell us how many more steps that beat will last.
export function patrolForecast(watch: HollowGateWanderer) {
    const { pursuit, beatStep, beat, sluices, device } = watch;
    if (!pursuit || beatStep == null || !beat || nextPursuitBeat(pursuit, beatStep) !== beat) return [];
    const length = pursuit === 'tide' || pursuit === 'abyss' ? 6 : 4;
    let shield = device?.region === 'abyss' ? device.remaining : 0;
    return Array.from({ length }, (_, i) => {
        const next = nextPursuitBeat(pursuit, beatStep + i);
        if (i < (sluices?.current ?? 0)) return 'Push';
        if (next === 'Surge' && shield > 0) { shield--; return 'Shield'; }
        return next === 'Low water' ? 'Low' : next === 'High water' ? 'High' : next;
    });
}

type Reading = { intent: 'hunt' | 'return'; subtitle: string; target?: number };

/** Interpret the last confirmed move. A chart reveals terrain, but only a
 * hunter in the light can identify a decoy, a nest or a footprint. The
 * clock on the briefing is public even before the first patrol appears. */
export function readRiftPatrol(roster: readonly HollowGateWanderer[], lit: ReadonlySet<number>, player: number, width: number) {
    const hunters = roster.filter(n => !n.spent && !hollowGateWandererFriendly(n) && n.pursuit);
    const watch = hunters[0];
    const local = hunters.filter(n => lit.has(n.tile));
    const pursuing = local.find(n => n.hunting);
    const readings = new Map<number, Reading>();
    let cue = '', footprint: number | undefined;
    switch (watch?.pursuit) {
        case 'echo': {
            const last = player - (pursuing?.stride ?? 0);
            if (lit.has(last) && hollowGateWandererDistance(last, player, width) === 1) footprint = last;
            if (local.length) cue = pursuing ? 'Turn to lose the trail' : 'They follow footsteps';
            for (const n of local) if (n.hunting) readings.set(n.tile, { intent: 'hunt', subtitle: 'Tracking your steps', target: footprint });
            break;
        }
        case 'stalker':
            if (local.length) cue = pursuing ? 'Break their sightline' : 'Use corners for cover';
            for (const n of local) if (n.hunting) readings.set(n.tile, { intent: 'hunt', subtitle: 'Spotted you' });
            break;
        case 'nest':
            if (local.length) cue = 'Nest reach · 4 tiles';
            for (const n of local) {
                if (n.hunting) readings.set(n.tile, { intent: 'hunt', subtitle: 'Nest disturbed' });
                else if (hollowGateWandererDistance(n.origin, player, width) > 4) {
                    readings.set(n.tile, { intent: 'return', subtitle: n.tile === n.origin ? 'Asleep' : 'Returning to nest',
                        target: lit.has(n.origin) ? n.origin : undefined });
                }
            }
            break;
        case 'falseName':
            if (local.length) cue = pursuing ? 'Decoys can still fight' : 'Watch who follows';
            // A lone idle hunter could simply be out of range. Wait for the
            // true pursuit to be visible before identifying its doubles.
            if (pursuing) for (const n of local) readings.set(n.tile, n === pursuing
                ? { intent: 'hunt', subtitle: 'Sworn hunter' } : { intent: 'return', subtitle: 'Hostile decoy' });
            break;
        case 'mirror':
        case 'engine':
        case 'abyss':
            if (watch.beat) cue = watch.beat === 'Reflect' ? 'Patrols mirror you next'
                : watch.beat === 'Locked' || watch.beat === 'Still' ? 'Patrols hold next'
                : watch.beat === 'Advance' ? 'Patrols advance next' : watch.beat + ' next';
            for (const n of local) {
                if (watch.beat === 'Locked' || watch.beat === 'Still')
                    readings.set(n.tile, { intent: 'return', subtitle: 'Holding position' });
                else if (watch.beat === 'Reflect')
                    readings.set(n.tile, { intent: 'hunt', subtitle: 'Mirrors your step' });
                else if (watch.beat === 'Ebb')
                    readings.set(n.tile, { intent: 'return', subtitle: 'Drifting' });
            }
    }
    return { cue, readings, footprint };
}
