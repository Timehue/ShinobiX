import type { WickMoment } from './first-pact-journey.js';
import type { Tile } from './first-pact-journey-world.js';

type TownWorker = {
    name: string; paint: Tile; approach: Tile; workTo: Tile; workBefore?: Tile;
    before: string; after: string; finished: string;
    question: string; directions: string; destination: string; site: string; mark: string;
};

export const TOWN_WORKERS: Record<string,TownWorker> = {
    floodbell: {
        name:'Fish porter',paint:[58,48],approach:[58,49],workTo:[57,48],
        before:'“Mind the lid. There are six eels in that basket, and I’ve already had to catch one twice.”',
        after:'“Sold the lot on the first boat. I keep putting my hand out to catch that lid.”',
        finished:'“Fen chalked the step for us. Even with a basket on each shoulder I can see where to put my foot.”',
        question:'Does the ferry take letters?',directions:'“The mail goes from the Letter Steps, east of Fen. Go down past the clerk to the last plank. That boat takes you to Gull Rock.”',
        destination:'letter-steps',site:'to-gull-rock',mark:'Mark the mail boat',
    },
    lanternwood: {
        name:'Wick trimmer',paint:[54,25],approach:[54,26],workBefore:[53,25],workTo:[56,25],
        before:'“Got oil for both lamps. I’m only allowed to light this one. Look how much wick I’ve got left.”',
        after:'“Siv lit the second one herself. Caught her thumb on the hot cap. Wouldn’t let me finish it for her.”',
        finished:'“Her brother came out to give me my bowl back. Took him all the way down the steps to stop licking the spoon.”',
        question:'Which door is Siv’s?',directions:'“The blue one by the healer’s house. Her brother sits by the window. Give the door a good knock. He’s usually scraping the pot.”',
        destination:'siv-kitchen',site:'brother',mark:'Mark Siv’s kitchen window',
    },
    reedglass: {
        name:'Paper carrier',paint:[28,57],approach:[29,57],workTo:[28,59],
        before:'“Feel the weight of that sack. Used to take two of us to lift it. Those are the last dry sheets.”',
        after:'“Don’t put your thumb there. The corner’s still damp. I took this batch down too soon.”',
        finished:'“Ilen gave me a drink from the west well. I got to the bottom of the cup without finding grit in my teeth.”',
        question:'Can I see how they make a sheet?',directions:'“Follow this bank south to the mill door. Inside, go past the tubs and take the lift. Ask at the drying rack. They’ll let you try a sheet.”',
        destination:'sheet-loft',site:'rack',mark:'Mark the drying rack',
    },
    embervault: {
        name:'Quarry cook',paint:[65,48],approach:[65,49],workTo:[64,48],
        before:'“Nobody wants to eat while they can hear those knocks. Third time I’ve had this pot on the fire.”',
        after:'“Dav asked for a second egg. Carried it down in his hat so he could hold the rail.”',
        finished:'“Did he show you his hand? Yesterday I had to start the shell for him. Today he peeled his own.”',
        question:'Where did the crew come up?',directions:'“Look past the lunch shed for the quarry steps. Dav keeps a lamp at the bottom. His brother’s by the pipe if you want to meet him.”',
        destination:'west-shaft',site:'miner',mark:'Mark the pipe in the west shaft',
    },
    saltwake: {
        name:'Harbor cobbler',paint:[71,47],approach:[72,47],workTo:[71,50],
        before:'“I can see a man waving a shoe out there. Can’t tell if he wants me to mend it or come and get him.”',
        after:'“I’ve got one shoe here and the man who owns it somewhere on this quay. Size six. You’d think that would narrow it down.”',
        finished:'“He came back for his old lace. Says the new one’s too good for the other shoe.”',
        question:'Where’s the skiff now?',directions:'“East end of the quay. Go aboard and look for the folded sail. The passenger beside it can tell you what it was like out there.”',
        destination:'rescue-skiff',site:'passenger',mark:'Mark the passenger on the skiff',
    },
    skyweir: {
        name:'Brake mender',paint:[69,37],approach:[69,38],workTo:[67,37],
        before:'“If that cart waits here much longer, I’ll have mended every brake on it twice.”',
        after:'“Heard my brake squeak halfway down the hill. I’d know that cart anywhere.”',
        finished:'“I read both slips on Corre’s board. Took the sunny side down. Still had to chip ice off one wheel.”',
        question:'Is there somewhere to rest on the descent?',directions:'“Go through the cart yard and take the shepherd’s steps. There’s a bunk at the bend. Leave your bowl there and they’ll keep it for you.”',
        destination:'shepherd-steps',site:'shelter',mark:'Mark the shepherd’s shelter',
    },
};

