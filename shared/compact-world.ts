import {
    compactCanExtract, createCompactRun, type CompactDisposition,
    type CompactCampaign, type CompactClueRole, type CompactContext, type CompactLead, type CompactResult, type CompactRoute,
} from './compact-case.js';
import { COMPACT_CLANS, COMPACT_HIDEOUTS, type CompactClan } from './compact-hideouts.js';
import { COMPACT_CHECKPOINT_SECTOR } from './compact-entry.js';

export const COMPACT_WEEK_MS = 7 * 86_400_000;
const MONDAY_UTC = Date.UTC(1970, 0, 5);
export const COMPACT_WORLD_KEY = 'compact:world:v1';
export const COMPACT_WORLD_ROLES = ['who', 'where', 'access'] as const;
export type CompactSupport = CompactClan | 'undermine';
export type CompactReview = {
    cycle: number; winner: CompactClan; previous: CompactClan;
    reason: 'no-extraction' | 'more-support' | 'longest-out' | 'stable-order';
};
export type CompactWorldCycle = {
    version: 1; cycle: number; ruler: CompactClan; lastRuled: Partial<Record<CompactClan, number>>;
    support: Record<CompactClan, number>; qualifyingExtractions: number; reviews: CompactReview[];
};
export type CompactWorldReceipt = {
    operationId: string; cycle: number; extractedAt: number; support: CompactSupport;
    counted: boolean; reason: 'counted' | 'already-counted' | 'after-cutoff';
};
export type CompactWorldCase = {
    cycle: number; ruler: CompactClan; clues: Partial<Record<CompactClueRole, string>>;
    influencedCycle?: number; receipt?: CompactWorldReceipt;
    contact?: 'pending' | CompactDisposition; aidSpent?: true;
    rivalTip?: 'ally' | 'truce' | 'bait' | 'checked';
};
export type CompactWorldCommand = { type: 'world-brief' } | { type: 'world-inspect'; leadId: string }
    | { type: 'world-decide'; disposition: CompactDisposition }
    | { type: 'world-rival'; verify?: true }
    | { type: 'world-breach'; route: CompactRoute; handover?: true } | { type: 'world-extract'; support: CompactSupport };

export type CompactCheckpoint = { ruler: CompactClan; cycle: number; serverNow: number };
export const COMPACT_CHECKPOINT_WATCH = {
    caldera: {
        title: 'Oath watch',
        sight: 'The Oath guard checks the dispatch cords and stacks red-sealed orders.',
        bait: 'The empty wagons took the lime road. Look for a gate with two red cords.',
        tell: 'The log marks the lime road washed out. It lists fresh axle tracks behind the Cinder Foothills watch.',
    },
    iron: {
        title: 'Freight inspection',
        sight: 'Iron Seal inspectors mark each wagon plate and lower the beam between shipments.',
        bait: 'The freight lift moved downriver. Follow the wagon with the square iron stamp.',
        tell: 'The current dispatch has a round seal, not square. The load went up to the Emberspine freight ledge.',
    },
    census: {
        title: 'Witness register',
        sight: 'Census record keepers cross off names under a steady lantern as travelers pass.',
        bait: 'A swaying lantern points to the witness door. Look in the next ravine.',
        tell: 'The tally matches the shadow of a steady lamp at Lantern Vigil. The swaying lamp is a false marker.',
    },
} as const satisfies Record<CompactClan, { title: string; sight: string; bait: string; tell: string }>;

export function compactCheckpoint(value: CompactWorldCycle | null | undefined, now: number): CompactCheckpoint {
    const { ruler, cycle } = advanceCompactCycle(value, now);
    return { ruler, cycle, serverNow: now };
}

