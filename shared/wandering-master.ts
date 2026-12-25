/*
 * The Wandering Master: a world event for every village at once.
 *
 * An old master walks the roads and duels anyone who asks. He stands in one
 * wild sector at a time and moves on along the roads. Every player has their
 * own bout with him, in three parts:
 *
 *   The road   A fight. His health carries: a lost fight leaves him as hurt as
 *              the player left him. Worn down to the halt, he sits.
 *   The halt   He will not go on until the player beats him at his table, at
 *              cards or with companions, whichever they choose. At one of the
 *              two he is strong: that match is harder, and losing it wears him
 *              down further and costs him his last form. The other is easier
 *              and settles less. A match lost gives him health back.
 *   The end    The last fight, on the health he has left and with the forms he
 *              has left.
 *   The pay    Once per player per master, by which table settled it and by how
 *              many fights and matches were lost on the way.
 *
 * This file is the rules: pure, no storage and no clock of its own, safe to
 * import on the client. api/world/_wandering-master.ts holds the rows, checks
 * where a player really is, opens and reads the three kinds of match, and pays.
 */
import type { BossPhaseDef, BossTransformationPlan } from './boss-transformations.js';
import { merchantNeighbours, merchantWalks } from './merchant-run.js';
import { MAX_WILD_SECTOR, VILLAGE_OUTSKIRTS } from './sector-geo.js';

// EVERY NUMBER BELOW IS A PLACEHOLDER that needs the owner's ruling.
/** How long a master walks the roads before he goes home. */
export const MASTER_OPEN_MS = 48 * 60 * 60_000;
/** How long he stays in one sector before he moves on. */
export const MASTER_MOVE_MS = 30 * 60_000;
/** Fights one player may start with him in a day (UTC). */
export const MASTER_FIGHTS_PER_DAY = 5;
/** Matches one player may start at his table in a day (UTC). */
export const MASTER_MATCHES_PER_DAY = 4;
/** The share of his full health at which he calls the halt. */
export const MASTER_HALT_SHARE = 0.5;
/** A fight never opens with less than this share of his full health, so the end of a part is still a fight. */
export const MASTER_MIN_OPENING = 0.1;
/** What losing at his strong table takes off him, as a share of his full health. It also costs him his last form. */
export const MASTER_STRONG_TABLE_WEAR = 0.2;
/** What losing at his weak table takes off him. He keeps every form. */
export const MASTER_WEAK_TABLE_WEAR = 0.05;
/** The health a match he wins gives him back, and the most he can sit there with. */
export const MASTER_TABLE_HEAL = 0.1;
export const MASTER_TABLE_HEAL_CAP = 0.7;
/** Levels above the player he fights at. */
export const MASTER_LEVEL_OFFSET = 1;
/** What he adds to each stat on the road, and in the last fight. */
export const MASTER_ROAD_STAT_BONUS = 4;
export const MASTER_LAST_STAT_BONUS = 6;
/** A started fight counts as lost, with nothing carried, if no result arrives in this time. */
export const MASTER_FIGHT_MS = 30 * 60_000;
/** A match left unfinished this long counts as lost. */
export const MASTER_MATCH_MS = 40 * 60_000;
/** The full pay, as a share of the day's login purse of Ryō for the player's level. */
export const MASTER_RYO_SHARE = 2.25; // raised by half, owner ruling 2026-12-25
/** The share of the full pay for beating him after his weak table, and after his strong one. */
export const MASTER_PAY_WEAK = 0.7;
export const MASTER_PAY_STRONG = 1;
/** Taken off that share for each fight or match lost, and the least a win ever pays. */
export const MASTER_PAY_PER_LOSS = 0.05;
export const MASTER_PAY_FLOOR = 0.4;
/** Resource draws for a player who earned the full pay. */
export const MASTER_RESOURCE_DRAWS = 6;
/** How hard each table is played: the game's own card difficulty and companion team tier. */
export const MASTER_TABLE_LEVELS = {
    strong: { cards: 'hard', pets: 'champion' },
    weak: { cards: 'easy', pets: 'scrapper' },
} as const;
/** His forms in the last fight. */
export const MASTER_FORM_TUNING = {
    /** A stance takes less from most attacks, more from the two named kinds. */
    stance: { taken: 0.85, weak: 1.3 },
    /** Gathers a strike every few rounds; a share of his health, or a stun, breaks it and staggers him. */
    charge: { damagePct: 9, breakPct: 5, everyRounds: 3, stagger: 1.3 },
    /** Hits harder and loses a share of his own health at the end of each of his turns. */
    burn: { dealt: 1.25, burnPct: 2 },
    /** The share of that fight's health at which each form begins. */
    firstAtHpPct: 75, lastAtHpPct: 35,
} as const;

