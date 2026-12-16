import type { CompactClan } from './compact-hideouts.js';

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
export type CompactLine = { speaker: string; text: string; portrait?: string };
export type CompactStoryBeat = { title: string; intro: readonly CompactLine[]; close: readonly CompactLine[]; returnLine: string; clan?: CompactClan };

const R = (text: string): CompactLine => ({ speaker: 'Ritsu', text, portrait: '/portraits/wanderer-courier.webp' });
const K = (text: string): CompactLine => ({ speaker: 'Kuroto', text, portrait: '/npc-portraits/kuroto.avif' });
const I = (text: string): CompactLine => ({ speaker: 'Renji', text, portrait: '/npc-portraits/renji.avif' });
const V = (text: string): CompactLine => ({ speaker: 'Virath', text, portrait: '/npc-portraits/virath.avif' });
const n = (text: string): CompactLine => ({ speaker: '', text });

/** Born in the ration stair below Cinderhold, Ritsu took the courier’s oath to
 * put their household back on the public ledger. When the copied names no
 * longer matched the doors, they started carrying two dispatches: one for
 * the watch and one for the families. They want a witness, not a rescue. */
export const COMPACT_STORY: Readonly<Record<CompactChapter, CompactStoryBeat>> = {
    15: {
        title: 'Someone knows your name',
        intro: [R('I’m Ritsu. Caldera Oath courier.'), R('A whole convoy has gone missing. Before I tell you whose orders put it on the road, show me you can keep up.')],
        close: [R('I carried the duplicate. If you want the rest, look for the wagon with the patched blue cover.')],
        returnLine: 'Ritsu is still at the split-flame toll post on Northroad Saddle.',
    },
    25: {
        title: 'The empty wagons',
        intro: [n('At Ashbrook Hills, a carter says a storm turned the convoy back. The road is dry, but his blue cover is still wet.'),
            R('My quartermaster says it never left. That would explain the blank tally. It would not explain the fresh wheel tracks.')],
        close: [n('The track ends at the Foothills. The duplicate tally names the same wagon the carter described. Neither story was entirely false.'),
            R('The wagon left empty. The marked weight was people, not grain. Find me at the hills before you tell anyone.')],
        returnLine: 'The Logbook keeps either account until you compare it with an independent lead.',
    },
    35: {
        title: 'The second meeting',
        intro: [R('I used to carry two dispatches because I thought paper was easier to save than people. Now I’m not sure who I handed either copy to.'),
            R('You can ask me again with your guard up. Or leave your hands where I can see them, and let me tell you about the families.')],
        close: [R('Under the Foothills you will find a service stair and a gate the Oath cannot keep closed. Remember which one you owe to me.')],
        returnLine: 'Ritsu waits beside the wagon at Ashbrook Hills. You can return for the exchange or the rematch.',
    },
    50: {
        title: 'Behind the gate', clan: 'caldera',
        intro: [n('Under the War Compound, the night delivery is late. A guard counts flour on the way in, but counts only empty crates on the way out.'),
            R('The stair is supposed to serve the furnace. I have been serving the people on the other side of it.')],
        close: [n('On the far side of the exit, the names beneath the false tally are still legible. Ritsu waits for you to decide whose name belongs in the report.'),
            R('I won’t pretend I didn’t lie. Just don’t call those doors empty.')],
        returnLine: 'If you lose the outpost run, the duplicate tally stays yours. The front gate remains available.',
    },
    65: {
        title: 'Terms of the Compact',
        intro: [K('If an oath does not mean the same thing to the guard and the hungry person, it means nothing. I keep it even when it hurts.'),
            I('I decide who gets through the gate. Take my bars away and count how many people stand outside at dusk.'),
            V('I decide which names enter the record. That’s why there is always more room on the other side of the line.')],
        close: [n('All three seals appear on the same district order. Kuroto chose the patrol, Renji closed the corridor, Virath scratched out the names.'),
            R('It takes three signatures to keep a disappearance tidy. Only one of us has to make it messy.')],
        returnLine: 'Review the three factions’ signatures in the Logbook. The original personal case does not move with public leadership.',
    },
    75: {
        title: 'The broken promise',
        intro: [n('The arranged contact fails to come. Ritsu arrives with the gate ledger open, but the page with the missing families has been torn out.'),
            R('I gave Renji the road they had already left. He needed a place to send his people. I needed him to stop looking at their doors.')],
        close: [R('The gate will be watched now. The ordinary approach remains open. If I can’t give you the stair, I can at least tell you where it ends.')],
        returnLine: 'Your promise stays recorded. If the contact is gone, use the ordinary approach and the fallback leads.',
    },
    85: {
        title: 'A way inside', clan: 'caldera',
        intro: [R('We can hear the furnace from here. After that door, nobody gets to pretend they were just carrying a message.'),
            n('Take the plans from the archive niche and prove the route out before attempting the final breach.')],
        close: [n('You emerge with a sketch of the main corridor and the extraction stair. There is a place for a second line if Ritsu can still get you there.'),
            R('Don’t wait for my signal if it doesn’t come. The plan is yours now.')],
        returnLine: 'Scout the archive niche and return to the exit. This advance operation never requires the commander fight.',
    },
    100: {
        title: 'The seat goes empty', clan: 'caldera',
        intro: [R('I want the families back on the ledger. I don’t want you to promise they will be safe forever.'),
            K('When that bell stops, the other two will hear it first. Don’t mistake my absence for an empty road.')],
        close: [n('You leave through the stair you marked before the breach. Behind you, the furnace is still warm. Ahead, the first family reads its name back into the record.')],
        returnLine: 'The final breach stays Kuroto’s even if the world operation has a different ruler. Only extraction closes it.',
    },
};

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
        ? 'You listened at the wagon when you could have made me fight. I’m still here. Let’s take the next copy together.'
        : 'You kept my cover at the gate. Next time I’ll carry the truth where someone can read it. Walk with me?');
    if (ending === 'enemy') return R('You put my name in the report and kept the page I asked you to let go. That’s your right. If you need another courier, don’t look for me.');
    return R(story.cover === 'cover'
        ? 'You kept my name out of the report. That makes this a truce, not a promise. Leave a spare copy if the road changes.'
        : 'The report carried my name. You still gave the families time to leave. That’s enough for a truce. Meet me on a road without a gate next time.');
}
export function compactDispositionEcho(disposition?: string): CompactLine {
    if (disposition === 'release') return R('You let me walk away at the saddle. I remembered. I’ll draw the watch off the first gate, but that doesn’t make me yours.');
    if (disposition === 'turn') return R('I gave you a stair, not my whole allegiance. You are the first person to let me mean both of those things.');
    return R('You made me name Kuroto. They gave my route to Kat that night. If you want to know where I go now, ask me here.');
}
export function compactCoverEcho(story: CompactStoryLedger): CompactLine {
    return R(story.cover === 'cover'
        ? 'You left my name out when the compound fell. I owed you the warning before you saw the empty contact house.'
        : 'My name was in your report. I don’t blame you for writing it, but our contact will not put their name beside mine again.');
}
