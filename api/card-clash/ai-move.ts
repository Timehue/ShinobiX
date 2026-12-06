import type { VercelRequest, VercelResponse } from "../_vercel.js";
import { kv } from "../_storage.js";
import { recordCircuitPendingVictory } from '../dojo-circuit/_store.js';
import { authedPlayerOrAdmin } from "../_auth.js";
import { enforceRateLimitKv } from "../_ratelimit.js";
import { cors } from "../_utils.js";
import { withKvLock } from "../_lock.js";
import { mutatePlayerSave } from "../save/_mutate-player-save.js";
import { recordEconomyTxn } from "../_economy.js";
import { creditClanObjective, type ClanObjectiveCredit } from "../clan/_objective-credit.js";
import { bumpLegacyStats, legacyBootstrapBeforeCounterIncrement } from "../_legacy-track.js";
import {
  CARD_CLASH_AI_MIN_WIN_DURATION_MS,
  CARD_CLASH_AI_TOKEN_TTL_SECONDS,
  cardClashAiActiveKey,
  cardClashAiReward,
  cardClashAiTokenKey,
  utcDateKey,
} from "./_ai-reward.js";
import {
  CHRONICLE_RULES_VERSION,
  type ChronicleMatch,
  type ChronicleProjection,
} from "../../shared/chronicle-duel.js";
import {
  applyPlayerAction,
  captureAiStep,
  forfeit,
  isDone,
  projectAiMatch,
  type AiMatchResult,
  type AiMatchSession,
} from "./_ai-engine.js";
import {
  DUNGEON_CARD_AUTHORITY_VERSION,
  applyDungeonCardTerminal,
} from "../dungeon/_encounter-proof.js";
import {
  applyEchoesVictory,
  echoesEncounterById,
  type EchoesVictorySummary,
} from "./_echoes-catalog.js";
import { echoesBattleBeatForMatch } from "./_echoes-battle-beat.js";
import { keeperPathOf, settleKeeperFight } from "../../shared/keeper-path-contract.js";
import { KEEPER_PATH_TITLE } from "../_titles-registry.js";
import { keeperMatchBindingKey } from "./_keeper-path.js";
import { hallLadderFirstClearCp, hallLadderOf, settleHallLadderWin } from "../../shared/hall-ladder-contract.js";
import {
  addChroniclePoints,
  cardPveDungeonCp,
  chroniclePointsOf,
  recordCardChroniclePoints,
} from "./_card-cp.js";

const MATCH_ID_RE = /^[0-9a-fA-F-]{20,80}$/;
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
]);
function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}
function optionalIndex(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isFinite(n) ? Math.floor(n) : undefined;
}

type SettledReward = {
  result: AiMatchResult;
  ryo: number;
  dailyBonus: boolean;
  /** A surrender is a terminal receipt, not a paid/completed match. */
  forfeited?: true;
  /** Echoes of War campaign payout, recorded in the same replay receipt so a
   * settle retry hands back the identical summary without paying twice. */
  echoes?: EchoesVictorySummary;
  /** Keeper's Path: what this duel did to the run, in the same receipt. */
  keeperPath?: { result: "win" | "loss" | "draw"; finished: boolean; chroniclePoints: number; title?: string };
  /** Hall Ladder: a counted win, and whether it opened the next bout. */
  hallLadder?: { bout: number; advanced: boolean; cleared: number; chroniclePoints: number };
};
type AiLegacyCredit = { receiptId: string; status: "pending" | "done" | "skipped" };
type StoredSession = AiMatchSession & {
  settledReward?: SettledReward;
  legacyCredit?: AiLegacyCredit;
  endedBy?: "forfeit";
  /** Chronicle Points the Dungeon Card seal paid with its winning proof (display replay only). */
  chroniclePointsAwarded?: number;
};
/** Exactly what settle() reads. A stored session satisfies it, and so does the
 *  record an expired, abandoned showdown is settled from. */
