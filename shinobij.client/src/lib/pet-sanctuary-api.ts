import type { Character } from "../types/character";
import type { Pet } from "../types/pet";
import { confirmedEconomySave } from "./economy-request-intent";

type ApiErrorBody = { ok?: boolean; error?: string; message?: string };

const unconfirmed = "Sanctuary change unconfirmed. Refresh the roster before trying again.";

async function readSanctuary<T>(url: string, init: RequestInit, message: string): Promise<T> {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    const timer = setTimeout(cancel, 20_000);
    const signal = init.signal;
    if (signal?.aborted) cancel();
    else signal?.addEventListener("abort", cancel, { once: true });
    try {
        const response = await fetch(url, { ...init, signal: controller.signal });
        const data = await response.json().catch(() => null) as (T & ApiErrorBody) | null;
        if (!response.ok || data?.ok !== true || data.error) {
            const reason = data?.message || data?.error;
            throw new Error(typeof reason === "string" && reason.trim() ? reason : message);
        }
        return data;
    } catch (error) {
        if (controller.signal.aborted && !signal?.aborted) throw new Error(message, { cause: error });
        throw error;
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", cancel);
    }
}

export type PetSanctuarySource = "wild" | "bred" | "roster";

export type PetSanctuaryItem = {
    schemaVersion: 1;
    pet: Pet;
    page: number;
    storedAt: number;
    source: PetSanctuarySource;
};

export type PetSanctuaryFilters = {
    search?: string;
    element?: string;
    rarity?: string;
    origin?: string;
};

export type PetSanctuaryListResponse = {
    ok: true;
    items: PetSanctuaryItem[];
    total: number;
    nextCursor: string | null;
    carriedCount: number;
    carriedCapacity: number;
};

export async function fetchPetSanctuary(
    playerName: string,
    filters: PetSanctuaryFilters = {},
    cursor?: string | null,
    signal?: AbortSignal,
): Promise<PetSanctuaryListResponse> {
    const query = new URLSearchParams({ playerName, limit: "24" });
    if (cursor) query.set("cursor", cursor);
    if (filters.search?.trim()) query.set("search", filters.search.trim());
    if (filters.element && filters.element !== "all") query.set("element", filters.element);
    if (filters.rarity && filters.rarity !== "all") query.set("rarity", filters.rarity);
    if (filters.origin && filters.origin !== "all") query.set("origin", filters.origin);
    const unavailable = "Sanctuary list unavailable. Try again.";
    const data = await readSanctuary<PetSanctuaryListResponse>(`/api/pet/sanctuary/list?${query}`, { cache: "no-store", signal }, unavailable);
    if (!Array.isArray(data.items) || !Number.isSafeInteger(data.total) || data.total < data.items.length
        || !data.items.every(item => item?.schemaVersion === 1 && typeof item.pet?.id === "string" && item.pet.id.trim()
            && typeof item.pet.name === "string" && !!item.pet.name.trim()
            && Number.isSafeInteger(item.storedAt) && item.storedAt >= 0 && Number.isFinite(new Date(item.storedAt).getTime()))
        || new Set(data.items.map(item => item.pet.id)).size !== data.items.length
        || (data.nextCursor !== null && (typeof data.nextCursor !== "string" || !/^\d+:\d+$/.test(data.nextCursor)
            || data.nextCursor === cursor))) throw new Error(unavailable);
    return data;
}

export type PetSanctuaryAction = "to-sanctuary" | "to-roster" | "release";

export async function transferPetSanctuary(args: {
    playerName: string;
    petId: string;
    action: PetSanctuaryAction;
    storedAt?: number;
}) {
    const data = await readSanctuary<{ ok: true; action: PetSanctuaryAction; replayed: boolean; pet: Pet; character: Character; _saveVersion: number }>("/api/pet/sanctuary/transfer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(args),
    }, unconfirmed);
    if (data.action !== args.action || data.pet?.id !== args.petId || typeof data.replayed !== "boolean"
        || !confirmedEconomySave(data, args.playerName) || !Array.isArray(data.character.pets)
        || data.character.pets.filter(pet => pet?.id === args.petId).length !== (args.action === "to-roster" ? 1 : 0)) {
        throw new Error(unconfirmed);
    }
    return data;
}