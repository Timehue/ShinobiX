/**
 * Sector Contracts client — the day's posted work.
 *
 * WHICH sectors are posted and what they ask is pure and deterministic in
 * `shared/sector-contracts.ts`, so the world map can mark the whole board with
 * no request at all. Only this player's PROGRESS and whether they have been
 * paid live on the server, because those are the parts a client could lie
 * about — so those are the only two things this module fetches.
 *
 * Auth headers are injected globally by authFetch, same as the other sector
 * endpoints, so plain `fetch` is correct here.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { cleanReactiveContracts, contractAcceptsWorkAt, parseSectorContract, sectorContractFor, utcDayOf, type ReactiveContract, type SectorContract } from "../../../shared/sector-contracts";
import { serverNow } from "./server-clock";
import { isRyoReceipt } from "./economy-request-intent";

export type SectorContractStatus = {
    contract: SectorContract | null;
    progress: number;
    claimed: boolean;
    claimable: boolean;
    /** Would work landing right now count? False on a night contract in daylight. */
    acceptingWork: boolean;
};

export const NO_SECTOR_CONTRACT: SectorContractStatus =
    Object.freeze({ contract: null, progress: 0, claimed: false, claimable: false, acceptingWork: false });

/*
 * The board is computed locally, which is what makes marking ~67 map markers
 * free — but it also means the client would happily keep marking contracts after
 * DISABLE_SECTOR_CONTRACTS turned them off server-side, because nothing local
 * knows. The route answers 404 when the switch is set, so the first such answer
 * latches here and the whole surface goes quiet: no marks, no cards, no fetches.
 *
 * The window is one request wide (markers stay until something asks the server
 * once), and it self-heals rather than needing a reload. Deliberately one-way
 * for the session: a switch thrown mid-incident should not flicker back on.
 */
let serverDisabled = false;

/*
 * The day's reacting sectors (shared/sector-contracts.ts): up to two postings the
 * server seals each UTC day from world events. One small public read per day;
 * until it lands, the board is the plain hashed one, and the arrival re-renders
 * the map through the revision store below.
 */
let reactive: { day: string; list: ReactiveContract[] } | null = null;
let boardRequest: { day: string; retryAt: number } | null = null;
function reactiveFor(day: string): ReactiveContract[] {
    if (reactive?.day === day) return reactive.list;
    // Rendering the map asks once per marker. Share the request and back
    // off after a transient failure or an expired board served at midnight.
    if (boardRequest?.day !== day || Date.now() >= boardRequest.retryAt) {
        const current = { day, retryAt: Infinity };
        boardRequest = current;
        void fetch(`/api/sector/contract?board=1&day=${day}`, { signal: AbortSignal.timeout(15_000) })
            .then(async response => {
                if (current !== boardRequest) return;
                if (response.status === 404) {
                    serverDisabled = true;
                    bumpSectorContractRevision();
                    return;
                }
                if (!response.ok) return;
                const data = await response.json();
                if (current !== boardRequest || data?.ok !== true || data.day !== day || !Array.isArray(data.reactive)) return;
                reactive = { day, list: cleanReactiveContracts(data.reactive) };
                bumpSectorContractRevision();
            })
            .catch(() => { /* Keep the regular board available during an outage. */ })
            .finally(() => { current.retryAt = Date.now() + 20_000; });
    }
    return [];
}

/** Today's contract for a sector, computed locally — no request, no waiting. */
export function localSectorContract(sector: number, now: number = serverNow()): SectorContract | null {
    if (serverDisabled) return null;
    const day = utcDayOf(now);
    return sectorContractFor(sector, day, undefined, reactiveFor(day));
}

/** Does this sector carry work today? Used to mark the world-map board. */
export function sectorHasContract(sector: number, now: number = serverNow()): boolean {
    return localSectorContract(sector, now) !== null;
}

/** Test hook. */
export function __resetSectorContractFeatureState(): void {
    serverDisabled = false;
    reactive = null; boardRequest = null;
}

function cleanStatus(data: unknown, sector: number): SectorContractStatus {
    const raw = data && typeof data === "object" ? data as Record<string, unknown> : {};
    // PARSE, do not cast. The card multiplies by `target` and calls
    // `.toLocaleString()` on `ryo`, so a half-formed contract would throw during
    // render and take the sector panel with it.
    const contract = parseSectorContract(raw.contract);
    if (raw.ok !== true || !contract || contract.sector !== sector) return NO_SECTOR_CONTRACT;
    const progress = typeof raw.progress === "number" && Number.isSafeInteger(raw.progress) && raw.progress > 0 ? raw.progress : 0;
    const claimed = raw.claimed === true;
    return {
        contract,
        progress,
        claimed,
        claimable: !claimed && raw.claimable === true && progress >= contract.target,
        // Recomputed locally rather than trusted from the payload: the answer
        // goes stale the moment the world crosses into or out of night, and the
        // card is on screen for longer than that boundary is far away. Uses the
        // SERVER clock (lib/server-clock), so it matches the gate the server
        // actually enforces even on a device whose own clock is wrong.
        acceptingWork: contractAcceptsWorkAt(contract, serverNow()),
    };
}

