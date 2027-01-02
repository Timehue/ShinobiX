/*
 * Pre-Level-50 Legacy rumors (docs/legacy-system-plan.md §6) — vague, mystical
 * hints that the player's actions are shaping which paths will open. Fired at
 * level milestones from the world map; the strongest-category tier comes from
 * GET /api/legacy/stats (bucketed server-side, never raw formulas — the
 * mystery rule). Seen-markers and logs are namespaced by character so one
 * account on a shared browser never inherits another shinobi's memories.
 *
 * Depth: each (category, milestone) has TWO authored variants in the same voice
 * and at the same point in the arc; the shown line is picked deterministically
 * from (player, category, milestone, tier), so two different players — and a
 * replayed character — never hear the identical sequence, while a given player's
 * own arc stays stable if they revisit. The arc still escalates 10→45 (faint
 * stirring → "the Sage is at the door"), and a rumor fires for the highest
 * unseen milestone the player has reached (leveling past 20 offline doesn't eat
 * the beat). Heard rumors accumulate in a local log the LegacyPanel shows.
 */

import { LEGACY_MIN_LEVEL, RUMOR_MILESTONE_LEVELS } from "../../../shared/legacy-discovery";
import type { LegacyStatusView } from "./legacy";

export { RUMOR_MILESTONE_LEVELS };

const SEEN_KEY = "legacyRumors.seen.v1";
const LOG_KEY = "legacyRumors.log.v1";
const CATEGORY_KEY = "legacyRumors.category.v1";

function characterKey(base: string, characterId: string): string {
    return `${base}:${encodeURIComponent(characterId.trim().toLowerCase())}`;
}

