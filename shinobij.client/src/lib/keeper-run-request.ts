import { KEEPER_BOONS, type KeeperPathRecord } from "../../../shared/keeper-path-contract";
import type { Character } from "../types/character";
import { timedJsonPostInit } from "./json-post-init";
import { hasPlayerSave } from "./save-version";

type KeeperReply = { ok?: boolean; keeperPath?: KeeperPathRecord; character?: Character; _saveVersion?: number; error?: string };

function usableMap(record?: KeeperPathRecord): boolean {
    if (!record || !Number.isSafeInteger(record.clears) || !Number.isSafeInteger(record.best)) return false;
    const run = record.run;
    if (run === null) return true;
    if (!run || typeof run.runId !== "string" || !run.runId.trim() || !["active", "won", "lost"].includes(run.status)
        || !Array.isArray(run.nodes) || !run.nodes.length || !Number.isSafeInteger(run.resolve)
        || !run.boons || typeof run.boons !== "object" || Array.isArray(run.boons)
        || (run.boonOffer != null && (!Array.isArray(run.boonOffer)
            || !run.boonOffer.every(id => Object.hasOwn(KEEPER_BOONS, id))))) return false;
    return run.nodes.every(node => typeof node?.id === "string" && !!node.id
        && Array.isArray(node.links) && node.links.every(id => typeof id === "string")
        && Number.isSafeInteger(node.act) && Number.isSafeInteger(node.row) && Number.isSafeInteger(node.index)
        && (node.kind === "shrine" ? !node.opponent : ["fight", "elite", "boss"].includes(node.kind)
            && typeof node.opponent?.name === "string" && typeof node.opponent.key === "string"))
        && (!run.current || run.nodes.some(node => node.id === run.current))
        && (!run.position || run.nodes.some(node => node.id === run.position));
}

/** Reads need only a map. Each mutation must include its player's committed save. */
export async function keeperRunRequest(playerName: string, action: string, extra: Record<string, unknown> = {}): Promise<KeeperReply> {
    try {
        const response = await fetch("/api/card-clash/keeper-run", timedJsonPostInit({ ...extra, playerName, action }));
        const body = await response.json().catch(() => null) as KeeperReply | null;
        if (!response.ok || !body || body.ok !== true || !usableMap(body.keeperPath)) {
            return { error: typeof body?.error === "string" && body.error ? body.error : "The path could not be reached." };
        }
        if ((action !== "state" || body.character != null || body._saveVersion != null)
            && (!hasPlayerSave(body, playerName) || body._saveVersion < 1)) {
            return { error: "Your updated character could not be confirmed. Refresh the path before continuing." };
        }
        return body;
    } catch {
        return { error: "The path could not be reached." };
    }
}
