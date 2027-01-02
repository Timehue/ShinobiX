import type { VercelRequest, VercelResponse } from "../_vercel.js";
import { kv } from "../_storage.js";
import { isCardMatchId } from "../../shared/chronicle-match-id.js";
import { recordCircuitVerifiedVictory } from '../dojo-circuit/_store.js';
import { creditClanObjective, type ClanObjectiveCredit } from '../clan/_objective-credit.js';
import { cors, safeName } from "../_utils.js";
import { syncCardDuelPresence } from "./_presence.js";
import { authedPlayerOrAdmin } from "../_auth.js";
import { enforceRateLimitKv } from "../_ratelimit.js";
import { withKvLock } from "../_lock.js";
import {
  ensureFreePlayLegacyCredit,
  recordFreePlayParticipation,
  repairFreePlayLegacyCredit,
  type FreePlayLegacyCredit,
  type FreePlayParticipation,
} from "./_freeplay-legacy.js";
import {
  cardCpReply,
  ensureCardPvpCpCredit,
  settleCardCpCredit,
  type CardCpCommitted,
  type CardCpCredit,
} from "./_card-cp.js";
import {
  resolveChronicleDeckWithSave,
  type ChronicleDeckResolution,
} from "./_deck.js";
import { activeTournamentCardRound, type CardTournamentBinding } from "./_tournament-duel.js";
import {
  CHRONICLE_RULES_VERSION,
  advanceExpiredChronicleTurn,
  applyAction,
  createMatch,
  projectMatchForViewer,
  type ChronicleActionIntent,
  type ChronicleMatch,
  type ChronicleSideKey,
} from "../../shared/chronicle-duel.js";
import {
  cancelUnstartedFreePlay,
  freePlayJoinDeadline,
  isUnstartedFreePlayEnd,
  settleFreePlayJoinWindow,
  type FreePlayTerminalReason,
} from "./_freeplay-join-window.js";

const SESSION_TTL_SEC = 2 * 60 * 60;
const ACTIONS = new Set([
  "normal-summon",
  "set-monster",
  "flip-summon",
  "change-position",
  "activate-magic",
  "set-trap",
  "activate-trap",
  "pass-response",
  "advance-phase",
  "start-battle",
  "attack",
  "enter-main-2",
  "enter-end-phase",
  "end-turn",
  "forfeit",
]);
type ClashPair = {
  matchId: string;
  p1Name: string;
  p2Name: string;
  createdAt: number;
  /** A tile-card tournament round (api/card-clash/_tournament-duel.ts). */
  tournament?: CardTournamentBinding;
};
type FreePlaySession = {
  matchId: string;
  rulesVersion: typeof CHRONICLE_RULES_VERSION;
  p1Name: string;
  p2Name: string;
  p1Deck?: string[];
  p2Deck?: string[];
  state?: ChronicleMatch;
  participation?: FreePlayParticipation;
  legacyCredit?: FreePlayLegacyCredit;
  /** Chronicle Point outbox (api/card-clash/_card-cp.ts), keyed like the Legacy credit. */
  cpCredit?: CardCpCredit;
  /** The winner's clan objective credit, held until their next reply shows it once. */
  objectiveCredit?: ClanObjectiveCredit;
  status: "awaiting-opponent" | "active" | "done";
  createdAt: number;
  updatedAt: number;
  /** Copied from the pair: a tournament round, which pays nothing. */
  tournament?: CardTournamentBinding;
  /** Set when the table ended before the match began (_freeplay-join-window.ts). */
  terminalReason?: FreePlayTerminalReason;
  /** The duelist who waited out a no-show. Unpaid. */
  noShowWinner?: string;
};
/** The reply for a table with no match yet: its wait, or how it ended unstarted. */
function waitingView(session: FreePlaySession, side: ChronicleSideKey) {
  const joinBy = freePlayJoinDeadline(session);
  return {
    matchId: session.matchId,
    rulesVersion: CHRONICLE_RULES_VERSION,
    status: session.status,
    viewerSide: side,
    ...(joinBy === null ? {} : { joinBy }),
    ...(session.terminalReason ? { terminalReason: session.terminalReason } : {}),
    ...(session.noShowWinner
      ? {
          winner: session.noShowWinner,
          viewerWon: session.noShowWinner === (side === "p1" ? session.p1Name : session.p2Name),
        }
      : {}),
  };
}
const sessionKey = (id: string) => `cc-freeplay:${id}`;
const pairKey = (id: string) => `cc-pair:${id}`;
function optionalIndex(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isFinite(n) ? Math.floor(n) : undefined;
}
async function saveSession(session: FreePlaySession) {
  await kv.set(sessionKey(session.matchId), session, { ex: SESSION_TTL_SEC });
  await syncCardDuelPresence(kv, sessionKey(session.matchId), session, SESSION_TTL_SEC); // F01: a live duel is provable presence
}