type SettleInput = Pick<StoredSession, "playerName" | "createdAt" | "winner" | "endedBy" | "echoes" | "keeperRun" | "hallLadder"> & {
  state: Pick<ChronicleMatch, "events">;
};

async function repairCircuitCredit(session: StoredSession, key: string) {
  if (session.settlementMode === 'external' || session.endedBy === 'forfeit' || !session.settledAt || session.settledReward?.result !== 'player') return;
  await recordCircuitPendingVictory(session.playerName, 'cards', { matchId: key, startedAt: session.createdAt, finishedAt: session.settledAt });
}

/**
 * Clan objective bars: a win that Legacy counts (not a quick or forfeit win)
 * counts once per match. The match id dedupes the settled-replay branch.
 */
async function creditCardWin(session: StoredSession): Promise<{ clanObjectiveCredit?: ClanObjectiveCredit }> {
  if (!session.legacyCredit || session.legacyCredit.status === "skipped") return {};
  const credit = await creditClanObjective({ player: session.playerName, activity: "cardClashWin", eventId: `card-ai:${session.matchId}` });
  return credit ? { clanObjectiveCredit: credit } : {};
}

function ensureAiLegacyCredit(session: StoredSession, key: string): boolean {
  if (session.legacyCredit || !session.settledAt || session.settledReward?.result !== "player") return false;
  const qualified = session.settledAt - Number(session.createdAt ?? 0) >= CARD_CLASH_AI_MIN_WIN_DURATION_MS;
  session.legacyCredit = { receiptId: `card-ai:${key}`, status: qualified ? "pending" : "skipped" };
  return true;
}

async function repairAiLegacyCredit(session: StoredSession, key: string): Promise<boolean> {
  const prepared = ensureAiLegacyCredit(session, key);
  if (session.legacyCredit?.status !== "pending") return prepared;
  const save = await kv.get<Record<string, unknown>>(`save:${session.playerName}`);
  const character = (save?.character ?? null) as Record<string, unknown> | null;
  const delivered = await bumpLegacyStats(
    session.playerName,
    { cardClashWins: 1 },
    {
      receiptId: session.legacyCredit.receiptId,
      characterForBootstrap: legacyBootstrapBeforeCounterIncrement(character, "cardClashWins"),
    },
  );
  if (!delivered) return prepared;
  session.legacyCredit.status = "done";
  return true;
}

async function authoritativePlayerSnapshot(playerName: string): Promise<{
  character?: Record<string, unknown>;
  _saveVersion?: number;
}> {
  const record = await kv.get<Record<string, unknown>>(
    `save:${playerName.trim().toLowerCase()}`,
  );
  const character = record?.character;
  if (!character || typeof character !== "object") return {};
  const saveVersion = Number(record?._saveVersion);
  return {
    character: character as Record<string, unknown>,
    ...(Number.isFinite(saveVersion) && saveVersion > 0
      ? { _saveVersion: saveVersion }
      : {}),
  };
}

async function settleDungeonCard(
  session: StoredSession,
  now: number,
): Promise<
  | {
      ok: true;
      character: Record<string, unknown>;
      saveVersion: number;
      /** Chronicle Points this call freshly credited with the winning proof. */
      chroniclePoints: number;
    }
  | { ok: false; status: number; error: string }
