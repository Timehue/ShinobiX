import { CombatHotkeyButton } from "../components/CombatHotkeys";
import { combatJutsuSlotIds, equipmentHotkey, jutsuHotkey } from "../lib/combat-hotkeys";
import { towerRoundPresentation } from "../lib/tower-round-presentation";
import { ClanBossGuardBanner } from '../components/ClanBossGuardBanner';
import { clanBossGuardMultiplier } from '../../../shared/clan-boss-guard';
import { TowerResultHeader } from "../components/TowerResultHeader";
import { TowerBossBurst } from "../components/TowerBossBurst";
import { clanBossOutcomeLog } from "../../../shared/clan-boss-operation";
import { sameJsonValue } from "../lib/pvp-session-runtime";
import { sealedPetSummonApCost } from "../../../shared/pet-summon";
import { CATACOMBS_HEAL_HP_PER_CHAKRA } from "../../../shared/catacombs-professions";
import { TowerPersonalBestReceipt } from "../components/TowerPersonalBestReceipt";
import { TOWER_DISRUPT_AP, TOWER_SIGNATURES, TOWER_HONORS, towerSignaturePattern } from "../../../shared/tower-progression";
import { towerImpactCues, type TowerImpactCue } from "../lib/tower-impact-cues";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject, type ComponentProps } from "react";
import type { MissionArenaFight } from './MissionArenaFight';
import "../styles/battle-skin.css";
import "../styles/tower-tactical.css";
import { BossFormChip, BossFormCutsceneGate } from "../components/BossFormStatus";
import { useBossFormReveal } from "../lib/boss-form-reveal";
import { bossFormAuraClass, bossFormViewFor } from "../lib/boss-form-view";
import type { Character, BattleHistoryEntry, VersionedCharacterCommit } from "../types/character";
import { buildActionsFromTowerLog, makeBattleEntry } from "../lib/battle-log-history";
import { cardArtBackdrop } from "../lib/card-art-backdrop";
import { combatItemTooltip } from "../lib/combat-item-tooltip";
import { gearDropRewardLine, resolveItemArtwork } from "../lib/items";
import {
    submitTowerAction, submitTowerActionWithLostResponseRetry, settleTowerRun, fetchTowerState, joinTowerRun, towerPlayerSlug, towerTurnAfkMs, withTowerRequestDeadline,
    type TowerSession, type TowerActor, type TowerStatus, type TowerSettleResponse, type TowerSettleResult, type TowerFeature, type TowerBoardObject, type TowerHostLoadout, type TowerActionInput, type TowerActionResponse,
} from "../lib/towers-api";
import gameBg from "../assets/background-image.webp";
import {
    towerHexPixel, towerLayerSize, towerHexDistance, towerNeighbors, towerTilesInRange, towerClosingRingTiles, HEX_W, HEX_H,
} from "../lib/tower-grid";
import { towerNameplates } from "../lib/tower-nameplates";
import { safeCombatVfxSpec, combatVfxAnchorKey, dedupeCombatVfx, type CombatVfxSpec } from "../lib/combat-vfx";
import { combatVfxAssetFor } from "../lib/combat-vfx-assets";
import { TOWER_RULE_VFX } from "../lib/tower-rule-vfx";
import { prefersLiteCombatFx, prefersReducedMotion } from "../lib/device-tier";
import { findBattlefieldActor, playBattlefieldReaction } from "../lib/battlefield-reactions";
import { useImpactHealth } from "../lib/use-impact-health";
import { aimCast, physicalStrike, type CastFlight } from "../lib/battlefield-cues";
import { ARENA_IMPACT_LAG_MS, combatHitLabel, diffCombatVitals, reactionDirection, reactionForHit, type CombatHitEvent } from "../lib/combat-presentation";
import { useBoardScale } from "../lib/use-board-scale";
import { useBattleTabs } from "../lib/use-battle-tabs";
import {
    buildTowerMilestoneReceipt, buildTowerTileLabel,
    estimateTowerActionDamage, towerPreviewTargetInRange,
} from "../lib/tower-tactical-ui";
import type { StoryFightTheme } from "../lib/story-fight-theme";
import { towerStoryFieldReport } from "../lib/tower-story-catalog";
import { playStoryChapterSting, playStoryFinalPhaseSting, playStoryVictorySting, primeStorySfx } from "../lib/story-sfx";
import { pvpAffectsOpponent, tagMatchesName } from "../lib/tags";
import { jutsuDetailDescription, jutsuTargetingLabel } from "../lib/jutsu-effects";
import { getJutsuMastery, scaleJutsuByLevel } from "../lib/jutsu-scaling";
import type { Jutsu } from "../types/combat";
import {
    activeCombatDisplayStatuses,
    activeBarrierTilesForDisplay,
    adjustedCombatApCost,
    isElementallySealedForDisplay,
    TEMPO_AP_SWING,
} from "../lib/combat-action-display";
import { equipSlotForItem } from "../lib/equipment";
import {
    resolveTowerCombatantArt, resolveTowerStoryArt, TOWER_SPIRE_PORTRAITS,
} from "../lib/tower-art-manifest";
import { gameConfirm } from "../components/GameAlert";
import { ShinobiCombatShell } from "../components/ShinobiCombatShell";
import { BattleTabBar } from "../components/BattleTabBar";
import { CombatActionTray, CombatCommandBar, PlainCombatBattleLog } from "../components/CombatHudLayout";
import { TowerActorDetails, TowerActorEffects } from "../components/TowerActorDetails";
import { TowerCombatantHud } from "../components/TowerCombatantHud";
import { CombatDetailPortal } from "../components/CombatDetailPortal";
import { CombatJutsuMeta } from "../components/CombatJutsuMeta";
import { JutsuEffectCards } from "../components/JutsuEffectCards";
import {
    GiBootPrints, GiCrossedSwords, GiHealing, GiMagicSwirl, GiPawPrint, GiShield,
    GiRun, GiSandsOfTime, GiWaterDrop,
} from "../components/icons/LightweightGameIcons";
import { BattlefieldActor } from "../components/BattlefieldActor";
import { GameIcon, type GameIconName } from "../components/icons/GameIcon";
import { TowerTerrainZone, TowerTerrainProp } from "../components/TowerTerrainZone";
import { GameArtIcon } from "../components/GameArtIcon";
import towerWardenFallback from "../assets/towers/enemies/warden.webp";
import roleDefenderFallback from "../assets/roles/role-defender.webp";
import { TOWER_ENVIRONMENT_PROP_SCALE } from "../../../shared/tower-environment";
import { BASIC_CLEAR_RANGE } from "../../../shared/combat-basic-actions";
import { towerFeatureTerrain, towerFeatureProp, towerObstacleProp } from "../lib/tower-terrain";
import { battlefieldFacingTowardNearest } from "../lib/battlefield-sprite";
import { battlefieldAiSprite, defaultAiRivalSprite, publishedAiBattleSprite } from "../lib/battlefield-actor-art";
import { bundledFighterSprite, DEFAULT_PLAYER_BATTLE_SPRITE, generatedFighterModel } from "../lib/battlefield-fighter-art";
import { worldBossRaidResult, type WorldBossRaidReceipt } from "../lib/world-boss-raid-result";
import { aiFightHistoryOutcome } from "../lib/ai-fight-result";
import { petSummonBattleArt } from "../lib/pet-summon-art";
import { clanScrollCharges, clanSpiritArtForVisual, clanSpiritState, SCROLL_OUT } from "../lib/clan-spirit-summon";
import { ClanSpiritCards } from "../components/ClanSpiritCards";
import { CLAN_JUTSU_ID, CLAN_SCROLL_USES } from "../../../shared/clan-jutsu";
import { CLAN_SPIRIT_SUMMON_AP, clanSpiritInfo } from "../../../shared/clan-spirits";
import { beastCloakLine, BEAST_CLOAK_WORN_FIELD } from "../../../shared/beast-seal";
import { petVisualVariantClass } from "../lib/pet-visual-variant";
import { petScenicPortraitImage as petPortraitImage } from "../lib/pet-scenic-portrait";
import { petVisualId } from "../data/pet-evolutions";
import { clanBossResult as clanBossReceiptResult } from "../lib/clan-boss-result";
import { clanBossAssaultResult, clanBossSettlementError } from "../lib/clan-boss-assault-result";
import { settleWorldBossEvent } from "../lib/world-boss-event-api";
import { worldBossDefinition, worldBossDefinitionForVisual } from "../../../shared/world-boss-event";
import { resolveOwnAvatar } from "../lib/own-avatar";
import { sharedAvatarFor } from "../lib/shared-avatar";
import { visiblePoll } from "../lib/poll";
import { isRealtimeConnected, onStatus, onTowerKick } from "../lib/presence-socket";
import { spireFloorMeta, SPIRE_SHARDS_PER_TIER } from "../lib/spire-catalog";
import arenaFloorForest from "../assets/towers/battlefield/forest-v1.webp";
import arenaFloorSnow from "../assets/towers/battlefield/snow-v1.webp";
import arenaFloorVolcano from "../assets/towers/battlefield/volcano-v1.webp";
import arenaFloorCentral from "../assets/towers/battlefield/central-v1.webp";
import { starterItemArtworkFor } from "../data/starter-items";
import arenaFloorShadow from "../assets/towers/battlefield/shadow-v1.webp";
import { jutsuArtSrc } from "../lib/jutsu-art";
// ─── Battle Tower Fight (fullscreen pop-out combat shell) ─────────────────────
// Renders the server-authoritative tower:<runId> session as a top-down hex
// battlefield with illustrated biome floors and terrain clipped to the same
// authoritative hex geometry as the combat engine, generalised to N actors. The human
// controls their own actor; allies + enemies are AI, advanced server-side. Boss
// units render larger; pylon/ward/hazard tiles are drawn so the tactical layer is
// usable. On a squad clear it auto-settles rewards. See docs/battle-towers-plan.md §11.

type Mode = "idle" | "move" | "dash" | "attack" | "jutsu" | "weapon" | "heal" | "clear" | "cleanse" | "item" | "summon" | "disrupt" | "guard";
/** The pet a Pet Tamer brought into a Catacombs fight (sealed by the server on their own fighter). */
const catacombsPetSeal = (character: unknown): { name: string; summonApCost?: number } | undefined => {
    const seal = (character as Record<string, unknown> | undefined)?.catacombsCompanion as { name?: unknown; summonApCost?: number } | undefined;
    return seal && typeof seal.name === "string" ? { name: seal.name, summonApCost: seal.summonApCost } : undefined;
};
/** Guard costs this much AP (api/towers/_engine.ts GUARD_AP). */
const GUARD_AP = 30;
/** Heal and shield jutsu reach a teammate this far (api/towers/_engine.ts ALLY_SUPPORT_RANGE). */
const ALLY_SUPPORT_RANGE = 3;
/** Heal and shield jutsu may be cast on a teammate in PvE party fights. */
function supportsAlly(j: JutsuLike | null | undefined): boolean {
    const names = (j?.tags ?? []).map(tag => tag?.name ?? "");
    const has = (name: string) => names.some(n => tagMatchesName(n, name));
    return (has("Heal") || has("Shield")) && !has("Barrier") && !has("Move");
}
/** A VFX plate in flight on the board. `target` is the anchoring actor's id
 *  (absent for a purely tile-anchored plate). */
type TowerCombatVfx = { id: string; target?: string; spec: CombatVfxSpec; art?: string; bossBurst?: NonNullable<TowerSession["vfx"]>[number]["bossBurst"] };
type TowerImpactFloater = { id: string; tile: number; label: string; kind: "damage" | "heal" | "shield" | "status" };
type TowerActionForecast = {
    title: string;
    target: string;
    metrics: string[];
    detail: string;
};
type ActionFeedback =
    | { phase: "idle" }
    | { phase: "submitting"; label: string }
    | { phase: "error"; label: string; message: string };
type SettlementState = {
    customResult?: unknown;
    phase: "idle" | "pending" | "settled" | "error";
    response: TowerSettleResponse | null;
    message: string | null;
    attempts: number;
    /** Set by a custom settle that grants an upgrade gear piece (Clan Boss). */
    gearLine?: string | null;
    purseLine?: string | null;
    worldBossReceipt?: WorldBossRaidReceipt;
};

const RETRYABLE_SETTLEMENT_REASONS = new Set(["contended", "no-save", "unknown", "invalid-receipt"]);

function settlementRetryMessage(response: TowerSettleResponse, memberSlug: string): string {
    const reasons = [
        response.results[memberSlug]?.reason,
        response.consumables?.[memberSlug]?.reason,
    ].filter((reason): reason is string => Boolean(reason && RETRYABLE_SETTLEMENT_REASONS.has(reason)));
    if (reasons.length > 0) return "The Tower was busy and could not save your result yet.";
    return "The Tower sent your result but could not confirm it was saved.";
}

function isStableTowerSettlement(response: TowerSettleResponse): boolean {
    if (response.settled !== true) return false;
    const reasons = [
        ...Object.values(response.results).map(result => result.reason),
        ...Object.values(response.consumables ?? {}).map(result => result.reason),
    ];
    return reasons.every(reason => !reason || !RETRYABLE_SETTLEMENT_REASONS.has(reason));
}

function towerRewardReceiptText(result: TowerSettleResult, spire: boolean): string {
    const text = towerClearReceiptText(result, spire);
    // A boss floor can also drop an upgrade gear piece, on a replay as well as a first clear.
    // It is named in the receipt so it sits with the rest of the winnings.
    const gear = gearDropRewardLine(result.gearDrop?.itemId);
    return gear ? `${text} · ${gear}` : text;
}

function towerClearReceiptText(result: TowerSettleResult, spire: boolean): string {
    const spirePurse = spire && result.purse?.ryo ? `+${result.purse.ryo.toLocaleString()} ryo purse` : "";
    if (result.paid) return spire
        ? [result.shards === 0 ? "Fate Shards already banked for this floor this week" : `+${SPIRE_SHARDS_PER_TIER} Fate Shards`, spirePurse].filter(Boolean).join(" · ")
        : result.score ? `First-clear reward paid · score +${result.score}` : "First-clear reward paid";
    if (result.reason === "already-paid") return spire
        ? ["Weekly floor reward already banked", spirePurse].filter(Boolean).join(" · ")
        : "This run reward was already banked";
    if (result.reason === "already-first-cleared") return "First-clear reward already claimed · no new reward";
    if (result.reason === "unverified-assist") return "Unverified assist · no progression reward";
    if (result.reason === "not-cleared") return "No clear reward on this attempt";
    return `No new reward${result.reason ? ` · ${result.reason.replace(/-/g, " ")}` : ""}`;
}

/** The Team Arena / tournament / L80 crisis purse line (owner amendments A7, A9). */
function activityPurseLine(purse?: { ryo?: number; reason?: string }): string | null {
    if (!purse) return null;
    const ryo = Math.max(0, Math.floor(Number(purse.ryo) || 0));
    if (ryo > 0) return purse.reason === "already-paid" ? `Purse already banked · ${ryo.toLocaleString()} ryo` : `+${ryo.toLocaleString()} ryo purse`;
    if (purse.reason === "too-young") return "No purse: an opposing account is too new to pay out.";
    if (purse.reason === "level-gap") return "No purse: you were more than 20 levels above the opposing side.";
    if (purse.reason === "nothing-earned") return "No purse: the fight was too short, the other side forfeited, or you have met these fighters too often today.";
    return null;
}

function towerActionRejectionText(reason?: string): string {
    if (reason === "stale-version") return "The battlefield changed before this command landed. Review the refreshed board and try again.";
    if (reason === "not-your-turn") return "The turn advanced before this command landed. Wait for your next turn.";
    if (reason === "invalid-target") return "That target is no longer valid. Choose a highlighted target.";
    if (reason === "actor-defeated") return "Your fighter can no longer act in this run.";
    if (reason === "cannot-forfeit") return "Only a solo Story or Spire run can be forfeited. Leave the view instead.";
    if (reason === "session-done") return "This run has already ended.";
    return reason ? reason.replace(/-/g, " ") : "The Tower rejected this command.";
}
type JutsuLike = { id?: string; name?: string; description?: string; battleDescription?: string; type?: string; element?: string; target?: string; ap?: number; range?: number; effectPower?: number; chakraCost?: number; staminaCost?: number; cooldown?: number; method?: string; tags?: Array<{ name?: string }> };

function towerJutsuFallbackIcon(jutsu: JutsuLike) {
    return <GameArtIcon kind={jutsu.type === "Genjutsu" ? "warning" : "attack"} size={25} />;
}

const TOWER_DIALOG_FOCUSABLE = [
    "button:not([disabled])",
    "[href]",
    "input:not([disabled])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    '[tabindex]:not([tabindex="-1"])',
].join(",");

/** Focus the primary action, trap Tab, restore focus, and gate Escape for Tower modals. */
function useTowerDialogFocus<TDialog extends HTMLElement, TPrimary extends HTMLElement>({
    open,
    dialogRef,
    primaryRef,
    escapeAllowed,
    onEscape,
    focusRevision,
}: {
    open: boolean;
    dialogRef: RefObject<TDialog | null>;
    primaryRef: RefObject<TPrimary | null>;
    escapeAllowed: boolean;
    onEscape: () => void;
    focusRevision?: unknown;
}) {
    const escapeAllowedRef = useRef(escapeAllowed);
    const onEscapeRef = useRef(onEscape);
    useEffect(() => {
        escapeAllowedRef.current = escapeAllowed;
        onEscapeRef.current = onEscape;
    }, [escapeAllowed, onEscape]);

    useEffect(() => {
        if (!open) return;
        const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const focusFrame = window.requestAnimationFrame(() => {
            if (document.querySelector('.game-alert-card[aria-modal="true"]')) return;
            const dialog = dialogRef.current;
            const primary = primaryRef.current;
            const primaryEnabled = primary && !primary.matches(":disabled") && primary.getAttribute("aria-disabled") !== "true";
            const fallback = dialog?.querySelector<HTMLElement>(TOWER_DIALOG_FOCUSABLE) ?? dialog;
            (primaryEnabled ? primary : fallback)?.focus({ preventScroll: true });
        });
        const onKeyDown = (event: KeyboardEvent) => {
            // A confirmation is portaled above the result. Let that dialog own
            // Tab/Escape instead of trapping its keyboard inside the result.
            if (document.querySelector('.game-alert-card[aria-modal="true"]')) return;
            if (event.key === "Escape") {
                event.preventDefault();
                event.stopImmediatePropagation();
                if (escapeAllowedRef.current) onEscapeRef.current();
                return;
            }
            if (event.key !== "Tab") return;
            const dialog = dialogRef.current;
            if (!dialog) return;
            const controls = Array.from(dialog.querySelectorAll<HTMLElement>(TOWER_DIALOG_FOCUSABLE))
                .filter(control => control.getAttribute("aria-hidden") !== "true");
            if (controls.length === 0) {
                event.preventDefault();
                dialog.focus();
                return;
            }
            const first = controls[0]!;
            const last = controls[controls.length - 1]!;
            if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
                event.preventDefault();
                first.focus();
            }
        };
        document.addEventListener("keydown", onKeyDown, true);
        return () => {
            window.cancelAnimationFrame(focusFrame);
            document.removeEventListener("keydown", onKeyDown, true);
            if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
        };
    }, [open, dialogRef, primaryRef, focusRevision]);
}

function towerTurnRemaining(turnStartedAt: number, afkMs: number): number {
    return Math.max(0, Math.ceil((afkMs - (Date.now() - turnStartedAt)) / 1_000));
}

