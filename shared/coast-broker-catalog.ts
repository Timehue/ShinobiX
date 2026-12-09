/*
 * What the five coast brokers sell for Tide Coins (docs/coast-of-exiles-plan.md, 7).
 *
 * Each broker has a pool of common goods that fit the faction. Every week the
 * broker shows COAST_BROKER_OFFERS of them, picked by the week and the broker,
 * the same for every player. Each offer has a weekly limit per player.
 *
 * Common goods need Trusted standing with that faction (plan 5.3). Each broker
 * also sells specialty goods (COAST_SPECIALTY_GOODS, below) to its own pledged
 * members only.
 *
 * Every good is an existing ordinary item: consumables and materials the game
 * already has. Nothing here adds a new item or a currency exchange.
 *
 * Prices and limits owner-approved 2026-12-07.
 *
 * Pure: no KV, auth or locks. Safe to import on the client for display.
 */
import { COAST_FACTIONS, type CoastFaction } from './coast-factions.js';

export interface CoastBrokerGood {
    /** Unique across all brokers: `<faction>:<itemId>`. */
    id: string;
    faction: CoastFaction;
    itemId: string;
    count: number;
    price: number;
    weekly: number;
}

/** Offers a broker shows each week (plan: 5-8). */
export const COAST_BROKER_OFFERS = 5;
/** Standing a player needs with a faction to buy its common goods (Trusted). */
export const COAST_BROKER_MIN_STANDING = 100;

type Entry = [itemId: string, count: number, price: number, weekly: number];

const POOLS: Readonly<Record<CoastFaction, readonly Entry[]>> = {
    // Soldiers who stood down: field supplies.
    banner: [
        ['item-attack-pill', 1, 30, 5],
        ['item-defense-pill', 1, 30, 5],
        ['item-smoke-bomb', 1, 35, 3],
        ['consum-second-wind', 1, 150, 2],
        ['consum-lifeline-elixir', 1, 140, 2],
        ['consum-thornmail-oil', 1, 125, 2],
    ],
    // The Forge Hall: smithing stock.
    sovereigns: [
        ['gather-iron-sand-fine', 3, 45, 3],
        ['gather-ember-ore-fine', 2, 90, 2],
        ['gather-stormglass-shard-fine', 2, 90, 2],
        ['gather-rime-crystal-fine', 2, 90, 2],
        ['consum-thornmail-oil', 1, 125, 2],
        ['item-attack-pill', 1, 30, 5],
    ],
    // The Beast Sanctuary: feed and hunt goods.
    wild: [
        ['pet-treat', 2, 60, 5],
        ['elemental-pet-treat', 1, 120, 2],
        ['hunt-beast-meat', 3, 30, 3],
        ['hunt-wolf-fang', 1, 70, 2],
        ['hunt-frost-pelt', 1, 70, 2],
        ['hunt-wild-feather', 3, 30, 3],
    ],
    // The Hidden Archive: quiet tools.
    nameless: [
        ['consum-cleansing-incense', 1, 110, 2],
        ['consum-phantom-charm', 1, 95, 2],
        ['consum-smoke-pellet', 1, 60, 3],
        ['gather-field-herb', 3, 30, 3],
        ['gather-shadow-thread', 1, 80, 2],
        ['consum-lifeline-elixir', 1, 140, 2],
    ],
    // The Smugglers' Den: whatever came off the boats.
    veil: [
        ['item-smoke-bomb', 1, 35, 3],
        ['consum-smoke-pellet', 1, 60, 3],
        ['consum-phantom-charm', 1, 95, 2],
        ['gather-shadow-thread', 1, 80, 2],
        ['gather-river-fish-fine', 3, 45, 3],
        ['consum-second-wind', 1, 150, 2],
    ],
};

/** Every good any broker can stock. */
export const COAST_BROKER_GOODS: readonly CoastBrokerGood[] = COAST_FACTIONS.flatMap((faction) =>
    POOLS[faction].map(([itemId, count, price, weekly]) => ({ id: `${faction}:${itemId}`, faction, itemId, count, price, weekly })));

