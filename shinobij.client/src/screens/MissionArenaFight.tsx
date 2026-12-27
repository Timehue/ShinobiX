import { CombatHotkeyButton } from "../components/CombatHotkeys";
import { combatJutsuSlotIds, equipmentHotkey, jutsuHotkey } from "../lib/combat-hotkeys";
import { HOLLOW_GATE_SHINOBI_ROUND_LIMIT, HOLLOW_GATE_LEGACY_SHINOBI_ROUND_LIMIT } from '../../../shared/hollow-gate-round-limit';
import { playerLensDiscipline } from "../lib/player-lens-discipline";
import { sealedPetSummonApCost } from "../../../shared/pet-summon";
import { CombatGridAppearanceControls, CombatGridOutline } from "../components/CombatGridAppearance";
import { useCombatGridAppearance } from "../lib/use-combat-grid-appearance";
import { cardArtBackdrop } from "../lib/card-art-backdrop";
import { combatItemTooltip } from "../lib/combat-item-tooltip";
import { getAllJutsus } from "../lib/jutsu-loadout";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { sameJsonValue } from "../lib/pvp-session-runtime";
import "../styles/battle-skin.css";
import { visiblePoll } from "../lib/poll";
import { retryArenaSettlement } from "../lib/arena-settlement-retry";
import "../styles/mission-arena-fight.css";
import "../components/party-victory.css";
// CombatSideHud's portrait frame (it is node-tested, so it cannot import CSS).
import "../styles/art-backdrop.css";
import { BossFormChip, BossFormCutsceneGate, BossHoldChip } from "../components/BossFormStatus";
import { raisedBossHold } from "../lib/boss-hold-view";
import { useBossFormReveal } from "../lib/boss-form-reveal";
import { bossFormAuraClass, bossFormViewFor } from "../lib/boss-form-view";
import { ShinobiCombatShell } from "../components/ShinobiCombatShell";
import { CombatInstance } from "../components/CombatInstance";
import type { StoryFightTheme } from "../lib/story-fight-theme";
import { playStoryChapterSting, playStoryFinalPhaseSting, playStoryVictorySting, primeStorySfx } from "../lib/story-sfx";
import { buildActionsFromTowerLog, makeBattleEntry } from "../lib/battle-log-history";
import { EMPTY_FIRST_FIGHT_HISTORY, firstFightCoachLine, type FirstFightCoachHistory, type FirstFightLesson } from "../lib/first-fight-coach";
import { GiBoxingGlove, GiCrossedSwords, GiEyeball, GiFireSpellCast, GiTargeted, GiHealthPotion, GiBriefcase,
    // Command-deck glyphs (one per basic action), matching Arena + PvP.
    GiBootPrints, GiHealing, GiMagicSwirl, GiWaterDrop, GiRun, GiSandsOfTime, GiPawPrint } from "../components/icons/LightweightGameIcons";
import type { Character, BattleHistoryEntry } from "../types/character";
import type { JutsuMethod } from "../types/core";
import { JUTSU_MAX_LEVEL } from "../constants/game";
import type {
    ServerArenaAction,
    ServerArenaBeat,
    ServerArenaMovementEvent,
    ServerArenaSession,
    ServerArenaStatus,
    ServerArenaTransport,
    ServerArenaVfxEvent,
} from "../lib/server-arena-runtime";
import {
    towerHexPixel, towerLayerSize, towerHexDistance, towerNeighbors, towerTilesInRange, HEX_W, HEX_H,
} from "../lib/tower-grid";
import { safeCombatVfxSpec, combatVfxAnchorKey, dedupeCombatVfx, type CombatVfxSpec } from "../lib/combat-vfx";
import { combatVfxAssetFor } from "../lib/combat-vfx-assets";
import { prefersLiteCombatFx, prefersReducedMotion } from "../lib/device-tier";
import { CombatWeatherLayer } from "../components/CombatWeatherLayer";
import { findBattlefieldActor, playBattlefieldReaction } from "../lib/battlefield-reactions";
import { useImpactHealth } from "../lib/use-impact-health";
import { aimCast, castBeatMs, fitCast, physicalStrike } from "../lib/battlefield-cues";
import {
    ARENA_IMPACT_LAG_MS,
    ARENA_KO_HOLD_MS,
    ARENA_MOVE_STEP_MS,
    arenaBeatSchedule,
    combatHitFloatLane,
    hitLabelX,
    combatHitLabel,
    combatWeatherSource,
    reactionDirection,
    reactionForHit,
    type CombatActorReactionKind,
} from "../lib/combat-presentation";
import { weatherFromElements } from "../../../shared/sector-weather";
import { useBoardScale } from "../lib/use-board-scale";
import { useBattleTabs } from "../lib/use-battle-tabs";
import { CombatSideHud, type CombatHudStatus } from "../components/CombatSideHud";
import { CombatRoundTimer } from "../components/CombatRoundTimer";
import { BattleTabBar } from "../components/BattleTabBar";
import {
    CombatActionTray,
    CombatApPanel,
    CombatCommandBar,
    CombatEnvironmentStrip,
    CombatHudHeader,
    CombatHudLayout,
    CombatHudMain,
    PlainCombatBattleLog,
} from "../components/CombatHudLayout";
import { CombatJutsuMeta } from "../components/CombatJutsuMeta";
import { AcademyJutsuGuide } from "../components/AcademyJutsuGuide";
import { AcademyClickGuide, type AcademyClickStep } from "../components/AcademyClickGuide";
import { JutsuEffectCards } from "../components/JutsuEffectCards";
import { CombatDetailPortal } from "../components/CombatDetailPortal";
import {
    activeBarrierTilesForDisplay,
    activeCombatDisplayStatuses,
    adjustedCombatApCost,
    combatRejectionMessage,
    isElementallySealedForDisplay,
} from "../lib/combat-action-display";
import { FighterHpBadge } from "../components/FighterHpBadge";
import { BattlefieldActor } from "../components/BattlefieldActor";
import { petVisualVariantClass } from "../lib/pet-visual-variant";
import { petSummonBattleArt } from "../lib/pet-summon-art";
import { battlefieldFacingTowardNearest, battlefieldSpriteHeadroom } from "../lib/battlefield-sprite";
import { jutsuImpactPreviewTiles } from "../lib/jutsu-impact-preview";
import { groundZoneTilesForDisplay } from "../lib/ground-zone-display";
import { getJutsuMastery, scaleJutsuByLevel } from "../lib/jutsu-scaling";
import { jutsuDetailDescription, jutsuTargetingLabel } from "../lib/jutsu-effects";
import { isImageAvatar } from "../lib/avatar";
import { battlefieldAiSprite, defaultAiRivalSprite, publishedAiBattleSprite } from "../lib/battlefield-actor-art";
import { academySparringPartnerImg } from "../lib/academy-ai-art";
import { bundledFighterSprite, generatedFighterModel, playerBattleFallback } from "../lib/battlefield-fighter-art";
import { useBattlefieldModelSprite } from "../lib/use-battlefield-model-sprite";
import { resolveOwnAvatar } from "../lib/own-avatar";

import { getAllItems } from "../lib/items";
import { questItem } from "../../../shared/quest-items";
import type { SavedBloodline, Jutsu, GameItem } from "../types/combat";
import { unavailableCompanionSummonCopy } from "../lib/companion-summon-copy";
import { playerSlug } from "../lib/utils";

import { biomeLabel } from "../data/world";
import { equipSlotForItem } from "../lib/equipment";
import { isBuffTileJutsu, pvpAffectsOpponent, tagMatchesName } from "../lib/tags";
import { hollowGateSessionDirective } from "../../../shared/hollow-gate-telegraph";
import { BASIC_CLEAR_RANGE } from "../../../shared/combat-basic-actions";
import type { OrdinaryPveEncounter } from '../../../shared/ordinary-pve-encounter';
import { ordinaryPvePortrait } from '../lib/ordinary-pve-presentation';
import { aiFightHistoryOutcome, aiFightLeftLabel } from '../lib/ai-fight-result';
import { canonicalBeastPortraitId } from '../lib/ai-fight-art';
import { beastPortrait } from '../data/hunter-art';
import { worldModePortrait } from '../../../shared/world-mode-portrait';
import type { SoloPveTerminalReason } from '../../../shared/solo-pve-terminal';
import { bossReadiness } from '../../../shared/expedition-combat';
import { EncounterDifficultyBadge } from '../components/EncounterDifficultyBadge';
import { captureSoloBattleDebug, downloadSoloBattleDebug } from '../lib/solo-battle-debug';
import type { HollowGateHoundKind } from "../../../shared/hollow-gate-contract";
import { jutsuArtSrc } from "../lib/jutsu-art";

// ─── Solo Arena Fight (missions + story bosses) ───────────────────────────────
// Renders any server-authoritative solo 1v1 session using
// the SAME shell as the normal Arena PvE duel — CombatSideHud dossiers, the
// arena-top-panel header, the dual-AP bar, the identical 12×10 hex board, and the
// basic-action-bar + jutsu/item cards — instead of the tactical "Battle Tower"
// rail layout. The fight is still resolved 100% server-side: every button submits
// an intent through the selected runtime transport and reflects returned state; nothing is
// computed on the client. This closes the "combat looks like an older PvP model"
// gap while keeping the reward-integrity guarantee (the reward is settled on a
// completed server session, not a client-attested outcome).
//
// TWO callers share this screen because their fights are structurally identical
// (all adapt their authority into the presentation-only ServerArenaSession):
//   • Missions (Missions.tsx) — settles via /api/missions/queue-combat-claim.
//   • Story bosses (StoryBossFightHost.tsx) — settles via /api/story/settle and
//     passes `storyTheme` (backdrop/chapter label/boss barks) + a `renderResult`
//     that shows the chapter-reward card. Story presentation is display-only —
//     it never touches stats, damage, or rewards. When `storyTheme` is absent the
//     screen behaves byte-identically to the original mission-only version.
//
// The board geometry is byte-identical to Arena.tsx (HEX_W/HEX_H, odd-q offset,
// 12 wide × 10 tall). Solo combat uses a larger 68px actor anchor so fighters
// stay legible after the board auto-fits into the battlefield surface.
// skin's CSS. A solo fight is always 1v1 (one player vs one boss), so there is no
// squad rail, pylons, hazards, or spire chrome to draw.

type Mode = "idle" | "move" | "attack" | "jutsu" | "weapon" | "clear" | "heal" | "cleanse" | "item" | "summon";

const mobileCombatQuery = "(max-width: 979px)";
function subscribeMobileCombat(onChange: () => void) {
    const media = window.matchMedia(mobileCombatQuery);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
}
const isMobileCombat = () => window.matchMedia(mobileCombatQuery).matches;
type JutsuLike = { id?: string; name?: string; type?: string; element?: string; target?: string; ap?: number; range?: number; effectPower?: number; method?: string; cooldown?: number; chakraCost?: number; staminaCost?: number; image?: string; description?: string; battleDescription?: string; tags?: Array<{ name?: string; percent?: number }> };
type ItemLike = { id?: string; name?: string; slot?: string; rarity?: string; image?: string; description?: string; weaponRange?: number; weaponEp?: number; apCost?: number };
/** A VFX plate in flight on the board. `target` is the anchoring actor's id. */
type ArenaCombatVfx = { id: string; target: string; spec: CombatVfxSpec };
/** A floating hit number / status label over a fighter's tile (cosmetic). */
type ArenaHitFx = { id: string; target: string; tile: number; kind: "damage" | "heal" | "shield" | "status"; label: string; lane: { dx: number; dy: number } };
/** How long a floating number stays mounted (its CSS float is 0.95s). */
const ARENA_HIT_FX_MS = 1000;
const bossProgress = { hit: 'Needs a hit', duel: 'Holds remaining', form: 'Forms remaining', ready: 'Ready to share victory' };

const ORB = 68;             // larger solo-combat actors; still centred over the hex
const ATTACK_AP = 40, MOVE_AP = 30, UTILITY_AP = 60, MAX_ACTIONS = 5;
// The server resolves a whole AI turn before returning it. Replay its recorded
// adjacent Move events at a readable cadence instead of gliding directly from
// the turn's first tile to its final tile. The cadence equals the actors' tile
// glide, so consecutive steps read as one walk with no pause between them; the
// same timeline (lib/combat-presentation arenaBeatSchedule) also spaces the
// turn's plates, numbers and hit reactions so the enemy visibly arrives BEFORE
// its strike lands instead of the whole reply firing on one frame.
const ENEMY_MOVEMENT_STEP_MS = ARENA_MOVE_STEP_MS;

// Which jutsu school the biome's +10% terrain buff favors (mirrors the server's
// combat-core terrainMultiplier), for the terrain strip readout.
const BIOME_SCHOOL: Record<string, string> = { forest: "Taijutsu", snow: "Bukijutsu", volcano: "Ninjutsu", shadow: "Genjutsu" };

// A Move-tagged jutsu (Flicker) repositions the caster; normalizeJutsu forces its
// target to EMPTY_GROUND, so valid destinations are OPEN tiles like a plain move.
function isMoveJutsu(j: JutsuLike | null | undefined): boolean {
    return Boolean(j) && Array.isArray(j!.tags) && j!.tags.some(t => tagMatchesName(t?.name ?? "", "Move"));
}
const isSelfCastJutsu = (j: JutsuLike | null | undefined) => Boolean(j)
    && !isMoveJutsu(j)
    && j!.target !== "EMPTY_GROUND"
    && (j!.target === "SELF" || !pvpAffectsOpponent(j!));

// Runtime status → CombatSideHud status shape (it requires an explicit kind).
function hudStatuses(statuses: ServerArenaStatus[] | undefined): CombatHudStatus[] {
    return (statuses ?? []).map((s) => ({
        name: s.name,
        source: s.source,
        rounds: s.rounds,
        activeRound: s.activeRound,
        inactiveRound: s.inactiveRound,
        amount: s.amount,
        percent: s.percent,
        kind: s.kind === "negative" ? "negative" : "positive",
    }));
}

