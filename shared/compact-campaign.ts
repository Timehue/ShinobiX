import {
    applyCompactCommand, COMPACT_LEADS, compactCanExtract, compactCanInteract, createCompactRun,
    type CompactCampaign, type CompactClueRole, type CompactCommand, type CompactContext,
    type CompactInternalCommand, type CompactLead, type CompactResult,
} from './compact-case.js';
import {
    compactEnding, compactNextChapter, COMPACT_STORY,
    type CompactChapter, type CompactDecision, type CompactStoryLedger,
} from './compact-story.js';
import { COMPACT_HIDEOUTS } from './compact-hideouts.js';

export type CompactPersonalCommand = CompactCommand | { type: 'continue-story' } | { type: 'read-chapter' }
    | { type: 'story-decision'; choice: CompactDecision } | { type: 'survey' };
export const CHAPTER_LEADS: Partial<Record<CompactChapter, readonly CompactLead[]>> = {
    25: [
        { id: 'convoy-blue-cover', role: 'where', sector: 60, landmark: 'Ashbrook Hills · the carter with the patched blue cover',
            action: 'Check the carter’s account', evidence: 'The carter lets you check the wheels. Fresh ash from Cinder Foothills fills the seams in both rims.' },
        { id: 'convoy-wheel-scar', role: 'where', sector: 59, landmark: 'Northroad Saddle · a broken wheel scar leading into the ash',
            action: 'Check the wheel marks', evidence: 'Blue stitching hangs from a thorn beside the wheel ruts. They run straight into Cinder Foothills.' },
        { id: 'convoy-second-tally', role: 'access', sector: 59, landmark: 'Northroad Saddle · duplicate notes behind the split-flame toll post',
            action: 'Compare the duplicate tally', evidence: 'The night count was heads, not sacks. It contradicts the quartermaster’s blank sheet.' },
        { id: 'convoy-empty-cradle', role: 'access', sector: 60, landmark: 'Ashbrook Hills · a wooden cradle in the empty wagons’ wake',
            action: 'Read the tally tucked in the cradle', evidence: 'The driver counted passengers. The wagon number matches the one on Kat’s blank tally.' },
    ],
    50: COMPACT_LEADS,
    65: [
        { id: 'terms-oath', role: 'who', sector: 58, landmark: 'Cinder Foothills · Caldera Oath’s watch cord',
            action: 'Read Kuroto’s seal', evidence: 'Caldera Oath signed the patrol order in red wax.' },
        { id: 'terms-oath-copy', role: 'who', sector: 59, landmark: 'Northroad Saddle · patrol office copy',
            action: 'Read the copy of the patrol order', evidence: 'A duplicate bears Kuroto’s Caldera Oath signature.' },
        { id: 'terms-iron', role: 'where', sector: 66, landmark: 'Emberspine Ridge · the bracket above the Citadel’s intake shaft',
            action: 'Read Renji’s seal', evidence: 'The Iron Seal closed the supply corridor before the convoy left.' },
        { id: 'terms-iron-copy', role: 'where', sector: 61, landmark: 'Westfurrow Fields · an iron tally plate nailed to a post',
            action: 'Read the corridor manifest', evidence: 'The manifest has Renji’s stamp from the Iron Citadel.' },
        { id: 'terms-census', role: 'access', sector: 64, landmark: 'Lantern Vigil · the slate below a steady lantern',
            action: 'Read Virath’s seal', evidence: 'The Census crossed out the same households and marked the ordinary gate.' },
        { id: 'terms-census-copy', role: 'access', sector: 57, landmark: 'Hollow Temple · the discarded slate by the back step',
            action: 'Read the rejected Census slate', evidence: 'Virath’s crossed-out names match the delivery order; the ordinary gate is marked.' },
    ],
    85: [
        { id: 'scout-lamp', role: 'where', sector: 58, landmark: 'Cinder Foothills · light under a covered arch',
            action: 'Sight the archive vent', evidence: 'The niche opposite the old furnace holds the march plans.' },
        { id: 'scout-wagon', role: 'where', sector: 59, landmark: 'Northroad Saddle · a sketch on the back of the wagon tally',
            action: 'Read the archive sketch', evidence: 'The niche and furnace are joined by the same hall.' },
        { id: 'scout-stair', role: 'access', sector: 58, landmark: 'Cinder Foothills · chalk marks on the lower stair',
            action: 'Mark the extraction stair', evidence: 'The lower stair leads outside without passing the furnace again.' },
        { id: 'scout-stair-copy', role: 'access', sector: 60, landmark: 'Ashbrook Hills · the carter’s route sketch',
            action: 'Check the fallback stair', evidence: 'The old stair can be reached from both approaches. No service contact is needed.' },
    ],
};

