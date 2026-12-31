/*
 * The manhunt: a Field assignment played alone.
 *
 * A deserter is on the road and making for a border crossing. He really walks:
 * one road every few minutes, whether the hunter is watching or not, and once
 * he is over the crossing he is gone.
 *
 *   The notice   Says how he walks, what he wears, what he carries and a habit
 *                of his: four things his tracks will show.
 *   A sign       In a sector he has passed through, the hunter finds the tracks
 *                leaving by each road. Other travellers use the roads too, and
 *                their tracks look more like his the further the hunt goes. Two
 *                things about each track are plain at a glance; studying the
 *                ground shows all four, and costs time he spends walking.
 *   A read       The hunter walks down the road they believe. Searching a
 *                sector he never entered costs time, and he learns he is being
 *                followed.
 *   The catch    Standing in his sector, the hunter confronts him. A clean hunt
 *                corners him. A hunt with a wrong turn finds him ready.
 *   The ambush   A hunter who has not been noticed can hold back and watch
 *                which road he is about to take, get ahead of him, and be
 *                waiting when he walks in. It costs the time he takes to come.
 *
 * This file is the rules: pure, no storage and no clock of its own, safe to
 * import on the client. api/world/_manhunt.ts holds each hunter's row, checks
 * where they really are, and pays. Where he is and where he is going next never
 * leave the server.
 */
import { VILLAGE_OUTSKIRTS } from './sector-geo.js';
import { merchantHash, merchantNeighbours } from './merchant-run.js';

// EVERY NUMBER BELOW IS A PLACEHOLDER that needs the owner's ruling.
/** How long he spends in each sector. */
export const MANHUNT_STEP_MS = 150_000;
/** Sectors he is ahead of where he was last seen when the notice is taken. */
export const MANHUNT_HEAD_START = 1;
/** Sectors on his road, the first being where he was last seen and the last the crossing. */
export const MANHUNT_MIN_PATH = 6;
export const MANHUNT_MAX_PATH = 9;
/** Studying a sign takes this long before it shows everything. */
export const MANHUNT_STUDY_MS = 30_000;
/** Steps he gains when the hunter searches a sector he never entered. */
export const MANHUNT_COLD_STEPS = 1;
/** Steps he gains when he beats the hunter and runs. */
export const MANHUNT_LOSS_STEPS = 2;
/** A started fight holds him this long if no result ever arrives. */
export const MANHUNT_FIGHT_MS = 6 * 60_000;
/** Manhunts a player can take in one day (UTC). */
export const MANHUNTS_PER_DAY = 1;
/** Ryō for a clean catch, as a share of the day's login purse for the hunter's level. */
export const MANHUNT_RYO_SHARE = 0.9; // raised by half, owner ruling 2026-12-25
export const MANHUNT_RESOURCE_DRAWS = 4;

export type ManhuntOpening = 'ambush' | 'cornered' | 'alert';
/** How each opening starts the fight and what it pays, against a clean catch. */
export const MANHUNT_OPENINGS: Readonly<Record<ManhuntOpening, { hpShare: number; statBonus: number; pay: number; text: string }>> = {
    ambush: { hpShare: 0.7, statBonus: 4, pay: 1.25, text: 'You were waiting when he walked in. He starts the fight hurt and off guard.' },
    cornered: { hpShare: 0.85, statBonus: 4, pay: 1, text: 'You never lost his trail. He is tired and cornered.' },
    alert: { hpShare: 1, statBonus: 6, pay: 0.8, text: 'He knew he was followed and is ready for you.' },
};

