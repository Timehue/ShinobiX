import { elementalFloorWalkable } from './elemental-dungeon-floor.js';
import { hollowGateSeededRandom } from './hollow-gate-seeded-floor.js';
import type { CompactStoryLedger } from './compact-story.js';
import type { CompactWorldCase } from './compact-world.js';
import { COMPACT_HIDEOUTS, compactHideoutFloor, type CompactClan } from './compact-hideouts.js';

export const COMPACT_LAYOUT = 1;
export const COMPACT_SEED = 'compact-war-compound-v1';
export const COMPACT_RITSU = { id: 'compact-ritsu', name: 'Ritsu' } as const;
export const COMPACT_KUROTO = { id: 'kuroto', name: 'Kuroto', portrait: '/npc-portraits/kuroto.avif' } as const;
export const COMPACT_MIN_LEVEL = 15;
export const COMPACT_ENTRY_SECTOR = 58;
export const COMPACT_DISPOSITIONS = ['question', 'release', 'turn'] as const;
export const COMPACT_CLUE_ROLES = ['who', 'where', 'access'] as const;
export const COMPACT_ROUTES = ['front', 'service'] as const;

export type CompactDisposition = typeof COMPACT_DISPOSITIONS[number];
export type CompactClueRole = typeof COMPACT_CLUE_ROLES[number];
export type CompactRoute = typeof COMPACT_ROUTES[number];
export type CompactAlert = 'quiet' | 'suspicious' | 'lockdown';
export type CompactBattleKind = 'rival' | 'commander';
export type CompactLead = { id: string; role: CompactClueRole; sector: number; landmark: string; action: string; evidence: string };
export type CompactSite = 'watch' | 'bell' | 'commander' | 'exit';
export type CompactRun = {
    id: string; layout: typeof COMPACT_LAYOUT; seed: string; commander: string; clan?: CompactClan;
    route: CompactRoute; pos: number; alert: CompactAlert; patrolStep: number;
    signalled: boolean; bellCut: boolean; defeated: boolean; seen?: number[];
    purpose?: 'outpost' | 'scout' | 'finale' | 'world';
    cycle?: number; cutoff?: number;
};
export type CompactCampaign = {
    schema: 1; revision: number;
    impression?: 'seal' | 'name'; started?: true;
    disposition?: CompactDisposition;
    clues: Partial<Record<CompactClueRole, string>>;
    phase: 'entry' | 'rival' | 'choice' | 'investigation' | 'compound' | 'chapter-intro' | 'chapter-end' | 'decision' | 'complete';
    story?: CompactStoryLedger;
    world?: CompactWorldCase;
    encounter?: { id: string; kind: CompactBattleKind };
    operation?: CompactRun;
    extracted?: { runId: string; at: number; route: CompactRoute };
};
export type CompactCommand =
    | { type: 'cameo'; impression: 'seal' | 'name' }
    | { type: 'begin' }
    | { type: 'choose'; disposition: CompactDisposition }
    | { type: 'inspect'; leadId: string }
    | { type: 'breach'; route: CompactRoute }
    | { type: 'step'; dx: number; dy: number }
    | { type: 'act'; site: 'watch' | 'bell' }
    | { type: 'leave' }
    | { type: 'extract' };
export type CompactInternalCommand =
    | { type: 'battle-started'; kind: CompactBattleKind; id: string }
    | { type: 'battle-ended'; id: string; won: boolean; expired?: boolean };
export type CompactContext = { level: number; sector: number; now: number; runId?: string };
export type CompactResult = { ok: true; state: CompactCampaign; message?: string } | { ok: false; error: string };

