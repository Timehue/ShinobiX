/*
 * story-interludes — the VN-only road scenes between the milestone chapters
 * (7 per village at levels 20/30/42/58/70/80/92; docs/fable-5-story-rebuild.md §5).
 *
 * ZERO imports on purpose: the server parity test (api/_story-interludes.test.ts)
 * imports this file directly under node/tsx, so it must stand alone. The
 * CreatorEvent conversion lives in lib/story-trigger.ts.
 *
 * Interludes never appear in the milestone StoryStep array — storyProgress is an
 * index into that array and api/village/kage.ts gates the seat on >= 9. They pay
 * story only (traits/relationships), never XP/ryo/items (owner decision 4).
 * The level-30 scenes seed the companion relationship traits (mira-/toma-/yura-/
 * nyx-*) instead of the usual per-beat "<vil><level>-slug" traits.
 */

export type StoryInterludeLane = "good" | "neutral" | "bad";
// conclusion/trait/lane are set on the final page's three LANE choices (the
// recorded decision). Mid-scene choices (conversation steering, reconverging)
// carry only text/nextPage(/requireTrait/forbidTrait) and grant nothing.
export type StoryInterludeChoice = {
    text: string;
    conclusion?: string;
    trait?: string;
    lane?: StoryInterludeLane;
    nextPage: number;
    requireTrait?: string;
    forbidTrait?: string;
};
export type StoryInterludePage = {
    title: string;
    scene: string;
    speaker: string;
    dialogue: string[];
    choices?: StoryInterludeChoice[];
};
export type StoryInterlude = {
    id: string;
    village: string;
    levelReq: number;
    /** Milestone chapters that must be beaten first (count of milestone levels below levelReq). */
    minProgress: number;
    title: string;
    pages: StoryInterludePage[];
};

const MILESTONE_LEVELS = [4, 15, 25, 35, 50, 65, 75, 85, 100];

function pg(title: string, scene: string, speaker: string, ...dialogue: string[]): StoryInterludePage {
    return { title, scene, speaker, dialogue };
}

function ch(text: string, lane: StoryInterludeLane, trait: string, conclusion: string): Omit<StoryInterludeChoice, "nextPage"> {
    return { text, lane, trait, conclusion };
}

function interlude(village: string, level: number, title: string, pages: StoryInterludePage[], choices: Omit<StoryInterludeChoice, "nextPage">[]): StoryInterlude {
    const last = pages.length - 1;
    return {
        id: `story-interlude-${village.toLowerCase().replace(/\W+/g, "-")}-${level}`,
        village,
        levelReq: level,
        minProgress: MILESTONE_LEVELS.filter((l) => l < level).length,
        title,
        // The three choices sit on the final page and point at it (self-pointing,
        // no battle) — the VN reader concludes the scene after the conclusion text.
        pages: pages.map((page, index) => index === last ? { ...page, choices: choices.map((choice) => ({ ...choice, nextPage: last })) } : page),
    };
}

