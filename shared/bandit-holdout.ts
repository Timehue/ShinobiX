/*
 * The Bandit Holdout: a world event for every village at once.
 *
 * A bandit chief has fortified a stockade in one wild sector. It stands for a
 * day, and it falls for everyone once the chief has been beaten often enough.
 *
 *   Defences   Three of them, each with one plain effect on the assault:
 *              the watchtower adds two lookouts to the gate fight, the powder
 *              store gives the chief his final form, and the supply shed keeps
 *              the chief and his guards fed and at full health.
 *   Sabotage   Any player may slip into the cellars under the stockade (the
 *              same stealth board as the infiltration assignment) and carry out
 *              the ledger one defence is run from. Each ledger carried out
 *              counts against that defence for everyone, twice over when nobody
 *              saw the player. Enough of them and the defence falls.
 *   Assault    Any player may assault at any time: the gate guards, the
 *              lookouts while the tower stands, then the chief. Each fight is
 *              sealed from the holdout as it stands when that fight starts. A
 *              lost fight ends that player's assault.
 *   The pay    Once per player, when the holdout falls or its time runs out,
 *              by what that player did: ledgers carried out, fights won, and a
 *              bonus for beating the chief.
 *
 * This file is the rules: pure, no storage and no clock of its own, safe to
 * import on the client. api/world/_bandit-holdout.ts holds the rows, checks
 * where a player really is, and pays.
 */
import type { BossPhaseDef, BossTransformationPlan } from './boss-transformations.js';
import {
    INFIL_SENTRIES, infilAbandon, infilEnter, infilExtract, infilFightSettled, infilStep, infilThrow, infilTimedOut, infiltrationView, newInfiltration,
    type InfilResult, type Infiltration, type InfiltrationView,
} from './infiltration.js';
import { MERCHANT_VILLAGES, merchantHash, merchantWalks } from './merchant-run.js';
import { MAX_WILD_SECTOR, VILLAGE_OUTSKIRTS } from './sector-geo.js';

// EVERY NUMBER BELOW IS A PLACEHOLDER that needs the owner's ruling.
/** How long a holdout stands before its time runs out. */
export const HOLDOUT_OPEN_MS = 24 * 60 * 60_000;
/** Sabotage points a defence takes before it falls. */
export const HOLDOUT_SABOTAGE_NEEDED = 4;
/** Points for a ledger carried out when a sentry saw the player, or it came to a fight. */
export const HOLDOUT_SEEN_SABOTAGE = 1;
/** Points for a ledger carried out unseen. */
export const HOLDOUT_GHOST_SABOTAGE = 2;
/** Times one player may go into the cellars of one holdout. */
export const HOLDOUT_SNEAK_ATTEMPTS = 3;
/** How long a player beaten by a sentry is kept out of the cellars. */
export const HOLDOUT_SNEAK_LOCKOUT_MS = 15 * 60_000;
/** Guards at the gate, fought one after the other. */
export const HOLDOUT_GATE_GUARDS = 2;
/** Lookouts the watchtower adds to the gate fight while it stands. */
export const HOLDOUT_TOWER_LOOKOUTS = 2;
export const HOLDOUT_GUARD_STAT_BONUS = 3;
export const HOLDOUT_LOOKOUT_STAT_BONUS = 4;
export const HOLDOUT_BOSS_STAT_BONUS = 6;
/** The health a guard at the gate or on the tower has, as a share of a full body's: an assault is several fights in a row. */
export const HOLDOUT_GUARD_HP_SHARE = 0.6;
/** What the chief and every guard lose of their health once the supply shed has fallen. */
export const HOLDOUT_HUNGRY_HP_CUT = 0.25;
/** Levels above the player the lookouts and the chief fight at. */
export const HOLDOUT_LOOKOUT_LEVEL_OFFSET = 1;
export const HOLDOUT_BOSS_LEVEL_OFFSET = 2;
/** How long a player beaten in an assault waits before the next one. */
export const HOLDOUT_ASSAULT_COOLDOWN_MS = 10 * 60_000;
/** An assault left unfinished this long breaks off. */
export const HOLDOUT_ASSAULT_TIME_MS = 45 * 60_000;
/** A started assault fight counts as lost if no result arrives in this time. */
export const HOLDOUT_FIGHT_MS = 30 * 60_000;
/** Times the chief must be beaten, by anyone, before the holdout falls. */
export const HOLDOUT_BOSS_DEFEATS_NEEDED = 3;
/** The full pay, as a share of the day's login purse of Ryō for the player's level. */
export const HOLDOUT_RYO_SHARE = 2.25; // raised by half, owner ruling 2026-12-25
/** The share of the full pay for each sabotage point, and the most sabotage can earn. */
export const HOLDOUT_PAY_PER_SABOTAGE = 0.15;
export const HOLDOUT_PAY_SABOTAGE_CAP = 0.45;
/** The share of the full pay for each assault fight won, and the most they can earn. */
export const HOLDOUT_PAY_PER_STAGE = 0.05;
export const HOLDOUT_PAY_STAGE_CAP = 0.25;
/** The share of the full pay for beating the chief, once. */
export const HOLDOUT_PAY_BOSS = 0.3;
/** What is paid of a player's share when the time runs out with the holdout still standing. */
export const HOLDOUT_TIMEOUT_SHARE = 0.5;
/** Resource draws for a player who earned the full pay. */
export const HOLDOUT_RESOURCE_DRAWS = 6;
/** The chief's forms. The last one is the powder store's. */
export const HOLDOUT_FORM_TUNING = {
    /** Takes less from most attacks, more from Fire techniques and Taijutsu. */
    stance: { atHpPct: 66, taken: 0.85, weak: 1.3 },
    /** Gathers a strike every third round; a share of his health, or a stun, breaks it and staggers him. */
    charge: { atHpPct: 40, taken: 1.1, damagePct: 9, breakPct: 5, everyRounds: 3, stagger: 1.3 },
    /** Heals once, hits harder, and loses a share of his own health at the end of each of his turns. */
    fury: { atHpPct: 20, dealt: 1.3, healPct: 15, burnPct: 2 },
} as const;