// ─── the masters ────────────────────────────────────────────────────────────

export const MASTER_TABLES = ['cards', 'pets'] as const;
export type MasterTable = (typeof MASTER_TABLES)[number];
export const isMasterTable = (value: unknown): value is MasterTable => typeof value === 'string' && (MASTER_TABLES as readonly string[]).includes(value);

export const MASTER_IDS = ['genzo', 'rokuro', 'toma'] as const;
export type MasterId = (typeof MASTER_IDS)[number];
export const isMasterId = (value: unknown): value is MasterId => typeof value === 'string' && (MASTER_IDS as readonly string[]).includes(value);

type MasterStyle = {
    name: string; short: string;
    /** The table he is strong at. Never in a view: a player reads the hints. */
    strong: MasterTable;
    /** The built-in fighter he is made from. */
    archetype: 'bruiser' | 'burst' | 'defender';
    /** How he fights, in one sentence. */
    style: string;
    greeting: string;
    hints: Record<MasterTable, string>;
    /** What he says when he sits down. */
    halt: string;
};

export const MASTERS: Readonly<Record<MasterId, MasterStyle>> = {
    genzo: {
        name: 'Genzo of the Long Road', short: 'Genzo', strong: 'cards', archetype: 'defender',
        style: 'He gives ground slowly, lets you tire, and answers once.',
        greeting: 'You want a bout? Good. My knees hurt less when I am hitting someone.',
        halt: 'Stop there. My back needs a rest, and so does your pride. Sit with me and beat me at something else first.',
        hints: { cards: 'The corners of his deck are worn round, and he shuffles it without looking.', pets: 'His four companions are asleep in the grass. He has to look twice to find the last one.' },
    },
    rokuro: {
        name: 'Rokuro Ash-Hand', short: 'Rokuro', strong: 'pets', archetype: 'burst',
        style: 'He strikes first, strikes fast, and burns himself out doing it.',
        greeting: 'Come on, then. I have three villages to walk to and I would like to be tired when I get there.',
        halt: 'Enough! I can hear my own heart. Sit down. You will beat me at something else before I stand up again.',
        hints: { cards: 'His deck still has the card maker\'s paper band around it.', pets: 'Four companions sit in a line behind him. None of them has looked away from you.' },
    },
    toma: {
        name: 'Toma Threebridges', short: 'Toma', strong: 'cards', archetype: 'bruiser',
        style: 'He walks straight at you and saves everything for one heavy blow.',
        greeting: 'I held three bridges in my time. You look like you could cross one. Show me.',
        halt: 'That will do for now. I am old, and I am not losing on an empty stomach. Beat me at my own fire and we will finish it.',
        hints: { cards: 'He is already talking about the hand you have not drawn yet.', pets: 'He calls his companions by the wrong names, and they let him.' },
    },
};

/** Which of a master's tables is his strong one. */
export const masterStrongAt = (who: MasterId, table: MasterTable): boolean => MASTERS[who].strong === table;

// ─── the shared row ─────────────────────────────────────────────────────────

export type MasterStatus = 'walking' | 'gone' | 'stopped';
export type WanderingMaster = {
    version: 1; id: string; who: MasterId; status: MasterStatus; sector: number;
    /** The sector he came from, so he does not walk straight back. */
    from: number | null;
    /**
     * Drawn at random when he sets out and never sent to anyone. Where he goes
     * next, and the seed of every companion match, are made from it on the
     * server. This file ships to the browser and his id is public, so neither
     * could be kept from a player otherwise.
     */
    secret: string;
    startedAt: number; endsAt: number; endedAt: number | null;
    moveMs: number; nextMoveAt: number; hops: number;
};

