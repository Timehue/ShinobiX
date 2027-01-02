/*
 * The Tracked Whistle, the Wild Ascendants' faction action
 * (docs/coast-of-exiles-plan.md, 7). Built on the Tracker trail
 * (api/sector/_tracker-trail.ts):
 *
 *   blow       a Wild Ascendants member (pledge, the clan's Wild banner, a
 *              Fortified Dojo) picks a region they have opened. The server
 *              rolls the beast that answers from that region's table
 *              (shared/coast-wild-pets.ts) with Explore's rarity split, picks
 *              the den sector, then writes the paid trail, receipt and
 *              whistle deduction together.
 *   follow     the hunter walks to the den. /api/pet/encounter-start with
 *              `coastWhistleId` mints that species there, under the sealed
 *              request id, only while the hunter stands in the den sector, and
 *              stamps `flushedAt` so the battle can prove where it came from.
 *   bind       /api/pet/wild-binding accepts the flushed row as its discovery
 *              proof. Capture uses the normal odds.
 *
 * One trail at a time per hunter. The row is the only authority; a retry with
 * the same order id finishes the same blow and never spends twice.
 */
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { appendSettlementReceipt, inspectSettlementReceipt } from '../_settlement-receipts.js';
import { mutatePlayerSave, type PlayerCharacter, type PlayerSaveMutation } from '../save/_mutate-player-save.js';
import { PET_CATALOG } from '../pet/_catalog.js';
import { WILD_RARITY_CEILINGS } from '../pet/_encounter.js';
import { isNightOnlyWildPet } from '../../shared/night-pets.js';
import { readActivePetEncounter } from '../pet/_active-encounter.js';
import { wildEncounterLimitReached } from '../pet/_encounter-quota.js';
import { cleanPetEncounterPointer, petEncounterPointerIsResolved, petEncounterRequestKey } from '../pet/_encounter-pointer.js';
import { cleanCoastGoods } from '../../shared/coast-broker-catalog.js';
import { COAST_WILD_PETS, coastWhistleDen, coastWildPetRegion } from '../../shared/coast-wild-pets.js';
import { coastRegionName, coastSectorName } from '../../shared/coast-world.js';
import { COAST_REGION_COUNT, isCoastSector } from '../../shared/world-maps.js';
import { coastFactionActionCheck } from './_banner.js';
import { readCoastQuestGate } from './_expedition-party.js';

/**
 * The chance the answering beast is rare: Explore's rare and standard bands in
 * their own ratio (0.85 : 2.8, about 23.3%), the same split a Tracker trail's
 * guaranteed pet uses. The coast table holds no legendary or mythic.
 */
export const COAST_WHISTLE_RARE_CHANCE = (WILD_RARITY_CEILINGS.rare - WILD_RARITY_CEILINGS.legendary)
    / (WILD_RARITY_CEILINGS.standard - WILD_RARITY_CEILINGS.legendary);

/**
 * The chance a legendary answers instead (OWNER 2026-12-08: 0.05%). The region
 * tables hold none, so it is drawn from the legendaries Explore can meet by
 * day: wild-spawnable and not night-only. No whistle ever finds a mythic.
 */
export const COAST_WHISTLE_LEGENDARY_CHANCE = 0.0005;

/** The legendaries a whistle can call. */
export const COAST_WHISTLE_LEGENDARIES: readonly string[] = Object.values(PET_CATALOG)
    .filter(pet => pet.rarity === 'legendary' && pet.wildSpawnable !== false && !isNightOnlyWildPet(String(pet.id)))
    .map(pet => String(pet.id))
    .sort();

const pick = (pool: readonly string[], random: () => number) =>
    pool[Math.min(pool.length - 1, Math.floor(Math.max(0, random()) * pool.length))];

/**
 * The beast that answers a whistle blown toward `region`. A first roll under
 * 0.05% is a legendary; otherwise rare or standard in Explore's ratio, then one
 * of the region's species of that rarity.
 */
export function rollCoastWhistleSpecies(region: number, random: () => number): string | null {
    const table = COAST_WILD_PETS[region] ?? [];
    if (!table.length) return null;
    const first = random();
    if (first < COAST_WHISTLE_LEGENDARY_CHANCE && COAST_WHISTLE_LEGENDARIES.length) return pick(COAST_WHISTLE_LEGENDARIES, random);
    const rarityOf = (id: string) => String(PET_CATALOG[id]?.rarity ?? '');
    const rare = table.filter(id => rarityOf(id) === 'rare');
    const standard = table.filter(id => rarityOf(id) === 'standard');
    // The rest of the first roll, rescaled, decides rare or standard.
    const rest = (first - COAST_WHISTLE_LEGENDARY_CHANCE) / (1 - COAST_WHISTLE_LEGENDARY_CHANCE);
    const pool = (rest < COAST_WHISTLE_RARE_CHANCE && rare.length) || !standard.length ? rare : standard;
    return pool.length ? pick(pool, random) : null;
}