export const HOLDOUT_BOSS_NAME = 'Kurogane, the Holdout Chief';
export const HOLDOUT_STAGE_NAMES = { gate: 'Stockade Gate Guard', lookout: 'Watchtower Lookout', boss: HOLDOUT_BOSS_NAME } as const;

export const HOLDOUT_DEFENCES = ['tower', 'powder', 'supply'] as const;
export type HoldoutDefenceId = (typeof HOLDOUT_DEFENCES)[number];
export const HOLDOUT_DEFENCE_NAMES: Readonly<Record<HoldoutDefenceId, string>> = { tower: 'Watchtower', powder: 'Powder store', supply: 'Supply shed' };
/** The ledger each defence is run from. Carrying it out of the cellars is the sabotage. */
export const HOLDOUT_LEDGERS: Readonly<Record<HoldoutDefenceId, string>> = { tower: 'watch roster', powder: 'powder tally', supply: 'supply tally' };
export const isHoldoutDefence = (value: unknown): value is HoldoutDefenceId => typeof value === 'string' && (HOLDOUT_DEFENCES as readonly string[]).includes(value);

export type HoldoutStatus = 'standing' | 'fallen' | 'expired' | 'stopped';
/** What one player has done against a holdout. Every number only ever grows. */
export type HoldoutTally = { sabotage: Record<HoldoutDefenceId, number>; jobs: number; stages: number; bossWins: number };
export type HoldoutPaid = { ryo: number; items: Array<{ itemId: string; name: string; count: number }> };

/** The one shared row. */
export type Holdout = {
    version: 1; id: string; status: HoldoutStatus; sector: number;
    /**
     * Drawn at random when the holdout is raised and never sent to anyone. What
     * a saboteur must not know before they go in (which room holds the key, and
     * where each sentry is on his round) is seeded from it, so nobody can work
     * that out from what they are shown: this file ships to the browser, and
     * the holdout's id is public.
     */
    secret: string;
    startedAt: number; endsAt: number; endedAt: number | null;
    /** When each defence fell, or null while it stands. */
    fallen: Record<HoldoutDefenceId, number | null>;
    tally: Record<string, HoldoutTally>;
    /** What each player was handed once it was over (all zero for one who earned nothing). */
    paid: Record<string, HoldoutPaid>;
    log: Array<{ at: number; text: string }>;
};

export type HoldoutStageKind = 'gate' | 'lookout' | 'boss';
/** One assault fight, as the server seals it. */
export type HoldoutStageSpec = {
    kind: HoldoutStageKind; name: string; statBonus: number; levelOffset: number;
    /** The share of a full body's health this foe opens with. */
    hpShare: number;
    loadout: 'bruiser' | 'burst' | 'boss'; challenge: boolean; forms: BossTransformationPlan | null;
};
export type HoldoutAssault = {
    no: number;
    /** Gate guards and lookouts beaten so far in this assault. */
    gate: number; lookouts: number;
    startedAt: number; expiresAt: number;
    /** The fight under way, sealed when it started. */
    fight: { index: number; spec: HoldoutStageSpec; until: number } | null;
};

/** One player's own row for one holdout. */
export type HoldoutPlayer = {
    version: 1; holdoutId: string;
    /** Times this player has gone into the cellars. */
    attempts: number; sneakLockedUntil: number;
    /**
     * The sabotage job under way, or the last one, for its result. `attempt` is
     * which of the player's attempts it is. The run's `id` only picks the
     * cellar's walls, which the browser draws; its `key` is the seed, and stays
     * on the server.
     */
    job: { defence: HoldoutDefenceId; attempt: number; run: Infiltration } | null;
    assaults: number; assault: HoldoutAssault | null; assaultLockedUntil: number;
    tally: HoldoutTally;
    proofs: string[];
    log: string[];
};
export type HoldoutPlayerResult = { ok: true; player: HoldoutPlayer } | { ok: false; error: string };

const refuse = (error: string): { ok: false; error: string } => ({ ok: false, error });
const minutes = (ms: number) => { const count = Math.max(1, Math.ceil(ms / 60_000)); return `${count} ${count === 1 ? 'minute' : 'minutes'}`; };
const emptyTally = (): HoldoutTally => ({ sabotage: { tower: 0, powder: 0, supply: 0 }, jobs: 0, stages: 0, bossWins: 0 });
const whole = (value: unknown) => Math.max(0, Math.floor(Number(value) || 0));

