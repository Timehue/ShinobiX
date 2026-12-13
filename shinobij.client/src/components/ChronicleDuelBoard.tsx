import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type SyntheticEvent } from "react";
import { getSharedNow, subscribeSharedNow } from "../lib/shared-now-store";
import { useFullScaleViewport } from "../lib/mobile-ui-scale";
import {
  CHRONICLE_FOUNDING_FORMAT,
  CHRONICLE_ROOM_TITLE,
  callOnlySummonBlocker,
  getChronicleCard,
  STARTING_LIFE_POINTS,
  TURN_TIMEOUT_MS,
  previewChronicleBattle,
  summoningJutsuBlocker,
  tributeCountForLevel,
  type ChronicleActionIntent,
  type ChronicleDisplayCard,
  type ChroniclePresentationEvent,
  type ChronicleProjection,
} from "../lib/chronicle-duel";
import {
  classifyChronicleLogLine,
  playChronicleSfx,
  primeChronicleSfx,
  type ChronicleSfx,
} from "../lib/chronicle-sfx";
import { chronicleAutoTributes, chronicleLegalPlacements, chronicleSummonZone } from "../lib/chronicle-placements";
import { playChronicleDirectStrike, primeChronicleDirectStrike } from "../lib/chronicle-direct-strike";
import { chronicleMonsterClash, chronicleMotionTier, landChronicleClashResult, playChronicleMonsterClash, playChronicleSummonCutIn, primeChronicleClash } from "../lib/chronicle-clash";
import { chronicleArtFocus, chronicleMotionRigged, playChronicleMotionAttack, playChronicleMotionDeath, primeChronicleMotion, syncChronicleIdle, warmChronicleMotion, type ChronicleMotionFigure } from "../lib/chronicle-motion";
import { isImageAvatar } from "../lib/avatar";
import { ChronicleCardView } from "./ChronicleCardView";
import { ELEMENT } from "../lib/chronicle-card-art";
import { figureFlip } from "../lib/chronicle-figure-facing";
import { chronicleFigureSources } from "../lib/chronicle-figure-art";
import { prefersLiteCombatFx } from "../lib/device-tier";
import { ChronicleCardInspector } from "./ChronicleCardInspector";
import { Modal } from "./ui/Modal";
import { chronicleBeats, chronicleDirectStrike, chronicleEventCopy } from "../lib/chronicle-presentation";
import { ChronicleResolutionDirector } from "./ChronicleResolutionDirector";
import { displayPlayerName } from "../../../shared/player-name";

type SideKey = "p1" | "p2";
type DuelReaction = {
  side: "me" | "foe";
  kind: "damage" | "heal";
  name: string;
  amount: number;
};
type ResolutionFx = {
  kind: "summon" | "set" | "activate" | "attack" | "destroy";
  label: string;
};

/** A response window reaches the client in the same update as the action that
 *  opened it, so the Summon lands on the board and the "answer this?" prompt
 *  would otherwise appear in the very same frame. One short beat lets the board
 *  and the log read first. Small next to RESPONSE_TIMEOUT_MS (15s), so it never
 *  meaningfully eats the responder's clock. */
const RESPONSE_PROMPT_BEAT_MS = 700;
const SMART_ASSIST_KEY = "chronicleSmartAssist.v1";
const EMPTY_PRESENTATION_EVENTS: ChroniclePresentationEvent[] = [];

/** The turn countdown's text. It subscribes to the shared 1s display clock on
 *  its own, so only this text re-renders each second instead of the whole duel
 *  board. Display only: the server expires turns (advanceExpiredChronicleTurn).
 *  The store snapshot doubles as the server snapshot for static rendering. */
function DuelSecondsLeft({ deadline, format }: { deadline: number; format: (seconds: number) => string }) {
  const now = useSyncExternalStore(subscribeSharedNow, getSharedNow, getSharedNow);
  return <>{format(Math.max(0, Math.ceil((deadline - now) / 1_000)))}</>;
}

function readSmartAssist(): boolean {
  try {
    return window.localStorage.getItem(SMART_ASSIST_KEY) === "on";
  } catch {
    return false;
  }
}

function writeSmartAssist(enabled: boolean): void {
  try {
    window.localStorage.setItem(SMART_ASSIST_KEY, enabled ? "on" : "off");
  } catch {
    /* Private browsing keeps the preference session-local. */
  }
}

/** Restartable one-shot animation class on a live DOM node. Imperative on
 *  purpose: motion is presentation-only and must never re-enter React state
 *  (the compiler lint forbids setState inside effect bodies). */
function pulseFx(
  el: Element | null | undefined,
  cls: string,
  durationMs: number,
): void {
  if (!el) return;
  el.classList.remove(cls);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(cls);
  window.setTimeout(() => el.classList.remove(cls), durationMs);
}

/** Floating "−N"/"+N" popup anchored at a duelist's health readout. */
function spawnLifeFloat(anchor: HTMLElement | null, delta: number): void {
  if (!anchor || delta === 0) return;
  const float = document.createElement("span");
  float.className = `chronicle-float ${delta < 0 ? "damage" : "heal"}`;
  float.textContent = `${delta < 0 ? "−" : "+"}${Math.abs(delta).toLocaleString()}`;
  anchor.appendChild(float);
  window.setTimeout(() => float.remove(), 1_400);
}

/** A destroyed card leaves a readable visual trail toward its owner's
 * Graveyard instead of disappearing between server projections. */
/* Stage gate for the cut-out creature figures. This was a `min-width: 1024px`
   check because the layer looked expensive; measuring it on 2026-09-07 showed
   the cost was one keyframe animating `filter` (fixed in chronicle-duel.css),
   not the sprites — with that gone a full board holds 60fps on a 6x-throttled
   phone CPU. So phones get the figures too, and the only stand-down left is
   the hardware one the rest of the heavy combat VFX already share, which also
   keeps the ~90KB-per-creature assets from being fetched at all there. */
function useStageFigures(): boolean {
  // matchMedia is feature-checked, not just window: node test shims provide a
  // window without it, and the figure layer must simply stay off anywhere the
  // device tier cannot be asked. The tier itself is cached for the session, so
  // this needs no subscription.
  const [enabled] = useState(
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      !prefersLiteCombatFx(),
  );
  return enabled;
}

/* Keep the framed card visible until its matching battlefield figure loads. */
function ChronicleFigure({ cardId, elementColor, flip, back, onDisplay }: {
  cardId: string; elementColor?: string; flip?: boolean; back?: boolean;
  onDisplay: (src: string) => void;
}) {
  // The player's own summons prefer the back-view render (they face
  // up-field at the enemy, the stage convention); the front cut-out is
  // the fallback, and a missing figure falls through to the card standee.
  const sources = chronicleFigureSources(cardId, back);
  const [sourceIndex, setSourceIndex] = useState(0);
  const [loaded, setLoaded] = useState(false);
  if (sourceIndex >= sources.length) return null;
  const src = sources[sourceIndex];
  // The facing mirror is recorded for the FRONT art only; back views
  // already face away and are never mirrored.
  const mirrored = Boolean(flip) && !src.endsWith("-back.webp");
  return (
    <span
      className={`chronicle-figure-wrap${loaded ? " loaded" : ""}`}
      style={elementColor ? ({ "--chronicle-element": elementColor } as CSSProperties) : undefined}
      aria-hidden="true"
    >
      <img
        className={`chronicle-figure${mirrored ? " chronicle-figure--flip" : ""}`}
        src={src}
        alt=""
        draggable={false}
        loading="lazy"
        onLoad={() => {
          setLoaded(true);
          onDisplay(src);
        }}
        onError={() => {
          setLoaded(false);
          setSourceIndex((index) => index + 1);
        }}
      />
    </span>
  );
}

function figureElementColor(card: ChronicleDisplayCard | undefined): string | undefined {
  if (!card || card.cardClass !== "monster") return undefined;
  return ELEMENT[(card as { element?: string }).element ?? ""]?.color;
}

function spawnCardGhost(
  zone: HTMLElement | null | undefined,
  image: string | undefined,
  side: "me" | "foe",
  figure = false,
  departure: "destroyed" | "returned" | "resolved" = "destroyed",
  holdMs = 0,
): void {
  if (!zone || !image) return;
  const ghost = document.createElement("span");
  ghost.className = `chronicle-card-ghost ${side}${figure ? " figure" : ""} ${departure}`;
  ghost.style.backgroundImage = `url(${JSON.stringify(image)})`;  // A card lost in battle stays standing until the blow lands on it.
  if (holdMs) ghost.style.animationDelay = `${holdMs}ms`;
  ghost.setAttribute("aria-hidden", "true");
  zone.appendChild(ghost);
  window.setTimeout(() => ghost.remove(), 820 + holdMs);
}

/** Where each face-up figure stands right now, by instance, so a Monster that
 *  leaves the field this render can still cast or die where it stood. */
function snapFigures(
  state: ChronicleProjection,
  zones: Map<string, HTMLElement>,
  sides: ReadonlyArray<readonly [SideKey, "me" | "foe"]>,
  cards: Record<string, ChronicleDisplayCard>,
  out: Map<string, ChronicleMotionFigure>,
): void {
  for (const [sideKey, prefix] of sides) {
    state[sideKey].monsterZones.forEach((monster, index) => {
      if (!monster?.faceUp || !monster.cardId) return;
      const img = zones.get(`${prefix}-monster-${index}`)?.querySelector<HTMLImageElement>("img.chronicle-figure");
      const rect = img?.complete && img.naturalWidth ? img.getBoundingClientRect() : null;
      if (!img || !rect?.width) return;
      const card = (cards[monster.cardId] ?? getChronicleCard(monster.cardId)) as { attack?: number; element?: string } | undefined;
      warmChronicleMotion(monster.cardId, img.src);
      out.set(monster.instanceId, {
        key: monster.instanceId, cardId: monster.cardId, src: img.src, img,
        rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
        mirrored: img.classList.contains("chronicle-figure--flip"),
        attack: card?.attack, element: card?.element,
      });
    });
  }
}

function resolutionCopy(
  cue: ChronicleSfx,
  line: string,
): ResolutionFx | null {
  if (cue === "summon")
    return {
      kind: "summon",
      label: /sets a monster/i.test(line) ? "SHADOW SET" : "SHINOBI SUMMON",
    };
  if (cue === "set") return { kind: "set", label: "SNARE PREPARED" };
  if (cue === "activate")
    return { kind: "activate", label: "JUTSU RELEASE" };
  if (cue === "attack") return { kind: "attack", label: "STRIKE" };
  if (cue === "destroy") return { kind: "destroy", label: "BREAK" };
  return null;
}

/** Health Points readout that ticks toward its target instead of jumping.
 *  Interval-driven rather than rAF so it still advances when the tab is not
 *  compositing frames (backgrounded tab, embedded pane). */
function AnimatedNumber({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  const shownRef = useRef(value);
  useEffect(() => {
    const from = shownRef.current;
    if (from === value) return;
    const startedAt = performance.now();
    const duration = 600;
    const interval = window.setInterval(() => {
      const t = Math.min(1, (performance.now() - startedAt) / duration);
      const eased = 1 - (1 - t) ** 3;
      const next = Math.round(from + (value - from) * eased);
      shownRef.current = next;
      setShown(next);
      if (t >= 1) window.clearInterval(interval);
    }, 40);
    return () => window.clearInterval(interval);
  }, [value]);
  return <>{shown.toLocaleString()}</>;
}

function avatarInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length > 1)
    return `${parts[0][0] ?? ""}${parts.at(-1)?.[0] ?? ""}`.toUpperCase();
  return (parts[0]?.slice(0, 2) || "SJ").toUpperCase();
}

