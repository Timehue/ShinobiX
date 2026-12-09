/*
 * Daily faction jobs on the Coast of Exiles (docs/coast-of-exiles-plan.md, 6).
 *
 * Each faction's broker posts three jobs a day, picked from activities the
 * coast already has. A player may take up to 6 jobs a day in total. A job
 * counts only what the player does after taking it, and pays a fixed amount
 * of Tide Coins and standing with the faction that posted it.
 *
 * The jobs are a small daily board, not quest lines, so they never use one
 * of the 3 active quest slots.
 *
 * Pure: no KV, auth or locks. Safe to import on the client for display.
 */
import { COAST_FACTIONS, type CoastFaction } from './coast-factions.js';

export type CoastJobKind = 'explore' | 'gather' | 'patrol' | 'garrison' | 'deliver';

export interface CoastJobKindDef {
    kind: CoastJobKind;
    /** How many times the activity must be done after the job is taken. */
    need: number;
    title: string;
    detail: string;
}

/** What each kind of job asks for. Owner ruling 2026-12-09: about double the first draft. */
export const COAST_JOB_KINDS: Readonly<Record<CoastJobKind, CoastJobKindDef>> = {
    explore: { kind: 'explore', need: 10, title: 'Scout the coast', detail: 'Explore coast sectors 10 times.' },
    gather: { kind: 'gather', need: 6, title: 'Bring in supplies', detail: 'Gather or fish at coast sites 6 times.' },
    patrol: { kind: 'patrol', need: 2, title: 'Drive off patrols', detail: 'Beat 2 patrols on coast roads.' },
    garrison: { kind: 'garrison', need: 3, title: 'Hold the line', detail: 'Win 3 garrison fights in a coast land contest.' },
    deliver: { kind: 'deliver', need: 10, title: 'Stock the hideout', detail: 'Hand 10 coast materials in at the broker.' },
};
const KIND_ORDER: readonly CoastJobKind[] = ['explore', 'gather', 'patrol', 'garrison', 'deliver'];

/**
 * What each broker wants handed in for a delivery
 * job. All are ordinary coast gathering materials. A delivery job has no
 * progress to count: handing the materials in at the broker is the claim.
 */
export const COAST_JOB_DELIVERY: Readonly<Record<CoastFaction, string>> = {
    banner: 'gather-binding-fiber',
    sovereigns: 'gather-iron-sand',
    wild: 'gather-river-fish',
    nameless: 'gather-field-herb',
    veil: 'gather-binding-fiber',
};

/** Jobs each broker posts a day. */
export const COAST_JOBS_PER_BROKER = 3;
/** Jobs a player may take a day, across all five brokers (plan 6). */
export const COAST_JOBS_PER_DAY = 6;
/** The fixed pay of every job. Owner-approved 2026-12-09. */
export const COAST_JOB_TIDE_COINS = 40;
export const COAST_JOB_STANDING = 15;

export interface CoastJobPosting {
    /** Unique within the day: `<faction>:<kind>`. */
    id: string;
    faction: CoastFaction;
    kind: CoastJobKind;
    need: number;
    tideCoins: number;
    standing: number;
    /** A delivery job's material. */
    itemId?: string;
}

/** The UTC day a time falls on, as `YYYY-MM-DD`. Jobs reset at 00:00 UTC. */
export function coastJobDay(at: number): string {
    return new Date(at).toISOString().slice(0, 10);
}

/** The next reset after `at`. */
export function coastJobResetAt(at: number): number {
    const day = new Date(coastJobDay(at) + 'T00:00:00Z').getTime();
    return day + 24 * 60 * 60 * 1000;
}

function hash(text: string): number {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

/** The three jobs one broker posts on `day`. The same for every player. */
export function coastBrokerJobs(faction: CoastFaction, day: string): CoastJobPosting[] {
    // Two of the five kinds rest each day; which two turns with the day.
    const seed = hash(`${day}:${faction}`);
    const first = seed % KIND_ORDER.length;
    const second = (first + 1 + (Math.floor(seed / KIND_ORDER.length) % (KIND_ORDER.length - 1))) % KIND_ORDER.length;
    return KIND_ORDER
        .filter((_, index) => index !== first && index !== second)
        .slice(0, COAST_JOBS_PER_BROKER)
        .map((kind) => ({
            id: `${faction}:${kind}`, faction, kind, need: COAST_JOB_KINDS[kind].need,
            tideCoins: COAST_JOB_TIDE_COINS, standing: COAST_JOB_STANDING,
            ...(kind === 'deliver' ? { itemId: COAST_JOB_DELIVERY[faction] } : {}),
        }));
}

/** Every broker's jobs on `day`. */
export function coastJobBoard(day: string): CoastJobPosting[] {
    return COAST_FACTIONS.flatMap((faction) => coastBrokerJobs(faction, day));
}

export function coastJobPosting(id: unknown, day: string): CoastJobPosting | null {
    if (typeof id !== 'string') return null;
    return coastJobBoard(day).find((job) => job.id === id) ?? null;
}

export function isCoastJobKind(value: unknown): value is CoastJobKind {
    return typeof value === 'string' && (KIND_ORDER as readonly string[]).includes(value);
}