// ─── the holdout ────────────────────────────────────────────────────────────

/** Where a holdout can stand: open wild land with roads, not a village gate and not Central. */
export const HOLDOUT_SECTORS: readonly number[] = (() => {
    const gates = new Set(Object.values(VILLAGE_OUTSKIRTS));
    const out: number[] = [];
    for (let sector = 1; sector <= MAX_WILD_SECTOR; sector += 1) if (merchantWalks(sector) && !gates.has(sector)) out.push(sector);
    return out;
})();

export const holdoutSector = (id: string): number => HOLDOUT_SECTORS[merchantHash(`${id}:sector`) % HOLDOUT_SECTORS.length]!;

export function newHoldout(input: { id: string; secret: string; now: number; openMs?: unknown; sector?: unknown }): Holdout | null {
    if (!HOLDOUT_SECTORS.length || !/^[a-f0-9]{32}$/.test(input.secret)) return null;
    const asked = Math.floor(Number(input.sector));
    if (input.sector != null && !HOLDOUT_SECTORS.includes(asked)) return null;
    const open = Math.floor(Number(input.openMs));
    const openMs = Number.isFinite(open) && open > 0 ? Math.min(7 * HOLDOUT_OPEN_MS, Math.max(60_000, open)) : HOLDOUT_OPEN_MS;
    const sector = input.sector != null ? asked : holdoutSector(input.id);
    return {
        version: 1, id: input.id, status: 'standing', sector, secret: input.secret, startedAt: input.now, endsAt: input.now + openMs, endedAt: null,
        fallen: { tower: null, powder: null, supply: null }, tally: {}, paid: {},
        log: [{ at: input.now, text: `Bandits have raised a stockade in sector ${sector}.` }],
    };
}

/** Run out of time. Returns the same holdout when nothing changed. */
export function holdoutTimedOut(holdout: Holdout, now: number): Holdout {
    if (holdout.status !== 'standing' || now < holdout.endsAt) return holdout;
    return { ...holdout, status: 'expired', endedAt: holdout.endsAt, log: [...holdout.log, { at: holdout.endsAt, text: 'The bandits slipped away before the stockade could be taken.' }].slice(-12) };
}

export const holdoutPoints = (holdout: Holdout, defence: HoldoutDefenceId): number =>
    Object.values(holdout.tally).reduce((sum, tally) => sum + whole(tally.sabotage?.[defence]), 0);
export const holdoutStands = (holdout: Holdout, defence: HoldoutDefenceId): boolean => holdout.fallen[defence] === null;
export const holdoutBossDefeats = (holdout: Holdout): number => Object.values(holdout.tally).reduce((sum, tally) => sum + whole(tally.bossWins), 0);

const sameTally = (a: HoldoutTally, b: HoldoutTally) => a.jobs === b.jobs && a.stages === b.stages && a.bossWins === b.bossWins && HOLDOUT_DEFENCES.every((id) => a.sabotage[id] === b.sabotage[id]);

/**
 * Count what one player has done. Their numbers only grow, so the same tally
 * can be counted any number of times. A defence falls, and the holdout falls,
 * here. Returns the same holdout when nothing changed, and once it is over.
 */
export function holdoutCredit(input: Holdout, slug: string, tally: HoldoutTally, now: number): Holdout {
    if (input.status !== 'standing' || !slug) return input;
    const had = input.tally[slug] ?? emptyTally();
    const next: HoldoutTally = {
        sabotage: { tower: Math.max(had.sabotage.tower, whole(tally.sabotage?.tower)), powder: Math.max(had.sabotage.powder, whole(tally.sabotage?.powder)), supply: Math.max(had.sabotage.supply, whole(tally.sabotage?.supply)) },
        jobs: Math.max(had.jobs, whole(tally.jobs)), stages: Math.max(had.stages, whole(tally.stages)), bossWins: Math.max(had.bossWins, whole(tally.bossWins)),
    };
    if (sameTally(had, next)) return input;
    const holdout: Holdout = { ...input, tally: { ...input.tally, [slug]: next }, fallen: { ...input.fallen }, log: [...input.log] };
    for (const defence of HOLDOUT_DEFENCES) {
        if (holdout.fallen[defence] !== null || holdoutPoints(holdout, defence) < HOLDOUT_SABOTAGE_NEEDED) continue;
        holdout.fallen[defence] = now;
        holdout.log.push({ at: now, text: `The ${HOLDOUT_DEFENCE_NAMES[defence].toLowerCase()} has fallen to sabotage.` });
    }
    if (holdoutBossDefeats(holdout) >= HOLDOUT_BOSS_DEFEATS_NEEDED) {
        holdout.status = 'fallen';
        holdout.endedAt = now;
        holdout.log.push({ at: now, text: 'The chief is beaten for the last time. The stockade has fallen.' });
    }
    holdout.log = holdout.log.slice(-12);
    return holdout;
}

// ─── the assault ────────────────────────────────────────────────────────────

const pct = (multiplier: number) => `${Math.round(Math.abs(multiplier - 1) * 100)}%`;

