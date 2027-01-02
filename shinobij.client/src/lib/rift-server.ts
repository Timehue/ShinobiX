/*
 * rift-server: the rift quest's server calls and post-run claim. Server-
 * authoritative; the client never pays out. Kept out of the startup graph:
 * only WorldMap and a claim after a cleared rift ever need it.
 */
import { isPlayableWildSector } from "../../../shared/sector-geo";
import { gameToast } from "../components/GameToast";
import { timedJsonPostInit } from "./json-post-init";
import type { Character, VersionedCharacterCommit } from "../types/character";

const CLAIM_RETRY_MS = 30_000;
const CLAIM_MAX_ATTEMPTS = 5;

export type RiftResponse = {
    ok?: boolean;
    reason?: string;
    /** Monotonic save token returned by the authoritative rift endpoint. */
    _saveVersion?: number;
    activeRiftQuest?: Character["activeRiftQuest"];
    ryo?: number;
    totalRyo?: number;
    fateShards?: number;
    totalFateShards?: number;
    boneCharms?: number;
    totalBoneCharms?: number;
    veils?: number;
    /** The server's counted items after the Veil was added. */
    itemStacks?: Character["itemStacks"];
    cooldownUntil?: number;
    firstClear?: boolean;
    firstClearAt?: number;
    completedRiftId?: string;
    /** The breach condition taken on the run, whether it was kept, and what it added. */
    conditionId?: string;
    conditionMet?: boolean;
    conditionBonusRyo?: number;
    /** For a rift taken at a surge: whether closing it helped shut the mouth. */
    surgeCounted?: boolean;
    /** The committed save, on a paid claim or an already-closed one. */
    character?: Character;
};

const count = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) >= 0;
const unconfirmed = (): RiftResponse => ({ ok: false, reason: "offline" });

async function postRift(body: { playerName: string } & Record<string, unknown>): Promise<RiftResponse> {
    try {
        const res = await fetch("/api/sector/rift-quest", timedJsonPostInit(body));
        const data = await res.json() as RiftResponse;
        if (!res.ok || typeof data?.ok !== "boolean" || (data.ok && data.reason)) return unconfirmed();
        const saved = data.character;
        if (saved !== undefined && (!count(data._saveVersion) || typeof saved?.name !== "string"
            || saved.name.trim().toLowerCase() !== body.playerName.trim().toLowerCase())) return unconfirmed();
        return data;
    } catch {
        return unconfirmed();
    }
}

/** Seal the rift baseline + target sector (rejected if a rift is already active
 *  or on cooldown). With `surge`, the rift is taken at the open mouth of a rift surge. */
export async function acceptRift(playerName: string, riftId: string, surge = false): Promise<RiftResponse> {
    const reply = await postRift({ action: "accept", playerName, riftId, ...(surge ? { surge: true } : {}) });
    const quest = reply.activeRiftQuest;
    // The server can correct the preview sector. Only travel for the accepted quest.
    if (reply.ok && (!count(reply._saveVersion) || quest?.id !== riftId || quest.stage !== "travel"
        || !isPlayableWildSector(quest.targetSector) || !count(quest.baseline)
        || typeof quest.bossName !== "string" || !quest.bossName.trim())) return unconfirmed();
    return reply;
}

function validPayment(amount: unknown, total: unknown, saved: unknown): boolean {
    return count(amount) && (total === undefined || (count(total) && total >= amount
        && (saved === undefined || saved === total)));
}

export async function completeRift(playerName: string, riftId: string): Promise<RiftResponse> {
    const reply = await postRift({ action: "complete", playerName, riftId });
    const saved = reply.character;
    if (!reply.ok && reply.reason !== "none") return reply;
    if (saved?.activeRiftQuest || saved?.riftQuestBossReceipt) return unconfirmed();
    // A lost reply can come back as already closed. Recover the credited save.
    if (!reply.ok) return saved ? reply : unconfirmed();
    if ((reply.completedRiftId !== undefined && reply.completedRiftId !== riftId)
        || !count(reply.totalRyo) || !validPayment(reply.ryo, reply.totalRyo, saved?.ryo)
        || !validPayment(reply.fateShards, reply.totalFateShards, saved?.fateShards)
        || !validPayment(reply.boneCharms, reply.totalBoneCharms, saved?.boneCharms)
        || (reply.veils !== undefined && !count(reply.veils))
        || (reply.itemStacks !== undefined && !Array.isArray(reply.itemStacks))
        || ((!saved || reply.cooldownUntil !== undefined) && !count(reply.cooldownUntil))) return unconfirmed();
    return reply;
}
/** Keep the journal intact until the server confirms the displayed Rift. */
export async function abandonRift(
    playerName: string, expectedQuest: NonNullable<Character["activeRiftQuest"]>, commit: VersionedCharacterCommit,
): Promise<boolean> {
    const { ok, reason, character, _saveVersion } = await postRift({ action: "abandon", playerName, expectedQuest });
    if (!character || character.name !== playerName || !Number.isSafeInteger(_saveVersion) || Number(_saveVersion) < 0
        || (ok ? character.activeRiftQuest || character.riftQuestBossReceipt : reason !== "changed")) return false;
    return commit(character, _saveVersion) && ok === true;
}

/**
 * Complete a rift run's quest server-side and mirror the reward locally.
 * Extracted from App.tsx (line-budget): `apply` is setCharacter (functional so
 * it composes with the shrine-clear bonus). The server matches the accepted
 * seal, Gate run, and boss-combat receipt, single-use + daily-capped; a
 * failed/duplicate call is a no-op.
 */
