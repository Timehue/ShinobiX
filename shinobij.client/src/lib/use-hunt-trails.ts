import { useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { builtinHuntMissions } from "../data/missions";
import type { VersionedCharacterCommit } from "../types/character";
import { postWorldHunt, type WorldHuntState, type WorldHuntTrailView } from "./world-hunt-api";

type HuntSync = {
    playerName: string;
    acceptedMissionIds: string[];
    setAcceptedMissionIds: Dispatch<SetStateAction<string[]>>;
    setMissionProgress: Dispatch<SetStateAction<Record<string, number>>>;
    onVersionedCharacter: VersionedCharacterCommit;
    onServerVersion?: (version: number) => boolean;
    onMigrated?: (sector: number) => void;
};

/** Both surfaces show the same verified lead, including a pending pack's
 * decision sector. A slow or failed sibling read cannot replace that lead. */
export function useHuntTrails(sync: HuntSync) {
    const { playerName, acceptedMissionIds } = sync;
    const [authoritativeHuntStates, setStates] = useState<Record<string, WorldHuntTrailView>>({});
    const latest = useRef<HuntSync | null>(null);
    const version = useRef(0);
    const revisions = useRef(new Map<string, number>());
    // App recreates its save callbacks on render. Updating those callbacks
    // must not restart requests for every contract on the board.
    useLayoutEffect(() => {
        latest.current = sync;
        return () => { latest.current = null; };
    });

    const updateTrail = useCallback((missionId: string, trail?: WorldHuntTrailView | null) => {
        revisions.current.set(missionId, (revisions.current.get(missionId) ?? 0) + 1);
        setStates(current => {
            if (trail) return { ...current, [missionId]: trail };
            if (!current[missionId]) return current;
            const next = { ...current };
            delete next[missionId];
            return next;
        });
    }, []);

    const adoptHuntTrail = useCallback((missionId: string, result: WorldHuntState) => {
        const owner = latest.current;
        const { _saveVersion: incoming, character, state, missionProgress, acceptedMissionIds: ids } = result;
        if (!owner || owner.playerName !== playerName || incoming === undefined || incoming < version.current
            || !ids || !missionProgress || state === undefined || (state && state.missionId !== missionId)
            || (!result.ok && result.reason !== "already-claimed-today")) return false;
        const accepted = character ? owner.onVersionedCharacter(character, incoming) : owner.onServerVersion?.(incoming);
        if (!accepted) return false;
        version.current = incoming;
        owner.setAcceptedMissionIds(ids);
        // Only the sealed target win can pay. Keep the normal turn-in visible
        // even when the server's presentation counter is still one step short.
        owner.setMissionProgress(state?.claimable || state?.targetDefeated
            ? { ...missionProgress, [missionId]: state.requiredTracks } : missionProgress);
        updateTrail(missionId, state);
        return true;
    }, [playerName, updateTrail]);

    const acceptedKey = builtinHuntMissions.filter(m => acceptedMissionIds.includes(m.id)).map(m => m.id).sort().join("|");
    useEffect(() => {
        let cancelled = false;
        const ids = acceptedKey ? acceptedKey.split("|") : [];
        void (async () => {
            for (const missionId of ids) {
                const revision = revisions.current.get(missionId);
                const result = await postWorldHunt({ playerName, action: "state", missionId });
                if (cancelled) return;
                if (revision !== revisions.current.get(missionId) || !result.ok) continue;
                if (adoptHuntTrail(missionId, result) && result.migrated && result.state) {
                    latest.current?.onMigrated?.(result.state.sector);
                }
            }
        })();
        return () => { cancelled = true; };
    }, [acceptedKey, playerName, adoptHuntTrail]);

    return { authoritativeHuntStates, adoptHuntTrail, clearHuntTrail: updateTrail };
}