/** Where he can stand: open wild land on a road to more of it, not a village gate and not Central. */
export const MASTER_SECTORS: readonly number[] = (() => {
    const gates = new Set(Object.values(VILLAGE_OUTSKIRTS));
    const open = (sector: number) => merchantWalks(sector) && !gates.has(sector);
    const out: number[] = [];
    for (let sector = 1; sector <= MAX_WILD_SECTOR; sector += 1) if (open(sector) && merchantNeighbours(sector).some(open)) out.push(sector);
    return out;
})();
const STANDS = new Set(MASTER_SECTORS);
export const masterRoads = (sector: number): number[] => merchantNeighbours(sector).filter((next) => STANDS.has(next));

/** A whole number below `count`, for the `n`th thing drawn. Only the server has one that means anything. */
export type MasterDraw = (what: string, count: number) => number;

export function newWanderingMaster(input: { id: string; secret: string; now: number; draw: MasterDraw; who?: unknown; sector?: unknown; openMs?: unknown; moveMs?: unknown }): WanderingMaster | null {
    if (!MASTER_SECTORS.length || !/^[a-f0-9]{32}$/.test(input.secret)) return null;
    if (input.who != null && !isMasterId(input.who)) return null;
    if (input.sector != null && !STANDS.has(Number(input.sector))) return null;
    const within = (value: unknown, usual: number, least: number, most: number) => {
        const asked = Math.floor(Number(value));
        return Number.isFinite(asked) && asked > 0 ? Math.min(most, Math.max(least, asked)) : usual;
    };
    const openMs = within(input.openMs, MASTER_OPEN_MS, 60_000, 4 * MASTER_OPEN_MS);
    const moveMs = within(input.moveMs, MASTER_MOVE_MS, 60_000, 4 * MASTER_OPEN_MS);
    return {
        version: 1, id: input.id, status: 'walking', secret: input.secret, from: null, hops: 0, moveMs,
        who: isMasterId(input.who) ? input.who : MASTER_IDS[input.draw('who', MASTER_IDS.length)]!,
        sector: input.sector != null ? Number(input.sector) : MASTER_SECTORS[input.draw('start', MASTER_SECTORS.length)]!,
        startedAt: input.now, endsAt: input.now + openMs, endedAt: null, nextMoveAt: input.now + moveMs,
    };
}

/** Bring him up to now: every road he has walked since, and home when his time is up. Returns the same row when nothing changed. */
export function masterWalked(input: WanderingMaster, now: number, draw: MasterDraw): WanderingMaster {
    if (input.status !== 'walking') return input;
    let master = input;
    while (master.nextMoveAt <= now && master.nextMoveAt < master.endsAt) {
        const roads = masterRoads(master.sector);
        const onward = roads.filter((sector) => sector !== master.from);
        const choices = onward.length ? onward : roads;
        const hops = master.hops + 1;
        const sector = choices.length ? choices[draw(`road:${hops}`, choices.length)]! : master.sector;
        master = { ...master, from: master.sector, sector, hops, nextMoveAt: master.nextMoveAt + master.moveMs };
    }
    return now >= master.endsAt ? { ...master, status: 'gone', endedAt: master.endsAt } : master;
}

// ─── one player's bout ──────────────────────────────────────────────────────

export type MasterStage = 'road' | 'halt' | 'last' | 'beaten';
export type MasterPaid = { ryo: number; items: Array<{ itemId: string; name: string; count: number }> };
export type MasterBout = {
    version: 1; masterId: string; who: MasterId; stage: MasterStage;
    /** His health in this bout, as a share of his full health. */
    share: number;
    /** What the player has used today. */
    day: string; fightsToday: number; matchesToday: number;
    /** The number of the next fight, or of the one under way. */
    fightNo: number;
    fight: { no: number; opening: number; until: number } | null;
    matchNo: number;
    /** The match under way. `id` is the game's own session for it. */
    match: { no: number; table: MasterTable; id: string; startedAt: number; until: number; /** The session was written, so a missing one was given up. */ opened?: true } | null;
    /** The table that settled the halt. */
    settled: MasterTable | null;
    fightsLost: number; matchesLost: number;
    paid: MasterPaid | null;
    proofs: string[]; log: string[];
};
export type MasterResult = { ok: true; bout: MasterBout } | { ok: false; error: string };