/** The four things a track shows. Each has three forms: `notice` describes the man, `track` what he leaves. */
export const MANHUNT_TRAITS = [
    { id: 'boots', label: 'Footwear', values: [
        { notice: 'wears hobnailed boots', track: 'nail marks in every print' },
        { notice: 'wears straw sandals', track: 'the weave of straw in every print' },
        { notice: 'wears split-toe cloth shoes', track: 'a split-toe print' },
    ] },
    { id: 'gait', label: 'Gait', values: [
        { notice: 'limps on his left leg', track: 'the left print short and shallow' },
        { notice: 'drags his right foot', track: 'a scuff trailing the right print' },
        { notice: 'walks with a long, even stride', track: 'long, even paces' },
    ] },
    { id: 'load', label: 'Load', values: [
        { notice: 'carries a heavy pack', track: 'deep heel marks' },
        { notice: 'travels light', track: 'prints that barely dent the ground' },
        { notice: 'leans on a staff', track: 'a round staff mark beside every other step' },
    ] },
    { id: 'habit', label: 'Habit', values: [
        { notice: 'chews bitterroot', track: 'chewed bitterroot stalks spat aside' },
        { notice: 'smokes a clay pipe', track: 'knocked-out pipe ash' },
        { notice: 'eats roasted chestnuts as he walks', track: 'chestnut shells dropped along the way' },
    ] },
] as const;
const TRAITS = MANHUNT_TRAITS.length;

export const MANHUNT_NAMES = ['Goro the Ash Wolf', 'Shiden of the Broken Oath', 'Kuro Nine-Fingers', 'Masa the Quiet', 'Renji Two-Rivers', 'Daichi the Lantern Thief'] as const;

export type ManhuntStatus = 'hunting' | 'caught' | 'escaped' | 'abandoned';

export type Manhunt = {
    version: 1;
    id: string;
    /** Server-only seed for everything the player must work out. Never in a view, a source id or a reply. */
    key?: string;
    status: ManhuntStatus;
    name: string;
    /** One value per trait, in MANHUNT_TRAITS order. */
    profile: number[];
    /** Every sector on his road, in order. Never sent to the browser. */
    path: number[];
    /** When he enters each sector of `path`. Later entries move earlier when he gains ground. */
    times: number[];
    /** Signs the hunter has found, by index into `path`: when studying it finishes, or 0 when not studied. */
    found: Record<number, number>;
    /** Sectors searched that he never entered (or had not entered yet). */
    cold: number[];
    wrongReads: number;
    losses: number;
    /** The index into `path` of the sector the hunter watched him set out for, or null. */
    shadow: number | null;
    /** Where the server last saw the hunter, and since when. */
    seen: { sector: number; since: number } | null;
    fightUntil: number;
    opening: ManhuntOpening | null;
    log: string[];
    startedAt: number;
    endedAt: number | null;
};

export type ManhuntResult = { ok: true; hunt: Manhunt } | { ok: false; error: string };

const refuse = (error: string): ManhuntResult => ({ ok: false, error });
const copy = (hunt: Manhunt): Manhunt => structuredClone(hunt);
const say = (hunt: Manhunt, text: string): void => { hunt.log = [...hunt.log, text].slice(-8); };

/**
 * His road: from where he was last seen, two roads out from the gate, to a border crossing. He never comes
 * back within a road of the village, and never passes beside a sector he has already been through, so a road
 * that is not his at a sign is never one he walks later.
 */
export function planManhuntPath(village: string, seed: number): number[] | null {
    const gate = VILLAGE_OUTSKIRTS[village];
    if (!gate) return null;
    const near = merchantNeighbours(gate);
    const starts = [...new Set(near.flatMap((sector) => merchantNeighbours(sector)))].filter((sector) => sector !== gate && !near.includes(sector)).sort((a, b) => a - b);
    if (!starts.length) return null;
    for (let attempt = 0; attempt < 80; attempt += 1) {
        const roll = (salt: string) => merchantHash(`${seed}:${attempt}:${salt}`);
        const path = [starts[roll('start') % starts.length]!];
        while (path.length < MANHUNT_MAX_PATH) {
            const here = path[path.length - 1]!;
            const earlier = path.slice(0, -1);
            const open = merchantNeighbours(here).filter((sector) => sector !== gate && !near.includes(sector) && !path.includes(sector)
                && !merchantNeighbours(sector).some((beside) => earlier.includes(beside)));
            if (!open.length) break;
            path.push(open[roll(`step:${path.length}`) % open.length]!);
        }
        if (path.length >= MANHUNT_MIN_PATH) return path;
    }
    return null;
}

