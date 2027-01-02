import { timedJsonPostInit } from "./json-post-init";
import type { Dispatch, SetStateAction } from "react";
import type { Character } from "../types/character";
import { questbookStage } from "./questbook";

type Epic = NonNullable<Character["activeQuestbook"]>;
type Action = "accept" | "advance" | "choose" | "claim" | "abandon";
type Reply = {
    ok: boolean;
    reason?: string;
    activeQuestbook?: Epic | null;
    _saveVersion?: number;
    advanced?: boolean;
    readyToClaim?: boolean;
    progress?: number;
    target?: number;
    ryo?: number;
    fateShards?: number;
    totalRyo?: number;
    totalFateShards?: number;
    title?: string;
    questTitles?: string[];
    questStandings?: string[];
    clearedRivalry?: boolean;
    cooldownUntil?: number;
    replayed?: boolean;
};

const whole = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) >= 0;
const strings = (items: unknown): items is string[] => Array.isArray(items) && items.every(s => typeof s === "string");

function validEpic(epic: Epic | null | undefined): epic is Epic | null {
    if (epic === null) return true;
    return !!epic && typeof epic.id === "string" && whole(epic.stage) && whole(epic.baseline)
        && whole(epic.target) && questbookStage(epic.id, epic.stage)?.count === epic.target
        && (epic.deadline == null || whole(epic.deadline))
        && (epic.choices === undefined || (!!epic.choices && typeof epic.choices === "object"
            && !Array.isArray(epic.choices) && strings(Object.values(epic.choices))));
}

/** Only the saved quest can establish a new baseline, deadline, or reward balance. */
export async function postQuestbook(
    character: Pick<Character, "name" | "activeQuestbook">,
    update: Dispatch<SetStateAction<Character | null>>,
    acceptVersion: ((version: number) => boolean) | undefined,
    action: Action,
    key?: string,
): Promise<Reply> {
    const { name, activeQuestbook } = character;
    if (action !== "accept" && !activeQuestbook) return { ok: false, reason: "none" };
    const response = await fetch("/api/sector/questbook", timedJsonPostInit({
        action, playerName: name,
        ...(action === "accept" ? { questId: key } : { expectedQuest: activeQuestbook, optionKey: key }),
    }));
    const data = await response.json() as Reply;
    if (!response.ok || typeof data?.ok !== "boolean") throw new Error("Quest not confirmed");
    if (data._saveVersion === undefined && (!data.ok || (action === "advance" && data.readyToClaim))) return data;
    const epic = data.activeQuestbook;
    const paid = action === "claim" && data.ok;
    if (!whole(data._saveVersion) || !validEpic(epic)
        || (data.ok && (paid || action === "abandon" ? epic !== null : epic?.id !== (action === "accept" ? key : activeQuestbook?.id)))
        || (data.ok && epic && questbookStage(epic.id, epic.stage)?.timer && !epic.deadline)
        || (paid && (!whole(data.totalRyo) || !whole(data.totalFateShards) || !whole(data.ryo)
            || !whole(data.fateShards) || !strings(data.questTitles) || !strings(data.questStandings)))) {
        throw new Error("Incomplete quest confirmation");
    }
    if (acceptVersion?.(data._saveVersion) === false) return { ok: false, reason: "changed" };
    update(prev => prev?.name === name ? {
        ...prev, activeQuestbook: epic,
        ...(paid ? {
            ryo: data.totalRyo!, fateShards: data.totalFateShards!,
            questTitles: data.questTitles, questStandings: data.questStandings,
            ...(data.clearedRivalry ? { wandererNemesis: null } : {}),
        } : {}),
    } : prev);
    return data;
}
