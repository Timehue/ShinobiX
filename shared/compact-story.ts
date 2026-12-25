export const COMPACT_CHAPTERS = [15, 25, 35, 50, 65, 75, 85, 100] as const;
export type CompactChapter = typeof COMPACT_CHAPTERS[number];
export type CompactEnding = 'ally' | 'enemy' | 'truce';
export type CompactDecision = 'rematch' | 'hear-out' | 'cover' | 'expose' | 'protect-families' | 'keep-evidence' | 'trust' | 'prepare-alone';
export type CompactStoryLedger = {
    chapter: CompactChapter;
    completed: CompactChapter[];
    exchange?: 'rematch' | 'hear-out';
    cover?: 'cover' | 'expose';
    promise?: 'protect-families' | 'keep-evidence';
    intent?: 'trust' | 'prepare-alone';
    favorSpent?: true;
    releaseHelp?: true;
    dossier: string[];
    ending?: CompactEnding;
};
export type { CompactLine, CompactStoryBeat } from './compact-lines.js';
import { R, n, p, type CompactLine } from './compact-lines.js';
import { COMPACT_STORY } from './compact-script.js';
export { COMPACT_DISPATCH, COMPACT_GATE_SCENE, COMPACT_FINAL_CONFRONTATION, COMPACT_INTENT_SCENE, COMPACT_STORY } from './compact-script.js';

export function compactNextChapter(chapter: CompactChapter): CompactChapter | undefined {
    return COMPACT_CHAPTERS[COMPACT_CHAPTERS.indexOf(chapter) + 1];
}
export function compactEnding(story: CompactStoryLedger, disposition: string | undefined): CompactEnding {
    if (story.cover === 'expose' && story.promise === 'keep-evidence') return 'enemy';
    const tookRisk = story.exchange === 'hear-out' || story.intent === 'trust';
    if (story.cover === 'cover' && story.promise === 'protect-families' && (tookRisk || disposition === 'turn')) return 'ally';
    return 'truce';
}
export function compactEndingLine(ending: CompactEnding, story: CompactStoryLedger): CompactLine {
    if (ending === 'ally') return R(story.exchange === 'hear-out'
        ? 'Under the blue cover. Give me a hand with the cart?'
        : 'Here. You left my name out of your report. I’d like it next to yours on this one.');
    if (ending === 'enemy') return R('I’ve got it. I’m not giving you another name.');
    return R(story.cover === 'cover'
        ? 'You can take it. You kept me out of your report. We’ll call it even.'
        : 'Take it. You put my name in that report, but you kept theirs out of Renji’s hands. We’re even.');
}
export function compactDispositionEcho(disposition?: string): CompactLine {
    if (disposition === 'release') return R('You let me go at the saddle. If you take the front gate, I can get the guards to follow my wagon.');
    if (disposition === 'turn') return R('One door, remember? I can unlatch the service stair once. I still have to work this road tomorrow.');
    return R('I gave you Kuroto’s name. By nightfall Kat had my route.');
}
export function compactCoverEcho(story: CompactStoryLedger): CompactLine {
    return R(story.cover === 'cover'
        ? 'You left my name out of that report. I should’ve come straight to you.'
        : 'Our contact saw my name in your report. They won’t open that door for me again.');
}

/** Reconstruct the authored pages from the ledger, never from live office-holders.
 * The same callbacks are used on first play and in the read-only journal. */
export function compactOpening(player: string, impression?: 'seal' | 'name'): CompactLine[] {
    return [R(`${player}? ${impression === 'name' ? 'You asked which copy to give her. The one that said Mina.'
        : impression === 'seal' ? 'I’m the one who left you those two dispatches. Same split flame on both, remember?'
            : 'Your instructor said to look for the one who checks a seal twice.'}`), ...COMPACT_STORY[15].intro];
}
export function compactConclusion(chapter: CompactChapter, story: CompactStoryLedger, disposition?: string): CompactLine[] {
    const lines = [...COMPACT_STORY[chapter].close];
    switch (chapter) {
        case 15:
            lines.unshift(disposition === 'turn' ? R('I can get you through one door. In return, you keep me on the road.')
                : disposition === 'release' ? R('You’re letting me go? I haven’t even told you who signed for those wagons.')
                    : R('Kuroto signed the order for those wagons. He runs the whole Oath. If they find out I told you, I’ll lose this route.'));
            break;
        case 35:
            lines.unshift(story.exchange === 'hear-out'
                ? n('You sit under the blue cover. Ritsu waits for the patrol to pass before marking a service stair on your map.')
                : n('Ritsu wipes a split lip. They leave the map folded and tap the wagon rail twice.'));
            break;
        case 50:
            lines.unshift(story.cover === 'cover' ? p('I put down the sack count. I left your name out.')
                : p('I wrote down what I saw. Including your name.'));
            break;
        case 75:
            lines.unshift(story.promise === 'keep-evidence' ? n('You keep the signed pass for the carter’s defense. The families bolt the service door behind them.')
                : story.cover === 'cover' ? n('The mill wheel churns the pass to pulp. The last family through props the service door open for you.')
                    : n('The mill wheel churns the pass to pulp. The families get away, but the service stair has been bricked up since your report.'));
            break;
        case 85:
            if (story.intent) lines.unshift(story.intent === 'trust' ? p('When I go back for Kuroto, wait at the foot of that stair. I’m counting on you.') : p('When I go back for Kuroto, I want that stair empty.'));
            break;
        case 100:
            if (story.promise) lines[0] = story.promise === 'keep-evidence'
                ? n('A clerk writes the first family back into the ledger. You hand over the signed pass for the carter’s defense.')
                : n('The first family gives the clerk their names twice. Once for the ledger and again as witnesses for the carter.');
            if (story.intent === 'trust') lines.unshift(n('Ritsu comes in from the lower stair, chalk still on their hands.'));
            if (story.intent === 'prepare-alone') lines.unshift(n('Nobody waits at the foot of the stair.'));
            if (story.ending) {
                lines.push(R('Mina. With an a. It took the clerk four tries to get it right.'),
                    p('And the second copy?'), compactEndingLine(story.ending, story),
                    story.ending === 'ally' ? n('Ritsu takes one handle of the full cart. You take the other.')
                        : story.ending === 'enemy' ? n('The duplicate is gone. Across the bridge a courier in a familiar coat is already running.')
                            : n('Ritsu leaves the copy under a chipped cup. Neither of you follows the other home.'));
            }
            break;
    }
    return lines;
}