/** May this species answer a whistle in `region`? The region's own beasts, or a whistle legendary. */
export const coastWhistleSpeciesFits = (species: string, region: number) =>
    (COAST_WILD_PETS[region] ?? []).includes(species) || COAST_WHISTLE_LEGENDARIES.includes(species);

/** A trail goes cold if it is not followed within this window (the Tracker trail's). */
export const COAST_WHISTLE_TTL_MS = 2 * 60 * 60 * 1000;

export type CoastWhistleTrail = {
    id: string;
    /** The wild-encounter request id the den sector mints under. */
    requestId: string;
    /** The client's id for the blow, so a retry finishes the same blow. */
    order: string;
    species: string;
    region: number;
    sector: number;
    blownAt: number;
    expiresAt: number;
    /** True once the whistle has left the save. Only a paid trail can be followed. */
    paid: boolean;
    /** Set once the den sector has minted its wild encounter. */
    flushedAt?: number;
};

export const coastWhistleKey = (slug: string) => `coast-whistle:${slug}`;
const lockKey = (slug: string) => `coast-whistle-lock:${slug}`;
const ORDER = /^[A-Za-z0-9_-]{8,96}$/;

export function cleanCoastWhistleTrail(raw: unknown): CoastWhistleTrail | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const v = raw as Record<string, unknown>;
    const id = typeof v.id === 'string' && /^whistle-[a-f0-9]{24}$/.test(v.id) ? v.id : '';
    const requestId = typeof v.requestId === 'string' && /^whistle_[a-f0-9]{24}$/.test(v.requestId) ? v.requestId : '';
    const order = typeof v.order === 'string' && ORDER.test(v.order) ? v.order : '';
    const species = typeof v.species === 'string' ? v.species : '';
    // A legendary is in no region's table, so the row's own region is kept when the beast fits it.
    const region = coastWhistleSpeciesFits(species, Number(v.region)) ? Number(v.region) : coastWildPetRegion(species);
    const sector = Math.floor(Number(v.sector));
    const blownAt = Math.floor(Number(v.blownAt));
    const expiresAt = Math.floor(Number(v.expiresAt));
    const flushedAt = Math.floor(Number(v.flushedAt));
    if (!id || !requestId || !order || !region || region !== Number(v.region) || !isCoastSector(sector)
        || !Number.isSafeInteger(blownAt) || !Number.isSafeInteger(expiresAt) || expiresAt <= 0) return null;
    return {
        id, requestId, order, species, region, sector, blownAt, expiresAt, paid: v.paid === true,
        ...(Number.isSafeInteger(flushedAt) && flushedAt > 0 ? { flushedAt } : {}),
    };
}

const whistleLifetime = (trail: CoastWhistleTrail, now: number) =>
    Math.max(60, Math.ceil((trail.expiresAt - now) / 1000));

function whistleReceiptId(slug: string, order: string): string {
    const digest = createHash('sha256').update(`${slug}:${order}`).digest('hex').slice(0, 40);
    return `coast-whistle-${digest}`;
}

/** Older blows could stop after the save committed but before the trail was
 * marked paid. Restore only the exact, still-warm den proven by that save. */
async function readTrail(slug: string, now: number) {
    const key = coastWhistleKey(slug);
    const raw = await kv.get(key);
    const trail = cleanCoastWhistleTrail(raw);
    if (!trail || trail.paid || trail.flushedAt || trail.expiresAt <= now) return { raw, trail };
    const saveKey = `save:${slug}`;
    const save = await kv.get<{ character?: PlayerCharacter }>(saveKey);
    if (!save?.character) return { raw, trail };
    const seen = inspectSettlementReceipt(save.character, whistleReceiptId(slug, trail.order), `coast-whistle:${trail.id}`);
    if (seen.status !== 'replay' || seen.receipt.value.species !== trail.species || seen.receipt.value.sector !== trail.sector) {
        return { raw, trail };
    }
    const paid = { ...trail, paid: true };
    if (!await kv.compareSetMany?.([
        { op: 'assert', key: saveKey, expected: save },
        { op: 'cas', key, expected: raw, value: paid, ex: whistleLifetime(paid, now) },
    ])) throw new Error('The saved trail changed while confirming the whistle.');
    return { raw: paid, trail: paid };
}

