/*
 * Sector War Garrison Assault — client API.
 *
 * Thin typed wrappers over the existing /api/village/sector-war route (the
 * garrison-start / garrison-resolve actions). Combat itself uses the normal
 * Solo PvE action/state routes (lib/solo-pve-api.ts) via the same
 * runtime-neutral Arena shell every other sealed AI fight uses — this module
 * owns only starting the assault and reporting its finished outcome.
 *
 * Auth headers are attached by the global authFetch interceptor; the server
 * cross-validates playerName against them.
 */
import type { SoloPveSession } from './solo-pve-api';
import type { Character } from '../types/character';
import { playerSlug } from './utils';
import { hasPlayerSave } from './save-version';
import { timedJsonPostInit } from './json-post-init';
import { readSectorSelection, writeSectorSelection } from './sector-selection';

const ROUTE = '/api/village/sector-war';
const UNCONFIRMED = 'Your garrison assault could not be confirmed. Retry or check the War Map.';
const validRun = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);

async function post<T>(body: Record<string, unknown>): Promise<T> {
    const res = await fetch(ROUTE, timedJsonPostInit(body));
    if (!res.ok) {
        const err = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(typeof err?.error === 'string' && err.error ? err.error : UNCONFIRMED);
    }
    return res.json().catch(() => { throw new Error(UNCONFIRMED); }) as Promise<T>;
}

export type GarrisonStartResponse =
    | {
        ok: true;
        replayed: boolean;
        settledPrevious?: undefined;
        runId: string;
        sector: number;
        contestId: string;
        defenderVillage: string;
        hush: { name: string };
        session: SoloPveSession;
    }
    | {
        // The attacker's previous assault on this sector had finished without
        // being reported; the server settled it now and returns ITS result
        // instead of opening another assault.
        ok: true;
        settledPrevious: true;
        runId: string;
        sector: number;
        contestId: string;
        defenderVillage: string;
        hush: { name: string };
        result: GarrisonResolveResponse;
    };

/** Assault the sector's Anbu garrison. Unlocks only after the contest has gone
 *  ~2h with no live-player battle (garrisonAssaultable in village-war-map.ts);
 *  a real defender fighting re-locks it. The server picks + seals the
 *  defending village's real appointed Anbu (their actual equipped jutsu, gear,
 *  weapons, and items) and returns a live Solo PvE session — resolved through
 *  the normal /api/solo-pve/action loop, never client-reported. An assault the
 *  player already has on the sector comes back instead: still live, it resumes;
 *  finished but unreported, it is settled and its result returned. */
export async function startGarrisonAssault(playerName: string, sector: number, resumeRunId?: string): Promise<GarrisonStartResponse> {
    const r = await post<GarrisonStartResponse>({ action: 'garrison-start', playerName, sector, resumeRunId });
    if (r?.ok !== true || r.sector !== sector || !validRun(r.runId) || (resumeRunId && r.runId !== resumeRunId)
        || typeof r.hush?.name !== 'string' || !r.hush.name.trim() || typeof r.contestId !== 'string' || !r.contestId
        || typeof r.defenderVillage !== 'string' || !r.defenderVillage) throw new Error(UNCONFIRMED);
    if (r.settledPrevious === true) {
        confirmReport(r.result, playerName);
    } else {
        const s = r.session;
        const encounter = s?.encounter;
        if (typeof r.replayed !== 'boolean' || (resumeRunId && !r.replayed)
            || s?.runtime !== 'solo-pve' || s.status !== 'active' || s.ownerSlug !== playerSlug(playerName)
            || s.sessionId !== r.runId || !s.player || !s.enemy || encounter?.kind !== 'sector-war-garrison'
            || encounter.bindingId !== r.runId || encounter.id !== String(sector)
            || encounter.metadata?.sector !== sector || encounter.metadata.contestId !== r.contestId
            || encounter.metadata.defenderVillage !== r.defenderVillage) throw new Error(UNCONFIRMED);
    }
    return r;
}

/** `lapsed`: the assault sat idle past GARRISON_IDLE_LAPSE_MINUTES and the
 *  server ended it as a walk-out (a loss). */
export type GarrisonResolveResponse =
    | {
        ok: true; outcome: 'stall' | 'superseded'; attackerPoints: number; defenderPoints: number;
        lapsed?: boolean;
        character: Character; _saveVersion: number;
    }
    | {
        ok: true; outcome: 'attacker' | 'garrison'; attackerWon: boolean;
        points: number; attackerPoints: number; defenderPoints: number; endsAt: number;
        lapsed?: boolean;
        character: Character; _saveVersion: number;
    };

/** Settle a FINISHED assault. Reads the authoritative Solo PvE session
 *  server-side (never a client claim) and applies win/loss to the SAME scored
 *  sector-war contest a live-defender fight would — half weight, capped. The
 *  server usually settled it already, the moment the fight ended; this then
 *  replays that cached result. */
export async function resolveGarrisonAssault(runId: string, playerName: string): Promise<GarrisonResolveResponse> {
    const report = await post<GarrisonResolveResponse>({ action: 'garrison-resolve', runId, playerName });
    confirmReport(report, playerName);
    return report;
}

