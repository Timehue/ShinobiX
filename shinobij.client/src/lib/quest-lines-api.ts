import { requestWorldTravel, type TravelOrder, type TravelReply } from "./player-travel";
import type { CoastFloor } from "../../../shared/coast-world-rules";
/*
 * Quest lines (api/quests/lines.ts) and the coast's map (api/coast/world.ts).
 *
 * The client holds no copy of the quest catalogue or of the coast. It asks the
 * server what the player's quests are and what the coast looks like, names a
 * quest and an action, and draws the answer. Every outcome is the server's.
 */
import type { Character, VersionedCharacterCommit } from "../types/character";
import { confirmedEconomySave, economyIntentSettled, pendingEconomyIntent, readPendingEconomyIntent } from "./economy-request-intent";

export type QuestPlace = { sector: number; sectorName: string; name?: string };
export type QuestItemCount = { itemId: string; name: string; count: number; have: number };
export type QuestRecipe = { stageKey: string; place?: QuestPlace; inputs: QuestItemCount[]; output: { itemId: string; name: string; count: number } };
type QuestHold = { name: string; tool: string; toolItemId: string; have: number };
export type QuestFight = { name: string; model: string; /** The foe's painted face, by name (lib/coast-quest-scene castPortrait). */ face: string; sector: number; level: number; hold?: QuestHold; thenHolds?: QuestHold[]; resupply?: { boss: string; item: string } };
export type QuestStage = {
    index: number;
    at?: number;
    kind: "speak" | "reach" | "enter" | "gather" | "make" | "deliver" | "drop" | "boss" | "choice";
    text: string;
    place?: QuestPlace;
    need?: QuestItemCount;
    deliveryReservation?: { target: number; message: string };
    recipe?: QuestRecipe;
    fight?: QuestFight;
    choice?: { prompt: string; place?: string; options: { key: string; label: string; blurb: string }[] };
    /** An enter step's things to find inside: the station on each floor, and whether it has been found. */
    clues?: { key: string; floor: number; station: string; found: boolean }[];
};
export type QuestLine = {
    id: string; series: string; title: string; world: "home" | "coast"; marks: number; stages: number;
    state: "done" | "ready" | "active" | "open" | "locked";
    reason?: string; needLevel: number; needMarks: number;
    giver: string; giverName: string; offerAt?: QuestPlace;
    stage?: QuestStage; remake?: QuestRecipe; committed?: boolean; gearChance?: number;
    /** Optional journal illustrations for badges and equipment named by the server. */
    rewardArtKeys?: string[];
    /** What is being said right now: the offer, the step's lines, or the closing scene. An empty speaker is narration; `face` names a cast member's painted face. */
    talk?: { speaker: string; text: string; face?: string }[];
    /** The quest's painting, by name (lib/coast-journal-art). Rounds and side tales have none. */
    art?: string;
    /** The painting behind what is being said: the quest's own, or its region's. */
    backdrop?: string;
    /** The story theme a scene of this plays under, named by the server for the region it is said in. */
    score?: string;
    /** One sentence on where the quest stands when it is not under way: locked and why, on offer and where, ready, or finished. */
    note?: string;
};
export type QuestSite = {
    id: string; name: string; questId: string; sector: number; approach: number; target: number;
    activity: "harvesting" | "mining" | "fishing"; level: number; itemId: string;
    kept?: boolean; need: number; have: number; remaining: number; refillAt: number;
};
export type QuestLinesList = {
    ok: true; notebook?: Record<string, { active: boolean; result?: string }>; coastWork?: Record<string, number>; marks: number; lines: QuestLine[]; sites: QuestSite[];
    coast: {
        level: number; boat: boolean; region: number; sealed?: number[]; docks?: { sector: number; name: string }[];
        /** Who stands where for this player: each keeper at their counter, and a boss a quest has reached (api/quests/_coast-presence.ts). */
        /** `room` is where a keeper stands inside their site's ground-floor room, in tiles from its top left. */
        figures?: { sector: number; tile: number; label: string; model: string; site: string; image?: string; boss?: boolean; questIds?: string[]; room?: [number, number] }[];
        /** The people of the coast for this player: where each stands, the painted face to draw them with, and the one line they say. */
        leaders?: { id: string; name: string; title: string; faction: string; site: string; sector: number; tile: number; portrait: string; standing: string; brief: string }[];
        people?: { sector: number; tile: number; label: string; model: string; face: string; say: string }[];
        /** Where a quest can be taken or moved on: a sector, and the site in it when there is one. */
        places?: { sector: number; site?: string; questIds?: string[] }[];
        /** The sector where the player's clan has rematch depots standing (api/coast/_rematch.ts). */
        rematchSector?: number;
        rematchSectors?: number[];
    };
};
export type QuestActionReply = {
    progress?: import('../../../shared/coast-room-duties').RoomDutyProgress;
    coastWork?: Record<string, number>;
    ok: boolean; reason?: string; error?: string;
    character?: Character; _saveVersion?: number;
    [key: string]: unknown;
};