export function newManhunt(input: { id: string; village: string; now: number; key?: string }): Manhunt | null {
    const secret = input.key ?? input.id;
    const seed = merchantHash(secret);
    const path = planManhuntPath(input.village, seed);
    if (!path) return null;
    const name = MANHUNT_NAMES[seed % MANHUNT_NAMES.length]!;
    return {
        version: 1, id: input.id, ...(input.key ? { key: input.key } : {}), status: 'hunting', name,
        profile: MANHUNT_TRAITS.map((trait, index) => merchantHash(`${secret}:trait:${index}`) % trait.values.length),
        path, times: path.map((_, index) => input.now + (index - MANHUNT_HEAD_START) * MANHUNT_STEP_MS),
        found: {}, cold: [], wrongReads: 0, losses: 0, shadow: null, seen: null, fightUntil: 0, opening: null,
        log: [`${name} was last seen in sector ${path[0]}. He is making for the border.`],
        startedAt: input.now, endedAt: null,
    };
}

/** The index into his road of the sector he is in now. */
export function manhuntIndex(hunt: Manhunt, now: number): number {
    let index = 0;
    for (let i = 1; i < hunt.times.length; i += 1) if (hunt.times[i]! <= now) index = i;
    return index;
}
export const manhuntSector = (hunt: Manhunt, now: number): number => hunt.path[manhuntIndex(hunt, now)]!;
/** When he is over the crossing and gone. */
export const manhuntEscapesAt = (hunt: Manhunt): number => hunt.times[hunt.times.length - 1]! + MANHUNT_STEP_MS;

/** He gains ground: everything still ahead of him happens `steps` sooner, never before now. */
function gain(hunt: Manhunt, steps: number, now: number): void {
    const at = manhuntIndex(hunt, now);
    for (let i = at + 1; i < hunt.times.length; i += 1) hunt.times[i] = Math.max(now, hunt.times[i]! - steps * MANHUNT_STEP_MS);
    // Entries stay in order.
    for (let i = at + 2; i < hunt.times.length; i += 1) hunt.times[i] = Math.max(hunt.times[i]!, hunt.times[i - 1]!);
}

/** Over the border, he is gone. Returns the same hunt when nothing changed. A fight in progress may finish. */
export function manhuntTimedOut(input: Manhunt, now: number): Manhunt {
    if (input.status !== 'hunting' || now < manhuntEscapesAt(input) || input.fightUntil > now) return input;
    const hunt = copy(input);
    hunt.status = 'escaped';
    hunt.endedAt = now;
    say(hunt, `${hunt.name} is over the border and gone.`);
    return hunt;
}

/** The server has seen the hunter standing in a sector. Returns the same hunt when it is where they already were. */
export function manhuntSeen(input: Manhunt, sector: number, now: number): Manhunt {
    if (input.status !== 'hunting' || input.seen?.sector === sector) return input;
    const hunt = copy(input);
    hunt.seen = { sector, since: now };
    return hunt;
}

export type ManhuntTrack = { sector: number; values: number[] };

/**
 * The tracks leaving the `index`th sector of his road: his own, and up to two
 * other travellers'. Another traveller's track matches his notice in more
 * things the further the hunt goes, but never in all four.
 */