> {
  const dungeonRunToken = session.dungeonRunToken;
  if (
    !dungeonRunToken ||
    session.dungeonAuthorityVersion !== DUNGEON_CARD_AUTHORITY_VERSION
  ) {
    return {
      ok: false,
      status: 409,
      error: "The Dungeon Card session has no current authority binding.",
    };
  }
  const slot = session.dungeonProofSlot === "hold" ? "hold" as const : "guardian" as const;
  // Reset on every pass: the callback reruns after a lost compare-and-set.
  let chroniclePoints = 0;
  const settled = await mutatePlayerSave(
    session.playerName,
    ({ character }) => {
      chroniclePoints = 0;
      const applied = applyDungeonCardTerminal({
        character,
        dungeonRunToken,
        matchId: session.matchId,
        outcome: session.winner ?? "draw",
        now,
        slot,
      });
      if (!applied.ok) {
        return { ok: false as const, status: 409, error: applied.error };
      }
      // A won seal pays its Chronicle Points in the same write that records
      // the proof. The proof is written once per run (a replay finds it
      // alreadyApplied), so the points are too. The boss fight's Card hold
      // pays nothing of its own: a run's rewards are as they always were.
      let next = applied.character;
      if (!applied.alreadyApplied && session.winner === "player" && slot === "guardian") {
        chroniclePoints = cardPveDungeonCp();
        next = addChroniclePoints(next, chroniclePoints);
      }
      return {
        ok: true as const,
        character: next,
        value: null,
        write: !applied.alreadyApplied,
      };
    },
  );
  if (!settled.ok) return settled;
  if (chroniclePoints > 0) {
    recordCardChroniclePoints({
      kind: "dungeon",
      txnId: `card-cp:dungeon:${session.matchId}`,
      player: session.playerName,
      amount: chroniclePoints,
      balanceAfter: chroniclePointsOf(settled.character),
    });
  }
  return {
    ok: true,
    character: settled.character,
    saveVersion: settled._saveVersion,
    chroniclePoints,
  };
}

async function settle(
  session: SettleInput,
  now: number,
  // Stable per-session id (the session's KV key): the in-save receipt below is
  // keyed on it so a retry after a crash-between-payout-and-session-mark
  // replays the recorded reward instead of paying twice (P0-2 — this was the
  // codebase's one duplicate-direction settlement window).
  receiptId: string,
): Promise<
  | {
      ok: true;
      reward: SettledReward;
      character: Record<string, unknown>;
      saveVersion: number;
    }
  | { ok: false; status: number; error: string }
