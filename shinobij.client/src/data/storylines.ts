/*
 * storylines — the per-village main-story arc, plus the helpers that
 * construct each milestone entry (storyPage, milestone) and the small
 * lookup tables they consume (bossScaleByLevel, kageLiberatorTitles,
 * villageBiomeMap, storyAiId).
 *
 * Pure data and pure transformations — no closures, no React, no side
 * effects. StoryStep + CreatorEvent live in types/vn so this large prose
 * module stays independent from the App component graph.
 *
 * Extracted from App.tsx.
 */

import type { CreatorEvent, StoryStep } from "../types/vn";
import { bossScaleByLevel, storyAiId } from "./story-boss-meta";
import { villageBiomeMap } from "./village-biomes";

// bossScaleByLevel + storyAiId now live in ./story-boss-meta and
// villageBiomeMap in ./village-biomes, so boot-path modules (lib/combat-ai,
// App.tsx) can read the compact facts without pulling this file's story prose
// into the entry chunk. Re-exported so lazy story-side consumers keep their
// existing imports. Boss names/icons in the milestone(...) calls below are
// parity-tested against story-boss-meta (data/story-boss-meta.test.ts) — if
// you rename a boss or add/move a chapter HERE, update VILLAGE_BOSSES there.
export { storyAiId, villageBiomeMap };

const kageLiberatorTitles: Record<string, string> = {
    "Stormveil Village": "Stormbreaker",
    "Ashen Leaf Village": "Root Liberator",
    "Frostfang Village": "Oathbreaker",
    "Moonshadow Village": "Moon Unmasked",
};

function storyPage(title: string, scene: string, speaker: string, dialogue: string[], leftName = speaker, rightName = "Player"): NonNullable<CreatorEvent["vnPages"]>[number] {
    return { title, scene, speaker, dialogue, leftName, rightName, choices: [] };
}

function milestone(village: string, level: number, title: string, bossName: string, bossIcon: string, pages: NonNullable<CreatorEvent["vnPages"]>, choices: { text: string; conclusion?: string; trait?: string }[] = []): StoryStep {
    const scale = bossScaleByLevel[level] ?? bossScaleByLevel[4];
    const battle = { bossName, bossIcon, bossHp: scale.hp, bossDamage: scale.damage, aiProfileId: storyAiId(village, level), xpReward: scale.xp, ryoReward: scale.ryo };
    // APPEND the lane choices to whatever the end page already carries (the
    // finale reckoning puts gated callback jumps there) instead of replacing.
    const finalPages = pages.map((page, index) => index === pages.length - 1
        ? { ...page, choices: [...(page.choices ?? []), ...choices.map((choice) => ({ ...choice, nextPage: index, battle }))] }
        : page);
    return {
        levelReq: level,
        title,
        cinematicTitle: pages[0]?.title ?? title,
        scene: pages[0]?.scene ?? title,
        dialogue: pages.flatMap((page) => page.dialogue),
        bossName,
        bossIcon,
        bossHp: scale.hp,
        bossDamage: scale.damage,
        rewardXp: scale.xp,
        rewardRyo: scale.ryo,
        biome: villageBiomeMap[village] ?? "central",
        aiProfileId: storyAiId(village, level),
        kageFinale: level === 100,
        liberatorTitle: level === 100 ? kageLiberatorTitles[village] : undefined,
        pages: finalPages,
    };
}