export function compactStoryLeads(state: CompactCampaign): readonly CompactLead[] {
    return state.story ? CHAPTER_LEADS[state.story.chapter] ?? [] : COMPACT_LEADS;
}
export function compactStoryRoles(chapter: CompactChapter): readonly CompactClueRole[] {
    return chapter === 25 || chapter === 85 ? ['where', 'access'] : ['who', 'where', 'access'];
}
export function compactStoryEvidenceReady(state: CompactCampaign): boolean {
    return state.story ? compactStoryRoles(state.story.chapter).every(role => !!state.clues[role])
        : (['who', 'where', 'access'] as const).every(role => !!state.clues[role]);
}
export function compactPersonalService(state: CompactCampaign): boolean {
    const ledger = state.story;
    if (!ledger) return state.disposition === 'turn';
    if (ledger.chapter === 50) return (state.disposition === 'turn' && !ledger.favorSpent) || ledger.exchange === 'hear-out';
    return ledger.cover === 'cover' && ledger.promise === 'protect-families';
}
export function compactStorySite(ledger: CompactStoryLedger) {
    return ledger.chapter === 35 ? 60 : 59;
}
export function compactChoiceOptions(story: CompactStoryLedger, phase: CompactCampaign['phase']): readonly { id: CompactDecision; label: string }[] {
    if (phase !== 'decision' && !(phase === 'investigation' && story.chapter === 85 && !story.intent)) return [];
    if (story.chapter === 35) return [{ id: 'rematch', label: 'Ask again in a rematch' }, { id: 'hear-out', label: 'Hear Ritsu out at the wagon' }];
    if (story.chapter === 50) return [{ id: 'cover', label: 'Keep Ritsu’s name out of the report' }, { id: 'expose', label: 'Name Ritsu in the report' }];
    if (story.chapter === 75) return [{ id: 'protect-families', label: 'Help the families disappear safely' }, { id: 'keep-evidence', label: 'Keep the signed evidence' }];
    if (story.chapter === 85) return [{ id: 'trust', label: 'Ask Ritsu to watch the fallback stair' }, { id: 'prepare-alone', label: 'Say you will handle the exit alone' }];
    return [];
}