export function sivKitchenGreeting(moment: WickMoment) {
    const cake='Siv wraps a warm cake in a leaf. “This one’s for '+moment.name+'. ';
    switch (moment.kind) {
        case 'withdraw': return cake+'I saw both of Leth’s pair turn. Good thing you called that switch.”';
        case 'guard': return cake+'I flinched at the first hit. How did you know to hold for the second?”';
        case 'knockout': return cake+'You should’ve seen Leth’s face when the first one went down.”';
        default: return cake+'You can take it with you.”';
    }
}

export type TownErrandStop = {
    tile: readonly [number, number];
    area?: string;
    paint?: readonly [number, number];
    name: string;
    action: string;
    text: string;
    beforeRestoration?: string;
    directions: string;
};

// Unless a stop names another area, it belongs to the witness's town.
export const TOWN_ERRANDS: Record<string, TownErrandStop[]> = {
    floodbell: [
        { tile:[56,54], name:'Sounding pole', action:'Take the sounding pole', directions:'Look for Fen’s pole beside the fish market.',
            text:'Fen holds out a pole taller than she is. “Mum used to make me stand up here with the bags. Will you come down and read it with me?”' },
        { tile:[80,60], name:'Bottom step', action:'Mark the waterline', directions:'Follow the boardwalk east to the ferry. Stop at the bottom step, just before the plank.',
            text:'Your companion waits on the dry step. Fen dips the pole. One finger of daylight shows between the water and yesterday’s cut. She holds out the chalk.' },
    ],
    lanternwood: [
        { tile:[56,32], name:'Siv’s basket', action:'Carry the basket', directions:'Find the bread basket beside the market.',
            text:'Siv has a lamp in one hand and a loaf under her chin. “Take the bowls? I’d like to open my own door tonight.”' },
        { area:'siv-kitchen', tile:[9,6], paint:[9,5], name:'Kitchen table', action:'Set out the second bowl', directions:'Take the basket inside Siv’s house beside the healer. Her brother has cleared a place on the table.',
            text:'Siv’s brother pulls a spoon out of his pocket. “That chipped one’s mine. Put it here by the window.”' },
    ],
    reedglass: [
        { tile:[54,52], name:'Ilen’s cup', action:'Take the empty cup', directions:'Meet Ilen by the cups in the market.',
            text:'Ilen knocks the sand out of a tin cup. “Take it over the little bridge. Let the people on this bank see what comes up from the other well.”' },
        { tile:[37,52], name:'West well', action:'Draw a cup of water', directions:'Walk west from the market, over the mill channel. The well stands beyond the bridge.',
            beforeRestoration:'The bucket knocks against stone. When you wind it back up, there’s a little sand caught in the seam.',
            text:'The rope comes up heavy. Your companion follows the drip to the foot of the wheel. The water in the cup is clear all the way to the dent in the bottom.' },
    ],
    embervault: [
        { tile:[62,50], name:'Rescue crew’s bench', action:'Listen at the bench', directions:'Find the rescue crew’s bench by the market.',
            beforeRestoration:'Someone left a coat on the bench. There’s a wrapped sandwich in the pocket. Dav asks you to leave it there for his brother.',
            text:'Dav puts his sandwich down. Three knocks come from the lunch shed. He smiles. “Go on. You two know what to knock back.”' },
        { tile:[73,50], name:'Lunch-shed shutter', action:'Knock three times', directions:'Follow the lunch lane east. Stop at the wooden shutter before the road turns.',
            beforeRestoration:'Through the slats you can see two covered bowls beside the stove. A name is chalked on each lid.',
            text:'Your companion turns at the third tap. Through a split in the shutter you can see a man balancing an egg on his good knee.' },
    ],
    saltwake: [
        { tile:[58,54], name:'Passenger’s bundle', action:'Help find the shoe', directions:'Find the sailcloth bundle beside the harbor market.',
            text:'The passenger is wearing one shoe and one wool sock. “Size six. Split at the toe. They chalked it on the tray when they took us off the skiff.”' },
        { tile:[69,54], name:'Cobbler’s boot tray', action:'Match the chalked size', directions:'Head east along the quay to the boot tray. The cobbler set it down before the packet landing.',
            text:'Your companion sniffs the row of wet shoes. A six shows through the salt on one heel. The toe has been neatly stitched.' },
    ],
    skyweir: [
        { tile:[60,32], name:'Sunny wall', action:'Take Adra’s report', directions:'Find the sunny wall beside the market at North Sill.',
            text:'Adra puts your palm against the warm stone. “Write that down as well. Penn’s got the other side of the bend.”' },
        { tile:[74,22], name:'Icy post', action:'Take Penn’s report', directions:'Follow the upper lane north toward the shrine. Penn waits at the frosted post on the bend.',
            text:'Your companion leaves a single paw mark in the frost. Penn folds his slip around Adra’s. “Both can fit under one pin.”' },
        { tile:[68,32], name:'Corre’s noticeboard', action:'Pin both reports together', directions:'Bring both slips back down to the noticeboard, east of the sunny wall.',
            text:'Corre has left two spaces on the board. Above them she has written the hour, so the next scouts will know when to look again.' },
    ],
};
