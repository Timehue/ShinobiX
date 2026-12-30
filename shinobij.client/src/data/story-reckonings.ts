export type StoryReckoningTaskKind = "hunt" | "collect";
export type StoryReckoningMetric = "totalAiKills" | "totalTilesExplored";

export type StoryReckoningChoice = {
    id?: string;
    text: string;
    conclusion?: string;
    trait?: string;
    requireTrait?: string;
    forbidTrait?: string;
    accept?: boolean;
};

export type StoryReckoningPage = {
    title: string;
    scene: string;
    speaker: string;
    dialogue: string[];
    choices?: StoryReckoningChoice[];
    /** A story trait, or STORY_TOOK_THE_SEAT's value written out: the build packs this
     *  catalog, so it has to stay plain literals. */
    requireTrait?: string;
    forbidTrait?: string;
};

export type StoryReckoningBoss = {
    bossId: string;
    name: string;
    icon: string;
    portrait: string;
    loadoutId: "balanced" | "bruiser" | "defender" | "boss";
    statBonus: number;
    levelOffset: number;
};

export type StoryReckoning = {
    id: string;
    slug: string;
    village: string;
    /** A cross-village figure who stands at ANY village's outskirts once the player
     *  has finished their own arc (gated on storyProgress/level, not storyVillage).
     *  `village` is then only a placeholder for ordering. */
    crossVillage?: boolean;
    npcName: string;
    levelReq: number;
    ownProgress: number;
    completionTrait: string;
    title: string;
    task: {
        kind: StoryReckoningTaskKind;
        metric: StoryReckoningMetric;
        target: number;
        dropItemId: string;
        targetName: string;
        boss?: StoryReckoningBoss;
    };
    reward: { weight: number; fateShards?: number; title: string };
    intro: StoryReckoningPage[];
    payoff: StoryReckoningPage[];
};