> {
  const winner = session.winner ?? "draw";
  const forfeited = session.endedBy === "forfeit";
  const quickWin =
    winner === "player" &&
    now - Number(session.createdAt ?? 0) < CARD_CLASH_AI_MIN_WIN_DURATION_MS;
  const today = utcDateKey(now);
  // Chronicle Points this settle freshly credited, for the telemetry below.
  // Reset on every pass: the callback reruns after a lost compare-and-set.
  let freshEchoesPoints = 0;
  let freshKeeperPoints = 0;
  let freshLadderPoints = 0;
  const settled = await mutatePlayerSave(
    session.playerName,
    ({ character }) => {
      freshEchoesPoints = 0;
      freshKeeperPoints = 0;
      freshLadderPoints = 0;
      // In-save replay receipt: if this session already paid (a retry after a
      // crash between the payout write and the session settledAt mark), hand
      // back the recorded reward without paying again.
      const redeemed = Array.isArray(character.redeemedCardClashAiSessions)
        ? (character.redeemedCardClashAiSessions as Array<{ id?: unknown; reward?: SettledReward }>)
        : [];
      const prior = redeemed.find((e) => e && typeof e === "object" && e.id === receiptId);
      if (prior?.reward) {
        return {
          ok: true as const,
          character,
          value: prior.reward,
          // Crash recovery after the payout/receipt write but before the
          // terminal session write must not bump the save again. The receipt
          // itself is the complete authority for the prior settlement.
          write: false,
        };
      }
      const alreadyWonToday =
        String(character.cardClashDailyWinDate ?? "") === today;
      // An AI spar never pays ryo (owner rule: only world events, wandering AI,
      // PvP and missions pay). cardClashAiReward is pinned to zero; the
      // settlement receipt keeps its shape so clients and replays are stable.
      // Echoes of War, Keeper's Path and the Hall Ladder pay Chronicle Points
      // below, from their own sealed definitions.
      const reward = forfeited || quickWin
        ? { ryo: 0, dailyBonus: false }
        : cardClashAiReward(winner, alreadyWonToday);
      const value: SettledReward = {
        result: winner,
        ryo: reward.ryo,
        dailyBonus: reward.dailyBonus,
        ...(forfeited ? { forfeited: true as const } : {}),
      };
      let nextCharacter: Record<string, unknown> = {
        ...character,
        // No ledger write: the save's ryo is left exactly as it was.
        ...(reward.ryo > 0 ? { ryo: num(character.ryo) + reward.ryo } : {}),
        cardClashWins:
          num(character.cardClashWins) + (!forfeited && winner === "player" ? 1 : 0),
        // A forfeit is a loss (owner rule 2026-09-24: leaving a game mode counts
        // as a loss). It used to record nothing, so walking out of a losing
        // showdown kept the record clean.
        cardClashLosses:
          num(character.cardClashLosses) + (winner === "opponent" ? 1 : 0),
        cardClashDraws:
          num(character.cardClashDraws) + (!forfeited && winner === "draw" ? 1 : 0),
        cardClashDailyWinDate: reward.dailyBonus
          ? today
          : character.cardClashDailyWinDate,
      };
      // Echoes of War: the encounter was sealed into the session at ai-start
      // (after the floor-unlock check), so the definition — never the client —
      // decides the Chronicle Point payout. Forfeits and sub-minimum-duration
      // wins pay and progress nothing, same posture as the ryo path above.
      const echoesDef = session.echoes
        ? echoesEncounterById(session.echoes.encounterId)
        : null;
      if (echoesDef && winner === "player" && !forfeited && !quickWin) {
        const applied = applyEchoesVictory(
          nextCharacter,
          echoesDef,
          now,
          echoesBattleBeatForMatch(session.state),
        );
        nextCharacter = applied.character;
        value.echoes = applied.summary;
        freshEchoesPoints = applied.summary.points;
      }
      // Keeper's Path: the run and node were sealed at ai-start. A forfeit is a
      // loss (it costs Resolve); a sub-minimum "win" moves nothing, like a draw.
      if (session.keeperRun) {
        const result = forfeited || winner === "opponent" ? "loss" : quickWin || winner !== "player" ? "draw" : "win";
        const run = settleKeeperFight(keeperPathOf(nextCharacter), session.keeperRun.runId, session.keeperRun.nodeId, result, receiptId, now);
        if (run.changed) {
          nextCharacter = addChroniclePoints({ ...nextCharacter, keeperPath: run.record }, run.chroniclePoints);
          freshKeeperPoints = run.chroniclePoints;
          const vault = Array.isArray(nextCharacter.serverTitles) ? (nextCharacter.serverTitles as unknown[]).filter((t): t is string => typeof t === "string") : [];
          const title = run.firstClear && !vault.includes(KEEPER_PATH_TITLE) ? KEEPER_PATH_TITLE : undefined;
          if (title) nextCharacter.serverTitles = [...vault, title];
          value.keeperPath = { result, finished: run.finished, chroniclePoints: run.chroniclePoints, ...(title ? { title } : {}) };
        }
      }
      // Hall Ladder: the bout was sealed at ai-start after its unlock check. A
      // counted win of the frontier bout opens the next one and pays that bout's
      // first-win Chronicle Points from the shared table, in this same write.
      // A bout already won is never the frontier again, so a rematch pays nothing.
      if (session.hallLadder && winner === "player" && !forfeited && !quickWin) {
        const ladder = settleHallLadderWin(hallLadderOf(nextCharacter), session.hallLadder.bout);
        const chroniclePoints = ladder.advanced ? hallLadderFirstClearCp(session.hallLadder.bout) : 0;
        if (ladder.advanced) nextCharacter = addChroniclePoints({ ...nextCharacter, hallLadder: ladder.record }, chroniclePoints);
        freshLadderPoints = chroniclePoints;
        value.hallLadder = { bout: session.hallLadder.bout, advanced: ladder.advanced, cleared: ladder.record.cleared, chroniclePoints };
      }
      // Receipt rides the SAME write as the payout (atomic by construction).
      nextCharacter.redeemedCardClashAiSessions = [
        ...redeemed.slice(-39),
        { id: receiptId, reward: value },
      ];
      return { ok: true as const, character: nextCharacter, value };
    },
  );
  if (!settled.ok)
    return { ok: false, status: settled.status, error: settled.error };
  // Economy telemetry (I-19): the Chronicle Point faucet, after the commit. A
  // receipt replay leaves freshEchoesPoints at 0 and records nothing. The tag
  // literals are single-quoted because the telemetry census only reads those.
  if (freshEchoesPoints > 0) {
    void recordEconomyTxn({
      txnId: `echoes:${receiptId}`,
      player: session.playerName,
      currency: 'chroniclePoints',
      delta: freshEchoesPoints,
      source: 'echoes.win',
      balanceAfter: settled.value.echoes?.balance,
    });
  }
  if (freshKeeperPoints > 0) {
    void recordEconomyTxn({
      txnId: `keeper-path:${receiptId}`,
      player: session.playerName,
      currency: 'chroniclePoints',
      delta: freshKeeperPoints,
      source: 'keeper.path',
      balanceAfter: chroniclePointsOf(settled.character),
    });
  }
  if (freshLadderPoints > 0) {
    void recordEconomyTxn({
      txnId: `hall-ladder:${receiptId}`,
      player: session.playerName,
      currency: 'chroniclePoints',
      delta: freshLadderPoints,
      source: 'hall.ladder',
      balanceAfter: chroniclePointsOf(settled.character),
    });
  }
  return {
    ok: true,
    reward: settled.value,
    character: settled.character,
    saveVersion: settled._saveVersion,
  };
}