export const COMPACT_LEADS: readonly CompactLead[] = [
    { id: 'foreman-copy', role: 'who', sector: 59, landmark: 'Northroad Saddle · a toll post marked with a split flame',
        action: 'Inspect the foreman’s duplicate', evidence: 'Kuroto’s quartermaster signed the order in the name of the Caldera Oath.' },
    { id: 'carter-statement', role: 'who', sector: 60, landmark: 'Ashbrook Hills · an empty wagon with a patched blue cover',
        action: 'Question the waiting carter', evidence: 'The carter names Kuroto and recognizes the Caldera Oath seal.' },
    { id: 'empty-tally', role: 'where', sector: 60, landmark: 'Ashbrook Hills · stones stacked beneath the empty wagon',
        action: 'Compare the delivery tally', evidence: 'The wagons turned back toward the War Compound below Cinder Foothills.' },
    { id: 'cut-tracks', role: 'where', sector: 59, landmark: 'Northroad Saddle · wheel ruts heading into ash instead of grass',
        action: 'Read the broken wheel tracks', evidence: 'The fresh tracks lead toward the War Compound below Cinder Foothills.' },
    { id: 'watch-change', role: 'access', sector: 58, landmark: 'Cinder Foothills · a watch cord knotted twice',
        action: 'Watch the change of guard', evidence: 'The outer passage opens on the second bell. The main entrance is available.' },
    { id: 'ash-latch', role: 'access', sector: 58, landmark: 'Cinder Foothills · a latch beneath the wagon rail',
        action: 'Examine the wagon latch', evidence: 'The main entrance opens from the ash side, even without a contact.' },
];

export const COMPACT_INTRO = {
    cameo: ['An unnamed courier slides two dispatches under the same cup. “One is mine. Don’t open either of them.”',
        'They take the clean copy and leave you with the duplicate. There is a split flame on the wax and a different name in the margin.'],
    opening: '“I’m Ritsu. Caldera Oath courier.” They set an empty ration tin on the table. “A whole convoy has gone missing. Before I tell you whose orders put it on the road, show me you can keep up.”',
    seal: '“Still watching the wax? Good. A seal is a promise, not proof.”',
    name: '“You noticed the changed name. Someone was hoping you wouldn’t.”',
    skipped: '“We haven’t met. But I heard your instructor say you don’t take a sealed order at face value.”',
    boss: 'Kuroto looks past you, toward the empty loading racks. “People eat because I keep the road open.” He plants his feet by the furnace. “Stand too close when the coals turn white and you’ll find out what keeps it open.”',
    aftermath: 'You reach the open air with the duplicate order. Under it is Ritsu’s list of families. Every one of them had been struck off the ration ledger.',
} as const;