/** The chief's forms. He keeps the last one only while the powder store stands. */
export function holdoutBossPlan(powderStands: boolean): BossTransformationPlan {
    const { stance, charge, fury } = HOLDOUT_FORM_TUNING;
    const phases: BossPhaseDef[] = [
        {
            id: 'stockade-guard', atHpPct: stance.atHpPct, formName: 'Stockade Guard', aura: 'obsidian',
            cutscene: { speaker: 'Kurogane', lines: ['You got through my gate. Nobody gets through me.', 'I built these walls with my own hands. I will hold them the same way.'] },
            summary: `Kurogane raises his pavise and gives no ground. He takes ${pct(stance.taken)} less damage, but Fire techniques and Taijutsu get past the shield.`,
            damageTakenMult: stance.taken,
            mechanic: { kind: 'guard-stance', name: 'Raised Pavise', weakness: ['Fire', 'Taijutsu'], weaknessMult: stance.weak, tell: `The shield turns most attacks aside. Fire techniques and Taijutsu hit him ${pct(stance.weak)} harder.` },
        },
        {
            id: 'breach-hammer', atHpPct: charge.atHpPct, formName: 'Breach Hammer', aura: 'tempest',
            cutscene: { speaker: 'Kurogane', lines: ['Enough hiding behind a shield.', 'This hammer opened three village gates. Stand still and it will open you.'] },
            summary: `Kurogane throws the shield down and takes ${pct(charge.taken)} more damage, and winds up the hammer for one heavy blow.`,
            damageTakenMult: charge.taken,
            mechanic: {
                kind: 'charged-strike', name: 'Gate Breaker', damagePct: charge.damagePct, breakPct: charge.breakPct, everyRounds: charge.everyRounds, staggerDamageTakenMult: charge.stagger,
                tell: `Every third round he winds up a blow worth ${charge.damagePct}% of your health. Deal ${charge.breakPct}% of his health before his next turn, or land a stun, and it breaks and leaves him staggered.`,
            },
        },
    ];
    if (powderStands) phases.push({
        id: 'powder-fury', atHpPct: fury.atHpPct, formName: 'Powder Fury', aura: 'flame',
        cutscene: { speaker: 'Kurogane', lines: ['Bring up the powder. All of it.', 'If this stockade burns, you burn inside it with me.'] },
        summary: `Kurogane lights the powder kegs around him. He recovers ${fury.healPct}% of his health and his strikes land ${pct(fury.dealt)} harder, and the fire costs him ${fury.burnPct}% of his health every turn.`,
        damageMult: fury.dealt, healPct: fury.healPct,
        mechanic: { kind: 'limit-burn', name: 'Burning Powder', burnPct: fury.burnPct, tell: `The fire burns him as well. It costs Kurogane ${fury.burnPct}% of his health at the end of every turn.` },
    });
    // Each form's body follows its id: a fallen powder store removes a form, so its place in the list says nothing.
    return { id: `holdout-chief-${powderStands ? 'powder' : 'spent'}`, phases: phases.map((phase) => ({ ...phase, sprite: `/combat-actors/forms/holdout-chief-${phase.id}.webp` })) };
}

/** One assault fight as the holdout stands now. */
export function holdoutStageSpec(holdout: Holdout, kind: HoldoutStageKind): HoldoutStageSpec {
    const fed = holdoutStands(holdout, 'supply') ? 1 : 1 - HOLDOUT_HUNGRY_HP_CUT;
    if (kind === 'gate') return { kind, name: HOLDOUT_STAGE_NAMES.gate, statBonus: HOLDOUT_GUARD_STAT_BONUS, levelOffset: 0, hpShare: HOLDOUT_GUARD_HP_SHARE * fed, loadout: 'bruiser', challenge: false, forms: null };
    if (kind === 'lookout') return { kind, name: HOLDOUT_STAGE_NAMES.lookout, statBonus: HOLDOUT_LOOKOUT_STAT_BONUS, levelOffset: HOLDOUT_LOOKOUT_LEVEL_OFFSET, hpShare: HOLDOUT_GUARD_HP_SHARE * fed, loadout: 'burst', challenge: false, forms: null };
    return { kind, name: HOLDOUT_STAGE_NAMES.boss, statBonus: HOLDOUT_BOSS_STAT_BONUS, levelOffset: HOLDOUT_BOSS_LEVEL_OFFSET, hpShare: fed, loadout: 'boss', challenge: true, forms: holdoutBossPlan(holdoutStands(holdout, 'powder')) };
}

/** The kinds of fight still ahead of an assault, in order, as the holdout stands now. */
export function holdoutStagesAhead(holdout: Holdout, done: Pick<HoldoutAssault, 'gate' | 'lookouts'> = { gate: 0, lookouts: 0 }): HoldoutStageKind[] {
    const gate = Math.max(0, HOLDOUT_GATE_GUARDS - done.gate);
    const lookouts = holdoutStands(holdout, 'tower') ? Math.max(0, HOLDOUT_TOWER_LOOKOUTS - done.lookouts) : 0;
    return [...Array<HoldoutStageKind>(gate).fill('gate'), ...Array<HoldoutStageKind>(lookouts).fill('lookout'), 'boss'];
}

