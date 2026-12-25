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
        ? 'You can take it. You kept me out of your report. That’s worth one copy.'
        : 'Take it. I’m still angry about that report. But Renji never got one address off you.');
}
export function compactDispositionEcho(disposition?: string): CompactLine {
    if (disposition === 'release') return R('You let me go at the saddle, so I owe you one. Take the front gate at the War Compound and I’ll get the guards to follow my wagon.');
    if (disposition === 'turn') return R('One door, remember? I can unlatch the War Compound’s service stair once. I still have to work this road tomorrow.');
    return R('I gave you Kuroto’s name. By nightfall Kat had my route.');
}
export function compactCoverEcho(story: CompactStoryLedger): CompactLine {
    return R(story.cover === 'cover'
        ? 'You kept my name out of your report. I should’ve come to you first.'
        : 'The guard who opens the service stair for me saw my name in your report. They won’t do it again.');
}

/** Reconstruct the authored pages from the ledger, never from live office-holders.
 * The same callbacks are used on first play and in the read-only journal. */
export function compactOpening(player: string, impression?: 'seal' | 'name'): CompactLine[] {
    return [R(`${player}? ${impression === 'name' ? 'You asked which copy to give her. The one that said Mina.'
        : impression === 'seal' ? 'I’m the one who left you those two dispatches. Same split flame on both, remember?'
            : 'If your instructor sent you after the blue wagon, I’m the courier you’re looking for.'}`), ...COMPACT_STORY[15].intro];
}
export function compactConclusion(chapter: CompactChapter, story: CompactStoryLedger, disposition?: string): CompactLine[] {
    const lines = [...COMPACT_STORY[chapter].close];
    switch (chapter) {
        case 15:
            lines.unshift(disposition === 'turn' ? R('Find out where those wagons go and I’ll get you through one door there. In return, nobody hears my name. I need this route.')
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
            lines.unshift(story.promise === 'keep-evidence' ? n('You keep the signed pass for the carter’s defense. Ritsu won’t look at you. Back at the outpost, the families bolt the service door behind them.')
                : story.cover === 'cover' ? n('The mill wheel churns the pass to pulp. Back at the outpost, the last family through props the service door open for you.')
                    : n('The mill wheel churns the pass to pulp. The families get away, but the War Compound’s service stair has been bolted since your report.'));
            break;
        case 85:
            if (story.intent) lines.unshift(story.intent === 'trust' ? p('When I go back for Kuroto, wait at the foot of that stair. I’m counting on you.') : p('When I go back for Kuroto, I want that stair empty.'));
            break;
        case 100:
            if (story.promise) lines[0] = story.promise === 'keep-evidence'
                ? n('Out on the road, a Census clerk counts the payments on Kuroto’s list and writes the names back into the ledger. You hand over the signed pass in time for the carter’s hearing. The clerk turns it over and starts copying the addresses.')
                : n('Out on the road, a Census clerk counts the payments on Kuroto’s list and writes the names back into the ledger. The first family gives their names twice, the second time as witnesses for the carter.');
            if (story.intent === 'trust') lines.unshift(n('Ritsu comes in from the lower stair, chalk still on their hands.'));
            if (story.intent === 'prepare-alone') lines.unshift(n('Nobody waits at the foot of the stair.'));
            if (story.ending) {
                lines.push(R('They let me see the carter. I told him it was me. He asked if his kid had eaten.'), R('Mina. With an a. It took the clerk four tries to get it right.'),
                    p('What about your copy of the names?'), compactEndingLine(story.ending, story),
                    story.ending === 'ally' ? n('Ritsu takes one handle of the full cart. You take the other.')
                        : story.ending === 'enemy' ? n('Ritsu buttons the copy inside their coat. They’re over the bridge before the clerk looks up.')
                            : n('Ritsu leaves the copy under a chipped cup and picks up the next bag of dispatches.'));
            }
            break;
    }
    return lines;
}
