/*
 * Anbu Vault Infiltration — client API + feature flag.
 *
 * Thin typed wrappers over the single server route (api/village/hush-infiltration,
 * action switch). Combat itself uses the normal Solo PvE action/state routes;
 * this module owns only raid start, binding-context restore, settlement, and
 * cache turn-in.
 *
 * Auth headers are attached by the global authFetch interceptor; the server
 * cross-validates playerName against them.
 */
import { readableBattle, type SoloPveSession } from './solo-pve-api';
import { hasPlayerSave } from './save-version';
import type { Character } from '../types/character';
import type { CapabilityAvailability } from './live-capabilities';
import { capabilityPreferenceAllowsAdmission } from './live-capability-admission';

// ── Feature toggle (client half) ─────────────────────────────────────────────
/** Presentation preference only. localStorage `hushInfiltration.v1` = "0" is
 *  the only opt-out; anything else (incl. unset) is ON. Admission callers must
 *  use hushInfiltrationAdmissionEnabled so this preference can never override
 *  the server-published public capability state. */
export function hushInfiltrationEnabled(): boolean {
    try {
        return localStorage.getItem('hushInfiltration.v1') !== '0';
    } catch {
        return true;
    }
}

/** True only when both the local presentation preference and public service
 * truth permit a NEW infiltration. Existing recovery/turn-in UI may continue
 * to use the presentation preference without opening another run. */
export function hushInfiltrationAdmissionEnabled(availability: CapabilityAvailability): boolean {
    return capabilityPreferenceAllowsAdmission(hushInfiltrationEnabled(), availability);
}

// ── Per-village masked Anbu defender (public/hush/<slug>.webp) ────────────────
// Anbu are anonymous masked operatives, so the vault's boss room shows a
// village-signature masked figure, not the real appointee's face (their loadout
// still drives combat). slug KEEP IN SYNC with scripts/gen-hush-vault-art.mjs.
const HUSH_AVATAR_BY_VILLAGE: Record<string, string> = {
    'Moonshadow Village': 'moonshadow',
    'Stormveil Village': 'stormveil',
    'Ashen Leaf Village': 'ashenleaf',
    'Frostfang Village': 'frostfang',
};

/**
 * Bump whenever the art in public/hush/ is REPLACED IN PLACE. These portraits
 * are unhashed static files: the server serves them
 * `max-age=604800, stale-while-revalidate=86400` and the service worker paints
 * images from its last-known-good cache before refreshing. On a stable URL that
 * stacks, so a returning player would keep seeing the OLD art for up to a week
 * after the deploy — which is exactly how long the cropped-head portraits would
 * have outlived their fix. Same `?v=` trick as ROSTER_MODEL_ASSET_REVISION.
 *
 * 2 = 2026-09-07, the un-cropped redraw (scripts/fix-hush-framing.mjs).
 */
export const HUSH_AVATAR_ASSET_REVISION = 2;

/** The masked-Anbu standee/portrait for a village (null if not a known war village). */
export function hushAvatarForVillage(village: string): string | null {
    const slug = HUSH_AVATAR_BY_VILLAGE[village];
    return slug ? `/hush/${slug}.webp?v=${HUSH_AVATAR_ASSET_REVISION}` : null;
}

/** The masked display name for the defender — "The Frostfang Anbu" (anonymity). */
export function hushDisplayName(village: string): string {
    const short = village.replace(/\s+Village$/i, '').trim();
    return `The ${short || 'Village'} Anbu`;
}

// ── Reward / turn-in shapes (mirror api/village/hush-infiltration.ts) ─────────
export type InfilCachePool = 'warSupply' | 'warResources';

/** The itemStacks ids the raid mints — KEEP IN SYNC with api/_hush-infiltration.ts CACHE_ITEM_IDS. */
export const INFIL_CACHE_ITEM_IDS: Record<InfilCachePool, string> = {
    warSupply: 'war-supply-cache',
    warResources: 'war-resource-cache',
};

export type InfilStartResponse = {
    ok: true;
    runId: string;
    sector: number;
    targetVillage: string;
    hush: { name: string };
    session: SoloPveSession;
};

export type InfilReportResponse =
    | { ok: true; won: false; alreadySettled?: boolean; character?: Character; _saveVersion?: number }
    | { ok: true; won: true; alreadySettled: true }
    | {
        ok: true; won: true; alreadySettled: false;
        rolled: { supply: boolean; wr: boolean };
        supplySkim: number; wrSkim: number;
        supplyCaches: number; wrCaches: number;
        ryo: number; overflowLost: number;
        character: Character;
        _saveVersion: number;
    };

