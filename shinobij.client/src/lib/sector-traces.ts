/**
 * Sector traces client — footfall, trail signs and shrine offerings.
 *
 * Thin fetch wrappers over /api/sector/traces, /api/sector/trail-sign and
 * /api/sector/shrine-offer (auth headers are injected globally by authFetch).
 * Feature-flagged with the standard default-ON kill switch: set
 * localStorage["sectorTraces.v1"] = "off" to hide the whole surface.
 */

export type TrailSignView = {
    id: string;
    name: string;
    tile: number;
    text: string;
    at: number;
    sparks: number;
};

import { shrineForSector, shrineTier } from "../../../shared/shrines.js";
import type { SectorScar } from "../../../shared/sector-scars.js";
import { AMBIGUOUS_ACTION_MESSAGE } from "./ambiguous-action.js";
import { isRyoReceipt, economyIntentSettled, pendingEconomyIntent, readPendingEconomyIntent } from "./economy-request-intent.js";

export type ShrineOfferingView = { name: string; amount: number };

export type ShrineView = {
    id: string;
    name: string;
    theme: "village" | "hollow-gate" | "ancients";
    village?: string;
    region: string;
    lore: string;
    blessing: string;
    tier: number;
    total: number;
    weekTotal: number;
    topWeek: ShrineOfferingView[];
    lastWeek: { week: string; topWeek: ShrineOfferingView[] } | null;
};

export type SectorTracesView = {
    sector: number;
    footfallToday: number;
    signs: TrailSignView[];
    mySparked: string[];
    shrine?: ShrineView;
    /** Duels fought here recently, newest first (shared/sector-scars). */
    scars?: SectorScar[];
};

export type TraceChange = { shrine: ShrineView } | { signs: TrailSignView[]; playerName: string } | { sparkId: string; sparks: number };

/** An action may settle after closing and reopening the panel. Merge just
 * that action into the latest visit, keeping any newer signs and payments. */
export function applyTraceChange(view: SectorTracesView, change: TraceChange): SectorTracesView {
    if ("shrine" in change) {
        if (view.shrine && (change.shrine.id !== view.shrine.id || change.shrine.total < view.shrine.total)) return view;
        return { ...view, shrine: change.shrine };
    }
    if ("signs" in change) {
        const mine = (sign: TrailSignView) => sign.name === change.playerName;
        if ((change.signs.find(mine)?.at ?? 0) < (view.signs.find(mine)?.at ?? 0)) return view;
        const signs = change.signs.map(sign => {
            const old = view.signs.find(previous => previous.id === sign.id);
            return old && old.sparks > sign.sparks ? { ...sign, sparks: old.sparks } : sign;
        });
        return { ...view, signs };
    }
    const mySparked = view.mySparked.includes(change.sparkId) ? view.mySparked : [...view.mySparked, change.sparkId];
    return {
        ...view, mySparked,
        signs: view.signs.map(sign => sign.id === change.sparkId ? { ...sign, sparks: Math.max(sign.sparks, change.sparks) } : sign),
    };
}

export function isSectorTracesEnabled(): boolean {
    if (typeof window === "undefined") return false;
    try { return window.localStorage?.getItem("sectorTraces.v1") !== "off"; } catch { return true; }
}

export async function fetchSectorTraces(sector: number, player?: string): Promise<SectorTracesView | null> {
    try {
        const params = new URLSearchParams({ sector: String(sector) });
        if (player) params.set("player", player);
        const res = await fetch(`/api/sector/traces?${params}`, { method: "GET" });
        if (!res.ok) return null;
        const data = await res.json() as SectorTracesView & { ok?: boolean };
        if (data?.ok !== true || data.sector !== sector || !count(data.footfallToday) || !validSigns(data.signs)
            || !Array.isArray(data.mySparked) || !data.mySparked.every(id => typeof id === "string")
            || (data.shrine != null && !validShrine(data.shrine, shrineForSector(sector)?.id))) return null;
        return data;
    } catch {
        return null;
    }
}

export type TrailSignPostResult =
    | { ok: true; signs: TrailSignView[] }
    | { ok: false; message: string };

