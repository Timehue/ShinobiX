import { R, K, I, V, n, p, kat, carter, type CompactStoryScript } from './compact-lines.js';

// The Compact's fixed scenes. The server and tests import this module as
// written. The client build (vite.config.ts, compactScriptJson) ships the
// same values as an on-demand JSON asset instead of bundled code. The
// casebook (CompactEntry) waits for compactScriptReady() before it renders,
// so every scene is still read synchronously. The world-map field contact
// reads no scene and does not wait: a late marker falls outside the camera's
// first framing. Anything else that reads these tables must wait too.
export function compactScriptReady(): Promise<void> {
    return Promise.resolve();
}

export const COMPACT_DISPATCH = [
    n('Half the Academy is sheltering from the rain. A courier your age lays two dispatches on your assignment and weighs them down with a chipped cup.'),
    { speaker: 'Courier', portrait: '/portraits/cinematic/compact/ritsu.webp', text: 'Mind these for me? I’m late for the east gate. Give one to the woman by the blue wagon.' },
    p('Which one?'),
    n('The courier is already across the yard. Both seals show a split flame. On one copy, someone has changed “Mino” to “Mina.”'),
] as const;

export const COMPACT_GATE_SCENE = [
    n('A child knocks twice. Ritsu pulls a loose brick from the wall and passes a bag of flour through. A woman on the other side hands it to the next family.'),
    p('Your tally says no one lives here.'),
    R('That’s my mother. Mina, with an a. She took in three more last month.'),
    p('Mina’s on the collection list. Twelve marks beside her door.'),
    R('One for every month since the Census listed her as dead. She still has to pay.'),
    kat('Who’s there? Step into the light.'),
    R('The stair’s clear. I can get them down if you keep her here.'),
] as const;

export const COMPACT_FINAL_CONFRONTATION = [
    n('A list of names hangs over the coals. Kuroto holds the cord.'),
    K('My brother swore the Oath. He died hauling a cart over that pass. Do I send the next driver home?'),
    p('This says Mina’s dead. Your men collected from her twelve times.'),
    K('Then you’ve brought me a page to correct.'),
    p('I saw Mina at her door. Give me the list.'),
    K('Then reach over the fire and take it. Be quick. Those coals are nearly white.'),
] as const;

export const COMPACT_INTENT_SCENE = [n('Ritsu tips a stub of chalk out of a chipped cup and draws two lines on the stone. One leads to the furnace, the other back down the stair.'),
    R('I can watch the stair for you. After the mill, I’m asking first. Do you want me there?')];


/** Born in the ration stair below Cinderhold, Ritsu took the courier’s oath to
 * put their household back on the public ledger. When the copied names no
 * longer matched the doors, they started carrying two dispatches: one for
 * the watch and one for the families. They want a witness, not a rescue. */
