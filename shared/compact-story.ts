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
    n('Half the Academy is sheltering from the rain. A courier your age lays two dispatches on your assignment and weighs them down with a chipped cup.'),
    { speaker: 'Courier', portrait: '/portraits/wanderer-courier.webp', text: 'Mind these for me? I’m late for the east gate. Give one to the woman by the blue wagon.' },
    p('Which one?'),
    n('The courier is already across the yard. Both seals show a split flame. On one copy, someone has changed “Mino” to “Mina.”'),
] as const;

export const COMPACT_GATE_SCENE = [
    n('A child knocks twice. Ritsu pulls a loose brick from the wall and passes a bag of flour through. A woman on the other side hands it to the next family.'),
    p('Your tally says no one lives here.'),
    R('That’s my mother. Mina, with an a. She took in three more last month.'),
    p('Mina’s on the collection list. Twelve marks beside her door.'),
    R('One for every month since the Census listed her as dead. She still has to pay.'),
    kat('You. Step away from the wall.'),
    R('The stair’s clear. I can get them down if you keep her here.'),
] as const;

export const COMPACT_FINAL_CONFRONTATION = [
    n('A list of names hangs over the coals. Kuroto holds the cord.'),
    K('My brother swore the Caldera Oath. He died hauling those carts over the pass. Do I tell the next man he can stay home if he asks?'),
    p('This page says Mina’s dead. How did your men collect from her twelve times this past year?'),
    K('Then you’ve brought me a page to correct.'),
    p('I saw Mina at her door, Kuroto. Burn that page and you’ve still got a witness.'),
    K('Keep watching. Tell me what you see when the coals turn white.'),
] as const;

export const COMPACT_INTENT_SCENE = [n('Ritsu tips a stub of chalk out of a chipped cup and draws two lines on the stone. One leads to the furnace, the other back down the stair.'),
    R('I can watch the stair for you. After the mill, I’m asking first. Do you want me there?')];


/** Born in the ration stair below Cinderhold, Ritsu took the courier’s oath to
 * put their household back on the public ledger. When the copied names no
 * longer matched the doors, they started carrying two dispatches: one for
 * the watch and one for the families. They want a witness, not a rescue. */
