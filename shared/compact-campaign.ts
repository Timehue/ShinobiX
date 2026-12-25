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
            action: 'Compare the duplicate tally', evidence: 'The night count was heads, not sacks. Kat told you nothing left the yard.' },
        { id: 'convoy-empty-cradle', role: 'access', sector: 60, landmark: 'Ashbrook Hills · a wooden cradle in the empty wagons’ wake',
            action: 'Read the tally tucked in the cradle', evidence: 'The driver counted passengers. It’s the same wagon that’s on Kat’s tally.' },
    ],
    50: COMPACT_LEADS,
    65: [
        { id: 'terms-oath', role: 'who', sector: 58, landmark: 'Cinder Foothills · Caldera Oath’s watch cord',
            action: 'Read Kuroto’s seal', evidence: 'The patrol order is sealed in the Oath’s red wax. That’s Kuroto’s seal.' },
        { id: 'terms-oath-copy', role: 'who', sector: 59, landmark: 'Northroad Saddle · patrol office copy',
            action: 'Read the copy of the patrol order', evidence: 'Kuroto signed this copy of the patrol order himself, hard enough to tear the paper.' },
        { id: 'terms-iron', role: 'where', sector: 66, landmark: 'Emberspine Ridge · the bracket above the Citadel’s intake shaft',
            action: 'Read Renji’s seal', evidence: 'Renji sealed the order to close the supply corridor. It was shut before the blue wagon left.' },
        { id: 'terms-iron-copy', role: 'where', sector: 61, landmark: 'Westfurrow Fields · an iron tally plate nailed to a post',
            action: 'Read the corridor manifest', evidence: 'The manifest lists the corridor as closed. Renji stamped it at the Iron Citadel.' },
        { id: 'terms-census', role: 'access', sector: 64, landmark: 'Lantern Vigil · the slate below a steady lantern',
            action: 'Read Virath’s seal', evidence: 'Virath’s seal is beside every crossed-out name. Those households are on the patrol order too.' },
        { id: 'terms-census-copy', role: 'access', sector: 57, landmark: 'Hollow Temple · the discarded slate by the back step',
            action: 'Read the rejected Census slate', evidence: 'Somebody threw this slate away, but you can still read it. Virath crossed out the same names that are on the patrol order.' },
    ],
    85: [
        { id: 'scout-lamp', role: 'where', sector: 58, landmark: 'Cinder Foothills · light under a covered arch',
            action: 'Sight the archive vent', evidence: 'You can see the archive through the vent. The plans are in the niche across from the old furnace.' },
        { id: 'scout-wagon', role: 'where', sector: 59, landmark: 'Northroad Saddle · a sketch on the back of the wagon tally',
            action: 'Read the archive sketch', evidence: 'The sketch shows one long hall. It runs from the archive niche to the furnace.' },
        { id: 'scout-stair', role: 'access', sector: 58, landmark: 'Cinder Foothills · chalk marks on the lower stair',
            action: 'Mark the lower stair', evidence: 'The lower stair leads outside without passing the furnace again.' },
        { id: 'scout-stair-copy', role: 'access', sector: 60, landmark: 'Ashbrook Hills · the carter’s route sketch',
            action: 'Check the carter’s route', evidence: 'The carter drew a path to the lower stair from both ways in. You won’t need anyone to let you out.' },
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
    if (story.chapter === 35) return [{ id: 'rematch', label: 'Take the rematch' }, { id: 'hear-out', label: 'Hear Ritsu out at the wagon' }];
    if (story.chapter === 50) return [{ id: 'cover', label: 'Keep Ritsu’s name out of the report' }, { id: 'expose', label: 'Name Ritsu in the report' }];
    if (story.chapter === 75) return [{ id: 'protect-families', label: 'Destroy the pass to protect the families' }, { id: 'keep-evidence', label: 'Keep the pass to defend the carter' }];
    if (story.chapter === 85) return [{ id: 'trust', label: 'Ask Ritsu to watch the stair' }, { id: 'prepare-alone', label: 'Tell Ritsu you’ll go alone' }];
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
                'The seat won’t stay empty. The three clans fight over it every week, and Kuroto isn’t done. Open the operation brief below to take a side.');
        }
        if (ctx.level < next) return refuse(`The next chapter opens at level ${next}.`);
        return accept({ phase: 'chapter-intro', story: { ...story, chapter: next }, clues: {} });
    }
    if (command.type === 'read-chapter') {
        if (state.phase !== 'chapter-intro') return refuse('You’ve already read that scene.');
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
        return finish(command.disposition === 'release' ? 'You let Ritsu go. Someone else will have to tell you who’s behind the wagons.'
            : command.disposition === 'turn' ? 'Ritsu will open one door for you, as long as you don’t give them away.' : 'Ritsu names Kuroto of the Caldera Oath.',
        { disposition: command.disposition });
    }
    if (command.type === 'story-decision') {
        if (state.encounter) return refuse('Finish the encounter first.');
        if (!compactChoiceOptions(story, state.phase).some(option => option.id === command.choice)) return refuse('You can’t choose that right now.');
        switch (command.choice) {
            case 'rematch':
                if (ctx.sector !== 60) return refuse('Meet Ritsu at the wagon in Ashbrook Hills.');
                return accept({ phase: 'rival', story: { ...story, exchange: 'rematch' } });
            case 'hear-out':
                if (ctx.sector !== 60) return refuse('Meet Ritsu at the wagon in Ashbrook Hills.');
                return finish('You and Ritsu talk it over instead. Now you know where the service stair is.', {}, { ...story, exchange: 'hear-out' });
            case 'cover': case 'expose': return finish(command.choice === 'cover' ? 'Ritsu’s name stays out of it. Nobody inside has a reason to look at them twice.' : 'Ritsu’s name is in the report. The service stair is closed to you now, but you can still use the front gate.',
                {}, { ...story, cover: command.choice });
            case 'protect-families': case 'keep-evidence': return finish(command.choice === 'protect-families'
                ? 'The pass is gone. Renji won’t get those addresses from you.' : 'The pass stays with you. You’ll have to go into the War Compound by the front gate.',
                {}, { ...story, promise: command.choice });
            case 'trust': case 'prepare-alone':
                return accept({ story: { ...story, intent: command.choice } });
        }
    }
    if (command.type === 'inspect') {
        if (state.phase !== 'investigation' || state.encounter) return refuse('There’s no lead to check right now.');
        const lead = compactStoryLeads(state).find(item => item.id === command.leadId);
        if (!lead || lead.sector !== ctx.sector) return refuse('Go to the place named on that lead first.');
        if (state.clues[lead.role]) return refuse('That part of the case is already confirmed.');
        const clues = { ...state.clues, [lead.role]: lead.id };
        const ledger = { ...story, dossier: [...new Set([...story.dossier, lead.id])] };
        if ((chapter === 25 || chapter === 65) && compactStoryEvidenceReady({ ...state, clues })) return finish(lead.evidence, { clues }, ledger);
        return accept({ clues, story: ledger }, lead.evidence);
    }
    if (command.type === 'breach') {
        if (chapter !== 50 && chapter !== 85 && chapter !== 100) return refuse('You’ve no reason to go in there yet.');
        const clan = COMPACT_STORY[chapter].clan ?? 'caldera';
        const hold = COMPACT_HIDEOUTS[clan];
        if (state.phase !== 'investigation' || !compactStoryEvidenceReady(state) || !ctx.runId || ctx.sector !== hold.sector || state.encounter)
            return refuse(`Confirm the leads and reach ${hold.location}.`);
        if (command.route === 'service' && !compactPersonalService(state)) return refuse('Nobody can open the service stair for you. Use the front gate.');
        const purpose = chapter === 50 ? 'outpost' : chapter === 85 ? 'scout' : 'finale';
        const favor = chapter === 50 && command.route === 'service' && state.disposition === 'turn' && !story.favorSpent;
        const releaseHelp = chapter === 50 && command.route === 'front' && state.disposition === 'release' && !story.releaseHelp;
        return accept({ phase: 'compound',
            story: { ...story, ...(favor ? { favorSpent: true } : {}), ...(releaseHelp ? { releaseHelp: true } : {}) },
            operation: { ...createCompactRun(ctx.runId, clan, command.route), purpose, guarded: true,
                commander: purpose === 'outpost' ? hold.operative.toLowerCase() : hold.commanderId, signalled: releaseHelp },
        }, releaseHelp ? 'Ritsu pays you back for letting them go. The patrol follows the blue wagon out and the gate stands open.'
            : favor ? 'Ritsu unlatches the service stair for you. That was your one door.' : undefined);
    }
    if (command.type === 'survey') {
        const operation = state.operation;
        if (chapter !== 85 || state.phase !== 'compound' || operation?.purpose !== 'scout' || state.encounter
            || operation.defeated || !compactCanInteract(operation, 'commander')) return refuse('Get closer to the archive to copy the plans.');
        return accept({ operation: { ...operation, defeated: true } }, 'You’ve copied the plans. Now find your way out.');
    }
    if (command.type === 'extract') {
        const operation = state.operation;
        if (operation?.purpose === 'world') return refuse('Before you leave, choose a clan to back, or undermine the ruler.');
        if (state.phase !== 'compound' || !operation || !compactCanExtract(operation) || state.encounter)
            return refuse('Finish the operation and reach its exit.');
        const patch = { operation: undefined, extracted: { runId: operation.id, at: ctx.now, route: operation.route } };
        if (chapter === 50) return accept({ ...patch, phase: 'decision' }, 'You’re clear of the outpost. Ritsu’s waiting to hear what goes in your report.');
        if (chapter === 100) return finish('You are clear of the compound. Ritsu waits on the road.', patch,
            { ...story, ending: story.ending ?? compactEnding(story, state.disposition) });
        return finish('You’re out with the plans. Next time, you’re going in for Kuroto.', patch);
    }
    const next = applyCompactCommand(state, command, ctx);
    if (next.ok && state.operation?.purpose === 'world' && !next.state.operation) return { ...next, state: { ...next.state, phase: 'complete' } };
    if (!next.ok || command.type !== 'battle-ended' || !command.won || chapter !== 35 || state.encounter?.kind !== 'rival') return next;
    return finish('Ritsu yields and tells you how to get in by the front gate.', { encounter: undefined });
}
