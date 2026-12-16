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
const n = (text: string): CompactLine => ({ speaker: 'Narrator', text });
const p = (text: string): CompactLine => ({ speaker: 'Player', text });
const kat = (text: string): CompactLine => ({ speaker: 'Kat', text, portrait: '/npc-portraits/kat.avif' });
const carter = (text: string): CompactLine => ({ speaker: 'Carter', text });

export const COMPACT_DISPATCH = [
    n('The rain has driven half the Academy under the eaves. A courier about your age sets a chipped cup on your assignment.'),
    { speaker: 'Courier', portrait: '/portraits/wanderer-courier.webp', text: 'Hold these down for me? I’m due at the east gate. Give one to the woman with the blue wagon.' },
    p('Which one?'),
    n('The courier is already across the yard. Two copies. The wax bears the same split flame, but on one of them someone has changed “Mino” to “Mina.”'),
] as const;

export const COMPACT_GATE_SCENE = [
    n('A child knocks on the wall twice. Ritsu slides a flour sack through a gap left by a loose brick. Another pair of hands reaches in after it.'),
    p('Your tally says no one lives here.'),
    R('That’s my mother. Mina, with an a. Last month she took in three more.'),
    p('Mina’s door is on the collection list. I saw twelve marks beside it.'),
    R('One for every month since the Census listed her as dead. They still come for her share.'),
    kat('You. Step away from the wall.'),
    R('The stair is still clear. Do what you came to do.'),
] as const;

export const COMPACT_FINAL_CONFRONTATION = [
    n('A list of names hangs over the coals. Kuroto holds the cord.'),
    K('My brother signed that oath. He died bringing those carts up the pass. Do I ask the next family for a son and tell them the promise was optional?'),
    p('Ask Mina. You’ve been collecting your share from her for a year. According to this page, she isn’t even alive.'),
    K('Then you’ve brought me a page to correct.'),
    p('I brought you a witness.'),
    K('Stay close when the coals turn white. You’ll learn what I gave for that road.'),
] as const;

export const COMPACT_INTENT_SCENE = [n('Ritsu takes a piece of chalk from the same chipped cup. Two lines on the stone: one to the furnace, one back out.'),
    R('I’ll be at the second line if you want me there. This time I need you to say it.')];


/** Born in the ration stair below Cinderhold, Ritsu took the courier’s oath to
 * put their household back on the public ledger. When the copied names no
 * longer matched the doors, they started carrying two dispatches: one for
 * the watch and one for the families. They want a witness, not a rescue. */