async function post(playerName: string, body: Record<string, unknown>): Promise<QuestActionReply> {
    try {
        const response = await fetch("/api/quests/lines", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName, ...body }),
            signal: AbortSignal.timeout(12_000),
        });
        const data = await response.json().catch(() => null) as QuestActionReply | null;
        if (!response.ok || typeof data?.ok !== "boolean" || (data.error !== undefined && typeof data.error !== "string")) {
            return { ok: false, reason: data?.reason, error: typeof data?.error === "string" ? data.error : "The quest record could not be reached. Try again." };
        }
        // A repeat claim acknowledges the finished quest without paying again.
        const claim = body.action === "claim" && data.ok;
        if ((claim && data.id !== body.questId)
            || ((data.character !== undefined || (claim && data.replayed !== true)) && !confirmedEconomySave(data, playerName))) {
            return { ok: false, error: "Your quest update could not be confirmed. Check the journal again." };
        }
        return data;
    } catch {
        return { ok: false, error: "The quest record could not be reached. Try again." };
    }
}

export async function loadQuestLines(playerName: string): Promise<QuestLinesList | null> {
    const data = await post(playerName, { action: "list" });
    if (!data.ok) return null;
    const list = data as unknown as QuestLinesList;
    const rows = (value: unknown) => Array.isArray(value)
        && value.every(row => row && typeof row === "object" && !Array.isArray(row));
    const { coast } = list;
    if (!Number.isFinite(coast?.level) || !rows(list.lines) || !rows(list.sites)
        || [coast.places, coast.figures, coast.docks, coast.leaders, coast.people].some(a => a != null && !rows(a))
        || coast.places?.some(p => p.questIds != null && !Array.isArray(p.questIds))
        || list.lines.some(line => !line.id || typeof line.title !== "string"
            || (line.talk != null && !readableTalk(line.talk))
            || (line.stage && (!Number.isSafeInteger(line.stage.index) || line.stage.index < 0
                || (line.stage.at !== undefined && !Number.isSafeInteger(line.stage.at))
                || (line.stage.clues != null && !rows(line.stage.clues))))
            || (line.stage?.choice && !rows(line.stage.choice.options)))) return null;
    return list;
}

/** `recall` reads a finished quest's whole story back (`talk`, `backdrop`) and changes nothing. */
export type QuestAction = "accept" | "advance" | "make" | "examine" | "choose" | "claim" | "abandon" | "recall";
export function roomDutyRequest(player: string, questId: string, command: import('../../../shared/coast-room-duties').RoomDutyCommand,
    data: { tick?: number; revision?: number; station?: string; answer?: string | number; legacy?: Record<string, number> } = {}) {
    return post(player, { action: 'room-duty', questId, command, ...data });
}

export async function doCoastWork(player: string, questId: string, step: number, choice: string, total = Number.MAX_SAFE_INTEGER): Promise<QuestActionReply> {
    const reply = await post(player, { action: "work", questId, step, choice });
    if (!reply.ok) return reply;
    // An already recorded step can return the current count without a write.
    const next = reply.coastWork?.[questId];
    if (next === undefined || !Number.isSafeInteger(next) || next <= step || next > total
        || (reply.character ? next !== step + 1 : reply._saveVersion !== undefined)) {
        return { ok: false, error: "Could not confirm that step. Reopen the job to check your progress." };
    }
    return reply;
}

