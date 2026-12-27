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
        tell: 'The register says the lime road’s washed out, so no wagon went that way. The fresh axle tracks are behind the watch at Cinder Foothills.',
    },
    iron: {
        title: 'Freight inspection',
        sight: 'Iron Seal inspectors mark each wagon plate and lower the beam between shipments.',
        bait: 'The freight lift moved downriver. Follow the wagon with the square iron stamp.',
        tell: 'The register shows a round stamp, not a square one. The load went up to the freight ledge on Emberspine Ridge.',
    },
    census: {
        title: 'Witness register',
        sight: 'Census record keepers cross off names under a steady lantern as travelers pass.',
        bait: 'A swaying lantern points to the witness door. Look in the next ravine.',
        tell: 'The swaying lantern’s a decoy. The register points to the steady one at Lantern Vigil, the one that casts a shadow.',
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
        { id: 'caldera-carter', role: 'who', sector: 60, landmark: 'Ashbrook Hills · empty blue wagon', action: 'Question the carter', evidence: 'The carter’s back on his wagon. He says the orders come from Kuroto.' },
        { id: 'caldera-wagons', role: 'where', sector: 60, landmark: 'Ashbrook Hills · fresh ash on a wagon wheel', action: 'Compare the wagon route', evidence: 'The ash on the wheel is fresh. This wagon’s been inside the War Compound.' },
        { id: 'caldera-furrow', role: 'where', sector: 59, landmark: 'Northroad Saddle · deep wheel scars in the ash', action: 'Read the wagon furrow', evidence: 'The ruts run straight to the War Compound.' },
        { id: 'caldera-front', role: 'access', sector: 58, landmark: 'Cinder Foothills · the double-knotted watch cord', action: 'Observe the front gate', evidence: 'The front gate opens on the second bell.' },
        { id: 'caldera-service', role: 'access', sector: 58, landmark: 'Cinder Foothills · a pry bar nailed below the wagon rail', action: 'Check the service latch', evidence: 'The pry bar lifts the latch, and the service stair comes up behind the watch. You can still use the front gate.' },
    ],
    iron: [
        { id: 'iron-inspections', role: 'who', sector: 66, landmark: 'Emberspine Ridge · an inspection stamp at the toll beam', action: 'Match the iron stamp', evidence: 'Renji’s own stamp is on this week’s inspections.' },
        { id: 'iron-clerk', role: 'who', sector: 61, landmark: 'Westfurrow Fields · a clerk beside the ration bins', action: 'Question the supply clerk', evidence: 'The clerk says Renji ordered every one of these inspections.' },
        { id: 'iron-chain', role: 'where', sector: 61, landmark: 'Westfurrow Fields · a delivery tag tied with chain', action: 'Read the chain tag', evidence: 'The tag’s been changed. This load went to the Iron Citadel instead.' },
        { id: 'iron-cistern', role: 'where', sector: 66, landmark: 'Emberspine Ridge · the steam-blackened freight ledge', action: 'Read the freight marks', evidence: 'Freight tracks run under the Iron Citadel, not past it.' },
        { id: 'iron-front', role: 'access', sector: 66, landmark: 'Emberspine Ridge · two parallel plates at the old inspection gate', action: 'Watch the inspection gate', evidence: 'They let a cart through the inspection gate when the shift changes.' },
        { id: 'iron-service', role: 'access', sector: 66, landmark: 'Emberspine Ridge · a worn pulley facing away from the gate', action: 'Check the supply conduit', evidence: 'The pulley opens the supply conduit. It runs right under the outer hall. You can still use the gate.' },
    ],
    census: [
        { id: 'census-slate', role: 'who', sector: 64, landmark: 'Lantern Vigil · two slates below a steady lantern', action: 'Read the steady slate', evidence: 'Virath signed the slate the Census is using now.' },
        { id: 'census-witness', role: 'who', sector: 57, landmark: 'Hollow Temple · a witness behind the back step', action: 'Question the witness', evidence: 'The witness saw Virath swap one list for another.' },
        { id: 'census-ash', role: 'where', sector: 57, landmark: 'Hollow Temple · a slate bag burned through on one side', action: 'Read the burned label', evidence: 'You can still read the label. The list went to the Hidden Sanctuary.' },
        { id: 'census-shadow', role: 'where', sector: 64, landmark: 'Lantern Vigil · the only lantern that casts a shadow', action: 'Follow the shadow line', evidence: 'The lantern with the shadow marks the way to the Hidden Sanctuary.' },
        { id: 'census-front', role: 'access', sector: 64, landmark: 'Lantern Vigil · the witness door without a hanging lantern', action: 'Read the witness entry', evidence: 'You can walk in by the witness door. The swaying lantern’s only a decoy.' },
        { id: 'census-service', role: 'access', sector: 64, landmark: 'Lantern Vigil · lantern alcove with a second hinge', action: 'Check the decoy passage', evidence: 'The alcove swings open. There’s a passage behind the steady light. You can still use the witness door.' },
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
        return refuse('Finish the Compact story first. World operations open after it.');
    const board = state.world;
    if (command.type === 'world-extract') {
        const run = state.operation;
        if (!run?.clan || run.purpose !== 'world' || run.cycle == null || run.cutoff == null || !compactCanExtract(run))
            return refuse('Defeat the commander and reach the exit first.');
        if (command.support === run.clan) return refuse('You can’t back the clan you just fought.');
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
        counted ? 'You’re out. This run counts toward this week’s review.'
            : reason === 'after-cutoff' ? 'You’re out, but the review had already closed. This run didn’t count.'
                : 'You’re out. One of your runs already counted this week, so this one was practice.', updated);
    }
    if (state.operation) return refuse('Finish or withdraw from the current operation first.');
    if (command.type === 'world-decide') {
        if (!board || board.contact !== 'pending') return refuse('There’s nothing to decide right now.');
        const contact = command.disposition;
        const def = COMPACT_HIDEOUTS[board.ruler];
        const evidence = board.ruler + '-testimony';
        const stale = board.cycle !== cycle.cycle;
        return accept({
            story: { ...state.story, dossier: [...new Set([...state.story.dossier, evidence + '-' + contact])] },
            world: { ...board, contact, ...(contact === 'question' ? { clues: { ...board.clues, who: evidence } } : {}) },
        }, stale ? 'That week’s operation is over. Your choice stays in the dossier. Open the new brief for this week’s leads.'
            : contact === 'question' ? `${def.operative} names ${def.commander}. A replacement takes over the post.`
                : contact === 'turn' ? `${def.operative} will open the ${def.serviceName.toLowerCase()} once. You can still use the ${def.frontName.toLowerCase()}.`
                    : `${def.operative} owes you one. Go in by the ${def.frontName.toLowerCase()} and they’ll draw the patrol off, just once.`);
    }
    if (board?.contact === 'pending') return refuse('Decide what to do with the operative first.');
    if (command.type === 'world-brief') {
        if (board?.cycle === cycle.cycle && board.ruler === cycle.ruler) return refuse('This week’s brief is already open.');
        return accept({ world: { cycle: cycle.cycle, ruler: cycle.ruler, clues: {},
            ...(board?.influencedCycle != null ? { influencedCycle: board.influencedCycle } : {}),
            ...(board?.receipt ? { receipt: board.receipt } : {}),
        } }, `This week’s leads point to the ${COMPACT_HIDEOUTS[cycle.ruler].title}.`);
    }
    if (board?.cycle !== cycle.cycle || board.ruler !== cycle.ruler) return refuse('Open this week’s operation brief first.');
    if (command.type === 'world-rival') {
        if (ctx.sector !== COMPACT_CHECKPOINT_SECTOR) return refuse('Check the dispatch at the Northroad Saddle toll beam.');
        const ending = state.story.ending;
        const watch = COMPACT_CHECKPOINT_WATCH[board.ruler];
        if (command.verify) {
            if (ending !== 'enemy' || board.rivalTip !== 'bait') return refuse('There’s no dispatch to check against the register.');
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
        if (!lead || lead.sector !== ctx.sector) return refuse('Go to the place named on that lead first.');
        if (board.clues[lead.role] && !(lead.role === 'access' && lead.id.endsWith('-service') && !compactWorldService(board)))
            return refuse('You’ve already confirmed that part.');
        return accept({ world: { ...board, clues: { ...board.clues, [lead.role]: lead.id } },
            story: { ...state.story, dossier: [...new Set([...state.story.dossier, lead.id])] },
        }, lead.evidence);
    }
    const def = COMPACT_HIDEOUTS[cycle.ruler];
    if (!compactWorldReady(board) || !ctx.runId || def.sector !== ctx.sector) return refuse(`Confirm the clues and go to ${def.location}.`);
    if (command.route === 'service' && !compactWorldService(board)) return refuse('You haven’t found a quieter way in. Use the main entrance.');
    if (command.handover && (command.route !== 'front' || board.rivalTip !== 'truce'))
        return refuse('You don’t know when that patrol changes over.');
    const help = board.contact === 'release' && !board.aidSpent && command.route === 'front' && !command.handover;
    const favor = board.contact === 'turn' && !board.aidSpent && command.route === 'service' && !independentlyOpenService(board);
    return accept({ phase: 'compound', world: { ...board, ...(help || favor ? { aidSpent: true } : {}) }, operation: {
        ...createCompactRun(ctx.runId, cycle.ruler, command.route), clan: cycle.ruler, purpose: 'world',
        guarded: true, signalled: help,
        ...(command.handover ? { patrolWindow: 14 } : {}),
        cycle: cycle.cycle, cutoff: compactCutoff(cycle.cycle),
    } }, command.handover ? 'The outer patrol is between shifts. You still need to open the inner gate.'
        : help ? `${def.operative} draws the patrol away from the gate.` : favor ? `${def.operative} opens the service entrance this once.`
        : `You’re inside the ${def.title}. A new ruler won’t change this run, but it only counts if you’re out before the review closes.`);
}
