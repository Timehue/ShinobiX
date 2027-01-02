/** Coast expeditions (api/coast/expedition.ts). Every call names the player; authFetch adds the credential. */
import { economyIntentSettled, pendingEconomyIntent } from "./economy-request-intent";
import { timedJsonPostInit } from "./json-post-init";
import { playerSlug } from "./utils";
import type { CoastRunBriefing } from "../../../shared/coast-run-brief";
import type { CoastBoon, CoastExpeditionStage, CoastInfamyOption, CoastShopItem } from "../../../shared/coast-expeditions";

export type CoastExpeditionRunView = {
    id: string;
    expedition: string;
    name: string;
    keeper: string;
    /** A Warlord trial or the Throne: no banking or freight; it pays only its first clear's title. */
    trial: boolean;
    status: "active" | "over";
    end: "banked" | "lost" | "expired" | "forfeit" | null;
    stage: CoastExpeditionStage;
    route: string | null;
    bypass?: boolean;
    advice?: { decision: string; allowed?: string[]; picks: Array<{ slug: string; option: string }> } | null;
    /** Which fight of the act comes next, from 0. */
    fightIndex: number;
    level: number;
    infamy: number;
    infamyIds: string[];
    spoils: number;
    spoilsPct: number;
    bankWorth: { tideCoins: number; standing: number };
    startedAt: number;
    endsAt: number;
    now: number;
    leader: string;
    members: Array<{ slug: string; displayName: string; hpPct: number }>;
    boons: CoastBoon[];
    shrine: { offers: CoastBoon[]; revealed: boolean; more?: number } | null;
    shop: Array<CoastShopItem & { left: number }>;
    routes: Array<{ id: string; name: string; detail: string; pledge: string | null; fights: number; bypass?: boolean; spoils?: number }> | null;
    nextFight: { key?: string; name: string; situation: string; count: number; visual?: string; extra?: number } | null;
    /** Specialty goods used on this run, by name. */
    prep: string[];
    /** With a Cartographer's Seal, at a checkpoint: the next act's fights. */
    ahead: Array<{ name: string; situation: string; count: number; extra?: number }> | null;
    /** Contraband freight once loaded. `seizeOneIn` is the real chance the Watch seizes it. */
    freight: { by: string; cost: number; payout: number; seizeOneIn: number; way: "direct" | "detour" | null; result: "delivered" | "seized" | "lost" | null; paid: number | null } | null;
    /** Freight that can still be loaded on this run (Black Veil faction action). */
    freightOffer: { cost: number; payout: number; seizeOneIn: number } | null;
    fightId: string | null;
    beaten: number;
    endedAt?: number;
    cleared?: boolean;
    routeName?: string;
    paid: { tideCoins: number; standing: number; faction: string | null } | null;
};

export type CoastExpeditionState = {
    runsLeft: number;
    runsPerDay: number;
    expeditions: CoastRunBriefing[];
    infamy: CoastInfamyOption[];
    run: CoastExpeditionRunView | null;
};

type CoastReply = Partial<CoastExpeditionState & CoastExpPartyState> & {
    ok?: boolean; error?: string; fightId?: string; foe?: string; outcome?: string;
};

function confirmedReply(data: CoastReply, player: string, body: Record<string, unknown>, room: boolean) {
    if (room) {
        const { party } = data;
        return data.entry?.slug === player && Array.isArray(data.invitations) && Array.isArray(data.rallies)
            && (party === null || (!!party?.id && Array.isArray(party.members)
                && Array.isArray(party.invitedSlugs) && Number.isSafeInteger(party.version)));
    }
    if (data.ok !== true) return false;
    const { run } = data;
    if (body.action === "state") {
        if (!Array.isArray(data.expeditions) || !Array.isArray(data.infamy)
            || !Number.isSafeInteger(data.runsLeft) || !Number.isSafeInteger(data.runsPerDay)) return false;
        if (run === null) return true;
    } else if (body.runId && run?.id !== body.runId) return false;
    if (!run?.id || !run.expedition || !run.stage || !run.bankWorth || !Number.isFinite(run.spoils)
        || (run.status !== "active" && run.status !== "over") || !Number.isFinite(run.endsAt) || !Number.isFinite(run.now)
        || !Array.isArray(run.members) || !run.members.every(m => m?.slug) || !run.members.some(m => m.slug === player)
        || !Array.isArray(run.boons) || !Array.isArray(run.prep) || !Array.isArray(run.shop)) return false;
    if (body.action === "fight") return !!data.foe && !!data.fightId && data.fightId === run.fightId;
    // Closing the fight can be deferred while party members' items are saved.
    // A second member may see "none" once the first has closed it.
    if (body.action === "settle") return run.fightId === null && ["won", "lost", "none"].includes(data.outcome ?? "");
    return true;
}

