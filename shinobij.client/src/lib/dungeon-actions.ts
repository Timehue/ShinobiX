import { useRef, useState } from "react";
import type { Character, VersionedCharacterCommit } from "../types/character";
import type { CreatorEvent } from "../types/vn";
import type { Screen } from "../types/core";
import { DUNGEON_VN_ID } from "../constants/game";
import { hiddenDungeonVnEvent } from "../data/vn-events";
import { dungeonElementForEvent } from "../data/elemental-dungeon-events";
import { ELEMENTAL_DUNGEONS, dungeonKeyToSpend } from "../../../shared/elemental-dungeons";
import { canonicalNarrativeEvent } from "./canonical-narrative";
import { gearDropRewardLine } from "./items";
import { retryDynamicImport } from "./lazyWithRetry";

export const loadDungeonPresentation = () => retryDynamicImport(() => import("./dungeon-presentation"));
const mutateDungeonRunServer = (playerName: string, action: "start" | "settle" | "abandon", token = "", presentationEventId?: string, relayCode?: string) =>
    import("./dungeon-api").then(api => api.mutateDungeonRunServer(playerName, action, token, presentationEventId, relayCode));

type DungeonSession = { epoch: number; name?: string; screen: Screen; run?: string; fighting: boolean };
type DungeonAction = { name: string; epoch: number; token: string; kind: "start" | "settle" | "abandon" };

type Options = {
    character: Character | null;
    screen: Screen;
    activeDungeonEvent: CreatorEvent | null;
    activeDungeonRunToken: string | null;
    creatorEvents: CreatorEvent[];
    current: () => DungeonSession;
    commitVersionedCharacter: VersionedCharacterCommit;
    enter: (event: CreatorEvent, token: string, returnScreen: Screen) => void;
    exit: (abandoned: boolean) => void;
};

export function useDungeonActions({
    character, screen, activeDungeonEvent, activeDungeonRunToken, creatorEvents, current, commitVersionedCharacter, enter, exit,
}: Options) {
    const lock = useRef<DungeonAction | null>(null);
    const [pending, setPending] = useState<DungeonAction | null>(null);

    // The lock closes synchronously, before React paints the pending state.
    // A request from an old login cannot block or release a later one.
    function begin(name: string, kind: DungeonAction["kind"], token: string) {
        const at = current();
        if (at.name !== name || at.screen !== screen || at.fighting
            || (kind !== "start" && (at.run !== token || screen !== "dungeon"))
            || (lock.current?.epoch === at.epoch && lock.current.name === name)) return null;
        const action = { name, epoch: at.epoch, token, kind };
        lock.current = action;
        setPending(action);
        function owns() {
            const now = current();
            return lock.current === action && now.name === name && now.epoch === at.epoch;
        }
        function here(expected = at.run) {
            const now = current();
            return owns() && now.screen === screen && !now.fighting && (!now.run || now.run === expected);
        }
        function finish() {
            if (lock.current !== action) return;
            lock.current = null;
            setPending(null);
        }
        return { owns, here, finish };
    }

    async function triggerDungeonEncounter(returnScreen: Screen, dungeonOverride?: CreatorEvent, freeRunToken = "", relayCode?: string) {
        if (!character) return;
        const event = dungeonOverride ?? canonicalNarrativeEvent(hiddenDungeonVnEvent, creatorEvents.find(item => item.id === DUNGEON_VN_ID));
        if (character.level < event.levelReq) return;
        const request = begin(character.name, "start", freeRunToken);
        if (!request) return;
        try {
            if (!dungeonOverride) {
                if (freeRunToken && request.here(freeRunToken)) enter(event, freeRunToken, returnScreen);
                return;
            }
            const element = dungeonElementForEvent(event.id);
            if (!element) return;
            if (!character.activeDungeonRun?.token && !dungeonKeyToSpend(character, element)) {
                alert(`You need a ${ELEMENTAL_DUNGEONS[element].keyName} or a Dungeon Key to open this relic dungeon.`);
                return;
            }
            const { dungeonEventForRun } = await loadDungeonPresentation();
            if (!request.here() || current().run !== character.activeDungeonRun?.token) return;
            const result = await mutateDungeonRunServer(character.name, "start", '', ELEMENTAL_DUNGEONS[element].id, relayCode);
            if (!request.owns()) return;
            // A newer save may already show this paid run. Never replace a different run.
            const applied = commitVersionedCharacter(result.character, result._saveVersion);
            if (!request.here(result.token) || (!applied && current().run !== result.token)) return;
            enter(dungeonEventForRun(result.character.activeDungeonRun, creatorEvents, event), result.token, returnScreen);
        } catch (error) {
            if (request.here()) alert(error instanceof Error ? error.message : "The dungeon seal is unavailable.");
        } finally {
            request.finish();
        }
    }

    async function closeDungeon(abandon: boolean) {
        if (!character || !activeDungeonEvent) return;
        const token = activeDungeonRunToken ?? character.activeDungeonRun?.token;
        if (!token) return alert("The dungeon run seal is missing. Reopen this dungeon from its entrance.");
        const request = begin(character.name, abandon ? "abandon" : "settle", token);
        if (!request) return;
        try {
            const result = abandon
                ? await mutateDungeonRunServer(character.name, "abandon", token)
                : await mutateDungeonRunServer(character.name, "settle", token);
            if (!request.owns()) return;
            commitVersionedCharacter(result.character, result._saveVersion);
            if (!request.here(token) || result.character.activeDungeonRun?.token) return;
            if (!abandon) {
                const gearFound = result.gearDropItemId;
                const bonus = result.medallion ? `\n+1 ${result.medallion} · Use in Profile → Make Model\n` : " ";
                const pay = hiddenDungeonVnEvent.currencyRewards;
                alert(result.alreadyApplied
                    ? `${activeDungeonEvent.name} cleared. You already collected this reward.`
                    : `${activeDungeonEvent.name} cleared.${bonus}+${pay?.boneCharms ?? 0} Bone Charms, +${pay?.auraStones ?? 0} Aura Stones, +${pay?.fateShards ?? 0} Fate Shards, +1 Dungeon Legendary Relic.${gearFound ? `\n${gearDropRewardLine(gearFound) ?? ""}` : ""}`);
            }
        } catch (error) {
            if (!request.here()) return;
            if (!abandon) {
                alert(error instanceof Error ? error.message : "The dungeon reward could not be verified.");
                return;
            }
            alert("Leaving could not be confirmed. Check the dungeon entrance to resume a saved run.");
        } finally {
            request.finish();
        }
        exit(abandon);
    }

    const busy = pending?.name === character?.name && pending?.token === character?.activeDungeonRun?.token ? pending?.kind : undefined;
    return {
        triggerDungeonEncounter,
        leaveDungeon: () => closeDungeon(true),
        completeDungeon: () => closeDungeon(false),
        dungeonBusy: busy === "settle" || busy === "abandon" ? busy : undefined,
        isDungeonBusy: () => lock.current?.epoch === current().epoch && lock.current?.name === character?.name,
    };
}
