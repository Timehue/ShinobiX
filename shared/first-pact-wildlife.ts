import type { Tile } from './first-pact-journey-world.js';
import type { JourneyChoice, JourneyProgress } from './first-pact-journey.js';

export function hasCompleteWildlifeJournal(journey:JourneyProgress) {
    return Object.entries(HABITATS).every(([district,h])=>journey.wildlife?.[district+'-road'] && journey.wildlife[h.area]);
}

export function wildlifeObserver(journey:JourneyProgress,area:string,choices:JourneyChoice[]){
    return journey.observerNames?.[area] ?? choices.find(c=>c.key===journey.wildlife?.[area])?.name;
}

type Habitat = {
    area: string;
    partner: string;
    atBowls: string;
    template: `standard-${number}`;
    /** Last place to stand along the feeding run. The animal moves parallel to it from paint. */
    forage: Tile;
    /** End of a short roadside run. Unset when the animal waits at its perch. */
    roadForage?: Tile;
    crossingMs: number;
    restMs: number;
    wary?: boolean;
    invitation: string;
    recognition: string;
    homePractice: string;
    visitingPartner?: {key:string; greeting:string};
    journalReply: string;
    welcome: string;
    species: string;
    paint: Tile;
    approach: Tile;
    glimpse: string;
    trail: string;
    sighting: string;
    roadMemory: string;
    habitatMemory: string;
    resident: string;
    fromRoad: string;
    fromHabitat: string;
    returningPartner: string;
    returningOpponent: string;
};

