import { randomUUID } from "node:crypto";
import type { VercelRequest, VercelResponse } from "../_vercel.js";
import { kv } from "../_storage.js";
import { authedPlayerOrAdmin } from "../_auth.js";
import { enforceRateLimitKv } from "../_ratelimit.js";
import { cors, safeName } from "../_utils.js";
import { withKvLock, LockContendedError } from "../_lock.js";
import { mutatePlayerSave } from "../save/_mutate-player-save.js";
import {
  CHRONICLE_AI_DIFFICULTIES,
  CHRONICLE_RULES_VERSION,
  type ChronicleAiDifficulty,
  type ChronicleProjection,
} from "../../shared/chronicle-duel.js";
import {
  CARD_CLASH_AI_ACTIVE_TTL_SECONDS,
  CARD_CLASH_AI_TOKEN_TTL_SECONDS,
  cardClashAiActiveKey,
  cardClashAiTokenKey,
} from "./_ai-reward.js";
import { captureAiStep, createAiMatch, projectAiMatch } from "./_ai-engine.js";
import { forfeitAbandonedAiMatch } from "./ai-move.js";
import {
  resolveChronicleDeckMutation,
  resolveChronicleDeckWithSave,
} from "./_deck.js";
import { chronicleUnlockedFor, CHRONICLE_LOCKED_ERROR } from "./_starter-cards.js";
import {
  DUNGEON_CARD_AUTHORITY_VERSION,
  dungeonCardMatchId,
  resolveDungeonCardAuthority,
} from "../dungeon/_encounter-proof.js";
import { dungeonHoldDuelOpen } from "../dungeon/_hold-gate.js";
import { dungeonCardHoldAttempt, isDungeonProofSlot, proofFields, type DungeonProofSlot } from "../dungeon/_proof-state.js";
import { dungeonWardenTier } from "../dungeon/_ai-fight.js";
import { elementalBossName } from "../dungeon/_elemental-bosses.js";
import { isDungeonElement } from "../../shared/elemental-dungeons.js";
import {
  echoesEncounterById,
  echoesFloorUnlocked,
  echoesProgressOf,
} from "./_echoes-catalog.js";
import { keeperNode, keeperPathOf, keeperRunTier } from "../../shared/keeper-path-contract.js";
import { applyKeeperModifiers, KEEPER_MATCH_BINDING_TTL_SECONDS, keeperMatchBindingKey, keeperOpponentDeck } from "./_keeper-path.js";
import { dungeonGuardianOpponent } from "./_dungeon-guardian-decks.js";
import { hallLadderBout, hallLadderBoutOpen, hallLadderOf } from "../../shared/hall-ladder-contract.js";
import { applyHallLadderBout, HALL_LADDER_DECK_NAMES, hallLadderOpponentDeck } from "./_hall-ladder.js";

function submittedIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) =>
    typeof entry === "string"
      ? [entry]
      : entry &&
          typeof entry === "object" &&
          typeof (entry as { id?: unknown }).id === "string"
        ? [String((entry as { id: string }).id)]
        : [],
  );
}

const DUNGEON_RUN_TOKEN_RE = /^[A-Za-z0-9_-]{8,80}$/;

function dungeonCardTerminalRecorded(
  activeRun: Record<string, unknown>,
  matchId: string,
  slot: DungeonProofSlot = "guardian",
): boolean {
  const f = proofFields("card", slot);
  return activeRun[f.version] === DUNGEON_CARD_AUTHORITY_VERSION
    && activeRun[f.lastProofId] === matchId
    && (activeRun[f.lastOutcome] === "player"
      || activeRun[f.lastOutcome] === "opponent"
      || activeRun[f.lastOutcome] === "draw")
    && Number.isFinite(Number(activeRun[f.settledAt]));
}

/** The guardian's deck. The boss fight's Card hold is the same deck, played
 * by the boss itself, under the boss's name. */