async function persistOrSettle(
  session: StoredSession,
  key: string,
  aiSteps?: ChronicleProjection[],
) {
  const steps = aiSteps?.length ? { aiSteps } : {};
  if (!isDone(session)) {
    await kv.set(key, session, { ex: CARD_CLASH_AI_TOKEN_TTL_SECONDS });
    return {
      status: 200 as const,
      body: { ok: true, session: projectAiMatch(session), ...steps },
    };
  }
  if (session.settledAt) {
    await repairCircuitCredit(session, key);
    if (await repairAiLegacyCredit(session, key)) await kv.set(key, session, { ex: CARD_CLASH_AI_TOKEN_TTL_SECONDS });
    if (session.legacyCredit?.status === "pending") {
      return {
        status: 503 as const,
        body: { error: "The match is safe, but its Legacy record is still being sealed. Please retry." },
      };
    }
    const snapshot = await authoritativePlayerSnapshot(session.playerName);
    return {
      status: 200 as const,
      body: {
        ok: true,
        session: projectAiMatch(session),
        reward: session.settledReward,
        ...(session.chroniclePointsAwarded ? { chroniclePoints: session.chroniclePointsAwarded } : {}),
        ...(await creditCardWin(session)),
        ...snapshot,
        ...steps,
      },
    };
  }
  const now = Date.now();
  if (session.settlementMode === "external") {
    if (session.dungeonRunToken) {
      // Lock order is deliberately cc-ai -> save: persistOrSettle is called
      // inside the match lock, and mutatePlayerSave acquires the nested save
      // lock. The run proof commits before settledAt, so a lost response can
      // safely replay the same idempotent proof mutation.
      const dungeon = await settleDungeonCard(session, now);
      if (!dungeon.ok) {
        await kv.set(key, session, { ex: CARD_CLASH_AI_TOKEN_TTL_SECONDS });
        return {
          status: dungeon.status as 404 | 409 | 503,
          body: { error: dungeon.error },
        };
      }
      session.settledAt = now;
      if (dungeon.chroniclePoints > 0) session.chroniclePointsAwarded = dungeon.chroniclePoints;
      await kv.set(key, session, { ex: CARD_CLASH_AI_TOKEN_TTL_SECONDS });
      return {
        status: 200 as const,
        body: {
          ok: true,
          session: projectAiMatch(session),
          character: dungeon.character,
          _saveVersion: dungeon.saveVersion,
          ...(session.chroniclePointsAwarded ? { chroniclePoints: session.chroniclePointsAwarded } : {}),
          ...steps,
        },
      };
    }
    session.settledAt = now;
    await kv.set(key, session, { ex: CARD_CLASH_AI_TOKEN_TTL_SECONDS });
    return {
      status: 200 as const,
      body: { ok: true, session: projectAiMatch(session), ...steps },
    };
  }
  const paid = await settle(session, now, key);
  if (!paid.ok) {
    await kv.set(key, session, { ex: CARD_CLASH_AI_TOKEN_TTL_SECONDS });
    return { status: paid.status as 404 | 503, body: { error: paid.error } };
  }
  session.settledAt = now;
  session.settledReward = paid.reward;
  ensureAiLegacyCredit(session, key);
  // Persist the terminal payout and pending Legacy outbox before delivery.
  await kv.set(key, session, { ex: CARD_CLASH_AI_TOKEN_TTL_SECONDS });
  // A settled showdown is no longer the player's open one. Best effort: if this
  // is lost, the in-save receipt still stops ai-start's sweep counting it again.
  await kv.delIfEqual(cardClashAiActiveKey(session.playerName), session.matchId).catch(() => false);
  await repairCircuitCredit(session, key);
  if (session.legacyCredit?.status === "pending") {
    const delivered = await bumpLegacyStats(
      session.playerName,
      { cardClashWins: 1 },
      {
        receiptId: session.legacyCredit.receiptId,
        characterForBootstrap: legacyBootstrapBeforeCounterIncrement(paid.character, "cardClashWins"),
      },
    );
    if (delivered) {
      session.legacyCredit.status = "done";
      await kv.set(key, session, { ex: CARD_CLASH_AI_TOKEN_TTL_SECONDS });
    }
  }
  if (session.legacyCredit?.status === "pending") {
    return {
      status: 503 as const,
      body: { error: "The match is safe, but its Legacy record is still being sealed. Please retry." },
    };
  }
  return {
    status: 200 as const,
    body: {
      ok: true,
      session: projectAiMatch(session),
      reward: paid.reward,
      ...(await creditCardWin(session)),
      character: paid.character,
      _saveVersion: paid.saveVersion,
      ...steps,
    },
  };
}