/** The fight ids the server seals: `hold-<holdout id>:<assault>:<fights won in it>`. */
export const holdoutStageSource = (holdoutId: string, no: number, index: number): string => `hold-${holdoutId}:${no}:${index}`;
/** A cellar sentry's: `hsneak-<holdout id>:<which attempt>:<fights so far in it>`. Nothing of the job's seed is in it. */
export const holdoutSneakSource = (holdoutId: string, attempt: number, run: Pick<Infiltration, 'fights' | 'fightsLost'>): string => `hsneak-${holdoutId}:${attempt}:${run.fights + run.fightsLost}`;

export type HoldoutFightSource = { type: 'sneak'; id: string; job: number; fight: number } | { type: 'stage'; id: string; no: number; index: number };
export function parseHoldoutFightSource(sourceId: string): HoldoutFightSource | null {
    const sneak = /^hsneak-([a-z0-9]{6,32}):(\d{1,2}):(\d{1,2})$/.exec(sourceId);
    if (sneak) return { type: 'sneak', id: sneak[1]!, job: Number(sneak[2]), fight: Number(sneak[3]) };
    const stage = /^hold-([a-z0-9]{6,32}):(\d{1,3}):(\d)$/.exec(sourceId);
    return stage ? { type: 'stage', id: stage[1]!, no: Number(stage[2]), index: Number(stage[3]) } : null;
}

// ─── one player ─────────────────────────────────────────────────────────────

export function newHoldoutPlayer(holdoutId: string): HoldoutPlayer {
    return { version: 1, holdoutId, attempts: 0, sneakLockedUntil: 0, job: null, assaults: 0, assault: null, assaultLockedUntil: 0, tally: emptyTally(), proofs: [], log: [] };
}

const note = (player: HoldoutPlayer, text: string): void => { player.log = [...player.log, text].slice(-6); };
const jobLive = (player: HoldoutPlayer): boolean => !!player.job && (player.job.run.status === 'briefed' || player.job.run.status === 'inside' || player.job.run.status === 'fight');

/** What a job that has just moved means for the player. `before` is the job as it stood. */
function landed(player: HoldoutPlayer, before: Infiltration, now: number): void {
    const job = player.job!;
    const run = job.run;
    if (run.status === 'done' && before.status !== 'done') {
        const points = run.rating === 'ghost' ? HOLDOUT_GHOST_SABOTAGE : HOLDOUT_SEEN_SABOTAGE;
        player.tally = { ...player.tally, sabotage: { ...player.tally.sabotage, [job.defence]: player.tally.sabotage[job.defence] + points }, jobs: player.tally.jobs + 1 };
        note(player, run.rating === 'ghost'
            ? `You carried the ${HOLDOUT_LEDGERS[job.defence]} out unseen. It counts ${points} against the ${HOLDOUT_DEFENCE_NAMES[job.defence].toLowerCase()}.`
            : `You carried the ${HOLDOUT_LEDGERS[job.defence]} out. It counts ${points} against the ${HOLDOUT_DEFENCE_NAMES[job.defence].toLowerCase()}.`);
    }
    // Beaten by a sentry, or a fight that never reported back: the cellar is on alert for a while.
    if (run.status === 'failed' && before.status === 'fight') {
        player.sneakLockedUntil = now + HOLDOUT_SNEAK_LOCKOUT_MS;
        note(player, `A sentry beat you. The cellar is on alert for ${minutes(HOLDOUT_SNEAK_LOCKOUT_MS)}.`);
    } else if (run.status === 'failed' && before.status !== 'failed') {
        note(player, 'The sabotage came to nothing.');
    }
}

/**
 * Bring a player's row up to now: a job out of time, a fight that never
 * reported back, an assault left too long, and everything once the holdout is
 * over. Returns the same row when nothing changed.
 */
export function holdoutPlayerSettle(input: HoldoutPlayer, holdout: Holdout, now: number): HoldoutPlayer {
    let player = input;
    const fresh = () => { if (player === input) player = structuredClone(input); return player; };
    if (input.job && jobLive(input)) {
        const over = holdout.status !== 'standing';
        const timed = infilTimedOut(input.job.run, now);
        if (timed !== input.job.run) {
            const next = fresh();
            next.job = { ...input.job, run: timed };
            landed(next, input.job.run, now);
        } else if (over) {
            const next = fresh();
            next.job = { ...input.job, run: { ...structuredClone(input.job.run), status: 'abandoned', fight: null, endedAt: now } };
        }
    }
    if (input.assault) {
        const fight = input.assault.fight;
        if (fight && fight.until <= now) {
            const next = fresh();
            next.assault = null;
            next.assaultLockedUntil = now + HOLDOUT_ASSAULT_COOLDOWN_MS;
            note(next, `Your fight with the ${fight.spec.kind === 'boss' ? 'chief' : fight.spec.name} was never finished. Your assault is over.`);
        } else if (holdout.status !== 'standing' || (!fight && input.assault.expiresAt <= now)) {
            const next = fresh();
            next.assault = null;
            if (holdout.status === 'standing') note(next, 'You left the assault too long and it broke off.');
        }
    }
    return player;
}

export type HoldoutSneakAction = 'accept' | 'enter' | 'step' | 'throw' | 'extract' | 'abandon';