export function manhuntTracks(hunt: Manhunt, index: number): ManhuntTrack[] {
    const here = hunt.path[index]!, onward = hunt.path[index + 1];
    if (onward === undefined) return [];
    const roll = (salt: string) => merchantHash(`${hunt.key ?? hunt.id}:sign:${index}:${salt}`);
    const others = merchantNeighbours(here).filter((sector) => sector !== onward && sector !== hunt.path[index - 1])
        .sort((a, b) => roll(`order:${a}`) - roll(`order:${b}`)).slice(0, 2);
    const alike = Math.min(TRAITS - 1, 1 + Math.floor(index / 2));
    const tracks: ManhuntTrack[] = [{ sector: onward, values: [...hunt.profile] }];
    for (const sector of others) {
        // The traits this traveller shares with him: the `alike` lowest-rolled ones.
        const order = MANHUNT_TRAITS.map((_, trait) => trait).sort((a, b) => roll(`like:${sector}:${a}`) - roll(`like:${sector}:${b}`));
        const shared = new Set(order.slice(0, alike));
        tracks.push({ sector, values: hunt.profile.map((value, trait) => shared.has(trait) ? value : (value + 1 + roll(`off:${sector}:${trait}`) % 2) % 3) });
    }
    return tracks.sort((a, b) => a.sector - b.sector);
}

/** The two things plain at a glance on the `index`th sign. */
export function manhuntGlance(hunt: Manhunt, index: number): number[] {
    return MANHUNT_TRAITS.map((_, trait) => trait).sort((a, b) => merchantHash(`${hunt.key ?? hunt.id}:glance:${index}:${a}`) - merchantHash(`${hunt.key ?? hunt.id}:glance:${index}:${b}`)).slice(0, 2).sort();
}

const busy = (hunt: Manhunt, now: number): string | null => hunt.status !== 'hunting' ? 'This hunt is over.' : hunt.fightUntil > now ? 'Finish your fight first.' : null;

/** Search the sector the hunter is standing in for his trail. */
export function manhuntSearch(input: Manhunt, sector: number, now: number): ManhuntResult {
    const no = busy(input, now);
    if (no) return refuse(no);
    const at = manhuntIndex(input, now);
    const index = input.path.indexOf(sector);
    if (index === at) return refuse('He is here. Confront him.');
    if (index >= 0 && index < at) {
        if (input.found[index] !== undefined) return { ok: true, hunt: input };
        const hunt = copy(input);
        hunt.found[index] = 0;
        say(hunt, `You find his trail in sector ${sector}.`);
        return { ok: true, hunt };
    }
    if (input.cold.includes(sector)) return { ok: true, hunt: input };
    const hunt = copy(input);
    hunt.cold.push(sector);
    hunt.wrongReads += 1;
    gain(hunt, MANHUNT_COLD_STEPS, now);
    say(hunt, `No sign of him in sector ${sector}. The search cost you time, and he gains ground.`);
    return { ok: true, hunt };
}

/** Study the sign in this sector: it shows everything once the study is done. */
export function manhuntStudy(input: Manhunt, sector: number, now: number): ManhuntResult {
    const no = busy(input, now);
    if (no) return refuse(no);
    const index = input.path.indexOf(sector);
    if (index < 0 || input.found[index] === undefined) return refuse('There is no sign here to study.');
    if (input.found[index]) return refuse('You have already studied this sign.');
    const hunt = copy(input);
    hunt.found[index] = now + MANHUNT_STUDY_MS;
    return { ok: true, hunt };
}

/** How a fight started now, in this sector, would open. Null when he is not here. */
export function manhuntOpeningAt(hunt: Manhunt, sector: number, now: number): ManhuntOpening | null {
    const at = manhuntIndex(hunt, now);
    if (hunt.status !== 'hunting' || hunt.path[at] !== sector) return null;
    // Waiting for him: the hunter watched him set out for this sector, and the server saw them here before he walked in.
    if (hunt.shadow === at && hunt.seen?.sector === sector && hunt.seen.since < hunt.times[at]!) return 'ambush';
    return hunt.wrongReads === 0 && hunt.losses === 0 ? 'cornered' : 'alert';
}