export const storyReckonings: StoryReckoning[] = [
    {
        id: "story-reckoning-vanta-ninth",
        slug: "vanta-ninth",
        village: "Stormveil Village",
        npcName: "Elder Vanta",
        levelReq: 58,
        ownProgress: 5,
        completionTrait: "svr-vanta-ninth-closed",
        title: "The Collector's Seal",
        task: {
            kind: "hunt",
            metric: "totalAiKills",
            target: 1,
            dropItemId: "event-kesa-storm-seal",
            targetName: "Warden Sesk",
            boss: { bossId: "svr-warden-sesk", name: "Warden Sesk", icon: "elementLightning", portrait: "/portraits/warden-sesk.webp", loadoutId: "boss", statBonus: 4, levelOffset: 2 },
        },
        reward: { weight: 6, fateShards: 1, title: "Storm-Witness" },
        intro: [
            {
                title: "The Old Man at the Boundary",
                scene: "The Stormveil outskirts, where the arena road gives way to open sky",
                speaker: "Elder Vanta",
                dialogue: [
                    "I brought the old collection ledger. There's a name in it I want you to see.",
                    "There's a man still knocking on doors in Kesa Volt's name. He tells the people who knew her that she died owing, and they pay him.",
                    "His name's Sesk. He carries the seal that kept Kesa's account open, so whatever she was fighting for went on feeding the Engine after she was dead. I know the stamp. I signed enough pages that had it on them.",
                ],
            },
            {
                title: "Take the Seal",
                scene: "The boundary road, rain gathering over the arena cables",
                speaker: "Elder Vanta",
                dialogue: [
                    "I cannot send village guard after him. Half the paper that protects him has my handwriting on it.",
                    "So I'm asking you. Find Sesk, take back Kesa's storm-seal, and bring it here where I have to look at it.",
                    "Once that seal's off him he can't collect a thing. After that it goes somewhere the whole village can look at it, which I don't expect to enjoy.",
                ],
                choices: [
                    { text: "Take the writ and go after Warden Sesk.", accept: true },
                    { text: "Not yet.", trait: "svr-vanta-weighed-it", conclusion: "Vanta folds the writ. 'Sesk is still collecting. Come back when you can help me stop him.'" },
                ],
            },
        ],
        payoff: [
            {
                title: "The Seal Comes Home",
                scene: "The boundary stone, the storm-seal cold in your hand",
                speaker: "Elder Vanta",
                dialogue: [
                    "Set the seal face-up. There. My thumb still knows where to press, which is not a memory I deserve to lose.",
                    "This is the stamp Sesk showed at every door. I know the form it belongs to, because I wrote it. I will name that form beside the seal.",
                    "The seal goes into the public evidence box with my book. Two clerks who do not answer to me will hold the keys. If either key comes back to my desk, move the box.",
                ],
                choices: [
                    { text: "Post the ledger where the village can read it.", trait: "svr-vanta-open-ledger", conclusion: "He opens the book on the boundary stone and writes until the rain starts hitting ink." },
                    { text: "Make sure nobody uses that seal again.", trait: "svr-vanta-clean-close", conclusion: "Vanta locks the seal in the box and makes you try the lid. He gives one key to each clerk and watches them walk off in different directions." },
                ],
            },
        ],
    },
    {
        id: "story-reckoning-mira-marker",
        slug: "mira-marker",
        village: "Stormveil Village",
        npcName: "Mira Volt",
        levelReq: 25,
        ownProgress: 3,
        completionTrait: "svr-mira-marker-set",
        title: "Kesa's Marker",
        task: {
            kind: "collect",
            metric: "totalTilesExplored",
            target: 12,
            dropItemId: "event-kesa-marker",
            targetName: "the scattered marker pieces",
        },
        reward: { weight: 4, title: "Ridge-Walker" },
        intro: [
            {
                title: "The Watcher on the Ridge Road",
                scene: "The Stormveil outskirts, where the ridge path starts climbing",
                speaker: "Mira Volt",
                requireTrait: "story:took-the-seat",
                dialogue: [
                    "Don't read anything into this. My boat goes out again as soon as I'm finished here.",
                    "There was a marker on the ridge with my mother's name on it. Someone broke it up and sold the pieces as weights for pressing flowers. You kept the board that put her in the ring, so you can help me look for them.",
                    "Flower pickers carried the pieces beyond this gate. Meet me at the ridge gate before the rain, and we'll choose which path to take.",
                ],
                choices: [
                    { text: "\"I'll help you look. See you at the ridge gate.\"", accept: true },
                    { text: "Later.", trait: "svr-mira-weighed-it", conclusion: "Mira looks up at the clouds. 'Then I'll start without you,' she says." },
                ],
            },
            {
                title: "The Watcher on the Ridge Road",
                scene: "The Stormveil outskirts, where the ridge path starts climbing",
                speaker: "Mira Volt",
                forbidTrait: "story:took-the-seat",
                dialogue: [
                    "I need your help finding something that belonged to my mother.",
                    "There was a marker on the ridge with her name on it. Someone broke it up and sold the pieces as weights for pressing flowers. I found out at breakfast and I'm still angry.",
                    "Flower pickers carried the pieces beyond this gate. Meet me at the ridge gate before the rain, and we'll choose which path to take.",
                ],
                choices: [
                    { text: "\"I'll help you look. See you at the ridge gate.\"", accept: true },
                    { text: "Later.", trait: "svr-mira-weighed-it", conclusion: "Mira looks up at the clouds. 'Don't leave it too long. And eat something before you come back, it's a climb.'" },
                ],
            },
        ],
        payoff: [
            {
                title: "The Coil That Crossed",
                scene: "The ridge gate, the recovered packet resting beside Mira's emptied cable bag",
                speaker: "Mira Volt",
                requireTrait: "sf-sv-high-line",
                forbidTrait: "story:took-the-seat",
                dialogue: [
                    "The high line got us there before the rain. The west mast is still waiting for the coil I used. Both go in the report.",
                    "You crossed while I held the brake. I have checked that knot six times since, and it has not improved by being worried at.",
                    "Set the packet down. Help me fit the marker pieces back together.",
                ],
            },
            {
                title: "The Question Asked in Public",
                scene: "The ridge gate, picker-road mud drying on the recovered packet",
                speaker: "Mira Volt",
                requireTrait: "sf-sv-picker-road",
                forbidTrait: "story:took-the-seat",
                dialogue: [
                    "We lost the light fixing that rail, but it will hold now. And the pickers told us where the packet was because somebody finally asked them instead of naming a price.",
                    "I said Kesa Volt out loud to a shelter full of strangers. You stood next to me and didn't try to fill the quiet. Thank you.",
                    "Set the packet down. I can do the rest with people watching.",
                ],
            },
            {
                title: "The Marker, Set Again",
                scene: "The ridge gate, the marker pieces fitted back together",
                speaker: "Mira Volt",
                requireTrait: "story:took-the-seat",
                dialogue: [
                    "The broad piece goes at the bottom. Slowly. She hated a crooked line.",
                    "Kesa Volt, cable rigger, my mother. That's what it's going to say. You'll walk past it every time you leave the village.",
                    "You helped me find her, and if anybody asks me, I'll tell them so. It doesn't make up for the rest.",
                ],
                choices: [
                    { text: "We'll keep her marker here. People should know who she was.", trait: "svr-mira-line-carried", conclusion: "Mira sets the last piece and checks the base twice. 'Then look after it,' she says. 'I won't be here to.'" },
                    { text: "Set the marker where everyone leaving sees it.", trait: "svr-mira-public-marker", conclusion: "Mira plants it at the gate, where every road out has to pass the name first. She takes the road out herself before dark." },
                ],
            },
            {
                title: "The Marker, Set Again",
                scene: "The ridge gate, the marker pieces fitted back together",
                speaker: "Mira Volt",
                forbidTrait: "story:took-the-seat",
                dialogue: [
                    "The broad piece goes at the bottom. Slowly. She hated a crooked line and would make us start over for less than this.",
                    "Kesa Volt, cable rigger, my mother. That's what I want people to read here.",
                    "This pressed flower was wrapped in with the pieces. Of course it was, she always pressed one too many. Tuck it in behind the marker, where the rain can get at it.",
                ],
                choices: [
                    { text: "We'll keep her marker here. People should know who she was.", trait: "svr-mira-line-carried", conclusion: "Mira scratches your name small on the back of the base, where only the two of you will know to look. 'Witness,' she says." },
                    { text: "Set the marker where everyone leaving sees it.", trait: "svr-mira-public-marker", conclusion: "Mira plants it at the gate, where every road out has to pass the name first." },
                ],
            },
        ],
    },

    // ── Ashen Leaf: Toma Reed, "Cinders of the Register" (COLLECT) ────────────
    {
        id: "story-reckoning-toma-cinders",
        slug: "toma-cinders",
        village: "Ashen Leaf Village",
        npcName: "Toma Reed",
        levelReq: 30,
        ownProgress: 3,
        completionTrait: "alr-toma-cinders-read",
        title: "Cinders of the Register",
        task: { kind: "collect", metric: "totalTilesExplored", target: 12, dropItemId: "event-reed-tally", targetName: "the scattered cedar plates" },
        reward: { weight: 4, title: "Name-Keeper" },
        intro: [
            {
                title: "Toma at the Ash Line",
                scene: "The Ashen Leaf outskirts, ash drifting past the last boundary post",
                speaker: "Toma Reed",
                requireTrait: "story:took-the-seat",
                dialogue: [
                    "I did try to think of somebody else to ask.",
                    "Last month, the Register lost a whole column of names. The clerks blamed the weather, but somebody scraped that column clean on purpose. Reed was one of the names. Those clerks answer to you now, so either you knew about it or you didn't.",
                    "The cedar plates with the names on them were broken up and dumped outside the village. I want to gather them before the names wear away. Will you help me or not?",
                ],
            },
            {
                title: "Toma at the Ash Line",
                scene: "The Ashen Leaf outskirts, ash drifting past the last boundary post",
                speaker: "Toma Reed",
                forbidTrait: "story:took-the-seat",
                dialogue: [
                    "I've found a few pieces of cedar so far. Some names I can still read. Others are scorched, so I'm guessing. I'm taking my time with both.",
                    "Last month, the Register lost a whole column of names. The clerks blamed weather damage, but somebody scraped that column clean on purpose. My family was in it. Reed.",
                    "The cedar plates with the names on them were broken up and dumped outside the village. I want to gather them before the names wear away. I'd rather not do it alone.",
                ],
            },
            {
                title: "A Name Is Not a Number",
                scene: "The ash road climbing off the outskirts",
                speaker: "Toma Reed",
                dialogue: [
                    "The clerks call these plates by number, as if they were crates. Would you use the names, when you find them? I know nobody's listening out there. I'd just like it.",
                    "The ash carts carried the plates beyond this post. Meet me at the ash line after the morning loads clear, and we'll decide whether to mend the footbridge or follow the fresh ruts.",
                    "Bring them back and I will read every name aloud, once, where the register clerks can hear me do it.",
                ],
                choices: [
                    { text: "Take the oilcloth. Meet Toma at the ash line.", accept: true },
                    { text: "Later.", trait: "alr-toma-weighed-it", conclusion: "Toma folds the oilcloth. 'I'll be at the ash line.'" },
                ],
            },
        ],
        payoff: [
            {
                title: "The Crossing First",
                scene: "The outskirts register post, channel water drying on the recovered cedar",
                speaker: "Toma Reed",
                requireTrait: "sf-al-repaired-first",
                forbidTrait: "story:took-the-seat",
                dialogue: [
                    "While we fixed the footbridge, the rain washed away the cart trail. I thought we'd never find my family's plates.",
                    "But the plates were caught in the channel reeds, all together. I can still read the names.",
                    "My hands have stopped shaking, more or less, so we can start whenever you're ready.",
                ],
            },
            {
                title: "The Crossing After",
                scene: "The outskirts register post, four bridge clamps still hanging from Toma's belt",
                speaker: "Toma Reed",
                requireTrait: "sf-al-followed-cart",
                forbidTrait: "story:took-the-seat",
                dialogue: [
                    "We caught the cedar before the rain and carried it back to the bridge we chose to leave broken. I was angry until the last clamp took. I may still be angry after breakfast.",
                    "Thank you for going back, and not just for promising we would. You put the plates above the flood line and then did the other job in the dark.",
                    "Right. Are you ready? If I stand here much longer I'll find a reason to sweep the step first.",
                ],
            },
            {
                title: "Read Aloud, Once",
                scene: "The outskirts register post, the cedar plates gathered in your hands",
                speaker: "Toma Reed",
                requireTrait: "story:took-the-seat",
                dialogue: [
                    "Put Reed first. My grandmother chamfered that plate wrong, saw the wobble, and set it anyway.",
                    "I'm going to read them all out, and I'd like you to stand there and hear every one. Hand me the next when I finish.",
                    "Tomorrow they go up on this post. Your clerks can read them, or they can strike them again with the families standing here. I suppose that's up to you.",
                ],
                choices: [
                    { text: "\"Read them every year. I'll come and listen.\"", trait: "alr-toma-annual-reading", conclusion: "He writes the date on the register post in charcoal. 'Every year, then,' he says. 'I'll notice if you don't come.'" },
                    { text: "\"Nobody strikes these names while I hold the Register.\"", trait: "alr-toma-seat-promise", conclusion: "'Hoshina used to say things like that,' he says. He reads the next name, and keeps his eyes on you while he does it." },
                ],
            },
            {
                title: "Read Aloud, Once",
                scene: "The outskirts register post, the cedar plates gathered in your hands",
                speaker: "Toma Reed",
                forbidTrait: "story:took-the-seat",
                dialogue: [
                    "Put Reed first. My grandmother chamfered that plate wrong, saw the wobble, and set it anyway. She was a better joiner than the clerk who complained.",
                    "Hand me the next one when I finish. If my voice goes, you read until it comes back.",
                    "Tomorrow the register clerks will find every plate fixed to this post. They can read the names, or strike them again while the families are standing here. No more columns scraped clean in private.",
                ],
                choices: [
                    { text: "\"I said I'd help with Aren's water-screw. I still mean it.\"", requireTrait: "toma-hope", trait: "alr-toma-still-hopes", conclusion: "He almost smiles. 'I know you do. There's always some part of it that wants mending,' he says, and reads the next name louder than the last." },
                    { text: "\"You had doubts about me once. Fair. I had them about myself.\"", requireTrait: "toma-doubt", trait: "alr-toma-doubt-mended", conclusion: "He does not say the doubt is gone. He says it is smaller than it was this morning, and hands you the plates to hold while he reads." },
                    { text: "\"Read them every year. Make it a thing people show up for.\"", trait: "alr-toma-annual-reading", conclusion: "He writes the date on the register post in charcoal, where the clerks scrub, so they will have to scrub it every year and remember why." },
                ],
            },
        ],
    },

    // ── Ashen Leaf: Elder Mori, "The Working Copy" (HUNT) ─────────────────────
    {
        id: "story-reckoning-mori-working-copy",
        slug: "mori-working-copy",
        village: "Ashen Leaf Village",
        npcName: "Elder Mori",
        levelReq: 58,
        ownProgress: 5,
        completionTrait: "alr-mori-copy-set",
        title: "The Working Copy",
        task: {
            kind: "hunt",
            metric: "totalAiKills",
            target: 1,
            dropItemId: "event-struck-nameplate",
            targetName: "Redactor Sella",
            boss: { bossId: "alr-redactor-sella", name: "Redactor Sella", icon: "biomeForest", portrait: "/portraits/redactor-sella.webp", loadoutId: "boss", statBonus: 4, levelOffset: 2 },
        },
        reward: { weight: 6, fateShards: 1, title: "Ash-Witness" },
        intro: [
            {
                title: "The Archivist at the Gate",
                scene: "The Ashen Leaf outskirts, a battered ledger under Mori's arm",
                speaker: "Elder Mori",
                dialogue: [
                    "I brought the ledger I least wanted you to see. That is probably the one we need.",
                    "I keep a working copy. Every name the official register erased, I copied into a second book first. Forty years of that, and I still caught myself calling the second book honest.",
                    "I closed mine every night and let the official book do its work in daylight.",
                ],
            },
            {
                title: "Struck and Sold",
                scene: "The boundary post, ash on the wind",
                speaker: "Elder Mori",
                dialogue: [
                    "A redactor named Sella is working this road now. She took a cartload of struck plates off the Register, and she sells the cedar to the fire crews for a cut. She is very good at it.",
                    "One of those plates bears Aren Reed's name. They cut his future away, and now she wants to burn the plate with his name on it.",
                    "I co-signed the orders that made her work lawful, and she waves them at anybody I send. The Register has never managed to file you properly, so those orders have no hold on you. You have a better chance of reaching her than I do.",
                ],
            },
            {
                title: "Bring It to the Working Copy",
                scene: "The boundary post at dusk",
                speaker: "Elder Mori",
                dialogue: [
                    "Find Sella. Take back Aren's cedar plate before it goes to the fire. Bring it here, to me, and I will set it in the working copy where it should have stayed.",
                    "Then I will do the thing I have avoided for forty years. I will cut my own name into the book beside the ones I let get struck.",
                    "Go. Before I find a reason it can wait until spring.",
                ],
                choices: [
                    { text: "Take the assignment. Recover Aren's plate from Redactor Sella.", accept: true },
                    { text: "Not yet. I want to know the whole ledger first.", trait: "alr-mori-weighed-it", conclusion: "He nods. 'The ledger is not going anywhere,' he says, 'and neither, unfortunately, am I.'" },
                ],
            },
        ],
        payoff: [
            {
                title: "Set It in the Book",
                scene: "The boundary post, the struck name-plate in your hand",
                speaker: "Elder Mori",
                dialogue: [
                    "Aren Reed. I can read the plate. I cannot make my hands steady while I do.",
                    "I am copying both faces of Aren's plate into the working copy now, including Sella's burn mark and the place you recovered it.",
                    "Then the original goes to Toma, if he wants it. His family decides where it rests. My signature stays beside the copy so nobody can call it an anonymous correction.",
                ],
                choices: [
                    { text: "\"I refused your lesson in predicting the Register's cuts. Help me stop this one.\"", requireTrait: "al58-refused-the-cut", trait: "alr-mori-clean-hands", conclusion: "Mori records that you refused the lesson. 'You wanted to stop the surveys,' he says. 'I should have helped you sooner.' He signs the recovery record." },
                    { text: "\"You taught me the pattern. Now help me put that knowledge to use.\"", requireTrait: "al58-took-the-knowledge", trait: "alr-mori-put-to-use", conclusion: "He opens the working copy to Aren's place. 'Then hold the lamp. My hands stop shaking once I start.' He lowers the pen to the page." },
                    { text: "\"Claim the name out loud. Make the working copy the real one.\"", trait: "alr-mori-copy-made-real", conclusion: "He carries the working copy to the register house himself, in daylight, and swears it in as the true book before anybody can prepare an objection." },
                ],
            },
        ],
    },

    // ── Frostfang: Elder Sova, "The True Roll" (COLLECT) ──────────────────────
    {
        id: "story-reckoning-sova-true-roll",
        slug: "sova-true-roll",
        village: "Frostfang Village",
        npcName: "Elder Sova",
        levelReq: 42,
        ownProgress: 4,
        completionTrait: "ffr-sova-roll-bound",
        title: "The True Roll",
        task: { kind: "collect", metric: "totalTilesExplored", target: 12, dropItemId: "event-true-roll-page", targetName: "the scattered roll pages" },
        reward: { weight: 5, title: "Roll-Reader" },
        intro: [
            {
                title: "The Records-Keeper in the Snow",
                scene: "The Frostfang outskirts, snow whipping past the gate stones",
                speaker: "Elder Sova",
                dialogue: [
                    "Do not worry about me. I have spent enough nights at this gate to manage the cold. Keep your hands free for the pages.",
                    "There was the Count, which was the official book, and there was the roll, which was who was actually alive. For forty winters I kept both and showed only one.",
                    "The true roll came apart in the last storm. Those pages hold the struck names, the people the village stopped counting. They are out there in the drifts.",
                ],
            },
            {
                title: "Who Is Owed, Who Is Missed",
                scene: "The ridge road above the outskirts",
                speaker: "Elder Sova",
                dialogue: [
                    "The Count listed the people the Vault would keep warm. My roll had the ones whose marks were struck out as well. I kept the difference hidden.",
                    "Meet me at the gate stones before the next snow. The wall watch wants our lamp oil for the search, but the lower road needs that same jar to keep its broth pot hot. We will choose there, in front of both crews.",
                    "Bring them back and I will bind the roll again, and this time I will read it beside the Count, out loud, so the difference has to be looked at.",
                ],
                choices: [
                    { text: "Take the page case. Meet Sova at the gate stones.", accept: true },
                    { text: "Later.", trait: "ffr-sova-weighed-it", conclusion: "Sova folds her arms inside her coat and looks toward the drifts. 'I'll keep the gate. Those pages are still out there.'" },
                ],
            },
        ],
        payoff: [
            {
                title: "Recovered at Half Wick",
                scene: "The gate stone, the true roll held between signatures from the wall and lower kitchen",
                speaker: "Elder Sova",
                requireTrait: "sf-ff-split-lanterns",
                dialogue: [
                    "Three lamps at half wick, one stove at half flame, and complaints from everyone involved. Write that down before the names. I had to listen to all of it, so it can go in the book.",
                    "The watch found pages the cooks would have missed. The cooks found pages the watch walked past. Both signed, after arguing over who held the lamp badly.",
                    "Give me the first sheet. We bind what they recovered together.",
                ],
            },
            {
                title: "Recovered After Waiting",
                scene: "The gate stone, the true roll beside a flour-marked drift map",
                speaker: "Elder Sova",
                requireTrait: "sf-ff-kept-stove",
                dialogue: [
                    "The stove stayed lit. We waited for daylight. I expected the storm to make a fool of that choice.",
                    "Instead the cooks drew the wind in flour and the families brought boots. The wall watch walked straight to pages they'd have missed on their own. Keep the flour map with the recovery account.",
                    "Give me the first sheet. We have enough hands to turn it carefully.",
                ],
            },
            {
                title: "Bound Again",
                scene: "The gate stone, the roll pages gathered and iced stiff in your hands",
                speaker: "Elder Sova",
                dialogue: [
                    "Give me the pages one at a time. I'll warm them against my coat before unfolding them. We mustn't tear any names.",
                    "This page is from the winter they dug the lower channel under the Vault, thirty years ago. At the time nobody would tell me what it was for, and I stopped asking. I have written that beside the date in my own hand.",
                    "All of it goes back into the binding, including my note. When people ask who hid the difference between these books, they will not have to guess.",
                ],
                choices: [
                    { text: "\"I told Essen what that plate did to him. I'll say what he told me, beside your records.\"", requireTrait: "ff42-held-the-doubt", trait: "ffr-sova-doubt-kept", conclusion: "Sova looks at you over the first page. 'Then do not make me carry the first name alone.' She waits for you to begin." },
                    { text: "\"Put my report about Essen beside these pages. Let people compare them.\"", requireTrait: "ff42-reported-the-doubt", trait: "ffr-sova-doubt-undone", conclusion: "She lays the report you filed beside the true roll and reads both aloud at the gate. When she reaches Essen's name she reads the line twice." },
                    { text: "\"Bind the roll beside the Count where the whole village walks past.\"", trait: "ffr-sova-roll-posted", conclusion: "She hangs both books open at the gate stone, roll beside Count, and stands beside them in the cold so people have to ask her why the numbers do not agree." },
                ],
            },
        ],
    },

    // ── Frostfang: Captain Yura, "The Exemption" (HUNT) ───────────────────────
    {
        id: "story-reckoning-yura-exemption",
        slug: "yura-exemption",
        village: "Frostfang Village",
        npcName: "Captain Yura",
        levelReq: 58,
        ownProgress: 5,
        completionTrait: "ffr-yura-token-returned",
        title: "The Exemption",
        task: {
            kind: "hunt",
            metric: "totalAiKills",
            target: 1,
            dropItemId: "event-struck-warmth-token",
            targetName: "Meter-Warden Kree",
            boss: { bossId: "ffr-meter-warden-kree", name: "Meter-Warden Kree", icon: "biomeSnow", portrait: "/portraits/meter-warden-kree.webp", loadoutId: "boss", statBonus: 4, levelOffset: 2 },
        },
        reward: { weight: 6, fateShards: 1, title: "Oath-Witness" },
        intro: [
            {
                title: "The Captain at the Ridge Gate",
                scene: "The Frostfang outskirts, Yura's breath white in the dark",
                speaker: "Captain Yura",
                requireTrait: "story:took-the-seat",
                dialogue: [
                    "I haven't come back. I came down for one job.",
                    "A Meter-Warden named Kree is selling places in the warming rooms, off the books. Whoever can pay gets heat. Whoever can't, he strikes off his list, and he takes their token at the door.",
                    "He's your warden now. I want to see what you do about it.",
                ],
            },
            {
                title: "The Captain at the Ridge Gate",
                scene: "The Frostfang outskirts, Yura's breath white in the dark",
                speaker: "Captain Yura",
                forbidTrait: "story:took-the-seat",
                dialogue: [
                    "My glove's off on purpose. I've made people stand out here bare-handed for being late, and I thought I should know what I was handing out.",
                    "I called the roll for twelve years and never once asked what happened to the people who came up short. I knew enough not to ask.",
                    "A Meter-Warden named Kree is selling places in the warming rooms, off the books. Whoever can pay gets heat. Whoever can't, he strikes off his list, and he takes their token at the door.",
                ],
            },
            {
                title: "Warmth Had No Meter",
                scene: "The ridge road, ice fences groaning",
                speaker: "Captain Yura",
                requireTrait: "story:took-the-seat",
                dialogue: [
                    "There's a man on his list who fell behind on his fees, so Kree took his warmth-token. No token, no heat. He's stranded out in the cold, and Kree has watchers posted to keep him off the road.",
                    "I signed off Kree's totals for twelve years, so I went to him first. He told me I'm not a captain anymore. He can't say that to you.",
                ],
            },
            {
                title: "Warmth Had No Meter",
                scene: "The ridge road, ice fences groaning",
                speaker: "Captain Yura",
                forbidTrait: "story:took-the-seat",
                dialogue: [
                    "There's a man on his list who fell behind on his fees, so Kree took his warmth-token. No token, no heat. He's stranded out in the cold, and Kree has watchers posted to keep him off the road.",
                    "I signed off Kree's totals for twelve years and never walked home with the people whose rooms went cold. Now that I've challenged him he won't take my orders, and his watchers know my face. They don't know yours.",
                ],
            },
            {
                title: "Bring the Token Back",
                scene: "The ridge gate, snow starting",
                speaker: "Captain Yura",
                dialogue: [
                    "Find Kree and recover the confiscated warmth-token. Bring it here, and I will return it to its owner myself.",
                    "Then I'm going to stand at this gate and read out every name I called and never followed up. It's a long list. Bring a coat.",
                    "Go when you are ready. We need to get him out of the cold.",
                ],
                choices: [
                    { text: "Take the contract. Hunt down Meter-Warden Kree.", accept: true },
                    { text: "Not yet.", trait: "ffr-yura-weighed-it", conclusion: "'Come back when you can help,' Yura says. She turns back to the road and keeps her bare hand visible." },
                ],
            },
        ],
        payoff: [
            {
                title: "Back in the Hand",
                scene: "The ridge gate, the struck warmth-token cold in your palm",
                speaker: "Captain Yura",
                requireTrait: "story:took-the-seat",
                dialogue: [
                    "Give me the token. I'll take it back to its owner tonight.",
                    "Kree was your warden, and you went after him anyway. I'm writing that down. I write down what people do.",
                    "At dawn I'm going to ask for the rest of what he took, in public, and you're the one I'll be asking. Then I'm gone again.",
                ],
                choices: [
                    { text: "\"Ask me at dawn. I'll have his list ready.\"", trait: "ffr-yura-seat-answered", conclusion: "She is at the gate before the bell, her wrist bare. You read Kree's list out loud, and she sends a runner to every house on it." },
                    { text: "\"Answer the roll you owe, out loud, at this gate.\"", trait: "ffr-yura-answered-her-roll", conclusion: "She reads the names she called and never followed, all of them, until her voice gives out. Then she pulls her glove on and walks away up the ridge road." },
                ],
            },
            {
                title: "Back in the Hand",
                scene: "The ridge gate, the struck warmth-token cold in your palm",
                speaker: "Captain Yura",
                forbidTrait: "story:took-the-seat",
                dialogue: [
                    "Give me the token. I'll take it back to its owner tonight.",
                    "Kree's stamp is still on it. I'll write down where you found it and sign for it with my own name.",
                    "At dawn I'm going to ask for the rest of what he took, in public, with my name on it. If I ever stop asking, come and find me.",
                ],
                choices: [
                    { text: "\"I stayed in the Count to keep watching. Let's check who else Kree struck off.\"", requireTrait: "ff58-stayed-in-the-count", trait: "ffr-yura-oath-remade", conclusion: "Yura opens Kree's confiscation list and asks you to read the first name. She sends someone to check on that household, then turns to the next." },
                    { text: "\"I took the exemption once. Put my share of the heat toward the next person Kree left in the cold.\"", requireTrait: "ff58-took-the-exemption", trait: "ffr-yura-exemption-repaid", conclusion: "Yura keeps the token for its owner. She writes your exemption beside the next struck name on Kree's list, and that household has heat by nightfall." },
                    { text: "\"Answer the roll you owe, out loud, at this gate.\"", trait: "ffr-yura-answered-her-roll", conclusion: "She reads the names she called and never followed, all of them, into the storm, until her voice gives out and the villagers who came to watch start reading the rest for her." },
                ],
            },
        ],
    },

    // ── Moonshadow: Nyx, "The Unsworn Ledger" (COLLECT) ───────────────────────
    {
        id: "story-reckoning-nyx-ledger",
        slug: "nyx-ledger",
        village: "Moonshadow Village",
        npcName: "Nyx",
        levelReq: 30,
        ownProgress: 3,
        completionTrait: "msr-nyx-ledger-open",
        title: "The Unsworn Ledger",
        task: { kind: "collect", metric: "totalTilesExplored", target: 12, dropItemId: "event-unsworn-page", targetName: "the torn ledger pages" },
        reward: { weight: 4, title: "Buyer-Namer" },
        intro: [
            {
                title: "The Broker at the Canal Gate",
                scene: "The Moonshadow outskirts, lantern light on black water",
                speaker: "Nyx",
                requireTrait: "story:took-the-seat",
                dialogue: [
                    "This isn't a social call. There's still a copy of me in that glass of yours, and I haven't forgotten it.",
                    "My ledger lists the people buying secrets from the booths. A booth got raided last night, and my pages went into the canal and the wind.",
                    "Your Veiled Hands won't go looking, because half their customers are in it. So I'm asking you. I hope you know how much I'm enjoying that.",
                ],
            },
            {
                title: "The Broker at the Canal Gate",
                scene: "The Moonshadow outskirts, lantern light on black water",
                speaker: "Nyx",
                forbidTrait: "story:took-the-seat",
                dialogue: [
                    "Watch for loose pages along the bank. They may still be washing ashore.",
                    "My ledger lists the people buying secrets from the booths. Several of them would pay well to have it destroyed.",
                    "A booth got raided last night. My pages went into the canal and the wind. Now buyers' names are floating around the outskirts, waiting for the wrong person to gather them.",
                ],
            },
            {
                title: "Who Bought, Not Who Owed",
                scene: "The canal path along the outskirts",
                speaker: "Nyx",
                dialogue: [
                    "Those pages identify the buyers, what they paid, and which files they bought. I want people to see who has been trading their secrets.",
                    "People have picked up some of the pages. Meet me at the canal gate before courier bell. A witness can help us search privately, or we can post a public call for their return.",
                    "Help me get them back and I'll chain the book open at this gate, where nobody can quietly put it in a drawer.",
                ],
                choices: [
                    { text: "Take the empty binding. Meet Nyx at the canal gate.", accept: true },
                    { text: "Later.", trait: "msr-nyx-weighed-it", conclusion: "Nyx turns back to the canal. 'I'll keep watch. Come back when you can.'" },
                ],
            },
        ],
        payoff: [
            {
                title: "A Voice Under Seal",
                scene: "The canal gate, recovered ledger pages beside a source statement with no public name",
                speaker: "Nyx",
                requireTrait: "sf-ms-source-shielded",
                forbidTrait: "story:took-the-seat",
                dialogue: [
                    "Every buyer's name is back in the binding. The raid account stays separate, under the private mark the clerk chose and I witnessed.",
                    "Some buyer will say I made this witness up. Let them. The clerk can still tell us when we've got a fact wrong, and the people who raided that booth don't know who talked.",
                    "Hold the ledger open for me. I'll read out the buyers. The clerk's part stays sealed.",
                ],
            },
            {
                title: "Many Hands on the Route",
                scene: "The canal gate, separate return receipts drying around the recovered ledger",
                speaker: "Nyx",
                requireTrait: "sf-ms-open-witnesses",
                forbidTrait: "story:took-the-seat",
                dialogue: [
                    "The clerk was gone before our paste dried, and their account went with them. We knew that when we put the notice up.",
                    "Everyone who brought pages back told us where they found them, and they can't agree on the route. Keep each account with its receipt so we can check.",
                    "Hold the ledger open for me. I'll read out the buyers, and anyone who thinks I've got the route wrong can shout.",
                ],
            },
            {
                title: "The Book Stays Open",
                scene: "The canal gate, the recovered pages drying in your hands",
                speaker: "Nyx",
                requireTrait: "story:took-the-seat",
                dialogue: [
                    "Every buyer's name is back in here. Good. I thought we'd lost half of them.",
                    "I've written down that you helped, because you did. I've also written down that you've got a locked room full of other people's lives. Both of those stay in the book.",
                    "Take that end of the chain. Once it's bolted above the canal gate, anybody can walk up and read it. You could do the same with yours.",
                ],
                choices: [
                    { text: "\"Show me what you wrote about me.\"", trait: "msr-nyx-seat-read", conclusion: "She turns the book around and holds the lantern for you. Under KEEPER she has left a blank space for the number of files you give back." },
                    { text: "\"Make the buyers' ledger a public shelf. Let the village read who bought them.\"", trait: "msr-nyx-public-shelf", conclusion: "She mounts the book at the canal gate, chained open, above a single line: this shelf sells nothing. By morning three buyers have left the village and one has confessed." },
                ],
            },
            {
                title: "The Book Stays Open",
                scene: "The canal gate, the recovered pages drying in your hands",
                speaker: "Nyx",
                forbidTrait: "story:took-the-seat",
                dialogue: [
                    "Bring the lantern closer. I can still read every buyer's name. Good. I thought we'd lost half of them.",
                    "I'm recording your help recovering these pages. If anyone disputes where they came from, they can ask both of us.",
                    "Take that end of the chain. Once this ledger is bolted above the canal gate, a buyer will have to confess in public or pretend they cannot read. Either answer costs them.",
                ],
                choices: [
                    { text: "\"You called me your partner once. I'm still here, aren't I?\"", requireTrait: "nyx-partner", trait: "msr-nyx-partner-kept", conclusion: "'You're the only one I've got, so don't let it go to your head,' she says. She writes your name at the top of the open book, in the readers' column." },
                    { text: "\"You were suspicious of me. Good instincts. Keep them, just aim them right.\"", requireTrait: "nyx-suspicion", trait: "msr-nyx-suspicion-earned", conclusion: "She does not apologize. She moves your name from watched to reader, turns the book so you can verify the entry, and leaves it open between you." },
                    { text: "\"Make the buyers' ledger a public shelf. Let the village read who bought them.\"", trait: "msr-nyx-public-shelf", conclusion: "She mounts the book at the canal gate, chained open, above a single line: this shelf sells nothing. By morning three buyers have left the village and one has confessed." },
                ],
            },
        ],
    },

    // ── Moonshadow: Shade Master Iro, "The Sealed Shelf" (HUNT) ───────────────
    {
        id: "story-reckoning-iro-sealed-shelf",
        slug: "iro-sealed-shelf",
        village: "Moonshadow Village",
        npcName: "Shade Master Iro",
        levelReq: 58,
        ownProgress: 5,
        completionTrait: "msr-iro-shelf-unsealed",
        title: "The Sealed Shelf",
        task: {
            kind: "hunt",
            metric: "totalAiKills",
            target: 1,
            dropItemId: "event-sealed-file",
            targetName: "the Auction-Enforcer",
            boss: { bossId: "msr-auction-enforcer", name: "The Auction-Enforcer", icon: "biomeShadow", portrait: "/portraits/masked-auction-enforcer.webp", loadoutId: "boss", statBonus: 4, levelOffset: 2 },
        },
        reward: { weight: 6, fateShards: 1, title: "Shelf-Breaker" },
        intro: [
            {
                title: "The Archive Master at the Gate",
                scene: "The Moonshadow outskirts, mist between the close rooftops",
                speaker: "Shade Master Iro",
                dialogue: [
                    "I keep my hands in my sleeves when I am tempted to lock something away. Today they may have to come out.",
                    "For forty years the most valuable shelf in my archive held people. Each sealed file was a person someone had paid to keep quiet. I kept them in perfect order, and anyone with the price could retrieve one.",
                    "I called them safe every time I shut the drawer. But that shelf had a price list.",
                ],
            },
            {
                title: "Filed Under Load-Bearing",
                scene: "The founding stone, lanterns swaying",
                speaker: "Shade Master Iro",
                dialogue: [
                    "There is an enforcer working the outskirts with sealed files that left my shelf and never came home. He puts them on an auction block. He wears a mask, and he doesn't haggle. He names a value for each file and waits.",
                    "One of the files on his block tonight belongs to a child who was sold too young to sign for it. We marked it load-bearing, which is an archivist's way of saying that a great many expensive arrangements collapse if anyone opens it. So nobody did, and the child grew up.",
                    "He's selling them under my seal, on an authorization I signed, so I can hardly call it someone else's mistake. Get that file back for me and I'll return it in front of everybody.",
                ],
            },
            {
                title: "Close It for Good",
                scene: "The founding stone at moonrise",
                speaker: "Shade Master Iro",
                dialogue: [
                    "Find the enforcer and recover the file before it is sold again. Bring it here. I'll break my seal and return the record to the person named inside.",
                    "Breaking that seal in public will be the end of my good name. I've had a great deal of use out of it.",
                    "Go. The block opens at the turn of the moon.",
                ],
                choices: [
                    { text: "Take the retrieval. Hunt down the Auction-Enforcer.", accept: true },
                    { text: "Not yet. I want to know what else was on that shelf.", trait: "msr-iro-weighed-it", conclusion: "Iro gives you the drawer count. It takes longer than either of you expected. 'That is what else was on the shelf,' he says, and waits at the stone." },
                ],
            },
        ],
        payoff: [
            {
                title: "Unsealed",
                scene: "The founding stone, the sealed file heavy in your hands",
                speaker: "Shade Master Iro",
                dialogue: [
                    "That's my seal. Watch me break it, then record what I read. I should have opened this file years ago.",
                    "There's his auction mark, right beside my own seal. They look rather well together, which ought to worry us both.",
                    "This file was never mine to give you. The person named inside decides whether it is kept, burned, or read aloud. You brought it back, so stay and witness me ask them.",
                ],
                choices: [
                    { text: "\"I refused the shelf you offered me. Open it for everyone you kept on it.\"", requireTrait: "ms58-refused-the-shelf", trait: "msr-iro-shelf-refused", conclusion: "Iro records your refusal on the shelf inventory. 'Then come down to the shelf and watch me break the next seal.' He takes the next file down himself." },
                    { text: "\"I accepted access to those files. I will help return them to the people they belong to.\"", requireTrait: "ms58-took-the-shelf", trait: "msr-iro-shelf-emptied", conclusion: "Iro records what you took and accepts your help returning it. Together you go down to the shelf, open the next sealed file and read its name aloud, then reach for the one beside it." },
                    { text: "\"Let the child name themselves now. However they want.\"", trait: "msr-iro-child-named", conclusion: "The child in the file is grown now. Iro hands it over, asks what they would like to be called, and writes down exactly what they say." },
                ],
            },
        ],
    },

    // ── Cross-village: Kite Harrow, "The Unbought Contract" (HUNT) ────────────
    // crossVillage: stands at ANY village's outskirts once the player has finished
    // their own arc (storyProgress >= 9); her payoff reacts to how they treated her
    // on the road (rd48-*). `village` below is only a placeholder for ordering.
    {
        id: "story-reckoning-harrow-unbought",
        slug: "harrow-unbought",
        village: "Stormveil Village",
        crossVillage: true,
        npcName: "Kite Harrow",
        levelReq: 65,
        ownProgress: 9,
        completionTrait: "hr-harrow-contract-closed",
        title: "The Unbought Contract",
        task: {
            kind: "hunt",
            metric: "totalAiKills",
            target: 1,
            dropItemId: "event-forged-die",
            targetName: "Counterfeit Broker Vael",
            boss: { bossId: "hr-counterfeit-broker", name: "Counterfeit Broker Vael", icon: "gate", portrait: "/portraits/counterfeit-broker.webp", loadoutId: "boss", statBonus: 5, levelOffset: 3 },
        },
        reward: { weight: 7, fateShards: 2, title: "The Unbought" },
        intro: [
            {
                title: "The Unsworn on the Tailboard",
                scene: "The village outskirts, Harrow on a wagon's tailboard reading a contract she has already read",
                speaker: "Kite Harrow",
                requireTrait: "story:took-the-seat",
                dialogue: [
                    "Sit. I know whose chair you're sitting in these days. I'm not hiring the chair. I'm hiring you.",
                    "Since the old Kage fell, people have been questioning old collection orders. A forger is using that confusion to issue new ones.",
                    "They stamp stolen goods with a fake quartered circle. That's Hollow Gate's collection mark, so people see it and don't ask questions. The goods are moving through all four villages, and I've been hired to trace them.",
                ],
            },
            {
                title: "The Unsworn on the Tailboard",
                scene: "The village outskirts, Harrow on a wagon's tailboard reading a contract she has already read",
                speaker: "Kite Harrow",
                forbidTrait: "story:took-the-seat",
                dialogue: [
                    "I have read this contract enough times to resent every word and the tailboard beneath me. Sit. I have a job for you.",
                    "Since you defeated the Kage, people have been questioning old collection orders. A forger is using that confusion to issue new ones.",
                    "They stamp stolen goods with a fake quartered circle. That's Hollow Gate's collection mark, so people see it and don't ask questions. The goods are moving through all four villages, and I've been hired to trace them.",
                ],
            },
            {
                title: "A Job on No Roll",
                scene: "The tailboard, out of the guards' hearing",
                speaker: "Kite Harrow",
                dialogue: [
                    "The forger's name is Vael. A warrant needs an official's signature, and Vael pays a cut to the officials who'd have to sign it, in every village. I checked the payments. That leaves me hiring you.",
                    "So this contract is on no roll. It is not on Central's or any Kage's, and officially it is not even on mine. Vael works the counting-house on the outskirts. Take the forging die off them.",
                    "Bring me the die. I'll post it with the manifests at the waystation, where travelers from all four villages can inspect the evidence.",
                ],
                choices: [
                    { text: "Take the contract that isn't on anyone's roll.", accept: true },
                    { text: "Not yet. Tell me who you're really protecting first.", trait: "hr-harrow-weighed-it", conclusion: "Harrow taps the fee in her contract. 'Myself. And the next person this system marks for tribute. Both.'" },
                ],
            },
        ],
        payoff: [
            {
                title: "The Receipt in the Counting-House",
                scene: "The village outskirts, Harrow holding one old receipt apart from the rest",
                speaker: "Kite Harrow",
                dialogue: [
                    "Before we do the board, this one is yours. Vael kept old receipts so there'd be real stamps to copy. You know there's a piece missing from your past. This is where it went.",
                    "The seller was whoever got you out. They brought you as far as the crossing, and the collector there wanted two fares. They had nothing left to pay with, so they paid with a day out of your life. It only bought one fare, and they gave it to you.",
                    "The name's been scraped off, and that day won't come back. Every village has its own word for the gap in you. I've read all four, and this is the only page that says why. Keep it. I've no claim on it.",
                ],
            },
            {
                title: "Nailed to the Board",
                scene: "A waystation board at the edge of the village, the forged die in your hand",
                speaker: "Kite Harrow",
                dialogue: [
                    "Now give me the die. There's the shallow cut on the left. It matches the counterfeit stamps on the shipments.",
                    "I've got the manifests, the buyers' names, and the officials Vael paid, with the amounts. It all goes up on this board tonight.",
                    "I'm riveting the die up beside the manifest. Paper gets torn down. Let them try it with this. Hold the lamp.",
                ],
                choices: [
                    { text: "\"I witnessed what was in that crate. You posted the manifest for everyone to read. We can do that again.\"", requireTrait: "rd48-split-the-penalty", trait: "hr-harrow-partner", conclusion: "She remembers the crate. Most people who witnessed it with her have since denied being there. She writes your name in the readers' column of a book she does not usually show anyone." },
                    { text: "\"You owed me a favor. Publishing this evidence will settle it.\"", requireTrait: "rd48-favor-on-the-books", trait: "hr-harrow-favor-called", conclusion: "She opens the ledger to the line she wrote, favor owed, your name spelled right, and draws one clean stroke through it. 'Paid,' she says, and she looks almost sorry to close the account." },
                    { text: "\"Last time I reported you over a fee Bellis never paid. I'd rather have helped you.\"", requireTrait: "rd48-collected-the-fee", trait: "hr-harrow-fee-mended", conclusion: "She shows you the entry she made after your report to Bellis: worth watching. Beneath it, she records your help recovering the forging die." },
                    { text: "\"Read the whole scheme out at every village at once. Grant no favors and spare no seats.\"", trait: "hr-harrow-read-it-all", conclusion: "She sends the manifest to all four waystation boards on the same night, every seat named and every buyer priced. When the courier asks which copy is hers, Harrow says, 'None. Keep moving.'" },
                ],
            },
        ],
    },
];

export function storyReckoningById(id: string): StoryReckoning | null {
    return storyReckonings.find((quest) => quest.id === id) ?? null;
}
