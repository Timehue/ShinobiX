import { playerSlug } from "./utils";
import type { Character } from "../types/character";

export type RaidReportOutboxStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const KEY_PREFIX = "pvpRaidReportOutbox.v1:";
export const RAID_REPORT_OUTBOX_MAX_AGE_MS = 25 * 60 * 60 * 1000;

export type RaidReportOutboxEntry = {
    battleId: string;
    sector: number;
    addedAt: number;
};

export type RaidReportMissionComplete = { id: string; name: string; xpReward: number };

export type RaidReportAcknowledgement = {
    entry: RaidReportOutboxEntry;
    fetchMissionsCredited: string[];
    missionsCompleted: RaidReportMissionComplete[];
    character?: Character;
    saveVersion?: number;
    territoryDamage: number;
    sector: number | null;
};

export type RaidReportDrainResult = {
    playerName: string;
    acknowledgements: RaidReportAcknowledgement[];
};

const liveEntries = new Map<string, RaidReportOutboxEntry[]>();
const flushInFlight = new Map<string, Promise<RaidReportDrainResult | undefined>>();

const storageKey = (player: string) => `${KEY_PREFIX}${playerSlug(player)}`;

function defaultStorage(): RaidReportOutboxStorage | null {
    try {
        return typeof localStorage === "undefined" ? null : localStorage;
    } catch {
        return null;
    }
}

function cleanEntries(value: unknown, now = Date.now()): RaidReportOutboxEntry[] {
    if (!Array.isArray(value)) return [];
    const seen = new Set<string>();
    return value
        .filter((entry): entry is RaidReportOutboxEntry => !!entry && typeof entry === "object"
            && typeof (entry as RaidReportOutboxEntry).battleId === "string"
            && (entry as RaidReportOutboxEntry).battleId.trim().length > 0
            && (entry as RaidReportOutboxEntry).battleId.length <= 160
            && Number.isInteger((entry as RaidReportOutboxEntry).sector)
            && (entry as RaidReportOutboxEntry).sector >= 0
            && (entry as RaidReportOutboxEntry).sector <= 999
            && Number.isFinite((entry as RaidReportOutboxEntry).addedAt)
            && (entry as RaidReportOutboxEntry).addedAt > 0
            && (entry as RaidReportOutboxEntry).addedAt <= now + 5 * 60 * 1000
            && now - (entry as RaidReportOutboxEntry).addedAt <= RAID_REPORT_OUTBOX_MAX_AGE_MS)
        .map((entry) => ({ ...entry, battleId: entry.battleId.trim() }))
        .filter((entry) => {
            if (seen.has(entry.battleId)) return false;
            seen.add(entry.battleId);
            return true;
        })
        .slice(-20);
}

function writeEntries(
    player: string,
    entries: RaidReportOutboxEntry[],
    storage: RaidReportOutboxStorage | null,
): void {
    const key = playerSlug(player);
    if (!key) return;
    const cleaned = cleanEntries(entries);
    if (cleaned.length > 0) liveEntries.set(key, cleaned);
    else liveEntries.delete(key);
    if (!storage) return;
    try {
        if (cleaned.length > 0) storage.setItem(storageKey(player), JSON.stringify(cleaned));
        else storage.removeItem(storageKey(player));
    } catch { /* live memory still preserves same-session retry in private mode */ }
}

export function readRaidReportOutbox(
    player: string,
    storage: RaidReportOutboxStorage | null = defaultStorage(),
): RaidReportOutboxEntry[] {
    const key = playerSlug(player);
    if (!key) return [];
    let stored: unknown[] = [];
    if (storage) {
        try {
            const raw = storage.getItem(storageKey(player));
            const saved: unknown = raw ? JSON.parse(raw) : [];
            if (Array.isArray(saved)) stored = saved;
        } catch { stored = []; }
    }
    const merged = cleanEntries([...(stored ?? []), ...(liveEntries.get(key) ?? [])]);
    writeEntries(player, merged, storage);
    return merged;
}