export async function completeRiftRun(
    playerName: string,
    riftId: string,
    apply: (updater: (prev: Character | null) => Character | null) => void,
    log: (msg: string) => void,
    commit?: VersionedCharacterCommit,
    isCurrent: () => boolean = () => true,
): Promise<RiftResponse> {
    const account = playerName.trim().toLowerCase();
    const matchesQuest = (candidate: Character | null): candidate is Character =>
        candidate?.name.trim().toLowerCase() === account
        && (!candidate.activeRiftQuest || candidate.activeRiftQuest.id === riftId)
        && (!candidate.riftQuestBossReceipt || candidate.riftQuestBossReceipt.riftId === riftId);
    const resp = await completeRift(playerName, riftId);
    if (!isCurrent()) return { ok: false, reason: "superseded" };
    // The committed save also carries the save version, so the next autosave
    // does not run into a 409. A refused commit is not a failed claim: a newer
    // save is held, it already has this payout, and the coordinator reads the
    // stored save back. Mirroring here would write stale totals over that save
    // and pay the deltas twice, so the mirror is only for a reply without a save.
    const committed = commit && (resp.ok || resp.reason === "none") ? resp.character : undefined;
    if (committed) commit?.(committed, resp._saveVersion);
    const adopted = Boolean(committed);
    if (!resp.ok) {
        // The old silent `return` ate a full boss-clear whenever the seal had
        // lapsed (7d TTL) or was lost in the cutover, and left activeRiftQuest set
        // — which blocks nextRift() forever. Now surface every outcome, and when the
        // server self-heals a stranded rift (reason "none") clear the local mirror
        // too so the roaming giver can offer a fresh rift.
        if (resp.reason === "none") {
            if (!adopted) apply((prev) => matchesQuest(prev) ? ({ ...prev, activeRiftQuest: null, riftQuestBossReceipt: null }) : prev);
            log("This rift report is already closed. A new rift can appear.");
        } else if (resp.reason === "incomplete") {
            log("The rift boss wasn't registered as defeated. Defeat the boss, then return.");
        } else if (resp.reason === "wrong-rift") {
            log("That victory belongs to a different rift. Return to the accepted rift shown in your quest record.");
        } else if (resp.reason === "proof-missing-retry") {
            log("That older run could not be tied safely to this rift. The accepted rift remains open and key-free; enter it again to retry.");
        } else if (resp.reason === "daily-cap") {
            log("You've claimed all your rift rewards for today. Come back tomorrow.");
        }
        return resp;
    }
    if (!adopted) apply((prev) => matchesQuest(prev) ? ({
        ...prev,
        // The server wrote the post-credit balance; adopt it rather than re-adding
        // the delta to a local balance that may already be stale.
        ryo: typeof resp.totalRyo === "number" ? resp.totalRyo : (prev.ryo ?? 0) + (resp.ryo ?? 0),
        fateShards: resp.totalFateShards ?? ((prev.fateShards ?? 0) + (resp.fateShards ?? 0)),
        boneCharms: resp.totalBoneCharms ?? ((prev.boneCharms ?? 0) + (resp.boneCharms ?? 0)),
        itemStacks: resp.itemStacks ?? prev.itemStacks,
        activeRiftQuest: null,
        riftQuestBossReceipt: null,
        riftCooldownUntil: resp.cooldownUntil ?? prev.riftCooldownUntil,
        ...(resp.firstClear && resp.completedRiftId ? {
            riftFirstClears: {
                ...(prev.riftFirstClears ?? {}),
                [resp.completedRiftId]: { at: resp.firstClearAt ?? Date.now() },
            },
        } : {}),
    }) : prev);
    const parts = [`${resp.ryo ?? 0} ryo`];
    if (resp.fateShards) parts.push(`${resp.fateShards} fate shard${resp.fateShards === 1 ? "" : "s"}`);
    if (resp.boneCharms) parts.push(`${resp.boneCharms} bone charm${resp.boneCharms === 1 ? "" : "s"}`);
    if (resp.veils) parts.push(`${resp.veils} Veil of the Hollow`);
    const condition = !resp.conditionId ? "" : resp.conditionMet ? ` Breach condition kept: +${resp.conditionBonusRyo ?? 0} ryo.` : " Breach condition broken: no extra pay.";
    const surge = resp.surgeCounted === undefined ? "" : resp.surgeCounted ? " It helped to shut the surge's mouth." : " The surge was already over, so it did not count toward the mouth.";
    log(`Rift sealed. Quest reward: ${parts.join(", ")}.${condition}${surge}`);
    return resp;
}

/** True when a failed claim says nothing about the quest itself, so asking again can work. */
export function riftClaimShouldRetry(response: RiftResponse): boolean {
    return !response.ok && (response.reason === "offline" || response.reason === "run-open" || !response.reason);
}

/** Claims until the server answers or the attempts run out. Past the last
 *  attempt the receipt stays on the save, so the next load claims it. */
export async function runRiftClaim(
    playerName: string,
    riftId: string,
    apply: (updater: (prev: Character | null) => Character | null) => void,
    commit: VersionedCharacterCommit,
    isCurrent: () => boolean,
): Promise<void> {
    for (let attempt = 1; attempt <= CLAIM_MAX_ATTEMPTS; attempt += 1) {
        if (attempt > 1) await new Promise((resolve) => setTimeout(resolve, CLAIM_RETRY_MS));
        if (!isCurrent()) return;
        const response = await completeRiftRun(playerName, riftId, apply, (line) => gameToast(line, { kind: "info" }), commit, isCurrent);
        if (!riftClaimShouldRetry(response)) return;
    }
}