/** Hold back and watch which road he is about to take. Only a hunter he has not noticed can. */
export function manhuntWatch(input: Manhunt, sector: number, now: number): ManhuntResult {
    const no = busy(input, now);
    if (no) return refuse(no);
    const at = manhuntIndex(input, now);
    if (input.path[at] !== sector) return refuse('He is not here.');
    if (input.wrongReads > 0 || input.losses > 0) return refuse('He keeps looking over his shoulder. You cannot follow him unseen.');
    if (at >= input.path.length - 1) return refuse('He is at the border. Take him now.');
    if (input.shadow === at + 1) return { ok: true, hunt: input };
    const hunt = copy(input);
    hunt.shadow = at + 1;
    say(hunt, `You watch ${hunt.name} make ready to leave for sector ${hunt.path[at + 1]}.`);
    return { ok: true, hunt };
}

/** The fight ids the server seals: `hunt-<hunt id>:<fights lost so far>`. */
export const manhuntFightSource = (hunt: Manhunt): string => `hunt-${hunt.id}:${hunt.losses}`;
export function parseManhuntFightSource(sourceId: string): { id: string; attempt: number } | null {
    const match = /^hunt-([A-Za-z0-9]{6,40}):(\d{1,2})$/.exec(sourceId);
    return match ? { id: match[1]!, attempt: Number(match[2]) } : null;
}

/** The hunter confronts him. */
export function manhuntFightStarted(input: Manhunt, sector: number, attempt: number, now: number): ManhuntResult {
    const no = busy(input, now);
    if (no) return refuse(no);
    if (attempt !== input.losses) return refuse('That fight is over.');
    const opening = manhuntOpeningAt(input, sector, now);
    if (!opening) return refuse('He is not here.');
    const hunt = copy(input);
    hunt.fightUntil = now + MANHUNT_FIGHT_MS;
    hunt.opening = opening;
    return { ok: true, hunt };
}

/** A fight the server has settled. Returns the same hunt when it is not this hunt's fight. */
export function manhuntFightSettled(input: Manhunt, attempt: number, won: boolean, now: number): Manhunt {
    if (input.status !== 'hunting' || !input.fightUntil || attempt !== input.losses) return input;
    const hunt = copy(input);
    hunt.fightUntil = 0;
    if (won) {
        hunt.status = 'caught';
        hunt.endedAt = now;
        say(hunt, `You bring ${hunt.name} down.`);
        return hunt;
    }
    hunt.losses += 1;
    hunt.opening = null;
    // He runs from where he stood: the hunter is no longer waiting ahead of him.
    hunt.seen = null;
    hunt.shadow = null;
    gain(hunt, MANHUNT_LOSS_STEPS, now);
    say(hunt, `${hunt.name} beats you and runs. He gains ground.`);
    return hunt;
}

export function manhuntAbandon(input: Manhunt, now: number): ManhuntResult {
    const no = busy(input, now);
    if (no) return refuse(no);
    const hunt = copy(input);
    hunt.status = 'abandoned';
    hunt.endedAt = now;
    say(hunt, 'You gave up the hunt.');
    return { ok: true, hunt };
}

// ─── pay and the view ───────────────────────────────────────────────────────

/** Ryō for a catch. `fullRyo` is the server's Ryō for a clean catch at the hunter's level. */
export const manhuntRyo = (opening: ManhuntOpening, fullRyo: number): number => Math.max(0, Math.round(fullRyo * MANHUNT_OPENINGS[opening].pay));

/** A Bone Charm for a man caught cornered or from ambush (owner ruling 2026-12-25). */
export const MANHUNT_CLEAN_CHARMS = 1;
export const manhuntCharms = (opening: ManhuntOpening): number => (opening === 'alert' ? 0 : MANHUNT_CLEAN_CHARMS);

export type ManhuntPaid = { ryo: number; boneCharms: number; items: Array<{ itemId: string; name: string; count: number }> };