export function emptyCompactCampaign(): CompactCampaign {
    return { schema: 1, revision: 0, clues: {}, phase: 'entry' };
}
export function compactCaseReady(state: CompactCampaign): boolean {
    return COMPACT_CLUE_ROLES.every(role => !!state.clues[role]);
}
export function compactServiceAvailable(state: CompactCampaign): boolean {
    return state.disposition === 'turn';
}
export function compactPatrolLane(seed: string, clan: CompactClan = 'caldera'): readonly number[] {
    const floor = compactFloor(clan);
    const r = floor.rooms.card;
    const centre = r.anchor;
    const offset = hollowGateSeededRandom(seed, COMPACT_LAYOUT)() < 0.5 ? 1 : -1;
    return [centre + offset * 2, centre + offset, centre, centre - offset, centre - offset * 2, centre - offset];
}
export function compactFloor(clan: CompactClan = 'caldera') {
    return compactHideoutFloor(clan);
}
export function compactAnchors(clan: CompactClan = 'caldera') {
    const floor = compactFloor(clan);
    return {
        front: floor.rooms.gate.anchor, service: floor.rooms.side.anchor,
        watch: floor.rooms.card.anchor, bell: floor.rooms.beast.anchor,
        commander: floor.rooms.sanctum.anchor, exit: floor.rooms.gate.anchor + 2,
    } as const;
}
export function compactWalkable(run: CompactRun, cell: number) {
    const floor = compactFloor(run.clan);
    return elementalFloorWalkable(floor, cell, true)
        // The service access is isolated in Lockdown; the main corridors remain open.
        && !(run.alert === 'lockdown' && floor.tiles[cell]?.roomId === floor.rooms.side.id
            && floor.tiles[run.pos]?.roomId !== floor.rooms.side.id);
}
export function compactSight(run: CompactRun): number[] {
    const { tiles, width } = compactFloor(run.clan);
    const x = run.pos % width, y = Math.floor(run.pos / width), room = tiles[run.pos]?.roomId;
    return tiles.flatMap((tile, i) => compactWalkable(run, i) &&
        ((room != null && room === tile.roomId) || Math.abs(i % width - x) + Math.abs(Math.floor(i / width) - y) <= 4) ? [i] : []);
}
export function compactPatrolAt(run: CompactRun): number {
    const lane = compactPatrolLane(run.seed, run.clan);
    return lane[run.patrolStep % lane.length]!;
}
export function compactCanInteract(run: CompactRun, site: CompactSite) {
    const target = compactAnchors(run.clan)[site];
    const width = compactFloor(run.clan).width;
    return Math.abs(run.pos % width - target % width) + Math.abs(Math.floor(run.pos / width) - Math.floor(target / width)) <= 1;
}
export function createCompactRun(id: string, clan: CompactClan, route: CompactRoute): CompactRun {
    const def = COMPACT_HIDEOUTS[clan];
    return { id, layout: COMPACT_LAYOUT, seed: def.seed, commander: def.commanderId, ...(clan !== 'caldera' ? { clan } : {}),
        route, pos: compactAnchors(clan)[route], alert: 'quiet', patrolStep: 0,
        signalled: false, bellCut: false, defeated: false };
}
export function applyCompactCommand(state: CompactCampaign, command: CompactCommand | CompactInternalCommand, ctx: CompactContext): CompactResult {
    const refuse = (error: string): CompactResult => ({ ok: false, error });
    const accept = (patch: Partial<CompactCampaign>, message?: string): CompactResult =>
        ({ ok: true, state: { ...state, ...patch, revision: state.revision + 1 }, ...(message ? { message } : {}) });
    if (command.type === 'cameo') {
        if (ctx.level < 1 || ctx.level > 10 || state.started || state.impression) return refuse('This Academy memory is no longer available.');
        return accept({ impression: command.impression }, 'The detail stays with you.');
    }
    if (ctx.level < COMPACT_MIN_LEVEL) return refuse('The first case opens at level 15.');
    if (command.type === 'begin') {
        if (state.phase !== 'entry') return refuse('This case has already begun.');
        return accept({ phase: 'rival', started: true });
    }
    if (command.type === 'battle-started') {
        if (state.operation?.purpose === 'scout' && command.kind === 'commander') return refuse('This is a scouting run. Read the plans instead.');
        if (state.encounter || (command.kind === 'rival' ? state.phase !== 'rival'
            : state.phase !== 'compound' || !state.operation || state.operation.defeated
                || !compactCanInteract(state.operation, 'commander'))) return refuse('You are not at that encounter.');
        return accept({ encounter: { id: command.id, kind: command.kind } });
    }
    if (command.type === 'battle-ended') {
        if (state.encounter?.id !== command.id) return refuse('That encounter is no longer active.');
        if (state.encounter.kind === 'rival') {
            return accept({ encounter: undefined, phase: command.won ? 'choice' : 'rival' },
                command.won ? 'Ritsu lowers their guard. Decide what to do next.' : 'Ritsu will meet you again.');
        }
        if (!state.operation) return refuse('The operation has already ended.');
        if (command.won) {
            return accept({ encounter: undefined, operation: { ...state.operation, defeated: true } },
                `${COMPACT_HIDEOUTS[state.operation.clan ?? 'caldera'].commander} is down. It only counts when you reach the exit.`);
        }
        if (command.expired) {
            return accept({ encounter: undefined, operation: { ...state.operation, pos: compactAnchors(state.operation.clan).front } },
                'The old fight ended. You are back at the safe entrance with your intel intact.');
        }
        return accept({ encounter: undefined, operation: undefined, phase: 'investigation' },
            'The breach ended. Re-enter from the briefing; your intel is intact.');
    }
    if (state.encounter) return refuse('Finish the encounter first.');
    if (command.type === 'choose') {
        if (state.phase !== 'choice') return refuse('There is no pending decision.');
        const clues = { ...state.clues };
        if (command.disposition !== 'release') clues.who = 'ritsu-testimony';
        return accept({ disposition: command.disposition, clues, phase: 'investigation' },
            command.disposition === 'turn' ? 'Ritsu tells you how to use the service stair.'
                : command.disposition === 'release' ? 'Ritsu leaves without naming the commander. The board has other witnesses.'
                    : 'Ritsu names Kuroto. You will need another source for the location and entrance.');
    }
    if (command.type === 'inspect') {
        if (state.phase !== 'investigation') return refuse('There is no open investigation.');
        const lead = COMPACT_LEADS.find(item => item.id === command.leadId);
        if (!lead || lead.sector !== ctx.sector) return refuse('That lead can only be checked at its named site.');
        if (state.clues[lead.role]) return refuse('You already confirmed that lead.');
        return accept({ clues: { ...state.clues, [lead.role]: lead.id } }, lead.evidence);
    }
    if (command.type === 'breach') {
        if (state.phase !== 'investigation' || !compactCaseReady(state) || !ctx.runId || ctx.sector !== COMPACT_ENTRY_SECTOR)
            return refuse('Confirm all three clues and go to Cinder Foothills.');
        if (command.route === 'service' && !compactServiceAvailable(state)) return refuse('You do not know the service stair.');
        return accept({ phase: 'compound', operation: createCompactRun(ctx.runId, 'caldera', command.route) },
            command.route === 'front' ? 'The watch crosses the front passage.' : 'The service stair opens on the far side of the watch.');
    }
    const run = state.operation;
    if (state.phase !== 'compound' || !run) return refuse('There is no active operation.');
    if (command.type === 'leave') return accept({ phase: 'investigation', operation: undefined }, 'You withdrew with your intel.');
    if (command.type === 'extract') {
        if (!run.defeated || !compactCanInteract(run, 'exit')) return refuse('Defeat Kuroto and reach the extraction stair.');
        return accept({ phase: 'complete', operation: undefined, extracted: { runId: run.id, at: ctx.now, route: run.route } });
    }
    if (command.type === 'act') {
        if (!compactCanInteract(run, command.site)) return refuse('Move closer.');
        if (command.site === 'watch') {
            if (run.signalled) return refuse('You have already read the guard’s signal.');
            return accept({ operation: { ...run, signalled: true } }, COMPACT_HIDEOUTS[run.clan ?? 'caldera'].watchLine);
        }
        if (run.bellCut) return refuse('The bell line is already cut.');
        return accept({ operation: { ...run, bellCut: true, alert: run.alert === 'lockdown' ? 'suspicious' : 'quiet' } },
            COMPACT_HIDEOUTS[run.clan ?? 'caldera'].bellLine);
    }
    if (command.type !== 'step' || !Number.isInteger(command.dx) || !Number.isInteger(command.dy) || Math.abs(command.dx) + Math.abs(command.dy) !== 1)
        return refuse('Choose a neighbouring tile.');
    const floor = compactFloor(run.clan);
    const x = run.pos % floor.width + command.dx, y = Math.floor(run.pos / floor.width) + command.dy;
    const pos = y * floor.width + x;
    if (x < 0 || y < 0 || x >= floor.width || y >= floor.height || !compactWalkable(run, pos))
        return refuse('That way is blocked.');
    const next = { ...run, pos, patrolStep: run.patrolStep + 1 };
    if (!run.signalled && !run.defeated && (pos === compactPatrolAt(run) || pos === compactPatrolAt(next))) {
        next.alert = run.alert === 'quiet' ? 'suspicious' : 'lockdown';
    }
    next.seen = [...new Set([...(run.seen ?? []), ...compactSight(run), ...compactSight(next)])];
    return accept({ operation: next }, next.alert === run.alert ? undefined :
        next.alert === 'lockdown' ? 'A guard rang the bell. The service stair closes; the main route is still open.' : 'The patrol saw movement. The compound is suspicious.');
}
