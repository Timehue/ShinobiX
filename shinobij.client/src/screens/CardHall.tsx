import { sharedAvatarFor } from "../lib/shared-avatar";
import { Collection, DeckBuilder } from "../components/ChronicleCardLibrary";
import { ChroniclePackGallery } from "../components/ChroniclePackGallery";
import { useActivitySection, useActivitySectionRequests } from "../lib/use-activity-section";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { rememberedCircuitTrial } from '../features/dojo-circuit/client';
import { CircuitCardResult } from '../features/dojo-circuit/CircuitCombatResult';
import type { Character, VersionedCharacterCommit } from "../types/character";
import { visiblePoll } from "../lib/poll";
import { useFullScaleViewport } from "../lib/mobile-ui-scale";
import type { TileCard } from "../data/tile-cards";
import "../styles/chronicle-duel.css";
import "../styles/chronicle-packs.css";
// ChroniclePackGallery's art frames (it is node-tested, so it cannot import CSS).
import "../styles/art-backdrop.css";
import "../styles/card-pack-opening.css";
import {
  CHRONICLE_CARD_CATALOG,
  CHRONICLE_FOUNDING_FORMAT,
  CHRONICLE_ROOM_TITLE,
  CHRONICLE_RULES_VERSION,
  buildChronicleDeck,
  chronicleAiAction,
  displayCardsById,
  getChronicleCard,
  ownedChronicleCounts,
  startChronicleAi,
  validateOwnedChronicleDeck,
  type ChronicleAiResult,
  type ChronicleAiDifficulty,
  type ChronicleProjection,
} from "../lib/chronicle-duel";
import { getAllTileCards } from "../data/tile-cards";
import { cardGameLockStatus, SCRIBE_MIN_LEVEL } from "../lib/chronicle-lock";
import { GameLettering } from "../components/GameLettering";
import chronicleScribeArt from "../assets/chronicle/chronicle-scribe-lock.webp";
import { chronicleDuelistAvatar } from "../lib/chronicle-duelist-art";
import { ChronicleDuelBoard } from "../components/ChronicleDuelBoard";
import { CardClashTutorial } from "../components/CardClashTutorial";
import { KeeperPath } from "../components/KeeperPath";
import { KeeperPathEntrance } from "../components/KeeperPathEntrance";
import { HallLadder } from "../components/HallLadder";
import { hallLadderBout, hallLadderOf, hallLadderPortraitFor } from "../../../shared/hall-ladder-contract";
import {
  advanceFreePlayQueueAuthority,
  FreePlayQueueError,
  freePlayQueueAuthorityIsCurrent,
  freePlayPollOutcome,
  normalizeFreePlayQueueAccount,
  requestFreePlayQueue,
  type FreePlayQueueAuthority,
} from "../lib/free-play-queue-client";
import { playFightNotificationSfx } from "../lib/match-alert-sfx";
import {
  CardSparChallengeError,
  requestCardSparChallenge,
  type CardSparChallenge,
} from "../lib/card-spar-challenge-client";
import { syncChronicleProgression } from "../lib/chronicle-progression-sync";
import { chronicleResponseAuthority } from "../lib/chronicle-response-authority";
import { motionAllowed } from "../lib/chronicle-clash";
import { chronicleReplayDelay } from "../lib/chronicle-presentation";
import { gameConfirm } from "../components/GameAlert";
import { setScreenFightActive } from "../lib/screen-guards";

type Tab = "collection" | "packs" | "deck" | "play" | "pvp" | "rules";
type AiDuelState = NonNullable<ChronicleAiResult["session"]>;

// Replay pacing shares the board director's effect durations.
const sleep = (ms: number) =>
  new Promise<void>((resolve) => window.setTimeout(resolve, ms));

// Per-tab pointer at the live AI duel so a refresh can offer "Resume" —
// the server keeps the session in KV and answers action:"state".
const CHRONICLE_AI_RESUME_KEY = "chronicleAiMatch.v1";
function readResumableMatch(): string | null {
  try {
    return window.sessionStorage.getItem(CHRONICLE_AI_RESUME_KEY);
  } catch {
    return null;
  }
}

function chronicleRecordSource(cardId: string): string {
  if (cardId.startsWith("legacy-")) return "Legacy awakening";
  if (cardId.startsWith("pet-witness-")) return "Companion witness";
  if (cardId === "story-wandering-sage") return "Wandering Sage encounter";
  if (cardId.startsWith("story-")) return "Story victory";
  return "Witnessed deed";
}

type CardHallProps = {
  character: Character;
  updateCharacter: (character: Character) => void;
  creatorCards: TileCard[];
  onBack: () => void;
  onReturnCircuit?: () => void;
  onOpenWorldMap?: () => void;
  autoStart?: boolean;
  onAutoStartConsumed?: () => void;
  onStartFreePlay?: (matchId: string) => void;
  onOpenEchoesOfWar?: () => void;
  /** Return false when a newer mutation version has already been adopted. */
  onServerVersion?: (version?: number) => boolean | void;
  onVersionedCharacter?: VersionedCharacterCommit;
  sharedImages?: Record<string, string>;
};

/** Gate: the hall is sealed until the Chronicle Scribe event hands over the
 *  traveler's codex. A separate outer component (zero hooks) so the inner
 *  hall mounts fresh on unlock and its autoStart/queue effects never run
 *  while locked. The server enforces the same lock on duels/queue/packs. */
export function CardHall(props: CardHallProps) {
  const lock = cardGameLockStatus(props.character);
  const { autoStart, onAutoStartConsumed } = props;
  // A deep-link autoStart that arrives while locked must not survive to fire
  // a surprise duel on the first unlocked visit — consume it here.
  useEffect(() => {
    if (lock.locked && autoStart) onAutoStartConsumed?.();
  }, [lock.locked, autoStart, onAutoStartConsumed]);
  // The card game keeps its tuned full-size layout; phones only shrink menus.
  useFullScaleViewport();
  if (!lock.locked) return <CardHallInner {...props} />;
  return (
    <section className="chronicle-invitation" aria-labelledby="card-hall-title">
      <img className="chronicle-invitation-art" src={chronicleScribeArt} alt="" width={184} height={184} />
      <div>
        <h1 id="card-hall-title"><GameLettering text="Card Hall" compact /></h1>
        <h2>{lock.title}</h2>
        <p>{lock.body}</p>
        <div className="chronicle-invitation-actions">
          {props.character.level >= SCRIBE_MIN_LEVEL && props.onOpenWorldMap && (
            <button type="button" onClick={props.onOpenWorldMap}>Open the World Map</button>
          )}
          <button type="button" onClick={props.onBack}>Back</button>
        </div>
      </div>
    </section>
  );
}