// A malformed success can follow a committed checkpoint purchase. Only retire
// that action's id once its own reply has been read and checked.
async function call<T>(playerName: string, body: Record<string, unknown>, room = false): Promise<T> {
    const url = room ? "/api/coast/expedition-party" : "/api/coast/expedition";
    const player = playerSlug(playerName);
    const read = body.action === "state";
    const intent = read ? null : pendingEconomyIntent("coast-expedition", [url, player, body]);
    const response = room && read
        ? await fetch(`${url}?playerName=${encodeURIComponent(playerName)}`, { cache: "no-store", signal: AbortSignal.timeout(20_000) })
        : await fetch(url, timedJsonPostInit({ ...body, playerName, requestId: intent?.requestId }));
    const data = await response.json().catch(() => null) as CoastReply | null;
    if (response.ok && data && confirmedReply(data, player, body, room)) {
        intent?.complete();
        return data as T;
    }
    if (!response.ok && data?.error && economyIntentSettled(response.status, data)) intent?.complete();
    throw new Error(data?.error || (room ? "The party did not answer. Try again." : "The expedition did not answer. Try again."));
}

export const fetchCoastExpedition = (playerName: string, runId?: string) =>
    call<CoastExpeditionState>(playerName, { action: "state", ...(runId ? { runId } : {}) });
export const startCoastExpedition = (playerName: string, expedition: string, infamy: string[]) =>
    call<{ run: CoastExpeditionRunView }>(playerName, { action: "start", expedition, infamy });
export const actCoastExpedition = (playerName: string, action: string, extra: Record<string, unknown> = {}) =>
    call<{ run: CoastExpeditionRunView }>(playerName, { action, ...extra });
export const fightCoastExpedition = (playerName: string, runId?: string) =>
    call<{ fightId: string; foe: string; run: CoastExpeditionRunView }>(playerName, { action: "fight", runId });
export const settleCoastExpedition = (playerName: string, runId?: string, fightId?: string) =>
    call<{ outcome: "won" | "lost" | "none"; run: CoastExpeditionRunView }>(playerName, { action: "settle", runId, fightId });
/** The host sets out with their ready room. */
export const startCoastExpeditionParty = (playerName: string, expedition: string, infamy: string[], partyId: string, expectedVersion: number) =>
    call<{ run: CoastExpeditionRunView }>(playerName, { action: "start", expedition, infamy, partyId, expectedVersion });

// ─── the ready room (api/coast/expedition-party.ts) ────────────────────────

export type CoastExpPartyView = {
    id: string;
    inviteCode: string;
    hostSlug: string;
    status: "forming" | "launching" | "active" | "closed";
    members: Array<{ slug: string; displayName: string; ready: boolean }>;
    invitedSlugs: string[];
    version: number;
    expiresAt: number;
    runId: string | null;
    min: number;
    max: number;
    canStart: boolean;
    /** The Rally Standard planted on this room (Broken Banner faction action). */
    rally: { byName: string; faction: string } | null;
};

export type CoastExpPartyState = {
    party: CoastExpPartyView | null;
    invitations: Array<{ partyId: string; hostSlug: string; hostDisplayName: string; memberCount: number }>;
    /** Rooms rallied by the player's own faction, open to them without an invitation. */
    rallies: Array<{ partyId: string; byName: string; hostName: string; members: string[]; max: number; plantedAt: number }>;
    entry: { slug?: string; minLevel: number; level: number; runsToday: number; runsPerDay: number; activeRunId: string | null; pledge: string | null; rallyFaction: string };
};

export const fetchCoastExpParty = (playerName: string) => call<CoastExpPartyState>(playerName, { action: "state" }, true);
export const actCoastExpParty = (playerName: string, action: string, extra: Record<string, unknown> = {}) =>
    call<CoastExpPartyState>(playerName, { action, ...extra }, true);