export const COMPACT_STORY: Readonly<Record<CompactChapter, CompactStoryBeat>> = {
    15: {
        title: 'Someone knows your name',
        intro: [n('The courier’s already at the toll post, two dispatches under one arm. Their sandals are dry. Yours are full of river mud.'),
            p('How did you get here first?'),
            R('Footbridge under the mill. You only try the ford once with a sack of flour. I’m Ritsu. I run dispatches for the Caldera Oath.'),
            R('They sent me to see who was following the blue wagon. If you’re taking me in, you’ll have to catch me.')],
        close: [R('See that patch on the blue cover? I wrote two dispatches for that wagon.')],
        returnLine: 'Ritsu is still at the split-flame toll post on Northroad Saddle.',
    },
    25: {
        title: 'The empty wagons',
        intro: [n('The carter hangs a blue wagon cover over the hitching rail. Water drips through the stitching on the patch.'),
            carter('Half the pass washed out. I turned back before first bell. Go on, look at the wheels.'),
            kat('The load never left this yard. Here. A blank tally and a key that hasn’t left my belt.'),
            p('If nothing left the yard, why draw up a tally?'),
            kat('Ask your carter. He signed the bottom.')],
        close: [n('Both tallies bear the same wagon number. Only the night copy has a column for children.'),
            R('He stopped just past the yard to let them climb in. Meet me at Ashbrook Hills before you tell anyone.')],
        returnLine: 'The carter says he turned back. Kat says the load never left.',
    },
    35: {
        title: 'The second meeting',
        intro: [R('The watch gets the copy with the wagon number. The one I take to the families tells them where to wait.'),
            R('You can have your rematch. Or you can sit down and let me show you how we get past the watch.')],
        close: [R('See the two knots on the gate cord? At second bell they open the front gate to let the empty wagons out.')],
        returnLine: 'Ritsu waits by the blue wagon at Ashbrook Hills.',
    },
    50: {
        title: 'Behind the gate', clan: 'caldera',
        intro: [n('Kat signs the night guard into a small outpost below the War Compound. A clerk counts flour on the way in and empty crates on the way out.'),
            p('I thought that flour was for the watch. Why do the white footprints go down the stairs?'),
            R('Wait for the guard to change. I’ll take you down.')],
        close: [n('The report dries on the sill. A family crosses the yard with everything they own in one flour sack.'),
            R('Mina leaves the loose brick out at night. Says the next family won’t know where to knock.')],
        returnLine: 'The tally puts the blue wagon at the outpost below the War Compound.',
    },
    65: {
        title: 'Terms of the Compact',
        intro: [n('Three statements are attached to the order. In the first, a guard asks if a family can pay in flour instead of standing watch.'),
            K('I buried the last three people who volunteered. If one household can buy its way out, who stands the next watch?'),
            n('At the freight lift, Renji runs a thumb over a mended link and counts the passengers.'),
            I('Eight’s the limit. Driver, get off. I’m not replacing that chain again.'),
            n('Virath dips a brush. A woman across the desk spells out her name for the third time.'),
            V('I have the spelling, madam. I’m asking whose name I should cross out to make room for yours.')],
        close: [n('You lay the order flat. Kuroto assigned the patrol. Renji closed the corridor. The names were crossed out under Virath’s seal.'),
            n('The carter hands you a signed page. It authorizes him to guide the families out. On the back he’s listed every door he’ll visit.'),
            p('I’ll have him wait at the old mill. That stays between us.'),
            R('I can keep the patrol off that road.'),
            p('He’s got a child at home, Ritsu. I need your word.'),
            R('I promise. He’ll get home safe.')],
        returnLine: 'All three seals are on the same order.',
    },
    75: {
        title: 'The broken promise',
        intro: [n('The blue cover hangs from the mill rail. Renji’s patrol has taken the carter who was to guide the families out.'),
            p('You promised he’d get home, Ritsu. His kid’s still waiting.'),
            R('I sent Renji to the mill. His men were at my mother’s door. The families were already coming down the stairs.'),
            p('The carter had permission. I’ve got his signed pass right here.'),
            R('Turn it over. If you hand it in, they’ll have every address.')],
        close: [R('I’ll tell him who sent Renji. He ought to hear it from me.')],
        returnLine: 'The signed pass could clear the carter. Destroying it keeps the families’ addresses out of Renji’s hands.',
    },
    85: {
        title: 'A way inside', clan: 'caldera',
        intro: [R('You can hear the furnace through the archive wall. Are you going in after Kuroto?'),
            p('Not yet. I want the plans first. I need to know where that lower stair comes out.')],
        close: [n('Outside, you mark the lower stair on your copy of the plan. You can barely hear the furnace from here.'),
            R('Keep the sketch. If the alarm goes up, get out. Don’t wait for me.')],
        returnLine: 'Copy the plans in the archive and get out. Kuroto can wait.',
    },
    100: {
        title: 'The seat goes empty', clan: 'caldera',
        intro: [R('If Kuroto asks which names I want put back, give him the whole list. My mother can wait her turn.'),
            K('Hear that bell? The moment it stops, Renji and Virath will both swear this road’s theirs.')],
        close: [n('Out on the road, the first family spells out its name. A clerk writes it back in the ledger.')],
        returnLine: 'Defeat Kuroto and get out of the War Compound.',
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
        ? 'Under the blue cover. You sat there and heard me out once. Give me a hand with the cart?'
        : 'Here. You left my name out of your report. I’d like it next to yours on this one.');
    if (ending === 'enemy') return R('I’ve got it. You put me in your report and kept that page of addresses. You’re not getting another name from me.');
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
                : disposition === 'release' ? R('You’re letting me go? I haven’t even told you who signed the order.')
                    : R('Kuroto signed the order. If they find out I told you, I’ll lose this route.'));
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
            if (story.intent === 'trust') lines.unshift(n('Ritsu comes in from the lower stair, chalk still on their hands. They kept watch.'));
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