async function serverDeck(
  playerName: string,
  requested: readonly string[],
  admin: boolean,
): Promise<ChronicleDeckResolution | null> {
  return resolveChronicleDeckWithSave(playerName, requested, admin);
}

async function persistTerminalAndRepair(
  session: FreePlaySession,
  terminalStateChanged = false,
): Promise<CardCpCommitted> {
  // A tournament round pays no Legacy, Chronicle Points, Circuit or clan
  // credit; the bracket reads the winner (api/tournaments/_store.ts).
  if (session.tournament) {
    if (terminalStateChanged) await saveSession(session);
    return {};
  }
  const creditPrepared = ensureFreePlayLegacyCredit(session);
  // The Chronicle Point outbox shares the Legacy receipt id, so both read one
  // reciprocal decision for this duel.
  const pointsPrepared = ensureCardPvpCpCredit(session, `card-pvp:${session.matchId}`, "free-play");
  // The pending/skipped outbox is persisted with terminal state before the
  // best-effort Legacy write. A later state poll repairs pending delivery.
  if (terminalStateChanged || creditPrepared || pointsPrepared) await saveSession(session);
  if (await repairFreePlayLegacyCredit(session)) await saveSession(session);
  const points = await settleCardCpCredit(session.cpCredit);
  if (points.changed) await saveSession(session);
  if (session.legacyCredit && session.legacyCredit.status !== 'skipped' && session.participation) {
    await recordCircuitVerifiedVictory(session.legacyCredit.winnerName, 'cards', session.participation.startedAt, session.updatedAt);
  }
  // Clan objective bars: the winner of a duel Legacy counts (not a timeout or
  // forfeit). Credited when that decision is first made, not on every terminal
  // poll; the match id dedupes it all the same. The loser's request can end the
  // match, so the credit waits on the session for the winner's next reply.
  if ((creditPrepared || terminalStateChanged) && session.legacyCredit && session.legacyCredit.status !== 'skipped' && session.legacyCredit.winnerName) {
    const credit = await creditClanObjective({ player: session.legacyCredit.winnerName, activity: 'cardClashWin', eventId: `card-pvp:${session.matchId}` });
    if (credit) {
      session.objectiveCredit = credit;
      await saveSession(session);
    }
  }
  return points.committed;
}

/** The viewer's Chronicle Point result, and their fresh save once after it committed. */
async function pointsReply(
  session: FreePlaySession,
  viewer: string,
  admin: boolean,
  committed?: CardCpCommitted,
): Promise<Record<string, unknown>> {
  const reply = await cardCpReply(session.cpCredit, viewer, { committed, deliver: !admin });
  let changed = reply.changed;
  let body = reply.body;
  // The winner's clan objective line, shown once (the gold +N toast).
  const credit = session.objectiveCredit;
  if (credit && safeName(viewer) === safeName(session.legacyCredit?.winnerName ?? '')) {
    body = { ...body, clanObjectiveCredit: credit };
    delete session.objectiveCredit;
    changed = true;
  }
  if (changed) await saveSession(session);
  return body;
}

function autoAdvance(session: FreePlaySession, now: number): boolean {
  if (!session.state || session.state.status !== "active") return false;
  // The shared clock: passes expired turns, and forfeits a duelist who misses
  // two in a row (shared/chronicle-duel.ts advanceExpiredChronicleTurn).
  const state = advanceExpiredChronicleTurn(session.state, now);
  if (state === session.state) return false;
  session.state = state;
  session.status = state.status === "complete" ? "done" : "active";
  // A clock ending (including a walk-out forfeit) earns no Legacy or Circuit
  // credit, the same as a manual forfeit.
  if (session.status === "done" && session.participation) session.participation.endedBy = "timeout";
  session.updatedAt = now;
  return true;
}