export function MissionArenaFight({
    character,
    sharedImages,
    runId,
    initialSession,
    missionName,
    eventLabel,
    savedBloodlines,
    creatorJutsus,
    creatorItems,
    settleFn,
    onExit,
    onBattleResolved,
    storyTheme,
    coach,
    coachSpeaker,
    renderResult,
    transport,
    settleOnAnyDone,
    outcomeFn,
    onRecordBattle,
    recordMode,
    enemyAvatarOverride,
    encounter,
    encounterNotice,
    hollowGate,
    retreatSealed,
    renderBossHold,
}: {
    character: Character;
    sharedImages?: Record<string, string>;
    runId: string;
    initialSession: ServerArenaSession;
    /** Mission label (e.g. "C-Rank Patrol") shown on the result banner. */
    missionName?: string;
    eventLabel?: string;
    /** The player's own jutsu catalog — the SEALED session's jutsu carry combat
     *  fields but NO art, so card thumbnails resolve from here by id. */
    savedBloodlines?: SavedBloodline[];
    creatorJutsus?: Jutsu[];
    creatorItems?: GameItem[];
    /** Settle the server-authoritative outcome on a win (missions queue the claim,
     *  story pays the chapter reward). Its resolved value is handed to renderResult. */
    settleFn: (runId: string, playerName: string, signal?: AbortSignal) => Promise<unknown>;
    onExit: () => void;
    /** Lift terminal state to hosts that pause global navigation, regen, and autosave. */
    onBattleResolved?: () => void;
    /** Story-boss presentation (display-only — never touches stats or rewards):
     *  chapter backdrop art, a chapter label, and boss "barks" spoken at fight
     *  start and as the boss's HP falls. See lib/story-fight-theme.ts. */
    storyTheme?: StoryFightTheme;
    /**
     * In-battle coaching for a brand-new shinobi's first authored fights
     * (lib/first-fight-coach.ts). `"academySpar"` keeps the read-only
     * control-level hints plus a skippable jutsu walkthrough (the sealed spar would
     * otherwise be the one fight with no guidance); the Drill, first-chapter and
     * Errand lessons add a few once-only lines in the companion's voice through
     * the ally bark bubble. Display-only: nothing here gates an action. Absent
     * means no guidance — the wild is the exam.
     */
    coach?: FirstFightLesson;
    /** Who speaks the coaching bubbles: the companion pet travelling with the player. */
    coachSpeaker?: string;
    /** Optional result-overlay override. When provided it fully replaces the
     *  built-in mission result card — the story lane uses this to show its own
     *  chapter-reward / defeat card. Absent → the mission card renders as before. */
    renderResult?: (ctx: {
        won: boolean;
        draw: boolean;
        partyVictory?: import('../../../shared/expedition-combat').ExpeditionVictory;
        terminalReason?: SoloPveTerminalReason;
        settleState: "idle" | "pending" | "settled" | "failed";
        settleResult: unknown;
        retry: () => void;
        onExit: () => void;
    }) => ReactNode;
    /** Explicit runtime boundary. The Arena shell only renders returned state. */
    transport: ServerArenaTransport;
    /** Settle on ANY resolution, not just a squad win — the Weekly Boss banks damage
     *  on a knockout, and the Anbu raid reports win OR loss. Default (unset) keeps the
     *  mission/story rule of settling only on a win. */
    settleOnAnyDone?: boolean;
    /** Record the fight to Profile → Battles when it resolves (win or loss). */
    onRecordBattle?: (entry: BattleHistoryEntry) => void;
    /** Human label for the recorded battle's mode (e.g. "Anbu Vault"). Default "Duel". */
    recordMode?: string;
    /** Force the enemy's portrait (dossier + bark face). Used when the correct art
     *  isn't sealed into the session or published under `ai:<visual>` — e.g. the story
     *  boss's authored chapter portrait, or the Anbu defender's masked art. Falls
     *  through to the sealed avatar / published art / initials when absent. */
    enemyAvatarOverride?: string;
    encounter?: OrdinaryPveEncounter;
    encounterNotice?: string;
    /** Display-only shrine direction. Damage, hazards, and retreat are enforced by the returned Solo PvE session. */
    hollowGate?: { floor: number; kind: HollowGateHoundKind };
    retreatSealed?: boolean;
    /**
     * Report the fight's PHYSICAL cost — surviving HP, and the hospital stay on a
     * defeat or a forfeit (lib/pve-outcome-api). Separate from `settleFn`, which
     * is the REWARD and refuses a losing run by design; without this a lost
     * server fight costs nothing and can be retried instantly at full HP.
     *
     * Fires on any terminal resolution, including a successful flee. The fight
     * hosts separately protect forced/unresolved closes from becoming a free
     * escape hatch. Opt-in: modes that do not pass it are unchanged.
     */
    outcomeFn?: (runId: string, playerName: string) => Promise<unknown>;
    /**
     * An Elemental Relic Dungeon boss pauses at its Card and Beast Holds. While
     * one is raised the host renders that duel here; `resume` re-reads the
     * fight once the duel is settled. Absent: the board shows, as for every
     * other fight (where no proof Hold is ever sealed).
     */
    renderBossHold?: (ctx: { hold: { name: string; proof: "card" | "pet"; runToken: string }; bossName: string; resume: () => void; giveUp: () => void }) => ReactNode;
}) {
    const [session, setSession] = useState<ServerArenaSession>(initialSession);
    const debugRecord = session.debugSource ? captureSoloBattleDebug(session.debugSource) : undefined;
    const [encounterDetailsOpen, setEncounterDetailsOpen] = useState(false);
    const mobileCombat = useSyncExternalStore(subscribeMobileCombat, isMobileCombat, () => false);
    const [mode, setMode] = useState<Mode>("idle");
    const gridAppearance = useCombatGridAppearance(String(session.map.biome ?? "central"), mode !== "idle");
    const [selJutsu, setSelJutsu] = useState<JutsuLike | null>(null);
    const [inspectedJutsuId, setInspectedJutsuId] = useState("");
    const [academyGuideEnabled, setAcademyGuideEnabled] = useState(true);
    const [academyGuideJutsuId, setAcademyGuideJutsuId] = useState("");
    const [academyCoachOpen, setAcademyCoachOpen] = useState(false);
    const academyExplainedRef = useRef(new Set<string>());
    const [selWeaponId, setSelWeaponId] = useState<string>("");
    // Which tile the cursor/keyboard is on, so a tile-targeted cast can preview
    // the footprint it would leave there. Hover-only by nature — see
    // `hittingTargets` for the affordance that survives on touch.
    const [hoverTile, setHoverTile] = useState<number | null>(null);
    const [sending, setBusy] = useState(false);
    // The mount re-read below can replace the opening session, and that resets any armed card.
    // Until it lands, the actions are not ready, so they stay disabled instead of eating a first click.
    const [synced, setSynced] = useState(false);
    const busy = sending || !synced;
    const [reject, setReject] = useState<string | null>(null);
    const actionInFlightRef = useRef(false);
    const settledRef = useRef(false);
    // Settlement of a WON run is what actually mints the durable server-side
    // claim token (api/missions/queue-combat-claim). Until it lands, the Mission
    // Hall has nothing to claim — so the result banner must not tell the player
    // the reward is waiting, and must not offer a clean exit, while it is still
    // in flight or has failed. See the retry loop below.
    const [settleState, setSettleState] = useState<"idle" | "pending" | "settled" | "failed">("idle");
    // The resolved settle value (handed to renderResult so the story lane can show
    // its reward breakdown). Mission callers ignore it (they claim later in the Hall).
    const [settleResult, setSettleResult] = useState<unknown>(null);

    // Tutorial coaching progress (display-only — see the `coach` prop). The
    // two legacy flags keep their names: the spar wiring guard reads them.
    const [sparAttacked, setSparAttacked] = useState(false);
    const [sparCasted, setSparCasted] = useState(false);
    const [coachHistory, setCoachHistory] = useState<FirstFightCoachHistory>(EMPTY_FIRST_FIGHT_HISTORY);
    // Bubble lines fire once per id per fight.
    const coachSeenRef = useRef(new Set<string>());

    // ── Story presentation (display-only): the boss speaks its own authored VN
    // lines at fight start / 2⁄3 / 1⁄3 HP and its last words on the killing blow;
    // the mentor cuts in when the PLAYER is hurting; the last-stand threshold adds a
    // vignette + sting. One bubble at a time, ~6s. Ported from BattleTowerFight so
    // the story flavor is preserved on the arena shell. All gated on `storyTheme`.
    const [bark, setBark] = useState<{ name: string; text: string; side: "boss" | "ally" } | null>(null);
    const barkStageRef = useRef(0);
    const allyStageRef = useRef(0);
    const barkTimerRef = useRef(0);
    const stingRef = useRef({ opened: false, finalPhase: false, victory: false });

    const me = character.name;
    // Server sessions store ownerSlug through api/_utils.ts safeName(), which
    // strips spaces and punctuation. Compare using the identical client helper
    // so display names containing spaces still own their active turn.
    const meSlug = playerSlug(me);
    const ownedByMe = (slug: string | null) => !!slug && slug.toLowerCase() === meSlug;

    const w = session.map.width, h = session.map.height;
    const layer = useMemo(() => towerLayerSize(w, h), [w, h]);
    const { battlefieldCallbackRef, boardContainerSize, effectiveScale } = useBoardScale(layer.width, layer.height);
    const tabs = useBattleTabs(session.log?.length ?? 0);

    // ── Server-authored combat VFX ───────────────────────────────────────────
    // The engine emits a VFX plate per combat event (api/solo-pve/_engine.ts) and
    // the adapter carries them through as a seq-tagged stream. Replay only the
    // plates newer than the last seq we drew: one submitted action commonly
    // produces several events at once (the player's action, then the enemy's
    // multi-action turn), and the session keeps a rolling window of them.
    //
    // Cosmetic only. Nothing here is read back as authority — damage, statuses,
    // and settlement all come from the session snapshot.
    const liteFx = useMemo(() => prefersLiteCombatFx(), []);
    const [combatVfx, setCombatVfx] = useState<ArenaCombatVfx[]>([]);
    const [hitFx, setHitFx] = useState<ArenaHitFx[]>([]);
    const lastBeatSeqRef = useRef<number | undefined>(undefined);
    const hasObservedBeatsRef = useRef(false);
    // Every presentation timer this screen arms (beat playback, plate / number
    // expiry, the KO hold). Cleared on unmount so nothing outlives the fight.
    const presentationTimersRef = useRef<number[]>([]);
    const { holdHealth, visibleHp } = useImpactHealth(session.sessionId);
    // Wall-clock end of the batch currently playing, and the delay the newest
    // batch was queued behind it — so a follow-up batch, the enemy walk and the
    // result card line up behind the beats already on screen.
    const batchTailRef = useRef(0);
    const batchBaseRef = useRef(0);
    const stepTimelineRef = useRef(new Map<number, number>());
    const gridLayerRef = useRef<HTMLDivElement | null>(null);

    const tileCenter = (pos: number) => {
        const { left, top } = towerHexPixel(pos, w);
        return { x: left + HEX_W / 2, y: top + HEX_H / 2 };
    };
    const armPresentationTimer = useCallback((fn: () => void, ms: number): number => {
        const id = window.setTimeout(fn, ms);
        presentationTimersRef.current.push(id);
        return id;
    }, []);
    useEffect(() => () => {
        for (const id of presentationTimersRef.current) window.clearTimeout(id);
        presentationTimersRef.current = [];
    }, []);

    useLayoutEffect(() => {
        // Skip the very first observation: mounting mid-fight (a refresh, or a
        // resumed session) must not replay the whole retained window at once.
        const watchedFromStart = hasObservedBeatsRef.current;
        hasObservedBeatsRef.current = true;
        const seq = session.beatSeq ?? session.vfxSeq;
        if (seq == null) return;
        const last = lastBeatSeqRef.current;
        lastBeatSeqRef.current = seq;
        if (seq === last) return;
        if (last === undefined && !watchedFromStart) return;

        const floor = last ?? 0;
        const freshBeats = (session.beats ?? []).filter((beat) => beat.seq > floor);
        const freshPlates = (session.vfx ?? []).filter((plate) => plate.seq > floor);
        if (!freshBeats.length && !freshPlates.length) return;
        // The attack, the reply and any steps between them share one clock.
        // Lite mode uses smaller effects. Only reduced motion skips the replay.
        const reduceMotion = prefersReducedMotion();
        // Plan the outgoing effects before assigning the action slots.

        const platesBySeq = new Map<number, ServerArenaVfxEvent[]>();
        for (const plate of freshPlates) {
            const list = platesBySeq.get(plate.seq) ?? [];
            list.push(plate);
            platesBySeq.set(plate.seq, list);
        }
        const actorPos = (id: string, beat?: ServerArenaBeat) =>
            beat?.positions[id] ?? session.actors.find(a => a.id === id)?.pos ?? -1;
        const aim = (fromId: string, toId: string, beat: ServerArenaBeat) =>
            reactionDirection(tileCenter(Math.max(0, actorPos(fromId, beat))), tileCenter(Math.max(0, actorPos(toId, beat))));

        // Resolve the travel time against the positions when each action
        // happened. The enemy may already be elsewhere in the final snapshot.
        const casts = new Map<number, ReturnType<typeof aimCast>>();
        for (const beat of freshBeats) {
            if (beat.movement || beat.action === "roundEnd" || beat.action === "wait" || beat.action === "flee") continue;
            const lead = platesBySeq.get(beat.seq)?.[0];
            const ground = lead?.anchor === "tile" || lead?.anchor === "area";
            const target = beat.targetId ?? lead?.target;
            const plan = aimCast({
                key: lead?.key, from: actorPos(beat.actorId, beat),
                to: !ground && target && lead?.anchor !== "caster" ? actorPos(target, beat) : undefined,
                ground: ground ? lead.tiles : undefined, limit: lead?.persistent ? undefined : liteFx ? 7 : 14,
                capacity: w * h, center: tileCenter, distance: (a, b) => towerHexDistance(a, b, w),
            });
            if (reduceMotion || (beat.actorId !== "player" && beat.actorId !== "enemy")) plan.flight = undefined;
            casts.set(beat.seq, plan);
        }
        const health = new Map<number, () => void>();
        if (!reduceMotion) for (const beat of freshBeats) {
            const release = holdHealth(beat.hits.filter(hit => hit.target === "player" || hit.target === "enemy"));
            if (release) health.set(beat.seq, release);
        }
        const schedule = arenaBeatSchedule(freshBeats, {
            instant: reduceMotion,
            actionMs: beat => {
                const shot = casts.get(beat.seq)?.flight;
                return shot && castBeatMs(shot);
            },
        });
        const startAt = new Map(schedule.beats.map(({ beat, at }) => [beat.seq, at]));
        for (const [i, { beat, at }] of schedule.beats.entries()) {
            const plan = casts.get(beat.seq);
            if (!plan?.flight) continue;
            const slot = (schedule.beats[i + 1]?.at ?? schedule.total) - at;
            plan.flight = fitCast(plan.flight, slot);
        }
        stepTimelineRef.current = startAt;
        const now = performance.now();
        const base = reduceMotion ? 0 : Math.max(0, Math.min(1200, batchTailRef.current - now));
        batchBaseRef.current = base;
        batchTailRef.current = now + base + schedule.total;

        const spawnPlates = (plates: ServerArenaVfxEvent[], beat?: ServerArenaBeat) => {
            const mapped = plates.map((plate, i) => ({
                id: `${plate.target}-vfx-${plate.seq}-${i}`,
                target: plate.target,
                spec: safeCombatVfxSpec({
                    key: plate.key,
                    target: plate.anchor,
                    persistent: plate.persistent,
                    tiles: plate.tiles,
                    ...(liteFx ? { maxParticles: 4 } : {}),
                }),
            }));
            // Collapse plates landing on the same tile (a hit plus its shield/reflect
            // reaction, a weapon plus its tag effect, several DoTs ticking at once).
            // Mirrors PvpBattleScreen — see dedupeCombatVfx's note.
            const deduped = dedupeCombatVfx(mapped, (fx) => combatVfxAnchorKey(fx.spec, actorPos(fx.target, beat)));
            if (!deduped.length) return;
            setCombatVfx((existing) => [...existing, ...deduped].slice(liteFx ? -6 : -14));
            const lifetime = Math.max(...deduped.map((fx) => fx.spec.durationMs), 900);
            armPresentationTimer(() => {
                setCombatVfx((existing) => existing.filter((fx) => !deduped.some((added) => added.id === fx.id)));
            }, lifetime + 80);
        };
        // The true per-event numbers (from the server's own before/after
        // snapshots), floated where they happened. Several on one tile fan out.
        const spawnHits = (beat: ServerArenaBeat) => {
            if (!beat.hits.length) return;
            const perTarget = new Map<string, number>();
            const next: ArenaHitFx[] = beat.hits.map((hit, i) => {
                const lane = perTarget.get(hit.target) ?? 0;
                perTarget.set(hit.target, lane + 1);
                return {
                    id: `${hit.target}-hit-${beat.seq}-${i}`,
                    target: hit.target,
                    tile: actorPos(hit.target, beat),
                    kind: hit.kind,
                    label: combatHitLabel(hit),
                    lane: combatHitFloatLane(lane),
                };
            });
            setHitFx((existing) => [...existing, ...next].slice(-10));
            armPresentationTimer(() => {
                setHitFx((existing) => existing.filter((fx) => !next.some((added) => added.id === fx.id)));
            }, ARENA_HIT_FX_MS);
        };
        // The acting fighter's own motion: a short lunge for a physical blow, a
        // cast pulse for a jutsu / item / self action, nothing for a walk or wait.
        const actorMotion = (beat: ServerArenaBeat): CombatActorReactionKind | null => {
            if (beat.movement || beat.action === "roundEnd") return null;
            if (beat.action === "wait" || beat.action === "flee" || beat.action === "companionWait") return null;
            if (beat.targetId && beat.targetId !== beat.actorId) {
                return beat.action === "basicAttack" || beat.action === "weapon" ? "lunge" : "cast";
            }
            return "cast";
        };
        const playBeat = (beat: ServerArenaBeat) => {
            const root = gridLayerRef.current;
            const motion = actorMotion(beat);
            const plates = platesBySeq.get(beat.seq);
            const lead = plates?.[0];
            const key = lead?.key;
            const { point, flight } = casts.get(beat.seq) ?? {};
            if (motion) {
                const to = beat.targetId ?? lead?.target;
                const dir = point ? reactionDirection(tileCenter(actorPos(beat.actorId, beat)), point)
                    : to && to !== beat.actorId && actorPos(to, beat) >= 0 ? aim(beat.actorId, to, beat) : undefined;
                playBattlefieldReaction(findBattlefieldActor(root, beat.actorId),
                    !point && dir && physicalStrike(key) ? "lunge" : motion, dir,
                    { key, flight, point: point ?? (flight && to ? tileCenter(actorPos(to, beat)) : undefined),
                        target: !point && dir && to ? findBattlefieldActor(root, to) : undefined });
            }
            const impact = () => {
                health.get(beat.seq)?.();
                if (flight && plates) spawnPlates(plates, beat);
                spawnHits(beat);
                const reacted = new Set<string>();
                for (const hit of beat.hits) {
                    const maxHp = beat.maxHp[hit.target] ?? session.actors.find(a => a.id === hit.target)?.maxHp ?? 1;
                    const kind = reactionForHit(hit, { maxHp, down: beat.downed.includes(hit.target) });
                    if (!kind || (reacted.has(hit.target) && kind !== "ko")) continue;
                    reacted.add(hit.target);
                    const dir = hit.target === beat.actorId ? { x: 0, y: 1 } : aim(beat.actorId, hit.target, beat);
                    playBattlefieldReaction(findBattlefieldActor(root, hit.target), kind, dir,
                        { key: plates?.find(plate => plate.target === hit.target)?.key ?? key });
                }
                for (const id of beat.downed) {
                    if (reacted.has(id)) continue;
                    playBattlefieldReaction(findBattlefieldActor(root, id), "ko", id === beat.actorId ? { x: 0, y: 1 } : aim(beat.actorId, id, beat));
                }
            };
            // The blow lands a beat after the swing, so the flinch and the number
            // follow the lunge instead of sharing its first frame.
            if (motion && !reduceMotion) armPresentationTimer(impact, flight?.impact ?? ARENA_IMPACT_LAG_MS);
            else impact();
        };

        const seqs = [...new Set([...freshBeats.map((beat) => beat.seq), ...freshPlates.map((plate) => plate.seq)])].sort((a, b) => a - b);
        for (const eventSeq of seqs) {
            const beat = freshBeats.find((candidate) => candidate.seq === eventSeq);
            const at = base + (startAt.get(eventSeq) ?? 0);
            const run = () => {
                if (!casts.get(eventSeq)?.flight) spawnPlates(platesBySeq.get(eventSeq) ?? [], beat);
                if (beat) playBeat(beat);
            };
            if (at <= 0) run();
            else armPresentationTimer(run, at);
        }
        // Keyed on the event seq ALONE, deliberately. `session.beats`, `session.vfx`
        // and `session.actors` get fresh identities on every 2.5s poll, so listing
        // them would re-fire this effect (and re-play the same beats) on an idle
        // board. The seq is the server's own "something new happened" signal.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [session.beatSeq, session.vfxSeq]);

    // ── KO hold ──────────────────────────────────────────────────────────────
    // Let the final blow read (its number, the flinch, the sag) before the result
    // card covers the board. A session that is already over on mount (a refresh
    // on the result screen) shows the card at once. Settlement, outcome reporting
    // and the battle record all key off `session.status` directly and are not
    // delayed by this. Presentation only.
    const [resultRevealed, setResultRevealed] = useState(initialSession.status === "done");
    useEffect(() => {
        if (session.status !== "done" || resultRevealed) return;
        const hold = prefersReducedMotion() ? 0 : Math.max(0, batchTailRef.current - performance.now()) + ARENA_KO_HOLD_MS;
        const id = armPresentationTimer(() => setResultRevealed(true), hold);
        return () => window.clearTimeout(id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [session.status]);

    // Same markup and class contract as PvpBattleScreen so both modes share one
    // stylesheet (.pvp-combat-vfx / .pvp-vfx-* in battle-skin.css).
    const renderCombatVfx = (fx: ArenaCombatVfx) => {
        const footprint = (fx.spec.tiles ?? []).filter((tile) => tile >= 0 && tile < w * h);
        // A ground cast must mark its complete area, even on the lite FX tier.
        const tiles = fx.spec.persistent ? footprint : footprint.slice(0, liteFx ? 7 : 14);
        const centers = tiles.length
            ? tiles.map(tileCenter)
            : [tileCenter(session.actors.find(a => a.id === fx.target)?.pos ?? 0)];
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

    const activeId = session.turnQueue[session.activeIndex];
    const activeActor = session.actors.find(a => a.id === activeId);
    // A summoned pet is ALSO a squad-side actor, so every "my fighter" lookup must
    // exclude it — otherwise the HUD/targeting could latch onto the pet.
    const isCompanion = (a: { character?: Record<string, unknown> }) => a.character?.companion === true;
    const myActor = session.actors.find(a => a.side === "squad" && !isCompanion(a) && ownedByMe(a.ownerSlug))
        ?? session.actors.find(a => a.side === "squad" && !isCompanion(a)) ?? null;
    const companion = session.actors.find(a => a.side === "squad" && isCompanion(a)) ?? null;
    const enemy = session.actors.find(a => a.side === "enemy") ?? null;
    const enemyCompanion = session.actors.find(a => a.id === "enemyCompanion" && a.hp > 0);
    const myTurn = session.status === "active" && !!activeActor && activeActor.ai === false && ownedByMe(activeActor.ownerSlug) && activeActor.hp > 0;
    const enemyActive = !!activeActor && activeActor.side === "enemy";

    useEffect(() => {
        setMode("idle"); setSelJutsu(null); setSelWeaponId(""); setHoverTile(null);
    }, [myTurn, session.round, session.sessionId]);


    const myPos = myActor?.pos ?? -1;
    const enemyPos = enemy?.pos ?? -1;
    const [displayEnemyPos, setDisplayEnemyPos] = useState(enemyPos);
    const authoritativeEnemyPosRef = useRef(enemyPos);
    const enemyMovementQueueRef = useRef<Array<ServerArenaMovementEvent & { at: number }>>([]);
    const enemyMovementTimerRef = useRef<number | null>(null);
    const enemyMovementActiveRef = useRef(false);
    const lastMovementSeqRef = useRef(initialSession.movementSeq);

    const playNextEnemyMovement = useCallback(function playNext(): void {
        const step = enemyMovementQueueRef.current.shift();
        if (!step) {
            enemyMovementActiveRef.current = false;
            enemyMovementTimerRef.current = null;
            setDisplayEnemyPos(authoritativeEnemyPosRef.current);
            return;
        }
        setDisplayEnemyPos(step.to);
        // Each step waits for its slot on the batch timeline (an action beat in
        // between holds the walk); steps from a later batch fall back to the cadence.
        const next = enemyMovementQueueRef.current[0];
        const wait = next && next.at > step.at ? next.at - step.at : ENEMY_MOVEMENT_STEP_MS;
        enemyMovementTimerRef.current = window.setTimeout(playNext, wait);
    }, []);

    useEffect(() => {
        authoritativeEnemyPosRef.current = enemyPos;
        const seq = session.movementSeq;
        const last = lastMovementSeqRef.current;

        if (seq === undefined) {
            if (!enemyMovementActiveRef.current) setDisplayEnemyPos(enemyPos);
            return;
        }
        if (last === undefined) {
            lastMovementSeqRef.current = seq;
            if (!enemyMovementActiveRef.current) setDisplayEnemyPos(enemyPos);
            return;
        }
        if (seq <= last) {
            if (!enemyMovementActiveRef.current) setDisplayEnemyPos(enemyPos);
            return;
        }
        lastMovementSeqRef.current = seq;

        const reduceMotion = prefersReducedMotion();
        // The same schedule the beat effect above laid the plates and numbers on,
        // so each replayed step lands in its slot between the turn's actions.
        const startAt = stepTimelineRef.current;
        const freshSteps = (session.movements ?? [])
            .filter((step) => step.actorId === "enemy" && step.seq > last)
            .sort((a, b) => a.seq - b.seq)
            .map((step) => ({ ...step, at: startAt.get(step.seq) ?? 0 }));
        if (!freshSteps.length || reduceMotion) {
            if (!enemyMovementActiveRef.current) setDisplayEnemyPos(enemyPos);
            return;
        }

        enemyMovementQueueRef.current.push(...freshSteps);
        if (!enemyMovementActiveRef.current) {
            // Paint the authoritative starting tile before advancing so React
            // cannot batch the first two positions into another apparent jump.
            enemyMovementActiveRef.current = true;
            setDisplayEnemyPos(freshSteps[0]!.from);
            enemyMovementTimerRef.current = window.setTimeout(playNextEnemyMovement, Math.max(24, batchBaseRef.current + freshSteps[0]!.at));
        }
    }, [enemyPos, playNextEnemyMovement, session.movementSeq, session.movements, session.beats]);

    useEffect(() => {
        const motion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
        const clearMovement = () => {
            if (enemyMovementTimerRef.current !== null) window.clearTimeout(enemyMovementTimerRef.current);
            enemyMovementTimerRef.current = null;
            enemyMovementActiveRef.current = false;
            enemyMovementQueueRef.current = [];
        };
        // A preference change can arrive between two tiles of the same turn.
        const onChange = (event: MediaQueryListEvent) => {
            if (!event.matches) return;
            clearMovement();
            setDisplayEnemyPos(authoritativeEnemyPosRef.current);
        };
        motion?.addEventListener?.("change", onChange);
        return () => {
            motion?.removeEventListener?.("change", onChange);
            clearMovement();
        };
    }, []);
    const biome = String(session.map.biome ?? "central");
    const locationLabel = session.locationLabel ?? initialSession.locationLabel ?? biomeLabel(biome as Parameters<typeof biomeLabel>[0]);
    // The sky over this fight, for the ambient weather layer only: the sealed
    // environment (the +5% / −2% chips in the strip), or none. An authored story
    // backdrop shows no weather. Display-only — nothing here feeds combat math.
    const sealedWeatherPositive = session.weather?.positiveElement;
    const sealedWeatherNegative = session.weather?.negativeElement;
    const authoredBackdrop = !!storyTheme?.backdropImage;
    const combatWeather = useMemo(() => combatWeatherSource({
        sealedPositive: sealedWeatherPositive,
        sealedNegative: sealedWeatherNegative,
        authoredBackdrop,
        weatherFromElements,
    }), [sealedWeatherPositive, sealedWeatherNegative, authoredBackdrop]);
    const gateFloor = hollowGate?.floor;
    const gateKind = hollowGate?.kind;
    const gateEnemyHp = enemy?.hp;
    const gateEnemyMaxHp = enemy?.maxHp;
    const hasGateCombatants = !!hollowGate && !!enemy && !!myActor;
    const gateDirective = hasGateCombatants && gateFloor != null && gateKind && gateEnemyHp != null && gateEnemyMaxHp != null ? hollowGateSessionDirective({
        round: session.round, encounter: { kind: 'hollow-gate', metadata: { floor: gateFloor, combatKind: gateKind } },
        player: { pos: myPos }, enemy: { hp: gateEnemyHp, maxHp: gateEnemyMaxHp, pos: enemyPos, name: enemy?.name, character: { visual: enemy?.character?.visual } },
        hollowGateTelegraph: session.hollowGateTelegraph, gridWidth: w, gridHeight: h,
    }) : null;
    const gateRoundLimit = session.hollowGateRoundLimit ?? (session.status === 'active' ? HOLLOW_GATE_SHINOBI_ROUND_LIMIT : HOLLOW_GATE_LEGACY_SHINOBI_ROUND_LIMIT);
    const gateRoundsLeft = Math.max(0, gateRoundLimit - session.round + 1);
    const gateHazards = new Set(gateDirective?.hazardTiles ?? []);
    const gateSafe = new Set(gateDirective?.safeTiles ?? []);

    const adoptAuthoritativeSession = useCallback((incoming: ServerArenaSession) => {
        setSession(current => {
            const currentVersion = current.runtimeVersion;
            const incomingVersion = incoming.runtimeVersion;
            if (currentVersion !== undefined && incomingVersion !== undefined && incomingVersion < currentVersion) return current;
            // An unchanged re-read (the 2.5s poll while waiting) keeps the same
            // object, so the board, log and VFX do not all re-render for nothing.
            if (incomingVersion === currentVersion && sameJsonValue(incoming, current)) return current;
            return incoming;
        });
    }, []);

    // A paused Dungeon boss (a raised proof Hold) resumes from the server: the
    // host's duel settles onto the run, and this re-read lets the server break
    // the Hold (api/solo-pve/state.ts) and hand back the fight going on.
    const waitingHold = raisedBossHold(session.bossHold);
    const resumeFromHold = useCallback(() => {
        transport.fetchState(runId, me).then(adoptAuthoritativeSession).catch(() => {});
    }, [transport, runId, me, adoptAuthoritativeSession]);

    // Reconnect: always pull the latest revision once after mounting.
    useEffect(() => {
        let alive = true;
        const ready = () => { if (alive) setSynced(true); };
        // A slow or failed read must not lock the fight: the opening session is still playable.
        const fallback = window.setTimeout(ready, 4000);
        transport.fetchState(runId, me)
            .then(next => { if (alive) adoptAuthoritativeSession(next); })
            .catch(() => {})
            .finally(ready);
        return () => { alive = false; window.clearTimeout(fallback); };
    }, [runId, me, transport, adoptAuthoritativeSession]);

    // A teammate can finish a linked boss even during our own turn.
    const linkedBoss = session.expedition?.sharedBoss === true;
    useEffect(() => {
        if (session.status !== "active" || (myTurn && !linkedBoss)) return;
        let alive = true;
        let requestInFlight = false;
        // visiblePoll owns the hidden-tab skip (and adds jitter); the in-flight
        // latch stays, since it guards against overlap, not against visibility.
        const stop = visiblePoll(() => {
            if (requestInFlight) return;
            requestInFlight = true;
            transport.fetchState(runId, me)
                .then(next => { if (alive) adoptAuthoritativeSession(next); })
                .catch(() => {})
                .finally(() => { requestInFlight = false; });
        }, 2500);
        return () => { alive = false; stop(); };
    }, [session.status, myTurn, linkedBoss, runId, me, transport, adoptAuthoritativeSession]);

    // Auto-settle the win (queue the claim). Losses/draws pay nothing — the run
    // just resolves and the player exits back to the Mission Hall.
    //
    // This call is load-bearing: it is the ONLY thing that mints the durable
    // claim token the Mission Hall's "Claim Reward" needs. Swallowing its error
    // used to leave the player looking at "Return to the Mission Hall to claim
    // your reward" with no reward queued anywhere. Retry a few times with
    // backoff, then surface the failure and keep a manual retry available.
    const settlementScope = useRef<{ controller: AbortController; running: boolean } | null>(null);
    useEffect(() => {
        const scope = { controller: new AbortController(), running: false };
        settlementScope.current = scope;
        settledRef.current = false;
        return () => scope.controller.abort();
    }, [runId, me]);
    const runSettle = useCallback(async () => {
        const scope = settlementScope.current;
        if (!scope || scope.running || scope.controller.signal.aborted) return;
        scope.running = true;
        setSettleState("pending");
        try {
            const result = await retryArenaSettlement(signal => settleFn(runId, me, signal), scope.controller.signal);
            if (scope.controller.signal.aborted) return;
            setSettleResult(result);
            setSettleState("settled");
            onBattleResolved?.();
        } catch {
            if (!scope.controller.signal.aborted) setSettleState("failed");
        } finally { scope.running = false; }
    }, [runId, me, settleFn, onBattleResolved]);

    useEffect(() => {
        const done = session.status === "done";
        // Missions/story settle only on a win; Weekly Boss (score-attack) and the
        // Anbu raid pass settleOnAnyDone to settle on any resolution.
        const shouldSettle = settleOnAnyDone ? done : (done && session.winner === "squad");
        if (shouldSettle && !settledRef.current) {
            settledRef.current = true;
            void runSettle();
        }
    }, [session.status, session.winner, runSettle, settleOnAnyDone]);

    // The fight's physical cost, reported on ANY resolution — including the
    // losses `settleFn` refuses. Fire-and-forget: it grants nothing, so a failure
    // must never block the result screen or a reward already earned.
    const outcomeReportedRef = useRef(false);
    useEffect(() => {
        if (session.status !== "done" || outcomeReportedRef.current || !outcomeFn) return;
        outcomeReportedRef.current = true;
        void outcomeFn(runId, me).then(() => {
            if (session.winner !== "squad") onBattleResolved?.();
        }).catch(() => { /* the run simply costs nothing */ });
    }, [session.status, session.winner, runId, me, outcomeFn, onBattleResolved]);

    // Reflection log (display-only): record the fight once it resolves (win OR loss)
    // so it shows on Profile → Battles. De-duped by runId, so a refresh on the result
    // screen re-records harmlessly. Mirrors BattleTowerFight's recorder.
    const recordedRef = useRef(false);
    useEffect(() => {
        if (session.status !== "done" || recordedRef.current || !onRecordBattle) return;
        recordedRef.current = true;
        const allyNames = session.actors.filter(a => a.side === "squad" || a.side === "npc").map(a => a.name);
        const enemyNames = session.actors.filter(a => a.side === "enemy").map(a => a.name);
        const outcome = aiFightHistoryOutcome(session.winner, session.terminalReason);
        onRecordBattle(makeBattleEntry({
            id: `arena-${runId}`,
            ts: Date.now(),
            mode: recordMode ?? "Duel",
            opponent: enemyNames[0] ?? "Enemy",
            outcome,
            rounds: session.round ?? 1,
            self: me,
            actions: buildActionsFromTowerLog(session.log ?? [], allyNames, enemyNames),
        }));
        // Fire once on resolve; recordedRef makes later session updates no-ops.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [session.status]);

    // ── Story flavor: the boss (enemy) speaks at fight start / 2⁄3 / 1⁄3 HP and on
    // the killing blow; the mentor cuts in when the PLAYER is hurting. Display-only.
    const storyDone = session.status === "done";
    const storyBossHpFrac = enemy ? Math.max(0, enemy.hp) / Math.max(1, enemy.maxHp) : 1;
    const storySelfHpFrac = myActor ? Math.max(0, myActor.hp) / Math.max(1, myActor.maxHp) : 1;
    const storyFinalPhase = !!storyTheme && !storyDone && storyBossHpFrac <= 1 / 3;
    useEffect(() => {
        if (!storyTheme) return;
        if (!stingRef.current.opened) {
            stingRef.current.opened = true;
            primeStorySfx();
            playStoryChapterSting(storyTheme.village);
        }
        const show = (name: string, text: string, side: "boss" | "ally") => {
            setBark({ name, text, side });
            window.clearTimeout(barkTimerRef.current);
            barkTimerRef.current = window.setTimeout(() => setBark(null), 6500);
        };
        const bossName = storyTheme.bossName || enemy?.name || "???";
        if (storyDone) {
            if (session.winner === "squad" && !stingRef.current.victory) {
                stingRef.current.victory = true;
                playStoryVictorySting();
                if (storyTheme.defeatLine && barkStageRef.current < 4) {
                    barkStageRef.current = 4;
                    show(bossName, storyTheme.defeatLine, "boss");
                }
            }
            return;
        }
        const barks = storyTheme.barks ?? [];
        const next = barkStageRef.current < 1 && barks[0] ? 0
            : barkStageRef.current < 2 && storyBossHpFrac <= 2 / 3 && barks[1] ? 1
                : barkStageRef.current < 3 && storyBossHpFrac <= 1 / 3 && barks[2] ? 2 : -1;
        if (next >= 0) {
            barkStageRef.current = next + 1;
            show(bossName, barks[next], "boss");
            return;
        }
        const ally = storyTheme.ally;
        if (ally?.lines[0] && allyStageRef.current < 1 && storySelfHpFrac <= 0.5) {
            allyStageRef.current = 1;
            show(ally.name, ally.lines[0], "ally");
            return;
        }
        if (ally?.lines[1] && allyStageRef.current < 2 && storySelfHpFrac <= 0.2) {
            allyStageRef.current = 2;
            show(ally.name, ally.lines[1], "ally");
        }
    }, [storyTheme, storyBossHpFrac, storySelfHpFrac, storyDone, session.winner, enemy?.name]);
    useEffect(() => {
        if (storyFinalPhase && !stingRef.current.finalPhase) {
            stingRef.current.finalPhase = true;
            playStoryFinalPhaseSting();
        }
    }, [storyFinalPhase]);
    useEffect(() => () => window.clearTimeout(barkTimerRef.current), []);

    // ── Loadout: jutsu + equipped weapons/consumables from the sealed fighter ──
    // Plain derivations (the React Compiler auto-memoizes the component); the
    // board is a small 1v1 so recomputing per render is cheap.
    const loadout = (() => {
        const slotOf = (it: ItemLike): string => equipSlotForItem({ slot: (it.slot ?? "") as never, name: it.name ?? "", weaponEp: it.weaponEp });
        const items = (Array.isArray(myActor?.character?.pvpItems) ? myActor!.character.pvpItems : []) as ItemLike[];
        const equippedIds = new Set(Object.values((myActor?.character?.equipment ?? {}) as Record<string, string | undefined>).filter(Boolean) as string[]);
        const charges = (myActor?.itemCharges ?? {}) as Record<string, number>;
        const cooldowns = (myActor?.cooldowns ?? {}) as Record<string, number>;
        const equipped = items.filter(it => it.id && equippedIds.has(it.id));
        const CONSUMABLE = new Set(["item", "item1", "item2", "item3", "potion"]);
        // Server keys these 'weapon:<id>'/'item:<id>' (api/solo-pve/_engine.ts) so a
        // weapon/item id can never collide with a jutsu cooldown sharing this same
        // flat map — mirror that prefix here or every cooldown badge reads as 0.
        const weapons = equipped
            .filter(it => { const s = slotOf(it); return s === "hand" || s === "thrown"; })
            .map(it => {
                const thrown = slotOf(it) === "thrown";
                const cdKey = `weapon:${it.id ?? it.name ?? ""}`;
                return { item: it, thrown, range: Math.max(1, Number(it.weaponRange ?? (thrown ? 4 : 1))), left: thrown ? (charges[it.id!] ?? 0) : Infinity, cd: Number(cooldowns[cdKey] ?? 0) };
            });
        const consumables = equipped
            .filter(it => CONSUMABLE.has(slotOf(it)))
            .map(it => {
                const cdKey = `item:${it.id ?? it.name ?? ""}`;
                return { item: it, left: charges[it.id!] ?? 0, cd: Number(cooldowns[cdKey] ?? 0) };
            });
        return { weapons, consumables };
    })();
    const { weapons: myWeapons, consumables: myConsumables } = loadout;
    const myJutsu: JutsuLike[] = Array.isArray(myActor?.character?.jutsu) ? (myActor!.character.jutsu as JutsuLike[]) : [];
    const myJutsuSlotIds = combatJutsuSlotIds(myActor?.character?.equippedJutsuIds, myJutsu);
    const inspectedJutsu = myJutsu.find((j) => j.id === inspectedJutsuId) ?? null;

    const myAp = myTurn ? session.activeAp : 0;
    const actionsUsed = myTurn ? session.actionsThisTurn : 0;
    const outOfActions = actionsUsed >= MAX_ACTIONS;
    const myChakra = myActor?.chakra ?? 0;
    const myStamina = myActor?.stamina ?? 0;
    const adjustedActionAp = (base: number) => adjustedCombatApCost(myActor?.statuses, base, session.round);
    const attackAp = adjustedActionAp(ATTACK_AP);
    const moveAp = adjustedActionAp(MOVE_AP);
    const utilityAp = adjustedActionAp(UTILITY_AP);
    const summonAp = sealedPetSummonApCost(session.pendingCompanion, myActor?.character);
    const fleeAp = adjustedActionAp(100);
    const healCd = Number(myActor?.cooldowns?.basicHeal ?? 0);
    const clearCd = Number(myActor?.cooldowns?.clear ?? 0);
    const cleanseCd = Number(myActor?.cooldowns?.cleanse ?? 0);
    const enemyInMelee = myPos >= 0 && enemyPos >= 0 && towerHexDistance(myPos, enemyPos, w) <= 1;
    const petInMelee = !!enemyCompanion && myPos >= 0 && towerHexDistance(myPos, enemyCompanion.pos, w) <= 1;
    const canCastJutsu = myJutsu.some(j =>
        myAp >= adjustedActionAp(Number(j.ap ?? 0))
        && myChakra >= Number(j.chakraCost ?? 0) && myStamina >= Number(j.staminaCost ?? 0)
        && Number(myActor?.cooldowns?.[j.id ?? ""] ?? 0) <= 0
        && !isElementallySealedForDisplay(myActor?.statuses, j.element, session.round));

    // ── First-fight coaching (display-only; see the `coach` prop) ────────────
    // A pure read of the current turn: the band line re-derives every render,
    // the bubble effect below fires each once-only line the first time it
    // appears. `enemyShieldSeen` has to survive the shield dropping, so it is
    // latched into history rather than read live.
    const myActiveDebuffs = activeCombatDisplayStatuses(myActor?.statuses, session.round)
        .filter((status) => status.kind === "negative")
        .map((status) => status.name);
    const fortyJutsu = myJutsu.find((j) => Number(j.ap ?? 0) === 40 && Number(j.effectPower ?? 0) <= 0 && !isMoveJutsu(j));
    const enemyShieldNow = Number(enemy?.shield ?? 0);
    useEffect(() => {
        if (!coach || enemyShieldNow <= 0) return;
        setCoachHistory((history) => history.enemyShieldSeen ? history : { ...history, enemyShieldSeen: true });
    }, [coach, enemyShieldNow]);
    const coachLine = coach && enemy ? firstFightCoachLine({
        lesson: coach,
        round: session.round,
        myTurn,
        myAp,
        outOfActions,
        distance: myPos >= 0 && enemyPos >= 0 ? towerHexDistance(myPos, enemyPos, w) : -1,
        enemyInMelee,
        enemyHp: enemy.hp,
        enemyMaxHp: enemy.maxHp,
        enemyShield: enemyShieldNow,
        myDebuffs: myActiveDebuffs,
        canAttack: enemyInMelee && myAp >= attackAp && myStamina >= 10,
        attackAp,
        canMove: myAp >= moveAp && towerNeighbors(myPos, w, h).some(tile =>
            !session.map.blockedTiles.includes(tile)
            && !session.actors.some(actor => actor.hp > 0 && actor.pos === tile)
            && !activeBarrierTilesForDisplay(session.actors.flatMap(actor => actor.statuses), session.round, w * h).has(tile)),
        canCastJutsu,
        hasFlicker: myJutsu.some(isMoveJutsu),
        hasKunai: myWeapons.some((weapon) => weapon.range >= 2),
        fortyJutsu: fortyJutsu ? {
            name: fortyJutsu.name ?? "forty-point technique",
            selfOnly: isSelfCastJutsu(fortyJutsu),
            ready: myAp >= adjustedActionAp(Number(fortyJutsu.ap ?? 40))
                && Number(myActor?.cooldowns?.[fortyJutsu.id ?? ""] ?? 0) <= 0
                && myChakra >= Number(fortyJutsu.chakraCost ?? 0) && myStamina >= Number(fortyJutsu.staminaCost ?? 0),
        } : undefined,
        cleanseReady: cleanseCd <= 0 && myAp >= utilityAp,
        history: {
            ...coachHistory,
            attacked: coachHistory.attacked || sparAttacked,
            casted: coachHistory.casted || sparCasted,
            enemyShieldSeen: coachHistory.enemyShieldSeen || enemyShieldNow > 0,
        },
    }, coachSeenRef.current) : null;
    const coachBand = coachLine?.surface === "band" && (coach !== "academySpar" || academyGuideEnabled) ? coachLine.text : "";
    const coachBubbleId = coachLine?.surface === "bubble" ? coachLine.id : "";
    const coachBubbleText = coachLine?.surface === "bubble" ? coachLine.text : "";
    useEffect(() => {
        if (!coachBubbleId || coachSeenRef.current.has(coachBubbleId)) return;
        coachSeenRef.current.add(coachBubbleId);
        setBark({ name: coachSpeaker || "Companion", text: coachBubbleText, side: "ally" });
        window.clearTimeout(barkTimerRef.current);
        // Same cadence as a story bark: the bubble sits over the vitals on a
        // phone, so it must not outstay a ~20-word read.
        barkTimerRef.current = window.setTimeout(() => setBark(null), 6500);
    }, [coachBubbleId, coachBubbleText, coachSpeaker]);

    const armedWeapon = mode === "weapon" ? myWeapons.find(x => x.item.id === selWeaponId) : undefined;
    const weaponRange = armedWeapon?.range ?? 1;
    const occupiedTiles = useMemo(
        () => new Set(session.actors.filter(actor => actor.hp > 0).map(actor => actor.pos)),
        [session.actors],
    );
    const barrierTiles = useMemo(
        () => activeBarrierTilesForDisplay(
            session.actors.flatMap(actor => actor.statuses),
            session.round,
            w * h,
        ),
        [session.actors, session.round, w, h],
    );
    const impassableTiles = useMemo(
        () => new Set([...session.map.blockedTiles, ...barrierTiles]),
        [session.map.blockedTiles, barrierTiles],
    );
    // Solo PvE EMPTY_GROUND means exactly that: no terrain, barrier, fighter, or
    // companion may occupy the selected centre. Tower intentionally uses a
    // different occupied-centre policy and does not consume this set.
    const unavailableGroundTiles = useMemo(
        () => new Set([...impassableTiles, ...occupiedTiles]),
        [impassableTiles, occupiedTiles],
    );
    const armedJutsuRange = Math.max(1, Number(selJutsu?.range) || (selJutsu?.method === "INSTANT_EFFECT" || selJutsu?.method === "AOE_LINE" ? 4 : 1));

    // Whether the (single) enemy is reachable by the currently-armed action.
    const enemyInRange = (() => {
        if (!enemy || enemy.hp <= 0 || myPos < 0) return false;
        const range = mode === "clear" ? BASIC_CLEAR_RANGE : mode === "jutsu" ? armedJutsuRange : mode === "weapon" ? weaponRange : 1;
        return towerHexDistance(myPos, enemy.pos, w) <= range;
    })();

    // Adjacent open tiles for a plain Move.
    const moveTiles = (() => {
        if (mode !== "move" || !myActor) return new Set<number>();
        return new Set(towerNeighbors(myPos, w, h).filter(t => !occupiedTiles.has(t) && !impassableTiles.has(t)));
    })();

    // Reach highlight for an armed jutsu/weapon (or Flicker landing tiles).
    const rangeTiles = (() => {
        if (!myActor) return new Set<number>();
        if (mode === "jutsu") {
            const inRange = towerTilesInRange(myPos, armedJutsuRange, w, h);
            if (isMoveJutsu(selJutsu)) {
                return new Set([...inRange].filter(t => t !== myPos && !occupiedTiles.has(t) && !impassableTiles.has(t)));
            }
            return inRange;
        }
        if (mode === "weapon") return towerTilesInRange(myPos, weaponRange, w, h);
        return new Set<number>();
    })();

    // ── Impact telegraph ────────────────────────────────────────────────────
    // Only a TILE-targeted cast has a blast: api/combat-core/resolve-jutsu-action.ts
    // builds `footprint` from the chosen tile, and a direct-target cast has none
    // (solo PvE is 1v1 besides). So the honest cases to preview are ground zones
    // and Move+AOE — Blitz lands you on a hex and detonates the ring around it,
    // and until now nothing on the board said where that ring falls.
    const allTiles = useMemo(() => Array.from({ length: w * h }, (_, i) => i), [w, h]);
    const activeGroundZoneTiles = useMemo(
        () => groundZoneTilesForDisplay(session.groundEffects, w * h),
        [session.groundEffects, w, h],
    );
    const footprintOf = (tile: number) => jutsuImpactPreviewTiles(
        String(selJutsu?.method ?? "SINGLE") as JutsuMethod,
        tile,
        allTiles,
        (a, b) => towerHexDistance(a, b, w),
        (centre) => towerNeighbors(centre, w, h),
        false,
        { casterPos: myPos, range: armedJutsuRange },
    );
    // A buff tile is one chosen hex, and without Move it may go under the caster.
    const armedBuffTile = Boolean(selJutsu && isBuffTileJutsu(selJutsu));
    // Legal centres for the armed cast — a Move landing tile or a ground placement.
    const tileTargets = (() => {
        if (mode !== "jutsu" || !selJutsu) return new Set<number>();
        if (isMoveJutsu(selJutsu)) return rangeTiles;
        if (selJutsu.target === "EMPTY_GROUND") return new Set([...rangeTiles].filter(t => !unavailableGroundTiles.has(t) || (armedBuffTile && t === myPos)));
        return new Set<number>();
    })();
    // Instant ground fields show their full caster range as soon as armed;
    // movement impacts and buff tiles follow the hovered or focused tile.
    const hoveredFootprint = (() => {
        if (!armedBuffTile && (selJutsu?.method === "INSTANT_EFFECT" || selJutsu?.method === "AOE_LINE") && tileTargets.size > 0) {
            return footprintOf([...tileTargets][0]!);
        }
        if (hoverTile === null || !tileTargets.has(hoverTile)) return new Set<number>();
        if (armedBuffTile) return new Set([hoverTile]);
        const impact = footprintOf(hoverTile);
        // Pure movement has no blast, but its destination still needs a marker
        // distinct from the reachable-range wash.
        return impact.size > 0 ? impact : new Set([hoverTile]);
    })();
    // Touch has no hover, so the ring above can never appear there. Mark every
    // legal centre whose footprint would catch the enemy, which is the question
    // the player is actually asking. Mirrors the engine's `hitsOpponent`: an
    // AOE_CIRCLE ring excludes its own centre (the hex you land on), and
    // `footprintOf` already excludes it by passing circleIncludesCenter=false.
    const hittingTargets = (() => {
        if (selJutsu?.method === "INSTANT_EFFECT" || selJutsu?.method === "AOE_LINE") return new Set<number>();
        if (!enemy || enemy.hp <= 0 || enemyPos < 0 || tileTargets.size === 0) return new Set<number>();
        return new Set([...tileTargets].filter(t => footprintOf(t).has(enemyPos)));
    })();

    async function send(action: ServerArenaAction) {
        // A finished fight takes no more commands (an extra click after the
        // winning blow would only come back as a stale-command error).
        if (actionInFlightRef.current || session.status === "done") return;
        actionInFlightRef.current = true;
        setBusy(true); setReject(null);
        try {
            const res = await transport.submitAction(runId, me, session, action);
            adoptAuthoritativeSession(res.session);
            if (!res.applied) {
                // Keep the action armed after a soft rejection so the player can
                // choose another legal target without finding the card again.
                // A click that raced the fight's end is not an error: the result
                // screen is already on its way, so say nothing.
                if (res.session.status !== "done") setReject(combatRejectionMessage(res.reason));
            } else {
                resetTargeting();
                // Tutorial guidance follows authoritative success, never intent.
                if (action.type === "attack") setSparAttacked(true);
                if (action.type === "jutsu") setSparCasted(true);
                if (coach === "academySpar" && academyGuideEnabled && !sparCasted && action.type === "jutsu" && res.session.status !== "done") {
                    setAcademyCoachOpen(true);
                }
                if (coach) {
                    const cast = action.type === "jutsu" ? myJutsu.find((j) => j.id === action.jutsuId) : undefined;
                    const heavy = !!cast && Number(cast.ap ?? 0) >= 60;
                    const poisoned = myActiveDebuffs.includes("Poison");
                    const shielded = enemyShieldNow > 0;
                    setCoachHistory((history) => ({
                        ...history,
                        attacked: history.attacked || action.type === "attack",
                        casted: history.casted || action.type === "jutsu",
                        castedSixty: history.castedSixty || heavy,
                        castedSixtyWhilePoisoned: history.castedSixtyWhilePoisoned || (heavy && poisoned),
                        castedSixtyIntoShield: history.castedSixtyIntoShield || (heavy && shielded),
                        cleansed: history.cleansed || action.type === "cleanse",
                    }));
                }
            }
        } catch (e) {
            setReject(combatRejectionMessage(String((e as Error)?.message ?? e)));
        } finally {
            actionInFlightRef.current = false;
            setBusy(false);
        }
    }

    function resetTargeting() { setMode("idle"); setSelJutsu(null); setSelWeaponId(""); setHoverTile(null); }

    function armBasicAction(next: Exclude<Mode, "idle" | "jutsu" | "weapon" | "item">) {
        if (busy || !myTurn || (outOfActions && next !== "summon")) return;
        setReject(null);
        setSelJutsu(null); setSelWeaponId(""); setHoverTile(null);
        setMode(current => current === next ? "idle" : next);
    }

    function onTileClick(tile: number) {
        if (!myTurn || busy) return;
        if (mode === "attack" && enemyCompanion?.pos === tile) {
            if (petInMelee) void send({ type: "attack", targetId: enemyCompanion.id });
            return;
        }
        if (mode === "move" && moveTiles.has(tile)) { void send({ type: "move", tile }); return; }
        // Movement jutsu resolve through the canonical jutsu action with their
        // validated open destination; they are not the basic Move command.
        if (mode === "jutsu" && selJutsu?.id && isMoveJutsu(selJutsu) && rangeTiles.has(tile)) {
            void send({ type: "jutsu", jutsuId: selJutsu.id, tile }); return;
        }
        // Ground-target jutsu → place the zone on an actually empty legal tile.
        // A buff tile may also go on the caster's own hex (tileTargets allows it).
        if (mode === "jutsu" && selJutsu?.id && selJutsu.target === "EMPTY_GROUND" && tileTargets.has(tile)) {
            void send({ type: "jutsu", jutsuId: selJutsu.id, tile }); return;
        }
        if (myActor && tile === myPos) {
            if (mode === "heal" || mode === "cleanse" || mode === "summon") { void send({ type: mode }); return; }
            if (mode === "item" && selWeaponId) { void send({ type: "item", itemId: selWeaponId }); return; }
        }
        // Self-cast jutsu → click your OWN ninja.
        if (mode === "jutsu" && selJutsu?.id && isSelfCastJutsu(selJutsu) && myActor && tile === myPos) {
            void send({ type: "jutsu", jutsuId: selJutsu.id, targetId: myActor.id }); return;
        }
        // Otherwise this is an offensive click on the enemy's tile.
        if (enemy && enemy.hp > 0 && tile === enemyPos && enemyInRange) {
            if (mode === "attack") void send({ type: "attack", targetId: enemy.id });
            else if (mode === "weapon" && selWeaponId) void send({ type: "weapon", targetId: enemy.id, itemId: selWeaponId });
            else if (mode === "clear") void send({ type: "clear", targetId: enemy.id });
            else if (mode === "jutsu" && selJutsu?.id) void send({ type: "jutsu", jutsuId: selJutsu.id, targetId: enemy.id });
        }
    }

    function armJutsu(j: JutsuLike) {
        if (busy || !myTurn) return;
        const same = selJutsu?.id === j.id;
        setReject(null);
        setSelJutsu(same ? null : j);
        setSelWeaponId("");
        setMode(same ? "idle" : "jutsu");
        if (!same && coach === "academySpar" && academyGuideEnabled && j.id && !academyExplainedRef.current.has(j.id)) {
            setInspectedJutsuId("");
            setAcademyGuideJutsuId(j.id);
        }
    }
    function armWeapon(id: string, next: "weapon" | "item" = "weapon") {
        if (busy || !myTurn) return;
        const same = selWeaponId === id && mode === next;
        setReject(null);
        setSelWeaponId(same ? "" : id);
        setSelJutsu(null);
        setMode(same ? "idle" : next);
    }

    // The Mirror trial copies the player's appearance, but keeps its sealed kit.
    const playerAvatar = resolveOwnAvatar(character, sharedImages) || me.slice(0, 2).toUpperCase();
    const playerModelSprite = useBattlefieldModelSprite(generatedFighterModel(character));
    const playerFallback = playerBattleFallback(character, playerAvatar);
    const playerBattleSprite = playerModelSprite?.url || playerFallback;
    const enemyVisual = String(enemy?.character?.visual ?? "");
    const mirrorTrial = enemyVisual === "story-ai-moonshadow-village-50";
    const sealedEnemyAvatar = typeof enemy?.character?.avatarImage === "string" ? enemy!.character.avatarImage as string : "";
    // The quest id names the stage, while its sealed portrait identifies
    // the member of the Coast cast who actually stepped onto the board.
    const coastId = enemyVisual.startsWith("world-questline-")
        ? /^\/portraits\/cinematic\/coast\/([a-z-]+)-v\d+\.webp$/.exec(sealedEnemyAvatar)?.[1] : undefined;
    const enemyMotionId = coastId ? "world-coast-cast-" + coastId : enemyVisual;
    // A transformed boss: its cut-scene plays first, then its form's portrait,
    // sprite, aura and phase replace the old ones (ahead of any authored override).
    const bossFormReveal = useBossFormReveal(session.sessionId, bossFormViewFor(session.bossForms, session.round, enemy?.hp));
    const bossForm = bossFormReveal.shown;
    const enemyAvatar = mirrorTrial ? playerAvatar : bossForm?.portrait || (encounter && ordinaryPvePortrait(encounter)) || enemyAvatarOverride || sealedEnemyAvatar || worldModePortrait(enemyVisual, enemy?.name) || sharedImages?.[`ai:${enemyVisual}`] || sharedImages?.[`ai:${canonicalBeastPortraitId(enemyVisual)}`] || beastPortrait(enemyVisual) || (enemyVisual === "builtin-ai-academy-sparring" ? academySparringPartnerImg : enemy?.name?.slice(0, 2).toUpperCase() || "");
    const enemyName = enemy?.name ?? "Enemy";
    const enemyIdentity = { name: enemyName, archetype: encounter?.archetype, portrait: enemyAvatar };
    const enemyFighterSprite = bundledFighterSprite(enemy?.character, enemyAvatar);
    const enemyFallback = mirrorTrial ? playerFallback : enemyFighterSprite || battlefieldAiSprite(enemyVisual, undefined, enemyIdentity) || defaultAiRivalSprite();
    const enemyBattleSprite = mirrorTrial ? playerBattleSprite : bossForm?.sprite || enemyFighterSprite
        || publishedAiBattleSprite(enemyVisual, sharedImages) || enemyFallback;
    // Resolve owned artwork locally so session polls carry only the pet id.
    const companionPetId = String(companion?.character?.visual ?? "");
    const companionPet = companionPetId ? (character.pets ?? []).find((p) => p.id === companionPetId) : undefined;
    const activePet = (character.pets ?? []).find((pet) => pet.id === character.activePetId);
    const unavailableCompanionCopy = unavailableCompanionSummonCopy(activePet);
    const companionSprites = companion && petSummonBattleArt(companionPet, companionPetId, companion.character?.companionSpecies, sharedImages);
    const companionRoundsLeft = Number(companion?.character?.companionRoundsLeft ?? 0);
    const enemyPetArt = enemyCompanion && petSummonBattleArt(undefined, String(enemyCompanion.character?.visual ?? ""), enemyCompanion.character?.companionSpecies, sharedImages);

    // The sealed session strips jutsu art (combat fields only), so card thumbnails
    // come from the player's OWN catalog by id — the same source the Arena's cards
    // use. Inline/shared art stays as a fallback.
    // Memoized: each hit, VFX plate and enemy step re-renders this screen
    // (20-40 renders per exchange), and rebuilding both catalogs every time
    // merged 100+ jutsu and ~400 items for a thumbnail lookup.
    const jutsuCatalogById = useMemo(() => {
        const map: Record<string, Jutsu> = {};
        for (const j of getAllJutsus(savedBloodlines ?? [], creatorJutsus ?? [], character)) {
            if (j?.id) map[j.id] = j;
        }
        return map;
    }, [savedBloodlines, creatorJutsus, character]);
    const jutsuArt = (j: JutsuLike) => jutsuArtSrc(String(j.id ?? ""),
        jutsuCatalogById[String(j.id ?? "")]?.image || (typeof j.image === "string" && j.image) || sharedImages?.[`jutsu:${j.id}`], j.name || jutsuCatalogById[String(j.id ?? "")]?.name);
    // Same story as jutsu: the sealed pvpItems carry combat fields, not art, so
    // weapon/consumable thumbnails resolve from the player's own item catalog by id.
    const itemArtById = useMemo(() => {
        const map: Record<string, string> = {};
        for (const it of getAllItems(creatorItems ?? [])) {
            if (it?.id && typeof it.image === "string" && it.image) map[it.id] = it.image;
        }
        return map;
    }, [creatorItems]);
    const itemArt = (it: ItemLike) => questItem(it.id)?.image || itemArtById[String(it.id ?? "")]
        || (typeof it.image === "string" && it.image) || sharedImages?.[`item:${it.id}`] || "";

    const done = session.status === "done";
    const won = done && session.winner === "squad";
    const turnLabel = session.status !== "active" ? "" : myTurn ? "Your turn" : enemyActive ? `${enemyName} acting…` : "Waiting…";

    // The armed-action hint line under the action bar.
    const targetingHint = !myTurn ? "" :
        mode === "move" ? (moveTiles.size > 0 ? "Click a highlighted tile to move." : "No open adjacent tile. Choose another action.") :
        mode === "attack" && petInMelee ? (enemyInMelee ? `Choose ${enemyName} or ${enemyCompanion!.name} to strike.` : `Choose ${enemyCompanion!.name} to strike.`) :
        mode === "attack" ? (enemyInMelee ? `Click ${enemyName} to strike.` : `Move next to ${enemyName} to strike.`) :
        mode === "weapon" ? `Click ${enemyName} if in range.` :
        mode === "clear" ? `Click ${enemyName} within ${BASIC_CLEAR_RANGE} tiles.` :
        (mode === "heal" || mode === "cleanse" || mode === "item" || mode === "summon") ? "Click yourself to confirm." :
        mode === "jutsu" && isSelfCastJutsu(selJutsu) ? `Click yourself to cast ${selJutsu?.name ?? "it"}.` :
        mode === "jutsu" && isMoveJutsu(selJutsu) ? (tileTargets.size > 0 ? "Click a highlighted tile to move there." : "No open destination in range. Choose another action.") :
        mode === "jutsu" && selJutsu?.target === "EMPTY_GROUND" ? (tileTargets.size > 0 ? `Click a highlighted tile to place ${selJutsu?.name ?? "the zone"}.` : "No open destination in range. Choose another action.") :
        mode === "jutsu" && selJutsu ? (enemyInRange
            ? `Click ${enemyName} to cast ${selJutsu?.name ?? "it"}.`
            : "Out of range. Use Move or a movement jutsu first.") : "";

    // Keep this feedback band present before, during, and after targeting. Toggling
    // the grid child used to resize the board row; useBoardScale observed that
    // change and visibly zoomed the battlefield on every jutsu click.
    const showTargetingHint = myTurn && !!targetingHint;
    const actionNotice = reject || (showTargetingHint ? targetingHint : "");

    const academyGuided = coach === "academySpar" && academyGuideEnabled && !done;
    const academyGuideJutsu = academyGuided && myTurn && !busy && mode === "jutsu"
        && selJutsu?.id === academyGuideJutsuId ? selJutsu : null;
    const academyTargetReady = !!selJutsu && (isSelfCastJutsu(selJutsu)
        || (isMoveJutsu(selJutsu) || selJutsu.target === "EMPTY_GROUND" ? tileTargets.size > 0 : enemyInRange));
    const academyNextStep: AcademyClickStep | null = (() => {
        if (!academyGuided || busy) return null;
        const command = (action: string, title: string, description: string): AcademyClickStep => ({
            selector: `#combat [data-academy-action="${action}"]`, title, description,
        });
        const tile = (position: number, title: string, description: string): AcademyClickStep => ({
            selector: `#combat .hex-tile[data-tile="${position}"]`, title, description,
        });
        const closest = (tiles: Iterable<number>) => [...tiles].sort((a, b) =>
            towerHexDistance(a, enemyPos, w) - towerHexDistance(b, enemyPos, w))[0];
        const wait = command("wait", "End your turn", "Tap Wait. Your AP refills at the start of your next turn.");
        if (mobileCombat && tabs.tab === "log") return {
            selector: '#combat .battle-tabbar [role="tab"]:first-child', title: "Return when ready",
            description: "Read the result below, then tap Actions to continue training.",
        };
        if (!myTurn) return { selector: "#academy-coach-trigger", title: "Watch the dummy",
            description: "It is the dummy’s turn. Your controls return when your AP refills." };
        if (outOfActions) return wait;
        const ready = myJutsu.filter(j => j.id && myAp >= adjustedActionAp(Number(j.ap ?? 0))
            && myChakra >= Number(j.chakraCost ?? 0) && myStamina >= Number(j.staminaCost ?? 0)
            && Number(myActor?.cooldowns?.[j.id ?? ""] ?? 0) <= 0
            && !isElementallySealedForDisplay(myActor?.statuses, j.element, session.round));
        const reachable = (j: JutsuLike) => {
            if (isSelfCastJutsu(j)) return true;
            const range = Math.max(1, Number(j.range) || (j.method === "INSTANT_EFFECT" || j.method === "AOE_LINE" ? 4 : 1));
            if (isMoveJutsu(j) || j.target === "EMPTY_GROUND") return [...towerTilesInRange(myPos, range, w, h)]
                .some(t => !unavailableGroundTiles.has(t));
            return !!enemy && enemy.hp > 0 && towerHexDistance(myPos, enemyPos, w) <= range;
        };
        const readyWithTarget = ready.filter(reachable);
        const selectJutsu = (j: JutsuLike, reason = ""): AcademyClickStep => ({
            selector: `#mission-jutsu-select-${CSS.escape(j.id!)}`, title: `Tap ${j.name}`,
            description: reason || "Check its power and cost before choosing a target. Selecting the card spends nothing.",
        });
        const canMoveNow = myAp >= moveAp && towerNeighbors(myPos, w, h).some(t => !unavailableGroundTiles.has(t));
        const move = (reason: string) => command("move", "Move into range", `${reason} Tap Move, then a highlighted empty tile (${moveAp} AP).`);
        const recovery = (reason: string): AcademyClickStep => canMoveNow ? move(reason)
            : readyWithTarget.length ? selectJutsu(readyWithTarget[0]!, `${reason} Try this available jutsu instead.`)
                : { ...wait, description: `${reason} Tap Wait to recover AP next turn.` };
        let step: AcademyClickStep;
        if (mode === "jutsu" && selJutsu && ready.some(j => j.id === selJutsu.id)) {
            const cost = adjustedActionAp(Number(selJutsu.ap ?? 0));
            if (isSelfCastJutsu(selJutsu)) step = tile(myPos, "Tap your ninja", `Cast ${selJutsu.name} on yourself (${cost} AP).`);
            else if (isMoveJutsu(selJutsu) || selJutsu.target === "EMPTY_GROUND") {
                const destination = closest(hittingTargets.size ? hittingTargets : tileTargets);
                step = destination !== undefined ? tile(destination, "Tap this empty tile",
                    `${isMoveJutsu(selJutsu) ? "Move here with" : "Place"} ${selJutsu.name} (${cost} AP). Other highlighted tiles also work.`)
                    : recovery("This jutsu has no open destination.");
            } else step = enemyInRange ? tile(enemyPos, "Tap the highlighted dummy", `Cast ${selJutsu.name} on ${enemyName} (${cost} AP).`)
                : recovery("The dummy is out of range.");
        } else if (mode === "move") {
            const destination = closest(moveTiles);
            step = destination !== undefined ? tile(destination, "Tap this empty tile", `Move here for ${moveAp} AP. Other highlighted tiles also work.`)
                : recovery("There is no open adjacent tile.");
        } else if (mode === "weapon" || mode === "attack" || mode === "clear") {
            step = enemyInRange ? tile(enemyPos, "Tap the highlighted dummy", targetingHint.replace("Click", "Tap"))
                : recovery("The dummy is out of range.");
        } else {
            const offensive = readyWithTarget.find(j => !isSelfCastJutsu(j) && !isMoveJutsu(j));
            const recommended = offensive ?? readyWithTarget[0];
            if (!sparCasted && !enemyInMelee && canMoveNow) step = move("Get closer to the dummy.");
            else if (!sparCasted && recommended) step = selectJutsu(recommended);
            else if (enemyInMelee && myAp >= attackAp && myStamina >= 10) step = command("attack", "Strike the dummy", `Tap Attack to strike immediately (${attackAp} AP, 10 SP).`);
            else if (!enemyInMelee && canMoveNow) step = move("Get closer to the dummy.");
            else if (recommended) step = selectJutsu(recommended);
            else step = wait;
        }
        return reject ? { ...step, description: `${reject} ${step.description}` } : step;
    })();
    const academyClickStep = !academyCoachOpen && !academyGuideJutsu && !inspectedJutsu ? academyNextStep : null;
    const academyPrompt = !academyGuideEnabled ? "Academy jutsu lessons paused."
        : sending ? "Resolving your action…"
        : !myTurn ? "Watch the dummy’s turn. Your AP refills next turn."
        : reject || targetingHint || academyNextStep?.description || coachBand;
    function closeAcademyGuide() {
        if (academyGuideJutsuId) academyExplainedRef.current.add(academyGuideJutsuId);
        setAcademyGuideJutsuId("");
    }

    const playerHp = myActor ? visibleHp("player", myActor.hp, myActor.maxHp) : character.maxHp;
    const enemyHp = enemy ? visibleHp("enemy", enemy.hp, enemy.maxHp) : 0;
    const playerAp = myTurn ? session.activeAp : (done ? 0 : 100);
    const enemyAp = enemyActive ? session.activeAp : (done ? 0 : 100);

    function jutsuIcon(type: string | undefined) {
        return type === "Taijutsu" ? GiBoxingGlove : type === "Bukijutsu" ? GiCrossedSwords : type === "Genjutsu" ? GiEyeball : GiFireSpellCast;
    }

    // The fight waits on a duel: the host shows it in place of the board. This
    // component stays mounted, so the fight's own state is kept for the resume.
    if (waitingHold && renderBossHold && session.status === "active") {
        // Same body portal as the board, so the duel covers the launching screen.
        return <CombatInstance className="dungeon-boss-hold-stage">{renderBossHold({ hold: waitingHold, bossName: enemyName, resume: resumeFromHold, giveUp: onExit })}</CombatInstance>;
    }

    return (
        <ShinobiCombatShell
            mode="solo"
            className={`pvp-battle-layout mission-arena-fight arena-bg-${biome}${storyTheme ? " story-arena-fight" : ""}${academyGuided ? " academy-guided" : ""}`}
            style={storyTheme?.backdropImage ? { background: `linear-gradient(rgba(6,10,20,0.82), rgba(6,10,20,0.9)), url(${storyTheme.backdropImage}) center/cover fixed` } : undefined}
        >
            {/* Story flavor overlays (display-only) — float above the arena board. */}
            {storyTheme?.chapterLabel && <div className="story-fight-chapter">{storyTheme.chapterLabel}</div>}
            {storyFinalPhase && <div className="story-fight-vignette" aria-hidden="true" />}
            <BossFormCutsceneGate reveal={bossFormReveal} active={session.status === "active"} bossName={enemyName} bossImage={enemyAvatar}
                playerName={me} playerImage={playerAvatar} backdrop={storyTheme?.backdropImage} />
            {bark && (
                <div className={`story-fight-bark${bark.side === "ally" ? " story-fight-bark--ally" : ""}`} role="status">
                    {bark.side === "boss" && isImageAvatar(enemyAvatar) && (
                        <img className="story-fight-bark-face" src={enemyAvatar} alt="" />
                    )}
                    <div className="story-fight-bark-body">
                        <strong>{bark.name}</strong>
                        <span>{bark.text}</span>
                    </div>
                </div>
            )}
            <CombatHudLayout className="combat-log-wide" hasActionNotice={!mobileCombat}>
                {/* Player dossier */}
                <CombatSideHud
                    name={me}
                    avatar={isImageAvatar(playerAvatar) ? playerAvatar : playerFallback}
                    hp={playerHp}
                    maxHp={myActor?.maxHp ?? character.maxHp}
                    chakra={myActor?.chakra ?? character.chakra}
                    maxChakra={myActor?.maxChakra ?? character.maxChakra}
                    stamina={myActor?.stamina ?? character.stamina}
                    maxStamina={myActor?.maxStamina ?? character.maxStamina}
                    shield={myActor?.shield ?? 0}
                    village={character.village}
                    turn={session.round}
                    statuses={hudStatuses(myActor?.statuses)}
                    currentRound={session.round}
                    isActive={myTurn}
                />

                <CombatHudMain activeTab={tabs.tab}>
                    <CombatHudHeader
                        title={locationLabel}
                        subtitle={<>Round {session.round} | {eventLabel ?? 'Shinobi Duel'}</>}
                    />

                    <CombatEnvironmentStrip className="combat-grid-environment">
                        <div className={`combat-grid-environment-details${gateDirective ? ' hg-arena-rules' : ''}`} role="group" aria-label="Battle conditions" tabIndex={0}>
                        {/* First, so a phone's narrow strip always shows them: the Hold (the one rule the player must answer), then the boss's phase. */}
                        <BossHoldChip hold={session.bossHold} /><BossFormChip view={bossForm} />
                        {encounter && <EncounterDifficultyBadge encounter={encounter} />}
                        {(session.expedition || encounterNotice || typeof enemy?.character?.tacticalTell === 'string') && <button type="button" id="encounter-details-trigger" aria-haspopup="dialog" aria-controls="encounter-details" aria-expanded={encounterDetailsOpen}
                            onClick={() => setEncounterDetailsOpen(true)} title={encounterNotice}>{session.expedition
                                ? session.expedition.lastAssist ? 'Party · ' + session.expedition.lastAssist + ' damage' : 'Party status'
                                : encounterNotice ? 'Resumed encounter' : 'Opponent tells'}</button>}
                        {typeof enemy?.character?.pveDifficultyLabel === 'string' && <span className="encounter-difficulty" title={String(enemy.character.tacticalTell ?? '')}>{enemy.character.pveDifficultyLabel}</span>}
                        <span className="twp-strip-biome">{locationLabel}</span>
                        <span className="twp-strip-sep">·</span>
                        <span className="twp-strip-label">Terrain</span>
                        {BIOME_SCHOOL[biome]
                            ? <span className="twp-buff twp-positive">{BIOME_SCHOOL[biome]} +10%</span>
                            : <span className="twp-strip-value">Neutral ground</span>}
                        {session.weather && (session.weather.positiveElement || session.weather.negativeElement) && (
                            <>
                                <span className="twp-strip-sep">·</span>
                                <span className="twp-strip-label">Weather</span>
                                {session.weather.positiveElement && <span className="twp-buff twp-positive">{session.weather.positiveElement} +5%</span>}
                                {session.weather.negativeElement && <span className="twp-buff twp-negative">{session.weather.negativeElement} −2%</span>}
                            </>
                        )}
                        {gateDirective && (
                            <>
                                <span className="hg-round-limit" role="status">Round {Math.min(session.round, gateRoundLimit)}/{gateRoundLimit} · {gateRoundsLeft} {gateRoundsLeft === 1 ? 'round' : 'rounds'} left. Unresolved after the final round counts as defeat.</span>
                                <span className="twp-strip-sep">·</span>
                                <span className={`hg-combat-directive hg-tone-${gateDirective.tone} hg-phase-${gateDirective.phase}`} aria-live="polite">
                                    <strong>{hollowGate?.kind === "boss" ? `PHASE ${gateDirective.phase} · ` : ""}{gateDirective.phaseName}</strong>
                                    <span>{gateDirective.title}</span>
                                    <small>{gateDirective.instruction}</small>
                                </span>
                            </>
                        )}
                        </div>
                        {/* Hidden in the Academy (any onboardingStep but "done",
                            as normalizeOnboardingStep reads it) unless a look was
                            already chosen on this browser. */}
                        <CombatGridAppearanceControls appearance={gridAppearance}
                            newPlayer={Boolean(character.onboardingStep) && character.onboardingStep !== "done"} />
                    </CombatEnvironmentStrip>

                    <CombatApPanel>
                        <div>
                            <strong>{me} AP</strong>
                            <div className="hud-bar ap-display-bar"><span style={{ width: `${playerAp}%` }} /></div>
                            <small>{playerAp}/100 | {myTurn ? "Active" : "Waiting"}</small>
                        </div>
                        {myTurn && !done && coach !== "academySpar" ? (
                            <CombatRoundTimer
                                // The transformation scene blocks the controls, so it must not spend the turn:
                                // the countdown holds at full until the player resumes (or the scene replays after a reconnect).
                                active={myTurn && !done && !bossFormReveal.pending}
                                resetSignal={session.round * 100 + session.actionsThisTurn}
                                seconds={Math.round(transport.turnTimeoutMs / 1000)}
                                onExpire={() => { if (myTurn) void send({ type: "wait" }); }}
                            />
                        ) : (
                            <div className="round-timer-display round-timer-inactive">
                                <div className="round-timer-ring">{coach === "academySpar" && !done
                                    ? <button type="button" id="academy-coach-trigger" className="academy-coach-trigger"
                                        aria-label="Open Academy guide" aria-haspopup="dialog" aria-expanded={academyCoachOpen}
                                        aria-controls="academy-coach-dialog" onClick={() => setAcademyCoachOpen(true)}>?</button>
                                    : <span className="round-timer-num">—</span>}</div>
                                <small title={coach === "academySpar" ? "Academy practice has no turn timer." : undefined}>{academyGuideJutsu ? "Reading" : enemyActive ? `${enemyName}'s Turn` : coach === "academySpar" && !done ? "Practice" : "—"}</small>
                            </div>
                        )}
                        <div>
                            <strong>{enemyName} AP</strong>
                            <div className="hud-bar enemy-ap-display-bar"><span style={{ width: `${enemyAp}%` }} /></div>
                            <small>{enemyAp}/100 | {enemyActive ? "Active" : "Waiting"}</small>
                        </div>
                    </CombatApPanel>

                    <div className={`hex-battlefield hex-${biome}${gateDirective ? ` hollow-gate-combat hg-tone-${gateDirective.tone} hg-phase-${gateDirective.phase}` : ""}`} ref={battlefieldCallbackRef} {...gridAppearance.boardProps}>
                        <div style={(() => {
                            const scaledW = layer.width * effectiveScale;
                            const scaledH = layer.height * effectiveScale;
                            const cW = boardContainerSize.w || scaledW;
                            const cH = boardContainerSize.h || scaledH;
                            return {
                                position: "absolute" as const,
                                left: `${Math.max(0, (cW - scaledW) / 2)}px`,
                                top: `${Math.max(0, (cH - scaledH) / 2)}px`,
                                width: `${scaledW}px`, height: `${scaledH}px`,
                            };
                        })()}>
                            {/* Ambient sky under the grid. Inside the board wrapper (not a
                                sibling of it): the wide-desktop skin addresses that wrapper as
                                `.hex-battlefield > div:first-child`, so nothing may precede it. */}
                            <CombatWeatherLayer biome={biome} weather={combatWeather} />
                            <div className="hex-grid-layer" ref={gridLayerRef} style={{ position: "absolute", left: 0, top: 0, width: layer.width, height: layer.height, transform: `scale(${effectiveScale})`, transformOrigin: "top left" }}>
                                {/* Actor orbs + HP bars (overlay above the tiles) */}
                                {myActor && (() => {
                                    const { left, top } = towerHexPixel(myPos, w);
                                    const facing = battlefieldFacingTowardNearest(myActor, session.actors, w);
                                    return <BattlefieldActor key="player-orb" side="player" actorId="player" label={me} fallbackSprite={playerFallback} sprite={playerBattleSprite} loadedModel={playerModelSprite} facing={facing} style={{ position: "absolute", left: left + HEX_W / 2 - ORB / 2, top: top + HEX_H * 0.85 - ORB, width: ORB, height: ORB, zIndex: 10, pointerEvents: "none", transition: "left 280ms ease, top 280ms ease" }} />;
                                })()}
                                {myActor && (() => {
                                    const { left, top } = towerHexPixel(myPos, w);
                                    const headroom = battlefieldSpriteHeadroom(ORB, playerBattleSprite);
                                    return <FighterHpBadge key="player-hp" left={left + HEX_W / 2 - ORB / 2} top={top + HEX_H * 0.85 - ORB - 16 - headroom} width={ORB} hp={playerHp} maxHp={myActor.maxHp} side="player" />;
                                })()}
                                {companion && companionSprites && (() => {
                                    const { left, top } = towerHexPixel(companion.pos, w);
                                    return <BattlefieldActor key="pet-orb" side="player" actorId="companion" label={companion.name} summon sprite={companionSprites.sprite} fallbackSprite={companionSprites.fallback} facing={battlefieldFacingTowardNearest(companion, session.actors, w)} className={`pet-summon-orb ${companionPet ? petVisualVariantClass(companionPet) : ""}`} style={{ position: "absolute", left: left + HEX_W / 2 - ORB / 2, top: top + HEX_H * 0.85 - ORB, width: ORB, height: ORB, zIndex: 9, pointerEvents: "none", transition: "left 280ms ease, top 280ms ease" }} />;
                                })()}
                                {companion && companionSprites && (() => {
                                    const { left, top } = towerHexPixel(companion.pos, w);
                                    return <FighterHpBadge key="pet-hp" left={left + HEX_W / 2 - ORB / 2} top={top + HEX_H * 0.85 - ORB - 16 - battlefieldSpriteHeadroom(ORB, companionSprites.sprite)} width={ORB} hp={companion.hp} maxHp={companion.maxHp} side="pet" caption={`${companion.name} · ${companionRoundsLeft}⟳`} />;
                                })()}
                                {enemyCompanion && enemyPetArt && (() => {
                                    const { left, top } = towerHexPixel(enemyCompanion.pos, w);
                                    const x = left + HEX_W / 2 - ORB / 2;
                                    const y = top + HEX_H * 0.85 - ORB;
                                    return <>
                                        <BattlefieldActor actorId={enemyCompanion.id} side="enemy" label={enemyCompanion.name} summon
                                            sprite={enemyPetArt.sprite} fallbackSprite={enemyPetArt.fallback}
                                            facing={battlefieldFacingTowardNearest(enemyCompanion, session.actors, w)} className="pet-summon-orb"
                                            style={{position:"absolute",left:x,top:y,width:ORB,height:ORB,zIndex:9,pointerEvents:"none",transition:"left 280ms ease, top 280ms ease"}} />
                                        <FighterHpBadge left={x} top={y - 16 - battlefieldSpriteHeadroom(ORB, enemyPetArt.sprite)}
                                            width={ORB} hp={enemyCompanion.hp} maxHp={enemyCompanion.maxHp} side="enemy"
                                            caption={`${enemyCompanion.name} · ${enemyCompanion.character?.companionRoundsLeft ?? 0}⟳`} />
                                    </>;
                                })()}
                                {enemy && (() => {
                                    const { left, top } = towerHexPixel(displayEnemyPos, w);
                                    const spriteFacing = enemyBattleSprite
                                        ? battlefieldFacingTowardNearest(enemy, session.actors, w)
                                        : undefined;
                                    return <BattlefieldActor key="enemy-orb" side="enemy" actorId="enemy" label={enemyName} fallbackSprite={enemyFallback} sprite={enemyBattleSprite}
                                        loadedModel={mirrorTrial ? playerModelSprite : undefined}
                                        bossPhase={bossForm?.seq ?? (hollowGate?.kind === "boss" ? gateDirective?.phase : undefined)}
                                        bossAura={bossForm?.aura}
                                        visual={enemyBattleSprite === enemyFallback && !mirrorTrial ? enemyMotionId : undefined} facing={spriteFacing} className={`${gateDirective ? `hg-hound-orb hg-tone-${gateDirective.tone} hg-phase-${gateDirective.phase}` : ""}${bossFormAuraClass(bossForm)}`.trim()} style={{ position: "absolute", left: left + HEX_W / 2 - ORB / 2, top: top + HEX_H * 0.85 - ORB, width: ORB, height: ORB, zIndex: 10, pointerEvents: "none", transition: "left 280ms ease, top 280ms ease" }}>
                                        {gateDirective ? <span className="hg-hound-spectral-aura" aria-hidden="true" /> : null}
                                    </BattlefieldActor>;
                                })()}
                                {enemy && (() => {
                                    const { left, top } = towerHexPixel(displayEnemyPos, w);
                                    // AI fighters render full-body art that overflows the fixed orb
                                    // anchor upward, so the standard -16 lift used for marker-pin
                                    // actors put the badge squarely on the enemy's face. Clear the
                                    // sprite box as well, and the bar floats over the head instead.
                                    const headroom = battlefieldSpriteHeadroom(ORB, enemyBattleSprite);
                                    return <FighterHpBadge key="enemy-hp" left={left + HEX_W / 2 - ORB / 2} top={top + HEX_H * 0.85 - ORB - 16 - headroom} width={ORB} hp={enemyHp} maxHp={enemy.maxHp} unlimitedHealth={enemy.unlimitedHealth} side="enemy" />;
                                })()}

                                {/* Server-authored combat VFX (cosmetic; see the stream above). */}
                                {combatVfx.map(renderCombatVfx)}
                                {/* Floating hit numbers / status labels, one per resolved event (cosmetic). */}
                                {hitFx.map((fx) => {
                                    const center = tileCenter(Math.max(0, fx.tile));
                                    const opponentPos = fx.target === "player" ? displayEnemyPos : fx.target === "enemy" ? myPos : -1;
                                    const x = opponentPos < 0 ? center.x : hitLabelX(center.x, tileCenter(opponentPos).x, layer.width, ORB);
                                    return (
                                        <span
                                            key={fx.id}
                                            className={`pvp-hit-fx pvp-hit-${fx.kind}`}
                                            style={{ left: `${x}px`, top: `${Math.max(center.y - ORB / 2, 16)}px`, "--hit-dx": `${fx.lane.dx}px`, "--hit-dy": `${fx.lane.dy}px` } as CSSProperties}
                                            aria-hidden="true"
                                        >
                                            {fx.label}
                                        </span>
                                    );
                                })}

                                {/* Tiles */}
                                {Array.from({ length: w * h }, (_, i) => {
                                    const { left, top } = towerHexPixel(i, w);
                                    const isMoveTile = moveTiles.has(i);
                                    const isRangeTile = (mode === "weapon" || (mode === "jutsu" && !isSelfCastJutsu(selJutsu) && !isMoveJutsu(selJutsu) && selJutsu?.target !== "EMPTY_GROUND")) && rangeTiles.has(i);
                                    const isGroundTile = mode === "jutsu" && selJutsu?.target === "EMPTY_GROUND" && !isMoveJutsu(selJutsu) && tileTargets.has(i);
                                    const isFlickerTile = mode === "jutsu" && isMoveJutsu(selJutsu) && rangeTiles.has(i);
                                    const isEnemyTarget = enemy != null && i === enemyPos && enemyInRange && (mode === "attack" || mode === "weapon" || mode === "clear" || (mode === "jutsu" && !isSelfCastJutsu(selJutsu) && selJutsu?.target !== "EMPTY_GROUND" && !isMoveJutsu(selJutsu)));
                                    const isPetTarget = mode === "attack" && petInMelee && i === enemyCompanion?.pos;
                                    const isSelfTarget = i === myPos && (mode === "heal" || mode === "cleanse" || mode === "item" || mode === "summon" || (mode === "jutsu" && isSelfCastJutsu(selJutsu)));
                                    // Blast footprint of the tile being considered, and — for touch,
                                    // where nothing is ever hovered — which legal centres would land
                                    // that blast on the enemy.
                                    const isFootprintTile = hoveredFootprint.has(i);
                                    const activeGroundZone = activeGroundZoneTiles.get(i);
                                    const isHittingTarget = hittingTargets.has(i);
                                    const isBarrier = barrierTiles.has(i);
                                    const isBlockedTerrain = session.map.blockedTiles.includes(i);
                                    const tileOccupant = isBarrier
                                        ? "Barrier wall, impassable"
                                        : isBlockedTerrain
                                            ? "impassable terrain"
                                            : i === myPos
                                                ? "your position"
                                                : i === enemyPos
                                                    ? `${enemyName} position`
                                                    : companion && i === companion.pos
                                                        ? `${companion.name} position`
                                                        : enemyCompanion?.pos === i ? `${enemyCompanion.name}, enemy companion` : "empty";
                                    const tilePurpose = isEnemyTarget || isPetTarget || isSelfTarget
                                        ? "target"
                                        : isFlickerTile
                                            ? `jutsu move destination${isHittingTarget ? ", blast catches the enemy" : ""}`
                                        : isGroundTile
                                            ? `ground target${isHittingTarget ? ", blast catches the enemy" : ""}`
                                            : isMoveTile
                                                ? "move target"
                                                : isFootprintTile
                                                    ? "inside the blast"
                                                    : isRangeTile
                                                        ? "in range"
                                                        : null;
                                    const tileLabel = `Tile ${i + 1}, row ${Math.floor(i / w) + 1}, column ${(i % w) + 1}: ${tileOccupant}${tilePurpose ? `, ${tilePurpose}` : ""}${activeGroundZone ? `, ${activeGroundZone.label}` : ""}`;
                                    const cls = [
                                        "hex-tile",
                                        i === myPos ? "hex-player" : "",
                                        i === enemyPos ? "hex-enemy" : "",
                                        (isMoveTile || isFlickerTile) ? "dash-target-tile" : "",
                                        isRangeTile ? "jutsu-range-tile" : "",
                                        isGroundTile ? "ground-target-tile" : "",
                                        isEnemyTarget || isPetTarget ? "jutsu-target-tile" : "",
                                        isSelfTarget ? "jutsu-target-tile jutsu-self-target-tile" : "",
                                        activeGroundZone ? `mission-ground-zone-tile mission-ground-zone-${activeGroundZone.tone}` : "",
                                        isFootprintTile ? `ground-affected-tile mission-ground-preview-tile${armedBuffTile ? " mission-ground-preview-sanctuary" : ""}` : "",
                                        isHittingTarget ? "jutsu-aoe-tile" : "",
                                        gateHazards.has(i) ? "hg-hazard-tile" : "",
                                        gateSafe.has(i) ? "hg-safe-tile" : "",
                                        isBarrier ? "combat-barrier-tile" : "",
                                        isBlockedTerrain ? "combat-blocked-tile" : "",
                                    ].filter(Boolean).join(" ");
                                    return (
                                        <button
                                            key={i}
                                            type="button"
                                            data-tile={i}
                                            className={cls}
                                            aria-label={tileLabel}
                                            style={{ left: `${left}px`, top: `${top}px`, width: `${HEX_W}px`, height: `${HEX_H}px` }}
                                            onClickCapture={event => { if (event.detail > 1) event.stopPropagation(); }}
                                            onClick={() => onTileClick(i)}
                                            // Only a tile-targeted cast consumes the hover, so the rest
                                            // of the board never re-renders on mouse movement.
                                            onMouseEnter={tileTargets.has(i) ? () => setHoverTile(i) : undefined}
                                            onMouseLeave={tileTargets.has(i) ? () => setHoverTile(t => (t === i ? null : t)) : undefined}
                                            onFocus={tileTargets.has(i) ? () => setHoverTile(i) : undefined}
                                            onBlur={tileTargets.has(i) ? () => setHoverTile(t => (t === i ? null : t)) : undefined}
                                        >
                                            <CombatGridOutline />
                                            {isBarrier ? <span className="combat-barrier-marker" aria-hidden="true">WALL</span>
                                                : i === myPos ? ""
                                                : i === enemyPos ? ""
                                                    : (companion && i === companion.pos) ? ""
                                                        : ""}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                    <BattleTabBar tab={tabs.tab} setTab={(tab) => {
                        tabs.setTab(tab);
                        if (coach === "academySpar" && tab === "actions") {
                            window.requestAnimationFrame(() => document.querySelector<HTMLElement>("#combat .combat-action-tray")?.scrollTo({ top: 0 }));
                        }
                    }} unread={tabs.unread} />

                    {/* Desktop keeps a fixed feedback slot. Mobile omits the hint
                        and its reserved row so terrain sits directly above the map. */}
                    {!mobileCombat && <div className="combat-action-notice">
                        <div
                            className={`combat-targeting-hint${reject ? " is-error" : ""}`}
                            role={reject ? "alert" : "status"}
                            data-idle={!actionNotice && (coach === "academySpar" || !coachBand) ? "" : undefined}
                            aria-live={reject ? "assertive" : "polite"}
                            aria-atomic="true"
                        >
                            {reject && <strong>Can't do that</strong>}
                            {actionNotice ? <span>{actionNotice}</span> : coach !== "academySpar" && coachBand ? (
                                <span className="spar-coach-hint">{coachBand}</span>
                            ) : <span>{"\u00a0"}</span>}
                        </div>
                    </div>}

                    {/* Basic commands and the jutsu/weapon/item loadout share a
                        single phone panel. `.combat-action-tray` is the one
                        bordered scrollport for both on a phone, and stays
                        `display: contents` everywhere else so each surface keeps
                        the grid area it already had. */}
                    <CombatActionTray player={character.name} hotkeysActive={myTurn && !busy && session.status === "active"} onDeselect={resetTargeting}>
                        <CombatCommandBar>
                            <CombatHotkeyButton action="attack" onClick={() => armBasicAction("attack")} aria-pressed={mode === "attack"}
                                data-academy-action="attack"
                                disabled={busy || !myTurn || outOfActions || myAp < attackAp || myStamina < 10 || !enemy || enemy.hp <= 0}
                                title={!enemyInMelee && !petInMelee ? `Move next to ${enemyName} first` : undefined}
                                className={mode === "attack" ? "selected-action" : ""}><i className="cmd-icon" aria-hidden="true"><GiCrossedSwords /></i><span>Attack</span><small>{attackAp} AP<span className="cmd-detail"> | 10 SP | R1</span></small></CombatHotkeyButton>
                            <CombatHotkeyButton action="move" aria-pressed={mode === "move"} className={mode === "move" ? "selected-action" : ""}
                                data-academy-action="move"
                                disabled={busy || !myTurn || outOfActions || myAp < moveAp}
                                onClick={() => armBasicAction("move")}><i className="cmd-icon" aria-hidden="true"><GiBootPrints /></i><span>Move</span><small>{moveAp} AP<span className="cmd-detail"> / tile</span></small></CombatHotkeyButton>
                            <CombatHotkeyButton action="heal" onClick={() => armBasicAction("heal")} aria-pressed={mode === "heal"} className={mode === "heal" ? "selected-action" : ""}
                                disabled={busy || !myTurn || outOfActions || healCd > 0 || myChakra < 10 || myAp < utilityAp}><i className="cmd-icon" aria-hidden="true"><GiHealing /></i><span>Heal</span><small>{utilityAp} AP<span className="cmd-detail"> | 10 CP | CD {healCd}</span></small></CombatHotkeyButton>
                            <CombatHotkeyButton action="clear" onClick={() => armBasicAction("clear")} aria-pressed={mode === "clear"} className={mode === "clear" ? "selected-action" : ""}
                                disabled={busy || !myTurn || outOfActions || clearCd > 0 || myAp < utilityAp || !enemy || enemy.hp <= 0 || towerHexDistance(myPos, enemyPos, w) > BASIC_CLEAR_RANGE}
                                title={`Clear enemy buffs within ${BASIC_CLEAR_RANGE} tiles. Ground effects cannot be cleared.`}><i className="cmd-icon" aria-hidden="true"><GiMagicSwirl /></i><span>Clear</span><small>{utilityAp} AP<span className="cmd-detail"> | R{BASIC_CLEAR_RANGE} | CD {clearCd}</span></small></CombatHotkeyButton>
                            <CombatHotkeyButton action="cleanse" onClick={() => armBasicAction("cleanse")} aria-pressed={mode === "cleanse"} className={mode === "cleanse" ? "selected-action" : ""}
                                disabled={busy || !myTurn || outOfActions || cleanseCd > 0 || myAp < utilityAp} title="Remove your negative effects. Ground effects cannot be cleansed."><i className="cmd-icon" aria-hidden="true"><GiWaterDrop /></i><span>Cleanse</span><small>{utilityAp} AP<span className="cmd-detail"> | CD {cleanseCd}</span></small></CombatHotkeyButton>
                            <CombatHotkeyButton action="summon"
                                className={`summon-pet-command${session.pendingCompanion ? " has-summon-price" : ""}${mode === "summon" ? " selected-action" : ""}`}
                                aria-pressed={mode === "summon"}
                                onClick={() => armBasicAction("summon")}
                                disabled={busy || !myTurn || !session.pendingCompanion || !!companion || session.companionUsed || myAp < summonAp}
                                title={companion
                                    ? `${companion.name} is already on the field`
                                    : session.pendingCompanion
                                        ? `Summon ${session.pendingCompanion.name} · ${summonAp} AP${summonAp === 0 ? " · Max-rank Pet Tamer" : ""}`
                                        : session.companionUsed
                                            ? "Your pet summon was already used in this fight"
                                            : unavailableCompanionCopy.title}
                            >
                                <i className="cmd-icon" aria-hidden="true"><GiPawPrint /></i>
                                <span>Summon</span>
                                <small>{companion
                                    ? `${companion.name} · ${companionRoundsLeft}⟳`
                                    : session.pendingCompanion
                                        ? `${summonAp} AP · ${session.pendingCompanion.name}`
                                        : session.companionUsed
                                            ? "Already used"
                                            : unavailableCompanionCopy.short}</small>
                            </CombatHotkeyButton>
                            <CombatHotkeyButton action="flee"
                                disabled={busy || !myTurn || outOfActions || myAp < fleeAp || retreatSealed}
                                title={retreatSealed ? "Berserker's Gamble seals retreat." : `Attempt to escape for ${fleeAp} AP and 10% max HP. Failure continues the fight.`}
                                onClick={() => { resetTargeting(); void send({ type: "flee" }); }}
                            ><i className="cmd-icon" aria-hidden="true"><GiRun /></i><span>Flee</span><small>{retreatSealed ? "Retreat sealed" : <>{fleeAp} AP<span className="cmd-detail"> · escape roll</span></>}</small></CombatHotkeyButton>
                            <CombatHotkeyButton action="endTurn" data-academy-action="wait" onClick={() => { resetTargeting(); void send({ type: "wait" }); }} disabled={busy || !myTurn}><i className="cmd-icon" aria-hidden="true"><GiSandsOfTime /></i><span>Wait</span><small>End turn</small></CombatHotkeyButton>
                        </CombatCommandBar>

                        <div
                            className="jutsu-layout-card combat-jutsu-bar"
                            role="region"
                            aria-label="Jutsu, weapons, and items"
                        >
                            {mobileCombat && reject && <div className="combat-mobile-feedback" role="alert">{reject}</div>}
                            {myJutsu.length === 0 && myWeapons.length === 0 && myConsumables.length === 0 ? (
                                <div className="summary-box">No equipped jutsu or combat items.</div>
                            ) : (
                                <div className="combat-equipped-jutsu-grid">
                                    {myJutsu.map((j) => {
                                        const cd = Number(myActor?.cooldowns?.[j.id ?? ""] ?? 0);
                                        const onCd = cd > 0;
                                        const armed = selJutsu?.id === j.id;
                                        const ap = adjustedActionAp(Number(j.ap ?? 0));
                                        const chakra = Number(j.chakraCost ?? 0);
                                        const stamina = Number(j.staminaCost ?? 0);
                                        const sealed = isElementallySealedForDisplay(myActor?.statuses, j.element, session.round);
                                        const affordable = myAp >= ap && myChakra >= chakra && myStamina >= stamina && !onCd && !sealed;
                                        const Icon = jutsuIcon(j.type);
                                        const art = jutsuArt(j);
                                        return (
                                            <div key={j.id} className={`combat-jutsu-card-wrap ${armed ? "selected-action" : ""} ${onCd ? "jutsu-cooling" : ""}`}>
                                                {onCd && <span className="combat-cd-badge combat-jutsu-cd-badge" title={`${cd} round(s) until ready`}><span className="combat-cd-prefix">CD </span>{cd}</span>}
                                                <CombatHotkeyButton action={jutsuHotkey(j.id, myJutsuSlotIds)}
                                                    type="button"
                                                    id={`mission-jutsu-select-${j.id}`}
                                                    aria-haspopup={academyGuided ? "dialog" : undefined}
                                                    aria-controls={academyGuideJutsu?.id === j.id ? "academy-jutsu-guide" : undefined}
                                                    className={`combat-jutsu-button ${armed ? "selected-action" : ""} ${onCd ? "jutsu-on-cooldown" : ""}`}
                                                    disabled={busy || !myTurn || outOfActions || !affordable}
                                                    title={`${j.name} | ${ap} AP | Range ${j.range}${chakra ? ` | ${chakra} CP` : ""}${stamina ? ` | ${stamina} SP` : ""}${sealed ? " | Elementally sealed" : ""}${onCd ? ` | CD ${cd}` : ""}`}
                                                    onClick={() => armJutsu(j)}
                                                >
                                                    <span className="combat-jutsu-thumb" style={cardArtBackdrop(art)}>
                                                        <strong className="combat-jutsu-fallback-icon"><Icon size={22} aria-hidden="true" /></strong>
                                                        {art && <img src={art} alt={j.name} draggable={false} />}
                                                    </span>
                                                    <span className="combat-jutsu-name">{j.name}</span>
                                                    {/* "CD 0" is noise on every card; an ACTIVE cooldown already
                                                        shows as the corner pip. */}
                                                    <CombatJutsuMeta character={character} jutsu={j} statuses={myActor?.statuses} round={session.round} activeCooldown={cd} sealedResourceCosts={{ chakraCost: chakra, staminaCost: stamina }} />
                                                </CombatHotkeyButton>
                                                <button
                                                    type="button"
                                                    className="combat-jutsu-help"
                                                    id={`mission-combat-detail-trigger-jutsu-${j.id}`}
                                                    aria-haspopup="dialog"
                                                    aria-controls={`mission-combat-detail-jutsu-${j.id}`}
                                                    aria-expanded={inspectedJutsuId === j.id}
                                                    aria-label={`View ${j.name} jutsu details`}
                                                    title={`View ${j.name} details`}
                                                    onClick={() => setInspectedJutsuId(inspectedJutsuId === j.id ? "" : String(j.id ?? ""))}
                                                >
                                                    <span className="combat-help-glyph" aria-hidden="true">?</span>
                                                </button>
                                            </div>
                                        );
                                    })}
                                    {myWeapons.map(({ item, thrown, range, left, cd }) => {
                                        const onCd = cd > 0;
                                        const armed = selWeaponId === item.id && mode === "weapon";
                                        const out = thrown && left <= 0;
                                        const ap = adjustedActionAp(Number(item.apCost ?? ATTACK_AP));
                                        const Icon = thrown ? GiTargeted : GiCrossedSwords;
                                        const art = itemArt(item);
                                        return (
                                            <div key={item.id} className={`combat-jutsu-card-wrap combat-item-card-wrap combat-weapon-card${onCd ? " jutsu-on-cooldown" : ""}`}>
                                                {onCd && <span className="combat-cd-badge">{cd}</span>}
                                                <CombatHotkeyButton action={equipmentHotkey(item.id, myActor?.character?.equipment)}
                                                    type="button"
                                                    className={`combat-jutsu-button combat-item-button rarity-${item.rarity ?? "common"}${armed ? " jutsu-armed" : ""}${onCd ? " jutsu-on-cooldown" : ""}`}
                                                    disabled={busy || !myTurn || outOfActions || onCd || out || myAp < ap}
                                                    title={combatItemTooltip(item, {
                                                        action: thrown ? "Throwable" : "Weapon",
                                                        apCost: ap,
                                                        range,
                                                        charges: thrown && left !== Infinity ? left : undefined,
                                                        cooldown: cd,
                                                        unavailable: out ? "No uses left" : undefined,
                                                    })}
                                                    onClick={() => armWeapon(item.id ?? "")}
                                                >
                                                    <span className="combat-jutsu-thumb combat-item-thumb" style={cardArtBackdrop(art)}>
                                                        <strong className="combat-jutsu-fallback-icon"><Icon size={22} aria-hidden="true" /></strong>
                                                        {art && <img src={art} alt={item.name} draggable={false} />}
                                                    </span>
                                                    <span className="combat-jutsu-name">{item.name}</span>
                                                        {/* The remaining cooldown on the card itself, as PvP and the Tower show it,
                                                        so touch players see it without the tooltip. */}
                                                    <span className="combat-jutsu-info">{ap} AP | R{range}{thrown ? ` | ×${left === Infinity ? "∞" : left}` : ""}{onCd ? ` | CD ${cd}` : ""}</span>
                                                </CombatHotkeyButton>
                                            </div>
                                        );
                                    })}
                                    {myConsumables.map(({ item, left, cd }) => {
                                        const armed = mode === "item" && selWeaponId === item.id;
                                        const onCd = cd > 0;
                                        const out = left <= 0;
                                        const ap = adjustedActionAp(Number(item.apCost ?? 35));
                                        const art = itemArt(item);
                                        const Icon = String(item.slot ?? "").includes("potion") ? GiHealthPotion : GiBriefcase;
                                        return (
                                            <div key={item.id} className={`combat-jutsu-card-wrap combat-item-card-wrap combat-consumable-card${armed ? " selected-action" : ""}${onCd ? " jutsu-on-cooldown" : ""}`}>
                                                {onCd && <span className="combat-cd-badge">{cd}</span>}
                                                <CombatHotkeyButton action={equipmentHotkey(item.id, myActor?.character?.equipment)}
                                                    type="button"
                                                    className={`combat-jutsu-button combat-item-button rarity-${item.rarity ?? "common"}${armed ? " jutsu-armed" : ""}${onCd ? " jutsu-on-cooldown" : ""}`}
                                                    aria-pressed={armed}
                                                    disabled={busy || !myTurn || outOfActions || onCd || out || myAp < ap}
                                                    title={combatItemTooltip(item, {
                                                        action: "Consumable",
                                                        apCost: ap,
                                                        charges: left,
                                                        cooldown: cd,
                                                        unavailable: out ? "No uses left" : undefined,
                                                    })}
                                                    onClick={() => { if (item.id) armWeapon(item.id, "item"); }}
                                                >
                                                    <span className="combat-jutsu-thumb combat-item-thumb" style={cardArtBackdrop(art)}>
                                                        <strong className="combat-jutsu-fallback-icon"><Icon size={22} aria-hidden="true" /></strong>
                                                        {art && <img src={art} alt={item.name} draggable={false} />}
                                                    </span>
                                                    <span className="combat-jutsu-name">{item.name}</span>
                                                    <span className="combat-jutsu-info">{ap} AP | Use | ×{left}</span>
                                                </CombatHotkeyButton>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                            {academyGuideJutsu && (() => {
                                const guideJutsu = {
                                    ...(jutsuCatalogById[String(academyGuideJutsu.id)] ?? {}),
                                    ...academyGuideJutsu,
                                    tags: academyGuideJutsu.tags ?? [],
                                } as Jutsu;
                                // Match the sealed fighter, even if the live save has changed.
                                const sealedCharacter = { ...character, ...myActor?.character } as Character;
                                const mastery = getJutsuMastery(sealedCharacter, guideJutsu.id);
                                return <AcademyJutsuGuide key={guideJutsu.id} jutsu={guideJutsu}
                                    masteryLevel={mastery.level} apCost={adjustedActionAp(Number(guideJutsu.ap ?? 0))}
                                    targetReady={academyTargetReady}
                                    currentAp={myAp} targetHint={isSelfCastJutsu(academyGuideJutsu)
                                        ? "Choose your own ninja to apply this technique to yourself."
                                        : isMoveJutsu(academyGuideJutsu) || guideJutsu.target === "EMPTY_GROUND"
                                            ? tileTargets.size > 0 ? "Choose a highlighted empty tile on the battlefield." : "There is no open destination in range. Return to battle and choose another action."
                                            : enemyInRange ? `Choose ${enemyName} on the battlefield to cast.`
                                                : `${enemyName} is out of range. Close the guide, then use Move or a movement jutsu to get closer first.`}
                                    onClose={closeAcademyGuide} onSkip={() => { closeAcademyGuide(); setAcademyGuideEnabled(false); }} />;
                            })()}
                            {inspectedJutsu && !academyGuideJutsu && (() => {
                                // Prefer the server-sealed combat values/tags while filling
                                // descriptive fields from the player's authored catalog.
                                const detailJutsu = {
                                    ...(jutsuCatalogById[String(inspectedJutsu.id ?? "")] ?? {}),
                                    ...inspectedJutsu,
                                } as Jutsu;
                                const mastery = getJutsuMastery({ ...character, ...myActor?.character } as Character, detailJutsu.id);
                                const scaled = scaleJutsuByLevel(detailJutsu, mastery.level);
                                const targeting = jutsuTargetingLabel(detailJutsu);
                                const detailDescription = jutsuDetailDescription(detailJutsu, mastery.level);
                                return (
                                    <CombatDetailPortal
                                        id={`mission-combat-detail-jutsu-${detailJutsu.id}`}
                                        labelId={`mission-combat-detail-label-jutsu-${detailJutsu.id}`}
                                        triggerId={`mission-combat-detail-trigger-jutsu-${detailJutsu.id}`}
                                        onClose={() => setInspectedJutsuId("")}
                                    >
                                        <div className="combat-jutsu-detail-header">
                                            <div>
                                                <strong id={`mission-combat-detail-label-jutsu-${detailJutsu.id}`}>{detailJutsu.name}</strong>
                                                <small>Level {mastery.level} / {JUTSU_MAX_LEVEL}</small>
                                            </div>
                                            <button type="button" data-combat-detail-close aria-label="Close combat details" onClick={() => setInspectedJutsuId("")}>x</button>
                                        </div>
                                        <div className="combat-jutsu-detail-grid">
                                            <span><strong>Type:</strong> {detailJutsu.type}</span>
                                            <span><strong>Element:</strong> {detailJutsu.element}</span>
                                            <span><strong>AP:</strong> {adjustedActionAp(Number(detailJutsu.ap ?? 40))}</span>
                                            <span><strong>Range:</strong> {detailJutsu.range}</span>
                                            <span><strong>Effect Power:</strong> {scaled.scaledEffectPower}</span>
                                            <span><strong>Cooldown:</strong> {detailJutsu.cooldown}</span>
                                            <span><strong>Chakra Cost:</strong> {Math.max(0, Number(detailJutsu.chakraCost) || 0)}</span>
                                            <span><strong>Stamina Cost:</strong> {Math.max(0, Number(detailJutsu.staminaCost) || 0)}</span>
                                        </div>
                                        <p className="combat-jutsu-detail-desc"><strong style={{ color: "var(--purple-400)" }}>Target — {targeting.short}:</strong> {targeting.detail}</p>
                                        {detailDescription && <p className="combat-jutsu-detail-desc">{detailDescription}</p>}
                                        <div className="combat-jutsu-effects-list">
                                            <JutsuEffectCards
                                                jutsu={detailJutsu}
                                                scaledEffectPower={scaled.scaledEffectPower}
                                                masteryLevel={mastery.level}
                                                lensDiscipline={playerLensDiscipline(character, savedBloodlines)}
                                            />
                                        </div>
                                    </CombatDetailPortal>
                                );
                            })()}
                        </div>
                    </CombatActionTray>

                    <PlainCombatBattleLog
                        lines={session.log ?? []}
                        currentRound={session.round}
                        turnLabel={turnLabel}
                        selfName={character.name}
                        oppName={enemyName}
                        headerActions={debugRecord && <button type="button" className="combat-log-expand" onClick={() => downloadSoloBattleDebug(debugRecord)}
                            title={debugRecord.complete ? 'Export observed battle actions and resources' : 'Export partial history; earlier events are missing'}>Export {debugRecord.complete ? 'log' : 'partial'}</button>}
                    />
                </CombatHudMain>

                {/* Enemy dossier */}
                <CombatSideHud
                    name={enemyName}
                    avatar={isImageAvatar(enemyAvatar) ? enemyAvatar : enemyFallback}
                    className={bossFormAuraClass(bossForm)}
                    unlimitedHealth={enemy?.unlimitedHealth}
                    hp={enemyHp}
                    maxHp={enemy?.maxHp ?? 1}
                    chakra={enemy?.chakra ?? 0}
                    maxChakra={enemy?.maxChakra ?? 1}
                    stamina={enemy?.stamina ?? 0}
                    maxStamina={enemy?.maxStamina ?? 1}
                    shield={enemy?.shield ?? 0}
                    village={String(enemy?.character?.village ?? "Mission")}
                    turn={session.round}
                    statuses={hudStatuses(enemy?.statuses)}
                    currentRound={session.round}
                    isActive={enemyActive}
                    level={Number(enemy?.character?.level) || undefined}
                />
            </CombatHudLayout>

            {academyClickStep && <AcademyClickGuide step={academyClickStep} />}
            {encounterDetailsOpen && <CombatDetailPortal id="encounter-details" labelId="encounter-details-title" triggerId="encounter-details-trigger" onClose={() => setEncounterDetailsOpen(false)}>
                <h2 id="encounter-details-title">{enemyName}</h2>
                {session.expedition && <>
                    <h3>Party status</h3>
                    <p>Teammates’ attacks reach this foe on your next action. {linkedBoss
                        ? 'Land a hit, clear your own required duels and reach the final form. One finishing blow then wins for everyone ready and alive.'
                        : 'You must still land the finishing blow.'}</p>
                    {linkedBoss && <p><strong>You</strong> · {bossProgress[bossReadiness(session.expedition.damage,
                        session.bossHold?.broken, session.bossForms?.plan.phases, session.bossForms?.triggered)]}</p>}
                    {session.expedition.allies.map(ally => <p key={ally.name}>
                        <strong>{ally.name}</strong> · {ally.status === 'joining' ? 'Waiting to join'
                            : ally.status === 'duel' ? 'Breaking a Hold' : ally.status === 'won' ? 'Victory'
                            : ally.status === 'out' ? 'Out of battle' : ally.health + '% HP'}
                        {ally.status === 'fighting' && ally.readiness && ' · ' + bossProgress[ally.readiness]}
                        {' · '}{ally.received.reduce((sum, n) => sum + n, 0)} damage shared
                    </p>)}
                </>}
                {encounterNotice && <p role="status">{encounterNotice}</p>}
                {typeof enemy?.character?.tacticalTell === 'string' && <p>{enemy.character.tacticalTell}</p>}
                <button type="button" data-combat-detail-close onClick={() => setEncounterDetailsOpen(false)}>Return to battle</button>
            </CombatDetailPortal>}

            {coach === "academySpar" && !done && academyCoachOpen && !academyGuideJutsu && !inspectedJutsu && (
                <CombatDetailPortal id="academy-coach-dialog" labelId="academy-coach-title"
                    triggerId="academy-coach-trigger" className="academy-jutsu-guide academy-coach-popup"
                    onClose={() => setAcademyCoachOpen(false)}>
                    <header className="academy-guide-header">
                        <div><small>Academy practice</small><h2 id="academy-coach-title">Academy guide</h2></div>
                        <button type="button" data-combat-detail-close aria-label="Close Academy guide" onClick={() => setAcademyCoachOpen(false)}>×</button>
                    </header>
                    <p className="academy-guide-prompt">{academyPrompt}</p>
                    {sparCasted && <p>Check the battle log to see the damage and effects of your cast.</p>}
                    <div className="academy-coach-actions">
                        {sparCasted && <button type="button" onClick={() => {
                            setAcademyCoachOpen(false);
                            tabs.setTab("log");
                            window.requestAnimationFrame(() => document.querySelector<HTMLElement>("#combat .combat-log-scroll-region")?.focus({ preventScroll: true }));
                        }}>Review battle log</button>}
                        {academyGuideEnabled && selJutsu?.id && myTurn && !busy && <button type="button" onClick={() => {
                            setAcademyCoachOpen(false);
                            setAcademyGuideJutsuId(selJutsu.id ?? "");
                        }}>Explain selected jutsu</button>}
                        <button type="button" onClick={() => {
                            setAcademyGuideEnabled(!academyGuideEnabled);
                            setAcademyCoachOpen(false);
                            if (!academyGuideEnabled && selJutsu?.id && myTurn && !busy) setAcademyGuideJutsuId(selJutsu.id);
                        }}>{academyGuideEnabled ? "Skip lessons" : "Resume lessons"}</button>
                    </div>
                    <footer className="academy-guide-footer">
                        <small>Reopen with ? beside your AP bars.</small>
                        <button type="button" className="academy-guide-next" onClick={() => setAcademyCoachOpen(false)}>Back to battle</button>
                    </footer>
                </CombatDetailPortal>
            )}

            {done && resultRevealed && (renderResult
                ? renderResult({ won, draw: session.winner === "draw", partyVictory: session.expedition?.victory, terminalReason: session.terminalReason, settleState, settleResult, retry: () => { void runSettle(); }, onExit })
                : (
                    <div className="battle-ended-overlay">
                        <div className="card battle-ended-card">
                            <h2>{won ? "Victory!" : session.winner === "draw" ? "Draw" : aiFightLeftLabel(session.terminalReason, (myActor?.hp ?? 0) <= 0) ?? "Defeat"}</h2>
                            <p>
                                {!won
                                    ? "The mission failed and paid no reward. You can try again from the Mission Hall."
                                    : settleState === "settled"
                                        ? `${missionName ?? "Mission"} cleared. Return to the Mission Hall to claim your reward.`
                                        : settleState === "failed"
                                                ? `${missionName ?? "Mission"} won, but the Mission Hall has not confirmed your reward. Press Retry to check it before leaving.`
                                            : `${missionName ?? "Mission"} cleared. Registering your reward…`}
                            </p>
                            {won && settleState === "failed"
                                ? (
                                    // Retry stays primary, but never as the ONLY control: a
                                    // persistently failing settle (spent run token, dead
                                    // server) must not trap the player on this overlay. The
                                    // copy above already warns the reward isn't registered.
                                    <>
                                        <button className="start-primary-btn" onClick={() => { void runSettle(); }}>Retry</button>
                                        <button className="start-primary-btn start-primary-btn--muted" onClick={onExit}>Return to Mission Hall</button>
                                    </>
                                )
                                : <button className="start-primary-btn" disabled={won && settleState === "pending"} onClick={onExit}>Return to Mission Hall</button>}
                        </div>
                    </div>
                )
            )}
        </ShinobiCombatShell>
    );
}
