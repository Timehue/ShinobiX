import {
  TURN_TIMEOUT_MS,
  type ChronicleProjection,
} from "../../../shared/chronicle-duel";

const PVP_REFRESH_MS = 2_000;

export interface ChronicleRequestOrder {
  nextRequestId: number;
  latestSettledRequestId: number;
}

export function createChronicleRequestOrder(): ChronicleRequestOrder {
  return { nextRequestId: 0, latestSettledRequestId: 0 };
}

export function beginChronicleRequest(order: ChronicleRequestOrder): number {
  order.nextRequestId += 1;
  return order.nextRequestId;
}

/**
 * Only the newest response seen so far may update the board or its error
 * state. A slow poll therefore cannot roll back a faster player action.
 */
export function acceptChronicleResponse(
  order: ChronicleRequestOrder,
  requestId: number,
): boolean {
  if (requestId < order.latestSettledRequestId) return false;
  order.latestSettledRequestId = requestId;
  return true;
}

/**
 * Poll steadily for remote moves, but never sleep past the authoritative
 * response/turn deadline. This keeps a lone player's board from sticking at
 * 0s when the opponent has disconnected.
 */
export function chronicleNextStateRefreshMs(
  view: ChronicleProjection | null,
  waiting: boolean,
  now = Date.now(),
): number | null {
  if (waiting || !view) return PVP_REFRESH_MS;
  if (view.status !== "active") return null;
  const deadline =
    view.responseWindow?.expiresAt ??
    view.turnStartedAt + TURN_TIMEOUT_MS;
  return Math.max(
    100,
    Math.min(PVP_REFRESH_MS, deadline - now + 100),
  );
}

/** A table can wait without a deck, but a playable board needs both seats
 * and its clock. Ignore partial responses instead of clearing a live board. */
export function chronicleTableKind(value: unknown): "board" | "waiting" | "ended" | null {
  if (!value || typeof value !== "object") return null;
  const status = (value as { status?: unknown }).status;
  if (status !== "active" && status !== "complete") {
    if ("p1" in value || "p2" in value || typeof status !== "string") return null;
    if (status === "done" || status === "void") return "ended";
    return ["awaiting-p2", "awaiting-opponent", "awaiting-attacker", "awaiting-defender", "awaiting-target"].includes(status)
      ? "waiting" : null;
  }
  const s = value as ChronicleProjection;
  const side = (key: unknown) => key === "p1" || key === "p2";
  const seat = (p: ChronicleProjection["p1"]) => typeof p?.name === "string" && p.name.trim()
    && Number.isFinite(p.lifePoints) && Number.isSafeInteger(p.deckCount) && Number.isSafeInteger(p.handCount)
    && (p.hand == null || Array.isArray(p.hand)) && Array.isArray(p.monsterZones) && Array.isArray(p.magicTrapZones) && Array.isArray(p.graveyard);
  if (!Number.isSafeInteger(s.rulesVersion) || !Number.isSafeInteger(s.turnNumber) || !Number.isFinite(s.turnStartedAt)
    || !side(s.viewerSide) || !side(s.activePlayer) || !side(s.firstPlayer) || !Array.isArray(s.log) || s.log.some(line => typeof line !== "string")
    || !["draw", "standby", "main1", "battle", "main2", "end"].includes(s.phase)
    || !seat(s.p1) || !seat(s.p2) || !Array.isArray(s[s.viewerSide].hand)
    || (s.events !== undefined && (!Array.isArray(s.events) || s.events.some(event => !event || typeof event !== "object")))
    || (s.responseWindow?.eligibleZoneIndexes != null && !Array.isArray(s.responseWindow.eligibleZoneIndexes))
    || (s.responseWindow && (!side(s.responseWindow.responder) || !Number.isFinite(s.responseWindow.expiresAt)))
    || (status === "complete" ? !side(s.winner) && s.winner !== "draw" : s.winner !== null)) return null;
  return "board";
}