export type ManhuntSignView = {
    /** Minutes since he left this sector. */
    agoMin: number;
    studied: boolean;
    /** Time left on a study in progress, or 0. */
    studyInMs: number;
    roads: Array<{ sector: number; marks: Array<{ label: string; text: string }> }>;
};

export type ManhuntView = {
    id: string;
    status: ManhuntStatus;
    name: string;
    /** The wanted notice: what his tracks will show. */
    notice: Array<{ label: string; text: string }>;
    lastSeen: number;
    /** Time until he is over the border. */
    escapesInMs: number;
    wrongReads: number;
    losses: number;
    /** What the hunter's own sector holds. */
    here: { sector: number; kind: 'target'; opening: ManhuntOpening; sourceId: string; fighting: boolean; canWatch: boolean; atBorder: boolean }
        | { sector: number; kind: 'sign'; sign: ManhuntSignView }
        | { sector: number; kind: 'cold' } | { sector: number; kind: 'unsearched' } | null;
    /** Ryō for each way of catching him. */
    pay: Record<ManhuntOpening, number>;
    /** Set once the hunter has watched him: the sector he is setting out for, and how long until he walks into it. */
    shadow: { sector: number; arrivesInMs: number } | null;
    opening: ManhuntOpening | null;
    log: string[];
    paid: ManhuntPaid | null;
};

/** The hunt as the hunter sees it from `sector` (null when the server cannot place them). Nothing here says where he is unless they are standing there. */
export function manhuntView(hunt: Manhunt, sector: number | null, fullRyo: number, now: number, paid: ManhuntPaid | null = null): ManhuntView {
    let here: ManhuntView['here'] = null;
    if (sector !== null && hunt.status === 'hunting') {
        const at = manhuntIndex(hunt, now), index = hunt.path.indexOf(sector);
        const opening = manhuntOpeningAt(hunt, sector, now);
        if (opening) here = { sector, kind: 'target', opening, sourceId: manhuntFightSource(hunt), fighting: hunt.fightUntil > now,
            canWatch: hunt.wrongReads === 0 && hunt.losses === 0 && at < hunt.path.length - 1 && hunt.shadow !== at + 1, atBorder: at >= hunt.path.length - 1 };
        else if (index >= 0 && index < at && hunt.found[index] !== undefined) {
            const until = hunt.found[index]!, studied = until > 0 && until <= now;
            const shown = studied ? MANHUNT_TRAITS.map((_, trait) => trait) : manhuntGlance(hunt, index);
            here = { sector, kind: 'sign', sign: {
                agoMin: Math.max(0, Math.floor((now - hunt.times[index + 1]!) / 60_000)), studied, studyInMs: until > now ? until - now : 0,
                roads: manhuntTracks(hunt, index).map((track) => ({ sector: track.sector, marks: shown.map((trait) => ({ label: MANHUNT_TRAITS[trait]!.label, text: MANHUNT_TRAITS[trait]!.values[track.values[trait]!]!.track })) })),
            } };
        } else here = { sector, kind: hunt.cold.includes(sector) ? 'cold' : 'unsearched' };
    }
    return {
        id: hunt.id, status: hunt.status, name: hunt.name,
        notice: MANHUNT_TRAITS.map((trait, index) => ({ label: trait.label, text: trait.values[hunt.profile[index]!]!.notice })),
        lastSeen: hunt.path[0]!, escapesInMs: Math.max(0, manhuntEscapesAt(hunt) - now),
        wrongReads: hunt.wrongReads, losses: hunt.losses, here,
        pay: { ambush: manhuntRyo('ambush', fullRyo), cornered: manhuntRyo('cornered', fullRyo), alert: manhuntRyo('alert', fullRyo) },
        shadow: hunt.status === 'hunting' && hunt.shadow !== null && hunt.times[hunt.shadow]! > now ? { sector: hunt.path[hunt.shadow]!, arrivesInMs: hunt.times[hunt.shadow]! - now } : null,
        opening: hunt.opening, log: hunt.log.slice(-4), paid,
    };
}