/** How many sets of cellar walls there are to draw from. The walls are no secret: the browser draws them. */
export const HOLDOUT_CELLAR_FLOORS = 64;
/**
 * A job's seed is 40 hex characters from the server. The first 32 are the
 * run's key: which room holds the key and where the sentries start come from
 * them, and they are never sent. The last 8 only pick the walls. The two parts
 * share nothing, so the walls' public name says nothing about the rest.
 */
const SEED = /^[a-f0-9]{40}$/;
/** The public name of a job's cellar walls: all the browser is told of the job, and all the walls depend on. */
export const holdoutCellarId = (seed: string): string => `holdout-cellar-${parseInt(seed.slice(32), 16) % HOLDOUT_CELLAR_FLOORS}`;
/** The part of a job's seed that stays on the server. */
export const holdoutCellarKey = (seed: string): string => seed.slice(0, 32);

/**
 * One thing a player does about the sabotage. `accept` names the defence and
 * carries the `seed` of the new job, which only the server can make (it comes
 * from the holdout's secret); a step's `dx` and `dy` are both zero for a wait.
 */
export function holdoutSneakAct(input: HoldoutPlayer, holdout: Holdout, action: HoldoutSneakAction, arg: { defence?: unknown; seed?: unknown; dx?: unknown; dy?: unknown }, now: number): HoldoutPlayerResult {
    if (action === 'accept') {
        if (holdout.status !== 'standing') return refuse('This holdout is no longer standing.');
        if (!isHoldoutDefence(arg.defence)) return refuse('Choose a defence to sabotage.');
        const defence = arg.defence;
        if (!holdoutStands(holdout, defence)) return refuse(`The ${HOLDOUT_DEFENCE_NAMES[defence].toLowerCase()} has already fallen.`);
        if (jobLive(input)) return refuse('You already have a sabotage under way.');
        if (input.assault) return refuse('Finish your assault first.');
        if (input.attempts >= HOLDOUT_SNEAK_ATTEMPTS) return refuse('You have used every attempt on this holdout.');
        if (now < input.sneakLockedUntil) return refuse(`The cellar is on alert. Try again in ${minutes(input.sneakLockedUntil - now)}.`);
        const seed = typeof arg.seed === 'string' && SEED.test(arg.seed) ? arg.seed : '';
        if (!seed) return refuse('There is no way into the cellars.');
        let made: Infiltration | null = null;
        // The cellars are built by the infiltration's own rules; only the board is borrowed, so any village will do to make it.
        for (const village of MERCHANT_VILLAGES) { made = newInfiltration({ id: holdoutCellarId(seed), village, now, key: holdoutCellarKey(seed) }); if (made) break; }
        if (!made) return refuse('There is no way into the cellars.');
        const run: Infiltration = { ...made, sector: holdout.sector, expiresAt: Math.min(made.expiresAt, holdout.endsAt),
            log: [`The ${HOLDOUT_LEDGERS[defence]} is in the cellar strongroom, and the key to it hangs in another room.`] };
        const player = structuredClone(input);
        player.job = { defence, attempt: input.attempts, run };
        return { ok: true, player };
    }
    const job = input.job;
    if (!job || !jobLive(input)) return refuse('You have no sabotage under way.');
    if (action !== 'abandon' && holdout.status !== 'standing') return refuse('This holdout is no longer standing.');
    const done: InfilResult = action === 'enter' ? infilEnter(job.run, now) : action === 'step' ? infilStep(job.run, Number(arg.dx), Number(arg.dy), now)
        : action === 'throw' ? infilThrow(job.run, Number(arg.dx), Number(arg.dy), now) : action === 'extract' ? infilExtract(job.run, now) : infilAbandon(job.run, now);
    if (!done.ok) return refuse(done.error);
    const player = structuredClone(input);
    player.job = { ...job, run: done.run };
    // Going in is what uses an attempt: a job looked at and left alone costs nothing.
    if (action === 'enter') player.attempts += 1;
    landed(player, job.run, now);
    return { ok: true, player };
}

/** A cellar fight the server has settled. Returns the same row when it is not this job's fight. */
export function holdoutSneakFightSettled(input: HoldoutPlayer, attempt: number, fight: number, won: boolean, now: number): HoldoutPlayer {
    const job = input.job;
    if (!job || job.attempt !== attempt) return input;
    const settled = infilFightSettled(job.run, fight, won, now);
    if (settled === job.run) return input;
    const player = structuredClone(input);
    player.job = { ...job, run: settled };
    landed(player, job.run, now);
    return player;
}

/** Begin an assault on the gate. */
export function holdoutAssaultStart(input: HoldoutPlayer, holdout: Holdout, now: number): HoldoutPlayerResult {
    if (holdout.status !== 'standing') return refuse('This holdout is no longer standing.');
    if (input.assault) return refuse('Your assault is already under way.');
    if (jobLive(input)) return refuse('Finish your sabotage first.');
    if (now < input.assaultLockedUntil) return refuse(`You were beaten back. You can assault again in ${minutes(input.assaultLockedUntil - now)}.`);
    const player = structuredClone(input);
    player.assaults += 1;
    player.assault = { no: player.assaults, gate: 0, lookouts: 0, startedAt: now, expiresAt: Math.min(now + HOLDOUT_ASSAULT_TIME_MS, holdout.endsAt), fight: null };
    note(player, 'You go at the stockade gate.');
    return { ok: true, player };
}