/**
 * Forfeit and settle a standard Card Hall showdown its player walked away from
 * without a result (a closed tab, a lost forfeit request). ai-start calls this
 * before dealing a new one, so leaving can never keep a record clean. It is the
 * same lock and the same settlement as an explicit forfeit: a loss on the record,
 * no reward, and a no-op for a match that already settled.
 *
 * A showdown left long enough to expire (two hours after its last move) is
 * settled from the pointer alone, through the same receipt, so a match that
 * settled before it expired is never counted twice. Resolves true when the
 * player's record was settled, so the caller can hand back the fresh save.
 */
export async function forfeitAbandonedAiMatch(matchId: string, playerName: string): Promise<boolean> {
  if (!MATCH_ID_RE.test(matchId)) return false;
  const key = cardClashAiTokenKey(matchId);
  return withKvLock(
    key,
    async () => {
      const session = await kv.get<StoredSession>(key);
      if (!session) {
        // Only a standard Card Hall start writes the pointer, so this was one.
        // A Keeper's Path duel left its run binding beside it (ai-start), so an
        // expired one still costs the run its Resolve.
        const keeperRun = await kv.get<{ runId: string; nodeId: string }>(keeperMatchBindingKey(matchId)).catch(() => null);
        const expired = await settle(
          {
            playerName, createdAt: 0, winner: "opponent", endedBy: "forfeit", state: { events: [] },
            ...(keeperRun && typeof keeperRun.runId === "string" && typeof keeperRun.nodeId === "string" ? { keeperRun } : {}),
          },
          Date.now(),
          key,
        );
        return expired.ok;
      }
      if (session.playerName !== playerName || session.settledAt) return false;
      if (session.settlementMode === "external") return false;
      if (
        session.rulesVersion !== CHRONICLE_RULES_VERSION ||
        session.state?.rulesVersion !== CHRONICLE_RULES_VERSION
      )
        return false;
      if (!isDone(session)) {
        session.endedBy = "forfeit";
        forfeit(session);
      }
      return (await persistOrSettle(session, key)).status === 200;
    },
    { failClosed: true },
  );
}