export function enqueueRaidReport(
    player: string,
    battleId: string,
    sector: number,
    storage: RaidReportOutboxStorage | null = defaultStorage(),
): void {
    const id = battleId.trim();
    if (!playerSlug(player) || !id || id.length > 160 || !Number.isInteger(sector) || sector < 0 || sector > 999) return;
    const entries = readRaidReportOutbox(player, storage);
    if (entries.some((entry) => entry.battleId === id)) return;
    writeEntries(player, [...entries, { battleId: id, sector, addedAt: Date.now() }], storage);
}

export function removeRaidReport(
    player: string,
    battleId: string,
    storage: RaidReportOutboxStorage | null = defaultStorage(),
): void {
    writeEntries(player, readRaidReportOutbox(player, storage).filter((entry) => entry.battleId !== battleId), storage);
}

type Reporter = (playerName: string, entry: RaidReportOutboxEntry, signal?: AbortSignal) => Promise<RaidReportAcknowledgement | null>;

export async function postPvpRaidReport(
    playerName: string,
    entry: RaidReportOutboxEntry,
    signal?: AbortSignal,
): Promise<RaidReportAcknowledgement | null> {
    try {
        const deadline = AbortSignal.timeout(12_000);
        const response = await fetch("/api/missions/report-raid", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName, battleId: entry.battleId }),
            signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
        });
        const data = await response.json().catch(() => null) as {
            ok?: boolean;
            battleId?: unknown;
            fetchMissionsCredited?: unknown;
            missionsCompleted?: unknown;
            raidProgression?: {
                battleId?: unknown;
                fetchMissionsCredited?: unknown;
                missionsCompleted?: unknown;
                territoryDamage?: unknown;
                sector?: unknown;
            };
            character?: Character;
            _saveVersion?: number;
            territoryDamage?: unknown;
            sector?: unknown;
        } | null;
        // The exact credited-id array is the authoritative ACK, including an
        // empty array. Bare HTTP 200 or alreadyReported without that projection
        // stays parked so a rolling server cannot silently discard mission UI.
        const projectedCredits = data?.raidProgression?.fetchMissionsCredited ?? data?.fetchMissionsCredited;
        if (!response.ok || data?.ok !== true || !Array.isArray(projectedCredits)
            || !projectedCredits.every((id): id is string => typeof id === "string" && !!id.trim())) return null;
        // During rollout older receipts can omit the id. Never attach an
        // explicitly different battle or location to the requested entry.
        for (const proof of [data, data.raidProgression]) {
            if (proof?.battleId !== undefined && proof.battleId !== entry.battleId) return null;
            if (proof?.sector != null && proof.sector !== entry.sector) return null;
        }
        const credited = Array.from(new Set(projectedCredits.map(id => id.trim())));
        const missionsCompleted = data.raidProgression?.missionsCompleted ?? data.missionsCompleted ?? [];
        if (!Array.isArray(missionsCompleted) || !missionsCompleted.every((mission): mission is RaidReportMissionComplete =>
            !!mission && typeof mission.id === "string" && !!mission.id.trim()
            && typeof mission.name === "string" && !!mission.name.trim()
            && Number.isFinite(mission.xpReward) && mission.xpReward >= 0)) return null;
        const { character, _saveVersion: saveVersion } = data;
        if (character !== undefined && (typeof character?.name !== "string"
            || playerSlug(character.name) !== playerSlug(playerName)
            || !Number.isSafeInteger(saveVersion) || (saveVersion ?? 0) < 1)) return null;
        const territoryDamage = data.raidProgression?.territoryDamage ?? data.territoryDamage ?? 0;
        const sector = data.raidProgression?.sector ?? data.sector ?? null;
        if (typeof territoryDamage !== "number" || !Number.isFinite(territoryDamage) || territoryDamage < 0
            || (sector !== null && (typeof sector !== "number" || !Number.isSafeInteger(sector)))) return null;
        return {
            entry,
            fetchMissionsCredited: credited,
            missionsCompleted,
            ...(character ? { character } : {}),
            ...(Number.isSafeInteger(saveVersion) ? { saveVersion } : {}),
            territoryDamage,
            sector,
        };
    } catch (error) {
        if (signal?.aborted) throw error;
        return null;
    }
}