/**
 * The next fight of an assault starts: it is sealed here, from the holdout as
 * it stands now. Asking again for a fight already sealed hands back the same one.
 */
export function holdoutStageStarted(input: HoldoutPlayer, holdout: Holdout, no: number, index: number, now: number): { ok: true; player: HoldoutPlayer; spec: HoldoutStageSpec; total: number } | { ok: false; error: string } {
    if (holdout.status !== 'standing') return refuse('This holdout is no longer standing.');
    const assault = input.assault;
    if (!assault || assault.no !== no || index !== assault.gate + assault.lookouts) return refuse('That fight is not yours to start.');
    const total = index + holdoutStagesAhead(holdout, assault).length;
    if (assault.fight) return assault.fight.index === index ? { ok: true, player: input, spec: assault.fight.spec, total } : refuse('That fight is not yours to start.');
    const spec = holdoutStageSpec(holdout, holdoutStagesAhead(holdout, assault)[0]!);
    const player = structuredClone(input);
    player.assault!.fight = { index, spec, until: now + HOLDOUT_FIGHT_MS };
    return { ok: true, player, spec, total };
}

/** An assault fight the server has settled. Returns the same row when it is not the fight under way. */
export function holdoutStageSettled(input: HoldoutPlayer, no: number, index: number, won: boolean, now: number): HoldoutPlayer {
    const assault = input.assault;
    if (!assault || assault.no !== no || !assault.fight || assault.fight.index !== index) return input;
    const { spec } = assault.fight;
    const player = structuredClone(input);
    if (!won) {
        player.assault = null;
        player.assaultLockedUntil = now + HOLDOUT_ASSAULT_COOLDOWN_MS;
        note(player, `${spec.kind === 'boss' ? 'The chief' : `The ${spec.name}`} beat you back. You can assault again in ${minutes(HOLDOUT_ASSAULT_COOLDOWN_MS)}.`);
        return player;
    }
    player.tally = { ...player.tally, stages: player.tally.stages + 1, bossWins: player.tally.bossWins + (spec.kind === 'boss' ? 1 : 0) };
    if (spec.kind === 'boss') {
        player.assault = null;
        note(player, 'You beat the chief. He is carried back inside the stockade.');
        return player;
    }
    const next = player.assault!;
    next.fight = null;
    if (spec.kind === 'gate') next.gate += 1; else next.lookouts += 1;
    note(player, `The ${spec.name} is down.`);
    return player;
}

// ─── pay and the view ───────────────────────────────────────────────────────

export const holdoutSabotagePoints = (tally: HoldoutTally): number => HOLDOUT_DEFENCES.reduce((sum, id) => sum + whole(tally.sabotage?.[id]), 0);

/** A player's share of the full pay, 0 to 1, for a holdout that falls. */
export function holdoutShare(tally: HoldoutTally | undefined): number {
    if (!tally) return 0;
    const share = Math.min(HOLDOUT_PAY_SABOTAGE_CAP, holdoutSabotagePoints(tally) * HOLDOUT_PAY_PER_SABOTAGE)
        + Math.min(HOLDOUT_PAY_STAGE_CAP, whole(tally.stages) * HOLDOUT_PAY_PER_STAGE)
        + (whole(tally.bossWins) > 0 ? HOLDOUT_PAY_BOSS : 0);
    return Math.min(1, Math.round(share * 1000) / 1000);
}

/** The share actually paid: all of it when the holdout fell, part of it when the time ran out, nothing otherwise. */
export function holdoutPaidShare(holdout: Holdout, slug: string): number {
    const share = holdoutShare(holdout.tally[slug]);
    return holdout.status === 'fallen' ? share : holdout.status === 'expired' ? share * HOLDOUT_TIMEOUT_SHARE : 0;
}

/** What a finished holdout pays this player. `fullRyo` is the server's full pay at the player's level. */
export function holdoutReward(holdout: Holdout, slug: string, fullRyo: number): { ryo: number; draws: number } {
    const share = holdoutPaidShare(holdout, slug);
    if (share <= 0) return { ryo: 0, draws: 0 };
    return { ryo: Math.max(0, Math.round(fullRyo * share)), draws: Math.max(1, Math.round(HOLDOUT_RESOURCE_DRAWS * share)) };
}

/** What each defence still adds to the assault, or what its fall has taken away, in plain words. */
export function holdoutDefenceEffect(defence: HoldoutDefenceId, stands: boolean): string {
    if (defence === 'tower') return stands ? `${HOLDOUT_TOWER_LOOKOUTS} lookouts join the gate fight, so an assault is ${HOLDOUT_TOWER_LOOKOUTS} fights longer.` : 'The lookouts are gone. An assault goes from the gate guards straight to the chief.';
    if (defence === 'powder') return stands ? 'The chief keeps his final form, Powder Fury: he heals and hits harder when he is nearly beaten.' : 'The chief has lost his final form. He has two forms, not three.';
    return stands ? 'The chief and every guard are well fed and fight at full health.' : `The chief and every guard are going hungry. They have ${Math.round(HOLDOUT_HUNGRY_HP_CUT * 100)}% less health.`;
}