export type InfilTurnInResponse =
    | { ok: false; reason: 'nothing-to-turn-in' | 'cap-reached' | 'balance-changed' }
    | { ok: true; dest: 'clan' | 'village'; points: number; consumed: number; remaining: number; character: Character; _saveVersion: number };

const ROUTE = '/api/village/hush-infiltration';

export class InfiltrationRequestError extends Error {
    readonly status: number;
    constructor(message: string, status: number) { super(message); this.status = status; }
}

async function post<T>(body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
    const res = await fetch(ROUTE, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
        const err = await res.json().catch(() => ({})) as { error?: string };
        throw new InfiltrationRequestError(err.error || 'The infiltration request could not be confirmed. Reopen the stronghold to check your progress.', res.status);
    }
    return res.json() as Promise<T>;
}

async function readRaid(
    request: { playerName: string } & ({ action: 'start' | 'recover'; sector: number } | { action: 'state'; runId: string }),
    signal?: AbortSignal,
): Promise<InfilStartResponse> {
    const data = await post<InfilStartResponse>(request, signal);
    const fight = data?.session;
    if (data?.ok !== true || typeof data.runId !== 'string' || !data.runId.trim()
        || (request.action === 'state' ? data.runId !== request.runId : data.sector !== request.sector)
        || !Number.isSafeInteger(data.sector) || data.sector <= 0
        || typeof data.targetVillage !== 'string' || !data.targetVillage.trim()
        || typeof data.hush?.name !== 'string' || !data.hush.name.trim()
        || !readableBattle(fight, data.runId, request.playerName, false)
        || fight.encounter.kind !== 'hush-infiltration' || fight.encounter.bindingId !== data.runId
        || fight.encounter.metadata?.sector !== data.sector || fight.encounter.metadata.targetVillage !== data.targetVillage) {
        throw new Error('Could not confirm the vault fight. Reconnect to recover your raid.');
    }
    return data;
}

export function startInfiltration(playerName: string, sector: number) {
    return readRaid({ action: 'start', playerName, sector });
}

export function fetchInfiltrationState(runId: string, playerName: string, signal?: AbortSignal) {
    return readRaid({ action: 'state', runId, playerName }, signal);
}

/** Recover the server-owned active run after a start response was lost. */
export function recoverActiveInfiltration(playerName: string, sector: number, signal?: AbortSignal) {
    return readRaid({ action: 'recover', playerName, sector }, signal);
}

export async function reportInfiltration(runId: string, playerName: string, signal?: AbortSignal): Promise<InfilReportResponse> {
    const r = await post<InfilReportResponse & { runId: string }>({ action: 'report', runId, playerName }, signal);
    const problem = 'Could not confirm this raid result. Retry the report.';
    if (r?.ok !== true || r.runId !== runId || typeof r.won !== 'boolean'
        || (r.alreadySettled !== undefined && typeof r.alreadySettled !== 'boolean')
        || ('character' in r ? !hasPlayerSave(r, playerName) : r.alreadySettled !== true)) {
        throw new Error(problem);
    }
    if (r.won && !r.alreadySettled && (typeof r.rolled?.supply !== 'boolean' || typeof r.rolled.wr !== 'boolean'
        || ![r.supplySkim, r.wrSkim, r.supplyCaches, r.wrCaches, r.ryo, r.overflowLost].every(n => Number.isSafeInteger(n) && n >= 0)
        || r.overflowLost > r.supplyCaches + r.wrCaches)) throw new Error(problem);
    return r;
}

/** Convert held caches into standing points — type-locked (War Supply → clan 2:1,
 *  War Resource → village merit 1:1). Omit count to turn in everything held. */
export async function turnInInfilCaches(
    playerName: string,
    cache: InfilCachePool,
    count?: number,
    expectedHeld?: number,
): Promise<InfilTurnInResponse> {
    for (const n of [count, expectedHeld]) {
        if (n !== undefined && (!Number.isSafeInteger(n) || n < 1)) throw new Error('Invalid cache quantity.');
    }
    const out = await post<InfilTurnInResponse>({ action: 'turn-in', playerName, cache, count, expectedHeld });
    if (out?.ok === false) return out;
    const clan = cache === 'warSupply';
    if (out?.ok !== true || !out.character?.name || out.character.name !== playerName
        || !Number.isSafeInteger(out._saveVersion) || out._saveVersion < 1
        || out.dest !== (clan ? 'clan' : 'village')
        || !Number.isSafeInteger(out.points) || out.points < 1 || out.points > 250
        || out.consumed !== out.points * (clan ? 2 : 1) || (count !== undefined && out.consumed > count)
        || !Number.isSafeInteger(out.remaining) || out.remaining < 0
        || (expectedHeld !== undefined && out.consumed + out.remaining !== expectedHeld)) {
        throw new Error('Exchange unconfirmed. Reload to check your caches.');
    }
    return out;
}