function confirmReport(r: GarrisonResolveResponse, name: string) {
    const score = (n: number) => Number.isSafeInteger(n) && n >= 0;
    if (r?.ok !== true || !hasPlayerSave(r, name) || !score(r.attackerPoints) || !score(r.defenderPoints)
        || (r.lapsed !== undefined && typeof r.lapsed !== 'boolean')) throw new Error(UNCONFIRMED);
    if (r.outcome === 'stall' || r.outcome === 'superseded') return;
    if ((r.outcome !== 'attacker' && r.outcome !== 'garrison') || r.attackerWon !== (r.outcome === 'attacker')
        || !score(r.points) || !Number.isFinite(r.endsAt)) throw new Error(UNCONFIRMED);
}

// ─── the assault screen's hand-off and wording ───────────────────────────────

/** How long an assault may sit with no action before the server ends it as a
 *  walk-out (a loss). Mirrors GARRISON_ACTIVE_TTL_SECONDS in
 *  api/_sector-war-garrison-encounter.ts. Every action restarts the clock; the
 *  fight itself has no other time limit. */
export const GARRISON_IDLE_LAPSE_MINUTES = 45;

/** VillageWarMap launches an assault by writing `{ sector }` here. The screen
 *  adds the run it opened and, once that run's result is in, `done`. */
export const GARRISON_STASH_KEY = 'sectorWarGarrison.v1';

export type GarrisonStash = { sector: number; runId?: string; hushName?: string; done?: boolean };
type StashStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const tabStore: StashStore = {
    getItem: readSectorSelection,
    setItem: writeSectorSelection,
    removeItem: key => writeSectorSelection(key, null),
};

export function readGarrisonStash(store: StashStore | null = tabStore): GarrisonStash | null {
    try {
        const raw = store?.getItem(GARRISON_STASH_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        const { sector, runId, done } = parsed;
        if (typeof sector !== 'number' || !Number.isSafeInteger(sector) || sector < 1
            || (runId !== undefined && !validRun(runId)) || (done !== undefined && typeof done !== 'boolean')
            || (done && !runId)) return null;
        return {
            sector,
            ...(runId ? { runId } : {}),
            ...(typeof parsed.hushName === 'string' ? { hushName: parsed.hushName } : {}),
            ...(parsed.done === true ? { done: true } : {}),
        };
    } catch {
        return null;
    }
}

export function writeGarrisonStash(stash: GarrisonStash, store: StashStore | null = tabStore): void {
    try { store?.setItem(GARRISON_STASH_KEY, JSON.stringify(stash)); } catch { /* storage disabled */ }
}

export function clearGarrisonStash(store: StashStore | null = tabStore): void {
    try { store?.removeItem(GARRISON_STASH_KEY); } catch { /* storage disabled */ }
}

export type GarrisonMountPlan =
    | { kind: 'lost' }
    | { kind: 'show-result'; runId: string; hushName: string }
    | { kind: 'start'; sector: number; resumeRunId?: string };

/**
 * What a (re)mounted assault screen does with its hand-off.
 *
 * A FINISHED assault is never started over. Every mount used to call
 * garrison-start, and the server, finding that run settled, minted a brand-new
 * assault — so a refresh on the result screen walked the player into another
 * fight. A finished run now shows its result again (the server replays it).
 * Anything else calls garrison-start, which itself resumes a live run.
 */
export function garrisonMountPlan(stash: GarrisonStash | null): GarrisonMountPlan {
    if (!stash || (stash.done && !stash.runId)) return { kind: 'lost' };
    if (stash.done && stash.runId) return { kind: 'show-result', runId: stash.runId, hushName: stash.hushName ?? '' };
    return { kind: 'start', sector: stash.sector, ...(stash.runId ? { resumeRunId: stash.runId } : {}) };
}

/** The result screen's words. Every branch says what actually happened to the
 *  war: an assault that ended after the war did no longer "changes hands"
 *  nothing — it simply could not count. */
export function garrisonReportCopy(
    report: GarrisonResolveResponse | null,
    hushName: string,
    earlier = false,
): { title: string; detail: string; note?: string } {
    const name = hushName || 'The garrison';
    const note = earlier
        ? 'This was your earlier assault on this sector. It finished without being reported, so it has been recorded now.'
        : undefined;
    const withNote = (title: string, detail: string) => (note ? { title, detail, note } : { title, detail });
    if (!report) return withNote('Assault Over', 'The assault is over.');
    if (report.outcome === 'attacker') {
        return withNote('Garrison Fallen', report.points > 0
            ? `${name} fell. +${report.points} to your side's war score.`
            : `${name} fell, but the garrison's war-wide cap is already spent, so no points this time.`);
    }
    if (report.outcome === 'garrison') {
        return withNote('The Garrison Held', report.lapsed
            ? `Your assault sat idle for ${GARRISON_IDLE_LAPSE_MINUTES} minutes and counted as a retreat. The garrison scores for the defence.`
            : `${name} repelled your assault. The garrison scores for the defence.`);
    }
    if (report.outcome === 'superseded') {
        return withNote('Assault Over', 'The war on this sector was already over when this assault ended, so it no longer moves the score. The fight still cost what it cost.');
    }
    return withNote('Assault Over', 'The clash ended without a decision. No points changed hands.');
}