const refuse = (error: string): { ok: false; error: string } => ({ ok: false, error });
const round = (share: number) => Math.round(share * 10_000) / 10_000;
const pctOf = (share: number) => Math.max(1, Math.round(share * 100));
const told = (bout: MasterBout, text: string): string[] => [...bout.log, text].slice(-6);
export const masterDay = (now: number): string => new Date(now).toISOString().slice(0, 10);

export const newMasterBout = (master: Pick<WanderingMaster, 'id' | 'who'>, now: number): MasterBout => ({
    version: 1, masterId: master.id, who: master.who, stage: 'road', share: 1, day: masterDay(now), fightsToday: 0, matchesToday: 0,
    fightNo: 0, fight: null, matchNo: 0, match: null, settled: null, fightsLost: 0, matchesLost: 0, paid: null, proofs: [], log: [],
});

/** A new day's attempts, and a fight that never reported back. Returns the same bout when nothing changed. */
export function masterBoutSettle(input: MasterBout, now: number): MasterBout {
    let bout = input;
    if (bout.day !== masterDay(now)) bout = { ...bout, day: masterDay(now), fightsToday: 0, matchesToday: 0 };
    if (bout.fight && now >= bout.fight.until) {
        bout = { ...bout, fight: null, fightNo: bout.fight.no + 1, fightsLost: bout.fightsLost + 1, log: told(bout, `You never came back to finish that fight. ${MASTERS[bout.who].short} is as you last left him.`) };
    }
    return bout;
}

export const masterFightsLeft = (bout: MasterBout): number => Math.max(0, MASTER_FIGHTS_PER_DAY - bout.fightsToday);
export const masterMatchesLeft = (bout: MasterBout): number => Math.max(0, MASTER_MATCHES_PER_DAY - bout.matchesToday);

/** The share of his full health the next fight opens with. The road fight is only fought down to the halt. */
export const masterOpening = (bout: MasterBout): number =>
    round(Math.max(MASTER_MIN_OPENING, bout.stage === 'road' ? bout.share - MASTER_HALT_SHARE : bout.share));

export const masterFightSource = (masterId: string, no: number): string => `mast-${masterId}:${no}`;
export function parseMasterFightSource(sourceId: string): { id: string; no: number } | null {
    const found = /^mast-([a-z0-9]{6,32}):(\d{1,4})$/.exec(sourceId);
    return found ? { id: found[1]!, no: Number(found[2]) } : null;
}

/** Start a fight, or go back to the one under way, which is the same fight. */
export function masterFightStarted(bout: MasterBout, no: number, now: number): MasterResult {
    if (bout.stage === 'beaten') return refuse('You have already beaten him.');
    if (bout.stage === 'halt') return refuse('He will not fight until you have beaten him at his table.');
    if (bout.fight) return bout.fight.no === no ? { ok: true, bout } : refuse('That fight is over.');
    if (no !== bout.fightNo) return refuse('That fight is over.');
    if (masterFightsLeft(bout) <= 0) return refuse('He has had enough of you for today. Come back tomorrow.');
    return { ok: true, bout: { ...bout, fightsToday: bout.fightsToday + 1, fight: { no, opening: masterOpening(bout), until: now + MASTER_FIGHT_MS } } };
}

/**
 * A fight the server has settled. `left` is the share of that fight's own
 * health he ended it with. Returns the same bout when it is not the one under way.
 */
export function masterFightSettled(bout: MasterBout, no: number, won: boolean, left: number): MasterBout {
    if (!bout.fight || bout.fight.no !== no || (bout.stage !== 'road' && bout.stage !== 'last')) return bout;
    const { short } = MASTERS[bout.who];
    const next: MasterBout = { ...bout, fight: null, fightNo: no + 1 };
    if (won && bout.stage === 'road') return { ...next, stage: 'halt', share: MASTER_HALT_SHARE, log: told(bout, `${short} raised a hand, sat down and called a halt.`) };
    if (won) return { ...next, stage: 'beaten', share: 0, log: told(bout, `You beat ${short}. He bowed first.`) };
    // A result that cannot be read carries nothing. He never ends a fight healthier than he began it.
    const kept = Number.isFinite(left) ? Math.min(1, Math.max(0, left)) : 1;
    const floor = bout.stage === 'road' ? MASTER_HALT_SHARE : 0;
    const share = round(Math.min(bout.share, floor + bout.fight.opening * kept));
    return { ...next, share, fightsLost: bout.fightsLost + 1, log: told(bout, share < bout.share
        ? `You lost, and left ${short} with ${pctOf(share)}% of his health. He carries it into your next fight.`
        : `You lost, and ${short} was no worse for it.`) };
}

