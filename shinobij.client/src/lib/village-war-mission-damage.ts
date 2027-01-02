/*
 * The WAR half of the village-war daily mission, moved verbatim out of
 * lib/world-state.ts. Only the Logbook calls it, and the Logbook loads on
 * demand, but App imports world-state at startup, so while it lived there the
 * whole write rode the startup graph (scripts/check-build-size.mjs
 * INITIAL_GRAPH_GZIP_FAIL_BYTES). The shared war cache it adopts into stays in
 * world-state; this module only reaches it through world-state's exports.
 */
import type { Character } from "../types/character";
import { serverNow } from "./server-clock";
import {
    activeVillageWarsFor,
    loadVillageWar,
    applyAuthoritativeVillageWar,
    postVillageWarUpdate,
    villageWarHpMax,
    VILLAGE_WAR_MISSION_DAMAGE,
    type VillageWar,
} from "./world-state";

/** What a mission damage write did. `ok` is true only when the server accepted
 *  it, so a caller can never announce damage the server refused. */
export type VillageWarMissionDamageResult = { ok: boolean; note: string; war?: VillageWar | null; retryable?: boolean };

const VILLAGE_WAR_MISSION_ATTEMPTS = 3;
let villageWarMissionRetryMs = 400;
/** Test-only: shorten the pause between mission damage attempts. */
export function __setVillageWarMissionRetryMsForTest(ms: number): void {
    villageWarMissionRetryMs = ms;
}

/**
 * The cached row a mission damage write posts with its token. The server applies
 * the token's sealed damage itself and ignores this row's HP, so the winner, the
 * end time and the war-ground capture are never sent: the server stamps those,
 * and a stale capture flag would read as a client capture, which it refuses. The
 * enemy HP still carries the mission's damage, so a server that judged a mission
 * by the HP delta lands the same hit.
 */
function villageWarMissionPayload(war: VillageWar, enemyVillage: string) {
    const enemyHp = war.hp[enemyVillage] ?? villageWarHpMax(war, enemyVillage);
    return {
        id: war.id,
        ...(war.declarationGeneration ? { declarationGeneration: war.declarationGeneration } : {}),
        villages: war.villages,
        hp: { ...war.hp, [enemyVillage]: Math.max(0, enemyHp - VILLAGE_WAR_MISSION_DAMAGE) },
        warGroundSector: war.warGroundSector,
        warGroundHp: war.warGroundHp,
        startedAt: war.startedAt,
    };
}

export function missionWarsFor(village: string): VillageWar[] {
    const now = serverNow();
    return activeVillageWarsFor(village).filter(war => {
        const start = war.pendingUntil || war.startedAt;
        return !war.campaignVersion && start > 0 && start <= now && now - start <= 14 * 86_400_000;
    });
}

function sameDeclaration(row: Partial<VillageWar>, target: VillageWar): boolean {
    return row.id === target.id && row.startedAt === target.startedAt && row.declarationGeneration === target.declarationGeneration
        && Array.isArray(row.villages) && row.villages.length === 2 && target.villages.every(village => row.villages!.includes(village));
}

function missionReplyWar(value: unknown, target: VillageWar): VillageWar | null {
    const row = value as VillageWar | undefined;
    if (!row || !sameDeclaration(row, target) || !Number.isSafeInteger(row.updatedAt)
        || !target.villages.every(village => Number.isSafeInteger(row.hp?.[village]) && row.hp[village] >= 0)) return null;
    // The server can have accepted this hit before a newer poll, victory or
    // rematch arrived. Confirm the hit without undoing that later state.
    const latest = loadVillageWar(...target.villages);
    if (latest && (!sameDeclaration(latest, target) || latest.updatedAt > row.updatedAt || (latest.endedAt && !row.endedAt))) return row;
    return applyAuthoritativeVillageWar(row);
}

/**
 * Village-war daily mission: the WAR half only.
 *
 * The character half belongs to /api/village/war-mission (see
 * lib/world-reward-api.ts), which verifies the raid count against stored state,
 * pays the reward, and mints a single-use `warMissionToken` sealing the damage.
 * The caller commits that reward FIRST and only then calls this.
 *
 * The war half is a server command. This posts the token with the cached war
 * row, waits for the answer, and adopts the server's row into the shared cache.
 * The server applies the sealed damage and, when the enemy reaches 0, ends the
 * war with this village as the winner. Nothing here computes a winner or an end
 * time. It used to fire and forget, so the Logbook announced the damage even
 * when the server refused it.
 *
 * Only an outage or a settling row (a 5xx) is retried. The token is single-use
 * and the server answers a repeat with the row it already damaged, so a retry
 * can never land the damage twice. A 4xx refusal is final.
 *
 * The winner's Legendary War Crate is never granted here: `claimServerWarCrates`
 * claims it through /api/village/claim-war-crate on the next sweep.
 */
export async function applyVillageWarMissionDamage(
    character: Character, warMissionToken?: string, war = missionWarsFor(character.village)[0],
): Promise<VillageWarMissionDamageResult> {
    // No gate here: /api/village/war-mission already validated the raid count
    // and the claim order against STORED state, and has committed the reward by
    // the time this runs. Re-checking would refuse every time, because the
    // character handed in has the freshly incremented completed count.
    const enemyVillage = war?.villages.find(village => village !== character.village);
    if (!war || !war.villages.includes(character.village) || !enemyVillage) return { ok: false, note: "Mission reward claimed. Your village is not in an active war, so no war damage was dealt." };
    if (!warMissionToken) return { ok: false, note: `Mission reward claimed, but the server did not authorize its war damage, so ${enemyVillage} took none.` };
    let failure = "the server could not be reached";
    for (let attempt = 0; attempt < VILLAGE_WAR_MISSION_ATTEMPTS; attempt += 1) {
        if (attempt > 0) await new Promise(resolve => setTimeout(resolve, villageWarMissionRetryMs * attempt));
        let reply: { status: number; data: Record<string, unknown> | null };
        try {
            reply = await postVillageWarUpdate({ kind: "war", war: villageWarMissionPayload(war, enemyVillage), warMissionToken });
        } catch {
            failure = "the server could not be reached";
            continue;
        }
        if (reply.status >= 200 && reply.status < 300) {
            const dealt = reply.data?.dealt;
            const replay = reply.data?.replayed === true;
            const valid = replay || (typeof dealt === "number" && Number.isSafeInteger(dealt)
                && dealt > 0 && dealt <= VILLAGE_WAR_MISSION_DAMAGE);
            const adopted = valid && !reply.data?.error ? missionReplyWar(reply.data?.war, war) : null;
            if (!adopted) {
                failure = "the war server returned an incomplete confirmation";
                continue;
            }
            const victory = adopted.endedAt && adopted.winnerVillage === character.village
                ? " Your village won the war." + (adopted.warCrateId ? " Your Legendary War Crate is on its way." : "") : "";
            const detail = replay ? "War damage already recorded." : `${enemyVillage} HP -${dealt}.`;
            return { ok: true, war: adopted, note: `Village war mission complete. ${detail}${victory}` };
        }
        failure = String(reply.data?.error ?? "the war server did not answer");
        if (reply.status < 500) {
            if (reply.status === 401 || reply.status === 408 || reply.status === 429) break;
            missionReplyWar(reply.data?.war, war);
            return { ok: false, note: `Mission reward claimed. War damage declined. ${failure}` };
        }
    }
    return { ok: false, retryable: true, note: `Mission reward claimed. War damage is unconfirmed because ${failure}. Use Finish claim to retry.` };
}