/** This player's standing on a sector's contract. Null means "ask again later". */
export async function fetchSectorContract(playerName: string, sector: number): Promise<SectorContractStatus | null> {
    try {
        const params = new URLSearchParams({ playerName, sector: String(sector) });
        const res = await fetch(`/api/sector/contract?${params}`, { method: "GET", signal: AbortSignal.timeout(15_000) });
        // 404 is the kill switch answering, not an error: the feature is off.
        // Latch it so the map stops marking a board the server will not honour.
        if (res.status === 404) {
            serverDisabled = true;
            bumpSectorContractRevision();
            return NO_SECTOR_CONTRACT;
        }
        if (!res.ok) return null;
        return cleanStatus(await res.json(), sector);
    } catch {
        return null;
    }
}

export type SectorContractClaim =
    | { ok: true; ryo: number; totalRyo: number; saveVersion: number }
    | { ok: false; message: string; paid?: { totalRyo: number; saveVersion: number } };

const CLAIM_REFUSALS: Record<string, string> = {
    "no-contract": "There is no contract posted here today.",
    "already-claimed": "You have already been paid for this contract.",
    incomplete: "The work isn't finished yet.",
};

export async function claimSectorContract(playerName: string, sector: number): Promise<SectorContractClaim> {
    try {
        const res = await fetch("/api/sector/contract", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName, sector }),
            signal: AbortSignal.timeout(20_000),
        });
        const data = await res.json() as {
            ok?: boolean; reason?: string; error?: string; claimed?: boolean; claimable?: boolean;
            ryo?: number; totalRyo?: number; _saveVersion?: number; contract?: { sector?: number };
        };
        if (res.ok && data?.ok === true && (data.contract === undefined || data.contract?.sector === sector)
            && typeof data.ryo === "number" && Number.isSafeInteger(data.ryo) && data.ryo > 0
            && typeof data.totalRyo === "number" && data.totalRyo >= data.ryo
            && typeof data._saveVersion === "number" && isRyoReceipt(data.totalRyo, data._saveVersion)) {
            return { ok: true, ryo: data.ryo, totalRyo: data.totalRyo, saveVersion: data._saveVersion };
        }
        const reason = typeof data?.reason === "string" ? data.reason : "";
        const message = Object.hasOwn(CLAIM_REFUSALS, reason) ? CLAIM_REFUSALS[reason]
            : typeof data?.error === "string" && data.error ? data.error : "The contract could not be settled.";
        // A lost first reply can leave the wallet behind. A replay returns
        // the current total, which may be below the original bounty by now.
        if (res.ok && data?.ok === false && reason === "already-claimed" && data.claimed === true
            && data.claimable === false && parseSectorContract(data.contract)?.sector === sector
            && typeof data.totalRyo === "number" && typeof data._saveVersion === "number"
            && isRyoReceipt(data.totalRyo, data._saveVersion)) {
            return { ok: false, message, paid: { totalRyo: data.totalRyo, saveVersion: data._saveVersion } };
        }
        return { ok: false, message };
    } catch {
        return { ok: false, message: "Couldn't reach the contract board." };
    }
}

/* ── Live status for the selected sector ─────────────────────────────────── */

/*
 * A tiny external store rather than a prop chain: the explore response is
 * handled deep inside WorldMap, and the contract card is rendered from the
 * command panel, so threading a revision between them would mean a new prop on
 * every layer in between. `bumpSectorContractRevision()` is one call at the
 * explore site; the hook below re-reads on it. Same shape as the village-intel
 * cache revision this file sits beside.
 */
let revision = 0;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

const readRevision = () => revision;

/** Call after anything that could have moved contract progress (an explore). */
export function bumpSectorContractRevision(): void {
    revision += 1;
    for (const listener of listeners) listener();
}

/**
 * This player's contract standing on the selected sector, refreshed when the
 * sector changes and after every explore.
 *
 * Unposted sectors never reach the network: `sectorHasContract` is a pure local
 * computation over the same shared module the server uses, and on any given day
 * only SECTOR_CONTRACT_SLOTS of the ~66 wild sectors carry work — so selecting
 * a sector normally costs nothing at all.
 */
export function useSectorContract(sector: number | null, playerName: string): SectorContractStatus | null {
    const rev = useSyncExternalStore(subscribe, readRevision, readRevision);
    // A different player or UTC day can have different progress on the same posting.
    const now = serverNow();
    const day = utcDayOf(now);
    const [answer, setAnswer] = useState<{ sector: number; playerName: string; day: string; status: SectorContractStatus } | null>(null);
    useEffect(() => {
        void rev;
        if (sector == null || !playerName || !sectorHasContract(sector)) return;
        let alive = true;
        void fetchSectorContract(playerName, sector).then((next) => {
            if (alive && next) setAnswer({ sector, playerName, day, status: next });
        });
        return () => { alive = false; };
    }, [sector, playerName, day, rev]);
    if (sector == null || !sectorHasContract(sector, now) || answer?.sector !== sector
        || answer.playerName !== playerName || answer.day !== day) return null;
    const { status } = answer;
    if (!status.contract) return status;
    if (status.contract.day !== day) return null;
    const acceptingWork = contractAcceptsWorkAt(status.contract, now);
    return status.acceptingWork === acceptingWork ? status : { ...status, acceptingWork };
}