/** Sit down at a table. A match under way is the one returned. `id` names the session the server is about to open. */
export function masterMatchStarted(bout: MasterBout, table: MasterTable, id: string, now: number): MasterResult {
    if (bout.stage !== 'halt') return refuse(bout.stage === 'road' ? 'He has not called a halt yet. Fight him first.' : 'You have already settled that.');
    if (bout.match) return bout.match.table === table ? { ok: true, bout } : refuse('Finish the match you have begun first.');
    if (masterMatchesLeft(bout) <= 0) return refuse('He has put his things away for today. Come back tomorrow.');
    return { ok: true, bout: { ...bout, matchesToday: bout.matchesToday + 1, match: { no: bout.matchNo, table, id, startedAt: now, until: now + MASTER_MATCH_MS } } };
}

/** The match could not be opened: give the seat and the attempt back. */
export function masterMatchReleased(bout: MasterBout, id: string): MasterBout {
    if (bout.match?.id !== id) return bout;
    return { ...bout, match: null, matchesToday: Math.max(0, bout.matchesToday - 1) };
}

/** A match the server has read the end of. Returns the same bout when it is not the one under way. */
export function masterMatchSettled(bout: MasterBout, id: string, outcome: 'won' | 'lost' | 'draw'): MasterBout {
    if (bout.stage !== 'halt' || bout.match?.id !== id) return bout;
    const { short } = MASTERS[bout.who];
    const { table } = bout.match;
    const next: MasterBout = { ...bout, match: null, matchNo: bout.match.no + 1 };
    if (outcome === 'won') {
        const strong = masterStrongAt(bout.who, table);
        const share = round(Math.max(MASTER_MIN_OPENING, bout.share - (strong ? MASTER_STRONG_TABLE_WEAR : MASTER_WEAK_TABLE_WEAR)));
        return { ...next, stage: 'last', settled: table, share, log: told(bout, strong
            ? `You beat ${short} at the thing he does best. He gets up slowly, and he has nothing held back.`
            : `You beat ${short} at a thing he does not mind losing. He gets up almost as fresh as he sat down.`) };
    }
    if (outcome === 'draw') return { ...next, log: told(bout, `Neither of you won. ${short} is still sitting.`) };
    const share = round(Math.max(bout.share, Math.min(MASTER_TABLE_HEAL_CAP, bout.share + MASTER_TABLE_HEAL)));
    return { ...next, share, matchesLost: bout.matchesLost + 1, log: told(bout, share > bout.share
        ? `${short} won the match and enjoyed the rest. He is back to ${pctOf(share)}% of his health.`
        : `${short} won the match. He is as rested as he will get.`) };
}

// ─── how he fights ──────────────────────────────────────────────────────────

const pct = (multiplier: number) => `${Math.round(Math.abs(multiplier - 1) * 100)}%`;
const TUNE = MASTER_FORM_TUNING;