function TowerTurnCountdown({ turnStartedAt, afkMs }: { turnStartedAt: number; afkMs: number }) {
    const [remaining, setRemaining] = useState(() => towerTurnRemaining(turnStartedAt, afkMs));
    useEffect(() => {
        const id = window.setInterval(() => setRemaining(towerTurnRemaining(turnStartedAt, afkMs)), 1_000);
        return () => window.clearInterval(id);
    }, [turnStartedAt, afkMs]);
    // The digits sit in a fixed tabular box: at ~1024px the header title row is within a pixel of its wrap threshold, and proportional digits ("58s" vs "57s") flipped the turn pill between rows every tick — a 48px board jump.
    return <span role="timer" aria-label={`${remaining} seconds remaining`}> · <span style={{ display: "inline-block", minWidth: "2ch", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{remaining}</span>s</span>;
}

/**
 * Adopt a server session only when it is newer, or the same version with
 * different content. The realtime kick also reaches the player who acted, so
 * every action was followed by a re-read of an identical session; adopting that
 * copy changed object identity and re-rendered the whole board, both battle logs
 * and every memo keyed on the session. sameJsonValue ignores key order (jsonb).
 */
function adoptTowerSession(current: TowerSession, next: TowerSession): TowerSession {
    const nextVersion = next.actionVersion ?? 0;
    const currentVersion = current.actionVersion ?? 0;
    if (nextVersion < currentVersion) return current;
    if (nextVersion === currentVersion && sameJsonValue(next, current)) return current;
    return next;
}

function TowerBattleDebrief({ session, score, teamLabel = "Squad", objectiveLabel, worldBossReceipt, roundsLabel }: { session: TowerSession; score?: number; teamLabel?: string; objectiveLabel?: string; worldBossReceipt?: WorldBossRaidReceipt; roundsLabel?: string }) {
    const squad = session.actors.filter(actor => actor.side === "squad");
    const standing = squad.filter(actor => actor.hp > 0).length;
    const totalHp = squad.reduce((sum, actor) => sum + Math.max(0, actor.hp), 0);
    const maxHp = squad.reduce((sum, actor) => sum + Math.max(1, actor.maxHp), 0);
    const healthPercent = maxHp > 0 ? Math.round((totalHp / maxHp) * 100) : 0;
    const objective = session.objectiveState.kind.replace(/-/g, " ");
    const objectiveOutcome = session.objectiveState.completed ? `${objective} complete`
        : session.objectiveState.failed ? `${objective} failed`
        : session.winner === "squad" ? `${objective} secured` : `${objective} incomplete`;
    const roundPresentation = towerRoundPresentation(session);
    return (
        <dl className="tower-result-debrief" aria-label="Battle debrief">
            <div><dt>Objective</dt><dd>{objectiveLabel ?? objectiveOutcome}</dd></div>
            {worldBossReceipt && <>
                <div><dt>Team damage banked</dt><dd>{worldBossReceipt.bankedDamage.toLocaleString()}</dd></div>
                <div><dt>Shared boss health remaining</dt><dd>{worldBossReceipt.hpRemaining.toLocaleString()} HP</dd></div>
            </>}
            <div><dt>{roundPresentation.debriefLabel}</dt><dd>{roundsLabel ?? roundPresentation.debriefValue}</dd></div>
            <div><dt>{teamLabel} standing</dt><dd>{standing} / {squad.length}</dd></div>
            <div><dt>Team health</dt><dd>{healthPercent}%</dd></div>
            {Number.isFinite(score) && <div><dt>Clear score</dt><dd>{score}</dd></div>}
        </dl>
    );
}

// A Move-tagged jutsu (Flicker / body-flicker) repositions the caster — its valid
// destinations are OPEN tiles (like Dash), not ground-zone tiles. normalizeJutsu forces
// `target: "EMPTY_GROUND"` for any Move jutsu, so the Move tag is what distinguishes a
// relocation from a ground trap. Mirrors the server's Move branch in api/towers/_engine.ts.
function isMoveJutsu(j: JutsuLike | null | undefined): boolean {
    return Boolean(j) && Array.isArray(j!.tags) && j!.tags.some(t => tagMatchesName(t?.name ?? "", "Move"));
}
// AOE Burst — a target-centred radius-1 blast: striking one foe also hits every
// enemy in the 6 hexes touching it (api/towers/_engine.ts jutsuAreaRadius → applyAoeSplash).
// The board paints its splash footprint so it doesn't read as a single-target nuke.
function isBurstJutsu(j: JutsuLike | null | undefined): boolean {
    return Boolean(j) && String(j!.method ?? "") === "AOE_BURST";
}
function isInstantGroundEffect(j: JutsuLike | null | undefined): boolean {
    return Boolean(j && j.target === "EMPTY_GROUND"
        && (j.method === "INSTANT_EFFECT" || j.method === "AOE_LINE")
        && j.tags?.some(tag => tag.name && ["Poison", "Recoil", "Decrease Damage Given"].some(name => tagMatchesName(tag.name!, name))));
}
type ItemLike = {
    id?: string;
    /** The built-in a schematic-built piece looks like. */
    lookId?: string;
    name?: string;
    image?: string;
    rarity?: string;
    slot?: string;
    description?: string;
    weaponEp?: number;
    weaponElement?: string;
    weaponEffect?: string;
    weaponTags?: Array<{ name: string; percent?: number }>;
    weaponRange?: number;
    apCost?: number;
    restoreChakra?: number;
    restoreStamina?: number;
    weaponCooldown?: number;
};

const ORB = 50;          // squad/enemy orb diameter (scales with the board)
const BOSS_ORB = 78;     // bosses render larger

// One shared array per tile, so a single-tile terrain zone keeps its memo across renders.
const singleTileArrays = new Map<number, readonly number[]>();
function singleTile(tile: number): readonly number[] {
    let tiles = singleTileArrays.get(tile);
    if (!tiles) singleTileArrays.set(tile, tiles = [tile]);
    return tiles;
}

// Tower combatant art is resolved through the Tower-only manifest. Unknown enemy
// visual IDs use the fallback artwork without a player-facing label. Player and
// allied actors may use their sealed avatarImage.
const FONT_RESOURCE_WORD: Record<string, string> = { hp: "HP", chakra: "chakra", stamina: "stamina" };
function objectLabel(o: TowerBoardObject): string {
    if (o.kind === "shrine") return `${o.label ?? "Battle Shrine"}: your whole team deals +${o.percent}% damage while a living ally stands here (capped; enraged bosses gain nothing)`;
    return `${o.label ?? "Font"}: whoever ends the round standing here restores ${o.percent}% ${FONT_RESOURCE_WORD[o.resource] ?? o.resource} (up to ${o.cap})`;
}
// Boss portrait for a spire floor (reuses the enemy sprite atlas, keyed by boss key).
const SPIRE_BOSS_MECHANIC_FLAVOR: Record<string, string> = {
    bulwark: "hardens its guard!", regen: "digs in and knits its wounds!",
    summon: "calls reinforcements!", enrage: "swells with fury!",
};

type TowerPhaseBanner = { key: string; title: string; instruction: string };

function buildTowerPhaseBanner(session: TowerSession, boss: TowerActor | undefined, spireMechanic?: string, spireName?: string): TowerPhaseBanner | null {
    if (!boss) return null;
    const mechanic = String(boss.character.mechanic ?? spireMechanic ?? "");
    const name = boss.name || spireName || "Boss";
    const latestGate = session.phaseState.triggeredPhases.at(-1);
    const instructions: string[] = [];
    const livingGuards = session.actors.filter(actor => actor.side === "enemy" && actor.id !== boss.id && actor.hp > 0).length;
    const addsRemaining = Math.max(0, Number(session.objectiveState.addsRemaining ?? livingGuards));

    if (mechanic === "summon" || session.objectiveState.bossUnlocked === false) {
        instructions.push(session.objectiveState.bossUnlocked === false
            ? `Eliminate ${addsRemaining || "the"} reinforcement${addsRemaining === 1 ? "" : "s"} to break the boss barrier.`
            : "Reinforcements have entered the arena. Thin them out before they overwhelm the squad.");
    }
    if (boss.shield > 0) instructions.push(`Aegis raised (${Math.round(boss.shield)} shield): break it before committing burst damage.`);
    else if (boss.character.aegis) instructions.push("Aegis forms at each health phase. Break each shield before committing burst damage.");
    if (mechanic === "enrage") instructions.push("Its damage is up, so protect the weakest ally and finish this phase quickly.");
    if (mechanic === "regen") instructions.push("It keeps regenerating. Focus your attacks to outpace its end-of-round healing.");
    if (mechanic === "bulwark") instructions.push(livingGuards > 0
        ? `Bulwark is active. Defeat ${livingGuards} guard${livingGuards === 1 ? "" : "s"} to remove its damage reduction.`
        : "Bulwark is active. Coordinate burst damage while its guard is exposed.");
    if (Number(boss.character.phasePillars ?? 0) > 0) instructions.push("The arena has changed shape. Recheck safe routes and telegraphed tiles.");
    if (instructions.length === 0) instructions.push("Reposition and recheck hazards before committing the next action.");

    const spireFlavor = spireMechanic ? SPIRE_BOSS_MECHANIC_FLAVOR[spireMechanic] : undefined;
    return {
        key: `${session.runId}:${session.phaseState.triggeredPhases.length}:${latestGate ?? "phase"}`,
        title: spireFlavor ? `${spireName || name} ${spireFlavor}` : `${name} changes the fight`,
        instruction: `${latestGate != null ? `${latestGate}% gate · ` : ""}${instructions.slice(0, 3).join(" ")}`,
    };
}

// Wide top-down battlefield floors, one per biome (swap any file in
// src/assets/towers/battlefield/<biome>-v1.webp; prompts live beside the art).
const TOWER_FLOOR: Record<string, string> = {
    forest: arenaFloorForest, central: arenaFloorCentral, shadow: arenaFloorShadow,
    snow: arenaFloorSnow, volcano: arenaFloorVolcano,
};

export function BattleTowerFight({
    character,
    onVersionedCharacter,
    sharedImages,
    hostLoadout,
    runId,
    initialSession,
    onExit,
    onLeaveActive,
    onContinue,
    onRecordBattle,
    onRunResolved,
    settleFn = initialSession.worldBossEvent ? settleWorldBossEvent : undefined,
    settleOnAnyDone = !!initialSession.worldBossEvent,
    actionFn,
    actionRetryFn,
    stateFn = fetchTowerState,
    storyTheme,
    variant = initialSession.worldBossEvent ? "world-boss" : "tower",
    pvpContextLabel = 'Team Arena',
    teamPvpConsumables = false,
    enemyAvatarOverride = initialSession.worldBossEvent ? (worldBossDefinitionForVisual(String(initialSession.actors.find(actor => actor.id === initialSession.phaseState.bossId)?.character.visual ?? ""))?.keyArt ?? worldBossDefinition(initialSession.worldBossEvent.bossId).keyArt) : undefined,
    worldBossReturnLabel = "Return to World Boss event",
    renderResult,
    resumeFrom,
}: {
    /** A host that is not the Battle Towers names where a left fight is resumed. */
    resumeFrom?: string;
    character: Character;
    onVersionedCharacter?: VersionedCharacterCommit;
    sharedImages?: Record<string, string>;
    hostLoadout?: TowerHostLoadout;
    runId: string;
    initialSession: TowerSession;
    onExit: () => void;
    /** Leave an active or unsettled view while retaining its recovery breadcrumb.
     * This must not clear the run or mark its rewards as settled. */
    onLeaveActive?: () => void;
    onContinue?: () => void;
    onRecordBattle?: (entry: BattleHistoryEntry) => void;
    onRunResolved?: (runId: string) => void;
    // Optional settle override — the Clan Boss and roaming world boss reuse this
    // fight screen but bank event-specific contribution instead of Tower rewards.
    // When set, the Tower rewards panel is skipped.
    settleFn?: (runId: string, playerName: string) => Promise<unknown>;
    // Some modes settle on ANY resolution: boss events bank partial contribution,
    // and story towers finalize server-recorded consumable/throwable spends on wipes.
    settleOnAnyDone?: boolean;
    // Optional action-sender override — the Anbu Vault Infiltration reuses this
    // whole fight screen but submits moves to its own route
    // (api/village/hush-infiltration action:'act') instead of /api/towers/action.
    // Same request/response shape (the server runs the shared tower engine).
    actionFn?: typeof submitTowerAction;
    /** Retry-aware transport for modes that require the current optimistic revision. */
    actionRetryFn?: (runId: string, playerName: string, action: TowerActionInput, expectedVersion?: number) => Promise<TowerActionResponse>;
    // Test/dev harness seam. Production defaults to the authoritative Tower state route.
    stateFn?: typeof fetchTowerState;
    // Story-boss presentation (display-only — never touches stats or rewards):
    // chapter backdrop art, a chapter label, and boss "barks" spoken at fight
    // start and as the boss's HP falls. See lib/story-fight-theme.ts.
    storyTheme?: StoryFightTheme;
    variant?: "tower" | "team-pvp" | "hunt" | "caravan-ambush" | "world-boss" | "clan-boss" | "story-trial" | "narrative-group";
    renderResult?: ComponentProps<typeof MissionArenaFight>['renderResult'];
    pvpContextLabel?: string;
    /** A team-pvp match that sealed a consumable kit (ranked 2v2, Clan War 2v2)
     *  shows its thrown ammunition and items; the open Team Arena keeps them hidden. */
    teamPvpConsumables?: boolean;
    /** Hunt encounters show the creature's own artwork instead of a Tower warden.
     *  A world boss raid uses it only as the result card's backdrop: its boss and
     *  guards each resolve their own art from `character.visual`. */
    enemyAvatarOverride?: string;
    /** Map-launched raids return to their queue popup; hub raids return to the event. */
    worldBossReturnLabel?: string;
}) {
    const isTeamPvp = variant === "team-pvp";
    const isPractice = initialSession.towerId === "weekly-practice";
    const isHunt = variant === "hunt";
    const isNarrativeGroup = variant === 'narrative-group';
    const isStoryTrial = variant === "story-trial" || isNarrativeGroup;
    const isWorldBoss = variant === "world-boss";
    const worldBossHealthLabel = initialSession.worldBossEvent?.bossId ? "Shared boss health" : "Saved raid health";
    const isCaravanAmbush = variant === "caravan-ambush";
    const [session, setSession] = useState<TowerSession>(initialSession);
    const clanBossResult = clanBossAssaultResult(session, variant);
    const isClanBoss = clanBossResult !== null;
    // A Story/Spire run with one human fighter can be forfeited (the server
    // refuses any other kind). Leaving the view alone kept the account lease
    // for up to thirty minutes, with every other battle refused meanwhile.
    // Reserved floors (9001+: clan boss, clan finales) are never forfeited.
    const isSoloTowerRun = (variant === undefined || variant === "tower") && !isClanBoss && session.floor < 9001
        && session.actors.filter(a => a.side === "squad" && a.ai === false).length === 1;
    const displayLog = isClanBoss ? session.log.map(line => clanBossOutcomeLog(line, session.floor)) : session.log;
    const battleTabs = useBattleTabs(session.log.length);
    const combatFloor = session.sealedCatalogFloor ?? session.encounterFloor;
    const [mode, setMode] = useState<Mode>("idle");
    const [selJutsu, setSelJutsu] = useState<JutsuLike | null>(null);
    const [selWeaponId, setSelWeaponId] = useState<string>("");
    // The clan spirit armed for the summon (null: the summon calls the pet).
    const [selSpiritId, setSelSpiritId] = useState<string | null>(null);
    const [inspectedLoadout, setInspectedLoadout] = useState<{ kind: "jutsu" | "weapon"; id: string } | null>(null);
    const [inspectedEnemyId, setInspectedEnemyId] = useState<string | null>(null);
    const [actorInspection, setActorInspection] = useState<{ id: string; triggerId: string } | null>(null);
    const [inlineInspection, setInlineInspection] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 980px)").matches);
    useEffect(() => {
        const media = window.matchMedia("(min-width: 980px)");
        const update = (event: MediaQueryListEvent) => setInlineInspection(event.matches);
        media.addEventListener("change", update);
        return () => media.removeEventListener("change", update);
    }, []);
    const [hoveredTile, setHoveredTile] = useState<number | null>(null);
    // Enemy the cursor is over — centres the AOE Burst splash preview on desktop.
    const [hoverEnemyPos, setHoverEnemyPos] = useState<number | null>(null);
    const [actionFeedback, setActionFeedback] = useState<ActionFeedback>({ phase: "idle" });
    const busy = actionFeedback.phase === "submitting";
    const reject = actionFeedback.phase === "error" ? actionFeedback.message : null;
    const [settlement, setSettlement] = useState<SettlementState>({ phase: "idle", response: null, message: null, attempts: 0 });
    const clanReceipt = clanBossReceiptResult(settlement.customResult);
    const worldBossResult = worldBossRaidResult(session.winner, settlement.worldBossReceipt);
    const settlementPromiseRef = useRef<Promise<void> | null>(null);
    const mountedRef = useRef(true);
    const actionInFlightRef = useRef(false);
    const [realtimeConnected, setRealtimeConnected] = useState(() => isRealtimeConnected());
    const initialTowerMilestonesRef = useRef(new Set(character.battleTowerMilestones ?? []));
    const introDialogRef = useRef<HTMLDivElement | null>(null);
    const introPrimaryRef = useRef<HTMLButtonElement | null>(null);
    const resultDialogRef = useRef<HTMLDivElement | null>(null);
    const resultPrimaryRef = useRef<HTMLButtonElement | null>(null);

    useEffect(() => {
        mountedRef.current = true;
        return () => { mountedRef.current = false; };
    }, []);

    useEffect(() => {
        setRealtimeConnected(isRealtimeConnected());
        return onStatus(setRealtimeConnected);
    }, []);

    const me = character.name;
    // Actor ownership is sealed to the server's safeName slug. Mirror that canonical
    // transform while continuing to send the authenticated display name to APIs.
    const meSlug = towerPlayerSlug(me);
    const ownedByMe = (slug: string | null) => !!slug && towerPlayerSlug(slug) === meSlug;

    // ── Story presentation (display-only): the boss speaks its own authored VN
    // lines at fight start / 2⁄3 / 1⁄3 HP and its last words on the killing
    // blow; the mentor cuts in when the PLAYER is hurting; the last-stand
    // threshold adds a vignette + sting. One bubble at a time, ~6s.
    const [bark, setBark] = useState<{ name: string; text: string; side: "boss" | "ally" } | null>(null);
    const barkStageRef = useRef(0);
    const allyStageRef = useRef(0);
    const barkTimerRef = useRef(0);
    const stingRef = useRef({ opened: false, finalPhase: false, victory: false });
    const storyBoss = storyTheme
        ? session.actors.find((a) => a.side !== "squad" && (a.character as { boss?: boolean } | undefined)?.boss)
            ?? session.actors.find((a) => a.side !== "squad")
        : undefined;
    const storyBossHpFrac = isStoryTrial
        ? session.actors.filter(actor => actor.side === 'enemy').reduce((sum, actor) => sum + Math.max(0, actor.hp), 0)
            / Math.max(1, session.actors.filter(actor => actor.side === 'enemy').reduce((sum, actor) => sum + actor.maxHp, 0))
        : storyBoss ? Math.max(0, storyBoss.hp) / Math.max(1, storyBoss.maxHp) : 1;
    const storySelf = storyTheme ? session.actors.find((a) => a.side === "squad" && ownedByMe(a.ownerSlug)) : undefined;
    const storySelfHpFrac = storySelf ? Math.max(0, storySelf.hp) / Math.max(1, storySelf.maxHp) : 1;
    const storyDone = session.status === "done";
    useEffect(() => {
        if (storyDone) onRunResolved?.(runId);
    }, [storyDone, onRunResolved, runId]);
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
        const bossName = storyTheme.bossName || storyBoss?.name || "???";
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
    }, [storyTheme, storyBossHpFrac, storySelfHpFrac, storyDone, session.winner, storyBoss?.name]);
    useEffect(() => {
        if (storyFinalPhase && !stingRef.current.finalPhase) {
            stingRef.current.finalPhase = true;
            playStoryFinalPhaseSting();
        }
    }, [storyFinalPhase]);
    useEffect(() => () => window.clearTimeout(barkTimerRef.current), []);

    const w = session.map.width, h = session.map.height;
    const layer = useMemo(() => towerLayerSize(w, h), [w, h]);

    // ── Server-authored combat VFX ───────────────────────────────────────────
    // The engine replaces session.vfx wholesale per resolved action / DoT tick
    // and bumps vfxSeq (api/towers/_engine.ts). Draw a batch once per bump;
    // re-polling the same session must not replay it. Cosmetic only — nothing
    // here is read back as combat authority.
    const liteFx = useMemo(() => prefersLiteCombatFx() || prefersReducedMotion(), []);
    const initialHonorsRef = useRef(character.battleTowerRecords?.honors ?? {});
    const [combatVfx, setCombatVfx] = useState<TowerCombatVfx[]>([]);
    const [impactCues, setImpactCues] = useState<TowerImpactCue[]>([]);
    const [resultReady, setResultReady] = useState(initialSession.status === "done");
    const towerCastRef = useRef<{ seq?: number; flight?: CastFlight } | null>(null);
    const [impactFloaters, setImpactFloaters] = useState<TowerImpactFloater[]>([]);
    const [actionFocusTile, setActionFocusTile] = useState<number | null>(null);
    const lastVfxSeqRef = useRef<number | undefined>(undefined);
    const hasObservedVfxRef = useRef(false);
    const presentationTimersRef = useRef<number[]>([]);
    const { holdHealth, visibleHp } = useImpactHealth(session.runId);
    // The submitted action also carries status labels. Hold those for
    // the same contact frame as a teammate's or an opponent's damage.
    const gridLayerRef = useRef<HTMLDivElement | null>(null);
    const previousActorsRef = useRef(initialSession.actors);
    const previousActiveIdRef = useRef<string | undefined>(initialSession.turnQueue[initialSession.activeIndex]);
    const reactedVersionRef = useRef<number | undefined>(initialSession.actionVersion);
    const reactedVfxRef = useRef(initialSession.vfxSeq);
    const submittedFloatersRef = useRef<{ version: number; floaters: TowerImpactFloater[] } | undefined>(undefined);
    // Fighters kept on the board for a beat after their HP hit zero, so the KO
    // sag can play before the actor unmounts. Never targetable.
    const [downedHold, setDownedHold] = useState<string[]>([]);

    const tileCenter = useCallback((pos: number) => {
        const { left, top } = towerHexPixel(pos, w);
        return { x: left + HEX_W / 2, y: top + HEX_H / 2 };
    }, [w]);

    useEffect(() => () => {
        for (const timer of presentationTimersRef.current) window.clearTimeout(timer);
        presentationTimersRef.current = [];
    }, []);

    // Same markup and class contract as PvP and solo PvE, so all three modes
    // share one stylesheet (.pvp-combat-vfx / .pvp-vfx-* in battle-skin.css).
    const renderCombatVfx = (fx: TowerCombatVfx) => {
        const footprint = (fx.spec.tiles ?? []).filter((tile) => tile >= 0 && tile < w * h);
        if (fx.bossBurst?.impactTiles.length) {
            return <TowerBossBurst key={fx.id} element={fx.bossBurst.element} source={tileCenter(fx.bossBurst.sourceTile)}
                footprint={footprint.map(tileCenter)} targets={fx.bossBurst.impactTiles.map(tileCenter)} lite={liteFx} />;
        }
        // A rule plate (soak circle, storm release) is one painting stretched over its whole area.
        const rule = TOWER_RULE_VFX[fx.art ?? ""];
        const tiles = fx.spec.persistent || rule ? footprint : footprint.slice(0, liteFx ? 7 : 14);
        const anchored = session.actors.find(a => a.id === fx.target);
        const centers = tiles.length
            ? tiles.map(tileCenter)
            : anchored
                ? [tileCenter(anchored.pos)]
                : [];
        if (!centers.length) return null;
        const avg = centers.reduce((acc, c) => ({ x: acc.x + c.x, y: acc.y + c.y }), { x: 0, y: 0 });
        const center = { x: avg.x / centers.length, y: avg.y / centers.length };
        const asset = rule ?? combatVfxAssetFor(fx.spec.key);
        let burstScale = fx.spec.intensity === "finisher" ? 1.1 : fx.spec.intensity === "heavy" ? 1 : 0.92;
        // Board units: the stylesheet sizes the box per screen, so it covers the same tiles on PC and phone.
        if (rule && centers.length > 1) burstScale = Math.min(4, Math.max(burstScale, Math.max(...centers.map(c => Math.abs(c.x - center.x))) / 26));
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
                {!rule && centers.length > 1 && centers.map((point, idx) => (
                    <span key={`${fx.id}-tile-${idx}`} className={`${baseClass} pvp-combat-vfx-tile`} style={styleFor(point, 0.72)}>
                        <i className="pvp-vfx-ring" />
                    </span>
                ))}
                <span className={`${baseClass} pvp-combat-vfx-burst`} style={styleFor(center, burstScale)}>
                    <i className="pvp-vfx-art">
                        <img className={`pvp-vfx-asset pvp-vfx-asset-${asset.plane}`} src={asset.url} alt="" draggable={false} />
                    </i>
                    {!rule && <>
                        <i className="pvp-vfx-ring" />
                        <i className="pvp-vfx-core" />
                        <i className="pvp-vfx-cut" />
                        {!liteFx && <i className="pvp-vfx-sparks" />}
                    </>}
                </span>
            </div>
        );
    };
    // Leave one hex of breathing room for tall boss sprites and edge labels.
    const { battlefieldCallbackRef, boardContainerSize, effectiveScale: fittedScale } = useBoardScale(layer.width + HEX_W, layer.height + HEX_H);
    const activeId = session.turnQueue[session.activeIndex];
    const activeActor = session.actors.find(a => a.id === activeId);
    // The sealed pet on the board (a clan spirit is a companion too, but not the pet).
    const summonedCompanion = session.actors.find(a => a.id === "companion-0" && a.hp > 0);
    const myTurn = session.status === "active" && !!activeActor && activeActor.ai === false && ownedByMe(activeActor.ownerSlug) && activeActor.hp > 0;
    // Keep the owned fighter and sealed loadout visible while allies/enemies act.
    // `activeAp` belongs to the current actor, but HP/resources/cooldowns belong to
    // this persistent actor and must not disappear between the player's turns.
    const myActor = session.actors.find(a => a.side === "squad" && ownedByMe(a.ownerSlug)) ?? null;
    const bossId = session.phaseState?.bossId;
    // A milestone boss's transformation: alternate art, aura, phase chip and cut-scene.
    // The cut-scene plays first; only then do the new portrait, sprite, aura and phase appear.
    const towerBossFormReveal = useBossFormReveal(session.runId, bossFormViewFor(session.bossForms, session.round, session.actors.find(a => a.id === bossId)?.hp));
    const towerBossForm = towerBossFormReveal.shown;
    const lockedBossId = session.objectiveState.bossUnlocked === false ? bossId : undefined;

    const renderedScale = fittedScale;
    const renderedBoardSize = useMemo(() => ({
        width: layer.width * renderedScale,
        height: layer.height * renderedScale,
    }), [layer.width, layer.height, renderedScale]);
    const focusBoardTile = useCallback((tile: number | null) => {
        if (tile == null || tile < 0 || tile >= w * h) return;
        setActionFocusTile(tile);
        const timer = window.setTimeout(() => setActionFocusTile(current => current === tile ? null : current), 1500);
        presentationTimersRef.current.push(timer);
    }, [w, h]);
    useLayoutEffect(() => {
        const previous = previousActorsRef.current;
        const previousActive = previousActiveIdRef.current;
        previousActorsRef.current = session.actors;
        previousActiveIdRef.current = session.turnQueue[session.activeIndex];
        const version = session.actionVersion;
        if (version === undefined || version === reactedVersionRef.current) return;
        reactedVersionRef.current = version;
        const freshPlates = session.vfxSeq !== reactedVfxRef.current ? session.vfx : undefined;
        reactedVfxRef.current = session.vfxSeq;
        const cues = towerImpactCues(previous, session.actors, session.phaseState.bossId);
        const before = new Map(previous.map(actor => [actor.id, actor]));
        const floaters: TowerImpactFloater[] = [];
        const reactions: Array<{ id: string; kind: NonNullable<ReturnType<typeof reactionForHit>>; from: number; to: number }> = [];
        const downed: string[] = [];
        const healthHits: CombatHitEvent[] = [];
        let firstStruck: TowerActor | null = null;
        for (const actor of session.actors) {
            const was = before.get(actor.id);
            if (!was) continue;
            const hits = diffCombatVitals(actor.id, was, actor);
            if (!actor.character?.companion) healthHits.push(...hits);
            const isDown = was.hp > 0 && actor.hp <= 0;
            if (isDown) downed.push(actor.id);
            let reacted = false;
            for (const hit of hits) {
                floaters.push({
                    id: `${version}-${actor.id}-${hit.kind}-${floaters.length}`,
                    tile: actor.pos,
                    label: hit.kind === "heal" ? `+${hit.amount} HP` : combatHitLabel(hit),
                    kind: hit.kind,
                });
                if (hit.kind === "damage" && !firstStruck) firstStruck = actor;
                const kind = reactionForHit(hit, { maxHp: actor.maxHp, down: isDown });
                if (!kind || (reacted && kind !== "ko")) continue;
                reacted = true;
                const striker = previousActive && previousActive !== actor.id ? before.get(previousActive) : undefined;
                reactions.push({ id: actor.id, kind, from: striker?.pos ?? actor.pos, to: actor.pos });
            }
            if (isDown && !reacted) reactions.push({ id: actor.id, kind: "ko", from: actor.pos, to: actor.pos });
        }
        // Rule plates and ward ticks alone do not imply a fresh swing.
        const burstPlate = freshPlates?.find(plate => plate.bossBurst);
        const burst = burstPlate?.bossBurst;
        const lead = burstPlate ?? freshPlates?.find(plate => !Object.hasOwn(TOWER_RULE_VFX, plate.key)
            && !/^(move|burn|poisonCloud|wound|absorb|reflect|ko)$/.test(plate.key));
        // A boss may have advanced during its AI turn. Prefer the new source
        // tile and the actual impact list over the previous player's turn.
        const striker = burst ? session.actors.find(actor => actor.pos === burst.sourceTile && actor.side === "enemy")
                ?? previous.find(actor => actor.pos === burst.sourceTile && actor.side === "enemy")
                ?? before.get(session.phaseState.bossId ?? "")
            : lead?.anchor === "caster" && lead.target ? before.get(lead.target)
            : previousActive ? before.get(previousActive) : undefined;
        const struck = (burst ? session.actors.find(a => a.side !== "enemy" && burst.impactTiles.includes(a.pos))
            : lead?.target && lead.anchor !== "caster" ? before.get(lead.target) : undefined) ?? firstStruck;
        const key = burst?.element.toLowerCase() ?? lead?.key;
        let delay = 0;
        let flight: CastFlight | undefined;
        if (striker && (lead || (!freshPlates?.length && firstStruck && firstStruck.id !== striker.id)
            || freshPlates?.some(plate => plate.key === "ko" && plate.target !== striker.id))) {
            const ground = !burst && (lead?.anchor === "tile" || lead?.anchor === "area");
            const aim = aimCast({
                key, from: burst?.sourceTile ?? striker.pos,
                to: !ground && lead?.anchor !== "caster" ? struck?.pos : undefined,
                ground: ground ? lead.tiles : burst && !struck ? burst.impactTiles : undefined,
                limit: lead?.persistent ? undefined : liteFx ? 7 : 14,
                capacity: w * h, center: tileCenter, distance: (a, b) => towerHexDistance(a, b, w),
            });
            const { point } = aim;
            const reduced = prefersReducedMotion();
            flight = reduced ? undefined : aim.flight;
            delay = reduced ? 0 : flight?.impact ?? ARENA_IMPACT_LAG_MS;
            const directed = !point && struck && struck.id !== striker.id && lead?.anchor !== "caster";
            playBattlefieldReaction(
                findBattlefieldActor(gridLayerRef.current, striker.id),
                directed && (!key || physicalStrike(key)) ? "lunge" : "cast",
                point ? reactionDirection(tileCenter(striker.pos), point)
                    : directed ? reactionDirection(tileCenter(striker.pos), tileCenter(struck.pos)) : undefined,
                { key, flight, burst: !!burst, point: directed ? tileCenter(struck.pos) : point,
                    target: directed ? findBattlefieldActor(gridLayerRef.current, struck.id) : undefined },
            );
        }
        towerCastRef.current = { seq: session.vfxSeq, flight };
        if (downed.length) {
            setDownedHold(current => [...current, ...downed]);
            const hold = 700 + (flight ? flight.impact - ARENA_IMPACT_LAG_MS : 0);
            const timer = window.setTimeout(() => setDownedHold(current => current.filter(id => !downed.includes(id))), hold);
            presentationTimersRef.current.push(timer);
        }
        const local = submittedFloatersRef.current;
        submittedFloatersRef.current = undefined;
        const release = delay ? holdHealth(healthHits) : undefined;
        const impact = () => {
            release?.();
            showImpactFloaters(local?.version === version ? local.floaters : floaters);
            if (cues.length) {
                // A finishing blow can also remove the entire escort. Let the
                // falls and damage figures show through one victory cue.
                const finalBlow = session.status === "done" && cues.find(cue => cue.kind === "boss");
                const visible = finalBlow ? [finalBlow] : cues;
                setImpactCues(visible);
                presentationTimersRef.current.push(window.setTimeout(() => {
                    setImpactCues(current => current === visible ? [] : current);
                }, 1250));
            }
            if (!liteFx && !prefersReducedMotion()) for (const reaction of reactions) {
                const anchor = findBattlefieldActor(gridLayerRef.current, reaction.id);
                anchor?.animate?.([{ filter: "brightness(1.8)" }, { filter: "brightness(1)" }], { duration: 240, easing: "ease-out" });
            }
            for (const reaction of reactions) {
                playBattlefieldReaction(
                    findBattlefieldActor(gridLayerRef.current, reaction.id),
                    reaction.kind,
                    burst ? reactionDirection(tileCenter(burst.sourceTile), tileCenter(reaction.to))
                        : reaction.from === reaction.to ? { x: 0, y: 1 } : reactionDirection(tileCenter(reaction.from), tileCenter(reaction.to)),
                    { key: freshPlates?.find(plate => plate.target === reaction.id)?.key ?? key, burst: !!burst },
                );
            }
        };
        if (delay || downed.length) presentationTimersRef.current.push(window.setTimeout(impact, delay));
        else impact();
        // Keyed on the server's version ALONE: actors get fresh identities on
        // every poll, and re-diffing an unchanged version must not replay a hit.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [session.actionVersion]);

    useEffect(() => {
        // Mounting mid-run (refresh, or joining a co-op fight already in
        // progress) must not replay whatever plate the session happens to hold.
        const watchedFromStart = hasObservedVfxRef.current;
        hasObservedVfxRef.current = true;
        const seq = session.vfxSeq;
        if (seq == null) return;
        const last = lastVfxSeqRef.current;
        lastVfxSeqRef.current = seq;
        if (seq === last) return;
        if (last === undefined && !watchedFromStart) return;

        const plates = session.vfx ?? [];
        if (!plates.length) return;
        const mapped = plates.map((plate, i) => ({
            id: `${plate.target ?? "tile"}-vfx-${seq}-${i}`,
            target: plate.target,
            art: plate.key,
            bossBurst: plate.bossBurst,
            spec: safeCombatVfxSpec({
                key: plate.key,
                target: plate.anchor,
                persistent: plate.persistent,
                tiles: plate.tiles,
                // A rule plate is read, not just felt: hold it like a 60 AP plate.
                ...(TOWER_RULE_VFX[plate.key] ? { durationMs: 1100 } : {}),
                ...(liteFx ? { maxParticles: 4 } : {}),
            }),
        }));
        // Collapse plates that would land on the same tile (a hit plus its
        // ward reaction, several DoTs ticking together). Mirrors PvP/solo PvE.
        const deduped = dedupeCombatVfx(mapped, (fx) => fx.bossBurst ? fx.id :
            combatVfxAnchorKey(fx.spec, session.actors.find(a => a.id === fx.target)?.pos ?? -1));
        // Keep the boss cast visible when round-end ticks fill the lite effect budget.
        deduped.sort((a, b) => Number(!!a.bossBurst) - Number(!!b.bossBurst));
        // The large boss path has its own travel animation. A flat plate
        // (including the Lite path) appears when the shot actually arrives.
        const pending = towerCastRef.current;
        const shot = pending?.seq === seq ? pending.flight : undefined;
        const travels = !liteFx && deduped.some(fx => fx.bossBurst);
        const delay = shot ? (travels ? shot.release : shot.impact) : 0;
        const show = () => {
            setCombatVfx((existing) => [...existing, ...deduped].slice(liteFx ? -6 : -14));
            const lifetime = Math.max(...deduped.map((fx) => fx.spec.durationMs), 900);
            // Not the effect's cleanup: the next batch re-runs this effect, and a
            // cleared removal stranded the previous plates in the DOM (invisible,
            // but each kept its GPU layer) until the slice cap pushed them out.
            // Unmount still clears every presentation timer.
            presentationTimersRef.current.push(window.setTimeout(() => {
                setCombatVfx((existing) => existing.filter((fx) => !deduped.some((added) => added.id === fx.id)));
            }, lifetime + 80));
        };
        if (delay) presentationTimersRef.current.push(window.setTimeout(show, delay));
        else show();
        // Keyed on vfxSeq ALONE: session.vfx/actors get fresh identities on every
        // poll, so listing them would replay the same plates on an idle board.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [session.vfxSeq]);

    useEffect(() => {
        if (session.status !== "done") return;
        // On Lite devices, give the last hit and the fall time to finish too.
        const impact = towerCastRef.current?.flight?.impact ?? ARENA_IMPACT_LAG_MS;
        const hold = prefersReducedMotion() ? 0 : 850 + impact - ARENA_IMPACT_LAG_MS;
        const timer = window.setTimeout(() => setResultReady(true), hold);
        return () => window.clearTimeout(timer);
    }, [session.status]);

    const showImpactFloaters = useCallback((floaters: TowerImpactFloater[]) => {
        if (!floaters.length) return;
        setImpactFloaters(floaters);
        const timer = window.setTimeout(() => {
            setImpactFloaters(current => current.filter(item => !floaters.some(shown => shown.id === item.id)));
        }, 1450);
        presentationTimersRef.current.push(timer);
    }, []);
    // ── Endless Spire theater — boss identity, intro nameplate, phase banners ────
    const spireTier = Number(session.ascensionTier ?? 0);
    const isSpire = spireTier > 0;
    const spireMeta = useMemo(() => (isSpire ? spireFloorMeta(spireTier) : null), [isSpire, spireTier]);
    const bossPortrait = spireMeta ? TOWER_SPIRE_PORTRAITS[spireMeta.boss.key] : undefined;

    // A fresh entry (round 1) into a spire floor gets a ~2.8s cinematic nameplate; a
    // refresh-resume mid-fight skips it (only shown when initialSession is round ≤ 1).
    const [showIntro, setShowIntro] = useState(() => isSpire && (initialSession.round ?? 1) <= 1 && initialSession.status === "active");
    const dismissIntro = useCallback(() => setShowIntro(false), []);
    const introOpen = showIntro && isSpire && spireMeta != null && session.status === "active";
    useTowerDialogFocus({
        open: introOpen,
        dialogRef: introDialogRef,
        primaryRef: introPrimaryRef,
        escapeAllowed: true,
        onEscape: dismissIntro,
    });
    useEffect(() => {
        if (!showIntro) return;
        const id = setTimeout(dismissIntro, 2800);
        return () => clearTimeout(id);
    }, [showIntro, dismissIntro]);

    // Phase-change banner — when the boss crosses an HP-gate (triggeredPhases grows), flash a
    // mechanic-flavored banner. Uses a ref so it fires once per crossing, not per re-render.
    const [phaseBanner, setPhaseBanner] = useState<TowerPhaseBanner | null>(null);
    const triggeredCountRef = useRef(session.phaseState?.triggeredPhases?.length ?? 0);
    const triggeredCount = session.phaseState?.triggeredPhases?.length ?? 0;
    const phaseBoss = bossId ? session.actors.find(actor => actor.id === bossId) : undefined;
    useEffect(() => {
        if (triggeredCount > triggeredCountRef.current) {
            setPhaseBanner(buildTowerPhaseBanner(session, phaseBoss, spireMeta?.boss.mechanic, spireMeta?.boss.name));
        }
        triggeredCountRef.current = triggeredCount;
    }, [triggeredCount, session, phaseBoss, spireMeta]);
    useEffect(() => {
        if (!phaseBanner) return;
        const id = setTimeout(() => setPhaseBanner(null), 4200);
        return () => clearTimeout(id);
    }, [phaseBanner]);

    // Whose turn is it? + the AFK countdown for a live player's turn.
    const activeIsLiveHuman = !!activeActor && activeActor.ai === false
        && (isTeamPvp || activeActor.side !== "enemy") && activeActor.hp > 0;
    const turnLabel = session.status !== "active" || !activeActor ? ""
        : myTurn ? "Your turn"
        : isTeamPvp && activeActor.ai === false ? `${activeActor.name}'s turn`
        : activeActor.side === "enemy" ? "Enemies acting…"
        : activeActor.ai === false ? `${activeActor.name}'s turn`
        : `${activeActor.name} acting…`;

    useEffect(() => {
        if (myTurn) return;
        setMode("idle");
        setSelJutsu(null);
        setSelWeaponId("");
        setHoverEnemyPos(null);
        setActionFeedback(current => current.phase === "submitting" ? current : { phase: "idle" });
    }, [myTurn, activeId]);


    // Reconnect: if mounted without a fresh session (or to recover), pull the latest once.
    useEffect(() => {
        if (initialSession.status === "active") return;
        const controller = new AbortController();
        stateFn(runId, me, controller.signal).then(next => {
            if (controller.signal.aborted) return;
            setSession(current => adoptTowerSession(current, next));
        }).catch(() => {});
        return () => controller.abort();
    }, [runId, me, initialSession.status, stateFn]);

    // Refresh the server-sealed actor/session when entering a run. The join route is
    // deliberately read-only and ignores this compatibility loadout; it never re-gears
    // the actor from client state. Best-effort and once per mount.
    useEffect(() => {
        if (!hostLoadout) return;
        let alive = true;
        joinTowerRun(runId, me, hostLoadout).then(next => {
            if (!alive || !next) return;
            setSession(current => adoptTowerSession(current, next));
        });
        return () => { alive = false; };
    }, [runId, me, hostLoadout]);

    // Reconcile on every authenticated socket revision hint, including during our turn:
    // another member's request can authoritatively auto-pass an idle local turn. HTTP
    // remains the authority and a bounded poll remains as the outage / dropped-event path.
    useEffect(() => {
        if (session.status !== "active") return;
        let alive = true;
        let inFlight = false;
        let refreshPending = false;
        const controller = new AbortController();
        const poll = () => {
            if (!alive) return;
            if (inFlight) {
                refreshPending = true;
                return;
            }
            refreshPending = false;
            inFlight = true;
            stateFn(runId, me, controller.signal).then(next => {
                if (!alive) return;
                setSession(current => adoptTowerSession(current, next));
            }).catch(() => {
                // The bounded poll retries after a transient read failure.
            }).finally(() => {
                inFlight = false;
                if (alive && refreshPending) queueMicrotask(poll);
            });
        };
        void poll();
        const stopPush = onTowerKick(kick => {
            const matchesFight = isTeamPvp
                ? kick.channel === "pvp" && kick.matchId === runId
                : kick.channel === "session" && kick.runId === runId;
            if (kick.channel === "reconcile" || matchesFight) poll();
        });
        const stopFallback = visiblePoll(poll, realtimeConnected ? 20_000 : 2_500, 0.08);
        return () => { alive = false; controller.abort(); stopPush(); stopFallback(); };
    }, [session.status, runId, me, stateFn, realtimeConnected, isTeamPvp]);

    // Auto-settle once the fight resolves. Tower rewards pay only on a squad
    // clear, but the server can still finalize spent consumables on a wipe.
    const performSettlement = useCallback(() => {
        if (settlementPromiseRef.current) return settlementPromiseRef.current;
        setSettlement(current => ({ ...current, phase: "pending", message: null, attempts: current.attempts + 1 }));
        const request = (async () => {
            try {
                if (settleFn) {
                    const response = await withTowerRequestDeadline(() => settleFn(runId, me));
                    if (isClanBoss) {
                        const error = clanBossSettlementError(response);
                        if (error) throw new Error(error);
                    }
                    const mutation = (response ?? {}) as { character?: Character; _saveVersion?: unknown; gearDrop?: { itemId?: string }; purse?: { ryo?: number; reason?: string }; settled?: boolean; bankedDamage?: number; hpRemaining?: number };
                    if (isWorldBoss && (mutation.settled !== true || !Number.isFinite(mutation.hpRemaining) || !Number.isFinite(mutation.bankedDamage))) {
                        throw new Error("The server did not confirm your world boss contribution. Retry settlement.");
                    }
                    // Adopt the paid character even if this screen closed while the request
                    // was in flight: the commit is account and version checked by the App, and
                    // the rewards (and any gear drop) are already paid on the server.
                    if (mutation.character) onVersionedCharacter?.(mutation.character, mutation._saveVersion);
                    if (!mountedRef.current) return;
                    // A custom settle (the Clan Boss) has no per floor receipt, so name its gear piece here.
                    setSettlement(current => ({ ...current, phase: "settled", message: null, customResult: response, gearLine: gearDropRewardLine(mutation.gearDrop?.itemId),
                        purseLine: activityPurseLine(mutation.purse),
                        worldBossReceipt: isWorldBoss ? { bankedDamage: mutation.bankedDamage!, hpRemaining: mutation.hpRemaining! } : undefined,
                    }));
                    return;
                }
                const response = await settleTowerRun(runId, me);
                // Same rule as above: a reply that lands after the screen closed is still adopted.
                if (response.character) onVersionedCharacter?.(response.character, response._saveVersion);
                if (!mountedRef.current) return;
                if (!isStableTowerSettlement(response)) {
                    setSettlement(current => ({
                        ...current,
                        phase: "error",
                        response,
                        message: settlementRetryMessage(response, meSlug),
                    }));
                    return;
                }
                setSettlement(current => ({ ...current, phase: "settled", response, message: null }));
            } catch (error) {
                if (!mountedRef.current) return;
                setSettlement(current => ({
                    ...current,
                    phase: "error",
                    message: String((error as Error)?.message || "Your result could not be confirmed."),
                }));
            }
        })();
        settlementPromiseRef.current = request;
        void request.finally(() => {
            if (settlementPromiseRef.current === request) settlementPromiseRef.current = null;
        });
        return request;
    }, [runId, me, meSlug, settleFn, onVersionedCharacter, isWorldBoss, isClanBoss]);

    const shouldSettle = session.status === "done" && (settleOnAnyDone || session.winner === "squad");
    useEffect(() => {
        if (shouldSettle && settlement.phase === "idle") void performSettlement();
    }, [shouldSettle, settlement.phase, performSettlement]);
    const resultCanExit = !shouldSettle || settlement.phase === "settled";
    const exitResult = useCallback(() => {
        if (resultCanExit) onExit();
    }, [resultCanExit, onExit]);
    const leaveUnsettled = onLeaveActive ? async () => {
        if (await gameConfirm("Leave this result and recover it later? Your result is not confirmed yet. Your run stays saved; reopen this encounter to try again.")) {
            onLeaveActive();
        }
    } : undefined;
    // Both result frames share the same save/exit boundary and primary focus.
    const settlementNotice = <SettlementStatusNotice state={settlement} required={shouldSettle} onRetry={() => void performSettlement()} onLeave={leaveUnsettled} primaryRef={!resultCanExit ? resultPrimaryRef : undefined} />;
    const completionActions = (returnLabel: string) => (
        <div className="tower-completion-actions">
            {onContinue && <button type="button" className="tower-plan-next" disabled={!resultCanExit} onClick={() => { if (resultCanExit) onContinue(); }}>Plan next floor</button>}
            <button ref={resultCanExit ? resultPrimaryRef : undefined} className="tower-completion-return" onClick={exitResult}
                aria-disabled={!resultCanExit} disabled={!resultCanExit}
                title={!resultCanExit ? "Wait for your result to save before leaving so it stays recoverable." : undefined}>
                {returnLabel}
            </button>
        </div>
    );
    const towerRecordReceipts = <>
        {!isTeamPvp && settlement.phase === "settled" && <TowerPersonalBestReceipt comparison={settlement.response?.personalBest} />}
        {!isTeamPvp && settlement.response?.character && TOWER_HONORS.filter(honor => settlement.response!.character!.battleTowerRecords?.honors[honor.id] && !initialHonorsRef.current[honor.id]).map(honor => <p key={honor.id} className="tower-result-milestone-receipt">Achievement earned: {honor.name}</p>)}
    </>;
    useTowerDialogFocus({
        open: session.status === "done" && resultReady && !renderResult,
        dialogRef: resultDialogRef,
        primaryRef: resultPrimaryRef,
        escapeAllowed: resultCanExit,
        onEscape: exitResult,
        focusRevision: settlement.phase,
    });

    // Reflection log (display-only): record the floor once it resolves (win OR
    // loss) so it shows on Profile → Battles. The squad log names many fighters,
    // so buildActionsFromTowerLog colors each line by side (ally = blue, enemy =
    // red). De-duped by runId, so a refresh on the result screen re-records
    // harmlessly.
    const recordedRef = useRef(false);
    useEffect(() => {
        if (session.status !== "done" || recordedRef.current || !onRecordBattle) return;
        recordedRef.current = true;
        const allyNames = session.actors.filter(a => a.side === "squad" || a.side === "npc").map(a => a.name);
        const enemyNames = session.actors.filter(a => a.side === "enemy").map(a => a.name);
        const boss = session.actors.find(a => a.id === session.phaseState?.bossId);
        const outcome = aiFightHistoryOutcome(session.winner, session.terminalReason);
        onRecordBattle(makeBattleEntry({
            id: `tower-${runId}`,
            ts: Date.now(),
            mode: isPractice ? "Weekly practice" : isClanBoss ? 'Clan Boss Assault' : isStoryTrial ? 'Story encounter' : isCaravanAmbush ? "Caravan ambush" : isWorldBoss ? "World Boss Raid" : isHunt ? "World Encounter" : "Tower",
            opponent: boss?.name ?? enemyNames[0] ?? "Tower enemies",
            outcome,
            rounds: session.round ?? 1,
            self: me,
            actions: buildActionsFromTowerLog(displayLog, allyNames, enemyNames),
        }));
        // Fire once when the floor resolves; the recordedRef guard makes extra
        // session updates no-ops, so we intentionally don't list every field.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [session.status, session.winner]);

    // Full equipped kit (weapons + consumables) from the sealed loadout → action cards.
    // Classify by the CANONICAL equipment slot (equipSlotForItem, the same helper PvP/PvE use)
    // so ARMOR (body/head/legs/feet/waist) and GLOVES never leak into the action bar and a glove
    // on the hand slot isn't mistaken for a weapon. Weapons = hand/thrown; consumables = the
    // spent-on-use combat items + potion (NOT thrown — it's a weapon; NOT any worn slot).
    const loadout = useMemo(() => {
        const slotOf = (it: ItemLike): string => equipSlotForItem({ slot: (it.slot ?? "") as never, name: it.name ?? "", weaponEp: it.weaponEp });
        const items = (Array.isArray(myActor?.character?.pvpItems) ? myActor!.character.pvpItems : []) as ItemLike[];
        const equippedIds = new Set(Object.values((myActor?.character?.equipment ?? {}) as Record<string, string | undefined>).filter(Boolean) as string[]);
        const charges = (myActor?.itemCharges ?? {}) as Record<string, number>;
        const cooldowns = (myActor?.cooldowns ?? {}) as Record<string, number>;
        const equipped = items.filter(it => it.id && equippedIds.has(it.id));
        const CONSUMABLE = new Set(["item", "item1", "item2", "item3", "potion"]);
        // Server keys these 'weapon:<id>'/'item:<id>' (api/towers/_engine.ts) so a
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
    }, [myActor]);
    const { weapons: myWeapons, consumables: myConsumables } = loadout;
    const teamPvpGearLocked = isTeamPvp && !teamPvpConsumables;
    const actionWeapons = teamPvpGearLocked ? myWeapons.filter(({ thrown }) => !thrown) : myWeapons;
    const actionConsumables = teamPvpGearLocked ? [] : myConsumables;
    const arenaSuppressedGear = teamPvpGearLocked && (actionWeapons.length !== myWeapons.length || myConsumables.length > 0);
    const myChakra = myActor?.chakra ?? 0;
    const myStamina = myActor?.stamina ?? 0;
    const healCd = Number(myActor?.cooldowns?.basicHeal ?? 0);
    const clearCd = Number(myActor?.cooldowns?.clear ?? 0);
    const cleanseCd = Number(myActor?.cooldowns?.cleanse ?? 0);
    // Mirror the ordinary PvP/PvE Lag-then-Overclock contract for every paid action.
    const adjustedActionAp = (base: number) => adjustedCombatApCost(myActor?.statuses, base, session.round);
    const attackAp = adjustedActionAp(40);
    const moveAp = adjustedActionAp(30);
    const utilityAp = adjustedActionAp(60);
    // The Catacombs: a Pet Tamer's own pet is sealed on their fighter, and a Healer's Basic Heal reaches teammates.
    const petSeal = session.pendingCompanion ?? catacombsPetSeal(myActor?.character);
    const catacombsHealer = (myActor?.character as Record<string, unknown> | undefined)?.catacombsHealer === true;
    const summonAp = sealedPetSummonApCost(petSeal, myActor?.character);
    const disruptAp = adjustedActionAp(TOWER_DISRUPT_AP);
    const nearbyPylon = session.towerTactics && myActor ? session.map.features?.find(feature => feature.kind === "pylon" && feature.tiles[0] != null && !session.towerTactics!.disruptedPylons.includes(feature.tiles[0]) && towerHexDistance(myActor.pos, feature.tiles[0], w) <= 1) : undefined;
    // The weapon currently armed for targeting (when in weapon mode).
    const armedWeapon = mode === "weapon" ? myWeapons.find(w => w.item.id === selWeaponId) : undefined;
    const weaponRange = armedWeapon?.range ?? 1;

    // Valid target/move sets for the current mode.
    const myPos = myActor?.pos ?? -1;
    const barrierTiles = useMemo(
        () => activeBarrierTilesForDisplay(
            session.actors.flatMap(actor => actor.statuses),
            session.round,
            w * h,
            "tower-grid:",
        ),
        [session.actors, session.round, w, h],
    );
    const impassableTiles = useMemo(
        () => new Set([...session.map.blockedTiles, ...barrierTiles]),
        [session.map.blockedTiles, barrierTiles],
    );
    const enemiesInRange = useMemo(() => {
        if (!myActor) return new Set<string>();
        const out = new Set<string>();
        // Clear and jutsu/weapon use their reach; other attacks are melee.
        const range = mode === "clear" ? BASIC_CLEAR_RANGE : mode === "jutsu" ? Math.max(1, Number(selJutsu?.range ?? 1)) : mode === "weapon" ? weaponRange : 1;
        for (const a of session.actors) {
            if (a.hp <= 0 || a.side !== "enemy") continue;
            if (a.id === lockedBossId) continue;
            if (towerHexDistance(myPos, a.pos, w) <= range) out.add(a.id);
        }
        return out;
    }, [myActor, mode, selJutsu, weaponRange, session.actors, lockedBossId, myPos, w]);
    // Teammates (not pets) a heal or shield jutsu or a Guard can reach. PvE party fights only.
    const teammates = !myActor || isTeamPvp ? [] : session.actors.filter(a => a.hp > 0 && a.side === myActor.side && a.id !== myActor.id && a.character?.companion !== true);
    const guardable = teammates.filter(a => towerHexDistance(myPos, a.pos, w) <= 1 && !session.actors.some(g => g.guarding === a.id && g.id !== myActor?.id));
    // Clan spirits (Summoning Contract): one pet or spirit per player on the board.
    const spiritState = isTeamPvp ? null : clanSpiritState(session.actors, myActor, session.activeAp);
    const mySummon = spiritState?.onField;
    // Uses left of the worn clan scroll (Binding Circle casts or spirit calls).
    const scrollUses = clanScrollCharges(myActor);
    const spiritReason = !spiritState?.granted ? null
        : spiritState.out ? SCROLL_OUT
        : spiritState.called ? "You have called your spirit this fight."
        : mySummon ? `${mySummon.name} is already at your side.`
        : !spiritState.usable ? `Needs ${CLAN_SPIRIT_SUMMON_AP} AP.` : null;

    const moveTiles = useMemo(() => {
        if (mode !== "move" || !myActor) return new Set<number>();
        const occupied = new Set(session.actors.filter(a => a.hp > 0).map(a => a.pos));
        return new Set(towerNeighbors(myPos, w, h).filter(t => !occupied.has(t) && !impassableTiles.has(t)));
    }, [mode, myActor, session.actors, impassableTiles, myPos, w, h]);

    // Dash: any open, unoccupied tile within 3 hexes.
    const dashTiles = useMemo(() => {
        if (mode !== "dash" || !myActor) return new Set<number>();
        const occupied = new Set(session.actors.filter(a => a.hp > 0).map(a => a.pos));
        return new Set([...towerTilesInRange(myPos, 3, w, h)].filter(t => t !== myPos && !occupied.has(t) && !impassableTiles.has(t)));
    }, [mode, myActor, session.actors, impassableTiles, myPos, w, h]);

    // Reach highlight for a ranged action: jutsu range, or the equipped weapon's range.
    const jutsuRangeTiles = useMemo(() => {
        if (!myActor) return new Set<number>();
        if (mode === "jutsu") {
            const inRange = towerTilesInRange(myPos, Math.max(1, Number(selJutsu?.range ?? 1)), w, h);
            // Movement jutsu: valid destinations are OPEN tiles only (exclude self / occupants /
            // blocked) — clicking an occupied tile would just bounce server-side.
            if (isMoveJutsu(selJutsu)) {
                const occupied = new Set(session.actors.filter(a => a.hp > 0).map(a => a.pos));
                return new Set([...inRange].filter(t => t !== myPos && !occupied.has(t) && !impassableTiles.has(t)));
            }
            return inRange;
        }
        if (mode === "weapon") return towerTilesInRange(myPos, weaponRange, w, h);
        return new Set<number>();
    }, [mode, myActor, selJutsu, weaponRange, myPos, w, h, session.actors, impassableTiles]);
    // The instant zone is centered on the caster. Clicking a legal tile only
    // confirms the cast, so the entire effect footprint is visible when armed.
    const instantGroundPreviewTiles = mode === "jutsu" && isInstantGroundEffect(selJutsu)
        ? jutsuRangeTiles : new Set<number>();

    // AOE Burst splash footprint — the target-centred radius-1 blast (target tile + its
    // 6 touching hexes) that resolveHit → applyAoeSplash applies server-side. Centres on
    // the hovered enemy (desktop); with no hover (mobile / no cursor) it shows the footprint
    // around EVERY in-range enemy so the jutsu always reads as an area hit, never single-target.
    const aoeBurstTiles = useMemo(() => {
        const out = new Set<number>();
        if (mode === "jutsu" && isMoveJutsu(selJutsu)) {
            if (String(selJutsu?.method ?? "SINGLE").toUpperCase() !== "AOE_CIRCLE"
                || hoveredTile == null || !jutsuRangeTiles.has(hoveredTile)) return out;
            for (const tile of towerNeighbors(hoveredTile, w, h)) out.add(tile);
            return out;
        }
        if (mode !== "jutsu" || !isBurstJutsu(selJutsu)) return out;
        const hovered = hoverEnemyPos != null && session.actors.some(a => a.hp > 0 && a.side === "enemy" && a.pos === hoverEnemyPos && enemiesInRange.has(a.id));
        const centres = hovered
            ? [hoverEnemyPos!]
            : session.actors.filter(a => a.hp > 0 && a.side === "enemy" && enemiesInRange.has(a.id)).map(a => a.pos);
        for (const c of centres) { out.add(c); for (const n of towerNeighbors(c, w, h)) out.add(n); }
        return out;
    }, [mode, selJutsu, hoveredTile, jutsuRangeTiles, hoverEnemyPos, session.actors, enemiesInRange, w, h]);

    // First feature occupying each tile (for tinting + markers).
    const featureByTile = useMemo(() => {
        const m = new Map<number, TowerFeature>();
        for (const f of session.map.features ?? []) for (const t of f.tiles) if (!m.has(t)) m.set(t, f);
        return m;
    }, [session.map.features]);
    const boardObjectByTile = useMemo(() => {
        const objects = new Map<number, TowerBoardObject>();
        for (const object of session.map.boardObjects ?? []) for (const tile of object.tiles ?? []) if (!objects.has(tile)) objects.set(tile, object);
        return objects;
    }, [session.map.boardObjects]);
    const dynamicHazardByTile = useMemo(() => {
        const hazards = new Map<number, NonNullable<TowerSession["map"]["dynamicHazards"]>[number]>();
        for (const hazard of session.map.dynamicHazards ?? []) for (const tile of hazard.tiles ?? []) if (!hazards.has(tile)) hazards.set(tile, hazard);
        return hazards;
    }, [session.map.dynamicHazards]);

    // ── "Board attacks back" overlays — three DISTINCT danger reads ──────────────
    // violet = the boss's telegraphed strike (detonates at THIS round's end)
    // ember  = the closing ring (the arena collapsing inward; client mirror of the server)
    // crimson = the remaining spire hazard telegraph (everything else in nextRoundHazardTiles)
    // Squad strikes draw apart from the violet blast: a soak is ground to stand
    // on together (amber rune), a channel is power gathering under the boss.
    const liveStrike = session.bossStrike && session.bossStrike.round === session.round ? session.bossStrike : undefined;
    const soakStrike = liveStrike?.kind === "soak" ? liveStrike : undefined;
    const channelStrike = liveStrike?.kind === "channel" ? liveStrike : undefined;
    const strikeTiles = useMemo(() => {
        const st = session.bossStrike;
        return new Set<number>(st && st.round === session.round && st.kind !== "soak" && st.kind !== "channel" ? st.tiles : []);
    }, [session.bossStrike, session.round]);
    const soakTileList = soakStrike?.tiles ?? [];
    const soakTileSet = new Set(soakTileList);
    const channelBoss = channelStrike ? session.actors.find(a => a.id === session.phaseState.bossId && a.hp > 0) : undefined;
    // The gathering power spreads one ring around the boss so it reads past the sprite.
    const channelPos = channelBoss?.pos;
    const channelTileList = useMemo(() => channelPos == null ? [] : [channelPos, ...towerNeighbors(channelPos, w, h)].filter(t => !session.map.blockedTiles.includes(t)), [channelPos, session.map.blockedTiles, w, h]);
    const squadStrikeStatus = soakStrike
        ? { title: soakStrike.label, detail: `${session.actors.filter(a => a.side === "squad" && a.hp > 0 && soakTileSet.has(a.pos)).length}/${soakStrike.soakers ?? 1} in the circle` }
        : channelStrike && channelBoss
            ? { title: channelStrike.label, detail: `Break it: ${Math.min(channelStrike.breakHp ?? 0, Math.max(0, (channelStrike.hpAtPrime ?? 0) - channelBoss.hp - Math.max(0, channelBoss.shield)))}/${channelStrike.breakHp ?? 0} damage or a Stun` }
            : undefined;
    const ringTiles = useMemo(
        () => new Set<number>(towerClosingRingTiles(w, h, session.map.blockedTiles, session.map.closingRing, session.round)),
        [w, h, session.map.blockedTiles, session.map.closingRing, session.round],
    );
    const crimsonTiles = useMemo(
        () => (session.map.nextRoundHazardTiles ?? []).filter(t => !strikeTiles.has(t) && !ringTiles.has(t)),
        [session.map.nextRoundHazardTiles, strikeTiles, ringTiles],
    );
    const crimsonTileSet = useMemo(() => new Set(crimsonTiles), [crimsonTiles]);
    // Stable arrays for the memoized terrain zones (a fresh spread defeats the memo).
    const strikeTileList = useMemo(() => [...strikeTiles], [strikeTiles]);
    const ringTileList = useMemo(() => [...ringTiles], [ringTiles]);

    function actionLabel(action: TowerActionInput): string {
        if (action.type === "jutsu") return selJutsu?.name ?? "jutsu";
        if (action.type === "weapon") return armedWeapon?.item.name ?? "weapon attack";
        if (action.type === "item") return myConsumables.find(entry => entry.item.id === action.itemId)?.item.name ?? "combat item";
        if (action.type === "wait") return "end turn";
        if (action.type === "disrupt") return "Disrupt pylon";
        if (action.type === "heal") return "Basic Heal";
        if (action.type === "clear") return "clear enemy buffs";
        if (action.type === "cleanse") return "Cleanse";
        if (action.type === "summon") return action.spiritId ? `call ${clanSpiritInfo(action.spiritId)?.name ?? "spirit"}` : "summon pet";
        if (action.type === "forfeit") return isHunt ? "retreat" : isSoloTowerRun ? "forfeit run" : "forfeit match";
        if (action.type === "attack") return "Attack";
        if (action.type === "move") return "Move";
        if (action.type === "dash") return "Dash";
        return "action";
    }

    function clearTargeting() {
        setMode("idle");
        setSelJutsu(null);
        setSelWeaponId("");
        setHoverEnemyPos(null);
        setHoveredTile(null);
    }

    function cancelAction() {
        if (busy) return;
        clearTargeting();
        setActionFeedback({ phase: "idle" });
    }

    function toggleMode(next: Exclude<Mode, "idle">) {
        if (busy || !myTurn) return;
        setActionFeedback({ phase: "idle" });
        setSelJutsu(null);
        setSelWeaponId("");
        setSelSpiritId(null);
        setMode(current => current === next ? "idle" : next);
    }
    /** Arm a clan spirit; picking the armed one again disarms it. */
    function armSpiritCard(id: string) {
        if (busy || !myTurn) return;
        setActionFeedback({ phase: "idle" });
        setSelJutsu(null);
        setSelWeaponId("");
        const again = mode === "summon" && selSpiritId === id;
        setSelSpiritId(again ? null : id);
        setMode(again ? "idle" : "summon");
    }

    async function send(action: TowerActionInput) {
        // Forfeit is an owner command rather than a turn action. Every other
        // command is tied to the authoritative active fighter.
        if (actionInFlightRef.current || (action.type !== "forfeit" && !myTurn)) return;
        actionInFlightRef.current = true;
        const label = actionLabel(action);
        const previousActors = new Map(session.actors.map(actor => [actor.id, actor]));
        setActionFeedback({ phase: "submitting", label });
        try {
            // Injected encounter transports retain their established 3-argument
            // contract. Public Towers get one token per intent and one same-token
            // retry only when the response is lost at the transport layer.
            const res = actionRetryFn
                ? await actionRetryFn(runId, me, action, session.actionVersion)
                : actionFn
                    ? await actionFn(runId, me, action)
                    : await submitTowerActionWithLostResponseRetry(runId, me, action, session.actionVersion);
            if (!mountedRef.current) return;
            const responseActionVersion = res.actionVersion ?? res.currentVersion;
            const nextSession = responseActionVersion != null && res.session.actionVersion == null
                ? { ...res.session, actionVersion: responseActionVersion }
                : res.session;
            setSession(current => adoptTowerSession(current, nextSession));
            if (res.applied) {
                const impactId = Date.now();
                const targetId = "targetId" in action ? action.targetId : undefined;
                const targetActor = targetId ? nextSession.actors.find(actor => actor.id === targetId) : undefined;
                const selfActor = nextSession.actors.find(actor => actor.side === "squad" && ownedByMe(actor.ownerSlug));
                const focusTile = "tile" in action && typeof action.tile === "number"
                    ? action.tile
                    : targetActor?.pos ?? selfActor?.pos ?? null;
                const floaters: TowerImpactFloater[] = [];
                for (const nextActor of nextSession.actors) {
                    const previous = previousActors.get(nextActor.id);
                    if (!previous) continue;
                    const hpDelta = nextActor.hp - previous.hp;
                    if (hpDelta !== 0) {
                        floaters.push({
                            id: `${impactId}-${nextActor.id}-hp`,
                            tile: nextActor.pos,
                            label: hpDelta > 0 ? `+${hpDelta} HP` : `−${Math.abs(hpDelta)}`,
                            kind: hpDelta > 0 ? "heal" : "damage",
                        });
                    }
                    const shieldDelta = nextActor.shield - previous.shield;
                    if (shieldDelta > 0) {
                        floaters.push({ id: `${impactId}-${nextActor.id}-shield`, tile: nextActor.pos, label: `+${shieldDelta} guard`, kind: "shield" });
                    } else if (shieldDelta < 0 && hpDelta === 0) {
                        // A blow the guard ate entirely still reads — as guard, not as damage
                        // (the enemy's reply resolves inside this same response).
                        floaters.push({ id: `${impactId}-${nextActor.id}-shield`, tile: nextActor.pos, label: `−${-shieldDelta} guard`, kind: "shield" });
                    }
                    const previousStatuses = new Set(previous.statuses.map(status => `${status.name}:${status.source ?? ""}`));
                    const addedStatus = nextActor.statuses.find(status => !previousStatuses.has(`${status.name}:${status.source ?? ""}`));
                    if (addedStatus) {
                        floaters.push({ id: `${impactId}-${nextActor.id}-status`, tile: nextActor.pos, label: addedStatus.name, kind: "status" });
                    }
                }
                if (nextSession.actionVersion == null) showImpactFloaters(floaters);
                else submittedFloatersRef.current = { version: nextSession.actionVersion, floaters };
                focusBoardTile(focusTile);
                clearTargeting();
                setActionFeedback({ phase: "idle" });
            } else {
                setActionFeedback({ phase: "error", label, message: towerActionRejectionText(res.reason) });
            }
        } catch (e) {
            if (!mountedRef.current) return;
            setActionFeedback({ phase: "error", label, message: String((e as Error)?.message ?? e) });
        } finally {
            actionInFlightRef.current = false;
        }
    }

    function inspectActor(actor: TowerActor, triggerId: string) {
        setInspectedEnemyId(actor.side === "enemy" ? actor.id : null);
        setActorInspection({ id: actor.id, triggerId });
    }

    function closeActorInspection() {
        if (inlineInspection && actorInspection) document.getElementById(actorInspection.triggerId)?.focus({ preventScroll: true });
        setActorInspection(null);
    }

    function onTileClick(tile: number) {
        if (busy) return;
        const occ = session.actors.find(a => a.hp > 0 && a.pos === tile);
        if (occ && inlineInspection && (!myTurn || mode === "idle")) setActorInspection({ id: occ.id, triggerId: `tower-board-actor-${occ.id}` });
        if (occ && (!myTurn || mode === "idle")) {
            inspectActor(occ, `tower-board-actor-${occ.id}`);
            return;
        }
        if (!myTurn) return;
        if (mode === "disrupt" && nearbyPylon?.tiles[0] === tile) { void send({ type: "disrupt", tile }); return; }
        if (mode === "move" && moveTiles.has(tile)) { void send({ type: "move", tile }); return; }
        if (mode === "dash" && dashTiles.has(tile)) { void send({ type: "dash", tile }); return; }
        if (mode === "jutsu" && selJutsu?.id && isMoveJutsu(selJutsu) && jutsuRangeTiles.has(tile)) {
            void send({ type: "jutsu", jutsuId: selJutsu.id, tile }); return;
        }
        // Ground-target jutsu → place the zone on a non-blocked tile in range (occupied or not).
        if (mode === "jutsu" && selJutsu?.id && selJutsu.target === "EMPTY_GROUND" && jutsuRangeTiles.has(tile) && !impassableTiles.has(tile)) {
            void send({ type: "jutsu", jutsuId: selJutsu.id, tile }); return;
        }
        // Self-cast jutsu → confirmed by clicking your OWN ninja's tile.
        if (mode === "jutsu" && selJutsu?.id && isSelfCastJutsu(selJutsu) && myActor && tile === myPos) {
            void send({ type: "jutsu", jutsuId: selJutsu.id, targetId: myActor.id }); return;
        }
        if (myActor && tile === myPos) {
            if (mode === "summon" && selSpiritId) { void send({ type: "summon", spiritId: selSpiritId }); return; }
            if (mode === "heal" || mode === "cleanse" || mode === "summon") { void send({ type: mode }); return; }
            if (mode === "item" && selWeaponId) { void send({ type: "item", itemId: selWeaponId }); return; }
        }
        // A teammate: Guard them, or cast the armed heal or shield on them.
        if (occ && alliesInRange.has(occ.id)) {
            if (mode === "guard") void send({ type: "guard", targetId: occ.id });
            else if (mode === "heal") void send({ type: "heal", targetId: occ.id });
            else if (mode === "jutsu" && selJutsu?.id) void send({ type: "jutsu", jutsuId: selJutsu.id, targetId: occ.id });
            return;
        }
        if (occ && occ.side === "enemy" && enemiesInRange.has(occ.id)) {
            if (mode === "attack") void send({ type: "attack", targetId: occ.id });
            else if (mode === "weapon" && selWeaponId) void send({ type: "weapon", targetId: occ.id, itemId: selWeaponId });
            else if (mode === "clear") void send({ type: "clear", targetId: occ.id });
            else if (mode === "jutsu" && selJutsu?.id) void send({ type: "jutsu", jutsuId: selJutsu.id, targetId: occ.id });
            setInspectedEnemyId(occ.id);
        }
    }

    /** Another player's portrait: their sealed one, else the shared bucket by name or account. */
    function playerAvatarFor(a: TowerActor): string {
        const sealed = a.character?.avatarImage;
        return (typeof sealed === "string" && sealed) || sharedAvatarFor(sharedImages, a.name) || sharedAvatarFor(sharedImages, a.ownerSlug);
    }
    /** The board's own art for this enemy, unless that art is only the generic rival. */
    function bundledEnemySprite(a: TowerActor): string | null {
        const sprite = battlefieldAiSprite(String(a.character?.visual ?? ""), sharedImages);
        return sprite !== defaultAiRivalSprite() ? sprite : null;
    }
    function avatarFor(a: TowerActor): string | null {
        if ((isPractice || isHunt) && a.side === 'enemy' && enemyAvatarOverride) return enemyAvatarOverride;
        // Player's own actor → the live avatar prop; allies → their sealed avatar if present;
        // PvP rivals are live players, so prefer their server-sealed avatar before
        // interpreting an enemy-side actor as a Tower NPC sprite.
        if (a.id === myActor?.id) {
            const ownAvatar = resolveOwnAvatar(character, sharedImages);
            if (ownAvatar) return ownAvatar;
        }
        if (a.character?.companion === true) {
            const visual = String(a.character.visual ?? "");
            const spiritArt = clanSpiritArtForVisual(visual);
            if (spiritArt) return spiritArt.portrait;
            const pet = character.pets?.find(entry => entry.id === visual);
            const species = a.character.companionSpecies;
            if (pet && (!species || species === petVisualId(pet))) return petPortraitImage(pet, sharedImages);
            return petSummonBattleArt(pet, visual, species, sharedImages).sprite;
        }
        const sealed = a.character?.avatarImage;
        if (isTeamPvp) {
            const portrait = playerAvatarFor(a);
            if (portrait) return portrait;
        }
        if (isNarrativeGroup && typeof sealed === "string" && sealed) return sealed;
        if (a.id === bossId && towerBossForm?.portrait) return towerBossForm.portrait;
        if (a.side === "enemy") {
            return resolveTowerCombatantArt(String(a.character?.visual ?? ""), sharedImages).src ?? bundledEnemySprite(a);
        }
        if (typeof sealed === "string" && sealed) return sealed;
        const visual = String(a.character?.visual ?? "");
        return resolveTowerCombatantArt(visual, sharedImages).src;
    }
    function isUnknownCombatant(a: TowerActor): boolean {
        if ((isPractice || isHunt) && enemyAvatarOverride) return false;
        if (a.side !== "enemy") return false;
        if (isTeamPvp && a.ai === false) return false;
        if (isNarrativeGroup && typeof a.character?.avatarImage === "string" && a.character.avatarImage) return false;
        return resolveTowerCombatantArt(String(a.character?.visual ?? ""), sharedImages).kind === "unknown" && !bundledEnemySprite(a);
    }
    function fallbackArtFor(a: TowerActor): string {
        if (isTeamPvp && a.ai === false) return roleDefenderFallback;
        return a.side === "enemy" ? towerWardenFallback : roleDefenderFallback;
    }

    const myJutsu: JutsuLike[] = Array.isArray(myActor?.character?.jutsu) ? (myActor!.character.jutsu as JutsuLike[]) : [];
    const myJutsuSlotIds = combatJutsuSlotIds(myActor?.character?.equippedJutsuIds, myJutsu);
    const inspectedLoadoutJutsu = inspectedLoadout?.kind === "jutsu"
        ? myJutsu.find(jutsu => jutsu.id === inspectedLoadout.id) ?? null
        : null;
    // The sealed fighter carries the mastery the server casts with.
    const inspectedMastery = inspectedLoadoutJutsu && myActor ? getJutsuMastery(myActor.character as Character, inspectedLoadoutJutsu.id ?? "").level : 0;
    const inspectedLoadoutDescription = inspectedLoadoutJutsu ? jutsuDetailDescription(inspectedLoadoutJutsu, inspectedMastery) : "";
    const inspectedJutsuDetail = inspectedLoadoutJutsu ? { ...inspectedLoadoutJutsu, tags: inspectedLoadoutJutsu.tags ?? [] } as Jutsu : null;
    const inspectedEffectPower = inspectedJutsuDetail && Number(inspectedJutsuDetail.effectPower) > 0
        ? scaleJutsuByLevel(inspectedJutsuDetail, inspectedMastery).scaledEffectPower : 0;
    const inspectedTargeting = inspectedJutsuDetail ? jutsuTargetingLabel(inspectedJutsuDetail) : null;
    const inspectedLoadoutWeapon = inspectedLoadout?.kind === "weapon"
        ? actionWeapons.find(entry => entry.item.id === inspectedLoadout.id) ?? null
        : null;
    // Painted card art — same source as the main combat UI (jutsu.image, else the shared
    // image cache keyed by `jutsu:<id>` / `item:<id>`).
    const jutsuArt = (j: JutsuLike) => jutsuArtSrc(String(j.id ?? ""),
        (typeof (j as { image?: string }).image === "string" && (j as { image?: string }).image) || sharedImages?.[`jutsu:${j.id}`], j.name);
    const itemArt = (it: ItemLike) => resolveItemArtwork(
        (typeof it.image === "string" && it.image) || sharedImages?.[`item:${it.id}`],
        starterItemArtworkFor(it.id ?? "") || starterItemArtworkFor(it.lookId ?? ""),
    );
    // Self-cast jutsu (heal/shield/buff) arm and are confirmed by clicking your OWN
    // ninja — matching PvP and the main PvE arena — instead of firing the instant
    // the card is clicked. Tower jutsu objects don't carry tags, so the SELF target
    // field is the self-cast signal here.
    const isSelfCastJutsu = (j: JutsuLike | null | undefined) => Boolean(j)
        && !isMoveJutsu(j)
        && j!.target !== "EMPTY_GROUND"
        && (j!.target === "SELF" || !pvpAffectsOpponent(j!));
    const alliesInRange = new Set(
        mode === "guard" ? guardable.map(a => a.id)
            : mode === "heal" && catacombsHealer ? teammates.filter(a => a.hp > 0 && a.hp < a.maxHp).map(a => a.id)
            : mode === "jutsu" && isSelfCastJutsu(selJutsu) && supportsAlly(selJutsu)
                ? teammates.filter(a => towerHexDistance(myPos, a.pos, w) <= Math.max(ALLY_SUPPORT_RANGE, Number(selJutsu?.range ?? 0))).map(a => a.id)
                : [],
    );
    // Clicking a jutsu card only ARMS it; the cast fires on the follow-up click
    // (a foe in range, a ground tile, or — for a self-cast — your own ninja).
    function armJutsuCard(j: JutsuLike) {
        if (busy || !myTurn) return;
        setActionFeedback({ phase: "idle" });
        setSelWeaponId("");
        setSelJutsu(prev => prev?.id === j.id ? null : j);
        setMode(prev => (prev === "jutsu" && selJutsu?.id === j.id) ? "idle" : "jutsu");
    }
    function armWeaponCard(itemId: string, next: "weapon" | "item" = "weapon") {
        if (busy || !myTurn) return;
        const alreadyArmed = mode === next && selWeaponId === itemId;
        setActionFeedback({ phase: "idle" });
        setSelJutsu(null);
        setSelWeaponId(alreadyArmed ? "" : itemId);
        setMode(alreadyArmed ? "idle" : next);
    }
    const objective = session.objectiveState.kind;
    const sealedStoryFloor = combatFloor;
    const encounterArt = !isTeamPvp && sealedStoryFloor?.artKey
        ? resolveTowerStoryArt(sealedStoryFloor.artKey)
        : null;
    const storyEncounterTitle = isPractice ? `${phaseBoss?.name ?? 'Weekly boss'} · Co-op practice`
        : clanBossResult ? `${clanBossResult.encounter} · Clan Boss assault` : isStoryTrial ? (storyTheme?.chapterLabel ?? sealedStoryFloor?.name ?? phaseBoss?.name ?? 'Group encounter') : isWorldBoss ? `${phaseBoss?.name ?? sealedStoryFloor?.name ?? 'World Boss'} · World Boss Raid` : isCaravanAmbush ? (sealedStoryFloor?.name ?? 'Caravan Ambush') : isHunt ? (sealedStoryFloor?.name ?? 'Hunt encounter') : sealedStoryFloor?.name
        // A Catacombs fight's tower floor is a reserved id (9600 and up), not a floor a player knows.
        ? `${sealedStoryFloor.chapterTitle === "The Catacombs" ? sealedStoryFloor.chapterTitle : `Floor ${session.floor}`} · ${sealedStoryFloor.name}`
        : `Floor ${session.floor} · ${objective.replace(/-/g, " ")}`;
    // The squad rail also lists protect-target npcs (allies) so the player can watch
    // the genin's HP on a protect floor.
    const allies = session.actors.filter(a => a.side === "squad" || a.side === "npc");
    const enemies = session.actors.filter(a => a.side === "enemy");
    const actorById = useMemo(() => new Map(session.actors.map(actor => [actor.id, actor])), [session.actors]);
    const actorByTile = useMemo(() => new Map(session.actors.filter(actor => actor.hp > 0).map(actor => [actor.pos, actor])), [session.actors]);
    const nameplates = useMemo(() => towerNameplates(actorByTile, w, renderedScale), [actorByTile, w, renderedScale]);
    const plateSize = Math.max(9, Math.min(16, 11 / renderedScale));
    const blockedTileSet = impassableTiles;
    const objectiveTileSet = useMemo(() => new Set(session.map.objectiveTiles), [session.map.objectiveTiles]);
    const hazardTileSet = useMemo(() => new Set(session.map.hazardTiles), [session.map.hazardTiles]);
    const groundEffectByTile = useMemo(() => {
        const effects = new Map<number, string[]>();
        for (const zone of session.groundEffects ?? []) {
            for (const tile of zone.tiles) {
                const labels = effects.get(tile) ?? [];
                labels.push(`${zone.name}, ${zone.rounds} round${zone.rounds === 1 ? "" : "s"} remaining`);
                effects.set(tile, labels);
            }
        }
        return effects;
    }, [session.groundEffects]);
    const remainingTurnActors = useMemo(() => session.turnQueue
        .slice(session.activeIndex)
        .map(id => actorById.get(id))
        .filter((actor): actor is TowerActor => Boolean(actor && actor.hp > 0)), [session.turnQueue, session.activeIndex, actorById]);
    const biomeFloor = TOWER_FLOOR[String(session.map.biome)] ?? arenaFloorForest;

    // Objective progress readout (so the player can see how close they are to win/lose).
    const enemiesAlive = enemies.filter(e => e.hp > 0).length;
    const reinforcementsRemaining = (session.pendingEnemyWaves ?? []).reduce((count, wave) => count + wave.actors.length, 0);
    const npcActor = session.actors.find(a => a.side === "npc");
    const bossActor = bossId ? session.actors.find(a => a.id === bossId) : undefined;
    const hpPct = (a: TowerActor) => Math.max(0, Math.round((a.hp / Math.max(1, a.maxHp)) * 100));
    const addsRemaining = session.objectiveState.addsRemaining;
    const bossUnlocked = session.objectiveState.bossUnlocked;
    const breakProgress = session.objectiveState.breakProgress ?? session.objectiveState.breakStagesCompleted;
    const breakGoal = session.objectiveState.breakGoal ?? session.objectiveState.breakStagesTotal;
    const roundsSurvived = session.objectiveState.roundsSurvived ?? 0;
    const holdGoal = combatFloor?.roundBudget;
    const holdRemaining = holdGoal == null ? null : Math.max(0, holdGoal - roundsSurvived);
    const roundPresentation = towerRoundPresentation(session);
    const objectiveProgress =
        bossUnlocked === false && Number.isFinite(addsRemaining) ? `Boss barrier · ${addsRemaining} reinforcement${addsRemaining === 1 ? "" : "s"} left`
        : Number.isFinite(breakProgress) && Number.isFinite(breakGoal) ? `Break seals ${breakProgress}/${breakGoal}`
        : bossUnlocked === true && bossActor ? `Boss vulnerable · ${hpPct(bossActor)}% HP`
        : objective === "defeat-boss" && bossActor ? `${isWorldBoss ? worldBossHealthLabel : "Boss"} ${hpPct(bossActor)}% HP`
        : objective === "protect-npc" && npcActor ? `${npcActor.name} ${hpPct(npcActor)}% HP · hold ${roundsSurvived}${holdGoal == null ? " rounds" : `/${holdGoal} rounds · ${holdRemaining} remaining`}`
        : objective === "survive" ? `Held ${roundsSurvived}${holdGoal == null ? " rounds" : `/${holdGoal} rounds · ${holdRemaining} remaining`}`
        : objective === "kill-escort" && npcActor ? `${npcActor.name} ${hpPct(npcActor)}% HP · ${enemiesAlive} foe${enemiesAlive !== 1 ? "s" : ""} left`
        : objective === "reach-tile" ? (session.round < (session.map.goalOpensRound ?? 0) ? `The exit opens on round ${session.map.goalOpensRound}` : session.objectiveState.reachedGoal ? "Goal reached" : "Reach the goal tile")
        : `${enemiesAlive} foe${enemiesAlive !== 1 ? "s" : ""} left${reinforcementsRemaining ? ` · ${reinforcementsRemaining} incoming` : ""}`;
    const pendingBossPhases = session.phaseState.pendingPhases ?? [];
    const nextBossPhase = pendingBossPhases.length > 0 ? Math.max(...pendingBossPhases) : undefined;
    const objectiveDirective = bossUnlocked === false
        ? "Break the boss barrier"
        : Number.isFinite(breakProgress) && Number.isFinite(breakGoal)
            ? "Shatter the objective seals"
            : isTeamPvp
                ? "Eliminate the rival team"
                : objective === "defeat-boss" && bossActor
                    ? `${isWorldBoss ? "Fight" : "Defeat"} ${bossActor.name}`
                    : objective === "protect-npc" && npcActor
                        ? `Protect ${npcActor.name}`
                        : objective === "survive"
                            ? "Hold the line"
                            : objective === "kill-escort" && npcActor
                                ? `Protect ${npcActor.name} and defeat every enemy`
                                : objective === "reach-tile"
                                    ? "Reach the marked tile"
                                    : "Eliminate the enemy force";
    const bossDossierBarrierActive = Boolean(bossActor && (
        lockedBossId === bossActor.id
        || (String(bossActor.character?.mechanic ?? "") === "bulwark"
            && enemies.some(enemy => enemy.id !== bossActor.id && enemy.hp > 0))
    ));
    const inspectedActor = session.actors.find(actor => actor.id === actorInspection?.id) ?? null;
    const focusedEnemy = enemies.find(actor => actor.id === inspectedEnemyId)
        ?? (bossActor && bossActor.hp > 0 ? bossActor : enemies.find(actor => actor.hp > 0))
        ?? enemies[0];
    const hudActor = (actor: TowerActor) => {
        const hp = visibleHp(actor.id, actor.hp, actor.maxHp);
        return hp === actor.hp ? actor : { ...actor, hp };
    };
    const fighterDetails = inspectedActor && actorInspection && session.status === "active" ? (
        <TowerActorDetails actor={inspectedActor} key={inspectedActor.id} round={session.round} avatar={avatarFor(inspectedActor)}
            triggerId={actorInspection.triggerId} onClose={closeActorInspection} inline={inlineInspection}
            active={inspectedActor.id === activeId} owned={ownedByMe(inspectedActor.ownerSlug)}
            intent={inspectedActor.side === "enemy" ? towerEnemyIntent(inspectedActor, session) : undefined}
            coordinated={Boolean(session.towerTactics)}
            signature={inspectedActor.id === bossId && session.towerTactics?.signature ? towerSignaturePattern(session.towerTactics.signature, session.towerTactics.version >= 2 ? session.phaseState.triggeredPhases.length : 0) : undefined}
            boss={inspectedActor.id === bossId} barrier={inspectedActor.id === bossId && bossDossierBarrierActive}
            nextPhase={inspectedActor.id === bossId ? nextBossPhase : undefined} />
    ) : null;
    const armedActionName = mode === "jutsu" ? selJutsu?.name ?? "Jutsu"
        : mode === "weapon" ? armedWeapon?.item.name ?? "Weapon"
        : mode === "item" ? actionConsumables.find(entry => entry.item.id === selWeaponId)?.item.name ?? "Item"
        : mode === "heal" ? "Basic Heal"
        : mode === "cleanse" ? "Cleanse"
        : mode === "summon" ? selSpiritId ? `Call ${clanSpiritInfo(selSpiritId)?.name ?? "spirit"}` : "Summon"
        : mode === "disrupt" ? "Disrupt pylon"
        : mode === "guard" ? "Guard"
        : mode === "clear" ? "Clear enemy buffs"
        : mode === "attack" ? "Attack"
        : mode === "move" ? "Move"
        : mode === "dash" ? "Dash"
        : null;
    const canCancelAction = Boolean(armedActionName || actionFeedback.phase === "error");
    const inspectedEnemy = enemies.find(enemy => enemy.id === inspectedEnemyId && enemy.hp > 0) ?? null;
    const hoveredEnemy = hoverEnemyPos == null
        ? null
        : enemies.find(enemy => enemy.pos === hoverEnemyPos && enemy.hp > 0) ?? null;
    const previewEnemy = hoveredEnemy ?? inspectedEnemy;
    const actionForecast: TowerActionForecast | null = (() => {
        if (!armedActionName || !myActor) return null;
        const target = (mode === "heal" || mode === "cleanse" || mode === "item" || mode === "summon" || (mode === "jutsu" && isSelfCastJutsu(selJutsu)))
            ? myActor
            : previewEnemy;
        const tile = hoveredTile != null ? hoveredTile : target?.pos ?? null;
        const metrics: string[] = [];
        const danger: string[] = [];
        if (tile != null) {
            if (strikeTiles.has(tile)) danger.push("boss strike");
            if (ringTiles.has(tile)) danger.push("outside safe ring");
            if (crimsonTileSet.has(tile) || hazardTileSet.has(tile)) danger.push("round-end hazard");
        }
        const distance = tile != null ? towerHexDistance(myPos, tile, w) : null;
        const ap = mode === "summon" ? 0 : mode === "disrupt" ? disruptAp : mode === "attack" ? attackAp
            : mode === "move" || mode === "dash" ? moveAp
                : mode === "weapon" ? adjustedActionAp(Number(armedWeapon?.item.apCost ?? 40))
                    : mode === "item" ? adjustedActionAp(Number(actionConsumables.find(entry => entry.item.id === selWeaponId)?.item.apCost ?? 35))
                    : mode === "jutsu" ? adjustedActionAp(Number(selJutsu?.ap ?? 40)) : utilityAp;
        metrics.push(`${ap} AP`);
        if (distance != null) metrics.push(`${distance} hex${distance === 1 ? "" : "es"}`);

        if (mode === "move" || mode === "dash" || (mode === "jutsu" && isMoveJutsu(selJutsu))) {
            const legal = tile != null && (mode === "move" ? moveTiles.has(tile) : mode === "dash" ? dashTiles.has(tile) : jutsuRangeTiles.has(tile));
            return {
                title: armedActionName,
                target: tile == null ? "Hover a highlighted destination" : `Tile ${Math.floor(tile / w) + 1}:${(tile % w) + 1}`,
                metrics,
                detail: `${legal ? "Legal destination" : "Choose a highlighted tile"}${danger.length ? ` · Danger: ${danger.join(", ")}` : " · Safe at round end"}`,
            };
        }
        if (mode === "item" || mode === "summon" || mode === "disrupt") return {
            title: armedActionName,
            target: mode === "disrupt" ? "Nearby pylon" : myActor.name,
            metrics,
            detail: mode === "disrupt" ? "Click the highlighted pylon." : "Click yourself to confirm.",
        };
        if (mode === "heal") {
            const healCut = Math.max(0, Math.min(100, (session.modifierStack ?? []).filter(modifier => modifier.kind === "healcut").reduce((total, modifier) => total + Number(modifier.value || 0), 0)));
            const restored = Math.min(myActor.maxHp - myActor.hp, Math.max(0, Math.floor(myActor.maxHp * 0.1 * (1 - healCut / 100))));
            metrics.push(`+${restored} HP`);
            if (catacombsHealer) return { title: armedActionName, target: "You or a teammate", metrics: [...metrics, `1 chakra per ${CATACOMBS_HEAL_HP_PER_CHAKRA} HP`],
                detail: "Click your ninja or a wounded teammate. It restores a tenth of their health." };
            return { title: armedActionName, target: myActor.name, metrics, detail: `Click your ninja to confirm${healCut ? ` · ${healCut}% healing penalty applied` : ""}.` };
        }
        if (mode === "cleanse") {
            const debuffs = activeCombatDisplayStatuses(myActor.statuses, session.round).filter(status => status.kind === "negative");
            metrics.push(`${debuffs.length} debuff${debuffs.length === 1 ? "" : "s"}`);
            return { title: armedActionName, target: myActor.name, metrics, detail: debuffs.length ? `Removes ${debuffs.map(status => status.name).slice(0, 3).join(", ")}. Click your ninja to confirm.` : "No active debuffs to remove." };
        }
        if (mode === "jutsu" && isInstantGroundEffect(selJutsu)) {
            metrics.push(`${instantGroundPreviewTiles.size} affected tiles`);
            return { title: armedActionName, target: "Full highlighted field", metrics, detail: "Click a legal tile to cast. Every highlighted tile receives the ground effect." };
        }
        if (!target) {
            return { title: armedActionName, target: "Hover or select an enemy", metrics, detail: "Reachable targets are outlined on the battlefield." };
        }
        const inRange = towerPreviewTargetInRange(target.id, myActor.id, enemiesInRange, mode === "jutsu" && isSelfCastJutsu(selJutsu));
        const effectPower = mode === "attack" ? 10
            : mode === "weapon" ? Number(armedWeapon?.item.weaponEp ?? 15)
                : Number(selJutsu?.effectPower ?? 0);
        const discipline = mode === "attack" ? String(myActor.character.specialty ?? "Taijutsu")
            : mode === "weapon" ? "Bukijutsu" : String(selJutsu?.type ?? "Ninjutsu");
        const pierce = mode === "weapon"
            ? armedWeapon?.item.weaponEffect === "Pierce" || armedWeapon?.item.weaponTags?.some(tag => tag.name === "Pierce") === true
            : mode === "jutsu" && selJutsu?.tags?.some(tag => tag.name === "Pierce") === true;
        const estimate = estimateTowerActionDamage({
            attacker: myActor,
            target,
            effectPower,
            type: discipline,
            actionId: mode === "attack" ? "basic-attack" : mode === "weapon" ? "weapon" : selJutsu?.id,
            biome: session.map.biome,
            round: session.round,
            ap: mode === "weapon" ? armedWeapon?.item.apCost ?? 40 : mode === "jutsu" ? selJutsu?.ap : 40,
            pierce,
            weaponElement: mode === "weapon" ? armedWeapon?.item.weaponElement : undefined,
            bossIncomingMultiplier: clanBossGuardMultiplier(session.clanBossGuard, session.round, target.id),
        });
        if (estimate.rawDamage > 0) metrics.push(`≈${estimate.rawDamage.toLocaleString()} damage`);
        if (estimate.shieldAbsorbed > 0) metrics.push(`${estimate.shieldAbsorbed.toLocaleString()} into guard`);
        if (mode === "jutsu") {
            const chakra = Math.max(0, Number(selJutsu?.chakraCost ?? 0));
            const stamina = Math.max(0, Number(selJutsu?.staminaCost ?? 0));
            if (chakra) metrics.push(`${chakra} CP`);
            if (stamina) metrics.push(`${stamina} SP`);
            if (isBurstJutsu(selJutsu)) {
                const caught = enemies.filter(enemy => enemy.hp > 0 && towerHexDistance(target.pos, enemy.pos, w) <= 1).length;
                metrics.push(`${caught} target${caught === 1 ? "" : "s"}`);
            }
        }
        const tags = (selJutsu?.tags ?? []).map(tag => tag.name).filter(Boolean).slice(0, 3);
        if (mode === "clear") {
            const buffs = activeCombatDisplayStatuses(target.statuses, session.round).filter(status => status.kind === "positive");
            metrics.push(`${buffs.length} buff${buffs.length === 1 ? "" : "s"}`);
        }
        return {
            title: armedActionName,
            target: target.name,
            metrics,
            detail: `${inRange ? "Click the target to confirm" : "Target is out of range"}${tags.length ? ` · Applies: ${tags.join(", ")}` : ""}${danger.length ? ` · Danger: ${danger.join(", ")}` : ""}.`,
        };
    })();
    const newlyRecordedTowerMilestones = (settlement.response?.character?.battleTowerMilestones ?? [])
        .filter(milestone => !initialTowerMilestonesRef.current.has(milestone));
    const storyFieldReport = towerStoryFieldReport(session.floor, newlyRecordedTowerMilestones);
    const mySettlementResult = settlement.response?.results[meSlug];
    const eventResultHint = isWorldBoss
        ? settlement.phase === 'settled' ? worldBossResult.detail : settlement.phase === 'error' ? 'Your contribution is not saved yet. Press Try again to confirm it.' : 'Saving your team contribution to the world event…'
        : isClanBoss ? settlement.phase === 'settled' ? clanReceipt.detail : null
            : isCaravanAmbush ? settlement.phase === 'settled' ? 'The dispatch record is saved. Your convoy is ready to move.' : 'Saving the convoy report…'
                : isHunt ? settlement.phase === 'settled' ? 'Hunt progress saved. Return to the map to continue or turn in your contract.' : 'Saving hunt progress…' : null;
    const milestoneReceipts = newlyRecordedTowerMilestones.map(milestone => (
        <p key={milestone} className="tower-result-milestone-receipt">{buildTowerMilestoneReceipt(milestone)}</p>
    ));

    return (
        <ShinobiCombatShell
            mode="tactical"
            className={`screen-battleTowerFight pvp-battle-layout tower-tactical-combat${variant === "team-pvp" ? " tower-team-pvp-fight" : session.partySize > 1 ? " tower-party-pve-fight" : ""}`}
            style={{ color: "var(--slate-200)", background: `linear-gradient(rgba(6,10,20,0.82), rgba(6,10,20,0.9)), url(${storyTheme?.backdropImage || gameBg}) center/cover fixed` }}
        >
            {storyTheme?.chapterLabel && <div className="story-fight-chapter">{storyTheme.chapterLabel}</div>}
            {storyFinalPhase && <div className="story-fight-vignette" aria-hidden="true" />}
            {bark && (
                <div className={`story-fight-bark${bark.side === "ally" ? " story-fight-bark--ally" : ""}`} role="status">
                    {bark.side === "boss" && storyBoss && avatarFor(storyBoss) && (
                        <img className="story-fight-bark-face" src={avatarFor(storyBoss)!} alt="" />
                    )}
                    <div className="story-fight-bark-body">
                        <strong>{bark.name}</strong>
                        <span>{bark.text}</span>
                    </div>
                </div>
            )}
            {/* Endless Spire — boss intro nameplate (fresh entry only; click to skip) */}
            {introOpen && spireMeta && (
                <div className="spire-intro" onMouseDown={event => { if (event.target === event.currentTarget) dismissIntro(); }}>
                    <div ref={introDialogRef} className="spire-intro-card" role="dialog" aria-modal="true"
                        aria-labelledby="tower-spire-intro-title" aria-describedby="tower-spire-intro-description" tabIndex={-1}
                        style={{ ["--boss-accent" as string]: spireMeta.boss.accent, ["--boss-glow" as string]: spireMeta.boss.glow }}>
                        <div className="spire-intro-band" style={{ color: spireMeta.band.color }}>{spireMeta.band.label} · Floor {spireMeta.tier}</div>
                        {bossPortrait && <img className="spire-intro-portrait" src={bossPortrait} alt={spireMeta.boss.name} />}
                        <div id="tower-spire-intro-title" className="spire-intro-name" style={{ color: spireMeta.boss.accent }}>{spireMeta.boss.name}</div>
                        <div id="tower-spire-intro-description" className="spire-intro-mech"><b>{spireMeta.boss.mechanicLabel}:</b> {spireMeta.boss.blurb}</div>
                        <button ref={introPrimaryRef} type="button" className="tower-dialog-primary" onClick={dismissIntro}>Enter battle</button>
                    </div>
                </div>
            )}
            {bossActor && (
                <BossFormCutsceneGate reveal={towerBossFormReveal} active={session.status === "active"} bossName={bossActor.name}
                    bossImage={avatarFor(bossActor) ?? fallbackArtFor(bossActor)} playerName={character.name}
                    playerImage={resolveOwnAvatar(character, sharedImages) ?? ""} />
            )}
            {/* Endless Spire — phase-change banner (boss crosses an HP gate) */}
            {phaseBanner && session.status === "active" && phaseBoss && phaseBoss.hp > 0 && !towerBossFormReveal.pending && (
                <div key={phaseBanner.key} className="spire-phase-banner tower-phase-banner" role="status" aria-live="polite" aria-atomic="true"
                    style={{ ["--boss-accent" as string]: spireMeta?.boss.accent ?? "#f0a15a" }}>
                    <span>
                        <strong><GameArtIcon kind="warning" size={16} /> {phaseBanner.title}</strong>
                        <small>{phaseBanner.instruction}</small>
                    </span>
                </div>
            )}
            <div className="tower-fight-grid">

                {/* Squad rail (+ protect-target allies) */}
                <aside className="tower-roster-rail tower-squad-rail" style={{ minWidth: 0 }} aria-label={isTeamPvp || isWorldBoss ? "Your Team" : "Squad"}>
                    {myActor && <TowerCombatantHud actor={hudActor(myActor)} avatar={avatarFor(myActor) ?? fallbackArtFor(myActor)}
                        label="Your fighter" active={myActor.id === activeId}
                        onInspect={() => inspectActor(myActor, `tower-dossier-${myActor.id}`)} />}
                    <RailHeader icon="shield" label={isTeamPvp || isWorldBoss ? "Your Team" : "Squad"} accent="var(--tower-rail-ally)" />
                    <div className="tower-roster-list">
                        {allies.map(a => <ActorCard key={a.id} actor={a} round={session.round} highlight={a.id === activeId} avatar={avatarFor(a)} fallbackArt={fallbackArtFor(a)} ally={a.side === "npc"} selected={a.id === actorInspection?.id} inspectionInline={inlineInspection} onInspect={() => inspectActor(a, `tower-roster-actor-${a.id}`)} />)}
                    </div>
                    {inlineInspection && <div className="tower-sidebar-info">
                        {myActor && <section className="tower-own-effects" aria-label="Your current buffs and debuffs">
                            <TowerActorEffects actor={myActor} round={session.round} />
                        </section>}
                        {fighterDetails ?? <section id="tower-fighter-details" className="tower-fighter-placeholder" aria-label="Selected fighter">
                            <h3 className="tower-sidebar-heading">Selected fighter</h3>
                            <p>Select an ally or enemy to see their health and effects.</p>
                        </section>}
                    </div>}
                </aside>

                {/* Board */}
                <main className={`tower-fight-main tower-battle-${battleTabs.tab}`} style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                    <ClanBossGuardBanner guard={session.clanBossGuard} round={session.round} />
                    <header className={`tower-fight-header tower-fight-statusbar${canCancelAction ? " has-cancel" : ""}`} style={{
                            ...(encounterArt ? { ["--tower-encounter-art" as string]: `url("${encounterArt.src}")` } : {}),
                        }} data-has-encounter-art={encounterArt ? "true" : undefined} data-art-kind={encounterArt?.kind}>
                        <h1 className="tower-fight-title" title={storyEncounterTitle}>{isTeamPvp ? /\b\d+v\d+\b/i.test(pvpContextLabel) ? pvpContextLabel : `${session.actors.filter(a => a.side === 'squad').length}v${session.actors.filter(a => a.side === 'enemy').length} ${pvpContextLabel}` : storyEncounterTitle}</h1>
                        <span className="tower-objective-progress" role="status" title={objectiveDirective} aria-label={`${objectiveDirective}. Objective progress: ${objectiveProgress}`}>{objectiveProgress}</span>
                        <span className="tower-round-readout" title={roundPresentation.hudTitle} aria-label={roundPresentation.hudTitle} style={{
                            color: roundPresentation.hardLimit && session.round >= roundPresentation.hardLimit - 2 ? "var(--red-400)"
                                : roundPresentation.hardLimit && session.round >= Math.floor(roundPresentation.hardLimit * 0.66) ? "var(--gold)" : "var(--text-dim)",
                        }}>{roundPresentation.hudLabel}</span>
                        {turnLabel && (
                            <span className="tower-fight-turn-pill" data-own-turn={myTurn} data-side={activeActor?.side}>
                                <span className="tower-fight-turn-label" aria-live="polite">{turnLabel}</span>
                                {activeIsLiveHuman && session.turnStartedAt ? <TowerTurnCountdown turnStartedAt={session.turnStartedAt} afkMs={towerTurnAfkMs(session.towerId)} /> : null}
                            </span>
                        )}
                        <div className="tower-resource-rail tower-header-resource-rail" aria-label="Action points and turn actions">
                            <strong className="tower-ap-value">{myTurn ? session.activeAp : "—"}</strong>
                            <span>AP</span>
                            <span aria-hidden="true">·</span>
                            <span aria-label={myTurn ? `${session.actionsThisTurn} of 5 actions used` : "Waiting for your turn"}>{myTurn ? `${session.actionsThisTurn}/5` : "—"}</span>
                        </div>
                        {actionFeedback.phase === "error" && (
                            <span className="tower-header-action-error" aria-hidden="true" title={reject ?? undefined}>{actionFeedback.label} failed</span>
                        )}
                        <button type="button" className="tower-header-cancel" onClick={cancelAction}
                            disabled={busy || !canCancelAction} aria-hidden={!canCancelAction}
                            aria-label={actionFeedback.phase === "error" ? "Dismiss action error" : "Cancel action"}
                            hidden={!canCancelAction}>
                            <span>{actionFeedback.phase === "error" ? "Dismiss" : "Cancel action"}</span>
                        </button>
                        {session.status === "active" && (
                            <button
                                type="button"
                                className="tower-fight-leave"
                                disabled={(isTeamPvp || isHunt || isWorldBoss || isStoryTrial || isSoloTowerRun) && busy}
                                aria-label={isStoryTrial ? isNarrativeGroup ? 'Forfeit encounter' : 'Forfeit trial' : isHunt ? "Retreat" : isTeamPvp ? "Forfeit" : isSoloTowerRun ? "Forfeit run" : isCaravanAmbush || isWorldBoss ? "Leave battle view" : "Leave view"}
                                style={{ borderColor: isTeamPvp ? "var(--red-400)" : "var(--slate-600)", color: isTeamPvp ? "var(--red-300)" : "var(--slate-300)" }}
                                onClick={async () => {
                                    if (isStoryTrial) {
                                        if (await gameConfirm(isNarrativeGroup ? 'Forfeit this encounter? You lose 10% of maximum HP. This counts as a defeat.' : 'Forfeit this trial? You lose 10% of maximum HP. The chapter remains open so you can recover and try again.')) void send({ type: 'forfeit' });
                                    } else if (isWorldBoss) {
                                        if (await gameConfirm('Leave the team fight view? The raid remains active, and you can resume it from the World Boss event.')) (onLeaveActive ?? onExit)();
                                    } else if (isCaravanAmbush) {
                                        if (await gameConfirm('Leave the fight view? The ambush stays active, and you can resume it from the caravan.')) (onLeaveActive ?? onExit)();
                                    } else if (isHunt) {
                                        if (await gameConfirm('Retreat from this encounter? You lose 10% of maximum HP and keep the hunt contract for later.')) void send({ type: 'forfeit' });
                                    } else if (isTeamPvp) {
                                        if (await gameConfirm(`Forfeit your fighter from this match? This is immediate.${session.actors.filter(a => a.side === 'squad').length > 1 ? ' Your teammate may have to continue alone.' : ''}`)) void send({ type: "forfeit" });
                                    } else if (isSoloTowerRun) {
                                        if (await gameConfirm(resumeFrom ? 'Forfeit this fight? It ends as a defeat.' : 'Forfeit this run? It ends as a defeat, you keep nothing from it, and your other battles unlock right away.')) void send({ type: "forfeit" });
                                    } else if (await gameConfirm(`Leave the battle view? The fight continues, and your turns may be skipped. Resume from ${resumeFrom ?? (isClanBoss ? 'Clan Hall → Boss' : 'Battle Towers')}.`)) {
                                        (onLeaveActive ?? onExit)();
                                    }
                                }}
                            >{isStoryTrial ? 'Forfeit' : isHunt ? "Retreat" : isTeamPvp || isSoloTowerRun ? "Forfeit" : "Leave"}</button>
                        )}
                    </header>

                    {session.status === "active" && remainingTurnActors.length > 0 && (
                        <ol className="tower-turn-queue" aria-label="Remaining turn order" title="Scroll horizontally for later fighters." tabIndex={0}>
                            {remainingTurnActors.map((actor, index) => (
                                <li key={actor.id} className={index === 0 ? "is-active" : undefined} aria-current={index === 0 ? "step" : undefined}>
                                    <span className={`tower-turn-dot tower-turn-dot--${actor.side}`} aria-hidden="true" />
                                    <span>{index === 0 ? "Now: " : ""}{actor.name}</span>
                                </li>
                            ))}
                        </ol>
                    )}
                    {/* Keep the camera fixed while the last fighters fall. */}
                    {session.status === "done" && !resultReady && <div className="tower-turn-queue" aria-hidden="true" />}

                    <div className="tower-board-stage">
                        {nearbyPylon && session.status === "active" && <button type="button" className={`tower-disrupt-control${mode === "disrupt" ? " selected-action" : ""}`} aria-pressed={mode === "disrupt"} disabled={!myTurn || busy || session.actionsThisTurn >= 5 || session.activeAp < disruptAp} onClick={() => toggleMode("disrupt")} title="Interrupt the boss and expose it for two rounds.">Disrupt pylon <small>{disruptAp} AP</small></button>}
                        {session.bossStrike && session.towerTactics?.telegraph && <div className="tower-signature-warning" role="status" title={TOWER_SIGNATURES[session.towerTactics.telegraph.kind].counter} aria-label={`${session.bossStrike.label}. Round end. ${TOWER_SIGNATURES[session.towerTactics.telegraph.kind].counter}`}><strong>{session.bossStrike.label?.split(": ").slice(1).join(": ") || "Boss strike"}</strong><span> · Round end</span></div>}
                        {squadStrikeStatus && <div className="tower-signature-warning" role="status"><strong>{squadStrikeStatus.title}</strong><span> · {squadStrikeStatus.detail}</span></div>}
                        {actionForecast && (
                            <aside className="tower-action-forecast" aria-label={`${actionForecast.title} targeting preview`}>
                                <div className="tower-action-forecast-heading">
                                    <span><small>Targeting preview</small><strong>{actionForecast.title}</strong></span>
                                    <b>→ {actionForecast.target}</b>
                                </div>
                                <div className="tower-action-forecast-metrics">
                                    {actionForecast.metrics.map(metric => <span key={metric}>{metric}</span>)}
                                </div>
                                <p>{actionForecast.detail}</p>
                            </aside>
                        )}

                        <div ref={battlefieldCallbackRef} className="tower-board-area"
                        data-grid-visible={mode !== "idle"} data-biome={session.map.biome}
                        data-grid-width={w} data-grid-height={h}
                        role="region" aria-label="Tactical battlefield"
                        style={{ flex: 1, position: "relative", overflow: "hidden", border: "1px solid var(--sj-border-soft)", background: `url(${biomeFloor}) center/cover no-repeat` }}>
                        <div style={{
                            position: "absolute",
                            left: `${(boardContainerSize.w - renderedBoardSize.width) / 2}px`,
                            top: `${(boardContainerSize.h - renderedBoardSize.height) / 2}px`,
                            width: `${renderedBoardSize.width}px`, height: `${renderedBoardSize.height}px`,
                        }}>
                            <div className="hex-grid-layer" ref={gridLayerRef} style={{ position: "absolute", left: 0, top: 0, width: layer.width, height: layer.height, transform: `scale(${renderedScale})`, transformOrigin: "top left" }}>
                                {/* hex tiles */}
                                {Array.from({ length: w * h }, (_, pos) => {
                                    const { left, top } = towerHexPixel(pos, w);
                                    const isMove = moveTiles.has(pos) || dashTiles.has(pos);
                                    const inJ = (mode === "disrupt" && nearbyPylon?.tiles[0] === pos) || ((mode === "weapon" || (mode === "jutsu" && !isSelfCastJutsu(selJutsu))) && jutsuRangeTiles.has(pos));
                                    const isGoal = objectiveTileSet.has(pos);
                                    const isBlocked = blockedTileSet.has(pos);
                                    const feat = featureByTile.get(pos);
                                    const boardObject = boardObjectByTile.get(pos);
                                    const dynamicHazard = dynamicHazardByTile.get(pos);
                                    const occupant = actorByTile.get(pos);
                                    const isJutsuMoveTarget = mode === "jutsu"
                                        && !!selJutsu
                                        && isMoveJutsu(selJutsu)
                                        && jutsuRangeTiles.has(pos)
                                        && !isBlocked;
                                    const validGroundTarget = mode === "jutsu"
                                        && selJutsu?.target === "EMPTY_GROUND"
                                        && !isMoveJutsu(selJutsu)
                                        && jutsuRangeTiles.has(pos)
                                        && !isBlocked;
                                    const validAction = isMove
                                        ? (mode === "dash" ? "Dash here" : "Move here")
                                        : mode === "disrupt" && nearbyPylon?.tiles[0] === pos ? "Disrupt pylon here"
                                        : isJutsuMoveTarget ? "jutsu move destination"
                                        : validGroundTarget ? isInstantGroundEffect(selJutsu)
                                            ? `Cast ${selJutsu?.name ?? "jutsu"} across the highlighted field`
                                            : `Place ${selJutsu?.name ?? "jutsu"} here` : undefined;
                                    const danger: string[] = [];
                                    if (strikeTiles.has(pos)) danger.push(`${session.bossStrike?.label ?? "Boss strike"} at round end`);
                                    if (ringTiles.has(pos)) danger.push("Outside the safe ring");
                                    if (crimsonTileSet.has(pos) || hazardTileSet.has(pos)) danger.push("Hazard damage at round end");
                                    const tileFeatures = [
                                        feat ? featureLabel(feat) : undefined,
                                        boardObject ? objectLabel(boardObject) : undefined,
                                        dynamicHazard ? `Geyser vent: ${dynamicHazard.pct}% max HP, erupts every ${Math.max(2, Number(dynamicHazard.everyRounds ?? 3))} rounds` : undefined,
                                    ].filter((label): label is string => Boolean(label));
                                    const tileLabel = buildTowerTileLabel({
                                        position: pos,
                                        width: w,
                                        occupant: occupant?.name,
                                        feature: tileFeatures.length > 0 ? tileFeatures.join(". ") : undefined,
                                        groundEffect: groundEffectByTile.get(pos)?.join("; "),
                                        blocked: isBlocked,
                                        objective: isGoal,
                                        danger,
                                        validAction,
                                    });
                                    const tileActionable = Boolean(validAction && myTurn && !busy);
                                    return (
                                        <button key={pos} type="button" onClickCapture={event => { if (event.detail > 1) event.stopPropagation(); }} onClick={() => onTileClick(pos)} title={tileLabel} aria-label={tileLabel}
                                            data-combat-tile={pos}
                                            onMouseEnter={() => setHoveredTile(pos)}
                                            onMouseLeave={() => setHoveredTile(current => current === pos ? null : current)}
                                            onFocus={() => setHoveredTile(pos)}
                                            onBlur={() => setHoveredTile(current => current === pos ? null : current)}
                                            aria-disabled={!tileActionable} tabIndex={tileActionable ? 0 : -1}
                                            aria-hidden={!tileActionable}
                                            inert={!tileActionable ? true : undefined}
                                            className="tower-hex-tile"
                                            data-move={isMove || undefined} data-range={inJ || undefined}
                                            data-blocked={isBlocked || undefined} data-goal={isGoal || undefined}
                                            style={{
                                                left, top, width: HEX_W, height: HEX_H,
                                                cursor: tileActionable ? "pointer" : "default",
                                            }}>
                                            <svg className="tower-tile-outline" viewBox="0 0 72 42" aria-hidden="true" focusable="false">
                                                <polygon points="18,1.68 54,1.68 72,21 54,40.32 18,40.32 0,21" />
                                            </svg>
                                        </button>
                                    );
                                })}

                                {actionFocusTile != null && (() => {
                                    const { left, top } = towerHexPixel(actionFocusTile, w);
                                    return <div className="tower-action-focus-ring tower-hex-tile" aria-hidden="true"
                                        style={{ left, top, width: HEX_W, height: HEX_H }} />;
                                })()}

                                {/* Authored terrain follows the exact sealed feature and effect footprints. */}
                                {(session.map.features ?? []).map((feat, index) => (
                                    <TowerTerrainZone key={"feature-art-" + index} tiles={feat.tiles} width={w} height={h}
                                        kind={towerFeatureTerrain(feat.kind, feat.kind === "pylon" ? feat.element : undefined, feat.label)} label={featureLabel(feat)} inactive={feat.kind === "pylon" && session.towerTactics?.disruptedPylons.includes(feat.tiles[0])} />
                                ))}
                                <TowerTerrainZone tiles={session.map.objectiveTiles} width={w} height={h} kind="objective" />
                                {(session.groundEffects ?? []).map((zone, index) => (
                                    <TowerTerrainZone key={"ground-art-" + index} tiles={zone.tiles} width={w} height={h}
                                        kind={zone.kind === "occupant" ? "sanctuary" : zone.tags?.some(tag => tag.name === "Poison") ? "poison" : zone.tags?.some(tag => tag.name === "Recoil") ? "recoil" : "curse"}
                                        label={zone.kind === "occupant"
                                            ? "Buff tile: " + zone.rounds + " rounds left. Anyone standing here gains it"
                                            : zone.name + ": " + zone.rounds + " rounds left"} />
                                ))}
                                <TowerTerrainZone tiles={crimsonTiles} width={w} height={h} kind="fire" urgent label="Hazard: burns at round end" />
                                <TowerTerrainZone tiles={strikeTileList} width={w} height={h} kind="strike" urgent
                                    label={(session.bossStrike?.label ?? "Boss strike") + ": erupts at round end"} />
                                <TowerTerrainZone tiles={ringTileList} width={w} height={h} kind="collapse" urgent label="Collapsing arena: damage at round end" />
                                <TowerTerrainZone tiles={soakTileList} width={w} height={h} kind="objective" urgent label={soakStrike?.label ?? ""} />
                                <TowerTerrainZone tiles={channelTileList} width={w} height={h} kind="curse" urgent label={channelStrike?.label ?? ""} />

                                {/* Aiming stays a precise outline above the physical artwork. */}
                                {[{ tiles: instantGroundPreviewTiles, kind: "field" }, { tiles: aoeBurstTiles, kind: "burst" }].flatMap(preview => [...preview.tiles].map(tile => {
                                    const { left, top } = towerHexPixel(tile, w);
                                    return <svg key={preview.kind + tile} className={"tower-target-footprint tower-target-footprint--" + preview.kind}
                                        aria-hidden="true" focusable="false" viewBox="0 0 72 42" style={{ left, top, width: HEX_W, height: HEX_H }}>
                                        <polygon points="18,1.68 54,1.68 72,21 54,40.32 18,40.32 0,21" />
                                    </svg>;
                                }))}

                                {/* Props share the environment's materials and sort by board row. */}
                                {(session.map.features ?? []).map((feat, index) => {
                                    const tile = feat.tiles[0];
                                    return tile == null ? null : <TowerTerrainProp inactive={session.towerTactics?.disruptedPylons.includes(tile)} key={"feature-prop-" + index} tile={tile} width={w} size={62 * TOWER_ENVIRONMENT_PROP_SCALE}
                                        kind={towerFeatureProp(feat.kind, feat.kind === "pylon" ? feat.element : undefined, feat.label)} label={featureLabel(feat)} />;
                                })}
                                {session.map.blockedTiles.map(tile => <TowerTerrainProp key={"obstacle-" + tile} tile={tile} width={w}
                                    kind={towerObstacleProp(session.map.biome)} label="Impassable terrain" size={66} />)}
                                {(session.map.dynamicHazards ?? []).flatMap((hazard, index) => (hazard.tiles ?? []).map(tile => (
                                    <span key={"geyser-" + index + "-" + tile}>
                                        <TowerTerrainZone tiles={singleTile(tile)} width={w} height={h} kind="eruption" urgent={(session.map.nextRoundHazardTiles ?? []).includes(tile)} />
                                        <TowerTerrainProp tile={tile} width={w} kind="geyser" size={54}
                                            label={"Geyser: erupts every " + Math.max(2, Number(hazard.everyRounds ?? 3)) + " rounds for " + hazard.pct + "% max HP"} />
                                    </span>
                                )))}
                                {(session.map.boardObjects ?? []).flatMap((object, index) => (object.tiles ?? []).map(tile => {
                                    const holder = object.kind === "shrine"
                                        ? session.actors.find(actor => actor.hp > 0 && (actor.side === "squad" || actor.side === "enemy") && actor.pos === tile)?.side
                                        : undefined;
                                    return <span key={"object-" + index + "-" + tile}>
                                        <TowerTerrainZone tiles={singleTile(tile)} width={w} height={h} kind={object.kind === "font" ? "healing" : "shrine"} holder={holder} />
                                        <TowerTerrainProp tile={tile} width={w} kind={object.kind} label={objectLabel(object)} size={54} />
                                    </span>;
                                }))}

                                {/* actor orbs (a just-downed fighter stays one beat for its KO sag) */}
                                {session.actors.filter(a => a.hp > 0 || downedHold.includes(a.id)).map(a => {
                                    const { left, top } = towerHexPixel(a.pos, w);
                                    const isBoss = a.id === bossId;
                                    // A transformed boss's aura ring (or its fallback when no alternate art exists).
                                    const bossRing = isBoss && towerBossForm?.aura ? `boss-form-ring${bossFormAuraClass(towerBossForm)}` : "";
                                    const bossBarrierActive = isBoss && bossDossierBarrierActive;
                                    const size = isBoss ? BOSS_ORB : ORB;
                                    const ox = left + HEX_W / 2 - size / 2;
                                    const oy = top + HEX_H * 0.85 - size;
                                    const row = Math.floor(a.pos / w);
                                    const plate = nameplates.get(a.pos);
                                    const targetable = enemiesInRange.has(a.id) && (mode === "attack" || mode === "weapon" || mode === "clear" || (mode === "jutsu" && !!selJutsu && !isSelfCastJutsu(selJutsu) && !isMoveJutsu(selJutsu) && selJutsu.target !== "EMPTY_GROUND"));
                                    // Self-cast jutsu: the player's own orb is the click target.
                                    const selfTargetable = myActor != null && a.id === myActor.id && (
                                        (mode === "jutsu" && !!selJutsu && isSelfCastJutsu(selJutsu))
                                        || mode === "heal"
                                        || mode === "cleanse"
                                        || mode === "item"
                                        || mode === "summon"
                                    );
                                    // A teammate in reach of Guard or an armed heal or shield.
                                    const allyTargetable = alliesInRange.has(a.id);
                                    const guarded = session.actors.some(g => g.guarding === a.id && g.hp > 0);
                                    // While aiming, only actual actor targets may intercept
                                    // the field; inspection must not cover a ground destination.
                                    const inspectable = mode === "idle" || !myTurn;
                                    const actorActionable = targetable || selfTargetable || allyTargetable || inspectable;
                                    const inspected = a.id === actorInspection?.id;
                                    const isActive = a.id === activeId;
                                    const isCompanion = a.character?.companion === true;
                                    const img = isCompanion ? null : avatarFor(a);
                                    const visual = String(a.character?.visual ?? "");
                                    const companionPet = isCompanion ? character.pets?.find(pet => pet.id === visual) : undefined;
                                    const spiritArt = isCompanion ? clanSpiritArtForVisual(visual) : null;
                                    const petArt = spiritArt ? { sprite: spiritArt.sprite, fallback: spiritArt.portrait }
                                        : isCompanion ? petSummonBattleArt(companionPet, visual, a.character?.companionSpecies, sharedImages) : undefined;
                                    const appearance = a.id === myActor?.id ? character : a.character;
                                    const fighterSprite = bundledFighterSprite(appearance, img);
                                    const aiVisual = !isCompanion && (a.side === "npc" || (a.side === "enemy" && !isTeamPvp));
                                    const identity = { name: a.name, portrait: img };
                                    const fallbackSprite = petArt?.fallback || fighterSprite || (aiVisual && visual
                                        ? battlefieldAiSprite(visual, undefined, identity) || defaultAiRivalSprite()
                                        : DEFAULT_PLAYER_BATTLE_SPRITE);
                                    const battleSprite = petArt?.sprite || (isBoss && towerBossForm?.sprite) || fighterSprite
                                        || (aiVisual && publishedAiBattleSprite(visual, sharedImages)) || fallbackSprite;
                                    const model = isCompanion || (isBoss && towerBossForm?.sprite) ? undefined : generatedFighterModel(appearance);
                                    const spriteFacing = battlefieldFacingTowardNearest(a, session.actors, w);
                                    const unknownCombatant = isUnknownCombatant(a);
                                    const ringColor = a.side === "squad" ? "var(--tower-rail-ally)" : a.side === "npc" ? "var(--gold)" : "var(--tower-rail-foe)";
                                    const shownHp = visibleHp(a.id, a.hp, a.maxHp);
                                    const pct = Math.max(0, Math.min(100, (shownHp / Math.max(1, a.maxHp)) * 100));
                                    const badge = (
                                        <span className="tower-actor-label" data-side={plate?.side}
                                            style={{ width: plate?.width ?? size, fontSize: plateSize }}>
                                            <span className="tower-actor-life">
                                                <span style={{ width: `${pct}%`, background: ringColor }} />
                                            </span>
                                            <span className="tower-actor-name">{a.name}</span>
                                        </span>
                                    );
                                    if (a.hp <= 0) {
                                        // A just-downed fighter (see downedHold) stays on the board one
                                        // beat for its KO sag as pure presentation: no button, no target
                                        // tile, no click, nothing for the accessibility tree.
                                        return (
                                            <span key={a.id} className="tower-board-actor tower-board-actor--down" aria-hidden="true"
                                                style={{ position: "absolute", left: ox, top: oy, width: size, zIndex: 30 + row, pointerEvents: "none" }}>
                                                <BattlefieldActor
                                                    side={a.side === "enemy" ? "enemy" : "player"}
                                                    actorId={a.id}
                                                    label={a.name}
                                                    visual={aiVisual && battleSprite === fallbackSprite ? visual : undefined}
                                                    bossPhase={isBoss ? towerBossForm?.seq ?? 0 : undefined}
                                                    fallbackSprite={fallbackSprite}
                                                    sprite={battleSprite}
                                                    model={model}
                                                    facing={spriteFacing}
                                                    style={{ width: size, height: size }}
                                                />
                                                {shownHp > 0 && badge}
                                            </span>
                                        );
                                    }
                                    const actorAriaLabel = `${a.name}, ${Math.max(0, a.hp)} of ${a.maxHp} health${bossBarrierActive ? ". Barrier active" : ""}${guarded ? ". Guarded" : ""}. ${targetable || selfTargetable || allyTargetable ? `Select as target for ${armedActionName ?? "armed action"}` : inspectable ? "Inspect this fighter" : "Not a valid target"}.`;
                                    return (
                                        <button key={a.id} type="button" className="tower-board-actor" onClick={() => onTileClick(a.pos)} id={`tower-board-actor-${a.id}`} data-protected={bossBarrierActive ? "true" : undefined} data-inspected={inspected ? "true" : undefined} onClickCapture={event => { if (event.detail > 1) event.stopPropagation(); }}
                                            data-tower-unknown-combatant-badge={unknownCombatant || undefined}
                                            data-combat-target-tile={a.pos}
                                            aria-disabled={busy || !actorActionable}
                                            tabIndex={!busy && actorActionable ? 0 : -1}
                                            aria-hidden={busy || !actorActionable}
                                            inert={busy || !actorActionable ? true : undefined}
                                            aria-label={actorAriaLabel}
                                            title={`${a.name} ${a.hp}/${a.maxHp}`}
                                            onMouseEnter={a.side === "enemy" ? () => setHoverEnemyPos(a.pos) : undefined}
                                            onMouseLeave={a.side === "enemy" ? () => setHoverEnemyPos(null) : undefined}
                                            style={{ position: "absolute", left: ox, top: oy, width: size, zIndex: 30 + row, cursor: actorActionable ? "pointer" : "default" }}>
                                            <BattlefieldActor
                                                side={a.side === "enemy" ? "enemy" : "player"}
                                                actorId={a.id}
                                                label={a.name}
                                                sprite={battleSprite}
                                                fallbackSprite={fallbackSprite}
                                                model={model}
                                                facing={spriteFacing}
                                                className={[isActive ? "tower-actor-highlight--active" : targetable ? "tower-actor-highlight--target" : selfTargetable || allyTargetable ? "tower-actor-highlight--self" : inspected ? "tower-actor-highlight--inspected" : "", companionPet && petVisualVariantClass(companionPet)].filter(Boolean).join(" ")}
                                                visual={aiVisual && battleSprite === fallbackSprite ? visual : undefined}
                                                bossPhase={isBoss ? towerBossForm?.seq ?? 0 : undefined}
                                                bossAura={isBoss ? towerBossForm?.aura : undefined}
                                                boardPoint={{ left: ox, top: oy }}
                                                summon={isCompanion}
                                                summonPlate={spiritArt?.summon}
                                                style={{
                                                    width: size, height: size,
                                                }}>
                                                {bossBarrierActive && <span className="tower-boss-barrier" aria-hidden="true" />}
                                                {bossRing && <i className={bossRing} aria-hidden />}
                                                {guarded && <span className="tower-guarded-badge" aria-hidden="true"><GiShield /></span>}
                                            </BattlefieldActor>
                                            {badge}
                                        </button>
                                    );
                                })}

                                {/* Server-authored combat VFX (cosmetic; see the stream above). */}
                                {combatVfx.map(renderCombatVfx)}
                                {impactCues.map((cue, index) => {
                                    const point = cue.kind === "boss" && session.status === "done"
                                        ? { x: layer.width / 2, y: 36 }
                                        : tileCenter(cue.tile);
                                    const stack = impactCues.slice(0, index).filter(other => other.actorId === cue.actorId).length;
                                    return <span key={`${cue.actorId}-${cue.kind}`} className={`tower-impact-cue tower-impact-cue--${cue.kind}`} style={{ left: point.x, top: point.y - stack * 28 }} aria-hidden="true">{cue.label}</span>;
                                })}
                                {impactFloaters.map((floater, index) => {
                                    const center = tileCenter(floater.tile);
                                    return <span key={floater.id} className={`tower-impact-floater tower-impact-floater--${floater.kind}`}
                                        style={{ left: center.x, top: center.y - (index % 2) * 12 }} aria-hidden="true">{floater.label}</span>;
                                })}
                            </div>
                        </div>
                        </div>
                    </div>

                    <div className="tower-battle-tabs">
                        <BattleTabBar tab={battleTabs.tab} setTab={battleTabs.setTab} unread={battleTabs.unread} />
                    </div>

                    {/* Keep the rules note outside the fixed-height command/card dock. */}
                    {arenaSuppressedGear && (
                        <p className="tower-arena-loadout-note" role="note">
                            {pvpContextLabel} disables consumables and thrown ammunition. Reusable hand weapons remain available.
                        </p>
                    )}
                    {scrollUses === 0 && <p className="tower-arena-loadout-note" role="note">{SCROLL_OUT}</p>}
                    {session.actors.filter(a => a.side === "squad" && a.character?.[BEAST_CLOAK_WORN_FIELD] === true).map(a => (
                        <p key={a.id} className="tower-arena-loadout-note" role="note">{a.id === myActor?.id ? "You wear" : `${a.name} wears`} the {beastCloakLine()}</p>
                    ))}

                    {/* Action bar — command bar + painted jutsu/weapon/item cards (the main combat UI) */}
                    <CombatActionTray player={character.name} hotkeysActive={myTurn && !busy && session.status === "active"} onDeselect={() => { if (actionInFlightRef.current) return; setMode("idle"); setSelJutsu(null); setSelWeaponId(""); setHoverEnemyPos(null); setHoveredTile(null); setActionFeedback({ phase: "idle" }); }} className="tower-action-dock">
                        <div id="tower-action-guidance" className="tower-sr-only" role={actionFeedback.phase === "error" ? "alert" : "status"} aria-live="polite" aria-atomic="true" aria-busy={busy}>
                            {actionFeedback.phase === "submitting" ? "Submitting " + actionFeedback.label + ". Waiting for the battle result."
                                : actionFeedback.phase === "error" ? actionFeedback.label + " was rejected. " + (reject ?? "Try another action.")
                                : armedActionName ? armedActionName + " armed. " + (actionForecast?.detail ?? "Select a highlighted target.")
                                : !myTurn && session.status === "active" ? (turnLabel || "Waiting for the active fighter") + ". " + (activeActor?.name ?? "Another fighter") + " is acting."
                                : "Choose an action."}
                        </div>
                        {/* Command bar */}
                        <CombatCommandBar style={myTurn ? undefined : { opacity: 0.65 }}>
                            <CombatHotkeyButton action="attack" className={mode === "attack" ? "selected-action" : ""}
                                aria-pressed={mode === "attack"} onClick={() => toggleMode("attack")}
                                disabled={!myTurn || busy || session.activeAp < attackAp}>
                                <i className="cmd-icon" aria-hidden="true"><GiCrossedSwords /></i><span>Attack</span><small>{attackAp} AP | R1</small>
                            </CombatHotkeyButton>
                            <CombatHotkeyButton action="move" className={mode === "move" ? "selected-action" : ""}
                                aria-pressed={mode === "move"} onClick={() => toggleMode("move")}
                                disabled={!myTurn || busy || session.activeAp < moveAp}>
                                <i className="cmd-icon" aria-hidden="true"><GiBootPrints /></i><span>Move</span><small>{moveAp} AP / tile</small>
                            </CombatHotkeyButton>
                            <CombatHotkeyButton action="dash" className={mode === "dash" ? "selected-action" : ""}
                                aria-pressed={mode === "dash"} onClick={() => toggleMode("dash")}
                                disabled={!myTurn || busy || session.activeAp < moveAp}>
                                <i className="cmd-icon" aria-hidden="true"><GiRun /></i><span>Dash</span><small>3 tiles | {moveAp} AP</small>
                            </CombatHotkeyButton>
                            <CombatHotkeyButton action="heal" className={mode === "heal" ? "selected-action" : ""}
                                aria-pressed={mode === "heal"} onClick={() => toggleMode("heal")}
                                title={catacombsHealer ? `Healer: heal yourself or a teammate. 1 chakra per ${CATACOMBS_HEAL_HP_PER_CHAKRA} HP restored.` : undefined}
                                disabled={!myTurn || busy || healCd > 0 || myChakra < (catacombsHealer ? 1 : 10) || session.activeAp < utilityAp}>
                                <i className="cmd-icon" aria-hidden="true"><GiHealing /></i><span>Heal</span><small>{utilityAp} AP · {catacombsHealer ? `1◆/${CATACOMBS_HEAL_HP_PER_CHAKRA} HP` : "10◆"}{healCd > 0 ? ` · CD${healCd}` : ""}</small>
                            </CombatHotkeyButton>
                            <CombatHotkeyButton action="clear" className={mode === "clear" ? "selected-action" : ""}
                                title={`Clear enemy buffs within ${BASIC_CLEAR_RANGE} tiles. Ground effects cannot be cleared.`}
                                aria-pressed={mode === "clear"} onClick={() => toggleMode("clear")}
                                disabled={!myTurn || busy || clearCd > 0 || session.activeAp < utilityAp}>
                                <i className="cmd-icon" aria-hidden="true"><GiMagicSwirl /></i><span>Clear</span><small>{utilityAp} AP · R{BASIC_CLEAR_RANGE}{clearCd > 0 ? ` · CD${clearCd}` : ""}</small>
                            </CombatHotkeyButton>
                            <CombatHotkeyButton action="cleanse" className={mode === "cleanse" ? "selected-action" : ""}
                                title="Remove your negative effects. Ground effects cannot be cleansed."
                                aria-pressed={mode === "cleanse"} onClick={() => toggleMode("cleanse")}
                                disabled={!myTurn || busy || cleanseCd > 0 || session.activeAp < utilityAp}>
                                <i className="cmd-icon" aria-hidden="true"><GiWaterDrop /></i><span>Cleanse</span><small>{utilityAp} AP{cleanseCd > 0 ? ` · CD${cleanseCd}` : " · Ready"}</small>
                            </CombatHotkeyButton>
                            {teammates.length > 0 && (
                                <CombatHotkeyButton action="guard" className={mode === "guard" ? "selected-action" : ""}
                                    title="Stand by a teammate next to you. You take the next hit aimed at them before your next turn."
                                    aria-pressed={mode === "guard"} onClick={() => toggleMode("guard")}
                                    disabled={!myTurn || busy || !!myActor?.guarding || guardable.length === 0 || session.activeAp < GUARD_AP}>
                                    <i className="cmd-icon" aria-hidden="true"><GiShield /></i><span>Guard</span><small>{GUARD_AP} AP{myActor?.guarding ? " · On guard" : " · Ally R1"}</small>
                                </CombatHotkeyButton>
                            )}
                            {(petSeal || summonedCompanion) && (
                                <CombatHotkeyButton action="summon"
                                    className={mode === "summon" && !selSpiritId ? "selected-action" : ""}
                                    aria-pressed={mode === "summon" && !selSpiritId} onClick={() => toggleMode("summon")}
                                    disabled={!myTurn || busy || !petSeal || !!summonedCompanion || !!mySummon || session.activeAp < summonAp}
                                    title={summonedCompanion
                                        ? `${summonedCompanion.name} is already on the field`
                                        : mySummon ? `${mySummon.name} is already at your side: one pet or spirit each`
                                        : `Summon ${petSeal?.name ?? "your active pet"} · ${summonAp} AP${summonAp === 0 ? " · Max-rank Pet Tamer" : ""}`}
                                >
                                    <i className="cmd-icon" aria-hidden="true"><GiPawPrint /></i><span>Summon</span>
                                    <small>{summonedCompanion?.name ?? `${summonAp} AP · ${petSeal?.name ?? "Active pet"}`}</small>
                                </CombatHotkeyButton>
                            )}
                            <CombatHotkeyButton action="endTurn" onClick={() => void send({ type: "wait" })} disabled={!myTurn || busy}>
                                <i className="cmd-icon" aria-hidden="true"><GiSandsOfTime /></i><span>End turn</span><small>Pass</small>
                            </CombatHotkeyButton>
                        </CombatCommandBar>

                        {/* Jutsu / weapon / consumable cards */}
                        {(myJutsu.length > 0 || actionWeapons.length > 0 || actionConsumables.length > 0 || !!spiritState?.granted) && (
                            <div className="jutsu-layout-card combat-jutsu-bar" role="region" aria-label="Jutsu, weapons, and items">
                                <div className="combat-equipped-jutsu-grid" style={myTurn ? undefined : { opacity: 0.65 }}>
                                    {myJutsu.map(j => {
                                        const ck = Number(j.chakraCost ?? 0), st = Number(j.staminaCost ?? 0);
                                        const cd = Number(myActor?.cooldowns?.[j.id ?? ""] ?? 0);
                                        const armed = mode === "jutsu" && selJutsu?.id === j.id;
                                        const effectiveAp = adjustedActionAp(Number(j.ap ?? 40));
                                        const sealed = isElementallySealedForDisplay(myActor?.statuses, j.element, session.round);
                                        // The clan jutsu spends a use of the worn Forbidden Scroll.
                                        const uses = j.id === CLAN_JUTSU_ID ? scrollUses : null;
                                        const afford = session.activeAp >= effectiveAp && myChakra >= ck && myStamina >= st && cd <= 0 && !sealed && uses !== 0;
                                        const art = jutsuArt(j);
                                        return (
                                            <div key={j.id} className={`combat-jutsu-card-wrap${armed ? " selected-action" : ""}${cd > 0 ? " jutsu-cooling" : ""}`}>
                                                {cd > 0 ? <span className="combat-cd-badge combat-jutsu-cd-badge" title={`${cd} round(s) until ready`}><span className="combat-cd-prefix">CD </span>{cd}</span>
                                                    : uses !== null && <span className="combat-cd-badge">{uses}/{CLAN_SCROLL_USES}</span>}
                                                <CombatHotkeyButton action={jutsuHotkey(j.id, myJutsuSlotIds)} type="button"
                                                    className={`combat-jutsu-button${armed ? " selected-action" : ""}${cd > 0 ? " jutsu-on-cooldown" : ""}`}
                                                    title={`${j.name ?? j.id} | ${effectiveAp} AP | R${j.range ?? 1}${ck ? ` | ${ck} CP` : ""}${st ? ` | ${st} SP` : ""}${sealed ? " | Elementally sealed" : ""}${cd > 0 ? ` | CD ${cd}` : ""}${uses === 0 ? ` | ${SCROLL_OUT}` : ""}`}
                                                    aria-pressed={armed} onClick={() => armJutsuCard(j)} disabled={!myTurn || busy || !afford}>
                                                    <span className="combat-jutsu-thumb" style={cardArtBackdrop(art)}><strong className="combat-jutsu-fallback-icon" aria-hidden="true">{towerJutsuFallbackIcon(j)}</strong>{art ? <img src={art} alt="" draggable={false} /> : null}</span>
                                                    <span className="combat-jutsu-name">{j.name ?? j.id}</span>
                                                    <CombatJutsuMeta
                                                        character={character}
                                                        jutsu={{ ...j, ap: effectiveAp }}
                                                        statuses={myActor?.statuses}
                                                        round={session.round}
                                                        activeCooldown={cd}
                                                        sealedResourceCosts={{ chakraCost: ck, staminaCost: st }}
                                                    />
                                                </CombatHotkeyButton>
                                                <button type="button" className="combat-jutsu-help"
                                                    id={`tower-combat-detail-trigger-jutsu-${j.id}`}
                                                    aria-haspopup="dialog"
                                                    aria-controls={`tower-combat-detail-jutsu-${j.id}`}
                                                    aria-expanded={inspectedLoadoutJutsu?.id === j.id}
                                                    aria-label={`View ${j.name ?? "jutsu"} details`}
                                                    onClick={() => setInspectedLoadout(current => current?.kind === "jutsu" && current.id === j.id ? null : { kind: "jutsu", id: String(j.id) })}
                                                    title={`View ${j.name ?? "jutsu"} details`}>
                                                    <span className="combat-help-glyph" aria-hidden="true">?</span>
                                                </button>
                                            </div>
                                        );
                                    })}
                                    {spiritState?.granted && (
                                        <ClanSpiritCards armedId={mode === "summon" ? selSpiritId : null}
                                            disabled={!myTurn || busy || !spiritState.usable}
                                            reason={spiritReason} uses={scrollUses} onPick={armSpiritCard} />
                                    )}
                                    {/* Weapon cards (green) — hand reusable, thrown spends a charge */}
                                    {actionWeapons.map(({ item: wp, thrown, range, left, cd }) => {
                                        const armed = mode === "weapon" && selWeaponId === wp.id;
                                        const ap = adjustedActionAp(Number(wp.apCost ?? 40));
                                        const out = thrown && left <= 0;
                                        const art = itemArt(wp);
                                        return (
                                            <div key={wp.id} className={`combat-jutsu-card-wrap combat-item-card-wrap combat-weapon-card${armed ? " selected-action" : ""}`}>
                                                {cd > 0 && <span className="combat-cd-badge" title={`${cd} round(s) until ready`}>{cd}</span>}
                                                <CombatHotkeyButton action={equipmentHotkey(wp.id, myActor?.character?.equipment)} type="button"
                                                    className={`combat-jutsu-button combat-item-button rarity-${wp.rarity ?? "common"}${armed ? " selected-action" : ""}${cd > 0 ? " jutsu-on-cooldown" : ""}`}
                                                    title={combatItemTooltip(wp, {
                                                        action: thrown ? "Throwable" : "Weapon",
                                                        apCost: ap,
                                                        range,
                                                        charges: thrown ? left : undefined,
                                                        cooldown: cd,
                                                        unavailable: out ? "No uses left" : undefined,
                                                    })}
                                                    aria-pressed={armed} onClick={() => armWeaponCard(wp.id ?? "")}
                                                    disabled={!myTurn || busy || out || cd > 0 || session.activeAp < ap}>
                                                    <span className="combat-jutsu-thumb combat-item-thumb" style={cardArtBackdrop(art)}><strong className="combat-jutsu-fallback-icon" aria-hidden="true"><GameArtIcon kind="attack" size={25} /></strong>{art ? <img src={art} alt="" draggable={false} /> : null}</span>
                                                    <span className="combat-jutsu-name">{wp.name ?? "Weapon"}</span>
                                                    <span className="combat-jutsu-info">{ap} AP | R{range}{thrown ? ` | ×${left}` : ""}{cd > 0 ? ` | CD ${cd}` : ""}</span>
                                                </CombatHotkeyButton>
                                                <button type="button" className="combat-jutsu-help"
                                                    id={`tower-combat-detail-trigger-item-${wp.id}`}
                                                    aria-haspopup="dialog"
                                                    aria-controls={`tower-combat-detail-item-${wp.id}`}
                                                    aria-expanded={inspectedLoadoutWeapon?.item.id === wp.id}
                                                    aria-label={`View ${wp.name ?? "weapon"} details`}
                                                    onClick={() => setInspectedLoadout(current => current?.kind === "weapon" && current.id === wp.id ? null : { kind: "weapon", id: String(wp.id) })}
                                                    title={`View ${wp.name ?? "weapon"} details`}>
                                                    <span className="combat-help-glyph" aria-hidden="true">i</span>
                                                </button>
                                            </div>
                                        );
                                    })}
                                    {/* Consumable cards (red) — potions / combat items, used on self */}
                                    {actionConsumables.map(({ item: cs, left, cd }) => {
                                        const armed = mode === "item" && selWeaponId === cs.id;
                                        const ap = adjustedActionAp(Number(cs.apCost ?? 35));
                                        const art = itemArt(cs);
                                        return (
                                            <div key={cs.id} className={`combat-jutsu-card-wrap combat-item-card-wrap combat-consumable-card${armed ? " selected-action" : ""}`}>
                                                {cd > 0 && <span className="combat-cd-badge" title={`${cd} round(s) until ready`}>{cd}</span>}
                                                <CombatHotkeyButton action={equipmentHotkey(cs.id, myActor?.character?.equipment)} type="button" aria-pressed={armed} className={`combat-jutsu-button combat-item-button rarity-${cs.rarity ?? "common"}${armed ? " jutsu-armed" : ""}${cd > 0 ? " jutsu-on-cooldown" : ""}`}
                                                    title={combatItemTooltip(cs, { action: "Consumable", apCost: ap, charges: left, cooldown: cd })}
                                                    onClick={() => { if (cs.id) armWeaponCard(cs.id, "item"); }}
                                                    disabled={!myTurn || busy || left <= 0 || cd > 0 || session.activeAp < ap}>
                                                    <span className="combat-jutsu-thumb combat-item-thumb" style={cardArtBackdrop(art)}><strong className="combat-jutsu-fallback-icon" aria-hidden="true"><GameArtIcon kind="vitality" size={25} /></strong>{art ? <img src={art} alt="" draggable={false} /> : null}</span>
                                                    <span className="combat-jutsu-name">{cs.name ?? "Item"}</span>
                                                    <span className="combat-jutsu-info">{ap} AP | Use ×{left}{cd > 0 ? ` | CD ${cd}` : ""}</span>
                                                </CombatHotkeyButton>
                                            </div>
                                        );
                                    })}
                                </div>
                                {inspectedLoadoutJutsu && (
                                    <CombatDetailPortal
                                        id={`tower-combat-detail-jutsu-${inspectedLoadoutJutsu.id}`}
                                        labelId={`tower-combat-detail-label-jutsu-${inspectedLoadoutJutsu.id}`}
                                        triggerId={`tower-combat-detail-trigger-jutsu-${inspectedLoadoutJutsu.id}`}
                                        onClose={() => setInspectedLoadout(null)}
                                    >
                                        <div className="combat-jutsu-detail-header">
                                            <div><strong id={`tower-combat-detail-label-jutsu-${inspectedLoadoutJutsu.id}`}>{inspectedLoadoutJutsu.name ?? "Jutsu"}</strong><small>{isTeamPvp ? `${pvpContextLabel} loadout` : isStoryTrial ? 'Encounter loadout' : isPractice ? 'Practice loadout' : isWorldBoss ? 'Raid loadout' : isCaravanAmbush ? 'Caravan loadout' : isHunt ? 'Hunt loadout' : 'Locked Tower loadout'}</small></div>
                                            <button type="button" data-combat-detail-close aria-label="Close combat details" onClick={() => setInspectedLoadout(null)}>×</button>
                                        </div>
                                        <div className="combat-jutsu-detail-grid">
                                            <span><strong>Type:</strong> {inspectedLoadoutJutsu.type ?? "Jutsu"}</span>
                                            <span><strong>Element:</strong> {inspectedLoadoutJutsu.element ?? "None"}</span>
                                            <span><strong>AP:</strong> {adjustedActionAp(Number(inspectedLoadoutJutsu.ap ?? 40))}</span>
                                            <span><strong>Range:</strong> {inspectedLoadoutJutsu.range ?? 1}</span>
                                            <span><strong>Effect Power:</strong> {inspectedEffectPower}</span>
                                            <span><strong>Cooldown:</strong> {inspectedLoadoutJutsu.cooldown ?? 0}</span>
                                            <span><strong>Chakra Cost:</strong> {inspectedLoadoutJutsu.chakraCost ?? 0}</span>
                                            <span><strong>Stamina Cost:</strong> {inspectedLoadoutJutsu.staminaCost ?? 0}</span>
                                        </div>
                                        {inspectedTargeting && <p className="combat-jutsu-detail-desc"><strong>{inspectedTargeting.short}:</strong> {inspectedTargeting.detail}</p>}
                                        {inspectedLoadoutDescription && <p className="combat-jutsu-detail-desc">{inspectedLoadoutDescription}</p>}
                                        {inspectedJutsuDetail && (
                                            <div className="combat-jutsu-effects-list">
                                                <JutsuEffectCards jutsu={inspectedJutsuDetail} scaledEffectPower={inspectedEffectPower} masteryLevel={inspectedMastery} />
                                            </div>
                                        )}
                                    </CombatDetailPortal>
                                )}
                                {inspectedLoadoutWeapon && (
                                    <CombatDetailPortal
                                        id={`tower-combat-detail-item-${inspectedLoadoutWeapon.item.id}`}
                                        labelId={`tower-combat-detail-label-item-${inspectedLoadoutWeapon.item.id}`}
                                        triggerId={`tower-combat-detail-trigger-item-${inspectedLoadoutWeapon.item.id}`}
                                        onClose={() => setInspectedLoadout(null)}
                                    >
                                        <div className="combat-jutsu-detail-header">
                                            <div><strong id={`tower-combat-detail-label-item-${inspectedLoadoutWeapon.item.id}`}>{inspectedLoadoutWeapon.item.name ?? "Weapon"}</strong><small>{isTeamPvp ? `${pvpContextLabel} equipment` : isStoryTrial ? 'Encounter equipment' : isPractice ? 'Practice equipment' : isWorldBoss ? 'Raid equipment' : isCaravanAmbush ? 'Caravan equipment' : isHunt ? 'Hunt equipment' : 'Locked Tower equipment'}</small></div>
                                            <button type="button" data-combat-detail-close aria-label="Close combat details" onClick={() => setInspectedLoadout(null)}>×</button>
                                        </div>
                                        <div className="combat-jutsu-detail-grid">
                                            <span><strong>AP:</strong> {adjustedActionAp(Number(inspectedLoadoutWeapon.item.apCost ?? 40))}</span>
                                            <span><strong>Range:</strong> {inspectedLoadoutWeapon.range}</span>
                                            <span><strong>Mode:</strong> {inspectedLoadoutWeapon.thrown ? "Thrown" : "Reusable"}</span>
                                            <span><strong>Charges:</strong> {inspectedLoadoutWeapon.thrown ? inspectedLoadoutWeapon.left : "—"}</span>
                                            <span><strong>Cooldown:</strong> {inspectedLoadoutWeapon.cd}</span>
                                            <span><strong>Rarity:</strong> {inspectedLoadoutWeapon.item.rarity ?? "Common"}</span>
                                        </div>
                                    </CombatDetailPortal>
                                )}
                            </div>
                        )}
                    </CombatActionTray>

                    <PlainCombatBattleLog
                        className="tower-mobile-battle-log"
                        lines={displayLog}
                        currentRound={session.round}
                        turnLabel={turnLabel || "Battle resolved"}
                        selfName={character.name}
                        oppName={bossActor?.name ?? enemies[0]?.name ?? "Enemy"}
                        ariaLive={isTeamPvp ? "off" : "polite"}
                    />
                </main>

                {/* Enemy + log rail */}
                <aside className="tower-roster-rail tower-enemy-rail" style={{ minWidth: 0 }} aria-label={isTeamPvp ? "Rival Team and battle log" : "Enemies and battle log"}>
                    {focusedEnemy && <TowerCombatantHud actor={hudActor(focusedEnemy)} avatar={avatarFor(focusedEnemy) ?? fallbackArtFor(focusedEnemy)}
                        healthLabel={isWorldBoss && focusedEnemy.id === bossId ? worldBossHealthLabel : undefined}
                        label={focusedEnemy.id === bossId ? "Enemy commander" : isTeamPvp ? "Rival fighter" : "Enemy fighter"}
                        active={focusedEnemy.id === activeId}
                        onInspect={() => inspectActor(focusedEnemy, `tower-dossier-${focusedEnemy.id}`)} />}
                    <BossFormChip view={towerBossForm} />
                    <RailHeader icon="sword" label={isTeamPvp ? "Rival Team" : "Enemies"} accent="var(--tower-rail-foe)" />
                    <div className="tower-roster-list">
                        {enemies.map(a => <ActorCard key={a.id} actor={a} round={session.round} highlight={a.id === activeId} avatar={avatarFor(a)} fallbackArt={fallbackArtFor(a)}
                            selected={a.id === inspectedEnemyId}
                            inspectionInline={inlineInspection} onInspect={() => inspectActor(a, `tower-roster-actor-${a.id}`)} />)}
                    </div>
                    <PlainCombatBattleLog
                        className="tower-rail-battle-log"
                        lines={displayLog}
                        currentRound={session.round}
                        turnLabel={turnLabel || "Battle resolved"}
                        selfName={character.name}
                        oppName={bossActor?.name ?? enemies[0]?.name ?? "Enemy"}
                        ariaLive={isTeamPvp ? "off" : "polite"}
                    />
                    {isTeamPvp && (
                        <div className="tower-sr-only" role="status" aria-live="polite" aria-atomic="true">
                            {session.log[session.log.length - 1] ?? "The Team Arena match is ready."}
                        </div>
                    )}
                </aside>
            </div>

            {!inlineInspection && fighterDetails}

            {/* Result overlay */}
            {session.status === "done" && resultReady && (renderResult ? renderResult({
                won: session.winner === 'squad', draw: session.winner === 'draw', terminalReason: session.terminalReason,
                settleState: settlement.phase === 'error' ? 'failed' : settlement.phase,
                settleResult: settlement.customResult, retry: () => void performSettlement(), onExit: exitResult,
            }) : isSpire && spireMeta ? (
                // ── Endless Spire — cinematic ascension result ──
                <div className="tower-completion-overlay">
                    <div ref={resultDialogRef} className={`tower-completion-card ${session.winner === "squad" ? "win" : "loss"}`}
                        role="dialog" aria-modal="true" aria-labelledby="tower-spire-result-title" tabIndex={-1}
                        style={{ ["--boss-accent" as string]: spireMeta.boss.accent, ["--boss-glow" as string]: spireMeta.boss.glow }}>
                        <TowerResultHeader titleId="tower-spire-result-title"
                            title={session.winner === "squad" ? `Floor ${spireMeta.tier} ascended` : "Turned back"}
                            chapter="Endless Spire" encounter={`Floor ${spireMeta.tier} · ${spireMeta.boss.name}`} />
                        <div className="tower-completion-body">
                        {session.winner === "squad" ? (
                            <>
                                {spireMeta.isMilestone && (
                                    <div className="tower-result-milestone-receipt">Title unlocked: <b>{spireMeta.milestoneTitle}</b></div>
                                )}
                                <div className="tower-completion-reward">
                                    {/* settle.results is keyed by the canonical ownerSlug (settle.ts),
                                        not the display name — look it up by meSlug, and only claim a
                                        banked/paid state once the member's result actually arrives. */}
                                    {settlement.response?.results[meSlug]
                                        ? <span className={settlement.response.results[meSlug]!.paid ? undefined : "hint"}>
                                            {towerRewardReceiptText(settlement.response.results[meSlug]!, true)}
                                        </span>
                                        : <span className="hint">{settlement.phase === "error" ? "Your rewards are not saved yet." : "Saving your rewards…"}</span>}
                                </div>
                                {milestoneReceipts}
                                {settlement.phase === 'settled' && mySettlementResult?.paid && <p className="spire-result-sub">
                                    {spireMeta.tier < 20 ? <>Floor <b>{spireMeta.tier + 1}</b> now open.</> : <>The Spire is conquered.</>}
                                </p>}
                            </>
                        ) : (
                            <>
                                <p className="spire-result-sub">The {spireMeta.boss.name} holds Floor {spireMeta.tier}. Regroup and climb again. Retries are free.</p>
                            </>
                        )}
                        <TowerBattleDebrief session={session} score={mySettlementResult?.score} teamLabel={isTeamPvp ? "Team" : "Squad"} />
                        {towerRecordReceipts}
                        {settlementNotice}
                        {completionActions("Leave the Spire")}
                        </div>
                    </div>
                </div>
            ) : (
                // Story and shared Tower encounters use the same restrained result frame.
                <div className="tower-completion-overlay">
                    <div ref={resultDialogRef} className={`tower-completion-card ${session.winner === "squad" ? "win" : "loss"}`} role="dialog" aria-modal="true" aria-labelledby="tower-story-result-title" tabIndex={-1}>
                        <TowerResultHeader titleId="tower-story-result-title"
                            title={isPractice ? (session.winner === "squad" ? "Boss defeated" : "Practice ended") : isClanBoss ? clanReceipt.defeated ? 'Clan boss defeated' : 'Assault ended' : isWorldBoss ? worldBossResult.title : isCaravanAmbush ? (session.winner === 'squad' ? 'The road is open' : 'The escort has ended') : isHunt ? (session.winner === 'squad' ? 'Hunt encounter cleared' : 'Hunt encounter ended') : isTeamPvp
                                ? session.winner === "squad" ? "Team victory" : session.winner === "draw" ? "Match draw" : "Team defeated"
                                : session.winner === "squad" ? `Floor ${session.floor} cleared` : `Floor ${session.floor} failed`}
                            chapter={isPractice ? "Weekly practice" : isClanBoss ? 'Weekly Clan Boss' : isWorldBoss ? 'World Boss Event' : isCaravanAmbush ? 'Sunscar Dispatch' : isHunt ? 'Shinobi Outpost' : isTeamPvp ? pvpContextLabel : sealedStoryFloor?.chapterTitle || "Battle Towers"}
                            encounter={clanBossResult?.encounter ?? (isWorldBoss ? `${phaseBoss?.name ?? "World Boss"}: Raid` : isCaravanAmbush ? combatFloor?.name : !isTeamPvp ? sealedStoryFloor?.name : pvpContextLabel === 'Team Arena' ? "Competitive exhibition" : undefined)}
                            art={isPractice ? enemyAvatarOverride : isClanBoss && phaseBoss ? avatarFor(phaseBoss) ?? undefined : isWorldBoss && enemyAvatarOverride ? enemyAvatarOverride : storyTheme?.backdropImage} />
                        <div className="tower-completion-body">
                        <TowerBattleDebrief session={session} score={mySettlementResult?.score} teamLabel={isTeamPvp || isWorldBoss ? "Team" : "Squad"}
                            roundsLabel={clanBossResult?.roundsLabel}
                            objectiveLabel={clanBossResult?.objective ?? (isWorldBoss ? worldBossResult.objective : undefined)}
                            worldBossReceipt={settlement.worldBossReceipt} />
                        {isTeamPvp && pvpContextLabel === 'Team Arena' && <p className="hint">Competitive exhibition complete · no rating, items, or progression rewards. The winning team earns a ryo purse by time in the fight.</p>}
                        {eventResultHint && <p className="hint">{eventResultHint}</p>}
                        {!isPractice && !isTeamPvp && !isWorldBoss && !isClanBoss && !isHunt && !isCaravanAmbush && session.winner === "squad" && (
                            settlement.response?.results[meSlug]
                                ? <p className="tower-completion-reward">{towerRewardReceiptText(settlement.response.results[meSlug]!, false)}</p>
                                : <p className="hint">{settlement.phase === "error" ? "Your rewards are not saved yet." : "Saving your rewards…"}</p>
                        )}
                        {settlement.gearLine && <p className="tower-completion-reward" data-testid="tower-gear-drop">{settlement.gearLine}</p>}
                        {settlement.purseLine && <p className="tower-completion-reward" data-testid="tower-activity-purse">{settlement.purseLine}</p>}
                        {milestoneReceipts}
                        {storyFieldReport && <p className="tower-result-milestone-receipt">{storyFieldReport}</p>}
                        {!isWorldBoss && !isClanBoss && towerRecordReceipts}
                        {settlementNotice}
                        {completionActions(isClanBoss ? 'Return to Clan Boss' : isPractice ? 'Return to Weekly Boss' : isWorldBoss ? worldBossReturnLabel : isCaravanAmbush ? 'Return to the caravan' : isHunt ? 'Return to the map' : isTeamPvp ? `Return to ${pvpContextLabel}` : "Leave the Tower")}
                        </div>
                    </div>
                </div>
            ))}
        </ShinobiCombatShell>
    );
}

// ── Tile fill (feature tint + state highlight) ───────────────────────────────
function SettlementStatusNotice({ state, required, onRetry, onLeave, primaryRef }: { state: SettlementState; required: boolean; onRetry: () => void; onLeave?: () => void; primaryRef?: RefObject<HTMLButtonElement | null> }) {
    if (!required || state.phase === "settled") return null;
    if (state.phase === "error") {
        return (
            <div className="tower-settlement-status tower-settlement-status--error" role="alert">
                <strong>Your result is not saved yet</strong>
                <span>{state.message ?? "The server did not confirm your result."} Your completed run is still saved.</span>
                <button ref={primaryRef} type="button" onClick={onRetry}>Try again</button>
                {onLeave && <button type="button" onClick={onLeave}>Leave and recover later</button>}
            </div>
        );
    }
    return (
        <div className="tower-settlement-status" role="status" aria-live="polite">
            <strong>{state.attempts > 1 ? `Trying again (attempt ${state.attempts})…` : "Saving your result…"}</strong>
            <span>{onLeave ? "Waiting for confirmation. You can leave this view and recover the saved result later." : "Keep this result open until the server confirms it."}</span>
            {onLeave && <button ref={primaryRef} type="button" onClick={onLeave}>Leave and recover later</button>}
        </div>
    );
}

function featureLabel(feat: TowerFeature): string {
    if (feat.kind === "pylon") return `${feat.label ?? "Pylon"}: +${feat.percent}% ${feat.element} / −${feat.percent}% ${feat.weakenElement} (attacking from here)`;
    if (feat.kind === "ward") return `${feat.label ?? "Ward"}: −${feat.percent}% damage taken while standing here`;
    return `${feat.label ?? "Hazard"}: ${feat.percent}% max HP if you end the round here`;
}

function towerEnemyIntent(actor: TowerActor, session: TowerSession): string {
    if (session.bossStrike?.kind === "channel" && actor.id === session.phaseState.bossId) return `Channelling ${session.bossStrike.label}`;
    if (session.bossStrike && actor.id === session.phaseState.bossId) {
        return `${session.bossStrike.label} on ${session.bossStrike.tiles.length} marked tile${session.bossStrike.tiles.length === 1 ? "" : "s"}`;
    }
    const targetMode = String(actor.character.aiTargetMode ?? "");
    const target = targetMode === "support" ? "Hunt support"
        : targetMode === "squishiest" ? "Hunt weakest guard"
            : targetMode === "lowest-hp" ? "Finish wounded targets" : "Pressure nearest target";
    const jutsu = Array.isArray(actor.character.jutsu) ? actor.character.jutsu as JutsuLike[] : [];
    const ready = jutsu
        .filter(entry => Number(actor.cooldowns?.[String(entry.id ?? "")] ?? 0) <= 0)
        .sort((a, b) => Number(b.effectPower ?? 0) - Number(a.effectPower ?? 0))[0];
    return ready?.name ? `${target} · ${ready.name} ready` : target;
}

function ActorCard({ actor, round, highlight, avatar, fallbackArt, ally, selected, inspectionInline, onInspect }: { actor: TowerActor; round: number; highlight: boolean; avatar: string | null; fallbackArt: string; ally?: boolean; selected?: boolean; inspectionInline?: boolean; onInspect?: () => void }) {
    const pct = Math.max(0, Math.min(100, (actor.hp / Math.max(1, actor.maxHp)) * 100));
    const dead = actor.hp <= 0;
    const accent = actor.side === "squad" ? "var(--tower-rail-ally)" : actor.side === "npc" ? "var(--gold)" : "var(--tower-rail-foe)";
    const visibleStatuses = [...activeCombatDisplayStatuses(actor.statuses, round)]
        .sort((a, b) => Number(b.source === "item-smoke-bomb") - Number(a.source === "item-smoke-bomb"));
    const cardStyle: CSSProperties = {
        display: "flex", gap: 8, alignItems: "center", width: "100%", padding: "5px 7px", marginBottom: 5,
        borderRadius: 0, background: selected ? "var(--sj-surface-raised)" : highlight ? "var(--sj-surface-high)" : "var(--sj-surface-low)",
        border: `1px solid ${selected ? "var(--sj-gold-bright)" : highlight ? "var(--sj-gold)" : "var(--sj-border-soft)"}`,
        color: "inherit", textAlign: "left" as const, opacity: dead ? 0.4 : 1,
    };
    const content = (
        <>
            <div style={{ width: 28, height: 28, borderRadius: 0, flexShrink: 0, overflow: "hidden", border: `2px solid ${accent}`, display: "flex", alignItems: "center", justifyContent: "center", background: "var(--sj-surface-low)" }}>
                {avatar ? <img src={avatar} alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} /> : <img src={fallbackArt} alt="" style={{ width: "100%", height: "100%", objectFit: "contain" }} />}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.78rem", gap: 4 }}>
                    <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{ally && <GameIcon name="shield" size={12} style={{ color: "var(--tower-hud-gold)", verticalAlign: "-1px", marginRight: 4 }} />}{actor.name}{ally ? " (protect)" : ""}</strong>
                    <span style={{ color: "var(--text-dim)", flexShrink: 0 }}>{Math.max(0, actor.hp)}/{actor.maxHp}</span>
                </div>
                <div style={{ height: 5, background: "var(--sj-void)", borderRadius: 0, marginTop: 3 }}>
                    <div style={{ width: `${pct}%`, height: "100%", borderRadius: 0, background: dead ? "var(--slate-600)" : accent }} />
                </div>
                {actor.side === "squad" && (
                    <div style={{ display: "flex", gap: 3, marginTop: 2 }}>
                        <MiniBar val={actor.chakra} max={actor.maxChakra} color="var(--sj-gold)" />
                        <MiniBar val={actor.stamina} max={actor.maxStamina} color="var(--tower-rail-ally)" />
                    </div>
                )}
                {visibleStatuses.length > 0 && (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 2, marginTop: 3 }}>
                        {visibleStatuses.slice(0, 8).map((st, i) => <StatusChip key={i} status={st} />)}
                    </div>
                )}

            </div>
        </>
    );
    if (onInspect) {
        return <button type="button" className="tower-roster-actor-button" style={cardStyle} onClick={onInspect}
            id={`tower-roster-actor-${actor.id}`} aria-haspopup={inspectionInline ? undefined : "dialog"} aria-controls="tower-fighter-details" aria-pressed={selected} title={`Inspect ${actor.name}`}>{content}</button>;
    }
    return <div style={cardStyle}>{content}</div>;
}

// Short, color-coded badge for a buff/debuff/DoT on an actor card (green = positive,
// red = negative). Full name + percent/turns on hover.
const STATUS_ABBR: Record<string, string> = {
    "Increase Damage Given": "+DMG", "Decrease Damage Given": "−DMG",
    "Increase Damage Taken": "+VULN", "Decrease Damage Taken": "−VULN",
    "Increase Heal": "+HEAL", "Lifesteal": "LIFE", "Reflect": "RFLCT", "Absorb": "ABSRB",
    "Poison": "PSN", "Wound": "BLEED", "Drain": "DRAIN", "Stun": "STUN", "Stunned": "STUN",
    "Shield": "SHLD", "Barrier": "WALL", "Bloodline Seal": "BL-SEAL", "Elemental Seal": "EL-SEAL",
    "Buff Prevent": "NO-BUFF", "Debuff Prevent": "WARD", "Recoil": "RECOIL", "Ignition": "IGNITE",
};
function StatusChip({ status }: { status: TowerStatus }) {
    const positive = status.kind === "positive";
    const name = status.source === "item-smoke-bomb" ? "Smoke Bomb" : status.name;
    const label = status.source === "item-smoke-bomb" ? "SMOKE" : STATUS_ABBR[name] ?? name.slice(0, 5).toUpperCase();
    // Lag/Overclock are a flat AP swing (their stored % is never read); a Wound/Drain
    // tick lands in full.
    const value = name === "Lag" ? ` +${TEMPO_AP_SWING} AP`
        : name === "Overclock" ? ` −${TEMPO_AP_SWING} AP`
        : status.percent ? ` ${status.percent}%`
        : (name === "Wound" || name === "Drain") && status.amount != null
            ? ` ${Math.round(status.amount)}/turn`
            : "";
    const detail = `${name}${value}${status.rounds ? ` · ${status.rounds} turn${status.rounds !== 1 ? "s" : ""}` : ""}`;
    return (
        <span title={detail} style={{
            fontSize: 8, fontWeight: 800, padding: "0 3px", borderRadius: 0, lineHeight: "12px", letterSpacing: 0.2,
            color: positive ? "var(--green-300)" : "var(--red-300)",
            background: positive ? "rgba(34,197,94,0.22)" : "rgba(239,68,68,0.22)",
            border: `1px solid ${positive ? "rgba(34,197,94,0.5)" : "rgba(239,68,68,0.5)"}`,
        }}>{label}</span>
    );
}

/** Thin chakra / stamina bar under a squad card's HP bar. */
function MiniBar({ val, max, color }: { val: number; max: number; color: string }) {
    const pct = Math.max(0, Math.min(100, (val / Math.max(1, max)) * 100));
    return (
        <div style={{ flex: 1, height: 3, background: "var(--sj-void)", borderRadius: 0, overflow: "hidden" }}>
            <div style={{ width: `${pct}%`, height: "100%", background: color }} />
        </div>
    );
}

function RailHeader({ icon, label, accent, mt }: { icon: GameIconName; label: string; accent: string; mt?: number }) {
    return (
        <div style={{ display: "flex", alignItems: "center", gap: 7, margin: `${mt ?? 0}px 0 8px`, padding: "5px 8px", borderRadius: 0, background: "var(--sj-surface-high)", borderLeft: `3px solid ${accent}` }}>
            <GameIcon name={icon} size={15} style={{ color: "var(--tower-hud-gold)", flexShrink: 0 }} />
            <strong style={{ fontSize: "0.88rem", letterSpacing: 0.3 }}>{label}</strong>
        </div>
    );
}
