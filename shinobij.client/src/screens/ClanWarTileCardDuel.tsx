import { sharedAvatarFor } from "../lib/shared-avatar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useClanWarBattleKey } from "../lib/use-clan-war-battle-key";
import type { Character } from "../types/character";
import type { Screen } from "../types/core";
import {clanWarReturnTarget,prepareClanWarReturn} from '../lib/clan-war-navigation';
import { getAllTileCards } from "../data/tile-cards";
import {
  buildChronicleDeck,
  displayCardsById,
  type ChronicleActionIntent,
  type ChronicleProjection,
} from "../lib/chronicle-duel";
import {
  acceptChronicleResponse,
  beginChronicleRequest,
  chronicleNextStateRefreshMs,
  createChronicleRequestOrder,
} from "../lib/chronicle-pvp-refresh";
import { chronicleDuelistAvatar } from "../lib/chronicle-duelist-art";
import {
  cardChroniclePointsLine,
  parseCardChroniclePoints,
  type CardChroniclePointsView,
} from "../lib/card-chronicle-points";
import { ChronicleDuelBoard } from "../components/ChronicleDuelBoard";
import { gameConfirm } from "../components/GameAlert";
import "../styles/chronicle-duel.css";

/** A finished duel re-polls this often, this many times, while its Chronicle Points are pending. */
const CHRONICLE_POINTS_RETRY_MS = 3_000;
const CHRONICLE_POINTS_RETRIES = 10;

/** A table answer that is not a match yet (no `p1`): which wait it is. */
export interface CardDuelWaiting {
  status?: string;
  viewerSide?: string | null;
  /** An open-world Sector War duel names the other duelist and who started it. */
  opponent?: string | null;
  initiator?: string;
  /** Free play: when the table stops waiting, and how it ended unstarted. */
  joinBy?: number;
  terminalReason?: string;
  winner?: string;
  viewerWon?: boolean;
}

/** What a finished duel did to a war, when the host reports it (Sector War). */
export interface CardDuelWarResult {
  scored: boolean;
  points?: number;
  reason?: string;
}

export interface CardClashDuelConfig {
  stashKey: string;
  endpoint: string;
  title: string;
  backScreen: Screen;
  backLabel: string;
  emptyTitle: string;
  emptyNote: string;
  emptyBackLabel: string;
  awaitingNote: string;
  /** Optional: the waiting copy for the wait the server reports. Absent → `awaitingNote`. */
  waitingNote?: (waiting: CardDuelWaiting) => string;
  /** Optional: a viewer with no seat joins the moment the server's `state`
   *  answer says a seat is open for them (`seatOpen`). Sector War only: its
   *  defender may open the table before any attacker has. */
  joinWhenSeatOpens?: boolean;
  /** Optional: a wait the server reports that will never become a match (an
   *  open-world duel that was called off). The screen stops polling it. */
  waitingEnded?: (waiting: CardDuelWaiting) => boolean;
  /** Optional: the heading over an ended wait. Absent → "Duel called off". */
  waitingEndedTitle?: (waiting: CardDuelWaiting) => string;
  /** Optional: leaving while the duel has not started calls it off, so the
   *  other duelist is never dealt a match nobody is at. Sector War open duels. */
  cancelOnLeave?: boolean;
  forfeitConfirm: string;
  doneNote: (won: boolean, draw: boolean, warResult?: CardDuelWarResult) => string;
  autoJoin?: boolean;
  eventLabel?: string;
}

const CLAN_WAR_DUEL_CONFIG: CardClashDuelConfig = {
  stashKey: "clanWarChallenge.v1",
  endpoint: "/api/clan/war/tilecards",
  title: "Clan War Chronicle Showdown",
  backScreen: "shinobiCouncil",
  backLabel: "Back to Council",
  emptyTitle: "No active clan-war showdown",
  emptyNote:
    "The duel context was lost. Return to the Shinobi Council Hall.",
  emptyBackLabel: "Back to Council Hall",
  awaitingNote: "Waiting for the opposing clan's challenger to join.",
  forfeitConfirm:
    "Forfeit the showdown? Your clan takes the loss.",
  doneNote: (_won, draw) =>
    draw
      ? "No war damage on a technical draw."
      : "Clan-war damage was applied once by the server.",
};