export const COMPACT_STORY: Readonly<Record<CompactChapter, CompactStoryBeat>> = {
    15: {
        title: 'Someone knows your name',
        intro: [n('The courier has beaten you to the toll post. Their sandals are dry. Yours are full of river mud.'),
            p('How did you get here first?'),
            R('There’s a footbridge under the mill. Nobody on the patrol map ever had to carry flour. I’m Ritsu. Caldera Oath courier.'),
            R('They sent me to find out if you were following the blue wagon. If you’re taking me in, show me you can keep up.')],
        close: [R('I carried the duplicate. If you want the rest, look for the wagon with the patched blue cover.')],
        returnLine: 'Ritsu is still at the split-flame toll post on Northroad Saddle.',
    },
    25: {
        title: 'The empty wagons',
        intro: [n('The patched blue cover is still wet. The carter has hung it over the hitching rail to dry.'),
            carter('Half the pass washed out. I turned back before the first bell. Check the wheels if you don’t believe me.'),
            kat('The load never left this yard. Here. A blank tally and a key that hasn’t left my belt.'),
            p('There are two sets of numbers on that sheet. What were you counting?'),
            kat('Ask your carter. He signed the bottom.')],
        close: [n('The track ends at the Foothills. The duplicate tally names the same wagon the carter described. Neither story was entirely false.'),
            R('The wagon left empty. The marked weight was people, not grain. Find me at the hills before you tell anyone.')],
        returnLine: 'The Logbook keeps either account until you compare it with an independent lead.',
    },
    35: {
        title: 'The second meeting',
        intro: [R('I used to carry two dispatches because I thought paper was easier to save than people. Now I’m not sure who I handed either copy to.'),
            R('You can ask me again with your guard up. Or leave your hands where I can see them, and let me tell you about the families.')],
        close: [R('Watch the cord at the gate. Two knots means the second bell. Even the Oath has to let the empty wagons out.')],
        returnLine: 'Ritsu waits beside the wagon at Ashbrook Hills. You can return for the exchange or the rematch.',
    },
    50: {
        title: 'Behind the gate', clan: 'caldera',
        intro: [n('Kat signs the night guard into a small outpost below the War Compound. A clerk counts flour on the way in and empty crates on the way out.'),
            p('If the flour went up to the furnace, why does that porter have flour on the bottoms of his feet?'),
            R('Come down at the change of guard. I’ll show you where he walked.')],
        close: [n('The report dries on the sill. A family crosses the yard with everything they own in one flour sack.'),
            R('Mina leaves the loose brick out at night. Says the next family won’t know where to knock.')],
        returnLine: 'If you lose the outpost run, the duplicate tally stays yours. The front gate remains available.',
    },
    65: {
        title: 'Terms of the Compact',
        intro: [n('Three statements are attached to the order. In the first, a guard asks Kuroto to excuse a family from watch duty.'),
            K('I buried the last three people who volunteered. If one household can buy its way out, who stands the next watch?'),
            n('At the freight lift Renji checks a cart, then crosses a number off the wall himself.'),
            I('The chain takes eight. That cart carries nine. Tell me which one you’ll leave here and I’ll stamp the pass.'),
            n('Virath dips a brush. A woman across the desk spells out her name for the third time.'),
            V('You’ve come with the wrong witness. I can enter you today if I remove somebody else. Who would you like it to be?')],
        close: [n('All three seals appear on the same district order. Kuroto chose the patrol, Renji closed the corridor, Virath scratched out the names.'),
            n('The carter presses a signed page into your hands. The front clears him to guide the families out. On the back, in his own hand, is every door he’ll visit.'),
            p('I’ll send him ahead to the old mill. You and I are the only ones who know where he’ll wait.'),
            R('I can keep the patrol off that road.'),
            p('He’s got a child at home. I need your word.'),
            R('I promise. He’ll get home safe.')],
        returnLine: 'Review the three factions’ signatures in the Logbook. The original personal case does not move with public leadership.',
    },
    75: {
        title: 'The broken promise',
        intro: [n('The carter’s blue cover hangs from the mill rail. Renji’s patrol has taken your guide.'),
            p('You promised me he’d be safe.'),
            R('I sent Renji to the mill. His men were at my mother’s door. I had to get them away before the families came out.'),
            p('That signed page would get him out.'),
            R('Turn it over. If you hand it in, they’ll have every address.')],
        close: [R('Either way, the guide will know who made that choice. I’ll be the one to tell him.')],
        returnLine: 'Your promise stays recorded. If the contact is gone, use the ordinary approach and the fallback leads.',
    },
    85: {
        title: 'A way inside', clan: 'caldera',
        intro: [R('We can hear the furnace from here. After that door, nobody gets to pretend they were just carrying a message.'),
            p('First I’ll copy the plan in the archive. If that lower stair doesn’t lead outside, neither of us goes in.')],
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

/** Reconstruct the authored pages from the ledger, never from live office-holders.
 * The same callbacks are used on first play and in the read-only journal. */
export function compactOpening(player: string, impression?: 'seal' | 'name'): CompactLine[] {
    return [R(`${player}? ${impression === 'name' ? 'It was Mina. You turned the two copies over three times to check.'
        : impression === 'seal' ? 'I saw you press your thumb into the split flame. You almost left half the wax on that cup.'
            : 'Your instructor told me who to look for. You’re the one person in this village who checks a seal twice.'}`), ...COMPACT_STORY[15].intro];
}
export function compactConclusion(chapter: CompactChapter, story: CompactStoryLedger, disposition?: string): CompactLine[] {
    const lines = [...COMPACT_STORY[chapter].close];
    switch (chapter) {
        case 15:
            lines.unshift(disposition === 'turn' ? R('I can get you through one door. In return you keep me on the road.')
                : disposition === 'release' ? R('You’re letting me go? I haven’t even told you who signed the order.')
                    : R('Kuroto signed the order. If they find out I told you, I’ll lose this route.'));
            break;
        case 35:
            lines.unshift(story.exchange === 'hear-out'
                ? n('You let Ritsu hold the report while you read the map. They could tear it up. Instead, they mark a service stair in chalk.')
                : n('Ritsu wipes a split lip. They leave the small map folded, but tap the guard post twice.'));
            break;
        case 50:
            lines.unshift(story.cover === 'cover' ? p('I put down the sack count. I left your name out.')
                : p('I wrote down what I saw. Including your name.'));
            break;
        case 75:
            lines.unshift(story.promise === 'keep-evidence' ? n('You seal the page in the guide’s defense. The families bolt the service stair behind them.')
                : story.cover === 'cover' ? n('You give the families time to leave. One of them slips back to prop the service door for you.')
                    : n('The families get away. The guard knows Ritsu’s name now. Someone has bricked up the service stair.'));
            break;
        case 85:
            if (story.intent) lines.unshift(story.intent === 'trust' ? p('I’m counting on you at the second line.') : p('When I come out, I want the stair empty.'));
            break;
        case 100:
            if (story.intent === 'trust') lines.unshift(n('A fresh chalk line shines beneath the soot. Ritsu waited long enough to mark the last step.'));
            if (story.intent === 'prepare-alone') lines.unshift(n('Nobody waits at the bottom. Ritsu kept that promise, at least.'));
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