type QuestActionDetails = {
    optionKey?: string; stageKey?: string; clueKey?: string; faction?: string;
    expectedStage?: number; expectedAt?: number; expectedInputs?: number[];
};

/** Inspect the confirmation for the button that sent the request. Wrong
 * answers can carry a saved setback, which the caller must still apply. */
export async function questLineAction(playerName: string, action: QuestAction, questId: string, extra: QuestActionDetails = {}): Promise<QuestActionReply> {
    const reply = await post(playerName, { action, questId, ...extra });
    if (!reply.ok || action === "claim") return reply;
    const retry = { ok: false, error: "Quest update unconfirmed. Check the journal before continuing." };
    if (reply.id !== questId) return retry;
    if (action === "recall") return readableTalk(reply.talk) ? reply : retry;
    if (action === "abandon") return reply.character || extra.expectedStage === undefined ? reply : retry;
    if (action === "accept") return reply.character && reply.stage === 0 ? reply : retry;
    const { stage, advanced } = reply;
    if (typeof stage !== "number" || !Number.isSafeInteger(stage) || stage < 0) return retry;
    if (action === "examine") {
        if (reply.clue !== extra.clueKey || !readableTalk(reply.talk) || typeof advanced !== "boolean"
            || (reply.again === true && advanced)) return retry;
    } else if (action === "make" && extra.stageKey) {
        if (advanced !== false || !reply.madeAgain) return retry;
    } else if (advanced !== true) {
        // An older client may ask to advance a quest already at its reward.
        return action === "advance" && extra.expectedStage === undefined && reply.readyToClaim === true ? reply : retry;
    }
    if (!reply.character && !(action === "examine" && reply.again === true)) return retry;
    if (extra.expectedStage !== undefined && stage !== extra.expectedStage + (advanced ? 1 : 0)) return retry;
    return reply;
}

function readableTalk(talk: unknown): boolean {
    return Array.isArray(talk) && talk.every(line => typeof line?.speaker === "string" && typeof line.text === "string");
}

/** A sentence for a refused quest action. The server words every refusal it knows (api/quests/_refusals.ts). */
export function questRefusal(reply: QuestActionReply): string {
    return reply.error || "That could not be done right now.";
}

// ── The coast's map ─────────────────────────────────────────────────────────

export type CoastExit = { id: string; direction: "north" | "south" | "east" | "west"; tile: number; destinationSector: number; destinationTile: number };
export type CoastSite = {
    id: string; name: string; role: string; verb: string; description: string;
    requiresQuest?: string;
    approach: number; returnTile?: number; floors?: CoastFloor[]; footprint: number[]; sprite?: string; scene?: string;
    duty?: string;
    workshop?: import("../../../shared/coast-room-duties").RoomDuty;
    gather?: "harvesting" | "mining" | "fishing";
    /** True at the slip, where the boat home is boarded. */
    boat?: boolean;
};

export type CoastTravelReply = TravelReply;

export async function coastTravel(body: TravelOrder): Promise<CoastTravelReply> {
    try {
        return await requestWorldTravel(body);
    } catch {
        return { ok: false, error: "The travel server could not be reached. Try again." };
    }
}

export type GatherReply = {
    ok: boolean; error?: string; retry?: boolean; character?: Character; _saveVersion?: number;
    receipt?: { id: string; outcome: "success" | "failed" | "cancelled" | "expired"; itemId?: string; count?: number; toolBroke?: boolean };
};
/** One step of a gathering attempt at a quest site (api/world/resource.ts). */
export async function questSiteGather(body: { action: "start" | "resolve"; requestId: string; nodeId?: string; mode?: "relaxed" }, playerName?: string): Promise<GatherReply> {
    const interrupted = { ok: false, retry: true, error: "Work unconfirmed. Retry here to check the same attempt." };
    try {
        const response = await fetch("/api/world/resource", {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(12_000),
        });
        const data = await response.json().catch(() => null) as GatherReply | null;
        if (!response.ok) return { ok: false, retry: !economyIntentSettled(response.status, data),
            error: typeof data?.error === "string" ? data.error : interrupted.error };
        if (data?.ok !== true || !confirmedEconomySave(data, playerName ?? data.character?.name ?? "")) return interrupted;
        const active = data.character?.resourceGathering?.active, receipt = data.receipt;
        if (receipt) {
            if (receipt.id !== body.requestId || !["success", "failed", "cancelled", "expired"].includes(receipt.outcome)
                || (receipt.outcome === "success" && (typeof receipt.itemId !== "string" || !receipt.itemId || !Number.isSafeInteger(receipt.count) || (receipt.count ?? 0) < 1))) return interrupted;
        } else if (body.action !== "start" || !active || active.id !== body.requestId || active.nodeId !== body.nodeId
            || active.mode !== "relaxed") return interrupted;
        return data;
    } catch {
        return interrupted;
    }
}