export const COMPACT_STORY: CompactStoryScript = {
    15: {
        title: 'Someone knows your name',
        intro: [n('The courier’s already at the toll post, two dispatches under one arm. Their sandals are dry. Yours are full of river mud.'),
            p('How did you get here first?'),
            R('Footbridge under the mill. You only try the ford once with a sack of flour. I’m Ritsu. I run dispatches for the Caldera Oath.'),
            R('They sent me to see who was following the blue wagon. That’s far enough.')],
        close: [R('See that patch on the blue cover? I wrote two dispatches for that wagon, and they don’t match.')],
        returnLine: 'Ritsu is still at the split-flame toll post on Northroad Saddle.',
    },
    25: {
        title: 'The empty wagons',
        intro: [n('The carter hangs a blue wagon cover over the hitching rail. Kat, the Caldera Oath’s quartermaster, watches water drip through the stitching on the patch.'),
            carter('Half the pass washed out. I turned back before first bell. Go on, look at the wheels.'),
            kat('The load never left this yard. Here. Not one sack on the tally, and the key hasn’t left my belt.'),
            p('If nothing left the yard, why draw up a tally?'),
            kat('Ask your carter. He signed the bottom.')],
        close: [n('Both tallies bear the same wagon number. Only the night copy has a column for children.'),
            R('He stopped just past the yard so the families could climb in. Meet me at Ashbrook Hills before you tell anyone.')],
        returnLine: 'The carter says he turned back. Kat says the load never left.',
    },
    35: {
        title: 'The second meeting',
        intro: [R('Those families were struck off the ration ledger. No name, no flour. The carter’s been moving them in the empty wagons.'), R('The watch gets the copy with the wagon number. The one I take to the families tells them where to wait.'),
            R('You can have your rematch. Or you can sit down and let me show you how we get past the watch.')],
        close: [R('Two knots in the watch cord mean second bell. That’s when the War Compound opens its front gate to let the empty wagons out.')],
        returnLine: 'Ritsu waits by the blue wagon at Ashbrook Hills.',
    },
    50: {
        title: 'Behind the gate', clan: 'caldera',
        intro: [n('Kat signs the night guard into a small outpost below the War Compound. A clerk counts flour on the way in and empty crates on the way out.'),
            p('I thought that flour was for the watch. Why do the white footprints go down the stairs?'),
            R('Wait for the guard to change. I’ll take you down.')],
        close: [n('The report dries on the sill. A family crosses the yard with everything they own in one flour sack.'),
            R('Mina leaves the loose brick out at night so the next family knows where to knock.')],
        returnLine: 'The tally puts the blue wagon at the outpost below the War Compound.',
    },
    65: {
        title: 'Terms of the Compact',
        intro: [n('Three clans share these roads under an agreement called the Compact, and all three have sealed the same patrol order. At the Caldera Oath’s gate, a guard asks Kuroto, the clan’s commander, if a family can pay in flour instead of standing watch.'),
            K('I buried the last three people who volunteered. If one household can buy its way out, who stands the next watch?'),
            n('At the freight lift, Renji of the Iron Seal runs a thumb over a mended link and counts the passengers.'),
            I('Eight’s the limit. Driver, get off. I’m not replacing that chain again.'),
            n('Virath of the Census dips a brush. A woman across the desk spells out her name for the third time.'),
            V('I have the spelling, madam. I’m asking whose name I should cross out to make room for yours.')],
        close: [n('You lay the order flat. Virath strikes the families off the ledger, Renji closes the supply corridor, and Kuroto’s patrol picks up anyone who tries to leave.'),
            n('The carter hands you a signed page. It’s his Census pass to guide families out, dated before the patrol order. On the back he’s listed every door he’ll visit, and he doesn’t want it found on him.'),
            p('I’ll have him wait at the old mill. That stays between us.'),
            R('I can keep the patrol off that road.'),
            p('He’s got a child at home, Ritsu. I need your word.'),
            R('I promise. He’ll get home safe.')],
        returnLine: 'All three seals are on the same order.',
    },
    75: {
        title: 'The broken promise',
        intro: [n('The blue cover hangs from the mill rail. Renji’s Iron Seal patrol took the carter before he could lead the families out.'),
            p('You promised he’d get home, Ritsu. His kid’s still waiting.'),
            R('I sent Renji here. His men were at my mother’s door asking who drove the blue wagon. The families were still on the stairs. I gave them the carter so they’d leave.'),
            p('The carter gave me a signed pass from the Census. It could clear him. Look.'),
            R('Turn it over. If you hand it in, they’ll have every address.')],
        close: [R('If they let me see the carter, I’ll tell him I sent Renji.')],
        returnLine: 'The signed pass could clear the carter. Destroying it keeps the families’ addresses out of Renji’s hands.',
    },
    85: {
        title: 'A way inside', clan: 'caldera',
        intro: [R('You can hear the furnace through the archive wall. Kuroto’s got the crossed-out names in there. Are you going in after him?'),
            p('Not yet. I want the plans first. There’s a lower stair in there, and I need to know where it comes out.')],
        close: [n('Outside, you mark the lower stair on your copy of the plan. You can barely hear the furnace from here.'),
            R('Keep that plan on you. If the alarm goes up, get out.')],
        returnLine: 'Copy the plans in the archive and get out. Kuroto can wait.',
    },
    100: {
        title: 'The seat goes empty', clan: 'caldera',
        intro: [R('The Census won’t take my copy of the names. If Kuroto asks which ones I want put back, tell him all of them. My mother can wait her turn.'),
            n('A bell starts up inside the War Compound. You can hear Kuroto on the other side of the wall, talking to the watch.'), K('Hear that bell? The moment it stops, Renji and Virath will both swear this road’s theirs.')],
        close: [n('Out on the road, the first family spells out its name. A clerk writes it back in the ledger.')],
        returnLine: 'Defeat Kuroto and get out of the War Compound.',
    },
};