export type HoldoutView = {
    id: string; status: HoldoutStatus; sector: number; /** Until its time runs out. A fallen one lies in ruins that long. */ leftMs: number;
    defences: Array<{ id: HoldoutDefenceId; name: string; standing: boolean; points: number; needed: number; effect: string }>;
    bossDefeats: number; bossNeeded: number;
    /** The assault a player would face if they began one now. */
    plan: { stages: Array<{ kind: HoldoutStageKind; name: string }>; bossForms: number; hungry: boolean };
    me: {
        here: boolean;
        sabotage: Record<HoldoutDefenceId, number>; jobs: number; stages: number; bossWins: number;
        attemptsLeft: number; sneakLockedMs: number; assaultLockedMs: number;
        /** This player's share of the full pay so far, 0 to 1, and what it comes to if the holdout falls or its time runs out. */
        share: number; ryoIfFallen: number; ryoIfExpired: number;
        log: string[];
    };
    /** The sabotage job under way, or the last one. `run.id` names the cellar's walls for the board and nothing else; the job's seed is never here. */
    sneak: { defence: HoldoutDefenceId; ledger: string; live: boolean; attempt: number; run: InfiltrationView } | null;
    assault: { no: number; index: number; total: number; fighting: boolean; leftMs: number; next: { sourceId: string; kind: HoldoutStageKind; name: string } } | null;
    paid: HoldoutPaid | null;
    log: string[];
};

/** The holdout as one player sees it. */
export function holdoutView(holdout: Holdout, player: HoldoutPlayer, viewer: { slug: string; here: boolean; fullRyo: number }, now: number): HoldoutView {
    const live = holdout.status === 'standing';
    // While it stands the player's own row is the newest word; once it is over, only what was counted is paid.
    const tally = live ? player.tally : holdout.tally[viewer.slug] ?? emptyTally();
    const share = holdoutShare(tally);
    const ahead = holdoutStagesAhead(holdout);
    let sneak: HoldoutView['sneak'] = null;
    if (player.job) {
        const { run, defence, attempt } = player.job;
        const seen = infiltrationView(run, 0, now, null);
        sneak = {
            defence, ledger: HOLDOUT_LEDGERS[defence], live: jobLive(player), attempt,
            run: {
                ...seen,
                // The cellar fight is this event's own, not the infiltration assignment's.
                fight: run.status === 'fight' && run.fight ? { sourceId: holdoutSneakSource(holdout.id, attempt, run), guard: INFIL_SENTRIES[run.fight.guard]! } : null,
                log: seen.log.map((line) => line.replace(' Nothing was paid.', '').replace('The crew moved the ledger before you got to it.', 'You ran out of time in the cellars.').replaceAll('the ledger', `the ${HOLDOUT_LEDGERS[defence]}`)),
            },
        };
    }
    let assault: HoldoutView['assault'] = null;
    if (live && player.assault) {
        const at = player.assault, index = at.gate + at.lookouts;
        const next = at.fight?.spec ?? holdoutStageSpec(holdout, holdoutStagesAhead(holdout, at)[0]!);
        assault = {
            no: at.no, index, total: index + holdoutStagesAhead(holdout, at).length, fighting: !!at.fight, leftMs: Math.max(0, at.expiresAt - now),
            next: { sourceId: holdoutStageSource(holdout.id, at.no, index), kind: next.kind, name: next.name },
        };
    }
    return {
        id: holdout.id, status: holdout.status, sector: holdout.sector, leftMs: live || holdout.status === 'fallen' ? Math.max(0, holdout.endsAt - now) : 0,
        defences: HOLDOUT_DEFENCES.map((id) => ({
            id, name: HOLDOUT_DEFENCE_NAMES[id], standing: holdoutStands(holdout, id), points: Math.min(HOLDOUT_SABOTAGE_NEEDED, holdoutPoints(holdout, id)),
            needed: HOLDOUT_SABOTAGE_NEEDED, effect: holdoutDefenceEffect(id, holdoutStands(holdout, id)),
        })),
        bossDefeats: Math.min(HOLDOUT_BOSS_DEFEATS_NEEDED, holdoutBossDefeats(holdout)), bossNeeded: HOLDOUT_BOSS_DEFEATS_NEEDED,
        plan: {
            stages: ahead.map((kind) => ({ kind, name: HOLDOUT_STAGE_NAMES[kind] })),
            bossForms: holdoutBossPlan(holdoutStands(holdout, 'powder')).phases.length,
            hungry: !holdoutStands(holdout, 'supply'),
        },
        me: {
            here: viewer.here, sabotage: { ...tally.sabotage }, jobs: tally.jobs, stages: tally.stages, bossWins: tally.bossWins,
            attemptsLeft: Math.max(0, HOLDOUT_SNEAK_ATTEMPTS - player.attempts),
            sneakLockedMs: live ? Math.max(0, player.sneakLockedUntil - now) : 0, assaultLockedMs: live ? Math.max(0, player.assaultLockedUntil - now) : 0,
            share, ryoIfFallen: Math.round(viewer.fullRyo * share), ryoIfExpired: Math.round(viewer.fullRyo * share * HOLDOUT_TIMEOUT_SHARE),
            log: player.log.slice(-4),
        },
        sneak, assault, paid: holdout.paid[viewer.slug] ?? null,
        log: holdout.log.slice(-5).map((line) => line.text),
    };
}