export function applyCompactCampaign(state: CompactCampaign, command: CompactPersonalCommand | CompactInternalCommand, ctx: CompactContext): CompactResult {
    const refuse = (error: string): CompactResult => ({ ok: false, error });
    const accept = (patch: Partial<CompactCampaign>, message?: string): CompactResult =>
        ({ ok: true, state: { ...state, ...patch, revision: state.revision + 1 }, ...(message ? { message } : {}) });

    if (!state.story) {
        if (command.type === 'begin') {
            const initial = applyCompactCommand(state, command, ctx);
            return initial.ok ? { ...initial, state: { ...initial.state, story: { chapter: 15, completed: [], dossier: [] } } } : initial;
        }
        if (command.type === 'continue-story' && state.phase === 'complete' && state.extracted && ctx.level >= 25) {
            // The default-off first-slice preview recorded an extraction without
            // chapters. Keep its evidence and resume at the first new episode.
            return accept({ phase: 'chapter-intro', story: { chapter: 25, completed: [15], dossier: Object.values(state.clues) }, clues: {} });
        }
        if (command.type === 'read-chapter' || command.type === 'story-decision' || command.type === 'survey' || command.type === 'continue-story')
            return refuse('Open the Compact story first.');
        return applyCompactCommand(state, command, ctx);
    }
    const story = state.story;
    const chapter = story.chapter;
    if (ctx.level < chapter) return refuse(`This chapter opens at level ${chapter}.`);
    const finish = (message?: string, patch: Partial<CompactCampaign> = {}, ledger: CompactStoryLedger = story) => accept({
        phase: 'chapter-end', story: { ...ledger, completed: [...new Set([...ledger.completed, chapter])] }, ...patch,
    }, message);
    if (command.type === 'continue-story') {
        if (state.phase !== 'chapter-end') return refuse('Finish the current chapter first.');
        const next = compactNextChapter(chapter);
        if (!next) {
            return accept({ phase: 'complete', story: { ...story, ending: story.ending ?? compactEnding(story, state.disposition) } },
                'The closing conversation is recorded. The world operations board is now available.');
        }
        if (ctx.level < next) return refuse(`Continue this story at level ${next}.`);
        return accept({ phase: 'chapter-intro', story: { ...story, chapter: next }, clues: {} });
    }
    if (command.type === 'read-chapter') {
        if (state.phase !== 'chapter-intro') return refuse('That scene has already been read.');
        if (chapter === 35 || chapter === 75) return accept({ phase: 'decision' });
        // The finale uses the verified advance operation, not another fetch list.
        if (chapter === 100) return accept({ phase: 'investigation',
            clues: { who: 'terms-council', where: 'scout-verified-archive', access: 'scout-verified-exit' } });
        if (chapter === 50) return accept({ phase: 'investigation',
            clues: { ...(state.disposition === 'question' ? { who: 'ritsu-testimony' } : {}),
                where: 'convoy-verified-wagon' } });
        return accept({ phase: 'investigation' });
    }
    if (command.type === 'choose' && chapter === 15 && state.phase === 'choice' && !state.encounter) {
        return finish(command.disposition === 'release' ? 'Ritsu leaves the question unanswered. Other witnesses remain.'
            : command.disposition === 'turn' ? 'Ritsu offers a service route if their cover holds.' : 'Ritsu names Kuroto of the Caldera Oath.',
        { disposition: command.disposition });
    }
    if (command.type === 'story-decision') {
        if (state.encounter) return refuse('Finish the encounter first.');
        if (!compactChoiceOptions(story, state.phase).some(option => option.id === command.choice)) return refuse('That choice is not currently available.');
        switch (command.choice) {
            case 'rematch':
                if (ctx.sector !== 60) return refuse('Meet Ritsu at the wagon in Ashbrook Hills.');
                return accept({ phase: 'rival', story: { ...story, exchange: 'rematch' } });
            case 'hear-out':
                if (ctx.sector !== 60) return refuse('Meet Ritsu at the wagon in Ashbrook Hills.');
                return finish('Ritsu talks without demanding another fight. The service stair is no longer only a rumor.', {}, { ...story, exchange: 'hear-out' });
            case 'cover': case 'expose': return finish(command.choice === 'cover' ? 'Ritsu keeps a contact inside.' : 'The contact closes the service route, but the ordinary gate remains.',
                {}, { ...story, cover: command.choice });
            case 'protect-families': case 'keep-evidence': return finish(command.choice === 'protect-families'
                ? 'You help the families leave before the gate closes.' : 'You retain the signed evidence. The ordinary approach remains available.',
                {}, { ...story, promise: command.choice });
            case 'trust': case 'prepare-alone':
                return accept({ story: { ...story, intent: command.choice } });
        }
    }
    if (command.type === 'inspect') {
        if (state.phase !== 'investigation' || state.encounter) return refuse('There is no open personal lead.');
        const lead = compactStoryLeads(state).find(item => item.id === command.leadId);
        if (!lead || lead.sector !== ctx.sector) return refuse('Check that lead at its named location.');
        if (state.clues[lead.role]) return refuse('That part of the case is already confirmed.');
        const clues = { ...state.clues, [lead.role]: lead.id };
        const ledger = { ...story, dossier: [...new Set([...story.dossier, lead.id])] };
        if ((chapter === 25 || chapter === 65) && compactStoryEvidenceReady({ ...state, clues })) return finish(lead.evidence, { clues }, ledger);
        return accept({ clues, story: ledger }, lead.evidence);
    }
    if (command.type === 'breach') {
        if (chapter !== 50 && chapter !== 85 && chapter !== 100) return refuse('This chapter does not open a fortress.');
        const clan = COMPACT_STORY[chapter].clan ?? 'caldera';
        const hold = COMPACT_HIDEOUTS[clan];
        if (state.phase !== 'investigation' || !compactStoryEvidenceReady(state) || !ctx.runId || ctx.sector !== hold.sector || state.encounter)
            return refuse(`Confirm the leads and reach ${hold.location}.`);
        if (command.route === 'service' && !compactPersonalService(state)) return refuse('Use the ordinary entrance; the contact is unavailable.');
        const purpose = chapter === 50 ? 'outpost' : chapter === 85 ? 'scout' : 'finale';
        const favor = chapter === 50 && command.route === 'service' && state.disposition === 'turn' && !story.favorSpent;
        const releaseHelp = chapter === 50 && command.route === 'front' && state.disposition === 'release' && !story.releaseHelp;
        return accept({ phase: 'compound',
            story: { ...story, ...(favor ? { favorSpent: true } : {}), ...(releaseHelp ? { releaseHelp: true } : {}) },
            operation: { ...createCompactRun(ctx.runId, clan, command.route), purpose, guarded: true,
                commander: purpose === 'outpost' ? hold.operative.toLowerCase() : hold.commanderId, signalled: releaseHelp },
        }, releaseHelp ? 'Ritsu returns your mercy. The patrol follows the blue wagon out and the gate stands open.'
            : favor ? 'Ritsu uses the one favor and unlatches the service door.' : undefined);
    }
    if (command.type === 'survey') {
        const operation = state.operation;
        if (chapter !== 85 || state.phase !== 'compound' || operation?.purpose !== 'scout' || state.encounter
            || operation.defeated || !compactCanInteract(operation, 'commander')) return refuse('Reach the archive niche before taking the plans.');
        return accept({ operation: { ...operation, defeated: true } }, 'The plan is copied. Trace the route to the extraction stair.');
    }
    if (command.type === 'extract') {
        const operation = state.operation;
        if (operation?.purpose === 'world') return refuse('Choose how the operation influences the review.');
        if (state.phase !== 'compound' || !operation || !compactCanExtract(operation) || state.encounter)
            return refuse('Finish the operation and reach its exit.');
        const patch = { operation: undefined, extracted: { runId: operation.id, at: ctx.now, route: operation.route } };
        if (chapter === 50) return accept({ ...patch, phase: 'decision' }, 'The outpost is behind you. Ritsu waits for your choice.');
        if (chapter === 100) return finish('The final extraction is recorded. Ritsu waits on the road.', patch,
            { ...story, ending: story.ending ?? compactEnding(story, state.disposition) });
        return finish('You are out with the plans. The final approach is fixed.', patch);
    }
    const next = applyCompactCommand(state, command, ctx);
    if (next.ok && state.operation?.purpose === 'world' && !next.state.operation) return { ...next, state: { ...next.state, phase: 'complete' } };
    if (!next.ok || command.type !== 'battle-ended' || !command.won || chapter !== 35 || state.encounter?.kind !== 'rival') return next;
    return finish('Ritsu yields and names the ordinary gate.', { encounter: undefined });
}