export function compactCycleOf(now: number): number {
    return Math.floor((now - MONDAY_UTC) / COMPACT_WEEK_MS);
}
export function compactCutoff(cycle: number): number {
    return MONDAY_UTC + (cycle + 1) * COMPACT_WEEK_MS;
}
export function emptyCompactCycle(cycle: number, ruler: CompactClan = 'caldera', lastRuled: CompactWorldCycle['lastRuled'] = { [ruler]: cycle },
    reviews: CompactReview[] = []): CompactWorldCycle {
    return { version: 1, cycle, ruler, lastRuled, support: { caldera: 0, iron: 0, census: 0 }, qualifyingExtractions: 0, reviews };
}
export function compactSuccessor(state: CompactWorldCycle) {
    const [first, second] = COMPACT_CLANS.filter(clan => clan !== state.ruler).sort((a, b) =>
        state.support[b] - state.support[a] || (state.lastRuled[a] ?? -1) - (state.lastRuled[b] ?? -1)
            || COMPACT_CLANS.indexOf(a) - COMPACT_CLANS.indexOf(b)) as [CompactClan, CompactClan];
    const reason = state.support[first] !== state.support[second] ? 'more-support' as const
        : (state.lastRuled[first] ?? -1) !== (state.lastRuled[second] ?? -1) ? 'longest-out' as const : 'stable-order' as const;
    return { clan: first, reason };
}
export function advanceCompactCycle(value: CompactWorldCycle | null | undefined, now: number): CompactWorldCycle {
    const cycle = compactCycleOf(now);
    if (!value) return emptyCompactCycle(cycle);
    if (cycle <= value.cycle) return value;
    const successor = compactSuccessor(value);
    const previous = value.ruler;
    const winner = value.qualifyingExtractions ? successor.clan : previous;
    const lastRuled = { ...value.lastRuled, [previous]: value.cycle, [winner]: cycle };
    const review: CompactReview = { cycle: value.cycle, winner, previous,
        reason: value.qualifyingExtractions ? successor.reason : 'no-extraction' };
    const reviews = [...value.reviews, review].slice(-8);
    // Long periods without players must not cause an unbounded catch-up loop.
    for (let week = Math.max(value.cycle + 1, cycle - 8); week < cycle; week++) {
        reviews.push({ cycle: week, previous: winner, winner, reason: 'no-extraction' });
    }
    return emptyCompactCycle(cycle, winner, lastRuled, reviews.slice(-8));
}

