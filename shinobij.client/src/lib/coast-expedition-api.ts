/** Coast expeditions (api/coast/expedition.ts). Every call names the player; authFetch adds the credential. */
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

const requestId = () => `cexp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * One request id per action, kept until the server gives a definite answer. If the
 * answer is lost (no reply, or a server error), pressing the same button again sends
 * the same id, so the server finishes that action and does not charge a second time.
 */
const pendingIds = new Map<string, string>();
async function send(url: string, playerName: string, body: Record<string, unknown>): Promise<Response> {
    const slot = `${url}|${playerName}|${JSON.stringify(body)}`;
    const id = pendingIds.get(slot) ?? requestId();
    pendingIds.set(slot, id);
    const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerName, requestId: id, ...body }),
    });
    if (response.status < 500) pendingIds.delete(slot);
    return response;
}

async function call<T>(playerName: string, body: Record<string, unknown>): Promise<T> {
    const response = await send("/api/coast/expedition", playerName, body);
    const data = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (!response.ok) throw new Error(String(data.error || "The expedition did not answer."));
    return data as T;
}

export const fetchCoastExpedition = (playerName: string, runId?: string) =>
    call<CoastExpeditionState>(playerName, { action: "state", ...(runId ? { runId } : {}) });
export const startCoastExpedition = (playerName: string, expedition: string, infamy: string[]) =>
    call<{ run: CoastExpeditionRunView }>(playerName, { action: "start", expedition, infamy });
export const actCoastExpedition = (playerName: string, action: string, extra: Record<string, unknown> = {}) =>
    call<{ run: CoastExpeditionRunView }>(playerName, { action, ...extra });
export const fightCoastExpedition = (playerName: string) =>
    call<{ fightId: string; foe: string; run: CoastExpeditionRunView }>(playerName, { action: "fight" });
export const settleCoastExpedition = (playerName: string) =>
    call<{ outcome: "won" | "lost" | "pending" | "none"; run: CoastExpeditionRunView }>(playerName, { action: "settle" });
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
    entry: { minLevel: number; level: number; runsToday: number; runsPerDay: number; activeRunId: string | null; pledge: string | null; rallyFaction: string };
};

async function partyCall(playerName: string, method: "GET" | "POST", body: Record<string, unknown> = {}): Promise<CoastExpPartyState> {
    const response = method === "GET"
        ? await fetch(`/api/coast/expedition-party?playerName=${encodeURIComponent(playerName)}`, { cache: "no-store" })
        : await send("/api/coast/expedition-party", playerName, body);
    const data = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (!response.ok) throw new Error(String(data.error || "The party did not answer."));
    return data as CoastExpPartyState;
}

export const fetchCoastExpParty = (playerName: string) => partyCall(playerName, "GET");
export const actCoastExpParty = (playerName: string, action: string, extra: Record<string, unknown> = {}) => partyCall(playerName, "POST", { action, ...extra });