export function CardClashDuelScreen({
  character,
  setScreen,
  config,
  sharedImages = {},
  context,
  onVersionedCharacter,
}: {
  character: Character;
  setScreen: (screen: Screen) => void;
  config: CardClashDuelConfig;
  sharedImages?: Record<string, string>;
  context?: Record<string, string>;
  /** Adopts the save the server hands back once a duel's Chronicle Points commit. */
  onVersionedCharacter?: (character: Character, saveVersion: number) => boolean;
}) {
  const [view, setView] = useState<ChronicleProjection | null>(null);
  const [waiting, setWaiting] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // Bumped by every poll tick so the poll effect re-arms itself. Without it
  // the effect armed exactly ONE timer per dep change — and a "still
  // waiting for the opponent" response (or a failed poll) changes no dep,
  // so polling died after a single tick and the first-arriving player sat
  // on the waiting panel forever while their opponent had already joined.
  const [pollNonce, setPollNonce] = useState(0);
  const [pageVisible, setPageVisible] = useState(
    () =>
      typeof document === "undefined" ||
      document.visibilityState === "visible",
  );
  const [resolutionReady, setResolutionReady] = useState(false);
  // Config-gated (waitingNote / joinWhenSeatOpens / a host's warResult):
  // hosts that set none of them never see these change.
  const [waitingInfo, setWaitingInfo] = useState<CardDuelWaiting | null>(null);
  const [seatOpen, setSeatOpen] = useState(false);
  const [warResult, setWarResult] = useState<CardDuelWarResult | undefined>(undefined);
  const [chroniclePoints, setChroniclePoints] = useState<CardChroniclePointsView | null>(null);
  // App's commit is a fresh function each render. Held in a ref so it never
  // joins `post`'s deps: a per-render dep would re-arm the poll on every render.
  const versionedRef = useRef(onVersionedCharacter);
  useEffect(() => { versionedRef.current = onVersionedCharacter; }, [onVersionedCharacter]);
  const pointsRetries = useRef(0);
  const waitEnded = Boolean(!view && waitingInfo && config.waitingEnded?.(waitingInfo));
  const seatJoinInFlight = useRef(false);
  const joined = useRef(false);
  const [joinFailed, setJoinFailed] = useState(false);
  const actionInFlight = useRef(false);
  const requestOrder = useRef(createChronicleRequestOrder());
  const stateRequestController = useRef<AbortController | null>(null);
  const cardsById = useMemo(
    () => displayCardsById(getAllTileCards([])),
    [],
  );
  const deck = useMemo(
    () =>
      buildChronicleDeck(
        character.cardClashDeck ?? [],
        character.tileCards ?? [],
      ),
    [character.cardClashDeck, character.tileCards],
  );
  const stash = useMemo(() => {
    if (context) return context;
    try {
      const raw = sessionStorage.getItem(config.stashKey);
      return raw ? (JSON.parse(raw) as Record<string, string>) : null;
    } catch {
      return null;
    }
  }, [config.stashKey, context]);

  const post = useCallback(
    async (action: string, extra: Record<string, unknown> = {}) => {
      if (!stash) return null;
      if (action === "state" && actionInFlight.current) return null;
      const requestId = beginChronicleRequest(requestOrder.current);
      let stateController: AbortController | null = null;
      if (action === "state") {
        stateRequestController.current?.abort();
        stateController = new AbortController();
        stateRequestController.current = stateController;
      } else {
        stateRequestController.current?.abort();
        stateRequestController.current = null;
      }
      try {
        const response = await fetch(config.endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, ...stash, ...extra }),
          signal: stateController
            ? AbortSignal.any([stateController.signal, AbortSignal.timeout(12_000)])
            : AbortSignal.timeout(12_000),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok)
          throw new Error(
            body.error ?? `Showdown request failed (${response.status}).`,
          );
        if (!acceptChronicleResponse(requestOrder.current, requestId))
          return body;
        setError("");
        if (body.session?.rulesVersion && body.session?.p1) {
          setView(body.session as ChronicleProjection);
          setWaiting(false);
        } else {
          setWaiting(true);
          if (config.waitingNote) setWaitingInfo((body.session ?? null) as CardDuelWaiting | null);
        }
        if (config.joinWhenSeatOpens && action === "state") setSeatOpen(body.seatOpen === true);
        if (body.warResult) setWarResult(body.warResult as CardDuelWarResult);
        const points = parseCardChroniclePoints(body.chroniclePoints);
        if (points) setChroniclePoints(points);
        // A finished duel's reply carries the duelist's save once, after their
        // Chronicle Points commit, so the new balance shows everywhere.
        if (body.character && typeof body.character === "object" && Number.isSafeInteger(body._saveVersion))
          versionedRef.current?.(body.character as Character, Number(body._saveVersion));
        return body;
      } catch (reason) {
        if (stateController?.signal.aborted) return null;
        if (acceptChronicleResponse(requestOrder.current, requestId))
          setError(
            reason instanceof Error
              ? reason.message
              : "The showdown server could not be reached.",
          );
        throw reason;
      } finally {
        if (stateRequestController.current === stateController)
          stateRequestController.current = null;
      }
    },
    [config.endpoint, config.waitingNote, config.joinWhenSeatOpens, stash],
  );

  useEffect(
    () => () => {
      stateRequestController.current?.abort();
    },
    [],
  );

  useEffect(() => {
    if (!stash || joined.current) return;
    joined.current = true;
    void post("join", { deck }).catch(() => setJoinFailed(true));
  }, [deck, post, stash]);

  async function retryJoin() {
    if (actionInFlight.current) return;
    actionInFlight.current = true;
    setBusy(true);
    try {
      await post("join", { deck });
      setJoinFailed(false);
    } catch { /* Keep the retry available until admission succeeds. */ }
    finally { actionInFlight.current = false; setBusy(false); }
  }

  // A viewer who arrived before the other side (a Sector War defender who
  // opened the table before any attacker) is seated the moment the server says
  // the seat is open. Without this they joined once on mount, were told to
  // wait, and then polled a `state` that could never seat them.
  useEffect(() => {
    if (!config.joinWhenSeatOpens || !seatOpen || view || seatJoinInFlight.current) return;
    seatJoinInFlight.current = true;
    void post("join", { deck })
      // A refused join closes the flag, so the next poll that still reports
      // the seat open tries again rather than going quiet.
      .catch(() => setSeatOpen(false))
      .finally(() => { seatJoinInFlight.current = false; });
  }, [config.joinWhenSeatOpens, seatOpen, view, deck, post]);

  useEffect(() => {
    const syncVisibility = () => {
      const visible = document.visibilityState === "visible";
      setPageVisible(visible);
      if (visible && !actionInFlight.current)
        void post("state").catch(() => undefined);
    };
    document.addEventListener("visibilitychange", syncVisibility);
    return () =>
      document.removeEventListener("visibilitychange", syncVisibility);
  }, [post]);

  useEffect(() => {
    // A duel that was called off before it began has nothing left to wait for.
    if (!stash || !pageVisible || busy || waitEnded) return;
    // A finished duel whose Chronicle Points are still being recorded keeps a
    // slow, bounded poll: the server pays an owed share on the next request.
    const pointsPending = view?.status === "complete" && chroniclePoints?.status === "pending";
    const delay = pointsPending
      ? pointsRetries.current < CHRONICLE_POINTS_RETRIES ? CHRONICLE_POINTS_RETRY_MS : null
      : chronicleNextStateRefreshMs(view, waiting);
    if (delay === null) return;
    const timer = window.setTimeout(() => {
      if (pointsPending) pointsRetries.current += 1;
      // Re-arm AFTER the request settles, not before it starts. `finally` still
      // runs on a no-op "awaiting-p2" response or a transient failure, so the
      // chain survives exactly as it was meant to — but the next tick can no
      // longer be scheduled while this one is still in flight. That mattered:
      // chronicleNextStateRefreshMs floors at 100ms once a turn deadline has
      // passed, so a bump-first re-arm let requests stack up on every client
      // sitting on an un-advanced turn.
      void post("state")
        .catch(() => undefined)
        .finally(() => setPollNonce((nonce) => nonce + 1));
    }, delay);
    return () => window.clearTimeout(timer);
  }, [busy, pageVisible, pollNonce, post, stash, view, waiting, waitEnded, chroniclePoints]);

  useEffect(() => {
    if (view?.status !== "complete") return;
    try {
      sessionStorage.removeItem(config.stashKey);
    } catch {
      /* storage disabled */
    }
  }, [config.stashKey, view?.status]);

  async function action(intent: ChronicleActionIntent) {
    if (actionInFlight.current) return;
    if (
      intent.action === "forfeit" &&
      !(await gameConfirm(config.forfeitConfirm))
    )
      return;
    actionInFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await post(intent.action, intent as unknown as Record<string, unknown>);
    } catch {
      // post() surfaces only the newest request failure.
    } finally {
      actionInFlight.current = false;
      setBusy(false);
    }
  }

  // Leaving a LIVE match is a forfeit, as in every other mode. It used to walk
  // away and leave the match running: the opponent then had to sit through a
  // 60-second turn clock for every absent turn to finish it, and if they left
  // too, the match expired two hours later with no result for either side —
  // a loss the leaver never took and a win the stayer never got.
  async function leaveTable() {
    if (view?.status === "active") {
      const consequence = config.forfeitConfirm.split("? ").slice(1).join("? ");
      if (!(await gameConfirm(`Leave the table? Leaving a live match forfeits it. ${consequence}`.trim())))
        return;
      actionInFlight.current = true;
      setBusy(true);
      try {
        await post("forfeit");
      } catch {
        // The turn clock still finishes a match whose forfeit did not land.
      } finally {
        actionInFlight.current = false;
        setBusy(false);
      }
    } else if (config.cancelOnLeave && !view && !waitEnded) {
      // Best-effort: an unanswered open duel goes void on its own clock, so
      // Back never waits on a slow server for it.
      void post("cancel").catch(() => undefined);
    }
    setScreen(config.backScreen);
  }

  if (!stash)
    return (
      <section className="chronicle-shell chronicle-table-closed">
        <section className="chronicle-panel chronicle-table-briefing">
          <span className="chronicle-briefing-title">{config.title}</span>
          <h2>{config.emptyTitle}</h2>
          <p>{config.emptyNote}</p>
          <button onClick={() => setScreen(config.backScreen)}>
            {config.emptyBackLabel}
          </button>
        </section>
      </section>
    );

  const mySide = view?.viewerSide;
  const won = Boolean(view && mySide && view.winner === mySide);
  const draw = view?.winner === "draw";
  const pointsLine = draw ? null : cardChroniclePointsLine(chroniclePoints);
  const opponentSide = view
    ? view.viewerSide === "p1"
      ? "p2"
      : "p1"
    : null;
  const opponentName = view && opponentSide ? view[opponentSide].name : "";
  const playerAvatar =
    character.avatarImage ||
    sharedAvatarFor(sharedImages, character.name);
  const opponentAvatar = chronicleDuelistAvatar(
    opponentName,
    sharedImages,
  );

  return (
    <section
      className={`chronicle-shell ${view && !resolutionReady ? "chronicle-shell--duel-active" : ""}`}
    >
      <header className="chronicle-header">
        <button onClick={() => void leaveTable()}>{config.backLabel}</button>
        <h1>
          Shinobi Chronicle Showdown
          <small>{config.title}</small>
        </h1>
      </header>
      {error && (!view || waiting) ? (
        <div className="chronicle-error" role="alert">
          {error}
        </div>
      ) : null}
      {waiting || !view ? (
        <section className="chronicle-panel chronicle-table-briefing" aria-live="polite">
          <h2>{waitEnded ? (waitingInfo && config.waitingEndedTitle?.(waitingInfo)) || "Duel called off" : "Preparing the table"}</h2>
          <p>{config.waitingNote && waitingInfo ? config.waitingNote(waitingInfo) : config.awaitingNote}</p>
          {joinFailed && !waitEnded ? <button disabled={busy} onClick={() => void retryJoin()}>Retry joining battle</button> : null}
          {waitEnded ? null : (
            <p>
              The server is validating both 40-card decks and will choose the
              first player.
            </p>
          )}
        </section>
      ) : (
        <>
          {view.status === "complete" && resolutionReady ? (
            <section
              className="chronicle-panel"
              style={{ marginBottom: 12, textAlign: "center" }}
            >
              <h2>
                {draw ? "Technical Draw" : won ? "Victory" : "Defeat"}
              </h2>
              <p>{config.doneNote(won, draw, warResult)}</p>
              {pointsLine ? <p className="chronicle-points-line">{pointsLine}</p> : null}
            </section>
          ) : null}
          <ChronicleDuelBoard
            state={view}
            onResolutionReadyChange={setResolutionReady}
            cardsById={cardsById}
            playerAvatar={playerAvatar}
            opponentAvatar={opponentAvatar}
            busy={busy}
            timedTurns
            error={error}
            onExit={() => void leaveTable()}
            exitLabel={config.backLabel}
            eventLabel={config.eventLabel}
            onAction={(intent) => void action(intent)}
          />
        </>
      )}
    </section>
  );
}

export function ClanWarTileCardDuel({
  character,
  setScreen,
  sharedImages = {},
  onVersionedCharacter,
}: {
  character: Character;
  setScreen: (screen: Screen) => void;
  sharedImages?: Record<string, string>;
  onVersionedCharacter?: (character: Character, saveVersion: number) => boolean;
}) {
  const battleKey = useClanWarBattleKey();
  return (
    <CardClashDuelScreen
      key={battleKey}
      character={character}
      setScreen={screen=>setScreen(screen===clanWarReturnTarget()?prepareClanWarReturn():screen)}
      config={{...CLAN_WAR_DUEL_CONFIG,backScreen:clanWarReturnTarget(),backLabel:'Return to Clan War',
          doneNote:(_won,draw)=>draw?'The server recorded a draw.':'The server recorded this clan-war result.'}}
      sharedImages={sharedImages}
      onVersionedCharacter={onVersionedCharacter}
    />
  );
}
