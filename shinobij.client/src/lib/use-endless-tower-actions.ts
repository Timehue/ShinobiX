import { useLayoutEffect, useRef, useState } from "react";
import type { Character, VersionedCharacterCommit } from "../types/character";
import { gameToast } from "../components/GameToast";
import {
    mutateEndlessRun,
    startEndlessWave,
    type EndlessMutationResult,
    type EndlessWaveStartResult,
} from "./endless-api";

export type EndlessServerFight = EndlessWaveStartResult & { runToken: string };

export type EndlessTowerActionsOptions = {
    character: Character;
    commitCharacter: VersionedCharacterCommit;
    captureSessionScope: (name: string) => { signal: AbortSignal; isCurrent: () => boolean };
};

export function useEndlessTowerActions({ character, commitCharacter, captureSessionScope }: EndlessTowerActionsOptions) {
    const actionRef = useRef(false);
    const mounted = useRef(false);
    useLayoutEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);
    const settlement = useRef<{ id: string; promise: Promise<EndlessMutationResult> } | null>(null);
    const [endlessFight, setEndlessFight] = useState<EndlessServerFight | null>(null);

    async function openWave(playerName: string, runToken: string) {
        const scope = captureSessionScope(playerName);
        if (!mounted.current || !scope.isCurrent()) return;
        const started = await startEndlessWave(playerName, runToken, scope.signal);
        if (!mounted.current || !scope.isCurrent()) return;
        settlement.current = null;
        setEndlessFight({ ...started, runToken });
    }

    async function startEndlessBattle() {
        if (actionRef.current) return;
        actionRef.current = true;
        try {
            const scope = captureSessionScope(character.name);
            const result = await mutateEndlessRun(character.name, "start", {}, scope.signal);
            if (!scope.isCurrent()) return;
            if (result.error || !result.character || !result.run?.runToken) {
                throw new Error(result.error || "The Endless Tower did not return an active run.");
            }
            if (!commitCharacter(result.character, result._saveVersion)) {
                throw new Error("Your character changed. Check the current tower run before entering.");
            }
            await openWave(character.name, result.run.runToken);
        } catch (error) {
            if (mounted.current) alert(error instanceof Error ? error.message : "The Endless Tower is unavailable.");
        } finally {
            actionRef.current = false;
        }
    }

    function settleEndlessFight(waveRunId: string, playerName: string): Promise<EndlessMutationResult> {
        const fight = endlessFight;
        if (!fight || fight.runId !== waveRunId || playerName !== character.name) {
            return Promise.reject(new Error("The active Endless wave no longer matches this fight."));
        }
        if (settlement.current?.id === waveRunId) return settlement.current.promise;
        const scope = captureSessionScope(playerName);
        const promise = mutateEndlessRun(playerName, "settle", {
            runToken: fight.runToken,
            waveRunId,
        }, scope.signal).then((result) => {
            if (!scope.isCurrent() || result.error || !result.character || !result.outcome) {
                throw new Error(result.error || "The tower could not verify this wave.");
            }
            if (!commitCharacter(result.character, result._saveVersion)) {
                throw new Error("The tower has a newer save. Retry to check this wave.");
            }
            if (!mounted.current || settlement.current?.id !== waveRunId) return result;
            if (result.outcome === "win" && result.character.endlessTowerRun?.runToken !== fight.runToken) {
                closeEndlessFight();
                gameToast("This run has already ended. Check your latest tower progress.");
            } else if (result.outcome === "win" && !result.replayed) {
                const notices = [
                    result.milestone?.boneCharms ? `+${result.milestone.boneCharms} Bone Charms` : "",
                    result.milestone?.fateShards ? `+${result.milestone.fateShards} Fate Shards` : "",
                    fight.wave % 10 === 0 ? "Restore up to 33% of max HP and 50% of max chakra and stamina" : "",
                ].filter(Boolean);
                if (notices.length > 0) gameToast(`${fight.wave}-Kill Milestone! ${notices.join(" · ")}.`);
            }
            return result;
        }).catch((error) => {
            if (settlement.current?.id === waveRunId) settlement.current = null;
            throw error;
        });
        settlement.current = { id: waveRunId, promise };
        return promise;
    }

    async function nextEndlessWave() {
        if (!endlessFight || actionRef.current) return;
        actionRef.current = true;
        try {
            await openWave(character.name, endlessFight.runToken);
        } catch (error) {
            if (mounted.current) alert(error instanceof Error ? error.message : "The next Endless wave could not start.");
        } finally {
            actionRef.current = false;
        }
    }

    async function bankEndlessRewards() {
        const runToken = endlessFight?.runToken ?? character.endlessTowerRun?.runToken;
        if (!runToken || actionRef.current) return;
        actionRef.current = true;
        try {
            const scope = captureSessionScope(character.name);
            const result = await mutateEndlessRun(character.name, "cashout", { runToken }, scope.signal);
            if (!scope.isCurrent()) return;
            if (result.error || !result.character) throw new Error(result.error || "The tower could not bank this run.");
            const applied = commitCharacter(result.character, result._saveVersion);
            if (!mounted.current) return;
            closeEndlessFight();
            if (!applied) {
                gameToast("Run closed. Check the latest balance.");
                return;
            }
            gameToast(result.forfeitedWave
                ? `Wave ${result.forfeitedWave} was left unfinished and counts as lost, so this run ended with nothing banked.`
                : result.creditedRyo ? `Tower rewards banked. +${result.creditedRyo.toLocaleString()} ryo.`
                    : "Run ended. No ryo was banked.");
        } catch (error) {
            if (mounted.current) alert(error instanceof Error ? error.message : "The tower could not bank this run.");
        } finally {
            actionRef.current = false;
        }
    }

    function closeEndlessFight() {
        settlement.current = null;
        setEndlessFight(null);
    }

    return {
        endlessFight,
        startEndlessBattle,
        settleEndlessFight,
        nextEndlessWave,
        bankEndlessRewards,
        closeEndlessFight,
    };
}
