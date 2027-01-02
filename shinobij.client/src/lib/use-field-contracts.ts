import { useCallback, useEffect, useLayoutEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { gameConfirm } from "../components/GameAlert";
import { gameToast } from "../components/GameToast";
import { DAILY_MISSION_LIMIT } from "../constants/game";
import { builtinFetchMissions, missionRaidProgressKey, missionRaidRequirement } from "../data/missions";
import type { Character, VersionedCharacterCommit } from "../types/character";
import type { CreatorMission } from "../types/missions";
import { hasDailyMissionSlot } from "./character-progress";
import { postClaimMission, recoverMissionClaim, claimReasonMessage, claimHttpFailureMessage, type ClaimMissionResult } from "./claim-mission";
import { rewardSummary, statPointNote } from "./currency";
import { postFieldTrail, type FieldTrailResult } from "./field-trail-api";
import { useFieldTrailRefreshVersion } from "./use-field-trail-refresh";
import { requireServerSettlement } from "./server-settlement-gate";

type FieldContracts = {
    character: Character;
    acceptedMissionIds: string[];
    missionProgress: Record<string, number>;
    setAcceptedMissionIds: Dispatch<SetStateAction<string[]>>;
    setMissionProgress: Dispatch<SetStateAction<Record<string, number>>>;
    onVersionedCharacter: VersionedCharacterCommit;
    applySuccessfulMissionClaim: (result: Extract<ClaimMissionResult, { applied: true }>) => void;
    onReward: (message: { title: string; reward: string }) => void;
};

/** The hall and logbook share one field ledger. The caller owns the visit guard and reward display. */
export function useFieldContracts({
    character, acceptedMissionIds, missionProgress, setAcceptedMissionIds, setMissionProgress,
    onVersionedCharacter, applySuccessfulMissionClaim, onReward,
}: FieldContracts) {
    const onVersionedCharacterRef = useRef(onVersionedCharacter);
    useLayoutEffect(() => { onVersionedCharacterRef.current = onVersionedCharacter; }, [onVersionedCharacter]);

    const adoptFieldTrail = useCallback((result: FieldTrailResult): boolean => {
        if (!result.character || !onVersionedCharacterRef.current(result.character, result._saveVersion)) return false;
        if (result.acceptedMissionIds) setAcceptedMissionIds(result.acceptedMissionIds);
        if (result.missionProgress) setMissionProgress(result.missionProgress);
        return true;
    }, [setAcceptedMissionIds, setMissionProgress]);
    const acceptedFieldMissionKey = acceptedMissionIds
        .filter((id) => builtinFetchMissions.some((mission) => mission.id === id))
        .sort()
        .join("|");
    const acceptedFieldMissionIds = acceptedFieldMissionKey ? acceptedFieldMissionKey.split("|") : [];
    const fieldTrailRefreshVersion = useFieldTrailRefreshVersion(character.name, acceptedFieldMissionIds);
    const acceptedFieldRunKey = acceptedFieldMissionIds
        .map((id) => `${id}:${character.serverFieldMissionRuns?.[id]?.runId ?? ""}`)
        .join("|");
    const fieldTrailScope = `${character.name.trim().toLowerCase()}|${acceptedFieldMissionKey}|${acceptedFieldRunKey}`;
    const fieldTrailScopeRef = useRef(fieldTrailScope);
    useLayoutEffect(() => { fieldTrailScopeRef.current = fieldTrailScope; }, [fieldTrailScope]);

    // Per-render callbacks must not spend another state read on every render.
    const adoptFieldTrailRef = useRef(adoptFieldTrail);
    useEffect(() => { adoptFieldTrailRef.current = adoptFieldTrail; }, [adoptFieldTrail]);
    useEffect(() => {
        const owner = character.name;
        const ids = acceptedFieldMissionKey ? acceptedFieldMissionKey.split("|") : [];
        if (ids.length === 0) return;
        let cancelled = false;
        const controller = new AbortController();
        const requestScope = fieldTrailScope;
        void (async () => {
            for (const missionId of ids) {
                if (cancelled || fieldTrailScopeRef.current !== requestScope) return;
                let result: FieldTrailResult;
                try { result = await postFieldTrail({ playerName: owner, missionId, action: "state" }, controller.signal); }
                catch { if (controller.signal.aborted) return; else continue; }
                if (cancelled || fieldTrailScopeRef.current !== requestScope) return;
                if (!adoptFieldTrailRef.current(result)) continue;
                if (result.migrated) gameToast("An older field contract was updated to the current rules.", { kind: "info" });
            }
        })();
        return () => { cancelled = true; controller.abort(); };
    }, [acceptedFieldMissionKey, acceptedFieldRunKey, character.name, fieldTrailRefreshVersion, fieldTrailScope]);

    async function acceptFetchMission(mission: CreatorMission, signal: AbortSignal) {
        if (!requireServerSettlement("fieldHuntMissions")) return;
        if (!builtinFetchMissions.some((entry) => entry.id === mission.id)) {
            return alert("This creator field mission is awaiting a published server contract. Nothing was accepted.");
        }
        if (character.level < mission.levelReq) return alert(`Requires level ${mission.levelReq}.`);
        if (acceptedMissionIds.includes(mission.id)) return;
        if (!hasDailyMissionSlot(character)) return alert(`Daily mission limit reached (${DAILY_MISSION_LIMIT}/${DAILY_MISSION_LIMIT}). Resets at midnight UTC.`);
        const result = await postFieldTrail({ playerName: character.name, missionId: mission.id, action: "accept" });
        if (signal.aborted) return;
        const adopted = adoptFieldTrail(result);
        if (!result.ok) return alert(result.error === "mission_not_eligible"
            ? claimReasonMessage(result.reason ?? "not-yet-unlocked", result as Parameters<typeof claimReasonMessage>[1])
            : result.error ?? "The Mission Hall could not accept this contract.");
        if (!adopted) return alert("The Mission Hall accepted this contract, but your updated progress could not be loaded. Reopen the board to load it.");
        if (result.reason === "already-claimed-today") {
            return alert("That contract was already claimed today. The Mission Hall refreshed your ledger instead of accepting it again.");
        }
        if (!result.state) return alert("The Mission Hall did not issue an active run. Reopen the board before attempting this contract.");
        const raidReq = missionRaidRequirement(mission);
        alert(`${mission.name} accepted. Explore Sector ${mission.targetSector} ${mission.exploreCount} times${raidReq > 0 ? ` and raid a guard at any of the other three villages ${raidReq} time(s)` : ""}. Claim the reward at the Mission Hall.`);
    }
    async function abandonFetchMission(mission: CreatorMission, signal: AbortSignal) {
        if (!builtinFetchMissions.some((entry) => entry.id === mission.id)) {
            return alert("This assignment is not on the mission board any more, so it can't be abandoned.");
        }
        // Same danger confirm as the Hunter Board: the server zeroes this run's explore and raid progress.
        if (!await gameConfirm(`Abandon "${mission.name}"? You'll lose your progress on this contract.`, { title: "Abandon contract", confirmLabel: "Abandon", danger: true, signal }) || signal.aborted) return;
        const result = await postFieldTrail({ playerName: character.name, missionId: mission.id, action: "abandon" });
        if (signal.aborted) return;
        const adopted = adoptFieldTrail(result);
        if (!result.ok) return alert(result.error ?? "The Mission Hall could not abandon this contract.");
        if (!adopted) return alert("The Mission Hall is still syncing this contract. Reopen the board to recover it.");
    }

    // Server-authoritative field claims. Unknown/creator-authored mission ids are
    // rejected by the server instead of paid locally.
    async function claimFetchMission(mission: CreatorMission, signal: AbortSignal) {
        if (!requireServerSettlement("fieldHuntMissions")) return;
        const progress = missionProgress[mission.id] ?? 0;
        const raidReq = missionRaidRequirement(mission);
        const raidProgress = missionProgress[missionRaidProgressKey(mission.id)] ?? 0;
        if (progress < mission.exploreCount) return alert(`Explore Sector ${mission.targetSector} ${mission.exploreCount - progress} more time(s).`);
        if (raidProgress < raidReq) return alert(`Raid one of the other three villages ${raidReq - raidProgress} more time(s).`);
        if (!hasDailyMissionSlot(character)) return alert(`Daily mission limit reached (${DAILY_MISSION_LIMIT}/${DAILY_MISSION_LIMIT}). Resets at midnight UTC.`);
        const result = await postClaimMission(character.name, "field", mission.id);
        if (signal.aborted) return;
        if (result === null) return alert("Could not reach the server. Try again.");
        recoverMissionClaim(result, onVersionedCharacter);
        if (result.ok === false) return alert(claimHttpFailureMessage(result));
        if (result.applied === true) {
            applySuccessfulMissionClaim(result);
            setAcceptedMissionIds((prev) => prev.filter((id) => id !== mission.id));
            setMissionProgress((prev) => ({ ...prev, [mission.id]: 0, [missionRaidProgressKey(mission.id)]: 0 }));
            onReward({ title: mission.name, reward: `${statPointNote(result.reward.statPoints)}${rewardSummary(result.reward.ryo, result.reward.stamina, result.reward.currency, character)}${result.statBudget ? ` · Stat points today: ${result.statBudget.spent} / ${result.statBudget.cap}` : ""}` });
            return;
        }
        if (result.applied === false) {
            if (result.reason === "already-claimed-today"
                || result.reason === "already-claimed"
                || result.reason === "not-accepted"
                || result.reason === "field-run-required") {
                // A dropped claim ACK can replay after the server already paid
                // and cleared this exact run. Re-read the durable field ledger
                // so the paid character/version and cleared card arrive together;
                // never manufacture that reconciliation from local counters.
                const state = await postFieldTrail({ playerName: character.name, missionId: mission.id, action: "state" }, signal).catch(() => null);
                if (signal.aborted) return;
                if (!state || !adoptFieldTrail(state)) {
                    return alert("The reward status is still syncing with the Mission Hall. Try Claim again to reconcile it safely.");
                }
                return alert(claimReasonMessage(result.reason, result));
            }
            if (result.serverProgress) {
                // Self-heal the stale-claim trap, mirroring HunterBoard's hunt fix.
                // Local explore/raid counters are optimistic; the server receipt is
                // the truth. When they disagree the card renders "Claim Reward"
                // forever — full bar, permanent rejection, nothing the player can
                // do. Snap local progress back to what the server actually witnessed
                // so the objectives relight and the work can be redone.
                const { exploreCount, raidCount } = result.serverProgress;
                setMissionProgress((prev) => ({
                    ...prev,
                    [mission.id]: Math.min(mission.exploreCount, Math.max(0, exploreCount)),
                    [missionRaidProgressKey(mission.id)]: Math.min(raidReq, Math.max(0, raidCount)),
                }));
                const exploresLeft = Math.max(0, mission.exploreCount - exploreCount);
                const raidsLeft = Math.max(0, raidReq - raidCount);
                const remaining = [
                    exploresLeft > 0 ? `Explore Sector ${mission.targetSector} ${exploresLeft} more time${exploresLeft === 1 ? "" : "s"}` : "",
                    raidsLeft > 0 ? `Raid another village ${raidsLeft} more time${raidsLeft === 1 ? "" : "s"}` : "",
                ].filter(Boolean).join(". ");
                return alert(
                    `The Mission Hall only logged ${exploreCount}/${mission.exploreCount} sweeps${raidReq > 0 ? ` and ${raidCount}/${raidReq} village raids` : ""} for this contract, so it can't be paid yet. Your board has been corrected. ${remaining ? remaining + "." : "Reopen the board to refresh the contract."}`,
                );
            }
            return alert(claimReasonMessage(result.reason, result));
        }
    }

    return { acceptFetchMission, abandonFetchMission, claimFetchMission };
}