type FormBody = Omit<BossPhaseDef, 'atHpPct' | 'cutscene'> & { line: string };
const stance = (name: string, form: string, id: string, aura: BossPhaseDef['aura'], weakness: [string, string], line: string): FormBody => ({
    id, formName: form, aura, line, damageTakenMult: TUNE.stance.taken,
    summary: `${name} sets his feet and takes ${pct(TUNE.stance.taken)} less damage. ${weakness[0]} and ${weakness[1]} techniques get past his guard.`,
    mechanic: { kind: 'guard-stance', name: form, weakness, weaknessMult: TUNE.stance.weak, tell: `His guard turns most attacks aside. ${weakness[0]} and ${weakness[1]} techniques hit him ${pct(TUNE.stance.weak)} harder.` },
});
const charge = (name: string, form: string, id: string, aura: BossPhaseDef['aura'], line: string): FormBody => ({
    id, formName: form, aura, line,
    summary: `${name} begins to wind up one heavy blow, and does it again every ${TUNE.charge.everyRounds} rounds.`,
    mechanic: {
        kind: 'charged-strike', name: form, damagePct: TUNE.charge.damagePct, breakPct: TUNE.charge.breakPct, everyRounds: TUNE.charge.everyRounds, staggerDamageTakenMult: TUNE.charge.stagger,
        tell: `Every ${TUNE.charge.everyRounds} rounds he winds up a blow worth ${TUNE.charge.damagePct}% of your health. Deal ${TUNE.charge.breakPct}% of his health before his next turn, or land a stun, and it breaks and leaves him staggered.`,
    },
});
const burn = (name: string, form: string, id: string, aura: BossPhaseDef['aura'], line: string): FormBody => ({
    id, formName: form, aura, line, damageMult: TUNE.burn.dealt,
    summary: `${name} stops saving his strength. His strikes land ${pct(TUNE.burn.dealt)} harder, and it costs him ${TUNE.burn.burnPct}% of his health every turn.`,
    mechanic: { kind: 'limit-burn', name: form, burnPct: TUNE.burn.burnPct, tell: `He cannot keep this up. It costs him ${TUNE.burn.burnPct}% of his health at the end of every turn.` },
});

/** Each master's two forms: the one he always has, and the last one, which his strong table can cost him. */
const FORMS: Readonly<Record<MasterId, readonly [FormBody, FormBody]>> = {
    genzo: [
        stance('Genzo', 'Closed Gate', 'closed-gate', 'moon', ['Lightning', 'Genjutsu'], 'Now I will stand here, and you will come to me.'),
        charge('Genzo', 'One Answer', 'one-answer', 'storm', 'I have waited all day to give you this one.'),
    ],
    rokuro: [
        charge('Rokuro', 'Drawn Breath', 'drawn-breath', 'steam', 'Watch my hand. Everyone does, and it never helps them.'),
        burn('Rokuro', 'Ash Hand', 'ash-hand', 'flame', 'There it is. I had forgotten how warm this gets.'),
    ],
    toma: [
        stance('Toma', 'Third Bridge', 'third-bridge', 'obsidian', ['Water', 'Ninjutsu'], 'This is how I stood on the last bridge. Nobody crossed it.'),
        burn('Toma', 'No Way Back', 'no-way-back', 'tempest', 'I have cut the ropes behind me. Come and finish it.'),
    ],
};

/** What he says first in the last fight, by the table that settled the halt. */
function tableLine(who: MasterId, table: MasterTable): string {
    if (masterStrongAt(who, table)) return table === 'cards'
        ? 'Forty years I have carried that deck, and you beat it. I have nothing left to hide from you.'
        : 'You beat my companions, and they are better than I am. I have nothing left to hide from you.';
    return table === 'cards' ? 'So you can play cards. So can my neighbour\'s goat. Now I am rested.' : 'My companions were half asleep. I am not. Now I am rested.';
}

/** His forms in the last fight. Beaten at his strong table, he no longer has the last one. */
export function masterPlan(who: MasterId, settled: MasterTable): BossTransformationPlan {
    const strong = masterStrongAt(who, settled);
    const forms = strong ? FORMS[who].slice(0, 1) : [...FORMS[who]];
    return {
        id: `master-${who}-${settled}`,
        phases: forms.map(({ line, ...form }, index): BossPhaseDef => ({
            ...form, atHpPct: index === 0 ? TUNE.firstAtHpPct : TUNE.lastAtHpPct,
            cutscene: { speaker: MASTERS[who].short, lines: index === 0 ? [tableLine(who, settled), line] : [line] },
        })),
    };
}

export type MasterFightSpec = {
    name: string; archetype: MasterStyle['archetype']; levelOffset: number; statBonus: number;
    /** The share of his full health this fight opens with. */
    hpShare: number;
    stage: 'road' | 'last'; bossTransformation?: BossTransformationPlan;
};

/** The fight under way, as the server seals it. */
export function masterFightSpec(bout: MasterBout): MasterFightSpec {
    const { name, archetype } = MASTERS[bout.who];
    const last = bout.stage === 'last';
    return {
        name, archetype, levelOffset: MASTER_LEVEL_OFFSET, statBonus: last ? MASTER_LAST_STAT_BONUS : MASTER_ROAD_STAT_BONUS,
        hpShare: bout.fight?.opening ?? masterOpening(bout), stage: last ? 'last' : 'road',
        ...(last && bout.settled ? { bossTransformation: masterPlan(bout.who, bout.settled) } : {}),
    };
}