export function resumableQuestGather(character: Character, nodeId: string): string | undefined {
    const active = character.resourceGathering?.active;
    return active?.nodeId === nodeId && active.mode === "relaxed" ? active.id : undefined;
}

/** A paid attempt may have used the last charge. Finish it before asking for a new one. */
export async function finishQuestGather(character: Character, nodeId: string, commit: VersionedCharacterCommit,
    wait: (ms: number) => Promise<void>, isCurrent = () => true): Promise<GatherReply> {
    const interrupted = { ok: false, retry: true, error: "Return to this site to resume gathering." };
    if (!isCurrent()) return interrupted;
    const saved = resumableQuestGather(character, nodeId);
    // Use the same admission key as the resource panel, including on a reload after a lost reply.
    const parts = ["start", character.name, nodeId, "relaxed", undefined, undefined];
    const intent = (saved ? readPendingEconomyIntent : pendingEconomyIntent)("resource-gathering", parts);
    const requestId = saved ?? intent!.requestId;
    if (intent?.requestId === requestId) {
        const start = () => questSiteGather({ action: "start", nodeId, mode: "relaxed", requestId }, character.name);
        let result = await start();
        if (result.retry && isCurrent()) {
            await wait(900);
            if (!isCurrent()) return interrupted;
            result = await start();
        }
        if (!isCurrent()) return interrupted;
        if (!result.retry) intent.complete();
        if (result.character) commit(result.character, result._saveVersion);
        if (!result.ok || result.receipt) return result;
    }
    await wait(3_200);
    if (!isCurrent()) return interrupted;
    const resolve = () => questSiteGather({ action: "resolve", requestId }, character.name);
    let done = await resolve();
    if (done.retry && isCurrent()) {
        await wait(900);
        if (!isCurrent()) return interrupted;
        done = await resolve();
    }
    if (!isCurrent()) return interrupted;
    if (done.character) commit(done.character, done._saveVersion);
    return done;
}
export type CoastSector = {
    actorMask?: readonly string[];
    foreground?: readonly import('../../../shared/coast-world-rules').CoastForegroundCrop[];
    resources?: import('../../../shared/coast-resource-nodes').CoastResourceNode[]; name: string; biome: string; contestable: boolean; mask: string[]; floor: string; exits: CoastExit[]; sites: CoastSite[] };
export type CoastWorld = {
    jobs?: readonly import("../../../shared/coast-work").CoastJob[];
    twinWardTraining?: string;
    space: import('../../../shared/continuous-world-space').VersionedWorldSpace;
    version: string;
    atlas: { width: number; height: number; image: string };
    regions: string[];
    points: { sector: number; x: number; y: number; region: number }[];
    roads: [number, number][];
    sectors: Record<string, CoastSector>;
};

let coastWorld: Promise<CoastWorld | null> | null = null;
/** The coast's map, fetched once a session. A failed fetch is tried again on the next call. */
export function loadCoastWorld(): Promise<CoastWorld | null> {
    coastWorld ??= fetch("/api/coast/world", { cache: "no-cache", signal: AbortSignal.timeout(15_000) })
        .then(async response => (response.ok ? await response.json() as CoastWorld : null))
        .catch(() => null)
        .then(world => {
            if (!world?.space?.chunks) { coastWorld = null; return null; }
            const chunks = world.space.chunks.map(chunk => ({ ...chunk, name: world.sectors?.[chunk.sector]?.name }));
            return { ...world, space: { ...world.space, chunks } };
        });
    return coastWorld;
}