function ChronicleDuelistAvatar({
  name,
  avatar,
  opponent = false,
}: {
  name: string;
  avatar?: string;
  opponent?: boolean;
}) {
  return (
    <div
      className={`chronicle-duelist-avatar ${opponent ? "opponent" : "player"}`}
      aria-label={`${name} avatar`}
    >
      <span aria-hidden="true">{avatarInitials(name)}</span>
      {isImageAvatar(avatar) ? (
        <img
          src={avatar}
          alt={`${name} portrait`}
          onError={(event) => event.currentTarget.remove()}
        />
      ) : null}
    </div>
  );
}

export function ChronicleDuelBoard({
  state,
  cardsById,
  playerAvatar,
  opponentAvatar,
  busy,
  aiActing,
  timedTurns,
  error,
  onExit,
  exitLabel = "Leave table",
  eventLabel,
  onAction,
  onResolutionReadyChange,
}: {
  state: ChronicleProjection;
  cardsById: Record<string, ChronicleDisplayCard>;
  playerAvatar?: string;
  opponentAvatar?: string;
  busy?: boolean;
  aiActing?: boolean;
  /** Show the turn countdown only where the server actually enforces it
   *  (live PvP). AI duels have no deadline, so no fake pressure clock. */
  timedTurns?: boolean;
  error?: string;
  onExit?: () => void;
  exitLabel?: string;
  eventLabel?: string;
  onAction: (intent: ChronicleActionIntent) => void;
  /** Hosts show result panels only once the final board resolution finishes. */
  onResolutionReadyChange?: (ready: boolean) => void;
}) {
  const stageFigures = useStageFigures();
  // Every card duel renders this board; it keeps its full-size layout on phones.
  useFullScaleViewport();
  useEffect(() => {
    primeChronicleSfx();
    primeChronicleDirectStrike();
    primeChronicleClash();
    void primeChronicleMotion(playmatRef.current?.closest<HTMLElement>(".chronicle-table"));
    return () => syncChronicleIdle([]);
  }, []);
  const meKey = state.viewerSide;
  const foeKey: SideKey = meKey === "p1" ? "p2" : "p1";
  const me = state[meKey];
  const foe = state[foeKey];
  // Duelists may arrive as lowercase slugs from the match server.
  const meName = displayPlayerName(me.name);
  const foeName = displayPlayerName(foe.name);
  const [handIndex, setHandIndex] = useState<number | null>(null);
  const handRailRef = useRef<HTMLDivElement>(null);
  const commandDockRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (handIndex === null) return;
    handRailRef.current?.querySelector<HTMLElement>(".selected")?.scrollIntoView({ block: "nearest", inline: "center", behavior: "instant" });
  }, [handIndex]);
  const [destination, setDestination] = useState<number | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  const [tributes, setTributes] = useState<number[]>([]);
  const [attacker, setAttacker] = useState<number | null>(null);
  const [fieldMonster, setFieldMonster] = useState<number | null>(null);
  const [graveyardIndex, setGraveyardIndex] = useState<number | null>(null);
  // A card the duelist is reading (any face-up card on the table, either
  // side, any phase) — feeds the CARD DETAILS panel without touching the
  // targeting/selection state machine.
  const [inspect, setInspect] = useState<{
    cardId: string;
    zoneKey: string;
  } | null>(null);
  const [zoomedCardId, setZoomedCardId] = useState<string | null>(null);
  // Which graveyard pile is open for browsing. Piles are face-up public
  // information in this format, so either side's is readable at any time.
  const [graveyardView, setGraveyardView] = useState<"me" | "foe" | null>(null);
  // The graveyard drawer shows while either pile's <details> is open. A class,
  // not `:has(details[open])`: that rule made Chrome re-check every page-level
  // `:has()` on each DOM change anywhere, even in Hollow Gate.
  const [graveyardsOpen, setGraveyardsOpen] = useState(false);
  const syncGraveyards = (event: SyntheticEvent<HTMLDetailsElement>) =>
    setGraveyardsOpen(Boolean(event.currentTarget.parentElement?.querySelector("details[open]")));
  const [forfeitArmed, setForfeitArmed] = useState(false);
  const [duelMenuOpen, setDuelMenuOpen] = useState(false);
  const [recapOpen, setRecapOpen] = useState(false);
  const [smartAssist, setSmartAssist] = useState(readSmartAssist);
  const [readyResponseId, setReadyResponseId] = useState<string | null>(null);
  const [resolutionFx, setResolutionFx] = useState<ResolutionFx | null>(null);
  const [reaction, setReaction] = useState<DuelReaction | null>(null);
  // Opening splash: only a genuinely fresh duel (turn 1) gets the banner —
  // a resumed mid-duel board must not replay it.
  const [showIntro, setShowIntro] = useState(
    () => state.turnNumber === 1 && state.status === "active",
  );
  const [outcome, setOutcome] = useState<
    "victory" | "defeat" | "draw" | null
  >(null);
  const announceOutcome = useCallback((winner: SideKey | "draw") => {
    if (!document.hidden) {
      if (winner !== "draw") playChronicleSfx(winner === meKey ? "victory" : "defeat");
      setOutcome(winner === "draw" ? "draw" : winner === meKey ? "victory" : "defeat");
    }
    onResolutionReadyChange?.(true);
  }, [meKey, onResolutionReadyChange]);
  const initiallyComplete = useRef(state.status === "complete");
  useEffect(() => {
    // Resuming a finished duel or receiving its result in a background tab
    // must reveal the result without replaying a stale victory ceremony.
    if (state.status === "active") onResolutionReadyChange?.(false);
    else if (initiallyComplete.current || document.hidden) onResolutionReadyChange?.(true);
  }, [state.status, onResolutionReadyChange]);
  useEffect(() => {
    if (!outcome) return;
    const timer = window.setTimeout(() => setOutcome(null), 2_650);
    return () => window.clearTimeout(timer);
  }, [outcome]);
  const playmatRef = useRef<HTMLDivElement | null>(null);
  const duelMenuRef = useRef<HTMLDivElement | null>(null);
  const duelMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const foeMonsterRowRef = useRef<HTMLDivElement | null>(null);
  const meFloatRef = useRef<HTMLSpanElement | null>(null);
  const foeFloatRef = useRef<HTMLSpanElement | null>(null);
  const zoneEls = useRef(new Map<string, HTMLButtonElement>());
  const displayedFigures = useRef(new Map<string, string>());
  const figureSnaps = useRef(new Map<string, ChronicleMotionFigure>());
  const prevStateRef = useRef<ChronicleProjection | null>(null);
  const reactionStateRef = useRef<ChronicleProjection | null>(null);
  const seenLogTail = useRef<string | undefined>(undefined);
  const seenStatus = useRef<string | undefined>(undefined);
  const smartAdvanceKey = useRef<string | null>(null);
  const zoneRef = (zoneKey: string) => (el: HTMLButtonElement | null) => {
    if (el) zoneEls.current.set(zoneKey, el);
    else zoneEls.current.delete(zoneKey);
  };
  const selectedId = handIndex === null ? undefined : me.hand?.[handIndex];
  const selected = selectedId
    ? (cardsById[selectedId] ?? getChronicleCard(selectedId))
    : undefined;
  const inspectedId = inspect?.cardId ?? selectedId;
  const inspected = inspectedId
    ? (cardsById[inspectedId] ?? getChronicleCard(inspectedId))
    : undefined;
  const zoomedCard = zoomedCardId
    ? (cardsById[zoomedCardId] ?? getChronicleCard(zoomedCardId))
    : undefined;
  const selectedIsFieldCard =
    selected?.cardClass === "magic" && selected.magicType === "field";
  const opponentHandBacks = Array.from({
    length: Math.min(foe.handCount, 8),
  });
  const myTurn =
    state.activePlayer === meKey &&
    !state.responseWindow &&
    state.status === "active";
  const main = state.phase === "main1" || state.phase === "main2";
  const phaseIndex = CHRONICLE_FOUNDING_FORMAT.phases.findIndex(
    (phase) => phase.id === state.phase,
  );
  const phaseMeta = CHRONICLE_FOUNDING_FORMAT.phases[phaseIndex];

  const requiredTributes =
    selected?.cardClass === "monster"
      ? tributeCountForLevel(selected.level)
      : 0;
  // Card-first placement: lifting a card out of hand lights up every zone it
  // could legally enter, so the board answers "where does this go?" before a
  // slot is committed.
  const placements = chronicleLegalPlacements(state, selected);
  // Where the picked Monster lands. A finished Tribute hands over its own zone,
  // so a Tribute Summon needs no placement step unless the player wants one.
  const summonZone = chronicleSummonZone(placements, tributes, requiredTributes, destination);
  // The server's own summon rules, read here so the dock explains a refusal
  // before the player commits rather than after the server turns it away.
  const callOnlyBlock = selected ? callOnlySummonBlocker(selected) : null;
  const summoningBlock =
    selected && me.hand
      ? summoningJutsuBlocker(selected, {
          normalSummonUsed: state.normalSummonUsed,
          hand: me.hand,
          monsterZones: me.monsterZones,
          lifePoints: me.lifePoints,
        })
      : null;
  const freshDoublesWaiting = me.monsterZones.some(
    (monster) => monster?.canTribute === false,
  );
  const placingMonster = placements.mode === "monster";
  const placingTrap = placements.mode === "trap";
  const magicTargetScope =
    selected?.cardClass === "magic" ? selected.effect.targetScope : "none";
  const targetsOwnedMonster = magicTargetScope === "ownedFaceUpMonster";
  const targetsOpponentMonster =
    magicTargetScope === "opponentMonster" ||
    magicTargetScope === "opponentLevel4OrLowerMonster" ||
    magicTargetScope === "anyFaceUpMonster";
  const targetsOpponentBackrow = magicTargetScope === "opponentMagicTrap";
  const targetsGraveyard =
    magicTargetScope === "ownGraveyardMonster" ||
    magicTargetScope === "ownGraveyardLevel4OrLowerMonster" ||
    magicTargetScope === "ownGraveyardMagic" ||
    magicTargetScope === "ownGraveyardFieldMagic";
  const legalOpponentMagicTarget = (
    monster: (typeof foe.monsterZones)[number],
  ) => {
    if (!monster || selected?.cardClass !== "magic") return false;
    if (
      magicTargetScope === "anyFaceUpMonster" ||
      selected.effect.kind === "changeOneMonsterPosition"
    )
      return monster.faceUp;
    if (magicTargetScope === "opponentLevel4OrLowerMonster")
      return (
        monster.faceUp &&
        typeof monster.level === "number" &&
        monster.level <= 4
      );
    if (selected.effect.kind === "destroyLowDefenseMonster")
      return (
        monster.faceUp &&
        typeof monster.defense === "number" &&
        monster.defense <= (selected.effect.cap ?? 1_000)
      );
    return magicTargetScope === "opponentMonster";
  };
  const legalOwnedMagicTarget = (
    monster: (typeof me.monsterZones)[number],
  ) =>
    Boolean(
      monster?.faceUp &&
        selected?.cardClass === "magic" &&
        magicTargetScope === "ownedFaceUpMonster" &&
        (selected.magicType !== "equip" || !monster.attachedEquipId),
    );
  const legalGraveyardTarget = (id: string) => {
    if (selected?.cardClass !== "magic") return false;
    const candidate = cardsById[id] ?? getChronicleCard(id);
    if (magicTargetScope === "ownGraveyardMagic")
      return candidate?.cardClass === "magic";
    if (magicTargetScope === "ownGraveyardFieldMagic")
      return candidate?.cardClass === "magic" && candidate.magicType === "field";
    if (magicTargetScope === "ownGraveyardMonster")
      return candidate?.cardClass === "monster" && !candidate.token && !callOnlySummonBlocker(candidate);
    if (magicTargetScope === "ownGraveyardLevel4OrLowerMonster")
      return (
        candidate?.cardClass === "monster" &&
        candidate.level <= 4 &&
        (selected.effect.kind !== "reviveLevel4OrLowerNormalMonster" ||
          candidate.monsterType === "normal")
      );
    return false;
  };
  const selectedMagicNeedsOpenMonsterZone =
    selected?.cardClass === "magic" &&
    (selected.effect.kind === "reviveOneMonster" || selected.effect.kind === "reviveLevel4OrLowerMonster" ||
      selected.effect.kind === "reviveLevel4OrLowerNormalMonster");
  const selectedMagicTargetReady =
    selected?.cardClass === "magic" &&
    (magicTargetScope === "none" ||
      (targetsOwnedMonster &&
        target !== null &&
        legalOwnedMagicTarget(me.monsterZones[target])) ||
      (targetsOpponentMonster &&
        target !== null &&
        legalOpponentMagicTarget(foe.monsterZones[target])) ||
      (targetsOpponentBackrow &&
        target !== null &&
        Boolean(foe.magicTrapZones[target])) ||
      (targetsGraveyard &&
        graveyardIndex !== null &&
        Boolean(me.graveyard[graveyardIndex]) &&
        legalGraveyardTarget(me.graveyard[graveyardIndex])));
  const deadline =
    state.responseWindow?.expiresAt ?? state.turnStartedAt + TURN_TIMEOUT_MS;
  // Two turns in a row left to run out forfeit a PvP duel (shared/chronicle-duel.ts
  // advanceExpiredChronicleTurn). Say so while one strike is on record.
  const missedTurnNotice =
    timedTurns && state.status === "active" && !state.responseWindow
      ? state.activePlayer === meKey && (state.missedTurns?.[meKey] ?? 0) > 0
        ? "You missed your last turn. Miss this one too and you forfeit."
        : state.activePlayer === foeKey && (state.missedTurns?.[foeKey] ?? 0) > 0
          ? `${foeName} missed their last turn. If they miss this one too, you win.`
          : null
      : null;
  const fieldStyle = state.activeField
    ? ({
        "--chronicle-field-art": `url("${state.activeField.image}")`,
      } as CSSProperties)
    : undefined;
  const healthStyle = (points: number) =>
    ({
      "--chronicle-health": `${Math.max(0, Math.min(100, (points / STARTING_LIFE_POINTS) * 100))}%`,
    }) as CSSProperties;
  const arenaStyle = { ...fieldStyle } as CSSProperties;
  const attackingMonster =
    attacker === null ? null : me.monsterZones[attacker];
  const directAttackPower =
    attackingMonster?.faceUp && attackingMonster.attack !== undefined
      ? attackingMonster.attack
      : null;
  const availableAttackers = me.monsterZones.filter(
    (monster) => monster?.canAttack,
  ).length;
  const smartAssistPending =
    smartAssist &&
    myTurn &&
    !busy &&
    state.phase === "battle" &&
    availableAttackers === 0;
  const presentationEvents = state.events ?? EMPTY_PRESENTATION_EVENTS;
  const duelistNames = useMemo(() => ({
    [meKey]: meName,
    [foeKey]: foeName,
  }) as Record<SideKey, string>, [meKey, foeKey, meName, foeName]);
  const recentBeats = useMemo(() => chronicleBeats(presentationEvents, cardsById, duelistNames), [presentationEvents, cardsById, duelistNames]);
  const lastEffect = recentBeats.at(-1);
  const pendingTrigger = state.responseWindow ? presentationEvents.findLast(event =>
    state.responseWindow?.trigger === "onTrapActivated"
      ? event.kind === "trap-activated"
      : ["monster-summoned", "monster-flipped", "attack-declared", "magic-activated"].includes(event.kind),
  ) : undefined;
  const responseHint = state.responseWindow?.trigger === "onMonsterSummoned"
    ? "The summon has landed. Activate a Snare now, or pass to leave the Monster in play."
    : state.responseWindow?.trigger === "onAttackDeclared"
      ? "The attack is paused before damage. Activate a Snare, or pass to let the attack continue."
      : state.responseWindow?.trigger === "onTrapActivated"
        ? "A Snare targets your Monster. Activate Guardian's Reversal, or pass to let the Snare resolve."
      : "The Jutsu is waiting to resolve. Activate a Snare, or pass to let its effect continue.";

  useEffect(() => {
    if (!forfeitArmed) return;
    const timer = window.setTimeout(() => setForfeitArmed(false), 4_000);
    return () => window.clearTimeout(timer);
  }, [forfeitArmed]);

  useEffect(() => {
    if (!duelMenuOpen) return;
    const focusTimer = window.setTimeout(
      () => duelMenuRef.current?.querySelector<HTMLButtonElement>("button")?.focus(),
      0,
    );
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setDuelMenuOpen(false);
      duelMenuTriggerRef.current?.focus();
    };
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const targetNode = event.target as Node | null;
      if (
        targetNode &&
        !duelMenuRef.current?.contains(targetNode) &&
        !duelMenuTriggerRef.current?.contains(targetNode)
      )
        setDuelMenuOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    window.addEventListener("pointerdown", closeOnOutsidePointer);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("pointerdown", closeOnOutsidePointer);
    };
  }, [duelMenuOpen]);

  // Arms the response prompt one beat after its window opens. The id is only
  // written from the timer callback — never in the effect body — and a closed
  // window stops matching on its own, so no reset write is needed.
  const responseWindowId = state.responseWindow?.id;
  useEffect(() => {
    if (!responseWindowId) return;
    const timer = window.setTimeout(
      () => setReadyResponseId(responseWindowId),
      RESPONSE_PROMPT_BEAT_MS,
    );
    return () => window.clearTimeout(timer);
  }, [responseWindowId]);

  const logTail = state.log.at(-1);
  const logBeforeTail = state.log.at(-2);
  useEffect(() => {
    // Persisted pre-event sessions retain the log classifier as a fallback.
    // New matches use the typed event stream above.
    if (state.events !== undefined) {
      seenLogTail.current = logTail;
      return;
    }
    // First render of a board (or a resumed duel) just adopts the current
    // tail — cues only fire for lines that appear while the player watches.
    const primedTail = seenLogTail.current;
    seenLogTail.current = logTail;
    if (primedTail === undefined || logTail === undefined) return;
    if (logTail === primedTail) return;
    // A response prompt always lands directly behind the Summon or attack that
    // opened its window, so cue on that event instead: the prompt is an
    // invitation, not a beat, and it must not mute what it is asking about.
    const resolvedLine = /may respond/i.test(logTail)
      ? (logBeforeTail ?? logTail)
      : logTail;
    const cue = classifyChronicleLogLine(resolvedLine);
    if (cue) playChronicleSfx(cue);
    const cinematic = cue ? resolutionCopy(cue, resolvedLine) : null;
    const showCinematic = cinematic
      ? window.setTimeout(() => setResolutionFx(cinematic), 0)
      : undefined;
    const hideCinematic = cinematic
      ? window.setTimeout(
          () => setResolutionFx(null),
          cinematic.kind === "attack" || cinematic.kind === "destroy"
            ? 920
            : 760,
        )
      : undefined;
    let impactTimer: number | undefined;
    if (cue === "destroy") {
      // Imperative class toggle (not state): restarts the CSS animation
      // cleanly on back-to-back destructions.
      const mat = playmatRef.current;
      if (mat) {
        mat.classList.remove("impact");
        void mat.offsetWidth;
        mat.classList.add("impact");
        impactTimer = window.setTimeout(() => mat.classList.remove("impact"), 450);
      }
    }
    return () => {
      if (showCinematic !== undefined) window.clearTimeout(showCinematic);
      if (hideCinematic !== undefined) window.clearTimeout(hideCinematic);
      if (impactTimer !== undefined) window.clearTimeout(impactTimer);
    };
  }, [state.events, logTail, logBeforeTail]);

  useEffect(() => {
    const previous = seenStatus.current;
    seenStatus.current = state.status;
    if (previous !== "active" || state.status !== "complete") return;
    // Typed replays announce victory only after the finishing effect lands.
    if (state.events !== undefined) return;
    const show = window.setTimeout(() => announceOutcome(state.winner ?? "draw"), 30);
    return () => window.clearTimeout(show);
  }, [state.status, state.winner, state.events, announceOutcome]);

  useEffect(() => {
    if (!showIntro) return;
    const timer = window.setTimeout(() => setShowIntro(false), 2_100);
    return () => window.clearTimeout(timer);
  }, [showIntro]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setHandIndex(null);
      setDestination(null);
      setTarget(null);
      setTributes([]);
      setAttacker(null);
      setFieldMonster(null);
      setGraveyardIndex(null);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [state.turnNumber, state.activePlayer]);

  useEffect(() => {
    if (!smartAssistPending) return;
    const key = `${state.turnNumber}:${state.activePlayer}:battle-complete`;
    if (smartAdvanceKey.current === key) return;
    const timer = window.setTimeout(() => {
      smartAdvanceKey.current = key;
      setAttacker(null);
      setTarget(null);
      onAction({ action: "enter-main-2" });
    }, 750);
    return () => window.clearTimeout(timer);
  }, [
    smartAssistPending,
    state.turnNumber,
    state.activePlayer,
    onAction,
  ]);

  // Re-measure the standing figures once they have loaded and their entrance
  // (up to a big Monster's held rise) has settled.
  useEffect(() => {
    const snap = () => {
      snapFigures(state, zoneEls.current, [[meKey, "me"], [foeKey, "foe"]], cardsById, figureSnaps.current);
      // Rigged figures breathe and stir between their actions.
      syncChronicleIdle(figureSnaps.current.values());
    };
    snap();
    const timers = [400, 1_600, 3_200].map(ms => window.setTimeout(snap, ms));
    return () => timers.forEach(timer => window.clearTimeout(timer));
  }, [state, meKey, foeKey, cardsById]);

  // Card motion layer: diff successive projections (player actions and each
  // replayed AI step arrive as separate states) and pulse zone-level
  // animations for what changed. Purely presentational, all imperative.
  useEffect(() => {
    const prev = prevStateRef.current;
    prevStateRef.current = state;
    if (!prev || prev === state) return;
    if (state.turnNumber < prev.turnNumber) {
      displayedFigures.current.clear();
      return; // different duel
    }
    const seenEvents = new Set(prev.events?.map(event => event.id));
    const newEvents = state.events?.filter(event => !seenEvents.has(event.id)) ?? [];
    // A direct attack has no Monster to land on: the blow crosses the table to
    // the defending duelist, and the damage number waits for it to arrive.
    const strike = chronicleDirectStrike(state.events ?? [], newEvents);
    const strikeDelay = strike
      ? playChronicleDirectStrike(
          zoneEls.current.get(`${strike.attacker === meKey ? "me" : "foe"}-monster-${strike.zoneIndex}`),
          (strike.defender === meKey ? meFloatRef : foeFloatRef).current?.closest(".chronicle-combatant"),
        )
      : 0;
    // A Monster-on-Monster battle: the attacker crosses the mat to its target,
    // and everything the battle decided waits for the blow to land.
    const clash = chronicleMonsterClash(state.events ?? [], newEvents);
    const clashCard = clash?.cardId ? (cardsById[clash.cardId] ?? getChronicleCard(clash.cardId)) : undefined;
    const clashFrom = clash ? `${clash.attacker === meKey ? "me" : "foe"}-monster-${clash.zoneIndex}` : "";
    const clashTo = clash ? `${clash.defender === meKey ? "me" : "foe"}-monster-${clash.targetZoneIndex}` : "";
    const clashTier = chronicleMotionTier((clashCard as { attack?: number } | undefined)?.attack);
    // Figures still standing are re-measured; ones that just left keep where
    // they stood at the last measure.
    const snapSides = [[meKey, "me"], [foeKey, "foe"]] as const;
    snapFigures(state, zoneEls.current, snapSides, cardsById, figureSnaps.current);
    const snapOf = (side: SideKey, index: number) => {
      const instanceId = prev[side].monsterZones[index]?.instanceId;
      return instanceId ? figureSnaps.current.get(instanceId) : undefined;
    };
    const centerOf = (fig: ChronicleMotionFigure | undefined): [number, number] | undefined =>
      fig ? [fig.rect.left + fig.rect.width / 2, fig.rect.top + fig.rect.height / 2] : undefined;
    const caster = clash ? snapOf(clash.attacker, clash.zoneIndex) : undefined;
    const struck = clash ? snapOf(clash.defender, clash.targetZoneIndex) : undefined;
    // A rigged Monster casts its own spell; the rest cross the mat.
    let clashDelay = 0;
    const toZone = zoneEls.current.get(clashTo);
    const toRect = toZone?.getBoundingClientRect();
    if (clash && caster && toRect && chronicleMotionRigged(caster.cardId)) {
      const survives = Boolean(struck && state[clash.defender].monsterZones[clash.targetZoneIndex]?.instanceId === struck.key);
      clashDelay = playChronicleMotionAttack(caster, { rect: struck?.rect ?? toRect, figure: struck, survives });
      if (clashDelay) landChronicleClashResult(toZone, clash.damage, clashTier, clashDelay);
    }
    if (clash && !clashDelay)
      clashDelay = playChronicleMonsterClash(
        zoneEls.current.get(clashFrom),
        toZone,
        (clashCard as { element?: string } | undefined)?.element,
        clash.damage,
        clashTier,
      );
    const resultDelay = Math.max(strikeDelay, clashDelay);
    // The cut-in shares the effect director's layer, above its callout.
    const stage = playmatRef.current?.parentElement;
    const sides = [
      { sideKey: meKey, prefix: "me", floatAnchor: meFloatRef.current },
      { sideKey: foeKey, prefix: "foe", floatAnchor: foeFloatRef.current },
    ] as const;
    for (const { sideKey, prefix, floatAnchor } of sides) {
      const now = state[sideKey];
      const before = prev[sideKey];
      now.monsterZones.forEach((monster, index) => {
        const was = before.monsterZones[index];
        const zoneKey = `${prefix}-monster-${index}`;
        const el = zoneEls.current.get(zoneKey);
        const summoned = monster && (!was || was.instanceId !== monster.instanceId);
        let entranceDelay = 0;
        if (summoned || (monster && was && !was.faceUp && monster.faceUp)) {
          // A face-up arrival is announced across the table. Set cards
          // carry no identity here, so they can never be announced.
          const card = monster?.faceUp && monster.cardId ? (cardsById[monster.cardId] ?? getChronicleCard(monster.cardId)) : undefined;
          if (card?.cardClass === "monster") {
            const tier = chronicleMotionTier(card.attack);
            playChronicleSummonCutIn(stage, card, chronicleFigureSources(card.id)[0], prefix, figureElementColor(card), tier, el, chronicleArtFocus(card.id));
            // A big Monster rises on its zone as its banner clears.
            if (tier === "big" && stage?.querySelector(".chronicle-summon-cut-in")) {
              entranceDelay = 1_400;
              pulseFx(el, "fx-awaiting", entranceDelay);
            }
          }
        }
        if (summoned) {
          pulseFx(el, "fx-arrive", 540);
          // The longer pulse drives the creature figure's summon
          // entrance (rise + light pillar + ring burst); it outlives
          // the figure image fetch so the ceremony still plays when
          // the art lands a beat after the projection.
          window.setTimeout(() => pulseFx(el, "fx-summoned", 1400), entranceDelay);
        } else if (monster && was && !was.faceUp && monster.faceUp)
          pulseFx(el, "fx-flip", 500);
        else if (!monster && was) {
          const card = was.cardId
            ? (cardsById[was.cardId] ?? getChronicleCard(was.cardId))
            : undefined;
          const figureGhost = displayedFigures.current.get(was.instanceId);
          const returned = newEvents.some(event => event.affectedZones?.some(zone => zone.side === sideKey && zone.row === "monster" && zone.zoneIndex === index && zone.change === "returned"));
          const hold = zoneKey === clashFrom || zoneKey === clashTo ? clashDelay : 0;
          // A rigged Monster dies its own death where it stood; the blow came
          // from the other side of the clash.
          const blast = zoneKey === clashTo ? centerOf(caster) : zoneKey === clashFrom ? centerOf(struck) : undefined;
          const snap = figureGhost ? figureSnaps.current.get(was.instanceId) : undefined;
          if (returned || !snap || !playChronicleMotionDeath(snap, hold, blast))
            spawnCardGhost(el, figureGhost ?? card?.image, prefix, Boolean(figureGhost), returned ? "returned" : "destroyed", hold);
          if (!returned) window.setTimeout(() => pulseFx(el, "fx-destroyed", 580), hold);
        }
        if (was && (monster?.instanceId !== was.instanceId || !monster.faceUp || monster.position !== "attack")) {
          displayedFigures.current.delete(was.instanceId);
          figureSnaps.current.delete(was.instanceId);
        }
      });
      now.magicTrapZones.forEach((zone, index) => {
        const was = before.magicTrapZones[index];
        const el = zoneEls.current.get(`${prefix}-backrow-${index}`);
        if (zone && (!was || was.instanceId !== zone.instanceId))
          pulseFx(el, "fx-arrive", 540);
        else if (zone && was && !was.faceUp && zone.faceUp)
          pulseFx(el, "fx-flip", 500);
        else if (!zone && was) {
          const card = was.cardId
            ? (cardsById[was.cardId] ?? getChronicleCard(was.cardId))
            : undefined;
          const activated = newEvents.some(event => event.kind === "trap-activated" && event.actor === sideKey && event.sourceZoneIndex === index);
          spawnCardGhost(el, card?.image, prefix, false, activated ? "resolved" : "destroyed");
          if (!activated) pulseFx(el, "fx-destroyed", 580);
        }
      });
      const lifeDelta = now.lifePoints - before.lifePoints;
      if (resultDelay)
        window.setTimeout(() => spawnLifeFloat(floatAnchor, lifeDelta), resultDelay);
      else spawnLifeFloat(floatAnchor, lifeDelta);
    }
    // The Keeper's strikes name no attacker zone in the log, so its whole
    // Monster row presses toward the player for the beat instead. One action
    // can log several lines (Damage Step + destruction), so scan the recent
    // tail rather than only the very last line.
    const tail = state.log.at(-1) ?? "";
    if (
      !clash &&
      tail !== (prev.log.at(-1) ?? "") &&
      /damage step/i.test(state.log.slice(-3).join(" ")) &&
      state.activePlayer === foeKey
    )
      pulseFx(foeMonsterRowRef.current, "fx-row-strike", 440);
  }, [state, meKey, foeKey, cardsById]);

  useEffect(() => {
    const previous = reactionStateRef.current;
    reactionStateRef.current = state;
    if (!previous || previous === state) return;
    const meDelta = me.lifePoints - previous[meKey].lifePoints;
    const foeDelta = foe.lifePoints - previous[foeKey].lifePoints;
    const changed =
      meDelta !== 0
        ? {
            side: "me" as const,
            kind: meDelta < 0 ? ("damage" as const) : ("heal" as const),
            name: displayPlayerName(me.name),
            amount: Math.abs(meDelta),
          }
        : foeDelta !== 0
          ? {
              side: "foe" as const,
              kind: foeDelta < 0 ? ("damage" as const) : ("heal" as const),
              name: displayPlayerName(foe.name),
              amount: Math.abs(foeDelta),
            }
          : null;
    if (!changed) return;
    const show = window.setTimeout(() => setReaction(changed), 0);
    return () => window.clearTimeout(show);
  }, [state, me, foe, meKey, foeKey]);

  useEffect(() => {
    if (!reaction) return;
    // Polling can refresh the same HP during a cut-in. Its expiry belongs to
    // the reaction, so a projection refresh cannot leave it stuck onscreen.
    const hide = window.setTimeout(() => setReaction(null), 1_450);
    return () => window.clearTimeout(hide);
  }, [reaction]);

  useEffect(() => {
    if (!zoomedCard) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setZoomedCardId(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [zoomedCard]);

  function chooseHand(index: number) {
    if (handIndex === index || !myTurn || !main) {
      setZoomedCardId(me.hand?.[index] ?? null);
      return;
    }
    setHandIndex(index);
    setDestination(null);
    setTarget(null);
    // With no choice to make, the Tribute is offered as the card is picked up.
    const pickedId = me.hand?.[index];
    const picked = pickedId ? (cardsById[pickedId] ?? getChronicleCard(pickedId)) : undefined;
    setTributes(
      picked?.cardClass === "monster"
        ? chronicleAutoTributes(chronicleLegalPlacements(state, picked), tributeCountForLevel(picked.level))
        : [],
    );
    setAttacker(null);
    setFieldMonster(null);
    setGraveyardIndex(null);
    setInspect(null);
  }
  function toggleTribute(index: number) {
    setTributes((current) =>
      current.includes(index)
        ? current.filter((item) => item !== index)
        : [...current, index].slice(-requiredTributes),
    );
  }
  function act(intent: ChronicleActionIntent) {
    onAction(intent);
    setHandIndex(null);
    setDestination(null);
    setTarget(null);
    setTributes([]);
    setAttacker(null);
    setFieldMonster(null);
    setGraveyardIndex(null);
    setInspect(null);
    setForfeitArmed(false);
    setDuelMenuOpen(false);
  }

  const responseForMe =
    state.responseWindow?.responder === meKey &&
    readyResponseId === responseWindowId;
  const responseOwner = state.responseWindow
    ? state[state.responseWindow.responder].name
    : null;
  useEffect(() => {
    const table = handRailRef.current?.closest<HTMLElement>(".chronicle-table");
    const dock = commandDockRef.current;
    if (!table) return;
    // A response floats over the table; only the fixed action dock needs
    // bottom clearance. Write outside ResizeObserver's delivery cycle.
    if (!dock || responseForMe) { table.style.setProperty("--chronicle-dock-height", "0px"); return; }
    let frame = 0;
    const measure = () => {
      frame = 0;
      const height = `${Math.ceil(dock.getBoundingClientRect().height)}px`;
      if (table.style.getPropertyValue("--chronicle-dock-height") !== height)
        table.style.setProperty("--chronicle-dock-height", height);
    };
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(measure); };
    const observer = new ResizeObserver(schedule);
    observer.observe(dock);
    schedule();
    return () => { observer.disconnect(); window.cancelAnimationFrame(frame); };
  }, [myTurn, responseForMe]);
  const decision = busy ? "Resolving your move…"
    : state.responseWindow ? (responseForMe ? "Activate a Snare or pass" : `${responseOwner} is deciding`)
    : !myTurn ? "Waiting for your opponent"
    : placingMonster ? (state.normalSummonUsed ? "Normal Summon already used"
      : tributes.length < requiredTributes ? `Select ${requiredTributes - tributes.length} Tribute${requiredTributes - tributes.length === 1 ? "" : "s"}`
      : summonZone === null ? "Choose an open Monster Zone" : `Zone ${summonZone + 1} · Choose Attack or Defense`)
    : placingTrap ? (destination === null ? "Choose a Jutsu/Snare Zone" : `Zone ${destination + 1} · Set your Snare`)
    : selected?.cardClass === "magic" ? (selectedMagicTargetReady ? "Ready to activate Jutsu" : targetsGraveyard ? "Choose a card from your Graveyard" : targetsOwnedMonster ? "Choose one of your Monsters" : "Choose an enemy target")
    : state.phase === "battle" ? (attacker === null ? "Choose a Monster to attack" : foe.monsterZones.some(Boolean) ? "Choose an enemy Monster to strike" : "Ready for a direct attack")
    : "Choose a card";
  return (
    <section
      className={`chronicle-table ${state.activeField ? "has-field" : ""} ${aiActing ? "ai-acting" : ""} ${attacker !== null ? "targeting-attack" : ""} ${resolutionFx ? `resolving-${resolutionFx.kind}` : ""} ${inspected ? "inspector-open" : ""}`}
      style={arenaStyle}
      data-field={state.activeField?.fieldId ?? "neutral"}
      data-attacker={attacker ?? undefined}
      data-active-side={state.activePlayer === meKey ? "player" : "opponent"}
      aria-label="Shinobi Journey Chronicle Showdown board"
    >
      <div className="chronicle-room-banner">
        <span>CODEX HALL</span>
        <strong>{CHRONICLE_ROOM_TITLE}</strong>
        <div className="chronicle-room-banner__actions">
          <small>Founding card pool · Sealed Limited Scroll</small>
          {onExit ? (
            <button type="button" onClick={onExit}>
              {exitLabel}
            </button>
          ) : null}
        </div>
      </div>
      <div className="ui-sr-only" aria-live="polite">
        {attacker !== null && attackingMonster?.cardId
          ? `${(cardsById[attackingMonster.cardId] ?? getChronicleCard(attackingMonster.cardId))?.name ?? "Monster"} selected to attack. Focus an opponent Monster to hear its projected visible-stat outcome.`
          : smartAssistPending
            ? "All legal attacks are complete. Smart Phase Assist is moving to Main Phase 2."
            : state.responseWindow
              ? `${responseOwner} has Snare priority.`
              : ""}
      </div>
      <header className="chronicle-duel-status">
        <div className="chronicle-combatant">
          <ChronicleDuelistAvatar
            name={foeName}
            avatar={opponentAvatar}
            opponent
          />
          <div className="chronicle-combatant__identity">
            <span className="eyebrow">OPPONENT</span>
            <strong>{foeName}</strong>
            <div className="chronicle-combatant__health">
              <b>
                <AnimatedNumber value={foe.lifePoints} /> <small>HP</small>
              </b>
              <span
                className="chronicle-health-meter"
                style={healthStyle(foe.lifePoints)}
                aria-label={`${foe.lifePoints.toLocaleString()} Health Points`}
              />
              <span
                className="chronicle-float-anchor"
                ref={foeFloatRef}
                aria-hidden="true"
              />
            </div>
          </div>
        </div>
        <div className="chronicle-turn">
          <b>{eventLabel ? `${eventLabel} · ` : ''}TURN {state.turnNumber}</b>
          <span>
            {phaseMeta?.label.toUpperCase() ?? state.phase.toUpperCase()}
            {timedTurns ? <DuelSecondsLeft deadline={deadline} format={(seconds) => ` | ${seconds}s`} /> : ""}
          </span>
          {state.responseWindow ? <em>SNARE RESPONSE</em> : null}
          {missedTurnNotice ? <em role="status">{missedTurnNotice}</em> : null}
          {state.attacksBlocked && state.status === "active" ? <em>Crimson Weaver’s web prevents attacks this turn.</em> : null}
          {aiActing ? (
            <em className="chronicle-ai-acting" aria-live="polite">
              {foeName} is acting
              <i />
              <i />
              <i />
            </em>
          ) : null}
        </div>
        <div>
          <span>Hand {foe.handCount}</span>
          <span>Deck {foe.deckCount}</span>
          <span>Grave {foe.graveyard.length}</span>
        </div>
      </header>
      <div
        className="chronicle-opponent-hand"
        aria-label={`Opponent hand, ${foe.handCount} ${foe.handCount === 1 ? "card" : "cards"}`}
      >
        <span className="chronicle-opponent-hand__count" aria-hidden="true">
          <b>{foe.handCount}</b>
          <small>CARDS</small>
        </span>
        {opponentHandBacks.map((_, index) => (
          <div className="chronicle-opponent-hand__card" key={index}>
            <ChronicleCardView hidden compact />
          </div>
        ))}
        {foe.handCount > opponentHandBacks.length ? (
          <b>+{foe.handCount - opponentHandBacks.length}</b>
        ) : null}
      </div>
      <div className="chronicle-mobile-phase" aria-label={`Turn ${state.turnNumber}, ${phaseMeta?.label ?? state.phase}`}>
        <span>TURN {state.turnNumber}<small>Rival hand: {foe.handCount}</small></span><strong>{phaseMeta?.label ?? state.phase}</strong>
        <span aria-hidden="true">{CHRONICLE_FOUNDING_FORMAT.phases.map((phase, index) => <i key={phase.id} className={index <= phaseIndex ? "active" : ""} />)}</span>
      </div>
      <ol
        className="chronicle-phase-rail"
        aria-label="Turn phases"
        style={
          {
            "--chronicle-phase-progress": `${((Math.max(0, phaseIndex) + 0.5) / CHRONICLE_FOUNDING_FORMAT.phases.length) * 100}%`,
          } as CSSProperties
        }
      >
        {CHRONICLE_FOUNDING_FORMAT.phases.map((phase, index) => {
          // Draw, Standby and End resolve on the server inside the action that
          // reaches them, so they are shown as passive steps, not stops.
          const automatic = phase.id === "draw" || phase.id === "standby" || phase.id === "end";
          return (
            <li
              key={phase.id}
              className={`${
                index === phaseIndex
                  ? "active"
                  : index < phaseIndex
                    ? "passed"
                    : ""
              }${automatic ? " is-automatic" : ""}`}
              aria-current={index === phaseIndex ? "step" : undefined}
              title={automatic ? `${phase.label} happens automatically` : undefined}
            >
              <b>{phase.shortLabel}</b>
              <span>{phase.label}</span>
              {automatic ? <i className="chronicle-phase-auto">, automatic</i> : null}
            </li>
          );
        })}
      </ol>

      <div className="chronicle-duel-stage">
        {inspected ? (
          <aside
            className="chronicle-card-detail-panel open"
            aria-label="Card details"
          >
            <div className="chronicle-card-detail-panel__header">
              <span className="eyebrow">CARD DETAILS</span>
              <button
                type="button"
                aria-label="Close card details"
                onClick={() => {
                  setInspect(null);
                  setHandIndex(null);
                  setFieldMonster(null);
                  setAttacker(null);
                  setTarget(null);
                }}
              >
                Close
              </button>
            </div>
            <button
              type="button"
              className="chronicle-card-detail-panel__zoom"
              onClick={() => setZoomedCardId(inspected.id)}
              aria-label={`Enlarge ${inspected.name}`}
            >
              <ChronicleCardView card={inspected} />
              <span>Open readable card</span>
            </button>
            <strong>{inspected.name}</strong>
            <small>
              {inspected.cardClass === "monster"
                ? `Level ${inspected.level} ${inspected.element} ${inspected.monsterType} Monster`
                : `${inspected.cardClass === "magic" ? inspected.magicType : inspected.trapType} ${inspected.cardClass}`}
            </small>
          </aside>
        ) : null}

        <div
          className={`chronicle-playmat ${attacker !== null ? "targeting" : ""}`}
          ref={playmatRef}
        >
          <ChronicleResolutionDirector events={presentationEvents} cards={cardsById} viewer={meKey} names={duelistNames} zones={zoneEls} mat={playmatRef} onComplete={announceOutcome} />
          <div className="chronicle-atmosphere" aria-hidden="true">
            {Array.from({ length: 9 }, (_, index) => (
              <i key={index} style={{ "--particle": index } as CSSProperties} />
            ))}
          </div>
          {attacker !== null ? (
            <span className="chronicle-targeting-lane" aria-hidden="true" />
          ) : null}
          {resolutionFx ? (
            <div
              className={`chronicle-resolution-fx ${resolutionFx.kind}`}
              aria-hidden="true"
            >
              <i />
              <b>{resolutionFx.label}</b>
            </div>
          ) : null}
          <span className="chronicle-side-label opponent">OPPONENT FIELD</span>
          <div
            className="chronicle-zone-row opponent backrow"
            aria-label="Opponent Jutsu and Snare Zones"
          >
            {foe.magicTrapZones.map((zone, index) => {
              const zoneKey = `foe-backrow-${index}`;
              const canTarget = myTurn && targetsOpponentBackrow && Boolean(zone);
              const canInspect = Boolean(zone?.cardId);
              return (
                <button
                  type="button"
                  ref={zoneRef(zoneKey)}
                  className={`chronicle-zone ${targetsOpponentBackrow && zone ? "legal-target" : ""} ${targetsOpponentBackrow && target === index ? "selected" : ""} ${!canTarget && canInspect ? "inspectable" : ""} ${inspect?.zoneKey === zoneKey ? "inspected" : ""}`}
                  key={index}
                  onClick={() => {
                    if (canTarget) {
                      setInspect(null);
                      setTarget(index);
                    } else if (zone?.cardId)
                      setZoomedCardId(zone.cardId);
                  }}
                  disabled={!canTarget && !canInspect}
                >
                  {zone ? (
                    <ChronicleCardView
                      card={zone.cardId ? cardsById[zone.cardId] : undefined}
                      hidden={!zone.cardId}
                      compact
                    />
                  ) : (
                    <span>JUTSU/SNARE {index + 1}</span>
                  )}
                </button>
              );
            })}
          </div>
          <div
            className="chronicle-zone-row opponent"
            aria-label="Opponent Monster Zones"
            ref={foeMonsterRowRef}
          >
            {foe.monsterZones.map((monster, index) => {
              const zoneKey = `foe-monster-${index}`;
              const legalMagicTarget = legalOpponentMagicTarget(monster);
              const preview =
                attacker !== null
                  ? previewChronicleBattle(state, attacker, index)
                  : null;
              const previewId = `chronicle-target-preview-${index}`;
              // With an attacker armed, clicking an enemy Monster strikes it
              // immediately — no separate confirm button.
              const attackTarget =
                myTurn &&
                state.phase === "battle" &&
                attacker !== null &&
                Boolean(monster) &&
                preview?.legal !== false;
              const magicTarget =
                myTurn &&
                targetsOpponentMonster &&
                legalMagicTarget &&
                Boolean(monster);
              const canInspect = Boolean(monster?.cardId);
              return (
                <button
                  type="button"
                  ref={zoneRef(zoneKey)}
                  className={`chronicle-zone monster-zone ${monster?.position === "defense" ? "defense-position" : "attack-position"} ${magicTarget || attackTarget ? "legal-target" : ""} ${target === index && magicTarget ? "selected" : ""} ${!attackTarget && !magicTarget && canInspect ? "inspectable" : ""} ${inspect?.zoneKey === zoneKey ? "inspected" : ""}`}
                  key={index}
                  aria-label={`${attackTarget ? "Attack" : magicTarget ? "Target" : "Inspect"} opponent Monster Zone ${index + 1}${monster?.cardId ? `: ${cardsById[monster.cardId]?.name ?? monster.cardId}` : monster ? ": face-down Monster" : ": empty"}`}
                  aria-pressed={magicTarget ? target === index : undefined}
                  aria-describedby={
                    attacker !== null && monster && preview
                      ? previewId
                      : undefined
                  }
                  onClick={() => {
                    if (attackTarget) {
                      // The blow itself is staged when the server resolves
                      // it (chronicleMonsterClash), the same for both sides.
                      act({
                        action: "attack",
                        attackerZoneIndex: attacker!,
                        targetZoneIndex: index,
                      });
                    } else if (magicTarget) {
                      setInspect(null);
                      setTarget(index);
                    } else if (monster?.cardId)
                      setZoomedCardId(monster.cardId);
                  }}
                  disabled={!attackTarget && !magicTarget && !canInspect}
                >
                  {monster ? (
                    <>
                      <ChronicleCardView
                        card={
                          monster.cardId ? cardsById[monster.cardId] : undefined
                        }
                        hidden={!monster.cardId}
                        compact
                      />
                      {stageFigures && monster.faceUp && monster.position === "attack" && monster.cardId ? (
                        <ChronicleFigure
                          key={monster.instanceId}
                          cardId={monster.cardId}
                          onDisplay={src => displayedFigures.current.set(monster.instanceId, src)}
                          elementColor={figureElementColor(cardsById[monster.cardId] ?? getChronicleCard(monster.cardId))}
                          flip={figureFlip(monster.cardId, index)}
                        />
                      ) : null}
                      <small>
                        {monster.faceUp && monster.attack !== undefined
                          ? `${monster.position === "attack" ? "ATK" : "DEF"} ${monster.position === "attack" ? monster.attack : monster.defense}`
                          : "HIDDEN"}
                      </small>
                      {attacker !== null && preview ? (
                        <span
                          id={previewId}
                          className={`chronicle-target-preview ${preview.kind}`}
                          title={preview.note}
                        >
                          {preview.label}
                        </span>
                      ) : null}
                    </>
                  ) : (
                    <span>MONSTER {index + 1}</span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="chronicle-field-divider">
            <div
              className={`chronicle-field-zone ${state.activeField ? "active" : ""} ${selectedIsFieldCard ? "ready" : ""}`}
              aria-label="Field Card Zone"
            >
              <div className="chronicle-field-zone__label">
                <span>FIELD ZONE</span>
                <small>Shared environment</small>
              </div>
              {state.activeField ? (
                <div className="chronicle-active-field">
                  <ChronicleCardView
                    card={cardsById[state.activeField.cardId]}
                    compact
                    selected={inspect?.zoneKey === "field"}
                    onClick={() =>
                      setInspect({
                        cardId: state.activeField!.cardId,
                        zoneKey: "field",
                      })
                    }
                  />
                  <span>
                    <strong>{state.activeField.name}</strong>
                    <small>
                      {state.activeField.boostElement} +
                      {state.activeField.attackBonus} ATK |{" "}
                      {state.activeField.penaltyElement}{" "}
                      {state.activeField.attackPenalty} ATK
                    </small>
                  </span>
                </div>
              ) : (
                <div className="chronicle-field-zone__empty">
                  {selectedIsFieldCard
                    ? "Ready to activate"
                    : "Neutral Field • +200 elemental advantage wheel"}
                </div>
              )}
            </div>
            <div className="chronicle-battle-message">
              <span className="eyebrow">{lastEffect ? "LAST EFFECT" : "LATEST ACTION"}</span>
              <strong
                key={
                  presentationEvents.at(-1)?.id ??
                  `${state.log.length}-${state.log.at(-1) ?? ""}`
                }
              >
                {lastEffect ? `${lastEffect.card?.name ?? lastEffect.title}: ${lastEffect.results[0]}` : presentationEvents.length
                  ? chronicleEventCopy(
                      presentationEvents.at(-1)!,
                      cardsById,
                      duelistNames,
                    )
                  : (state.log.at(-1) ?? "The duel begins.")}
              </strong>
              {lastEffect ? <button type="button" className="chronicle-recap-trigger" onClick={() => setRecapOpen(true)}>Last effect · Read recap</button> : null}
            </div>
          </div>

          <div
            className="chronicle-zone-row player"
            aria-label="Your Monster Zones"
          >
            {me.monsterZones.map((monster, index) => {
              const zoneKey = `me-monster-${index}`;
              const legalMagicTarget = legalOwnedMagicTarget(monster);
              const blockedByMagicSelection =
                selected?.cardClass === "magic" &&
                (!targetsOwnedMonster || !legalMagicTarget);
              const canInspect = Boolean(monster?.cardId);
              const attackCandidate =
                myTurn &&
                state.phase === "battle" &&
                attacker === null &&
                Boolean(monster?.canAttack);
              // An open zone is somewhere the picked Monster can land; an
              // occupied one is a Tribute candidate when its Level demands one.
              const placementTarget = placements.monsterZones.includes(index);
              const tributeTarget = placements.tributeZones.includes(index);
              return (
                <button
                  type="button"
                  ref={zoneRef(zoneKey)}
                  className={`chronicle-zone monster-zone ${monster?.position === "defense" ? "defense-position" : "attack-position"} ${placementTarget || tributeTarget || (targetsOwnedMonster && legalMagicTarget) || attackCandidate ? "legal-target" : ""} ${attackCandidate ? "attack-candidate" : ""} ${placementTarget ? "placement-open" : ""} ${(placingMonster && summonZone === index) || attacker === index || fieldMonster === index || tributes.includes(index) || (target === index && legalMagicTarget) ? "selected" : ""} ${(!myTurn || blockedByMagicSelection) && canInspect ? "inspectable" : ""} ${inspect?.zoneKey === zoneKey ? "inspected" : ""}`}
                  key={index}
                  aria-label={`${tributeTarget ? "Choose Tribute in" : placementTarget ? "Place in" : attackCandidate ? "Choose attacker in" : "Select"} your Monster Zone ${index + 1}${monster?.cardId ? `: ${cardsById[monster.cardId]?.name ?? monster.cardId}` : ": empty"}`}
                  aria-pressed={(placingMonster && summonZone === index) || attacker === index || fieldMonster === index || tributes.includes(index) || (target === index && legalMagicTarget)}
                  onClick={() => {
                    const interactive = myTurn && !blockedByMagicSelection;
                    if (tributeTarget) {
                      setInspect(null);
                      toggleTribute(index);
                    } else if (placementTarget) {
                      setInspect(null);
                      setDestination(index);
                    } else if (
                      interactive &&
                      selected?.cardClass === "magic" &&
                      targetsOwnedMonster &&
                      legalMagicTarget
                    ) {
                      setInspect(null);
                      setTarget(index);
                    } else if (
                      interactive &&
                      state.phase === "battle" &&
                      monster?.canAttack
                    ) {
                      if (attacker === index && monster.cardId) { setZoomedCardId(monster.cardId); return; }
                      setInspect(null);
                      setAttacker(index);
                    } else if (interactive && main && monster) {
                      if (fieldMonster === index && monster.cardId) { setZoomedCardId(monster.cardId); return; }
                      setInspect(null);
                      setFieldMonster(index);
                    } else if (monster?.cardId)
                      setZoomedCardId(monster.cardId);
                  }}
                  disabled={(!myTurn || blockedByMagicSelection) && !canInspect}
                >
                  {monster ? (
                    <>
                      <ChronicleCardView
                        card={
                          monster.cardId ? cardsById[monster.cardId] : undefined
                        }
                        hidden={!monster.cardId}
                        compact
                      />
                      {stageFigures && monster.faceUp && monster.position === "attack" && monster.cardId ? (
                        <ChronicleFigure
                          key={monster.instanceId}
                          cardId={monster.cardId}
                          onDisplay={src => displayedFigures.current.set(monster.instanceId, src)}
                          elementColor={figureElementColor(cardsById[monster.cardId] ?? getChronicleCard(monster.cardId))}
                          flip={figureFlip(monster.cardId, index)}
                          back
                        />
                      ) : null}
                      {tributes.includes(index) ? <em className="chronicle-tribute-mark">TRIBUTE</em> : null}
                      <small>
                        {monster.position === "attack"
                          ? `ATK ${monster.attack}`
                          : `DEF ${monster.defense}${monster.faceUp ? "" : " · SET"}`}
                      </small>
                    </>
                  ) : (
                    <span>MONSTER {index + 1}</span>
                  )}
                </button>
              );
            })}
          </div>
          <div
            className="chronicle-zone-row player backrow"
            aria-label="Your Jutsu and Snare Zones"
          >
            {me.magicTrapZones.map((zone, index) => {
              const zoneKey = `me-backrow-${index}`;
              const canPlace = placements.trapZones.includes(index);
              const canInspect = Boolean(zone?.cardId);
              return (
                <button
                  type="button"
                  ref={zoneRef(zoneKey)}
                  className={`chronicle-zone ${canPlace ? "legal-target placement-open" : ""} ${placingTrap && destination === index ? "selected" : ""} ${!canPlace && canInspect ? "inspectable" : ""} ${inspect?.zoneKey === zoneKey ? "inspected" : ""}`}
                  key={index}
                  onClick={() => {
                    if (canPlace) {
                      setInspect(null);
                      setDestination(index);
                    } else if (zone?.cardId)
                      setZoomedCardId(zone.cardId);
                  }}
                  disabled={!canPlace && !canInspect}
                >
                  {zone ? (
                    <ChronicleCardView
                      card={zone.cardId ? cardsById[zone.cardId] : undefined}
                      hidden={!zone.cardId}
                      compact
                    />
                  ) : (
                    <span>JUTSU/SNARE {index + 1}</span>
                  )}
                </button>
              );
            })}
          </div>
          <span className="chronicle-side-label player">YOUR FIELD</span>
        </div>

        <aside
          className="chronicle-pile-rail"
          aria-label="Deck and Graveyard zones"
        >
          <div className="chronicle-pile-zone opponent">
            <span>OPPONENT DECK</span>
            <div className="chronicle-pile-card-back" aria-hidden="true" />
            <b>{foe.deckCount}</b>
          </div>
          <button
            className="chronicle-pile-zone chronicle-pile-zone--open"
            type="button"
            aria-label={`Open the opponent Graveyard, ${foe.graveyard.length} ${foe.graveyard.length === 1 ? "card" : "cards"}`}
            onClick={() => setGraveyardView("foe")}
          >
            <span>OPPONENT GRAVEYARD</span>
            <div className="chronicle-pile-mark" aria-hidden="true">
              G
            </div>
            <b>{foe.graveyard.length}</b>
          </button>
          <div className="chronicle-pile-rail__spacer" />
          <button
            className="chronicle-pile-zone chronicle-pile-zone--open"
            type="button"
            aria-label={`Open your Graveyard, ${me.graveyard.length} ${me.graveyard.length === 1 ? "card" : "cards"}`}
            onClick={() => setGraveyardView("me")}
          >
            <span>YOUR GRAVEYARD</span>
            <div className="chronicle-pile-mark" aria-hidden="true">
              G
            </div>
            <b>{me.graveyard.length}</b>
          </button>
          <div className="chronicle-pile-zone player">
            <span>YOUR DECK</span>
            <div className="chronicle-pile-card-back" aria-hidden="true" />
            <b>{me.deckCount}</b>
          </div>
        </aside>
      </div>

      <div className="chronicle-player-console">
        <div className="chronicle-decision" role="status" aria-live="polite">
          <strong>{decision}</strong>
          {selected ? <span>{selected.name} · Tap again to inspect</span> : null}
          {selected ? <button type="button" onClick={() => { setHandIndex(null); setDestination(null); setTarget(null); setTributes([]); }}>Cancel</button> : null}
          {targetsGraveyard ? <button type="button" onClick={() => setGraveyardView("me")}>Open Graveyard</button> : null}
        </div>
        <div className="chronicle-player-bar">
          <div className="chronicle-combatant">
          <ChronicleDuelistAvatar name={meName} avatar={playerAvatar} />
          <div className="chronicle-combatant__identity">
            <span className="eyebrow">CHALLENGER</span>
            <strong>{meName}</strong>
            <div className="chronicle-combatant__health">
              <b>
                <AnimatedNumber value={me.lifePoints} /> <small>HP</small>
              </b>
              <span
                className="chronicle-health-meter"
                style={healthStyle(me.lifePoints)}
                aria-label={`${me.lifePoints.toLocaleString()} Health Points`}
              />
              <span
                className="chronicle-float-anchor"
                ref={meFloatRef}
                aria-hidden="true"
              />
            </div>
          </div>
        </div>
          <div>
            <span>Deck {me.deckCount}</span>
            <span>Grave {me.graveyard.length}</span>
          </div>
        </div>
        {error ? (
          <div className="chronicle-error" role="alert">
            {error}
          </div>
        ) : null}

      {state.responseWindow && !responseForMe ? (
        <div className="chronicle-response-waiting" role="status" aria-live="polite">
          <span>SNARE PRIORITY</span>
          <strong>
            {state.responseWindow.responder === meKey
              ? "Opening your response options"
              : `${responseOwner} is deciding`}
          </strong>
          <p className="chronicle-response-explanation">{pendingTrigger ? chronicleEventCopy(pendingTrigger, cardsById, duelistNames) : responseHint}</p>
          {timedTurns ? <b><DuelSecondsLeft deadline={deadline} format={(seconds) => `${seconds}s`} /></b> : <i />}
        </div>
      ) : null}

      {responseForMe ? (
        <div
          className="chronicle-actions chronicle-command-dock response"
          ref={commandDockRef}
          role="group"
          aria-label="Snare response"
        >
          <div className="chronicle-response-context">
            <strong>Your response{timedTurns ? <DuelSecondsLeft deadline={deadline} format={(seconds) => ` · ${seconds}s`} /> : ""}</strong>
            <p>{pendingTrigger ? chronicleEventCopy(pendingTrigger, cardsById, duelistNames) : "A Snare can answer this action."}</p>
            <small>{responseHint}</small>
          </div>
          {state.responseWindow?.eligibleZoneIndexes?.map((zoneIndex) => {
            const id = me.magicTrapZones[zoneIndex]?.cardId;
            const snare = id ? cardsById[id] ?? getChronicleCard(id) : undefined;
            return (
              <button
                className="primary chronicle-response-choice"
                key={zoneIndex}
                aria-label={`Activate ${snare?.name ?? "Snare"}`}
                disabled={busy}
                onClick={() => act({ action: "activate-trap", zoneIndex })}
              >
                <b>Activate {snare?.name ?? "Snare"}</b>
                <small>{snare?.effectText}</small>
              </button>
            );
          })}
          <button
            className="secondary"
            disabled={busy}
            onClick={() => act({ action: "pass-response" })}
          >
            Pass · Continue
          </button>
        </div>
      ) : null}

      <div ref={handRailRef} className="chronicle-hand" aria-label="Your hand">
        {(me.hand ?? []).map((id, index) => (
          <ChronicleCardView
            key={`${id}-${index}`}
            card={cardsById[id]}
            compact
            selected={handIndex === index}
            onClick={() => chooseHand(index)}
          />
        ))}
      </div>

      {inspected ? (
        <button
          type="button"
          className="chronicle-mobile-card-zoom"
          onClick={() => setZoomedCardId(inspected.id)}
        >
          Read {inspected.name}
        </button>
      ) : null}

      {myTurn ? (
        <div
          className="chronicle-actions chronicle-command-dock"
          ref={commandDockRef}
          role="group"
          aria-label="Duel actions"
        >
          <div className="chronicle-command-context">
            <span>{phaseMeta?.label ?? state.phase}</span>
            <strong>
              {selected
                ? selected.name
                : attacker !== null
                  ? "Choose a target"
                  : state.phase === "battle"
                    ? "Select an attacker"
                    : "Your move"}
            </strong>
          </div>
          {/* The server settles Draw, Standby and End inside the same action, so
              a live duel never stops here. These stay as the one-click recovery
              for a duel persisted mid-bookkeeping before that change shipped. */}
          {state.phase === "draw" || state.phase === "standby" ? (
            <button
              className="primary"
              disabled={busy}
              onClick={() => act({ action: "advance-phase" })}
            >
              Continue
            </button>
          ) : null}
          {selected?.cardClass === "monster" && main ? (
            <>
              <span className="chronicle-placement-help">
                {state.normalSummonUsed
                  ? "You already used your Normal Summon or Set this turn."
                  : callOnlyBlock
                    ? callOnlyBlock
                  : requiredTributes > placements.tributeZones.length
                    ? `Level ${selected.level} needs ${requiredTributes} Tribute${requiredTributes === 1 ? "" : "s"}, and only ${placements.tributeZones.length} of your Monsters can be Tributed now.${freshDoublesWaiting ? " Shadow Doubles can be Tributed starting next turn." : ""}`
                  : requiredTributes > 0 && tributes.length < requiredTributes
                    ? `Level ${selected.level} needs ${requiredTributes} Tribute${requiredTributes === 1 ? "" : "s"}. Click your own Monsters to offer them (${tributes.length}/${requiredTributes}).`
                    : summonZone === null
                      ? "Click a highlighted Monster Zone to place this Monster."
                      : requiredTributes > 0
                        ? `Tribute ready. ${selected.name} takes Monster Zone ${summonZone + 1}. Play it face-up in Attack Position or face-down in Defense Position, or click another highlighted zone to place it there.`
                        : `Monster Zone ${summonZone + 1} chosen. Play it face-up in Attack Position or face-down in Defense Position.`}
              </span>
              {/* The first Tribute's zone is taken automatically; a second one
                  stays one click away. */}
              {tributes.length === requiredTributes
                ? tributes
                    .filter((zoneIndex) => zoneIndex !== summonZone)
                    .map((zoneIndex) => (
                      <button
                        key={`destination-${zoneIndex}`}
                        disabled={busy}
                        onClick={() => setDestination(zoneIndex)}
                      >
                        Place in Tribute Zone {zoneIndex + 1}
                      </button>
                    ))
                : null}
              <button
                className="summon-attack primary"
                disabled={
                  busy ||
                  state.normalSummonUsed ||
                  summonZone === null ||
                  tributes.length !== requiredTributes
                }
                onClick={() =>
                  act({
                    action: "normal-summon",
                    handIndex: handIndex!,
                    zoneIndex: summonZone!,
                    tributeZoneIndexes: tributes,
                  })
                }
              >
                Play face-up Attack
              </button>
              <button
                className="summon-defense secondary"
                disabled={
                  busy ||
                  state.normalSummonUsed ||
                  summonZone === null ||
                  tributes.length !== requiredTributes
                }
                onClick={() =>
                  act({
                    action: "set-monster",
                    handIndex: handIndex!,
                    zoneIndex: summonZone!,
                    tributeZoneIndexes: tributes,
                  })
                }
              >
                Set face-down Defense
              </button>
            </>
          ) : null}
          {selected?.cardClass === "magic" && main ? (
            <>
              <span className="chronicle-placement-help">
                {selectedIsFieldCard
                  ? "Activate this Field Card to take over the shared Field Zone."
                  : summoningBlock
                    ? summoningBlock
                  : magicTargetScope === "none"
                    ? "This Jutsu needs no target. Activate it."
                    : selectedMagicTargetReady
                      ? "Target locked. Activate the Jutsu."
                      : targetsGraveyard
                        ? "Choose a legal card in your Graveyard below."
                        : targetsOwnedMonster
                          ? "Click one of your highlighted Monsters to target it."
                          : targetsOpponentBackrow
                            ? "Click a highlighted opponent Jutsu/Snare Zone to target it."
                            : "Click a highlighted opponent Monster to target it."}
              </span>
              <button
                className="primary"
                disabled={
                  busy ||
                  !selectedMagicTargetReady ||
                  Boolean(summoningBlock) ||
                  (selectedMagicNeedsOpenMonsterZone &&
                    !me.monsterZones.some((zone) => zone === null))
                }
                onClick={() =>
                  act({
                    action: "activate-magic",
                    handIndex: handIndex!,
                    targetZoneIndex: target,
                    targetSide: targetsOwnedMonster ? meKey : foeKey,
                    graveyardIndex: graveyardIndex ?? undefined,
                  })
                }
              >
                {selectedIsFieldCard ? "Activate Field Card" : "Activate Jutsu"}
              </button>
            </>
          ) : null}
          {selected?.cardClass === "trap" && main ? (
            <>
              <span className="chronicle-placement-help">
                {destination === null
                  ? "Click a highlighted Jutsu/Snare Zone to set this Snare face-down."
                  : `Jutsu/Snare Zone ${destination + 1} chosen. Set the Snare face-down.`}
              </span>
              <button
                className="primary"
                disabled={busy || destination === null}
                onClick={() =>
                  act({
                    action: "set-trap",
                    handIndex: handIndex!,
                    zoneIndex: destination!,
                  })
                }
              >
                Set Snare
              </button>
            </>
          ) : null}
          {handIndex === null &&
          main &&
          fieldMonster !== null &&
          me.monsterZones[fieldMonster] ? (
            <>
              {!me.monsterZones[fieldMonster]?.faceUp ? (
                <button
                  className="primary"
                  disabled={
                    busy || !me.monsterZones[fieldMonster]?.canFlipSummon
                  }
                  onClick={() =>
                    act({ action: "flip-summon", zoneIndex: fieldMonster })
                  }
                >
                  Flip Summon
                </button>
              ) : null}
              {me.monsterZones[fieldMonster]?.faceUp ? (
                <button
                  className="secondary"
                  disabled={
                    busy || !me.monsterZones[fieldMonster]?.canChangePosition
                  }
                  onClick={() =>
                    act({
                      action: "change-position",
                      zoneIndex: fieldMonster,
                      position:
                        me.monsterZones[fieldMonster]?.position === "attack"
                          ? "defense"
                          : "attack",
                    })
                  }
                >
                  Change to{" "}
                  {me.monsterZones[fieldMonster]?.position === "attack"
                    ? "Defense"
                    : "Attack"}
                </button>
              ) : null}
            </>
          ) : null}
          {state.phase === "main1" ? (
            <>
              <button
                className={`primary ${selected ? "chronicle-phase-action-deferred" : ""}`}
                disabled={
                  busy ||
                  (state.turnNumber === 1 &&
                    state.activePlayer === state.firstPlayer)
                }
                onClick={() => act({ action: "start-battle" })}
              >
                Start attacking
              </button>
              <button
                className={`secondary ${selected ? "chronicle-phase-action-deferred" : ""}`}
                disabled={busy}
                onClick={() => act({ action: "enter-end-phase" })}
              >
                End turn
              </button>
            </>
          ) : null}
          {state.phase === "battle" ? (
            <>
              <span className="chronicle-placement-help">
                {smartAssistPending
                  ? "All legal strikes are done. Smart Phase Assist is opening Main Phase 2."
                  : attacker === null
                  ? "Choose one of your Monsters that can still strike."
                  : foe.monsterZones.some(Boolean)
                    ? "Now click an enemy Monster to strike it."
                    : "No defenders remain. Strike directly."}
              </span>
              <button
                className="primary"
                disabled={
                  busy || attacker === null || foe.monsterZones.some(Boolean)
                }
                // The lunge and the strike play when the blow is released
                // (see the card motion layer), which a Snare can hold back.
                onClick={() =>
                  act({
                    action: "attack",
                    attackerZoneIndex: attacker!,
                    targetZoneIndex: null,
                  })
                }
              >
                {directAttackPower === null
                  ? "Direct attack"
                  : `Direct attack · ${directAttackPower.toLocaleString()}`}
              </button>
              <button
                className="secondary"
                disabled={busy}
                onClick={() => act({ action: "enter-main-2" })}
              >
                Finish attacking
              </button>
            </>
          ) : null}
          {state.phase === "main2" ? (
            <button
              className={`primary ${selected ? "chronicle-phase-action-deferred" : ""}`}
              disabled={busy}
              onClick={() => act({ action: "enter-end-phase" })}
            >
              End turn
            </button>
          ) : null}
          {/* Same recovery path as Continue above: End Turn already hands the
              turn over, so a live duel never presents this. */}
          {state.phase === "end" ? (
            <button
              className="primary"
              disabled={busy}
              onClick={() => act({ action: "end-turn" })}
            >
              Finish turn
            </button>
          ) : null}
        </div>
      ) : null}
        <div className="chronicle-duel-utility">
          <button
            ref={duelMenuTriggerRef}
            type="button"
            className="chronicle-utility-trigger"
            aria-label="Match options"
            aria-expanded={duelMenuOpen}
            aria-controls="chronicle-match-options"
            onClick={() => setDuelMenuOpen((open) => !open)}
          >
            Match options
          </button>
          <div
            ref={duelMenuRef}
            id="chronicle-match-options"
            className="chronicle-utility-menu"
            hidden={!duelMenuOpen}
          >
            <strong>Match options</strong>
            <button
              type="button"
              aria-pressed={smartAssist}
              onClick={() => {
                const next = !smartAssist;
                setSmartAssist(next);
                writeSmartAssist(next);
              }}
            >
              Smart Phase Assist: {smartAssist ? "On" : "Off"}
            </button>
            <button
              className={`danger ${forfeitArmed ? "armed" : ""}`}
              disabled={busy || state.status !== "active"}
              onClick={() => {
                if (!forfeitArmed) {
                  setForfeitArmed(true);
                  return;
                }
                act({ action: "forfeit" });
              }}
            >
              {forfeitArmed ? "Confirm forfeit?" : "Forfeit"}
            </button>
          </div>
        </div>
      </div>

      <div className={`chronicle-graveyards${graveyardsOpen ? " is-open" : ""}`}>
        <details open={targetsGraveyard || undefined} onToggle={syncGraveyards}>
          <summary>Your Graveyard ({me.graveyard.length})</summary>
          <div>
            {me.graveyard.map((id, index) => (
              <ChronicleCardView
                key={`${id}-${index}`}
                card={cardsById[id]}
                compact
                selected={targetsGraveyard && graveyardIndex === index}
                onClick={
                  myTurn && targetsGraveyard && legalGraveyardTarget(id)
                    ? () => {
                        setInspect(null);
                        setGraveyardIndex(index);
                      }
                    : () =>
                        setInspect({
                          cardId: id,
                          zoneKey: `me-grave-${index}`,
                        })
                }
              />
            ))}
          </div>
        </details>
        <details onToggle={syncGraveyards}>
          <summary>Opponent Graveyard ({foe.graveyard.length})</summary>
          <div>
            {foe.graveyard.map((id, index) => (
              <ChronicleCardView
                key={`${id}-${index}`}
                card={cardsById[id]}
                compact
                onClick={() =>
                  setInspect({ cardId: id, zoneKey: `foe-grave-${index}` })
                }
              />
            ))}
          </div>
        </details>
      </div>

      <details className="chronicle-log">
        <summary>
          {presentationEvents.length ? "Match timeline" : "Battle log"}
        </summary>
        {presentationEvents.length
          ? presentationEvents
              .slice()
              .reverse()
              .map((event) => (
                <p key={event.id} data-event={event.kind}>
                  <b>T{event.turnNumber}</b>{" "}
                  <span>{chronicleEventCopy(event, cardsById, duelistNames)}{event.details?.map((detail, index) => <small className="chronicle-log-detail" key={index}>{detail}</small>)}</span>
                </p>
              ))
          : state.log
              .slice()
              .reverse()
              .map((line, index) => <p key={index}>{line}</p>)}
        {presentationEvents.length ? (
          <details className="chronicle-log__transcript">
            <summary>Rules transcript</summary>
            {state.log
              .slice()
              .reverse()
              .map((line, index) => (
                <p key={index}>{line}</p>
              ))}
          </details>
        ) : null}
      </details>

      {recapOpen ? <Modal open onClose={() => setRecapOpen(false)} size="lg" title="What happened" className="chronicle-recap-modal">
        <p>Recent actions, newest first. Each result is recorded when the action resolves.</p>
        {recentBeats.slice(-16).reverse().map(beat => <article key={beat.id} className={`chronicle-recap-entry ${beat.tone}`}>
          <header><span>TURN {beat.event.turnNumber} · {beat.actor}</span><b>{beat.title}</b></header>
          <strong>{beat.card?.name ?? beat.title}</strong>
          {beat.explanation ? <p>{beat.explanation}</p> : null}
          <ul>{beat.results.map((result, index) => <li key={index}>{result}</li>)}</ul>
          {beat.card ? <button type="button" onClick={() => { setRecapOpen(false); setZoomedCardId(beat.card!.id); }}>Read card</button> : null}
        </article>)}
      </Modal> : null}

      {reaction ? (
        <div
          className={`chronicle-duelist-cut-in ${reaction.side} ${reaction.kind}`}
          role="status"
          aria-live="polite"
        >
          <ChronicleDuelistAvatar
            name={reaction.name}
            avatar={reaction.side === "me" ? playerAvatar : opponentAvatar}
            opponent={reaction.side === "foe"}
          />
          <span>
            <small>{reaction.kind === "damage" ? "DIRECT HIT" : "RECOVERY"}</small>
            <strong>{reaction.name}</strong>
            <b>
              {reaction.kind === "damage" ? "-" : "+"}
              {reaction.amount.toLocaleString()} HP
            </b>
          </span>
        </div>
      ) : null}

      {showIntro ? (
        <div className="chronicle-splash intro" aria-hidden="true">
          <b>SHOWDOWN</b>
          <span>{state[state.firstPlayer].name} takes the first turn</span>
        </div>
      ) : null}
      {outcome ? (
        <div className={`chronicle-splash outcome ${outcome}`} role="status">
          {(outcome === "victory" ? playerAvatar : outcome === "defeat" ? opponentAvatar : undefined) ? (
            <img
              className="chronicle-splash__face"
              src={outcome === "victory" ? playerAvatar : opponentAvatar}
              alt=""
              draggable={false}
            />
          ) : null}
          <b>
            {outcome === "victory"
              ? "VICTORY"
              : outcome === "defeat"
                ? "DEFEAT"
                : "DRAW"}
          </b>
          <span>
            {outcome === "victory"
              ? `${meName} takes the duel`
              : outcome === "defeat"
                ? `${foeName} takes the duel`
                : "The Chronicle records a stalemate"}
          </span>
        </div>
      ) : null}

      {graveyardView
        ? (() => {
            const pile =
              graveyardView === "me" ? me.graveyard : foe.graveyard;
            // Reviving from your own Graveyard is a real targeting step, so
            // while a jutsu is asking for one the pile doubles as the picker.
            const picking = graveyardView === "me" && myTurn && targetsGraveyard;
            return (
              <Modal
                open
                onClose={() => setGraveyardView(null)}
                size="lg"
                className="chronicle-graveyard-modal"
                title={`${graveyardView === "me" ? "Your" : `${foeName}'s`} Graveyard (${pile.length})`}
              >
                <p className="chronicle-graveyard-modal__hint">
                  {picking
                    ? "Choose a legal card to bring back."
                    : "Every card sent here, in the order it fell. Select one to read it full size."}
                </p>
                {pile.length ? (
                  <div className="chronicle-collection chronicle-graveyard-modal__grid">
                    {pile.map((id, index) => {
                      const card = cardsById[id] ?? getChronicleCard(id);
                      const legal = picking && legalGraveyardTarget(id);
                      return (
                        <button
                          className={`chronicle-card-inspect-trigger ${legal ? "legal-target" : ""}`}
                          key={`${id}-${index}`}
                          type="button"
                          aria-label={
                            legal
                              ? `Choose ${card?.name ?? id}`
                              : `Read ${card?.name ?? id}`
                          }
                          onClick={() => {
                            if (legal) {
                              setInspect(null);
                              setGraveyardIndex(index);
                              setGraveyardView(null);
                              return;
                            }
                            setZoomedCardId(id);
                          }}
                        >
                          <ChronicleCardView card={card} />
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="chronicle-graveyard-modal__empty">
                    Nothing has been sent here yet.
                  </p>
                )}
              </Modal>
            );
          })()
        : null}

      <ChronicleCardInspector
        card={zoomedCard ?? null}
        onClose={() => setZoomedCardId(null)}
      />
    </section>
  );
}