export async function leaveTrailSign(playerName: string, sector: number, tile: number, text: string): Promise<TrailSignPostResult> {
    try {
        const res = await fetch("/api/sector/trail-sign", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName, sector, tile, text }),
        });
        const data = await res.json() as { ok?: boolean; reason?: string; error?: string; signs?: TrailSignView[] };
        if (res.ok && data?.ok === true && validSigns(data.signs)) return { ok: true, signs: data.signs };
        if (data.reason === "daily-cap") return { ok: false, message: "You've posted enough signs for today. Leave room on the trail for others." };
        return { ok: false, message: typeof data?.error === "string" ? data.error : "The sign wouldn't take." };
    } catch {
        return { ok: false, message: "Couldn't reach the trail post." };
    }
}

export async function sparkTrailSign(playerName: string, sector: number, signId: string): Promise<{ ok: boolean; sparks?: number }> {
    try {
        const res = await fetch("/api/sector/trail-sign", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName, sector, action: "spark", signId }),
        });
        const data = await res.json() as { ok?: boolean; sparks?: number };
        return res.ok && data?.ok === true && count(data.sparks) ? { ok: true, sparks: data.sparks } : { ok: false };
    } catch {
        return { ok: false };
    }
}

export type ShrineOfferResult =
    | { ok: true; ryo: number; shrine: ShrineView; _saveVersion: number }
    | { ok: false; message: string };

/** True while an earlier offering of this exact amount is unconfirmed (see economy-request-intent). */
export function hasPendingShrineOffering(playerName: string, shrineId: string, amount: number): boolean {
    return readPendingEconomyIntent("shrine-offer", [playerName.trim().toLowerCase(), shrineId, amount]) !== null;
}

function count(value: unknown): value is number {
    return Number.isSafeInteger(value) && Number(value) >= 0;
}

function validSigns(signs: unknown): signs is TrailSignView[] {
    return Array.isArray(signs) && signs.every(sign => typeof sign?.id === "string" && typeof sign.name === "string"
        && typeof sign.text === "string" && count(sign.at) && count(sign.tile) && count(sign.sparks));
}

function validOfferingBoard(rows: ShrineOfferingView[]): boolean {
    return Array.isArray(rows) && rows.every(row => typeof row?.name === "string" && count(row.amount));
}

function validShrine(shrine: ShrineView | undefined, id: string | undefined): shrine is ShrineView {
    return !!shrine && !!id && shrine.id === id && count(shrine.total) && count(shrine.weekTotal)
        && shrine.tier === shrineTier(shrine.total) && validOfferingBoard(shrine.topWeek)
        && (shrine.lastWeek == null || validOfferingBoard(shrine.lastWeek.topWeek))
        && [shrine.name, shrine.region, shrine.lore, shrine.blessing].every(value => typeof value === "string");
}

export async function offerAtShrine(playerName: string, shrineId: string, amount: number): Promise<ShrineOfferResult> {
    // Pressing again after a lost answer resends the SAME id, so the server
    // returns the first result instead of taking a second offering.
    const intent = pendingEconomyIntent("shrine-offer", [playerName.trim().toLowerCase(), shrineId, amount]);
    try {
        const res = await fetch("/api/sector/shrine-offer", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName, shrineId, amount, requestId: intent.requestId }),
        });
        const data = await res.json().catch(() => null) as { ok?: boolean; error?: string; ryo?: number; shrine?: ShrineView; _saveVersion?: number } | null;
        const shrine = data?.shrine;
        if (res.ok && (data?.ok !== true || !isRyoReceipt(data.ryo, data._saveVersion) || !validShrine(shrine, shrineId))) {
            return { ok: false, message: AMBIGUOUS_ACTION_MESSAGE };
        }
        if (economyIntentSettled(res.status, data)) intent.complete();
        if (res.ok && shrine && data?._saveVersion && typeof data.ryo === "number") {
            return { ok: true, ryo: data.ryo, shrine, _saveVersion: data._saveVersion };
        }
        return { ok: false, message: typeof data?.error === "string" ? data.error : "The offering was not accepted." };
    } catch {
        return { ok: false, message: AMBIGUOUS_ACTION_MESSAGE };
    }
}