export const HABITATS: Record<string, Habitat> = {
    floodbell: {
        area:'ropewalk', partner:'Towline Rabbit', template:'standard-1', forage:[32,19],
        crossingMs:1450, restMs:2200, wary:true, roadForage:[33,41],
        homePractice:'Your rabbit ducks under the winch. Three little noses poke out after it. It comes back onto the packed dirt and thumps twice.',
        visitingPartner:{key:'loan:habitat-skyweir',greeting:'The Towline Rabbit pulls a rope end out from under the winch. The Notch Rabbit grabs the other end. The spinner puts down her hoop. “Hang on. Let me get the little ones out of the way.”'},
        recognition:'The rabbit comes out when it sees {companion}. It drops a bit of rope between them, backs up and thumps the dirt.',
        journalReply:'Fen runs a finger round the hoop. “Do you think the little ones can jump that high? I could hold it lower for them.”',
        atBowls:'The rabbit drops a frayed piece of rope in an empty bowl and climbs in after it.',
        resident:'spinner',
        fromRoad:'“White hairs in the line? My sister leaves the offcuts under the winch at the Ropewalk. Crouch down when you get there.”',
        fromHabitat:'“See that long strand hanging out of the nest? She dragged it all the way from the reeds on Slipway Road. I had to let go.”',
        returningPartner:'The spinner rests the bottom of her rope hoop on the dirt. The Towline Rabbit hops through. The little ones tumble through after it. “I only taught the big one.”',
        returningOpponent:"The spinner puts down her work when she sees {companion}. “Come round this side. You can see them from here.” Three young rabbits are asleep on the frayed end of the line.",
        invitation:'An older rabbit hops clear of the nest and thumps the dirt. When your companion steps forward, it gives them room.',
        welcome:'The spinner holds up a loop of spare rope. The rabbit jumps through and sits beside your bag.',
        species: 'Snow Rabbit', paint: [32,18], approach: [31,19],
        roadMemory:'We found white hairs twisted into the rope. The rabbit had been pulling it apart for bedding.',
        habitatMemory:'The rabbit dragged the rope back to the winch. We bent down and counted three little noses.',
        glimpse: "A white rabbit tugs at a loose strand and hops back toward the winch.",
        trail: 'The rabbit pulls a strand free. There are little white hairs caught in the line that runs down to the Ropewalk.',
        sighting: 'The rabbit comes back for another mouthful of rope ends. Under the winch, three small noses poke out of the nest.',
    },
    lanternwood: {
        area:'moth-orchard', partner:'Orchard Hawk', template:'standard-3', forage:[26,17],
        crossingMs:2100, restMs:2700,
        homePractice:'Your hawk lands on the pear branch. The grower sets her basket down. “Give him this row. He likes a clear run.”',
        recognition:'The hawk drops a pear stem in front of {companion}. It lands on the next row and looks back.',
        journalReply:'“Oh, it’s a moth!” Fen leans closer. “I thought it had pulled a pear right out of his basket.”',
        atBowls:'The hawk lands on the back of Siv’s chair. A moth wing is stuck to one claw.',
        resident:'fruit',
        fromRoad:'“Gran thought the hawk was after her pears. Come down to the orchard. Look under the low branch and you’ll see what it eats.”',
        fromHabitat:'“See the moth dust on that pear? Go back to Lamp Walk. The hawk sits by the lamp where the road bends.”',
        returningPartner:'The grower whistles twice. The Orchard Hawk lands on the handle of her basket. She holds it steady while the bird picks a moth off her sleeve.',
        returningOpponent:"“Hold out a bit of pear.” The grower waits beside {companion}. A moth folds its wings on the slice. “There. That’s what the hawk was eating. You can have the rest.”",
        invitation:'The hawk drops a pear stem at your companion’s feet. It lands across the row and waits for them to move first.',
        welcome:'The grower whistles. For once the hawk ignores her. It has found a perch beside your companion.',
        species: 'Forest Hawk', paint: [25,16], approach: [24,17],
        roadMemory:'Each time the moth tapped the glass, the hawk tipped its head. When the moth flew off, they both went into the pear trees.',
        habitatMemory:'We found a pile of moth wings under the pear branch. The hawk kept coming back to the same perch.',
        glimpse: "A hawk walks under the pear trees. Every few steps it stops and looks up into the leaves.",
        trail: 'The moth settles on the rim of the lamp. The hawk waits. As soon as the moth lifts off, the bird follows it into the pear trees.',
        sighting: 'A moth flits out from under a pear leaf. The hawk catches it and lands on the same branch again. There is a whole pile of wings below it.',
    },
    reedglass: {
        area:'fry-pools', partner:'Pool Turtle', template:'standard-5', forage:[29,21],
        crossingMs:5400, restMs:1900,
        homePractice:'Your turtle slips into the pool. By the time it climbs out on the practice bank, a string of fry has followed it from the sluice.',
        recognition:'{companion} waits for the last fry to swim clear. The turtle climbs out and taps its shell against the flat stone.',
        journalReply:'Fen cups one hand like a shell. “Imagine being a little fish and your whole roof swims off.”',
        atBowls:'The turtle leans against the water dish until it tips. The healer slides a folded rag under it.',
        resident:'fingerlings',
        fromRoad:'“You saw eggs? Come up to the Fry Pools. I can see right under the big turtle when it swims in the shallows.”',
        fromHabitat:'“Tiny things, aren’t they? I first saw the eggs from the bridge on Millrace. Lean over the west edge and look.”',
        returningPartner:'The Pool Turtle slips down the plank. A school of fry darts under its shell. The tender crouches beside you. “They still fit. Give them another week.”',
        returningOpponent:"The tender makes room for {companion} on the bank. “That little one with the bent tail? I used to have to feed him by hand.” The fish snaps up a fly before the others get near it.",
        invitation:'Once the fry swim free, the turtle climbs onto the flat bank. It taps its shell against the stone and faces your companion.',
        welcome:'The pool tender puts down a plank. The turtle walks straight across and stands with your party.',
        species: 'Stone Turtle', paint: [30,20], approach: [31,21],
        roadMemory:'We almost missed the fish eggs. They were stuck to the weed on the turtle’s shell.',
        habitatMemory:'When the turtle pushed off, the little fish swam with it. They stayed right under the rim of its shell.',
        glimpse: "You can just see a shell under the water.",
        trail: 'The turtle pushes away from the boards. The weed on its shell is full of tiny fish eggs. It carries them upstream toward the pools.',
        sighting: 'In the Fry Pools, a dozen fry shelter under the rim of a turtle’s shell. When it pushes off the bank, the little fish go with it.',
    },
    embervault: {
        area:'tile-yard', partner:'Kiln Fox', template:'standard-0', forage:[22,19],
        crossingMs:1800, restMs:1650,
        homePractice:'Your fox puts a paw on the warm tile, then another. The potter moves the last rack aside. “There. Room for two.”',
        recognition:'The fox sees {companion} and gets up off its warm tile. It drops onto its front paws, tail high.',
        journalReply:'“Mum warms a brick for my feet when we take the ferry out early. I think the fox would like our boat.”',
        atBowls:'The fox puts one paw on the hearth tile. Still warm. It folds its legs under its belly.',
        resident:'potter',
        fromRoad:'“Red dust on its feet? That came from our yard. Look by the cooling tiles. It always tries one with a paw first.”',
        fromHabitat:'“I wondered where it went when the tiles cooled. Try the warm stone on Echo Cut. You can see the red prints from the track.”',
        returningPartner:'The Kiln Fox sniffs a paw print baked into a roof tile. It puts its foot in the hollow. The tile maker laughs. “I wondered who did that.”',
        returningOpponent:"The tile maker turns over a roof tile for {companion}. Four paw prints cross the back. “I put that one aside the day you met the fox. Looks better on this side, doesn’t it?”",
        invitation:'The fox stretches, walks onto the packed earth and slaps both front paws down. Its tail is up.',
        welcome:'The fox noses your companion’s shoulder. When the kiln worker opens the gate, it waits to see which way you go.',
        species: 'Red Fox', paint: [23,21], approach: [22,21],
        roadMemory:'The fox got up when the knocking stopped. Four red paw prints marked where it had been sitting.',
        habitatMemory:'The kiln had been shut for hours. We watched the fox test a tile with one paw before it lay down.',
        glimpse: "The fox has one ear turned toward the kiln.",
        trail: 'When the knocking stops, the fox gets up. It leaves four red prints. That dust comes from the tile yard.',
        sighting: 'The kiln door has been shut for hours. The fox puts one paw on a cooling tile, then curls up with its chin on its tail.',
    },
    saltwake: {
        area:'salt-pans', partner:'Pan Heron', template:'standard-33', forage:[23,16],
        crossingMs:3700, restMs:4300, wary:true, roadForage:[34,67],
        homePractice:'Your heron sets a feather down beside the basket. It walks to the far end of the salt bed and turns to face your party.',
        recognition:'The heron lays its fishing feather on the bank. It steps into the shallows opposite {companion} and spreads its wings.',
        journalReply:'“It caught a fish with a feather?” Fen digs in her pocket. “I had a good one here yesterday.”',
        atBowls:'A white feather floats in the water bowl. The heron stands over it, waiting for a fish.',
        resident:'basket',
        fromRoad:'“A deckhand can spare a scrap. Out at the last salt pan that bird has to find its own bait. Go see what it uses.”',
        fromHabitat:'“Out here it fishes with a feather. On Chain Coast it sits next to a deckhand eating lunch. Watch where the crumbs land.”',
        returningPartner:'The weaver holds up a feather he found in his basket. The Pan Heron takes it from his fingers and drops it in the shallows. Both of you lean in to watch.',
        returningOpponent:"The basket weaver passes you a white feather. “Try what the bird did.” You float it on the water. {companion} sees the first minnow before you do.",
        invitation:'The heron steps out of the shallows. It spreads its wings and circles your companion on the dry bank.',
        welcome:'The heron shakes the salt from its feet and takes up a place beside your companion.',
        species: 'Reed Heron', paint: [24,18], approach: [23,18],
        roadMemory:'The deckhand threw a scrap. The heron waited for a minnow to come up underneath it.',
        habitatMemory:'This time the heron brought its own bait. We watched a minnow come up to its white feather.',
        glimpse: "The heron holds a feather in its beak.",
        trail: 'The deckhand tosses a scrap. The heron lets it float. When a minnow comes up under it, the bird strikes. Then it heads for the salt pans.',
        sighting: 'At the outer pan the heron drops a white feather on the water. It waits until a fish comes to look. This time it never needed the deckhand.',
    },
    skyweir: {
        area:'signal-notch', partner:'Notch Rabbit', template:'standard-1', forage:[34,9],
        crossingMs:1250, restMs:2400, wary:true, roadForage:[31,48],
        homePractice:'Your rabbit scratches a patch of grit clear. A gust lifts one ear. It settles back on its heels and waits for a partner.',
        visitingPartner:{key:'loan:habitat-floodbell',greeting:'The Notch Rabbit wriggles into its mitten. The Towline Rabbit pushes in after it. For a moment the mitten has two tails. A gust rolls it over and both rabbits tumble out.'},
        recognition:'The rabbit lets go of the mitten when {companion} comes up the path. It hops to a patch of bare grit and stamps twice.',
        journalReply:'Fen flips back to the nest under the winch. “Ours only took a bit of rope. This one’s got somebody’s whole mitten!”',
        atBowls:'The rabbit ducks under the bench. Two wet prints on the floorboards give it away.',
        resident:'flag',
        fromRoad:'“Follow the prints up to Signal Notch. My sister keeps the flag there. Look down by her boots when the wind blows.”',
        fromHabitat:'“Lost it again? Try Switchback. Look in the grit by the flagpoles. Its back feet leave two long prints side by side.”',
        returningPartner:'The Notch Rabbit digs beside the flagpole and comes up with a blue mitten. The keeper pulls it on. “My sister knitted that. I was dreading telling her.”',
        returningOpponent:"The keeper kneels beside {companion} and points to two long prints in the snow. “Look where they stop.” A pair of ears sticks up behind her boot.",
        invitation:'Two ears pop up. The rabbit bounds out onto the grit and kicks a loose pebble toward your companion.',
        welcome:'The rabbit runs three steps down the pass. Then it comes back and waits for you.',
        species: 'Snow Rabbit', paint: [33,8], approach: [32,9],
        roadMemory:'We picked out the rabbit’s prints beside the flagpoles. It had stayed on the grit all the way up.',
        habitatMemory:'We lost the rabbit in the blowing snow. Then two ears popped up behind the keeper’s boot.',
        glimpse: "Two ears stick out beside the drift.",
        trail: 'One track shines with ice. The rabbit sticks to the grit by the flagpoles. Its prints lead up toward Signal Notch.',
        sighting: 'A gust pulls the flag straight. The rabbit tucks itself against the low side of the drift. Its ears rise again before the flag goes slack.',
    },
};

export function habitatHomecoming(journey: JourneyProgress, district: string, choices: JourneyChoice[]) {
    const habitat=HABITATS[district];
    if (!habitat || !journey.party.length || !journey.cleared.includes(district+'-habitat')) return;
    const ready=choices.filter(option=>!option.disabled);
    const nativeKey='loan:habitat-'+district;
    if (journey.party.includes(nativeKey) && ready.some(option=>option.key===nativeKey)) return habitat.returningPartner;
    const friend=journey.habitatFriends?.[district];
    const winner=ready.find(option=>option.key===friend?.key);
    if (winner && !journey.party.includes(winner.key)) return;
    // A missing winner or an earlier clear can still be visited with today's lead.
    const visitor=winner ?? ready.find(option=>option.key===journey.party[0]);
    if (visitor) return habitat.returningOpponent.replace('{companion}',()=>visitor.name);
}