export const storyInterludesByVillage: Record<string, StoryInterlude[]> = {
    "Stormveil Village": [
        interlude("Stormveil Village", 20, "The Unsworn", [
            pg("Eight Hundred to Lose", "The arena rim, a hired fighter dismantling a local favorite", "Mira Volt",
                "Watch the posting, not the fight. The woman facing Corr is Kite Harrow. She's unsworn, so she answers to no village. She has a Central license and works for whoever's paying.",
                "Our arena council paid her eight hundred to fight him. Half this rim would fight Corr for nothing, so why bring in a stranger?",
                "There, it's over. Look at his face, though. That's how Besh looked in the market."),
            { ...pg("The Coast Gate", "The coast gate at dusk, Harrow counting her fee unhurried", "Kite Harrow",
                "You're blocking the light. No, stay. You were paying attention.",
                "Your council hired me, and the account they paid me from is a mess. I copied a page while they fetched my money, and half the entries don't say who paid in. I've seen smugglers with cleaner books.",
                "Corr told me the fight was about a boundary stone. Ask him tomorrow and see whether he remembers."),
                choices: [
                    { text: "Ask why the council pays outsiders to create more fights.", nextPage: 2 },
                    { text: "Ask her exactly what the council's ledger paid for.", nextPage: 2 },
                    { text: "Ask whether taking the council's money makes her part of the problem.", nextPage: 2 }
                ] },
            pg("An Appraiser's Receipt", "The coast gate, lanterns coming on along the water", "Kite Harrow",
                "The ledger says 'to provoke a bout' and nothing else. I took eight hundred for it, so yes, I'm part of the problem. I'd like to know how big a problem.",
                "Nobody pays for fights they've already got. That arena wants something your local bouts aren't giving it.",
                "There's also an account in your name, opened before you ever reached Stormveil. The space for a reason is empty. Either somebody left it blank, or there was something there and it's gone.",
                "I'll be back when I know more."),
        ], [
            ch("Walk her out the coast gate, in front of the whole rail.", "good", "sv20-offered-the-spar", "She walks beside you to the last lantern. 'The council won't like that you saw me out,' she says. 'I appreciate it.' Before leaving, she offers to spar at dawn. You agree to meet without a wager or an audience."),
            ch("Memorize the page she copied while she counts her fee.", "neutral", "sv20-asked-the-price", "Some entries have no payer. One recurring fee is marked only with a tally. One column pays out to the tower and never pays anything back. You memorize it all. Harrow sees you doing it and counts more slowly."),
            ch("Turn your back on her and buy Corr his soup instead.", "bad", "sv20-turned-your-back", "Corr eats his soup and cannot tell you what the boundary stone dispute was about, or where his family's boundary even runs. He laughs it off. The unsworn woman leaves a calling card wedged in the rail where you'll find it: 'For when you notice what's missing.'"),
        ]),
        interlude("Stormveil Village", 30, "Storm Rules", [
            { ...pg("The Rooftop", "Mira's rooftop at night, cables like a harp overhead, a packed bag by the hatch", "Mira Volt",
                "What I tell you up here stays here.",
                "The bag by the hatch has been packed for four years. Clothes, food, tools, enough money to get out.",
                "I patch this place up all day, and then I come up here and work out how I'd leave it.",
                "There's a boat at the end of it. Ask about the bag if you want, but don't ask about the route."),
                choices: [
                    { text: "Why has the bag been packed for four years?", nextPage: 1 },
                    { text: "Whose gloves are tucked under the straps?", nextPage: 1 }
                ] },
            pg("The Week Won", "The rooftop, Mira turning her mother's gloves over in her hands", "Mira Volt",
                "You didn't ask about the route. Thank you. These were my mother's gloves.",
                "My mother posted a grievance after my father drowned. The board scheduled her four days later, then kept scheduling her.",
                "She came home quieter every time. I was fifteen. I thought that meant she was healing.",
                "She fought nine times in her last season. Then she sat down on this roof and died. Four years ago I asked them to take her name down, and they told me no. I packed that bag the same night."),
            pg("The Loose Signal", "The same rooftop, a signal cable tapping against the gutter", "Mira Volt",
                "Hold this at the red wrap. Not tighter. I need enough play to turn the splice.",
                "Wind keeps knocking the loose end against the gutter. Half an inch lower. There.",
                "That splice is holding. You can let go now.",
                "Thanks. That tapping was driving me mad."),
            pg("One True Thing", "The rooftop, the harbor lights below, the bag by the hatch", "Mira Volt",
                "I haven't shown anyone else the bag.",
                "Don't ask me to explain why you're here. You'll get a bad answer, and I'll regret it.",
                "Just tell me something true in return.",
                "If you left tonight, where would you go?"),
        ], [
            ch("Tell her where you'd run, if you ran. The real route, not a decoy.", "good", "mira-trust", "You give her your own exit, the one you've never said out loud either. She nods once, says that stays up here too, and moves the packed bag two feet farther from the hatch. Then she asks which road floods first in spring."),
            ch("Tell her there's nothing wrong with keeping an escape plan.", "neutral", "mira-respect", "'It's sensible to have a way out,' you say, and she almost smiles. She leaves the bag where it is, but shows you where the cables are secured along the ridge. She has never shown anyone else those places. 'Just for work,' she says."),
            ch("Ask what the boat route would be worth to the right buyer.", "bad", "mira-fear", "Mira goes quiet. 'There it is,' she says, more tired than surprised, and the bag comes back to arm's reach of the hatch. She still works with you. But the gloves go back in the box, and she no longer trusts you with her escape plans."),
        ]),
        interlude("Stormveil Village", 42, "What the Floor Drinks", [
            pg("The Harlan Bout", "The arena at night bell, two brothers settling six years of feud", "Narrator",
                "The Harlan brothers have hated each other for six years, over a field, a will, and a wife, in some order the whole village claims to know. Tonight the board finally schedules it, and the rim is packed.",
                "It is a good fight. It is even an honest one, both brothers crying and swinging, the crowd caught between betting and weeping.",
                "The younger Harlan yields, bleeding, and the older one drops the winning fist and pulls his brother up, and the crowd roars for the ending.",
                "Then the older Harlan stands there, holding his brother's arm, and his face slowly fills with confusion. You have seen that look before, on a button-seller during the riot."),
            pg("Under the Sand", "The emptying arena, the fight floor from the rail", "Narrator",
                "The crowd files out arguing happily about the purse. You stay at the rail, because from this exact angle, you can see what the crowd's feet were hiding.",
                "Blue-white light pulses through seams in the floor, running from the chalk ring toward the central drain.",
                "The light fades before the sweepers arrive. They rake sand over the seams.",
                "At the far rail, one other person is watching the same seams. It is Vanta. In forty years at that rail, he has always gone home before the sweepers came out."),
            pg("The Bookmaker's Confession", "The rail, Vanta not looking away from the dark floor", "Elder Vanta",
                "Forty years I've worked this rail. I can tell you tonight's purse and how it was split, down to the last coin.",
                "By morning those two won't know what they were fighting about, and I couldn't remind them. I never asked.",
                "Down in the shaft I could tell myself it was the founders' business. But I've known the Harlan boys since they were small, and I just watched it go down the drain.",
                "I could have looked at that sand any night I liked."),
        ], [
            ch("Tell him exactly what you saw: the seams, the drain, and which way the light flowed.", "good", "sv42-said-it-aloud", "You describe where the light appeared and where it flowed. Vanta writes each detail in the margin of his ledger, then asks you to sign beside his name. 'Both of us saw it,' he says. 'I'll put that on record.'"),
            ch("Say nothing yet. Chalk the seam lines where they glowed.", "neutral", "sv42-kept-the-count", "You brush the raked sand aside and chalk the seams where you saw them glow. Eleven channels lead to one central drain. You copy the pattern onto your slate while Vanta checks it against the floor."),
            ch("Post a grudge of your own and watch the floor while you fight it.", "bad", "sv42-fed-the-floor", "You post a small grudge, a true one, and fight at the next bell. Halfway through, light runs along the seams under your feet and you lose track of why you're angry. You get hold of one word and say it until the rest comes back. You climb out of the ring still muttering, and Vanta makes room for you at the rail."),
        ]),
        interlude("Stormveil Village", 58, "Vanta's Cut", [
            { ...pg("The Headerless Column", "Vanta's shack, one ledger open to a page he has never shown anyone", "Elder Vanta",
                "Sit down. The tea is bad, but it's hot.",
                "This column isn't in the public arena ledger. It has nine shares, paid every quarter from what the floor takes.",
                "My name is beside the third share. I've collected it for thirty years. It paid for this shack and my niece's boat.",
                "The ninth share hasn't got a name beside it. Ask me about that one when you've seen the rest."),
                choices: [
                    { text: "Read the whole column, every entry in both books.", nextPage: 1 },
                    { text: "Close the ledger. \"Just say it plainly, Vanta.\"", nextPage: 2 }
                ] },
            { ...pg("The Arithmetic of Shares", "The shack, ledgers open side by side under the lamp", "Narrator",
                "It takes an hour, and Vanta refills the lamp twice. By the end, you can read the village's real history in two columns nobody was ever meant to compare.",
                "The elders' largest payments come three weeks after riots, purges, and waived posting fees. Each payment rises with the Engine's intake, even when the arena itself earns less money.",
                "Vanta watches you finish and pours more of the bad tea. 'Thirty years I collected that and told myself it was a fee for good service,' he says. 'It's good money, so long as you never lay the two books side by side.'"),
                choices: [
                    { text: "Ask about the ninth share.", nextPage: 3 }
                ] },
            { ...pg("Plainly, Then", "The shack, Vanta's hands flat on the closed ledger", "Elder Vanta",
                "All right. The elders get paid out of whatever the floor takes, and I'm one of the elders.",
                "When the intake ran low we'd arrange an angrier bout, or waive the fees. Nobody ever told us why. We just noticed when the money was better.",
                "You can have the records. Break the whole thing open with them or cut yourself a share, I can't stop you. I'm tired of being the only one who's read them."),
                choices: [
                    { text: "Ask about the ninth share.", nextPage: 3 }
                ] },
            pg("The Ninth Share", "The shack, the unnamed line at the column's foot", "Elder Vanta",
                "The ninth goes with the tower seat. Raiko has it now, and whoever comes after him gets it too.",
                "And the floor's taken more this year than any year in my books.",
                "One thing, before you decide. Leave the Volt account to me. I scheduled Kesa's bouts. Mira should hear that from me, and I haven't found the day for it yet.",
                "So. What do you want to do about it?"),
        ], [
            ch("\"Keep your share, Vanta. I want this whole thing shut down.\"", "good", "sv58-refused-the-ninth", "The old man looks at you a long moment, then laughs, rusty as a gate. 'The last person who turned down free money in this village became the Kage,' he says. 'Try to do it differently.' He marks your refusal in the margin, dated and witnessed."),
            ch("Copy the column. Every share, every date. Names stay yours for now.", "neutral", "sv58-copied-the-column", "You copy thirty years of the elders' cut into your own cipher while Vanta drinks his bad tea and makes a point of not watching. There is now a copy outside the shack. 'Insurance,' he says at the door, 'is what we call fear with good handwriting.'"),
            ch("Sign where Vanta's name is, and take his share.", "bad", "sv58-took-the-cut", "You sign where Vanta's name was. From next quarter his share of the floor's takings comes to you, and so does the job of keeping the floor fed. Vanta blots the page and does not offer you more tea."),
        ]),
        interlude("Stormveil Village", 70, "The Scheduled Loss", [
            pg("The Main Card", "The bout clerk's stand, your name in tomorrow's chalk", "Ledger Clerk",
                "There you are. Main card tomorrow, you against Joren Pike. Good draw, good purse, no surprises.",
                "Actually, there is a surprise. The routing office sent the result with the schedule. You're supposed to lose in the third exchange, without getting hurt. They've already divided the purse.",
                "I've posted fixed bouts before. Usually both fighters agree and get paid. This order came straight from the tower, and nobody asked you.",
                "I shouldn't have shown you. Pike would tell you himself anyway. He's the last honest fist on this coast. Ask him."),
            { ...pg("Pike's Shrug", "The training yard, Joren Pike wrapping his hands like it's a craft", "Joren Pike",
                "You've seen the slate? Good. I wasn't looking forward to explaining it. They told me you're supposed to go down in the third exchange. I take it nobody cleared that with you.",
                "I've taken these bouts for nine years. Sometimes I win, sometimes I take the fall. The pay is steady and I lose fewer teeth. I got used to not asking why the office wanted a particular result.",
                "Look at the corner of your slate. That tower stamp is on every fixed bout I've fought. It matches the orders they send me.",
                "Clerks talk in front of you when they think you're concussed. They call it routing. The floor takes something off you, and some fights give it more than others. That's all I ever wanted to know about it.",
                "Yours is the first I've seen stamped twice. So whatever they tried on you the first time, it didn't take."),
                choices: [
                    { text: "You posted a shield reason once. Look at what the mark did to it.", nextPage: 2, requireTrait: "sv4-post-protector" },
                    { text: "You posted a ladder reason once. Look at where they routed it.", nextPage: 3, requireTrait: "sv4-post-strongest" },
                    { text: "You posted a blank. Now look at what the blank is doing.", nextPage: 4, requireTrait: "sv4-post-unknown" },
                    { text: "Pull your own slate from the clerk's rack and read the corner.", nextPage: 5 }
                ] },
            { ...pg("The Shield, Routed", "The clerk's rack, your intake slate under the lamp", "Narrator",
                "You pull your own intake slate, the one with your reason: so nobody else has to.",
                "Beside it, a routing note reads: SHIELD CLASS. HIGH DRAW. The office planned fights where protecting someone would keep your reason active and feed the Engine.",
                "An older note from your first week reads: ACCOUNT WILL NOT ROUTE. The Engine tried to drain that reason and failed."),
                choices: [
                    { text: "Keep reading below the mark.", nextPage: 5 }
                ] },
            { ...pg("The Ladder, Routed", "The clerk's rack, your intake slate under the lamp", "Narrator",
                "You pull your own intake slate: the strongest name on the board.",
                "The note beside it reads: LADDER CLASS. SCHEDULE AGAINST OWN RECORD. The office planned to keep your ambition active by making every new fight a contest with your last victory.",
                "An older note reads: ACCOUNT WILL NOT ROUTE. The Engine tried to drain that ambition and failed."),
                choices: [
                    { text: "Keep reading below the mark.", nextPage: 5 }
                ] },
            { ...pg("The Blank, Routed", "The clerk's rack, your intake slate under the lamp", "Narrator",
                "You pull your own intake slate: the blank reason, posted your first night.",
                "Beside it is a stack of notes from different clerks: CLASS UNKNOWN. REVIEWED AGAIN. ESCALATED. The office has tried to classify the blank since your first night.",
                "The oldest note points to an account created before you reached Stormveil. One past reason was already drained in full. That is why this Engine could not find it or take it again."),
                choices: [
                    { text: "Keep reading below the mark.", nextPage: 5 }
                ] },
            { ...pg("The Bout You Can't State", "The clerk's stand after hours, your full file unrolled", "Narrator",
                "The clerk pulls your full record, because you ask, and because the clerk has been wanting a reason to look since the board posted you twice.",
                "There is an entry from seasons before you came to Stormveil, in handwriting nobody here recognizes. It records a bout logged as fought, closed, and marked PAID. You are one fighter. The other name is only a smudge on the slate. You won, and the account was drained in full.",
                "You remember winning a fight, once, before the coast. You remember your hands afterward. You have never been able to say what the fight was about.",
                "They didn't take every reason you have. They took the reason for that one fight, and they took all of it."),
                choices: [
                    { text: "Sleep, then go to the fixed bout.", nextPage: 6 }
                ] },
            pg("The Third Exchange", "The arena, main card, Pike across the chalk, the script in everyone's pocket but yours", "Joren Pike",
                "Bell's about to go, and you look terrible. Can you put it away for a minute and fight?",
                "So the script has you going down in the third, and the routing office is up there in the good seats to see it happen. They want something out of you. Doesn't mean they get it.",
                "We can do it their way, or you can fight me properly, and I'd like that better. Give me a nod in the third. I'll be watching you, not the box."),
        ], [
            ch("Follow the plan until the third exchange, then stay on your feet.", "good", "sv70-read-the-mark", "In the third exchange, you stay on your feet. Pike stops his punch an inch short. Above the rim, in the routing box, somebody stands up fast enough to knock over a chair."),
            ch("Fall on schedule. Let them believe their plumbing works on you.", "neutral", "sv70-fell-on-schedule", "You fall in the third exchange as arranged, and the routing office relaxes. They believe the Engine can drain you now. Pike helps you up without asking questions. The purse is split as agreed, and the office underestimates you for the next season."),
            ch("Break Pike in the first, off script, and stare at the routing box.", "bad", "sv70-made-him-kneel", "You knock Pike down in the first exchange and look straight at the routing box. He rises to one knee, grinning through a split lip. 'Cost me a fee, that. Worth it.' Above the ring, a clerk crosses out the scheduled result and reaches for another slate."),
        ]),
        interlude("Stormveil Village", 80, "Harrow's Shortcut", [
            pg("The Exiles' Stair", "A salt-eaten stair under the coast cliffs, Harrow with a shuttered lantern", "Kite Harrow",
                "Mind the fourth step. It shifts. Smugglers cut this stair before the tower had windows, and the exiles kept it off every map. I use it for work.",
                "I said I'd come back. I didn't say I'd bring good news. The tower's already got your name and mine written down, so looking can't make it much worse.",
                "Past that chain is where your Engine's surplus goes. Four spouts, one cistern, and a stone counter next to it. The shield never sees a drop.",
                "I've kept my mouth shut about plenty on this coast. If I say this one on my own, I'm a contractor arguing over her fee. So I need you to see it too."),
            { ...pg("The Counter That Makes Offers", "The cistern ledge: a vast dark reserve, and a stone counter worn smooth by centuries of bargains", "Kite Harrow",
                "That hum is power, collected from all four villages. The smugglers called this place Hollow Gate. The stone works like a shop counter. Put down something of yours, and it works out what to offer you so you'll keep paying in.",
                "There's a smugglers' diagram of the spouts. Yours brings in the reasons people fight. Ashen Leaf's is futures, lives somebody never got to have. Frostfang's is people's choice to leave, and Moonshadow's is trust. Don't ask me how you pipe trust.",
                "I checked the Stormveil label against the payment schedule, and it's right. The other three I'm taking from the diagram.",
                "I put my license on it last month. It offered me my name over a door, for good, in a village that couldn't throw me out. I've never told anyone I wanted that.",
                "I walked away. I've thought about going back every day since.",
                "It isn't alive. It was built to recognize leverage. So what do you think it's been offering the four Kages?"),
                choices: [
                    { text: "\"Whatever they couldn't get anywhere else.\"", nextPage: 2 },
                    { text: "Put nothing on the counter. Ask what it offers you, unprompted.", nextPage: 2 }
                ] },
            pg("The Standing Offer", "The cistern ledge, the counter lit over the dark water", "Kite Harrow",
                "Look, it's doing you now. It's going through the whole cistern for something with your name on it.",
                "And it's come up blank. There's a piece of you missing, so it can't work out what you'd sell for. When it can't work that out, it just asks for everything.",
                "I'd laugh if I weren't scared. Records from four villages, and it can't put a price on you.",
                "We're leaving before it has another go. And that's twice now I've told you the truth for free, so don't get used to it.",
                "Get me upstairs. I want a locked door and a drink before I do something stupid."),
        ], [
            ch("Pull her off the ledge. \"Your name doesn't go on that stone. Ever.\"", "good", "sv80-pulled-her-back", "You take her arm. She goes rigid, then lets you move her. 'Noted,' she says, too quickly, and she takes the stair two steps at a time. Behind you, the light on the counter goes out."),
            ch("Set the terms out loud: she watches the cistern, you watch her.", "neutral", "sv80-set-the-terms", "You make a plain agreement on the ledge. Harrow watches the intake schedules, you watch Harrow, and either of you can call it off by saying 'counter.' She writes it down and shakes your hand."),
            ch("Take notes on how the counter works while it studies what she wants.", "bad", "sv80-took-notes", "While the counter runs through one offer after another for Harrow, you time its answers and write down its prices. Harrow catches you at it. 'Get what you needed?' she asks. You finish the timing. When you look up, she is writing too, on a fresh page headed with your name."),
        ]),
        interlude("Stormveil Village", 88, "The Quiet Storm", [
            { ...pg("The Ridge at Midnight", "The high ridge over the Low Terraces, cable drums and anchor stakes in the wind", "Mira Volt",
                "Keep your boots on the rock, clear of the cable. If it pulls tight under you, you'll go over the edge.",
                "Beating that General slowed them down, but the debt's still there, and the tower's filling the queues again for the second arm of the cyclone.",
                "The first arm comes in right over the Low Terraces before dawn, and the Engine's still shut down. So it's us. My mother's design, seven anchors, a spine cable, and a web over the roofs to take the force of the storm down into the ridge.",
                "The tower said her design was grief. Vanta's books say the engine's shield hasn't grown in forty years. Tonight one district finds out who was right.",
                "I traced those drawings back in the ravine, and I've been over them so often I could rig it blind. That's not the same as knowing it'll hold. If it comes down, the council gets to say she was wrong all along, and I'm the one who proved it.",
                "Hands steady. Mine, I mean. Yours look fine."),
                choices: [
                    { text: "Ask her where the dry coil came from.", nextPage: 9, requireTrait: "sf-sv-high-line" },
                    { text: "Tell her the picker-road rail held through the rain.", nextPage: 10, requireTrait: "sf-sv-picker-road" },
                    { text: "Show me the first anchor.", nextPage: 1 }
                ] },
            pg("Rigging in the Dark", "The spine cable going up, lanterns swinging, the Captain's guards hauling on ropes", "Narrator",
                "The Tempest Guard Captain arrives at second bell with a dozen guards, out of uniform, on his own time. Nobody discusses it. He takes a rope.",
                "Mira directs the crew with grunts and hand signals. Within minutes, they can follow her.",
                "At the fourth anchor, Mira stops. The drawing calls for an unfamiliar bolt spacing. She checks the measurements twice.",
                "Then she sets the bolts to her mother's spacing, exactly, and says to nobody: 'You'd better be right about this too.'"),
            { ...pg("The First Raise", "The spine cable rising against the storm's first arm, everything singing", "Narrator",
                "The crew raises the line into the wind. For a few seconds it holds, humming under the strain. Blue light runs down the anchors into the rock.",
                "The splice at the third anchor tears with a sharp crack. Two hundred feet of cable whips down across the ridge.",
                "The Captain drags a guard clear by his collar. Mira doesn't move at all. She stands over the failed splice, wind screaming, staring at the torn strands.",
                "'My splice,' she says. 'I spliced it my way. Not hers. Mine slips when the cable twists and hers doesn't, and I knew that. I've known it since I was nine.'"),
                choices: [
                    { text: "\"I won't sell your way out, Mira. I'm sorry I asked its price.\"", nextPage: 3, requireTrait: "mira-fear", trait: "sv88-repaired-trust" },
                    { text: "Paint KESA VOLT on the mast head before the second raise.", nextPage: 4, trait: "sv88-named-the-rigger" },
                    { text: "Get on the third anchor and hold tension while she resplices.", nextPage: 4 }
                ] },
            { ...pg("Knots Under Torsion", "The third anchor, the two of you alone with the failed splice", "Mira Volt",
                "Heard. You don't need to say it twice.",
                "My bag went back beside the hatch that night. It's staying there for now. Pull this end tight.",
                "Keep that tension while I splice it. I need both hands.",
                "Over, under, and back against the twist. Everyone ties it the fast way. She tied it the way that holds. Hands where mine are. We're doing it her way."),
                choices: [
                    { text: "Hold tension. Match her hands.", nextPage: 4 }
                ] },
            { ...pg("The Line Holds", "The spine rising again, Kesa's splice at its heart, the storm arm arriving", "Narrator",
                "The crew raises the line again. This time Mira has joined it with the splice her mother taught her.",
                "The storm hits. The web bends under the force, then holds. Light flares along the anchors and fades into the rock.",
                "Below, across the Low Terraces, three hundred roofs stand in wind that should have had half of them off by now. Somewhere a shutter bangs until somebody gets out of bed and latches it.",
                "'It holds,' Mira says. She checks the third splice, says it again, and sits down hard on the wet rock. She starts laughing, then crying. The Captain sits beside her while the others keep watch on the line."),
                choices: [
                    { text: "Stay on the ridge until dawn.", nextPage: 5, trait: "sv88-line-held" }
                ] },
            { ...pg("The Count at Dawn", "First light over the Low Terraces, the Captain counting roofs with a spyglass", "Mira Volt",
                "Captain, check the roofs through the glass. I'll check the anchors before we let the crew down.",
                "Three hundred and eleven roofs, all still standing. Somebody see to that loose shutter, and leave the melon frame, it was rotten last week.",
                "The Engine never started. Nobody fought a bout for this, nobody paid a fee, and nobody lost a reason.",
                "It won't shield the whole coast. It's one ridge and one district. But it proves my mother's anchors can stop a major storm without taking anyone's reason, and the council could have tried it twelve years ago.",
                "We've got the readings. Now we get them to the tower before the next payment, and somebody gets this crew some breakfast."),
                choices: [
                    { text: "Set Kesa's grievance beside her drawings, so her reason and her rigging are together.", nextPage: 6, requireTrait: "sv65-saved-the-reason", trait: "sv88-one-district" },
                    { text: "Ask Mira to lay her mother's page against the mast. She's carried it since the ravine.", nextPage: 6, requireTrait: "sv65-gave-mira-the-page", trait: "sv88-one-district" },
                    { text: "Let the count stand on its own.", nextPage: 11, trait: "sv88-one-district" }
                ] },
            { ...pg("The Reason and the Rigging", "The mast foot, the rescued slate laid against the cable drum", "Mira Volt",
                "You can still read it. After everything that happened in the ravine, you can still read every word. Put it down next to the drawings a minute.",
                "The tower could take the drawings and say it was all their idea. They can't do that with this lying next to them. She told them what she was building, and they put her in the ring.",
                "So Raiko gets both. Do you want to be the one to show him, or will you get me up there so I can do it?"),
                choices: [
                    { text: "\"You showed me the bag and the boat. Let me carry your mother's answer.\"", nextPage: 11, requireTrait: "mira-trust", trait: "sv88-reason-proof-ready" },
                    { text: "\"You rig, I argue. That's a fair split.\"", nextPage: 11, requireTrait: "mira-respect", trait: "sv88-reason-proof-ready" },
                    { text: "\"I know it's only a start. Let me carry her the last stretch.\"", nextPage: 11, requireTrait: "sv88-repaired-trust", trait: "sv88-reason-proof-ready" },
                    { text: "\"You should present your mother's grievance and plans to Raiko. I'll keep the way clear.\"", nextPage: 7, requireTrait: "mira-trust", trait: "sv88-reason-proof-deferred" },
                    { text: "\"You should present your mother's grievance and plans to Raiko. I'll keep the way clear.\"", nextPage: 7, requireTrait: "mira-respect", trait: "sv88-reason-proof-deferred" },
                    { text: "\"You should present your mother's grievance and plans to Raiko. I'll keep the way clear.\"", nextPage: 7, requireTrait: "sv88-repaired-trust", trait: "sv88-reason-proof-deferred" },
                    { text: "Keep the slate in your own kit. Let that be your part.", nextPage: 8, forbidTrait: "sv65-gave-mira-the-page" },
                    { text: "Let Mira keep the slate, and say no more about it.", nextPage: 11, requireTrait: "sv65-gave-mira-the-page" }
                ] },
            { ...pg("You Hold the Sky", "The mast foot, Mira wrapping the slate in oilcloth with rigger's care", "Mira Volt",
                "Good. I'll take the slate and the plans. You keep the way clear. If a guard tries to stop us, I'd rather you handled that part.",
                "Four years that bag's been packed, and twice I had it on my shoulder. And here I am walking up to Raiko's desk on purpose.",
                "I wrote him pages once, everything I was going to say. I don't need them. I'll put her slate down, tell him she was right, and make him look at me when I tell him whose daughter I am.",
                "If he interrupts, you know your job."),
                choices: [
                    { text: "Let it be hers to say.", nextPage: 11 }
                ] },
            { ...pg("Rigged, Not Argued", "The mast foot, the slate going into your kit, Mira watching", "Mira Volt",
                "After everything we did tonight, you are still keeping my mother's grievance in your bag?",
                "You helped recover the slate in the ravine. That matters. It doesn't make it yours. I want it back after the tower.",
                "At least show him the rigging report when you get there. Don't let him dismiss what happened here tonight.",
                "Keep the slate dry. And remember it's my mother's testimony, whatever you decide to say to him."),
                choices: [
                    { text: "Keep the slate. Walk down.", nextPage: 11, trait: "sv88-unfinished-answer" }
                ] },
            { ...pg("The Dry Coil", "The first anchor, Mira feeding a new coil through the brake", "Mira Volt",
                "Our crossing used the west mast's coil. This one came out of my own stock before anybody could assign it elsewhere.",
                "You trusted the high line while I held the brake. Tonight the whole district is asking for the same thing with roofs underneath it.",
                "Check my knot anyway. The cable's wet."),
                choices: [
                    { text: "Check it, then take the first anchor.", nextPage: 1 }
                ] },
            { ...pg("The Low-Road Rail", "The first anchor, picker-road flowers tied below its drum", "Mira Volt",
                "The rail held. One of the pickers brought these for the crew and made me accept them without an invoice.",
                "I still hate asking a room full of people about my mother. I hate it less than I did before they answered.",
                "Take the left drum. If I stop at her name tonight, give me a breath and keep hauling."),
                choices: [
                    { text: "Take the drum. Let her set the pace.", nextPage: 1 }
                ] },
            pg("Chalk on the Cable Drum", "First light on the ridge, the web humming gently over the district", "Narrator",
                "The storm's first arm is spent, and the ridge line still stands. Nobody off the ridge knows it yet.",
                "The Captain writes his report on a cable drum, reads it over, and puts it inside his coat. Mira walks the anchors once more, testing each splice with her hands.",
                "The rest of the cyclone is still out there, and the tower's payment is still due.",
                "Mira finishes her anchor round and sets a piece of rigging chalk on the cable drum between you. Below, most of the district is still asleep."),
        ], [
            ch("Wake the Low Terraces. Let them see what held over their roofs.", "good", "sv88-woke-the-district", "By full light half the district is on the ridge road, staring up at the humming web while children name the anchors like ships. Questions travel from crew to crew faster than Mira can answer them. By noon three hundred families can point to the line that held and the cold arena beneath it."),
            ch("Keep it quiet. Log every load and reading for Vanta's book.", "neutral", "sv88-logged-the-storm", "You and the Captain measure everything twice while the district sleeps on: wind loads, anchor draw, roof counts, hour by hour. Vanta reads the figures without making a single joke, signs every page, and locks the storm log under the purse books before the tower hears what happened."),
            ch("Let one odds-runner find the web and say nothing at all.", "bad", "sv88-baited-the-board", "You leave the sharpest runner on the coast alone with the web and say nothing. By noon the odds on storm damage in the Low Terraces have collapsed, and the runners are putting their own money on the roofs. A tower clerk stops at the slate, reads it twice, and hurries back up the hill."),
        ]),
        interlude("Stormveil Village", 92, "Witnesses", [
            pg("The Coast Road", "The coast road at dawn, the tower ahead, figures waiting at the switchbacks", "Narrator",
                "Word has spread along the whole coast. At the next bell, the one they now call the riot-stopper will walk up the tower road to post the last challenge.",
                "The first switchback has people on it. So does the second. They stand a little apart from each other, and nobody seems to want to be the first to say why they came.",
                "The odds-runners are out too, sharing a flask. None of them are calling numbers.",
                "At the base of the tower stands a second board, wired to the one in the arena. It has been blank for three days. It hums as you go by."),
            { ...pg("Openly", "The third switchback, Mira standing in full view, no hood, no exit checked", "Mira Volt",
                "Before you say it: yes, I'm standing in the open, on the tower road, next to the person the tower hates most. I counted my exits this morning. Then I walked past every one.",
                "People have come from all around the arena. There's no bout posted. They want to see what we'll do after that night on the ridge.",
                "My mother's name was on that board for twelve years and nobody asked who she was. This morning a woman I've never met stopped me to ask how she tied that splice.",
                "So I'm staying, for this and for whatever comes after it. Don't make me say it twice before we've climbed the hill."),
                choices: [
                    { text: "\"Her slate and her drawings go up the hill today. Her daughter carries them.\"", nextPage: 2, requireTrait: "sv88-reason-proof-deferred" },
                    { text: "Take her to the overlook. Show her the web from above, holding.", nextPage: 3, requireTrait: "sv88-line-held" },
                    { text: "\"Walk with me as far as the gate.\"", nextPage: 4 }
                ] },
            { ...pg("Her Blood Carries Her", "The switchback, Mira with the oilcloth bundle bound across her back like rigging", "Mira Volt",
                "You were right to make me carry this. I keep thinking I'll drop it, or lose it, or find some reason to hand it to you.",
                "That's her slate, her drawings, and one splice off the line, and I'm going to put them down in front of the man who signed her away.",
                "Just get me as far as the gate. If I stop on the road, don't let me turn around."),
                choices: [
                    { text: "Walk her to the gate.", nextPage: 4 }
                ] },
            { ...pg("The Web From Above", "The cliff overlook, the district and its anchor web small and whole below", "Mira Volt",
                "You can see the whole web from here. All those roofs made it through the storm, and the Engine took nothing from them.",
                "A crew from the Terraces re-tensioned the east span this morning without being asked. People do that now, apparently. It's a shield you can climb on and check with your own hands. Try doing that with a reserve under an arena.",
                "The tower will call it one lucky district, one lucky storm. Let them. We have a line anyone can inspect and readings from the storm it held.",
                "All right, that's enough looking. Come on, he's up there, and I'd like to get to him before I lose my nerve."),
                choices: [
                    { text: "Walk on, uphill.", nextPage: 4 }
                ] },
            { ...pg("The Bookmaker's Books", "The last switchback, Vanta waiting with a strongbox of ledgers on a cart", "Elder Vanta",
                "Forty years of purse ledgers, the elders' column, and the storm readings from the ridge. Every page signed and dated, and witnessed by the Captain, who's found out he enjoys witnessing things and has become insufferable about it.",
                "I've told Mira who scheduled her mother's bouts. She heard me out. Then she asked if I could still push a cart uphill, so here I am with the cart.",
                "If you're going to argue with that seat, you'll want paper. If you're going to break the board, you'll want figures the crowd believes. Either way, this lot's coming with you.",
                "And when it's over, find me a friendly spar to watch. No stakes, no purse. I'd like to see two people shake hands and go home with everything they came with."),
                choices: [
                    { text: "\"Open the storm log, Vanta. Read me the district's night out loud.\"", nextPage: 5, requireTrait: "sv88-logged-the-storm" },
                    { text: "Show him KESA VOLT painted on the mast head.", nextPage: 6, requireTrait: "sv88-named-the-rigger" },
                    { text: "Take the cart's rope and walk on.", nextPage: 7 }
                ] },
            { ...pg("The Storm Log", "The switchback, the log open across the strongbox", "Elder Vanta",
                "Listen. I logged the wind at seven anchors every hour. While the storm passed, all eleven engine junctions drew nothing. At dawn, all three hundred eleven roofs were standing.",
                "I've kept accounts here all my life, and this is the first storm I've signed for with nothing drawn against it. Cable, labor and lamp oil, that's all it cost.",
                "Let him try to break my figures. I taught half his clerks.",
                "Keep that log on top of the box. We'll want it first."),
                choices: [
                    { text: "Walk on together.", nextPage: 7 }
                ] },
            { ...pg("The Name on the Mast", "The switchback, the spyglass passed hand to hand", "Elder Vanta",
                "Give me the glass. Where? Ha! Kesa Volt, up on the mast head in cable-tar, big enough to read from the tower's own windows.",
                "Six years I chalked that woman's bouts, and when anybody asked, I said that was just how things were done.",
                "I started up this hill for you, you know. Don't be offended, but I'll be doing the rest of it for her."),
                choices: [
                    { text: "Walk on together.", nextPage: 7 }
                ] },
            { ...pg("The Fourth Figure", "The tower gate's shadow, an odds-runner waiting alone, chalk behind her ear, no slate", "Narrator",
                "The runner at the gate is the sharpest on the coast, and you have watched her call odds straight through a riot. Today she has no slate with her.",
                "'The window's shut,' she says, to the middle distance. 'First time ever. You know what we runners do when the window's shut? Nothing. Nobody's taking bets on this one.'",
                "'Some of us have taken money on every fear this village ever had. If somebody broke the floor's bank for good, I suppose we'd have to find honest work. There'd be a lot of complaining.'",
                "She looks you over as she would before any bout, and shakes her head. Then she goes off down the switchbacks with nothing to call."),
                choices: [
                    { text: "Head for the gate and the last climb.", nextPage: 8, trait: "sv92-witness-present" }
                ] },
            pg("The Village on the Hill", "The tower gate, the crowd on every switchback below, wind steady", "Mira Volt",
                "Every switchback is full. The ravine camp came down. The Low Terraces came up. Pike brought his whole training yard.",
                "The Captain's guards are standing beside people they arrested last spring.",
                "Nobody posted this. They just came.",
                "So how are we going in? They'll go however you go."),
        ], [
            ch("Walk up slow and open, letting anyone fall in beside you.", "good", "sv92-open-road", "Four hundred people reach the gate with you, their hands empty. The Captain reads out the names of everyone hurt in the market riot. Three tower guards refuse the order to clear the road, and the rest stand aside. Mira walks at the front, and your challenge is posted with all of them watching."),
            ch("Go in through the clerk's door, with Vanta's cart and the Captain's word.", "neutral", "sv92-signed-muster", "You go in with ledgers, storm readings, a signed witness list, and the Captain walking in beside you. The clerk turns every page, looking for something wrong. Then he opens a formal case and posts your challenge by the book. Outside, the tower guards put their arrest slates away."),
            ch("Warn Raiko that you're coming with records of every arranged bout.", "bad", "sv92-fear-column", "The message climbs the tower faster than you do, and the lights go out floor by floor behind it. You can smell the routing office burning its papers. At the gate, a clerk chalks up your challenge without looking at you. One window at the top stays lit. Raiko stands in it with a last quiet drink, listening to the whole village turn against him."),
        ]),
    ],
    "Ashen Leaf Village": [
        interlude("Ashen Leaf Village", 20, "The Unsworn", [
            pg("The Appraiser", "The register annex, a stranger at the wall", "Toma Reed",
                "Don't stare. That's Kite Harrow. She's got a Central license, and she'll work for anyone who pays her.",
                "She's been in the annex since the gates opened. They gave her a chair, and they gave her tea. I've been mending their shelves for years and nobody's ever given me tea.",
                "She puts prices on things, warehouses and estates and whatever's left after a war.",
                "So what have we got that needs a price on it?"),
            { ...pg("Kite Harrow", "The annex wall, charts spread", "Kite Harrow",
                "You're blocking the light. No, stay. You're the one whose line grew a black flower.",
                "Your village hired me to price a season of graft-slats for an outside buyer. Nobody's told you what those are?",
                "They cut a future out of a person, a trade they'd have learned or a road they'd have taken, and they keep it in a strip of cedar. The person goes home and never misses it. The contract calls the strips stock.",
                "The buyer signs with a quartered circle. I've seen that mark in three villages now.",
                "And they don't want one shipment. They're asking what the whole system would cost."),
                choices: [
                    { text: "Look her in the eye. \"People aren't stock.\"", nextPage: 2 },
                    { text: "Ask her what a future actually sells for.", nextPage: 2 },
                    { text: "Tell her you want no part of the appraisal.", nextPage: 2 }
                ] },
            pg("The Refund", "The annex steps", "Kite Harrow",
                "People either tell me off or ask me the price, so here's the price. One good future sells for more than this whole annex. Nothing you say will change the figures, and I don't much like the figures.",
                "When a village pays an outsider to do its sums, somebody inside has stopped trusting the sums.",
                "I had a go at pricing your line as well. I got four different numbers, so I refunded that part of the fee. I don't enjoy refunds.",
                "I'll be back through."),
        ], [
            ch("Walk her to the gate, in front of everyone.", "good", "al20-met-her-eye", "She walks beside you in silence until the arch. 'The clerks will remember you walking me out,' she says. 'So will I.'"),
            ch("Memorize her charts before the clerks fold them away.", "neutral", "al20-took-her-measure", "The charts list yields by household and season. Under OUTSIDE PARTY, you find the name FIFTH ANCHOR. Harrow notices where you are looking and holds the chart open until you finish."),
            ch("Tell the clerks to escort her out. This village isn't for sale.", "bad", "al20-turned-your-back", "She packs without hurry, pays for the tea they gave her, and leaves a calling card on the desk anyway. Toma reads it aloud later: 'For when you find out what already sold.'"),
        ]),
        interlude("Ashen Leaf Village", 30, "Aren's Handwriting", [
            pg("The Joiner's Bench", "Toma's family workshop, sawdust in the lamplight", "Toma Reed",
                "Come in. Mind the shavings.",
                "That was Aren's bench. My mother's dusted it every morning since he died.",
                "I nearly showed you this after the archive, and then I lost my nerve.",
                "But more survey letters went out this week, and I know the children in three of those houses. So sit down. Please."),
            pg("The Letter", "A floor board up, oilcloth unwrapped", "Toma Reed",
                "Aren wrote it. Read the second line. You can see where his hand shook.",
                "He was building a water-screw, to lift water up to the terrace fields, and he'd filed a complaint against the pruning rites. Then he wrote me this: 'If they cut me, Toma, remember me arguing.'",
                "A month later he was quiet, and he stayed quiet. My mother thinks he was always like that.",
                "This joint came off the water-screw. I've tried it in the stream, and the water climbs. It really works."),
            pg("What He Was Becoming", "The bench, the letter between you", "Toma Reed",
                "So that's him. That's the part of him everyone's forgotten.",
                "I've never shown this to anyone. It talks about the pruning rites, so if they find it they could come for me, and now for you as well. I probably should have said that before you read it.",
                "Say something. Please."),
        ], [
            ch("\"Let's finish Aren's water-screw. I'll help you build it.\"", "good", "toma-hope", "His grip loosens on the joint. He sets it on the bench, wipes his face with his wrist, and reaches for paper. 'Then we'll need better tools,' he says."),
            ch("\"I'll keep the letter safe. That's all I can promise yet.\"", "neutral", "toma-caution", "He nods slowly, wraps the oilcloth, and shows you which floorboard it goes under. 'That's more than anyone else has ever done,' he says."),
            ch("\"Burn it, Toma. Before it gets you pruned too.\"", "bad", "toma-doubt", "He stares at you, and then laughs once, badly. 'You sound like the survey. You sound sensible.' He hides the letter back under the floor anyway."),
        ]),
        interlude("Ashen Leaf Village", 42, "Pruning Season", [
            { ...pg("Tea at the Reeds'", "Ash-house row, Toma's family door", "Toma Reed",
                "My mother has been asking to meet you for weeks. Word about my shinobi friend reached her sewing circle before it reached me, which tells you everything about this village.",
                "It'll be an hour. She'll pour tea, show you my baby drawings, and send us off with bread. Completely painless, I promise.",
                "One thing first, and then I'll stop being strange about it. In the workshop, behind Aren's bench, his tools used to hang on the wall. She painted over that wall years ago, and the shapes still show through. I don't think she sees them.",
                "Have a look at them while we're there. Just please don't bring them up in front of her. I'm not ready for that conversation."),
                choices: [
                    { text: "Go in for tea.", nextPage: 1 }
                ] },
            pg("Sera Reed", "The Reed kitchen, tea and a proud wall", "Sera Reed",
                "So you're the one keeping my Toma out at all hours. Sit down, sit down. Toma, love, fetch the good cup.",
                "Has he told you about his brother? Aren, my eldest. He was a quiet, dutiful boy, happiest at his workbench from the day he could walk. Some mothers get the arguing kind of son. Not me. Not with Aren.",
                "He never gave me one gray hair, that boy.",
                "You've stopped eating, dear. Have more bread. Now, where did I put the album? There's a lovely one of him at that bench."),
            { ...pg("The Painted Wall", "The workshop, ghost outlines behind the bench", "Narrator",
                "While she hunts for the album, you drift to the workshop doorway.",
                "The wall behind the bench is painted cream. Under the paint you can still make out where the tools used to hang: two saws, a row of chisels, a large auger. Higher up is the outline of a drafting square, where a boy would have to stretch to reach it.",
                "Below the square, the cream paint is scuffed in two narrow arcs. The tools were already gone by then, and somebody kept reaching up for that one anyway. Toma sees the marks and stops in the doorway.",
                "In the kitchen, Sera laughs at something in the album. The kettle sings. Neither of you points at the square."),
                choices: [
                    { text: "Ask Sera, gently, what Aren used to argue about.", nextPage: 3 },
                    { text: "Say nothing. Memorize every outline.", nextPage: 4 }
                ] },
            { ...pg("The Edit Holds", "The kitchen, album open", "Sera Reed",
                "Argue? My Aren? Oh, you're thinking of another family, dear. The Kellers, three doors down. Those boys argue.",
                "Although. There was one supper. Aren stood up and said something about... water, I think. Water, or the fields, or...",
                "Isn't that funny. It's like reaching into a pocket and finding a hole. I was sure I kept something there.",
                "Well. He apologized the next morning. He always apologized so nicely, my Aren. Didn't he, Toma? More tea, dear?"),
                choices: [
                    { text: "Let it drop.", nextPage: 4 }
                ] },
            pg("The Dish Towel", "The Reed kitchen after tea, cups waiting by the basin", "Toma Reed",
                "Blue cup first. The glaze chips if it hits the iron one.",
                "You're washing faster than I can dry. Give me a moment.",
                "Sorry. It's easier to talk about cups.",
                "Pass me the iron cup anyway."),
            pg("Leaving Warm", "The row at dusk, Toma silent beside you", "Toma Reed",
                "So now you've met my mother. She's kind, and she's happy, and she remembers the wrong son.",
                "I can't work out whether telling her would help her or only help me.",
                "If we write down what we saw, that's evidence, and they could survey her for it. If we don't, it might go the way the rest of him went.",
                "Thanks for eating all that bread. She'd have noticed if you hadn't."),
        ], [
            ch("Copy the wall's outlines tonight, exact and to scale.", "good", "al42-filed-a-report", "You measure and copy the tool outlines, adding the date but leaving off the family's name. Toma checks your drawing against the wall. 'Thank you,' he says. 'I was afraid I'd start forgetting them too.'"),
            ch("Keep it all in your head. Paper gets people surveyed.", "neutral", "al42-kept-the-count", "You repeat the list together as you walk home: two saws, the chisels, the auger, and the drafting square. There is no paper for the survey to find. By the end of the row, Toma has already left out the auger once."),
            ch("Chip one painted outline off the wall as hard proof.", "bad", "al42-burned-a-blank", "You return to the workshop and wrap a flake of paint in a napkin. Toma looks at the bare patch you have left. On the way out, Sera hugs you and thanks you for listening. You keep the napkin out of sight."),
        ]),
        interlude("Ashen Leaf Village", 58, "Mori's Cut", [
            { ...pg("The Bloom Charts", "Mori's study, forty years of charts", "Elder Mori",
                "Close the door and sit down, please.",
                "This book records every black flower of the last forty years. The other is the survey's pruning schedule. It lists whose future is to be cut, and when.",
                "I am going to leave them both open while I refill the tea. It takes me some time these days.",
                "You can read them or close them. I won't ask which."),
                choices: [
                    { text: "Read both books, side by side.", nextPage: 1 },
                    { text: "Close the books. \"Just tell me plainly, Elder.\"", nextPage: 2 }
                ] },
            { ...pg("The Pattern", "The study, charts under lamplight", "Narrator",
                "It takes ten minutes to see the pattern.",
                "A black flower blooms on a household's fence. Three to five seasons later, that same household appears on the pruning schedule. The bigger the bloom, the shorter the wait. In forty years of pages, the pattern never misses.",
                "The survey counts the flowers so it knows whom to cut. The bread and congratulations arrive months before the orders do.",
                "Mori returns with the tea. 'That's how I knew who would be next,' he says. He puts your cup beside the schedule. 'You deserved to know sooner.'"),
                choices: [
                    { text: "Pour the tea.", nextPage: 3 }
                ] },
            { ...pg("Plainly, Then", "The study", "Elder Mori",
                "The flowers are not blessings. When a fence blooms, someone in that house is cut within three to five seasons.",
                "I can show you forty years of it. There are no exceptions.",
                "I worked it out when I was young. I went on writing it down, and I never warned one family.",
                "I could teach you to read them, if you want that."),
                choices: [
                    { text: "Decide.", nextPage: 3 }
                ] },
            pg("The Heaviest Thing He Owns", "The study, tea going cold", "Elder Mori",
                "There is one thing first. You will not find the Reeds in the schedule. I took their page out years ago, so that nobody would go back to that house.",
                "Be careful what you copy, and where you leave it.",
                "I'm seventy, and somebody else ought to know what the flowers mean.",
                "Do you want to learn?"),
        ], [
            ch("\"Keep the reading, Elder. I'd rather fight it than forecast it.\"", "good", "al58-refused-the-cut", "He puts both books back on the shelf. 'Then help me stop the next survey,' he says. 'I've spent enough years predicting it and doing nothing.'"),
            ch("Learn the rule of the pattern, but refuse the names.", "neutral", "al58-took-note", "You write down only the rule: bloom size, seasons until the cut, and how one predicts the other. It fits in seven lines of your own cipher, with no household names. Mori nods and marks your page with a dry leaf."),
            ch("Learn everything. Names, seasons, all forty years of it.", "bad", "al58-took-the-knowledge", "By midnight, you can look at a bloom chart and work out when somebody in that house will be cut. Mori helps you copy the names and dates. 'Now you know what I knew,' he says. 'And how long I stayed quiet.'"),
        ]),
        interlude("Ashen Leaf Village", 70, "The Register Opens", [
            pg("Your Survey", "The register annex, your name on the day's list", "Registry Duty Clerk",
                "There you are. This is your routine survey. Everyone of rank gets one to record what they are becoming, and yours is overdue, mostly because the wall keeps misfiling you.",
                "Normally this is where I ask what you've been becoming since your signing, you lie a polite amount, and we both go to lunch.",
                "Except I pulled your record slat this morning, to prepare.",
                "I have been a duty clerk for nineteen years. I need you to look at your own line and tell me I'm not seeing what I'm seeing."),
            { ...pg("The Old Scar", "Your slat, under the good lamp", "Narrator",
                "There is your signing. There is the black flower, pressed into the grain like a seal.",
                "And there, running through the section where your intended future should be written, the cedar is scarred. Someone cut it out. The cut is tidy and healed over. Your line breaks off there the way Jorun's bridge drawing did.",
                "The scar is old. It is older than your signing, and older than your arrival in this village. Someone pruned your future before Ashen Leaf ever met you, and the wall has been trying to file the wound ever since.",
                "It doesn't mean you have no future. One future you once intended was cut out so completely that no record can name it.",
                "As you stare at it, the black flower turns on your line, slowly, until it points straight at the scar. It has been trying to show you since the day you signed."),
                choices: [
                    { text: "You wrote 'strongest alive.' Look at what's left of that answer.", nextPage: 2, requireTrait: "al4-become-strongest" },
                    { text: "You wrote 'build something lasting.' Look at what's left of it.", nextPage: 3, requireTrait: "al4-become-builder" },
                    { text: "You couldn't answer the fourth question. Could the scar be connected?", nextPage: 4, requireTrait: "al4-become-unknown" },
                    { text: "Stare at the scar. Whatever you once answered, this came first.", nextPage: 5 }
                ] },
            { ...pg("The Wounded Answer", "Your line, under the lamp", "Narrator",
                "At your signing, you told the wall you would become the strongest shinobi alive. The ink of that answer sits directly on top of the old scar.",
                "Someone cut one of your futures out before you ever reached Ashen Leaf. Whether that is why you chose strength, the wall can't say.",
                "The grove, the archive, and the Rootfire tested the person you are now. Whatever was taken, those wins were yours."),
                choices: [
                    { text: "Call for Mori.", nextPage: 5 }
                ] },
            { ...pg("The Wounded Answer", "Your line, under the lamp", "Narrator",
                "At your signing, you told the wall you wanted to build something that outlasts you. The ink of that answer sits directly on top of the old scar.",
                "One earlier plan for your life was cut out. Whether it was a plan to build anything, the wall can't say.",
                "You think of the joint Toma saved from Aren's water-screw. Somebody cut that plan out too, and the joint still works."),
                choices: [
                    { text: "Call for Mori.", nextPage: 5 }
                ] },
            { ...pg("The Wounded Answer", "Your line, under the lamp", "Narrator",
                "At your signing, you told the clerk you didn't know what you intended to become. The quill dragged. The wall waited for a word that should have been there.",
                "The cut offers one reason the answer felt missing. An earlier plan for your life had already been taken out of the record.",
                "The scar shows one earlier choice was removed before Ashen Leaf asked its question. It says nothing about what you choose next."),
                choices: [
                    { text: "Call for Mori.", nextPage: 5 }
                ] },
            { ...pg("What Mori Sees", "The annex, Mori summoned, door barred", "Elder Mori",
                "Move the lamp closer. Hm.",
                "Every pruning cut I have examined carries a stamp, a season and the keeper's mark. Yours has none of them. I can't tell you who did this, or why nobody recorded it.",
                "The flower on your line was never an honor. The wall has seen this kind of damage before, and it has been trying to point at yours.",
                "Your arrival record says the road opened under you before you reached our gate. It may be connected. Tell us what you remember, even if it isn't much."),
                choices: [
                    { text: "Tell them what you remember.", nextPage: 6 }
                ] },
            pg("Pending", "The annex, your slat on the table between three people", "Registry Duty Clerk",
                "So. Nineteen years of filing, and today I have a Jonin with a pruning scar older than their record, no stamp, and a flower that points at wounds.",
                "I have to write something in the survey book. The survey reads what I write, and what I write follows you.",
                "Mori can advise you, but I'll write what you ask me to. It's your record.",
                "Tell me what to write, Jonin."),
        ], [
            ch("\"Write the truth: cut by hands unknown. And that I want it back.\"", "good", "al70-claimed-the-name", "The clerk writes it in full and stamps it with a hand that isn't quite steady. On the wall, one more petal opens on your line. The survey will have read the entry by tonight."),
            ch("\"Write 'pending.' The wall has kept my secret this long.\"", "neutral", "al70-erased-the-name", "'Pending,' the clerk writes, with visible relief. Mori puts his glasses back on and says nothing. The survey book closes on that one word. The scar stays out of it, and the survey has nothing of yours to cut yet."),
            ch("\"Write that the scar is for sale. Let's see who comes to buy.\"", "bad", "al70-traded-the-name", "The clerk stares, then writes your answer. Within the week, two survey officers and Harrow ask to view your line. You note each request, hoping one will lead to whoever made the cut."),
        ]),
        interlude("Ashen Leaf Village", 80, "Harrow's Shortcut", [
            pg("The Buyer's Terms", "The orchard gate at dusk, Harrow waiting", "Kite Harrow",
                "Walk with me. I finished pricing the graft-slats today.",
                "The buyer had one question, and they put it in writing. 'Do the fresher ones travel?'",
                "So I named a price nobody sane would pay. They doubled it and didn't ask why."),
            { ...pg("The Bud", "The orchard wall, her charts under her arm", "Kite Harrow",
                "They want something special next season, a person this time, young and living and not cut yet. They'd like me to suggest a few.",
                "I haven't named anyone. I caught myself thinking 'yet,' and I didn't care for it.",
                "You'd do something decent and expensive with this. Go on. What is it?"),
                choices: [
                    { text: "\"Kill this market. You're the only one who can.\"", nextPage: 2 },
                    { text: "\"Start with everything you know about the buyer.\"", nextPage: 2 }
                ] },
            { ...pg("The Pipe Under the Hearth", "The orchard wall, a copied schematic held up against the dusk", "Kite Harrow",
                "I followed the shipments. This is a copy of the schematic.",
                "There's a lower line out of your Rootfire. It runs into the same system as Stormveil's Engine, Frostfang's Vault and Moonshadow's Mirror.",
                "The name on that system is Hollow Gate."),
                choices: [
                    { text: "\"Say that name again.\"", nextPage: 3 }
                ] },
            { ...pg("Four Lines, One Drain", "The orchard gate, lanterns coming on, the schematic folded away", "Kite Harrow",
                "Every line has a label on it. Yours is futures, the lives people never got to have. Stormveil's is the reasons people fight. Frostfang's is the choice to leave, and Moonshadow's is trust. I read that last one three times.",
                "I can vouch for yours, because I've seen the shipping logs. The other three I'd want to check before I put my name to them.",
                "Hollow Gate is the old Sunken Court machine. Your Rootfire keeps enough to warm the village, and the rest goes down to feed that.",
                "Hoshina has signed for that lower line every year for thirty years. She knows where it goes."),
                choices: [
                    { text: "Hear the rest of what she holds.", nextPage: 4, trait: "al80-named-hollow-gate" }
                ] },
            pg("What Harrow Holds", "The orchard gate, lanterns coming on", "Kite Harrow",
                "I've got the shipping route, the agent's alias, and a sample manifest with Ashen Leaf's stamps all over it.",
                "Your village has already sold them a sample. I was hired to price the rest.",
                "If I cross this buyer I lose my license in four villages, and I'm fairly sure I'm about to. So where do we start?"),
        ], [
            ch("Burn the manifest together, and give Mori the buyer's name.", "good", "al80-pulled-her-back", "She strikes the match herself and holds it a moment too long before dropping it. 'There goes my retirement.' She watches the buyer's name curl black before she turns away. By morning, Mori has the alias. Harrow stays at his table long enough to answer every question, without an invoice."),
            ch("Split the work: she stalls the buyer while you copy everything.", "neutral", "al80-split-the-draw", "Before midnight, you copy the route, the alias, the manifest, and the stamps into your cipher. Harrow feeds the buyer polite delays billed as due diligence. 'If anyone asks, I've never met you,' she says. 'I've signed worse contracts.'"),
            ch("Tell her to take the deal and keep her seat at that table.", "bad", "al80-let-her-burn", "She considers it. 'I can stay in contact without giving them a person.' She offers the buyer a warehouse of expired stock and gives you a copy of the receipt, including the delivery address."),
        ]),
        interlude("Ashen Leaf Village", 88, "The Wet Field", [
            { ...pg("The East Channel", "The east terrace channel at night, lamplight on low water", "Toma Reed",
                "You came. Good. Keep your voice down and your boots on the stones, the mud here eats people's ankles.",
                "This channel's meant to be full in planting season. The terraces have been short of water for thirty years.",
                "So I've made a new joint, from Aren's old one and the measurements in his workshop, and Jorun helped me fit it. The frame's already in the channel.",
                "If it works, we can show Hoshina what Aren was trying to build. If it doesn't, we try again. I'm talking too much. My hands are shaking. Let's get started."),
                choices: [
                    { text: "\"The footbridge held under our weight.\"", nextPage: 9, requireTrait: "sf-al-repaired-first" },
                    { text: "\"You brought the extra lamp.\"", nextPage: 10, requireTrait: "sf-al-followed-cart" },
                    { text: "Show me where to brace the frame.", nextPage: 1 }
                ] },
            pg("Hands Remember", "Jorun planing a housing board by lamplight", "Narrator",
                "Jorun works with his eyes half closed, planing the housing boards by touch.",
                "'Move the left mount,' he says. 'No. Not that far. Half a thumb.' His hands find the angle before he seems to understand why.",
                "'I have never built a thing like this in my life,' he tells nobody, and sets the joint anyway, correct to the grain.",
                "Toma watches the whole thing and goes quiet. 'Twenty years of chairs,' he says at last, 'and his hands still know the bridge.'"),
            { ...pg("The First Turn", "The screw lowered into the channel, rope taut", "Narrator",
                "The three of you lower the screw into the channel on ropes. Cold water climbs your sleeves. Somewhere above, a night bird complains about the lamplight.",
                "Toma releases the brake. The screw turns once, beautifully. Then it stutters, grinds sideways, throws a sheet of water across all three of you, and stops with a crack. One vane has split along the grain.",
                "Toma drops the wet rope and swears quietly, the way you do in a house where someone is sleeping.",
                "Jorun hauls the screw half out and holds the lamp to it. He says it can be fixed tonight, but not quickly, and someone will have to put their hands in the cold water. Toma stares at the split vane and doesn't move."),
                choices: [
                    { text: "\"I told you to burn Aren's letter because I was afraid. I called it sense. It wasn't.\"", nextPage: 3, requireTrait: "toma-doubt", trait: "al88-repaired-trust" },
                    { text: "Carve the builders' names into the housing first: A. Reed and T. Reed.", nextPage: 4, trait: "al88-named-the-builders" },
                    { text: "Get into the channel and hold the frame while they reset the vane.", nextPage: 4 }
                ] },
            { ...pg("Trust Catches Up", "The channel bank, the lamp between you", "Toma Reed",
                "Don't say it again. Once was enough.",
                "You were scared it would get me hurt. I worked that out a while ago. I just wanted to hear you say it.",
                "I still don't know if I forgive you. Help me make this thing work and we'll start there.",
                "Now get in the water and hold the frame. And pass me the mallet. The wooden one."),
                choices: [
                    { text: "Get in the water.", nextPage: 4 }
                ] },
            { ...pg("The Water Climbs", "The screw turning, water rising up the flights", "Narrator",
                "The second turn is nothing like the first. The screw bites, steadies, and begins to lift, and the sound it makes is low and even, like a man humming over a workbench.",
                "Water reaches the first terrace flight, then the second, in a steady stream.",
                "'It climbs,' Toma says. Then again, quieter, to himself: 'It climbs.' He scrubs his face with a muddy wrist and leaves it dirtier. 'He was right. Roots take me, he was right.'",
                "A lamp comes down the terrace path. It is Sera, carrying tea and dry cloth. Her son has been sneaking out at night, and mothers notice. She looks at the machine a long moment, then at the numbers scratched on Aren's old joint. 'That's Aren's three,' she says. 'He never closed his threes.'"),
                choices: [
                    { text: "Watch the water keep climbing.", nextPage: 5, trait: "al88-water-proven" }
                ] },
            { ...pg("The Number", "Wet chalk figures on a channel stone", "Toma Reed",
                "Jorun, check the flow and lift against Aren's figures. How far up the fields will it reach?",
                "Ninety mouths. That's what the east terraces can feed if we keep this running through the cold. Aren worked it out, and here it is, without burning a single future.",
                "It won't heat anybody's house, and ninety isn't four hundred. But that's ninety people nobody has to be cut for. We could have had this twenty years ago.",
                "So it works, and we can prove it works, and the burning's at frost-fall. Somebody has to take it to Hoshina."),
                choices: [
                    { text: "Set Aren's model beside the working machine.", nextPage: 6, requireTrait: "al65-saved-the-screw", trait: "al88-ninety-mouths" },
                    { text: "Let the numbers stand on their own.", nextPage: 11, trait: "al88-ninety-mouths" }
                ] },
            { ...pg("The Model and the Machine", "The little model turning beside its full-grown self", "Toma Reed",
                "You kept it. After the crates and the squad and all of it, you kept it. Look at the two of them going round together.",
                "See the cracked vane? That's Aren's repair. The big one proves it works, but this is what proves it was his.",
                "Somebody has to put it in front of Hoshina and say his name. I could, or you could. I don't mind which. I just don't want us to get halfway and stop."),
                choices: [
                    { text: "\"We built your brother's answer. Now I'll carry it to her.\"", nextPage: 11, requireTrait: "toma-hope", trait: "al88-reed-proof-ready" },
                    { text: "\"You trusted me with the letter. Trust me with the proof.\"", nextPage: 11, requireTrait: "toma-caution", trait: "al88-reed-proof-ready" },
                    { text: "\"Let me carry Aren's model to Hoshina and show her the proof.\"", nextPage: 11, requireTrait: "al88-repaired-trust", trait: "al88-reed-proof-ready" },
                    { text: "\"This belongs with his family. Let the Reeds carry the model and letter. I'll keep the door open.\"", nextPage: 7, requireTrait: "toma-hope", trait: "al88-reed-proof-deferred" },
                    { text: "\"This belongs with his family. Let the Reeds carry the model and letter. I'll keep the door open.\"", nextPage: 7, requireTrait: "toma-caution", trait: "al88-reed-proof-deferred" },
                    { text: "\"This belongs with his family. Let the Reeds carry the model and letter. I'll keep the door open.\"", nextPage: 7, requireTrait: "al88-repaired-trust", trait: "al88-reed-proof-deferred" },
                    { text: "Keep the model to yourself. Let that be your part.", nextPage: 8 }
                ] },
            { ...pg("You Carry the Door", "The channel bank, Toma holding the model", "Toma Reed",
                "I'll carry the model and the letter, then. You keep the door open so my mother can get through it.",
                "And don't think that's the small job. If the guards change their minds, you're the only one of us who can do anything about it. Afterward you're eating at our house, and I'm not arguing about that part.",
                "I hid his letter under the floorboards for years. Now I can show Hoshina that his machine works.",
                "Thank you for helping us get this far."),
                choices: [
                    { text: "Let it be theirs to say.", nextPage: 11 }
                ] },
            { ...pg("Grateful Is Not Ready", "The channel bank, the model still in your own hands", "Toma Reed",
                "You saved Aren's model from the squad. I'm grateful for that. But we need to agree on what happens to it now.",
                "It is still built from what is left of my brother's work. Keeping it in your coat doesn't make it yours, and it doesn't speak for him or for my mother.",
                "Keep it safe tonight. After the tower, we work out where it belongs. Just don't walk it upstairs and put it in front of her like it's your proof to give."),
                choices: [
                    { text: "Keep the model. Walk on.", nextPage: 11, trait: "al88-unfinished-answer" }
                ] },
            { ...pg("The Wider Wedge", "The channel bank, Toma sorting wet wedges beside the frame", "Toma Reed",
                "That ugly offcut held the bridge. I've brought wider wedges for the frame.",
                "I thought that board needed to fit tight. You were right to leave it room to move.",
                "Hold this wedge against the housing while I turn the screw. We'll see whether it shifts."),
                choices: [
                    { text: "Hold the wedge. Wait for the fit.", nextPage: 1 }
                ] },
            { ...pg("The Extra Lamp", "The channel bank, two lamps beside Toma's clamp bag", "Toma Reed",
                "I still think we chose the plates and the bridge in the wrong order. I brought a second lamp anyway.",
                "The plates are safe. Next time we have two jobs, I'd like to see what I'm repairing.",
                "Put one lamp where Jorun can see the grain. Keep the other low for our hands."),
                choices: [
                    { text: "Set the lamps. Take the wet side.", nextPage: 1 }
                ] },
            pg("The Water Keeps Climbing", "First gray light, the water still climbing", "Narrator",
                "By first light the tea has gone cold. Water is still climbing through the screw.",
                "Jorun sits on the bank flexing his warm hands, unsettled and grinning about it. Sera folds the drying cloth, then unfolds it, then folds it again.",
                "Fourteen names are still on the transfer register, wherever those people are sleeping tonight, and frost-fall is getting closer.",
                "Toma scrubs the mud off his jaw with his wrist and looks at you. 'Well,' he says. 'How do you want to do this?'"),
        ], [
            ch("Wake the terrace houses. Let them see it climb.", "good", "al88-proved-the-winter", "By sunrise forty people crowd the terrace edge while children race the water up the flights. Toma answers questions until his voice gives out. At the back, a gray-coated surveyor watches the screw complete another turn, closes an empty report cover, and starts uphill."),
            ch("Keep it quiet. Record every number: flow, lift, reach, mouths fed.", "neutral", "al88-held-the-proof", "You measure everything twice by lamplight and carry the figures to Mori before the village wakes. He reads them in silence, then opens his testimony book to a fresh page and writes until his hand cramps. The proof is signed and safe."),
            ch("Let the survey hear just enough to come looking.", "bad", "al88-baited-the-survey", "You leave the machine running where the surveyor will find it. Toma watches from the bank as she measures the flow and writes her report. 'Now she knows exactly where it is,' he says. 'We'd better hope Hoshina listens.'"),
        ]),
        interlude("Ashen Leaf Village", 92, "Witnesses", [
            pg("The Last Road", "The kiln road at dawn, three figures waiting", "Narrator",
                "Word has spread that you mean to face Hoshina at frost-fall. All along the row, windows are lit and shutters stand open.",
                "Toma falls in beside you without a word. Three more people are waiting for you on the kiln road. By the look of them, they have been out here since before first light."),
            { ...pg("The Mother", "The road, Sera Reed stepping forward", "Sera Reed",
                "Don't look so alarmed, dear. Toma told me where you'd be walking. He tells me things now. We're practicing that, the two of us.",
                "He showed me Aren's letter this week. I knew whose hand it was before I'd read a word.",
                "I washed ink out of that boy's sleeves for years. That was my job, apparently. Washing his shirts and forgetting him. No. That came out wrong. I am angry, and I am very new at it, and I keep saying it badly.",
                "I want to tell the village what happened to Aren. I've seen his work now. I can stand up next to you and say it was real, and I'd like to see them tell me I'm mistaken."),
                choices: [
                    { text: "\"You and Toma should bring the model and letter. I'll help you reach Hoshina.\"", nextPage: 2, requireTrait: "al88-reed-proof-deferred" },
                    { text: "Stop at the east channel on the way, so she can see it still running.", nextPage: 4, requireTrait: "al88-water-proven" },
                    { text: "\"That helps. Walk with us.\"", nextPage: 7 }
                ] },
            { ...pg("This Part Is Ours", "The road, Sera and Toma with the model and the letter", "Toma Reed",
                "You were right to let us carry this. I've got the model, I've got the letter, and I've got my mother, who's been up since the middle of the night.",
                "Just walk us to the tower. We'll do the talking when we're inside.",
                "If the guards shut the door, open it again."),
                choices: [
                    { text: "Let Sera speak first.", nextPage: 3 }
                ] },
            { ...pg("The Threes", "The road, Sera holding the letter flat", "Sera Reed",
                "I've been practicing on the kettle. I start with his threes, and then I'm telling it about his temper, and then it boils and I've got nowhere.",
                "He was angry a great deal, my Aren, and I loved every loud inch of him. I can say that aloud now. I'd like to say it to her face.",
                "All those winters I thanked the roots for a quiet son. I want to take it back where she can hear me. Walk me to the door, dear. I'll do the rest."),
                choices: [
                    { text: "Walk them to the tower.", nextPage: 7 }
                ] },
            { ...pg("The Better Winter", "The east terrace channel, dawn water running", "Toma Reed",
                "Come and look at the water before we go. I look at it every morning, I can't help it.",
                "It hasn't stopped since the trial. Jorun comes down and listens to it. He says he's checking the housing.",
                "That's the whole east terrace, and the Rootfire's got nothing to do with it. So whatever happens at the tower, this works."),
                choices: [
                    { text: "\"And the terrace houses saw it climb. The whole row saw.\"", nextPage: 5, requireTrait: "al88-proved-the-winter" },
                    { text: "\"Hoshina already knows. Her own survey watched it run.\"", nextPage: 6, requireTrait: "al88-baited-the-survey" },
                    { text: "Say nothing more and walk on.", nextPage: 7 }
                ] },
            { ...pg("What They Saw", "The channel, doors opening along the terrace row", "Toma Reed",
                "They did, didn't they? There were forty of them, half of them in their nightclothes, and more come down to look every day.",
                "Hoshina can argue with Mori's book all she likes. She can't argue with forty people who got their feet wet.",
                "Aren would've been out here talking to every single one of them. You'd never have got him as far as the tower."),
                choices: [
                    { text: "Walk on.", nextPage: 7 }
                ] },
            { ...pg("The Dry Report", "The channel, a gray figure gone from the tree line", "Toma Reed",
                "A gray coat walked past this field three times this week, counting on her fingers like we couldn't see her from the water. You wanted the survey to notice. It noticed.",
                "So Hoshina must have the report by now, and I'd love to hear how she explains it.",
                "I hate that it worked. Next time you want to use our field as bait, give me a day's warning. I'd have tidied up."),
                choices: [
                    { text: "Walk on.", nextPage: 7 }
                ] },
            { ...pg("The Keeper of Records", "The road, Mori with a bound book and a second stack tied in survey string", "Elder Mori",
                "These are forty years of bloom charts. I wrote every page by hand and signed my name at the bottom.",
                "And these are the survey office's shipping logs. I counted the flowers. I never counted what the cuts took from people, or where it was sent.",
                "Enough of it burned here to keep us warm. The rest went below. I'm going to read the number in the tower and let the village decide what to do with me.",
                "I signed them because that was the rule of the office. I would like it to be some use today.",
                "Take both stacks, please. They are heavier than they look. And when this is done, help me plant something. I have spent forty years writing down what was cut."),
                choices: [
                    { text: "\"Open the book, Elder. Read me the east channel pages.\"", nextPage: 8, requireTrait: "al88-held-the-proof", trait: "al92-gate-witnessed" },
                    { text: "Show Mori the names carved into the housing.", nextPage: 9, requireTrait: "al88-named-the-builders", trait: "al92-gate-witnessed" },
                    { text: "Take the book, and walk on.", nextPage: 10, trait: "al92-gate-witnessed" }
                ] },
            { ...pg("A Count That Argues", "Mori turning the east channel pages, wetting his thumb, losing his place once", "Elder Mori",
                "Here are the channel pages. They record the flow, the lift, how far up the fields it reaches, and how many people it can feed. I measured at the worst stretch, in the driest week. No clerk alive can call these numbers generous.",
                "She asked for an alternative. This is one, signed and dated.",
                "I would like to read it to her myself, if you'll let me. I have only ever brought her the other kind of figures."),
                choices: [
                    { text: "Walk on together.", nextPage: 10 }
                ] },
            { ...pg("The Signatures", "His thumb on the carved housing plate", "Elder Mori",
                "You carved the builders' names into the housing. A. Reed. T. Reed. And under them, room for more.",
                "In forty years I have never once signed for something being built.",
                "When this is over I would like to add mine underneath, as the witness. I'll bring my own knife."),
                choices: [
                    { text: "Walk on together.", nextPage: 10 }
                ] },
            pg("The Third Figure", "The road's bend, a survey officer waiting alone", "Narrator",
                "The third figure stands alone in survey gray, off schedule, with both hands kept where you can see them.",
                "'There are still fourteen names on the transfer register,' the officer says quietly, not quite looking at you. 'I can't tell you who's out and who's still in the rows. The order calls them all kiln stock either way, and I'm the one who countersigns it.'",
                "'Some of us joined the survey to keep records, not to feed fires. If someone walked to the tower today with the village behind them, some of us might countersign very slowly.'",
                "The officer looks straight at you, plainly frightened, and then slips away between the trees."),
            pg("The Village Behind You", "The tower road, doors opening along the row", "Toma Reed",
                "Look, the doors are opening all the way down the row.",
                "My mother told her sewing circle, so that's everybody. Jorun's bringing his bridge drawings, don't ask me why. Imera's already ahead of us, and somebody's packed bread.",
                "How do you want to do this?"),
        ], [
            ch("Walk in the open, slowly, letting anyone fall in beside you.", "good", "al92-carried-their-trust", "Sixty people reach the tower gate with you, and not one of them is armed. Someone hands the survey officer an order to clear the road, and the officer can't seem to find a pen. Imera names the guard who signed Sena's transfer. The sergeant lowers his weapon and opens the gate. Sera leads the families through."),
            ch("Go in through the survey door, with Mori's book and the officer's word.", "neutral", "al92-took-the-count", "The officer lets you and Mori in by the survey door, and the families wait outside in the cold. A clerk carries your request for an audience up to Hoshina. You sit on the petitioners' bench with the shipping logs open on your knees."),
            ch("Warn Hoshina that you are coming to make her answer for the people she pruned.", "bad", "al92-wore-their-fear", "Your warning reaches the tower ahead of you. When you arrive, the guard at the gate has been doubled, and the sergeant calls Mori by name and sends him home. The families keep following, but they leave a wider gap behind your party."),
        ]),
    ],
    "Frostfang Village": [
        interlude("Frostfang Village", 20, "The Unsworn", [
            pg("Hazard Pay", "Second roll call, a bare-wristed woman leaning on the roll stone", "Kite Harrow",
                "You're looking at my wrist. Yes, it's bare. I'm a contractor with a Central license. Kael pays me double and calls it hazard pay. I framed the invoice.",
                "The hazard is that I can leave. That's all. I can walk out mid-job. A marked soldier can't.",
                "Frostfang will pay twice the rate for someone who is still free to leave. That's flattering, at least for me.",
                "I've worked all four villages. This is the only one that turned leaving into a specialist skill."),
            { ...pg("The Outside View", "The wall walk, lantern lines humming overhead", "Kite Harrow",
                "Since you're carrying my kit, I'll show you something. Remember the words they taught you at intake: checked, counted, kept, warm.",
                "Watch the gate. It doesn't look at faces. It reads wrists. Someone could be freezing right in front of it and the gate would only care whether the mark is valid.",
                "The Roll was just people calling each other's names. Then somebody wrote it down and called it the Count, and now a plate does the listening.",
                "Feel the heat under these boards. There's no stove beneath this stretch of wall. I'd like to know what's warming it."),
                choices: [
                    { text: "Share your fire and rations with her at the change of watch.", nextPage: 2 },
                    { text: "Ask to read her license. All of it, terms included.", nextPage: 2 },
                    { text: "Call the next name on the roll and turn your back.", nextPage: 2 }
                ] },
            pg("The Anomaly", "The watch fire, snow ticking into the flames", "Kite Harrow",
                "I usually know what someone wants and what it would take to make them leave. I can't get a read on you.",
                "I bought the records I could find on you. There are gaps in them, and none explains why you came here. Normally I know more about someone by now.",
                "Here's my card. When you learn what's under the warm floor, come find me. I keep good records and I don't work for the Count.",
                "You take the fire. I've got a better coat."),
        ], [
            ch("Walk her to the gate at the end of the watch.", "good", "ff20-shared-the-fire", "She keeps half a step ahead until you reach the gate. 'People will notice you walking out with me,' she says. 'I appreciate it.' She shows her license, passes the plate without a reading, and waves once from the road."),
            ch("Read the license terms twice and memorize the exit clause.", "neutral", "ff20-read-her-license", "Clause nine: the contractor may terminate at will, and the Count may not compel return. It's one sentence, notarized in Central. Harrow lets you read it twice. 'Everybody skips that one,' she says."),
            ch("Turn your back and answer the roll louder than anyone.", "bad", "ff20-called-the-next-name", "You return to formation and answer your name loudly. Harrow leaves a card wedged in the roll stone anyway. Beneath her address, she has written: 'If you ever want to talk.'"),
        ]),
        interlude("Frostfang Village", 30, "The Ridge Roll", [
            pg("Nineteen Days", "The north tower at night watch, Yura with the roll book nobody assigned", "Captain Yura",
                "You're early. Sit down. I do this once a month.",
                "Ridge post four. Five of us, nineteen days in a storm. Three died, one walked off, and I came back. Afterward the Count took the whole post out of the records.",
                "So I keep my own. Solvei. Brahm. Ketta. Dren. I call the Roll for them, because nobody else does.",
                "Stay for it once. Then you'll know something about me that isn't in my file."),
            pg("The Struck Roll", "The tower rail, four names said into falling snow", "Captain Yura",
                "Solvei made these gloves on the fourth day. Brahm checked our kits so often that I still do it his way. Ketta sang when the wind got bad. I don't sing, so saying her name will have to do.",
                "Dren Coldewe left on day six. The Count calls him a deserter. On day nineteen, someone dragged me off that ridge. Command wrote down that I rescued myself. I was young, so I let them.",
                "I think it was Dren. I can't prove it. When I've called the four of them, I call myself, so that somebody answers.",
                "So when I shout at you lot about answering your names, that's why."),
            pg("The Left Glove", "The tower rail, snow collecting along the stone", "Captain Yura",
                "Before you say anything, let me fix your left glove.",
                "The cuff is tucked under your guard. Snow gets in there, your fingers go slow, and then someone else covers your side.",
                "Solvei used to catch mine before every patrol. Hold still.",
                "There. Go on, then."),
            pg("What You Do With Knowing", "The tower, the roll book closing, snow easing", "Captain Yura",
                "My commanding officer thinks I believe in the Count more than anyone here. Sova thinks I'm proof that it works. Kael promoted me himself.",
                "None of them know I keep an illegal roll for four people the Count erased.",
                "The book goes under that floorboard. You're the only other person who knows where it is.",
                "Well, say something. I've just shown you where I keep it."),
        ], [
            ch("\"Next month, call it with me. Two voices carry further.\"", "good", "yura-trust", "Yura opens the book again and writes your name in the narrow margin beside the next date. 'Second watch, third moon,' she says, checking the entry twice. 'Don't be late.' At the next Roll she leaves a pause after each name for you to fill."),
            ch("\"You're a better captain to those four than you are to the Count. I mean that as praise.\"", "neutral", "yura-respect", "She turns that over the way she checks a knot: twice, by feel. 'I'll take it,' she says finally. The book goes under the floorboard, and she starts assigning you the north watch more often, which in her language is a medal."),
            ch("Press her to name Dren as the rescuer she just said she cannot prove.", "bad", "yura-fear", "She shuts the book. 'I told you where my knowledge stops, and you pushed anyway. Now I wonder whether I should have shown you this at all.' The next watch roster has you posted south, away from the tower, for a month."),
        ]),
        interlude("Frostfang Village", 42, "The Half Count", [
            pg("Evening Check", "The east gate at evening check, Private Essen in the line, loud", "Narrator",
                "Private Essen joins the gate queue, shouting that his brother has been listed as absent without leave. His brother was sent to a ridge post, but nobody entered the assignment in the roster.",
                "He shows you the duty sheet. His brother's orders are there, signed and dated. Essen wants someone sent up to relieve him before the weather gets worse.",
                "Ahead, at the mark plate, Elder Sova takes each wrist with the same two-word routine: 'Check. Count.' Then she calls the next person.",
                "Essen reaches the plate still talking. He puts down his wrist mid-sentence."),
            pg("A Half Count Long", "The gate plate, Sova's thumb resting on Essen's wrist", "Narrator",
                "Sova holds his wrist on the plate half a beat longer than usual. You'd miss it if you weren't watching the rhythm. Her face doesn't change at all.",
                "The frost on the plate's rim creeps toward Essen's wrist, a finger-width, like something leaning in to drink.",
                "Essen stops in the middle of a word. He blinks, thanks Sova, and folds the duty sheet into his coat. He walks through the gate without mentioning his brother again.",
                "In the line behind him, nobody noticed anything. The check moves on: 'Check. Count.' Next."),
            pg("The Direction of Frost", "The gate's shadow, Yura fallen in beside you, voice low", "Captain Yura",
                "You saw that. She held him on the plate too long.",
                "He'll remember about his brother tomorrow. He just won't be bothered by it. He'll file a form and wait, and the wall will say he's calmed down.",
                "I've watched that frost move toward angry people for years and told myself it was weather.",
                "What did it take from him?"),
        ], [
            ch("Find Essen at mess. Tell him how he changed after the wrist check.", "good", "ff42-held-the-doubt", "You remind Essen of the duty sheet and describe what happened at the plate. He takes the sheet out again and reads it twice, like a man who knows he ought to be angry. That night he goes up the ridge without orders and brings his brother home. At breakfast, he moves his chair beside yours."),
            ch("Record what happened at the plate. Watch for it at later checks.", "neutral", "ff42-kept-the-count", "You note the time, the length of the check, and the direction of the frost. Over the following weeks, you record thirty checks. The plate holds longest when someone arrives angry or unwilling to obey. You hide the book beneath a loose floorboard."),
            ch("Report Essen's outburst to the duty officer, by the book.", "bad", "ff42-reported-the-doubt", "You report a disruption at evening check, resolved without incident. The duty officer thanks you. The next morning, Essen is flagged for extra checks. His next three rotations all bring him back through the same plate."),
        ]),
        interlude("Frostfang Village", 58, "Sova's Cut", [
            { ...pg("The Records Room", "Sova's records room, ledgers to the ceiling, the vault's meter humming in the floor", "Elder Sova",
                "Close the door. Tea's on the stove.",
                "Here's the plain version. The Roll is people calling names and people answering. The Count is the official book, and it decides who gets searched for. The Mark on your wrist is how the book finds you. The Vault is under this floor, and it feeds on what the marks collect.",
                "We only teach children about the Roll. The rest stays in these books.",
                "The vault keeps the village warm. Every time someone obeys while wanting to refuse, the mark takes a little of that refusal. The vault turns it into heat. This has gone on for ninety winters, and I've kept the records for forty of them.",
                "I don't wear a mark. Somebody has to read the meter without feeding it, and the meter is what tells us how much the vault takes. You could have bare wrists too, and my books with them. The readings are getting worse, and I need somebody to follow me."),
                choices: [
                    { text: "Read the meter's whole history, every winter, both books.", nextPage: 1 },
                    { text: "\"Just say the cost plainly, Elder.\"", nextPage: 2 }
                ] },
            { ...pg("Ninety Winters", "The records room, two ledgers open side by side", "Narrator",
                "You work through two pots of tea as Sova explains the figures. One column records heat supplied to the village. The other measures what the marks took from people to produce it.",
                "Each decade, the vault takes more for the same amount of heat. The Count compensates with more checks, deeper marks, and longer holds at the plate.",
                "At the bottom of the newest page, in Sova's steady hand, she has worked out the winter when the vault will need more than the village can give.",
                "'Six winters, at this rate,' Sova says. 'After that it will want more than everyone in Frostfang has got. We could all do exactly as we're told, every day of the year, and still freeze.'"),
                choices: [
                    { text: "Hear the rest of her offer.", nextPage: 3 }
                ] },
            { ...pg("Plainly, Then", "The records room, Sova's bare wrists flat on the ledger", "Elder Sova",
                "Plainly, then.",
                "Every time you bite your tongue and do as you're told, somebody's bunk stays warm that night. I'm the one who writes down how much it took out of you.",
                "I believed the trade was worth it. I've seen that heat keep children alive in storms that killed whole herds.",
                "But it wants more every year, and I don't know how to stop it without freezing those same children. I've never said that to anyone."),
                choices: [
                    { text: "Hear the rest of her offer.", nextPage: 3 }
                ] },
            pg("The Keeper's Exemption", "The records room, the meter humming, the pen waiting", "Elder Sova",
                "So that's the offer. My books, the meter, and bare wrists. And all of it on your shoulders instead of mine.",
                "One condition. I took Yura's ridge post out of the book. Command wanted to point at her and say you can leave a post up there all winter and somebody always walks home. I wouldn't give them that. Nobody reads the real page unless she says so.",
                "Somebody will have to take these books soon. What'll it be?"),
        ], [
            ch("\"Keep your exemption. I'll stay in the Count and fix it from inside.\"", "good", "ff58-stayed-in-the-count", "Sova holds her pen above the exemption line until the ink dries on it. Then she turns the page and enters your refusal instead, dated and witnessed. 'I'll keep the meter honest until you're ready,' she says. 'Now drink your tea. It's gone cold.'"),
            ch("Learn the meter's readings, but leave the exemption unclaimed.", "neutral", "ff58-asked-the-meter", "Sova sits you in front of the meter until you can read it without her: how much heat goes out, and how much the marks took to make it. You work out the winter it runs short, and she nods at the date. 'Now there are two of us who know,' she says. The exemption line stays blank, and you keep your mark."),
            ch("Take the exemption. Bare wrists, the books, and the outside view.", "bad", "ff58-took-the-exemption", "Sova removes the mark from your intake line. That night the plate at the gate stops reading you. You can still read every page in the keeper's book, but the Count can no longer read your wrist. Sova turns the book toward you and keeps one hand on its cover."),
        ]),
        interlude("Frostfang Village", 70, "The Mark That Stays Warm", [
            pg("The Warm Room", "The vault antechamber, unnaturally warm, a presentation case on black felt", "Seal-Keeper Vess",
                "Come in, come in. Feel that? Warmest room in the village. Perk of the trade. I'm Vess. Seal-Keeper, third generation, and tonight I have the pleasant duty.",
                "By commission of the Kage himself: a holder-grade mark, one of the few kept in this room. Not the recruit's line, not the officer's script. The holder's mark.",
                "The other marks bind you to the Count. This one works the other way round. Other people get marked to answer to your name. Wherever you fall, they have to come for you, and they can't refuse. It's guaranteed rescue for life, written into other people's arms.",
                "The Kage's words, exact: 'That one keeps walking out of my Count. Offer the anchor.' Captain Yura stands witness, as ordered. Shall we begin?"),
            { ...pg("The Plate Remembers", "The antechamber's mark plate, fogging before your wrist even touches", "Seal-Keeper Vess",
                "Rest your wrist on the plate so I can fit the mark. Oh. It's fogging again, just as the intake report described.",
                "There's a name in the frost. That name was struck from the Count before I became keeper.",
                "Wait. I need to explain something before we continue the ceremony. I looked into your first reading.",
                "The fog means this plate found a choice someone gave up, recorded under your name and dated before you reached Frostfang.",
                "You are not the dead person whose name came up at intake. Their old account is tangled up with a missing choice from your own history.",
                "You don't have to accept the new mark. We can look at the records first, if you'd like."),
                choices: [
                    { text: "You stood in the Count to guard others. Ask what the vault holds of yours.", nextPage: 2, requireTrait: "ff4-count-protector" },
                    { text: "You came repaying a rescue. Ask who paid for yours.", nextPage: 3, requireTrait: "ff4-count-repayer" },
                    { text: "You left your reason blank at intake. Ask what the plate found.", nextPage: 4, requireTrait: "ff4-count-unknown" },
                    { text: "Take your wrist off the plate and ask Vess for the ledger line.", nextPage: 5 }
                ] },
            { ...pg("A Guard's Reason, Audited", "The antechamber, your intake line copied out in Vess's file", "Narrator",
                "Vess pulls your intake copy, because you ask, and because keepers love an excuse to open files.",
                "There is your answer in Sova's hand: so the cold takes nobody on my watch. An older collection stamp sits underneath it. The stamp was already there when you arrived.",
                "Vess can't tell what happened from this page alone. He can tell that one past decision, to leave or to stop protecting someone, was cut out of the record and filed under your name.",
                "That missing decision is why the plate tied your wrist to an older account. It has no say in what you do now."),
                choices: [
                    { text: "The ledger line.", nextPage: 5 }
                ] },
            { ...pg("A Debt to Pay, Audited", "The antechamber, your intake line copied out in Vess's file", "Narrator",
                "Vess pulls your intake copy, and his professional patter dies halfway through.",
                "There is your answer: someone came for me once. I'm repaying it. An older collection stamp sits underneath it. PAID IN FULL.",
                "The old ledger says someone bought that rescue by surrendering a decision to leave, then filed the cost under your name. It does not identify the buyer or the person who was rescued.",
                "The entry predates your arrival in Frostfang. It gives the Count no claim over you, and it cannot tell you who to thank for the rescue you remember."),
                choices: [
                    { text: "The ledger line.", nextPage: 5 }
                ] },
            { ...pg("A Blank Line, Audited", "The antechamber, Sova's dragged pen-line copied in the file", "Narrator",
                "Vess pulls your intake copy. Sova left a dash where your reason would have gone.",
                "Under it, in frost-script no keeper entered, is one line: PRIOR DECISION HELD IN FULL. COLLECTION PENDING.",
                "The vault is not holding every reason you could have. It is holding the record of one decision to leave, made before you reached Frostfang.",
                "Why you had no answer at intake, the page can't say. It only shows that the plate found a missing piece of your history and tried to attach it to the Count."),
                choices: [
                    { text: "The ledger line.", nextPage: 5 }
                ] },
            { ...pg("The Exit You Chose", "The antechamber, Vess's deepest ledger open to a page that shouldn't exist", "Seal-Keeper Vess",
                "The ledger line. Yes. I looked it up after your intake, because I couldn't help it. Plates don't fog for me twice in a career.",
                "Here. Somebody gave up one act of leaving in your name, before you ever reached Frostfang. That doesn't mean you can't leave now. Nobody's bolted the door.",
                "It means you walked away from something once. A person, a place, a duty, it doesn't say. Then somebody took that day out of every record there is. So on paper, you never went.",
                "The dead person's account is on the same line as yours. That's why the plate gave us their name. It was reading the account. It doesn't think you're them.",
                "Now look at the stamp. A circle cut in quarters. That's not one of ours, that's Hollow Gate's. It doesn't say who sold your departure, or what you left. You won't find that out in this village, I'm afraid."),
                choices: [
                    { text: "Turn back to the holder's mark.", nextPage: 6 }
                ] },
            pg("The Anchor Offered", "The antechamber, the holder-grade mark gleaming on its felt, Yura at the door", "Captain Yura",
                "For the record, I'm ordered to witness, not to advise. So take this as a soldier thinking out loud.",
                "That mark will force people to come for you. I know why that's tempting. I spent nineteen days on a ridge wondering whether anyone would come for me.",
                "But Dren came back because he chose to. I wouldn't repay that by taking someone else's choice away.",
                "Kael knows the plate still can't place you, so he's offering you a hold over the people it can. That's all. I'm back to witnessing."),
        ], [
            ch("Turn the plate face-down on its felt. \"Nobody gets bound to me.\"", "good", "ff70-turned-the-plate", "You gently set the holder's mark face-down. Vess exhales. Yura says nothing at all, but at the door she gives you the salute she reserves, as far as you know, for one monthly roll call, up a tower, in the snow."),
            ch("Copy the mark's terms and pledges before you refuse it.", "neutral", "ff70-copied-the-terms", "Vess reads every clause aloud: who binds, how deep, what the pledged give up, and when. It reads like a deed of ownership. You slide the case back. 'Declined, in full knowledge.' Vess files your copy with quiet approval. In his experience, the only people who read terms are planning to break them properly."),
            ch("Accept the holder's mark and the guaranteed rescue.", "bad", "ff70-took-the-hold", "The mark settles warm against your wrist. In the morning three people you barely know are waiting outside your door. From now on they have to come when you call, whether they want to or not. Vess adds your name to a short list of holders, most of them Kael's oldest allies. Yura checks the mark once, then stops looking at you."),
        ]),
        interlude("Frostfang Village", 80, "Harrow's Shortcut", [
            pg("The Forger's Bench", "An abandoned icehouse, a workbench of mark plates, Harrow in fingerless gloves", "Kite Harrow",
                "Close the door. I found an old workbench and taught myself how to copy the marks.",
                "Watch. I take a blank plate and a frost stylus, tap four beats, and hold. There. Press that to a bare wrist and you've got a mark that'll pass any gate in this village. I've tried it on three different wrists.",
                "The Count checks a rhythm, and that's all it checks. All of this depends on a lock that I picked in an evening.",
                "So if the mark isn't the important part, what is the vault actually taking through it?"),
            { ...pg("What Drinks Through It", "The icehouse bench, a forged mark held to the lamp", "Kite Harrow",
                "Here's what I think. The mark catches the moment somebody wants to say no and doesn't. And don't tell me Sova already explained it to you. I worked for this.",
                "My copies pass the gate, but there's no real surrender behind them. The Count still accepts them. It can't tell the difference.",
                "So I can get in anywhere the Count can. I can also make anybody I like look as if they belong here, and I could charge whatever I wanted for it.",
                "What would you do with that? I've had a week to think about it, and I don't like any of my answers."),
                choices: [
                    { text: "\"Burn the forged plates.\"", nextPage: 2 },
                    { text: "\"Sell me the schedule instead. Choke points, rounds, timings.\"", nextPage: 2 }
                ] },
            { ...pg("What the Vault Pays Into", "The icehouse bench, a copied ledger diagram unrolled, Yura in from the cold at your shoulder", "Kite Harrow",
                "Hold that thought. I want you to see something before I decide. I traced where the vault's power goes and found two lines. One stays here and provides heat. The other keeps going down.",
                "It joins the same system fed by Stormveil's Engine, Ashen Leaf's Rootfire, and Moonshadow's Mirror.",
                "The diagram labels the four intakes: Stormveil supplies the reasons people fight. Ashen Leaf supplies the futures people could have lived. Frostfang supplies the choice to leave. Moonshadow supplies trust people placed in someone.",
                "I can vouch for Frostfang's, because it matches Sova's meter. For the other three I've only got the map's word.",
                "And the name at the bottom, where all four lines meet, is Hollow Gate.",
                "The vault keeps enough power here for the warmth. The rest goes below."),
                choices: [
                    { text: "Turn to Yura.", nextPage: 3 }
                ] },
            { ...pg("What Went Down", "The icehouse, Yura's bare wrist flat on the lower line of the pipe map", "Captain Yura",
                "Say that again. The rest goes down?",
                "So a lot of what it took off us never warmed a single bunk.",
                "Dren fed it for years before he left. The seal tried to take Kessa's refusal too, but she escaped before it could finish.",
                "And Dren came back for me anyway. They took his kit off him at our gate that same day. Somebody told Kael. Somebody must have.",
                "Twelve years, and he's let that report stand."),
                choices: [
                    { text: "Turn back to Harrow.", nextPage: 4 }
                ] },
            { ...pg("Not Snow", "The icehouse, Harrow rolling the diagram shut, careful as a bandage", "Kite Harrow",
                "I'm sorry, Captain. The warmth's real, for whatever that's worth. But most of what they take off people goes straight out the bottom.",
                "Kael can tell you who signed for it. I only found the pipe."),
                choices: [
                    { text: "Hear the rest of what she holds.", nextPage: 5, trait: "ff80-named-hollow-gate" }
                ] },
            pg("The Locksmith's Choice", "The icehouse, the stove's one honest flame", "Kite Harrow",
                "Every village finds me useful, and none of them lets me in. Most days that suits me. It's harder when they own the stove.",
                "If I burn this bench, I lose the best leverage I've ever had against the Count. If I keep using it, I start deciding who gets to belong and what that should look like.",
                "My mother was a forger. She told me never to sell the thing that proves who somebody is. Then she went and bought herself a real license, and died with it in her pocket. So I don't know.",
                "It's my decision. I'm still asking you."),
        ], [
            ch("Feed the plates to the stove with her, one by one, and witness it.", "good", "ff80-burned-the-plates", "She stacks them herself and feeds the first one in, and the frost-script hisses away. 'There goes retirement plan four.' The last plate stays between her fingers until the metal warms. Then she feeds it in and waits beside you until every false mark is gone."),
            ch("Ask for the vault's delivery schedule. Let her decide what to do with the forged plates.", "neutral", "ff80-sold-the-schedule", "Harrow copies out the Count's intake rounds, plate rotations and delivery times. She looks at the workbench for a while, then throws a cloth over it and leaves it where it is. 'Business,' she says, stamping your copy. 'At least I know what it costs.'"),
            ch("Tell her to keep the bench live. An unsworn key-holder is useful.", "bad", "ff80-kept-her-list", "She looks at you for a long moment, recalculating something she'd priced as settled. 'A counterfeiter on retainer. Efficient.' She keeps the bench and keeps her skills sharp. In her book, beside your name, she starts a list of which gates your rhythm opens, just in case."),
        ]),
        interlude("Frostfang Village", 88, "The Long Lanterns", [
            { ...pg("Ridge Post Four", "The north ridge at dusk, lantern crates in the snow, a storm wall building", "Captain Yura",
                "Ridge post four. I know. It's the only place with the right sight lines. Dren would probably think that was funny. I'm not there yet.",
                "There's a whiteout coming in two bells. I copied Dren's plans out before we left the quarry, so we string up his lanterns, a volunteer walks out with no mark, and we go and find them with lamps and our own eyes.",
                "Kael told you to bring him something that works. Fine. His own wardens are going to time it.",
                "I'm the one who reported Dren gone. If these lamps hold, I've got some correcting to do. Check my knots, would you? My hands are cold."),
                choices: [
                    { text: "Half-wick spacing again?", nextPage: 9, requireTrait: "sf-ff-split-lanterns" },
                    { text: "The lower-road map is in the top crate.", nextPage: 10, requireTrait: "sf-ff-kept-stove" },
                    { text: "Show me the first stake.", nextPage: 1 }
                ] },
            pg("The Volunteer", "The lantern line's first stake, Sergeant Essen shrugging off his coat's rank pins", "Narrator",
                "Sergeant Essen volunteers before Yura finishes asking. He sets his rank pins on the crate and rolls up his sleeve. His wrist is bare. He took his mark out after Yura did, so the searchers will have only the lanterns to find him by.",
                "'My brother nearly froze at his post because nobody logged his orders,' he says. 'If these lamps can stop that happening again, I'll go and stand in the snow for you.'",
                "He checks the wind, notes his drift line like the professional he is, and walks into the building storm without looking back.",
                "After four steps, the snow hides him completely."),
            { ...pg("The First Line Fails", "The search line, lanterns guttering, oil thickening in the cold", "Narrator",
                "The first lantern line goes up fast and fails faster. The oil thickens in the deep cold and the wicks drown. The third and fifth lamps go out almost at once. Now there are gaps in the line, and there's a man out in the snow.",
                "Yura works down the stakes, relighting, cursing in drill cadence, which is the worst sound you have ever heard her make.",
                "Sova steadies it. She arrives without being asked, bare wrists in the cold, reads Dren's plans once, and chants the intake words in four beats and a hold to pace the wick trimmers: 'The checked are counted. Trim. The counted are kept. Light. The kept are warm. Move.'",
                "The trimmers fall into her rhythm, and the lamps begin to hold."),
                choices: [
                    { text: "\"I won't press you about the ridge again. I'm sorry.\"", nextPage: 3, requireTrait: "yura-fear", trait: "ff88-repaired-trust" },
                    { text: "Stitch DREN COLDEWE onto the beacon banner before the second line goes up.", nextPage: 4, trait: "ff88-named-the-walker" },
                    { text: "Take the dead lamps' stakes and hold the line's gap yourself.", nextPage: 4 }
                ] },
            { ...pg("Fear, Retired", "The third stake, the two of you relighting the same lamp", "Captain Yura",
                "All right. Don't ask it again.",
                "You never told anybody about the floorboard, even when I had you posted south. I noticed. Lift the wick.",
                "You'll have seen I've kept you off the north watch ever since. That's over. I'll decide the rest after we find Essen.",
                "Hold the wick. I'll keep the rhythm. Lamp's lit. Next one."),
                choices: [
                    { text: "Move to the next lamp with her.", nextPage: 4 }
                ] },
            { ...pg("Nineteen Minutes", "The full relay burning down the ridge, the search moving lamp to lamp", "Narrator",
                "The second line holds. The searchers move from lamp to lamp, keeping each light just in sight of the next, as Dren's plans direct. They keep calling Essen's name through the wind.",
                "They find Essen at the fourth spur, on his feet and still following the drift line he marked before the walk. He is half a ridge from where the Count's charts would have sent them.",
                "It takes nineteen minutes from lighting the second line to the handshake. Yura calls it out twice, and her voice cracks on the second one: 'Found! By choice, found!'",
                "Above the search line, the wardens write down the lamp positions and the time."),
                choices: [
                    { text: "Wait for the storm to pass.", nextPage: 5, trait: "ff88-relay-held" }
                ] },
            { ...pg("The Drill Log", "The ridge at storm's end, the drill log open on a lantern crate", "Captain Yura",
                "Numbers first. One unmarked volunteer in whiteout conditions, found in nineteen minutes. No draw from the vault and no plate reading. We used lamp oil, wick cord, and people.",
                "This doesn't replace the wall or heat the barracks. It proves one thing: the vault is not the only way to bring someone home.",
                "The wardens recorded the drill on Kael's own instruments.",
                "It worked. Now we decide what to do with the proof."),
                choices: [
                    { text: "Set Dren's letter beside the drill log so they travel together.", nextPage: 6, requireTrait: "ff65-saved-the-letter", trait: "ff88-nineteen-minutes" },
                    { text: "Ask Yura to lay Dren's letter by the log. She's carried it since the quarry.", nextPage: 6, requireTrait: "ff65-gave-yura-the-letter", trait: "ff88-nineteen-minutes" },
                    { text: "Let the log stand on its own numbers.", nextPage: 11, trait: "ff88-nineteen-minutes" }
                ] },
            { ...pg("The Walker and the Walk", "The lantern crate, the unsent letter flat beside the log", "Captain Yura",
                "His letter made it back to this ridge, and now it's beside the log showing that his lanterns worked. Give me a second.",
                "Kael could take the design and say the Count came up with it. He can't do that with the letter sitting next to it. It's the same handwriting.",
                "Who carries them to the vault?"),
                choices: [
                    { text: "\"You called his Roll for twelve years. Let me answer for him at the vault.\"", nextPage: 11, requireTrait: "yura-trust", trait: "ff88-exit-proof-ready" },
                    { text: "\"You kept Dren's story alive. Let me take his letter and the rescue log to Kael.\"", nextPage: 11, requireTrait: "yura-respect", trait: "ff88-exit-proof-ready" },
                    { text: "\"We're not square yet. I know. Let me carry him the rest of the way anyway.\"", nextPage: 11, requireTrait: "ff88-repaired-trust", trait: "ff88-exit-proof-ready" },
                    { text: "\"You should read Dren's letter to Kael yourself. I'll get you in front of him.\"", nextPage: 7, requireTrait: "yura-trust", trait: "ff88-exit-proof-deferred" },
                    { text: "\"You should read Dren's letter to Kael yourself. I'll get you in front of him.\"", nextPage: 7, requireTrait: "yura-respect", trait: "ff88-exit-proof-deferred" },
                    { text: "\"You should read Dren's letter to Kael yourself. I'll get you in front of him.\"", nextPage: 7, requireTrait: "ff88-repaired-trust", trait: "ff88-exit-proof-deferred" },
                    { text: "Keep the letter in your own kit. Let that be your part.", nextPage: 8, forbidTrait: "ff65-gave-yura-the-letter" },
                    { text: "Let Yura keep the letter, and say no more about it.", nextPage: 11, requireTrait: "ff65-gave-yura-the-letter" }
                ] },
            { ...pg("You Hold the Stair", "The lantern crate, Yura folding the letter into her breast pocket, drill fashion", "Captain Yura",
                "Good. You go down first and get him talking. When you call me, I'll bring the letter. Until then I'm on the stair. That's the assignment.",
                "I've called his name for twelve years. This time I get to say it to the man who erased him, with Dren's own letter in my hand.",
                "I crossed out the formal opening. Kael already knows my rank.",
                "I only need to say it once. Then Kael can answer me."),
                choices: [
                    { text: "Agree to let her speak for him.", nextPage: 11 }
                ] },
            { ...pg("Kept, Not Carried", "The lantern crate, the letter going back into your kit, Yura watching", "Captain Yura",
                "Keep it, then. I won't pretend that settles anything.",
                "Dren wrote what he chose. I reported him gone, and Kael entered it as desertion. That page is the only answer in Dren's own hand.",
                "I'll keep calling his name at the Roll. The letter in your kit is still Dren's, whatever you do with it.",
                "After the vault, we have this argument again."),
                choices: [
                    { text: "Keep the letter. Walk down.", nextPage: 11, trait: "ff88-unfinished-answer" }
                ] },
            { ...pg("Half Wicks", "Ridge post four, Yura checking three lamps against one oil mark", "Captain Yura",
                "This is the same spacing we used in the blue-ice search, but with full wicks this time. The cooks knew where the wind dropped sacks. The watch knew which shelf would break first.",
                "Splitting the jar made both crews complain, then search together. The pages came back through both sets of hands.",
                "Check lamp three. It ran low before, and I want your hand on it before Essen walks out."),
                choices: [
                    { text: "Check the wick, then take the third stake.", nextPage: 1 }
                ] },
            { ...pg("The Flour Map", "Ridge post four, the lower-road drift map pinned inside a crate lid", "Captain Yura",
                "That lower-road map found the lee exactly. Keep it pinned where both crews can see it.",
                "Waiting for daylight brought more searchers than I had places to put them. I still hate giving weather time to move.",
                "Tonight we don't wait. Mark Essen's drift line here, where the kitchen crew found the lee."),
                choices: [
                    { text: "Mark the lee. Then set the first stake.", nextPage: 1 }
                ] },
            pg("What Enters the Roll", "Dawn on ridge post four, the lanterns still burning past need", "Narrator",
                "The storm dies at dawn. Nobody puts out the lanterns yet; their light still marks the route down the ridge.",
                "Essen fastens his rank pins and takes the post at the end of the line. Sova sits on a crate, warming her hands inside her sleeves and humming the rhythm the searchers used.",
                "Yura walks the line, retensions a loose stake, then turns around at the final lantern and starts the inspection again.",
                "The wardens are still copying out their report for Kael. Yura hasn't written a word of hers."),
        ], [
            ch("Wake the wall watch, and bring the village up the ridge to see the lantern relay.", "good", "ff88-woke-the-rows", "By daylight the wall watch has gathered on the ridge. Essen calls the return route himself. Hundreds answer the chant and see the bare wrist he raises at the final stake. When a sentry asks who ordered the relay, Yura looks down the line and says, 'Everyone who came.'"),
            ch("File the drill log properly: witnessed, countersigned by Sova, entered.", "neutral", "ff88-logged-the-drill", "You and Yura write it up plainly: times, lamp spacing, no power drawn from the vault, and a man found by people who chose to search. Sova crosses out 'anomaly', writes 'voluntary relay', and countersigns. She walks it down to the records room herself and gets there before the wardens do. Kael's clerks can't lose a page with her name on it."),
            ch("Let the wardens' report run ahead, unchallenged, straight to Kael.", "bad", "ff88-baited-the-wardens", "You add nothing to the wardens' account. Their seals, their times, and their report of Essen standing unmarked reach Kael before Yura files a word. She watches the packet leave. 'Now we're trusting Kael to read it straight,' she says."),
        ]),
        interlude("Frostfang Village", 92, "Witnesses", [
            pg("The Cairn Road", "The vault road at dusk, cairns marking the miles, figures waiting", "Narrator",
                "Word has got around that you're going down to the vault. By the time you set out, people are already waiting along the cairn road.",
                "They aren't in formation. They stand at the spacing the lantern crews used. Some hold lanterns copied from Dren's pattern, and others carry unfinished frames and wick cord.",
                "They came prepared to test a rescue line again if the vault closes its doors.",
                "At the first cairn, a runner from the glacier waits with a message."),
            { ...pg("The Camp's Message", "The first cairn, the Pale Pack Runner with frost in her hood", "Pale Pack Runner",
                "Message from Marrin. She made me memorize it exactly.",
                "'The Pack comes down tonight. If the vault breaks, we'll answer one roll call in the forecourt by choice. We don't forgive the Count. We want this village to hear what a real answer sounds like.'",
                "That's the message. This is me now. I took the lantern pattern back to the glacier, and Marrin's crews have been trying it out on our own routes. Half of them still think there's a trick to it.",
                "Good luck down there."),
                choices: [
                    { text: "\"Dren's letter goes to the vault tonight, and Yura carries it.\"", nextPage: 2, requireTrait: "ff88-exit-proof-deferred" },
                    { text: "Show her the drill log's numbers first.", nextPage: 3, requireTrait: "ff88-logged-the-drill" },
                    { text: "\"Walk the road with us as far as the wall.\"", nextPage: 4 }
                ] },
            { ...pg("The Letter Walks Point", "The cairn road, Yura with the letter squared in her breast pocket", "Captain Yura",
                "You were right to leave the letter with me.",
                "The Count's had Dren down as a deserter for twelve years. Tonight Kael can hear it from Dren.",
                "Walk me to the stair. You go down first and get him talking. Call me, and I'll bring the letter.",
                "Clear? Good. Let's go."),
                choices: [
                    { text: "Walk her to the wall.", nextPage: 4 }
                ] },
            { ...pg("The Log, Read Aloud", "The first cairn, the drill log open between mittened hands", "Pale Pack Runner",
                "Read it to me slowly. I need to memorize the numbers.",
                "Nineteen minutes, with no power drawn from the vault and nobody's mark read, and Sova countersigned it. Say that part again. Her signature matters to people on the glacier.",
                "Good. There are people up there who haven't slept a whole night since they were struck. I want to tell them that number.",
                "I'll know it by the next cairn. The whole camp will know by the bell."),
                choices: [
                    { text: "Walk on to the wall.", nextPage: 4 }
                ] },
            { ...pg("The Slow Count", "The wall checkpoint, Sergeant Essen counting the road's walkers with theatrical care", "Narrator",
                "The checkpoint at the wall should stop everything tonight: irregular movement, unlogged lanterns, a crowd with no rotation orders.",
                "Sergeant Essen has the post. He counts the walkers aloud, one at a time, very seriously, and keeps losing his place. 'Eleven,' he announces, of the forty in front of him. 'Well within norms.'",
                "As you pass, Essen keeps his eyes forward. 'The latch on the great hall door has gone faulty, by the way. A crowd could walk right through. I've filed a report. I put it at the bottom of the pile.'",
                "Then he lowers his voice. 'My brother volunteered for the ridge tonight. Took a lantern instead of waiting for a plate reading. Whatever happens down there, I wanted you to know that.'"),
                choices: [
                    { text: "\"Stitch your brother's name next to Dren's on the banner when this is done.\"", nextPage: 5, requireTrait: "ff88-named-the-walker" },
                    { text: "Return his count, straight-faced: \"Eleven. Well within norms.\"", nextPage: 6 }
                ] },
            { ...pg("The Banner of Walkers", "The checkpoint, the beacon banner unrolled a hand's width", "Narrator",
                "You show him the banner's corner: DREN COLDEWE, stitched in wick-cord, and beneath it, room left deliberately bare.",
                "Essen looks at the empty space. 'My brother could go there,' he says. 'Then me, I suppose.'",
                "He clears his throat. 'Stitching's poor. Whoever did that corner pulled the cord too tight. I'll redo it. And we'll need a bigger banner.'",
                "He waves you through without asking for a wrist check."),
                choices: [
                    { text: "Walk on to the last cairn.", nextPage: 6 }
                ] },
            pg("The Keeper on the Road", "The last cairn before the vault stair, Sova waiting with the Count book bound for travel", "Elder Sova",
                "I've spent forty years waiting at plates. Tonight I'm waiting for you.",
                "I've brought the whole book, all ninety winters, with a copy of the drill log in the back. If you're going to argue with Kael you'll want the figures. And if you mean to break the thing, somebody ought to stand there and say why. I'm the one who wrote it down.",
                "I have one request. I wrote the intake words before the gate used them. If any version survives, keep the one that helped light the lamps.",
                "I'd worked out that the vault could last six more winters. But I was only counting heat. I didn't know what was going down the lower pipe. The meter is almost past its last mark, so come along."),
            pg("The Rows Answer", "The vault forecourt, lanterns gathering behind, the White Silence in its rows beyond", "Captain Yura",
                "Listen to them answering the roll. Halde's on the lower road. Vessik's out on the snowfield. Tarn answered from the wall.",
                "I called ten names on the way here, and by the last one the whole slope was answering. Nobody ordered that. I nearly told them to keep it down.",
                "They're answering for the people who were frozen in the square too, including those we haven't freed yet. Essen brought his crew and the wall watch. The Pack is waiting on the ridge.",
                "That's everybody. They're with you, one way or another. So how do you want to do this?"),
        ], [
            ch("Walk down slow and open, every lantern welcome behind you.", "good", "ff92-called-the-camp", "You take the stair at drill pace with the forecourt's lanterns behind you. A clerk comes up with Kael's order to seal the meter, and Sova hands it back to him. Essen leaves the faulty latch open. Yura calls the roll, and the first wall squad answers with their wrists still inside their mittens. Kael will have to face people who chose to come."),
            ch("Go down with Sova and her book, and Yura with her account of the ridge.", "neutral", "ff92-took-her-terms", "Sova goes ahead with the book under her arm to lay out the ledgers. Yura folds her signed account of the ridge and quarry into her coat and takes the landing. 'Call us and we'll come down,' Sova says over her shoulder."),
            ch("Send a sealed sentry to warn Kael that you are coming with the records.", "bad", "ff92-sent-the-warning", "The sentry repeats your message back word for word, then marches down to the vault with it. Kael knows you're coming now, and he has time to get ready."),
        ]),
    ],
    "Moonshadow Village": [
        interlude("Moonshadow Village", 20, "The Unsworn", [
            pg("Bought and Sold", "The whisper market after curfew, Harrow at a booth counter with receipts fanned like a card hand", "Kite Harrow",
                "There you are. Kite Harrow. I put prices on things for a living, and I don't belong to any village. Sit down, I bought you a drink.",
                "I also bought you. Your real name was forty ryo and your usual routes were thirty. The fact that you've trusted someone here with something important was sixty.",
                "That's a hundred and thirty for the lot. I've paid less for war plans.",
                "A client has me building files like this on your whole intake class, and pays extra to learn who you trust. I don't usually mention that to the person in the file."),
            { ...pg("The Going Rates", "The booth, Harrow tapping the receipts in order", "Kite Harrow",
                "Here's the odd part. A stolen name has a price. One you tell people yourself doesn't, because once everybody knows it there's nothing left to sell.",
                "This whole village runs on secrets being worth money. Say one out loud for nothing and nobody here knows what to do with you."),
                choices: [
                    { text: "\"You've told me what you're doing. I'll trust you with that much.\"", nextPage: 2 },
                    { text: "Tell her you want to know why her client is interested in you.", nextPage: 2 },
                    { text: "\"An appraiser who tips her subjects is a bad appraiser.\"", nextPage: 2 }
                ] },
            pg("The Blank Listing", "The booth, the market's lanterns doubling in the canal", "Kite Harrow",
                "I tried to finish your file and I couldn't. That doesn't happen to me.",
                "I've got your name and your habits. What's missing is the thing you'd give up everything to keep. You aren't hiding it, or I'd have found it. Somebody took it before you got here.",
                "So I marked the page incomplete. The client only pays half for those, and I'll live.",
                "If you ever find out what it was, come and tell me. I'll say what it's worth, and I won't try to buy it."),
        ], [
            ch("Walk her through the market openly, her receipts in your hand.", "good", "ms20-respected-the-unsworn", "You walk Harrow through the market with the receipts in your hand. Dealers notice the pair of you. At the gate, she glances back. 'They'll assume we're working together now. I don't mind if you don't.'"),
            ch("Ask her to withdraw your name from the file she is selling.", "neutral", "ms20-measured-the-unsworn", "Harrow gives you a copy of the receipt and strikes your name from the page she owes her client. 'I can remove my entry,' she says. 'That doesn't stop them buying it elsewhere. Keep this receipt in case they try to use my copy.'"),
            ch("Tell her you won't trust someone paid to investigate you. Leave.", "bad", "ms20-dismissed-the-unsworn", "You leave before she can answer. Later, you find her card at your quarters with a short note: 'If you change your mind, I still have the receipts.'"),
        ]),
        interlude("Moonshadow Village", 30, "One True Thing", [
            pg("The Verified Truth", "Nyx's stall over the dye canal, one lamp, one slip of paper face-down", "Nyx",
                "Sit. You get the stool that doesn't wobble.",
                "You know the trainee who spars with you and asks how your day was? They write a report on you twice a week. They get paid in meals.",
                "That's the latest one on the counter, face down. The handwriting gets worse every time they mention you being nice to them, so I think they feel bad about it. They still eat the meals.",
                "It goes to that quartered circle from the auction. The money in your pillow scroll came from there too, I checked. Mostly they're buying who trusts whom."),
            pg("The Cost Price", "The stall, Nyx flipping a blank brass token, catching it without looking", "Nyx",
                "You're getting this at cost, because I don't like the client.",
                "I only sell what I've checked. The day I sell one lie, everything else on this counter is worthless.",
                "So if I ever tell you something and forget to charge for it, it's still true. Remember that.",
                "Tonight, though, you're paying."),
            pg("The Left Shutter", "The stall after closing bell, one shutter swollen in its frame", "Nyx",
                "Hold the bottom edge while I set the pin. If you lift, it sticks. If you let go, it takes my thumb.",
                "The kettle goes under that leak. No, the other leak. You learn quickly for someone I just warned about a paid informant.",
                "And you're helping me close up anyway.",
                "I haven't decided what that means. Keep holding."),
            pg("What the Stall Holds", "The stall, the lamp low, the canal talking to itself below", "Nyx",
                "People ask why I do this. I tell them I'm nosy, and that I check things, which most dealers can't be bothered to.",
                "The other answer is that I sold something once, in a bad winter, and I've never been able to buy it back. So I got a stall, and I got very careful about records.",
                "That's more than customers usually hear, by the way.",
                "So what are we calling this, you and me? I have to write something down."),
        ], [
            ch("\"Partners. Your verification, my reach. Profits and risks split even.\"", "good", "nyx-partner", "She flips the brass token once and leaves it where it lands. Then she writes a three-line contract with equal terms for both of you and signs it with her working name. 'Partners,' she says. 'You're the first this stall has ever had.' She puts the token in a drawer and shuts it."),
            ch("\"A customer. The reliable kind, with a standing order for anything true.\"", "neutral", "nyx-respect", "'A regular,' Nyx says, and writes it down with a fair rate beside it. Then she takes tonight's report and checks it three times while you watch. 'You'll get that with everything I sell you,' she says. You pay her, she counts out your change, and neither of you owes the other anything."),
            ch("\"I'll take the trainee's reports themselves. Copies. Weekly.\"", "bad", "nyx-suspicion", "'Spying on your spy,' Nyx says. 'I do sell that.' Her shopkeeper's smile is back. She names a price. The reports arrive every week. She never asks why you chose to read the trainee instead of speaking to them. After that, her own answers to you get shorter."),
        ]),
        interlude("Moonshadow Village", 42, "The Cold Pipe", [
            pg("The Listening House", "The Listening House roof at courier hour, booths glowing below like coals", "Narrator",
                "The Listening House is where Moonshadow goes to confess. You pay, you sit in a curtained booth, and you say the thing you can't tell anyone at home. Tonight you are on its roof, waiting for a sealed packet. New couriers get the boring nights.",
                "After an hour, you notice that the roof is humming.",
                "Under the tiles, a copper pipe turns warm, then cold, then warm again, like something swallowing. It runs from the confession booths below, down through the house toward the canal and the tower. You put your palm on it. At the next swallow, you feel the cold pull away.",
                "The pulse matches the booth below: each confession makes the pipe pull toward the tower.",
                "A woman steps out looking lighter. Her neighbor greets her by name. She stares until he points to the window box they share.",
                "She waters one plant, listens to him speak, then waters it again. Muddy water spills over the sill. Neither of them mentions it.",
                "You can't tell what the booth took from her. She had it when she went in."),
            pg("Following It Down", "The house's maintenance crawl, the pipe descending in the dark", "Narrator",
                "You leave the courier post to follow the pipe through a maintenance hatch.",
                "The pipe drops through the Listening House like a root. Each booth's floor drain feeds into it. Lower down, it reaches a junction chamber where nine pipes from nine houses meet. From there it keeps going down, colder as it goes, toward the canal and the tower's foundations.",
                "At the junction, a maintenance ledger hangs on a nail in plain sight, as ordinary as a mop. It lists what each booth collects, by hour and by kind of confession. Grief brings in the most. Debts bring in little. A first act of trust is the rarest, marked at a premium.",
                "Someone measures all of this, and has for a long time. The booths were built to collect what people confess. The comfortable seats are there to keep them talking."),
            pg("The Drain's Direction", "The junction chamber, nine pipes breathing cold", "Narrator",
                "The nine pipes meet in a line toward the tower. Below that junction, an older pipe branches downward. You cannot see where it ends. A worn quartered circle is stamped beside its valve.",
                "Every booth feeds the tower. Some of it goes on past the tower, down this older pipe, to whoever uses that stamp.",
                "The courier bell rings above, twice, annoyed.",
                "The next courier bell will bring someone looking for you. You have time to copy the ledger or leave it."),
        ], [
            ch("Report the pipe to the watch, in writing, signed with your rank.", "good", "ms42-reported-the-booths", "You write it all down: the woman who watered one plant twice, the pipe that pulls with every confession, the two ways out under the junction. The watch clerk reads it, looks at your signature, and reads it again. He stamps your copy and sends the report up to the tower that night with your name on it."),
            ch("Copy the flow ledger before returning to the courier post.", "neutral", "ms42-kept-it-quiet", "You copy the figures for all nine houses into your own cipher and hang the ledger back on its nail. Now you know which streets are grieving, which ones have somebody new to trust, and what hour the tower collects the most. You leave without telling the watch. Behind you the pipe goes on swallowing."),
            ch("Invent a confession. Check whether the pipe accepts it.", "bad", "ms42-tested-the-drain", "You give the booth a convincing grief that never happened. The pipe takes it and runs warm. You go back down and check the meter, then check it again. It has you down for a grief, the same as everybody else that night. It can't tell you were lying. All it counted was somebody trusting the booth with a story."),
        ]),
        interlude("Moonshadow Village", 58, "Iro's Cut", [
            { ...pg("Below the Auction Floor", "The archive below the auction cellar, shelf after shelf of held files, Iro with a lamp", "Shade Master Iro",
                "Do mind the third step, it bites. This is the archive. Forty years of intake files and confessions, and whatever else we've bought along the way.",
                "I hear you've taken an interest in the pipes under the Listening House. I thought it would be friendlier to show you where all that talk ends up.",
                "The village takes things from people, and I take a cut. Mine is the third largest, after the tower. I'd rather you heard that from me.",
                "So you see I'm not being kind. I have an offer for you."),
                choices: [
                    { text: "\"You watched me test the drain. That's why I'm getting the tour.\"", nextPage: 1, requireTrait: "ms42-tested-the-drain" },
                    { text: "Ask Iro to explain the offer.", nextPage: 2 }
                ] },
            { ...pg("The Fed Lie", "The archive, Iro's smile arriving before his answer", "Shade Master Iro",
                "Ah, yes, that very sad story you told booth six. Not a word of it was true, and the meter wrote it down all the same.",
                "Hardly anyone can read that meter. I tried the same trick at your age, and it swallowed mine too.",
                "After that I never could take the thing quite seriously. I wrote the false reading in a private book, and told myself I was being careful.",
                "So when somebody else comes along and lies to the meter, I like to bring them downstairs."),
                choices: [
                    { text: "\"Tell me the offer.\"", nextPage: 2 }
                ] },
            { ...pg("A Shelf of One's Own", "The archive's private row, one empty shelf with a fresh brass nameplate", "Shade Master Iro",
                "This shelf would be yours. Your own file goes behind your own key, where nobody can get at it, and you may read other people's. Yes, I thought you'd notice that part.",
                "It costs one new secret a month, yours or somebody else's. And whenever you think you're nearly paid up, the archive finds a reason to ask for two.",
                "You'd be in good company. I've handed that key to a Kage, and to some very clever people, and every one of them explained to me why it was different in their case.",
                "Or you leave your file where it is, with people you don't trust. I said I had an offer. I don't believe I said it was a good one."),
                choices: [
                    { text: "Decide at the shelf.", nextPage: 3 }
                ] },
            pg("The Waiter's Honesty", "The archive, the nameplate blank and shining, Iro's lamp steady", "Shade Master Iro",
                "Before you answer, it's only fair to tell you how it went for me.",
                "I've had my shelf for forty years. I owe more secrets than I've got, so to pay it off I'd have to hand over the neighbors'. And if I leave, everything behind my key gets used against me.",
                "It has kept my file safe, I'll give it that. Nobody mentioned I would have to stay and guard it.",
                "There, the full terms, only a few decades late. What would you like to do?"),
        ], [
            ch("\"Keep the shelf. I won't trade other people's secrets for my safety.\"", "good", "ms58-refused-the-shelf", "Iro sets the key back on its hook. 'Very few people refuse,' he says. 'Most come back when they find out what's in their file. I hope you don't have to.'"),
            ch("Note the shelf's terms in full and leave the plate blank. For now.", "neutral", "ms58-took-note", "You copy down all of it: the fee, how it rises, and what happens if you leave Moonshadow. You don't sign, so you owe nothing and you read nothing. Iro leaves the nameplate blank and says the shelf will wait until someone else asks for it."),
            ch("Accept the key and access to other people's records.", "bad", "ms58-took-the-shelf", "The key warms in your pocket after the first day. At month's end you pay the fee with a stranger's secret, small enough to excuse. Iro accepts it without comment and raises next year's rate in the same motion. When he shakes your hand, he means it. You are colleagues now."),
        ]),
        interlude("Moonshadow Village", 70, "Your File", [
            pg("Through a Locked Door", "Your quarters, the bolt untouched, a file square on the desk that was empty at dusk", "Narrator",
                "The room was sealed, and you have long since learned to seal it properly. The seals are still intact. The file is on the desk anyway, its edges squared, as if it has been waiting.",
                "Your day name is on the spine, in registry hand. Below it, in different ink: INTAKE RECORD, COMPLETE COPY, WITH ANNOTATIONS.",
                "It got in the same way the cipher scroll did, seasons ago, through a door you had bolted.",
                "This is what Moonshadow has been writing about you since your first night at the Mirror."),
            { ...pg("The Priced Choices", "The desk, the file open, every page ruled in two columns: EVENT and VALUE", "Narrator",
                "The file records the Moonshadow choices its clerks could verify and assigns a value to each. Where they couldn't see, they left a gap.",
                "The same buyer paid for the updates. Their mark is a circle divided into four parts, repeated on reports filed since your intake.",
                "They are using your past choices to predict what will pressure you, tempt you, or make you cooperate.",
                "The last page is labeled NEXT. It is blank, but the buyer has already paid to receive a report on whatever you choose now."),
                choices: [
                    { text: "Read what they wrote about your intake answer, that you'd never trade away what keeps others safe.", nextPage: 2, requireTrait: "ms4-trade-protector" },
                    { text: "Read what they wrote about your intake answer: buying back what you lost.", nextPage: 3, requireTrait: "ms4-trade-redeemer" },
                    { text: "Read what they wrote about your intake answer: you didn't know what you had left.", nextPage: 4, requireTrait: "ms4-trade-unknown" },
                    { text: "Skip to the oldest page, where the buying started.", nextPage: 5 }
                ] },
            { ...pg("The Guardian, Priced", "The file, your intake answer annotated in the margin", "Narrator",
                "Your intake answer sits at the file's head: nothing that keeps someone else safe. That's not for sale.",
                "The annotation beside it, in the handwriting of the buyer's clerk, is one line: GUARDIAN CLASS. VALUE ACCRUES TO DEPENDENTS. ACQUIRE DEPENDENTS.",
                "ACQUIRE DEPENDENTS is underlined twice.",
                "Below the note is a list of people you have helped. The buyer has been collecting information on each of them so they can choose the strongest pressure point."),
                choices: [
                    { text: "Turn to the oldest page.", nextPage: 5 }
                ] },
            { ...pg("The Redeemer, Priced", "The file, your intake answer annotated in the margin", "Narrator",
                "Your intake answer sits at the file's head: anything, to buy back something I lost.",
                "The annotation beside it is the coldest line in the file: REDEEMER CLASS. LOCATE THE LOSS. HOLD IT. NAME THE PRICE AT NEED.",
                "The first two orders are ticked off. They already have what you lost, and they don't mean to give it back. They'll keep it until they need something from you, then set a price they know you'll struggle to refuse.",
                "Under the orders, the clerk has added one more line: ACQUIRED BEFORE INTAKE. SEE FOUNDING ENTRY."),
                choices: [
                    { text: "Turn to the oldest page.", nextPage: 5 }
                ] },
            { ...pg("The Open Answer, Priced", "The file, Iro's dragged pen-line reproduced in facsimile", "Narrator",
                "Your intake answer sits at the file's head, in Iro's copied hand: I don't know what I have left to trade. Beside it is a careful note on how long you took to answer.",
                "The buyer's clerk has ruled one line beneath it: SUBJECT CORRECT. PRINCIPAL ASSET PREVIOUSLY ACQUIRED. SEE FOUNDING ENTRY.",
                "The note confirms that something was taken from your history before you arrived in Moonshadow. The buyer treats the missing record as property they already own.",
                "The oldest page explains what was taken and who paid for it."),
                choices: [
                    { text: "Turn to the oldest page.", nextPage: 5 }
                ] },
            { ...pg("The Founding Entry", "The file's last leaf, older than every other page, in no registry's hand", "Narrator",
                "The oldest page is not Moonshadow paper. It is older, water-stained, and the hand on it belongs to no clerk this village ever employed.",
                "It is a bill of sale. What was sold is a trust you once placed in someone, and everything you remembered about them. The buyer signed with the quartered circle. The price was your safe passage out of a place the page does not name. The seller's name is almost familiar.",
                "So somebody sold that to get you out. The page does not say whether they had another choice.",
                "This is the gap Harrow found in your file. It may be why the Mirror had to go looking for you on your first night.",
                "A fresh mark at the bottom says the account is still open. They mean to keep watching you. But the page marked NEXT is blank, so they don't know what you'll do either."),
                choices: [
                    { text: "Go back to the line near the top that you skipped.", nextPage: 6 }
                ] },
            { ...pg("The Name Not Chosen", "The file's front leaf, one field the intake clerk left open on your first night", "Narrator",
                "You skipped something near the top of the file. Your day name is there, in Iro's hand, from your first hour on the canal. There is a second line below it.",
                "The second line is labeled NIGHT NAME. Where the name should be, somebody has written RESERVED.",
                "Beside it, a clerk working for the buyer wrote: PENDING SELF-VALUATION.",
                "They want you to pick a night name so they can file you by it and work out how to push you."),
                choices: [
                    { text: "Leave the night name unwritten. Nobody gets to use it against you, least of all the buyer.", nextPage: 7, trait: "ms70-night-name-refused" },
                    { text: "Write a night name that guards someone else, not you.", nextPage: 7, trait: "ms70-night-name-guardian" },
                    { text: "Write a night name that belongs to no one but you.", nextPage: 7, trait: "ms70-night-name-claimed" }
                ] },
            pg("What to Do With a Mirror", "Your quarters at deep night, the file closed, your reflection in the dark window arriving on time for once", "Narrator",
                "The closed file contains Moonshadow's reports on you, the buyer's plans, and one blank page waiting for tonight's decision.",
                "Whoever delivered it is probably hoping you'll do something angry.",
                "Your reflection in the window moves when you do. There is no delay this time.",
                "The page marked NEXT is still empty."),
        ], [
            ch("Burn the delivered copy. Refuse to keep their file on you.", "good", "ms70-burned-the-file", "You burn the copy one page at a time, ending with the blank page marked NEXT. The archive and buyer may have other copies. You won't keep theirs in your room."),
            ch("Keep the delivered copy, locked under your own seal.", "neutral", "ms70-claimed-custody", "You lock the delivered copy under your own seal. Most nights you take it out and check what the buyer says about you against what you remember. It's useful, and some nights the buyer is right. By the end of the month you're carrying it everywhere, because you don't like leaving it in a room without you."),
            ch("Start files of your own on the clerk, the couriers, and the circle.", "bad", "ms70-started-files", "You rule a page into two columns, the way they did. The file on the registry clerk takes you half the night, because you keep stopping. The one on the courier route goes faster. By the third, on a local agent who stamps the quartered circle, you've stopped asking whether you need it."),
        ]),
        interlude("Moonshadow Village", 80, "Harrow's Shortcut", [
            { ...pg("The Largest Commission", "A dry dock under the tower's waterline, Harrow beside a crate built for one impossible object", "Kite Harrow",
                "Good, you came. You found out what was missing from your file, didn't you? Tell me after. I need to say this before I talk myself out of it.",
                "That crate is for the Mirror. The real one, the tank up in the tower. The basin that looked at you on your first night is only a window into it. I've been hired to appraise the thing, approve the packing and sign it out.",
                "The fee would buy me a permanent license and a door with my name on it.",
                "I've looked into that glass twice now. It showed me every version of me that anyone ever wrote down. The forger's child, the apprentice who owed money, the contractor you hire by the hour. I'd be packing myself.",
                "So what do I owe a tank full of strangers? I can price anything, and I can't price that."),
                choices: [
                    { text: "\"Owe? You're inventory to them, Harrow. Same as me. Walk away whole.\"", nextPage: 1 },
                    { text: "\"Certify it honestly: the cargo is people. Sign that manifest.\"", nextPage: 1 }
                ] },
            pg("The Manifest", "The dry dock, the blank manifest on the crate, her pen unmoving over it", "Kite Harrow",
                "They teach you to look at the object and leave the rest alone. Then you work these villages a while, and most of the objects turn out to be people.",
                "The client signs with a quartered circle. I followed that mark through all four villages, and it always comes back to a name people avoid writing down. Hollow Gate. That Mirror holds four hundred years of confessions and records of who trusted whom. If I sign, all of it becomes legal cargo.",
                "Listen to how they wrote the manifest. I'll read it exactly. 'Stormveil supplies the reasons people fight. Ashen Leaf supplies the futures people could have lived. Frostfang supplies the choice to leave. Moonshadow supplies trust people placed in someone.'",
                "They only hired me to vouch for the last line, the Mirror. The other three are what the buyer calls the things it takes from the other villages.",
                "In the glass, I saw myself taking the fee and getting everything I wanted. I don't know whether it was a prediction or a sales pitch. It worked on me either way.",
                "I haven't signed. If you've got something to say, say it while the pen's dry."),
        ], [
            ch("Tear up the commission with her. Nobody puts a price on the Mirror.", "good", "ms80-pulled-her-back", "She tears the manifest herself. When it's done, she looks at the empty crate and says, 'There goes the retirement.' The crate is still on the dock when the next collection notice arrives. Harrow asks what work you have next."),
            ch("Partner on it: she stalls certification while you trace the client's chain.", "neutral", "ms80-partnered", "Harrow delays certification while you follow each new document to its sender. Before the deadline, you have four brokers' names and a dock outside village jurisdiction. 'They can complain about the delay,' she says. 'I'm doing exactly the checks they hired me for.'"),
            ch("Tell her to take the fee. Better her name on a door than in a tank.", "bad", "ms80-let-her-burn", "Harrow studies you long enough to make the answer uncomfortable. 'Practical,' she says. Her hand reaches for the pen twice before you leave. Later, a receipt reaches you with one line in her hand: payment deferred. The crate remains under collection order."),
        ]),
        interlude("Moonshadow Village", 88, "The Returning", [
            { ...pg("The Empty Booth", "A disused confession booth in the whisper market, scrubbed clean, its drain plugged with lead", "Nyx",
                "I've rented this old booth for the season and had the drain plugged with lead. Tonight we're going to do something nobody here does.",
                "Once you'd beaten the Grandmaster there was nobody to hand the Mirror over, so the sale got put off. Only put off. Hollow Gate has already set another date.",
                "So we give people back what's theirs. In person, for free, with witnesses, and only if they say yes. When Sable sent the paper home all in one night, two houses burned, and every broker on the canal still brings it up.",
                "But the shrine's kept its own copies for years, and nobody's been hurt by those. So maybe giving things back was never the dangerous part.",
                "If it works, people won't need anybody else to hold their lives for them. If it doesn't, well, it's my booth.",
                "Ignore the bit of black glass over the drain. The smith couldn't get it off. It's probably decorative, which is what this village calls anything it doesn't want to explain."),
                choices: [
                    { text: "Sit with Nyx, and leave the back stool empty.", nextPage: 8, requireTrait: "sf-ms-source-shielded" },
                    { text: "Show Nyx the notice paste still under your thumbnail.", nextPage: 9, requireTrait: "sf-ms-open-witnesses" },
                    { text: "Who gets the first file?", nextPage: 1 }
                ] },
            { ...pg("The First Return", "The booth at moonrise, one subject summoned, one file on the table, the market pretending not to watch", "Narrator",
                "The first person called is a dye-hand from the east canal. Years ago the booths drained his gambling confessions out of him, and sold copies twice. The tower sent his original home with the rest, and he threw it in the canal unopened. Nyx has bought back the copies for tonight, at a fair price.",
                "He comes. He sees his own file on the table, his name on the spine, three witnesses standing calm around it, and Nyx's hand-lettered sign: THIS BELONGS TO YOU. TAKE IT. NO CHARGE.",
                "And he bolts. He knocks the stool over and puts his back against the canal rail. He's breathing hard, and he won't take his eyes off his own name.",
                "'The tower only gave mine back because it kept a copy,' he manages. 'What have you kept? What do you people want from me?' Around the market, nobody is pretending to be busy anymore. Everyone here was raised to believe that nothing is free."),
                choices: [
                    { text: "\"I should have asked you instead of buying the trainee's reports. I'm sorry.\"", nextPage: 2, requireTrait: "nyx-suspicion", trait: "ms88-repaired-trust" },
                    { text: "Post the holders' names above the booth: who held his file, and since when.", nextPage: 3, trait: "ms88-named-the-holders" },
                    { text: "Sit down at the table yourself, hands flat, and wait with him.", nextPage: 3 }
                ] },
            { ...pg("Fear, Refunded", "The booth's shadow, Nyx watching the dye-hand at the canal rail", "Nyx",
                "All right. It's a start. You don't have to say it twice.",
                "I did wonder when you'd get round to it. But he thinks we're going to hurt him, so you and I can finish this later.",
                "Go and sit where he can see you. He needs somebody to wait with him, and I make people nervous."),
                choices: [
                    { text: "Sit at the table. Wait with him.", nextPage: 3 }
                ] },
            { ...pg("The Law Breaks Quietly", "The booth table, the dye-hand's hands finally on his own file", "Narrator",
                "It takes the better part of a bell. No one rushes him. The witnesses wait, the lead-plugged drain takes nothing, and Nyx murmurs, 'Free costs more than gold, apparently. Fetch the man some tea.'",
                "And then, with the whole market watching sideways, the dye-hand opens his own file, reads about his worst winter, and starts to laugh. By the bottom of the third page he has stopped, and he wipes his face on his sleeve.",
                "'It's smaller than I remembered,' he keeps saying, gripping the folder like a rail. 'Years I paid to keep this held, and it's just a man having a bad winter.'",
                "He signs the return receipt with a steady hand. Nobody in the market says anything. Several of them are looking at the empty stool.",
                "Above the plugged drain, the old black-glass plate clears for the first time. Its light is clear instead of the Hollow Moon's red.",
                "A voice says: OWNER VERIFIED. RETURN WITNESSED. NO TRANSFER. NO CLAIM RETAINED. Then the glass goes dark again.",
                "Nyx pokes the plate. 'That wasn't the Hollow Moon,' she says. 'The Hollow Moon collects for Hollow Gate, and it has never once told anybody they were paid up. This is something else in the Mirror. I think it was there first.'"),
                choices: [
                    { text: "Call the next person in the line that is forming.", nextPage: 4, trait: "ms88-return-proven" }
                ] },
            { ...pg("Eleven by Dawn", "The booth at first light, a queue down the canal walk, receipts drying on a line", "Nyx",
                "Pass me those receipts. That's eleven files gone home by dawn, every owner willing and every one of them witnessed. No fires, no duels, and nobody's marriage ended, which I'd have lost money on.",
                "One woman fainted. We caught her, gave her tea, and she finished reading. Then she left us a tip. I put it in a jar.",
                "There are sold copies still out there, and the Mirror's still got its own. But eleven people took their records back safely, and now we can show the next lot how it's done.",
                "Keep those dry. The tower's going to want to see them, and we've got a queue."),
                choices: [
                    { text: "Set Nyx's bill of sale on the booth table as the next return. It is the oldest sale on the canal.", nextPage: 5, requireTrait: "ms65-saved-the-file", trait: "ms88-eleven-files" },
                    { text: "Ask Nyx if she is ready to show the page you sent her.", nextPage: 5, requireTrait: "ms65-gave-nyx-the-file", trait: "ms88-eleven-files" },
                    { text: "Let the eleven receipts stand on their own.", nextPage: 10, trait: "ms88-eleven-files" }
                ] },
            { ...pg("The Twelfth File", "The booth table, one file older than the rest, Nyx not touching it", "Nyx",
                "That's my bill of sale. The shrine keeper's copy, anyway. It got past the Executioner, and nobody's managed to sell it again. I'm almost proud of it.",
                "I was nine. The price was enough food for one winter, and they had me sign for it myself. Somebody looked at a hungry child and thought that was a fair trade.",
                "If mine can be undone, anybody's can. So Sable's going to care a great deal about who walks in with it.",
                "Do you carry it, or do I?"),
                choices: [
                    { text: "\"Partners split the risk. I'll carry it up the tower. You watch my back.\"", nextPage: 10, requireTrait: "nyx-partner", trait: "ms88-nyx-proof-carried" },
                    { text: "\"Let me take your bill of sale to Sable and demand that she cancel it.\"", nextPage: 10, requireTrait: "nyx-respect", trait: "ms88-nyx-proof-carried" },
                    { text: "\"It's a start, you said. Let me carry this one.\"", nextPage: 10, requireTrait: "ms88-repaired-trust", trait: "ms88-nyx-proof-carried" },
                    { text: "\"It's your name. You should claim it yourself. I'll keep the way clear.\"", nextPage: 6, requireTrait: "nyx-partner", trait: "ms88-nyx-proof-deferred" },
                    { text: "\"It's your name. You should claim it yourself. I'll keep the way clear.\"", nextPage: 6, requireTrait: "nyx-respect", trait: "ms88-nyx-proof-deferred" },
                    { text: "\"It's your name. You should claim it yourself. I'll keep the way clear.\"", nextPage: 6, requireTrait: "ms88-repaired-trust", trait: "ms88-nyx-proof-deferred" },
                    { text: "Put the file in your coat without answering her.", nextPage: 7, forbidTrait: "ms65-gave-nyx-the-file" },
                    { text: "Let Nyx keep her file, and say no more about it.", nextPage: 10, requireTrait: "ms65-gave-nyx-the-file" }
                ] },
            { ...pg("You Hold the Market", "The booth, Nyx wrapping her own file in plain paper, like any parcel", "Nyx",
                "Good. I was hoping you'd say that. When we go up that tower I'll carry it, and I'll say the name myself. You keep the booth open until then.",
                "My whole life I've worked around one folder I couldn't look at. I even drafted terms for getting it back, and every version sounded like I was buying something.",
                "It's Nerissa Vale, by the way. My mother chose it. I want Sable to hear it from me, even if it takes me a minute to get it out."),
                choices: [
                    { text: "Agree that the name is hers to say.", nextPage: 10 }
                ] },
            { ...pg("Held, Not Returned", "The booth, the file going back into your coat, Nyx watching it go", "Nyx",
                "You've kept it from being sold again, and I'm grateful. I'd be more grateful if it weren't in your coat.",
                "I was nine when I signed that page. I know who ought to decide whether anybody reads it.",
                "Carry it up there, then. Sable will know you've got it the minute you walk in.",
                "And when we come down, you put it on my counter and keep your hands off it until I say."),
                choices: [
                    { text: "Keep the file. Walk on.", nextPage: 10, trait: "ms88-unfinished-answer" }
                ] },
            { ...pg("The Empty Stool", "The disused booth, its rear shutter open one finger-width", "Nyx",
                "The clerk wrote down what they saw when the booth was raided, and sent it to me through somebody they trust. They don't want to be seen, and I won't ask again.",
                "It'd be worth more with a name on it. The tower can say I made it up, so we'll have to back it with something else. We promised them, and that's what it costs.",
                "Leave the back stool empty. Take the front one. Its wobble has improved."),
                choices: [
                    { text: "Take the front stool. Ask about the first return.", nextPage: 1 }
                ] },
            { ...pg("The Scraped Notice", "The disused booth, Nyx cleaning old paste from the front shutter", "Nyx",
                "The booth clerk did exactly what they said they'd do, and left. I was angry when you put that notice up, and I'm not finished.",
                "Other people brought my pages back, and they'll stand up and say so. But the clerk's the only one who saw the raid, and we'll never get that now.",
                "Hold the scraper. I have paste under this nail because apparently public truth requires bad glue."),
                choices: [
                    { text: "Hold the scraper. Ask about the first return.", nextPage: 1 }
                ] },
            pg("What the Market Carries", "Dawn over the canal, the returns line still forming, receipts drying like laundry", "Narrator",
                "By full morning the queue is longer than the market. Brokers stand in it. A watch officer stands in it, out of uniform, holding his numbered ticket like a prayer token. Somebody has chalked over the old booth sign. It reads, in a child's letters, THE GIVE-BACK HOUSE.",
                "Nyx checks each file against its owner's account and asks the witnesses to sign. The drain stays plugged throughout the returns.",
                "The tower has eyes on the queue by second bell. Hollow Gate is still coming for the Mirror. The people it holds copies of are standing in line down the canal walk, drinking tea.",
                "Nyx snaps the cashbox shut and leaves the morning's receipts on the counter for you to sort. She has never let anyone else touch them before."),
        ], [
            ch("Run the returns in the open square at noon. Let the whole village watch.", "good", "ms88-open-returns", "You move the table into the square, where there are no curtains. The eleven owners come back, files under their arms, and read their receipts aloud in full daylight. Behind them the queue keeps moving. By dusk the holding booths have no customers, and three brokers are at Nyx's counter asking what it costs to witness a return. She chalks FREE without consulting you."),
            ch("Keep every receipt sealed and countersigned. Build the case file.", "neutral", "ms88-sealed-receipts", "You do it the slow way. The owner confirms the file is theirs, a witness seals the receipt, and someone else signs under the seal. Iro signs the eleventh in careful letters. The owners take their files home, and copies of the receipts are locked away in three districts. A runner tells the tower it has no claim on those eleven people anymore."),
            ch("Let the booths' own clerks watch the queue and send the new prices up to the tower.", "bad", "ms88-baited-the-market", "You make no announcement. The clerks see the line, count the receipts, and send up the figures. By nightfall every booth is charging triple to hold a file and nothing to hand one back. Nyx reads the new prices twice. 'I hate that this worked,' she says, and folds the list for the tower."),
        ]),
        interlude("Moonshadow Village", 92, "Witnesses", [
            pg("Nine Lanterns", "The tower road at dusk, all nine lanterns lit, three figures waiting three lanterns apart", "Narrator",
                "Nobody lights all nine lanterns on the tower road. Festival nights get five. The old Kage's funeral got seven. Tonight, someone has lit nine, and nobody in the market will say who, which in Moonshadow means everyone knows.",
                "Word has spread that you will face Sable tomorrow, before Hollow Gate comes for the Mirror.",
                "Nyx, Iro, and the shrine witness wait at separate lanterns along the road. Each has brought something for you.",
                "Nyx closes her ledger as you approach. Iro holds three sealed papers. The shrine witness carries an unlit lamp."),
            { ...pg("The Settled Ledger", "The first lantern, Nyx with her book open to its last page", "Nyx",
                "There you are. I'm doing the books early, in case tomorrow goes badly.",
                "I've been over your page four times and it won't come out even. The fair trades are marked paid. Then there's everything else, and I don't know what column that goes in.",
                "I used to fix that by naming a price. I did try. I got as far as picking up the pen.",
                "Look what that black plate said, though, every single time. Owner, witness, no claim. Whoever built that Mirror meant it to give things back.",
                "So your page stays open. Now go and see Iro. He's been rehearsing."),
                choices: [
                    { text: "\"Tomorrow you can tell Sable your name yourself. I'll help you get there.\"", nextPage: 2, requireTrait: "ms88-nyx-proof-deferred" },
                    { text: "Show her the sealed case file, receipt by receipt.", nextPage: 3, requireTrait: "ms88-sealed-receipts" },
                    { text: "Walk to the fourth lantern.", nextPage: 4 }
                ] },
            { ...pg("The Parcel", "The first lantern, the plain-wrapped file under Nyx's arm like a market parcel", "Nyx",
                "Look at it. Forty years, and it's a parcel in brown paper. I wrapped it myself, and my hands only shook for the knot.",
                "I'll take it up tomorrow and be at the door when you get there. You go in first. Whoever brings the complaint speaks first, that's village law. I asked two law booths, because I didn't like the first answer.",
                "When you've finished, I'll say my bit. It won't take long.",
                "The glass has the sale. It hasn't got my mother picking the name, because nobody thought to write that down. Go and get some sleep."),
                choices: [
                    { text: "Walk to the fourth lantern.", nextPage: 4 }
                ] },
            { ...pg("The Eleventh Signature", "The first lantern, the case file open to its last receipt", "Nyx",
                "Give me the file one more time. Yes, I know. Give it here.",
                "Eleven, all signed, all sealed. Even the woman who fainted came back to do hers.",
                "And that's Iro on the last one. His hand usually shakes, and look at that. You could frame it.",
                "If the tower burns this, it has to admit its records only count when they suit the tower. So take it, and please don't lose it."),
                choices: [
                    { text: "Walk to the fourth lantern.", nextPage: 4 }
                ] },
            { ...pg("Three Tomorrows", "The fourth lantern, Iro with three sealed drafts fanned in one hand", "Shade Master Iro",
                "Punctual, how nice. I've written three plans for tomorrow.",
                "The first looks after me if the Mirror is sold. It says I was never a willing party, which is a lie, but a beautifully notarized one. The second lets me have the pieces if the glass breaks.",
                "The third I wrote at four this morning, and it assumes you win. It's a confession, with a list of everything I've ever held or sold. If you come back down, I'm going to read it out in public.",
                "Oh, and Hollow Gate has sent me the manifest, its list of everything in the Mirror, and asked me to check the spelling. I'm only at line three hundred. You'll have it by tomorrow."),
                choices: [
                    { text: "Walk to the seventh lantern.", nextPage: 5 }
                ] },
            pg("The Unlit Lantern", "The seventh lantern, the shrine witness holding her own small lamp, wick trimmed, unlit", "Shrine Witness",
                "I don't think 'knife' fits you anymore. Sit with me for a moment.",
                "I've got all three hundred and eleven names, copied twice. I used to think hiding them was the same as looking after them. Then Sable sent the paper home, and there were people in the street reading their own names out loud, and I felt a bit foolish.",
                "So I'm going to read mine in the square. One a day, three hundred and eleven days. At my age I can manage one a day.",
                "The lamp's for the first reading. I'll light it from whatever's still burning tomorrow."),
            pg("The Windows Light", "The canal at full dark, returned files appearing in windows, masks left on sills", "Nyx",
                "Look at the windows. Somebody on the east canal put their file up on the sill with a lamp behind it, and then next door did it too. There's a mask over there, sitting beside the name it used to hide.",
                "They're reading them out to anybody who stops. Some of the booth clerks have turned their meters face down. One of the watch has hung up his hood where the whole street can see it.",
                "Nobody organized this. I'd have charged for it. And Sable can see every bit of it from up there.",
                "Adaza's resigned, too. She sent the tower a very polite letter.",
                "So. How are we doing this tomorrow?"),
        ], [
            ch("Climb in the open at first dark, the lit windows at your back.", "good", "ms92-vowed-open-ledgers", "You approach the tower openly, with returned files and names shown in windows across the canal. Iro serves his signed confession on the watch desk, and three officers refuse an anonymous order to clear the road. The rest stand aside. Nyx has gone on ahead. The shrine witness walks behind you with her lamp still unlit."),
            ch("Climb with the evidence: the receipts, the manifest, and Iro's unsealed third draft.", "neutral", "ms92-vowed-a-keeper", "You carry the return receipts and Iro's signed confession to the tower. Iro follows with the buyer's manifest, still checking the spelling. The watch checks the seals and admits you both. Across the canal, people keep their returned files lit in their windows."),
            ch("Warn Sable: you have read the buyer's file, and you are coming to stop the transfer.", "bad", "ms92-vowed-to-collect", "You send notice that you have read the buyer's file and will challenge the transfer. At the tower gate, several Veiled Hands refuse an anonymous order to stop you. Nyx checks that you still have the evidence. 'Here we go,' she says. 'Try to look less frightened than I feel.'"),
        ]),
    ],
};