function dungeonDuelOpponent(
  playerName: string,
  authority: { activeRun: Record<string, unknown>; dungeonRunToken: string; slot: DungeonProofSlot },
) {
  const element = authority.activeRun.element;
  const guardian = dungeonGuardianOpponent(element);
  if (!guardian || authority.slot !== "hold" || !isDungeonElement(element)) return guardian;
  return { ...guardian, name: elementalBossName(element, dungeonWardenTier(playerName, authority.dungeonRunToken)) };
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

/** Starts a current-rules, server-authoritative AI duel. */
type PreviousMatch = ReturnType<typeof createAiMatch>;

function isLiveShowdown(match: PreviousMatch | null, playerName: string): match is PreviousMatch {
  return !!match && match.playerName === playerName && !match.settledAt && match.settlementMode !== "external"
    && match.rulesVersion === CHRONICLE_RULES_VERSION && match.state?.rulesVersion === CHRONICLE_RULES_VERSION;
}

async function readKeeperRun(playerName: string) {
  const save = await kv.get<Record<string, unknown>>(`save:${playerName}`);
  const character = save?.character as Record<string, unknown> | undefined;
  return character ? keeperPathOf(character).run : undefined;
}

// A lost write must not turn into a new playable table. Existing receipts
// and retired matches can safely give up the slot without another loss.
async function resolvePreviousShowdown(previous: string | null, playerName: string) {
  if (!previous) return "none";
  if (await forfeitAbandonedAiMatch(previous, playerName)) return "settled";
  const pending = await kv.get<PreviousMatch>(cardClashAiTokenKey(previous));
  if (!pending || (!pending.settledAt && pending.rulesVersion === CHRONICLE_RULES_VERSION
    && pending.state?.rulesVersion === CHRONICLE_RULES_VERSION)) return "pending";
  return "none";
}

const previousPending = { error: "The previous showdown is still being recorded. Please retry." };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  cors(res, req);
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).end();
  try {
    const body = (
      typeof req.body === "string" ? JSON.parse(req.body) : (req.body ?? {})
    ) as Record<string, unknown>;
    const hasDungeonEnvelope = Object.prototype.hasOwnProperty.call(
      body,
      "dungeon",
    );
    const dungeonEnvelope =
      body.dungeon &&
      typeof body.dungeon === "object" &&
      !Array.isArray(body.dungeon)
        ? (body.dungeon as Record<string, unknown>)
        : null;
    const dungeonRunToken =
      typeof dungeonEnvelope?.token === "string"
        ? dungeonEnvelope.token.trim()
        : "";
    if (
      hasDungeonEnvelope &&
      (!dungeonEnvelope || !DUNGEON_RUN_TOKEN_RE.test(dungeonRunToken))
    ) {
      return res
        .status(400)
        .json({ error: "A valid nested Dungeon run token is required." });
    }
    // `slot: "hold"` is the Card duel an elemental boss fight pauses into.
    // Absent is the guardian duel, as every run has always sent it.
    const dungeonSlotRaw = dungeonEnvelope?.slot;
    if (dungeonSlotRaw !== undefined && !isDungeonProofSlot(dungeonSlotRaw)) {
      return res.status(400).json({ error: "The Dungeon Card slot is invalid." });
    }
    const dungeonSlot: DungeonProofSlot = dungeonSlotRaw ?? "guardian";
    // Echoes of War campaign envelope: `{ echoes: { encounterId } }`. The
    // encounter fixes the opponent deck, difficulty and reward server-side.
    const hasEchoesEnvelope = Object.prototype.hasOwnProperty.call(
      body,
      "echoes",
    );
    const echoesEnvelope =
      body.echoes && typeof body.echoes === "object" && !Array.isArray(body.echoes)
        ? (body.echoes as Record<string, unknown>)
        : null;
    const echoesDef = echoesEncounterById(echoesEnvelope?.encounterId);
    if (hasEchoesEnvelope && !echoesDef) {
      return res
        .status(400)
        .json({ error: "Unknown Echoes of War encounter." });
    }
    if (echoesDef && hasDungeonEnvelope) {
      return res
        .status(400)
        .json({ error: "An Echoes duel cannot carry a Dungeon seal." });
    }
    // Hall Ladder envelope: `{ hallLadder: { bout } }`. The bout fixes the
    // duelist, their deck, the AI difficulty and the handicap server-side; it
    // is only ever an ordinary Card Hall showdown, never a campaign or seal.
    const hasLadderEnvelope = Object.prototype.hasOwnProperty.call(
      body,
      "hallLadder",
    );
    const ladderEnvelope =
      body.hallLadder && typeof body.hallLadder === "object" && !Array.isArray(body.hallLadder)
        ? (body.hallLadder as Record<string, unknown>)
        : null;
    const ladderBout = hasLadderEnvelope ? hallLadderBout(ladderEnvelope?.bout) : null;
    if (
      hasLadderEnvelope &&
      (!ladderBout ||
        hasDungeonEnvelope ||
        hasEchoesEnvelope ||
        body.keeperRun === true ||
        body.externalStakes === true)
    ) {
      return res.status(400).json({ error: "Unknown Hall Ladder bout." });
    }
    const playerName = safeName(String(body.playerName ?? ""));
    if (!playerName)
      return res.status(400).json({ error: "Missing playerName." });
    const identity = await authedPlayerOrAdmin(req, playerName);
    if (!identity)
      return res.status(401).json({ error: "Authentication required." });
    if (!identity.admin && identity.name !== playerName)
      return res
        .status(403)
        .json({ error: "You can only start your own AI duel." });
    if (
      !identity.admin &&
      !(await enforceRateLimitKv(
        req,
        res,
        "card-clash-ai-start",
        30,
        60_000,
        identity.name,
      ))
    )
      return;

    // The Chronicle stays sealed until the scribe event: no codex, no HALL
    // duels. World-embedded encounters (dungeon card tiles and other
    // externalStakes duels) stay open — a locked player must never hit a
    // dead-end room. Spoofing the flag buys nothing: the lock is onboarding
    // pacing, and encounter duels already carry no hall reward token.
    if (
      !identity.admin &&
      (body.externalStakes !== true || hasEchoesEnvelope) &&
      !dungeonRunToken &&
      !(await chronicleUnlockedFor(playerName))
    ) {
      return res.status(409).json({ error: CHRONICLE_LOCKED_ERROR });
    }

    const requested = submittedIds(body.deck);
    if (body.keeperRun === true && !dungeonRunToken && !echoesDef) {
      // Keeper's Path: the run (in the server-owned save record) names the
      // node, its opponent, the sealed deck and the boons. The browser asks to
      // fight; it chooses none of those. One start at a time per player, so a
      // double click cannot deal two playable duels for the same node.
      const out = await withKvLock(`cc-keeper-start:${playerName}`, async () => {
        const before = await readKeeperRun(playerName);
        if (before === undefined) return { status: 404, body: { error: "Character not found." } };
        // Choosing a node is required even if there is a previous table.
        // An invalid request must never turn a practice game into a loss.
        if (!before || before.status !== "active" || !keeperNode(before, before.current)?.opponent) {
          return { status: 409, body: { error: before && before.status !== "active" ? "This Keeper's Path run has ended." : "Choose a Keeper on the path before the duel begins." } };
        }
        const previous = await kv.get<string>(cardClashAiActiveKey(playerName));
        if (previous) {
          const live = await kv.get<PreviousMatch>(cardClashAiTokenKey(previous));
          if (isLiveShowdown(live, playerName) && live.state.status !== "complete") {
            if (live.keeperRun?.runId === before.runId && live.keeperRun.nodeId === before.current) {
              return {
                status: 200,
                body: { ok: true, matchId: previous, session: projectAiMatch(live), keeperRun: live.keeperRun, resumed: true },
              };
            }
            if (!live.keeperRun) {
              return { status: 409, body: {
                error: "Finish your interrupted Card Hall showdown before facing the Keeper.",
                interruptedMatchId: previous,
              } };
            }
          }
        }
        const settlement = await resolvePreviousShowdown(previous, playerName);
        if (settlement === "pending") return { status: 503, body: previousPending };
        const settledPrevious = settlement === "settled";
        // Re-read: that forfeit may have cost the last Resolve and ended the run.
        const run = settledPrevious ? await readKeeperRun(playerName) : before;
        const node = run && run.status === "active" ? keeperNode(run, run.current) : null;
        const opponentDeck = node?.opponent ? keeperOpponentDeck(node.opponent.key) : null;
        const snapshot = settledPrevious ? await authoritativePlayerSnapshot(playerName) : {};
        if (!run || !node?.opponent || !opponentDeck) {
          return { status: 409, body: { error: run && run.status !== "active" ? "This Keeper's Path run has ended." : "Choose a Keeper on the path before the duel begins.", ...snapshot } };
        }
        const matchId = randomUUID();
        const aiSteps: ChronicleProjection[] = [];
        const boons = run.boons;
        const oath = { tier: keeperRunTier(run), boss: node.kind === "boss" };
        let session: ReturnType<typeof createAiMatch>;
        try {
          session = createAiMatch(
            matchId,
            playerName,
            run.deck,
            node.opponent.difficulty,
            Date.now(),
            Math.random,
            "standard",
            (state) => captureAiStep(aiSteps, state),
            { name: node.opponent.name, deck: opponentDeck, deckName: node.opponent.deckName },
            (state) => applyKeeperModifiers(state, boons, oath),
          );
        } catch (error) {
          // A sealed deck that a later rules change made illegal: say so
          // plainly. Abandoning and starting a new run seals a fresh deck.
          console.error("[card-clash/ai-start] keeper duel could not be dealt", error);
          return { status: 409, body: { error: "This run's sealed deck is no longer legal. Abandon the run and start a new one.", ...snapshot } };
        }
        session.keeperRun = { runId: run.runId, nodeId: node.id };
        await kv.set(cardClashAiTokenKey(matchId), session, { ex: CARD_CLASH_AI_TOKEN_TTL_SECONDS });
        await kv.set(cardClashAiActiveKey(playerName), matchId, { ex: CARD_CLASH_AI_ACTIVE_TTL_SECONDS });
        // Kept beyond the session's lease, so a duel left to expire is still
        // charged to its run when the next start forfeits it.
        await kv.set(keeperMatchBindingKey(matchId), session.keeperRun, { ex: KEEPER_MATCH_BINDING_TTL_SECONDS });
        return {
          status: 200,
          body: {
            ok: true,
            matchId,
            session: projectAiMatch(session),
            ...(aiSteps.length ? { aiSteps } : {}),
            keeperRun: { runId: run.runId, nodeId: node.id },
            ...snapshot,
          },
        };
      }, { failClosed: true });
      return res.status(out.status).json(out.body);
    }
    if (dungeonRunToken) {
      // The Dungeon Card seal has one stable match id. Its Chronicle lock is
      // always acquired before the nested save mutation, establishing the
      // global cc-ai -> save lock order for starts, moves, and retries.
      // A Card hold may be fought again after a loss: each attempt is its own
      // match. The attempt is read here to name the match lock, then checked
      // again against the authority inside the save mutation.
      const holdAttempt = dungeonSlot === "hold"
        ? dungeonCardHoldAttempt(
            ((await authoritativePlayerSnapshot(playerName)).character?.activeDungeonRun ?? null) as Record<string, unknown> | null,
          )
        : 0;
      const matchId = dungeonCardMatchId(playerName, dungeonRunToken, dungeonSlot, holdAttempt);
      const key = cardClashAiTokenKey(matchId);
      const attemptMoved = (authority: { matchId: string }) => authority.matchId !== matchId
        ? { ok: false as const, status: 409, error: "This Card hold has moved on to a new attempt. Start it again." }
        : null;
      const out = await withKvLock(
        key,
        async () => {
          const existing = await kv.get<
            ReturnType<typeof createAiMatch> & {
              dungeonRunToken?: string;
              dungeonAuthorityVersion?: number;
            }
          >(key);
          if (existing) {
            if (
              existing.playerName.toLowerCase() !== playerName.toLowerCase() ||
              existing.matchId !== matchId ||
              existing.difficulty !== "medium" ||
              existing.settlementMode !== "external" ||
              existing.dungeonAuthorityVersion !==
                DUNGEON_CARD_AUTHORITY_VERSION ||
              existing.dungeonRunToken !== dungeonRunToken ||
              (existing.dungeonProofSlot ?? "guardian") !== dungeonSlot
            ) {
              return {
                status: 409,
                body: {
                  error:
                    "The sealed Dungeon Card session conflicts with its authority binding.",
                },
              };
            }
            const retiredRules =
              Number(existing.rulesVersion) !== CHRONICLE_RULES_VERSION ||
              Number(existing.state?.rulesVersion) !== CHRONICLE_RULES_VERSION;
            const admitted = await mutatePlayerSave<{
              authority: ReturnType<typeof resolveDungeonCardAuthority>;
              terminalRecorded: boolean;
              replacementDeck: string[] | null;
              usedRequested: boolean;
            }>(
              playerName,
              ({ character }) => {
                let authority: ReturnType<typeof resolveDungeonCardAuthority>;
                try {
                  authority = resolveDungeonCardAuthority({
                    playerName,
                    character,
                    dungeonRunToken,
                    slot: dungeonSlot,
                  });
                } catch (error) {
                  return {
                    ok: false as const,
                    status: 409,
                    error:
                      error instanceof Error
                        ? error.message
                      : "The Dungeon Card seal is no longer active.",
                  };
                }
                // A lost hold's finished match stays readable: its replay still
                // shows the loss. Only a fresh start moves to the next attempt.
                const terminalRecorded = dungeonCardTerminalRecorded(
                  authority.activeRun,
                  matchId,
                  dungeonSlot,
                );
                if (retiredRules && !terminalRecorded) {
                  const deck = resolveChronicleDeckMutation(character, requested);
                  if (!deck.ok) return deck;
                  return {
                    ok: true as const,
                    character: deck.character,
                    value: {
                      authority,
                      terminalRecorded: false,
                      replacementDeck: deck.value.deck,
                      usedRequested: deck.value.usedRequested,
                    },
                  };
                }
                return {
                  ok: true as const,
                  character,
                  value: {
                    authority,
                    terminalRecorded,
                    replacementDeck: null,
                    usedRequested: false,
                  },
                  write: false,
                };
              },
            );
            if (!admitted.ok) {
              return {
                status: admitted.status,
                body: { error: admitted.error },
              };
            }
            if (retiredRules && admitted.value.replacementDeck) {
              const aiSteps: ChronicleProjection[] = [];
              const replacement = createAiMatch(
                matchId,
                playerName,
                admitted.value.replacementDeck,
                "medium",
                Date.now(),
                Math.random,
                "external",
                (state) => captureAiStep(aiSteps, state),
                dungeonDuelOpponent(playerName, admitted.value.authority),
              );
              replacement.dungeonRunToken =
                admitted.value.authority.dungeonRunToken;
              replacement.dungeonAuthorityVersion =
                DUNGEON_CARD_AUTHORITY_VERSION;
              if (dungeonSlot === "hold") replacement.dungeonProofSlot = "hold";
              await kv.set(key, replacement, {
                ex: CARD_CLASH_AI_TOKEN_TTL_SECONDS,
              });
              return {
                status: 200,
                body: {
                  ok: true,
                  matchId,
                  session: projectAiMatch(replacement),
                  ...(aiSteps.length ? { aiSteps } : {}),
                  migratedDeck: admitted.value.usedRequested
                    ? undefined
                    : admitted.value.replacementDeck,
                  _saveVersion: admitted._saveVersion,
                  resumedWithCurrentRules: true,
                },
              };
            }
            const snapshot = existing.settledAt || admitted.value.terminalRecorded
              ? await authoritativePlayerSnapshot(playerName)
              : {};
            return {
              status: 200,
              body: {
                ok: true,
                matchId,
                session: projectAiMatch(existing),
                ...snapshot,
              },
            };
          }

          // A new Card hold duel opens only while the boss fight waits on it
          // (owner ruling 2026-12-04), never before the boss is fought.
          if (dungeonSlot === "hold" && !(await dungeonHoldDuelOpen(playerName, dungeonRunToken, "card"))) {
            return {
              status: 409,
              body: { error: "The Card Hold has not risen. Fight the boss until it does." },
            };
          }

          const prepared = await mutatePlayerSave(
            playerName,
            ({ character }) => {
              let authority: ReturnType<typeof resolveDungeonCardAuthority>;
              try {
                authority = resolveDungeonCardAuthority({
                  playerName,
                  character,
                  dungeonRunToken,
                  slot: dungeonSlot,
                });
              } catch (error) {
                return {
                  ok: false as const,
                  status: 409,
                  error:
                    error instanceof Error
                      ? error.message
                      : "The Dungeon Card seal is not authorized.",
                };
              }
              const moved = attemptMoved(authority);
              if (moved) return moved;
              const deck = resolveChronicleDeckMutation(character, requested);
              if (!deck.ok) return deck;
              return {
                ok: true as const,
                character: deck.character,
                value: { ...deck.value, authority },
              };
            },
          );
          if (!prepared.ok) {
            return {
              status: prepared.status,
              body: { error: prepared.error },
            };
          }
          const aiSteps: ChronicleProjection[] = [];
          const session = createAiMatch(
            matchId,
            playerName,
            prepared.value.deck,
            "medium",
            Date.now(),
            Math.random,
            "external",
            (state) => captureAiStep(aiSteps, state),
            // The run's element picks its Card guardian; a run without one
            // keeps the Medium deck.
            dungeonDuelOpponent(playerName, prepared.value.authority),
          );
          session.dungeonRunToken = prepared.value.authority.dungeonRunToken;
          session.dungeonAuthorityVersion = DUNGEON_CARD_AUTHORITY_VERSION;
          if (dungeonSlot === "hold") session.dungeonProofSlot = "hold";
          await kv.set(key, session, {
            ex: CARD_CLASH_AI_TOKEN_TTL_SECONDS,
          });
          return {
            status: 200,
            body: {
              ok: true,
              matchId,
              session: projectAiMatch(session),
              ...(aiSteps.length ? { aiSteps } : {}),
              migratedDeck: prepared.value.usedRequested
                ? undefined
                : prepared.value.deck,
              _saveVersion: prepared._saveVersion,
            },
          };
        },
        { failClosed: true },
      );
      return res.status(out.status).json(out.body);
    }

    if (echoesDef) {
      // Campaign start: the floor-unlock check and the deck resolution ride
      // one locked save mutation, then the encounter is sealed into the
      // session so settle pays from the definition — never the client body.
      const prepared = await mutatePlayerSave<{
        deck: string[];
        usedRequested: boolean;
      }>(playerName, ({ character }) => {
        if (
          !identity.admin &&
          !echoesFloorUnlocked(echoesProgressOf(character), echoesDef.floor)
        ) {
          return {
            ok: false as const,
            status: 409,
            error: "That memory is still sealed. Finish the floor below it first.",
          };
        }
        const deck = resolveChronicleDeckMutation(character, requested);
        if (!deck.ok) return deck;
        return { ok: true as const, character: deck.character, value: deck.value };
      });
      if (!prepared.ok)
        return res.status(prepared.status).json({ error: prepared.error });
      const matchId = randomUUID();
      const aiSteps: ChronicleProjection[] = [];
      const session = createAiMatch(
        matchId,
        playerName,
        prepared.value.deck,
        echoesDef.difficulty,
        Date.now(),
        Math.random,
        "standard",
        (state) => captureAiStep(aiSteps, state),
        { name: echoesDef.name, deck: echoesDef.deck, deckName: echoesDef.deckName },
      );
      session.echoes = { encounterId: echoesDef.id };
      await kv.set(cardClashAiTokenKey(matchId), session, {
        ex: CARD_CLASH_AI_TOKEN_TTL_SECONDS,
      });
      return res.status(200).json({
        ok: true,
        matchId,
        session: projectAiMatch(session),
        ...(aiSteps.length ? { aiSteps } : {}),
        migratedDeck: prepared.value.usedRequested ? undefined : prepared.value.deck,
        _saveVersion: prepared._saveVersion,
      });
    }

    const settlementMode = body.externalStakes === true ? "external" : "standard";
    const deal = async () => {
      // Check before persisting a submitted deck. A lost start reply or a second
      // tab may have left a different live match than the one the player saw.
      const previous = settlementMode === "standard"
        ? await kv.get<string>(cardClashAiActiveKey(playerName)) : null;
      const guarded = Object.prototype.hasOwnProperty.call(body, "replaceMatchId");
      if (previous && guarded) {
        const live = await kv.get<PreviousMatch>(cardClashAiTokenKey(previous));
        if (isLiveShowdown(live, playerName)) {
          if (live.keeperRun) {
            const run = await readKeeperRun(playerName);
            if (run?.status === "active" && run.runId === live.keeperRun.runId && run.current === live.keeperRun.nodeId) {
              return res.status(409).json({ error: "Return to Keeper's Path to finish your current showdown before starting another." });
            }
            // An abandoned run can no longer resume through the Path.
          } else if (previous !== body.replaceMatchId) {
            return res.status(409).json({
              error: "You have an interrupted showdown. Resume it or confirm starting over.",
              interruptedMatchId: previous,
            });
          }
        }
      }
      // AI and PvP share one locked server resolver: starter grants, ownership,
      // copy limits, migration and saved-deck persistence cannot drift apart.
      const resolved = await resolveChronicleDeckWithSave(
        playerName,
        requested,
        identity.admin,
      );
      if (!resolved)
        return res
          .status(400)
          .json({ error: "No legal 40-card Chronicle deck is available." });
      const resolvedDeck = resolved.deck;

      // A ladder bout opens once every bout before it is won. Checked before the
      // previous showdown is forfeited, so a refused start costs nothing. The
      // settle re-checks the frontier inside its save mutation, so a race here
      // can at most deal a duel that moves nothing.
      let ladderDeck: string[] | null = null;
      if (ladderBout) {
        const save = await kv.get<Record<string, unknown>>(
          `save:${playerName.trim().toLowerCase()}`,
        );
        const character = (save?.character ?? null) as Record<string, unknown> | null;
        if (!identity.admin && !hallLadderBoutOpen(hallLadderOf(character), ladderBout.index)) {
          return res
            .status(409)
            .json({ error: "Win the bout before this one first." });
        }
        ladderDeck = hallLadderOpponentDeck(ladderBout.duelist.id);
        if (!ladderDeck) {
          return res.status(500).json({ error: "That duelist has no deck." });
        }
      }

      const requestedDifficulty = String(body.difficulty ?? "medium");
      const difficulty: ChronicleAiDifficulty = ladderBout
        ? ladderBout.bout.difficulty
        : CHRONICLE_AI_DIFFICULTIES.includes(
              requestedDifficulty as ChronicleAiDifficulty,
            )
          ? (requestedDifficulty as ChronicleAiDifficulty)
          : "medium";
      const matchId = randomUUID();
      // A confirmed replacement still records the loss. Keep the old pointer
      // if settlement fails so a retry can finish that same result.
      const settlement = await resolvePreviousShowdown(previous, playerName);
      if (settlement === "pending") return res.status(503).json(previousPending);
      const settledPrevious = settlement === "settled";
      const aiSteps: ChronicleProjection[] = [];
      const session = createAiMatch(
        matchId,
        playerName,
        resolvedDeck,
        difficulty,
        Date.now(),
        Math.random,
        settlementMode,
        (state) => captureAiStep(aiSteps, state),
        ladderBout && ladderDeck
          ? { name: ladderBout.duelist.name, deck: ladderDeck, deckName: HALL_LADDER_DECK_NAMES[ladderBout.duelist.id] }
          : undefined,
        ladderBout ? (state) => applyHallLadderBout(state, ladderBout.bout) : undefined,
      );
      if (ladderBout) session.hallLadder = { bout: ladderBout.index };
      await kv.set(cardClashAiTokenKey(matchId), session, {
        ex: CARD_CLASH_AI_TOKEN_TTL_SECONDS,
      });
      if (settlementMode === "standard") {
        await kv.set(cardClashAiActiveKey(playerName), matchId, {
          ex: CARD_CLASH_AI_ACTIVE_TTL_SECONDS,
        });
      }
      // Settling the previous showdown wrote the save after the deck resolution
      // did, so hand back the record and version as they stand now.
      const settledSnapshot = settledPrevious ? await authoritativePlayerSnapshot(playerName) : {};
      return res
        .status(200)
        .json({
          ok: true,
          matchId,
          session: projectAiMatch(session),
          ...(aiSteps.length ? { aiSteps } : {}),
          migratedDeck: resolved.usedRequested ? undefined : resolvedDeck,
          ...(resolved.saveVersion === undefined
            ? {}
            : { _saveVersion: resolved.saveVersion }),
          ...settledSnapshot,
        });
    };
    // Keeper's Path and ordinary Hall games share the same active slot.
    return settlementMode === "standard"
      ? await withKvLock(`cc-keeper-start:${playerName}`, deal, { failClosed: true })
      : await deal();
  } catch (err) {
    // A second start for the same player while the first still holds the
    // table lock. Nothing was dealt, and the same request succeeds on a retry.
    if (err instanceof LockContendedError) return res.status(503).json({ error: "The Card Hall is busy. Please retry." });
    console.error("[card-clash/ai-start]", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}
