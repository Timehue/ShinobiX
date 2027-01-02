import { COMBAT_MAX_ROUNDS } from "../../../shared/combat-limits";
import { sharedAvatarFor } from "../lib/shared-avatar";
import { CombatHotkeyButton } from "../components/CombatHotkeys";
import { combatJutsuSlotIds, equipmentHotkey, jutsuHotkey } from "../lib/combat-hotkeys";
import { displayPlayerName } from "../../../shared/player-name";
import { playerLensDiscipline } from "../lib/player-lens-discipline";
import { CombatGridAppearanceControls, CombatGridOutline } from "../components/CombatGridAppearance";
import { useCombatGridAppearance } from "../lib/use-combat-grid-appearance";
import { cardArtBackdrop } from "../lib/card-art-backdrop";
import { combatItemTooltip } from "../lib/combat-item-tooltip";
import { normalizeNarrativeCharacter as normalizeCharacter } from "../lib/normalize-narrative-character";
/* eslint-disable react-hooks/exhaustive-deps, react-hooks/set-state-in-effect */
import { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from "react";
// Compact local command-deck glyphs — one per basic action.
import {
    GiCrossedSwords, GiBootPrints, GiHealing, GiMagicSwirl, GiWaterDrop, GiRun, GiSandsOfTime,
} from "../components/icons/LightweightGameIcons";
import "../styles/battle-skin.css";
import "../styles/pvp-spectator.css";
// CombatSideHud's portrait frame (it is node-tested, so it cannot import CSS).
import "../styles/art-backdrop.css";
import { visiblePoll } from "../lib/poll";
import type { Biome, Screen, WeatherType } from "../types/core";
import type { Character, BattleHistoryEntry } from "../types/character";
import type { GameItem, Jutsu, SavedBloodline } from "../types/combat";
import { JUTSU_MAX_LEVEL } from "../constants/game";
import { CombatRoundTimer } from "../components/CombatRoundTimer";
import { PvpBattleChatForm } from "../components/PvpBattleChatForm";
import { readBattleChat, readBattleSpectators, type BattleChatMsg, type SpectatorEntry } from "../lib/pvp-battle-feed";
import { PVP_PREFIGHT_COUNTDOWN_SECONDS, PVP_TURN_MS, pvpTurnDeadlineAt } from "../../../shared/pvp-turn";
import { serverNow } from "../lib/server-clock";
import { CombatSideHud } from "../components/CombatSideHud";
import { GameArtIcon } from "../components/GameArtIcon";
import roleAssassinPortrait from "../assets/roles/role-assassin.webp";
import { FighterHpBadge } from "../components/FighterHpBadge";
import { BattlefieldActor } from "../components/BattlefieldActor";
import { playerBattleFallback, generatedFighterModel } from "../lib/battlefield-fighter-art";
import { battlefieldFacingTowardNearest, battlefieldSpriteHeadroom } from "../lib/battlefield-sprite";
import { useBattlefieldModelSprite } from "../lib/use-battlefield-model-sprite";
import { JutsuEffectCards } from "../components/JutsuEffectCards";
import { BattleTabBar } from "../components/BattleTabBar";
import {
    CombatActionTray,
    CombatApPanel,
    CombatBoardStage,
    CombatCommandBar,
    CombatEnvironmentStrip,
    CombatHudHeader,
    CombatHudLayout,
    CombatHudMain,
    PlainCombatBattleLog,
} from "../components/CombatHudLayout";
import { CombatInstance } from "../components/CombatInstance";
import { ShinobiCombatShell } from "../components/ShinobiCombatShell";
import { CombatJutsuMeta } from "../components/CombatJutsuMeta";
import { CombatDetailPortal } from "../components/CombatDetailPortal";
import { activeBarrierTilesForDisplay, combatActionAvailability, pvpCombatWardKey } from "../lib/combat-action-display";
import { biomeLabel, terrainEffects, weatherEffects } from "../data/world";
import { starterItemArtworkFor } from "../data/starter-items";
import { resolveItemArtwork } from "../lib/items";
import { weatherFromElements } from "../../../shared/sector-weather";
import { battleMastery, battlePower } from "../lib/battle-jutsu-display";
import { normalizeEquipmentSlot } from "../lib/equipment";
import { weaponEffectDisplayValue } from "../lib/weapon-effect-display";
import { hasAffordablePvpPaidAction } from "../lib/pvp-action-affordability";
import { normalizeJutsu } from "../lib/jutsu";
import { jutsuDetailDescription, jutsuTargetingLabel } from "../lib/jutsu-effects";
import { isBuffTileJutsu, normalizeTagName, tagMatchesName, pvpAffectsOpponent } from "../lib/tags";
import {
    PVP_RECONNECT_BADGE_GRACE_MS,
    PVP_STREAM_HEALTHY_AFTER_MS,
    PVP_STREAM_SILENCE_LIMIT_MS,
    pvpStreamHandoffDelayMs,
    pvpStreamRetryDelayMs,
} from "../lib/pvp-stream-transport";
import { buildActionsFromPvpLog, makeBattleEntry } from "../lib/battle-log-history";
import { useBoardScale } from "../lib/use-board-scale";
import { useBattleTabs } from "../lib/use-battle-tabs";
import { hexLineTiles } from "../lib/hex-path";
import { jutsuImpactPreviewTiles } from "../lib/jutsu-impact-preview";
import { prefersLiteCombatFx, prefersReducedMotion } from "../lib/device-tier";
import { safeCombatVfxSpec, combatVfxAnchorKey, dedupeCombatVfx, type CombatVfxSpec } from "../lib/combat-vfx";
import { combatVfxAssetFor } from "../lib/combat-vfx-assets";
import { CombatWeatherLayer } from "../components/CombatWeatherLayer";
import { findBattlefieldActor, playBattlefieldReaction } from "../lib/battlefield-reactions";
import { useImpactHealth } from "../lib/use-impact-health";
import { aimCast, physicalStrike, pvpCastSource } from "../lib/battlefield-cues";
import { ARENA_IMPACT_LAG_MS, ARENA_KO_HOLD_MS, combatHitFloatLane, hitLabelX, reactionDirection, reactionForHit } from "../lib/combat-presentation";
import {
    type PvpGroundEffectState,
    type PvpSessionState
} from "../App";
import { registerArenaFight, removeArenaFight, type ArenaSpectatorFight } from "../lib/world-state";
import type { PvpWinBaseSummary } from "../lib/progression";
import {
    beginPvpRewardCompletion,
    completePvpRewardCompletion,
    postPvpRewardCompletionAck,
    postPvpRewardClaim,
    pvpRewardImpactLines,
    pvpRewardSettlementNotice,
    shouldRunPvpRewardCompletion,
    type PvpRewardClaimConfirmed,
    type PvpRewardCompletionStorage,
    type PvpRewardContinuationContext,
} from "../lib/pvp-reward-claim";
import { settlementDeadlineMs } from "../lib/pvp-settlement-deadline";
import {
    abortableDelay,
    createPvpContinuationFence,
    decidePvpSessionRevision,
    fetchInitialPvpProjection,
    parsePvpSessionProjection,
    pvpMoveIntent,
    pvpRuntimeScopeKey,
    splitPvpMoveResponse,
    type PendingPvpMove,
} from "../lib/pvp-session-runtime";
import { recordServerConfirmedPlayEvent } from "../lib/google-play-games";
import { fetchPendingPvpRecovery } from "../lib/pvp-pending-fetch";
import { earnedStatPoints } from "../lib/stats";
import { useSocialLock } from "../lib/account-status";
import { fetchBountyReceipt, type BountyReceipt } from "../lib/pvp-bounty";
import { PvpBattleResultPanel, type PvpBattleOutcome } from "../components/PvpBattleResultPanel";
import { canCancelUnstartedPvpDuel, isCancelledUnstartedPvpDuel, isPvpNoShowForfeit } from "../../../shared/pvp-cancellation";
import { BASIC_CLEAR_RANGE } from "../../../shared/combat-basic-actions";
import { jutsuArtSrc } from "../lib/jutsu-art";

// Avatar travel animation. A fighter's marker steps through each hex on the line
// between its old and new cell (PATH_STEP_MS apart) and CSS-glides each hop, so
// Move / Dash / Flicker / Push / Pull read as crossing the board rather than
// teleporting. The glide is a touch longer than the step so hops overlap into a
// smooth continuous walk.
const PATH_STEP_MS = 130;
const ORB_PATH_TRANSITION = "left 180ms linear, top 180ms linear";
const PVP_MAX_ACTIONS = 5;
const PVP_REWARD_CLAIM_TIMEOUT_MS = 12_000;
// A Player Ranked terminal claim settles two rating saves, then its durable
// ranked-progression receipts. It is materially longer than an ordinary PvP
// claim, especially on mobile connections. Do not abort a healthy server
// transaction after the generic twelve-second request budget and turn a
// completed match into a manual retry loop.
const PLAYER_RANKED_REWARD_CLAIM_TIMEOUT_MS = 45_000;
/**
 * Ceiling on the whole completion phase (settlement callbacks + the ACK).
 *
 * Each stage gets its own PVP_REWARD_CLAIM_TIMEOUT_MS so a slow-but-progressing
 * settle is not punished for the sum of its parts — but four stages at 12s each
 * would leave a genuinely wedged completion sitting on "claiming" for ~48s with
 * exit disabled. Whichever limit is hit first wins, so healthy slow settles pass
 * and a hung one still surfaces Retry inside half a minute.
 */
const PVP_REWARD_COMPLETION_CEILING_MS = 30_000;

// XP retired: the HUD "power" dossier stat is total earned stat points
// (allocated above base + any unspent pool the combat snapshot carries).
function pvpEarnedPoints(character: unknown): number | undefined {
    if (!character || typeof character !== "object") return undefined;
    return earnedStatPoints(character as Pick<Character, "stats" | "unspentStats">);
}

/**
 * Tween a fighter's *displayed* tile from its previous cell to `targetPos` along
 * the hex line, returning the cell to draw the avatar at this frame. The real
 * (session) position still drives targeting/highlights — only the avatar marker
 * lags behind to animate the trip. `targetPos < 0` means "no session yet" (hold).
 * The first real value seeds without animating, and an oversized jump (state
 * resync / reconnect) snaps instead of crawling across the grid.
 */
function useWaypointPos(targetPos: number, width: number, height: number): number {
    const [displayPos, setDisplayPos] = useState(targetPos);
    const prevRef = useRef(targetPos);
    const seededRef = useRef(false);
    const timersRef = useRef<number[]>([]);
    useEffect(() => {
        timersRef.current.forEach(id => clearTimeout(id));
        timersRef.current = [];
        const to = targetPos;
        if (to < 0) return;
        if (!seededRef.current) { seededRef.current = true; prevRef.current = to; setDisplayPos(to); return; }
        const from = prevRef.current;
        prevRef.current = to;
        if (from < 0 || from === to) { setDisplayPos(to); return; }
        const path = hexLineTiles(from, to, width, height);
        if (path.length > 8) { setDisplayPos(to); return; }   // big resync — don't crawl
        path.slice(1).forEach((p, idx) => {                   // path[0] === from (already shown)
            timersRef.current.push(window.setTimeout(() => setDisplayPos(p), idx * PATH_STEP_MS));
        });
        return () => { timersRef.current.forEach(id => clearTimeout(id)); timersRef.current = []; };
    }, [targetPos, width, height]);
    return displayPos;
}

// Grid constants — exact match to arena. Module scope so the geometry helpers
// below can be defined ONCE for the module instead of being re-created on every
// render of the battle screen.
const gridWidth = 12;
const gridHeight = 10;
const HEX_W = 72;
const HEX_H = 42;
const X_STEP = HEX_W * 0.75;
const Y_STEP = HEX_H * 0.92;
const ORB = 52;
const GRID_LAYER_W = (gridWidth - 1) * X_STEP + HEX_W;
const GRID_LAYER_H = (gridHeight - 1) * Y_STEP + HEX_H * 1.5;

// Grid helpers — exact match to arena. Pure functions of a tile index, hoisted to
// module scope so they have STABLE identity across renders; a per-render
// redefinition defeats any memo or child component that closes over them.
function pvpXY(pos: number) { return { x: pos % gridWidth, y: Math.floor(pos / gridWidth) }; }
function pvpPosFromXY(x: number, y: number): number {
    if (x < 0 || x >= gridWidth || y < 0 || y >= gridHeight) return -1;
    return y * gridWidth + x;
}
function pvpAxial(pos: number) { const { x, y } = pvpXY(pos); return { q: x, r: y - ((x - (x & 1)) / 2) }; }
function pvpDist(a: number, b: number): number {
    const A = pvpAxial(a); const B = pvpAxial(b);
    return (Math.abs(A.q - B.q) + Math.abs(A.q + A.r - B.q - B.r) + Math.abs(A.r - B.r)) / 2;
}
function pvpHexNeighbors(pos: number): number[] {
    const { x, y } = pvpXY(pos);
    const even = x % 2 === 0;
    const deltas = even
        ? [[1,0],[1,-1],[0,-1],[-1,-1],[-1,0],[0,1]]
        : [[1,1],[1,0],[0,-1],[-1,0],[-1,1],[0,1]];
    return deltas.map(([dx, dy]) => pvpPosFromXY(x + dx!, y + dy!)).filter(n => n >= 0);
}
function pvpTileCenter(pos: number) {
    const { x, y } = pvpXY(pos);
    return {
        x: x * X_STEP + HEX_W / 2,
        y: y * Y_STEP + (x % 2 === 1 ? HEX_H / 2 : 0) + HEX_H / 2,
    };
}

// Idle chat/spectator polls re-fetch an identical payload every few seconds.
// Returning the PREVIOUS array when nothing changed lets React bail out of the
// re-render entirely (same reference), so an idle battle stops re-rendering the
// board. Deep-compares via JSON, so a genuine update is never dropped.
function sameListJson(a: unknown[], b: unknown[]): boolean {
    return a.length === b.length && JSON.stringify(a) === JSON.stringify(b);
}

export function PvpBattleScreen({
    character,
    accountSessionEpoch,
    isAccountSessionCurrent = () => true,
    battleId,
    role,
    setScreen,
    equippedJutsu,
    equippedItems,
    currentBiome,
    currentWeather,
    currentSector,
    sharedImages,
    savedBloodlines,
    seedSession,
    isSpar = false,
    battleMode = "standard",
    spectatorOrigin = false,
    practiceSlotRef,
    onWin,
    onLoss,
    onCompletionConfirmed,
    onRankedSessionConfirmed,
    onRoadSessionConfirmed,
    onExit,
    returnTarget = "battleArena",
    returnLabel = "Return to Arena",
    onRecordBattle,
    onRewardClaim,
}: {
    character: Character;
    /** App-owned login/save epoch; changes even when the same account reauthenticates. */
    accountSessionEpoch: number;
    /** Render-synchronous parent fence checked again before local completion + ACK. */
    isAccountSessionCurrent?: () => boolean;
    battleId: string;
    role: "p1" | "p2";
    setScreen: (s: Screen) => void;
    equippedJutsu: Jutsu[];
    equippedItems: GameItem[];
    currentBiome: Biome;
    currentWeather: WeatherType;
    currentSector: number;
    sharedImages: Record<string, string>;
    savedBloodlines?: SavedBloodline[];
    // Pre-fetched session payload supplied by the call site that just
    // created the fight. When present and matching battleId, the grid
    // renders on first paint and the initial GET in the fetch-loop
    // useEffect below short-circuits. Refresh / resume paths leave this
    // null so the GET still runs.
    seedSession?: PvpSessionState | null;
    isSpar?: boolean;
    battleMode?: string;
    /** The viewer deliberately opened this session from a spectator entry point. */
    spectatorOrigin?: boolean;
    practiceSlotRef?: (element: HTMLDivElement | null) => void;
    onWin?: (opponentName: string, opponent?: Character, serverRating?: { field: string; value: number; delta: number }, serverBase?: PvpWinBaseSummary, claim?: PvpRewardClaimConfirmed, context?: PvpRewardContinuationContext) => BountyReceipt | null | void | Promise<BountyReceipt | null | void>;
    onLoss?: (opponent?: Character, serverRating?: { field: string; value: number; delta: number }, claim?: PvpRewardClaimConfirmed, context?: PvpRewardContinuationContext) => void | Promise<void>;
    /** Adopt the claim's versioned snapshot/progression on both first response and replay. */
    onRewardClaim?: (claim: PvpRewardClaimConfirmed, context?: PvpRewardContinuationContext) => void | Promise<void>;
    /** Fires only after durable App continuations and the server ACK confirm. */
    onCompletionConfirmed?: () => void;
    /** Repair old/missing browser return context from the sealed session. */
    onRankedSessionConfirmed?: () => void;
    onRoadSessionConfirmed?: () => void;
    onExit?: (target: Screen) => void;
    /** Exact origin to restore after the settled result is acknowledged. */
    returnTarget?: Screen;
    returnLabel?: string;
    onRecordBattle?: (entry: BattleHistoryEntry, continuation: PvpRewardContinuationContext) => Promise<void>;
}) {
    // Grid constants (gridWidth/gridHeight/HEX_*/X_STEP/Y_STEP/ORB/GRID_LAYER_*)
    // are defined once at module scope above — in scope here.

    // Lazy initializer covers the case where the parent already has the
    // seed in state at mount time (e.g. accept-challenge flow that awaits
    // the POST before navigating). The optimistic-navigation flow mounts
    // before the POST resolves, so the seedSyncRef effect below also
    // handles the seed arriving via a later re-render.
    const [session, setSession] = useState<PvpSessionState | null>(() => {
        if (!seedSession) return null;
        const parsed = parsePvpSessionProjection(seedSession, battleId);
        return parsed.kind === "session" ? parsed.session : null;
    });
    const wasFighterRef = useRef(!!session && [session.p1.name, session.p2.name]
        .some(name => name.trim().toLowerCase() === character.name.trim().toLowerCase()));
    const terminalFightRemovedRef = useRef(false);
    const serverPlayerRanked = session?.playerRankedAuthorityVersion === 2 || session?.ranked === true;
    useEffect(() => {
        if (serverPlayerRanked && !spectatorOrigin && isAccountSessionCurrent()) onRankedSessionConfirmed?.();
    }, [serverPlayerRanked, spectatorOrigin, onRankedSessionConfirmed, isAccountSessionCurrent]);
    useEffect(() => {
        if (session?.firstPactRoad && !spectatorOrigin && isAccountSessionCurrent()) onRoadSessionConfirmed?.();
    }, [session?.firstPactRoad, spectatorOrigin, onRoadSessionConfirmed, isAccountSessionCurrent]);
    // Items are live for real fighters in casual PvP (consumable authority v2:
    // the server seals the budget from the save and deducts at settlement).
    // They stay off only for a v1 session still in flight from before the
    // switch, where the server refuses the spend. Ranked Format seals the
    // same fixed neutral kit and per-battle charges for everyone, so its
    // consumables and kunai are fair and deliberately usable.
    const realPvpItemsDisabled = (session?.pvpConsumableAuthorityVersion === 1
        && session.realFighters?.[role] === true);
    // Recovery can restore a server battle without its browser context. Keep
    // reward and result presentation tied to the sealed session purpose.
    const serverProgressionMatch = session?.progressionAuthorityVersion === 1
        || session?.baseRewards === true
        || session?.rewardAuthority === "ranked"
        || session?.rewardAuthority === "world"
        || session?.rewardAuthority === "clan-war";
    const effectiveIsSpar = isSpar && !serverPlayerRanked && !serverProgressionMatch;
    const effectiveBattleMode = serverPlayerRanked ? "ranked" : battleMode;
    const livePvpStatsBattleRef = useRef<string | null>(session?.status !== "done" && session ? battleId : null);
    const pvpStatsReportedRef = useRef(new Set<string>());
    useEffect(() => {
        if (!session || session.status !== "done") {
            if (session) livePvpStatsBattleRef.current = battleId;
            return;
        }
        if (spectatorOrigin || effectiveIsSpar || livePvpStatsBattleRef.current !== battleId
            || pvpStatsReportedRef.current.has(battleId)) return;
        const result = session.winner === "draw"
            ? "draw"
            : session.winner === role
                ? "win"
                : session.winner
                    ? "loss"
                    : null;
        if (!result) return;
        pvpStatsReportedRef.current.add(battleId);
        // This transition comes from the live server session projection. The
        // result property makes the event useful for competitive engagement.
        void recordServerConfirmedPlayEvent("pvp_match_completed", { result });
    }, [session?.status, session?.winner, battleId, role, spectatorOrigin, effectiveIsSpar]);
    // "reconnecting" shows a pill instead of a silently frozen board. It is
    // raised through markStreamReconnecting, which waits
    // PVP_RECONNECT_BADGE_GRACE_MS first: a gap the stream closes inside that
    // window (a planned server handoff, a one-off blip) never flashes the pill,
    // and moves never wait on the stream anyway. Going offline, and a session
    // the server reports unavailable, still raise it at once.
    const [connectionState, setConnectionState] = useState<"connected" | "reconnecting">("connected");
    const reconnectBadgeTimerRef = useRef<number | null>(null);
    const markStreamConnected = useCallback(() => {
        if (reconnectBadgeTimerRef.current !== null) {
            window.clearTimeout(reconnectBadgeTimerRef.current);
            reconnectBadgeTimerRef.current = null;
        }
        setConnectionState("connected");
    }, []);
    const markStreamReconnecting = useCallback(() => {
        if (reconnectBadgeTimerRef.current !== null) return;
        reconnectBadgeTimerRef.current = window.setTimeout(() => {
            reconnectBadgeTimerRef.current = null;
            setConnectionState("reconnecting");
        }, PVP_RECONNECT_BADGE_GRACE_MS);
    }, []);
    useEffect(() => () => {
        if (reconnectBadgeTimerRef.current !== null) window.clearTimeout(reconnectBadgeTimerRef.current);
    }, []);
    // Tracks the battleId we've already seeded so a later stream/move
    // update on the same fight doesn't get clobbered by a re-apply of the
    // (now-stale) initial seed.
    const seededBattleIdRef = useRef<string | null>(session ? battleId : null);
    useEffect(() => {
        if (!seedSession) return;
        const parsed = parsePvpSessionProjection(seedSession, battleId);
        if (parsed.kind !== "session") return;
        if (seededBattleIdRef.current === battleId) return;
        seededBattleIdRef.current = battleId;
        setSession(current => acceptRevision(current, parsed.session));
        // A stable create can finish after the initial bounded GET exhausted.
        // The late authoritative seed must restart transports, not merely paint
        // a board whose earlier fetch effect already stopped.
        setSessionLoadFailure("");
        setSessionExitCheck("unchecked");
        markStreamReconnecting();
        setSessionRetryKey(key => key + 1);
    }, [seedSession, battleId, markStreamReconnecting]);
    const [submitting, setSubmitting] = useState(false);
    const submitInFlightRef = useRef<AbortController | null>(null);
    const visibleSession = useRef(session);
    useLayoutEffect(() => { visibleSession.current = session; }, [session]);
    // A timed-out POST may still commit on the server. Keep its token for an
    // exact retry against the same session revision so it cannot spend twice.
    const pendingMoveRef = useRef<PendingPvpMove | null>(null);
    const [selectedActionId, setSelectedActionId] = useState<"move" | "basicHeal" | "cleanse" | "clear" | undefined>(undefined);
    const [pendingJutsuId, setPendingJutsuId] = useState("");
    const [pendingJutsuDirect, setPendingJutsuDirect] = useState<Jutsu | null>(null);
    const [pendingBasicAttack, setPendingBasicAttack] = useState(false);
    const [pendingWeaponId, setPendingWeaponId] = useState("");
    useEffect(() => {
        setSelectedActionId(undefined); setPendingBasicAttack(false); setPendingWeaponId("");
        setPendingJutsuId(""); setPendingJutsuDirect(null);
    }, [battleId, session?.activePlayer, session?.round, session?.status]);
    const gridAppearance = useCombatGridAppearance(
        session?.biome && terrainEffects[session.biome] ? session.biome : currentBiome,
        Boolean(selectedActionId || pendingJutsuId || pendingJutsuDirect || pendingBasicAttack || pendingWeaponId),
    );
    const [inspectedJutsuId, setInspectedJutsuId] = useState("");
    const [moveIssue, setMoveIssue] = useState<{ revision: number; message: string; join?: boolean } | null>(null);
    const moveFeedback = moveIssue && moveIssue.revision === session?.stateRevision ? moveIssue.message : "";
    // Mobile Actions|Battle Log tabs (+ unread badge on the log). Desktop shows both.
    // Memoized: a fresh array on every render while a warning shows made the
    // memoized battle log regroup the whole log on each re-render.
    const sessionLog = session?.log;
    const battleLogLines = useMemo(() => (sessionLog && moveFeedback
        ? [...sessionLog, `Warning: ${moveFeedback}`]
        : (sessionLog ?? [])), [sessionLog, moveFeedback]);
    const battleTabs = useBattleTabs(battleLogLines.length);
    const [inspectedWeaponId, setInspectedWeaponId] = useState("");
    const [hoveredPvpTile, setHoveredPvpTile] = useState<number | null>(null);
    // Auto-fit board scale + manual zoom — shared hook (see lib/use-board-scale).
    const { battlefieldRef, battlefieldCallbackRef, boardContainerSize, effectiveScale } = useBoardScale(GRID_LAYER_W, GRID_LAYER_H);
    const [pvpRoundTimerKey, setPvpRoundTimerKey] = useState(0);
    // When the round timer hits 0 we queue an auto-wait. If the player has
    // an action in flight at that moment (submitting === true), the wait
    // can't fire immediately — a separate effect watches `submitting` and
    // fires the queued wait once it clears. Without this, the timer would
    // hit 0, clearInterval, the wait would silently bail, and the player's
    // turn would never end.
    const [pvpPendingAutoWait, setPvpPendingAutoWait] = useState(false);
    const [pvpPrefightCountdown, setPvpPrefightCountdown] = useState<number | null>(null);
    const [pvpPrefightFirstActor, setPvpPrefightFirstActor] = useState<"p1" | "p2" | null>(null);
    // Connection state for the live-update channel (Realtime → SSE → poll
    // fallback chain). "connected" stays in place during normal play;
    // An established stream can stay silent when the browser loses network,
    // so transport callbacks alone may leave the board looking connected.
    const [browserOffline, setBrowserOffline] = useState(() => typeof navigator !== "undefined" && !navigator.onLine);
    useEffect(() => {
        const offline = () => {
            setBrowserOffline(true);
            setConnectionState("reconnecting");
        };
        const online = () => {
            setBrowserOffline(false);
            markStreamReconnecting();
            // Re-read the server and rebuild the stream after a lost link.
            setSessionRetryKey(key => key + 1);
        };
        window.addEventListener("offline", offline);
        window.addEventListener("online", online);
        return () => {
            window.removeEventListener("offline", offline);
            window.removeEventListener("online", online);
        };
    }, [markStreamReconnecting]);
    // Weak phones / desktops skip the dash-trail flourish (the only animation-heavy
    // PvP cosmetic); the floating ±damage numbers below are kept as the impact cue.
    const liteFx = prefersLiteCombatFx();
    const [pvpMotionFx, setPvpMotionFx] = useState<PvpMotionFx[]>([]);
    const pvpSessionFirstLoadRef = useRef(false);
    const pvpRewardRef = useRef(false);
    const rewardClaimAbortRef = useRef<AbortController | null>(null);
    const exitCheckAbortRef = useRef<AbortController | null>(null);
    const [pvpRewardClaimState, setPvpRewardClaimState] = useState<"idle" | "claiming" | "failed" | "confirmed">("idle");
    const [pvpRewardClaimError, setPvpRewardClaimError] = useState("");
    const [pvpRewardNotice, setPvpRewardNotice] = useState("");
    const [pvpNpcPayReason, setPvpNpcPayReason] = useState("");
    const [pvpImpactLines, setPvpImpactLines] = useState<string[]>([]);
    const [showResultPanel, setShowResultPanel] = useState(true);
    const [sessionLoadFailure, setSessionLoadFailure] = useState("");
    const [sessionRetryKey, setSessionRetryKey] = useState(0);
    const [sessionExitCheck, setSessionExitCheck] = useState<"unchecked" | "checking" | "safe">("unchecked");
    const revisionConflictRetryRef = useRef(false);
    const previousPvpPositionsRef = useRef<{ p1: number; p2: number } | null>(null);
    // Live HP-delta floating numbers (RTX-1): make an opponent's offense legible
    // in real time instead of only as a silently-dropping HP bar.
    const [pvpHitFx, setPvpHitFx] = useState<PvpHitFx[]>([]);
    const [pvpCombatVfx, setPvpCombatVfx] = useState<PvpCombatVfx[]>([]);
    const previousPvpHpRef = useRef<{ p1: number; p2: number } | null>(null);
    // Last server fx batch already rendered (see the hit-fx effect). `undefined`
    // until the first session is observed, so a reload / spectator join never
    // replays the latest batch.
    const lastFxSeqRef = useRef<number | undefined>(undefined);
    const lastVfxSeqRef = useRef<number | undefined>(undefined);
    const previousVfxTurnRef = useRef<"p1" | "p2" | undefined>(undefined);
    // Presentation-only timers (the impact lag before a flinch, the KO hold) —
    // cleared on unmount so nothing outlives the fight. The grid ref lets the
    // reaction layer find an actor anchor without any React state.
    const presentationTimersRef = useRef<number[]>([]);
    const { holdHealth, visibleHp } = useImpactHealth(battleId);
    const gridLayerRef = useRef<HTMLDivElement | null>(null);
    const armPresentationTimer = (fn: () => void, ms: number): number => {
        const id = window.setTimeout(fn, ms);
        presentationTimersRef.current.push(id);
        return id;
    };
    useEffect(() => () => {
        for (const id of presentationTimersRef.current) window.clearTimeout(id);
        presentationTimersRef.current = [];
    }, []);
    // KO hold: once a fight we watched ends, the final blow gets its beat (the
    // number, the sag) before the result panel covers the board. A fight that is
    // already over when the session first loads shows the panel at once.
    // Settlement and the reward claim key off `session.status` and are not held.
    const [resultRevealed, setResultRevealed] = useState(false);
    const watchedActiveRef = useRef(false);
    const pvpCastRef = useRef<{ vfx: number; fx?: number; impact: number } | undefined>(undefined);
    // One snapshot can carry both streams. A later tick cannot inherit
    // travel time from an earlier cast, even when its target is the same.
    const pvpImpactDelay = () => {
        const pending = pvpCastRef.current;
        return pending && pending.vfx === session?.vfxSeq && pending.fx === session?.fxSeq ? pending.impact : 0;
    };

    const runtimeScopeKey = pvpRuntimeScopeKey(character.name, accountSessionEpoch, battleId, role);
    const continuationFenceRef = useRef(createPvpContinuationFence());
    useLayoutEffect(() => {
        continuationFenceRef.current.activate(runtimeScopeKey);
        return () => {
            rewardClaimAbortRef.current?.abort();
            rewardClaimAbortRef.current = null;
            exitCheckAbortRef.current?.abort();
            exitCheckAbortRef.current = null;
            pvpRewardRef.current = false;
            submitInFlightRef.current?.abort();
            submitInFlightRef.current = null;
            pendingMoveRef.current = null;
            continuationFenceRef.current.invalidate();
        };
    }, [runtimeScopeKey]);

    function markSessionUnavailable(message: string, isCurrent: () => boolean): void {
        if (!isCurrent()) return;
        if (message === "This ranked battle ended as a no-contest."
            && wasFighterRef.current && !terminalFightRemovedRef.current) {
            terminalFightRemovedRef.current = true;
            removeArenaFight(`pvp-${battleId}`);
        }
        setSession(null);
        setSessionLoadFailure(message);
        setConnectionState("reconnecting");
    }

    function acceptRevision(current: PvpSessionState | null, incoming: PvpSessionState) {
        const decision = decidePvpSessionRevision(current, incoming);
        if (decision === "accept") {
            revisionConflictRetryRef.current = false;
            return incoming;
        }
        if (decision === "conflict" && !revisionConflictRetryRef.current) {
            revisionConflictRetryRef.current = true;
            queueMicrotask(() => setSessionRetryKey(key => key + 1));
        }
        return current;
    }

    function applySessionProjection(raw: unknown, isCurrent: () => boolean) {
        const parsed = parsePvpSessionProjection(raw, battleId);
        if (!isCurrent()) return parsed;
        if (parsed.kind === "terminal") {
            markSessionUnavailable(parsed.message, isCurrent);
            return parsed;
        }
        if (parsed.kind === "session") {
            if ([parsed.session.p1.name, parsed.session.p2.name]
                .some(name => name.trim().toLowerCase() === character.name.trim().toLowerCase())) wasFighterRef.current = true;
            setSession(current => acceptRevision(current, parsed.session));
        }
        return parsed;
    }

    async function verifyPendingSessionBeforeExit(): Promise<void> {
        const internalScopeIsCurrent = continuationFenceRef.current.capture();
        const isCurrentScope = () => internalScopeIsCurrent() && isAccountSessionCurrent();
        exitCheckAbortRef.current?.abort();
        const exitAbort = new AbortController();
        exitCheckAbortRef.current = exitAbort;
        setSessionExitCheck("checking");
        try {
            const pending = await fetchPendingPvpRecovery(fetch, character.name, {
                signal: AbortSignal.any([exitAbort.signal, AbortSignal.timeout(8_000)]),
            });
            if (!isCurrentScope()) return;
            if (!pending) {
                // The authenticated server index proved this account has no
                // live or incomplete PvP obligation. Only now is destructive
                // navigation allowed from the unavailable-session screen.
                setSessionExitCheck("safe");
                return;
            }
            if (pending.battleId !== battleId || pending.role !== role) {
                setSessionExitCheck("unchecked");
                setSessionLoadFailure("Another PvP battle on this account is still being recorded. Reopen that battle before leaving.");
                return;
            }
            setSession(current => acceptRevision(current, pending.session));
            setSessionLoadFailure("");
            markStreamConnected();
            setSessionExitCheck("unchecked");
            // Restart live transports after the earlier terminal/failure path
            // stopped them; the recovered authoritative row remains visible.
            setSessionRetryKey(value => value + 1);
        } catch {
            if (!isCurrentScope()) return;
            setSessionExitCheck("unchecked");
            setSessionLoadFailure("Could not verify the pending battle yet. Retry when the connection returns.");
        } finally {
            if (exitCheckAbortRef.current === exitAbort) exitCheckAbortRef.current = null;
        }
    }

    const exitBattle = (target: Screen) => {
        const watching = spectatorOrigin || (!!session
            && ![session.p1.name, session.p2.name].some(name => name.trim().toLowerCase() === character.name.trim().toLowerCase()));
        if (watching) {
            void fetch(`/api/pvp/spectate?id=${encodeURIComponent(battleId)}`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name: character.name, action: "leave" }),
            }).catch(() => {});
        }
        if (onExit) onExit(target);
        else setScreen(target);
    };

    // Grid helpers (pvpXY / pvpPosFromXY / pvpAxial / pvpDist / pvpHexNeighbors /
    // pvpTileCenter) are defined once at module scope above — in scope here.

    // Board scale, zoom, and the battlefield callback-ref are now provided by
    // the shared useBoardScale hook destructured above.

    useEffect(() => {
        let active = true;
        const internalScopeIsCurrent = continuationFenceRef.current.capture();
        const isCurrentScope = () => internalScopeIsCurrent() && isAccountSessionCurrent();
        const transportAbort = new AbortController();
        const parsedSeed = seedSession ? parsePvpSessionProjection(seedSession, battleId) : null;
        let hasLoadedSession = parsedSeed?.kind === "session";
        let receivedVerdict = false;
        let streamFailures = 0;
        let es: EventSource | null = null;
        let pollTimer: number | null = null;
        // Liveness: when the open stream last delivered anything (session or
        // ping). A half-open connection stays OPEN and silent forever, and
        // with Realtime gone nothing else would notice.
        let lastStreamEventAt = 0;
        let healthyTimer: number | null = null;
        // Set when the stream gave up before any session loaded; a later
        // successful GET restarts it instead of leaving the board frozen.
        let streamGaveUp = false;
        const MAX_MISSING_SESSION_ATTEMPTS = 5;
        setSessionLoadFailure("");
        setSessionExitCheck("unchecked");

        const silenceWatch = window.setInterval(() => {
            if (!active || !es || lastStreamEventAt === 0) return;
            if (Date.now() - lastStreamEventAt > PVP_STREAM_SILENCE_LIMIT_MS) reopenStream();
        }, 5_000);

        function clearHealthyTimer(): void {
            if (healthyTimer !== null) { window.clearTimeout(healthyTimer); healthyTimer = null; }
        }

        function stopLiveTransports(): void {
            active = false;
            transportAbort.abort();
            window.clearInterval(silenceWatch);
            clearHealthyTimer();
            if (es) { try { es.close(); } catch { /* noop */ } es = null; }
            if (pollTimer !== null) { window.clearTimeout(pollTimer); pollTimer = null; }
        }

        // A planned cut, not a failure (a server `reconnect`, or a stream gone
        // silent): reopen almost at once, spread a little so a whole server's
        // viewers don't land together, without counting a failure. The badge
        // only shows if the new stream is not up within the grace window.
        function reopenStream(): void {
            if (es) { try { es.close(); } catch { /* noop */ } es = null; }
            clearHealthyTimer();
            lastStreamEventAt = 0;
            if (!active) return;
            markStreamReconnecting();
            if (pollTimer !== null) window.clearTimeout(pollTimer);
            pollTimer = window.setTimeout(() => {
                pollTimer = null;
                if (active) startStream();
            }, pvpStreamHandoffDelayMs());
        }

        function endSession(message: string): void {
            markSessionUnavailable(message, isCurrentScope);
            stopLiveTransports();
        }

        function acceptSession(raw: unknown): PvpSessionState | null {
            const parsed = applySessionProjection(raw, isCurrentScope);
            if (parsed.kind === "terminal") {
                stopLiveTransports();
                return null;
            }
            if (parsed.kind !== "session") return null;
            hasLoadedSession = true;
            if (parsed.session.status === "done") receivedVerdict = true;
            if (active && isCurrentScope()) {
                setSessionLoadFailure("");
            }
            // The stream gave up before any session existed (an unseeded
            // spectator, a slow create); the GET has now proved the battle is
            // live, so bring the push stream back rather than a frozen board.
            if (streamGaveUp && active && !es && pollTimer === null && parsed.session.status === "active") {
                streamGaveUp = false;
                streamFailures = 0;
                startStream();
            }
            return parsed.session;
        }

        // Tier 0 fetch: one authoritative GET alongside the stream, which also
        // sends the full session the moment it opens. Without either the screen
        // would render blank until the first move.
        const readProjection = (attempts: number) => fetchInitialPvpProjection({
            battleId,
            fetchSession: (input, init) => fetch(input, init),
            signal: transportAbort.signal,
            isActive: () => active && isCurrentScope(),
            attempts,
        });
        const initialRead = readProjection(MAX_MISSING_SESSION_ATTEMPTS);
        let streamHasFrame = false;
        async function fetchInitial(): Promise<PvpSessionState | null> {
            const initial = await initialRead;
            if (!active || !isCurrentScope() || initial.kind === "aborted") return null;
            if (streamHasFrame && (initial.kind === "missing"
                || (initial.kind === "unavailable" && initial.seedMayRemainVisible))) return null;
            if (initial.kind === "session") return acceptSession(initial.session);
            if (initial.kind === "terminal" || initial.kind === "missing") {
                endSession(initial.message);
                return null;
            }
            if (!initial.seedMayRemainVisible || !hasLoadedSession) {
                endSession(initial.message);
            } else if (active && isCurrentScope()) {
                // A transient authority outage may keep the already-validated
                // seed visible, but it is explicitly degraded until live GET or
                // push traffic resumes.
                markStreamReconnecting();
            }
            return null;
        }

        // Long-poll fallback used when the stream is unavailable (a browser
        // without EventSource, or the stream could not be constructed).
        async function pollFallback() {
            // The initial lookup owns publication retries. A parallel poll
            // could otherwise close a brand-new battle on its first 404.
            const first = await initialRead;
            if (first.kind === "aborted" || (first.kind === "session" && first.session.status === "done")) return;
            let misses = 0;
            while (active && isCurrentScope()) {
                const hidden = document.visibilityState === "hidden";
                try { await abortableDelay(hidden ? 2_000 : 1_000, transportAbort.signal); } catch { break; }
                if (!active || !isCurrentScope()) break;
                if (document.visibilityState === "hidden") continue;
                const result = await readProjection(1);
                if (!active || !isCurrentScope() || result.kind === "aborted") break;
                if (result.kind === "session") {
                    const data = acceptSession(result.session);
                    if (data?.status === "done") break;
                    misses = 0;
                    markStreamConnected();
                    continue;
                }
                if (result.kind === "terminal") {
                    endSession(result.message);
                    break;
                }
                if (++misses >= MAX_MISSING_SESSION_ATTEMPTS) {
                    if (result.kind === "missing") endSession("The battle session is unavailable or expired.");
                    else endSession(result.message);
                    break;
                }
                markStreamReconnecting();
            }
        }

        function startStream() {
            if (!active) return;
            if (typeof EventSource === "undefined") {
                void pollFallback();
                return;
            }
            try {
                // `viewer` keys the server's stream budget per player; EventSource
                // cannot carry the x-player-name header that fetch requests do.
                es = new EventSource(`/api/pvp/stream?id=${encodeURIComponent(battleId)}&viewer=${encodeURIComponent(character.name)}`);
                const source = es;
                const currentStream = () => active && es === source && isCurrentScope();
                // Pings can keep a broken board alive indefinitely. Once its
                // stream is unreadable use the same bounded reads as a browser
                // without EventSource. Retired streams cannot close a new one.
                const recoverBoard = () => {
                    if (!currentStream()) return;
                    source.close();
                    es = null;
                    clearHealthyTimer();
                    if (!receivedVerdict) {
                        markStreamReconnecting();
                        void pollFallback();
                    }
                };
                // Arm the silence watch now, not on `open`: a stream stuck
                // connecting (no open, no error) would otherwise wait forever.
                lastStreamEventAt = Date.now();
                es.addEventListener("session", (e) => {
                    if (!currentStream()) return;
                    lastStreamEventAt = Date.now();
                    // Any message arriving means the channel is healthy.
                    markStreamConnected();
                    try {
                        const parsed = acceptSession(JSON.parse((e as MessageEvent).data));
                        if (parsed) streamHasFrame = true;
                        else recoverBoard();
                    } catch { recoverBoard(); }
                });
                // The server's 15 s heartbeat: proof a quiet fight's stream is alive.
                es.addEventListener("ping", () => { if (currentStream()) lastStreamEventAt = Date.now(); });
                es.addEventListener("open", () => {
                    if (!currentStream()) return;
                    lastStreamEventAt = Date.now();
                    markStreamConnected();
                    // Failures are forgiven only once the stream has stayed up a
                    // while: one that connects then dies keeps backing off.
                    clearHealthyTimer();
                    healthyTimer = window.setTimeout(() => {
                        healthyTimer = null;
                        streamFailures = 0;
                    }, PVP_STREAM_HEALTHY_AFTER_MS);
                });
                es.addEventListener("reconnect", () => { if (currentStream()) reopenStream(); });
                es.addEventListener("end", (event) => {
                    if (!currentStream()) return;
                    let message = "The battle session is unavailable or expired.";
                    try {
                        const reason = JSON.parse((event as MessageEvent).data) as { reason?: string };
                        // An end notice carries no winner or settlement data.
                        if (reason.reason === "session-done") return recoverBoard();
                        if (reason.reason === "ranked-no-contest") message = "This ranked battle ended as a no-contest.";
                    } catch { /* default terminal copy */ }
                    endSession(message);
                });
                es.onerror = () => {
                    if (!currentStream()) return;
                    source.close();
                    es = null;
                    clearHealthyTimer();
                    lastStreamEventAt = 0;
                    streamFailures += 1;
                    if (!hasLoadedSession && streamFailures >= MAX_MISSING_SESSION_ATTEMPTS) {
                        streamGaveUp = true;
                        setSessionLoadFailure("The battle session is unavailable or expired.");
                        return;
                    }
                    // The badge waits out the grace window: a blip the retry
                    // closes in time never shows. The first retry comes in
                    // under a second, then 1.5s → 3s → 6s → 10s cap, which keeps
                    // a sustained outage inside the server's 30/min stream
                    // budget. Before the first session the retry stays a flat
                    // 1.5s, so a battle that never existed is still reported
                    // within a few seconds. streamFailures resets only after a
                    // stream stays up PVP_STREAM_HEALTHY_AFTER_MS.
                    markStreamReconnecting();
                    pollTimer = window.setTimeout(() => {
                        pollTimer = null;
                        if (!active) return;
                        startStream();
                    }, pvpStreamRetryDelayMs(streamFailures, hasLoadedSession));
                };
            } catch {
                if (active) markStreamReconnecting();
                void pollFallback();
            }
        }

        // A seed is first-paint data, not current authority. Always perform one
        // GET (with bounded 404 retries): a push stream does not replay a
        // deletion/tombstone that happened before it connected.
        void fetchInitial();
        startStream();

        return () => {
            stopLiveTransports();
        };
    }, [battleId, runtimeScopeKey, sessionRetryKey, markStreamConnected, markStreamReconnecting]);

    // A fighter is reward-eligible only after this authenticated handshake.
    // Ranked queue sessions are seated server-side as soon as both players are
    // matched, but this still activates the fighter's recovery pointer after
    // the browser lands on the battle screen. It is idempotent server-side and
    // retries a few times for navigation races.
    useEffect(() => {
        if (!session || session.status !== "active") return;
        const fighter = role === "p1" ? session.p1 : session.p2;
        if (fighter.name.trim().toLowerCase() !== character.name.trim().toLowerCase()) return;
        let cancelled = false;
        const active = continuationFenceRef.current.capture();
        const isCurrentScope = () => !cancelled && active() && isAccountSessionCurrent();
        const joinAbort = new AbortController();
        void (async () => {
            let lastFailure = "Could not join this battle. Retry by reopening it.";
            for (let attempt = 0; !cancelled && isCurrentScope() && attempt < 4; attempt += 1) {
                if (attempt > 0) {
                    try { await abortableDelay(400 * attempt, joinAbort.signal); } catch { return; }
                }
                if (cancelled || !isCurrentScope()) return;
                try {
                    const res = await fetch("/api/pvp/move", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            battleId,
                            role,
                            action: "join",
                            moveToken: `join-${battleId}-${role}`,
                        }),
                        signal: AbortSignal.any([joinAbort.signal, AbortSignal.timeout(8_000)]),
                    });
                    if (res.ok) {
                        const parsed = applySessionProjection(await res.json(), isCurrentScope);
                        if (!isCurrentScope() || parsed.kind === "terminal") return;
                        if (parsed.kind === "session") {
                            setMoveIssue(previous => previous?.join ? null : previous);
                            return;
                        }
                        lastFailure = parsed.message;
                    } else {
                        const body = await res.json().catch(() => ({} as { error?: string }));
                        lastFailure = typeof body.error === "string" ? body.error : "Could not join this battle. Retry by reopening it.";
                    }
                } catch { /* retry */ }
            }
            if (isCurrentScope() && visibleSession.current === session) {
                setMoveIssue(previous => previous?.revision === session.stateRevision && !previous.join ? previous
                    : { message: lastFailure, revision: session.stateRevision, join: true });
            }
        })();
        return () => { cancelled = true; joinAbort.abort(); };
    }, [battleId, role, runtimeScopeKey, session?.status, session?.joined?.p1, session?.joined?.p2, session?.p1.name, session?.p2.name]);


    useEffect(() => {
        if (!session) return;
        // Track positions regardless (so re-enabling never slingshots), but on weak
        // devices skip building the dash-trail FX + its timers entirely.
        const previous = previousPvpPositionsRef.current;
        const current = { p1: session.p1.pos, p2: session.p2.pos };
        if (!previous || liteFx) {
            previousPvpPositionsRef.current = current;
            return;
        }
        const nextFx: PvpMotionFx[] = [];
        if (previous.p1 !== current.p1) nextFx.push({ id: `p1-${Date.now()}-${current.p1}`, fighter: "p1", from: previous.p1, to: current.p1 });
        if (previous.p2 !== current.p2) nextFx.push({ id: `p2-${Date.now()}-${current.p2}`, fighter: "p2", from: previous.p2, to: current.p2 });
        previousPvpPositionsRef.current = current;
        if (!nextFx.length) return;
        setPvpMotionFx((existing) => [...existing, ...nextFx].slice(-6));
        // Removal is a presentation timer, not this effect's cleanup: the next
        // move re-runs the effect, and a cleared removal stranded the trail.
        armPresentationTimer(() => {
            setPvpMotionFx((existing) => existing.filter((fx) => !nextFx.some((added) => added.id === fx.id)));
        }, 620);
    }, [session?.p1.pos, session?.p2.pos]);

    // Float a damage (red) / heal (green) number over a fighter for each resolved
    // hit. The server now supplies the TRUE per-hit amounts (session.fx, the same
    // numbers written to the combat log) with a monotonic session.fxSeq, so a
    // killing blow reads the real damage — not the post-clamp HP remainder — and
    // simultaneous hits (reflect + recoil, absorb-heal + damage, a multi-tick DoT)
    // each float separately instead of collapsing into one net delta. Purely
    // additive overlay — touches no combat logic.
    const spawnHitFx = (nextFx: PvpHitFx[]) => {
        if (!nextFx.length) return undefined;
        // Several numbers on one fighter fan out sideways instead of stacking.
        const perFighter = new Map<string, number>();
        const laned = nextFx.map((fx) => {
            const lane = perFighter.get(fx.fighter) ?? 0;
            perFighter.set(fx.fighter, lane + 1);
            return { ...fx, lane: combatHitFloatLane(lane) };
        });
        const flight = pvpImpactDelay();
        const release = flight ? holdHealth(laned.map(fx => ({
            target: fx.fighter, kind: fx.kind, amount: fx.amount,
        }))) : undefined;
        const numbers = () => {
            setPvpHitFx((existing) => [...existing, ...laned].slice(-8));
            // A presentation timer, so a following move or hit (which re-runs the
            // calling effect) can no longer cancel the removal and strand the number.
            armPresentationTimer(() => {
                setPvpHitFx((existing) => existing.filter((fx) => !laned.some((added) => added.id === fx.id)));
            }, 1000);
        };
        if (!flight) numbers();
        // Body reaction: the struck fighter flinches (reels on a heavy hit, sags
        // on the KO, lifts on a heal) a beat after the blow, pushed along the
        // line from its opponent. Transform-only on the actor anchor; no state.
        if (session) {
            const snapshot = session;
            const reacted = new Set<string>();
            armPresentationTimer(() => {
                release?.();
                if (flight) numbers();
                for (const fx of laned) {
                    const fighter = fx.fighter === "p1" ? snapshot.p1 : snapshot.p2;
                    const other = fx.fighter === "p1" ? snapshot.p2 : snapshot.p1;
                    const kind = reactionForHit({ kind: fx.kind, amount: fx.amount }, { maxHp: fighter.maxHp, down: fighter.hp <= 0 });
                    if (!kind || (reacted.has(fx.fighter) && kind !== "ko")) continue;
                    reacted.add(fx.fighter);
                    playBattlefieldReaction(
                        findBattlefieldActor(gridLayerRef.current, fx.fighter),
                        kind,
                        reactionDirection(pvpTileCenter(other.pos), pvpTileCenter(fighter.pos)),
                        { key: snapshot.vfx?.find(plate => plate.target === fx.fighter)?.key },
                    );
                }
            }, flight || ARENA_IMPACT_LAG_MS);
        }
        return undefined;
    };
    const spawnCombatVfx = (nextFx: PvpCombatVfx[]) => {
        if (!nextFx.length) return undefined;
        setPvpCombatVfx((existing) => [...existing, ...nextFx].slice(liteFx ? -6 : -14));
        const lifetime = Math.max(...nextFx.map((fx) => fx.spec.durationMs), 900);
        // A presentation timer (cleared on unmount), not the effect cleanup: a
        // step or the next batch re-runs the effect, and a cleared removal left
        // the plates stranded in the DOM holding their GPU layers.
        armPresentationTimer(() => {
            setPvpCombatVfx((existing) => existing.filter((fx) => !nextFx.some((added) => added.id === fx.id)));
        }, lifetime + 80);
        return undefined;
    };
    useLayoutEffect(() => {
        if (!session) return;
        const previousTurn = previousVfxTurnRef.current;
        previousVfxTurnRef.current = session.activePlayer;
        const seq = session.vfxSeq;
        if (seq == null) return;
        const last = lastVfxSeqRef.current;
        lastVfxSeqRef.current = seq;
        if (seq === last) return;
        if (last === undefined && !previousTurn) return;
        const events = session.vfx ?? [];
        const mapped = events.map((ev, i) => {
            const spec = safeCombatVfxSpec({
                key: ev.key,
                target: ev.anchor,
                intensity: ev.intensity,
                durationMs: ev.durationMs,
                persistent: ev.persistent,
                maxParticles: liteFx ? Math.min(4, ev.maxParticles ?? 0) : ev.maxParticles,
                tiles: ev.tiles,
            });
            return { id: `${ev.target}-vfx-${seq}-${i}`, target: ev.target, spec };
        });
        // The caster's own motion, from the batch's lead plate (the first one that
        // is not a status tick or a ward reaction): a plate on the opponent means
        // the other fighter swung or cast at them — a short lunge for a physical
        // key, a cast pulse otherwise; a plate on the caster is a self action.
        pvpCastRef.current = undefined;
        const lead = mapped.find((fx) => fx.spec.intensity !== "minor");
        if (lead) {
            const struck = lead.target === "p1" ? session.p1 : session.p2;
            const casterId = pvpCastSource(lead.spec.target, lead.target, previousTurn);
            const caster = casterId === "p1" ? session.p1 : session.p2;
            const ground = lead.spec.target === "tile" || lead.spec.target === "area";
            const aim = aimCast({
                key: lead.spec.key, from: caster.pos, to: !ground && lead.spec.target !== "caster" ? struck.pos : undefined,
                ground: ground ? lead.spec.tiles : undefined, limit: lead.spec.persistent ? undefined : liteFx ? 7 : 14,
                capacity: gridWidth * gridHeight, center: pvpTileCenter, distance: pvpDist,
            });
            const { point } = aim;
            const flight = prefersReducedMotion() ? undefined : aim.flight;
            if (flight) pvpCastRef.current = { vfx: seq, fx: session.fxSeq, impact: flight.impact };
            const physical = !point && physicalStrike(lead.spec.key);
            playBattlefieldReaction(
                findBattlefieldActor(gridLayerRef.current, casterId),
                lead.spec.target === "caster" ? "cast" : physical ? "lunge" : "cast",
                lead.spec.target === "caster" ? undefined : reactionDirection(pvpTileCenter(caster.pos), point ?? pvpTileCenter(struck.pos)),
                { key: lead.spec.key, burst: lead.spec.intensity === "finisher", flight,
                    point: point ?? (flight ? pvpTileCenter(struck.pos) : undefined),
                    target: point || lead.spec.target === "caster" ? undefined : findBattlefieldActor(gridLayerRef.current, lead.target) },
            );
        }
        // Collapse plates that would land on the same spot. One action can stack
        // two VFX on a single fighter — a hit plus its shield/reflect reaction, a
        // weapon plus its tag effect, several DoTs ticking at once, or a movement
        // flourish plus a spend-cloud on the tile the caster just moved onto —
        // which reads as one oversized, blurry double. Key each plate by the tile
        // it actually renders on (mirroring combatVfxCenters: a fighter-anchored
        // plate resolves to that fighter's current tile), then keep only the first
        // (primary) per tile. Effects on genuinely different tiles still both show.
        const plates = dedupeCombatVfx(mapped, (fx) =>
            combatVfxAnchorKey(fx.spec, fx.target === "p1" ? session.p1.pos : session.p2.pos));
        const delay = pvpImpactDelay();
        if (delay) armPresentationTimer(() => spawnCombatVfx(plates), delay);
        else spawnCombatVfx(plates);
    }, [session?.vfxSeq, session?.activePlayer, session?.p1.pos, session?.p2.pos]);

    // Read the cast timing after the lead plate for this snapshot has been resolved.
    useLayoutEffect(() => {
        if (!session) return;
        const seq = session.fxSeq;
        if (seq != null) {
            const last = lastFxSeqRef.current;
            // A baseline set by an earlier frame (fallback pre-damage, or a prior
            // server batch) means we've been watching this fight from the start —
            // so the first server batch is a REAL hit to render. No baseline yet +
            // no prior seq = a cold mount / spectator join straight into an
            // already-progressed session; skip that batch so it isn't replayed.
            const watchedFromStart = previousPvpHpRef.current != null;
            lastFxSeqRef.current = seq;
            previousPvpHpRef.current = { p1: session.p1.hp, p2: session.p2.hp };
            if (seq === last) return;
            if (last === undefined && !watchedFromStart) return;
            const events = session.fx ?? [];
            return spawnHitFx(events.map((ev, i) => ({
                id: `${ev.target}-fx-${seq}-${i}`, fighter: ev.target, amount: ev.amount, kind: ev.kind,
            })));
        }
        // Legacy fallback for a pre-deploy in-flight session with no fxSeq: derive
        // the popup from the HP delta (the old behaviour — collapses/understates on
        // overkill, but only for sessions started before this shipped).
        const previous = previousPvpHpRef.current;
        const current = { p1: session.p1.hp, p2: session.p2.hp };
        if (!previous) { previousPvpHpRef.current = current; return; }
        const nextFx: PvpHitFx[] = [];
        (["p1", "p2"] as const).forEach((f) => {
            const delta = current[f] - previous[f];
            if (delta === 0) return;
            nextFx.push({ id: `${f}-hp-${Date.now()}-${current[f]}`, fighter: f, amount: Math.abs(delta), kind: delta < 0 ? "damage" : "heal" });
        });
        previousPvpHpRef.current = current;
        return spawnHitFx(nextFx);
    }, [session?.fxSeq, session?.p1.hp, session?.p2.hp]);

    useEffect(() => {
        if (!session) return;
        if (session.status !== "done") { watchedActiveRef.current = true; return; }
        if (resultRevealed) return;
        const travel = Math.max(0, pvpImpactDelay() - ARENA_IMPACT_LAG_MS);
        const hold = watchedActiveRef.current && !prefersReducedMotion() ? ARENA_KO_HOLD_MS + travel : 0;
        const id = armPresentationTimer(() => setResultRevealed(true), hold);
        return () => window.clearTimeout(id);
    }, [session?.status]);

    // Prefight countdown — fires once when the session first loads
    // (skipped for spectators, who join mid-fight). Shows the "VS"
    // splash + coin-flip result before either player can act.
    //
    // Originally 10s to cover slow load-in + read-the-coin-flip time.
    // With the seedSession path (attacker renders the grid on first
    // paint, no GET) and the Realtime challenge push (defender lands
    // on pvpBattle within ~30-80ms of the attack POST), both players
    // are visually ready essentially at session-create time. 5s is
    // ample to read "X goes first!" and gives a noticeably snappier
    // start without sacrificing readability.
    //
    // It plays ONLY for a genuinely fresh fight. It used to replay on every
    // remount, so a refresh mid-fight burned 5s of a LIVE turn behind a "Battle
    // begins in…" splash while the server's clock kept running — and the board
    // is inert while the overlay is up. A resumed session goes straight to the
    // board: past round 1, past the opening log line, or with a turn clock the
    // server has already started, there is nothing to count in.
    useEffect(() => {
        if (!session || pvpSessionFirstLoadRef.current) return;
        pvpSessionFirstLoadRef.current = true;
        if (amSpectator) return;
        const startedAt = Number((session as { turnStartedAt?: number }).turnStartedAt ?? 0);
        const clockAlreadyRunning = startedAt > 0 && serverNow() >= startedAt;
        const freshFight = session.round <= 1 && session.log.length <= 1 && !clockAlreadyRunning;
        if (!freshFight) return;
        setPvpPrefightFirstActor(session.activePlayer);
        // Shared with the server: it starts the first turn's clock AFTER this
        // countdown (api/pvp/move.ts join + shared/pvp-turn.ts). Once that stamp
        // exists, count in to IT rather than to a fresh 5 — a reload inside the
        // pre-fight window otherwise restarts the splash and eats the opening
        // seconds of a turn the server has already begun.
        let count: number = startedAt > 0
            ? Math.min(PVP_PREFIGHT_COUNTDOWN_SECONDS, Math.ceil((startedAt - serverNow()) / 1000))
            : PVP_PREFIGHT_COUNTDOWN_SECONDS;
        if (count <= 0) return;
        setPvpPrefightCountdown(count);
        const iv = setInterval(() => {
            count -= 1;
            setPvpPrefightCountdown(count > 0 ? count : null);
            if (count <= 0) clearInterval(iv);
        }, 1000);
        return () => clearInterval(iv);
    }, [!!session]);

    async function claimResolvedPvpReward(): Promise<void> {
        const resolvedSession = session;
        if (resolvedSession?.status !== "done" || pvpRewardRef.current) return;
        const roleFighter = role === "p1" ? resolvedSession.p1 : resolvedSession.p2;
        const isParticipant = roleFighter.name.trim().toLowerCase() === character.name.trim().toLowerCase();
        const iWonNow = isParticipant && ((resolvedSession.winner === "p1" && role === "p1")
            || (resolvedSession.winner === "p2" && role === "p2"));
        const iLostNow = isParticipant && !!resolvedSession.winner && resolvedSession.winner !== "draw" && !iWonNow;
        const isDrawNow = resolvedSession.winner === "draw" && isParticipant;
        if (!iWonNow && !iLostNow && !isDrawNow) return;

        // This ref is an in-flight/confirmed guard only. A failed request clears
        // it so the visible Retry button can submit the exact same claim again.
        pvpRewardRef.current = true;
        setPvpRewardClaimState("claiming");
        setPvpRewardClaimError("");

        const outcome: "win" | "loss" | "draw" = isDrawNow ? "draw" : iWonNow ? "win" : "loss";
        const claimRequest = { playerName: character.name, battleId, outcome };
        let completionStorage: PvpRewardCompletionStorage | null = null;
        try { completionStorage = window.localStorage; } catch { /* private/storage-disabled browser */ }
        // Persist intent before the request. If the server commits but the
        // response is lost (abort, refresh, account-scope replacement), the
        // next authoritative alreadyClaimed response replays these callbacks.
        beginPvpRewardCompletion(completionStorage, claimRequest);
        const internalScopeIsCurrent = continuationFenceRef.current.capture();
        const isCurrentScope = () => internalScopeIsCurrent() && isAccountSessionCurrent();
        const claimAbort = new AbortController();
        rewardClaimAbortRef.current?.abort();
        rewardClaimAbortRef.current = claimAbort;
        // Keep the request bounded. This abort can race a committed server
        // receipt, which is why the durable pending marker above must precede
        // it: an alreadyClaimed retry then repairs the skipped callbacks.
        const claimTimeout = window.setTimeout(
            () => claimAbort.abort(),
            resolvedSession.rankedKind === "player" && resolvedSession.playerRankedAuthorityVersion === 2
                ? PLAYER_RANKED_REWARD_CLAIM_TIMEOUT_MS
                : PVP_REWARD_CLAIM_TIMEOUT_MS,
        );
        const result = await postPvpRewardClaim(fetch, claimRequest, { signal: claimAbort.signal });
        window.clearTimeout(claimTimeout);
        if (rewardClaimAbortRef.current === claimAbort) rewardClaimAbortRef.current = null;
        if (!isCurrentScope()) return;
        if (result.status === "retry") {
            pvpRewardRef.current = false;
            setPvpRewardClaimState("failed");
            setPvpRewardClaimError(result.message);
            return;
        }

        // Why a fight with a Cinderhold shinobi paid nothing, when it didn't.
        setPvpNpcPayReason(result.npcPay ?? "");
        setPvpRewardNotice(pvpRewardSettlementNotice(result, {
            draw: isDrawNow,
            spar: effectiveIsSpar,
            role: outcome === "loss" ? "loss" : "win",
            noShow: isPvpNoShowForfeit(resolvedSession),
        }));
        setPvpImpactLines(isDrawNow || effectiveIsSpar ? [] : pvpRewardImpactLines(result));
        const runCompletion = !isCancelledUnstartedPvpDuel(resolvedSession) && shouldRunPvpRewardCompletion(
            completionStorage,
            claimRequest,
            result.completionPending,
        );
        const completionAbort = new AbortController();
        rewardClaimAbortRef.current?.abort();
        rewardClaimAbortRef.current = completionAbort;
        // PER-STAGE deadline, not one budget shared by the whole phase. The
        // completion runs up to three settlement callbacks and then the ACK, each
        // its own round trip; a single 12s wall across all four turned a slow but
        // healthy mobile settle into a spurious "settlement failed". Re-arming
        // between stages keeps the liveness guarantee (nothing may hang longer
        // than PVP_REWARD_CLAIM_TIMEOUT_MS) without punishing progress.
        // The phase budget bounds a STALL, not total work: it restarts whenever a
        // stage completes, because a completed stage is proof the settlement is
        // progressing. Measured from the phase START it instead capped the whole
        // completion at PVP_REWARD_COMPLETION_CEILING_MS, so an account whose
        // callbacks are merely slow (a large save) aborted at the ceiling every
        // time — and since the completion marker is only written after the LAST
        // stage, each retry redid the same work and hit the same wall. That is a
        // permanent trap, not a timeout. Liveness is unchanged: nothing may hang
        // longer than PVP_REWARD_CLAIM_TIMEOUT_MS without progress.
        let completionPhaseStartedAt = Date.now();
        const armDeadline = () => window.setTimeout(
            () => completionAbort.abort(),
            settlementDeadlineMs({
                startedAt: completionPhaseStartedAt,
                now: Date.now(),
                perStageMs: PVP_REWARD_CLAIM_TIMEOUT_MS,
                ceilingMs: PVP_REWARD_COMPLETION_CEILING_MS,
            }),
        );
        let completionTimeout = armDeadline();
        const renewDeadline = () => {
            if (completionAbort.signal.aborted) return;
            completionPhaseStartedAt = Date.now();
            window.clearTimeout(completionTimeout);
            completionTimeout = armDeadline();
        };
        const continuationContext: PvpRewardContinuationContext = {
            signal: completionAbort.signal,
            isCurrentScope,
        };
        // The parent settlement callbacks receive the abort signal but are not
        // guaranteed to honor it, and a hung one would pin "claiming" — with
        // exit disabled — forever. Race each awaited callback against the same
        // completion abort so the timeout above always lands in the catch and
        // re-enables the visible Retry path.
        const abortBarrier = new Promise<never>((_, reject) => {
            const failSettlement = () => reject(new Error("settlement-timeout"));
            if (completionAbort.signal.aborted) failSettlement();
            else completionAbort.signal.addEventListener("abort", failSettlement, { once: true });
        });
        abortBarrier.catch(() => { /* observed through the races below */ });
        const bounded = <T,>(callback: T | Promise<T> | undefined): Promise<T | undefined> =>
            Promise.race([Promise.resolve(callback), abortBarrier]).then((value) => {
                renewDeadline();
                return value;
            });
        try {
            // Always adopt an authoritative replay snapshot. Outcome callbacks
            // are awaited before completion ACK, including lost-ACK repair.
            await bounded(onRewardClaim?.(result, continuationContext));
            if (!isCurrentScope()) return;
            let bountyFromCallback: BountyReceipt | null = null;
            if (runCompletion) {
                const oppFighter = role === "p1" ? resolvedSession.p2 : resolvedSession.p1;
                const opponent = normalizeCharacter(oppFighter.character as Character);
                // Unsanctioned sessions confirm with no reward authority. Do not
                // let their callbacks mutate missions, bounties, wars, or ranking.
                if (result.rewardAuthorized || effectiveIsSpar) {
                    if (iWonNow) {
                        const callbackResult = await bounded(onWin?.(oppFighter.name, opponent, result.rating, result.base, result, continuationContext));
                        if (callbackResult && typeof callbackResult === "object") bountyFromCallback = callbackResult;
                    }
                    else if (iLostNow) await bounded(onLoss?.(opponent, result.rating, result, continuationContext));
                }
                if (!isCurrentScope()) return;
                if (!effectiveIsSpar && onRecordBattle) {
                    const meFighter = role === "p1" ? resolvedSession.p1 : resolvedSession.p2;
                    const { actions, rounds } = buildActionsFromPvpLog(resolvedSession.log ?? [], meFighter.name, oppFighter.name);
                    await bounded(onRecordBattle(makeBattleEntry({
                        id: `pvp-${battleId}`,
                        ts: Number(resolvedSession.endedAt ?? Date.now()),
                        mode: effectiveBattleMode === "ranked" ? "Ranked" : "PvP",
                        opponent: oppFighter.name,
                        outcome: isDrawNow ? "draw" : iWonNow ? "win" : "loss",
                        rounds,
                        self: meFighter.name,
                        actions,
                    }), continuationContext));
                }
                if (!isCurrentScope()) return;
                completePvpRewardCompletion(completionStorage, claimRequest);
            }

            // The server keeps this exact account+battle+outcome continuation
            // pending until every Promise-returning App settlement callback has
            // completed. The shared AbortSignal fences account replacement and
            // unmount through those remote continuations as well as this ACK.
            if (result.completionPending) {
                const ack = await postPvpRewardCompletionAck(fetch, claimRequest, { signal: completionAbort.signal });
                if (!isCurrentScope()) return;
                if (ack.status === "retry") {
                    pvpRewardRef.current = false;
                    setPvpRewardClaimState("failed");
                    setPvpRewardClaimError(ack.message);
                    return;
                }
            }
            if (isCancelledUnstartedPvpDuel(resolvedSession)) {
                completePvpRewardCompletion(completionStorage, claimRequest);
            }
            if (!isCurrentScope()) return;
            setPvpRewardClaimState("confirmed");
            if (iWonNow && !effectiveIsSpar && result.rewardAuthorized) {
                // The callback has the server-paid amount on a fresh completion.
                // A lost ACK can skip callbacks on replay, so read the receipt
                // only when no callback payout was available.
                const showBounty = (paid: BountyReceipt | null) => {
                    if (!isCurrentScope() || !paid) return;
                    setPvpImpactLines((lines) => [...lines, `Bounty collected: +${paid.amount.toLocaleString()} ryo for defeating ${paid.target}.`]);
                };
                if (bountyFromCallback) showBounty(bountyFromCallback);
                else void fetchBountyReceipt(character.name, battleId).then(showBounty).catch(() => { /* Base result remains usable. */ });
            }
            onCompletionConfirmed?.();
        } catch (error) {
            if (!isCurrentScope()) return;
            // Keep the marker for a later retry/remount if a parent completion
            // callback throws before its idempotent settlements finish.
            pvpRewardRef.current = false;
            setPvpRewardClaimState("failed");
            const detail = error instanceof Error ? error.message.trim() : "";
            // Only a whole sentence is worth showing a player. A bare server
            // code (no spaces, snake/kebab-case), a browser fragment or an
            // internal abort reason is dropped.
            const readableDetail = error instanceof Error && error.name !== "AbortError"
                && /\s/.test(detail) && /[.!?]$/.test(detail) ? detail : "";
            setPvpRewardClaimError(detail === "settlement-timeout"
                ? "Your result is still being recorded. Press Retry in a moment."
                : readableDetail
                    ? `Your result is not recorded yet. ${readableDetail}${/retry|try again/i.test(readableDetail) ? "" : " Press Retry."}`
                    : "Your result is not recorded yet. Press Retry.");
        } finally {
            window.clearTimeout(completionTimeout);
            if (rewardClaimAbortRef.current === completionAbort) rewardClaimAbortRef.current = null;
        }
    }

    // Apply completion rewards/penalties only after the authoritative claim
    // endpoint explicitly confirms success. Network/non-2xx failures leave both
    // the callback and local replay latch untouched and surface a retry control.
    useEffect(() => {
        if (session?.status !== "done") return;
        const roleFighter = role === "p1" ? session.p1 : session.p2;
        const isParticipant = roleFighter.name.trim().toLowerCase() === character.name.trim().toLowerCase();
        const iWonNow = isParticipant && ((session.winner === "p1" && role === "p1") || (session.winner === "p2" && role === "p2"));
        const iLostNow = isParticipant && !!session.winner && session.winner !== "draw" && !iWonNow;
        const isDrawNow = session.winner === "draw" && isParticipant;
        if (!iWonNow && !iLostNow && !isDrawNow) {
            // No attributable outcome (spectator, or a defensive-gap "done"
            // session with no winner). There is nothing to claim, so mark the
            // claim confirmed — the done-overlay's exit buttons are disabled
            // for participants until it is, and leaving it "idle" here made
            // them permanently dead for a winner-less session.
            setPvpRewardClaimState("confirmed");
            onCompletionConfirmed?.();
            return;
        }
        if (pvpRewardRef.current) return;
        void claimResolvedPvpReward();
    }, [session?.status, session?.winner]);

    // Auto-pass is derived only from the current authoritative snapshot. This
    // deliberately excludes target/range legality, which remains owned by the
    // board and server, but includes every deterministic paid-action gate.
    const pvpSnapshotFighter = session ? (role === "p1" ? session.p1 : session.p2) : null;
    const pvpSnapshotCooldowns = session ? (role === "p1" ? session.cooldowns.p1 : session.cooldowns.p2) : {};
    const pvpSnapshotJutsu = pvpSnapshotFighter && Array.isArray(pvpSnapshotFighter.character?.jutsu)
        ? pvpSnapshotFighter.character.jutsu as Jutsu[]
        : equippedJutsu;
    const pvpSnapshotItems = pvpSnapshotFighter && Array.isArray(pvpSnapshotFighter.character?.pvpItems)
        ? pvpSnapshotFighter.character.pvpItems as GameItem[]
        : equippedItems;
    const pvpSnapshotCharges = session
        ? (session as { itemCharges?: Record<"p1" | "p2", Record<string, number>> }).itemCharges?.[role]
        : undefined;
    const pvpHasAffordablePaidAction = Boolean(session && pvpSnapshotFighter && hasAffordablePvpPaidAction({
        statuses: pvpSnapshotFighter.statuses,
        round: session.round,
        availableAp: role === "p1" ? session.ap.p1 : session.ap.p2,
        availableChakra: pvpSnapshotFighter.chakra,
        availableStamina: pvpSnapshotFighter.stamina,
        cooldowns: pvpSnapshotCooldowns,
        actionsThisTurn: session.actionsThisTurn,
        jutsu: pvpSnapshotJutsu,
        items: pvpSnapshotItems,
        itemCharges: pvpSnapshotCharges,
        rankedItemsDisabled: realPvpItemsDisabled,
    }));
    useEffect(() => {
        if (!session || session.status === "done" || session.activePlayer !== role || session.joined?.p1 !== true || session.joined?.p2 !== true || submitting || pvpPrefightCountdown !== null) return;
        if (!pvpHasAffordablePaidAction) {
            const t = setTimeout(() => submitAction("wait"), 500);
            return () => clearTimeout(t);
        }
    }, [session?.status, session?.activePlayer, role, pvpHasAffordablePaidAction, submitting, pvpPrefightCountdown]);

    // Per-turn round timer — auto-passes turn at 0. The countdown itself now
    // lives in <CombatRoundTimer> (rendered below) so its 1s tick re-renders
    // only that small element instead of the whole ~120-tile board — the board
    // rebuild every second was the main cause of mobile combat stutter. This
    // effect just clears any queued auto-wait at the start of each of my turns /
    // after I act, exactly as the old timer effect did on every reset.
    const pvpIsMyTurn = session?.activePlayer === role && session.joined?.p1 === true && session.joined?.p2 === true;
    const pvpDone = session?.status === "done";
    useEffect(() => {
        setPvpPendingAutoWait(false);
    }, [!!session, pvpDone, pvpPrefightCountdown, pvpIsMyTurn, pvpRoundTimerKey]);

    // Auto-wait queue — fires the wait action whenever the queue is set AND
    // no other action is currently in flight. Re-checks on every submitting
    // change so a queued wait isn't lost when the player's last action finishes.
    useEffect(() => {
        if (!pvpPendingAutoWait) return;
        if (submitting) return;          // wait for in-flight action to finish
        if (!pvpIsMyTurn || pvpDone) {   // turn already passed or fight ended — drop the queue
            setPvpPendingAutoWait(false);
            return;
        }
        setPvpPendingAutoWait(false);
        // auto: true marks this as a timer-fired wait so the server counts it
        // toward the AFK skip counter (vs a manual Wait click).
        submitAction("wait", undefined, undefined, undefined, { auto: true });
    }, [pvpPendingAutoWait, submitting, pvpIsMyTurn, pvpDone]);

    // Auto-claim a forfeit win when the opponent goes AFK (audit #4). The
    // present fighter shouldn't have to notice and manually click "claim win" —
    // mirror the server's claim-afk-win conditions (opponent skipped 2 rounds,
    // or 90s with no contact for the crashed-tab case) and submit it
    // automatically, so an abandoned fight resolves by attrition on its own. The
    // server re-validates the exact same gate, so a slightly-early client fire is
    // harmlessly rejected and simply retried on the next poll. Only the WAITING
    // fighter fires this (never a spectator, never on my own turn).
    useEffect(() => {
        if (!session || session.status === "done" || pvpPrefightCountdown !== null) return;
        const myName = character.name.trim().toLowerCase();
        const amFighter = myName === session.p1.name.trim().toLowerCase()
            || myName === session.p2.name.trim().toLowerCase();
        if (!amFighter || session.activePlayer === role || submitting) return;
        const oppRole = role === "p1" ? "p2" : "p1";
        const oppSkips = session.consecAutoWait?.[oppRole] ?? 0;
        const lastMove = Number(session.lastMoveAt ?? session.createdAt ?? 0);
        const stale = lastMove > 0 && serverNow() - lastMove >= 90_000;
        // Two banked skips only count once the opponent's CURRENT turn has also
        // lapsed: a fighter who reconnects gets their fresh turn (mirrors the
        // server's claim-afk-win gate).
        const turnStartedAt = Number((session as { turnStartedAt?: number }).turnStartedAt);
        const currentTurnLapsed = !Number.isFinite(turnStartedAt) || serverNow() >= turnStartedAt + PVP_TURN_MS;
        if ((oppSkips < 2 || !currentTurnLapsed) && !stale) return;
        const t = setTimeout(
            () => submitAction("claim-afk-win", undefined, undefined, undefined, { allowWhenNotMyTurn: true }),
            1500,
        );
        return () => clearTimeout(t);
    }, [session?.activePlayer, session?.consecAutoWait, session?.lastMoveAt, session?.status, submitting, role, pvpPrefightCountdown]);

    // Server-authoritative turn expiry (shared/pvp-turn.ts). The server passes
    // a lapsed turn on ANY session read or move, but with Realtime as the live
    // transport nobody reads the row while the opponent sits idle — so the
    // WAITING fighter nudges the server with a plain session GET once the
    // opponent's deadline has passed, and every few seconds after while it is
    // still their turn. A closed opponent tab therefore lapses on its own, and
    // the auto-claim effect above resolves the fight once the streak reaches 2.
    // The response flows through the same projection gate as every transport.
    const pvpTurnStartedAt = (session as { turnStartedAt?: number } | null)?.turnStartedAt;
    useEffect(() => {
        if (!session || session.status === "done" || pvpPrefightCountdown !== null) return;
        if (session.activePlayer === role) return;
        const myName = character.name.trim().toLowerCase();
        const amFighter = myName === session.p1.name.trim().toLowerCase()
            || myName === session.p2.name.trim().toLowerCase();
        if (!amFighter) return;
        const startedAt = Number(pvpTurnStartedAt ?? 0);
        if (!(startedAt > 0)) return;
        const internalScopeIsCurrent = continuationFenceRef.current.capture();
        const isCurrentScope = () => internalScopeIsCurrent() && isAccountSessionCurrent();
        const pokeAbort = new AbortController();
        let cancelled = false;
        let timer: number | null = null;
        const poke = async () => {
            if (cancelled || !isCurrentScope()) return;
            try {
                const res = await fetch(`/api/pvp/session?id=${encodeURIComponent(battleId)}`, {
                    signal: pokeAbort.signal,
                });
                if (res.ok) applySessionProjection(await res.json(), isCurrentScope);
            } catch { /* the next tick retries */ }
            if (!cancelled) timer = window.setTimeout(poke, 5_000);
        };
        // First nudge lands just after the server's own deadline (turn + grace).
        // serverNow(), not Date.now(): `startedAt` was minted by the server's
        // clock, so a drifting local clock would schedule the nudge minutes off.
        const firstDelay = Math.max(0, pvpTurnDeadlineAt(startedAt) - serverNow() + 1_000);
        timer = window.setTimeout(poke, firstDelay);
        return () => {
            cancelled = true;
            pokeAbort.abort();
            if (timer !== null) window.clearTimeout(timer);
        };
    }, [session?.activePlayer, session?.status, pvpTurnStartedAt, role, pvpPrefightCountdown, battleId]);

    /* ── Register ALL PvP fights on spectator board ── */
    useEffect(() => {
        if (!session || session.status !== "active") return;
        if (![session.p1.name, session.p2.name].some(name => name.trim().toLowerCase() === character.name.trim().toLowerCase())) return;
        const fight: ArenaSpectatorFight = {
            id: `pvp-${battleId}`,
            title: `${session.p1.name} vs ${session.p2.name}`,
            mode: effectiveBattleMode === "ranked" ? "Ranked" : effectiveBattleMode === "clanWar1v1" ? "Clan War" : effectiveIsSpar ? "Spar" : "PvP",
            startedAt: Number(session.createdAt) || Date.now(),
            fighters: [session.p1.name, session.p2.name],
            battleId,
            biome: currentBiome,
        };
        registerArenaFight(fight);
    }, [session?.status, battleId]);
    useEffect(() => {
        if (session?.status !== "done") return;
        if (![session.p1.name, session.p2.name].some(name => name.trim().toLowerCase() === character.name.trim().toLowerCase())) return;
        removeArenaFight(`pvp-${battleId}`);
    }, [session?.status, battleId]);

    /* ── Battle chat state ── */
    const chatWrite = useRef({ busy: false, revision: 0 });
    const [battleChatMessages, setBattleChatMessages] = useState<BattleChatMsg[]>([]);
    const [battleChatSending, setBattleChatSending] = useState(false);
    const [battleChatError, setBattleChatError] = useState("");
    // Battle chat is free text shown to an opponent and every spectator, so it
    // carries the same guest lock as the tavern. The layout is deliberately
    // untouched — the input row stays, disabled, rather than being swapped for
    // a panel, because the combat layout matrix measures this row.
    //
    // Keep composing locked until account eligibility is known; rejected sends
    // preserve the draft and display the server's error below the feed.
    const { locked: guestChatLocked, loading: guestChatLockLoading } = useSocialLock(character.name);
    const battleChatLocked = guestChatLocked || guestChatLockLoading;
    // The desktop command center owns a dedicated chat column, so it opens by
    // default there. Compact/tablet/mobile chat remains the existing collapsed
    // overlay and is unchanged by the desktop-only layout.
    const [battleChatVisible, setBattleChatVisible] = useState(() => (
        typeof window !== "undefined"
        && typeof window.matchMedia === "function"
        && window.matchMedia("(min-width: 1280px) and (min-height: 700px)").matches
    ));
    const battleChatRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (typeof window.matchMedia !== "function") return;
        const desktopChat = window.matchMedia("(min-width: 1280px) and (min-height: 700px)");
        const syncChatToLayout = () => setBattleChatVisible(desktopChat.matches);
        syncChatToLayout();
        desktopChat.addEventListener("change", syncChatToLayout);
        return () => desktopChat.removeEventListener("change", syncChatToLayout);
    }, []);

    /* Poll battle chat every 3s while it is open (paused when tab hidden) */
    useEffect(() => {
        if (!battleId || !battleChatVisible) return;
        const controller = new AbortController();
        const stop = visiblePoll(async () => {
            if (chatWrite.current.busy) return;
            const { revision } = chatWrite.current;
            try {
                const response = await fetch(`/api/pvp/chat?id=${encodeURIComponent(battleId)}`, {
                    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]),
                });
                const feed = response.ok ? readBattleChat(await response.json()) : null;
                if (feed && !controller.signal.aborted && revision === chatWrite.current.revision)
                    setBattleChatMessages(prev => sameListJson(prev, feed) ? prev : feed);
            } catch { /* retain confirmed messages */ }
        }, 3000, 0.1, { immediate: true });
        return () => { controller.abort(); stop(); };
    }, [battleId, battleChatVisible]);

    /* Auto-scroll chat */
    useEffect(() => {
        if (battleChatRef.current) battleChatRef.current.scrollTop = battleChatRef.current.scrollHeight;
    }, [battleChatMessages, battleChatVisible]);

    async function sendBattleChat(draft: string) {
        const text = draft.trim();
        if (battleChatLocked) return;
        if (!text || !battleId || battleChatSending || chatWrite.current.busy) return;
        // Ignore a poll that began before this send, even if it returns last.
        chatWrite.current.busy = true;
        chatWrite.current.revision++;
        const isCurrent = continuationFenceRef.current.capture();
        setBattleChatSending(true);
        setBattleChatError("");
        try {
            const response = await fetch(`/api/pvp/chat?id=${encodeURIComponent(battleId)}`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ author: character.name, text, role: amSpectator ? "spectator" : "fighter" }),
                signal: AbortSignal.timeout(8_000),
            });
            const data: unknown = await response.json().catch(() => null);
            const feed = response.ok ? readBattleChat(data, character.name, battleChatMessages.at(-1)) : null;
            if (!feed) {
                const error = data && typeof data === "object" && "error" in data ? data.error : null;
                throw new Error(typeof error === "string" ? error : "Message could not be sent. Try again.");
            }
            if (!isCurrent() || !isAccountSessionCurrent()) return;
            // Show only the server-confirmed feed; true lets the form clear its draft.
            setBattleChatMessages(feed);
            return true;
        } catch (error) {
            if (isCurrent() && isAccountSessionCurrent())
                setBattleChatError(error instanceof Error && error.name !== "TimeoutError" ? error.message : "Message could not be sent. Try again.");
        } finally {
            chatWrite.current.busy = false;
            if (isCurrent()) setBattleChatSending(false);
        }
    }

    /* ── Spectator list state ── */
    const [spectatorList, setSpectatorList] = useState<SpectatorEntry[]>([]);

    useEffect(() => {
        if (!battleId) return;
        const controller = new AbortController();
        const stop = visiblePoll(async () => {
            try {
                const response = await fetch(`/api/pvp/spectate?id=${encodeURIComponent(battleId)}`, {
                    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]),
                });
                const list = response.ok ? readBattleSpectators(await response.json()) : null;
                if (list && !controller.signal.aborted)
                    setSpectatorList(prev => sameListJson(prev, list) ? prev : list);
            } catch { /* keep the last confirmed roster */ }
        }, 5000, 0.1, { immediate: true });
        return () => { controller.abort(); stop(); };
    }, [battleId]);

    /* Spectator presence heartbeat. The server prunes any spectator whose last
       ping is older than 30s (STALE_MS), so without a re-ping the "Watching:"
       list silently empties mid-fight and refresh-restored spectators never
       appear at all. POST 'join' on mount + every 20s WHILE watching, paused
       while hidden so a backgrounded tab doesn't keep a phantom watcher alive.
       If the POST isn't authed it's a harmless swallowed no-op. */
    const amSpectatorLive = !!session
        && character.name.trim().toLowerCase() !== session.p1.name.trim().toLowerCase()
        && character.name.trim().toLowerCase() !== session.p2.name.trim().toLowerCase();
    useEffect(() => {
        if (!battleId || !amSpectatorLive) return;
        const controller = new AbortController();
        const stop = visiblePoll(async () => {
            await fetch(`/api/pvp/spectate?id=${encodeURIComponent(battleId)}`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name: character.name, action: "join" }),
                signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8_000)]),
            }).catch(() => {});
        }, 20_000, 0, { immediate: true });
        return () => { controller.abort(); stop(); };
    }, [battleId, amSpectatorLive, character.name]);
    // All navigation exits retire presence, including Back while the session
    // is still loading. Keep this separate from heartbeat restarts on load.
    useEffect(() => {
        if (!battleId || !spectatorOrigin) return;
        return () => {
            void fetch(`/api/pvp/spectate?id=${encodeURIComponent(battleId)}`, {
                method: "POST", keepalive: true,
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name: character.name, action: "leave" }),
            }).catch(() => {});
        };
    }, [battleId, spectatorOrigin, character.name]);

    // Avatar travel tween — must run unconditionally (above the early return) to
    // keep hook order stable. -1 while the session is still loading.
    const p1AnimPos = useWaypointPos(session ? session.p1.pos : -1, gridWidth, gridHeight);
    const p2AnimPos = useWaypointPos(session ? session.p2.pos : -1, gridWidth, gridHeight);

    // ── Targeting-overlay tiles — hoisted above the guard for the same reason as
    //    the log memos (hooks can't follow the early return). Keyed on
    //    pendingJutsuDirect: it's the armed jutsu, ALWAYS set together with
    //    pendingJutsuId (armPendingPvpJutsu / clearPendingPvpJutsu), and a jutsu's
    //    targeting props (range/method/target/tags) are static per sealed session,
    //    so it is equivalent to the below-guard pendingJutsu for targeting.
    //    boardMyPos/boardOppPos equal the below-guard myPos/oppPos when session is
    //    non-null (the only time the board renders). The pure predicates here are
    //    the single definitions (also used below the guard). exhaustive-deps is off
    //    file-wide (line 1); render-stable grid helpers are omitted — hand-verified.
    const pvpIsMoveJutsu = (jutsu: Jutsu | null | undefined) => Boolean(jutsu?.tags?.some(tag => tagMatchesName(tag.name, "Move")));
    const pvpIsGroundTargetJutsu = (jutsu: Jutsu | null | undefined) => Boolean(jutsu && (jutsu.target === "EMPTY_GROUND" || pvpIsMoveJutsu(jutsu)));
    // Self-target = not a ground/Move jutsu AND (declares SELF or touches no
    // opponent). Mirrors api/pvp/move.ts (selfTarget / affectsOpponent).
    const pvpIsSelfTargetJutsu = (jutsu: Jutsu | null | undefined) =>
        Boolean(jutsu) && !pvpIsGroundTargetJutsu(jutsu) && (jutsu!.target === "SELF" || !pvpAffectsOpponent(jutsu!));
    const boardMyPos = session ? (role === "p1" ? session.p1.pos : session.p2.pos) : -1;
    const boardOppPos = session ? (role === "p1" ? session.p2.pos : session.p1.pos) : -1;
    const jutsuRange = pendingJutsuDirect ? Math.max(1, Number(pendingJutsuDirect.range) || 4) : 0;
    const allTiles = useMemo(() => Array.from({ length: gridWidth * gridHeight }, (_, i) => i), [gridWidth, gridHeight]);
    const pvpBarrierTiles = useMemo(
        () => session
            ? activeBarrierTilesForDisplay([...session.p1.statuses, ...session.p2.statuses], session.round, gridWidth * gridHeight)
            : new Set<number>(),
        [session?.p1.statuses, session?.p2.statuses, session?.round, gridWidth, gridHeight],
    );
    const moveAdjacentTiles = useMemo(() => new Set(selectedActionId === "move" ? pvpHexNeighbors(boardMyPos).filter(t => t !== boardOppPos && !pvpBarrierTiles.has(t)) : []), [selectedActionId, boardMyPos, boardOppPos, pvpBarrierTiles]);
    // Range glow + opponent click-target are for jutsu that reach the enemy. A
    // self/buff jutsu only ever targets the caster's own tile (selfTargetTile
    // below), so exclude it here — otherwise the enemy hex would light up and a
    // click on the enemy would fire a self-buff at the wrong tile.
    const jutsuRangeTiles = useMemo(() => new Set(pendingJutsuDirect && !pvpIsSelfTargetJutsu(pendingJutsuDirect) ? allTiles.filter(t => t !== boardMyPos && pvpDist(boardMyPos, t) <= jutsuRange) : []), [pendingJutsuDirect, boardMyPos, jutsuRange, allTiles]);
    // A buff tile without Move may also go under the caster's own feet
    // (mirrors api/combat-core/resolve-jutsu-action.ts).
    const pendingBuffTileOnSelf = Boolean(pendingJutsuDirect && isBuffTileJutsu(pendingJutsuDirect) && !pvpIsMoveJutsu(pendingJutsuDirect));
    const groundJutsuTiles = useMemo(() => new Set(pvpIsGroundTargetJutsu(pendingJutsuDirect) ? allTiles.filter(t => (t !== boardMyPos || pendingBuffTileOnSelf) && t !== boardOppPos && !pvpBarrierTiles.has(t) && pvpDist(boardMyPos, t) <= jutsuRange) : []), [pendingJutsuDirect, pendingBuffTileOnSelf, boardMyPos, boardOppPos, jutsuRange, allTiles, pvpBarrierTiles]);
    // Instant ground effects cover the full caster range as soon as they are
    // armed. Movement effects and buff tiles preview their one hex on hover.
    const groundJutsuAffectedTiles = useMemo(() => {
        if (pendingJutsuDirect?.method === "INSTANT_EFFECT" && !isBuffTileJutsu(pendingJutsuDirect) && groundJutsuTiles.size > 0) {
            return jutsuImpactPreviewTiles("INSTANT_EFFECT", [...groundJutsuTiles][0]!, allTiles, pvpDist, pvpHexNeighbors, false, { casterPos: boardMyPos, range: jutsuRange });
        }
        if (pendingJutsuDirect && pvpIsGroundTargetJutsu(pendingJutsuDirect) && hoveredPvpTile !== null && groundJutsuTiles.has(hoveredPvpTile)) {
            const impact = jutsuImpactPreviewTiles(pendingJutsuDirect.method, hoveredPvpTile, allTiles, pvpDist, pvpHexNeighbors);
            // A pure movement jutsu has no damage area; its hovered destination is
            // still the impact/landing marker and must stand out from reachable range.
            if (impact.size === 0) impact.add(hoveredPvpTile);
            return impact;
        }
        return new Set<number>();
    }, [pendingJutsuDirect, hoveredPvpTile, groundJutsuTiles, allTiles, boardMyPos, jutsuRange]);
    // Opponent-targeted area methods (especially AOE_BURST) — show their impact
    // area whenever the enemy is in range.
    const opponentJutsuAffectedTiles = useMemo(() => pendingJutsuDirect && !pvpIsGroundTargetJutsu(pendingJutsuDirect) && !pvpIsSelfTargetJutsu(pendingJutsuDirect) && jutsuRangeTiles.has(boardOppPos)
        ? jutsuImpactPreviewTiles(pendingJutsuDirect.method, boardOppPos, allTiles, pvpDist, pvpHexNeighbors, true)
        : new Set<number>(),
        [pendingJutsuDirect, boardOppPos, jutsuRangeTiles, allTiles]);

    const myAppearance = spectatorOrigin || amSpectatorLive ? session?.[role].character : character;
    const oppAppearance = session?.[role === "p1" ? "p2" : "p1"].character;
    const myModelSprite = useBattlefieldModelSprite(generatedFighterModel(myAppearance));
    const oppModelSprite = useBattlefieldModelSprite(generatedFighterModel(oppAppearance));
    if (!session) return (
        <CombatInstance className={`arena-bg-${currentBiome}${currentSector === 99 ? " arena-bg-deathsgate" : ""}`}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%" }}>
                <div className="card" style={{ textAlign: "center", padding: "2rem" }}>
                    <h2>PvP Battle</h2>
                    <p style={{ color: sessionLoadFailure ? "var(--red-300)" : "var(--text-dim)" }}>
                        {sessionLoadFailure || "Connecting to the battle…"}
                    </p>
                    {spectatorOrigin && <button type="button" onClick={() => exitBattle(returnTarget)}>Stop watching</button>}
                    {sessionLoadFailure && (
                        <div className="menu">
                            <button type="button" onClick={() => {
                                setSessionLoadFailure("");
                                setSessionRetryKey(value => value + 1);
                            }}>Retry connection</button>
                            {spectatorOrigin ? null : sessionExitCheck === "safe" ? (
                                <button type="button" onClick={() => exitBattle(returnTarget)}>Leave battle</button>
                            ) : (
                                <button type="button" disabled={sessionExitCheck === "checking"} onClick={() => void verifyPendingSessionBeforeExit()}>
                                    {sessionExitCheck === "checking" ? "Checking the battle…" : "Check before leaving"}
                                </button>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </CombatInstance>
    );

    const me = role === "p1" ? session.p1 : session.p2;
    const opp = role === "p1" ? session.p2 : session.p1;
    // Spectator detection: character name doesn't match either fighter
    const amSpectator = character.name.trim().toLowerCase() !== session.p1.name.trim().toLowerCase()
        && character.name.trim().toLowerCase() !== session.p2.name.trim().toLowerCase();
    const myPos = me.pos;
    const oppPos = opp.pos;
    // Animated avatar cells (lag behind myPos/oppPos to walk the hex path).
    const myPathPos = role === "p1" ? p1AnimPos : p2AnimPos;
    const oppPathPos = role === "p1" ? p2AnimPos : p1AnimPos;
    const myAp = role === "p1" ? session.ap.p1 : session.ap.p2;
    const oppAp = role === "p1" ? session.ap.p2 : session.ap.p1;
    const myCooldowns = role === "p1" ? session.cooldowns.p1 : session.cooldowns.p2;
    const bothJoined = session.joined?.p1 === true && session.joined?.p2 === true;
    const isMyTurn = !amSpectator && bothJoined && session.activePlayer === role;
    const displayedMyTurn = bothJoined && (amSpectator ? session.activePlayer === role : isMyTurn);
    const displayedTurnName = displayedMyTurn ? me.name : opp.name;
    const awaitingFighterName = session.joined?.p1 !== true ? session.p1.name
        : session.joined?.p2 !== true ? session.p2.name : opp.name;
    const done = session.status === "done";
    const playedRound = done ? Math.min(session.round, COMBAT_MAX_ROUNDS) : session.round;
    const iWon = (session.winner === "p1" && role === "p1") || (session.winner === "p2" && role === "p2");
    const isDraw = session.winner === "draw";
    const battleOutcome: PvpBattleOutcome = isCancelledUnstartedPvpDuel(session)
        ? "cancelled"
        : isDraw
        ? "draw"
        : amSpectator
            ? "spectator"
            : iWon
                ? "victory"
                : session.fleedBy === role
                    ? "escaped"
                    : "defeat";
    // Environment comes from the SEALED session (what the server actually used
    // for terrain/weather math), not the live world props — so the displayed
    // terrain/weather always matches server-resolved damage. Ranked seals
    // 'central' / no weather; legacy sessions (pre-seal) fall back to props.
    const arenaBiome: Biome = (session.biome && terrainEffects[session.biome]) ? session.biome : currentBiome;
    const weatherSealed = session.weatherPositiveElement !== undefined || session.weatherNegativeElement !== undefined;
    const weatherPosEl = weatherSealed ? (session.weatherPositiveElement ?? "") : weatherEffects[currentWeather].positiveElement;
    const weatherNegEl = weatherSealed ? (session.weatherNegativeElement ?? "") : weatherEffects[currentWeather].negativeElement;
    // Name the SEALED sky too, not just its modifiers. Reading the name off
    // `currentWeather` put the wrong label beside the right numbers whenever a
    // weather window turned between entering the sector and starting the fight.
    const weatherName = weatherEffects[weatherSealed ? weatherFromElements(weatherPosEl, weatherNegEl) : currentWeather].name;
    const localJutsuArtById: Record<string, string> = {};
    const localItemArtById: Record<string, string> = {};
    if (!amSpectator) {
        for (const jutsu of equippedJutsu) {
            if (jutsu.id && typeof jutsu.image === "string" && jutsu.image) localJutsuArtById[jutsu.id] = jutsu.image;
        }
        for (const item of equippedItems) {
            if (item.id && typeof item.image === "string" && item.image) localItemArtById[item.id] = item.image;
        }
    }
    const sessionEquippedJutsuRaw = Array.isArray(me.character?.jutsu)
        ? (me.character.jutsu as Jutsu[]).map((raw) => {
            // Keep explicit utility and offense flags from the sealed fighter.
            // A 40 AP strike can opt out of the usual utility convention.
            const jutsu = normalizeJutsu(raw);
            return {
                ...jutsu,
                ...(typeof raw.isUtility === "boolean" ? { isUtility: raw.isUtility, type: raw.type ?? jutsu.type } : {}),
                ...(raw.bloodlineRank ? { bloodlineRank: raw.bloodlineRank } : {}),
                image: localJutsuArtById[jutsu.id] || jutsu.image || sharedImages['jutsu:' + jutsu.id] || "",
            };
        })
        : equippedJutsu;
    // Preserve the profile's display-order preferences, limited to this fight's sealed techniques.
    const sessionJutsuSlotIds = combatJutsuSlotIds(character.equippedJutsuIds, sessionEquippedJutsuRaw);
    const sessionEquippedJutsu = amSpectator
        ? sessionEquippedJutsuRaw
        : [...sessionEquippedJutsuRaw].sort((a, b) => {
            const ia = sessionJutsuSlotIds.indexOf(a.id);
            const ib = sessionJutsuSlotIds.indexOf(b.id);
            return (ia < 0 ? Number.MAX_SAFE_INTEGER : ia) - (ib < 0 ? Number.MAX_SAFE_INTEGER : ib);
        });
    const sessionEquippedItems = Array.isArray(me.character?.pvpItems)
        ? (me.character.pvpItems as GameItem[]).map(item => ({
            ...item,
            image: resolveItemArtwork(
                localItemArtById[item.id] || item.image || sharedImages['item:' + item.id],
                starterItemArtworkFor(item.id),
            ),
        }))
        : equippedItems;
    function clearPendingPvpJutsu() {
        setPendingJutsuId("");
        setPendingJutsuDirect(null);
    }

    function clearSubmittedPvpJutsu(jutsuId: string) {
        setPendingJutsuId(current => current === jutsuId ? "" : current);
        setPendingJutsuDirect(current => current?.id === jutsuId ? null : current);
    }

    function armPendingPvpJutsu(jutsu: Jutsu) {
        setPendingJutsuId(jutsu.id);
        setPendingJutsuDirect(jutsu);
    }

    const latestPendingJutsu = sessionEquippedJutsu.find(j => j.id === pendingJutsuId) ?? null;
    const pendingJutsu = latestPendingJutsu ?? pendingJutsuDirect;
    const inspectedJutsu = sessionEquippedJutsu.find(j => j.id === inspectedJutsuId) ?? null;
    // pvpIsMoveJutsu / pvpIsGroundTargetJutsu / pvpIsSelfTargetJutsu are defined
    // once above the `if (!session)` guard (targeting-overlay block) and in scope here.
    const pvpGroundEffectClass = (jutsu: Jutsu | null | undefined, tileUse: "target" | "affected") => {
        if (!jutsu) return "";
        const tagNames = new Set((jutsu.tags ?? []).map(tag => normalizeTagName(tag.name)));
        const element = jutsu.element;
        if (isBuffTileJutsu(jutsu)) return " ground-effect-sanctuary";
        if (tileUse === "target" && tagNames.has("Move")) return " ground-effect-move";
        if (tagNames.has("Poison") || tagNames.has("Drain") || tagNames.has("Siphon")) return " ground-effect-poison";
        if (tagNames.has("Ignition") || element === "Fire") return " ground-effect-fire";
        if (tagNames.has("Stun") || tagNames.has("Lag") || tagNames.has("Overclock") || element === "Lightning") return " ground-effect-lightning";
        if (tagNames.has("Shield") || tagNames.has("Barrier") || tagNames.has("Absorb") || tagNames.has("Reflect") || tagNames.has("Decrease Damage Taken")) return " ground-effect-guard";
        if (element === "Water") return " ground-effect-water";
        if (element === "Earth") return " ground-effect-earth";
        if (element === "Wind") return " ground-effect-wind";
        return " ground-effect-force";
    };
    const pvpGroundZoneClass = (effect: PvpGroundEffectState | undefined) => {
        if (!effect) return "";
        if (effect.kind === "occupant") return " ground-effect-sanctuary";
        const tagNames = new Set((effect.tags ?? []).map(tag => normalizeTagName(tag.name)));
        // Wide ground fields get an extra pulse so their full area reads clearly.
        const nova = (effect.tiles?.length ?? 0) >= 8 ? " ground-effect-nova" : "";
        if (tagNames.has("Poison")) return " ground-effect-poison" + nova;
        if (tagNames.has("Recoil")) return " ground-effect-fire" + nova;
        if (tagNames.has("Decrease Damage Given")) return " ground-effect-lightning" + nova;
        return " ground-effect-force" + nova;
    };

    // allTiles / jutsuRange / the range + AOE Sets are memoized once above the
    // `if (!session)` guard (targeting-overlay block) and in scope here.
    // Self/buff jutsu: the affected area is the caster's own tile. When such a
    // jutsu is armed we light up that tile as the click target so every jutsu
    // uses the same arm-then-click-target flow (self / opponent / ground).
    const activeGroundEffects = session.groundEffects ?? [];
    const pvpEquippedWeapons = sessionEquippedItems.filter(item => { const s = normalizeEquipmentSlot(item.slot); return s === "hand"; });
    const pvpEquippedThrown = sessionEquippedItems.filter(item => { const s = normalizeEquipmentSlot(item.slot); return s === "thrown"; });
    const pvpEquippedConsumables = sessionEquippedItems.filter(item => { const s = normalizeEquipmentSlot(item.slot); return s === "item" || s === "potion"; });
    // Server-sealed per-fight charges for this fighter's throwables/consumables/
    // potion (api/pvp/session.ts). null = not a tracked consumable (reusable gear
    // or a legacy session) → always available; a number is the uses remaining.
    // Read via a local cast so the App.tsx PvpSessionState type (at the App.size
    // ratchet ceiling) needn't grow two fields for a display-only read.
    const myItemCharges = (session as { itemCharges?: Record<'p1' | 'p2', Record<string, number>> }).itemCharges?.[role] ?? {};
    const pvpItemChargesLeft = (id?: string): number | null => (id && id in myItemCharges) ? myItemCharges[id] : null;
    // pendingWeaponId is set by clicking either a hand weapon OR a thrown
    // weapon card (both call setPendingWeaponId). The lookup has to span
    // both lists or thrown items would have pendingWeapon === null,
    // collapsing pvpWeaponRange to 0 and hiding the range glow entirely.
    const pendingWeapon = [...pvpEquippedWeapons, ...pvpEquippedThrown].find(w => w.id === pendingWeaponId) ?? null;
    // Consumables share the armed equipment ID and the same cancellation path.
    const pendingConsumable = pvpEquippedConsumables.find(item => item.id === pendingWeaponId) ?? null;
    const selfTargetTile = selectedActionId === "basicHeal" || selectedActionId === "cleanse" || pendingConsumable || (pendingJutsu && pvpIsSelfTargetJutsu(pendingJutsu)) ? myPos : -1;
    const pvpWeaponRange = pendingWeapon ? (pendingWeapon.weaponRange ?? (normalizeEquipmentSlot(pendingWeapon.slot) === "thrown" ? 4 : 1)) : 0;
    const weaponRangeTilesSet = new Set(pendingWeapon ? allTiles.filter(t => t !== myPos && pvpDist(myPos, t) <= pvpWeaponRange) : []);
    const basicTargetRangeTiles = new Set(pendingBasicAttack || selectedActionId === "clear"
        ? allTiles.filter(t => t !== myPos && pvpDist(myPos, t) <= (selectedActionId === "clear" ? BASIC_CLEAR_RANGE : 1)) : []);

    const pvpActionAvailability = (
        baseAp: number,
        options: {
            chakraCost?: number;
            staminaCost?: number;
            cooldownRemaining?: number;
            element?: string;
            apModifierMode?: "stack" | "first-active";
        } = {},
    ) => combatActionAvailability({
        statuses: me.statuses,
        round: session.round,
        apModifierMode: "first-active",
        baseAp,
        availableAp: myAp,
        availableChakra: me.chakra,
        availableStamina: me.stamina,
        actionsThisTurn: session.actionsThisTurn,
        maxActions: PVP_MAX_ACTIONS,
        ...options,
    });
    const pvpAdjustedApCost = (base: number) => pvpActionAvailability(base).apCost;
    const pvpJutsuActionAvailability = (
        baseAp: number,
        options: {
            chakraCost?: number;
            staminaCost?: number;
            cooldownRemaining?: number;
            element?: string;
        } = {},
    ) => pvpActionAvailability(baseAp, { ...options, apModifierMode: "stack" });
    const pvpAdjustedJutsuApCost = (base: number) => pvpJutsuActionAvailability(base).apCost;
    const basicAttackAvailability = pvpActionAvailability(40, { staminaCost: 10 });
    const moveAvailability = pvpActionAvailability(30);
    const healAvailability = pvpActionAvailability(60, { chakraCost: 10, cooldownRemaining: myCooldowns.basicHeal ?? 0 });
    const clearAvailability = pvpActionAvailability(60, { cooldownRemaining: myCooldowns.clear ?? 0 });
    const cleanseAvailability = pvpActionAvailability(60, { cooldownRemaining: myCooldowns.cleanse ?? 0 });
    const fleeAvailability = pvpActionAvailability(100);

    async function submitAction(pvpAction: string, pvpTile?: number, pvpJutsuId?: string, pvpItem?: GameItem, opts?: { auto?: boolean; allowWhenNotMyTurn?: boolean }) {
        const currentSession = session;
        if (!currentSession || submitInFlightRef.current || done || !isAccountSessionCurrent()) return;
        if (!isMyTurn && !opts?.allowWhenNotMyTurn) return;
        const internalScopeIsCurrent = continuationFenceRef.current.capture();
        const isCurrentScope = () => internalScopeIsCurrent() && isAccountSessionCurrent();
        const setMoveFeedback = (message: string, revision = currentSession.stateRevision) =>
            setMoveIssue(message ? { revision, message } : null);
        const moveAbort = new AbortController();
        submitInFlightRef.current = moveAbort;
        setSubmitting(true);
        // Hard timeout on the move request. Without this a hung/stalled fetch
        // (slow server, a non-JSON error page that never finishes, a dropped
        // connection) leaves `submitting` stuck true forever — and because the
        // round-timer auto-wait is gated on `!submitting`, the turn freezes until
        // the 90s AFK claim. Aborting after 12s always clears `submitting` (via
        // finally), which re-arms the queued auto-wait so the turn advances.
        const moveTimeout = setTimeout(() => moveAbort.abort(), 12000);
        try {
            // Biome + weather are NOT sent here — the server intentionally
            // ignores them on every move (it would be a trust-the-client hole)
            // and reads from the sealed session instead. Sealing happens at
            // /api/pvp/session POST via pvpSessionEnvironment().
            const body: Record<string, unknown> = {
                battleId, role, action: pvpAction, expectedRevision: currentSession.stateRevision,
            };
            if (opts?.auto) body.auto = true;
            if (pvpTile !== undefined) body.tile = pvpTile;
            if (pvpJutsuId) body.jutsuId = pvpJutsuId;
            if (pvpItem) {
                body.itemId = pvpItem.id;
                body.itemName = pvpItem.name;
                body.itemData = {
                    effectPower: pvpItem.weaponEp ?? 15,
                    type: "Bukijutsu",
                    weaponElement: pvpItem.weaponElement ?? "",
                    weaponRange: pvpItem.weaponRange ?? (normalizeEquipmentSlot(pvpItem.slot) === "thrown" ? 4 : 1),
                    ap: pvpItem.apCost ?? (pvpAction === "item" ? 35 : 40),
                    tags: pvpItem.weaponTags ?? [],
                    weaponEffect: pvpItem.weaponEffect,
                    weaponEffectValue: pvpItem.weaponEffectValue ?? 0,
                };
            }
            // The revision distinguishes a legitimate repeat on a later turn
            // from a retry whose first response was lost. Include the complete
            // intent so changing targets or items creates a fresh token.
            const pending = pvpMoveIntent(pendingMoveRef.current, currentSession.stateRevision, body, () =>
                typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
                    ? crypto.randomUUID()
                    : `mt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
            const moveToken = pending.token;
            pendingMoveRef.current = pending;
            body.moveToken = moveToken;
            const res = await fetch("/api/pvp/move", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
                signal: moveAbort.signal,
            });
            if (res.ok) {
                const moveEnvelope = splitPvpMoveResponse(await res.json());
                const parsed = parsePvpSessionProjection(moveEnvelope.projection, battleId);
                const latest = visibleSession.current;
                if (!isCurrentScope() || !latest || latest.status === "done") return;
                if (parsed.kind === "terminal") {
                    if (pendingMoveRef.current?.token === moveToken) pendingMoveRef.current = null;
                    markSessionUnavailable(parsed.message, isCurrentScope);
                    return;
                }
                if (parsed.kind !== "session") {
                    setMoveFeedback(parsed.message);
                    return;
                }
                const data = parsed.session;
                const decision = decidePvpSessionRevision(latest, data);
                if (decision === "stale" || decision === "foreign") return;
                if (decision === "conflict") {
                    setSession(current => acceptRevision(current, data));
                    return;
                }
                // Structured soft-reject: the action did NOT apply (still my turn,
                // session unchanged on the server). Surface the reason once — the
                // server may have also logged it (message paths), so de-dup on the
                // last line — and KEEP the pending selection so the player can
                // adjust without re-arming. Don't reset the round timer.
                if (moveEnvelope.rejected) {
                    if (pendingMoveRef.current?.token === moveToken) pendingMoveRef.current = null;
                    setMoveFeedback(moveEnvelope.rejected.reason, data.stateRevision);
                    setSession(current => acceptRevision(current, data));
                    return;
                }
                if (pendingMoveRef.current?.token === moveToken) pendingMoveRef.current = null;
                setMoveFeedback("");
                setSession(current => acceptRevision(current, data));
                // Clear only the technique this response actually applied. A
                // late response must never erase a different technique armed
                // after it was submitted.
                if (pvpAction === "jutsu" && pvpJutsuId) clearSubmittedPvpJutsu(pvpJutsuId);
                setSelectedActionId(current => current === pvpAction ? undefined : current);
                if (pvpAction === "item") {
                    setPendingWeaponId(current => current === pvpItem?.id ? "" : current);
                }
                setPvpRoundTimerKey(k => k + 1);
                if (data.activePlayer !== role) {
                    clearPendingPvpJutsu(); setSelectedActionId(undefined);
                    setPendingBasicAttack(false); setPendingWeaponId("");
                }
            } else {
                // Server rejected the move (400/409/429/etc.). Previously
                // this was silently swallowed — the UI looked frozen until
                // the round timer expired. Now: surface the error in the
                // combat log while retaining the pending jutsu so the player
                // can retry or choose a different legal target.
                const errData = await res.json().catch(() => ({} as Record<string, unknown>));
                const errMsg = typeof errData?.error === "string" ? errData.error : "That move may not have gone through. Choose your action again.";
                if (isCurrentScope() && visibleSession.current === currentSession) {
                    // A timeout, an expired login or a rate limit on a retry
                    // can follow a committed move whose reply never arrived.
                    if ([400, 403, 404, 409, 422].includes(res.status) && pendingMoveRef.current?.token === moveToken) {
                        pendingMoveRef.current = null;
                    }
                    if (res.status === 409 && pvpAction !== "cancel-unjoined" && /no-contest/i.test(errMsg)) {
                        markSessionUnavailable("This ranked battle ended as a no-contest.", isCurrentScope);
                        return;
                    }
                    if (res.status === 404 || (res.status === 409 && /session is no longer active/i.test(errMsg))) {
                        markSessionUnavailable("The battle session is unavailable or expired.", isCurrentScope);
                        return;
                    }
                    console.warn("[pvp/move]", res.status, errMsg);
                    setMoveFeedback(errMsg);
                    setSelectedActionId(undefined);
                    setPendingBasicAttack(false);
                    setPendingWeaponId("");
                }
            }
        } catch (err) {
            // Network error or 12s timeout. Leave selections so the player can
            // retry; surface a timeout so a stalled turn doesn't look silently
            // frozen. The round-timer auto-wait re-fires once `submitting` clears.
            if (isCurrentScope() && visibleSession.current === currentSession) {
                setMoveFeedback((err as { name?: string } | null)?.name === "AbortError"
                    ? "Move timed out. Retry the same action to check whether it landed."
                    : "The move response was lost. Retry the same action to check whether it landed.");
            }
        }
        finally {
            clearTimeout(moveTimeout);
            if (submitInFlightRef.current === moveAbort) {
                submitInFlightRef.current = null;
                if (isCurrentScope()) setSubmitting(false);
            }
        }
    }

    function armBasicAction(action: "move" | "basicHeal" | "cleanse" | "clear") {
        if (!isMyTurn || submitting || done) return;
        setInspectedJutsuId(""); setInspectedWeaponId("");
        clearPendingPvpJutsu(); setPendingBasicAttack(false); setPendingWeaponId("");
        setSelectedActionId(current => current === action ? undefined : action);
    }

    function handleTileClick(tileIdx: number) {
        if (!isMyTurn || submitting || done) return;
        if ((selectedActionId === "basicHeal" || selectedActionId === "cleanse") && tileIdx === myPos) {
            submitAction(selectedActionId); return;
        }
        if (pendingConsumable && tileIdx === myPos) {
            submitAction("item", undefined, undefined, pendingConsumable); return;
        }
        if (selectedActionId === "clear" && tileIdx === oppPos && basicTargetRangeTiles.has(tileIdx)) {
            submitAction("clear"); return;
        }
        if (selectedActionId === "move" && moveAdjacentTiles.has(tileIdx)) {
            setSelectedActionId(undefined); submitAction("move", tileIdx); return;
        }
        if (pendingJutsuId && pendingJutsu && pvpIsSelfTargetJutsu(pendingJutsu) && tileIdx === myPos) {
            const jId = pendingJutsuId;
            submitAction("jutsu", undefined, jId); return;
        }
        if (pendingJutsuId && pendingJutsu && pvpIsGroundTargetJutsu(pendingJutsu) && groundJutsuTiles.has(tileIdx)) {
            const jId = pendingJutsuId;
            submitAction("jutsu", tileIdx, jId); return;
        }
        if (pendingJutsuId && jutsuRangeTiles.has(tileIdx) && tileIdx === oppPos) {
            const jId = pendingJutsuId;
            submitAction("jutsu", tileIdx, jId); return;
        }
        if (pendingBasicAttack && basicTargetRangeTiles.has(tileIdx) && tileIdx === oppPos) {
            setPendingBasicAttack(false);
            submitAction("basicAttack"); return;
        }
        if (pendingWeapon && weaponRangeTilesSet.has(tileIdx) && tileIdx === oppPos) {
            const w = pendingWeapon; setPendingWeaponId("");
            submitAction("weapon", tileIdx, undefined, w); return;
        }
    }

    function selectJutsu(jutsu: Jutsu) {
        if (!isMyTurn || submitting || done) return;
        setInspectedJutsuId(""); setSelectedActionId(undefined);
        setPendingBasicAttack(false); setPendingWeaponId("");
        // Uniform two-step flow for EVERY jutsu: clicking the card only ARMS it
        // and highlights the affected hexes — the cast doesn't fire until the
        // player clicks the actual target tile (handleTileClick): their own tile
        // for a self/buff jutsu, the opponent for a damage/debuff jutsu, or a
        // ground tile for an EMPTY_GROUND / Move jutsu. The self/ground/opponent
        // classification mirrors the server's targeting gate (api/pvp/move.ts via
        // the shared pvpAffectsOpponent contract), so the click always resolves to
        // what the server applies. Arming is a card highlight only — it never
        // writes to the battle log.
        armPendingPvpJutsu(jutsu);
    }

    const fallbackIcon = (j: Jutsu) =>
        <GameArtIcon kind={j.type === "Genjutsu" ? "warning" : "attack"} size={26} />;
    const combatVfxCenters = (fx: PvpCombatVfx) => {
        const footprint = (fx.spec.tiles ?? []).filter(tile => tile >= 0 && tile < gridWidth * gridHeight);
        const tiles = fx.spec.persistent ? footprint : footprint.slice(0, liteFx ? 7 : 14);
        if (tiles.length) return tiles.map(pvpTileCenter);
        const fighter = fx.target === "p1" ? session.p1 : session.p2;
        return [pvpTileCenter(fighter.pos)];
    };
    const renderCombatVfx = (fx: PvpCombatVfx) => {
        const centers = combatVfxCenters(fx);
        const avg = centers.reduce((acc, c) => ({ x: acc.x + c.x, y: acc.y + c.y }), { x: 0, y: 0 });
        const center = { x: avg.x / centers.length, y: avg.y / centers.length };
        const asset = combatVfxAssetFor(fx.spec.key);
        const baseClass = `pvp-combat-vfx pvp-vfx-${fx.spec.key} pvp-vfx-${fx.spec.intensity} pvp-vfx-has-asset pvp-vfx-plane-${asset.plane}${liteFx ? " pvp-vfx-lite" : ""}`;
        const styleFor = (point: { x: number; y: number }, scale = 1) => ({
            left: `${point.x}px`,
            top: `${point.y}px`,
            "--vfx-duration": `${fx.spec.durationMs}ms`,
            "--vfx-scale": scale,
            "--vfx-asset-scale": asset.assetScale,
            "--vfx-asset-lift": `${asset.liftPx}px`,
            "--vfx-asset-opacity": asset.opacity,
        } as React.CSSProperties);
        return (
            <div key={fx.id} className="pvp-combat-vfx-group" aria-hidden="true">
                {centers.length > 1 && centers.map((point, idx) => (
                    <span key={`${fx.id}-tile-${idx}`} className={`${baseClass} pvp-combat-vfx-tile`} style={styleFor(point, 0.72)}>
                        <i className="pvp-vfx-ring" />
                    </span>
                ))}
                <span className={`${baseClass} pvp-combat-vfx-burst`} style={styleFor(center, fx.spec.intensity === "finisher" ? 1.1 : fx.spec.intensity === "heavy" ? 1 : 0.92)}>
                    <i className="pvp-vfx-art">
                        <img className={`pvp-vfx-asset pvp-vfx-asset-${asset.plane}`} src={asset.url} alt="" draggable={false} />
                    </i>
                    <i className="pvp-vfx-ring" />
                    <i className="pvp-vfx-core" />
                    <i className="pvp-vfx-cut" />
                    {!liteFx && <i className="pvp-vfx-sparks" />}
                </span>
            </div>
        );
    };
    const myAvatar = (me.character?.avatarImage as string) || sharedAvatarFor(sharedImages, me.name) || "";
    const oppAvatar = (opp.character?.avatarImage as string) || sharedAvatarFor(sharedImages, opp.name) || "";
    const myFallback = playerBattleFallback(myAppearance, myAvatar);
    const oppFallback = playerBattleFallback(oppAppearance, oppAvatar);
    const mySprite = myModelSprite?.url || myFallback;
    const oppSprite = oppModelSprite?.url || oppFallback;
    const myBoardActor = { id: role, side: "squad" as const, pos: myPos, hp: me.hp };
    const oppBoardActor = { id: role === "p1" ? "p2" : "p1", side: "enemy" as const, pos: oppPos, hp: opp.hp };
    const boardActors = [myBoardActor, oppBoardActor];
    const myDisplayHp = visibleHp(role, me.hp, me.maxHp);
    const oppDisplayHp = visibleHp(oppBoardActor.id, opp.hp, opp.maxHp);


    return (
        <ShinobiCombatShell mode="pvp" className={`pvp-battle-layout${amSpectator ? " pvp-spectator" : ""} arena-bg-${arenaBiome}${currentSector === 99 ? " arena-bg-deathsgate" : ""}`}>
            {(browserOffline || !done && connectionState === "reconnecting") && (
                <div className="pvp-reconnecting-pill" role="status" aria-live="polite">
                    <span className="pvp-reconnecting-dot" />
                    Reconnecting…
                </div>
            )}
            {pvpPrefightCountdown !== null && (
                <div className="pvp-countdown-overlay">
                    <div className="pvp-countdown-box">
                        <div className="pvp-countdown-vs">
                            <span className="pvp-countdown-name">{me.name}</span>
                            <span className="pvp-countdown-badge">VS</span>
                            <span className="pvp-countdown-name">{opp.name}</span>
                        </div>
                        {pvpPrefightFirstActor && (
                            <div className={`pvp-coinflip-result${pvpPrefightFirstActor === role ? " coinflip-win" : " coinflip-lose"}`}>
                                {pvpPrefightFirstActor === role ? `${me.name} goes first!` : `${opp.name} goes first!`}
                            </div>
                        )}
                        <div className="pvp-countdown-number">{pvpPrefightCountdown}</div>
                        <p className="pvp-countdown-label">Battle begins in…</p>
                    </div>
                </div>
            )}
            <CombatHudLayout className={battleChatVisible ? undefined : "combat-log-wide combat-chat-collapsed"}>
                {/* In-grid player HUD — visible on non-xl, hidden on xl via CSS */}
                <CombatSideHud
                    name={amSpectator ? me.name : `${me.name} (You)`}
                    avatar={myAvatar || roleAssassinPortrait}
                    hp={myDisplayHp} maxHp={me.maxHp}
                    chakra={me.chakra} maxChakra={me.maxChakra}
                    stamina={me.stamina} maxStamina={me.maxStamina}
                    shield={me.shield}
                    village={(me.character?.village as string) || ""}
                    turn={playedRound}
                    statuses={me.statuses}
                    currentRound={session.round}
                    isActive={bothJoined && displayedMyTurn && !done}
                    finished={done}
                    level={me.character?.level as number | undefined}
                    power={pvpEarnedPoints(me.character)}
                />

                <CombatHudMain activeTab={battleTabs.tab}>
                    <CombatHudHeader
                        title={biomeLabel(arenaBiome)}
                        subtitle={<>Round {playedRound}/{COMBAT_MAX_ROUNDS} | PvP Duel</>}
                    />

                    <CombatEnvironmentStrip className="combat-grid-environment">
                        <div className="combat-grid-environment-details" role="group" aria-label="Terrain and weather" tabIndex={0}>
                        <span className="twp-strip-biome">{biomeLabel(arenaBiome)}</span>
                        <span className="twp-strip-sep">·</span>
                        <span className="twp-strip-label">Terrain</span>
                        <span className="twp-strip-value">{terrainEffects[arenaBiome].description}</span>
                        {terrainEffects[arenaBiome].playerBuff && (
                            <span className="twp-buff twp-positive">↑ {terrainEffects[arenaBiome].playerBuff}</span>
                        )}
                        <span className="twp-strip-sep">·</span>
                        <span className="twp-strip-label">Weather</span>
                        <span className="twp-strip-value">{weatherName}</span>
                        {weatherPosEl && (
                            <span className="twp-buff twp-positive">↑ {weatherPosEl} +5%</span>
                        )}
                        {weatherNegEl && (
                            <span className="twp-buff twp-negative">↓ {weatherNegEl} -2%</span>
                        )}
                        </div>
                        <CombatGridAppearanceControls appearance={gridAppearance} />
                    </CombatEnvironmentStrip>

                    <CombatApPanel>
                        <div>
                            <strong>{me.name} AP</strong>
                            <div className="hud-bar ap-display-bar"><span style={{ width: `${myAp}%` }} /></div>
                            <small>{myAp}/100 | {done ? "Final" : !bothJoined ? (session.joined?.[role] ? "Ready" : "Joining") : displayedMyTurn ? "Active" : "Waiting"}</small>
                        </div>
                        {(!bothJoined || isMyTurn) && !done ? (
                            <CombatRoundTimer
                                active={!done && pvpPrefightCountdown === null}
                                resetSignal={pvpRoundTimerKey}
                                // Anchor the ring to the SERVER's turn clock, not
                                // to when this component mounted: a refresh
                                // mid-turn used to restart it at a full 45 and
                                // then get auto-passed seconds later. While
                                // `turnStartedAt` is still undefined (the second
                                // fighter has not been seated) it renders a
                                // waiting state instead of counting down to a
                                // stuck 0 whose `wait` the server refuses.
                                anchor={{ turnStartedAt: pvpTurnStartedAt }}
                                opponentName={awaitingFighterName}
                                onExpire={() => setPvpPendingAutoWait(true)}
                            />
                        ) : (
                            <div className="round-timer-display round-timer-inactive">
                                <div className="round-timer-ring">
                                    <span className="round-timer-num">—</span>
                                </div>
                                <small>{done ? "—" : `${displayedTurnName}'s Turn`}</small>
                            </div>
                        )}
                        <div>
                            <strong>{opp.name} AP</strong>
                            <div className="hud-bar enemy-ap-display-bar"><span style={{ width: `${oppAp}%` }} /></div>
                            <small>{oppAp}/100 | {done ? "Final" : !bothJoined ? (session.joined?.[role === "p1" ? "p2" : "p1"] ? "Ready" : "Joining") : !displayedMyTurn ? "Active" : "Waiting"}</small>
                        </div>
                    </CombatApPanel>


                    <CombatBoardStage>
                    <div className={`hex-battlefield hex-${arenaBiome}${currentSector === 99 ? " hex-deathsgate" : ""}`}
                        ref={battlefieldCallbackRef} {...gridAppearance.boardProps}>
                        <div style={(() => {
                            const scaledW = GRID_LAYER_W * effectiveScale;
                            const scaledH = GRID_LAYER_H * effectiveScale;
                            const cW = boardContainerSize.w || (battlefieldRef.current?.clientWidth ?? scaledW);
                            const cH = boardContainerSize.h || (battlefieldRef.current?.clientHeight ?? scaledH);
                            return {
                                position: "absolute" as const,
                                left: `${Math.max(0, (cW - scaledW) / 2)}px`,
                                top: `${Math.max(0, (cH - scaledH) / 2)}px`,
                                width: `${scaledW}px`,
                                height: `${scaledH}px`,
                                overflow: "hidden",
                            };
                        })()}>
                            {/* The sealed sky (what the server used for the ±element math), drawn
                                under the grid. Ranked seals a clear sky and draws nothing. Inside
                                the board wrapper, never before it: the wide-desktop skin addresses
                                the wrapper as `.hex-battlefield > div:first-child`. */}
                            <CombatWeatherLayer
                                biome={currentSector === 99 ? "deathsgate" : arenaBiome}
                                weather={weatherSealed ? weatherFromElements(weatherPosEl, weatherNegEl) : currentWeather}
                            />
                            <div className="hex-grid-layer" ref={gridLayerRef} inert={done} style={{
                                position: "absolute" as const,
                                width: `${GRID_LAYER_W}px`,
                                height: `${GRID_LAYER_H}px`,
                                transform: `scale(${effectiveScale})`,
                                transformOrigin: "top left",
                                left: "0", top: "0",
                            }}>
                                {(() => {
                                    const orbForPos = (animPos: number, isOpp: boolean, altName: string, fighter: { shield: number; statuses: Array<{ name: string }> }) => {
                                        const pos = animPos >= 0 ? animPos : (isOpp ? oppPos : myPos);
                                        const row = Math.floor(pos / gridWidth);
                                        const col = pos % gridWidth;
                                        const ox = col * X_STEP + HEX_W / 2 - ORB / 2;
                                        const oy = row * Y_STEP + (col % 2 === 1 ? HEX_H / 2 : 0) + HEX_H * 0.85 - ORB;
                                        const ward = pvpCombatWardKey(fighter, session.round);
                                        return (
                                            // Walk the hex path between cells instead of snapping (Move / Dash /
                                            // Flicker / Push / ground relocation) with one stable anchor per fighter.
                                            <BattlefieldActor key={isOpp ? "opp-orb" : "me-orb"}
                                                side={isOpp ? "enemy" : "player"}
                                                actorId={isOpp ? (role === "p1" ? "p2" : "p1") : role}
                                                label={altName}
                                                fallbackSprite={isOpp ? oppFallback : myFallback}
                                                sprite={isOpp ? oppSprite : mySprite}
                                                loadedModel={isOpp ? oppModelSprite : myModelSprite}
                                                facing={battlefieldFacingTowardNearest(isOpp ? oppBoardActor : myBoardActor, boardActors, gridWidth)}
                                                style={{ position: "absolute", left: ox, top: oy, width: ORB, height: ORB, zIndex: 10, pointerEvents: "none", transition: ORB_PATH_TRANSITION }}>
                                                {ward && <span className={`pvp-guard-aura pvp-guard-${ward}`} aria-hidden="true" />}
                                            </BattlefieldActor>
                                        );
                                    };
                                    // Always-visible per-fighter HP bar floating above each orb
                                    // (shared FighterHpBadge). Same resolved pos + x/y math as the
                                    // orb so the bar sits over the token and glides with it.
                                    const hpBadgeFor = (animPos: number, isOpp: boolean, hp: number, maxHp: number) => {
                                        const pos = animPos >= 0 ? animPos : (isOpp ? oppPos : myPos);
                                        const row = Math.floor(pos / gridWidth);
                                        const col = pos % gridWidth;
                                        const bx = col * X_STEP + HEX_W / 2 - ORB / 2;
                                        const by = row * Y_STEP + (col % 2 === 1 ? HEX_H / 2 : 0) + HEX_H * 0.85 - ORB - 16;
                                        const headroom = battlefieldSpriteHeadroom(ORB, isOpp ? oppSprite : mySprite);
                                        return (
                                            <FighterHpBadge
                                                key={isOpp ? "opp-hp-badge" : "me-hp-badge"}
                                                left={bx}
                                                top={by - headroom}
                                                width={ORB}
                                                hp={hp}
                                                maxHp={maxHp}
                                                side={isOpp ? "enemy" : "player"}
                                            />
                                        );
                                    };
                                    return (
                                        <>
                                            {orbForPos(myPathPos, false, me.name, me)}
                                            {orbForPos(oppPathPos, true, opp.name, opp)}
                                            {hpBadgeFor(myPathPos, false, myDisplayHp, me.maxHp)}
                                            {hpBadgeFor(oppPathPos, true, oppDisplayHp, opp.maxHp)}
                                        </>
                                    );
                                })()}

                                {pvpMotionFx.map((fx) => {
                                    const from = pvpTileCenter(fx.from);
                                    const to = pvpTileCenter(fx.to);
                                    const dx = to.x - from.x;
                                    const dy = to.y - from.y;
                                    const length = Math.max(18, Math.hypot(dx, dy));
                                    const angle = Math.atan2(dy, dx) * 180 / Math.PI;
                                    const isEnemyFx = fx.fighter !== role;
                                    return (
                                        <div key={fx.id} className={`pvp-dash-fx${isEnemyFx ? " enemy-dash-fx" : ""}`} aria-hidden="true">
                                            <span
                                                className="pvp-dash-trail"
                                                style={{
                                                    left: `${from.x}px`,
                                                    top: `${from.y}px`,
                                                    width: `${length}px`,
                                                    transform: `rotate(${angle}deg)`,
                                                }}
                                            />
                                            <span
                                                className="pvp-dash-ghost"
                                                style={{
                                                    left: `${from.x - ORB / 2}px`,
                                                    top: `${from.y - ORB / 2}px`,
                                                    "--dash-x": `${dx}px`,
                                                    "--dash-y": `${dy}px`,
                                                } as React.CSSProperties}
                                            />
                                            <span
                                                className="pvp-dash-impact"
                                                style={{ left: `${to.x - 24}px`, top: `${to.y - 24}px` }}
                                            />
                                        </div>
                                    );
                                })}

                                {pvpCombatVfx.map(renderCombatVfx)}

                                {pvpHitFx.map((fx) => {
                                    const center = pvpTileCenter(fx.fighter === "p1" ? session.p1.pos : session.p2.pos);
                                    const other = pvpTileCenter(fx.fighter === "p1" ? session.p2.pos : session.p1.pos);
                                    const x = hitLabelX(center.x, other.x, GRID_LAYER_W, ORB);
                                    return (
                                        <span
                                            key={fx.id}
                                            className={`pvp-hit-fx pvp-hit-${fx.kind}`}
                                            style={{ left: `${x}px`, top: `${Math.max(center.y - ORB / 2, 16)}px`, "--hit-dx": `${fx.lane?.dx ?? 0}px`, "--hit-dy": `${fx.lane?.dy ?? 0}px` } as React.CSSProperties}
                                            aria-hidden="true"
                                        >
                                            {fx.kind === "damage" ? "−" : "+"}{fx.amount}
                                        </span>
                                    );
                                })}

                                {Array.from({ length: gridHeight }).map((_, row) =>
                                    Array.from({ length: gridWidth }).map((_, col) => {
                                        const i = row * gridWidth + col;
                                        const tx = col * X_STEP;
                                        const ty = row * Y_STEP + (col % 2 === 1 ? HEX_H / 2 : 0);
                                        const isMyTile = i === myPos;
                                        const isOppTile = i === oppPos;
                                        const isBarrier = pvpBarrierTiles.has(i);
                                        const canMove = moveAdjacentTiles.has(i) ||
                                            Boolean(pendingJutsu && pvpIsMoveJutsu(pendingJutsu) && groundJutsuTiles.has(i));
                                        const isJutsuRange = !isBarrier && (jutsuRangeTiles.has(i) || weaponRangeTilesSet.has(i) || basicTargetRangeTiles.has(i));
                                        const isGroundTarget = groundJutsuTiles.has(i);
                                        const isGroundAffected = groundJutsuAffectedTiles.has(i) || opponentJutsuAffectedTiles.has(i);
                                        const activeGroundEffect = activeGroundEffects.find(effect => effect.tiles.includes(i));
                                        const isActiveGroundEffect = Boolean(activeGroundEffect);
                                        const groundEffectClass = (isGroundTarget || isGroundAffected)
                                            ? pvpGroundEffectClass(pendingJutsu, isGroundAffected ? "affected" : "target")
                                            : isActiveGroundEffect
                                                ? pvpGroundZoneClass(activeGroundEffect)
                                            : "";
                                        const isPendingTarget = (!!pendingJutsuId && i === oppPos && jutsuRangeTiles.has(i)) ||
                                            (!!pendingWeapon && i === oppPos && weaponRangeTilesSet.has(i)) ||
                                            ((pendingBasicAttack || selectedActionId === "clear") && i === oppPos && basicTargetRangeTiles.has(i));
                                        const isSelfTarget = i === selfTargetTile;
                                        const tileOccupant = isBarrier ? "Barrier wall, impassable" : isMyTile ? (amSpectator ? `${me.name} position` : "your position") : isOppTile ? `${opp.name} position` : "empty";
                                        const tilePurpose = isPendingTarget || isSelfTarget
                                            ? "target"
                                            : isGroundTarget
                                                ? "ground target"
                                                : canMove
                                                    ? "move target"
                                                    : isJutsuRange
                                                        ? "in range"
                                                        : null;
                                        const tileLabel = `Tile ${i + 1}, row ${row + 1}, column ${col + 1}: ${tileOccupant}${tilePurpose ? `, ${tilePurpose}` : ""}`;
                                        return (
                                            <button
                                                key={i}
                                                className={`hex-tile${isMyTile ? " hex-player" : ""}${isOppTile ? " hex-enemy" : ""}${isBarrier ? " combat-barrier-tile" : ""}${canMove ? " dash-target-tile" : ""}${isJutsuRange ? " jutsu-range-tile" : ""}${(isGroundAffected || isActiveGroundEffect) ? " ground-affected-tile" : ""}${isGroundTarget ? " ground-target-tile" : ""}${groundEffectClass}${isPendingTarget ? " jutsu-target-tile" : ""}${isSelfTarget ? " jutsu-self-target-tile" : ""}`}
                                                aria-label={tileLabel}
                                                style={{ left: `${tx}px`, top: `${ty}px`, width: `${HEX_W}px`, height: `${HEX_H}px` }}
                                                // Only a ground-target jutsu consumes hoveredPvpTile (impact
                                                // preview). Skip the setState otherwise so dragging the cursor
                                                // across the board doesn't re-render the screen per tile.
                                                onMouseEnter={() => { if (pvpIsGroundTargetJutsu(pendingJutsu)) setHoveredPvpTile(i); }}
                                                onMouseLeave={() => { if (hoveredPvpTile !== null) setHoveredPvpTile(null); }}
                                                onClickCapture={event => { if (event.detail > 1) event.stopPropagation(); }}
                                                onClick={() => handleTileClick(i)}
                                            >
                                                <CombatGridOutline />
                                                {isBarrier ? <span className="combat-barrier-marker" aria-hidden="true">WALL</span> : null}
                                            </button>
                                        );
                                    })
                                )}
                            </div>
                        </div>
                    </div>
                    {done && resultRevealed && showResultPanel ? (
                        <PvpBattleResultPanel
                            outcome={battleOutcome}
                            round={session.round}
                            combatants={`${me.name} vs ${opp.name}`}
                            isSpectator={amSpectator}
                            settlementState={pvpRewardClaimState}
                            settlementNotice={pvpRewardNotice}
                            npcPayReason={pvpNpcPayReason}
                            impactLines={pvpImpactLines}
                            settlementError={pvpRewardClaimError}
                            onRetrySettlement={() => { void claimResolvedPvpReward(); }}
                            onViewBattleLog={() => {
                                battleTabs.setTab("log");
                                setShowResultPanel(false);
                            }}
                            returnLabel={returnLabel}
                            onReturnToBattlefield={() => exitBattle(returnTarget)}
                        />
                    ) : null}
                    </CombatBoardStage>

                    <BattleTabBar tab={battleTabs.tab} setTab={battleTabs.setTab} unread={battleTabs.unread} />
                    {done && resultRevealed && !showResultPanel ? (
                        <div className="card menu">
                            <span>Reviewing the final battle log</span>
                            <button type="button" onClick={() => setShowResultPanel(true)}>View battle result</button>
                        </div>
                    ) : null}

                    {/* Action bar stays visible on the opponent's turn so the player
                        can review their kit and plan. Individual action controls use
                        the native disabled state; inspect/help controls remain usable. */}
                    {/* Basic commands and the jutsu/weapon/item loadout share a
                        single phone panel. `.combat-action-tray` is the one
                        bordered scrollport for both on a phone, and stays
                        `display: contents` everywhere else so each surface keeps
                        the grid area it already had. */}
                    <CombatActionTray player={character.name} hotkeysActive={isMyTurn && !submitting && !done && !amSpectator} onDeselect={() => { clearPendingPvpJutsu(); setPendingBasicAttack(false); setPendingWeaponId(""); setSelectedActionId(undefined); }}>
                        {!done && !amSpectator && (
                            <CombatCommandBar style={!bothJoined || isMyTurn ? undefined : { opacity: 0.55 }}>
                                {canCancelUnstartedPvpDuel(session) && <button type="button" onClick={() => void submitAction("cancel-unjoined", undefined, undefined, undefined, { allowWhenNotMyTurn: true })} disabled={submitting}>
                                    <i className="cmd-icon" aria-hidden="true"><GiRun /></i><span>{submitting ? "Cancelling…" : "Cancel duel"}</span><small>No penalty</small>
                                </button>}
                                <CombatHotkeyButton action="attack" aria-pressed={pendingBasicAttack} className={pendingBasicAttack ? "selected-action" : ""}
                                    onClick={() => { clearPendingPvpJutsu(); setPendingWeaponId(""); setSelectedActionId(undefined); setPendingBasicAttack(v => !v); }}
                                    disabled={!isMyTurn || submitting || !basicAttackAvailability.affordable}>
                                    <i className="cmd-icon" aria-hidden="true"><GiCrossedSwords /></i><span>Attack</span><small>{basicAttackAvailability.apCost} AP<span className="cmd-detail"> | 10 SP | R1</span></small>
                                </CombatHotkeyButton>
                                <CombatHotkeyButton action="move" aria-pressed={selectedActionId === "move"} className={selectedActionId === "move" ? "selected-action" : ""}
                                    onClick={() => armBasicAction("move")}
                                    disabled={!isMyTurn || submitting || !moveAvailability.affordable}>
                                    <i className="cmd-icon" aria-hidden="true"><GiBootPrints /></i><span>Move</span><small>{moveAvailability.apCost} AP<span className="cmd-detail"> / tile</span></small>
                                </CombatHotkeyButton>
                                <CombatHotkeyButton action="heal" onClick={() => armBasicAction("basicHeal")} aria-pressed={selectedActionId === "basicHeal"} className={selectedActionId === "basicHeal" ? "selected-action" : ""}
                                    disabled={!isMyTurn || submitting || !healAvailability.affordable}>
                                    <i className="cmd-icon" aria-hidden="true"><GiHealing /></i><span>Heal</span><small>{healAvailability.apCost} AP<span className="cmd-detail"> | 10 CP | CD {myCooldowns.basicHeal ?? 0}</span></small>
                                </CombatHotkeyButton>
                                <CombatHotkeyButton action="clear" onClick={() => armBasicAction("clear")} aria-pressed={selectedActionId === "clear"} className={selectedActionId === "clear" ? "selected-action" : ""}
                                    disabled={!isMyTurn || submitting || !clearAvailability.affordable || pvpDist(myPos, oppPos) > BASIC_CLEAR_RANGE}
                                    title={`Clear enemy buffs within ${BASIC_CLEAR_RANGE} tiles. Ground effects cannot be cleared.`}>
                                    <i className="cmd-icon" aria-hidden="true"><GiMagicSwirl /></i><span>Clear</span><small>{clearAvailability.apCost} AP<span className="cmd-detail"> | R{BASIC_CLEAR_RANGE} | CD {myCooldowns.clear ?? 0}</span></small>
                                </CombatHotkeyButton>
                                <CombatHotkeyButton action="cleanse" onClick={() => armBasicAction("cleanse")} aria-pressed={selectedActionId === "cleanse"} className={selectedActionId === "cleanse" ? "selected-action" : ""}
                                    disabled={!isMyTurn || submitting || !cleanseAvailability.affordable} title="Remove your negative effects. Ground effects cannot be cleansed.">
                                    <i className="cmd-icon" aria-hidden="true"><GiWaterDrop /></i><span>Cleanse</span><small>{cleanseAvailability.apCost} AP<span className="cmd-detail"> | CD {myCooldowns.cleanse ?? 0}</span></small>
                                </CombatHotkeyButton>
                                <CombatHotkeyButton action="flee" onClick={() => submitAction("flee")} disabled={!isMyTurn || submitting || !fleeAvailability.affordable}>
                                    <i className="cmd-icon" aria-hidden="true"><GiRun /></i><span>Flee</span><small>{fleeAvailability.apCost} AP<span className="cmd-detail"> | 50%</span></small>
                                </CombatHotkeyButton>
                                <CombatHotkeyButton action="endTurn" onClick={() => submitAction("wait")} disabled={!isMyTurn || submitting}>
                                    <i className="cmd-icon" aria-hidden="true"><GiSandsOfTime /></i><span>Wait</span><small>End turn</small>
                                </CombatHotkeyButton>
                            </CombatCommandBar>
                        )}
                        <div
                            className="jutsu-layout-card combat-jutsu-bar"
                            role="region"
                            aria-label="Jutsu, weapons, and items"
                        >
                            {done ? null : amSpectator ? (
                                <>
                                    <div className="card menu">
                                        <span>Watching {session.activePlayer === "p1" ? session.p1.name : session.p2.name}'s turn · Round {playedRound}</span>
                                        <button type="button" onClick={() => exitBattle(returnTarget)}>Stop watching</button>
                                    </div>
                                    {practiceSlotRef && <div className="rh-watch" ref={practiceSlotRef} />}
                                </>
                            ) : (
                                <div style={isMyTurn ? { display: "contents" } : { opacity: 0.6 }}>
                                    {/* Cast/use controls are natively disabled while waiting, but
                                         detail buttons stay interactive for planning. */}
                                    {sessionEquippedJutsu.length === 0 && pvpEquippedWeapons.length === 0 && pvpEquippedThrown.length === 0 && pvpEquippedConsumables.length === 0 ? (
                                        <div className="summary-box">No equipped jutsus or items. Equip from Profile.</div>
                                    ) : (
                                        <div className="combat-equipped-jutsu-grid">
                                            {/* ── Jutsu cards ── */}
                                            {sessionEquippedJutsu.map(j => {
                                                const art = jutsuArtSrc(j.id, j.image, j.name);
                                                const cooldownRemaining = myCooldowns[j.id] ?? 0;
                                                const availability = pvpJutsuActionAvailability(j.ap ?? 40, {
                                                    chakraCost: j.chakraCost ?? 0,
                                                    staminaCost: j.staminaCost ?? 0,
                                                    cooldownRemaining,
                                                    element: j.element,
                                                });
                                                const onCooldown = availability.onCooldown;
                                                const isArmed = pendingJutsuId === j.id;
                                                const title = [
                                                    j.name,
                                                    `${availability.apCost} AP`,
                                                    `Range ${j.range}`,
                                                    availability.chakraCost > 0 ? `${availability.chakraCost} CP` : "",
                                                    availability.staminaCost > 0 ? `${availability.staminaCost} SP` : "",
                                                    availability.sealed ? "Elementally sealed" : "",
                                                    onCooldown ? `CD ${cooldownRemaining}` : "",
                                                ].filter(Boolean).join(" | ");
                                                return (
                                                    <div key={j.id} className={`combat-jutsu-card-wrap${isArmed ? " selected-action" : ""}${onCooldown ? " jutsu-cooling" : ""}`}>
                                                        {onCooldown && <span className="combat-cd-badge combat-jutsu-cd-badge" title={`${cooldownRemaining} turn(s) until ready`}><span className="combat-cd-prefix">CD </span>{cooldownRemaining}</span>}
                                                        <CombatHotkeyButton action={jutsuHotkey(j.id, sessionJutsuSlotIds)}
                                                            type="button"
                                                            className={`combat-jutsu-button${isArmed ? " selected-action" : ""}${onCooldown ? " jutsu-on-cooldown" : ""}`}
                                                            title={title}
                                                            onClick={() => !onCooldown && selectJutsu(j)}
                                                            disabled={!isMyTurn || submitting || !availability.affordable}
                                                        >
                                                            <span className="combat-jutsu-thumb" style={cardArtBackdrop(art)}>
                                                                <strong className="combat-jutsu-fallback-icon" aria-hidden="true">{fallbackIcon(j)}</strong>
                                                                {art && <img src={art} alt="" draggable={false} />}
                                                            </span>
                                                            <span className="combat-jutsu-name">{j.name}</span>
                                                            {/* "CD 0" is noise on every card; an ACTIVE cooldown already
                                                                shows as the corner pip. Dropping it keeps the cost line
                                                                inside the card without truncating. */}
                                                            <CombatJutsuMeta
                                                                character={character}
                                                                jutsu={j}
                                                                apCost={availability.apCost}
                                                                activeCooldown={cooldownRemaining}
                                                                sealedResourceCosts={{
                                                                    chakraCost: j.chakraCost ?? 0,
                                                                    staminaCost: j.staminaCost ?? 0,
                                                                }}
                                                            />
                                                        </CombatHotkeyButton>
                                                        <button type="button" className="combat-jutsu-help"
                                                            id={`pvp-combat-detail-trigger-jutsu-${j.id}`}
                                                            aria-haspopup="dialog"
                                                            aria-controls={`pvp-combat-detail-jutsu-${j.id}`}
                                                            aria-expanded={inspectedJutsuId === j.id}
                                                            aria-label={`View ${j.name} jutsu details`}
                                                            onClick={() => {
                                                                setInspectedWeaponId("");
                                                                setInspectedJutsuId(inspectedJutsuId === j.id ? "" : j.id);
                                                            }}
                                                            title={`View ${j.name} details`}>
                                                            <span className="combat-help-glyph" aria-hidden="true">?</span>
                                                        </button>
                                                    </div>
                                                );
                                            })}

                                            {/* ── Weapon cards (green) ── */}
                                            {pvpEquippedWeapons.map(item => {
                                                const slot = normalizeEquipmentSlot(item.slot);
                                                const wRange = item.weaponRange ?? (slot === "thrown" ? 4 : 1);
                                                const isArmed = pendingWeaponId === item.id;
                                                // Named (hand) weapons honour their CD server-side — grey
                                                // out + show the remaining turns, matching the jutsu cards.
                                                // Server keys this 'weapon:<id>' (api/pvp/move.ts) so it
                                                // can't collide with a jutsu or combat-item cooldown.
                                                const wCd = myCooldowns[`weapon:${item.id}`] ?? 0;
                                                const availability = pvpActionAvailability(item.apCost ?? 40, { cooldownRemaining: wCd });
                                                const apCost = availability.apCost;
                                                const onCooldown = availability.onCooldown;
                                                return (
                                                    <div className={`combat-jutsu-card-wrap combat-item-card-wrap combat-weapon-card${isArmed ? " selected-action" : ""}${onCooldown ? " jutsu-on-cooldown" : ""}`} key={item.id}>
                                                        {onCooldown && <span className="combat-cd-badge" title={`${wCd} turn(s) until ready`}>{wCd}</span>}
                                                        <CombatHotkeyButton action={equipmentHotkey(item.id, me.character?.equipment ?? character.equipment)}
                                                            type="button"
                                                            className={`combat-jutsu-button combat-item-button rarity-${item.rarity}${isArmed ? " selected-action" : ""}${onCooldown ? " jutsu-on-cooldown" : ""}`}
                                                            title={combatItemTooltip(item, { action: "Weapon", apCost, range: wRange, cooldown: wCd })}
                                                            onClick={() => { if (onCooldown) return; setInspectedJutsuId(""); setInspectedWeaponId(""); clearPendingPvpJutsu(); setSelectedActionId(undefined); setPendingBasicAttack(false); setPendingWeaponId(v => v === item.id ? "" : item.id); }}
                                                            disabled={!isMyTurn || submitting || !availability.affordable}>
                                                            <span className="combat-jutsu-thumb combat-item-thumb" style={cardArtBackdrop(item.image)}>
                                                                <strong className="combat-jutsu-fallback-icon" aria-hidden="true"><GameArtIcon kind="attack" size={25} /></strong>
                                                                {item.image && <img src={item.image} alt="" draggable={false} />}
                                                            </span>
                                                            <span className="combat-jutsu-name">{item.name}</span>
                                                            <span className="combat-jutsu-info">{apCost} AP | R{wRange}{onCooldown ? ` | CD ${wCd}` : ""}</span>
                                                        </CombatHotkeyButton>
                                                        <button type="button" className="combat-jutsu-help"
                                                            id={`pvp-combat-detail-trigger-item-${item.id}`}
                                                            aria-haspopup="dialog"
                                                            aria-controls={`pvp-combat-detail-item-${item.id}`}
                                                            aria-expanded={inspectedWeaponId === item.id}
                                                            aria-label={`View ${item.name} weapon details`}
                                                            onClick={() => {
                                                                setInspectedJutsuId("");
                                                                setInspectedWeaponId(inspectedWeaponId === item.id ? "" : item.id);
                                                            }}
                                                            title={`View ${item.name} details`}>
                                                            <span className="combat-help-glyph" aria-hidden="true">i</span>
                                                        </button>
                                                    </div>
                                                );
                                            })}

                                            {/* ── Thrown weapon cards (green) ── */}
                                            {realPvpItemsDisabled
                                                && (pvpEquippedThrown.length > 0 || pvpEquippedConsumables.length > 0)
                                                && <p className="combat-action-hint">Consumables and thrown weapons are disabled for this fight.</p>}
                                            {pvpEquippedThrown.map(item => {
                                                const wRange = item.weaponRange ?? 4;
                                                const isArmed = pendingWeaponId === item.id;
                                                const chargesLeft = pvpItemChargesLeft(item.id);
                                                const depleted = chargesLeft != null && chargesLeft <= 0;
                                                const countSuffix = chargesLeft != null ? ` ×${chargesLeft}` : "";
                                                // Thrown weapons also honour their CD server-side — grey
                                                // out + show the remaining turns like the jutsu cards.
                                                // Server keys this 'weapon:<id>' too (thrown shares the
                                                // same 'weapon' action branch as hand weapons).
                                                const wCd = myCooldowns[`weapon:${item.id}`] ?? 0;
                                                const availability = pvpActionAvailability(item.apCost ?? 40, { cooldownRemaining: wCd });
                                                const apCost = availability.apCost;
                                                const onCooldown = availability.onCooldown;
                                                return (
                                                    <div className={`combat-jutsu-card-wrap combat-item-card-wrap combat-weapon-card${isArmed ? " selected-action" : ""}${onCooldown ? " jutsu-on-cooldown" : ""}`} key={item.id}>
                                                        {onCooldown && <span className="combat-cd-badge" title={`${wCd} turn(s) until ready`}>{wCd}</span>}
                                                        <CombatHotkeyButton action={equipmentHotkey(item.id, me.character?.equipment ?? character.equipment)}
                                                            type="button"
                                                            className={`combat-jutsu-button combat-item-button rarity-${item.rarity}${isArmed ? " selected-action" : ""}${onCooldown ? " jutsu-on-cooldown" : ""}`}
                                                            title={combatItemTooltip(item, {
                                                                action: "Throwable",
                                                                apCost,
                                                                range: wRange,
                                                                charges: chargesLeft,
                                                                cooldown: wCd,
                                                                unavailable: realPvpItemsDisabled ? "Disabled for this fight" : depleted ? "No uses left this battle" : undefined,
                                                            })}
                                                            onClick={() => { if (onCooldown || realPvpItemsDisabled) return; setInspectedJutsuId(""); setInspectedWeaponId(""); clearPendingPvpJutsu(); setSelectedActionId(undefined); setPendingBasicAttack(false); setPendingWeaponId(v => v === item.id ? "" : item.id); }}
                                                            disabled={!isMyTurn || realPvpItemsDisabled || submitting || depleted || !availability.affordable}>
                                                            <span className="combat-jutsu-thumb combat-item-thumb" style={cardArtBackdrop(item.image)}>
                                                                <strong className="combat-jutsu-fallback-icon" aria-hidden="true"><GameArtIcon kind="attack" size={25} /></strong>
                                                                {item.image && <img src={item.image} alt="" draggable={false} />}
                                                            </span>
                                                            <span className="combat-jutsu-name">{item.name}</span>
                                                            <span className="combat-jutsu-info">Thrown · {apCost} AP | R{wRange}{countSuffix}{onCooldown ? ` | CD ${wCd}` : ""}</span>
                                                        </CombatHotkeyButton>
                                                        <button type="button" className="combat-jutsu-help"
                                                            id={`pvp-combat-detail-trigger-item-${item.id}`}
                                                            aria-haspopup="dialog"
                                                            aria-controls={`pvp-combat-detail-item-${item.id}`}
                                                            aria-expanded={inspectedWeaponId === item.id}
                                                            aria-label={`View ${item.name} weapon details`}
                                                            onClick={() => {
                                                                setInspectedJutsuId("");
                                                                setInspectedWeaponId(inspectedWeaponId === item.id ? "" : item.id);
                                                            }}
                                                            title={`View ${item.name} details`}>
                                                            <span className="combat-help-glyph" aria-hidden="true">i</span>
                                                        </button>
                                                    </div>
                                                );
                                            })}

                                            {/* ── Consumable cards (red) ── */}
                                            {pvpEquippedConsumables.map(item => {
                                                const isArmed = pendingWeaponId === item.id;
                                                const chargesLeft = pvpItemChargesLeft(item.id);
                                                const depleted = chargesLeft != null && chargesLeft <= 0;
                                                const countSuffix = chargesLeft != null ? ` ×${chargesLeft}` : "";
                                                // Combat items (pills / smoke bomb) honour their CD
                                                // server-side — grey out + show the remaining turns like
                                                // the weapon cards. Restore-only potions carry no CD, so
                                                // wCd stays 0 and they never grey for this reason. Server
                                                // keys this 'item:<id>' (api/pvp/move.ts).
                                                const wCd = myCooldowns[`item:${item.id}`] ?? 0;
                                                const availability = pvpActionAvailability(item.apCost ?? 35, { cooldownRemaining: wCd });
                                                const apCost = availability.apCost;
                                                const onCooldown = availability.onCooldown;
                                                return (
                                                    <div className={`combat-jutsu-card-wrap combat-item-card-wrap combat-consumable-card${isArmed ? " selected-action" : ""}${onCooldown ? " jutsu-on-cooldown" : ""}`} key={item.id}>
                                                        {onCooldown && <span className="combat-cd-badge" title={`${wCd} turn(s) until ready`}>{wCd}</span>}
                                                        <CombatHotkeyButton action={equipmentHotkey(item.id, me.character?.equipment ?? character.equipment)}
                                                            type="button"
                                                            aria-pressed={isArmed}
                                                            className={`combat-jutsu-button combat-item-button rarity-${item.rarity}${isArmed ? " jutsu-armed" : ""}${onCooldown ? " jutsu-on-cooldown" : ""}`}
                                                            title={combatItemTooltip(item, {
                                                                action: "Consumable",
                                                                apCost,
                                                                charges: chargesLeft,
                                                                cooldown: wCd,
                                                                unavailable: realPvpItemsDisabled ? "Disabled for this fight" : depleted ? "No uses left this battle" : undefined,
                                                            })}
                                                            onClick={() => { if (onCooldown || realPvpItemsDisabled) return; setInspectedJutsuId(""); setInspectedWeaponId(""); clearPendingPvpJutsu(); setSelectedActionId(undefined); setPendingBasicAttack(false); setPendingWeaponId(current => current === item.id ? "" : item.id); }}
                                                            disabled={!isMyTurn || realPvpItemsDisabled || submitting || depleted || !availability.affordable}>
                                                            <span className="combat-jutsu-thumb combat-item-thumb" style={cardArtBackdrop(item.image)}>
                                                                <strong className="combat-jutsu-fallback-icon" aria-hidden="true"><GameArtIcon kind="vitality" size={25} /></strong>
                                                                {item.image && <img src={item.image} alt="" draggable={false} />}
                                                            </span>
                                                            <span className="combat-jutsu-name">{item.name}</span>
                                                            <span className="combat-jutsu-info">{apCost} AP | Use{countSuffix}{onCooldown ? ` | CD ${wCd}` : ""}</span>
                                                        </CombatHotkeyButton>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                    {inspectedWeaponId && (() => {
                                        const w = [...pvpEquippedWeapons, ...pvpEquippedThrown]
                                            .find(x => x.id === inspectedWeaponId);
                                        if (!w) return null;
                                        const slot = normalizeEquipmentSlot(w.slot);
                                        const wRange = w.weaponRange ?? (slot === "thrown" ? 4 : 1);
                                        return (
                                            <CombatDetailPortal
                                                id={`pvp-combat-detail-item-${w.id}`}
                                                labelId={`pvp-combat-detail-label-item-${w.id}`}
                                                triggerId={`pvp-combat-detail-trigger-item-${w.id}`}
                                                onClose={() => setInspectedWeaponId("")}
                                            >
                                                <div className="combat-jutsu-detail-header">
                                                    <div><strong id={`pvp-combat-detail-label-item-${w.id}`}>{w.name}</strong><small>{slot === "thrown" ? "Thrown" : "Melee"}</small></div>
                                                    <button type="button" data-combat-detail-close aria-label="Close combat details" onClick={() => setInspectedWeaponId("")}>x</button>
                                                </div>
                                                <div className="combat-jutsu-detail-grid">
                                                    <span><strong>Type:</strong> Bukijutsu</span>
                                                    <span><strong>Rarity:</strong> {w.rarity}</span>
                                                    <span><strong>AP Cost:</strong> {pvpAdjustedApCost(w.apCost ?? 40)}</span>
                                                    <span><strong>Range:</strong> {wRange}</span>
                                                    <span><strong>Effect Power:</strong> {w.weaponEp ?? 15}</span>
                                                    {w.weaponCooldown != null && w.weaponCooldown > 0 && <span><strong>Cooldown:</strong> {w.weaponCooldown} round(s)</span>}
                                                    {/* Every tag the swing carries, as combat applies it. This used to show
                                                        only the legacy weaponEffect, so a named blade's tags never appeared. */}
                                                    {[
                                                        ...(w.weaponTags ?? []),
                                                        ...(w.weaponEffect && !(w.weaponTags ?? []).some(t => t.name === w.weaponEffect)
                                                            ? [{ name: w.weaponEffect, percent: w.weaponEffectValue ?? 0 }] : []),
                                                    ].map((t, i) => {
                                                        const value = weaponEffectDisplayValue(t.name, t.percent, w);
                                                        return <span key={`${t.name}-${i}`}><strong>{value ? `${t.name}:` : t.name}</strong>{value ? ` ${value}` : ""}</span>;
                                                    })}
                                                </div>
                                                {w.description && <p className="combat-jutsu-detail-desc">{w.description}</p>}
                                            </CombatDetailPortal>
                                        );
                                    })()}
                                    {inspectedJutsu && (() => {
                                        const mastery = battleMastery(character, me.character, inspectedJutsu.id, session.rankedFormatVersion === 1);
                                        const combatMasteryLevel = mastery.level;
                                        const power = battlePower(inspectedJutsu, combatMasteryLevel);
                                        const detailDescription = jutsuDetailDescription(inspectedJutsu, combatMasteryLevel);
                                        return (
                                            <CombatDetailPortal
                                                id={`pvp-combat-detail-jutsu-${inspectedJutsu.id}`}
                                                labelId={`pvp-combat-detail-label-jutsu-${inspectedJutsu.id}`}
                                                triggerId={`pvp-combat-detail-trigger-jutsu-${inspectedJutsu.id}`}
                                                onClose={() => setInspectedJutsuId("")}
                                            >
                                                <div className="combat-jutsu-detail-header">
                                                    <div><strong id={`pvp-combat-detail-label-jutsu-${inspectedJutsu.id}`}>{inspectedJutsu.name}</strong><small>Level {combatMasteryLevel} / {JUTSU_MAX_LEVEL}{mastery.stored > combatMasteryLevel && ` · Rank cap (trained to ${mastery.stored})`}</small></div>
                                                    <button type="button" data-combat-detail-close aria-label="Close combat details" onClick={() => setInspectedJutsuId("")}>x</button>
                                                </div>
                                                <div className="combat-jutsu-detail-grid">
                                                    <span><strong>Type:</strong> {inspectedJutsu.type}</span>
                                                    <span><strong>Element:</strong> {inspectedJutsu.element}</span>
                                                    <span><strong>AP:</strong> {pvpAdjustedJutsuApCost(inspectedJutsu.ap ?? 40)}</span>
                                                    <span><strong>Range:</strong> {inspectedJutsu.range}</span>
                                                    <span><strong>Effect Power:</strong> {power.label}</span>
                                                    <span><strong>Cooldown:</strong> {inspectedJutsu.cooldown}</span>
                                                    <span><strong>Chakra Cost:</strong> {Math.max(0, Number(inspectedJutsu.chakraCost) || 0)}</span>
                                                    <span><strong>Stamina Cost:</strong> {Math.max(0, Number(inspectedJutsu.staminaCost) || 0)}</span>
                                                </div>
                                                {(() => { const t = jutsuTargetingLabel(inspectedJutsu); return <p className="combat-jutsu-detail-desc"><strong style={{ color: "var(--purple-400)" }}><GameArtIcon kind="attack" size={15} /> {t.short}:</strong> {t.detail}</p>; })()}
                                                {detailDescription && <p className="combat-jutsu-detail-desc">{detailDescription}</p>}
                                                <div className="combat-jutsu-effects-list">
                                                    <JutsuEffectCards jutsu={inspectedJutsu} scaledEffectPower={power.power} masteryLevel={combatMasteryLevel} lensDiscipline={playerLensDiscipline(character, savedBloodlines)} />
                                                </div>
                                            </CombatDetailPortal>
                                        );
                                    })()}
                                </div>
                            )}
                        </div>
                    </CombatActionTray>

                    <PlainCombatBattleLog
                        lines={battleLogLines}
                        currentRound={session.round}
                        turnLabel={done ? "Duel complete" : !bothJoined ? `Waiting for ${awaitingFighterName}` : isMyTurn ? "Your Turn" : `${displayedTurnName}'s Turn`}
                        selfName={me.name}
                        oppName={opp.name}
                    />

                    {/* Whose-turn banner — pinned to the board panel's bottom-right
                        corner (absolute, so it takes no grid row). Purely a readout
                        of the session's active role; it drives nothing. */}
                    {!done && bothJoined && (
                        <div className={`combat-turn-banner${isMyTurn ? " ctb-player" : " ctb-enemy"}`} aria-hidden="true">
                            <span className="ctb-name">{displayedTurnName}</span>
                            <span className="ctb-suffix">'s Turn</span>
                        </div>
                    )}
                </CombatHudMain>

                {/* ── Battle chat (in-grid, between battlefield and enemy HUD) ── */}
                <div
                    className={`battle-chat-panel battle-chat-col${battleChatVisible ? "" : " battle-chat-hidden"}`}
                    role="complementary"
                    aria-label="Battle chat"
                >
                    <div className="battle-side-header">
                        <span>Chat{spectatorList.length > 0 ? ` · ${spectatorList.length} spectators` : ""}</span>
                        <button
                            type="button"
                            className="battle-chat-toggle"
                            onClick={() => setBattleChatVisible(v => !v)}
                            title={battleChatVisible ? "Hide chat" : "Show chat"}
                            aria-label={battleChatVisible ? "Hide battle chat" : "Show battle chat"}
                            aria-expanded={battleChatVisible}
                            aria-controls={battleChatVisible ? "battle-chat-feed" : undefined}
                        >
                            {battleChatVisible ? "−" : "+"}
                        </button>
                    </div>
                    {battleChatVisible && (
                        <>
                            {spectatorList.length > 0 && (
                                <div className="battle-chat-spectators">
                                    <span className="battle-chat-spectator-label">Watching:</span> {spectatorList.map(s => s.name).join(", ")}
                                </div>
                            )}
                            <div
                                id="battle-chat-feed"
                                className="battle-chat-messages"
                                ref={battleChatRef}
                                role="log"
                                aria-live="polite"
                                aria-relevant="additions"
                            >
                                {battleChatMessages.length === 0 ? (
                                    <p className="battle-chat-empty">No messages yet.</p>
                                ) : battleChatMessages.map((msg, i) => (
                                    <div key={i} className={`battle-chat-msg ${msg.role === "fighter" ? "chat-fighter" : "chat-spectator"}`}>
                                        <strong>{displayPlayerName(msg.author)}</strong>
                                        <span>{msg.text}</span>
                                    </div>
                                ))}
                            </div>
                            {battleChatError && <p role="status" className="battle-chat-error">{battleChatError}</p>}
                        </>
                    )}
                    <PvpBattleChatForm visible={battleChatVisible} disabled={battleChatLocked} sending={battleChatSending} spectator={amSpectator} onSend={sendBattleChat} />
                </div>

                <CombatSideHud
                    name={opp.name}
                    avatar={oppAvatar || "EN"}
                    hp={oppDisplayHp} maxHp={opp.maxHp}
                    chakra={opp.chakra} maxChakra={opp.maxChakra}
                    stamina={opp.stamina} maxStamina={opp.maxStamina}
                    shield={opp.shield}
                    village={(opp.character?.village as string) || ""}
                    turn={playedRound}
                    statuses={opp.statuses}
                    currentRound={session.round}
                    isActive={bothJoined && !displayedMyTurn && !done}
                    finished={done}
                    level={opp.character?.level as number | undefined}
                    power={pvpEarnedPoints(opp.character)}
                />
            </CombatHudLayout>

            {/* Spectator list is now shown inside the chat panel header */}
        </ShinobiCombatShell>
    );
}

type PvpMotionFx = {
    id: string;
    fighter: "p1" | "p2";
    from: number;
    to: number;
};

type PvpHitFx = {
    id: string;
    fighter: "p1" | "p2";
    amount: number;
    kind: "damage" | "heal";
    /** Lane (px) so simultaneous numbers on one fighter do not stack. */
    lane?: { dx: number; dy: number };
};

type PvpCombatVfx = {
    id: string;
    target: "p1" | "p2";
    spec: CombatVfxSpec;
};
