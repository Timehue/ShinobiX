import type { Dispatch, RefObject, SetStateAction } from "react";
import { capturePlayerSession } from "../authFetch";
import type { Character } from "../types/character";
import { notifyFieldTrailStateChanged, postFieldTrail } from "./field-trail-api";
import { playerSlug } from "./utils";
import type { FieldExploreProgress } from "./world-reward-api";

const loadMissionCatalog = () => import("../data/missions");

type ExploreContext = {
    characterRef: RefObject<Character | null>;
    commitVersionedCharacter: (next: Character, version: unknown) => boolean;
    setAcceptedMissionIds: Dispatch<SetStateAction<string[]>>;
    setMissionProgress: Dispatch<SetStateAction<Record<string, number>>>;
};

/** Apply the progress on the tile receipt or confirm an older expedition with the Mission Hall. */
export function createFieldExploreRecorder({
    characterRef, commitVersionedCharacter, setAcceptedMissionIds, setMissionProgress,
}: ExploreContext) {
    async function recordBuiltInMissionProgress(
        playerName: string,
        missionId: string,
        kind: "field-explore",
        worldExploreRequestId: string,
        runId: string,
    ): Promise<boolean> {
        if (!playerName || !runId || !worldExploreRequestId) return false;
        const expectedOwnerKey = playerSlug(playerName);
        const sameSession = capturePlayerSession();
        const priorRun = characterRef.current?.serverFieldMissionRuns?.[missionId]?.runId;
        try {
            const response = await fetch("/api/missions/record-progress", {
                method: "POST",
                signal: AbortSignal.timeout(20_000),
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    playerName,
                    missionId,
                    kind,
                    runId,
                    worldExploreRequestId,
                }),
            });
            const result = await response.json().catch(() => null) as {
                ok?: boolean;
                recorded?: boolean;
                missionId?: string;
                runId?: string;
                worldExploreRequestId?: string;
                evidenceId?: string;
                progress?: { exploreCount?: number; raidCount?: number };
            } | null;
            if (!response.ok || result?.recorded !== true || result.ok !== true || !result.progress) return false;
            const direct = "worldexplore_" + worldExploreRequestId;
            if (result.evidenceId === undefined
                || (direct.length <= 96 ? result.evidenceId !== direct
                    : result.worldExploreRequestId !== worldExploreRequestId || !/^worldexplore_[0-9a-f]{64}$/.test(result.evidenceId))
                || (result.missionId !== undefined && result.missionId !== missionId)
                || (result.runId !== undefined && result.runId !== runId)
                || (result.worldExploreRequestId !== undefined && result.worldExploreRequestId !== worldExploreRequestId)) return false;
            const { exploreCount, raidCount } = result.progress;
            if (!Number.isSafeInteger(exploreCount) || (exploreCount ?? -1) < 0
                || (raidCount !== undefined && (!Number.isSafeInteger(raidCount) || raidCount < 0))) return false;
            if (!sameSession()) return false;
            if (playerSlug(characterRef.current?.name ?? "") !== expectedOwnerKey) return false;
            const raidProgressKey = typeof result.progress.raidCount === "number"
                ? (await loadMissionCatalog()).missionRaidProgressKey(missionId)
                : "";
            if (playerSlug(characterRef.current?.name ?? "") !== expectedOwnerKey) return false;
            const active = characterRef.current?.serverFieldMissionRuns?.[missionId]?.runId;
            if (!sameSession() || (active !== runId && (active || priorRun))) return false;
            setMissionProgress((current) => ({
                ...current,
                [missionId]: result.progress!.exploreCount!,
                ...(raidProgressKey
                    ? { [raidProgressKey]: result.progress!.raidCount! }
                    : {}),
            }));
            notifyFieldTrailStateChanged(playerName, missionId);
            return true;
        } catch {
            // Stable explore receipt retries from WorldMap recovery.
            return false;
        }
    }

    async function recordMissionExplore(sector: number, worldExploreRequestId: string, fieldProgress?: FieldExploreProgress[]): Promise<boolean> {
        const owner = characterRef.current?.name ?? "";
        if (!owner) return false;
        const expectedOwnerKey = playerSlug(owner);
        if (fieldProgress) {
            const credited = fieldProgress.filter((entry) => entry.missionId && entry.runId && Number.isFinite(entry.exploreCount));
            if (credited.length) {
                setAcceptedMissionIds((current) => [...new Set([...current, ...credited.map((entry) => entry.missionId)])]);
                setMissionProgress((current) => Object.fromEntries([
                    ...Object.entries(current),
                    ...credited.map((entry) => [entry.missionId, Math.max(0, Math.floor(entry.exploreCount))]),
                ]));
            }
            for (const entry of credited) notifyFieldTrailStateChanged(owner, entry.missionId);
            return true;
        }
        const sameSession = capturePlayerSession();
        const missionCatalog = await loadMissionCatalog().catch(() => null);
        if (!missionCatalog || playerSlug(characterRef.current?.name ?? "") !== expectedOwnerKey) return false;
        if (!sameSession()) return false;
        const { builtinFetchMissions } = missionCatalog;
        const candidates = builtinFetchMissions.filter((mission) =>
            mission.type === "fetchExplore" &&
            !mission.id.startsWith("hunt-") &&
            mission.targetSector === sector
        );
        if (candidates.length === 0) return true;
        // Local accepted ids may be stale on a second device. Ask the server for
        // every built-in field contract targeting this tile; state:null is a
        // definitive inactive run, while transport/5xx remains retryable and
        // keeps the stable World explore operation parked.
        const activeRuns: Array<{ missionId: string; runId: string }> = [];
        for (const mission of candidates) {
            const state = await postFieldTrail({ playerName: owner, missionId: mission.id, action: "state" }).catch(() => null);
            if (!sameSession() || !state?.ok || !state.character) return false;
            if (playerSlug(characterRef.current?.name ?? "") !== expectedOwnerKey) return false;
            if (!commitVersionedCharacter(state.character, state._saveVersion)) return false;
            if (state.acceptedMissionIds) setAcceptedMissionIds(state.acceptedMissionIds);
            if (state.missionProgress) setMissionProgress(state.missionProgress);
            if (state.state?.runId) activeRuns.push({ missionId: mission.id, runId: state.state.runId });
        }
        if (activeRuns.length === 0) return true;
        const acknowledgements = await Promise.all(activeRuns.map(({ missionId, runId }) =>
            recordBuiltInMissionProgress(owner, missionId, "field-explore", worldExploreRequestId, runId)));
        return acknowledgements.every(Boolean);
    }

    return recordMissionExplore;
}