// ─── the pay ────────────────────────────────────────────────────────────────

/** The share of the full pay a win is worth after that table, on what this player has lost so far. */
export function masterPayShare(bout: Pick<MasterBout, 'who' | 'fightsLost' | 'matchesLost'>, strong: boolean): number {
    const share = (strong ? MASTER_PAY_STRONG : MASTER_PAY_WEAK) - MASTER_PAY_PER_LOSS * (bout.fightsLost + bout.matchesLost);
    return round(Math.max(MASTER_PAY_FLOOR, share));
}
export function masterReward(bout: MasterBout, fullRyo: number): { ryo: number; draws: number } {
    if (bout.stage !== 'beaten' || !bout.settled) return { ryo: 0, draws: 0 };
    const share = masterPayShare(bout, masterStrongAt(bout.who, bout.settled));
    return { ryo: Math.round(fullRyo * share), draws: Math.max(1, Math.round(MASTER_RESOURCE_DRAWS * share)) };
}

// ─── what a player sees ─────────────────────────────────────────────────────

export type MasterView = {
    id: string; status: MasterStatus; name: string; short: string; style: string; greeting: string; halt: string;
    sector: number; movesInMs: number; leftMs: number;
    /** The share of his health, out of 100, at which he calls the halt. */
    haltPct: number;
    me: {
        here: boolean; stage: MasterStage; healthPct: number;
        fightsLeft: number; matchesLeft: number; fightsLost: number; matchesLost: number;
        /** The next fight, or the one under way. Null at the halt and once he is beaten. */
        fight: { sourceId: string; underWay: boolean; openingPct: number; forms: string[] } | null;
        /** The two tables, while he sits. */
        tables: Array<{ table: MasterTable; hint: string }> | null;
        match: { id: string; table: MasterTable; leftMs: number } | null;
        settled: { table: MasterTable; strong: boolean } | null;
        /** The Ryō a win would pay now, by which table settles it. */
        ryoStrong: number; ryoWeak: number;
        paid: MasterPaid | null; log: string[];
    };
};

export function masterView(master: WanderingMaster, bout: MasterBout, viewer: { here: boolean; fullRyo: number }, now: number): MasterView {
    const { name, short, style, greeting, halt, hints } = MASTERS[master.who];
    const walking = master.status === 'walking';
    const fighting = walking && (bout.stage === 'road' || bout.stage === 'last');
    return {
        id: master.id, status: master.status, name, short, style, greeting, halt, sector: master.sector, haltPct: pctOf(MASTER_HALT_SHARE),
        movesInMs: walking ? Math.max(0, Math.min(master.nextMoveAt, master.endsAt) - now) : 0, leftMs: walking ? Math.max(0, master.endsAt - now) : 0,
        me: {
            here: viewer.here, stage: bout.stage, healthPct: bout.stage === 'beaten' ? 0 : pctOf(bout.share),
            fightsLeft: masterFightsLeft(bout), matchesLeft: masterMatchesLeft(bout), fightsLost: bout.fightsLost, matchesLost: bout.matchesLost,
            fight: fighting ? {
                sourceId: masterFightSource(master.id, bout.fight?.no ?? bout.fightNo), underWay: !!bout.fight, openingPct: pctOf(bout.fight?.opening ?? masterOpening(bout)),
                forms: masterFightSpec(bout).bossTransformation?.phases.map((phase) => phase.formName) ?? [],
            } : null,
            tables: walking && bout.stage === 'halt' ? MASTER_TABLES.map((table) => ({ table, hint: hints[table] })) : null,
            match: bout.match ? { id: bout.match.id, table: bout.match.table, leftMs: Math.max(0, bout.match.until - now) } : null,
            settled: bout.settled ? { table: bout.settled, strong: masterStrongAt(bout.who, bout.settled) } : null,
            ryoStrong: Math.round(viewer.fullRyo * masterPayShare(bout, true)), ryoWeak: Math.round(viewer.fullRyo * masterPayShare(bout, false)),
            paid: bout.paid, log: [...bout.log],
        },
    };
}