function CardHallInner({
  character,
  updateCharacter,
  creatorCards,
  onBack,
  onReturnCircuit,
  autoStart = false,
  onAutoStartConsumed,
  onStartFreePlay,
  onOpenEchoesOfWar,
  onServerVersion,
  onVersionedCharacter,
  sharedImages = {},
}: CardHallProps) {
  const sourceCards = useMemo(
    () => getAllTileCards(creatorCards),
    [creatorCards],
  );
  const cardsById = useMemo(() => displayCardsById(sourceCards), [sourceCards]);
  const ownedCounts = useMemo(
    () => ownedChronicleCounts(character.tileCards ?? []),
    [character.tileCards],
  );
  const ownedIds = useMemo(() => [...ownedCounts.keys()], [ownedCounts]);
  const ownedCards = useMemo(
    () => ownedIds.flatMap((id) => (cardsById[id] ? [cardsById[id]] : [])),
    [ownedIds, cardsById],
  );
  const savedDeck = useMemo(
    () => character.cardClashDeck ?? [],
    [character.cardClashDeck],
  );
  const savedValid = useMemo(
    () => validateOwnedChronicleDeck(savedDeck, ownedCounts).valid,
    [savedDeck, ownedCounts],
  );
  const migratedDeck = useMemo(
    () => buildChronicleDeck(savedDeck, character.tileCards ?? []),
    [savedDeck, character.tileCards],
  );
  const [deck, setDeck] = useState<string[]>(() =>
    savedValid ? [...savedDeck] : migratedDeck,
  );
  const initialTab = useActivitySection<Tab>("cardHall.initialTab", ["packs", "deck", "play"], autoStart ? "play" : "collection");
  const [tab, setTab] = useState<Tab>(initialTab);
  useActivitySectionRequests<Tab>("cardHall.initialTab", ["packs", "deck", "play"], setTab);
  const [showTutorial, setShowTutorial] = useState(
    () =>
      Number(character.cardClashTutorialVersion ?? 0) < CHRONICLE_RULES_VERSION,
  );
  const [matchId, setMatchId] = useState<string | null>(null);
  const [duel, setDuel] = useState<AiDuelState | null>(null);
  const [aiDifficulty, setAiDifficulty] =
    useState<ChronicleAiDifficulty>("medium");
  const [reward, setReward] = useState<ChronicleAiResult["reward"]>();
  /** The Hall Ladder bout the current showdown was dealt for, or null for practice. */
  const [ladderBout, setLadderBout] = useState<number | null>(null);
  const [error, setError] = useState("");
  /** Keeper's Path opens inside the Play tab, in place of the AI duel panel. */
  const [pathOpen, setPathOpen] = useState(false);
  const keeperPathEntryRef = useRef<HTMLButtonElement>(null);
  const previousPathOpenRef = useRef(false);
  useEffect(() => {
    if (previousPathOpenRef.current && !pathOpen) keeperPathEntryRef.current?.focus();
    previousPathOpenRef.current = pathOpen;
  }, [pathOpen]);
  const [busy, setBusy] = useState(false);
  const [aiActing, setAiActing] = useState(false);
  const [resolutionReady, setResolutionReady] = useState(false);
  /** A Keeper's Path duel is open: the Hall's title and tabs step aside for it. */
  const [keeperDuel, setKeeperDuel] = useState(false);
  const [progressionReceipt, setProgressionReceipt] = useState<string[]>([]);
  const [progressionSyncError, setProgressionSyncError] = useState("");
  const [resumableMatchId, setResumableMatchId] = useState<string | null>(
    readResumableMatch,
  );
  const autoStarted = useRef(false);
  const progressionSyncedForRef = useRef("");
  const activeProgressionPlayerRef = useRef(character.name.trim().toLowerCase());
  const progressionVersionHandlerRef = useRef(onServerVersion);
  const progressionVersionedCharacterHandlerRef = useRef(onVersionedCharacter);
  const progressionCharacterHandlerRef = useRef(updateCharacter);
  const progressionReceiptRef = useRef<HTMLElement>(null);
  const collectionTabRef = useRef<HTMLButtonElement>(null);
  const replayToken = useRef(0);
  const cardHallMountedRef = useRef(false);
  useLayoutEffect(() => {
    cardHallMountedRef.current = true;
    return () => {
      cardHallMountedRef.current = false;
    };
  }, []);
  useEffect(() => {
    // Cancel any in-flight AI replay when the hall unmounts.
    return () => {
      replayToken.current += 1;
    };
  }, []);

  useLayoutEffect(() => {
    const nextPlayer = character.name.trim().toLowerCase();
    if (activeProgressionPlayerRef.current !== nextPlayer) replayToken.current += 1;
    activeProgressionPlayerRef.current = nextPlayer;
    progressionVersionHandlerRef.current = onServerVersion;
    progressionVersionedCharacterHandlerRef.current = onVersionedCharacter;
    progressionCharacterHandlerRef.current = updateCharacter;
  }, [character.name, onServerVersion, onVersionedCharacter, updateCharacter]);

  useEffect(() => {
    const playerName = character.name;
    const syncKey = playerName.trim().toLowerCase();
    if (!syncKey || progressionSyncedForRef.current === syncKey) return;
    progressionSyncedForRef.current = syncKey;
    let alive = true;
    void syncChronicleProgression(playerName)
      .then((result) => {
        // A Card Hall unmount, account switch, or superseding character render
        // invalidates this response before it can advance the account-scoped
        // save version or announce an authoritative grant.
        if (!alive || activeProgressionPlayerRef.current !== syncKey) return;
        // Adopt the server version before painting its full authoritative
        // character, matching other versioned mutation screens.
        const versionedHandler = progressionVersionedCharacterHandlerRef.current;
        const versionAccepted = versionedHandler
          ? versionedHandler(result.character, result._saveVersion)
          : progressionVersionHandlerRef.current?.(result._saveVersion) !== false;
        if (!versionAccepted) return;
        if (!versionedHandler) progressionCharacterHandlerRef.current(result.character);
        if (result.granted.length) setProgressionReceipt(result.granted);
      })
      .catch((syncError) => {
        if (alive) setProgressionSyncError(syncError instanceof Error ? syncError.message : "The Living Chronicle could not be refreshed.");
      });
    return () => { alive = false; };
  }, [character.name]);

  useEffect(() => {
    if (!progressionReceipt.length) return;
    const frame = window.requestAnimationFrame(() => progressionReceiptRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [progressionReceipt.length]);

  function syncResumableMatch(nextMatchId: string | null) {
    setResumableMatchId(nextMatchId);
    try {
      if (nextMatchId)
        window.sessionStorage.setItem(CHRONICLE_AI_RESUME_KEY, nextMatchId);
      else window.sessionStorage.removeItem(CHRONICLE_AI_RESUME_KEY);
    } catch {
      /* private mode — resume just won't survive a refresh */
    }
  }

  /** Sync the authoritative result immediately, then show the Keeper's moves
   *  one beat at a time. Settlement (ryo, W/L, save version) must never wait
   *  on — or be skipped by — an interrupted animation. */
  async function presentSession(result: ChronicleAiResult, originatingPlayerName: string) {
    const final = result.session;
    if (!final) return;
    const carriesAuthoritativeSnapshot = Boolean(
      result.character || result.reward || typeof result._saveVersion === "number",
    );
    const authority = chronicleResponseAuthority({
      mounted: cardHallMountedRef.current,
      activePlayerName: activeProgressionPlayerRef.current,
      originatingPlayerName,
      responsePlayerName: result.character?.name,
      carriesAuthoritativeSnapshot,
      saveVersion: result._saveVersion,
      onServerVersion: (version) => result.character && progressionVersionedCharacterHandlerRef.current
        ? progressionVersionedCharacterHandlerRef.current(result.character, version)
        : progressionVersionHandlerRef.current?.(version),
    });
    if (authority === "discard") return;
    if (authority === "authoritative") {
      if (result.reward) setReward(result.reward);
      if (result.character && !progressionVersionedCharacterHandlerRef.current) progressionCharacterHandlerRef.current(result.character);
    }
    syncResumableMatch(final.status === "complete" ? null : final.matchId);
    const steps = result.aiSteps ?? [];
    const token = ++replayToken.current;
    if (steps.length > 0) {
      let previous: ChronicleProjection | null = duel;
      for (const step of steps) {
        // A final, actionable projection can be shown immediately.
        if (step === steps.at(-1) && (final.responseWindow?.responder === final.viewerSide ||
            (!final.responseWindow && final.activePlayer === final.viewerSide && final.status === "active"))) break;
        setAiActing(step.activePlayer !== step.viewerSide || Boolean(step.responseWindow && step.responseWindow.responder !== step.viewerSide));
        setDuel({ ...final, ...step });
        await sleep(chronicleReplayDelay(previous, step, !motionAllowed()));
        if (replayToken.current !== token) return;
        previous = step;
      }
      setAiActing(false);
    }
    setDuel(final);
  }

  /** Reload an interrupted duel from the server (action:"state"). */
  async function resumeShowdown() {
    if (!resumableMatchId || busy) return;
    const originatingPlayerName = character.name;
    setBusy(true);
    setError("");
    setReward(undefined);
    // busy belongs to this mounted component, not to one account: an in-place
    // account switch must still release "Preparing showdown…". The authority
    // check already discards the stale response's data.
    try {
      const result = await chronicleAiAction(resumableMatchId, {
        action: "state",
      });
      if (chronicleResponseAuthority({
        mounted: cardHallMountedRef.current,
        activePlayerName: activeProgressionPlayerRef.current,
        originatingPlayerName,
        responsePlayerName: result.character?.name,
        carriesAuthoritativeSnapshot: false,
      }) === "discard") return;
      if (!result.ok || !result.session) {
        syncResumableMatch(null);
        setError(result.error ?? "That showdown has expired.");
        return;
      }
      setMatchId(resumableMatchId);
      // The server says whether this was a Hall Ladder bout, so "Next bout"
      // and the ladder result still work after a refresh.
      setLadderBout(typeof result.session.hallLadderBout === "number" ? result.session.hallLadderBout : null);
      await presentSession(result, originatingPlayerName);
    } catch {
      if (cardHallMountedRef.current) setError("The showdown could not be resumed. Try again.");
    } finally {
      if (cardHallMountedRef.current) setBusy(false);
    }
  }
  const deckDirty = JSON.stringify(deck) !== JSON.stringify(savedDeck);
  const deckCheck = useMemo(
    () => validateOwnedChronicleDeck(deck, ownedCounts),
    [deck, ownedCounts],
  );

  async function begin(
    deckIds = savedValid ? savedDeck : migratedDeck,
    difficulty = aiDifficulty,
    bout?: number,
  ) {
    if (busy) return;
    const originatingPlayerName = character.name;
    setBusy(true);
    setError("");
    setReward(undefined);
    try {
      const result = await startChronicleAi(
        originatingPlayerName,
        deckIds,
        difficulty,
        false,
        undefined,
        undefined,
        false,
        bout,
      );
      if (chronicleResponseAuthority({
        mounted: cardHallMountedRef.current,
        activePlayerName: activeProgressionPlayerRef.current,
        originatingPlayerName,
        responsePlayerName: result.character?.name,
        carriesAuthoritativeSnapshot: false,
      }) === "discard") return;
      if (!result.ok || !result.matchId || !result.session) {
        setError(result.error ?? "Could not start the showdown.");
        return;
      }
      setMatchId(result.matchId);
      setLadderBout(typeof bout === "number" ? bout : null);
      setTab("play");
      await presentSession(result, originatingPlayerName);
    } catch {
      if (cardHallMountedRef.current) setError("Could not start the showdown.");
    } finally {
      if (cardHallMountedRef.current) setBusy(false);
    }
  }

  useEffect(() => {
    if (!autoStart || autoStarted.current) return;
    autoStarted.current = true;
    void begin(migratedDeck).finally(() => onAutoStartConsumed?.());
    // one-shot wanderer entry
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart]);

  // Starting over abandons an interrupted showdown, and the server forfeits it
  // (api/card-clash/ai-start.ts). Say so before it costs the player a loss.
  async function startFreshShowdown(bout?: number) {
    if (resumableMatchId && !(await gameConfirm("Start a new showdown? Your interrupted showdown will be forfeited and count as a loss."))) return;
    await begin(undefined, undefined, bout);
  }

  // A live AI showdown is a fight like any other: the menus lock
  // (lib/screen-guards.ts) and the Hall's own exits forfeit it (leaveShowdown).
  const liveShowdown = Boolean(matchId && duel && duel.status === "active");

  // Hall Ladder result: what the bout did, and which bout "again" deals.
  const ladderRecord = hallLadderOf(character as unknown as Record<string, unknown>);
  const ladderSummary = reward?.hallLadder;
  const ladderCurrent = ladderBout === null ? null : hallLadderBout(ladderBout);
  const ladderNext = ladderBout === null ? null : hallLadderBout(ladderBout + 1);
  const ladderAgainBout = ladderBout === null
    ? null
    : ladderSummary?.advanced && ladderNext ? ladderNext.index : ladderBout;
  // Without the server's settle receipt the Hall does not guess what the bout did.
  const ladderPaid = ladderSummary?.chroniclePoints
    ? ` +${ladderSummary.chroniclePoints} Chronicle Points.`
    : "";
  const ladderNote = !ladderCurrent || !duel || duel.status !== "complete" || !reward
    ? ""
    : ladderSummary?.advanced
      ? (!ladderNext
        ? "You have beaten every duelist in the Hall Tower."
        : ladderNext.duelistIndex !== ladderCurrent.duelistIndex
          ? `${ladderCurrent.duelist.name} is beaten. ${ladderNext.duelist.name}, ${ladderNext.duelist.title}, is waiting for you.`
          : `Bout ${ladderCurrent.round + 1} won. Bout ${ladderNext.round + 1} against ${ladderCurrent.duelist.name} is open.`) + ladderPaid
      : ladderSummary
        ? "You had already won this bout: no climb and no points."
        : duel.winner === duel.viewerSide
          ? "A win this quick does not count on the ladder."
          : "You can try this bout again any time.";
  useEffect(() => {
    setScreenFightActive("shinobiTiles", liveShowdown);
    return () => setScreenFightActive("shinobiTiles", false);
  }, [liveShowdown]);

  async function act(intent: Parameters<typeof chronicleAiAction>[1]) {
    if (!matchId || busy) return;
    const originatingPlayerName = character.name;
    setBusy(true);
    setError("");
    try {
      const result = await chronicleAiAction(matchId, intent);
      if (chronicleResponseAuthority({
        mounted: cardHallMountedRef.current,
        activePlayerName: activeProgressionPlayerRef.current,
        originatingPlayerName,
        responsePlayerName: result.character?.name,
        carriesAuthoritativeSnapshot: false,
      }) === "discard") return;
      if (!result.ok || !result.session) {
        setError(result.error ?? "That action was not legal.");
        return;
      }
      await presentSession(result, originatingPlayerName);
    } catch {
      if (cardHallMountedRef.current) setError("That action could not be resolved. Try again.");
    } finally {
      if (cardHallMountedRef.current) setBusy(false);
    }
  }

  function closeTutorial() {
    setShowTutorial(false);
    if (
      Number(character.cardClashTutorialVersion ?? 0) < CHRONICLE_RULES_VERSION
    )
      updateCharacter({
        ...character,
        cardClashTutorialVersion: CHRONICLE_RULES_VERSION,
        cardClashTutorialSeen: true,
      });
  }

  function leaveActiveBoard() {
    replayToken.current += 1;
    setAiActing(false);
    setDuel(null);
    setMatchId(null);
    setReward(undefined);
  }

  /**
   * Leave the board. A LIVE showdown is forfeited first: a loss on the record,
   * never a reward (owner rule 2026-09-24: leaving a game mode counts as a
   * loss). It used to pause the match, so walking out of a losing showdown was
   * free. If the forfeit cannot reach the server, the next showdown this player
   * starts forfeits it there (api/card-clash/ai-start.ts), so nothing is left
   * without a result. A finished duel just closes. Resolves false when the
   * player chose to stay.
   */
  async function leaveShowdown(): Promise<boolean> {
    if (!liveShowdown || !matchId) {
      if (duel) leaveActiveBoard();
      return true;
    }
    if (!(await gameConfirm("Leave the showdown? Leaving forfeits it and counts as a loss."))) return false;
    const originatingPlayerName = character.name;
    setBusy(true);
    try {
      // Straight to the server: act() drops an intent while a Keeper replay holds busy.
      const result = await chronicleAiAction(matchId, { action: "forfeit" });
      // Adopt the settled record and save version, as any finished duel does.
      if (result.ok && result.session) await presentSession(result, originatingPlayerName);
    } catch {
      /* the next Card Hall start resolves it */
    } finally {
      if (cardHallMountedRef.current) setBusy(false);
    }
    // A showdown that was left is not resumable, and the menus open again now,
    // before the caller navigates.
    syncResumableMatch(null);
    setScreenFightActive("shinobiTiles", false);
    leaveActiveBoard();
    return true;
  }

  return (
    <section
      className={`chronicle-shell ${duel && !resolutionReady ? "chronicle-shell--duel-active" : ""}${keeperDuel && tab === "play" && pathOpen && !duel ? " chronicle-shell--hosting-duel" : ""}`}
    >
      <header className="chronicle-header">
        <button onClick={() => void leaveShowdown().then((left) => { if (left) onBack(); })}>Back</button>
        <h1>
          Shinobi Chronicle Showdown
          <small>
            {CHRONICLE_ROOM_TITLE} · Rules Version {CHRONICLE_RULES_VERSION}
          </small>
        </h1>
        <span className="chronicle-header__spacer" />
        <span>
          {character.cardClashWins ?? 0}W · {character.cardClashLosses ?? 0}L ·{" "}
          {character.cardClashDraws ?? 0}D
        </span>
        <button
          onClick={() => setShowTutorial(true)}
          aria-label="Open showdown tutorial"
        >
          How to play
        </button>
      </header>
      <p className="chronicle-scribe-note">
        The scribes will tell you straight: our archives kept burning. So we
        print the history on cards now. Try burning ten thousand pockets.
      </p>
      {progressionReceipt.length ? (
        <section
          ref={progressionReceiptRef}
          className="chronicle-panel chronicle-scribe-note"
          role="status"
          aria-live="polite"
          aria-atomic="true"
          aria-labelledby="living-chronicle-update-title"
          aria-describedby="living-chronicle-update-copy"
          tabIndex={-1}
          style={{ borderColor: "rgba(196, 162, 90, .72)", boxShadow: "0 0 24px rgba(196, 162, 90, .16)" }}
        >
          <small>SCRIBE IHARA · WITNESS PRESS</small>
          <h2 id="living-chronicle-update-title">Living Chronicle updated</h2>
          <p id="living-chronicle-update-copy">
            You completed the deed. A living witness carried it beyond the moment. Ihara has pressed that truth into the Chronicle.
          </p>
          <ul aria-label="Newly recorded Chronicle cards" style={{ textAlign: "left", margin: "10px auto", maxWidth: 560 }}>
            {progressionReceipt.map((id) => (
              <li key={id}>
                <strong>{getChronicleCard(id)?.name ?? id}</strong>
                {" — "}{chronicleRecordSource(id)}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => {
              setProgressionReceipt([]);
              window.requestAnimationFrame(() => collectionTabRef.current?.focus());
            }}
          >
            View new cards
          </button>
        </section>
      ) : null}
      {progressionSyncError ? <div className="chronicle-error" role="alert">{progressionSyncError} Reopen the Card Hall to retry.</div> : null}
      <nav className="chronicle-tabs" aria-label="Card Hall sections">
        {(
          [
            "collection",
            "packs",
            "deck",
            "play",
            ...(onStartFreePlay ? ["pvp" as const] : []),
            "rules",
          ] as Tab[]
        ).map((item) => (
          <button
            type="button"
            key={item}
            ref={item === "collection" ? collectionTabRef : undefined}
            aria-pressed={tab === item}
            onClick={() => setTab(item)}
          >
            {item === "pvp" ? "Free-play PvP" : item === "packs" ? "Card packs" : item[0].toUpperCase() + item.slice(1)}
          </button>
        ))}
      </nav>

      {tab === "collection" ? <Collection cards={ownedCards} owned={ownedCounts} catalogSize={CHRONICLE_CARD_CATALOG.length} /> : null}
      {tab === "packs" ? <ChroniclePackGallery
        character={character}
        cardsById={cardsById}
        onOpenEchoesOfWar={onOpenEchoesOfWar}
        onVersionedCharacter={(next, version) => {
          if (onVersionedCharacter) return onVersionedCharacter(next, version);
          if (onServerVersion?.(typeof version === "number" ? version : undefined) === false) return false;
          updateCharacter(next);
          return true;
        }}
      /> : null}
      {tab === "deck" ? (
        <DeckBuilder
          cards={ownedCards}
          cardsById={cardsById}
          owned={ownedCounts}
          deck={deck}
          setDeck={setDeck}
          validation={deckCheck}
          dirty={deckDirty}
          onSave={() =>
            updateCharacter({ ...character, cardClashDeck: [...deck] })
          }
          onMigrate={() => setDeck([...migratedDeck])}
        />
      ) : null}
      {tab === "play" && pathOpen && !duel ? (
        <KeeperPath key={character.name} character={character} creatorCards={creatorCards} deck={deck}
          onVersionedCharacter={(next, version) => {
            if (onVersionedCharacter) return onVersionedCharacter(next, version);
            if (onServerVersion?.(version) === false) return false;
            updateCharacter(next);
            return true;
          }}
          onClose={() => setPathOpen(false)} onDuelChange={setKeeperDuel} />
      ) : tab === "play" ? (
        duel ? (
          <div>
            {resolutionReady && duel.status === "complete" && rememberedCircuitTrial(character.name) === 'cards' && onReturnCircuit ? <CircuitCardResult won={duel.winner === duel.viewerSide} draw={duel.winner === 'draw'} onReturn={onReturnCircuit} /> : resolutionReady && duel.status === "complete" ? (
              <div
                className="chronicle-panel"
                style={{ marginBottom: 12, textAlign: "center" }}
              >
                <h2>
                  {duel.winner === duel.viewerSide
                    ? "Victory"
                    : duel.winner === "draw"
                      ? "Showdown Cancelled"
                      : "Defeat"}
                </h2>
                {reward && reward.ryo > 0 ? (
                  <p>
                    {reward.ryo.toLocaleString()} ryo credited
                    {reward.dailyBonus
                      ? " including the daily victory bonus"
                      : ""}
                    .
                  </p>
                ) : reward ? (
                  <p>
                    Sparring the Chronicle AI pays no ryo, but your record has
                    been entered in the Chronicle.
                  </p>
                ) : (
                  <p>The result has been entered in the Chronicle.</p>
                )}
                {ladderNote ? <p>{ladderNote}</p> : null}
                <button
                  onClick={() => {
                    setDuel(null);
                    setMatchId(null);
                    setReward(undefined);
                    setLadderBout(null);
                  }}
                >
                  Return to Hall
                </button>
                <button
                  onClick={() => void begin(undefined, undefined, ladderAgainBout ?? undefined)}
                  disabled={busy}
                  style={{ marginLeft: 8 }}
                >
                  {ladderAgainBout === null ? "Play again" : ladderAgainBout === ladderBout ? "Try the bout again" : "Next bout"}
                </button>
              </div>
            ) : null}
            <ChronicleDuelBoard
              key={matchId ?? "duel"}
              state={duel}
              onResolutionReadyChange={setResolutionReady}
              cardsById={cardsById}
              playerAvatar={
                character.avatarImage ||
                sharedAvatarFor(sharedImages, character.name)
              }
              opponentAvatar={
                // Hall duels are always against the AI, so a ladder name is a ladder duelist (also after a resume).
                hallLadderPortraitFor(duel[duel.viewerSide === "p1" ? "p2" : "p1"].name)
                ?? chronicleDuelistAvatar(duel[duel.viewerSide === "p1" ? "p2" : "p1"].name, sharedImages)
              }
              busy={busy}
              aiActing={aiActing}
              error={error}
              onExit={() => void leaveShowdown()}
              exitLabel="Return to Hall"
              eventLabel={rememberedCircuitTrial(character.name) === 'cards' ? 'CIRCUIT' : undefined}
              onAction={(intent) => void act(intent)}
            />
          </div>
        ) : (
          <>
            <div className="chronicle-panel" style={{ textAlign: "center" }}>
              <h2>{CHRONICLE_ROOM_TITLE}</h2>
              <p>
                The founding Shinobi card format: the original card pool and its
                Limited Scroll, six visible turn phases and the opening-turn draw
                rule.
              </p>
              <HallLadder
                key={character.name}
                owner={character.name}
                record={ladderRecord}
                busy={busy}
                onFight={(bout) => void startFreshShowdown(bout)}
              />
              <h3 style={{ margin: "0 0 6px" }}>Practice duel</h3>
              {!savedValid ? (
                <p>
                  Your saved deck uses retired rules. The Hall can deal a fixed
                  starter deck, or you can review and save the migrated 40-card
                  list in Deck Builder.
                </p>
              ) : null}
              <label className="chronicle-toolbar">
                <strong>AI difficulty</strong>
                <select
                  value={aiDifficulty}
                  onChange={(event) =>
                    setAiDifficulty(event.target.value as ChronicleAiDifficulty)
                  }
                  disabled={busy}
                >
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
              </label>
              {error ? <div className="chronicle-error">{error}</div> : null}
              {resumableMatchId ? (
                <p>
                  <button
                    onClick={() => void resumeShowdown()}
                    disabled={busy}
                  >
                    Resume interrupted Showdown
                  </button>
                </p>
              ) : null}
              <button onClick={() => void startFreshShowdown()} disabled={busy}>
                {busy ? "Preparing showdown…" : "Start Showdown vs AI"}
              </button>
              <button onClick={() => setTab("deck")} style={{ marginLeft: 8 }}>
                Review deck
              </button>
            </div>
            <KeeperPathEntrance character={character} buttonRef={keeperPathEntryRef} busy={busy} onEnter={() => setPathOpen(true)} />
          </>
        )
      ) : null}
      {tab === "pvp" ? (
        <FreePlayQueue key={normalizeFreePlayQueueAccount(character.name)} character={character} onStart={onStartFreePlay} />
      ) : null}
      {tab === "rules" ? <Rules /> : null}
      {showTutorial ? <CardClashTutorial onClose={closeTutorial} /> : null}
    </section>
  );
}

type FreePlayQueueLease = {
  authority: FreePlayQueueAuthority;
  owned: boolean;
  matched: boolean;
  pollBusy: boolean;
  controllers: Set<AbortController>;
};

function FreePlayQueue({
  character,
  onStart,
}: {
  character: Character;
  onStart?: (matchId: string) => void;
}) {
  const [searching, setSearching] = useState(false);
  const [joining, setJoining] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState("");
  const mountedRef = useRef(true);
  const [activeAuthority] = useState<FreePlayQueueAuthority>(() =>
    advanceFreePlayQueueAuthority({ accountKey: "", generation: 0 }, character.name),
  );
  const leaseRef = useRef<FreePlayQueueLease | null>(null);
  const [pageVisible, setPageVisible] = useState(
    () => typeof document === "undefined" || document.visibilityState === "visible",
  );
  const [challengeName, setChallengeName] = useState("");
  const [challengeBusy, setChallengeBusy] = useState(false);
  const [challengeError, setChallengeError] = useState("");
  const [incomingChallenges, setIncomingChallenges] = useState<CardSparChallenge[]>([]);
  const [outgoingChallenge, setOutgoingChallenge] = useState<{ id: string; toName: string } | null>(null);
  const challengePollBusy = useRef(false);
  // App passes a fresh inline onStart every render. Read it through a ref so
  // the queue poll and the challenge inbox (via enterSparMatch) are not torn
  // down and re-requested on every App render.
  const onStartRef = useRef(onStart);
  useEffect(() => { onStartRef.current = onStart; }, [onStart]);

  const leaseIsCurrent = useCallback((lease: FreePlayQueueLease): boolean => mountedRef.current
    && leaseRef.current === lease
    && freePlayQueueAuthorityIsCurrent(activeAuthority, lease.authority), [activeAuthority]);
  const leaveLease = useCallback(async (lease: FreePlayQueueLease): Promise<boolean> => {
    if (!lease.owned || lease.matched) return true;
    try {
      await requestFreePlayQueue(lease.authority.accountKey, "leave", { keepalive: true });
      lease.owned = false;
      return true;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // A queue lease must never outlive the UI that owns it. `pagehide` covers a
  // browser navigation/close; the effect cleanup covers Card Hall tab changes
  // and ordinary React unmounts. keepalive lets the tiny signed POST finish
  // while the document is being discarded.
  useEffect(() => {
    const lease: FreePlayQueueLease = {
      authority: activeAuthority,
      owned: false,
      matched: false,
      pollBusy: false,
      controllers: new Set(),
    };
    leaseRef.current = lease;
    const leaveOwnedQueue = () => { void leaveLease(lease); };
    window.addEventListener("pagehide", leaveOwnedQueue);
    return () => {
      window.removeEventListener("pagehide", leaveOwnedQueue);
      for (const controller of lease.controllers) controller.abort();
      lease.controllers.clear();
      void leaveLease(lease);
    };
  }, [activeAuthority, leaveLease]);

  useEffect(() => {
    const syncVisibility = () =>
      setPageVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", syncVisibility);
    return () =>
      document.removeEventListener("visibilitychange", syncVisibility);
  }, []);
  // The search keeps polling in a hidden tab: the server drops an entry that
  // stops polling, and the match-found sound is meant for players tabbed out.
  useEffect(() => {
    if (!searching) return;
    const lease = leaseRef.current;
    if (!lease || !leaseIsCurrent(lease)) return;
    let alive = true;
    const controller = new AbortController();
    lease.controllers.add(controller);
    const poll = async () => {
      if (lease.pollBusy || !leaseIsCurrent(lease)) return;
      lease.pollBusy = true;
      try {
        const body = await requestFreePlayQueue(lease.authority.accountKey, "poll", { signal: controller.signal });
        if (!alive || !leaseIsCurrent(lease)) return;
        if (lease.matched) return;
        const outcome = freePlayPollOutcome(body);
        if (outcome.kind === "matched") {
          const onStart = onStartRef.current;
          if (!onStart) {
            lease.owned = false;
            setSearching(false);
            await requestFreePlayQueue(lease.authority.accountKey, "leave", { keepalive: true }).catch(() => undefined);
            if (!leaseIsCurrent(lease)) return;
            setError("A match was found, but this screen could not open it. Please try again.");
            return;
          }
          lease.matched = true;
          lease.owned = false;
          setSearching(false);
          setError("");
          playFightNotificationSfx();
          onStart(outcome.matchId);
          return;
        }
        if (outcome.kind === "expired") {
          lease.owned = false;
          setSearching(false);
          setError("Your queue search expired while you were away. Start a new search when you're ready.");
          return;
        }
        setError("");
      } catch (pollError) {
        if (!alive || !leaseIsCurrent(lease) || (pollError instanceof DOMException && pollError.name === "AbortError")) return;
        const message = pollError instanceof Error ? pollError.message : "The showdown queue could not be reached.";
        setError(`${message} Your search is still active; retrying automatically.`);
      } finally {
        lease.pollBusy = false;
      }
    };
    const timer = window.setInterval(() => void poll(), 2500);
    void poll();
    return () => {
      alive = false;
      controller.abort();
      lease.controllers.delete(controller);
      window.clearInterval(timer);
    };
  }, [searching, activeAuthority, leaseIsCurrent]);

  const enterSparMatch = useCallback((matchId: string) => {
    const lease = leaseRef.current;
    if (lease?.matched) return;
    if (lease) {
      lease.owned = false;
      lease.matched = true;
    }
    setSearching(false);
    setOutgoingChallenge(null);
    setIncomingChallenges([]);
    setChallengeError("");
    const onStart = onStartRef.current;
    if (onStart) onStart(matchId);
    else setChallengeError("The spar was accepted, but this screen cannot open a card match.");
  }, []);

  useEffect(() => {
    if (!pageVisible) return;
    let alive = true;
    const syncChallenges = async () => {
      if (challengePollBusy.current) return;
      challengePollBusy.current = true;
      try {
        const inbox = await requestCardSparChallenge(character.name, "inbox");
        if (!alive) return;
        setIncomingChallenges(Array.isArray(inbox.challenges) ? inbox.challenges : []);
        if (outgoingChallenge) {
          const status = await requestCardSparChallenge(character.name, "status", { challengeId: outgoingChallenge.id });
          if (!alive) return;
          if (status.status === "accepted" && status.matchId) enterSparMatch(status.matchId);
          else if (status.status === "declined" || status.status === "expired") {
            setChallengeError(status.status === "declined"
              ? `${outgoingChallenge.toName} declined the spar challenge.`
              : `The challenge to ${outgoingChallenge.toName} expired.`);
            setOutgoingChallenge(null);
          }
        }
      } catch (error) {
        if (!alive) return;
        const message = error instanceof CardSparChallengeError
          ? error.message
          : "Card Hall could not refresh spar challenges.";
        setChallengeError(message);
      } finally {
        challengePollBusy.current = false;
      }
    };
    const stop = visiblePoll(() => void syncChallenges(), 4000);
    void syncChallenges();
    return () => {
      alive = false;
      stop();
    };
  }, [pageVisible, character.name, outgoingChallenge, enterSparMatch]);

  async function sendChallenge(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (challengeBusy || !challengeName.trim()) return;
    setChallengeBusy(true);
    setChallengeError("");
    try {
      const response = await requestCardSparChallenge(character.name, "request", { targetName: challengeName.trim() });
      if (response.challenge) {
        setOutgoingChallenge({ id: response.challenge.id, toName: response.challenge.toName });
        setChallengeName("");
      }
    } catch (error) {
      setChallengeError(error instanceof CardSparChallengeError ? error.message : "Could not send the spar challenge.");
    } finally {
      setChallengeBusy(false);
    }
  }

  async function answerChallenge(challenge: CardSparChallenge, decision: "accept" | "decline") {
    if (challengeBusy) return;
    setChallengeBusy(true);
    setChallengeError("");
    try {
      const response = await requestCardSparChallenge(character.name, "respond", { challengeId: challenge.id, decision });
      setIncomingChallenges(current => current.filter(item => item.id !== challenge.id));
      if (response.status === "accepted" && response.matchId) enterSparMatch(response.matchId);
    } catch (error) {
      setChallengeError(error instanceof CardSparChallengeError ? error.message : "Could not answer the spar challenge.");
    } finally {
      setChallengeBusy(false);
    }
  }

  async function join() {
    if (joining || leaving || searching) return;
    const lease = leaseRef.current;
    if (!lease || !leaseIsCurrent(lease)) return;
    setError("");
    setJoining(true);
    lease.matched = false;
    // Treat the request as owning a possible lease before awaiting it. If the
    // response is lost after the server accepted it, cleanup still sends leave.
    lease.owned = true;
    const controller = new AbortController();
    lease.controllers.add(controller);
    try {
      const body = await requestFreePlayQueue(lease.authority.accountKey, "join", { signal: controller.signal });
      if (!leaseIsCurrent(lease)) {
        await leaveLease(lease);
        return;
      }
      if (body.inQueue !== true) {
        lease.owned = false;
        setError("The Hall did not confirm your queue search. Please try again.");
        return;
      }
      setSearching(true);
    } catch (joinError) {
      if (!leaseIsCurrent(lease)) {
        await leaveLease(lease);
        return;
      }
      // A failed response is ambiguous: the join may have committed before the
      // connection dropped. Compensate with leave so it cannot become a ghost.
      const leaveConfirmed = await leaveLease(lease);
      lease.owned = !leaveConfirmed;
      if (leaseIsCurrent(lease)) {
        if (!leaveConfirmed) setSearching(true);
        const message = joinError instanceof Error ? joinError.message : "Could not join the showdown queue.";
        setError(leaveConfirmed
          ? message
          : `${message} The join could not be canceled, so the search remains active. Use Cancel Search to retry.`);
      }
    } finally {
      lease.controllers.delete(controller);
      if (leaseIsCurrent(lease)) setJoining(false);
    }
  }

  async function cancel() {
    const lease = leaseRef.current;
    if (!lease || !leaseIsCurrent(lease) || !lease.owned || leaving) return;
    setLeaving(true);
    setSearching(false);
    try {
      if (!await leaveLease(lease)) throw new FreePlayQueueError("The queue cancellation could not be confirmed.");
      if (!leaseIsCurrent(lease)) return;
      setError("");
    } catch (leaveError) {
      const message = leaveError instanceof FreePlayQueueError
        ? leaveError.message
        : "The queue cancellation could not be confirmed.";
      // Do not pretend cancellation succeeded. Keep ownership + polling live so
      // the player can retry and cleanup will send another leave on navigation.
      if (leaseIsCurrent(lease)) {
        setSearching(true);
        setError(`${message} Your search is still active. Press “Cancel search” again.`);
      }
    } finally {
      if (leaseIsCurrent(lease)) setLeaving(false);
    }
  }

  return (
    <section className="chronicle-panel">
      <h2>{CHRONICLE_ROOM_TITLE}</h2>
      <p>
        Unranked Free-Play PvP with the Founding Codex room rules. No rewards
        and no rating changes. Hidden hands, Deck order, face-down Monsters and
        set Snares remain hidden until play reveals them.
      </p>
      {error ? <div className="chronicle-error" role="alert">{error}</div> : null}
      {searching ? <p role="status" aria-live="polite">Searching for an opponent…</p> : null}
      <button onClick={() => void join()} disabled={searching || joining || leaving}>
        {joining ? "Joining…" : searching ? "Searching…" : leaving ? "Canceling…" : "Find a Showdown"}
      </button>
      {searching ? (
        <button onClick={() => void cancel()} disabled={leaving} style={{ marginLeft: 8 }}>
          {leaving ? "Canceling…" : "Cancel search"}
        </button>
      ) : null}
      <div className="chronicle-spar-challenge">
        <h3>Challenge a Shinobi</h3>
        <p>Enter their name to send a private spar invitation. They must accept before the duel begins.</p>
        <form onSubmit={event => void sendChallenge(event)}>
          <label>
            Player name
            <input
              value={challengeName}
              onChange={event => setChallengeName(event.target.value)}
              autoComplete="off"
              maxLength={40}
              placeholder="Enter a shinobi name"
              disabled={challengeBusy}
            />
          </label>
          <button type="submit" disabled={challengeBusy || !challengeName.trim()}>
            {challengeBusy ? "Working…" : "Send spar challenge"}
          </button>
        </form>
        {outgoingChallenge ? <p role="status">Challenge sent to {outgoingChallenge.toName}. Waiting for their answer…</p> : null}
        {challengeError ? <div className="chronicle-error" role="alert">{challengeError}</div> : null}
        {incomingChallenges.length > 0 ? (
          <div className="chronicle-spar-inbox" role="group" aria-label="Incoming spar challenges">
            <h4>Incoming Challenges</h4>
            {incomingChallenges.map(challenge => (
              <div className="chronicle-spar-invite" key={challenge.id}>
                <span>{challenge.fromName} wants to spar.</span>
                <button onClick={() => void answerChallenge(challenge, "accept")} disabled={challengeBusy}>Accept</button>
                <button onClick={() => void answerChallenge(challenge, "decline")} disabled={challengeBusy}>Decline</button>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}

function Rules() {
  return (
    <section className="chronicle-panel chronicle-rules">
      <h2>{CHRONICLE_ROOM_TITLE}</h2>
      <p>
        The founding ruleset of the {CHRONICLE_FOUNDING_FORMAT.latestLegalSet}:
        a lean, mastery-first duel built on the original Shinobi card pool. Start
        with {CHRONICLE_FOUNDING_FORMAT.startingLifePoints.toLocaleString("en-US")} Health, a 40-card Deck and a five-card opening hand.
      </p>
      <p>
        <strong>Turn:</strong> Draw, Standby, Main 1, Battle, Main 2, End.
        Draw, Standby, and End resolve automatically. You choose plays during
        Main and attacks during Battle. The first player skips its turn-one draw and
        cannot Battle that turn; skipping Battle also skips Main 2. You get one
        Normal Summon or Set.
      </p>
      <p>
        <strong>Monsters:</strong> Levels 1–4 need no Tribute, 5–6 need one and
        7–8 need two. Sets enter face-down Defense and may Flip Summon later.
        Attack uses ATK; Defense uses DEF; direct attacks require an empty field.
        Snares cannot destroy a Warded Monster or return it to the hand during
        the turn it is Summoned. A Call Jutsu brings out its one matching
        Level 8 Monster in place of your Normal Summon, and Shadow Doubles can
        pay a Tribute starting the turn after they appear. A Shadow Double never
        meets the element requirement of a Snare.
      </p>
      <p>
        <strong>Elements:</strong> Fire beats Wind, then Lightning, Earth, Water
        and Fire again. Advantage adds +200 to the used ATK or DEF. Neutral is
        the default table. Field Jutsu replaces that wheel with its printed
        +300/−200 modifier; replacing the Field card replaces the modifier, so
        field advantages never stack.
      </p>
      <p>
        <strong>Support:</strong> Set Snares wait one turn before answering a matching
        move. Guardian's Reversal can counter a Snare that targets one of your Monsters.
        Most cards allow three copies; printed LIMIT 1/2
        exceptions and the number of copies in your collection are enforced when you save and play. Lose
        at zero Health Points, on an empty Deck draw, or by forfeit.
      </p>
    </section>
  );
}