function intent(
  body: Record<string, unknown>,
  action: string,
): ChronicleActionIntent {
  return {
    action,
    handIndex: optionalIndex(body.handIndex),
    zoneIndex: optionalIndex(body.zoneIndex),
    tributeZoneIndexes: Array.isArray(body.tributeZoneIndexes)
      ? body.tributeZoneIndexes
          .map(optionalIndex)
          .filter((n): n is number => n !== undefined)
      : undefined,
    attackerZoneIndex: optionalIndex(body.attackerZoneIndex),
    targetZoneIndex:
      body.targetZoneIndex === null
        ? null
        : optionalIndex(body.targetZoneIndex),
    targetSide:
      body.targetSide === "p1" || body.targetSide === "p2"
        ? body.targetSide
        : undefined,
    graveyardIndex: optionalIndex(body.graveyardIndex),
    ...(body.position === "attack" || body.position === "defense"
      ? { position: body.position }
      : {}),
  };
}

/** Current-rules unranked PvP. Pairing, hidden information, move legality and winner are server-owned. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  cors(res, req);
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).end();
  const identity = await authedPlayerOrAdmin(req);
  if (!identity)
    return res.status(401).json({ error: "Authentication required." });
  if (
    !identity.admin &&
    !(await enforceRateLimitKv(
      req,
      res,
      "card-clash-match",
      150,
      60_000,
      identity.name,
    ))
  )
    return;
  try {
    const body = (
      typeof req.body === "string" ? JSON.parse(req.body) : (req.body ?? {})
    ) as Record<string, unknown>;
    const action = String(body.action ?? "").toLowerCase();
    const matchId = String(body.matchId ?? "").trim();
    if (!isCardMatchId(matchId))
      return res.status(400).json({ error: "Invalid matchId." });

    const result = await withKvLock(
      sessionKey(matchId),
      async () => {
        let session = await kv.get<FreePlaySession>(sessionKey(matchId));
        const pair = await kv.get<ClashPair>(pairKey(matchId));
        // The pair record is intentionally short-lived: it authorizes creation
        // of the session, not the full duel. Once created, the session's copied
        // participant names are immutable and remain the authority until the
        // two-hour duel TTL expires.
        const participants = session ?? pair;
        if (!participants)
          return {
            status: 404 as const,
            body: { error: "Chronicle showdown not found or expired." },
          };
        const me = identity.admin
          ? safeName(String(body.playerName ?? participants.p1Name))
          : identity.name;
        const side: ChronicleSideKey | null =
          me === participants.p1Name
            ? "p1"
            : me === participants.p2Name
              ? "p2"
              : null;
        if (!side)
          return {
            status: 403 as const,
            body: { error: "You are not a participant in this duel." },
          };
        if (participants.tournament && session?.status !== "done" &&
            !(await activeTournamentCardRound(participants.tournament, matchId)))
          return { status: 409 as const, body: { error: "This tournament round is closed. Return to the bracket for the result.",
            session: { status: "done", terminalReason: "round-closed" } } };
        const now = Date.now();
        let createdSession = false;
        if (!session) {
          if (!pair)
            return {
              status: 404 as const,
              body: { error: "Match pairing expired before either player joined." },
            };
          session = {
            matchId,
            rulesVersion: CHRONICLE_RULES_VERSION,
            p1Name: pair.p1Name,
            p2Name: pair.p2Name,
            status: "awaiting-opponent",
            createdAt: now,
            updatedAt: now,
            ...(pair.tournament ? { tournament: pair.tournament } : {}),
          };
          createdSession = true;
        }
        if (session.rulesVersion !== CHRONICLE_RULES_VERSION)
          return {
            status: 409 as const,
            body: { error: "This duel used retired rules; start a new duel." },
          };
        // The join window (owner rule for PvP: a no-show loses after 90 s and
        // the winner is unpaid). A lapsed window settles on whoever asks next;
        // leaving the waiting screen (`cancel`, or a forfeit before the match
        // exists) calls the table off with no result.
        let unstartedEnded = settleFreePlayJoinWindow(session, now);
        if (!unstartedEnded && (action === "cancel" || action === "forfeit"))
          unstartedEnded = cancelUnstartedFreePlay(session, now);
        if (isUnstartedFreePlayEnd(session)) {
          if (unstartedEnded) await saveSession(session);
          if (["state", "join", "submit-deck", "cancel", "forfeit"].includes(action))
            return { status: 200 as const, body: { session: waitingView(session, side) } };
          return {
            status: 409 as const,
            body: { error: "This showdown ended before it began.", session: waitingView(session, side) },
          };
        }
        // A cancel that lost the race to the match starting changes nothing.
        if (action === "cancel") {
          if (createdSession) await saveSession(session);
          return {
            status: 200 as const,
            body: { session: session.state ? projectMatchForViewer(session.state, side) : waitingView(session, side) },
          };
        }
        const autoAdvanced = autoAdvance(session, now);
        // A reconnect can send a deck from an older tab. Once the cards are
        // dealt, joining only reads the existing board and its result.
        const readBoard = action === "state" || (!!session.state && (action === "join" || action === "submit-deck"));
        // What the clock settled (a passed turn, or the two-miss forfeit) is
        // kept even when the request that woke it is refused below, so the
        // result never waits on another poll. A state poll persists it itself.
        if (autoAdvanced && !readBoard) {
          if (session.status === "done") await persistTerminalAndRepair(session, true);
          else await saveSession(session);
        }

        if (readBoard) {
          // State polls are read-only unless they create the short-lived pair
          // handoff or resolve an expired response/turn. This avoids a KV write
          // every few seconds for a turn-based game.
          let points: Record<string, unknown> = {};
          if (session.status === "done") {
            const committed = await persistTerminalAndRepair(session, autoAdvanced);
            points = await pointsReply(session, me, identity.admin, committed);
          } else if (createdSession || autoAdvanced) await saveSession(session);
          return {
            status: 200 as const,
            body: {
              ...points,
              session: session.state
                ? projectMatchForViewer(session.state, side)
                : waitingView(session, side),
            },
          };
        }
        if (action === "join" || action === "submit-deck") {
          const resolvedDeck = await serverDeck(
            me,
            Array.isArray(body.deck)
              ? body.deck.filter((id): id is string => typeof id === "string")
              : [],
            identity.admin,
          );
          if (!resolvedDeck)
            return {
              status: 400 as const,
              body: { error: "No legal 40-card Chronicle deck is available." },
            };
          const deck = resolvedDeck.deck;
          if (side === "p1") session.p1Deck = deck;
          else session.p2Deck = deck;
          if (!session.state && session.p1Deck && session.p2Deck) {
            session.state = createMatch(
              session.p1Name,
              session.p1Deck,
              session.p2Name,
              session.p2Deck,
              Math.random,
              now,
            );
            session.status = "active";
            session.participation = { startedAt: now, p1Actions: 0, p2Actions: 0 };
          }
          session.updatedAt = now;
          await saveSession(session);
          return {
            status: 200 as const,
            body: {
              ...(resolvedDeck.saveVersion === undefined
                ? {}
                : { _saveVersion: resolvedDeck.saveVersion }),
              session: session.state
                ? projectMatchForViewer(session.state, side)
                : waitingView(session, side),
            },
          };
        }
        if (!session.state)
          return {
            status: 409 as const,
            body: { error: "Waiting for the other duelist to join." },
          };
        if (!ACTIONS.has(action))
          return {
            status: 400 as const,
            body: { error: `Unknown action: ${action}` },
          };
        const requestedIntent = intent(body, action);
        const applied = applyAction(
          session.state,
          side,
          requestedIntent,
          now,
        );
        if (!applied.ok)
          return { status: 400 as const, body: { error: applied.error } };
        session.state = applied.state;
        session.status =
          applied.state.status === "complete" ? "done" : "active";
        session.participation = recordFreePlayParticipation(
          session.participation ?? { startedAt: now, p1Actions: 0, p2Actions: 0 },
          side,
          requestedIntent.action,
          session.status === "done",
        );
        session.updatedAt = now;
        let points: Record<string, unknown> = {};
        if (session.status === "done") {
          const committed = await persistTerminalAndRepair(session, true);
          points = await pointsReply(session, me, identity.admin, committed);
        } else await saveSession(session);
        return {
          status: 200 as const,
          body: { ...points, session: projectMatchForViewer(session.state, side) },
        };
      },
      { failClosed: true },
    );
    return res.status(result.status).json(result.body);
  } catch (error) {
    console.error("[card-clash/match]", error);
    return res.status(500).json({ error: "Internal server error." });
  }
}