export async function flushRaidReportOutbox(
    playerName: string,
    storage: RaidReportOutboxStorage | null = defaultStorage(),
    reporter: Reporter = postPvpRaidReport,
    signal?: AbortSignal,
    options: {
        battleId?: string;
        deliver?: (report: RaidReportDrainResult) => Promise<void | false>;
    } = {},
): Promise<RaidReportDrainResult | undefined> {
    const key = playerSlug(playerName);
    if (!key) return undefined;
    if (signal?.aborted) throw new DOMException("PvP completion scope changed.", "AbortError");
    // A scoped completion must own an abortable request. Joining a background
    // no-signal flight could leave the 12s completion timeout stuck behind an
    // unresolved promise and poison subsequent retries through the dedupe map.
    const dedupe = !signal && !options.battleId && !options.deliver;
    const existing = dedupe ? flushInFlight.get(key) : undefined;
    if (existing) return existing;
    const entries = readRaidReportOutbox(playerName, storage)
        .filter(entry => options.battleId === undefined || entry.battleId === options.battleId);
    if (entries.length === 0) return undefined;
    const flight = (async () => {
        const acknowledgements: RaidReportAcknowledgement[] = [];
        for (const entry of entries) {
            if (signal?.aborted) throw new DOMException("PvP completion scope changed.", "AbortError");
            const acknowledged = await reporter(playerName, entry, signal);
            if (acknowledged?.entry.battleId !== entry.battleId) continue;
            if (signal?.aborted) throw new DOMException("PvP completion scope changed.", "AbortError");
            if (options.deliver) {
                // The server can replay a committed win. Keep its local receipt
                // until the owner can actually restore the credited missions.
                if (await options.deliver({ playerName, acknowledgements: [acknowledged] }) === false) continue;
                if (signal?.aborted) throw new DOMException("PvP completion scope changed.", "AbortError");
                removeRaidReport(playerName, entry.battleId, storage);
            }
            acknowledgements.push(acknowledged);
        }
        // If an account change cancelled any part of the drain, the caller
        // cannot display even the earlier receipts. Leave those for replay.
        if (signal?.aborted) throw new DOMException("PvP completion scope changed.", "AbortError");
        if (!options.deliver) {
            for (const { entry } of acknowledgements) removeRaidReport(playerName, entry.battleId, storage);
        }
        return { playerName, acknowledgements };
    })();
    if (dedupe) flushInFlight.set(key, flight);
    try {
        return await flight;
    } finally {
        if (dedupe && flushInFlight.get(key) === flight) flushInFlight.delete(key);
    }
}

/** A live reward claim can also present progress without a stored entry. */
export type RaidReportPresentation = {
    playerName: string;
    acknowledgements: Array<Omit<RaidReportAcknowledgement, "entry"> & { entry: { battleId: string } }>;
};

/** A retry belongs to this login only. Coalesce online events during a request. */
export function watchRaidReports(
    player: string,
    deliver: (report: RaidReportPresentation, scope: { signal: AbortSignal; isCurrentScope(): boolean }) => Promise<void>,
): () => void {
    const controller = new AbortController();
    const { signal } = controller;
    const scope = { signal, isCurrentScope: () => !signal.aborted };
    let busy = false;
    let again = false;
    const drain = () => {
        if (signal.aborted) return;
        if (busy) { again = true; return; }
        busy = true;
        void flushRaidReportOutbox(player, undefined, postPvpRaidReport, signal, {
            // One temporarily unreadable mission must not hold up other wins.
            deliver: report => deliver(report, scope).catch(() => false as const),
        }).catch(() => {
            // Cancellation leaves undelivered entries for the next login.
        }).finally(() => {
            busy = false;
            if (again) { again = false; drain(); }
        });
    };
    window.addEventListener("online", drain);
    drain();
    return () => {
        controller.abort();
        window.removeEventListener("online", drain);
    };
}

/** Fail closed unless this exact battle received an authoritative server ACK. */
export function requireRaidReportAcknowledgement(
    result: RaidReportDrainResult | undefined,
    battleId: string,
): RaidReportAcknowledgement {
    const acknowledgement = result?.acknowledgements.find(entry => entry.entry.battleId === battleId);
    if (!acknowledgement) throw new Error("The raid result is not recorded yet. Press Retry.");
    return acknowledgement;
}