export const storylines: Record<string, StoryStep[]> = {
    "Stormveil Village": [
        milestone("Stormveil Village", 4, "First Thunder", "Stormveil Training Scout", "elementLightning", [
            { ...storyPage("The Challenge Board", "The arena rim at dusk, chalk odds on slate, banner cables humming", "Mira Volt", [
                "You're new. Stand over here. The ground on that side is wet, and those cables are live.",
                "I'm Mira. I take care of the rigging around the arena.",
                "That's the challenge board. Someone posts a grievance, someone else answers it, and everybody comes to watch. Afterward, if nobody is badly hurt, there's soup.",
                "The clerk will ask why you're fighting. Just tell him."
            ]), image: "/scenes/story/story-stormveil-village-4-0.webp" },
            { ...storyPage("The Reason Line", "The board clerk's stand, a wet brush waiting", "Ledger Clerk", [
                "Your name first. Then tell me which bout you're answering.",
                "Now I need a reason. I write down whatever you say.",
                "You can take a minute if you need one.",
                "Why are you fighting?"
            ]), image: "/scenes/story/story-stormveil-village-4-0.webp", choices: [
                { text: "\"So nobody else has to.\"", nextPage: 2, trait: "sv4-post-protector" },
                { text: "\"To be the strongest name on this board.\"", nextPage: 3, trait: "sv4-post-strongest" },
                { text: "\"I don't have a reason I can say.\"", nextPage: 4, trait: "sv4-post-unknown" }
            ] },
            { ...storyPage("A Shield Reason", "The clerk's stand", "Ledger Clerk", [
                "So nobody else has to. All right.",
                "You're posted, %name. Welcome to Stormveil.",
                "Then keep your guard up. I don't want to write anybody on the injury line tonight."
            ]), image: "/scenes/story/story-stormveil-village-4-0.webp", choices: [
                { text: "Step back from the board.", nextPage: 5 }
            ] },
            { ...storyPage("A Ladder Reason", "The clerk's stand", "Ledger Clerk", [
                "The strongest name on the board. You're not the first to say it.",
                "You're posted, %name. Welcome to Stormveil.",
                "Good luck. You'll need some."
            ]), image: "/scenes/story/story-stormveil-village-4-0.webp", choices: [
                { text: "Step back from the board.", nextPage: 5 }
            ] },
            { ...storyPage("A Blank Reason", "The clerk's stand", "Ledger Clerk", [
                "You can't say. All right. I'll leave it blank.",
                "The board allows that, even if the odds-runners don't like it.",
                "You're posted, %name. Welcome to Stormveil."
            ]), image: "/scenes/story/story-stormveil-village-4-0.webp", choices: [
                { text: "Step back from the board.", nextPage: 5 }
            ] },
            { ...storyPage("Posted Twice", "The board, slates clacking in the wind", "Mira Volt", [
                "Done? Good. Soup's on the east rim and the good cart runs out by second bell, so let's move.",
                "Hold on.",
                "Your slate's up twice. Same name, same bout, two slates. The board doesn't do that.",
                "And now it's not up at all. Clerk! Your board ate the new blood."
            ]), image: "/scenes/story/story-stormveil-village-4-0.webp" },
            { ...storyPage("Elder Vanta", "The board, an old man reading slates like weather", "Elder Vanta", [
                "Leave the clerk alone, he didn't do it.",
                "I'm Vanta. I run the purses here, and I was reading that board before your clerk could write. I've seen it lose a name twice.",
                "Both times one of the Kage's people was down here asking about it before supper, and they never come down here. I'd like to know why they care.",
                "Go and take your bout. I'll ask around, quietly."
            ]), image: "/scenes/story/story-stormveil-village-4-0.webp", choices: [
                { text: "Walk to the arena floor.", nextPage: 7 }
            ] },
            { ...storyPage("The First Bout", "The arena floor, chalk dust, the crowd leaning in", "Mira Volt", [
                "Quick rules: bring your opponent down to win. Start when the bell rings, and stop when the bout is over.",
                "That scout's beaten a hundred new recruits, and the bookmakers have you down to lose. Don't take it personally. They had me down to fall off a mast once, and I'm still here.",
                "One more thing. The crowd gets loud, especially when you're losing. Keep your eyes on the scout. You can argue with the spectators afterward.",
                "Bell's up. Go."
            ]), image: "/scenes/story/story-stormveil-village-4-0.webp" },
        ], [
            { text: "Move on the bell. Make the first attack.", conclusion: "You cross the chalk before the bell's echo dies, and the crowd loves you instantly, at least until the next odds shift. The scout catches your first strike an inch from his jaw and grins. Somewhere above the rim, thunder answers the bell, one beat early.", trait: "reckless" },
            { text: "Circle him. Watch the feet, not the hands.", conclusion: "The scout feints twice, but his weight shifts back only when he means to strike. You watch his feet and move as he commits. At the rail, Mira leans forward to see whether you can get past his guard.", trait: "suspicious" },
            { text: "Tell the clerk to announce your name before the bout.", conclusion: "You insist on an introduction before you step into the ring. The clerk calls your name, and the crowd cheers your nerve. This time the board puts it up once, and it stays up.", trait: "ambitious" },
        ]),
        milestone("Stormveil Village", 15, "The Riot Bell", "Tempest Guard Captain", "elementLightning", [
            { ...storyPage("The Market Breaks", "The market square mid-riot, stalls going over, the riot bell hammering", "Mira Volt", [
                "Stay on the wall side. Don't swing unless something swings at you.",
                "This didn't spread from one fight. Everybody started at once, all over the square. And that's Besh with the crate. Besh sells buttons! I've never even heard him raise his voice.",
                "Get him to look at you. Ask him what's wrong."
            ]), image: "/scenes/story/story-stormveil-village-15-1.webp" },
            { ...storyPage("The Empty Why", "A cornered stall, a button-seller with bleeding knuckles", "Narrator", [
                "You catch the button-seller's arm mid-throw and turn him. His eyes take a moment to find you, like a man surfacing from deep water.",
                "You ask him why. He opens his mouth to tell you.",
                "He cannot answer. He looks from his bleeding knuckles to the crate in his hands, suddenly bewildered.",
                "'I had it,' he says. 'A minute ago I had it.'"
            ]), image: "/scenes/story/story-stormveil-village-15-1.webp" },
            { ...storyPage("The Kage in the Square", "The square, a big man walking into the riot unarmed", "Kage Raiko Veyr", [
                "That's enough! Put it down, all of you.",
                "Besh, drop the crate, you'll want those hands tomorrow. Mara, your girl's by the well, go and stand with her. The rest of you, if you can't remember why you're swinging, stop until you can.",
                "There's a man over there who can't stand up. Somebody bring him water, and somebody find me a bonesetter.",
                "And you, the new one. You walked into that with nothing in your hands and talked to him. I saw that. Come and find me when you want a proper fight."
            ]), image: "/scenes/story/story-stormveil-village-15-1.webp" },
            { ...storyPage("After the Kage", "The square's edge, Raiko moving crowd to crowd, beloved", "Mira Volt", [
                "That's Raiko Veyr. He knows everybody, and everybody trusts him. I do too. Most of the time.",
                "Now look at this, quick, before the Guard takes it. It's a riot order. Today's date, the Kage's seal, and a route around the market. That ink's been dry for days.",
                "So somebody planned this, and I want to know who."
            ]), image: "/scenes/story/story-stormveil-village-15-1.webp", choices: [
                { text: "Turn as the Guard marches in.", nextPage: 4 }
            ] },
            { ...storyPage("Booked Guilty", "The square gates chained, the Tempest Guard forming a line", "Tempest Guard Captain", [
                "By order of the tower: the square is closed. Everyone inside is booked for riot. Give your name to the clerk, and pay your fine at the door. No exceptions.",
                "Yes, including the wounded. The wounded can bleed in a line like everyone else.",
                "The button man goes in the wagon. He can't state his own business. That's public disorder twice over.",
                "You have a problem with the process, new blood, you know where the board is. Post it."
            ]), image: "/scenes/story/story-stormveil-village-15-1.webp" },
            { ...storyPage("The Captain's Line", "The wagon, Besh looking small between two guards", "Narrator", [
                "The guards already have Besh in the wagon. There is room for one more, and two of them are coming back for the man by the well who can't walk. Raiko has gone on to the next street, where people are still fighting.",
                "Mira is already coiling a cable around her fist.",
                "The riot bell has stopped, and everyone in the square is watching to see what you do."
            ]), image: "/scenes/story/story-stormveil-village-15-1.webp" },
        ], [
            { text: "Stand between the guards and the wounded man. Refuse to let them arrest him.", conclusion: "You step between the wounded man and the guards. The Captain leaves the arrest slate with the clerk and draws his weapon. He means to take the man unless you stop him.", trait: "merciful" },
            { text: "Challenge the Captain, by name, in the open square.", conclusion: "The oldest law in Stormveil says a posted challenge outranks an arrest. The crowd chalks your challenge on the nearest wall before the clerk arrives. The Captain takes off his cloak, folds it, and says he was hoping somebody would do this. The square turns into an arena.", trait: "reckless" },
            { text: "Hold up the riot order. Ask loudly who counts riots before they happen.", conclusion: "The Captain reads the route lines, the tower's wax seal, and the tally marks down the side. Then he reads them again. 'The arrests stand,' he says. He folds the order into his own coat and signals the arrest himself.", trait: "suspicious" },
        ]),
        milestone("Stormveil Village", 25, "Orders Written in Lightning", "Lightning-Sealed Informant", "elementLightning", [
            { ...storyPage("The Lifted Scroll", "Mira's rooftop, rain coming, a stolen scroll between you", "Mira Volt", [
                "This is the riot order from the market. The Guard got it back off us, so I had to steal it again, out of a clerk's satchel this time. He thinks he dropped it.",
                "The tower wax is real. That route was drawn a week early, and look, eleven marks down the side. I've no idea what those are. I do know somebody had the market surrounded before the first punch.",
                "My mother would have called that laundering. Make a mess, then hide what you took inside it."
            ]), image: "/scenes/story/story-stormveil-village-25-2.webp" },
            { ...storyPage("The Name on the Board", "The rooftop, wind pulling at an old slate Mira keeps wrapped in oilcloth", "Mira Volt", [
                "There's something else. I don't show this to many people.",
                "Kesa Volt was my mother. She was a cable rigger, the best on the coast, and she's been dead six years. Her grudge is still posted on the board. It still draws odds, and it's still scheduled twice a season against a man who is also dead.",
                "The clerks call it an estate bout. I call it two dead people with odds on them.",
                "I asked the tower to remove it. They said the account was still active. I haven't asked again."
            ]), image: "/scenes/story/story-stormveil-village-25-2.webp", choices: [
                { text: "Show her the Red Tally token from the border. It has the same tick marks.", nextPage: 2, requireTrait: "rd22-showed-the-token" },
                { text: "\"Take the scroll to Vanta. He reads boards better than anyone.\"", nextPage: 3 }
            ] },
            { ...storyPage("The Same Hand", "The rooftop, the lead token flat on the scroll", "Mira Volt", [
                "Where did you get that? Tell me on the way. We're going to Vanta.",
                "It has the same tick marks and the same line under the count. The same person counted your border fire and my market riot.",
                "This isn't only happening here.",
                "Bring the scroll. Step where I step. Some of these roofs are rotten."
            ]), image: "/scenes/story/story-stormveil-village-25-2.webp", choices: [
                { text: "Cross the roofs to Vanta.", nextPage: 3 }
            ] },
            { ...storyPage("Vanta Reads the Wax", "Vanta's rail-side shack, purse ledgers stacked to the ceiling", "Elder Vanta", [
                "Close the door, the rain's getting at the ledgers.",
                "The wax is real, and so is the order. Somebody arranged that riot and took something off the people in it. I've suspected as much for years. I never had it on paper.",
                "Eleven marks is a tally, one for each thing collected. Eleven people, I'd say, and what they lost was the reason they were fighting. I remember every purse I ever paid. Ask the fighters next morning what they were angry about, and most of them can't tell you.",
                "There's a shaft under the arena. Kesa tried to tell me about it once, and I laughed at her. Mira, don't look at me like that."
            ]), image: "/scenes/story/story-stormveil-village-25-2.webp", choices: [
                { text: "Someone is on the roof.", nextPage: 4 }
            ] },
            { ...storyPage("The Listener", "The shack, rain starting, a shape on the skylight", "Narrator", [
                "The skylight creaks under someone's weight.",
                "Vanta doesn't look up. He slides the scroll under a purse ledger with a bookmaker's smoothness and says, louder than he needs to, that the rain is early this year.",
                "Lightning lights the skylight. You see the intruder moving its fingers as it counts the people in the room.",
                "'That's one of the tower's informants, lightning-bound,' Vanta says under his breath. 'It reports whatever it sees. So either it doesn't get back, or there's nothing here for it to see.'"
            ]), image: "/scenes/story/story-stormveil-village-25-2.webp" },
            { ...storyPage("Sealed and Sent", "The rooftops in the rain, the informant between you and the tower", "Mira Volt", [
                "It saw us with the scroll. If it gets back to the tower, they'll know where to come.",
                "We can cut it off on the next roof, the rain'll cover our footsteps. And do it before the next lightning, because it counts by the flashes. I watched it.",
                "Go, go. Mind the gutter!"
            ]), image: "/scenes/story/story-stormveil-village-25-2.webp" },
        ], [
            { text: "Force it away from the maintenance stair. Get a look down the shaft.", conclusion: "You race toward the maintenance stair and pull the hatch open. A deep vibration rises from below. Before you can descend, the informant lands between you and the opening. Mira reaches the hatch as it turns to attack.", trait: "reckless" },
            { text: "Put the scroll in Vanta's hands and stand between him and the informant.", conclusion: "Vanta folds the scroll into his ledgers, where it vanishes among ten thousand other pages. You climb out and plant yourself on the wet slate between the old man's skylight and the thing with counting hands. 'Don't let it past you,' Mira says, coming up on your left. 'He can't run on those knees.'", trait: "honorable" },
            { text: "Copy the tally. Burn the rest, and let it watch you do it.", conclusion: "You chalk the eleven marks onto your own slate and burn the original over Mira's lamp. The informant ignores the ash and reaches for the only copy left.", trait: "suspicious" },
        ]),
        milestone("Stormveil Village", 35, "The Storm Engine", "Storm Engine Warden", "elementLightning", [
            { ...storyPage("Under the Arena", "The maintenance shaft under the arena, rungs slick, a hum below", "Mira Volt", [
                "Loose rung at the third landing. Vanta, are you still with us? Say something.",
                "Feel that? I've had that hum in my roof cables for years, and I told everybody it was the wind.",
                "Keep the lamps low, and don't touch anything until we know what it is."
            ]), image: "/scenes/story/story-stormveil-village-35-3.webp" },
            { ...storyPage("Eleven Pipes", "The engine floor: eleven great pipes running from the arena floor overhead into a banked crystal reserve", "Narrator", [
                "The arena is directly overhead. You can hear tonight's crowd through the stone, stamping its feet.",
                "Eleven pipes run from the arena floor to the crystal reserve. Light pulses down them in a steady flow.",
                "Work schedules hang along the wall beside a mop and a kettle. Somebody works shifts down here. The nail holes from older schedules go all the way up the wall.",
                "The reserve is the size of a house. Its crystals glow almost to the top of the fill gauge."
            ]), image: "/scenes/story/story-stormveil-village-35-3.webp" },
            { ...storyPage("The First Storm", "An alcove off the engine floor, founders' slates behind wax", "Elder Vanta", [
                "Well. Founders' slates, and I'd have sworn the last of them was lost. Come and read one before you make up your mind about this place.",
                "This says, 'My feud with Harn's line, thirty years and both our fathers. Given to the sky, gladly, so my sons fight nothing but weather.' He signed it. Someone witnessed it.",
                "So that was the bargain, to begin with. The Engine took the reason out of a feud and turned it into the storm shield that's over this village now.",
                "The founders volunteered. Nobody's asked tonight's fighters, have they? The board just keeps a grudge open until there's nothing left in it to take."
            ]), image: "/scenes/story/story-stormveil-village-35-3.webp", choices: [
                { text: "Ask Mira what her mother knew about this place.", nextPage: 3, requireTrait: "mira-trust" },
                { text: "Read the chalked figures at the pipe junctions.", nextPage: 4 }
            ] },
            { ...storyPage("Kesa's Whisper", "The alcove, Mira's lamp low", "Mira Volt", [
                "I didn't tell you all of it, that night on the roof. My mother came down here. I'm sure of it.",
                "After my father drowned she started drawing cable anchors, all along the high ridge. Nobody could make out what she was trying to build. I thought it was just something to keep her hands busy.",
                "And you remember I said she came home quieter after every bout, and I thought she was getting better? It was going down these pipes. Then she died, and they left her name up so they could keep going.",
                "Come on. Something's moving over by the reserve."
            ]), image: "/scenes/story/story-stormveil-village-35-3.webp", choices: [
                { text: "Turn toward the noise by the reserve.", nextPage: 4 }
            ] },
            { ...storyPage("The Warden of the Reserve", "The engine floor, a founders' construct unfolding from the pipework", "Narrator", [
                "It rises slowly out of the pipework, like a rigger climbing out of a hammock. It is enormous, and it is clearly at home here.",
                "A plate on the construct identifies it as the Storm Engine Warden. Its inspection dates go back four hundred years.",
                "Its job is to check every reason that comes in. It holds a slate, and on the slate is one question, worn nearly smooth by centuries of asking: STATE YOUR REASON.",
                "Vanta tells it he is ashamed of most of his forty years at the arena rail, and it lets him stand. Mira gives it her mother's name, and it bows its head an inch.",
                "Then it looks at you. It searches for your reason and cannot find one. It drops into a fighting stance, the one carved on the oldest slates."
            ]), image: "/scenes/story/story-stormveil-village-35-3.webp" },
            { ...storyPage("State Your Reason", "The engine floor, the Warden between you and the reserve", "Elder Vanta", [
                "It isn't angry with you. It's following instructions four hundred years old, and you're not in them.",
                "I've copied what I could off the junctions. There's a lot more going in than ever reaches the shield. Raiko will know by now that we're down here, so whatever you mean to do, do it quickly.",
                "Here it comes."
            ]), image: "/scenes/story/story-stormveil-village-35-3.webp" },
        ], [
            { text: "Tell the Warden you're here to stop the Engine taking people's reasons.", conclusion: "You tell the Warden why you came. Writing flickers across its slate, but no answer settles into place. It lowers the slate and advances. Above you, the crowd keeps stamping as light pours through the pipes.", trait: "honorable" },
            { text: "Go for the crystal reserve now, while it's still asking.", conclusion: "You climb over the pipework toward the reserve. Mira shouts for you to stop. The crystals flare and an alarm sounds; the Warden turns to block your way.", trait: "reckless" },
            { text: "Read the chalked figures at the junctions first. All of them.", conclusion: "The work crews have chalked the draw at every junction, year after year. The number going in doubles every ten years. The number going up to the storm shield hasn't moved in forty, and nobody has written down where the rest goes. Vanta checks his copy against it and swears. You're still memorizing the last column when the Warden closes in.", trait: "suspicious" },
        ]),
        milestone("Stormveil Village", 50, "Jonin of the Unchained Sky", "Jonin Rank Trial: Twin Tempest Duelists", "elementLightning", [
            { ...storyPage("The Rite of the Posted Rival", "The arena at noon, banners up, the board scrubbed clean for the rite", "Ledger Clerk", [
                "Stand on the chalk and face the board. Everyone's family comes to watch this part, so smile. Or at least stop scowling.",
                "Jonin of Stormveil post a lifetime rival. One name, on the board, forever. The village watches your whole career against one other name. It's how we make ambition public and keep it honest. That's the speech, anyway.",
                "Once a name goes up, the clerks never take it down. Whatever else you hear today, that part is true.",
                "The Kage is here. He posts the rite bouts himself. Try not to say anything I'll have to write down."
            ]), image: "/scenes/story/story-stormveil-village-50-4.webp" },
            { ...storyPage("Raiko's Dare", "The rite chalk, Raiko grinning like the whole village's uncle", "Kage Raiko Veyr", [
                "There's my riot-stopper! Still in one piece after that business under my arena? Good. I'd rather promote you than bury you.",
                "Now, the rival line. Most people post a training mate, somebody safe, somebody you can have soup with after. Nothing wrong with that.",
                "But you're not most people, are you? You want a name that means something, post mine. Raiko Veyr, right there on the slate. I'll even hold the brush.",
                "Careful, though. A grudge stays open for life once it's up there, and you've seen what's under the floor. So why would I be daring you to do it? Think about that while I find you a brush."
            ]), image: "/scenes/story/story-stormveil-village-50-4.webp", choices: [
                { text: "Ask where the surplus in Vanta's copied junction figures goes.", nextPage: 2 },
                { text: "Answer the dare at the board.", nextPage: 3 }
            ] },
            { ...storyPage("The Missing Chalk Line", "The rite chalk, the crowd noise far away for a moment", "Kage Raiko Veyr", [
                "Vanta copied those, didn't he? Neither of you was meant to see them.",
                "All right, I won't lie to you. The surplus goes out of the village. There's an old debt tied to this seat, and every Kage who sits in it gets handed the payment schedule.",
                "I keep the withdrawals small. Nobody's died in a grudge fight in thirty years, and the storm shield still goes up. I know what it costs people. I know them by name. I did it anyway.",
                "And don't ask me what I get out of it, not today. I hear every voice in that crowd, day and night. Now come on, they're waiting. Finish the rite."
            ]), image: "/scenes/story/story-stormveil-village-50-4.webp", choices: [
                { text: "Walk back to the board.", nextPage: 3 }
            ] },
            { ...storyPage("Supply Lines", "The board's shadow, Mira pretending to check a cable anchor", "Mira Volt", [
                "Don't write his name. Please.",
                "I know why you want to. You'd get the real fight, out where everyone can see it. And then the board will book it again, and again, until one of you is dead, and after that it'll book it anyway.",
                "My mother told that board the truth about why she was angry, and it drained her for six years.",
                "Leave the slate empty if you have to. People will call you a coward. You'll live."
            ]), image: "/scenes/story/story-stormveil-village-50-4.webp", choices: [
                { text: "Take the brush.", nextPage: 4 }
            ] },
            { ...storyPage("The Twin Tempest", "The rite floor, two duelists uncoiling like paired lightning", "Narrator", [
                "The Twin Tempest Duelists step onto the trial floor. They have fought together for decades. Each time one changes position, the other moves to cover them.",
                "The crowd quiets as the duelists take their starting positions.",
                "Stormblade raises his sword. Stormseal readies a lightning seal. You have to beat them both. If one goes down, the other will keep fighting.",
                "At the rail, Raiko holds the brush he offered you, still smiling, watching what you do with your slate more closely than he will watch the fight.",
                "The clerk reaches for the bell rope."
            ]), image: "/scenes/story/story-stormveil-village-50-twins.webp" },
        ], [
            { text: "Take the trial with an empty rival line. Refuse to post at all.", conclusion: "You leave the slate blank in front of the whole village. The clerk waits with the brush up, then puts it down. Raiko hands his own brush back. With no rival to announce, the bell names only the Twin Tempest. They bow together and cross the chalk toward you.", trait: "honorable" },
            { text: "Write Raiko's name on the board.", conclusion: "The crowd roars as you write RAIKO VEYR on the slate. 'That's for life,' the clerk says. Under the sand, blue light runs through the seams in the floor toward the drain. Raiko laughs, takes the bell rope from the clerk, and rings the Twin Tempest into your trial himself.", trait: "reckless" },
            { text: "Post a rival who died years ago. Watch what the board does.", conclusion: "You post a dead name. The board accepts it without checking the living register and begins chalking schedules beneath it. Mira goes pale. Now you both know how her mother's line kept fighting. The Twin Tempest steps between you and the board before you can wipe the dead name off.", trait: "suspicious" },
        ]),
        milestone("Stormveil Village", 65, "The Mission That Should Not Exist", "Tempest Execution Squad", "elementLightning", [
            { ...storyPage("The Ravine Order", "The tower gatehouse, an order with fresh wax and no clerk's initials", "Tempest Guard Captain", [
                "Jonin. I have an order from the tower, and I don't like it.",
                "There's a camp in the north ravine. About forty people. They're charged with treason because they refuse to post their grievances on the board.",
                "An execution squad left an hour ago, and you're listed as the ranking witness. They took the valley road. The high track is shorter, if your horse has the nerve for it.",
                "I made those market arrests with people lying hurt in the square. This morning I wrote a protest against this order, and then I put it in a drawer. So I'm telling you instead, because you can still get there first."
            ]), image: "/scenes/story/story-stormveil-village-65-5.webp", choices: [
                { text: "Ask what the order's pay line says. You know the shares now.", nextPage: 1, requireTrait: "sv58-refused-the-ninth" },
                { text: "Go north ahead of the squad.", nextPage: 2 }
            ] },
            { ...storyPage("The Ninth Share", "The gatehouse, the order flat between you", "Tempest Guard Captain", [
                "The pay line? All right. Look.",
                "There are nine shares. Eight go to the squad. The ninth has a quartered circle beside it, and nobody in this gatehouse can tell me what that means. By your face, you've seen a ninth share before.",
                "And that's your name next to it. They wrote it in before I'd even shown you the order.",
                "You can beat them there by half a bell. Use it."
            ]), image: "/scenes/story/story-stormveil-village-65-5.webp", choices: [
                { text: "Ride north.", nextPage: 2 }
            ] },
            { ...storyPage("The Camp That Keeps Its Anger", "The ravine camp: cook fires, mended tents, slates nailed to posts with reasons written large", "Rebel Medic", [
                "Stop there. I can see the village crest. If the tower sent you about the board, you've found the right camp.",
                "Yes, we refuse to post. My sister was arrested in a riot four years ago. She came home and couldn't remember why she'd left her husband.",
                "So up here we argue in our own tents. We lose sleep over it, and some of us stay angry for years, but it's ours.",
                "Once a season we stop one of the Guard's carts. It's full of slates they've taken off people, on its way to your arena shaft. We keep them up here, because most of the owners couldn't tell you now what was on them."
            ]), image: "/scenes/story/story-stormveil-village-65-5.webp" },
            { ...storyPage("The Rescued Slates", "A dry cave wall racked with hundreds of confiscated reason-slates", "Mira Volt", [
                "You ride too fast. I almost lost my horse trying to catch you.",
                "Look at these. Weddings, land disputes, family fights. This one belonged to a child. Nine years old.",
                "Wait. Wait, that's my mother's handwriting. This is her grievance. And these are her plans for the cable anchors up on the ridge. I thought they were gone."
            ]), image: "/scenes/story/story-stormveil-village-65-5.webp", choices: [
                { text: "Wrap Kesa's grievance and maps. They leave this ravine with you.", nextPage: 4, trait: "sv65-saved-the-reason" },
                { text: "Give Mira her mother's grievance and plans.", nextPage: 4, trait: "sv65-gave-mira-the-page" },
                { text: "Leave the grievance and plans in the camp's care.", nextPage: 4, trait: "sv65-resealed-the-cart" }
            ] },
            { ...storyPage("Eight Riders", "The ravine mouth, dust rising on the valley road", "Rebel Medic", [
                "Eight riders on the road. Tower gray.",
                "There are children and old people here. Four of us can fight, and one of those four has a broken wrist.",
                "You got here ahead of them, so I'm hoping that means something. Are you helping us or not?"
            ]), image: "/scenes/story/story-stormveil-village-65-5.webp" },
            { ...storyPage("The Ranking Witness", "The ravine mouth, the squad dismounting with ceremony", "Narrator", [
                "Seven soldiers form up behind their leader, who carries the execution order. You'll have to stop all eight to protect the camp.",
                "Behind you, the camp is banging pots and herding the children toward the caves.",
                "The order names you as ranking witness, so nothing starts until you speak. The medic is still waiting for an answer."
            ]), image: "/scenes/story/story-stormveil-village-65-5.webp" },
        ], [
            { text: "Get between the squad and the tents. The order dies here.", conclusion: "You stand in the road and order the squad to halt. Their leader says your rank means nothing if you cannot stop his soldiers. The medic comes out from the tents and stands beside you. Three of the soldiers look away. The leader draws, and the rest follow him.", trait: "merciful" },
            { text: "Accept the camp's surrender out loud, on your own record and your own terms.", conclusion: "You take the camp into custody under your seal, pending a hearing. The medic demands you enter the rescued slates as evidence. The squad leader says the tower's execution order outranks your arrest. He refuses to leave the prisoners with you and orders his soldiers to attack.", trait: "honorable" },
            { text: "Signal compliance. Then walk the squad into the wrong ravine.", conclusion: "You confirm the order and point the squad toward a scree fork while the camp starts striking tents behind you. Their leader checks the route against fresh tower wax and catches the false turn. Nobody wants to explain an empty ravine. He blocks the path and draws before your delay can become an escape.", trait: "suspicious" },
        ]),
        milestone("Stormveil Village", 75, "Kesa's Bout", "Mira Volt, Estate Bout Rigger", "elementLightning", [
            { ...storyPage("The Estate Closure", "The board at dawn, a new slate in the estate column, Mira staring at it", "Mira Volt", [
                "This went up this morning.",
                "It's a closure bout. That's how they shut an account, and this one's my mother's. I'm her daughter, so I'm the one who has to fight it.",
                "And they've matched me with you. Three days from now, main card.",
                "I was going to leave. I had the bag in my hand. But I've got a plan instead, and I need you to hear all of it before you tell me it's a bad one."
            ]), image: "/scenes/story/story-stormveil-village-75-6.webp", choices: [
                { text: "\"That mark was on my fixed bout too. What does it say?\"", nextPage: 1, requireTrait: "sv70-read-the-mark" },
                { text: "Hear the plan on the roof.", nextPage: 2 }
            ] },
            { ...storyPage("The Routing Mark", "The board, Mira's finger under the slate's corner", "Mira Volt", [
                "Same mark, yes. I dug your slate out after the Pike bout and taught myself to read it.",
                "They've already filed the result. I lose in the fourth exchange, because that's when they think I'll break down, and when I break down they can take the most. Then they close the account.",
                "Come up to the roof. I don't want to say the rest down here."
            ]), image: "/scenes/story/story-stormveil-village-75-6.webp", choices: [
                { text: "Climb the cable run to the roof.", nextPage: 2 }
            ] },
            { ...storyPage("Storm Rules", "Mira's rooftop, the plan chalked on slate, her hands steady", "Mira Volt", [
                "Don't repeat this to anyone.",
                "We can't stop the bout. But there's a founders' law, and it's still up there on the oldest slate. If the account holder's reason is read out loud and settled, the account closes and nobody can collect on it.",
                "I read my mother's reason in that cave, and I haven't been able to stop saying it since.",
                "So before the bell, I read it out, and you stand next to me as a witness. Then we fight, properly, no going easy. If that law still counts for anything, they get nothing out of either of us. Are you in?"
            ]), image: "/scenes/story/story-stormveil-village-75-6.webp", choices: [
                { text: "Agree, and wait three days for the bout.", nextPage: 3 }
            ] },
            { ...storyPage("Main Card", "The arena floor, the estate slate hung over the bell, the crowd enormous", "Narrator", [
                "They hang the estate slate above the bell where everyone can read it: KESA VOLT, CLOSURE. The odds say you beat Mira.",
                "Mira stands across the chalk from you in her mother's rigging gloves. She tips her head toward the posting clerk, then mouths the plan at you one more time: stand with me while I read, then fight me properly.",
                "Under the sand, the seams begin to glow before the first exchange.",
                "The clerk reaches for the bell rope."
            ]), image: "/scenes/story/story-stormveil-village-75-6.webp" },
        ], [
            { text: "Witness her mother's reason, then fight Mira fairly.", conclusion: "You stand beside Mira while she reads Kesa's grievance aloud. The clerk records your name as witness, protesting every stroke. Mira takes her place across the chalk and raises both gloves. Now the bout can begin.", trait: "loyal" },
            { text: "Tear the estate slate off the board mid-bout, in front of everyone.", conclusion: "You break from the exchange and run the rail for KESA VOLT. The crowd rises. Clerks rush the board. Mira follows with both gloves up. Founders' law may void a torn posting, but first you have to reach it through everyone paid to keep it hanging.", trait: "reckless" },
            { text: "Offer to take responsibility for Kesa's debt and close her account.", conclusion: "You invoke the old rule that lets an open account be purchased and put your own name against Kesa's debt. The clerk's brush hesitates above the slate. Mira stops across the chalk, waiting to see whether you mean to free her mother's reason or own it. The officials start shouting about signatures.", trait: "ambitious" },
        ]),
        milestone("Stormveil Village", 85, "The Kage's True Storm", "Hollow Tempest General", "elementLightning", [
            { ...storyPage("Fees Waived", "The square under a bruise-green sky, clerks posting free bouts as fast as chalk allows", "Tempest Guard Captain", [
                "The tower waived every posting fee at dawn. The line reaches around the square, and the clerks are running out of slate.",
                "I've been looking at this sky since I was a boy, and I've never seen it turn like that.",
                "Raiko knows the bouts feed the Engine. Nobody wants this many at once unless something's owed tonight.",
                "I took that protest about the ravine out of the drawer and sent it in. It's short. I should have been sending them for years."
            ]), image: "/scenes/story/story-stormveil-village-85-7.webp" },
            { ...storyPage("The Full Debt Comes Due", "The rail, Harrow with a valise and no intention of staying", "Kite Harrow", [
                "I was looking for you. I'm leaving tonight, so listen.",
                "Your Engine is one of four paying into the same cistern. Fire, frost, moon and storm. I've seen the payment order, and the whole debt comes due tonight.",
                "Raiko's stuffing in every grievance he can get, and it still won't cover it. It was never meant to. Nobody lends like that if they want to be paid back.",
                "There's a surge valve in the square, under that armored thing they've sent to guard it. The whole payment goes out through there. Cut the square off from the Engine and they come up short."
            ]), image: "/scenes/story/story-stormveil-village-85-7.webp", choices: [
                { text: "\"Stay. Hold the coast gate open tonight. I'll owe you.\"", nextPage: 2, requireTrait: "sv80-pulled-her-back" },
                { text: "Head for the square.", nextPage: 3 }
            ] },
            { ...storyPage("The Anomaly, Again", "The rail, Harrow looking at her own valise like it betrayed her", "Kite Harrow", [
                "Stay? In that weather? For a favor?",
                "You pulled me off that ledge and never sent me a bill. Fine. I'll hold the coast gate, and anyone who wants out gets out.",
                "After that we're even. Go on, before I work out what this is costing me."
            ]), image: "/scenes/story/story-stormveil-village-85-7.webp", choices: [
                { text: "Head for the square.", nextPage: 3 }
            ] },
            { ...storyPage("The Rigger's Answer", "A rooftop over the square, cables everywhere, Mira already working", "Mira Volt", [
                "Hold this turnbuckle steady while I tighten the cable. Use both hands. Good.",
                "I'm not leaving, so don't ask. My mother drew those ridge anchors for a storm like this one, and somebody has to put them up.",
                "That General of theirs is standing right on the valve. You get it off there, and I'll see to the cables.",
                "And listen. They haven't put my mother's slate back up since our bout, and some of that's your doing. Anything else we've got to say about it can wait until we're dry. Now go."
            ]), image: "/scenes/story/story-stormveil-village-85-7.webp", choices: [
                { text: "Go through the open tower door.", nextPage: 4 }
            ] },
            { ...storyPage("The Weather Ledger", "Raiko's office, storm maps and a lifetime of bout slates, the Kage watching his sky", "Kage Raiko Veyr", [
                "Come in, come in. Sit, if you like. I've been on my feet watching that sky since morning.",
                "Before you start, think about the Split-Sky year. Sixty dead. Floods and lightning had the low market in an hour, and I knew most of them to talk to.",
                "My first year as Kage there was another one coming, just like it, and I used the reserve to stop it. We've lost people on the water since, and I can tell you every name. But no storm has taken a street off this village in thirty years.",
                "So I keep the Engine running. And when the payment falls due, Hollow Gate takes the reserve, and there's nothing left to power the shield. That's why I waived the fees. I need every bout I can get before that storm arrives.",
                "You think I like it? Show me another way to keep the roofs on and I'll close the intakes myself. I mean that. But it has to work, because I'm the one who'll be going door to door if it doesn't."
            ]), image: "/scenes/story/story-stormveil-village-85-7.webp", choices: [
                { text: "Go to the square and face the General.", nextPage: 5 }
            ] },
            { ...storyPage("The Surge Valve", "The square, the Hollow Tempest General planted like a monument, sky turning", "Narrator", [
                "The Hollow Tempest General does not patrol. It stands where the pipes meet, hands folded on its warhammer. The ground under it pulses with slow light. That is the payment, building up.",
                "Around the square's rim, the whole village is posting bouts and placing bets, and all of it feeds the reserve. Overhead, the sky has slowly begun to turn.",
                "The Captain arrives with thirty guards, though nobody sent for them. Above the square, Mira's new cables pull taut.",
                "The General sees you coming and lifts its hammer off the valve. You will have to get past it."
            ]), image: "/scenes/story/story-stormveil-village-85-7.webp" },
        ], [
            { text: "Ask the crowd and the guards to help stop the bouts.", conclusion: "You call for everyone to stop the bouts and clear the ring. The Captain orders his guards to help, and the odds-runners pull people out of the queues. The light under the square fades. The General raises its hammer as you approach the valve.", trait: "loyal" },
            { text: "Walk into the square alone and take the General now.", conclusion: "You say nothing. You cross the open chalk with the whole village watching and strike the General where it stands. The crowd's roar drowns out the storm bell, and the odds-runners tear up their slates. With nobody posting, the light under the valve begins to stutter. The General swings its hammer to keep you off it.", trait: "reckless" },
            { text: "Shear the junction cables feeding the square first.", conclusion: "Mira shouts the junctions down from the roof and you cut them in the order she calls. The people in the queues take you for a maintenance crew, and one asks how long this will take. The light under the valve goes out, and tonight's payment comes up short. The General looks down at its feet, then comes across the square at you.", trait: "suspicious" },
        ]),
        milestone("Stormveil Village", 100, "Break the False Thunder", "Kage Raiko Veyr, Hollow Storm Tyrant", "elementLightning", [
            { ...storyPage("The Village Climbs", "The tower road at dusk, the whole village walking up to watch", "Narrator", [
                "Raiko answers your challenge at the noon bell. The last bout is tonight, at the top of the tower, and everyone is invited.",
                "So Stormveil climbs. Soup carts and grandmothers go up the road, along with odds-runners who have nothing chalked. The Captain wears his best coat. The camp has come down from the ravine, carrying their slates under their arms.",
                "The betting window at the tower gate is still shuttered, and now somebody has hung a hand-lettered sign on it. It says NO ODDS POSTED ON THIS ONE.",
                "Your challenge is already gone from the board at the base of the tower. The board is blank again, and it is humming. On the top step sits a bowl of soup going cold. The note under it, in big cheerful handwriting, says: 'You'll fight better fed. R.'"
            ]), image: "/scenes/story/story-stormveil-village-100-8.webp" },
            { ...storyPage("At the Gate", "The tower gate, Mira with her mother's gloves tucked in her belt", "Mira Volt", [
                "I know, I know. Past here it's meant to be only you and him. I'll be on the gate stair, so shout if you want me.",
                "I checked the exits. Both are clear if it goes badly. The boat's still there too, and I'm still not getting in it.",
                "If the sky comes apart, the crew on the ridge knows what to do. You just deal with Raiko.",
                "And come over for soup afterward. I'm serious, there's a pot on."
            ]), image: "/scenes/story/story-stormveil-village-100-8.webp", choices: [
                { text: "Climb to the storm floor.", nextPage: 2 }
            ] },
            { ...storyPage("The Drain Speaks", "The storm floor, open to the rotating sky, Raiko at the rail", "Kage Raiko Veyr", [
                "You're on time. I'd have bet on it.",
                "Before we fight, you should hear what I get out of it. All four Kages owe Hollow Gate, and it promised each of us something. What the others got, I couldn't tell you. I know what it promised me.",
                "Quiet. One hour a day when I don't hear every grievance in Stormveil at once. You wouldn't believe what I've done to keep that hour.",
                "Kesa Volt's grief fed the shield for six years. I knew about it and I let it happen, and what the shield didn't use, I sent on to the Gate. And the ravine order was mine. Forty people up there, and I signed it, because if they could refuse to post, anybody could."
            ]), image: "/scenes/story/story-stormveil-village-100-8.webp", choices: [
                { text: "Ask why Raiko paid you a share of the Engine's profits.", nextPage: 16, requireTrait: "sv58-took-the-cut" },
                { text: "Demand an explanation for the fixed result of your bout.", nextPage: 17, requireTrait: "sv70-read-the-mark", forbidTrait: "sv58-took-the-cut" },
                { text: "Look at the lightning on his shoulders.", nextPage: 3 }
            ] },
            { ...storyPage("The Man Becoming Weather", "The storm floor, lightning walking Raiko's shoulders like gulls", "Kage Raiko Veyr", [
                "You're staring at the lightning. It's all right, everybody does.",
                "It started a few years ago. I lose my temper with doors, with the sea, with people who aren't there. Last week I put my fist through a mirror and had to be told about it.",
                "It's the Engine. I knew it would get into me sooner or later. I was counting on later.",
                "That's enough about me. I told you to bring me something that works, and I'd close the intakes myself. Did you bring it?"
            ]), image: "/scenes/story/story-stormveil-village-100-8.webp", choices: [
                { text: "Show him Kesa's plans for protecting the village without the Engine.", nextPage: 4, requireTrait: "sv88-better-storm-carried", trait: "sv100-proof-presented-carried" },
                { text: "Let Mira say her mother's reason.", nextPage: 9, requireTrait: "sv88-better-storm-deferred", trait: "sv100-proof-presented-deferred" },
                { text: "Show him the plans and grievance you kept in your kit.", nextPage: 13, requireTrait: "sv88-unfinished-answer", forbidTrait: "sv88-better-storm-ready" },
                { text: "Show him the district that held.", nextPage: 12, requireTrait: "sv88-line-held", forbidTrait: "sv88-reason-proof-any" },
                { text: "\"No. I came to stop you.\"", nextPage: 19 }
            ] },
            { ...storyPage("The Quiet Storm", "The storm floor, Kesa's cable maps unrolled on the rail", "Kage Raiko Veyr", [
                "Let me see that. Hold the corner down, the wind'll have it.",
                "This is Kesa Volt's ridge line. It crossed my desk twelve years ago. The council called it grief, and I signed the refusal.",
                "And you built it? The Low Terraces came through the first of the storm on this, with the Engine off? Go on, then. What happened? All of it."
            ]), image: "/scenes/story/story-stormveil-village-100-8.webp", choices: [
                { text: "\"Three hundred roofs held with the Engine off, and the whole district saw it.\"", nextPage: 5, requireTrait: "sv88-woke-the-district" },
                { text: "Open Vanta's storm log to the signed pages and read him every line.", nextPage: 6, requireTrait: "sv88-logged-the-storm" },
                { text: "\"Your own odds-runners changed the odds. Even the board believes it now.\"", nextPage: 7, requireTrait: "sv88-baited-the-board" },
                { text: "Set a splice off the ridge line on the rail, tied Kesa's way, and let the wind sing through it.", nextPage: 8 }
            ] },
            { ...storyPage("What the District Saw", "The storm floor, the Low Terraces' lamps visible far below", "Kage Raiko Veyr", [
                "Three hundred families saw it hold. I sent two people down there to count, because I wanted the first report to be wrong.",
                "It wasn't. The Engine was off, nothing coming in at all, and in the morning they were all still standing there."
            ]), image: "/scenes/story/story-stormveil-village-100-8.webp", choices: [
                { text: "Wait while he studies the sky.", nextPage: 15 }
            ] },
            { ...storyPage("The Signed Log", "The storm floor, Vanta's log flat under Raiko's wide hand", "Kage Raiko Veyr", [
                "Give me the log.",
                "Wind load at the anchors. Nothing drawn at the junctions. Roof counts every hour. And Vanta signed every page? Vanta won't sign for his own lunch.",
                "Damn him. No, I'm not arguing with the figures. He taught my clerks. I know how he counts."
            ]), image: "/scenes/story/story-stormveil-village-100-8.webp", choices: [
                { text: "Wait for him to finish reading.", nextPage: 15 }
            ] },
            { ...storyPage("The Board's Own Odds", "The storm floor, a torn odds slate spinning in the wind between you", "Kage Raiko Veyr", [
                "I saw the odds change at dawn and told myself some clerk had made a mistake. Then they changed again.",
                "Do you know how hard it is to get a Stormveil bookmaker to back something new? And there they all were, putting their own money on the Low Terraces with the Engine cold."
            ]), image: "/scenes/story/story-stormveil-village-100-8.webp", choices: [
                { text: "Let the torn slate blow away.", nextPage: 15 }
            ] },
            { ...storyPage("The Splice", "The storm floor, the anchor splice knotted to the rail, holding", "Kage Raiko Veyr", [
                "That's her splice. I remember it from the plans. And it held, all through the first of the storm?",
                "I signed those plans away and never got up from my desk.",
                "Put it here, would you? I want to see how she tied it."
            ]), image: "/scenes/story/story-stormveil-village-100-8.webp", choices: [
                { text: "Hold the splice still for him.", nextPage: 15 }
            ] },
            { ...storyPage("Mira Reads Her Mother's Grievance", "The gate stair door banging open, Mira crossing the storm floor", "Mira Volt", [
                "%name, step back. I need to do this myself.",
                "Her name was Kesa Volt, and she was my mother. Your board ran on her grief for six years, and when she died it left her name up and kept on going.",
                "She wrote down why she was angry. You're going to stand there and hear it."
            ]), image: "/scenes/story/story-stormveil-village-100-8.webp", choices: [
                { text: "Let Mira read her mother's grievance.", nextPage: 10 }
            ] },
            { ...storyPage("The Reason, Kept", "The storm floor, Mira reading from a slate that never reached the shaft", "Mira Volt", [
                "'I am angry because I warned the council the low moorings would fail, and they laughed, and my husband drowned at the low moorings. I am angry because my grief was posted as entertainment. I am angry because anger is all of him I have left, and this village keeps trying to collect it.'",
                "That's what she wrote. These are her drawings, and that's a splice off the line. Three hundred and eleven roofs, with your machine off. Her account's closed, and you're not getting anything else from her."
            ]), image: "/scenes/story/story-stormveil-village-100-8.webp", choices: [
                { text: "Wait for the Kage to answer.", nextPage: 11 }
            ] },
            { ...storyPage("She Told Us", "The storm floor, the wind oddly gentle for a breath", "Kage Raiko Veyr", [
                "Twelve years I've told people nobody could have known about those moorings. She knew. She came to the council and told us, and I let them laugh at her."
            ]), image: "/scenes/story/story-stormveil-village-100-8.webp", choices: [
                { text: "Let him take his time.", nextPage: 15 }
            ] },
            { ...storyPage("A Sky Without a Why", "The storm floor, the district's lamps below, the maps not in your hands", "Kage Raiko Veyr", [
                "The Low Terraces held. I can see that from here, I'm not blind.",
                "But where are the drawings? Who's going to build the next one, and out of what? You've come up here with one good night and nothing I can hand to a crew.",
                "I've got a whole village to cover. I can't shut the Engine down on one district and your word.",
                "Bring me the rest, or fight me."
            ]), image: "/scenes/story/story-stormveil-village-100-8.webp", choices: [
                { text: "Let Vanta open his books.", nextPage: 14, requireTrait: "sv92-witness-present", trait: "sv100-vanta-testified" },
                { text: "Face him.", nextPage: 19 }
            ] },
            { ...storyPage("The Answer in Your Kit", "Kesa's maps unrolled in Raiko's scarred hands", "Kage Raiko Veyr", [
                "These are Kesa Volt's plans. Built, tested, and sitting over three hundred and eleven roofs.",
                "And that's her reason you've got there as well, the one from the ravine. So why is it you holding it out to me, and not her daughter?",
                "Maybe you meant to keep it safe. So did I.",
                "My answer's no. This covers one district, and I've got the rest of the village under that sky tonight."
            ]), image: "/scenes/story/story-stormveil-village-100-8.webp", choices: [
                { text: "Ask whether he knew Kesa's plans would work.", nextPage: 18, requireTrait: "sv88-reason-proof-any" },
                { text: "Let Vanta open his books.", nextPage: 14, requireTrait: "sv92-witness-present", trait: "sv100-vanta-testified" },
                { text: "Let him roll up the maps.", nextPage: 19 }
            ] },
            { ...storyPage("Vanta Opens the Books", "The storm floor, an old bookmaker setting ledgers on the rail one by one", "Elder Vanta", [
                "Move over. I need to say this before I think better of it.",
                "These are my books, Raiko. I've worked that rail forty years. Thirty years ago the tower started sending me the matches it wanted, and I made them, and I took the third share for it. The ninth was yours.",
                "I knew the floor was taking something. I was careful never to ask how much.",
                "So put my name down next to yours. You didn't do it on your own."
            ]), image: "/scenes/story/story-stormveil-village-100-8.webp", choices: [
                { text: "Stand beside Vanta.", nextPage: 19 }
            ] },
            { ...storyPage("The Last Answer", "The storm floor, Raiko looking from the proof to the turning sky", "Kage Raiko Veyr", [
                "All right. Kesa's line can hold a district. I said I'd close every intake if you showed me that, and I meant it when I said it.",
                "And I'm still saying no. The other districts have no crews, no cable and nowhere to shelter, and I want my quiet hour. That's the ugly half of it. If you want the Engine off tonight, you'll have to go through me."
            ]), image: "/scenes/story/story-stormveil-village-100-8.webp", choices: [
                { text: "Ask whether he knew Kesa's plans would work.", nextPage: 18, requireTrait: "sv88-better-storm-carried" },
                { text: "Let Vanta open his books.", nextPage: 14, requireTrait: "sv92-witness-present", trait: "sv100-vanta-testified" },
                { text: "Enough. The storm decides now.", nextPage: 19 }
            ] },
            { ...storyPage("The Elders' Cut", "The storm floor, Raiko leaning on the rail", "Kage Raiko Veyr", [
                "You took the elders' cut! So you know how it goes. The money's good, it comes every quarter, and after a while you stop wondering where from.",
                "Did you ever look at two angry people and think, that'll cover the month? I have.",
                "You've had two seasons of it and I've had thirty years. I'm not excusing myself. I'm telling you, you'd have got used to it too."
            ]), image: "/scenes/story/story-stormveil-village-100-8.webp", choices: [
                { text: "Demand an explanation for the fixed result of your bout.", nextPage: 17, requireTrait: "sv70-read-the-mark" },
                { text: "Look at the lightning on his shoulders.", nextPage: 3 }
            ] },
            { ...storyPage("The Pike Bout", "The storm floor, Raiko leaning on the rail", "Kage Raiko Veyr", [
                "The Pike bout? Yes, that was fixed. You were supposed to go down in the third exchange, and I approved it.",
                "The first order on you came back blank. I had a clerk punished for that, who hadn't done anything wrong, and I stamped a second one.",
                "That board can't work you out, and don't ask me why. It's never had any trouble with me."
            ]), image: "/scenes/story/story-stormveil-village-100-8.webp", choices: [
                { text: "Look at the lightning on his shoulders.", nextPage: 3 }
            ] },
            { ...storyPage("The Buried Test", "The storm floor, Kesa's plans still open on the rail", "Kage Raiko Veyr", [
                "Of course I knew. Not when I signed it. That came after.",
                "I tested one section of it myself, later on, and told nobody. It stood all winter. I buried that, because once Stormveil stops needing the Engine, Hollow Gate stops getting paid.",
                "It's holding up the Low Terraces right now. Tell Mira I knew it would. I haven't got a nicer way to put it."
            ]), image: "/scenes/story/story-stormveil-village-100-8.webp", choices: [
                { text: "Let Vanta open his books.", nextPage: 14, requireTrait: "sv92-witness-present", trait: "sv100-vanta-testified" },
                { text: "Enough. The storm decides now.", nextPage: 19 }
            ] },
            { ...storyPage("The Blank Board", "The storm floor, the last blank slate between you and the Tyrant rising", "Kage Raiko Veyr", [
                "That's the bell.",
                "Thirty years I've kept this village standing, and I'm not going to stop tonight.",
                "The payment's due, and there's one blank slate left in Stormveil. It's yours, Jonin. Anything you came up here to say, say it now.",
                "Or come and take the board off me, if you think you can."
            ]), image: "/scenes/story/story-stormveil-village-100-8.webp", leftName: "Player", rightName: "Kage Raiko Veyr", rightImage: "/portraits/cinematic/storywide/kage-raiko-veyr-hollow.webp" },
        ], [
            { text: "Refuse the challenge out loud, in front of everyone. Then break the board.", conclusion: "You shout your refusal down to the tower road and strike the slate. Far below, the board cracks and stops humming. People on the road start shouting about quarrels they'd forgotten they had. 'There's nothing coming in,' Raiko says. 'That's their shield you're breaking!' He calls the storm and comes at you before you can finish the slate.", trait: "honorable" },
            { text: "Agree to fight, but demand public oversight and consent for every future withdrawal.", conclusion: "You agree to fight, but first you shout your terms down to the road. The Engine stays on, but nobody's reason is taken unless they've agreed in front of witnesses, and the amount goes up where everyone can read it. 'Nobody on tonight's list was asked,' Raiko says. 'By that rule the Gate gets nothing.' He calls the storm and attacks.", trait: "suspicious" },
            { text: "Challenge Raiko for the seat and take control of the Engine.", conclusion: "You challenge Raiko for the seat, the valve and the ledger. Far below, your name goes up on the board before you've finished speaking. 'It's been saving that slate for you,' he says. The board goes on humming. The Engine under the arena will serve whoever wins. 'Win it, then,' Raiko says, and he calls the storm down on you.", trait: "ambitious" },
        ]),
    ],
    "Ashen Leaf Village": [
        milestone("Ashen Leaf Village", 4, "Roots of the Shinobi", "Wooden Root Guardian", "biomeForest", [
            { ...storyPage("The Register Hall", "Register hall, morning light through cedar smoke", "Toma Reed", [
                "First time signing? Stand here, next to me. If you stand in the middle of the hall, the clerks think you have something to hide.",
                "I'm Toma. Toma Reed, grove squad. I've done this four times, so you're in good hands.",
                "Name, family, craft. Then what you intend to become.",
                "My brother told me to hide how ambitious I really was when I answered that last question.",
                "I laughed at him. Don't do that."
            ]), image: "/scenes/story/story-ashen-leaf-village-4-0.webp" },
            { ...storyPage("The Fourth Question", "The Register wall, quill waiting", "Narrator", [
                "The Register is a wall of living cedar wood, forty strides long. Every person in the village has their own line carved into it, holding their name and their answers.",
                "The clerk dips the quill and hands it to you.",
                "The hall goes very quiet. It feels like a forest when something large is walking through it.",
                "What do you intend to become?"
            ]), image: "/scenes/story/story-ashen-leaf-village-4-0.webp", choices: [
                { text: "\"I want to become the strongest shinobi alive.\"", nextPage: 2, trait: "al4-become-strongest" },
                { text: "\"I want to build something that outlasts me.\"", nextPage: 3, trait: "al4-become-builder" },
                { text: "\"I don't know yet.\"", nextPage: 4, trait: "al4-become-unknown" }
            ] },
            { ...storyPage("The Strongest", "The Register wall", "Registry Duty Clerk", [
                "The strongest shinobi alive. That's a large answer.",
                "The ink went deep. I don't know whether that's good.",
                "You're signed in, %name. Welcome to Ashen Leaf."
            ]), image: "/scenes/story/story-ashen-leaf-village-4-0.webp", choices: [
                { text: "Step back from the wall.", nextPage: 5 }
            ] },
            { ...storyPage("A Builder", "The Register wall", "Registry Duty Clerk", [
                "Something that outlasts you. Good.",
                "Someone gave me almost the same answer years ago. Keep your drawings somewhere safe.",
                "You're signed in, %name. Welcome to Ashen Leaf."
            ]), image: "/scenes/story/story-ashen-leaf-village-4-0.webp", choices: [
                { text: "Step back from the wall.", nextPage: 5 }
            ] },
            { ...storyPage("Not Yet", "The Register wall", "Registry Duty Clerk", [
                "You don't know yet. That's fine.",
                "The quill keeps catching on your line. Strange.",
                "I'll put 'undecided.' If you change your mind, come back. Welcome to Ashen Leaf, %name."
            ]), image: "/scenes/story/story-ashen-leaf-village-4-0.webp", choices: [
                { text: "Step back from the wall.", nextPage: 5 }
            ] },
            { ...storyPage("The Black Flower", "The Register wall, ink drying", "Toma Reed", [
                "Good, you're done. Now we get honey bread. There's a cart by the south arch that sells the good kind, and after a signing you deserve...",
                "Wait.",
                "Look at your line. Something is growing out of your line."
            ]), image: "/scenes/story/story-ashen-leaf-village-4-0.webp" },
            { ...storyPage("Elder Mori", "The Register wall, a crowd gathering", "Elder Mori", [
                "Move aside, please. Thank you.",
                "That is a black flower. Families find them on their fences, and people say someone in the house has unusual promise. Here on the wall itself, I have recorded two in forty years.",
                "People will congratulate you. There will be too much bread.",
                "Enjoy the bread. Do not assume the flower is a gift.",
                "Come with me. You have a grove trial before sundown."
            ]), image: "/scenes/story/story-ashen-leaf-village-4-0.webp", choices: [
                { text: "Follow Mori to the grove.", nextPage: 7 }
            ] },
            { ...storyPage("The Grove Trial", "The old grove, roots breaking the flagstones", "Elder Mori", [
                "The rule of the grove is simple. The ash of every record keeper before me was mixed into this soil, and the Guardian grew out of it. When you fight it, you are fighting the village's dead.",
                "Show the Guardian how you fight. Anyone can write a promise on the Register.",
                "Toma, stop hiding behind the new one. You have passed this trial. Act like it.",
                "Begin when you are ready. The roots are patient. I am seventy, and less so."
            ]), image: "/scenes/story/story-ashen-leaf-village-4-0.webp" },
        ], [
            { text: "Bow low to the roots first, and mean it.", conclusion: "Mori raises his eyebrows. The Guardian rises out of the soil slowly, almost politely, like an old keeper getting up to greet a guest.", trait: "honorable" },
            { text: "Watch the Guardian before choosing your first move.", conclusion: "You keep still while the Guardian pulls itself up and turns toward you. Mori falls quiet. One wooden arm draws slowly back, and now you know which side the first blow is coming from.", trait: "suspicious" },
            { text: "Strike before the Guardian finishes rising.", conclusion: "Toma yelps as you rush forward. The Guardian catches your first blow. The yard shakes, and more roots break through the soil around you.", trait: "reckless" },
        ]),
        milestone("Ashen Leaf Village", 15, "The Forbidden Seed", "Rootbound Guard Initiate", "biomeForest", [
            { ...storyPage("The Blessing", "Ash-house row at dawn, neighbors gathering", "Narrator", [
                "Overnight, black flowers opened along a fence in ash-house row. There are eleven of them, glossy as beetle shells, in a straight, tidy line.",
                "The neighbors are bringing honey bread and congratulations. Flowers on a fence mean the same thing as a flower on the Register wall: someone in that house could become something extraordinary.",
                "Toma is standing at the edge of the crowd, and he is not eating his honey bread."
            ]), image: "/scenes/story/story-ashen-leaf-village-15-1.webp" },
            { ...storyPage("Eleven Flowers", "The fence line, crowd thinning", "Toma Reed", [
                "That's Imera's house. Her daughter Sena is nine, and she builds things, water wheels out of barrel scraps and a loom that walks across the table by itself.",
                "We had flowers on our fence too, when I was little. Everyone brought us bread.",
                "By the next spring my brother had gone quiet.",
                "I don't know why I'm telling you that. I've never said it out loud. Look, the Kage is here."
            ]), image: "/scenes/story/story-ashen-leaf-village-15-1.webp" },
            { ...storyPage("The Kage at the Fence", "Imera's gate, winter bundles stacked", "Kage Hoshina Enju", [
                "Good morning, Imera. I've brought your winter share early, with some extra, because half the village is going to eat out of your kitchen this week.",
                "And you must be Sena. I'm told you built a loom that walks. May I see it?",
                "Thank you. It limps a little on the left side, doesn't it? I rather like that. And nobody helped you?",
                "The survey comes tomorrow to count the flowers. Try to sleep tonight, both of you."
            ]), image: "/scenes/story/story-ashen-leaf-village-15-1.webp" },
            { ...storyPage("What the Village Says", "The gate, Hoshina's guards moving on", "Imera", [
                "Hoshina kept this village alive. No child has frozen here since she became Kage. My mother reminds us every winter.",
                "She remembered Sena's name.",
                "So why am I afraid of those flowers?",
                "And nobody gets eleven. I asked Jorun the carpenter how many his family had, and he says they never had any. They did. My mother took them bread."
            ]), image: "/scenes/story/story-ashen-leaf-village-15-1.webp", choices: [
                { text: "Go find Mori.", nextPage: 4 }
            ] },
            { ...storyPage("Mori Counts", "The register annex, bloom charts on the table", "Elder Mori", [
                "Good, you are both here. I need you on ash-house row tonight, because the survey arrives at first light.",
                "Most houses get one flower, sometimes two. I have been back through forty years of charts this evening, and I have never recorded eleven.",
                "Nobody is to touch them, and that includes the family.",
                "If something happens, come to me before you speak to the survey."
            ]), image: "/scenes/story/story-ashen-leaf-village-15-1.webp", choices: [
                { text: "Take the night watch.", nextPage: 5 }
            ] },
            { ...storyPage("The Night Watch", "The fence line, moonless", "Narrator", [
                "Past midnight, the row is quiet. Crickets sing, and the air smells of cold ash. The eleven flowers give off a faint shine, though there is no moon tonight.",
                "The door of the blessed house opens, softly. Imera slips out into her own garden.",
                "She is carrying garden shears."
            ]), image: "/scenes/story/story-ashen-leaf-village-15-1.webp", choices: [
                { text: "Step out and stop her, gently.", nextPage: 6 },
                { text: "Stay hidden and watch what she does.", nextPage: 7 }
            ] },
            { ...storyPage("Imera's Shears", "The fence line", "Imera", [
                "Please. You can still pretend you didn't see me.",
                "My aunt had flowers too. She could sing in three languages. Then one spring she stopped singing unless somebody asked. After a while she stopped completely.",
                "Nobody in my family thinks that's strange. I do.",
                "I'm going to cut one or two before the survey arrives. Maybe they'll record a smaller blessing and leave Sena alone.",
                "Give me one minute. That's all I'm asking."
            ]), image: "/scenes/story/story-ashen-leaf-village-15-1.webp", choices: [
                { text: "Decide what to do before dawn.", nextPage: 8 }
            ] },
            { ...storyPage("The Longest Cut", "Behind the rain barrel", "Narrator", [
                "She kneels at the fence, but at first she does not cut. She counts the flowers twice under her breath.",
                "Then she chooses the largest bloom, the one nearest Sena's window, and holds the shears against its stem for a long time without closing them.",
                "Beside you, Toma whispers: 'That's how my mother stands at my brother's workbench.'"
            ]), image: "/scenes/story/story-ashen-leaf-village-15-1.webp", choices: [
                { text: "Keep watching until dawn.", nextPage: 8 }
            ] },
            { ...storyPage("First Light", "The row at dawn, survey banners approaching", "Toma Reed", [
                "The survey is early. There's a Rootbound Initiate walking out front. They always send one where there are flowers. Official word is that it guards the blessing.",
                "Imera is still at the fence. The shears are in her apron. The big flower is still on its stem.",
                "If the survey records her standing there with shears, this stops being about flowers.",
                "They're almost here. If we're going to help Imera, we have to act now."
            ]), image: "/scenes/story/story-ashen-leaf-village-15-1.webp" },
            { ...storyPage("The Survey Arrives", "The gate, the Initiate's staff already glowing", "Narrator", [
                "The Initiate plants its staff at the gate and begins the recording chant. Under the fence, roots stir like fingers under a blanket.",
                "Imera looks at you. The shears are still in her apron.",
                "Eleven flowers shine in a tidy line, and the largest one leans toward a child's window."
            ]), image: "/scenes/story/story-ashen-leaf-village-15-1.webp" },
        ], [
            { text: "Cut the largest flower and hide it before the survey counts it.", conclusion: "One quick snip and the flower is up your sleeve. The survey records ten blooms, and Imera breathes out. Then the Initiate goes back over its count and turns its head toward you.", trait: "suspicious" },
            { text: "Stand between Imera's gate and the survey.", conclusion: "The chant falters. Initiates are not trained for a person who simply will not move. Behind you, Imera whispers thank you, and then she whispers run.", trait: "honorable" },
            { text: "Tear the big flower out, roots and all, in the open.", conclusion: "The bloom comes up with a sound like a struck bell, and every root in the row wakes at once. Toma shouts your name. At least nobody can pretend it was an accident.", trait: "reckless" },
        ]),
        milestone("Ashen Leaf Village", 25, "The Cut Branches", "Archive Spirit of the Root", "biomeForest", [
            { ...storyPage("After Hours", "The archive, one lamp between the stacks", "Toma Reed", [
                "Everything on the Register gets copied down here. Letters too, and drawings, if the survey wanted them kept.",
                "I've got a key because I mend the shelves. Well, I took the job because I wanted the key.",
                "I need somebody else to look at something and tell me I'm not imagining it. I've been staring at it on my own for so long that I can't tell anymore.",
                "Start with Jorun, the carpenter. What was he building?"
            ]), image: "/scenes/story/story-ashen-leaf-village-25-2.webp" },
            { ...storyPage("Jorun's Plans", "The carpenter's slat, held to the lamp", "Narrator", [
                "The record lists an apprenticeship, a marriage, and a workshop by the mill. Three entries contain detailed drawings for a bridge across the flood channel.",
                "The bridge drawings stop mid-line. The next entry, dated the following morning, is a cabinet. After that come chairs, and then twenty years of chairs.",
                "Nothing in the record says why."
            ]), image: "/scenes/story/story-ashen-leaf-village-25-2.webp", choices: [
                { text: "Pull Aren Reed's record slat from the rack yourself.", nextPage: 4 },
                { text: "Ask Toma what happened to the bridge.", nextPage: 2 },
                { text: "Ask Mori. He owes you for the border.", nextPage: 3, requireTrait: "rd22-sealed-for-mori" }
            ] },
            { ...storyPage("The Bridge", "Between the racks", "Toma Reed", [
                "He's still alive, you know. He drinks at the mill house most nights. Ask him about the flood channel and he'll laugh and tell you bridges were never his thing.",
                "But look at these. He drew every bolt of that bridge, and then he puts the pen down halfway along a beam, and the next morning he's making a cabinet.",
                "He isn't hiding it. He honestly doesn't remember wanting anything else.",
                "Somebody's scratched a word inside these racks. 'Pruned.' I don't think they meant the orchards."
            ]), image: "/scenes/story/story-ashen-leaf-village-25-2.webp", choices: [
                { text: "Ask who else was cut.", nextPage: 4 }
            ] },
            { ...storyPage("A Quiet Debt", "Mori's desk, lamp turned low", "Elder Mori", [
                "You kept the border business quiet, and I have not forgotten it. What do you want to know?",
                "Jorun. Yes. I surveyed his household myself, the same spring he stopped drawing that bridge.",
                "The official entry says he changed his mind. He did not.",
                "Read Aren Reed's record tonight. I would rather you didn't tell Toma who sent you."
            ]), image: "/scenes/story/story-ashen-leaf-village-25-2.webp", choices: [
                { text: "Pull Aren's slat.", nextPage: 4 }
            ] },
            { ...storyPage("Aren Reed", "The Reed family rack", "Toma Reed", [
                "Here. Aren Reed, my brother. You won't find a gap in it anywhere. It says he was quiet and dutiful. It even gets his smile right. My mother remembers him that way too.",
                "He wasn't quiet. He argued with everybody. He argued with soup. And he was building something, and it isn't in here.",
                "The old clerks have a word for it. Pruning. They don't kill you. They find the thing you were going to do with your life and they cut it out, and the next morning you never wanted it, and hardly anyone remembers that you did.",
                "I've got proof at home. I'm not ready to show you yet."
            ]), image: "/scenes/story/story-ashen-leaf-village-25-2.webp" },
            { ...storyPage("The Archive Wakes", "The stacks, lamp guttering", "Narrator", [
                "The racks begin to creak. It sounds like something heavy turning over in its sleep.",
                "Down the aisle, the slats you pulled tonight begin sliding back into their places by themselves, slowly and neatly.",
                "The Archive Spirit guards the records. Roots close around the racks you opened, then reach across the aisle toward you."
            ]), image: "/scenes/story/story-ashen-leaf-village-25-2.webp" },
            { ...storyPage("The Keeper of Copies", "The archive aisle, roots sliding from the walls", "Toma Reed", [
                "Okay. That's the archive's keeper. It's old, it's strong, and we are very much not supposed to be in here at night.",
                "It won't follow us past the door. Probably. I mend its shelves and it tolerates me, but you pulled records, and it takes that personally.",
                "One rule, whatever happens: the slats stay in this room. If we carry one out, the survey knows by noon and this whole night becomes evidence against us.",
                "It's reaching for you. Decide."
            ]), image: "/scenes/story/story-ashen-leaf-village-25-2.webp" },
        ], [
            { text: "Copy Aren's page by lamplight while it comes.", conclusion: "You spread paper beside the slat and start copying. Your letters are ugly, but you keep going until the Spirit's roots close over the aisle. Toma raises the lamp. You still have four lines left to copy, and the Spirit is already reaching for the page.", trait: "suspicious" },
            { text: "Hold the keeper off Toma. He copies faster.", conclusion: "You step into the aisle while Toma drops to the page. The Spirit hits like a falling shelf. Behind you, he scribbles, swears, and keeps scribbling, but the copy is only half finished when the roots reach for him again.", trait: "reckless" },
            { text: "Set the slat down and face the Spirit with open hands.", conclusion: "You set Aren's slat down and show the Spirit your empty hands. It stops one root-length away and reads you twice, then closes its roots across the only path to the door. Toma reaches for the lamp as the aisle tightens.", trait: "honorable" },
        ]),
        milestone("Ashen Leaf Village", 35, "The Rootfire Chamber", "First Flame Sentinel", "biomeForest", [
            { ...storyPage("The Kiln Stair", "Beneath the ancestral kiln, heat rising", "Elder Mori", [
                "Stay on the stairs. The floor down here is older than the village, and I do not trust it.",
                "I decided you needed to see this. If anyone objects, they can come to me.",
                "The Rootfire is below us. The founders lit it four hundred years ago. It has kept the village warm ever since.",
                "Put your gloves on. I need to show you two different rooms."
            ]), image: "/scenes/story/story-ashen-leaf-village-35-3.webp" },
            { ...storyPage("The Founders' Alcove", "A carved alcove, offerings behind wax", "Narrator", [
                "In the small alcove, wooden tokens rest in carefully swept niches. Each was carved by hand: a little ship, a house, a wedding ring, a book.",
                "Each token bears a large, carefully carved signature.",
                "The same phrase appears on every one, each in different handwriting: 'My green years, given gladly.'"
            ]), image: "/scenes/story/story-ashen-leaf-village-35-3.webp", choices: [
                { text: "Read a founder's token aloud.", nextPage: 2 },
                { text: "Ask Mori what the tokens actually are.", nextPage: 3 },
                { text: "Whisper to Toma: is this the room from Aren's letter?", nextPage: 4, requireTrait: "toma-hope" }
            ] },
            { ...storyPage("Given Gladly", "The alcove", "Elder Mori", [
                "'I, Osu of the mill line, give the roads I will not walk and the sons I will not meet. Gladly. Keep the children warm.'",
                "You read it well. Most people's voices fail on the word gladly.",
                "Osu was real. That token bought the east wall, more or less. He lived to ninety, never married, and by every record we have, he never once regretted his gift. That is what this room used to be.",
                "The slats on those racks tell a different story. Come and look."
            ]), image: "/scenes/story/story-ashen-leaf-village-35-3.webp", choices: [
                { text: "Walk to the racks.", nextPage: 5 }
            ] },
            { ...storyPage("The Gift", "The alcove", "Elder Mori", [
                "Each token is a future somebody gave up, a journey or a marriage or a trade they never learned. The Rootfire burned it and gave us heat, and medicine, and something to bind the walls with.",
                "These people volunteered. They were grown, and they were told what it would cost them.",
                "I was proud of this room when I was young. I used to bring visitors down.",
                "Now look at the racks on the left."
            ]), image: "/scenes/story/story-ashen-leaf-village-35-3.webp", choices: [
                { text: "Walk to the racks.", nextPage: 5 }
            ] },
            { ...storyPage("Aren's Map", "The alcove, out of Mori's hearing", "Toma Reed", [
                "This is it. This is the room from Aren's letter. He wrote that the fire was fed twice, and I thought he meant the kiln had two doors.",
                "He drew a map on the back, with the stairs and the alcove and the racks. Under the racks he wrote 'stamped.'",
                "There's a quartered circle beside it. I always took that for part of the water-screw, some sort of valve.",
                "It isn't. It's the mark Harrow's buyer uses."
            ]), image: "/scenes/story/story-ashen-leaf-village-35-3.webp", choices: [
                { text: "Walk to the racks.", nextPage: 5 }
            ] },
            { ...storyPage("The Second Feeding", "Iron racks, fresh graft-slats in rows", "Narrator", [
                "Twenty steps from the bottom, the hand carving stops and iron racks begin. They run from floor to ceiling, loaded with pale wooden slats.",
                "These slats have no signatures. Each slat carries a stamp instead: a household mark, a season, and one small tidy character that means 'approved.'",
                "Each one is a future, like the tokens. The nearest still smells of fresh sap. It was cut out of somebody this week, nobody asked them first, and the fire is drawing heat from it while you stand here.",
                "Ash from the signed tokens rises up the flue toward the village. Ash from the stamped slats falls the other way, through a grate under the racks and into a black seam in the rock.",
                "You can feel air being pulled down through the grate. 'I have never asked where that goes,' Mori says."
            ]), image: "/scenes/story/story-ashen-leaf-village-35-3.webp" },
            { ...storyPage("The First Flame Sentinel", "The threshold, an armored shape kindling", "Elder Mori", [
                "Don't move. Don't draw your weapon.",
                "The founders built that Sentinel to keep thieves away from their gifts. It asks whether you gave or took.",
                "Survey crews carry permits, and the Sentinel accepts them. I've watched them bring stolen futures past it and said nothing.",
                "I didn't bring a permit tonight."
            ]), image: "/scenes/story/story-ashen-leaf-village-35-3.webp", choices: [
                { text: "Face the Sentinel.", nextPage: 7 }
            ] },
            { ...storyPage("Did You Give, Or Did You Take", "The threshold, the Rootfire at your back", "Narrator", [
                "Fire glows behind the Sentinel's open visor. It studies Mori, then lowers its head toward you.",
                "It can't seem to place you. The founders taught it two kinds of people, those who gave and those who took, and you don't match either one.",
                "Its blade arm wakes with a sound like a kiln door opening."
            ]), image: "/scenes/story/story-ashen-leaf-village-35-3.webp" },
        ], [
            { text: "Douse the nearest rack line and see what happens.", conclusion: "Steam rushes up the flue. The chamber cools, and the heat gauge on the wall drops sharply. The Sentinel advances between you and the remaining racks.", trait: "reckless" },
            { text: "Count the stamps, every household and every season.", conclusion: "You reach seventeen households before the Sentinel closes the distance. Seventeen, in this season alone. Mori hears you counting out loud and doesn't tell you to stop.", trait: "suspicious" },
            { text: "Demand that Mori tell you who signs the approvals.", conclusion: "'Hoshina,' Mori says, still looking at the fire. 'She's signed them for thirty years.' The Sentinel raises its blade, forcing you to turn from him.", trait: "honorable" },
        ]),
        milestone("Ashen Leaf Village", 50, "The Branch That Rises", "Jonin Trial: Rootbound Master", "biomeForest", [
            { ...storyPage("The Measuring", "The graft hall, ribbons and calipers", "Registry Duty Clerk", [
                "Arm out, please. Now the other one. Chin level, eyes on the wall mark.",
                "Height, reach, span of hand. The tailors want your measurements for the Jonin grays, and the Register wants them for the record. Between you and me, the Register asks for more measurements than any tailor I've ever met.",
                "You're the one with the black flower. Everyone here has heard about you. You'll have to earn the rank like anyone else, though.",
                "That's everything. The rite starts at the bell, and the Kage is attending. Go find your place before the hall fills up."
            ]), image: "/scenes/story/story-ashen-leaf-village-50-4.webp" },
            { ...storyPage("Before the Bell", "The hall steps, Toma pacing", "Toma Reed", [
                "You're really doing this. I'm fine. I've been sick twice, but I'm fine, I just thought I'd come and stand here.",
                "The old records call this rite 'the grafting.' Nobody says that anymore, and I can see why.",
                "Listen for the third line of the oath, 'I will grow where the tree permits.' That's the one they watch your face for.",
                "Just say whatever keeps you safe. Aren never could."
            ]), image: "/scenes/story/story-ashen-leaf-village-50-4.webp", choices: [
                { text: "Answer the bell.", nextPage: 2 }
            ] },
            { ...storyPage("The Grafting", "The rite circle, Hoshina presiding", "Kage Hoshina Enju", [
                "Come forward, please.",
                "The village is proud of you, and so am I. This hall has not seen a stronger shinobi in a generation.",
                "The oath is short. You promise service to the village, and silence when it is required, and then there is the final line.",
                "Say it after me."
            ]), image: "/scenes/story/story-ashen-leaf-village-50-4.webp", choices: [
                { text: "Swear it plainly, every word.", nextPage: 3 },
                { text: "Ask what happens to people whose ambitions conflict with village orders.", nextPage: 4 },
                { text: "Change the third line: swear to the village, not the tree.", nextPage: 5 }
            ] },
            { ...storyPage("Word for Word", "The rite circle", "Kage Hoshina Enju", [
                "'I will grow where the tree permits.' You didn't hesitate at all. Most people do, just there.",
                "I can't tell whether you meant it. I expect I'll find out.",
                "Rise, Jonin of Ashen Leaf.",
                "The village will be watching you closely from now on."
            ]), image: "/scenes/story/story-ashen-leaf-village-50-4.webp", choices: [
                { text: "Rise as Jonin.", nextPage: 6 }
            ] },
            { ...storyPage("The Question", "The rite circle, the hall holding its breath", "Kage Hoshina Enju", [
                "No one has asked me that during the rite in thirty years.",
                "If someone becomes dangerous to the village, I decide what happens to them. Sometimes I remove them. You knew that already, or you wouldn't have asked.",
                "Now take the oath, please. I would hate to have to make that decision about you."
            ]), image: "/scenes/story/story-ashen-leaf-village-50-4.webp", choices: [
                { text: "Take the oath and rise.", nextPage: 6 }
            ] },
            { ...storyPage("The Substitution", "The rite circle", "Kage Hoshina Enju", [
                "'I will grow where the village needs me.' The village. Not the tree.",
                "That is not the oath.",
                "No. Leave it. Clerk, record exactly what was said.",
                "Rise, Jonin. I want you where I can see you."
            ]), image: "/scenes/story/story-ashen-leaf-village-50-4.webp", choices: [
                { text: "Rise as Jonin.", nextPage: 6 }
            ] },
            { ...storyPage("The Trial of the Rootbound Master", "The rite circle, floor roots parting", "Narrator", [
                "The floor opens on old steps worked from roots. In Ashen Leaf, rank must be earned in the dark, in a fight against the Rootbound Master, the grafted champion of the last generation.",
                "Hoshina watches from the rim with her hands folded.",
                "Toma catches your eye from the crowd and holds both thumbs up. He looks pale."
            ]), image: "/scenes/story/story-ashen-leaf-village-50-4.webp" },
        ], [
            { text: "Fight carefully. Give the watchers nothing to write down.", conclusion: "You give the first exchange no flourish and no wasted motion. Hoshina tilts her head. 'A disciplined shinobi,' she tells the hall. 'Useful.' The old Master hears her and sets his feet.", trait: "suspicious" },
            { text: "Fight openly. Let them see what you can do.", conclusion: "Your opening is loud, untidy, and entirely yours. The old Master catches the blow, then laughs like the sound surprised him. Above the trial floor, the black flower on the Register glows brighter. He waves you in again before Hoshina can call the exchange.", trait: "honorable" },
            { text: "Attack aggressively. Try to break the Master's stance.", conclusion: "Your opening attacks force the Master out of his stance. The hall gasps. Up close, the old Master looks almost relieved. Then he plants his feet again, because nobody has ever told him he could stop.", trait: "reckless" },
        ]),
        milestone("Ashen Leaf Village", 65, "The Mission of Quiet Ash", "Rootbound Retrieval Squad", "biomeForest", [
            { ...storyPage("Escort Orders", "The register annex, crates on a wagon", "Registry Duty Clerk", [
                "Jonin. Good, you're punctual. Escort assignment: six crates of seasoned offerings, from this annex to the kiln, before the frost arrives. Signed by the Kage's own office.",
                "The crates are sealed and blessed. That means nobody opens them. The last escort who opened one has spent a season pulling weeds on the terraces, and he was lucky.",
                "You come recommended, if that matters to you. Mori cleared you for sealed work personally.",
                "Take the Reed boy with you. He's due for a route, and frankly, I'd rather he was next to somebody level-headed this week."
            ]), image: "/scenes/story/story-ashen-leaf-village-65-5.webp", choices: [
                { text: "Sign for the crates and move out.", nextPage: 3 },
                { text: "Ask why offerings need a Jonin escort.", nextPage: 1 },
                { text: "You've read Mori's charts. Ask which households packed these.", nextPage: 2, requireTrait: "al58-took-the-knowledge" }
            ] },
            { ...storyPage("A Fair Question", "The annex", "Registry Duty Clerk", [
                "Because last month, a crate went missing between here and the kiln. The month before that, two.",
                "The official wording is that somebody is stealing blessings. I keep my job by using official wordings.",
                "You want my private wording? Somebody in this village is a thief with excellent taste in what to steal, and half the annex packs the crates slowly on purpose, and you did not hear either of those things from me.",
                "Sign. The frost doesn't care which wording is true."
            ]), image: "/scenes/story/story-ashen-leaf-village-65-5.webp", choices: [
                { text: "Sign and move out.", nextPage: 3 }
            ] },
            { ...storyPage("The Charts", "The annex, voice low", "Registry Duty Clerk", [
                "So you have read Mori's charts. I wondered why he cleared you so fast.",
                "Fine. Lean in. Crate two came from the mill line. Crate three is mostly the weaver who petitioned for a school last spring, plus some old stock off the Kage's own shelves. Crates five and six came out of the detention rows, and I made sure I was needed elsewhere when they were packed.",
                "I only file the orders. I don't choose who gets taken. I used to find that more of a comfort.",
                "Sign, Jonin. And if you walk slowly past the mill, I won't be the one who noticed."
            ]), image: "/scenes/story/story-ashen-leaf-village-65-5.webp", choices: [
                { text: "Sign and move out.", nextPage: 3 }
            ] },
            { ...storyPage("The Kiln Road", "The forest road, wagon wheels loud", "Toma Reed", [
                "Aren would've had these open before the second mile marker.",
                "That third crate rattles every time we hit a rut. Hear it? Ash doesn't rattle, and cedar slats don't sound like that.",
                "I'm not asking the Jonin, I'm asking my friend. Let me look inside. There's a pry bar under the seat. I may have put it there."
            ]), image: "/scenes/story/story-ashen-leaf-village-65-5.webp", choices: [
                { text: "Pull the wagon off the road. Open the crate.", nextPage: 5 },
                { text: "Keep rolling. The seals stay on.", nextPage: 4 }
            ] },
            { ...storyPage("Sealed", "The wagon, still rolling", "Toma Reed", [
                "Right. Sealed. No, you're right, forget I said anything.",
                "There. That was a little wooden wheel. I built toys with Aren for ten years, I know what a wheel sounds like.",
                "Stop the wagon. You can report me afterward, I'll even spell my name for you. I'm not delivering a child's toy to that fire. Please."
            ]), image: "/scenes/story/story-ashen-leaf-village-65-5.webp", choices: [
                { text: "Pull off the road.", nextPage: 5 }
            ] },
            { ...storyPage("The Third Crate", "Off the road, crate open", "Narrator", [
                "There is no ash inside, and no slats.",
                "You find a model water-screw, small enough to hold, with one cracked vane. There are letters tied with weaver's thread, and seed jars labeled in a child's handwriting. Under them is a little wooden loom, half folded. It takes one step in the straw and stops.",
                "All of it is packed in straw, stamped 'approved,' and addressed to the fire.",
                "Toma knows the water-screw at once. 'That's Aren's,' he says. 'I thought they'd burned it.' He doesn't touch it. He picks up the loom instead and holds it in both hands."
            ]), image: "/scenes/story/story-ashen-leaf-village-65-5.webp", choices: [
                { text: "Wrap the water-screw and hide it on your person.", nextPage: 6, trait: "al65-saved-the-screw" },
                { text: "Give the loom to Toma. He'll know whose it is.", nextPage: 6, trait: "al65-gave-toma-the-loom" },
                { text: "Repack everything exactly as you found it.", nextPage: 6, trait: "al65-resealed-the-crate" }
            ] },
            { ...storyPage("The Manifest Under the Ash", "Off the road, a folded paper under the second crate's false bottom", "Toma Reed", [
                "I checked the second crate too. It's got a false bottom, and this was under it. It's a shipping manifest.",
                "It's for graft-slats, people's futures, and they're going to something called 'Fifth Anchor escrow.' It's got the buyer's mark on it, a circle cut in four.",
                "Then it says, 'Deliver surplus below Rootfire intake.' Below it. So there's something under the fire, and whatever the village doesn't burn gets sent down there."
            ]), image: "/scenes/story/story-ashen-leaf-village-65-5.webp", choices: [
                { text: "Pocket the manifest.", nextPage: 7, trait: "al65-found-gate-manifest" }
            ] },
            { ...storyPage("The Retrieval Squad", "The road behind, lanterns through the trees", "Toma Reed", [
                "There are lanterns on the road behind us. That's the Rootbound Retrieval Squad. They come out whenever a shipment runs late.",
                "We've got six crates, one wagon, and no good reason to be parked here.",
                "Whatever we do, think about that manifest. It says the lower delivery was approved, and that's Hoshina's own signature on it.",
                "So what do we do?"
            ]), image: "/scenes/story/story-ashen-leaf-village-65-5.webp" },
            { ...storyPage("Lantern Light", "The kiln road, squad closing", "Narrator", [
                "Three operatives are closing from different sides: the retrieval leader, a blade fighter and a seal caster. Whatever you do with the crates, you'll be fighting all three.",
                "Toma reaches for the pry bar. The squad is almost at the wagon."
            ]), image: "/scenes/story/story-ashen-leaf-village-65-5.webp" },
        ], [
            { text: "Scatter the crates into the dark. Burn the wagon and manifest.", conclusion: "You cut the traces and kick the first crate from the wagon. Its root-work splits against a stone, scattering bright scraps into the trees. The squad reaches the bend before you can free the other five. Toma strikes a spark over the manifest while the retrieval line closes.", trait: "merciful" },
            { text: "Hide two crates. Let the squad recover the rest, and keep the manifest.", conclusion: "You and Toma drag two crates under the road roots and fold the manifest inside his coat. The retrieval squad finds four crates still lashed to the wagon and counts six spaces. Their leader looks from the empty bindings to the ash on your sleeves and orders a search before either crate can be moved.", trait: "suspicious" },
            { text: "Send Toma into the dark with the crates. Face the squad alone.", conclusion: "Toma takes the wagon into the trees while you remain in the road. The retrieval squad spreads across it, listening to the wheels fade behind you. Their leader asks where he went. You give no answer, and the first rank draws before Toma is safely out of hearing.", trait: "loyal" },
        ]),
        milestone("Ashen Leaf Village", 75, "The Ancestors Speak", "Ancestor-Bound Flame Beast", "biomeForest", [
            { ...storyPage("Ash on the Wind", "The kiln yard at dusk, ash falling upward", "Elder Mori", [
                "The Rootfire changed at noon. An hour later every founder's token had turned itself face down. I went along the shelves twice, to be certain.",
                "The survey has asked for an exorcist, and Hoshina wants the yard closed. I asked for you.",
                "Something is coming up through the fire, and it sounds like the founders.",
                "Toma has already gone down. He thinks they might know Aren."
            ]), image: "/scenes/story/story-ashen-leaf-village-75-6.webp", choices: [
                { text: "Go down to the fire.", nextPage: 1 }
            ] },
            { ...storyPage("The First Flame", "The Rootfire chamber, flames standing upright", "First Flame Avatar", [
                "Stand where we can warm you. We are the founders. Ours are the names on the first tokens.",
                "We gave up years we would have liked to live, and they became walls and medicine and harvests. We knew what it would cost.",
                "The stamped ones were never asked. What is not given does not burn away. It stays in here with us, centuries of other people's plans, and we cannot hold it much longer.",
                "And we never agreed to feed the pipe beneath this floor. Stop calling the stamped slats our gift."
            ]), image: "/scenes/story/story-ashen-leaf-village-75-6.webp", choices: [
                { text: "Ask what the fire wants from you.", nextPage: 2, trait: "al75-founders-reject-drain" },
                { text: "Show them the tool outlines you copied from the Reed wall.", nextPage: 3, requireTrait: "al42-filed-a-report", trait: "al75-founders-reject-drain" }
            ] },
            { ...storyPage("The Ask", "The chamber, tokens rising in the heat", "First Flame Avatar", [
                "We do not want revenge. We are dead, and the dead make poor judges.",
                "We want a witness. Someone living has to stand in front of the village and say it plainly, that the founders gave their own futures, and the keepers took other people's.",
                "It should be you. The Register cannot read you, so nobody can quietly go back and correct what you remember.",
                "There is one more thing. Our grief took a body down here. It was dangerous, so we chained it.",
                "Hoshina uses it to drive the fire hotter. Free it or end it, but do not leave it working for her."
            ]), image: "/scenes/story/story-ashen-leaf-village-75-6.webp", choices: [
                { text: "Follow the chain.", nextPage: 4 }
            ] },
            { ...storyPage("The Ghost Lines", "The chamber, your copied page held up", "First Flame Avatar", [
                "Hold it higher, child. Yes. A wall of tools that nobody remembers owning, copied in a living hand.",
                "That is the shape of what Aren lost. It is in here with us, every machine he meant to build.",
                "He has a message for Toma. He says he is still arguing.",
                "Now go to the chain. The creature at the end of it is our grief, and it is dangerous. Hoshina had no right to harness it to her furnace."
            ]), image: "/scenes/story/story-ashen-leaf-village-75-6.webp", choices: [
                { text: "Follow the chain.", nextPage: 4 }
            ] },
            { ...storyPage("The Bellows", "The chamber's far vault, a chain thick as a tree", "Toma Reed", [
                "There you are. Don't step on the melted part. I asked the founders about Aren. They're holding every machine he ever meant to build. I can't think about it yet.",
                "The Avatar says that thing is the founders' grief. They chained it up so it wouldn't hurt anybody, and Hoshina's been using it like a bellows.",
                "It hasn't come at me. It just keeps looking at the door.",
                "We're supposed to free it or kill it. I think it heard me say that."
            ]), image: "/scenes/story/story-ashen-leaf-village-75-6.webp" },
            { ...storyPage("Grief, Off the Chain", "The vault, the Flame Beast rising", "Narrator", [
                "The Flame Beast rises, pulling its chain taut. Voices and faces flicker in its fire: people the Rootfire could not save.",
                "The Avatar calls down the flue: 'Whatever you decide, remember that it is our grief. It was never Hoshina's to use.'",
                "The Beast sees you between it and the exit, lowers its head, and prepares to attack."
            ]), image: "/scenes/story/story-ashen-leaf-village-75-6.webp" },
        ], [
            { text: "Say the founders' words to it: 'given gladly.' Mean them.", conclusion: "At the founders' words, the Beast pauses. Faces become clear within the flames, then vanish as it strains against the chain and lunges at you.", trait: "honorable" },
            { text: "Shatter the chain and deal with whatever comes next.", conclusion: "The chain snaps. The Beast charges for the exit, straight toward you. Behind it, the bellows fall still and the Rootfire drops.", trait: "reckless" },
            { text: "Ask the Avatar what it hasn't told you. Then fight.", conclusion: "'Our gifts kept the village warm two winters in a generation,' the Avatar says. 'The keepers wanted every winter. They took the rest, and told people we had agreed.' The Beast isn't listening anymore. It charges.", trait: "suspicious" },
        ]),
        milestone("Ashen Leaf Village", 85, "The Kage Burns the Future", "Rootbound Elder Champion", "biomeForest", [
            { ...storyPage("The Detainment Lists", "The village square, notices in fresh ink", "Toma Reed", [
                "They posted this at dawn. 'Seasonal custodianship of promising branches.' That means they're locking people up.",
                "There are fourteen names. They've got the weaver who wanted a school, and Jorun's apprentice, and two from the mill who haven't done anything except plan a wedding their families hate.",
                "And Sena. They took her at breakfast. One of those guards used to bring her scrap iron.",
                "Mori told me why. The more a person might have done, the hotter it burns. They're stocking the kiln for winter."
            ]), image: "/scenes/story/story-ashen-leaf-village-85-7.webp", choices: [
                { text: "Go to Imera first.", nextPage: 2, trait: "al85-swore-to-imera" },
                { text: "Go straight to the Kage's orchard office.", nextPage: 3 },
                { text: "Ask Toma why he's stopped calling you 'friend.'", nextPage: 1, requireTrait: "toma-doubt" }
            ] },
            { ...storyPage("Jonin", "The square's edge", "Toma Reed", [
                "You noticed. I wondered if you would.",
                "You told me to burn Aren's letter. Maybe you thought you were protecting me. I didn't burn it, by the way.",
                "I'll follow your orders today because fourteen people need help.",
                "Afterward you're coming to my mother's table, and you're going to tell me why you said it, and then I'll decide whether we're still friends."
            ]), image: "/scenes/story/story-ashen-leaf-village-85-7.webp", choices: [
                { text: "Go to Imera's house.", nextPage: 2 }
            ] },
            { ...storyPage("Imera's Kitchen", "The house behind the eleven-flower fence", "Imera", [
                "Don't tell me you're sorry. I can't do anything with sorry right now.",
                "You stood at our fence when the survey came. I haven't forgotten what that cost you. So I'll tell you what I can't tell the survey office.",
                "They let me see her at noon bell. She's warm and she's been fed. They're giving her puzzles and writing down how she solves them, and she thinks she's been chosen for something good.",
                "Her first loom is under the bed. Bring her home before they make her forget why she built it."
            ]), image: "/scenes/story/story-ashen-leaf-village-85-7.webp", choices: [
                { text: "Go to the orchard office.", nextPage: 3 }
            ] },
            { ...storyPage("The Orchard Office", "The Kage's office, rain on new grafts", "Kage Hoshina Enju", [
                "You've seen the list. Sit down, please. Mind the seedlings.",
                "The split-oak winter killed forty one people. The granary winter killed twenty six, and most of those were children.",
                "No child has frozen here in thirty years. I chose fourteen people so that I can say the same in spring.",
                "You're angry, and I would think less of you if you weren't. It won't keep anyone warm."
            ]), image: "/scenes/story/story-ashen-leaf-village-85-7.webp", choices: [
                { text: "\"Fourteen people are not firewood.\"", nextPage: 4 },
                { text: "Show her your own scarred line. Make it personal.", nextPage: 5, requireTrait: "al70-claimed-the-name" },
                { text: "Ask her exactly what the fire does with the unwilling.", nextPage: 6 }
            ] },
            { ...storyPage("Not Firewood", "The orchard office", "Kage Hoshina Enju", [
                "Please don't use that word in my office. I know every one of their names.",
                "Sena is nine. She builds little machines that walk, and I have three of them upstairs.",
                "Call me a monster if it helps. There are four hundred people in this village, and I have to get them through to spring.",
                "The burning is at frost-fall, the first hard frost. Bring me a real alternative before then and all fourteen go home. Otherwise, stay out of my way."
            ]), image: "/scenes/story/story-ashen-leaf-village-85-7.webp", choices: [
                { text: "Leave her office.", nextPage: 7 }
            ] },
            { ...storyPage("The Scarred Line", "The orchard office", "Kage Hoshina Enju", [
                "I've read your page many times. I keep it upstairs, with the other things I couldn't bring myself to burn.",
                "Somebody cut you before you came here. They left no stamp and no date, and they didn't record what they took.",
                "I would never have done it that way. Every cut I make has my mark on it.",
                "We burn at frost-fall. You have three weeks. Bring me another way to heat the village."
            ]), image: "/scenes/story/story-ashen-leaf-village-85-7.webp", choices: [
                { text: "Leave her office.", nextPage: 7 }
            ] },
            { ...storyPage("The Unwilling", "The orchard office", "Kage Hoshina Enju", [
                "I think you know already. An unwilling future burns longer. A child's burns longest of all.",
                "The founders' gifts carried us through two winters in a generation, and we have rather more winters than that.",
                "We don't even keep all the heat. Some of it is drawn off below us, through a channel marked with a quartered circle. We call it the lower draw. The name on the old agreement is Hollow Gate.",
                "I inherited that agreement and I renew it every winter, so you may hold me to account for it. First, show me how we keep people warm without the cuts."
            ]), image: "/scenes/story/story-ashen-leaf-village-85-7.webp", choices: [
                { text: "Leave her office.", nextPage: 7, trait: "al85-hoshina-named-gate" }
            ] },
            { ...storyPage("The Detention Rows", "Outside the rows, the Elder Champion at the gate", "Narrator", [
                "The Rootbound Elder Champion stands at the detention gate. It has guarded the elders' orders for so long that bark has grown over its armor.",
                "Through the fence, a small girl waves at you cheerfully and holds up a finished puzzle for you to admire.",
                "Frost-fall, the first hard frost, is three weeks out, but they are already warming the kiln flue. Toma keeps one hand under his coat around the pry bar from the wagon, waiting for your word."
            ]), image: "/scenes/story/story-ashen-leaf-village-85-7.webp" },
        ], [
            { text: "Break the rows open tonight. All fourteen, into the dark.", conclusion: "Toma puts the pry bar in your hand. The first hinge screams loud enough to wake the depot, and the Elder Champion turns from the gate before any child can cross it. Behind you, fourteen people stop whispering.", trait: "merciful" },
            { text: "Challenge the Champion at the gate, in daylight, before everyone.", conclusion: "The square fills fast. Three hundred people watch the old Champion leave the detention gate and plant itself in the road before you. It lowers its staff and takes the first step.", trait: "reckless" },
            { text: "Let the transfer start, and follow the wagon to see where it goes.", conclusion: "You let the first wagon roll and fall in behind it. It's heading for the Kage's private orchard road. Up ahead, three little walking machines stand in a lit window. The Elder Champion leaves the gate to look at the extra shadow beside the wheels, then levels its staff at you before the wagon can reach the turn.", trait: "suspicious" },
        ]),
        milestone("Ashen Leaf Village", 100, "The Tree Must Choose", "Kage Hoshina Enju, First Flame Vessel", "biomeForest", [
            { ...storyPage("Frost-Fall", "The Register hall, every line glowing faint", "Narrator", [
                "It is frost-fall, and the Register wall is lit from inside. All forty strides of names glow like banked coals, and the hall is empty.",
                "The families waited at the tower until dusk. Then Hoshina sent them home with firewood and left word that she would see you tonight, alone, below the kiln.",
                "Your black flower has grown all season. Tonight it is fully open, and the whole bloom leans toward the kiln stair.",
                "The stair door is unlocked. Beside it are a warm plate of honey bread and a note in Hoshina's handwriting: 'Eat something first.'"
            ]), image: "/scenes/story/story-ashen-leaf-village-100-8.webp" },
            { ...storyPage("At the Stair", "The kiln stair door", "Toma Reed", [
                "She said you alone. I know. I still don't like it.",
                "If she tells you some story about Aren, don't let her. I've got his letter, and he told it better.",
                "We'll be right here at the top of the stair, and I'm not shutting this door, I don't care how cold it gets.",
                "And afterward you're coming to my mother's. There'll be tea. Go on."
            ]), image: "/scenes/story/story-ashen-leaf-village-100-8.webp", choices: [
                { text: "Go down alone.", nextPage: 2 }
            ] },
            { ...storyPage("The Keeper at the Fire", "The Rootfire chamber, racks emptied, shears on an anvil", "Kage Hoshina Enju", [
                "You're here. Did you eat?",
                "Those are the shears. I took them out this morning to clean them, and six hours later I was still holding them.",
                "I made my first cut at thirty one, and I told myself it would be the only one. Ten years later it was Jorun. His bridge would have turned the flood onto the low fields.",
                "Whoever is still in the rows is asleep. I've told the crews to wait until you and I have finished."
            ]), image: "/scenes/story/story-ashen-leaf-village-100-8.webp" },
            { ...storyPage("The Vessel", "The fire climbing her arms like ivy", "Kage Hoshina Enju", [
                "The fire started answering me in the spring. Now it comes whether I call it or not.",
                "I hear the people I cut. Jorun swears at his bridge whenever it rains. There's a woman from ash-house row who sings in three languages, and she never gets to the end of the song.",
                "They may be real, or I may have made them up. I'm too tired to tell.",
                "You came to ask me something. Please ask it."
            ]), image: "/scenes/story/story-ashen-leaf-village-100-8.webp", choices: [
                { text: "Ask why Hoshina kept taking people after Mori documented the pattern.", nextPage: 17, requireTrait: "al58-took-the-knowledge" },
                { text: "Ask what she knows about whoever cut your future.", nextPage: 18, requireTrait: "al70-claimed-the-name", forbidTrait: "al58-took-the-knowledge" },
                { text: "Ask about the pipe beneath the Rootfire.", nextPage: 4, trait: "al100-lower-draw-confessed" }
            ] },
            { ...storyPage("The Lower Draw", "The Rootfire behind her: an upper flame, cedar-gold, and beneath the grate a darker pull", "Kage Hoshina Enju", [
                "Look under the grate, where it's darker. That's the lower draw. The Rootfire keeps enough to warm the village, and the rest goes down there, to Hollow Gate.",
                "I told myself it was a tax, that every Kage paid one, and that at least our share kept children alive.",
                "Aren Reed's future fed both fires. I approved it. Now show me what you brought."
            ]), image: "/scenes/story/story-ashen-leaf-village-100-8.webp", choices: [
                { text: "Show her how Aren's machine can help feed the village.", nextPage: 5, requireTrait: "al88-better-winter-carried", trait: "al100-proof-presented-carried" },
                { text: "Let Aren's family show her the machine and his letter.", nextPage: 10, requireTrait: "al88-better-winter-deferred", trait: "al100-proof-presented-deferred" },
                { text: "Show her Aren's model.", nextPage: 14, requireTrait: "al88-unfinished-answer", forbidTrait: "al88-better-winter-ready" },
                { text: "Show her the east channel numbers.", nextPage: 13, requireTrait: "al88-water-proven", forbidTrait: "al65-saved-the-screw" },
                { text: "\"I won't bargain with you. I came to stop the cuts.\"", nextPage: 20 }
            ] },
            { ...storyPage("The Better Winter", "The anvil, water dripping from your sleeve", "Kage Hoshina Enju", [
                "Show me, please. Slowly.",
                "That's Aren Reed's water-screw. And Jorun built the housing for the big one, didn't he? I'd know his joints anywhere.",
                "How long has it been running, and how many people does it feed?",
                "One channel won't get us through a winter. Give me the numbers."
            ]), image: "/scenes/story/story-ashen-leaf-village-100-8.webp", choices: [
                { text: "\"Ninety mouths from the terraces alone. And the terrace families watched the water climb.\"", nextPage: 6, requireTrait: "al88-proved-the-winter" },
                { text: "Open Mori's book to the measured pages and read her every line.", nextPage: 7, requireTrait: "al88-held-the-proof" },
                { text: "\"Your own survey measured the field. Check their report.\"", nextPage: 8, requireTrait: "al88-baited-the-survey" },
                { text: "Set Aren's model on the anvil and show her how it works.", nextPage: 9 }
            ] },
            { ...storyPage("What the Village Saw", "The anvil, her hands very still", "Kage Hoshina Enju", [
                "Ninety, from the terraces alone?",
                "And the families stood there and watched it run, so they know where the water came from.",
                "Then I can't very well call it a failed test and have it taken apart. That is what I would have done, you know."
            ]), image: "/scenes/story/story-ashen-leaf-village-100-8.webp", choices: [
                { text: "Wait while she considers the evidence.", nextPage: 16 }
            ] },
            { ...storyPage("The Measured Pages", "Mori's book open on the anvil", "Kage Hoshina Enju", [
                "Give me the book, please.",
                "This flow rate is too high. No, wait, I've read the column wrong.",
                "That's ninety people in the worst week of it, and Mori has signed every page.",
                "The dates are all here too. It hasn't stopped once since the first trial."
            ]), image: "/scenes/story/story-ashen-leaf-village-100-8.webp", choices: [
                { text: "Wait for her to finish reading.", nextPage: 16 }
            ] },
            { ...storyPage("Her Own Eyes", "A survey report unfolded between you", "Kage Hoshina Enju", [
                "I've read this report three times. I had decided the east fields were wet because a test line had burst.",
                "You let my own survey find it before you said a word to me.",
                "Do you know what I would have had to do about the Reeds if that channel had failed? Well. It didn't fail."
            ]), image: "/scenes/story/story-ashen-leaf-village-100-8.webp", choices: [
                { text: "Let her finish with the report.", nextPage: 16 }
            ] },
            { ...storyPage("The Water Answers", "The model turning in a channel of firelight", "Kage Hoshina Enju", [
                "He never did replace that vane.",
                "I built the full design once, at night, in this room, to see. It worked then too.",
                "And now there's one running in the east channel, and nobody was cut for it.",
                "I knew it would work. I've known for twenty years."
            ]), image: "/scenes/story/story-ashen-leaf-village-100-8.webp", choices: [
                { text: "Let her watch the water climb.", nextPage: 16 }
            ] },
            { ...storyPage("This Part Is Ours", "The kiln stair door opening behind you, Toma and Sera coming down into the firelight", "Toma Reed", [
                "That's long enough, %name. We're coming down. We need to do this part.",
                "This is Aren's model. You signed the order that took it off him. You took all of it off him.",
                "I had a speech. It was a good one, I practiced it on Jorun. I can't remember any of it. Mom?"
            ]), image: "/scenes/story/story-ashen-leaf-village-100-8.webp", choices: [
                { text: "Let Sera speak.", nextPage: 11 }
            ] },
            { ...storyPage("Handwriting", "The chamber, Sera laying the letter flat on the anvil", "Sera Reed", [
                "My son wrote this. Look at the threes, he never would close them. And here's where the pen went through the paper, because he was angry, and he was angry so much of the time.",
                "For twenty years I've been telling people I had a quiet boy. I told this one, over tea. I said he never gave me a gray hair.",
                "You did that. You left me somebody easier to remember.",
                "His channel feeds ninety people, and he should have been the one to build it."
            ]), image: "/scenes/story/story-ashen-leaf-village-100-8.webp", choices: [
                { text: "Wait for the Kage to answer.", nextPage: 12 }
            ] },
            { ...storyPage("A Mother's Proof", "The Rootfire dimming, Hoshina very still", "Kage Hoshina Enju", [
                "I do remember Aren. He argued with me for an hour, and he was right about most of it.",
                "I should have come to your house and told you that. I should have told you the machine worked."
            ]), image: "/scenes/story/story-ashen-leaf-village-100-8.webp", choices: [
                { text: "Give her time with the letter.", nextPage: 16 }
            ] },
            { ...storyPage("Water Without a Name", "The channel numbers chalked on a slate", "Kage Hoshina Enju", [
                "The number is real. I can see the east field from my tower.",
                "But there's no name on this slate. You know whose design that is, and so do I, and you came all the way down here without saying it.",
                "If nobody will stand here and answer for that machine, I can't ask four hundred people to trust a winter to it.",
                "You've brought me the water and left out the man who thought of it."
            ]), image: "/scenes/story/story-ashen-leaf-village-100-8.webp", choices: [
                { text: "Let Mori answer for his charts.", nextPage: 15, requireTrait: "al92-mori-present", trait: "al100-mori-testified" },
                { text: "Hear her out.", nextPage: 20 }
            ] },
            { ...storyPage("The Unfinished Answer", "Aren's model in her scarred hands", "Kage Hoshina Enju", [
                "That's Aren Reed's model. I signed the cut. I built one from it afterward, and it worked.",
                "There's a full-size one running in the east channel, and his family still doesn't have this. You've been carrying it about in your kit.",
                "You want to tell me I had no right to decide what belongs to other people? Give it back to them first."
            ]), image: "/scenes/story/story-ashen-leaf-village-100-8.webp", choices: [
                { text: "Let Mori answer for his charts.", nextPage: 15, requireTrait: "al92-mori-present", trait: "al100-mori-testified" },
                { text: "Wait for her answer.", nextPage: 20 }
            ] },
            { ...storyPage("Mori Reads the Pattern", "Mori opening the bloom charts on the anvil beside the shears, Hoshina saying his name once, quietly", "Elder Mori", [
                "No. I have come down all those stairs, so let me do this, please. I have it all in order.",
                "These are forty years of bloom charts, with the survey's logs beside them. I saw the pattern early, and I kept noting that I needed more evidence.",
                "I did not need more evidence, Hoshina. I was afraid of you.",
                "The flowers told you whom to take next, and I stood at every fence and helped you call it a blessing."
            ]), image: "/scenes/story/story-ashen-leaf-village-100-8.webp", choices: [
                { text: "Let Mori finish.", nextPage: 20 }
            ] },
            { ...storyPage("No Answer Left", "The Rootfire low, Hoshina looking at the shears on the anvil", "Kage Hoshina Enju", [
                "Very well. You can feed the terraces without cutting anyone. I've known that longer than you have, and I can't go on pretending I don't.",
                "But a water-screw won't heat a house, and there is frost on the door tonight. I should have let us start on that years ago. I still won't give these up while it's freezing."
            ]), image: "/scenes/story/story-ashen-leaf-village-100-8.webp", choices: [
                { text: "Demand that Hoshina admit what she took from Aren Reed.", nextPage: 19, requireTrait: "al88-better-winter-carried" },
                { text: "Let Mori answer for his charts.", nextPage: 15, requireTrait: "al92-mori-present", trait: "al100-mori-testified" },
                { text: "Then stop the cuts. Give up the shears.", nextPage: 20 }
            ] },
            { ...storyPage("The Families She Knew", "The Rootfire chamber, Hoshina watching the fire", "Kage Hoshina Enju", [
                "Mori taught you to read the blooms. So you knew which families were next, and you still had to walk past their houses and say good morning.",
                "Did you ever hope a flower would die before the survey found it? I did. More than once.",
                "You've carried that for a season. I've carried it for thirty years, and I went on signing."
            ]), image: "/scenes/story/story-ashen-leaf-village-100-8.webp", choices: [
                { text: "Ask what she knows about whoever cut your future.", nextPage: 18, requireTrait: "al70-claimed-the-name" },
                { text: "Ask about the pipe beneath the Rootfire.", nextPage: 4, trait: "al100-lower-draw-confessed" }
            ] },
            { ...storyPage("The Record She Kept", "The Rootfire chamber, Hoshina watching the fire", "Kage Hoshina Enju", [
                "That cut is older than any I ever approved, and I don't know who made it. Your page is upstairs, in my own room.",
                "I couldn't burn it, and I should have given it back to you.",
                "If you live through tonight, find whoever cut you. And don't let them talk to you about numbers. I always did."
            ]), image: "/scenes/story/story-ashen-leaf-village-100-8.webp", choices: [
                { text: "Ask about the pipe beneath the Rootfire.", nextPage: 4, trait: "al100-lower-draw-confessed" }
            ] },
            { ...storyPage("The Cut She Signed", "The Rootfire chamber, Aren's model on the anvil between you", "Kage Hoshina Enju", [
                "I signed Aren Reed's cut. Don't blame Mori for it. The approval was mine, and I had read the complaint.",
                "Afterward I built his screw in this room, and it worked. It would have fed ninety more people from the east terraces. I counted them myself.",
                "But if the terraces could feed themselves, people would have asked what the cuts were for. So I chose the fire. I burned the rest and kept his little model on a shelf. This year I couldn't look at it any longer, and I sent it down to be burned too.",
                "Tell Toma I knew exactly what I was burning."
            ]), image: "/scenes/story/story-ashen-leaf-village-100-8.webp", choices: [
                { text: "Let Mori answer for his charts.", nextPage: 15, requireTrait: "al92-mori-present", trait: "al100-mori-testified" },
                { text: "Then stop the cuts. Give up the shears.", nextPage: 20 }
            ] },
            { ...storyPage("The Shears on the Anvil", "The Rootfire at full roar, Hoshina alight, the shears back in her hand", "Kage Hoshina Enju", [
                "I've heard you.",
                "I've held these for thirty years, and I know what they cost. My hand still won't open.",
                "It's frost-fall, and there are names on my list that I still mean to cut. If you want to stop me, you'll have to take the shears from me."
            ]), image: "/scenes/story/story-ashen-leaf-village-100-8.webp", leftName: "Player", rightName: "Kage Hoshina Enju", rightImage: "/portraits/cinematic/storywide/kage-hoshina-enju-hollow-canon.webp" },
        ], [
            { text: "Break the shears on the anvil. Give every future back.", conclusion: "You wrench the shears out of her hand and snap them on the anvil. Every stolen plan in the fire goes roaring up the flue, back to whoever lost it. The dark pull to Hollow Gate stops. The Rootfire sinks to half its height and the walls creak with cold. 'They'll feel this all winter,' Hoshina says, and attacks with fire in both hands.", trait: "honorable" },
            { text: "Bind the Rootfire to willing gifts alone. Sheathe the shears forever.", conclusion: "You take the shears out of her hand, sheathe them, and say the founders' words over the fire. 'Given gladly.' Every stamp splits, and the flame sinks low. The dark draw to Hollow Gate closes. Every winter now, the village must ask grown people for its warmth, and they can refuse. Hoshina bows to that. The fire inside her doesn't, and it attacks.", trait: "merciful" },
            { text: "Take the shears. The village needs a keeper who was never fooled.", conclusion: "You pull the shears out of her hand, and they fit yours. The approvals ledger lies open with your name already written under hers. The Register has been growing you for this since your black flower opened. Under the grate, the dark draw to Hollow Gate keeps pulling, and the next cut is yours to sign. Hoshina comes at you to take the shears back.", trait: "ambitious" },
        ]),
    ],
    "Frostfang Village": [
        milestone("Frostfang Village", 4, "The Pack Survives", "Snow Warden Pup", "biomeSnow", [
            { ...storyPage("First Bell", "The training yard at first bell, breath-fog in rows, lantern lines overhead", "Captain Yura", [
                "New recruits, take your places on the worn spots. Leave enough room to move your arms.",
                "I'm Captain Yura. You'll freeze in that coat. Find something warmer before you head into the mountains.",
                "At every bell we call the Roll. You answer to your name, and you listen for the person beside you. If they don't answer, you tell me. Don't assume somebody else noticed.",
                "Sova keeps the book. She'll explain the Count.",
                "Move. Your feet are getting cold."
            ]), image: "/scenes/story/story-frostfang-village-4-0.webp" },
            { ...storyPage("The Intake", "The roll stone, Elder Sova with the Count book open", "Elder Sova", [
                "Hold out your wrist. This is where your rescue mark will go. If you're light-headed from the cold, sit beside the brazier first.",
                "The Count is Frostfang's official rescue roster. Your wrist mark puts you on it, and the rules say we search for every marked name.",
                "The words are: checked, counted, kept, warm. Checked means the gate's mark plate recognizes your wrist. Counted means you're in this book. Kept means we search if you go missing. Warm means we bring you home.",
                "That's all. Now tell me why you want your name in the Count."
            ]), image: "/scenes/story/story-frostfang-village-4-0.webp", choices: [
                { text: "\"So the cold takes nobody on my watch.\"", nextPage: 2, trait: "ff4-count-protector" },
                { text: "\"Someone came for me once. I'm repaying it.\"", nextPage: 3, trait: "ff4-count-repayer" },
                { text: "\"I don't know yet.\"", nextPage: 4, trait: "ff4-count-unknown" }
            ] },
            { ...storyPage("A Guard's Reason", "The roll stone", "Elder Sova", [
                "So the cold takes nobody on your watch. Good.",
                "You're in the book, %name.",
                "Remember you said that when the watch gets difficult."
            ]), image: "/scenes/story/story-frostfang-village-4-0.webp", choices: [
                { text: "Step to the mark plate.", nextPage: 5 }
            ] },
            { ...storyPage("A Debt to Pay", "The roll stone", "Elder Sova", [
                "Someone came for you, so you'll come for someone else. I understand.",
                "You're in the book, %name.",
                "Just remember that you don't owe the Count your whole life."
            ]), image: "/scenes/story/story-frostfang-village-4-0.webp", choices: [
                { text: "Step to the mark plate.", nextPage: 5 }
            ] },
            { ...storyPage("A Blank Line", "The roll stone", "Elder Sova", [
                "You don't know yet. That's allowed.",
                "You're in the book, %name. I left the reason blank.",
                "Come back if you want to add one later."
            ]), image: "/scenes/story/story-frostfang-village-4-0.webp", choices: [
                { text: "Step to the mark plate.", nextPage: 5 }
            ] },
            { ...storyPage("The Fogged Plate", "The gate's mark plate, frost crawling where a wrist should read", "Captain Yura", [
                "Rest your wrist on the plate. It should read your mark and match it to the name Sova just entered in the Count.",
                "Huh. Wipe it and try again.",
                "Stop. Look at that. There's a name coming up in the frost, and it isn't yours. Twelve years I've been in and out of this gate, and I've never seen a plate do that.",
                "Sova! Bring the book down here. The plate's reading our new recruit as somebody else."
            ]), image: "/scenes/story/story-frostfang-village-4-0.webp" },
            { ...storyPage("Someone Long Gone", "The gate, Sova's thumb on the fogged plate", "Elder Sova", [
                "Well. I haven't seen that before.",
                "It's meant to match your mark to the line I just wrote. Instead it's giving me a name out of the old books, and that person died years ago.",
                "It may only be frost in the plate. These things are old, and so am I.",
                "I'll look into it. You go and form up. Yura doesn't like to be kept waiting in the yard."
            ]), image: "/scenes/story/story-frostfang-village-4-0.webp", choices: [
                { text: "Form up in the yard.", nextPage: 7 }
            ] },
            { ...storyPage("The Loose Warden", "The yard, a Snow Warden Pup pacing the drill square, six recruits in line", "Captain Yura", [
                "Listen up. The pup has broken out of the pens twice this month. It's young, it's frightened, and it is still two hundred pounds of teeth.",
                "You'll face it in the drill square. The other recruits will stay behind the rail and watch. I need to see how you handle it yourself.",
                "Keep it away from the spectators. Watch its movements before you commit to an attack.",
                "Take your position. Start on the bell."
            ]), image: "/scenes/story/story-frostfang-village-4-0.webp" },
        ], [
            { text: "Stand between the pup and the spectators.", conclusion: "You take the side of the square nearest the recruits. The pup turns toward you. Yura waves everyone back from the rail as you prepare to face it.", trait: "loyal" },
            { text: "Advance into the square and meet it head-on.", conclusion: "You stride toward the pup before Yura finishes her instructions. Half the yard calls for you to slow down. The other half leans forward. The animal lowers its head as you approach.", trait: "reckless" },
            { text: "Watch its paws. Herd it toward the open pen instead.", conclusion: "The animal is not attacking. It is cornered. You open a path toward the pen with two short feints, but the frozen latch sticks halfway. The pup sees the gate narrowing, wheels toward you, and you have to face it after all.", trait: "suspicious" },
        ]),
        milestone("Frostfang Village", 15, "The Missing Patrol", "Oathbound Soldier", "biomeSnow", [
            { ...storyPage("Five Names Unanswered", "The roll stone at third bell, snow starting, five names hanging", "Captain Yura", [
                "Ruven's patrol missed roll call. Five people. Their ridge camp is empty, but the fires were banked and their packs are still there.",
                "Kael called it desertion and struck their names from the Count.",
                "Struck means crossed out. The Count treats them as people who chose to leave, so nobody goes looking for them.",
                "Ruven wouldn't leave his dog behind, never mind his kit. Something happened up there.",
                "I'm going north. Are you coming?"
            ]), image: "/scenes/story/story-frostfang-village-15-1.webp" },
            { ...storyPage("The Kage in the Snow", "The north gate, Kael Whitefang walking in out of the storm carrying a shepherd", "Kage Kael Whitefang", [
                "Open the gate! Now!",
                "This shepherd strayed past his line in the east folds. He's frostbit, not dead. Get him soup and a warm wall. Move.",
                "Yura, if you're taking this recruit north, stop right there.",
                "Three things, or the Count doesn't send a search. The mark still answers. The route is logged. A line can reach them. This shepherd had two, so I went myself.",
                "Ruven's patrol had none. I struck them.",
                "You say they're lost. I say they walked. Either way, I'm not giving that storm any more people."
            ]), image: "/scenes/story/story-frostfang-village-15-1.webp" },
            { ...storyPage("What Yura Knows", "The north road, snow thickening", "Captain Yura", [
                "He means it, you know. I've seen him carry people home through weather that should have killed him. Then the Count strikes a name, and it's as if he never met them. He gave us an order, and we're breaking it. If he asks, I made you come.",
                "Ruven banked his fire. You don't do that if you're not coming back.",
                "Tracks ahead. One person, coming toward us. Something is wrong with the way he's walking."
            ]), image: "/scenes/story/story-frostfang-village-15-1.webp" },
            { ...storyPage("Dain Comes Back", "The road, a soldier walking out of the white with his hood down", "Frost Seal Echo", [
                "The soldier Dain is returned to the Count.",
                "The soldier Dain reports: the patrol went beyond its line. The patrol is corrected. The Count is whole.",
                "You stand outside your posted rotation. State your numbers. The Count is whole. The Count is whole.",
                "Your orders are to return to the wall. Further refusal will be corrected."
            ]), image: "/scenes/story/story-frostfang-village-15-1.webp" },
            { ...storyPage("The Corrected Man", "The road, Dain's hood down, frost in a script down his wrist", "Captain Yura", [
                "That's Dain, but that isn't Dain talking. He stammers when he's scared, and he hums. He's never said 'posted rotation' in his life.",
                "Look at his arm. A soldier's mark stops at the wrist. That frost writing goes all the way up to his elbow, and nobody gets one that deep without signing for it.",
                "The other four are still out there.",
                "He's still in there somewhere. Knock him flat if you have to, but I want him breathing."
            ]), image: "/scenes/story/story-frostfang-village-15-1.webp" },
        ], [
            { text: "Take him down fast, before he gets set.", conclusion: "You hit first and hard. The thing controlling Dain blocks with perfect drill form and no expression, then strikes back while reciting the Count. Under the deep script, his own recruit mark still shows faintly at the wrist. Yura sees it too, and shouts for you to leave him breathing.", trait: "reckless" },
            { text: "Block the road. Keep him away from the village.", conclusion: "You plant yourself in the road. Dain advances, reciting the Count with every step. Yura clears the path behind you. He does not look at her when he raises his hands.", trait: "honorable" },
            { text: "Answer in its rhythm. See whether it will keep talking.", conclusion: "You repeat the Echo's questions in its flat rhythm. It pauses to answer each one, giving you time to learn the sequence. Then it asks for your number again. When you fail to give it one, it lunges.", trait: "suspicious" },
        ]),
        milestone("Frostfang Village", 25, "The Loyalty Seal", "Frost Seal Guardian", "biomeSnow", [
            { ...storyPage("Cut From the Ice", "A ravine north of the line, three figures standing in cut ice like specimens", "Captain Yura", [
                "There. Snow take me. There they are.",
                "They're frozen upright. I can see them through the ice.",
                "Ruven's the one at the front. Cut around him carefully. Keep your blade away from his skin.",
                "Three. Count again. Three. We met Dain on the road, so that's four of the five accounted for. But Kessa isn't here. She's the fifth name, the youngest of them, and she is not here."
            ]), image: "/scenes/story/story-frostfang-village-25-2.webp" },
            { ...storyPage("The Deep Script", "The ravine, three soldiers thawing, wrists black with script to the elbow", "Narrator", [
                "People cut out of ice should be shaking, or crying, or swearing. These three stand up, form a line, and wait for orders.",
                "Ruven looks at Yura politely, as if nothing has happened. He doesn't ask about his wife or his dog. He asks which rotation he's on.",
                "The script runs from wrist to elbow on all three, the same as Dain's. This is a loyalty seal. It puts the Count's orders where a person's own choices should be, and nobody asked these three.",
                "'The Count is whole,' they say together. Yura calls Ruven's name again. He repeats the same words."
            ]), image: "/scenes/story/story-frostfang-village-25-2.webp" },
            { ...storyPage("The Seal's Voice", "The ravine mouth, the Frost Seal Echo standing on the ice, guardian shapes forming under it", "Frost Seal Echo", [
                "Four are recovered. The Count is whole.",
                "The fifth resisted correction. The fifth is pending.",
                "You transport recovered assets. This is approved. You inquire after the pending. This is not approved.",
                "The Count provides warmth for those who obey. Do not interfere with the fifth soldier's correction. Stand down."
            ]), image: "/scenes/story/story-frostfang-village-25-2.webp", choices: [
                { text: "Point out the Count's own promise to search for every marked person.", nextPage: 3, requireTrait: "ff20-read-her-license" },
                { text: "Put the three behind you and face the Guardian.", nextPage: 4 }
            ] },
            { ...storyPage("Terms of Service", "The ravine mouth, the Echo's cadence stuttering", "Captain Yura", [
                "You've been reading Harrow's license, haven't you? Now you're holding the Count to its own wording.",
                "Kessa was checked at intake. The checked are counted, the counted are kept, and kept means we search. So where's her search?",
                "It's hesitating.",
                "Move. The ice is coming up."
            ]), image: "/scenes/story/story-frostfang-village-25-2.webp", choices: [
                { text: "Draw your weapon.", nextPage: 4 }
            ] },
            { ...storyPage("The Frost Seal Guardian", "The ravine, a guardian of old ice rising between you and the road home", "Captain Yura", [
                "That's one of the old Guardians, and the seal's got hold of it, same as it had hold of Dain.",
                "We've got three people behind us and one still missing. These three get home first. Then I come back for Kessa, on my own time if I have to.",
                "Your call."
            ]), image: "/scenes/story/story-frostfang-village-25-2.webp" },
        ], [
            { text: "Hold the road until all three are clear, then withdraw.", conclusion: "You block the narrowest part of the ravine while Yura leads the three rescued soldiers toward the road. The Guardian advances on you. Ruven stops to await an order, and Yura pulls him onward. You need to hold a little longer.", trait: "honorable" },
            { text: "Watch the Guardian while Yura gets the soldiers clear.", conclusion: "You keep your eyes on the Guardian while Yura leads the rescued soldiers toward the road. They keep stopping for orders, and she cannot help all of you at once. The Guardian turns toward you, blocking your way out.", trait: "suspicious" },
            { text: "Go straight through it. Kessa's out there somewhere.", conclusion: "You drive straight at the old ice because Kessa may be somewhere beyond it. The first impact splits one white plate and costs you skin. The Guardian closes over the breach before you can see what lies beyond it, and shifts its stance to meet your charge.", trait: "reckless" },
        ]),
        milestone("Frostfang Village", 35, "The Pale Pack", "Oathbound Ice Captain", "biomeSnow", [
            { ...storyPage("The Struck Names", "A rebel cavern in the glacier, forty-one people, no marks, warm fires", "Pale Pack Runner", [
                "Leave your weapons on the rack by the entrance. There are children in here.",
                "Welcome to the Pale Pack. There are forty-one of us, and the Count struck every name. Deserters, doubters, one woman who missed a check nursing her sick mother. Struck all the same.",
                "We still call the Roll. Nobody's marked, so nobody has to answer, and some mornings they don't. Don't go thinking it's a perfect camp.",
                "The fires smoke, the stew is thin, and two winters ago the east watch slept through second bell. A boy died because of it.",
                "Our newest is Kessa, off the ridge patrol. She walked in half-frozen a week after the seal took her squad. It never managed to seal her, and I hear your Count book still has her down as 'pending'. She teaches the children knots now.",
                "So no, it isn't easy. But the Count told you there was no other way to live, and here we are, living. How are your people on the wall doing?"
            ]), image: "/scenes/story/story-frostfang-village-35-3.webp" },
            { ...storyPage("Yura's Roster-Mate", "The cavern fires, a big woman standing up slow", "Captain Yura", [
                "Kessa's here? She's alive?",
                "Marrin.",
                "We stood roll call side by side, and I still wrote the report that got you struck. I'm not asking you to forgive me.",
                "You've got your own Roll going out here, and no book.",
                "That stew's mostly water. There's dried fish in my pack. Take it."
            ]), image: "/scenes/story/story-frostfang-village-35-3.webp" },
            { ...storyPage("Returned to the Count", "The cavern mouth, torchlight, a sealed recovery detail forming up outside", "Narrator", [
                "The recovery detail arrives at dusk: twelve sealed soldiers and a captain whose wrist script is old and deep. He was 'recovered' once himself, and he talks about it the way a sick man talks about the medicine that saved him.",
                "The order he carries is short, in Kael's own hand: ALL STRUCK NAMES RETURNED TO THE COUNT. RECOVERY AUTHORIZED. SEALING AUTHORIZED.",
                "Forty-one people wait behind you. At the entrance, the runner moves between the children and the soldiers outside.",
                "The captain gives you until the next bell to bring everyone out voluntarily. His soldiers keep their weapons drawn."
            ]), image: "/scenes/story/story-frostfang-village-35-3.webp", choices: [
                { text: "Ask Yura, quietly, what she's about to do.", nextPage: 3, requireTrait: "yura-trust" },
                { text: "Answer the captain at the mouth.", nextPage: 4 }
            ] },
            { ...storyPage("The Captain's Arithmetic", "The cavern mouth's shadow, Yura checking her gear by touch", "Captain Yura", [
                "My mark wants me out there with the recovery detail. I can feel it pulling.",
                "Well, it can pull. Marrin's behind us. If this goes wrong I'm staying in this entrance, and they're not getting past me.",
                "Whatever you decide, say it loudly enough for both sides to hear."
            ]), image: "/scenes/story/story-frostfang-village-35-3.webp", choices: [
                { text: "Answer the captain.", nextPage: 4 }
            ] },
            { ...storyPage("One Bell", "The cavern mouth, the detail in formation, snow beginning", "Pale Pack Runner", [
                "They've done this before, you know. Not here, but at smaller camps. They take the struck people and seal them, and a season later you meet them on the wall with script to the elbow, asking for their rotation.",
                "There are forty-one of us. Some will fight. Some are children. Some would honestly rather be sealed than spend another winter unforgiven. Don't judge them.",
                "That bell's about to ring. Are you going to help us hold the entrance or not?"
            ]), image: "/scenes/story/story-frostfang-village-35-3.webp" },
        ], [
            { text: "Stand in the entrance beside Yura. Nobody gets taken tonight.", conclusion: "You take the cavern mouth beside Yura. Marrin joins without being asked. The runner follows after one look at the children behind you. The sealed captain counts four people blocking his way and orders the recovery line forward. Nobody in the mouth moves.", trait: "honorable" },
            { text: "Offer him whoever is willing to go. The rest stay here.", conclusion: "You offer the captain nine willing names, fed and blanketed, and sign the remaining thirty-two under your protection. He reads the split twice. Then he says the Count ordered forty-one recoveries, not a bargain, and reaches for the signed page while the unit closes around you.", trait: "merciful" },
            { text: "Let the deadline bell pass. Then follow the captain to see where he goes.", conclusion: "You refuse the recovery order and let the deadline bell finish. The captain starts the detail downhill, then orders all twelve soldiers to seize you before you can follow. If you want his route home, you first have to break through his formation.", trait: "suspicious" },
        ]),
        milestone("Frostfang Village", 50, "Jonin of the Frozen Oath", "Jonin Rank Trial: Glacier Twins", "biomeSnow", [
            { ...storyPage("Both or Neither", "The oath hall, a two-page scroll flat on the stone table", "Elder Sova", [
                "Read before you sign. Both pages. I'll wait.",
                "Page one is your rank: Jonin of Frostfang. You earned it, and the book agrees.",
                "Page two is the officer's mark, deep script from wrist to elbow. It puts the Count's orders straight into your arm. You can fight them, but it hurts, and most people stop trying.",
                "I wrote the rule that says you take both or neither. I thought it would make our officers answer to the people they command. You've seen what that script did to Ruven's patrol."
            ]), image: "/scenes/story/story-frostfang-village-50-4.webp" },
            { ...storyPage("The Oath Is a Comfort", "The oath hall, Kael by the brazier, hands out to the heat", "Kage Kael Whitefang", [
                "Good. You should hesitate. It isn't made to come off.",
                "On a ridge at night, it means someone comes. I know what that's worth.",
                "People talk about choice when they're warm.",
                "Sign or don't. But an officer without it doesn't get a search."
            ]), image: "/scenes/story/story-frostfang-village-50-4.webp", choices: [
                { text: "\"The plate took away Essen's anger about his brother. He never agreed to that.\"", nextPage: 2, requireTrait: "ff42-held-the-doubt" },
                { text: "Take up the pen.", nextPage: 3 }
            ] },
            { ...storyPage("What Doubt Weighs", "The oath hall, the brazier crackling", "Kage Kael Whitefang", [
                "You helped Essen. Good. That same plate keeps his barracks warm. Ask Sova how, one day.",
                "I've carried children in out of the snow. Not all of them were breathing.",
                "It took his grievance without asking. I know. I haven't dealt with it. Winter keeps coming first.",
                "Call that an excuse if you want. Sign or don't."
            ]), image: "/scenes/story/story-frostfang-village-50-4.webp", choices: [
                { text: "Take up the pen.", nextPage: 3 }
            ] },
            { ...storyPage("The Pen Gets Lighter", "The hall's side door, Yura turning her own wrist in the brazier light", "Captain Yura", [
                "Before you decide, look at my wrist.",
                "I signed at eighteen and signed again with every promotion. My hand shook the first time. The last time, I was talking about boots and barely looked down.",
                "Read both pages. Take your time."
            ]), image: "/scenes/story/story-frostfang-village-50-4.webp", choices: [
                { text: "Go to the proving floor.", nextPage: 4 }
            ] },
            { ...storyPage("The Rank Trial", "The proving floor, two glacier-pale duelists bowing as one", "Elder Sova", [
                "Whatever you sign, you can still take the trial. I won't turn you away from the proving floor.",
                "These are the Glacier Twins. They've had deep marks since they were young, and they move like one person. Kael likes to show them off. I've never enjoyed watching it.",
                "Iceblade fights with blades. Frostseal casts ice techniques. You must defeat both to pass. If one falls, the other keeps fighting.",
                "Begin on the bell. I'll enter the result myself. And come and eat afterward, whatever happens. There'll be soup."
            ]), image: "/scenes/story/story-frostfang-village-50-twins.webp" },
        ], [
            { text: "Take rank with the recruit's mark only. Refuse the deep script, out loud.", conclusion: "You sign page one and set the pen down. Sova checks the unbound entry twice. Kael says nothing. On the proving floor, the Glacier Twins touch marked wrists together and take formation against the Jonin who refused their bond.", trait: "honorable" },
            { text: "Sign both pages, and learn how the deep mark works from the inside.", conclusion: "The deep script spreads up your arm like ice over a lake. At once there's a voice in your head, listing rotations and tallies. Across the floor the Glacier Twins are already moving in time with it, and the bell hasn't rung yet.", trait: "ambitious" },
            { text: "Ask Sova why the intake words never mention leaving.", conclusion: "The hall goes silent. Checked, counted, kept, warm: none of the four words means being let go. Sova looks down at the book. Kael tells you to sign or step back. You step onto the proving floor instead, and the marked Twins close ranks against you.", trait: "suspicious" },
        ]),
        milestone("Frostfang Village", 65, "Orders in White Blood", "Oathbound Purge Unit", "biomeSnow", [
            { ...storyPage("The Removal Order", "The muster yard before dawn, an order pinned under a lamp", "Captain Yura", [
                "Read this.",
                "The order says there are nineteen Pale Pack fighters in the old quarry. I'm assigned the sweep, and you're the ranking witness.",
                "I pulled the original scout report. It lists nine children, six elders, and four unsealed adults. No fighters.",
                "Someone changed 'people' to 'fighters' before Kael signed it.",
                "So I've demanded they confirm it. By the rules the unit can't march until somebody does, and that gets us about two hours. Get your coat."
            ]), image: "/scenes/story/story-frostfang-village-65-5.webp", choices: [
                { text: "\"I refused Sova's exemption and stayed in the Count. What did that change for you?\"", nextPage: 1, requireTrait: "ff58-stayed-in-the-count" },
                { text: "Ride for the quarry ahead of the unit.", nextPage: 2 }
            ] },
            { ...storyPage("From Inside", "The muster yard, Yura buckling her kit slow", "Captain Yura", [
                "You turned down bare wrists so you could fight the Count from inside it. I thought about that for a week. I'm an officer in there. What have I been doing?",
                "So that's where the two hours came from. It's legal, and it's got my name on it.",
                "Twelve years in the Count, and two hours is the most I've ever got out of it.",
                "Don't waste them."
            ]), image: "/scenes/story/story-frostfang-village-65-5.webp", choices: [
                { text: "Ride. Now.", nextPage: 2 }
            ] },
            { ...storyPage("The Old Quarry", "The quarry floor, tents against the cut walls, children's snow-forts by the pool", "Pale Pack Runner", [
                "You rode hard. Yura says a recovery unit is coming for us?",
                "The cavern scattered after the last recovery push. Marrin took the fighters deeper. I brought the children and elders here.",
                "They're calling us fighters? Look around. Do you see anyone who could face a sealed unit?",
                "Yura said dawn. All right. I'll wake the children and get everyone ready to move. You two keep watch on the rim."
            ]), image: "/scenes/story/story-frostfang-village-65-5.webp" },
            { ...storyPage("The Confiscated Kits", "A dry cut in the quarry wall, crates of struck names' belongings stacked as a windbreak", "Captain Yura", [
                "These are Count crates. Kits they took off people they struck. They were supposed to go to the stores. Somebody dumped them out here instead, and now they're keeping the wind off the tents.",
                "Wait. This tag is from my old ridge post.",
                "Dren Coldewe. He walked off on day six, and I'm the one who reported him gone. On day nineteen somebody pulled me out of a whiteout. I saw a bare wrist, and I never saw a face.",
                "This tag says they took his kit off him at our gate on day nineteen. The same day. It was him. There's a letter for me in here, and plans for relay lanterns. You string the lamps in a chain, so searchers can find someone without reading a mark."
            ]), image: "/scenes/story/story-frostfang-village-65-5.webp", choices: [
                { text: "Wrap the letter and the lantern plans. They leave with you.", nextPage: 4, trait: "ff65-saved-the-letter" },
                { text: "Put the letter in Yura's hands. It was always addressed to her.", nextPage: 4, trait: "ff65-gave-yura-the-letter" },
                { text: "Reseal the crate. Leave everything where it was and keep moving.", nextPage: 4, trait: "ff65-resealed-the-kit" }
            ] },
            { ...storyPage("Dawn Comes Anyway", "The quarry rim at first light, twelve sealed silhouettes against the snow", "Narrator", [
                "The unit crests the rim two hours late. The camp has had time to pack.",
                "Below, the adults divide blankets and food among the children and elders. Several crates remain beside the tents; no one can carry them.",
                "The order in your coat says nineteen fighters. On the quarry floor you see a soup pot and children's snow forts.",
                "The purge unit stops and waits for you to authorize the sweep."
            ]), image: "/scenes/story/story-frostfang-village-65-5.webp" },
            { ...storyPage("Ranking Witness", "The quarry rim, the purge unit forming its sweep line", "Captain Yura", [
                "The order says sweep. There are children below us.",
                "The captain has two soldiers beside him: a blade fighter and a seal caster. The rest wait behind them.",
                "Whatever you decide, I'll confirm it. Two officers on the record are harder to ignore than one.",
                "They're waiting.",
                "Decide."
            ]), image: "/scenes/story/story-frostfang-village-65-5.webp" },
        ], [
            { text: "Refuse the order. Testify that its count is false and call off the sweep.", conclusion: "You declare the sweep void for a false count and sign the refusal. Yura countersigns. A runner below holds up the scout roll with nineteen civilian names. Most of the unit hesitates, but the captain and the two soldiers beside him attack to force the order through.", trait: "merciful" },
            { text: "Escort the camp down the mountain yourself, under pack law.", conclusion: "You invoke the drill-book rule that lets a pack walk home together. The captain refuses: struck names are no longer Pack. Yura reads the rule and all nineteen names aloud. Two soldiers step out rather than deny it. The captain, his blade fighter and his seal caster move in anyway.", trait: "loyal" },
            { text: "Burn the order in front of the sealed unit and see who salutes.", conclusion: "Paper burns fast at altitude. One soldier salutes your rank. Another says the order was copied into their marks before the march. The unit splits between two commands. Its captain draws on you with the blade fighter and seal caster beside him. The camp has an opening if you can hold all three.", trait: "reckless" },
        ]),
        milestone("Frostfang Village", 75, "Yura Breaks the Oath", "Frostfang Oathbreaker Hunter", "biomeSnow", [
            { ...storyPage("Drill Fashion", "The north tower before first light, Yura's kit laid out in perfect rows", "Captain Yura", [
                "You came. Good. I wrote this down last night so I couldn't change my mind.",
                "The blade is clean. The bandages are ready. The kettle is hot. I need you to witness this.",
                "I've worn the mark for twelve years. This morning I'm taking it out.",
                "Keep talking while I work. If I stop answering, ask me something simple."
            ]), image: "/scenes/story/story-frostfang-village-75-6.webp" },
            { ...storyPage("Line by Line", "The tower room, lamplight, the work begun", "Captain Yura", [
                "The first line is the intake mark. I was eighteen when I took it. There it goes.",
                "You're wondering why I waited this long. So am I.",
                "I kept thinking that without it, nobody would come for me. Then Dren did, and he didn't have one. So there goes that excuse.",
                "Second line. Promotion mark. Keep talking. I'm fine. No, don't look at it. Just talk."
            ]), image: "/scenes/story/story-frostfang-village-75-6.webp", choices: [
                { text: "\"I turned the holder plate down. Did seeing that make this any easier?\"", nextPage: 2, requireTrait: "ff70-turned-the-plate" },
                { text: "Keep her talking while she works.", nextPage: 3 }
            ] },
            { ...storyPage("The Same Hand", "The tower room, steam off the kettle", "Captain Yura", [
                "Vess had that thing laid out on its felt, and you turned it over, and that was the end of it. I'd been telling myself it was complicated.",
                "I'm still frightened, if you were wondering. Don't tell the recruits.",
                "Last line. Hold the lamp closer. If my hand stops, don't help me."
            ]), image: "/scenes/story/story-frostfang-village-75-6.webp", choices: [
                { text: "Hold the lamp steady for her.", nextPage: 3 }
            ] },
            { ...storyPage("Self-Injury, Filed", "The tower stair, a shape climbing with drill-perfect steps", "Frost Seal Echo", [
                "The officer Yura is flagged for damage to Count property.",
                "The finding is self-injury. The response is recovery. The Oathbreaker Hunter is dispatched. The Count is whole. The Count will be whole.",
                "The asset's service is honored. The asset's confusion is noted. The asset will be corrected and comforted.",
                "Warmth is owed. Warmth will be delivered. Stand away from the asset."
            ]), image: "/scenes/story/story-frostfang-village-75-6.webp" },
            { ...storyPage("Her Own Name", "The tower room, Yura on her feet, wrist bound, eyes clear", "Captain Yura", [
                "Count property. That's my arm it's talking about.",
                "And I'm confused, apparently. Pass me the end of that bandage.",
                "It's on the stairs. It moves like Dain did.",
                "If you stay, stay because you choose to. I won't ask twice."
            ]), image: "/scenes/story/story-frostfang-village-75-6.webp" },
        ], [
            { text: "Protect Yura while she finishes binding her injured arm.", conclusion: "The Hunter wants Yura's wrist. It gets you at the stair instead. Behind your shoulder, she binds her own arm and takes one deliberate drink of tea. Then the Hunter drives you back a landing, and Yura sets the cup down hard enough to crack it.", trait: "merciful" },
            { text: "Fight beside Yura in her first battle since removing the mark.", conclusion: "You fight shoulder to shoulder. The Hunter reaches for the command that used to pull at Yura's wrist, finds nothing there, and changes its grip. 'First landing,' Yura says, calling the count herself.", trait: "loyal" },
            { text: "Let it enter, then bar the door. See how it responds to Yura.", conclusion: "You let the Hunter enter the room and bar the door behind it. Yura gives her old rank and asks who sent it. The Hunter pauses for a second, as if waiting for an order, then lunges before she can ask again.", trait: "suspicious" },
        ]),
        milestone("Frostfang Village", 85, "The Kage Freezes Dissent", "Oathbound Alpha Guard", "biomeSnow", [
            { ...storyPage("The White Silence", "The central square at dawn, forty-three citizens standing frozen in perfect rows", "Narrator", [
                "They stand in rows in the square, forty-three of them, frost-sealed upright with their eyes open. They are neighbors. One is a baker still dusted with flour. Another is a boy of maybe sixteen with his fists still clenched.",
                "People walk around them quietly with their eyes down.",
                "The wall calls it the White Silence. The posted notice calls it preservation: protective custody for people whose dissent puts the village at risk.",
                "Each of the forty-three, you learn by asking, filed a grievance, missed a check, or asked the wrong question at roll call. The rows are alphabetical."
            ]), image: "/scenes/story/story-frostfang-village-85-7.webp" },
            { ...storyPage("What Harrow Sells", "The icehouse, Harrow with her collar up and her ledger out", "Kite Harrow", [
                "I put the dates those forty-three were frozen next to Sova's meter, the gauge on the vault. Every one of them had just refused something or filed a grievance. And every time, more went down that lower pipe to Hollow Gate.",
                "A new one is worth more to it than a soldier who's been sealed for years. I can read you the figures. I can't tell you why.",
                "So Kael owes a payment, and he's keeping those people on hand to cover it. I don't know when it's due."
            ]), image: "/scenes/story/story-frostfang-village-85-7.webp", choices: [
                { text: "\"You burned the forged plates. Now show me the real ones' weakness.\"", nextPage: 2, requireTrait: "ff80-burned-the-plates" },
                { text: "Go to the vault hall. Face him.", nextPage: 3 }
            ] },
            { ...storyPage("The Rhythm's Flaw", "The icehouse, Harrow sketching a mark plate on the table", "Kite Harrow", [
                "I burned the forged plates. I still remember how they worked.",
                "The intake words work like a four-beat lock: checked, counted, kept, warm. The plate checks that rhythm. It never checks the person.",
                "Those forty-three are down as kept, but they can't answer a check. The plate doesn't know what to do with that.",
                "So answer for them. If somebody says the words in the right rhythm, the plate will take it. It can't tell who's talking."
            ]), image: "/scenes/story/story-frostfang-village-85-7.webp", choices: [
                { text: "To the vault hall.", nextPage: 3 }
            ] },
            { ...storyPage("The Quartermaster of Doubt", "The vault hall, warm as a hearth, Kael at a table of tally boards", "Kage Kael Whitefang", [
                "Sit down. Nobody argues well shivering.",
                "Ninety-one people froze the winter before I took the vault. In the book, nobody has since. Yes. I know about the ridge.",
                "You see forty-three people in the square. I see four hundred who freeze if this runs dry.",
                "I've heard every plan. None of them lived through a storm.",
                "Bring me one that works. Until then, the rows stay."
            ]), image: "/scenes/story/story-frostfang-village-85-7.webp", choices: [
                { text: "Head for the hall doors.", nextPage: 4 }
            ] },
            { ...storyPage("The Alpha Guard", "The vault hall doors, the oldest sealed soldier in the village unfolding to full height", "Narrator", [
                "The Alpha Guard was the first soldier Kael sealed. He volunteered forty years ago, when the Count still asked permission.",
                "Forty years of the script sinking deeper kept his strength and his training. It took almost everything else that made him a person.",
                "He stands in the hall door because Kael told him to keep you from the rows outside.",
                "The vault is drawing on those forty-three people right now. Nobody reaches them, or the system under them, without going through him."
            ]), image: "/scenes/story/story-frostfang-village-85-7.webp" },
        ], [
            { text: "Break the rows out now. All forty-three, whatever it costs.", conclusion: "Thirty volunteers take your signal and put hooks to the first frozen row. The Alpha Guard steps between them and the release wheel. Breaking all forty-three free will drain the vault by afternoon, but first you have to get him away from that wheel.", trait: "reckless" },
            { text: "Stand guard at the rows and call their names.", conclusion: "You take the post in front of the frozen rows and call the first name. A villager answers for the person who cannot. Another voice answers the second. The Alpha Guard walks into the middle of the roll and raises his weapon.", trait: "honorable" },
            { text: "Map the rows against the vault's intake schedule. Find the payment date.", conclusion: "Forty-three names, forty-three freezing dates, and the meter's record of what the vault takes all point to one day, three weeks away. The vault is short of fuel, and Kael is using the White Silence to cover the payment. The Guard sweeps the figures aside before you can copy the final column.", trait: "suspicious" },
        ]),
        milestone("Frostfang Village", 100, "The Oath Must Break", "Kage Kael Whitefang, Hollow Oath Tyrant", "biomeSnow", [
            { ...storyPage("The Open Ledgers", "The vault stair, Sova's records room standing open, lamps lit, no keeper", "Narrator", [
                "The records room door stands open. Nobody forced it; someone opened it on purpose. Every vault ledger is laid out on the reading tables, squared to the edges, and the lamps are trimmed and burning.",
                "Sova has been and gone. Her chair is pushed in, and she has taken the Count book with her. Her pen lies in the middle of the bare wood where the book sat for forty years.",
                "She has written her resignation in the register in her neatest hand, and underlined it hard enough to split the paper.",
                "The stair to the vault door is lit all the way down."
            ]), image: "/scenes/story/story-frostfang-village-100-8.webp" },
            { ...storyPage("The Unclosed Door", "The vault antechamber, Sergeant Essen on post by a door ajar", "Narrator", [
                "Sergeant Essen stands his post at the great hall door with a soldier's perfect bearing.",
                "The door is open a hand's width. Cold air walks through it freely.",
                "'Door's faulty,' he says, to the middle distance, eyes front. 'Latch must have failed. I've filed a report. These things take time to process.'",
                "As you pass, quietly, without turning his head: 'That gate took my temper off me the night I came shouting about my brother. I'd like it back. The latch will stay faulty as long as you need it to.'"
            ]), image: "/scenes/story/story-frostfang-village-100-8.webp", choices: [
                { text: "Go through the faulty door.", nextPage: 2 }
            ] },
            { ...storyPage("The Pack Comes Down", "The vault forecourt, unmarked figures standing in falling snow", "Pale Pack Runner", [
                "Marrin brought everyone who could safely come. The children stayed up at the glacier. Kessa's got the slate with all our names on it, so we can call our own Roll.",
                "We talked about it, and then we shouted about it. If this works, we'll answer one roll call, here, because we want to. It doesn't mean we forgive anybody.",
                "Yura is holding the stair. Go."
            ]), image: "/scenes/story/story-frostfang-village-100-8.webp", choices: [
                { text: "To the stair.", nextPage: 3 }
            ] },
            { ...storyPage("The Stair Held by Choice", "The vault stair, Yura at the landing, bare wrist bandaged, standing easy", "Captain Yura", [
                "I'm staying on this stair. Nobody posted me here, before you ask.",
                "Kael is down at the vault's meter. The payment comes due tonight, and he hasn't left the vault in days.",
                "Shout if you need me down there. Otherwise I want you back up these stairs when it's over, and that's an order. I'll keep the door open."
            ]), image: "/scenes/story/story-frostfang-village-100-8.webp", choices: [
                { text: "Go down alone.", nextPage: 4 }
            ] },
            { ...storyPage("The Man Fused to the Door", "The vault floor: a wall of ancient ice, a meter running backward, Kael before it", "Kage Kael Whitefang", [
                "You're on time.",
                "That's the vault. The meter's been running backward for days. It hits zero tonight, when the payment goes out.",
                "The script's past my shoulder. I knew it was changing them. I didn't think it was changing me.",
                "The Count worked when I inherited it. Then rescue became a quota. I knew, and I kept on, because no one froze. There's something else you need to see."
            ]), image: "/scenes/story/story-frostfang-village-100-8.webp", choices: [
                { text: "Ask Kael why the keepers were exempt from the marks they imposed on everyone else.", nextPage: 17, requireTrait: "ff58-took-the-exemption" },
                { text: "Ask why your wrist mark brought up the record of a dead person.", nextPage: 18, requireTrait: "ff70-turned-the-plate", forbidTrait: "ff58-took-the-exemption" },
                { text: "Look where he is looking.", nextPage: 5, trait: "ff100-lower-draw-confessed" }
            ] },
            { ...storyPage("The Gate Tax", "The vault's blue-white flame steady above, and beneath the grate a darker pull downward", "Kage Kael Whitefang", [
                "Look under the flame, through the grate. That pipe is the lower draw. It carries power out of the vault. See the quartered circle on it?",
                "It runs to Hollow Gate. Thirty years ago I signed the order that opened it, because the Gate promised me the heat would hold. I've signed again every year since.",
                "All four villages pay. We pay with the choices people give up to obey the Count.",
                "Dren swallowed orders for years, and that's where they went. The day he refused, it got nothing. I hid that. I called him a deserter.",
                "Now show me what you brought. The meter won't wait."
            ]), image: "/scenes/story/story-frostfang-village-100-8.webp", choices: [
                { text: "Show him the better Roll: Dren's lanterns found a man with no mark and no vault.", nextPage: 6, requireTrait: "ff88-better-roll-carried", trait: "ff100-proof-presented-carried" },
                { text: "Let Yura read Dren's letter and clear his name.", nextPage: 11, requireTrait: "ff88-better-roll-deferred", trait: "ff100-proof-presented-deferred" },
                { text: "Show him Dren's letter.", nextPage: 14, requireTrait: "ff88-unfinished-answer", forbidTrait: "ff88-better-roll-ready" },
                { text: "Show him the timed results of the lantern rescue.", nextPage: 13, requireTrait: "ff88-relay-held", forbidTrait: "ff65-saved-the-letter" },
                { text: "\"Nothing. I came to end the Count.\"", nextPage: 20 }
            ] },
            { ...storyPage("The Better Roll", "The vault floor, Dren's lantern plans unrolled against the ice", "Kage Kael Whitefang", [
                "Bring that into the light.",
                "Relay lanterns. This is Coldewe's handwriting.",
                "I heard about your drill. One man out in the snow, no mark, and you had him back in nineteen minutes.",
                "One drill doesn't replace the vault. What else have you got?"
            ]), image: "/scenes/story/story-frostfang-village-100-8.webp", choices: [
                { text: "\"Nineteen minutes to find a man in a whiteout. No mark. No vault. And the whole wall came up the ridge to see him.\"", nextPage: 7, requireTrait: "ff88-woke-the-rows" },
                { text: "Open the drill log to Sova's countersigned pages and read him every line.", nextPage: 8, requireTrait: "ff88-logged-the-drill" },
                { text: "\"Your own wardens timed the search. Do you doubt their report too?\"", nextPage: 9, requireTrait: "ff88-baited-the-wardens" },
                { text: "Hang Dren's lantern from the meter's frame and let it burn there.", nextPage: 10 }
            ] },
            { ...storyPage("What the Rows Saw", "The vault floor, the meter's light unsteady", "Kage Kael Whitefang", [
                "The whole wall went up that ridge?",
                "I had three people tell me the volunteer carried a hidden plate. They were lying.",
                "But four hundred people have seen his bare wrist.",
                "I can't make all of them pretend it didn't happen."
            ]), image: "/scenes/story/story-frostfang-village-100-8.webp", choices: [
                { text: "Wait for his answer.", nextPage: 16 }
            ] },
            { ...storyPage("The Countersigned Log", "The vault floor, the drill log flat against the ice wall", "Kage Kael Whitefang", [
                "Give me the log.",
                "Lantern spacing and search times. No mark reading, and no power drawn from the vault. Sova signed it.",
                "Forty years, and she's never once signed an estimate.",
                "The figures are sound."
            ]), image: "/scenes/story/story-frostfang-village-100-8.webp", choices: [
                { text: "Let him finish reading.", nextPage: 16 }
            ] },
            { ...storyPage("His Own Wardens", "The vault floor, a warden's report unfolded between you", "Kage Kael Whitefang", [
                "My wardens filed this report.",
                "I called the duty officer in and asked whether the drill was real. He said they timed it twice.",
                "I accused him of helping you falsify it. He asked to be placed under oath.",
                "The report is real. I knew that before you came down here."
            ]), image: "/scenes/story/story-frostfang-village-100-8.webp", choices: [
                { text: "Wait for him to go on.", nextPage: 16 }
            ] },
            { ...storyPage("The Lantern on the Meter", "The vault floor, one lantern burning against a wall of banked exits", "Kage Kael Whitefang", [
                "That's Coldewe's pattern. Storm glass and a slow wick.",
                "I struck him for leaving. Then he came back for Yura without a mark, and I filed it as a self-recovery, as if she rescued herself.",
                "I knew it was a lie.",
                "Leave the lantern there."
            ]), image: "/scenes/story/story-frostfang-village-100-8.webp", choices: [
                { text: "Leave the lantern burning.", nextPage: 16 }
            ] },
            { ...storyPage("She Answers His Roll", "The vault stair door opening, Yura coming down with the letter", "Captain Yura", [
                "%name, step back. This is between Dren and me.",
                "Kael. Dren Coldewe, ridge post four. Struck for desertion on day six. On day nineteen, he came back for me without a mark or an order.",
                "His letter says: 'Yura, a name on the roll doesn't mean someone will come back for you.'",
                "Dren Coldewe. Present. Twelve years late."
            ]), image: "/scenes/story/story-frostfang-village-100-8.webp", choices: [
                { text: "Wait for Kael to answer her.", nextPage: 12 }
            ] },
            { ...storyPage("The Door, Answered", "The vault floor, the meter's hum faltering", "Kage Kael Whitefang", [
                "I remember that letter. I ordered it confiscated.",
                "A name on the roll doesn't mean someone will come back for you.",
                "No. It doesn't.",
                "Yura. He carried you to my gate, and he was dead by morning. I knew that night. I changed the report."
            ]), image: "/scenes/story/story-frostfang-village-100-8.webp", choices: [
                { text: "Let him speak.", nextPage: 16 }
            ] },
            { ...storyPage("A Roll Without a Name", "The vault floor, the drill figures chalked on slate, no letter behind them", "Kage Kael Whitefang", [
                "Nineteen minutes. My wardens timed it twice.",
                "One man, one night, and you picked the crew.",
                "Who goes out the next time, when there's a storm on and nobody's ordered them to?",
                "Bring me their names, or the Count stays."
            ]), image: "/scenes/story/story-frostfang-village-100-8.webp", choices: [
                { text: "Let Sova read the litany backwards.", nextPage: 15, requireTrait: "ff92-witness-present", trait: "ff100-sova-testified" },
                { text: "Follow him back to the meter.", nextPage: 20 }
            ] },
            { ...storyPage("The Undelivered Letter", "Dren's letter in Kael's scarred hands, unopened", "Kage Kael Whitefang", [
                "That's Coldewe's kit tag. I signed the strike.",
                "My wardens reported nineteen minutes for the lantern search. I've kept their findings to myself.",
                "But this letter was addressed to Yura, and you kept it in your coat.",
                "Give it to her. Then come back and tell me what it changes."
            ]), image: "/scenes/story/story-frostfang-village-100-8.webp", choices: [
                { text: "Ask why Kael called Dren a deserter when he knew Dren had rescued Yura.", nextPage: 19, requireTrait: "ff88-unfinished-answer" },
                { text: "Let Sova read the litany backwards.", nextPage: 15, requireTrait: "ff92-witness-present", trait: "ff100-sova-testified" },
                { text: "Promise to give the letter to Yura.", nextPage: 20 }
            ] },
            { ...storyPage("The Litany, Backwards", "The vault floor, Sova on the stair with the Count book held open outward", "Elder Sova", [
                "Wait. I need to say this.",
                "Kael, I wrote the litany. I taught it to thousands of people.",
                "The warm are kept. The kept are counted. The counted are checked. Say it that way round and you can hear what I left out. There's no word in it for letting anybody go.",
                "I could have added one any time these forty years. So the book stays open from now on, and anybody who likes can come and read it."
            ]), image: "/scenes/story/story-frostfang-village-100-8.webp", choices: [
                { text: "Let Sova finish.", nextPage: 20 }
            ] },
            { ...storyPage("What's Left", "The vault floor, Kael looking from the proof to the meter", "Kage Kael Whitefang", [
                "It's good evidence. I've got no answer for it.",
                "The Count holds anyway."
            ]), image: "/scenes/story/story-frostfang-village-100-8.webp", choices: [
                { text: "Ask why Kael called Dren a deserter when he knew Dren had rescued Yura.", nextPage: 19, requireTrait: "ff88-better-roll-carried" },
                { text: "Let Sova read the litany backwards.", nextPage: 15, requireTrait: "ff92-witness-present", trait: "ff100-sova-testified" },
                { text: "Enough. The Count ends here.", nextPage: 20 }
            ] },
            { ...storyPage("The Keepers' Exemption", "The vault floor, Kael's back to the ice", "Kage Kael Whitefang", [
                "Sova gave you the exemption. I had it too. No plate could read my wrist, while everyone else paid.",
                "Did you ever look at the intake book and feel relieved it was them and not you? I did.",
                "Forty years of that. The vault climbed my arm all the same."
            ]), image: "/scenes/story/story-frostfang-village-100-8.webp", choices: [
                { text: "Ask why your wrist mark brought up the record of a dead person.", nextPage: 18, requireTrait: "ff70-turned-the-plate" },
                { text: "Look where he is looking.", nextPage: 5, trait: "ff100-lower-draw-confessed" }
            ] },
            { ...storyPage("What the Plate Read", "The vault floor, Kael's back to the ice", "Kage Kael Whitefang", [
                "I read Vess's report on the fogged plate. The vault treats a reading like that as an unpaid debt.",
                "It didn't take you for the dead one. It found a hole in your own history. A time you walked away from something.",
                "Someone used an old account to wipe that out of the record, and left it filed under your name.",
                "I don't know who. I don't know what you left. That record isn't in this village."
            ]), image: "/scenes/story/story-frostfang-village-100-8.webp", choices: [
                { text: "Look where he is looking.", nextPage: 5, trait: "ff100-lower-draw-confessed" }
            ] },
            { ...storyPage("The Lie He Entered", "The vault floor, Dren's letter between you", "Kage Kael Whitefang", [
                "Dren Coldewe did not desert. Don't ask Sova. I entered the lie.",
                "He refused a ridge order and walked off. Write down a refusal, and everyone learns they can. So I wrote deserter.",
                "Then he walked back into a whiteout and carried Yura to my gate. He was dead by morning. I knew all of it, and I left the report as it was."
            ]), image: "/scenes/story/story-frostfang-village-100-8.webp", choices: [
                { text: "Let Sova read the litany backwards.", nextPage: 15, requireTrait: "ff92-witness-present", trait: "ff100-sova-testified" },
                { text: "Enough. The Count ends here.", nextPage: 20 }
            ] },
            { ...storyPage("The Meter at Zero", "The vault floor, the payment due, Kael's script reaching his jaw", "Kage Kael Whitefang", [
                "I've heard you. Now listen to me.",
                "Your lanterns found one man. They don't heat a barracks, and they haven't seen a real winter.",
                "Struck names from the glacier and the wall are waiting outside. The meter is at zero.",
                "Final order: the Count holds. Refuse it to my face."
            ]), image: "/scenes/story/story-frostfang-village-100-8.webp", leftName: "Player", rightName: "Kage Kael Whitefang", rightImage: "/portraits/cinematic/storywide/kage-kael-whitefang-hollow.webp" },
        ], [
            { text: "Break the vault's hold on every mark. Rescue must be a choice.", conclusion: "You drive your weapon into the wall of ice, and the swallowed refusals rush back to their owners. The pull toward Hollow Gate stutters, and so does the heat. Next winter will take firewood, shelter and volunteers for the watch. Outside, Kessa calls a name off her slate, and someone answers. Kael hears it and attacks before the last mark lets go.", trait: "honorable" },
            { text: "Keep the vault, but require public records, consent, and the right to remove a mark.", conclusion: "You cut new rules into the ice beside the meter: records stay public, every draw needs a signature, and any mark comes off when its wearer asks. Fewer people will sign, so some rooms will go cold. Under the grate, Hollow Gate pulls for its payment and gets nothing. Kael nods. Then the script flares up to his jaw and drives him at you.", trait: "merciful" },
            { text: "Take control of the vault and become its new keeper.", conclusion: "You close your hand on the keeper's valve. Frost writes your name beside the dead person's, and the vault takes that old account as yours and unlocks. New script starts up from your wrist. The pipe to Hollow Gate stays open, waiting for your order. 'It's yours,' Kael says, and steps back. Then he attacks, to see if you can hold it.", trait: "ambitious" },
        ]),
    ],
    "Moonshadow Village": [
        milestone("Moonshadow Village", 4, "No One Saves You", "Hidden Blade Trainee", "biomeShadow", [
            { ...storyPage("Two Names", "The registry booth at moonrise, violet lanterns on the canal", "Shade Master Iro", [
                "Welcome to Moonshadow. Sit down. And don't lean on the curtain. It falls if you look at it too hard.",
                "Most people here use two names. The day name is for ordinary life. The night name is for work you don't want following you home.",
                "I'll take your day name now. You can choose the other one later.",
                "Go ahead."
            ]), image: "/scenes/story/story-moonshadow-village-4-0.webp" },
            { ...storyPage("The First Trade", "The registry booth, Iro's pen waiting over the intake book", "Shade Master Iro", [
                "All right. Now the intake question.",
                "If you had to give something up to get through a bad night, what would go first?"
            ]), image: "/scenes/story/story-moonshadow-village-4-0.webp", choices: [
                { text: "\"Nothing that keeps someone else safe. That's not for sale.\"", nextPage: 2, trait: "ms4-trade-protector" },
                { text: "\"Anything, to buy back something I lost.\"", nextPage: 3, trait: "ms4-trade-redeemer" },
                { text: "\"I don't know what I have left to trade.\"", nextPage: 4, trait: "ms4-trade-unknown" }
            ] },
            { ...storyPage("A Guardian's Answer", "The registry booth", "Shade Master Iro", [
                "Nothing that keeps someone else safe. Fair enough.",
                "I've written it down, %name. Welcome to Moonshadow.",
                "Just make sure you know who you're protecting. People will use that against you."
            ]), image: "/scenes/story/story-moonshadow-village-4-0.webp", choices: [
                { text: "Step to the Mirror registry.", nextPage: 5 }
            ] },
            { ...storyPage("A Debtor's Answer", "The registry booth", "Shade Master Iro", [
                "Anything. That's a dangerous answer.",
                "I've written it down, %name. Welcome to Moonshadow.",
                "Whatever you lost, make sure it's really the same thing before you pay to get it back."
            ]), image: "/scenes/story/story-moonshadow-village-4-0.webp", choices: [
                { text: "Step to the Mirror registry.", nextPage: 5 }
            ] },
            { ...storyPage("An Open Answer", "The registry booth", "Shade Master Iro", [
                "You don't know what you have left. That's an unusual way to put it.",
                "I've written it down, %name. Welcome to Moonshadow.",
                "If you work out what you meant, you can tell me. Or don't."
            ]), image: "/scenes/story/story-moonshadow-village-4-0.webp", choices: [
                { text: "Step to the Mirror registry.", nextPage: 5 }
            ] },
            { ...storyPage("Half a Second Late", "The Mirror registry: a disc of still black water that shows every newcomer their true reflection", "Narrator", [
                "Every intake ends at the Mirror registry: a basin of water so still it reads as stone. It shows each newcomer their reflection, and the registry clerks read something in it that they never explain.",
                "You lean over. The water shows the lanterns. The curtain. The clerk behind you.",
                "Then, half a second late, like a clerk thumbing through files to find your page... you.",
                "The registry clerk notices the delay and looks at you. Then the clerk writes a long note in a book that intake clerks are not supposed to have."
            ]), image: "/scenes/story/story-moonshadow-village-4-0.webp" },
            { ...storyPage("Line Five", "The canal steps outside, a sharp-eyed woman flipping a blank brass token", "Nyx", [
                "Hey. Over here. Try not to make it obvious.",
                "I'm Nyx. I run the stall over the dye canal. Your intake paper says the first test is in two nights, and it's lying to you. It's tonight.",
                "Nobody rings a bell, and nobody comes looking if you miss it. I missed mine, so I'd know.",
                "Yard behind the silk house, one bell after moonrise. Bring a weapon. You can owe me for this one."
            ]), image: "/scenes/story/story-moonshadow-village-4-0.webp", choices: [
                { text: "Go to the silk-house yard one bell after moonrise.", nextPage: 7 }
            ] },
            { ...storyPage("The Silent Yard", "The silk-house yard at moonrise, a veteran trainee unfolding from the shadows", "Narrator", [
                "The yard was built to be silent. The sand is raked to swallow footsteps, and cloth hangs on the walls to deaden echoes. Nobody outside hears what happens here.",
                "A veteran trainee waits at the far end of the yard. Their weapon is already drawn.",
                "There is no instructor. A few trainees watch from the silk-house windows, and Nyx has found a seat on the wall.",
                "The veteran doesn't bother with an introduction. Nyx puts away her token."
            ]), image: "/scenes/story/story-moonshadow-village-4-0.webp" },
        ], [
            { text: "Watch the veteran's feet before the first exchange.", conclusion: "You watch the veteran's feet shift through the sand. By the third exchange, you can recognize the step that precedes a lunge. You move to intercept the next one. On the wall, Nyx leans forward.", trait: "suspicious" },
            { text: "Let the veteran come within reach, then counter.", conclusion: "You stand still and let the veteran walk all the way in. They expected you to back up, and it costs them half a step. Then the blade comes.", trait: "reckless" },
            { text: "Fight where the watchers can see you. Make sure they remember your name.", conclusion: "You drive the veteran toward the center of the yard, where the watching trainees can see. The veteran notices the open windows too. They lower their stance and counter, determined to make you regret the choice.", trait: "ambitious" },
        ]),
        milestone("Moonshadow Village", 15, "The Sold Secret", "Veiled Hand Collector", "biomeShadow", [
            { ...storyPage("Inside a Locked Room", "Your quarters, door still bolted, a cipher scroll on the pillow", "Narrator", [
                "The door was bolted from inside. The window latch is unbroken. The dust on the sill is undisturbed, and you checked, because this village has already taught you to check.",
                "On your pillow lies a folded scroll written in a cipher once used by a disbanded spy network.",
                "You can make out a few phrases: village patrol routes, an outside buyer, regular payments. The last line asks for a meeting. You'll need help decoding the rest.",
                "The cipher is old, but there is a dealer on the dye canal who reads old things for a living."
            ]), image: "/scenes/story/story-moonshadow-village-15-1.webp" },
            { ...storyPage("The Money That Sits", "Nyx's stall over the dye canal, the scroll flat between you", "Nyx", [
                "Where did you get this? No, don't tell me yet. Let me read it first, so I know what I'm charging.",
                "All right. It says somebody sells our patrol routes and gate rotations every quarter, and the buyer's real. I've come across the payments.",
                "Here's what bothers me. Nobody spends them. I followed two of the accounts last season, and the money goes in and just sits there.",
                "So the sellers don't need it. I think the money's only there to make this look like an ordinary sale."
            ]), image: "/scenes/story/story-moonshadow-village-15-1.webp" },
            { ...storyPage("The Kage's Mercy", "The canal walk at midnight, Sable Nocturne feeding a lantern flame, alone", "Kage Sable Nocturne", [
                "Good evening. Walk with me, please. Your scroll can wait.",
                "You will have heard what people call me, and I'm afraid most of it is deserved.",
                "Years ago a merchant's daughter did something foolish. A man her family owed money to bought the proof, and he meant to read it out at her wedding. This afternoon I bought it from him. That is it, burning.",
                "She won't ever know. You may feel she had a right to, and I did think about it. Then I decided for her. That is most of what a Kage does."
            ]), image: "/scenes/story/story-moonshadow-village-15-1.webp" },
            { ...storyPage("The Doorway", "Your quarters again, and this time the doorway is occupied", "Veiled Hand Collector", [
                "You received our scroll. We watched you take it to the canal dealer.",
                "There was never going to be a meeting. We wanted to know who you would trust with a secret.",
                "Nyx has no license to read our records. Taking the scroll to her was an offense. You will be assessed for it.",
                "Stay where you are. This will be quicker if you cooperate."
            ]), image: "/scenes/story/story-moonshadow-village-15-1.webp" },
            { ...storyPage("Assessment", "The quarters, the Collector's veils drifting like ink in water", "Narrator", [
                "It advances without a sound.",
                "Outside the window, Nyx whispers: 'Veiled Hand. The tower hires them for work it won't admit to. Someone paid a lot to have you tested. Keep it away from your throat.'",
                "The Collector's veils spread across the doorway and seal the room shut.",
                "Assessment begins."
            ]), image: "/scenes/story/story-moonshadow-village-15-1.webp" },
        ], [
            { text: "Stand in the middle of the room and meet it head-on.", conclusion: "You step clear of the furniture. The Collector feints toward the window, then hesitates when you refuse to follow. You hold your ground as its veils spread for another attack.", trait: "honorable" },
            { text: "Use the lamp and the curtain against it.", conclusion: "You kill the lamp and pull down the curtain. The room is dark now, and you know its layout better than the Collector does. The Collector's first sweep cuts empty cloth. Its second finds your shoulder. Outside, Nyx whispers that the Collector is not used to people fighting back.", trait: "suspicious" },
            { text: "Break through it and take the fight into the open street.", conclusion: "You go through the veils and out the door, dragging the confrontation onto the canal walk where lanterns burn and windows watch. Several curtains open. The Collector flinches from the audience, then seals the street behind you. It has been seen now, and it comes at you faster.", trait: "ambitious" },
        ]),
        milestone("Moonshadow Village", 25, "Masks Beneath Masks", "Masked Auction Enforcer", "biomeShadow", [
            { ...storyPage("The Cellar Auction", "Under the whisper market: a lantern-lit cellar, lots on velvet, buyers in masks", "Nyx", [
                "Hood up, and look bored. I bribed the stair guard, but I only bribed him a little.",
                "Everything on velvet is a lot, and they sell them one at a time. Back when I moved contraband through here it was weapons, relics, the odd love letter.",
                "Tonight it's patrol schedules and people's medical records.",
                "And lot eleven is somebody's name and address. That's new, and I don't like new down here."
            ]), image: "/scenes/story/story-moonshadow-village-25-2.webp" },
            { ...storyPage("The Prepaid Buyer", "The cellar floor, an empty chair with a standing bid", "Nyx", [
                "See the empty chair with the lantern on it? Whoever pays for that seat bids one step above everybody else, on every lot, with no limit.",
                "Nobody likes everything in the room. You only buy it all when you don't much care what any one thing is.",
                "I know everyone who works this market, down to who waters the wine, and I can't tell you who's behind that chair.",
                "They're buying up the village, one file at a time."
            ]), image: "/scenes/story/story-moonshadow-village-25-2.webp", choices: [
                { text: "Ask Harrow to trace the account behind the empty chair.", nextPage: 2, requireTrait: "ms20-respected-the-unsworn" },
                { text: "Get closer to lot eleven before it sells.", nextPage: 3 }
            ] },
            { ...storyPage("The Appraiser's Trace", "The cellar's shadowed gallery, Harrow waiting", "Kite Harrow", [
                "Don't stare. I'm working.",
                "I traced the chair back through four brokers, and two of them are dead. The first account is stamped with a circle cut in quarters. I've seen that stamp in three other villages.",
                "The buyer already knows what's in these lots. That's why the auctioneer barely describes them.",
                "Nobody shops like that. You do it when you're counting what you already own. I can't tell you what they want it for."
            ]), image: "/scenes/story/story-moonshadow-village-25-2.webp", choices: [
                { text: "Watch lot eleven go up for sale.", nextPage: 3 }
            ] },
            { ...storyPage("No White Invitation", "The cellar floor, the auctioneer's hand pausing, every mask turning", "Narrator", [
                "Lot eleven rises on its velvet: one person's name and address, and under it the lowest price the house will take.",
                "The stair guard signals to the auctioneer, pointing at you. The auctioneer stops with one hand over the lot.",
                "'The house notes,' the auctioneer says smoothly, 'a guest without a white invitation.'",
                "The buyers turn to look. An armored Enforcer steps away from the wall. Nyx swears and glances at the stair, then stays beside you."
            ]), image: "/scenes/story/story-moonshadow-village-25-2.webp" },
            { ...storyPage("The House Rules", "The cellar, the Masked Auction Enforcer rolling its shoulders", "Nyx", [
                "That's the Enforcer. It works for the house, and it isn't going to let us stroll out.",
                "There's a stamp on that chair's payment slip. From here it looks like a circle cut in quarters. If you get near it, copy it down exactly, and I can trace it once we're out.",
                "They're about to sell lot eleven. I'll go for the name. You keep that thing busy."
            ]), image: "/scenes/story/story-moonshadow-village-25-2.webp" },
        ], [
            { text: "Distract the Enforcer while Nyx steals the file for lot eleven.", conclusion: "You draw the Enforcer to the center of the floor. While every mask follows its first charge, Nyx slips toward lot eleven. The auctioneer sees her and orders the doors barred. The Enforcer turns to cut her off, and you step in front of it. She needs a few more seconds.", trait: "suspicious" },
            { text: "Stand on the auction table and say what's being sold, mask off.", conclusion: "You pull off your mask and say what's on the velvet: patrol schedules, medical records, a person's name and address. Several bidders hurry out, holding their masks on. The sellers bar the doors behind them. Everyone left has paid a deposit and wants it back, so they crowd in behind the Enforcer. It comes for you in front of all of them.", trait: "honorable" },
            { text: "Throw the Enforcer into the empty chair. Let the circle's account pay for the damage.", conclusion: "You drive the Enforcer toward the empty chair. The auctioneer screams at it to protect the seat, and the masked buyers scramble off the floor before anyone asks them to pay for the damage. The Enforcer plants itself between you and the lantern. You'll have to go through it to get near that chair.", trait: "reckless" },
        ]),
        milestone("Moonshadow Village", 35, "The Hollow Moon Contract", "Contract-Bound Shadow", "biomeShadow", [
            { ...storyPage("The Bleeding Page", "A safe room over the canal, a contract that darkens in moonlight", "Nyx", [
                "Lot eleven was a ferryman's daughter. I've told her to go and stay with somebody. And there was a second page pinned behind it, so I took that too. Read it over here, under the moon.",
                "By lamplight it's a shopping list. The real writing only comes up in moonlight, which is either clever or showing off.",
                "It's a contract, and Sable Nocturne's the one paying. She's paying for everyone on this list to disappear.",
                "I know a few of them. They're good, people listen to them, and any one of them could have her seat someday."
            ]), image: "/scenes/story/story-moonshadow-village-35-3.webp", choices: [
                { text: "Tell Nyx about the stone that opened when someone watched you say no.", nextPage: 1, requireTrait: "rd34-kept-my-no" },
                { text: "Ask who Sable is paying.", nextPage: 2 }
            ] },
            { ...storyPage("The Kept No", "The safe room, the contract pinned under a lamp it doesn't like", "Nyx", [
                "A stone opened because somebody saw you say no? Where was that? No, later. Tell me later.",
                "This thing works the other way round. If you don't say no, it counts that as a yes.",
                "And see how the ink moves? Everybody on this list is half caught already, and nobody's told them.",
                "If we destroy the page they might come loose. Might."
            ]), image: "/scenes/story/story-moonshadow-village-35-3.webp", choices: [
                { text: "Look at the lamp's bending light.", nextPage: 2 }
            ] },
            { ...storyPage("The Counterparty", "The safe room, the lamp's light bending toward the wall like a bow", "Hollow Moon", [
                "We have read that page too. The brokers here call this voice the Hollow Moon. We speak for the empty chair at the auction.",
                "We are not collecting anything from you tonight. This is a warning.",
                "Kage Sable put her seal on that list, and she is late paying us. The warning is for her as well.",
                "You are a separate matter. Our records cannot explain you. Part of your history was sold before you came to Moonshadow, and the page that says who sold it is missing. Find it. Until then, even we do not know where to file you."
            ]), image: "/scenes/story/story-moonshadow-village-35-3.webp" },
            { ...storyPage("The Contract's Guard", "The safe room, a shadow detaching from the contract itself", "Nyx", [
                "Somebody sold part of your history? We're going to talk about that. First we deal with whatever's climbing out of the paper.",
                "It's tied to the page. Its whole job is keeping that contract in one piece.",
                "If you break it, maybe those people go free, or maybe we just lose the proof. If we keep the page whole, I can find out who wrote it. I don't know which is right, or I'd be charging you for it.",
                "Lamp's going. Pick one."
            ]), image: "/scenes/story/story-moonshadow-village-35-3.webp" },
        ], [
            { text: "Study the binding as you break it, and learn whose hand wrote it.", conclusion: "Each time the guard moves, a line of writing flares on the page. You watch for a pattern while Nyx copies the marks. There is a quartered circle beside every name. The guard turns on her before she reaches the last line.", trait: "suspicious" },
            { text: "Destroy the contract and try to free everyone on the list.", conclusion: "You go past the shadow, straight for the page. Every name on it flares at once. Nyx snatches up a pen to copy them before the paper burns. The shadow folds itself around the contract, and you'll have to get through it before anyone goes free.", trait: "honorable" },
            { text: "Keep the page whole. A contract with her name on it is leverage.", conclusion: "You slide a case under the page without tearing Sable's seal. The shadow clamps both hands over it. Nyx points out that as long as the paper is safe, the people on it aren't. You'll have to beat the guard without wrecking what it guards.", trait: "ambitious" },
        ]),
        milestone("Moonshadow Village", 50, "Jonin of the Hidden Knife", "Jonin Trial: Mirror Assassin", "biomeShadow", [
            { ...storyPage("The Mirrored Chamber", "The tower's mirrored chamber, a hundred reflections, one Kage", "Kage Sable Nocturne", [
                "Come in, please. You may ignore the mirrors.",
                "I know about the cellar and the contract, and the thing that spoke to you out of the lamp. Yes, that was my seal. I wanted those people gone before one of them wanted my chair. No one has come for them since you fought that shadow, so you may consider them yours.",
                "I could have you killed. I have decided to promote you. Kneel.",
                "The rank is real, and so is the assignment that comes with it. You should assume I am keeping you close because I don't trust you. It will save us both some time."
            ]), image: "/scenes/story/story-moonshadow-village-50-4.webp", choices: [
                { text: "Ask what she did with your report on the confession booths.", nextPage: 1, requireTrait: "ms42-reported-the-booths" },
                { text: "Take the errand and read it later.", nextPage: 2 }
            ] },
            { ...storyPage("The Report She Kept", "The mirrored chamber, Sable drawing one page from her sleeve", "Kage Sable Nocturne", [
                "I have it here. The watch sent it up to the tower the same night you signed it, and the tower sent it to me.",
                "Someone complains about the booths every few years. They tell me they were frightened, and I believe them, and that is as far as it goes.",
                "You followed the pipe. You found out where it all goes.",
                "So you may have the rank, and I may have you where I can see you."
            ]), image: "/scenes/story/story-moonshadow-village-50-4.webp", choices: [
                { text: "Step out into the corridor.", nextPage: 2 }
            ] },
            { ...storyPage("Collateral That Reports", "The tower corridor, Nyx leaning where the guards pretend not to see her", "Nyx", [
                "Jonin. Well, that was quick. Do I bow, or do I just start charging you more?",
                "It means the tower writes down everything you do now, so be careful what you say. Around me too.",
                "I had a badge once. It took me a month to work out it was mostly there so they could find me.",
                "Read that assignment twice. They start you on small errands to see what you'll do when it's a big one."
            ]), image: "/scenes/story/story-moonshadow-village-50-4.webp", choices: [
                { text: "Go down to the trial floor.", nextPage: 3 }
            ] },
            { ...storyPage("The Mirror Assassin", "The trial floor beneath the chamber, your own reflection stepping out of the glass", "Kage Sable Nocturne", [
                "Every Moonshadow Jonin takes this trial, so please don't feel singled out.",
                "The Mirror lends the fighter your face. How it fights is its own affair. You won't see your own jutsu coming back at you, so watch what it does and never mind who it looks like.",
                "I was told your reflection came late at intake. I should like to see what you do with this one. Begin when you're ready."
            ]), image: "/scenes/story/story-moonshadow-village-50-4.webp" },
        ], [
            { text: "Fight it to a standstill, then claim the trial's result as yours.", conclusion: "You tell Sable that the trial's result belongs to whoever wins it. She almost smiles. The reflection drops low to guard itself. Beside the floor, a registry clerk waits with a brush, ready to record the result once one of you yields.", trait: "ambitious" },
            { text: "Study its stance. Find out how it fights before you commit.", conclusion: "You circle and let the reflection settle into its stance. It puts its weight on the left foot, which you never do. Sable gets tired of waiting and orders it forward.", trait: "suspicious" },
            { text: "Refuse to fight yourself. Stand still and let it choose.", conclusion: "You lower your weapon. The reflection follows half a beat later. Sable orders it to attack, and it raises its blade again. You have a moment to brace before it reaches you.", trait: "honorable" },
        ]),
        milestone("Moonshadow Village", 65, "Mission to Kill a Witness", "Veiled Hand Executioner", "biomeShadow", [
            { ...storyPage("The Unwritten Order", "The tower's night office, an errand delivered as a whisper, nothing on paper", "Narrator", [
                "Nobody hands you the order. A night clerk repeats something a runner told him, so that later everyone can say they misheard. There is no seal and nothing on paper. This is what the small errands were for.",
                "The order says a shrine witness on the eastern canal has been copying names, and the witness dies tonight. You, the Jonin of the Hidden Knife, are to handle it personally. Officially, the tower never asked.",
                "If the killing comes out, you have nothing to show anyone, and the blame is yours.",
                "The shrine on the eastern canal keeps its lamps low."
            ]), image: "/scenes/story/story-moonshadow-village-65-5.webp" },
            { ...storyPage("The Copied Names", "The canal shrine, an old keeper laying pages flat with shaking hands", "Shrine Witness", [
                "You're the one they sent. Sit down, would you, and read these before you decide what to do with me.",
                "There are three hundred eleven names there, going back forty years. The booth records mark every one of them as sold. For most, that's where the record stops. Some of them could still be alive. One of them I know is.",
                "Their families think they walked out. I copied the names so nobody could burn the originals and say there never were any.",
                "Go to the third page. I think it's why they sent you and not somebody they trust."
            ]), image: "/scenes/story/story-moonshadow-village-65-5.webp", choices: [
                { text: "Read the third page.", nextPage: 2 }
            ] },
            { ...storyPage("The Third Page", "The shrine, one page under the low lamp", "Narrator", [
                "The third page is the oldest. The names on it are children.",
                "Halfway down, one entry is circled, copied exactly from the original, signature and all. It records a girl who was nine when she signed away her own true name. The price is written as 'one winter's food.'",
                "The buyer is marked with a quartered circle. Someone has paid a storage fee on her name every quarter for forty years.",
                "Beside the sale, a later entry gives the day name she uses now: Nyx. The witness confirms the stall's address. It is the woman you know.",
                "Nyx told you once that she sold something in a bad winter and could never buy it back. You are holding the receipt."
            ]), image: "/scenes/story/story-moonshadow-village-65-5.webp", choices: [
                { text: "Take Nyx's page. Whatever else happens tonight, it leaves with you.", nextPage: 3, trait: "ms65-saved-the-file" },
                { text: "Send the page to Nyx tonight, unsigned. She should be the first to hold it.", nextPage: 3, trait: "ms65-gave-nyx-the-file" },
                { text: "Take nothing. Leave the witness's copies whole and hidden.", nextPage: 3, trait: "ms65-resealed-the-crate" }
            ] },
            { ...storyPage("The Second Knife", "The shrine door, a second figure arriving with excellent manners", "Veil Adaza", [
                "Evening. Veil Adaza. The tower prefers its agents nameless, but I was brought up to introduce myself.",
                "I was given the same order you were, same witness, same night. I believe we're both being tested.",
                "If you hesitate, I'm to finish the job. If I hesitate as well, there's an Executioner behind me for the pair of us. So what would you like to do?"
            ]), image: "/scenes/story/story-moonshadow-village-65-5.webp", choices: [
                { text: "\"I've stood between bolts and the chained before. I'm doing it again.\"", nextPage: 4, requireTrait: "rd52-shielded-the-line" },
                { text: "Take your stance in the shrine door.", nextPage: 4 }
            ] },
            { ...storyPage("The Executioner's Patience", "The shrine yard, the Veiled Hand Executioner unfolding from the dark", "Veil Adaza", [
                "I was rather hoping you'd pick the door.",
                "She's still writing in there. The tower means to keep the only copy of those names, and it wants to know whether we do as we're told.",
                "I did try talking to the Executioner on the way over. It isn't a talker.",
                "Here it comes."
            ]), image: "/scenes/story/story-moonshadow-village-65-5.webp" },
        ], [
            { text: "Stand between the Executioner and the shrine so the copying can go on.", conclusion: "You take the shrine door while the keeper keeps copying. Adaza plants herself beside you and states, for her report, that the tower ordered a witness killed without putting it on paper. The Executioner has no concern for the report. It advances, and the two of you meet it before it reaches the lamp.", trait: "merciful" },
            { text: "Expose the order. Shout it to the whole canal.", conclusion: "You shout the tower's order across the canal. Windows open, and people gather on the opposite bank. Adaza steps in front of the shrine keeper. The Executioner turns toward your voice and attacks.", trait: "reckless" },
            { text: "Let Adaza engage first. Read the Executioner's contract as it fights.", conclusion: "As Adaza holds it off, you read the script flashing along the Executioner's seal. You call out the phrase that ends its assignment. It pauses, but a fresh order burns across the seal and sends it forward again. Adaza reaches your side. 'It bought us a breath. Ready?'", trait: "suspicious" },
        ]),
        milestone("Moonshadow Village", 75, "Nyx Chooses a Side", "Shadow Network Hunter", "biomeShadow", [
            { ...storyPage("The Red Moon Ledger", "A rooftop over the whisper market, red moon, Nyx's ledger open to a page of shame", "Nyx", [
                "Sit down. Have a drink. You'll want something in your hand for this.",
                "Six months ago, the people with the quartered circle wanted to buy news of you. Hollow Gate, the tower calls them. I said yes.",
                "I sold them rubbish. Fake routines, debts you don't have, places you've never been. First lies this stall ever sold, and they paid full price every time.",
                "It took me too long to see why. They didn't care if any of it was true. They wanted me in the habit of selling you. I'm sorry."
            ]), image: "/scenes/story/story-moonshadow-village-75-6.webp" },
            { ...storyPage("The Free Envelope", "The rooftop, one envelope on the tiles between you, unpriced", "Nyx", [
                "In that envelope is the name of Hollow Gate's agent in the tower, which room they use, and what time their letters come.",
                "It's worth more than everything I own, and that's counting the good stool.",
                "Take it. No charge. You don't have to trust me, just take it.",
                "And I've stopped keeping a file on you. I thought you should hear that from me."
            ]), image: "/scenes/story/story-moonshadow-village-75-6.webp", choices: [
                { text: "\"The Sage showed me a network under all four villages. Is this the same thing?\"", nextPage: 2, requireTrait: "rd74-bound-the-lattice" },
                { text: "Take the envelope, but tell her sorry doesn't cover it.", nextPage: 3 },
                { text: "Ask her how sure she is about the room and the hours.", nextPage: 3 }
            ] },
            { ...storyPage("Naming It", "The rooftop, the red moon deepening", "Nyx", [
                "He'd have called it a lattice. That's the old name. The tower says Hollow Gate, and it's the same machine.",
                "It feeds off all four villages, and there's somebody in every tower who answers its letters.",
                "Ours is in that envelope.",
                "There, I've said it out loud. I can't very well go back to pretending this is business."
            ]), image: "/scenes/story/story-moonshadow-village-75-6.webp", choices: [
                { text: "Look up at the bending moonlight.", nextPage: 3 }
            ] },
            { ...storyPage("The Lecture", "The rooftop, the red moonlight pooling into a standing shape", "Hollow Moon", [
                "The one we cannot file, and the dealer who broke her terms, on the same roof. That is convenient.",
                "We knew your reports were false, Nyx. It did not matter. You signed for the money, and that kept your account open.",
                "Tonight you gave away something true and asked nothing for it. Hollow Gate has no way to record that.",
                "So the Hunter will take it back."
            ]), image: "/scenes/story/story-moonshadow-village-75-6.webp" },
            { ...storyPage("The Shadow Network Hunter", "The rooftop, shapes rising from every drain and gutter the market owns", "Nyx", [
                "That's the Hunter. I was really hoping they'd send a letter.",
                "It doesn't kill you. It takes you back and cuts out whatever made you say no. I've met people afterwards. They're very polite.",
                "And no, I'm not taking the envelope back, so don't even try.",
                "Back to back. Don't let it get a hand on either of us."
            ]), image: "/scenes/story/story-moonshadow-village-75-6.webp" },
        ], [
            { text: "Study how the Hunter binds its target. Look for a way to break its grip.", conclusion: "Back to back with Nyx, you watch the Hunter build its grip from her old sales receipts. It falters at the envelope she gave away, because there is no price on it to hold. Then it comes on anyway, but Nyx has seen the gap. 'Good,' she says, breathing hard. 'Now hit it there.'", trait: "suspicious" },
            { text: "Stay at Nyx's side. Keep the Hunter away from her.", conclusion: "You put your shoulder against Nyx's and stay there. The Hunter circles, looking for something either of you still owes it, and finds nothing it can use. So it comes straight on and drives you both back to the roof edge. It holds out an envelope to Nyx and she knocks it aside. Neither of you looks away from the next rush.", trait: "honorable" },
            { text: "Offer the Hollow Moon a deal: call off the Hunter, and you keep the agent's name quiet.", conclusion: "You shout your offer over the Hunter's shoulder: call it off, and the envelope's name stays private one more season. The moonlight pauses long enough to log the terms, then marks them PENDING SETTLEMENT. The Hunter closes again. Nyx swears once. 'You opened an account. Try living long enough to dispute it.'", trait: "ambitious" },
        ]),
        milestone("Moonshadow Village", 85, "The Kage Owns Every Secret", "Veiled Hand Grandmaster", "biomeShadow", [
            { ...storyPage("The Night of Open Files", "The whisper market at dawn, forty years of intake dumped on every doorstep", "Narrator", [
                "It happens in one night. Every original file on the archive shelves is unsealed and returned to the person it describes. Files turn up on doorsteps and stall counters, and one is slid under the shrine door. The Mirror still has its copies, but every sheet of paper goes home at once.",
                "Arguments break out in homes along the canal, and two houses burn. Three brokers flee before the fish carts arrive. A moneylender weeps over his file on the steps while people hurry past, clutching their own.",
                "Not one packet has gone to the wrong door."
            ]), image: "/scenes/story/story-moonshadow-village-85-7.webp" },
            { ...storyPage("The Controlled Burn", "Nyx's stall, shutters up, her own returned file unopened on the counter", "Nyx", [
                "Mine came too. It was Sable. She put every courier the tower has on the street and sent all the paper home in one night.",
                "Hollow Gate is taking the Mirror, that's why. The notice came at midnight. And the agent I named for you has cleared out their desk, so I believe it.",
                "So the paper's safe and the copies aren't. She hasn't touched those.",
                "That's my file, there. Forty years I've wanted it, and all morning I've been finding other things to dust."
            ]), image: "/scenes/story/story-moonshadow-village-85-7.webp", choices: [
                { text: "Harrow owes you for the Mirror job. Ask her what the buyer wanted.", nextPage: 2, requireTrait: "ms80-pulled-her-back" },
                { text: "Climb to the tower before the transfer lands.", nextPage: 3 }
            ] },
            { ...storyPage("The Buyer's Name", "The stall's back room, Harrow arriving with her collar up and her license folded away", "Kite Harrow", [
                "You kept me off the Mirror job, so this one's free. Don't spread that around.",
                "You know it's Hollow Gate. What you don't know is what they asked me. Not once did they ask what any of the secrets said. They asked how much the glass could hold, and how long it keeps a copy.",
                "It's the same in the other three villages. They don't care what's in the jar. They want the jar.",
                "Sable knows that by now. Get up to the tower before they collect."
            ]), image: "/scenes/story/story-moonshadow-village-85-7.webp", choices: [
                { text: "Climb the tower.", nextPage: 3 }
            ] },
            { ...storyPage("The Empty Archive", "The tower archive, stripped to bare shelves, Sable alone in the wreck of her life's work", "Kage Sable Nocturne", [
                "Do come in. There is nothing left to knock over. I have sent the files home, all of them.",
                "While they were being packed I found the quartered circle on every record, underneath my own seal. I knew Hollow Gate had its share of the Mirror. I thought the paper, at least, was my own collection. I have been looking after it for them.",
                "Sending the paper home hasn't stopped them. They are due tonight, for the Mirror. The tank has a copy of everything the booths ever heard, and whoever owns the copy has a claim on the person.",
                "This is the founding lease. It lets us keep the Mirror as long as Hollow Gate gets its share. The founders were meant to sign the first line, and nobody did. I renewed it regardless.",
                "I won't break that tank until you can show me how people live through what is in it."
            ]), image: "/scenes/story/story-moonshadow-village-85-7.webp", choices: [
                { text: "Take the founding lease with you. The line nobody ever signed is evidence too.", nextPage: 4, trait: "ms85-copied-the-blank-line" },
                { text: "Leave the lease. Promise her proof that people can take their records back safely.", nextPage: 4 }
            ] },
            { ...storyPage("The Veiled Hand Grandmaster", "The tower stair, the eldest Veiled Hand unfolding from the shadows it taught", "Narrator", [
                "The Grandmaster of the Veiled Hand has outlasted several Kages and everyone who tried to replace it. It does not much mind who sits in the tower.",
                "Below, people are reading the files the tower sent home. Above, Hollow Gate is getting ready to take the Mirror.",
                "The Grandmaster's oldest order is that nobody reaches the Mirror unless the registry has put a price on them.",
                "The registry has never managed to price you. The Grandmaster steps down into the middle of the stair and draws."
            ]), image: "/scenes/story/story-moonshadow-village-85-7.webp" },
        ], [
            { text: "Go down to the street and protect the families reading their returned files.", conclusion: "You return to the street and stand between the families and the brokers trying to seize their files. The Grandmaster follows you down. You tell the families to get indoors as it advances.", trait: "loyal" },
            { text: "Go through the Grandmaster now. The Mirror doesn't change hands tonight.", conclusion: "You take the tower stairs two at a time. The Grandmaster gives no warning and no speech. It simply blocks the landing. Above it a bell starts to ring for the handover. If you want to reach the Mirror in time, you have to go through it now.", trait: "reckless" },
            { text: "Use the unsigned lease against it. Nobody ever agreed to this.", conclusion: "You tell it what the founding lease says. Hollow Gate can't collect until the founders have signed, and that line is still empty. The Grandmaster has guarded this arrangement all its life, and it does not argue the point. It comes down the stair to stop you saying it to anyone else.", trait: "suspicious" },
        ]),
        milestone("Moonshadow Village", 100, "The Moon Belongs to No One", "Kage Sable Nocturne, Hollow Moon Sovereign", "biomeShadow", [
            { ...storyPage("The Black Moon", "The tower summit stair, the moon overhead gone black as the Mirror", "Narrator", [
                "The moon goes black at dusk, and nobody in the market needs it explained. This is the night Hollow Gate said it would come for the Mirror, and its money is already waiting at the top of the tower.",
                "The village does not follow you up the tower. People stay home with every lamp lit and place their returned files in the windows, where Sable can see them.",
                "The shrine keeper and a moneylender climb with you, carrying their records.",
                "On the last step somebody has left a cup of canal tea, still warm, with a note under it: 'For your throat. You'll need it. N.' Nyx is four paces away at the chamber door, pretending she has never seen it before.",
                "The Mirror chamber stands open. At intake, your reflection came half a second late."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp" },
            { ...storyPage("At the Chamber Door", "The summit door, Nyx with her returned file tucked unopened in her coat", "Nyx", [
                "Sable wants you in there first, so I'll be right here by the door. Shout if you need me.",
                "I brought the file she sent home. I still haven't opened it. I'd like us both to get through tonight, and then I'll think about it.",
                "Hollow Gate had its hooks in her long before she had hers in us. I'm not making excuses for her. I just keep thinking about it.",
                "Go on. And come back, because you owe me for the tea."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "Enter the Mirror chamber.", nextPage: 2 }
            ] },
            { ...storyPage("The Woman and the Tank", "The Mirror chamber, the black glass vast and still, Sable's shadow no longer matching her", "Kage Sable Nocturne", [
                "There you are. Good.",
                "The Mirror keeps a copy of every name, confession and favor this village ever trusted to it. Each copy is a claim on the person it came from. Tonight Hollow Gate comes to collect them.",
                "My shadow stopped matching me in the spring. It is collecting from me as well, you see. The brokers have begun calling me the Hollow Moon, as if I were the one asking. Please don't feel sorry for me. I renewed that lease every quarter.",
                "If you have something to say to me, I would like to hear it now."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "Show her the lease breach.", nextPage: 17, requireTrait: "ms85-copied-the-blank-line" },
                { text: "Ask why Sable allowed people to buy access to private records.", nextPage: 18, requireTrait: "ms58-took-the-shelf", forbidTrait: "ms85-copied-the-blank-line" },
                { text: "Ask what Sable made of your refusal to register a night name.", nextPage: 21, requireTrait: "ms70-night-name-refused" },
                { text: "Ask why the village claimed ownership of names people chose for themselves.", nextPage: 22, requireTrait: "ms70-night-name-claimed" },
                { text: "Ask whether Sable understood why you chose a name to protect someone else.", nextPage: 23, requireTrait: "ms70-night-name-guardian" },
                { text: "Ask about the people who challenged her before you.", nextPage: 24 }
            ] },
            { ...storyPage("The Better Truth", "The Mirror chamber, the Returning's receipts fanned on the black glass", "Kage Sable Nocturne", [
                "Let me see those.",
                "Eleven files, and every owner agreed to have theirs back. Yes, I read the reports.",
                "One week without a killing does not make the market safe. How many people were threatened afterward? How many returns were staged?",
                "Show me the rest."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "\"Eleven people took their files home in front of the whole market, and nothing burned.\"", nextPage: 4, requireTrait: "ms88-open-returns" },
                { text: "Lay the sealed receipts on the glass and read her every countersigned line.", nextPage: 5, requireTrait: "ms88-sealed-receipts" },
                { text: "\"Your own booth clerks watched the queue. Ask them what they charge to hold a file now.\"", nextPage: 6, requireTrait: "ms88-baited-the-market" },
                { text: "Show her Nyx's childhood bill of sale.", nextPage: 7 }
            ] },
            { ...storyPage("What the Market Saw", "The chamber, the black glass showing the market's lanterns far below", "Kage Sable Nocturne", [
                "All eleven, out in the open?",
                "My people looked for a killing they could tie to those returns. I had them look three times.",
                "And now the market has seen it done. People will go on doing it whether I allow it or not."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "Watch the glass.", nextPage: 8 }
            ] },
            { ...storyPage("The Countersigned Receipts", "The chamber, receipts flat on the glass, her finger moving line to line", "Kage Sable Nocturne", [
                "Give them to me.",
                "The owner confirms it, a witness signs, eleven times over. The shrine witness. The moneylender. And Iro?",
                "Signatures can be bought. But I know three of these hands, and nobody bought them.",
                "Very well. They're genuine."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "Watch the glass.", nextPage: 8 }
            ] },
            { ...storyPage("The Market's Own Arithmetic", "The chamber, a booth's price-slate held up to the glass", "Kage Sable Nocturne", [
                "I saw the new prices at dusk. I'm afraid I had two clerks punished, because I thought they had forged the slates.",
                "They hadn't. Every booth had worked it out for itself. People who hand a file back are left alone, and holding on to one is getting dangerous.",
                "So the market has gone on without me."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "Watch the glass.", nextPage: 8 }
            ] },
            { ...storyPage("The Unopened File", "The chamber, one file on the black glass, still closed", "Kage Sable Nocturne", [
                "That is Nyx's bill of sale. She was nine, and she sold her name for food.",
                "I sent her file home with all the others. I knew the shrine had been copying names. I didn't know hers was one of them.",
                "I am not sure what you think it proves.",
                "She wants the sale itself undone, I suppose. Sending the paper home never did that."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "Watch the glass.", nextPage: 8 }
            ] },
            { ...storyPage("The Names in the Glass", "The Mirror chamber, the receipts against the tank, the reflection changing", "Narrator", [
                "The receipts change the black glass. Sable's reflection fades, and the names on the signatures rise into its place.",
                "A single clear line crosses the tank, and a voice follows it, level and old. OWNERS VERIFIED. RETURN CHAIN WITNESSED. CONSENT CONFIRMED. NO HOLDER REQUIRED.",
                "'The First Reflection,' Sable says. 'It is the first rule the Mirror was given, before Hollow Gate added its own. Hear what someone trusts you with, and then let it go. We kept the part about hearing.'",
                "She waits for the glass to say something else. It doesn't."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "Wait for the glass to settle.", nextPage: 12 }
            ] },
            { ...storyPage("Her Own Name", "The chamber door opening, Nyx crossing the black glass floor", "Nyx", [
                "%name, budge over. This bit's mine.",
                "Sable, you know what I'm called now. You've also got a record of the name I sold when I was nine, because I was hungry.",
                "My name is Nerissa Vale. My mother chose it, and I'm keeping it.",
                "That's it. I had a longer version, but that's it."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "Stand beside her and watch the glass.", nextPage: 10, trait: "ms100-nyx-named-herself" }
            ] },
            { ...storyPage("The Oldest Rule Answers", "The Mirror chamber, one clear line crossing the black tank from end to end", "Narrator", [
                "The glass stays still for two breaths. Then it ripples. The ripple is not the Hollow Moon's red. It is a single clear line, crossing the black tank from one end to the other.",
                "A voice follows the line, level and old, from a place in the glass no drain reaches. NAME SPOKEN BY OWNER. WITNESSED. NOT SURRENDERED. NOT FOR SALE.",
                "A second ripple follows. NO HOLDER REQUIRED.",
                "For the first time tonight, Sable Nocturne takes a step back from her own Mirror."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "Turn to Sable.", nextPage: 11 }
            ] },
            { ...storyPage("The Tank Hears a Name", "The chamber, the Mirror's stillness broken by one slow ripple", "Kage Sable Nocturne", [
                "Nerissa Vale. Yes. I know that name.",
                "I have never heard that voice before tonight, but I know what it is. The oldest plans call it the First Reflection. I took it for something ceremonial.",
                "It was the first rule the Mirror was given. Hear what someone trusts you with, make sure it is theirs, and let it go. Hollow Gate put in the part where we keep a copy and call it ours.",
                "I read those plans years ago. I kept the copies anyway."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "Wait for her to go on.", nextPage: 12 }
            ] },
            { ...storyPage("Unlisted", "The Mirror chamber, Sable's shadow finishing its departure", "Kage Sable Nocturne", [
                "I seem to have nothing left to bargain with.",
                "But I can't let you open it. I am sorry. You will have to make me."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "Demand an explanation for keeping Nyx's name after learning how it was sold.", nextPage: 20, requireTrait: "ms88-better-truth-carried" },
                { text: "Let Iro read the buyer's manifest.", nextPage: 16, requireTrait: "ms92-witness-present", trait: "ms100-iro-testified" },
                { text: "\"People get to decide what happens to their own records, whether you like it or not.\"", nextPage: 25 }
            ] },
            { ...storyPage("Returns Without Names", "The chamber, the figures for eleven returns laid out on the black glass", "Kage Sable Nocturne", [
                "Eleven returns and no violence tied to them. I had the figures checked three times.",
                "I believe them. But eleven willing people is one street. It isn't a village.",
                "I am sorry. I won't open a four-hundred-year-old tank because one street behaved itself."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "Let Iro read the buyer's manifest.", nextPage: 16, requireTrait: "ms92-witness-present", trait: "ms100-iro-testified" },
                { text: "Tell her you're not leaving.", nextPage: 25 }
            ] },
            { ...storyPage("The File in Your Coat", "Nyx's file in Sable's hands, hers to weigh, unopened", "Kage Sable Nocturne", [
                "This is Nyx's bill of sale, copied out down to her signature. And it was still in your coat.",
                "You saved it and told yourself you were keeping it safe.",
                "That's what I told myself about the whole archive.",
                "Give it back to her. Then tell me how different you are."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "Take the file back from her, gently.", nextPage: 15 }
            ] },
            { ...storyPage("From the Door", "The chamber threshold, Nyx one step inside, not crossing the black glass", "Nyx", [
                "That was mean.",
                "Accurate, which is worse. Hand that page back when we're down the stairs, would you? I don't like it this high up."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "Let Iro read the buyer's manifest.", nextPage: 16, requireTrait: "ms92-witness-present", trait: "ms100-iro-testified" },
                { text: "Turn back to Sable.", nextPage: 25 }
            ] },
            { ...storyPage("Iro Reads the Manifest", "The chamber stair, Iro arriving with the buyer's manifest", "Shade Master Iro", [
                "No, leave that with me, please. I'd like to hand it to her myself.",
                "Sable, my dear, this is the manifest, the buyer's list of everything in the Mirror. They sent it to me to check the spelling.",
                "I'm on line four hundred and six. My accounts are on another page. That line is me.",
                "Forty years I thought I was one of the merchants, and it turns out I was on the shelf with everybody else. So you'll forgive me if I stop helping you guard it."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "Let Iro set the manifest beside the glass.", nextPage: 25 }
            ] },
            { ...storyPage("The Blank Line", "The Mirror chamber, the founding lease unrolled on the black glass, nearly as old as the tank", "Kage Sable Nocturne", [
                "The founding lease. The founders were meant to sign it, just there, and they never did.",
                "I noticed that in my first year as Kage.",
                "If I had said so then, perhaps we would have owed Hollow Gate nothing. I was frightened of what they would do. So I renewed it, every quarter, for forty years.",
                "The founders never agreed to this. I'm afraid I did."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "Ask why Sable allowed people to buy access to private records.", nextPage: 18, requireTrait: "ms58-took-the-shelf" },
                { text: "Ask about the people who challenged her before you.", nextPage: 24 }
            ] },
            { ...storyPage("The Shelf You Bought", "The Mirror chamber, the market's lanterns far below", "Kage Sable Nocturne", [
                "So Iro sold you a shelf of records. That gave you access to other people's files. He always did know how to make a trap look private.",
                "Did you ever open one just because you could? Take your time. I know what the honest answer costs.",
                "I did, in my first week. I told myself it was to keep people safe."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "Ask about the people who challenged her before you.", nextPage: 24 }
            ] },
            { ...storyPage("One File Burned", "The Mirror chamber, the market's lanterns far below", "Kage Sable Nocturne", [
                "My clerks called it waste when you burned your file. I agreed with them for about an hour.",
                "Then I found I couldn't stop thinking about it. You gave up everything that file could have told you, and you look as if you slept well.",
                "Mine has been in a drawer for forty years. I have never so much as singed a corner."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "Ask about the people who challenged her before you.", nextPage: 24 }
            ] },
            { ...storyPage("Read Every Winter", "The Mirror chamber, Nyx's bill of sale on the black glass", "Kage Sable Nocturne", [
                "I found her file in my first year. The name on the front is Nerissa Vale.",
                "I could have returned it. I told myself the file proved how the whole system worked. The truth is I was afraid one return would start the rest.",
                "Tell her I read it every winter and still kept it. She should hear that tonight."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "Let Iro read the buyer's manifest.", nextPage: 16, requireTrait: "ms92-witness-present", trait: "ms100-iro-testified" },
                { text: "\"People get to decide what happens to their own records, whether you like it or not.\"", nextPage: 25 }
            ] },
            { ...storyPage("The Refused Line", "The Mirror chamber, the market's lanterns far below", "Kage Sable Nocturne", [
                "You wouldn't write one. My clerks wanted to put it down as an oversight.",
                "I told them to look at the page again. It was the tidiest refusal I have ever been sent."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "Ask Sable what she thought when you destroyed your own file.", nextPage: 19, requireTrait: "ms70-burned-the-file" },
                { text: "Ask about the people who challenged her before you.", nextPage: 24 }
            ] },
            { ...storyPage("A Name of Your Own", "The Mirror chamber, the market's lanterns far below", "Kage Sable Nocturne", [
                "Because I was taught that a name nobody holds is a name nobody protects. I have said that to children.",
                "Then you wrote one down for yourself, and kept it, and nothing dreadful happened to you."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "Ask Sable what she thought when you destroyed your own file.", nextPage: 19, requireTrait: "ms70-burned-the-file" },
                { text: "Ask about the people who challenged her before you.", nextPage: 24 }
            ] },
            { ...storyPage("A Name for Someone Else", "The Mirror chamber, the market's lanterns far below", "Kage Sable Nocturne", [
                "No, not at first. The Mirror didn't either. It sent the page back to my clerks four times, asking whose file it belonged in.",
                "In the end I read it myself. You had put someone else first on your own page, and we have no drawer for that."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "Ask Sable what she thought when you destroyed your own file.", nextPage: 19, requireTrait: "ms70-burned-the-file" },
                { text: "Ask about the people who challenged her before you.", nextPage: 24 }
            ] },
            { ...storyPage("The Three Before You", "The Mirror chamber, Sable's hand flat on the black glass", "Kage Sable Nocturne", [
                "Three people have stood there and challenged me. I destroyed them, and their files are still in this glass. You needn't go looking. I am telling you that I did it.",
                "Each of them told me the market could live without the archive, and I asked each of them to prove it. They couldn't.",
                "So I will ask you as well. Why should this be different?"
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", choices: [
                { text: "Show her the evidence that returning the files did not cause violence.", nextPage: 3, requireTrait: "ms88-better-truth-ready", forbidTrait: "ms88-nyx-proof-deferred", trait: "ms100-proof-presented-carried" },
                { text: "Let Nyx say her own name.", nextPage: 9, requireTrait: "ms88-better-truth-deferred", trait: "ms100-proof-presented-deferred" },
                { text: "Show her Nyx's file.", nextPage: 14, requireTrait: "ms88-player-still-holds-nyx-file", forbidTrait: "ms88-better-truth-ready" },
                { text: "Show her the return figures.", nextPage: 13, requireTrait: "ms88-return-proven", forbidTrait: "ms88-better-truth-ready" },
                { text: "\"I won't argue it with you. I came to stop the sale.\"", nextPage: 25 }
            ] },
            { ...storyPage("The Glass and the Notice", "The Mirror chamber, the black moon at zenith, Sable's shadow finishing its departure", "Kage Sable Nocturne", [
                "The hearing is closed.",
                "I still believe opening this tank will destroy people. Look at the market below us. One night has already broken families, and there will be more.",
                "The buyer arrives tonight. I won't give it the Mirror, and I won't let you crack the glass because you hope the village can survive it.",
                "The Mirror holds everyone, %name. Everyone but you.",
                "I cannot bind you with a contract, so I shall have to stop you myself. I would rather you had stayed at home."
            ]), image: "/scenes/story/story-moonshadow-village-100-8.webp", leftName: "Player", rightName: "Kage Sable Nocturne", rightImage: "/portraits/cinematic/storywide/kage-sable-nocturne-hollow.webp" },
        ], [
            { text: "Open the tank and return every claim to its owner.", conclusion: "You lay both hands on the glass and tell it to give everything back. One name comes up bright out of the black. Far below, Hollow Gate's pipe pulls at it and misses, and the name goes out over the canal toward somebody's window. Behind it the whole tank stirs, every ugly secret with it. Sable steps between you and the glass and attacks.", trait: "honorable" },
            { text: "Return the claims, but hold dangerous records temporarily under public oversight.", conclusion: "You tell the glass to send everything home except the pages that could get someone killed tonight. The market can question those, out loud, for as long as you hold them. One name goes out over the canal. The next stops halfway up, and you're keeping it there. Sable steps between you and the glass and attacks. If you lose, nobody gets to ask.", trait: "merciful" },
            { text: "Take control of the Mirror yourself to prevent Hollow Gate's claim.", conclusion: "You face the tank and tell it you're its keeper. It looks for your price and can't find one, and Hollow Gate's sale stops where it is. Then you step back, and your reflection doesn't. You can feel the tank holding on to you. Before you can give one order, Sable steps between you and the glass and attacks.", trait: "loyal" },
        ]),
    ],
};
