/*
 * story-epilogues — short post-finale reckoning scenes, shown once after the
 * kage-finale boss falls (owner brief 2026-07-09: "ending modifiers").
 *
 * Selection: first entry whose `lane` matches the finale lane choice the
 * player fought through AND whose trait gate (if any) is satisfied — so the
 * trait-gated variants MUST come before their ungated base entry for the same
 * lane, and every lane present must end with an ungated base entry (the
 * story-epilogues test enforces both).
 *
 * Zero imports on purpose (mirrors story-interludes.ts): tests dynamic-import
 * this module from the api suite without dragging the client tree along.
 * Display is read-only flavor: epilogues pay nothing, grant nothing, and are
 * never re-offered; skipping one loses nothing but the goodbye.
 */

export type StoryEpiloguePage = {
    title: string;
    scene: string;
    speaker: string;
    dialogue: string[];
};

export type StoryEpilogueDef = {
    /** The finale lane trait this epilogue follows (e.g. "honorable"). */
    lane: string;
    /** Optional story-trait gate for a more specific variant (checked first). */
    requireTrait?: string;
    /** Optional OR gate when carried/deferred presentation share an aftermath. */
    requireAnyTrait?: string[];
    title: string;
    pages: StoryEpiloguePage[];
};

export const storyEpiloguesByVillage: Record<string, StoryEpilogueDef[]> = {
    "Stormveil Village": [
        // ── Break the board (honorable) ───────────────────────────────────
        {
            lane: "honorable",
            requireAnyTrait: ["sv100-proof-presented-carried", "sv100-proof-presented-deferred"],
            title: "The Honest Sky, Anchored",
            pages: [
                {
                    title: "What Came Home",
                    scene: "Dawn over the arena, the board in pieces, slates raining reasons",
                    speaker: "Narrator",
                    dialogue: [
                        "By morning the whole village knows the board is gone. When it broke, every reason stored in its accounts returned to the person it came from. People remember why old fights began.",
                        "You still can't remember yours. That bout was marked PAID seasons before you saw this coast, and the board had nothing left of it to give back.",
                        "It is loud. Old feuds wake up mid-sentence. The Harlan brothers are shouting about a field again, and crying about it.",
                        "The second arm of the cyclone came in before dawn with no shield to meet it. The ridge anchors kept the Low Terraces whole, and people from the other districts crowded in under them. Nobody died, but whole streets lost their roofs, and those districts still need shelter of their own.",
                        "The cistern under the cliffs has not had a drop from Stormveil since the board came down. In Hollow Gate's collection ledger, the village's quarter is marked unpaid.",
                    ],
                },
                {
                    title: "The Ridge Holds",
                    scene: "The high ridge, the anchor web humming over the Low Terraces",
                    speaker: "Mira Volt",
                    dialogue: [
                        "The line held through the whole thing. Every anchor. My mother's splice didn't even creak.",
                        "Three districts asked for anchor lines this morning. I agreed before counting our cable. We have enough to start, at least. The mast crew is already cutting timber.",
                        "Raiko's hauling cable with the west crew. He asked to. Half of them won't talk to him, and he hasn't stopped for a rest yet.",
                        "It won't cover the coast by winter, and I've stopped telling people it will. We'll do one ridge, and then we'll do the next one. Come on. Vanta's buying soup, and he's never bought anything in his life. I want witnesses.",
                    ],
                },
            ],
        },
        {
            lane: "honorable",
            title: "The Honest Sky",
            pages: [
                {
                    title: "What Came Home",
                    scene: "Dawn over the arena, the board in pieces",
                    speaker: "Narrator",
                    dialogue: [
                        "By morning the whole village knows the board is gone. When it broke, every reason stored in its accounts returned to the person it came from. People remember why old fights began.",
                        "You still can't remember yours. That bout was marked PAID seasons before you saw this coast, and the board had nothing left of it to give back.",
                        "Arguments break out as people remember grievances they thought were settled. Some families have been at it since the board broke, and the storm didn't stop them.",
                        "The second arm of the cyclone came in before dawn with no shield to meet it. Kesa's line held over the Low Terraces, and people from the other districts crowded in under it. Nobody died, but whole streets lost their roofs, and crews are already out mending what they can before the next squall.",
                        "Under the sand the floor's seams have gone dark, and the sweepers swear the old hum has finally stopped. Under the cliffs the Stormveil spout has run dry, and Hollow Gate has gone unpaid for the quarter.",
                    ],
                },
                {
                    title: "Rigging Season",
                    scene: "Mira's rooftop, cable drums being counted",
                    speaker: "Mira Volt",
                    dialogue: [
                        "Everyone's arguing, and we have a coast full of roofs to secure. Nobody has asked to leave on my boat yet. That may change if we get another night like the last one.",
                        "I'm not packing the boat, either. Look at me, not packing it. There's too much rigging to do, and for once nobody's picking the jobs for me.",
                        "Raiko came by at noon and asked what needed carrying. I gave him the heaviest drum we've got. He didn't argue.",
                        "Come to the rim tonight. People are shouting at each other about real things and then sharing a pot of soup. I haven't enjoyed that arena so much since I was small.",
                    ],
                },
            ],
        },
        // ── Meter the valve (suspicious) ──────────────────────────────────
        {
            lane: "suspicious",
            requireAnyTrait: ["sv100-proof-presented-carried", "sv100-proof-presented-deferred"],
            title: "Two Shields",
            pages: [
                {
                    title: "The Metered Floor",
                    scene: "The arena, a public meter mounted over the drain, glass and brass",
                    speaker: "Narrator",
                    dialogue: [
                        "The second arm of the cyclone came in before dawn, and the crystal reserve had enough left in it to keep the shield up. The Engine still draws reasons from the arena. A large public meter now shows every collection, and residents check it throughout the day.",
                        "Posting a reason requires consent now, witnessed and written, and it can be withdrawn. The queues are short. It turns out very few people feed the floor when the floor has to ask.",
                        "The Guard checks the meter at every bell. So do the grandmothers, and nobody gets a wrong figure past them.",
                        "At the first collection after the fight, the clerk asked who was willing to give up a reason. Nobody came forward, and the meter didn't move. Hollow Gate still lists Stormveil's old debt as open, and hardly anyone in the village will sign a reason over to pay it.",
                    ],
                },
                {
                    title: "Rock and Law",
                    scene: "The ridge at dusk, the web lit by lanterns",
                    speaker: "Mira Volt",
                    dialogue: [
                        "Two shields now. The metered floor for the worst weather, and my mother's lines for everything else. Every season the anchors take a bigger share and the meter reads a little lower.",
                        "Vanta won't chalk up a date for shutting the Engine down. The west crews missed two anchors before the last squall, and he says he's not betting their roofs on a guess.",
                        "Raiko reads the weather for the crews now. He's good at it. He still flinches when the meter ticks.",
                        "Still, you got that thing asking permission. Give me enough cable and nobody will need to say yes to it.",
                    ],
                },
            ],
        },
        {
            lane: "suspicious",
            title: "The Metered Storm",
            pages: [
                {
                    title: "The Metered Floor",
                    scene: "The arena, the great meter ticking over the drain",
                    speaker: "Narrator",
                    dialogue: [
                        "The second arm of the cyclone came in before dawn, and the crystal reserve had enough left in it to keep the shield up. The Engine still collects reasons, under a consent law and a meter open to public inspection.",
                        "Three people revoke their consent in the first week. The arena clerk has to stop a bout while the whole rim waits, impatient and watchful, for the meter to settle.",
                        "The shield still needs feeding, and the weather still comes. Each lawful draw still takes a reason from someone, on schedule.",
                        "Hollow Gate still draws from Stormveil, but only what the village signs over in daylight in front of witnesses. Every season the meter is read, fewer people sign.",
                    ],
                },
                {
                    title: "The Clerk of Storms",
                    scene: "The tower office, the intake ledger open to your signature",
                    speaker: "Elder Vanta",
                    dialogue: [
                        "I moved my stool under the meter. It's a miserable view of the bouts and an excellent view of the numbers.",
                        "Your countersign sits beside every draw now. I chalk each one before I chalk the weather line, and if the figures disagree, the bout waits. The clerks hate me already. I find that reassuring.",
                        "Raiko comes down most mornings and sits on the far end of the rail. He doesn't bet and he doesn't talk. I save him a bowl.",
                        "Leave the ledger for a while and come eat. You have people to help you with it. Soup's on me.",
                    ],
                },
            ],
        },
        // ── Take the seat (ambitious) ─────────────────────────────────────
        {
            lane: "ambitious",
            requireTrait: "sv100-proof-presented-deferred",
            title: "The Warm Tower, Named",
            pages: [
                {
                    title: "The New Weather",
                    scene: "The tower's storm floor, the seat's quiet hour settling on you",
                    speaker: "Narrator",
                    dialogue: [
                        "The quiet hour arrives on schedule. For one full hour, no grievance reaches the chair. The board reposts itself by morning bell.",
                        "In the routing office, the clerks are already pressing your mark into the slate corners where his used to go.",
                        "The ridge line protects the Low Terraces without taking anyone's reason. Kesa's name is on its plans. It no longer appears on the board's public notices.",
                        "Stormveil's payments to Hollow Gate are yours to make now. The schedule is waiting beside the chair, on the same terms Raiko had, with your name already on it. The cistern goes on filling with people's reasons.",
                    ],
                },
                {
                    title: "Her Mother Heard",
                    scene: "The tower gate, Mira not coming in",
                    speaker: "Mira Volt",
                    dialogue: [
                        "You stood back and let me read my mother's slate. Raiko had to hear the words he buried. I won't pretend that meant nothing to me.",
                        "Then you took his chair and kept the board with it. I waited outside because I wanted you to come back down and tell me I had understood you wrong.",
                        "They took Raiko down to the healers. He asked me if the ridge held. I told him it did.",
                        "The ridge anchors held. I checked every one myself. Stormveil has time to choose what comes next, and I won't spend that time helping you keep it.",
                        "The boat leaves on the tide, and nobody has my route. If anyone comes after me, I'll know what you've become.",
                    ],
                },
            ],
        },
        {
            lane: "ambitious",
            requireTrait: "sv100-proof-presented-carried",
            title: "The Warm Tower, Proven",
            pages: [
                {
                    title: "The New Weather",
                    scene: "The tower's storm floor, the seat's quiet hour settling on you",
                    speaker: "Narrator",
                    dialogue: [
                        "For one full hour, every grudge in Stormveil goes silent. It is exactly as good as he said it was. The board reposts itself by morning bell, and the odds-runners are calling numbers on next week's weather.",
                        "In the routing office, the clerks are already pressing your mark into the slate corners where his used to go.",
                        "The ridge line still protects the Low Terraces without taking anyone's reason. Bookmakers have begun posting odds on how long it will last.",
                        "The cistern hasn't stopped filling. A clerk brings you the week's posted reasons and a brush, and waits. Hollow Gate still has to be paid, and you're the one who decides which of those reasons will feed it.",
                        "Raiko goes down to the healers on a stretcher. He asks for his hour, and nobody can give it to him.",
                    ],
                },
                {
                    title: "The Packed Bag",
                    scene: "The tower gate, Mira not coming in",
                    speaker: "Mira Volt",
                    dialogue: [
                        "You put her drawings in front of him and made him admit her line works. I stood at this gate thinking that was the end of the board.",
                        "Then you took his chair. You knew what that board did to my mother, and you're keeping it anyway. I'm not staying here to help you run it.",
                        "The new anchors are sound. Three hundred and eleven roofs will make it through the next storm without your wagers.",
                        "My bag is packed again. After the ridge, I'd stopped planning to use it.",
                    ],
                },
            ],
        },
        {
            lane: "ambitious",
            title: "Succession",
            pages: [
                {
                    title: "The New Weather",
                    scene: "The tower's storm floor, the seat warm, the sky obedient",
                    speaker: "Narrator",
                    dialogue: [
                        "The sky does as it's told, the quiet hour is everything he said it was, and the tower runs just as it did for him.",
                        "By first bell, the routing clerks have replaced Raiko's seal with yours without lifting their eyes. In the elders' ledger, the ninth share now has your name beside it.",
                        "Somewhere below, the board chalks a fresh bout between two friends, and the odds are very good. The floor has already begun drawing out their reasons.",
                        "The cistern never stopped filling. Hollow Gate marks Stormveil's quarter paid on time, by a new hand.",
                    ],
                },
                {
                    title: "The Stool at the Rail",
                    scene: "The arena rail, Vanta's stool set directly beneath the reposted board",
                    speaker: "Elder Vanta",
                    dialogue: [
                        "Thirty years ago I chalked Raiko's name up there, the day he took the seat. He promised kinder odds, and I was fool enough to take bets on it.",
                        "So I put my stool where the tower can see it. Each time the board posts two friends, I read their reasons before I chalk the purse. If you want me quiet, come down and move me yourself.",
                        "Raiko's at the healers', asleep. I sat with him a while before I came down here.",
                        "I won't bet on your good intentions, child. Show me what you do with that seat.",
                    ],
                },
            ],
        },
    ],
    "Frostfang Village": [
        // ── Break every mark (honorable) ──────────────────────────────────
        {
            lane: "honorable",
            requireAnyTrait: ["ff100-proof-presented-carried", "ff100-proof-presented-deferred"],
            title: "The Chosen Roll, Lit",
            pages: [
                {
                    title: "What Came Home",
                    scene: "Dawn over the wall, bare wrists everywhere, breath-fog rising",
                    speaker: "Narrator",
                    dialogue: [
                        "By morning the whole village knows the vault is dark. Every refusal and doubt it was still holding has gone back to the person it came from. All over Frostfang, people suddenly remember that they once wanted to leave, or object, or choose differently.",
                        "The frost let go of the White Silence at the same hour. The last of the forty-three were carried indoors and wrapped in blankets, and by breakfast most of them were talking.",
                        "It is quiet. People keep touching their own wrists. Ruven, from the ridge patrol, stopped halfway through a rotation and asked where his dog was. Two soldiers resigned at first bell. One asked to re-enlist an hour later, and Sova wrote BY CHOICE beside his name and underlined it.",
                        "The hearths burn wood now. Supplies are short, and losing the Vault's heat has put families at risk. Crews begin gathering fuel for the next storm.",
                        "Far below the dark Vault, the deep pipe that fed Hollow Gate goes quiet. No bound choices remain for the Gate to take.",
                    ],
                },
                {
                    title: "The Lanterns Take the Watch",
                    scene: "The north ridge, the relay burning down the line into the gray",
                    speaker: "Captain Yura",
                    dialogue: [
                        "Morning report. Every district's started laying out a relay. Essen's gate crew is teaching the chant. The Pale Pack and the wall watch are teaching knots together, and arguing about every single one.",
                        "Essen came home in nineteen minutes. The south line still tangles at the ravine, and the east crew lost the chant twice this morning. We drill those routes next.",
                        "None of that heats a barracks, so we're cutting wood as well.",
                        "Kael's in the end bed at the infirmary. He asked for the firewood count before he asked for water. Sova's got the next group now. Come and help me check their signals. And eat something first.",
                    ],
                },
            ],
        },
        {
            lane: "honorable",
            title: "The Honest Cold",
            pages: [
                {
                    title: "What Came Home",
                    scene: "Dawn over the wall, the vault dark, wood smoke where the deep warmth used to be",
                    speaker: "Narrator",
                    dialogue: [
                        "By morning the vault is dark and every stored refusal has returned to its owner. Frostfang has also lost the unnatural heat those choices powered, so every home must rely on firewood and shared labor again.",
                        "The frost let go of the White Silence at the same hour. Neighbors carried the last of the forty-three indoors and sat up with them until they could speak.",
                        "The Roll still forms at every bell, smaller and slower than before. Some people answer. Some don't, and nobody goes to fetch them.",
                        "The first blizzard will test the new arrangements. Every spare hand is carrying firewood or checking rooms for drafts.",
                        "Below the Vault, the deep pipe to Hollow Gate has stopped pulling.",
                    ],
                },
                {
                    title: "A Thin Wall, Freely Manned",
                    scene: "The wall walk, Yura assigning watches to volunteers only",
                    speaker: "Captain Yura",
                    dialogue: [
                        "We need more food and more firewood before deep winter, and I need more people on this wall. Everybody up here tonight volunteered, and they can go home whenever they like.",
                        "Some posts are still empty. That could cost lives in a storm. I've got the order in my pocket that would fill them, and I'm not giving it.",
                        "Kael turned up at the woodpile this morning and asked where to stack. I told him. That's all either of us said.",
                        "Come to the roll stone at third bell. We're calling the ridge post's names in the open now, all of them. Nobody is stopping us.",
                    ],
                },
            ],
        },
        // ── Bind the vault (merciful) ─────────────────────────────────────
        {
            lane: "merciful",
            requireAnyTrait: ["ff100-proof-presented-carried", "ff100-proof-presented-deferred"],
            title: "Two Warmths",
            pages: [
                {
                    title: "The Metered Vault",
                    scene: "The vault hall, a public meter above the door, consent forms in a rack",
                    speaker: "Narrator",
                    dialogue: [
                        "The vault survives, caged. It may draw on a person's choice to leave only through posted consent, witnessed and open to withdrawal. Within a month, every marked person in the village has either signed their mark again or struck it out.",
                        "None of the forty-three ever signed. The wardens thaw the last of them on the first morning, and the square is empty by dark.",
                        "The meter above the door reads out the vault's hunger to anyone passing. The grandmothers check it the way they check weather. So do the children, who have invented a game about it, which the wardens have given up stopping.",
                        "On the ridge, the lanterns burn every night. The searches run on lamp oil now, and the vault has no part in them.",
                        "Below the Vault, the lower draw pulls once under the new law, finds nothing it may lawfully take, and shuts.",
                    ],
                },
                {
                    title: "The Keeper's Successor",
                    scene: "The records room, Sova's pen passed across the table",
                    speaker: "Elder Sova",
                    dialogue: [
                        "So. Coldewe's lamps do the searching now, and the vault only does the heating, on the worst nights, from people who've signed for it. And the meter still reads low.",
                        "Kael is in the infirmary. I read him the meter at noon, and he checks my sums.",
                        "I want the last mark gone. We can't do that until every room stays warm without it. So bring me the figures. Who has signed, how much firewood, how many rooms.",
                        "Take the pen. Start with the south barracks, they're short two cords. If you ever find more rooms warm than people have signed for, circle it and come and get me. That's the job.",
                    ],
                },
            ],
        },
        {
            lane: "merciful",
            title: "The Thin Warmth",
            pages: [
                {
                    title: "The Metered Vault",
                    scene: "The vault hall, the meter ticking, the consent rack half empty",
                    speaker: "Narrator",
                    dialogue: [
                        "The vault survives, caged. It may draw on a person's choice to leave only by posted, witnessed consent. Every new form carries a line for taking it back, as large as the signature.",
                        "None of the forty-three ever signed. The wardens thaw the last of them on the first morning, and the square is empty by dark.",
                        "A few dozen people sign their marks again in the first week. One soldier gets as far as the table, reads the take-back line twice, and takes the form home unsigned.",
                        "The wardens read the meter twice a bell. In the barracks, spare blankets appear on bunks before anyone admits why they are needed.",
                        "The lower draw is sealed. With fewer people consenting to a draw, the village must stretch its firewood and blankets through winter.",
                    ],
                },
                {
                    title: "The Signature",
                    scene: "The vault door, your name first on the consent ledger's keeper line",
                    speaker: "Captain Yura",
                    dialogue: [
                        "The wall calls you the warden's warden. I don't. A post is a post, and nobody is coming to relieve you from yours.",
                        "You countersign every draw. I check the rooms short of heat. If someone withdraws consent or a barracks loses warmth, tell me immediately so I can get people somewhere safe.",
                        "Kael's up and walking. He sits by the meter most of the day. Nobody's asked him to move.",
                        "Mess tent's covered tonight. Don't read anything into it. You still have to eat.",
                    ],
                },
            ],
        },
        // ── Take the valve (ambitious) ────────────────────────────────────
        {
            lane: "ambitious",
            requireTrait: "ff100-proof-presented-carried",
            title: "The Warm Door, Lit",
            pages: [
                {
                    title: "The New Keeper",
                    scene: "The vault floor, the script beginning at your wrist, warm as a bath",
                    speaker: "Narrator",
                    dialogue: [
                        "The vault has your name in its frost, and the valve turns easily under your palm. By second bell the Count is running again, with every marked wrist answering the roll, and the vault goes on turning people's choice to leave into warmth. The wardens change nothing but the name they report to.",
                        "The last of the forty-three are thawed on your order. The wardens walk each of them to the plate and count them back in.",
                        "On the ridge, one lantern relay burns where you drilled it. It finds lost people without costing anyone a choice, and the vault has already begun, quietly, to move its wardens to other posts.",
                        "The script at your wrist has started to climb, the way Kael's did.",
                    ],
                },
                {
                    title: "The Filed Refusal",
                    scene: "The vault stair, Yura not coming down",
                    speaker: "Captain Yura",
                    dialogue: [
                        "Dren's plans are entered under his name: nineteen minutes, no marks, Essen alive. Kael heard every figure. That report stands.",
                        "Now look at your wrist. That's the keeper's script, and it's already spreading. You kept the Count.",
                        "There's no order that covers that. I looked.",
                        "They carried Kael past me on a litter. He asked if the Count was still running, and I told him it was. He shut his eyes.",
                        "Dren's letter goes into the ridge archive under his name. Don't send for me when the Count needs a captain. My wrist is bare, and my answer is no.",
                    ],
                },
            ],
        },
        {
            lane: "ambitious",
            requireTrait: "ff100-proof-presented-deferred",
            title: "The Warm Door",
            pages: [
                {
                    title: "The New Keeper",
                    scene: "The vault floor, the script beginning at your wrist, warm as a bath",
                    speaker: "Narrator",
                    dialogue: [
                        "The valve is warm now, and it turns easily for you. By second bell the Count is running again, with every marked wrist answering the roll, and the vault goes on turning people's choice to leave into warmth.",
                        "The last of the forty-three are thawed on your order. The wardens walk each of them to the plate and count them back in.",
                        "On the ridge, one lantern relay still burns on Dren Coldewe's pattern. The vault has already begun, quietly, to move its wardens around it.",
                        "Two wardens carry Kael up to the infirmary. The script on his arm has stopped spreading.",
                        "The script at your wrist has started to climb, the way Kael's did.",
                        "Beneath the Vault, the lower draw is still open, waiting for your first order.",
                    ],
                },
                {
                    title: "The North Post",
                    scene: "The vault stair, Yura not coming down",
                    speaker: "Captain Yura",
                    dialogue: [
                        "Dren's letter is in the ridge archive under his own name. I read it to Kael's face while you stood there, and nobody gets to strike that out again.",
                        "And then you took the valve.",
                        "I know how to obey someone I disagree with. I did it for twelve years. I'm not doing it again.",
                        "I'm taking the north post. The far one. The Count doesn't reach it in winter. As of this morning, that's the point. If anyone comes for me out there, Jonin, it'll be because they felt like it. That was good enough for Dren.",
                    ],
                },
            ],
        },
        {
            lane: "ambitious",
            title: "Succession",
            pages: [
                {
                    title: "The New Keeper",
                    scene: "The vault floor, the valve warm, the Count already reforming",
                    speaker: "Narrator",
                    dialogue: [
                        "By second bell the Count is running again, with every marked wrist answering the roll, and the warmth is everything Kael promised. The vault continues turning people's choice to leave into heat.",
                        "The last of the forty-three are thawed on your order. The wardens walk each of them to the plate and count them back in.",
                        "The wardens do not ask questions. They never have. Within a week the meter learns how often you draw and adjusts to suit you, patient and accommodating.",
                        "Somewhere above, the mark plate at the gate reads a new recruit's wrist and holds it a moment too long. Outside, the frost settles in to wait again.",
                        "Beneath the Vault, the lower draw is still open, and the next payment to Hollow Gate goes out on time.",
                    ],
                },
                {
                    title: "The First Name After Yours",
                    scene: "The roll stone, Sova with the Count book open beneath the new keeper's entry",
                    speaker: "Elder Sova",
                    dialogue: [
                        "I resigned this post, and I have come back down to do one last thing with it. Your name is entered. I ruled one line beneath it and left the next space open.",
                        "Kael is asleep in the infirmary. I can't remember the last time he slept a whole night.",
                        "Sooner or later somebody's going to stand at this stone and ask you to let them go. You'll have to answer them out loud, with everyone listening.",
                        "I left you a clean page at the back. You'll want it for the ones who ask to leave. I never kept a list of those, and I should have.",
                    ],
                },
            ],
        },
    ],
    "Moonshadow Village": [
        // ── Open the tank (honorable) ─────────────────────────────────────
        {
            lane: "honorable",
            requireAnyTrait: ["ms100-proof-presented-carried", "ms100-proof-presented-deferred"],
            title: "The Open Ledger, Witnessed",
            pages: [
                {
                    title: "What Went Home",
                    scene: "Dawn over the canal, the Mirror dark, four hundred years of trust flowing home",
                    speaker: "Narrator",
                    dialogue: [
                        "By morning the Mirror's tank is empty. It has sent back four hundred years of confessions, names and memories, to the people they came from or to whatever family they have left.",
                        "The moment the tank opened, one clear line crossed the glass ahead of the flood, and the First Reflection spoke. OWNERSHIP RETURNED. CLAIMS RELEASED.",
                        "Some returned memories lead to separations and renewed feuds. Fires break out during arguments, and the watch struggles to keep people safe.",
                        "A return queue forms at the booth with the blocked drain. Witnesses sit with each person, offer tea, and let them take their time.",
                        "The black plate now confirms every return with the same message: OWNER VERIFIED. RETURN WITNESSED. NO HOLDER REQUIRED.",
                        "Far below the tower's foundations, the deeper pipe that fed Hollow Gate for four hundred years pulls once at the empty tank, finds nothing left to take, and goes cold.",
                    ],
                },
                {
                    title: "The New Rates",
                    scene: "The whisper market at noon, booths repricing in chalk",
                    speaker: "Nyx",
                    dialogue: [
                        "Everybody wants me to check what came back, and hardly anybody wants to pay a broker to keep it. So I've had to get a new sign.",
                        "What I'm short of is witnesses. The shrine keeper reads a name out every noon, and the square fills up, and a few of them always stay to help the next family.",
                        "The Mirror sent Sable's copy home too, same as everybody's. She sat on the tower steps and read it, and nobody bothered her.",
                        "The sign says VERIFICATION AND WITNESS. NO HOLDINGS. My first customer was the dye-hand. He didn't need anything checked, he just wanted to sit in a booth that doesn't drain. Best sale I never made.",
                    ],
                },
            ],
        },
        {
            lane: "honorable",
            title: "The Open Ledger",
            pages: [
                {
                    title: "What Went Home",
                    scene: "Dawn over the canal, the Mirror dark, the market reading itself",
                    speaker: "Narrator",
                    dialogue: [
                        "By morning the whole village knows what opened in the night. The tank is empty, and four hundred years of held truth is loose in the streets all at once. The give-back house was built to hand files over one at a time, with tea, and it is not ready for this.",
                        "Half the brokers on the canal have packed up by noon. A wedding is cancelled. The watch works extra shifts to stop arguments over returned records from becoming fights.",
                        "Slowly, street by street, people learn to sit beside a neighbor who is reading a returned page without asking to see it.",
                        "Far below, the deeper pipe pulls once at the empty tank, finds nothing left to hold, and goes cold. After four hundred years, Hollow Gate gets nothing from Moonshadow.",
                    ],
                },
                {
                    title: "The Long Noon",
                    scene: "The square at noon, the shrine witness reading the fourth name",
                    speaker: "Nyx",
                    dialogue: [
                        "Ugly season ahead. I've got odds posted on which neighbors stop speaking first. People keep asking me to check what came back, and some of them want me to hold on to it again. I tell them I've retired from that.",
                        "The shrine witness read out today's name at noon, and a family argued with her about the spelling for ten minutes. Then they went and fetched an old letter, and she fixed it, and one of the uncles cried on me.",
                        "Sable walked out of the tower at breakfast with one bag. She paid her ferry fare in coins, and she got the change wrong.",
                        "Come to the booth when you have time. There are more files to return, and I'd like your company. I'll put the tea on.",
                    ],
                },
            ],
        },
        // ── Seal the lethal tenth (merciful) ──────────────────────────────
        {
            lane: "merciful",
            requireAnyTrait: ["ms100-proof-presented-carried", "ms100-proof-presented-deferred"],
            title: "The Audited Keeper",
            pages: [
                {
                    title: "Nine Parts Home",
                    scene: "The tower, nine-tenths of the tank flowing home, one sealed vault remaining",
                    speaker: "Narrator",
                    dialogue: [
                        "By dawn, nine parts in ten have gone home. The give-back house's method now runs across the whole village: witnesses at every doorstep delivery, tea in the public squares, and the shrine witness's readings to pace the hardest returns.",
                        "Records whose release poses an immediate danger remain temporarily sealed. The market can audit every hold at the public hearing each noon.",
                        "At the first audit, you produce the consent records for each hold. The market schedules another hearing so owners can challenge the decisions.",
                        "Every truth still held must be renewed by its owner. When an owner says no, the glass clears before any keeper can object, and the First Reflection speaks. CONSENT REQUIRED. CLAIM REVOCABLE. AUDIT WITNESSED.",
                        "Far below the foundations, the deeper pipe pulls once under the new covenant, finds nothing it is still allowed to take, and shuts.",
                    ],
                },
                {
                    title: "The Noon Question",
                    scene: "The open square, the audit table, the whole market entitled to ask",
                    speaker: "Nyx",
                    dialogue: [
                        "So now the keeper sits out in the square, where everybody can shout at them. Every noon, anyone can ask what the Mirror's holding and why, and you have to answer.",
                        "If they don't like the answer they can vote the seal open, and the page goes home to whoever it's about. You agreed to that. I kept a copy.",
                        "Sable comes to the noon audits. She sits at the back and never says a word, and I always look to see if she's there.",
                        "I audited you myself last week. You know what I found? Receipts. Actual receipts, for every sealed page, each one signed by the person it protects. I didn't know what to do with myself. I went through them again looking for the trick.",
                        "I'll keep checking, mind. If somebody wants theirs back, you give it back. See you at noon.",
                    ],
                },
            ],
        },
        {
            lane: "merciful",
            title: "The Sealed Tenth",
            pages: [
                {
                    title: "Nine Parts Home",
                    scene: "The tower, the returns run raw, the sealed vault humming behind new locks",
                    speaker: "Narrator",
                    dialogue: [
                        "Most records go home without anyone preparing the owners for what they contain. Arguments break out across the market, and several end in fires.",
                        "The last tenth stays sealed under your covenant, held by consent and open to audit. At the first noon audit, two owners demand release and one asks for another week. The glass obeys all three.",
                        "The audits pass, season after season, and the line grows shorter. 'Trust the keeper,' people say. By the fourth season Iro is often the only one in line, and he can check one drawer a day. Nobody is asking the other owners whether they've changed their mind.",
                        "Below the foundations, the deeper pipe pulls once under the new law, finds nothing lawful left to draw, and shuts.",
                    ],
                },
                {
                    title: "The Keeper's Ledger",
                    scene: "The audit table at noon, Iro first in line, on principle",
                    speaker: "Shade Master Iro",
                    dialogue: [
                        "I moved the audit table against the glass. Your chair is on the other side, where you can see what you are asking us to leave sealed.",
                        "I bring one drawer's inventory at noon: owner, consent, reason held. If those three lines disagree, the drawer opens before either of us finds a graceful excuse.",
                        "Sable has asked for a seat at the audits. I gave her the one with the short leg.",
                        "Tea remains at cost. Oversight is exhausting, and I refuse to perform it thirsty.",
                    ],
                },
            ],
        },
        // ── Take the Mirror (loyal) ───────────────────────────────────────
        {
            lane: "loyal",
            requireTrait: "ms100-proof-presented-deferred",
            title: "The Unpriced Keeper, Named",
            pages: [
                {
                    title: "The New Glass",
                    scene: "The Mirror chamber, the tank recognizing a keeper it cannot appraise",
                    speaker: "Narrator",
                    dialogue: [
                        "The glass reads your hand, finds no price on it, and takes you as its keeper anyway.",
                        "Hollow Gate's money sits beside the tank. The sale can't go through, because the Mirror has a keeper the Gate can't put a price on. Below the canal, its collection ledger gives Moonshadow a little longer to pay.",
                        "Deep in the black glass, one ripple never quite settles. It is the copy of a single act of trust, made when a woman said her own name for free. It is the one entry the tank holds but does not own.",
                        "When your hand first rests on the glass, the oldest voice in it speaks once, without heat. OWNER VERIFIED. HOLDER PRESENT. RELEASE INCOMPLETE. The First Reflection still holds the name Nerissa Vale. It records that the keeper's chair is occupied. It offers no opinion.",
                    ],
                },
                {
                    title: "Nerissa at the Door",
                    scene: "The chamber door, Nyx not coming in",
                    speaker: "Nyx",
                    dialogue: [
                        "Nerissa Vale sounded strange the first time I said it in that chamber. Then it sounded like mine. I wrote myself a receipt for it. It hangs over my stall, for when I forget.",
                        "You took the key before the echo stopped. I waited at the door for you to open the tank anyway.",
                        "You didn't. So don't call it protection to me. My name's still in there, and you've got the key.",
                        "Sable came out past me with no escort. She asked me if you'd eaten. I didn't know what to tell her.",
                        "Nerissa Vale trades on the east canal now, daylight hours, true names only. Come by if you're ever just a person again.",
                    ],
                },
            ],
        },
        {
            lane: "loyal",
            requireTrait: "ms100-proof-presented-carried",
            title: "The Unpriced Keeper",
            pages: [
                {
                    title: "The New Glass",
                    scene: "The Mirror chamber, the tank recognizing a keeper it cannot appraise",
                    speaker: "Narrator",
                    dialogue: [
                        "The glass reads your hand, finds no price on it, and takes you as its keeper anyway.",
                        "Hollow Gate's money sits beside the tank, like a bill addressed to nobody. The Gate can't buy the Mirror from a keeper it can't put a price on. Below the canal, its collection ledger gives Moonshadow a little longer to pay.",
                        "The market reforms by noon. The booths' drains still run to the tank, but the tank has a keeper now, and that keeper watched a returns queue teach a village to hand things back. From now on, you decide whether the Mirror copies each new act of trust.",
                    ],
                },
                {
                    title: "The Keeper's Door",
                    scene: "The chamber door, Nyx not coming in",
                    speaker: "Nyx",
                    dialogue: [
                        "You carried my file in there for me so Sable would have to answer for it. That was the whole idea. So where's the copy the Mirror kept?",
                        "It's behind your door. You'll tell me somebody worse would have taken the tank, and maybe they would. I'm still standing out here waiting for it.",
                        "Sable's gone, by the way. She walked out and left everything in there to you.",
                        "It doesn't hurt less because it's your name on the key. I haven't made up my mind about you yet.",
                    ],
                },
            ],
        },
        {
            lane: "loyal",
            title: "Succession",
            pages: [
                {
                    title: "The New Glass",
                    scene: "The Mirror chamber, the tank warm to your hand, the market already adjusting",
                    speaker: "Narrator",
                    dialogue: [
                        "The glass recognizes you before the village does. The market reforms by noon, and the drains under the booths go back to quietly drawing in people's trust. Now they report to you.",
                        "The Veiled Hands renew their contracts within the week. A clerk carries Hollow Gate's quarterly bill up to the chamber and asks where the new keeper wants it filed.",
                        "Somewhere below, the Mirror registry reads a newcomer half a second late and begins building a file on them.",
                        "Deep in the glass, an older instruction tries once to speak. The new intake drowns it out.",
                    ],
                },
                {
                    title: "The Keeper's Open Account",
                    scene: "Nyx's stall, a new account open beneath the keeper's name",
                    speaker: "Nyx",
                    dialogue: [
                        "I closed your old account and opened this one under KEEPER. Two columns: records held, records returned. No credit for intentions.",
                        "I won't wait for a season to send the bill. When the numbers move, a runner comes to the tower. You can ignore her. The market will still know which column changed.",
                        "Sable came by my stall this morning on her own. She bought a paper of dried plums. I've never seen her carry money before.",
                        "I've got a nail over the stall and nothing to hang on it. Give one file back. Just one. Send me the receipt and I'll put it up where people can see it.",
                    ],
                },
            ],
        },
    ],
    "Ashen Leaf Village": [
        // ── Break the shears (honorable) ──────────────────────────────────
        {
            lane: "honorable",
            requireAnyTrait: ["al100-proof-presented-carried", "al100-proof-presented-deferred"],
            title: "The Honest Winter, Watered",
            pages: [
                {
                    title: "What Came Back",
                    scene: "Dawn over ash-house row, frost on returned paper",
                    speaker: "Narrator",
                    dialogue: [
                        "By dawn the whole village knows what broke in the night. Forty strides of cedar stand dark, and the lines on the wall are only names now.",
                        "The detention rows are open. The last of the fourteen walked home before it was light, and Sena ran.",
                        "People stand in the road telling each other about plans they had forgotten making. Jorun unrolls bridge drawings he abandoned twenty years ago. Imera's aunt is singing at her gate in three languages. She didn't wait to be asked, and this time she gets to the end of the song.",
                        "Without the Rootfire's extra heat, the old mortar begins to crack in the frost. Crews brace the walls and start urgent repairs.",
                        "Far below the old kiln, the lower pipe has gone cold. Ashen Leaf has had a line in Hollow Gate's collection ledger for centuries. This morning the entry is zero.",
                    ],
                },
                {
                    title: "The Channel Never Stopped",
                    scene: "The east terrace channel, water climbing through frost",
                    speaker: "Toma Reed",
                    dialogue: [
                        "It never stopped turning. All night, through everything, it just kept going. It feeds ninety, remember, so don't let anyone tell you it'll carry the whole village.",
                        "We'll need lumber, and more hands, and a route for the next channel that won't flood the low fields. Jorun's drawing his bridge again. Sena is nine and furious with ideas. And we still need fuel for the houses, because the water-screw won't warm them.",
                        "Hoshina's in the end house on the row. Nobody asked her to stay and nobody's told her to go. My mother took her some bread. I couldn't.",
                        "Mori's turned up with a spade. He wants to help us plant the new ground. I told him to wait for you.",
                    ],
                },
            ],
        },
        {
            lane: "honorable",
            title: "The Honest Winter",
            pages: [
                {
                    title: "What Came Back",
                    scene: "Dawn over ash-house row, doors open to the cold",
                    speaker: "Narrator",
                    dialogue: [
                        "By dawn the Register wall is dark and shows only names. Whatever plans the fire was holding went back in the night to the people they were cut from.",
                        "The detention rows are open. The last of the fourteen came home before it was light, still in the gray blankets.",
                        "There is crying in ash-house row, the good kind and the other kind. The walls groan when the wind leans on them. The granary is being counted twice.",
                        "On one doorstep a woman is laughing about a plan she made at nineteen. On the next, a man is asking what they are supposed to burn.",
                        "Far below the kiln, a pipe has gone cold, and Hollow Gate's collection ledger records the missing warmth. Nobody in ash-house row knows. They are busy counting grain and splitting kindling.",
                    ],
                },
                {
                    title: "A Thin Spring, Freely Chosen",
                    scene: "The Reed kitchen, Aren's letter unfolded on the table",
                    speaker: "Toma Reed",
                    dialogue: [
                        "It's going to be a hungry spring. I'm glad the cuts have stopped, and I'm scared of what happens when the grain runs low. I've been both since about midnight.",
                        "Everyone else on the row got their plans back. Aren isn't here to get his, so we've got his letter. My mother reads it as if it's only just arrived.",
                        "Hoshina came out of that chamber by herself and sat down on the kiln steps. Nobody knew what to say to her. My mother brought her a blanket.",
                        "Come to the row tonight. We're setting up shared hearths and working out who's short of wood, and we could use your help.",
                    ],
                },
            ],
        },
        // ── Bind the Rootfire (merciful) ──────────────────────────────────
        {
            lane: "merciful",
            requireAnyTrait: ["al100-proof-presented-carried", "al100-proof-presented-deferred"],
            title: "Two Fires",
            pages: [
                {
                    title: "The Willing Flame",
                    scene: "The Rootfire chamber, one small clean flame, the alcove dusted",
                    speaker: "Narrator",
                    dialogue: [
                        "The Rootfire is small now, and clean. It burns exactly as bright as the futures people bring it, and people have been bringing carved tokens all morning, signed and given gladly, one by one.",
                        "The founders' alcove has been dusted. The iron racks stand empty, and Mori has already measured them for ordinary shelves.",
                        "The last of the fourteen went home from the detention rows at first bell. The new rule left nobody with a reason to hold them.",
                        "Upstairs, the village is learning the new rule: the fire only gets what someone gives it freely.",
                        "Below the floor, the lower seam finds nothing legal left to take and goes cold. Hollow Gate's collection ledger records the missing surplus beside the first willing tally.",
                    ],
                },
                {
                    title: "Bought Honestly Twice",
                    scene: "The kiln yard, steam and cold sunlight",
                    speaker: "Elder Mori",
                    dialogue: [
                        "The willing flame may carry a kiln on the worst nights. Aren's channel feeds ninety mouths and warms none of them. I am counting firewood separately now, and every crew wants the same hands before snow.",
                        "Hoshina is in the end house, with a stove that smokes. She asked me for a broom, and I brought her one.",
                        "The alcove is filling again. Slowly, the way it should. The founders would recognize this room at last.",
                        "I have a shelf of willing tokens to catalogue and three kiln crews arguing over one cart. And there is a sapling outside. I asked you to help me plant something when this was over. Bring the spade, child.",
                    ],
                },
            ],
        },
        {
            lane: "merciful",
            title: "The Thin Flame",
            pages: [
                {
                    title: "The Willing Flame",
                    scene: "The Rootfire chamber, one small clean flame",
                    speaker: "Narrator",
                    dialogue: [
                        "The Rootfire is small now, and clean. The kiln yard is already cold enough for breath to show.",
                        "The last of the fourteen went home from the detention rows at first bell. The new rule left nobody with a reason to hold them.",
                        "The willing alcove holds eleven new tokens by nightfall. Eleven freely given futures, from a village of hundreds. It isn't much to burn, and nothing else is coming.",
                        "At dusk, the kiln clerk carries the count from cold room to cold room. People ask whether that is all of it. Nobody offers to make it twelve.",
                        "Hoshina climbs the kiln stair on her own feet and goes home. Nobody stops her, and nobody walks with her.",
                        "Far below the kiln, the lower draw has run dry and gone cold, and Hollow Gate's collection ledger records the loss.",
                    ],
                },
                {
                    title: "The Right to Be Asked",
                    scene: "The kiln stair, Toma turning a blank cedar token over",
                    speaker: "Toma Reed",
                    dialogue: [
                        "We got eleven tokens, and my mother's is one of them. I stood in that alcove for an hour with a blank piece of cedar, and I couldn't do it. I keep telling myself somebody has to stay whole to do the work.",
                        "But they had to ask me, and I got to say no. Nobody ever asked Aren.",
                        "It only counts if saying no doesn't leave the neighbors freezing, though. So we need food, and we need fuel. Help me work on that.",
                    ],
                },
            ],
        },
        // ── Take the shears (ambitious) — accusation depends on who carried
        //    the proof (owner FIX 12). Carried/deferred variants BEFORE base.
        {
            lane: "ambitious",
            requireTrait: "al100-proof-presented-carried",
            title: "The Warm Chair, Watered",
            pages: [
                {
                    title: "The New Keeper",
                    scene: "The Rootfire chamber, the shears at your belt",
                    speaker: "Narrator",
                    dialogue: [
                        "The shears balance perfectly in your hand. Upstairs, forty strides of cedar are already learning your grip.",
                        "Hoshina's chair is still warm. She has been sent home, to a house she has not slept in for years. Her room of stolen futures is yours now, every shelf of it, and the little walking loom goes still when you enter.",
                        "The last of the fourteen go home at noon, because you signed for it. The clerk keeps their transfer papers in the top drawer, where you can reach them.",
                        "The wall has already put out a fresh black flower, and it is not for you.",
                    ],
                },
                {
                    title: "The Chair",
                    scene: "The kiln stair door, Toma not coming in",
                    speaker: "Toma Reed",
                    dialogue: [
                        "I'll send someone for Aren's model. You carried it in and made her answer for his work. It needs to come home now.",
                        "We watched his machine water fields for ninety mouths without burning one future. Why are the shears still in your hand?",
                        "You knew what the shears did to Aren, and you kept them. I can't stay and watch you use them.",
                        "Don't ask me to help when the racks fill again. The orders will have your name on them.",
                    ],
                },
            ],
        },
        {
            lane: "ambitious",
            requireTrait: "al100-proof-presented-deferred",
            title: "The Warm Chair",
            pages: [
                {
                    title: "The New Keeper",
                    scene: "The Rootfire chamber, the shears at your belt",
                    speaker: "Narrator",
                    dialogue: [
                        "The shears balance perfectly in your hand. Upstairs, forty strides of cedar are already learning your grip.",
                        "Hoshina's chair is still warm. She has been sent home, to a house she has not slept in for years. Her room of stolen futures is yours now, every shelf of it, and the little walking loom goes still when you enter.",
                        "The last of the fourteen go home at noon, because you signed for it. The clerk keeps their transfer papers in the top drawer, where you can reach them.",
                        "The wall has already put out a fresh black flower, and it is not for you.",
                    ],
                },
                {
                    title: "What Sera Asks",
                    scene: "The kiln stair door, Toma not coming in",
                    speaker: "Toma Reed",
                    dialogue: [
                        "My mother put Aren's letter in front of Hoshina, and Hoshina had to admit she remembered him. You got us down that stair so she could.",
                        "Now she keeps asking me which one of you to believe, the one who made room for her or the one sitting in Hoshina's chair.",
                        "I don't have an answer for her. She's hardly said anything else since.",
                        "The model stays with our family. Don't send for it, and don't send for us when the racks fill up again. We both know whose stamp will be on them.",
                    ],
                },
            ],
        },
        {
            lane: "ambitious",
            title: "Succession",
            pages: [
                {
                    title: "The New Keeper",
                    scene: "The Rootfire chamber, the shears at your belt",
                    speaker: "Narrator",
                    dialogue: [
                        "The fire takes to you easily. It has done this before, for Hoshina and for every keeper ahead of her.",
                        "In the morning the survey asks, very carefully, how you would like the schedules kept. The clerks have already changed the name on the approvals. Nobody in the village says a word about it. Hoshina is sent home before breakfast.",
                        "The last of the fourteen go home at noon, because you signed for it. The clerk keeps their transfer papers in the top drawer, where you can reach them.",
                        "Somewhere above, the wall puts out a fresh black flower on a stranger's line and marks another future for the shears.",
                    ],
                },
                {
                    title: "The Next Black Flower",
                    scene: "The Register hall, Mori beside a new line in the bloom chart",
                    speaker: "Elder Mori",
                    dialogue: [
                        "A black flower opened this morning. I wrote down the family's name, what the child builds, and the hour the survey noticed. I did not write 'blessing.'",
                        "When the gray coats come, I will bring the family to your chamber before you touch the shears. You will hear what they mean to become while the answer can still inconvenience you.",
                        "The family is waiting outside my study now. I told them I would bring them your answer myself.",
                    ],
                },
            ],
        },
    ],
};