export async function loadCoastWhistleTrail(slug: string, now = Date.now()): Promise<CoastWhistleTrail | null> {
    return (await readTrail(slug, now)).trail;
}

/** Whether the trail may mint its wild pet in `sector` under `requestId`. */
export function coastWhistleCanFlush(trail: CoastWhistleTrail | null, trailId: string, requestId: string, sector: number, now = Date.now()): trail is CoastWhistleTrail {
    return !!trail && trail.id === trailId && trail.requestId === requestId && trail.paid
        && trail.sector === sector && (!!trail.flushedAt || trail.expiresAt > now);
}

/** Discovery proof for a wild-binding battle minted from a whistle trail. */
export async function coastWhistleDiscovery(slug: string, trailId: unknown, requestId: unknown): Promise<boolean> {
    if (typeof trailId !== 'string' || !trailId || typeof requestId !== 'string') return false;
    const trail = await loadCoastWhistleTrail(slug);
    return !!trail?.paid && trail.id === trailId && trail.requestId === requestId && !!trail.flushedAt;
}

/** The player's wild encounter that is still open, if any. */
async function openEncounter(slug: string) {
    const active = cleanPetEncounterPointer(await readActivePetEncounter(slug));
    if (!active) return null;
    return petEncounterPointerIsResolved(active, await kv.get(petEncounterRequestKey(slug, active.requestId))) ? null : active;
}

/** True while the trail still blocks a new one: unflushed and warm, or flushed with its encounter open. */
async function trailInProgress(slug: string, trail: CoastWhistleTrail | null, now: number): Promise<boolean> {
    if (!trail) return false;
    if (!trail.flushedAt) return trail.paid && trail.expiresAt > now;
    const active = await openEncounter(slug);
    if (active?.requestId === trail.requestId) return true;
    // A previous server could stamp the den just before losing the pointer.
    // The hunter may return during the original window if no receipt was minted.
    return trail.expiresAt > now && !await kv.get(petEncounterRequestKey(slug, trail.requestId));
}

// ─── the view ───────────────────────────────────────────────────────────────

export type CoastWhistleView = {
    serverNow: number;
    whistles: number;
    /** The highest coast region the player has opened. */
    regionOpen: number;
    regions: Array<{ region: number; name: string; open: boolean; species: Array<{ id: string; name: string; rarity: string; element: string }> }>;
    trail: { id: string; requestId: string; species: string; name: string; rarity: string; element: string; region: number; regionName: string; sector: number; sectorName: string; expiresAt: number; found: boolean } | null;
};

function speciesView(id: string) {
    const pet = PET_CATALOG[id] ?? {};
    return { id, name: String(pet.name ?? id), rarity: String(pet.rarity ?? 'standard'), element: String(pet.element ?? '') };
}

export async function coastWhistleView(slug: string, now = Date.now()): Promise<CoastWhistleView> {
    const [save, gate, trail] = await Promise.all([
        kv.get<{ character?: Record<string, unknown> }>(`save:${slug}`),
        readCoastQuestGate(slug),
        loadCoastWhistleTrail(slug, now),
    ]);
    const live = trail?.paid && await trailInProgress(slug, trail, now) ? trail : null;
    return {
        serverNow: now,
        whistles: cleanCoastGoods(save?.character?.coastGoods)['tracked-whistle'] ?? 0,
        regionOpen: gate.region,
        regions: Array.from({ length: COAST_REGION_COUNT }, (_, index) => index + 1).map((region) => ({
            region, name: coastRegionName(region) ?? `Region ${region}`, open: region <= gate.region,
            species: (COAST_WILD_PETS[region] ?? []).map(speciesView),
        })),
        trail: live ? {
            id: live.id, requestId: live.requestId, species: live.species, name: speciesView(live.species).name,
            rarity: speciesView(live.species).rarity, element: speciesView(live.species).element,
            region: live.region, regionName: coastRegionName(live.region) ?? `Region ${live.region}`,
            sector: live.sector, sectorName: coastSectorName(live.sector) ?? `Sector ${live.sector}`, expiresAt: live.expiresAt, found: !!live.flushedAt,
        } : null,
    };
}

// ─── blowing it ─────────────────────────────────────────────────────────────

type Refusal = { ok: false; status: number; code: string; error: string };
const refuse = (status: number, code: string, error: string): Refusal => ({ ok: false, status, code, error });
export type CoastWhistleBlow = { ok: true; replayed: boolean; character: PlayerCharacter | null; _saveVersion: number | null } | Refusal;