/** Executes one current-rules intent; stats, legality, AI and settlement are server-owned. */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  cors(res, req);
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).end();
  try {
    const body = (
      typeof req.body === "string" ? JSON.parse(req.body) : (req.body ?? {})
    ) as Record<string, unknown>;
    const matchId = String(body.matchId ?? "").trim();
    const action = String(body.action ?? "");
    if (!MATCH_ID_RE.test(matchId))
      return res.status(400).json({ error: "Invalid matchId." });
    const identity = await authedPlayerOrAdmin(req);
    if (!identity)
      return res.status(401).json({ error: "Authentication required." });
    if (
      !identity.admin &&
      !(await enforceRateLimitKv(
        req,
        res,
        "card-clash-ai-move",
        180,
        60_000,
        identity.name,
      ))
    )
      return;

    const key = cardClashAiTokenKey(matchId);
    const out = await withKvLock(
      key,
      async () => {
        const session = await kv.get<StoredSession>(key);
        if (!session)
          return {
            status: 404 as const,
            body: { error: "Chronicle showdown not found or expired." },
          };
        if (!identity.admin && identity.name !== session.playerName)
          return {
            status: 403 as const,
            body: { error: "This duel belongs to another player." },
          };
        if (
          session.rulesVersion !== CHRONICLE_RULES_VERSION ||
          session.state?.rulesVersion !== CHRONICLE_RULES_VERSION
        )
          return {
            status: 409 as const,
            body: { error: "This duel used retired rules; start a new duel." },
          };
        if (action === "state") {
          if (session.settledAt) await repairCircuitCredit(session, key);
          if (isDone(session) && !session.settledAt) {
            return persistOrSettle(session, key);
          }
          if (session.settledAt && await repairAiLegacyCredit(session, key)) {
            await kv.set(key, session, { ex: CARD_CLASH_AI_TOKEN_TTL_SECONDS });
          }
          if (session.legacyCredit?.status === "pending") {
            return {
              status: 503 as const,
              body: { error: "The match is safe, but its Legacy record is still being sealed. Please retry." },
            };
          }
          const snapshot = session.settledAt
            ? await authoritativePlayerSnapshot(session.playerName)
            : {};
          return {
            status: 200 as const,
            body: {
              ok: true,
              session: projectAiMatch(session),
              reward: session.settledReward,
              ...(session.chroniclePointsAwarded ? { chroniclePoints: session.chroniclePointsAwarded } : {}),
              ...snapshot,
            },
          };
        }
        if (action === "forfeit" || action === "retreat") {
          if (!isDone(session)) {
            // Explicit surrender pays nothing and counts as a loss on the Card
            // Hall record (never a win, a Legacy step or a Circuit credit).
            // Persisting the cause lets settlement commit a durable zero-value
            // replay receipt, so rapid start/forfeit loops are no faucet.
            session.endedBy = "forfeit";
            forfeit(session);
          }
          return persistOrSettle(session, key);
        }
        if (!ACTIONS.has(action))
          return {
            status: 400 as const,
            body: { error: `Unknown action: ${action}` },
          };
        if (isDone(session)) return persistOrSettle(session, key);
        const aiSteps: ChronicleProjection[] = [];
        const moved = applyPlayerAction(
          session,
          {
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
          },
          Date.now(),
          (state) => captureAiStep(aiSteps, state),
        );
        if (!moved.ok)
          return { status: 400 as const, body: { error: moved.error } };
        return persistOrSettle(session, key, aiSteps);
      },
      { failClosed: true },
    );
    return res.status(out.status).json(out.body);
  } catch (err) {
    console.error("[card-clash/ai-move]", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}