// FNV-1a → mulberry32, the same determinism pattern as legacy-emissaries.ts /
// wanderers.ts. The mulberry32 step is load-bearing: FNV-1a's LOW bits barely
// avalanche, so a raw `hash % 2` picks the SAME variant for nearly every input
// (two player names collide on parity across the whole arc). mulberry32 mixes
// properly, giving an evenly-distributed [0,1) that varies per player.
function hash32(key: string): number {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
}
function seededUnit(key: string): number {
    let a = hash32(key) >>> 0;
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function seenSet(characterId: string): Set<number> {
    try {
        const raw = window.localStorage?.getItem(characterKey(SEEN_KEY, characterId));
        return new Set(raw ? (JSON.parse(raw) as number[]) : []);
    } catch { return new Set(); }
}

/** The most current unheard milestone reached. Earlier missed beats are marked
 * historical when this one is recorded rather than forced as a popup backlog. */
export function nextUnseenRumorMilestone(level: number, characterId: string): number | null {
    if (level >= LEGACY_MIN_LEVEL) return null;
    const seen = seenSet(characterId);
    const due = RUMOR_MILESTONE_LEVELS.filter((m) => level >= m && !seen.has(m));
    return due.length ? due[due.length - 1] : null;
}

export function markLevelRumorSeen(characterId: string, milestone: number): void {
    try {
        const seen = seenSet(characterId);
        for (const level of RUMOR_MILESTONE_LEVELS) if (level <= milestone) seen.add(level);
        window.localStorage?.setItem(characterKey(SEEN_KEY, characterId), JSON.stringify([...seen]));
    } catch { /* private browsing — the rumor may repeat, harmless */ }
}

/** The map and briefing can both be awaiting status for the same character.
 * Recheck after the read, then record the line before either surface displays it. */
export function takeLegacyRumor(
    characterId: string, level: number, milestone: number,
    status: Pick<LegacyStatusView, "legacy" | "minLevelReached" | "level" | "strongest">,
): string | null {
    if (status.legacy || status.minLevelReached || status.level >= LEGACY_MIN_LEVEL || status.level < milestone) return null;
    if (nextUnseenRumorMilestone(level, characterId) !== milestone) return null;
    const top = status.strongest?.[0];
    const category = rememberedRumorCategory(characterId, top?.category);
    const text = rumorForCategory(category, milestone, { playerName: characterId, tier: top?.tier });
    markLevelRumorSeen(characterId, milestone);
    recordRumorHeard(characterId, milestone, text);
    return text;
}



export type HeardRumor = { milestone: number; text: string; ts: number };

/** Rumors already heard on this device, oldest first (the panel's log). */
export function rumorLog(characterId: string): HeardRumor[] {
    try {
        const raw = window.localStorage?.getItem(characterKey(LOG_KEY, characterId));
        const arr = raw ? (JSON.parse(raw) as HeardRumor[]) : [];
        return Array.isArray(arr) ? arr : [];
    } catch { return []; }
}

export function recordRumorHeard(characterId: string, milestone: number, text: string): void {
    try {
        const log = rumorLog(characterId).filter((r) => r.milestone !== milestone);
        log.push({ milestone, text, ts: Date.now() });
        log.sort((a, b) => a.milestone - b.milestone);
        window.localStorage?.setItem(characterKey(LOG_KEY, characterId), JSON.stringify(log.slice(-10)));
    } catch { /* best-effort */ }
}

/** Lock one character's rumor arc to the first observed dominant category. */
export function rememberedRumorCategory(characterId: string, current?: string): string | undefined {
    const key = characterKey(CATEGORY_KEY, characterId);
    try {
        const stored = window.localStorage?.getItem(key);
        if (stored && stored !== "__fallback") return stored;
        if (stored === "__fallback" && current) {
            window.localStorage?.setItem(key, current);
            return current;
        }
        if (stored === "__fallback") return undefined;
        window.localStorage?.setItem(key, current || "__fallback");
    } catch { /* deterministic fallback still works when storage is unavailable */ }
    return current;
}

// ── The rumor arcs ───────────────────────────────────────────────────────────
// [milestone 10, 20, 30, 40, 45] × 2 variants each, escalating from "somebody
// noticed" to "the Sage is close". Voice rule (2026-07 humanization pass, v2):
// every rumor is SPOKEN TO THE PLAYER by an ordinary person — first/second
// person, contractions, plain words, one concrete fact plus a human reaction
// ("weird, right?", "I didn't like that part"). No narrator voice, no clever
// compression, no scene-jargon, and no personified abstractions (no horizons
// learning names, no shadows taking notes). If a line needs a second read, it
// fails. The mystery rule still holds: never stats, never mechanics.
// Beats 3–5 deliberately sight the Legacy Emissaries (the ledger man, the
// moth-veiled woman, the bead disciple, the blank-map man...) and finally the
// Sage himself, so the arc foreshadows NPCs the player will actually meet.
const RUMORS: Record<string, string[][]> = {
    ninjutsu: [
        ["Did you hear? That storm last week tore up half the training yard and didn't touch your posts. The groundskeeper won't stop telling people.",
         "The seal-paper lady says your tags burn cleaner than anybody's. She asked me if you buy a special batch. You don't, right?"],
        ["One of the academy instructors watches you run hand-seals now. Just you. The students noticed before he did.",
         "A caravan guard told me lightning hit your road twice and didn't touch a thing. He swears it was waiting for you to look up."],
        ["The shrine keeper says the weather picks a favorite every generation, and when I asked her who it was this time she just pointed down your street.",
         "Two chunin spent half the night arguing whether anyone can really call a storm. Somebody said your name, and that settled it."],
        ["Some monk came through asking who it is that trains in the valley when it thunders out of a clear sky. I told him it was you, and he was in such a hurry to write it down that he left his change.",
         "The gate guard told me an old man stood in the rain for an hour asking about a storm-handed shinobi. Says the rain never touched him. I'd have run."],
        ["There's an old man with a staff going village to village, and he's asking for you by name. I thought it was a bounty at first, but he never once mentioned money.",
         "A courier told me he gets paid to report where the big storms land. Says lately he just reports wherever you are. Same thing, apparently."],
    ],
    genjutsu: [
        ["A patrol came back swearing the road got longer while they were walking behind you. It was a joke the first night. Now two of them won't take that route.",
         "The lamplighter says the shadows sit wrong in that alley where you train, so he lights it first now and gets it over with."],
        ["The last three people you beat can't agree on what you look like. The bounty clerk showed me the sketches, and I'd have sworn they were three different people.",
         "A medic told me the people you beat wake up too calm. She always asks them what they saw, and they always tell her it was nothing."],
        ["Some woman with half a porcelain mask bought the whole tavern a round, then asked who does the quiet work around here. I said I'd no idea, and I'm a terrible liar.",
         "There were moths all over the yard where you trained, hours after you'd gone home. My uncle walked the long way around sooner than go through them."],
        ["A veiled traveler sat in the corner all night watching the door. Left a big tip and your name on a napkin. Spelled wrong, but still.",
         "One of the academy teachers pulled your old file. Said someone important asked for it. Then she looked at me as if I'd tricked her into it and told me to forget the whole thing."],
        ["There's an old man with violet eyes on the roads, asking about a shinobi nobody can describe right. Everyone he asks ends up describing you.",
         "That veiled woman told the barkeep someone was coming to see you himself, and soon. He asked her who. She said he'd know him by the hat, paid, and left."],
    ],
    taijutsu: [
        ["The quartermaster says you've broken more training posts than the last three classes put together. He's stopped writing it up as vandalism.",
         "An old porter watched you spar the other day and put his pipe out. Said he hadn't done that since the war. I don't know what it means either."],
        ["The carpenter who fixes the training posts keeps asking who does that with bare hands. Nobody's had the heart to tell him it's one person.",
         "Two old fighters were comparing bruises at the bathhouse, and both of them said they'd sooner go back to the war than take your sparring slot."],
        ["A stone-bead disciple put his hand on a post you broke and nodded, like it told him something. Then he asked which road you take home. Didn't love that part.",
         "The bone-setter says she can tell who's been fighting you by where the bruises are. She's got a chart of it behind the counter, and she's had to add a second page."],
        ["That bead disciple's been back twice, and he hasn't set foot in the shrine either time. He sits by the training yard and counts on that string of his.",
         "An old soldier told me the mountain schools send someone down when a real one shows up. Then he kept glancing at the door like he expected a knock."],
        ["The old man with the staff asked the gatekeeper who has the strongest hands in the village. The gatekeeper didn't even have to think. He said your name.",
         "The bead disciple finally said something. He wants you to look after your hands, because somebody's coming a long way to see what they can do. That's all I got out of him."],
    ],
    bukijutsu: [
        ["The smith says your blades come back barely needing work. Wear in all the right places, she says. She doesn't say that about anyone else.",
         "A weapons dealer tried to buy your practice sword right off the rack. Wouldn't say who it was for. Offered real money, too."],
        ["The whetstone seller sets one aside on your training days. Says it's coincidence. It has your name on the wrapper, so you tell me.",
         "An old duelist watched you draw once, paid for three rounds and walked out with his own drink still full. We drank his, since you ask."],
        ["A woman came through carrying more swords than sense, asking about local blade-work. The smith said your name before she'd finished the question.",
         "The armory guard swears one of the sealed racks rattled the night of your last match. He asked to switch to day shift. They let him."],
        ["That woman with all the swords came back. She stood outside the smithy the whole time your blade was on the stone, and when I asked if she needed anything she told me to hush.",
         "Somebody sent your smith a whetstone. Paid up front, no name, wrapped in old shrine paper. She won't use it and she won't throw it out."],
        ["The old man with the staff was at the forge, asking about the hand that wears its blades even. The smith pointed at your street.",
         "The sword-carrier told the smith her blades have been restless since your last match. She sounded pleased about it. The smith asked her to keep them outside."],
    ],
    pvp: [
        ["The arena bookies opened a line on you. Small money for now. I put a little on it myself. Don't tell anyone.",
         "Somebody asked around about who trained you. Got three names, all different, all wrong. I checked."],
        ["Challengers ask who else is on the card before they'll sign against you now. The clerk thinks it's hilarious. The challengers don't.",
         "The odds board shortens your line before you even post. I asked the bookie why. He said it saves everybody time."],
        ["There was a man with a ledger chained to his wrist at your last three matches. He never put down a single bet, he only wrote, and the bookies don't like him any more than I do.",
         "The arena medic says your opponents all ask the same thing when they wake up: when's the rematch. Then they remember how it went and change the subject."],
        ["That ledger man bought your whole fight record off the clerk. He paid in coins so old the clerk had to ask his father what they were worth.",
         "Nobody local will bet against you anymore. Out-of-towners still do. Once."],
        ["The old man with the staff watched your last bout from the cheap seats. The bookie let him in free. That bookie charges his own mother.",
         "The ledger man told the clerk his employer settles up at fifty. Fifty what? He wouldn't say. He looked pleased about it, though."],
    ],
    pve: [
        ["The mission clerk pins the ugly contracts where you'll see them now. I asked him about it. He said it saves paperwork.",
         "A trapper told me the wolves have moved two valleys over because of you. He makes his living off wolves, so I'd buy him a drink if you see him."],
        ["The bounty office doesn't double-check your kill reports anymore. The clerk says you've never padded one, and he'd like to go home on time.",
         "Two hunters have started working the trails you skip. They call it the leftovers route. They're not even embarrassed about it."],
        ["A masked warden came up from the deep country for salt and asked me how far you usually range. I said far enough. I hope that was the right answer.",
         "The old hunters call the worst contracts yours now. As in, 'leave it, that one's theirs.' You're a category."],
        ["That masked warden came back for more salt, and nobody needs that much salt. I think they only wanted to ask about you again.",
         "The trapper says whatever used to howl at night in the deep country has stopped. He doesn't think it's dead, either. He's moved his snares closer to town."],
        ["The old man with the staff and that masked warden shared a table for an hour. The barkeep says your name was the only word he caught.",
         "The trapper won't go near the deep country at all now, and yesterday he watched an old man with a staff walk straight into it, whistling."],
    ],
    village: [
        ["Your name's on half the duty rosters this month and I doubt you signed up for all of them. The clerk says he puts you down because you turn up.",
         "One of the elders asked the gate guard how often you take the wall shift. Then asked why not more often. Poor guard."],
        ["Council fire ran late twice this month. Both times people walked out saying your name, and they weren't complaining. That's new for the council.",
         "The gate guards nod at you the way they nod at the wall. I'm pretty sure that's a compliment."],
        ["The lantern-warden checks doors on her rounds, and the boy who lights the street lamps says she starts with yours every night. He asked her why, and she told him to mind his lamps.",
         "The oldest elder had an extra chair put at the long table and won't say who it's for. My money's on you. I've got actual money on it, so don't turn it down."],
        ["The lantern-warden asked the elders for your service record and they handed it over without asking what for. I've waited a month for them to approve a chicken coop.",
         "A stranger with a staff asked the gate guard what this village would do without you. The guard didn't have an answer. It's been eating at him all week."],
        ["The elders sat with some old traveler half of yesterday, and they came out in a good mood. When has that ever happened? They'd been talking about you.",
         "An old man with a staff signed the gate ledger, and where it asks your business he wrote your name. The guard copied it out to show me."],
    ],
    support: [
        ["The night nurse keeps a list of who brings wounded in and leaves before the thank-yous. Your column is the long one.",
         "There's a genin going around saying somebody took a hit meant for him and walked off before he could turn around. He's still asking who. Should I tell him?"],
        ["The medic corps moved you up their call-first list. Nobody's supposed to know there is a list, so you didn't hear it from me.",
         "The armorer says your gear wears on the outside edges. Shield wear, she calls it. Says maybe three people in the village wear that pattern."],
        ["The shrine keeper trims one lamp longer than the rest. Says it's for the ones who stand in front. Then she asked me if you've been eating enough.",
         "A woman with a lantern and a shield spent an hour in the hospital reading the intake log. I looked afterward, and your name's in there twice."],
        ["That lantern-woman asked the nurse who stands between trouble and everyone else around here. The nurse laughed and pointed at your name on the duty board.",
         "Somebody's been paying the hospital tabs for the people you carried in. Not you. Some old man. Exact change, every time."],
        ["The old man with the staff sat with the night nurse and went through her whole list, name by name. When he got to yours he asked her to tell him about you, and they were at it till dawn.",
         "The lantern-woman told the shrine keeper that someone's finally coming to put a name to what you do. The keeper said it was about time and went back to her lamps."],
    ],
    explorer: [
        ["The mapmaker charges you double for blank paper now. Says you burn through more of it than the survey corps. The whole survey corps.",
         "A courier swears he saw your tracks past the last waymarker. There's nothing past the last waymarker. That's why it's the last one."],
        ["The survey office copies your route notes before they hand them back. Badly. They know you know. It's awkward for everybody.",
         "The border post logged you out four times last month and back in three. The sergeant decided not to ask. Smart sergeant."],
        ["There's an old man with a blank map at the crossroads, asking travelers one thing: which way did the young one go? That's you. You're the young one.",
         "The mapmaker's apprentice found a trail-mark past the edge of the newest chart. Recognized the knife-work. He's keeping it quiet. Well, mostly."],
        ["That blank-map man was back at the crossroads. He's given up asking which way you went, and now he tells everybody else to go that way too.",
         "The last surveyor who followed your routes came home and quit. He said he'd have to redraw everything he'd ever done, and he'd sooner keep goats."],
        ["The old man with the staff bought the mapmaker's last blank sheet. He said it was for you, and that you'd know what to put on it.",
         "The blank-map man told the border sergeant to expect you through soon, and not to bother asking when you'd be back. The sergeant's been in a mood ever since."],
    ],
    pets: [
        ["The kennel master says the wild ones settle down when your beast walks past. He's stopped trying to explain it. He just points now.",
         "A tamer at the colosseum asked me what you feed yours. Wouldn't believe it's the same feed as everyone else. It is, right?"],
        ["The neighbors keep count of the strays that follow you home. Three last week. One of them, nobody could even name the breed.",
         "The colosseum sand crew says the other beasts line up at the fence when yours fights. They don't pace or growl. They just watch."],
        ["That old wanderer with the blank map watched your beast fight, then said something to it on the way out. Just to the beast. It's been smug ever since.",
         "A pack came down from the hills and stopped at the tree line by your camp. The trapper says they were walking you home."],
        ["The blank-map man asked the kennel master which beast around here chose its person instead of the other way around. He walked out with your pet's name.",
         "The colosseum's oldest handler says the beasts fight cleaner when yours is watching. Like they're auditioning. His word, not mine."],
        ["The old man with the staff stood at the colosseum fence for all three of your beast's fights. Afterward it walked straight over and sat on his foot.",
         "The blank-map man left trail feed at the kennel with your pet's name on it. The kennel master can't find that feed in any catalog. He's tried."],
    ],
    cards: [
        ["The dealers shuffle twice when you sit down now. One of them asked me, real quiet, where you learned to play. I said I'd ask. So, where?",
         "There's a guy copying your discards into a notebook. Every game. He still loses to you. The notebook is not helping."],
        ["The card hall stopped raising the table limit when you sit. The floor manager calls it policy. That policy is a week old.",
         "A regular swears he's finally figured out your tell. He's lost forty hands to you. At this point people just feel bad for him."],
        ["A man with a ledger chained to his wrist watched you play three hands and wrote one line. The dealer peeked. It was odds, and they were very good for you and very bad for everybody else at the table.",
         "The hall's oldest player asked to sit at your table just to watch. Didn't play a single hand. Tipped the dealer for the chair."],
        ["That ledger man asked who owns the empty seat at the oldest table. The floor manager told him nobody's earned it in a generation, and he said he might know somebody.",
         "Your matches pull the back-room crowd out front now. The floor manager hates it. The bar has never done better."],
        ["The old man with the staff played one hand at your hall last night. Won it, tipped big, and asked when you usually come in.",
         "The ledger man told the dealer there's a card with your name on it that hasn't been printed yet. The dealer tried to buy it off him."],
    ],
    war: [
        ["An old sergeant says the line holds different when you're on it. He's not the sentimental type. He's just tired of replacing sections.",
         "The quartermaster noticed the banners come back less shredded from your postings. He wrote it down. Quartermasters write everything down."],
        ["Enemy scouts report your position like weather now. We intercepted one report. It just said: them again.",
         "Two captains argued over which front gets you next. It got loud enough that the Kage's office sent somebody down to break it up."],
        ["That ledger man walked the whole line at the war camp and stopped at your section to measure something with a string. I'd tell you what, but none of us felt like asking him.",
         "Old soldiers stand near you on purpose now. Ask them why and they suddenly have a lot of gear to check."],
        ["Command plans around where you'll be now, instead of telling you where to go. The clerks say the paperwork's a nightmare. They say it proudly.",
         "We caught a scout, and the only thing he wanted to know was whether you'd be at the next fight. Nobody told him. He looked sick anyway."],
        ["They say the old man with the staff walked the entire front last week and stopped at every position you ever held. Made a little mark at each one.",
         "The ledger man shut his book at the war camp and said he had everything he needed on you. The quartermaster's furious. He wants to know who's been reading his records."],
    ],
    mythic: [
        ["The old-timers used to call you promising. Now your name comes up and they all start nodding at each other, and none of them will explain it to the rest of us.",
         "The shrine keeper asked your name twice, then wrote it down somewhere in the back room. Nobody's seen her write anything down in years."],
        ["The examiners have stopped comparing you to people. The last one who tried got as far as 'reminds me of' and then sat there thinking until his tea went cold.",
         "A traveler paid his tab, pointed at you, and told the barkeep: that one's being watched. He was gone before anyone could ask by who."],
        ["Word is a few of the old orders sent people to look you over. One of them stayed at my sister's inn, and all he'd say over breakfast was that it was worth the trip.",
         "The oldest man in the village says he's seen this once before. I asked what happened to that one, and he pointed up at the mountain shrine. I don't know if that's good."],
        ["They're arguing about you in taverns two villages over. One fellow swore you were eight feet tall, and I didn't have the heart to correct him.",
         "The shrine keeper's been dusting the old altar nobody uses. She says there's a visitor coming and she won't be shown up by the state of it."],
        ["A courier got a look at the old man's notes, and they were all about you, pages of it. Folk are saying he'll be waiting for you when you reach the Fiftieth Rank.",
         "The Wandering Sage is asking for you by name now. The barkeep says you'd better reach the Fiftieth Rank before he gets here, or it'll be embarrassing for everybody."],
    ],
};

// Generic arc for a player with no dominant category yet (score < 0.25) — same
// milestone shape, so leveling never yields a dead "no rumors" beat.
const FALLBACK: string[][] = [
    ["People remember your name on the first try now. The barkeep finally stopped calling you 'the new one'.",
     "Somebody asked what your specialty is and the whole table started arguing. Still going, far as I know. Nobody could pick one."],
    ["A quiet traveler asked about you at the gate. He didn't ask your rank. He asked what you're like. The guard's still chewing on that one.",
     "Word about you keeps reaching towns a day before you do. The couriers swear nobody's paying them for it."],
    ["The same stranger's been at the gate three visits running, asking after promising shinobi. Never stays the night. It's in the log, I checked.",
     "Some old wanderer keeps asking the roads about someone. The description's vague. It keeps fitting you anyway."],
    ["Whoever's been asking about you got the elders talking. They won't say who it was. They keep glancing at the road, though.",
     "That stranger with the staff asked the barkeep how close you are to fifty. Odd thing to ask. The barkeep answered before he thought better of it."],
    ["The old man with the violet eyes is one village over and still asking. Your field record is nearing its Fiftieth Rank. Honestly, he seems to know it better than you do.",
     "There's a staff-carrying old man asking the roads about someone, and the description keeps fitting you. Your Fiftieth Rank is close. Just saying."],
];

// ── Tavern gossip ────────────────────────────────────────────────────────────
// A second discovery surface (plan §6, deferred): overheard talk in the village
// tavern about the wider world — the Wandering Sage and his emissaries, legends
// being made, AND the connective tissue between the game's three pillars: the
// war against the Hollow (story), the beast coliseum (pets), and the Shinobi
// Chronicle (cards). Canon carried here: the Chronicle exists because the
// Hollow burns archives — so the villages press their legends into cards, and
// everything that proves itself (a Kage, a coliseum beast, a Legacy deed) gets
// printed. World-flavored, never this player's stats. Rotating daily strip.
export const TAVERN_GOSSIP: readonly string[] = [
    "The barkeep leans in: “Wandering Sage came through, three villages over. Didn't drink. Watched the door all night and paid for a bed he never slept in.”",
    "Guy at the next table swears the Hall of Legends carved a new name last week. Nobody caught which one, and the stonemason's boy suddenly won't talk about work.",
    "“Half the legends I knew had no idea they were one,” the old regular says into her cup. “Some old man with a staff saw it in them first.”",
    "A courier drops off a rumor with the ale: somebody accepted a Legacy last night, two villages over. He won't say who, though he did buy a round on the strength of it.",
    "“My advice?” the barkeep says, not waiting to be asked. “Listen before you answer. You can send the Sage away, but he comes back. The names he offers may change with what you do before then.”",
    "Two mercenaries are arguing over which legacy path is the strongest. Neither has one. Half the tavern has joined in anyway.",
    "The storyteller says the Chronicle goes back to the Sunken Court, when people kept cards because the Court kept striking things out of its books. “You can fix a ledger,” he shrugs. “Try fixing what's in everyone's pockets.”",
    "A dealer from the card hall says the scribes have started printing the Hollow Kage into the Chronicle. “Fought one,” a scarred regular mutters. “The card's friendlier.”",
    "An old soldier watched two kids trade a card of a tyrant he actually fought. He didn't say anything. He just sat down real slow and ordered a double.",
    "The kennel master's celebrating in the corner because his beast took three straight at the colosseum. “The scribes were there,” he keeps saying. “My boy's getting his card.”",
    "A tamer swears the beasts on the Chronicle cards are the same breeds running wild out in the sectors, scars and all. “Where'd you think the scribes find them?” says the dealer.",
    "“The trials travel with the emissaries,” someone whispers. “Eight of them, walking the sectors. Meet the right one and it's your name they came out for.”",
    "The barkeep polishes a glass: “Every legend that drank here started as somebody with a wet cloak and no table manners. The cards came later, once witnesses agreed on what they did.”",
    "Someone read a Hall notice out loud: another shinobi has accepted a Legacy, and that's a choice you only get once. The whole room raised a glass, and the card dealer opened a fresh pack.",
    "“The good ones don't chase it,” the old regular says. “They just do the work, and one day the Sage is standing in the road pretending it's a coincidence.”",
    "A traveler says the roads are crowded this season: sages, emissaries, and scribes with inked fingers. “All three asked for the same field reports,” he says, and orders another.",
    "“Careful who you bleed beside,” the barkeep warns a genin. “People talk about what you keep doing, and the Chronicle scribes buy drinks for people who talk.”",
    "A drunk insists he almost earned a mythic legacy once. The barkeep has heard it twice tonight. The drunk's own hound looks embarrassed for him.",
];
export const TAVERN_GOSSIP_COUNT = TAVERN_GOSSIP.length;

/** A rotating tavern gossip line — stable for a (player, day) so it reads as
 *  "today's talk", different across players and across days. */
export function tavernGossipLine(playerName: string, dayBucket: number): string {
    const u = seededUnit(`gossip:${playerName}:${dayBucket}`);
    return TAVERN_GOSSIP[Math.min(TAVERN_GOSSIP.length - 1, Math.floor(u * TAVERN_GOSSIP.length))];
}

/** The categories with an authored arc (test/introspection). */
export const RUMOR_CATEGORIES: readonly string[] = Object.keys(RUMORS);
/** The authored variant arc for a category, or null (test/introspection). */
export function rumorArc(category: string): readonly string[][] | null {
    return RUMORS[category] ?? null;
}

/**
 * The rumor for a category at a milestone. Escalates with the arc; the specific
 * variant is chosen deterministically from (player, category, milestone, tier)
 * so a given player's arc is stable on revisit, but two players — or a replayed
 * character, or the same player on a different path-tier — diverge. `opts.tier`
 * is the server-bucketed strength (stirring/taking shape/strong/dominant); it
 * only varies WHICH in-arc variant shows, never the mystery-rule bucketing.
 */
export function rumorForCategory(
    category: string | undefined,
    milestone: number,
    opts: { playerName?: string; tier?: string } = {},
): string {
    const idx = Math.max(0, RUMOR_MILESTONE_LEVELS.indexOf(milestone));
    const pool = (category && RUMORS[category]) || FALLBACK;
    const variants = pool[Math.min(idx, pool.length - 1)];
    if (variants.length === 1) return variants[0];
    const unit = seededUnit(`${opts.playerName ?? ""}:${category ?? "fallback"}:${milestone}:${opts.tier ?? ""}`);
    return variants[Math.min(variants.length - 1, Math.floor(unit * variants.length))];
}