/**
 * Blow a Tracked Whistle toward a coast `region` (1-5). The server rolls which
 * beast answers; the hunter does not choose it. Safe to repeat with the same `order`.
 */
export async function blowCoastWhistle(input: { slug: string; region: unknown; order: unknown }, now = Date.now(), random: () => number = () => randomInt(1_000_000_000) / 1_000_000_000): Promise<CoastWhistleBlow> {
    const { slug } = input;
    const order = typeof input.order === 'string' && ORDER.test(input.order) ? input.order : '';
    if (!order) return refuse(400, 'invalid-request', 'Missing whistle id.');
    const region = Number(input.region);
    if (!Number.isInteger(region) || !(COAST_WILD_PETS[region] ?? []).length) return refuse(400, 'unknown-region', 'No coast region answers to that.');

    return withKvLock(lockKey(slug), async () => {
        const { raw, trail } = await readTrail(slug, now);
        const prior = trail?.order === order ? trail : null;
        if (prior && prior.region !== region) return refuse(409, 'order-mismatch', 'This whistle was directed toward a different region.');
        if (prior?.paid) {
            const current = await kv.get<{ character?: PlayerCharacter; _saveVersion?: number }>(`save:${slug}`);
            return { ok: true as const, replayed: true, character: current?.character ?? null, _saveVersion: current?._saveVersion ?? null };
        }
        if (prior && prior.expiresAt <= now) return refuse(409, 'trail-cold', 'This whistle order has expired.');
        if (await trailInProgress(slug, trail, now)) return refuse(409, 'trail-open', 'Follow the trail you marked before you blow again.');
        const action = await coastFactionActionCheck(slug, 'wild');
        if (!action.ok) return action;
        const gate = await readCoastQuestGate(slug);
        if (region > gate.region) return refuse(403, 'region-closed', `${coastRegionName(region) ?? 'That region'} is not open to you yet.`);
        if (await openEncounter(slug)) return refuse(409, 'encounter-open', 'Finish the wild encounter you are in first.');
        if (await wildEncounterLimitReached(slug, new Date(now).toISOString().slice(0, 10))) {
            return refuse(429, 'daily-limit', 'You have used every wild search today. Blow the whistle after midnight UTC.');
        }
        const id = prior?.id ?? `whistle-${randomBytes(12).toString('hex')}`;
        const sector = prior?.sector ?? coastWhistleDen(id, region);
        if (sector === null) return refuse(409, 'no-ground', 'No part of that region can be walked yet.');
        const species = prior?.species ?? rollCoastWhistleSpecies(region, random);
        if (!species) return refuse(409, 'no-beast', 'Nothing in that region answers the whistle.');
        const marked: CoastWhistleTrail = prior ? { ...prior, paid: true } : {
            id, requestId: `whistle_${randomBytes(12).toString('hex')}`, order, species, region, sector,
            blownAt: now, expiresAt: now + COAST_WHISTLE_TTL_MS, paid: true,
        };
        const receiptId = whistleReceiptId(slug, order);
        const fingerprint = `coast-whistle:${marked.id}`;
        const out: { refused: Refusal | null } = { refused: null };
        const stop = (why: Refusal): PlayerSaveMutation<never> => { out.refused = why; return { ok: false, status: why.status, error: why.error }; };
        const saved = await mutatePlayerSave<{ replayed: boolean }>(slug, ({ character }) => {
            const seen = inspectSettlementReceipt(character, receiptId, fingerprint);
            if (seen.status === 'replay') return stop(refuse(409, 'receipt-invalid', 'The previous whistle is already recorded. Check the trail.'));
            if (seen.status !== 'fresh') return stop(refuse(409, 'receipt-invalid', 'The stored receipts could not be read.'));
            const kept = cleanCoastGoods(character.coastGoods);
            const held = kept['tracked-whistle'] ?? 0;
            if (held < 1) return stop(refuse(409, 'no-whistle', 'You do not have a Tracked Whistle.'));
            return {
                ok: true,
                character: appendSettlementReceipt({ ...character, coastGoods: { ...kept, 'tracked-whistle': held - 1 } }, seen.receipts,
                    { requestId: receiptId, fingerprint, value: { species: marked.species, sector: marked.sector }, settledAt: now }),
                atomicProof: { key: coastWhistleKey(slug), expected: raw, value: marked, ex: whistleLifetime(marked, now) },
                value: { replayed: false },
            };
        });
        if (!saved.ok) return out.refused ?? refuse(saved.status, saved.code ?? 'save-failed', saved.error);
        return { ok: true as const, replayed: saved.value.replayed, character: saved.character, _saveVersion: saved._saveVersion };
    }, { failClosed: true });
}