// Each role has two independent sources. One clue never stands for two roles;
// the cycle determines the ruler and routes, not the templates’ availability.
const WORLD_LEADS: Readonly<Record<CompactClan, readonly CompactLead[]>> = {
    caldera: [
        { id: 'caldera-orders', role: 'who', sector: 59, landmark: 'Northroad Saddle · a red-sealed toll copy', action: 'Check the watch order', evidence: 'Kuroto signed the Caldera Oath watch order.' },
        { id: 'caldera-carter', role: 'who', sector: 60, landmark: 'Ashbrook Hills · empty blue wagon', action: 'Question the carter', evidence: 'The carter names Kuroto as the commander.' },
        { id: 'caldera-wagons', role: 'where', sector: 60, landmark: 'Ashbrook Hills · fresh ash on a wagon wheel', action: 'Compare the wagon route', evidence: 'The wagons crossed into the War Compound.' },
        { id: 'caldera-furrow', role: 'where', sector: 59, landmark: 'Northroad Saddle · deep wheel scars in the ash', action: 'Read the wagon furrow', evidence: 'The tracks enter the War Compound below the Foothills.' },
        { id: 'caldera-front', role: 'access', sector: 58, landmark: 'Cinder Foothills · the double-knotted watch cord', action: 'Observe the front gate', evidence: 'The front gate opens on the second bell.' },
        { id: 'caldera-service', role: 'access', sector: 58, landmark: 'Cinder Foothills · a pry bar nailed below the wagon rail', action: 'Check the service latch', evidence: 'The main gate is open; the service stair reaches the far side of the watch.' },
    ],
    iron: [
        { id: 'iron-inspections', role: 'who', sector: 66, landmark: 'Emberspine Ridge · an inspection stamp at the toll beam', action: 'Match the iron stamp', evidence: 'Renji signed for the current Iron Seal inspections.' },
        { id: 'iron-clerk', role: 'who', sector: 61, landmark: 'Westfurrow Fields · a clerk beside the ration bins', action: 'Question the supply clerk', evidence: 'The clerk confirms Renji is ordering the inspections.' },
        { id: 'iron-chain', role: 'where', sector: 61, landmark: 'Westfurrow Fields · a delivery tag tied with chain', action: 'Read the chain tag', evidence: 'The shipment was diverted to the Iron Citadel.' },
        { id: 'iron-cistern', role: 'where', sector: 66, landmark: 'Emberspine Ridge · the steam-blackened freight ledge', action: 'Read the freight marks', evidence: 'Freight tracks run under the Iron Citadel, not past it.' },
        { id: 'iron-front', role: 'access', sector: 66, landmark: 'Emberspine Ridge · two parallel plates at the old inspection gate', action: 'Watch the inspection gate', evidence: 'The inspection gate admits a cart at shift change.' },
        { id: 'iron-service', role: 'access', sector: 66, landmark: 'Emberspine Ridge · a worn pulley facing away from the gate', action: 'Check the supply conduit', evidence: 'The gate stays available. The supply conduit passes below the outer hall.' },
    ],
    census: [
        { id: 'census-slate', role: 'who', sector: 64, landmark: 'Lantern Vigil · two slates below a steady lantern', action: 'Read the steady slate', evidence: 'Virath signed the live Census list.' },
        { id: 'census-witness', role: 'who', sector: 57, landmark: 'Hollow Temple · a witness behind the back step', action: 'Question the witness', evidence: 'The witness saw Virath replace the list.' },
        { id: 'census-ash', role: 'where', sector: 57, landmark: 'Hollow Temple · a slate bag burned through on one side', action: 'Read the burned label', evidence: 'The list was sent to the Hidden Sanctuary.' },
        { id: 'census-shadow', role: 'where', sector: 64, landmark: 'Lantern Vigil · the only lantern that casts a shadow', action: 'Follow the shadow line', evidence: 'The steady light signals the Hidden Sanctuary’s ordinary approach.' },
        { id: 'census-front', role: 'access', sector: 64, landmark: 'Lantern Vigil · the witness door without a hanging lantern', action: 'Read the witness entry', evidence: 'The witness door opens without waiting for the decoy signal.' },
        { id: 'census-service', role: 'access', sector: 64, landmark: 'Lantern Vigil · lantern alcove with a second hinge', action: 'Check the decoy passage', evidence: 'The main door remains open; the decoy passage runs behind the steady light.' },
    ],
};
export function compactWorldLeads(clan: CompactClan) {
    return WORLD_LEADS[clan];
}
export function compactWorldReady(board?: CompactWorldCase) {
    return !!board && COMPACT_WORLD_ROLES.every(role => !!board.clues[role]);
}
export function compactWorldService(board?: CompactWorldCase) {
    // Every alternate access source still opens the ordinary entrance.
    return independentlyOpenService(board) || board?.contact === 'turn' && !board.aidSpent;
}
function independentlyOpenService(board?: CompactWorldCase) {
    return board?.clues.access?.endsWith('-service') === true || board?.rivalTip === 'ally';
}
export type CompactWorldResult = CompactResult & { updatedCycle?: CompactWorldCycle };
export function applyCompactWorld(state: CompactCampaign, command: CompactWorldCommand, cycle: CompactWorldCycle, ctx: CompactContext): CompactWorldResult {
    const refuse = (error: string): CompactWorldResult => ({ ok: false, error });
    const accept = (patch: Partial<CompactCampaign>, message: string, updatedCycle?: CompactWorldCycle): CompactWorldResult => ({
        ok: true, state: { ...state, ...patch, revision: state.revision + 1 }, message, ...(updatedCycle ? { updatedCycle } : {}),
    });
    if (!state.story?.ending || ctx.level < 100 || state.encounter || !['complete', 'compound'].includes(state.phase))
        return refuse('Finish the personal Compact story before opening the world board.');
    const board = state.world;
    if (command.type === 'world-extract') {
        const run = state.operation;
        if (!run?.clan || run.purpose !== 'world' || run.cycle == null || run.cutoff == null || !compactCanExtract(run))
            return refuse('Defeat the commander and reach the exit first.');
        if (command.support === run.clan) return refuse('Only a challenger can receive support.');
        const reason = run.cycle !== cycle.cycle || ctx.now >= run.cutoff ? 'after-cutoff'
            : board?.influencedCycle === cycle.cycle ? 'already-counted' : 'counted';
        const counted = reason === 'counted';
        const receipt: CompactWorldReceipt = { operationId: run.id, cycle: run.cycle, extractedAt: ctx.now, support: command.support, counted, reason };
        const currentBoard = board ?? { cycle: cycle.cycle, ruler: cycle.ruler, clues: {} };
        const updated = counted ? { ...cycle, qualifyingExtractions: cycle.qualifyingExtractions + 1, support: {
            ...cycle.support, ...(command.support === 'undermine' ? {} : { [command.support]: cycle.support[command.support] + 1 }),
        } } : undefined;
        return accept({ phase: 'complete', operation: undefined,
            world: { ...currentBoard, receipt, ...(counted ? { influencedCycle: cycle.cycle } : {}) } },
        counted ? 'You extracted. Your contribution is recorded for this review.'
            : reason === 'after-cutoff' ? 'You extracted after the review cutoff. This old run did not change the result.'
                : 'You extracted. Your account has already contributed to this review.', updated);
    }
    if (state.operation) return refuse('Finish or withdraw from the current operation first.');
    if (command.type === 'world-decide') {
        if (!board || board.contact !== 'pending') return refuse('There is no pending decision.');
        const contact = command.disposition;
        const def = COMPACT_HIDEOUTS[board.ruler];
        const evidence = board.ruler + '-testimony';
        const stale = board.cycle !== cycle.cycle;
        return accept({
            story: { ...state.story, dossier: [...new Set([...state.story.dossier, evidence + '-' + contact])] },
            world: { ...board, contact, ...(contact === 'question' ? { clues: { ...board.clues, who: evidence } } : {}) },
        }, stale ? 'That operation ended. The encounter stays in your dossier. Open the new brief for current leads.'
            : contact === 'question' ? `${def.operative} names ${def.commander}. A replacement takes over the post.`
                : contact === 'turn' ? `${def.operative} will open the ${def.serviceName.toLowerCase()} once. The ordinary route stays open.`
                    : `${def.operative} remembers your mercy. They will draw the patrol away from your next front approach.`);
    }
    if (board?.contact === 'pending') return refuse('Decide what to do with the operative first.');
    if (command.type === 'world-brief') {
        if (board?.cycle === cycle.cycle && board.ruler === cycle.ruler) return refuse('The active brief is already open.');
        return accept({ world: { cycle: cycle.cycle, ruler: cycle.ruler, clues: {},
            ...(board?.influencedCycle != null ? { influencedCycle: board.influencedCycle } : {}),
            ...(board?.receipt ? { receipt: board.receipt } : {}),
        } }, `New leads point to ${COMPACT_HIDEOUTS[cycle.ruler].title}.`);
    }
    if (board?.cycle !== cycle.cycle || board.ruler !== cycle.ruler) return refuse('The review changed the operation. Open its new brief.');
    if (command.type === 'world-rival') {
        if (ctx.sector !== COMPACT_CHECKPOINT_SECTOR) return refuse('Check the dispatch at the Northroad Saddle toll beam.');
        const ending = state.story.ending;
        const watch = COMPACT_CHECKPOINT_WATCH[board.ruler];
        if (command.verify) {
            if (ending !== 'enemy' || board.rivalTip !== 'bait') return refuse('There is no unverified dispatch to compare.');
            const lead = compactWorldLeads(board.ruler).find(item => item.role === 'where')!;
            const clues = { ...board.clues, where: board.clues.where ?? lead.id };
            return accept({ world: { ...board, clues, rivalTip: 'checked' },
                story: { ...state.story, dossier: [...new Set([...state.story.dossier, clues.where])] },
            }, watch.tell);
        }
        if (board.rivalTip) return refuse('You have already read this week’s dispatch.');
        const rivalTip = ending === 'enemy' ? 'bait' : ending;
        const def = COMPACT_HIDEOUTS[board.ruler];
        // Ritsu has already checked the unlatched entrance. That is an
        // independent source for access only; still establish who and where.
        const access = rivalTip === 'ally' && !board.clues.access ? board.ruler + '-ritsu-access' : undefined;
        return accept({ world: { ...board, rivalTip, ...(access ? { clues: { ...board.clues, access } } : {}) } }, rivalTip === 'ally'
            ? `Ritsu: I left the ${def.serviceName.toLowerCase()} unlatched. Use the main entrance if that suits you better.`
            : rivalTip === 'truce' ? 'Ritsu: The front patrol changes at the second bell. Go on the handover, not before.'
                : `Ritsu’s dispatch: ${watch.bait}`);
    }
    if (command.type === 'world-inspect') {
        const lead = compactWorldLeads(board.ruler).find(item => item.id === command.leadId);
        if (!lead || lead.sector !== ctx.sector) return refuse('Check that lead at its named location.');
        if (board.clues[lead.role] && !(lead.role === 'access' && lead.id.endsWith('-service') && !compactWorldService(board)))
            return refuse('This role has already been confirmed.');
        return accept({ world: { ...board, clues: { ...board.clues, [lead.role]: lead.id } },
            story: { ...state.story, dossier: [...new Set([...state.story.dossier, lead.id])] },
        }, lead.evidence);
    }
    const def = COMPACT_HIDEOUTS[cycle.ruler];
    if (!compactWorldReady(board) || !ctx.runId || def.sector !== ctx.sector) return refuse(`Confirm the clues and go to ${def.location}.`);
    if (command.route === 'service' && !compactWorldService(board)) return refuse('You only confirmed the ordinary entrance.');
    if (command.handover && (command.route !== 'front' || board.rivalTip !== 'truce'))
        return refuse('You have not confirmed this patrol handover.');
    const help = board.contact === 'release' && !board.aidSpent && command.route === 'front' && !command.handover;
    const favor = board.contact === 'turn' && !board.aidSpent && command.route === 'service' && !independentlyOpenService(board);
    return accept({ phase: 'compound', world: { ...board, ...(help || favor ? { aidSpent: true } : {}) }, operation: {
        ...createCompactRun(ctx.runId, cycle.ruler, command.route), clan: cycle.ruler, purpose: 'world',
        guarded: true, signalled: help,
        ...(command.handover ? { patrolWindow: 14 } : {}),
        cycle: cycle.cycle, cutoff: compactCutoff(cycle.cycle),
    } }, command.handover ? 'The outer patrol is between shifts. You still need to open the inner gate.'
        : help ? `${def.operative} draws the patrol away from the gate.` : favor ? `${def.operative} opens the service entrance this once.`
        : `Entered ${def.title}. The ruler and review are fixed for this run.`);
}