function hash(text: string): number {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

/** The goods a broker shows in `week` (a week key such as the clan-point week). */
export function coastBrokerOffers(faction: CoastFaction, week: string): CoastBrokerGood[] {
    const pool = COAST_BROKER_GOODS.filter((good) => good.faction === faction);
    return pool
        .map((good) => ({ good, order: hash(`${week}:${good.id}`) }))
        .sort((a, b) => a.order - b.order || a.good.id.localeCompare(b.good.id))
        .slice(0, COAST_BROKER_OFFERS)
        .map(({ good }) => good)
        .sort((a, b) => pool.indexOf(a) - pool.indexOf(b));
}

export function coastBrokerGood(id: unknown): CoastBrokerGood | null {
    return typeof id === 'string' ? COAST_BROKER_GOODS.find((good) => good.id === id) ?? null : null;
}

// ─── specialty goods (pledged members only, plan 7) ─────────────────────────

/** Specialty goods kept on the character until used (`character.coastGoods`). */
export type CoastKeptGoodId = 'cartographers-seal' | 'illuminated-page' | 'fate-cord' | 'trait-cord' | 'tracked-whistle';
export const COAST_KEPT_GOODS: readonly CoastKeptGoodId[] = ['cartographers-seal', 'illuminated-page', 'fate-cord', 'trait-cord', 'tracked-whistle'];
/** Far above any weekly limit: only guards against a corrupt row. */
export const COAST_KEPT_GOOD_MAX = 99;

export interface CoastSpecialtyGood {
    /** `<faction>:<good>`. */
    id: string;
    faction: CoastFaction;
    name: string;
    detail: string;
    price: number;
    weekly: number;
    /** Kept until used (on an expedition, or at the named forge for the Fate Cord), or drawn at once (Blind Stock). */
    reward: { kind: 'kept'; good: CoastKeptGoodId } | { kind: 'blind' };
    /** A finished quest line the broker asks for before selling it. */
    quest?: { id: string; title: string };
}

/**
 * Prices and limits owner-approved 2026-12-07.
 */
export const COAST_SPECIALTY_GOODS: readonly CoastSpecialtyGood[] = [
    {
        id: 'banner:cartographers-seal', faction: 'banner', name: "Cartographer's Seal", price: 120, weekly: 2,
        detail: 'Use it on an expedition: at each checkpoint you see the next act before you choose to go on.',
        reward: { kind: 'kept', good: 'cartographers-seal' },
    },
    {
        id: 'nameless:illuminated-page', faction: 'nameless', name: 'Illuminated Page', price: 120, weekly: 2,
        detail: 'Use it on an expedition before the shrine: the shrine offers one more boon.',
        reward: { kind: 'kept', good: 'illuminated-page' },
    },
    {
        id: 'sovereigns:fate-cord', faction: 'sovereigns', name: 'Fate Cord', price: 120, weekly: 2,
        detail: 'Use it when you roll a named weapon: choose one tag or two. The tags and their percentages are still rolled.',
        reward: { kind: 'kept', good: 'fate-cord' },
    },
    {
        id: 'wild:trait-cord', faction: 'wild', name: 'Trait Cord', price: 120, weekly: 2,
        detail: "Use it when you start breeding: the egg takes one parent's ordinary trait. The apex chance is unchanged, and if an apex trait comes, the cord is kept.",
        reward: { kind: 'kept', good: 'trait-cord' },
    },
    {
        id: 'wild:tracked-whistle', faction: 'wild', name: 'Tracked Whistle', price: 90, weekly: 3,
        detail: 'Blow it toward a coast region and one of its beasts answers from a den. Travel to the den to see it and try to capture it. Capture uses the normal odds. Blowing it needs your clan to fly the Wild Ascendants banner over a Fortified Dojo.',
        reward: { kind: 'kept', good: 'tracked-whistle' },
        quest: { id: 'untamed-coast-3', title: 'Untamed Coast III' },
    },
    {
        id: 'veil:blind-stock', faction: 'veil', name: 'Blind Stock', price: 70, weekly: 3,
        detail: 'One ordinary good from the stock of a broker you have dealt with, every one equally likely.',
        reward: { kind: 'blind' },
    },
];

export function coastSpecialtyGood(id: unknown): CoastSpecialtyGood | null {
    return typeof id === 'string' ? COAST_SPECIALTY_GOODS.find((good) => good.id === id) ?? null : null;
}

export function isCoastKeptGood(value: unknown): value is CoastKeptGoodId {
    return typeof value === 'string' && (COAST_KEPT_GOODS as readonly string[]).includes(value);
}

/** The kept goods on a character, cleaned. */
export function cleanCoastGoods(raw: unknown): Partial<Record<CoastKeptGoodId, number>> {
    const out: Partial<Record<CoastKeptGoodId, number>> = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const id of COAST_KEPT_GOODS) {
        const n = Math.min(COAST_KEPT_GOOD_MAX, Math.max(0, Math.floor(Number((raw as Record<string, unknown>)[id]) || 0)));
        if (n > 0) out[id] = n;
    }
    return out;
}

/**
 * What Blind Stock can draw: each distinct item in the pools of the brokers the
 * player has dealt with (any standing above zero), every item equally likely.
 */
export function coastBlindStockPool(standing: Readonly<Partial<Record<CoastFaction, number>>>): string[] {
    const items = new Set<string>();
    for (const good of COAST_BROKER_GOODS) if ((standing[good.faction] ?? 0) > 0) items.add(good.itemId);
    return [...items].sort();
}
