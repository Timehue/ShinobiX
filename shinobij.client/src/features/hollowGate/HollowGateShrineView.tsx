/*
 * Hollow Gate and quest Rifts share the underground three-quarter camera.
 *
 * Tap a known tile to run along the path, or use WASD or the arrows
 * to walk one step at a time. A minimap in the side panel keeps
 * the whole floor legible while the camera stays close.
 *
 * Quest rifts use the shared underground terrain; legacy atlas floor stamps
 * must not cover its continuous rock, passage art and lighting. Assigned
 * content icons remain available in every run.
 */
import { sharedAvatarFor } from "../../lib/shared-avatar";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import "../../styles/index/33-hollow-gate-cinematic.css";
import "../../styles/index/29-clan-exchange-storefront.css";
import type { CSSProperties } from "react";
import { HollowGateAvatar } from "./HollowGateAvatar";
import { HOLLOW_GATE_STEP_MS } from "./use-hollow-gate-walk";
import { deepFoe, type DeepRegion } from '../../../../shared/deep-shrine';
import { questRift, riftCast, riftFoe, type RiftId } from '../../../../shared/rift-guardians';
import { readRiftPatrol } from '../../lib/rift-patrol';
import { deviceCue, deviceInfo } from '../../lib/deep-device';
import { prisonArt, prisonName } from '../../../../shared/drowned-prison';
import { ExpeditionActor } from '../../components/underground/ExpeditionActor';
import { ExpeditionDirections } from '../../components/underground/ExpeditionDirections';
import { attention, facesRight, nearbyFigure, residentAttention } from '../../components/underground/actor-motion';
import { faultEdges, groundInView, guardianFlank, lowerCaption, placeNames, project, sceneBoard, sceneCell } from '../../components/underground/projection';
import { useExpeditionCamera } from '../../components/underground/use-expedition-camera';
import { hollowTheme, riftCourtFor } from '../../components/underground/finishes';
import { FloodWheel } from './FloodWheel';
import { battlefieldAiSprite, publishedAiBattleSprite } from '../../lib/battlefield-actor-art';
import { HollowHoundFigure } from "./HollowHoundFigure";
import { useSectorModelPins } from "../../lib/sector-model-pins";
import { isPlayerModel, starterModel, useSprintStyle } from "../../lib/player-model";
import { usePlayerGaits, useWorldModelArtBase } from "../../lib/sector-obstacles";
import { HollowGateEventDialog } from './HollowGateEventDialog';
import { hollowGateWandererArt, hollowGateWandererFriendly, hollowGateWandererName, hollowGateWandererOrigin } from '../../../../shared/hollow-gate-wanderers';
import { pursuitForFloor, pursuitGuides } from '../../../../shared/hollow-pursuit';
import './pursuit.css';
import { UndergroundJournal } from '../../components/UndergroundJournal';
import { SealRelay } from '../../components/SealRelay';
import { trailMembers } from '../../components/underground/party-formation';
import { TrailFigures } from '../../components/TrailFigures';
import type { RelayView } from '../../../../shared/seal-relay';
import { UndergroundSectorTerrain } from '../../components/UndergroundSectorTerrain';
import { UndergroundAtmosphere } from '../../components/UndergroundAtmosphere';
import { undergroundFeatureBlocks } from '../../../../shared/underground-floor-collision';
import { undergroundRooms } from '../../lib/underground-sector-camera';
import { riftArrivalRoom, riftBreachSites } from '../../lib/rift-breach-layout';
import { HollowGateBossCinematic } from "./HollowGateBossCinematic";
import { HollowGateShardBar } from "../../components/HollowGateShardBar";
import type { HollowGateConsumableScope } from "../../lib/hollow-gate-consumable-confirmation";
import { GameArtIcon } from "../../components/GameArtIcon";
import { HOLLOW_GATE_ICON_KEY, HOLLOW_GATE_ICON_ROLES } from "../../data/hollow-gate-atlas";
import { HOLLOW_GATE_TILE_ART, hollowGateIntroPagesFor } from "../../data/hollow-gate-flavor";
import { computeHollowGateSight, computeHollowGateVisible } from "../../lib/hollow-gate-visibility";
import { hollowGateSecretSealed } from "../../lib/hollow-gate-secrets";
import { HollowGateFissureArt } from "../../components/HollowGateFissureArt";

/** Painted weakened-rock decal for a sealed secret passage. */
const CAVERN_CRACKED_WALL_ART = "/underground/cavern-cracked-wall-v1.webp";
/** Painted props that stand on the chamber floors instead of UI badges
 *  (shinobij.client/art-source/hollow-gate-cavern-chambers.json). */
const PAINTED_PROP: Partial<Record<HollowGateTileKind, string>> = {
    descend: "/underground/cavern-prop-descend-v1.webp", exit: "/underground/cavern-prop-exit-v1.webp",
    chest: "/underground/cavern-prop-chest-v1.webp", shard_vein: "/underground/cavern-prop-shard-vein-v1.webp",
    shrine: "/underground/cavern-prop-shrine-v1.webp", story: "/underground/cavern-prop-story-v1.webp",
    locked: "/underground/cavern-prop-locked-v1.webp",
};
import { useFissureClock } from '../../lib/use-fissure-clock';
import { hollowGateArenaFissures, hollowGateFissureState, type HollowGateFissureState } from "../../lib/hollow-gate-arena";
import { hollowGateBossDisplayName, hollowGateRunMaxFloor } from "../../lib/hollow-gate-variant";
import { hollowGateClawBackPreview } from "../../lib/hollow-gate-run";
import { hollowGateAffixById, hollowGateNextDepthCap } from "../../../../shared/hollow-gate-depth";
import {
    HOLLOW_GATE_ALPHA_CINEMATIC,
    HOLLOW_GATE_HOUND_COMBAT,
    hollowGateHoundCombatImage,
    hollowGateAlphaCinematicImage,
    hollowGateLegacyRoomPrefabs,
    hollowGatePassageArt,
    hollowGateRoomArt,
    hollowGateFloorProfile,
    victoryStory,
    hollowGateRiftFloorProfile,
} from "../../lib/hollow-gate-presentation";
import type { HollowGateEventModal } from "../../lib/hollow-gate-tile";
import { isPetOnExpedition } from "../../lib/pet";
import { formatCompact, formatExact } from '../../lib/format-number';
import {
    playGameSfx,
    primeGameAudio,
    startGameAmbience,
    stopGameAmbience,
} from "../../lib/game-audio";
import type { Character, HollowGateShrineRun, HollowGateTile, HollowGateTileKind, VersionedCharacterCommit } from "../../types/character";

const nativePresentationStyle0 = { color: "var(--sj-gold-bright)", letterSpacing: 2 } satisfies import('react').CSSProperties;
const nativePresentationStyle1 = { margin: "0 0 12px", color: "var(--sj-text-primary)" } satisfies import('react').CSSProperties;
const nativePresentationStyle2 = { background: "rgba(23,21,20,0.7)", border: "1px solid rgba(168,85,247,0.3)", borderRadius: 8, padding: 10, fontSize: 12 } satisfies import('react').CSSProperties;
const nativePresentationStyle3 = { margin: "0 0 6px", color: "#d0b17b" } satisfies import('react').CSSProperties;
const nativePresentationStyle4 = { background: "rgba(168,85,247,0.12)", padding: 10, borderRadius: 6 } satisfies import('react').CSSProperties;


type HiddenChamberState = { searched: boolean; relicTaken: boolean } | null;

const BOSS_INTRO_SESSION_PREFIX = "shinobix:hollow-gate-alpha-intro:";
const RIFT_DISTORTION_LABEL: Record<string, { label: string; detail: string }> = {
    "echoed-cache": { label: "Echoed Cache", detail: "One existing chest is marked on each floor. Its usual chest contents are unchanged." },
    "echoed-threat": { label: "Echoed Threat", detail: "One existing battle is marked on each floor. Enemy and reward rules are unchanged." },
    "resonant-vein": { label: "Resonant Vein", detail: "One existing shard vein is marked on each floor. Its usual contents are unchanged." },
};
const bossIntroSeenKeys = new Set<string>();

function bossIntroWasSeen(key: string): boolean {
    if (bossIntroSeenKeys.has(key)) return true;
    try {
        const seen = sessionStorage.getItem(`${BOSS_INTRO_SESSION_PREFIX}${key}`) === "1";
        if (seen) bossIntroSeenKeys.add(key);
        return seen;
    } catch {
        return false;
    }
}

function rememberBossIntro(key: string): void {
    bossIntroSeenKeys.add(key);
    try {
        sessionStorage.setItem(`${BOSS_INTRO_SESSION_PREFIX}${key}`, "1");
    } catch {
        // The cinematic remains dismissible when storage is unavailable.
    }
}

/** The shrine's admin-assigned content icons (game art fallback when absent).
 *  Floors and walls are the room paintings, so no atlas floor stamps remain. */
type HollowGateCellArt = {
    pickRoleIconImage: (role: string, idx: number) => string | undefined;
};

// Deterministic cell-index hash so a given cell always picks the same
// variant (no flicker between renders). Standard 32-bit mixing constant.
function variantPick(idx: number, count: number): number {
    if (count <= 1) return 0;
    return ((idx * 2654435761) >>> 0) % count;
}

function hollowGateCellArt(sharedImages: Record<string, string>): HollowGateCellArt {
    // Variant-aware icon lookup for a content role (chest, battle, etc.).
    // Tries shrine:icon-<role>-1..N in deterministic hash order, falls back
    // to shrine:icon-<role> (legacy single-icon assignments).
    const roleIconPools = new Map<string, string[]>();
    return {
        pickRoleIconImage(role, idx) {
            const cfg = HOLLOW_GATE_ICON_ROLES[role];
            if (!cfg) return undefined;
            let assigned = roleIconPools.get(role);
            if (!assigned) {
                assigned = [];
                if (cfg.count > 1) {
                    for (let i = 1; i <= cfg.count; i += 1) {
                        const image = sharedImages[HOLLOW_GATE_ICON_KEY(`${role}-${i}`)];
                        if (image) assigned.push(image);
                    }
                }
                if (assigned.length === 0) {
                    const fallback = sharedImages[HOLLOW_GATE_ICON_KEY(role)];
                    if (fallback) assigned.push(fallback);
                }
                roleIconPools.set(role, assigned);
            }
            if (assigned.length === 0) return undefined;
            return assigned.length === 1 ? assigned[0] : assigned[variantPick(idx, assigned.length)];
        },
    };
}

function iconSlotIdFor(k: HollowGateTileKind): string | null {
    if (k === "pet_event") return "pet";
    if (k === "pet_battle") return "petbattle";
    if (k === "tile_game") return "tilegame";
    if (k === "shard_vein") return "shardvein";
    if (k === "empty" || k === "wall") return null;
    return k;
}

const sentry = (kind: HollowGateTileKind) => kind === 'battle' || kind === 'elite';

type HollowGateCellProps = {
    inTorchlight?: boolean;
    /** Undefined for other encounters. A null base uses the bundled hound pose. */
    houndArtBase?: string | null;
    prisonFloor?: number;
    region?: DeepRegion;
    rift?: RiftId;
    guardian?: string | null;
    guardianName?: string; guardianKind?: string; lookRight?: boolean; captionBelow?: boolean; siteShift?: number;
    wheel?: 'ready' | 'spent';
    i: number; x: number; y: number; tile: HollowGateTile;
    wall: boolean;
    visible: boolean; known: boolean; isPlayer: boolean; isDest: boolean; clickable: boolean;
    isDetourChest: boolean; isRiftSignal: boolean; roamerOrigin: boolean;
    /** A sealed secret passage: drawn as cracked rock, walk into it to break through. */
    secret?: boolean;
    /** A boss-arena fissure and where it is in its rhythm. */
    fissure?: HollowGateFissureState; edges?: string;
    /** Only the cells whose label uses them get these; every other cell's stay undefined. */
    playerName?: string; detourExtraSteps?: number; riftLabel?: string;
    art: HollowGateCellArt; onPick: (idx: number) => void;
};

/**
 * One board cell. Memoized on what it draws, so a step re-renders the cells
 * whose light, occupancy or contents changed rather than every cell of the
 * floor, and a reply that only moves torch or threat re-renders none.
 */
const HollowGateCell = memo(function HollowGateCell({ i, x, y, tile, wall,
    visible, known, isPlayer, isDest, clickable, isDetourChest, isRiftSignal, roamerOrigin, secret = false, fissure, edges, playerName, detourExtraSteps, riftLabel, art, onPick, houndArtBase, prisonFloor, region, inTorchlight, wheel, rift, guardian, guardianName, guardianKind, lookRight, captionBelow, siteShift }: HollowGateCellProps) {
    // The deeper sentries stand guard in torchlight. Seeing one neither
    // spends its encounter nor writes a visit to the sealed floor.
    const revealed = tile.revealed || ((region || rift) && inTorchlight && sentry(tile.kind));
    const fogCls = visible ? "hg-lit" : known ? "hg-dim" : "hg-dark";

    // The room paintings are the floor: cells draw no texture of their own.
    // Traps and surprise encounters stay concealed until revealed.
    const isSurpriseKind = tile.kind === "trap"
        || tile.kind === "battle"
        || tile.kind === "elite"
        || tile.kind === "pet_event"
        || tile.kind === "pet_battle";

    // ── Icon: atlas image (shrine:icon-<slot>) or themed game art ────
    const showIcon = tile.kind !== 'npc' && !roamerOrigin && !wall && (visible || known) && !(isSurpriseKind && !revealed) && tile.kind !== "empty";
    const spentTrap = known && revealed && tile.kind === 'trap' && tile.resolved;
    const iconSlotId = showIcon ? iconSlotIdFor(tile.kind) : null;
    const regionalEnemy = (region || rift) && ['battle','elite','boss','tile_game','pet_battle'].includes(tile.kind);
    const iconImage = iconSlotId && !regionalEnemy ? art.pickRoleIconImage(iconSlotId, i) : undefined;
    const iconArtKind = tile.terrain === "door" ? "gate" : HOLLOW_GATE_TILE_ART[tile.kind] ?? "warning";
    const showHound = showIcon && visible && !isPlayer && !secret && !tile.resolved && !iconImage
        && (tile.kind === 'boss' || (revealed && ['battle','elite','pet_battle','tile_game'].includes(tile.kind)));
    // A remembered floor tile alone cannot reveal an encounter.
    const watchman = rift && showHound && tile.kind !== 'boss'
        ? riftFoe(rift, tile.kind === 'elite' ? 'elite' : 'battle') : undefined;
    const siteArt = !showIcon ? undefined
        : tile.kind === 'chest' && tile.resolved ? '/underground/open-relic-v1.webp'
        : PAINTED_PROP[tile.kind];
    const eventArt = !showIcon || iconImage ? undefined
        : tile.kind === 'trap' ? spentTrap ? 'spent-trap' : 'live-trap'
        : tile.kind === 'pet_event' ? 'pet-meeting'
        : watchman ? watchman.visual
        : tile.kind === 'tile_game' && !prisonFloor && !region ? 'tile-table'
        : tile.kind === 'pet_battle' && !prisonFloor && !region ? 'pet-rival'
        : undefined;
    const fallbackIcon = showIcon && <span className="hg-icon" aria-hidden="true"><GameArtIcon kind={iconArtKind} size={22} /></span>;

    const rank = tile.kind === 'boss' ? 'boss' : tile.kind === 'elite' ? 'elite' : 'battle';
    const foe = region && showHound ? deepFoe(region, rank) : undefined;
    const waterLabel = known && !secret && (wheel && region ? deviceInfo[region][0] + ', ' + (wheel === 'ready' ? deviceInfo[region][1] : 'spent')
        : wheel ? wheel === 'ready' ? 'Floodgate, step here to release the current' : 'Floodgate, spent'
        : prisonFloor && showHound ? prisonName(prisonFloor, rank) : foe?.name ?? watchman?.name ?? (showHound ? guardianName : undefined));
    const tileLabel = isPlayer
        ? `${playerName}, current location${spentTrap ? ', spent trap, safe to cross' : ''}, row ${y + 1}, column ${x + 1}`
        : !known
            ? `Unknown tile, row ${y + 1}, column ${x + 1}`
            : secret
                ? `Cracked wall, row ${y + 1}, column ${x + 1}${clickable ? ", press Enter to break through" : ""}`
            : wall
                ? `Wall, row ${y + 1}, column ${x + 1}`
                : `${fissure ? `Fire fissure, ${fissure === "erupting" ? "erupting, cannot cross now" : fissure === "warning" ? "glowing, erupts next" : "cool, safe to cross"}; ` : ""}${isDetourChest ? `Optional echo cache, standard chest contents, about ${detourExtraSteps ?? 0} extra route steps; ` : ""}${isRiftSignal ? `Weekly Rift signal for ${riftLabel}; ` : ""}${spentTrap ? 'Spent trap, safe to cross' : showIcon ? tile.kind.replaceAll("_", " ") : "explored floor"}, row ${y + 1}, column ${x + 1}${clickable ? ", press Enter to walk here" : ""}`;

    return (
        <div
             title={waterLabel || (secret && known ? 'Cracked wall' : wall || !known ? undefined : spentTrap ? 'Spent trap (safe to cross)' : showIcon ? tile.kind.replaceAll('_', ' ') : 'Explored floor')}
             role="gridcell"
             aria-label={waterLabel ? waterLabel + ', ' + tileLabel : tileLabel}
             data-caption-below={captionBelow || undefined}
             data-alpha={showHound && !region && !prisonFloor && tile.kind === 'boss' && houndArtBase !== undefined || undefined}
             aria-rowindex={y + 1}
             aria-colindex={x + 1}
             aria-current={isPlayer ? "location" : undefined}
             tabIndex={clickable ? 0 : -1}
             className={`hg-cell ${fogCls}${secret ? " hg-secret" : ""}${clickable ? " hg-clickable" : ""}${isDest ? " hg-dest" : ""}${isDetourChest ? " hg-detour-cache" : ""}${isRiftSignal ? " hg-rift-signal" : ""}`}
             style={siteShift ? { ...sceneCell(x, y), "--site-shift": siteShift + "px" } as CSSProperties : sceneCell(x, y)}
             onClick={clickable ? () => onPick(i) : undefined}
             onKeyDown={clickable ? (event) => {
                 if (event.key !== "Enter" && event.key !== " ") return;
                 event.preventDefault();
                 onPick(i);
             } : undefined}
         >
             {clickable && (secret || wheel || showIcon) && <span className="scene-hit" aria-hidden="true" />}
             {secret && known && <img className="hg-secret-decal" src={CAVERN_CRACKED_WALL_ART} alt="" aria-hidden="true" />}
             {fissure && known && <HollowGateFissureArt state={fissure} index={i} edges={edges} />}
             {wheel && known && !secret && <FloodWheel region={region} spent={wheel === 'spent'} />}
             {spentTrap && !isPlayer && <span className="hg-spent-trap" aria-hidden="true">Spent</span>}
             {isDetourChest && <span className="hg-detour-mark" aria-hidden="true">✦</span>}
             {isRiftSignal && <span className="hg-rift-mark" aria-hidden="true">◈</span>}
             {known && (tile.kind === 'descend' || tile.kind === 'exit' || tile.kind === 'boss') && <span className="hg-cave-waypoint" aria-hidden="true">{tile.kind === 'descend' ? '↓ Deeper' : tile.kind === 'exit' ? '↑ Exit' : tile.resolved ? 'Cleared' : prisonFloor ? 'Ferryman' : guardianName || 'Boss'}</span>}
             {siteArt ? <img className="hg-painted-prop hg-waypoint-prop" src={siteArt} alt="" aria-hidden="true" draggable={false} />
             : eventArt ? <><img className={rank === 'elite' ? 'hg-painted-prop hg-foe-elite' : 'hg-painted-prop'} data-site={eventArt} data-rank={tile.kind}
                     src={`/underground/${eventArt}-v1.webp`} alt="" aria-hidden="true" draggable={false} />
                  {(watchman || eventArt === 'pet-rival' || eventArt === 'pet-meeting')
                      && <ExpeditionActor kind={eventArt} right={lookRight} seed={String(i)} />}</>
             : guardian && showIcon && !iconImage && !tile.resolved && !isPlayer
                 ? <><img className="hg-painted-prop rift-guardian" src={guardian} draggable={false} alt="" />
                    {guardianKind && <ExpeditionActor kind={guardianKind} right={lookRight} />}</>
             : iconImage ? (
                 <img
                     src={iconImage}
                     alt=""
                     aria-hidden="true"
                     className="hg-icon-img"
                 />
             ) : foe ? <><img className={'hg-spirit hg-foe-' + rank} data-foe={rank} data-rank={rank} draggable={false} alt="" src={foe.avatarImage} />
                   <ExpeditionActor kind={foe.visual} right={lookRight} seed={String(i)} /></>
             : showHound && prisonFloor ? <><img className={'hg-spirit hg-foe-' + rank} data-foe={tile.kind} draggable={false} alt="" src={prisonArt(tile.kind === 'boss')} />
                   <ExpeditionActor kind={tile.kind === 'boss' ? 'ferryman' : 'escaped-spirit'} right={lookRight} seed={String(i)} /></>
             : showHound && houndArtBase !== undefined ? <HollowHoundFigure key={houndArtBase} artBase={houndArtBase} index={i} right={lookRight} />
             : fallbackIcon}
        </div>
    );
});

type HollowGateShrineViewProps = {
    character: Character;
    currentConsumableScope: () => HollowGateConsumableScope | null;
    hollowGateRun: HollowGateShrineRun;
    hollowGateLog: string[];
    sharedImages: Record<string, string>;
    hollowGateIntroPage: number | null;
    setHollowGateIntroPage: (page: number | null) => void;
    hollowGateEvent: HollowGateEventModal;
    hollowGateHiddenChamber: HiddenChamberState;
    moveHollowGatePlayer: (dx: number, dy: number) => void;
    onTileClick: (idx: number) => void;
    walkTarget: number | null;
    setHollowGateRun: React.Dispatch<React.SetStateAction<HollowGateShrineRun | null>>;
    onVersionedCharacter: VersionedCharacterCommit;
    pushHollowGateLog: (line: string) => void;
    petEligible: boolean;
    exitPending: boolean;
    onEmergencyForfeit: () => void;
    onSearchHiddenChamber: () => void;
    onTakeHiddenChamberRelic: () => void;
    onCloseHiddenChamber: () => void;
    /** Reopens the deep stair below a cleared block boss (its tile no longer fires). */
    onDeepStair?: () => void;
};

export function HollowGateShrineView({
    character,
    currentConsumableScope,
    hollowGateRun,
    hollowGateLog,
    sharedImages,
    hollowGateIntroPage,
    setHollowGateIntroPage,
    hollowGateEvent,
    hollowGateHiddenChamber,
    moveHollowGatePlayer,
    onTileClick,
    walkTarget,
    setHollowGateRun,
    onVersionedCharacter,
    pushHollowGateLog,
    petEligible,
    exitPending,
    onEmergencyForfeit,
    onSearchHiddenChamber,
    onTakeHiddenChamberRelic,
    onCloseHiddenChamber,
    onDeepStair,
}: HollowGateShrineViewProps) {
    const {portraitModels} = useSectorModelPins();
    const run = hollowGateRun;
    const [trail, setTrail] = useState<RelayView | null>(null);
    const receiveTrail = useCallback((view: RelayView | null) => {
        setTrail(view);
        const patrol = view?.patrol;
        if (!view || !patrol?.length || !view.members.some(m => m.self && m.trail?.floor === run.floor)) return;
        setHollowGateRun(current => {
            if (!current || current.runToken !== run.runToken || current.floor !== run.floor || current.variant
                || current.activeCombat || current.wanderers?.length !== patrol.length
                || (current.wanderers[0]?.patrolAt ?? 0) >= (patrol[0]?.patrolAt ?? 0)
                || patrol.some((n, i) => current.wanderers?.[i]?.nodeId !== n.nodeId)) return current;
            return { ...current, wanderers: patrol.map((n, i) => ({ ...n, spent: n.spent || current.wanderers?.[i]?.spent })) };
        });
    }, [run.floor, run.runToken, setHollowGateRun]);
    const party = !run.variant && run.runToken && !run.completed && trail?.members.some(m => m.self && m.trail?.floor === run.floor)
        ? trail : null;
    const maxHp = Math.max(1, character.maxHp);
    const hp = Math.min(maxHp, Math.max(0, character.hp));
    const rift = questRift(run.variant?.id);
    const isQuestRift = run.variant?.id.startsWith('rift-') === true;
    const chamberBounds = useMemo(() => undergroundRooms(run.tiles, run.width), [run.tiles, run.width]);
    // Two signpost breaches: the arrival room and the way down. One list feeds
    // both the painted stone (terrain) and its energy overlay, so they agree.
    const cryptFloor = run.roomPrefabs != null;
    const watch = run.wanderers?.find(n => !hollowGateWandererFriendly(n) && !n.spent && n.pursuit);
    const rule = watch?.pursuit ?? run.wanderers?.[0]?.pursuit;
    const prison = rule === 'tide';
    const water = run.wanderers?.[0]?.sluices;
    const device = !run.variant ? run.wanderers?.[0]?.device : undefined;
    const region = device?.region;
    const tide = water?.current ? 'current' : run.wanderers?.[0]?.beat === 'High water' ? 'high' : 'low';
    const guide = rule && pursuitGuides[rule];
    const watchArt = !run.variant ? `depth-${rule}`
        : pursuitForFloor(run.floor, run.variant.id) ? `watch-${run.variant.id}` : undefined;
    const breachSites = useMemo(() => isQuestRift ? riftBreachSites(run.tiles, run.width, riftArrivalRoom(run.tiles, run.width, cryptFloor)) : [],
        [isQuestRift, run.tiles, run.width, cryptFloor]);
    // computeHollowGateVisible reads only the board, its size and the position,
    // so a server reply that moves torch, threat or wanderers reuses the set.
    const { tiles: runTiles, width: runWidth, height: runHeight, playerX: runPlayerX, playerY: runPlayerY, diviner: runDiviner } = run;
    const visibleSet = useMemo(() => computeHollowGateSight({ tiles: runTiles, width: runWidth, height: runHeight,
        playerX: runPlayerX, playerY: runPlayerY, diviner: runDiviner } as HollowGateShrineRun),
    [runTiles, runWidth, runHeight, runPlayerX, runPlayerY, runDiviner]);
    // Divination reveals encounters across the floor. A nearby hunter's
    // reaction and tracks still depend on the light in the current room.
    const torchlight = useMemo(() => (region || rift) && runDiviner
        ? computeHollowGateVisible({ tiles: runTiles, width: runWidth, height: runHeight, playerX: runPlayerX, playerY: runPlayerY } as HollowGateShrineRun)
        : visibleSet, [region, rift, runDiviner, runTiles, runWidth, runHeight, runPlayerX, runPlayerY, visibleSet]);
    // Known = currently visible ∪ previously explored (stepped OR ever seen) —
    // the click-to-walk surface and the "map memory" fog tier.
    const knownSet = useMemo(() => {
        const known = new Set(visibleSet);
        runTiles.forEach((t, i) => { if (t.revealed || t.seen) known.add(i); });
        return known;
    }, [visibleSet, runTiles]);
    // The terrain painter draws a sealed secret passage as plain rock.
    const terrainTiles = useMemo(() => runTiles.some(hollowGateSecretSealed)
        ? runTiles.map((t) => (hollowGateSecretSealed(t) ? { ...t, terrain: "wall" as const } : t))
        : runTiles, [runTiles]);
    const cellArt = useMemo(() => hollowGateCellArt(sharedImages), [sharedImages]);
    const modelArtBase = useWorldModelArtBase();
    const playerGaits = usePlayerGaits();
    const sprintStyle = useSprintStyle();
    const equipped = isPlayerModel(character.playerModel) ? character.playerModel : undefined;
    const playerPortrait = character.avatarImage || sharedAvatarFor(sharedImages, character.name) || cellArt.pickRoleIconImage("you", 0);
    const floorFeatures = run.floorFeatures;
    const blockedCells = useMemo(() => {
        const blocked = new Set<number>();
        for (let i = 0; i < runTiles.length; i += 1) if (undergroundFeatureBlocks(floorFeatures, i)) blocked.add(i);
        return blocked;
    }, [floorFeatures, runTiles.length]);
    // Cells call the latest click handler through a stable function, so App's
    // per-render callback does not re-render every cell.
    const onTileClickRef = useRef(onTileClick);
    useLayoutEffect(() => { onTileClickRef.current = onTileClick; });
    const pickTile = useCallback((idx: number) => onTileClickRef.current(idx), []);
    const [journalOpen, setJournalOpen] = useState(false);
    const [shortScreen] = useState(() => typeof window !== 'undefined' && window.matchMedia?.('(max-height: 700px)'));
    const [watchOpen, setWatchOpen] = useState(() => !shortScreen || !shortScreen.matches);
    useEffect(() => {
        if (!shortScreen) return;
        const rotate = () => setWatchOpen(!shortScreen.matches);
        shortScreen.addEventListener('change', rotate);
        return () => shortScreen.removeEventListener('change', rotate);
    }, [shortScreen]);
    const hiddenChamberOpen = hollowGateHiddenChamber !== null;
    useEffect(() => {
        primeGameAudio(["ambience-hollow", "omen", "paper", "reveal", "mythic"]);
        startGameAmbience("ambience-hollow", { gain: 0.026, fadeMs: 1400 });
        return () => stopGameAmbience(700);
    }, []);
    useEffect(() => {
        const kind = hollowGateEvent?.kind;
        if (kind === "chest") playGameSfx("reveal", { gain: 0.56 });
        else if (kind === "locked") playGameSfx("omen", { gain: 0.52 });
        else if (kind === "story") playGameSfx("paper", { gain: 0.62 });
    }, [hollowGateEvent?.kind]);
    useEffect(() => {
        if (hiddenChamberOpen) playGameSfx("reveal", { gain: 0.68 });
    }, [hiddenChamberOpen]);
    const pet = character.pets.find(p => p.id === character.activePetId);
    const shrineBg = sharedImages["shrine:hollow-gate-background"];
    const cardBackground = shrineBg
        ? `linear-gradient(180deg, rgba(23,21,20,0.78), rgba(14,13,13,0.88)), url(${shrineBg}) center/cover no-repeat`
        : "var(--sj-surface-high)";
    const maxFloor = hollowGateRunMaxFloor(run);
    // Stable art props, so the memoized terrain is not redrawn on every step
    // or fissure beat (a fresh object each render would defeat its memo).
    const runFloor = run.floor, savedPrefabs = run.roomPrefabs;
    // A floor from before the crypt board has no prefab record; its rooms
    // still get the painting nearest their shape. (Same object while saved.)
    const runRoomPrefabs = useMemo(() => savedPrefabs ?? hollowGateLegacyRoomPrefabs(runTiles, runWidth), [savedPrefabs, runTiles, runWidth]);
    const roomArt = useMemo(() => hollowGateRoomArt(runFloor, runFloor >= maxFloor, runRoomPrefabs, isQuestRift),
        [runFloor, maxFloor, runRoomPrefabs, isQuestRift]);
    const passageArt = hollowGatePassageArt(runFloor, isQuestRift);
    const introPages = hollowGateIntroPagesFor(run.variant, prison);
    const bossName = hollowGateBossDisplayName(run);
    const floorProfile = isQuestRift ? hollowGateRiftFloorProfile(run.floor, maxFloor, bossName, rift) : hollowGateFloorProfile(run.floor, prison, region);
    const lootAtRisk = hollowGateClawBackPreview(character, run);
    const ryoAtRisk = lootAtRisk.ryo ?? 0, shardsAtRisk = lootAtRisk.hollowShards ?? 0;
    const isFinalFloor = run.floor >= maxFloor;
    const weeklyAffix = hollowGateAffixById(run.weeklyAffixId);
    const bossCleared = Boolean(run.completed) || run.tiles.some(t => t.kind === "boss" && t.resolved);
    const deepStairCap = isFinalFloor && bossCleared && !run.activeCombat ? hollowGateNextDepthCap({ floorDepth: maxFloor, variantId: run.variant?.id }) : null;
    // "Go deeper" on the victory screen: open the stair once that modal has
    // closed (the stair is a modal of its own, refused while another is open).
    const deepStairQueued = useRef(false);
    useEffect(() => {
        if (!deepStairQueued.current || hollowGateEvent) return;
        deepStairQueued.current = false;
        if (deepStairCap) onDeepStair?.();
    }, [hollowGateEvent, deepStairCap, onDeepStair]);
    const isHoundBoss = bossName.toLowerCase().includes("hound");
    const guardianId = rift ? riftCast[rift][2] : isQuestRift ? run.variant?.bossAiId : undefined;
    const guardian = isQuestRift ? battlefieldAiSprite(guardianId, sharedImages) : null;
    const guardianKind = guardianId?.startsWith('rift-boss-') && !publishedAiBattleSprite(guardianId, sharedImages)
        ? guardianId.replace('rift-boss-', 'rift-') : undefined;
    const houndArtBase = !isQuestRift && hollowGateHoundCombatImage(sharedImages) === HOLLOW_GATE_HOUND_COMBAT
        && !sharedImages['hollow-gate:hound:combat'] ? modelArtBase : undefined;
    const bossIntroKey = `${run.runToken || run.serverSeed || character.name || "local"}:${run.floor}`;
    const [dismissedBossIntroKey, setDismissedBossIntroKey] = useState<string | null>(null);
    const showBossIntro = hollowGateIntroPage === null
        && !hollowGateEvent
        && !hollowGateHiddenChamber
        && isFinalFloor
        && (isHoundBoss || ((prison || region) && !bossCleared))
        && !run.completed
        && dismissedBossIntroKey !== bossIntroKey
        && !bossIntroWasSeen(bossIntroKey);
    const court = isQuestRift ? riftCourtFor(run.variant?.id) : undefined;
    const floorStyle = {
        ...(region ? { "--depth-art": `url(/underground/depth-${region}-v1.webp)` } : {}),
        ...(court ? {
            "--court-cast": court.gate,
            "--court-hue": court.hue + 'deg',
            "--court-painting": `url('/underground/watch-${run.variant!.id}-v1.webp')`,
        } : {}),
        "--hg-step-duration": `${HOLLOW_GATE_STEP_MS}ms`,
        ...(!isQuestRift ? {
            "--hg-floor-accent": floorProfile.accent,
            "--hg-floor-accent-soft": floorProfile.accentSoft,
            "--hg-floor-fog": floorProfile.fog,
        } : {}),
        background: cardBackground,
        color: "var(--sj-gold-bright)",
        padding: 16,
        borderRadius: 12,
    } as CSSProperties;

    const dismissBossIntro = () => {
        rememberBossIntro(bossIntroKey);
        setDismissedBossIntroKey(bossIntroKey);
    };

    // Measure the play area again on rotation or split-screen resize.
    const viewportRef = useRef<HTMLDivElement | null>(null);
    const [vp, setVp] = useState({ w: 0, h: 0 });
    useLayoutEffect(() => {
        const el = viewportRef.current;
        if (!el) return;
        const ro = new ResizeObserver(() => {
            const r = el.getBoundingClientRect();
            setVp(prev => (prev.w === r.width && prev.h === r.height ? prev : { w: r.width, h: r.height }));
        });
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    const playerRoom = run.tiles[run.playerY * run.width + run.playerX]?.roomId;
    const roomBreach = breachSites.find(site => site.roomId === playerRoom && site.cells.every(i => visibleSet.has(i)));
    const guardianTile = useMemo(() => runTiles.findIndex((t, i) => t.kind === 'boss' && !t.resolved && visibleSet.has(i)), [runTiles, visibleSet]);
    const scene = hollowTheme(runFloor, isQuestRift, prison);
    const { camera, zoom } = useExpeditionCamera({ width: vp.w, height: vp.h },
        { tiles: terrainTiles, width: runWidth, rooms: chamberBounds, known: knownSet }, runPlayerX, runPlayerY, roomBreach, false, guardianTile);
    // Boss arena fissures (lib/hollow-gate-arena): tick once per beat, and only
    // while at least one fissure is in view, so a beat re-renders just those cells.
    const fissures = useMemo(() => hollowGateArenaFissures({ tiles: runTiles, width: runWidth }), [runTiles, runWidth]);
    const fissuresInSight = fissures.size > 0 && [...fissures.keys()].some((i) => visibleSet.has(i) && groundInView(camera, i, runWidth));
    const arenaNow = useFissureClock(fissuresInSight);
    const keepers = useMemo(() => [...visibleSet].filter(i => runTiles[i]?.kind === 'npc' && !runTiles[i].resolved),
        [visibleSet, runTiles]);
    const wanderersInSight = useMemo(() => run.wanderers?.filter(npc => !npc.spent && visibleSet.has(npc.tile)) ?? [],
        [run.wanderers, visibleSet]);
    const playerTile = runPlayerY * runWidth + runPlayerX;
    const patrol = useMemo(() => rift && run.wanderers && readRiftPatrol(run.wanderers, torchlight, playerTile, runWidth),
        [rift, run.wanderers, torchlight, playerTile, runWidth]);
    const footprint = patrol?.footprint;
    const cue = device && watch ? deviceCue(device, playerTile, run.wanderers?.[0]?.beat) : patrol?.cue;
    const residents = useMemo(() => wanderersInSight.map(npc => {
        const friendly = hollowGateWandererFriendly(npc);
        const ally = party?.members.find(m => !m.self && m.trail?.foe?.node === npc.nodeId);
        const swept = !friendly && prison && tide === 'current';
        const reading = patrol?.readings.get(npc.tile);
        if (reading) return { npc, tile: npc.tile, name: hollowGateWandererName(npc), friendly, ...reading, target: reading.target ?? playerTile };
        const intent = ally ? 'engaged' : swept || npc.lured ? 'swept' : npc.hunting ? 'hunt' : undefined;
        const subtitle = ally ? 'Fighting ' + ally.name : npc.lured ? 'Drawn to scales' : swept ? 'In the current' : npc.hunting ? 'Hostile · Hunting you' : undefined;
        return { npc, tile: npc.tile, name: hollowGateWandererName(npc), friendly, intent, subtitle, target: ally?.trail?.tile ?? playerTile } as const;
    }), [wanderersInSight, party, prison, tide, playerTile, patrol]);
    const encounters = useMemo(() => {
        const targets = [];
        for (const i of visibleSet) {
            const t = runTiles[i];
            if (t && (t.revealed || ((region || rift) && torchlight.has(i) && sentry(t.kind))) && !t.resolved && !hollowGateWandererOrigin(run.wanderers, i)
                && (t.kind === 'battle' || t.kind === 'elite' || t.kind === 'pet_battle' || t.kind === 'pet_event')) targets.push({ tile: i });
        }
        return targets;
    }, [runTiles, visibleSet, run.wanderers, region, rift, torchlight]);
    const occupants = useMemo(() => [
        ...keepers.map(tile => ({ tile, name: 'Shrine Keeper' })), ...residents, ...encounters,
    ], [keepers, residents, encounters]);
    const partners = useMemo(() => trailMembers(party, runTiles, playerTile, runWidth, guardianTile, occupants),
        [party, runTiles, playerTile, runWidth, guardianTile, occupants]);
    const actors = useMemo(() => [...occupants, ...partners], [occupants, partners]);
    const watching = nearbyFigure(playerTile, runWidth, [guardianTile, ...residents.map(r => r.tile), ...keepers, ...encounters.map(e => e.tile)]);
    const captionBelow = guardianTile >= 0 && lowerCaption(guardianTile, playerTile, runWidth, actors);
    const nameplates = useMemo(() => {
        const controls = [];
        if (!journalOpen && (camera.w < 620 || camera.h < 310))
            controls.push({ x: camera.w - 96, y: camera.h - 30, halfWidth: 96, halfHeight: 29 });
        if (cue) controls.push({ x: 104, y: 29, halfWidth: 104, halfHeight: 26 });
        const sites = [];
        for (const tile of visibleSet) {
            const kind = runTiles[tile]?.kind;
            const name = kind === 'descend' ? 'Deeper' : kind === 'exit' ? 'Exit'
                : device?.sites.includes(tile) ? deviceInfo[device.region][0] : water?.wheels.includes(tile) ? 'Floodgate' : '';
            if (name && tile !== playerTile) sites.push({ tile, name, site: true });
        }
        return placeNames(camera, runWidth, playerTile, guardianTile, [...actors, ...sites], captionBelow, controls);
    }, [camera, runWidth, playerTile, guardianTile, actors, captionBelow, cue, journalOpen, visibleSet, runTiles, device, water]);
    const tilePx = camera.tile;
    const boardH = run.height * tilePx;

    return (
                        <div className={`card hollow-gate-shrine underground-world underground-world--cave${prison ? ' underground-world--prison' : ''}${isQuestRift ? ' underground-world--rift' : ''}`} data-region={region} data-hg-rift={isQuestRift ? run.variant?.id : undefined} data-hg-depths={maxFloor} data-hg-floor={floorProfile.floor} data-hg-loot-at-risk={Boolean(ryoAtRisk || shardsAtRisk)} style={floorStyle}>
                            {showBossIntro && (
                                <HollowGateBossCinematic
                                    mode="entrance"
                                    eyebrow={region ? `FLOOR ${run.floor} · ${floorProfile.name.toUpperCase()}` : prison ? "FLOOR 5 · THE LAST LANDING" : run.depthCap ? `FLOOR ${run.floor} · DEEP SANCTUM` : "FINAL FLOOR · ALPHA SANCTUM"}
                                    title={bossName}
                                    body={`${floorProfile.atmosphere} ${floorProfile.lore}`}
                                    image={region ? deepFoe(region, 'boss').avatarImage : prison ? prisonArt(true) : hollowGateAlphaCinematicImage(sharedImages)}
                                    actionLabel={region ? 'Face the guardian' : prison ? 'Approach the ferry' : 'Enter the Alpha Sanctum'}
                                    onContinue={dismissBossIntro}
                                    onEmergencyForfeit={onEmergencyForfeit}
                                    exitPending={exitPending}
                                />
                            )}
                            {/* First-entry Intro VN overlay — blocks interaction until dismissed. */}
                            {hollowGateIntroPage !== null && (() => {
                                const page = introPages[hollowGateIntroPage] ?? introPages[0];
                                const introImage = prison ? ['/underground/depth-tide-v1.webp', prisonArt(false), prisonArt(true)][hollowGateIntroPage] : sharedImages[page.imageKey];
                                const isLast = hollowGateIntroPage >= introPages.length - 1;
                                return (
                                    <HollowGateEventDialog titleId="hg-intro-title" busy={exitPending} style={{ width: "min(640px, calc(100vw - 24px))" }}>
                                            <p className="act-label" style={nativePresentationStyle0}>HOLLOW GATE — INTRODUCTION</p>
                                            <h2 id="hg-intro-title" style={nativePresentationStyle1}>{page.title}</h2>
                                            {introImage && (
                                                <img src={introImage} alt={page.title} style={{ width: "100%", maxHeight: 240, objectFit: "contain", borderRadius: 8, marginBottom: 12 }} />
                                            )}
                                            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16 }}>
                                                {page.lines.map((line, i) => (
                                                    <p key={i} style={{ margin: 0, lineHeight: 1.55 }}>{line}</p>
                                                ))}
                                            </div>
                                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                                <small style={{ color: "var(--sj-gold-bright)" }}>Page {hollowGateIntroPage + 1} / {introPages.length}</small>
                                                <div style={{ display: "flex", gap: 8 }}>
                                                    {hollowGateIntroPage > 0 && (
                                                        <button onClick={() => setHollowGateIntroPage(hollowGateIntroPage - 1)}>Back</button>
                                                    )}
                                                    <button
                                                        autoFocus
                                                        onClick={() => {
                                                            if (isLast) setHollowGateIntroPage(null);
                                                            else setHollowGateIntroPage(hollowGateIntroPage + 1);
                                                        }}
                                                        style={{ background: "var(--sj-surface-high)", borderColor: "#b8975a" }}
                                                    >
                                                        {isLast ? "Enter the shrine" : "Next"}
                                                    </button>
                                                </div>
                                            </div>
                                    </HollowGateEventDialog>
                                );
                            })()}
                            <div className="hg-stage">
                            <div className="hg-cave-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
                                <div>
                                    <p className="act-label" style={nativePresentationStyle0}>
                                        {run.variant?.label ? run.variant.label.toUpperCase() : prison ? "HOLLOW GATE" : "HOLLOW GATE · ANCIENT CAVERN"}
                                        {run.variant && !isQuestRift && <span style={{ marginLeft: 8, fontSize: 10, color: "#e6c477", border: "1px solid var(--sj-gold)", borderRadius: 999, padding: "1px 8px", letterSpacing: 1 }}>EVENT</span>}
                                    </p>
                                    <h2 style={{ margin: 0, color: "var(--sj-text-primary)" }}>{isQuestRift ? <><span className="hg-rift-depth">Depth {String(run.floor).padStart(2, '0')} / {String(maxFloor).padStart(2, '0')}</span>{run.completed ? 'The Rift Falls Silent' : floorProfile.name}</> : <>Floor {run.floor} / {maxFloor} · {run.completed ? `${bossName} Defeated` : floorProfile.name}</>}</h2>
                                </div>
                                <div className="hg-cave-vitals" style={{ display: "flex", gap: 16, alignItems: "center" }}>
                                    <div className="hg-cave-threat" style={{ minWidth: 200 }}>
                                        <div className="hg-cave-hp" data-low-hp={hp <= maxHp * .3 || undefined} title="Waiting does not restore HP during this run.">
                                            <div><strong>HP</strong><span>{formatExact(hp)} / {formatExact(maxHp)}</span></div>
                                            <div className="hg-cave-hp__track" role="progressbar" aria-label="Shrine HP" aria-valuemin={0} aria-valuemax={maxHp} aria-valuenow={hp}>
                                                <span style={{ width: `${hp / maxHp * 100}%` }} />
                                            </div>
                                        </div>
                                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, alignItems: "center" }}>
                                            <span>Threat{run.threat >= 80 && (
                                                <span style={{
                                                    marginLeft: 6,
                                                    fontSize: 11,
                                                    color: "#f19879",
                                                    fontWeight: 700,
                                                }}>⚠ AMBUSH IMMINENT</span>
                                            )}</span>
                                            <span style={{ color: run.threat >= 80 ? "#f19879" : "#e7be71" }}>{run.threat}%</span>
                                        </div>
                                        <div
                                            role="progressbar"
                                            aria-label="Hollow Gate threat"
                                            aria-valuemin={0}
                                            aria-valuemax={100}
                                            aria-valuenow={run.threat}
                                            style={{
                                            height: 8,
                                            background: "#453a2e",
                                            borderRadius: 0,
                                            overflow: "hidden",
                                            border: run.threat >= 80 ? "1px solid #f19879" : undefined,
                                        }}>
                                            <div style={{ width: `${run.threat}%`, height: "100%", background: run.threat >= 80 ? "#c4705f" : "#d1a758" }} />
                                        </div>
                                    </div>
                                    <div className="hg-resource-belt" style={{ fontSize: 13 }}>
                                        <span className="hg-resource" role="group" aria-label={`Shrine Keys: ${formatExact(run.keys)}`} title={`Shrine Keys: ${formatExact(run.keys)}`}><GameArtIcon kind="key" size={22} /><b>{formatCompact(run.keys)}</b><small>Keys</small></span>
                                        <span className="hg-resource" title="Torch of Reiki"><GameArtIcon kind="elementFire" size={22} /><b>{run.torch}/10</b><small>Torch</small></span>
                                        <span className="hg-resource" role="group" aria-label={`Banked Hollow Shards: ${formatExact(character.hollowShards)}`} title={`Banked Hollow Shards: ${formatExact(character.hollowShards)}`}><GameArtIcon kind="fateShard" size={22} /><b>{formatCompact(character.hollowShards)}</b><small>Shards</small></span>
                                        {(ryoAtRisk > 0 || shardsAtRisk > 0) && <span className="hg-resource-risk"
                                            title={`Lost if you die now: ${[ryoAtRisk ? `${formatExact(ryoAtRisk)} ryo` : '', shardsAtRisk ? `${formatExact(shardsAtRisk)} Hollow Shards` : ''].filter(Boolean).join(' · ')}. Sanctify Loot to protect it.`}>
                                            <GameArtIcon kind="warning" size={15} /> {[ryoAtRisk ? `${formatCompact(ryoAtRisk)} ryo` : '', shardsAtRisk ? `${formatCompact(shardsAtRisk)} Hollow Shards` : ''].filter(Boolean).join(' · ')} at risk
                                        </span>}
                                    </div>
                                </div>
                            </div>

                            <ol className="underground-depths" aria-label="Hollow Gate depths">
                                {/* The deep floors show their own block of five, not all twenty. */}
                                {Array.from({ length: Math.min(maxFloor, 5) }, (_, j) => { const i = Math.max(0, maxFloor - 5) + j; return <li key={i} aria-current={run.floor === i + 1 ? 'step' : undefined}
                                    data-depth-state={i + 1 < run.floor ? 'traversed' : i + 1 === run.floor ? 'current' : 'ahead'}>
                                    <span className="underground-depths__number" aria-hidden="true">{i + 1}</span>
                                    <span className="ui-sr-only"><small>{i + 1 < run.floor ? 'Traversed' : i + 1 === run.floor ? 'Current depth' : `Depth ${i + 1}`}</small>{(isQuestRift ? hollowGateRiftFloorProfile(i + 1, maxFloor, bossName, rift) : hollowGateFloorProfile(i + 1, prison, region)).name}</span>
                                </li>; })}
                            </ol>
                            {guide && <aside className="hg-watch" aria-label="Hunter movements">
                                {watchArt && <img className="hg-watch-art" alt="" src={`/underground/${watchArt}-v1.webp`} />}
                                <details open={watchOpen} onToggle={event => setWatchOpen(event.currentTarget.open)}>
                                    <summary>
                                        <strong>{guide[0]}</strong>
                                        {device ? <b>{deviceInfo[device.region][0]} · {device.sites.length - device.used.length}/{device.sites.length} ready</b>
                                            : water ? <b role="status">{water.current ? `Current · ${water.current} moves left` : `Next step · ${run.wanderers?.[0]?.beat}`} · Gates {water.wheels.length - water.opened.length}/{water.wheels.length}</b>
                                            : watch?.beat && <b>Next step · {watch.beat}</b>}
                                    </summary>
                                    <span>{watch ? device ? deviceInfo[device.region][1] + ' Contact still starts a fight.' : guide[1] : 'The patrols have fallen silent.'}</span>
                                </details>
                            </aside>}
                            <div className="hg-layout">
                                {/* Dungeon board: seamless tiles inside the camera viewport.
                                    Room-flood visibility lights the room you're in; explored
                                    tiles stay as a dim map memory. Torchlight reveals
                                    local sentries on the deeper floors and in Rifts. */}
                                {(() => {
                                    // knownSet, cellArt and blockedCells are memoized above the return.
                                    const w = run.width, h = run.height;
                                    const riftLabel = RIFT_DISTORTION_LABEL[run.riftDistortionId ?? ""]?.label ?? "the active distortion";
                                    // A sealed secret passage draws as rock until it is broken open.
                                    const isWallAt = (x: number, y: number) => {
                                        if (x < 0 || y < 0 || x >= w || y >= h) return true;   // outside = solid
                                        const t = run.tiles[y * w + x];
                                        return t.terrain === "wall" || (t.terrain == null && t.kind === "wall") || hollowGateSecretSealed(t);
                                    };
                                    return (
                                 <div className="hg-viewport" data-scene={scene} data-prison={prison || undefined} ref={viewportRef} style={{ ["--hg-bh" as string]: `${boardH}px` }} aria-label={`Hollow Gate floor ${run.floor} map`}>
                                     {zoom}
                                     <div className="hg-cave-location" data-cue={cue || undefined}><b>{floorProfile.name}</b>{(device || rift) && <b role="status">{cue}</b>}<span>{run.variant ? run.variant.label || 'Event Rift' : 'Hollow Gate'} · Depth {run.floor} / {maxFloor}</span></div>
                                     <div
                                         key={`${run.runToken ?? 'local'}:${run.floor}`}
                                         className="hg-board" data-angled="" data-water={prison ? tide : undefined}
                                         data-gamepad-mode="sector"
                                         data-tile-size={tilePx}
                                         role="grid"
                                         aria-label={`Floor ${run.floor} dungeon grid`}
                                         aria-rowcount={h}
                                         aria-colcount={w}
                                         style={sceneBoard(camera, w, h)}
                                    >
                                    <UndergroundSectorTerrain tiles={terrainTiles} rooms={chamberBounds} width={w} floor={runFloor}
                                        known={knownSet} visible={visibleSet} features={run.floorFeatures} camera={camera} theme={scene} court={court}
                                        tide={prison ? tide : 'low'} breaches={breachSites} roomArt={roomArt} passageArt={passageArt} />
                                    <UndergroundAtmosphere tiles={terrainTiles} visible={visibleSet} width={w} tilePx={tilePx}
                                        player={run.playerY * w + run.playerX} theme={isQuestRift ? 'Rift' : 'Crypt'} torch={run.torch} />
                                    {run.tiles.map((tile, i) => {
                                        const x = i % w;
                                        const y = Math.floor(i / w);
                                        const visible = visibleSet.has(i);
                                        const known = knownSet.has(i);
                                        if (!visible && !known) return null;
                                        const isPlayer = x === run.playerX && y === run.playerY;
                                        const isDetourChest = run.detourTileIndex === i;
                                        const isRiftSignal = run.riftSignalTileIndex === i;
                                        const wall = isWallAt(x, y);
                                        const secret = hollowGateSecretSealed(tile);
                                        return <HollowGateCell key={i} i={i} x={x} y={y} tile={tile}
                                            prisonFloor={prison ? run.floor : undefined} region={region} inTorchlight={torchlight.has(i)} rift={rift}
                                            guardian={tile.kind === 'boss' ? guardian : undefined}
                                            guardianKind={tile.kind === 'boss' ? guardianKind : undefined}
                                            lookRight={tile.kind === 'boss' || ((region || rift) && sentry(tile.kind) && torchlight.has(i)) || tile.revealed && tile.kind !== 'empty' && !wall
                                                ? facesRight(i, runPlayerY * w + runPlayerX, w) : undefined}
                                            captionBelow={i === guardianTile ? captionBelow : nameplates.get(i)?.below}
                                            siteShift={nameplates.get(i)?.shift}
                                            guardianName={(region || isQuestRift || isHoundBoss) && tile.kind === 'boss' ? bossName : undefined}
                                            wheel={device?.sites.includes(i) ? device.used.includes(i) ? 'spent' : 'ready'
                                                : water?.wheels.includes(i) ? water.opened.includes(i) ? 'spent' : 'ready' : undefined}
                                            houndArtBase={tile.kind === 'boss' && !isHoundBoss ? undefined : houndArtBase}
                                            wall={wall} visible={visible} known={known} isPlayer={isPlayer} isDest={walkTarget === i}
                                            secret={secret}
                                            edges={fissures.has(i) ? faultEdges(fissures, i, w) : undefined}
                                            fissure={fissures.has(i) ? hollowGateFissureState(fissures.get(i)!, arenaNow) : undefined}
                                            clickable={known && (!wall || secret) && !isPlayer && !blockedCells.has(i)}
                                            isDetourChest={isDetourChest} isRiftSignal={isRiftSignal} roamerOrigin={Boolean(hollowGateWandererOrigin(run.wanderers, i))}
                                            playerName={isPlayer ? character.name : undefined} detourExtraSteps={isDetourChest ? run.detourExtraSteps : undefined}
                                            riftLabel={isRiftSignal ? riftLabel : undefined} art={cellArt} onPick={pickTile} />;
                                    })}
                                    {footprint != null && run.tiles[footprint]?.revealed && !fissures.has(footprint) &&
                                        <div className="rift-track" aria-hidden="true" style={sceneCell(footprint % w, Math.floor(footprint / w))}>
                                            <svg viewBox="0 0 48 48" style={{ transform: 'var(--ground-plane) rotate(' +
                                                (playerTile - footprint === 1 ? 90 : playerTile - footprint === -1 ? -90 : playerTile > footprint ? 180 : 0) + 'deg)' }}>
                                                <path d="M14 32l-2-5q-2-9 4-10t4 10l-1 4zM14 35l5-1v4l-4 1zM30 23l-1-5q-3-10 3-10t4 11l-1 5zM30 26l5 1-1 4-4-1z" />
                                            </svg>
                                        </div>}
                                    {keepers.map(index =>
                                        <HollowGateAvatar project={project} key={`keeper-${index}`} tileX={index % w} tileY={Math.floor(index / w)} tilePx={tilePx}
                                            name="Shrine Keeper" atShrine disposition="friendly" facing={attention(index, playerTile, w)} nameplate={nameplates.get(index)}
                                            artBase={modelArtBase} modelKind={portraitModels.get('/underground/wanderer-medic-v1.webp')}
                                            label="Friendly · One blessing" onSelect={() => onTileClick(index)} />)}
                                    {residents.map(({ npc, friendly, target, name, intent, subtitle }) =>
                                        <HollowGateAvatar project={project} key={npc.nodeId} path={npc.path} tileX={npc.tile % w} tileY={Math.floor(npc.tile / w)} tilePx={tilePx}
                                            name={name} intent={intent} facing={residentAttention(npc.tile, target, w, !!intent)} disposition={friendly ? 'friendly' : 'hostile'} nameplate={nameplates.get(npc.tile)}
                                            artBase={modelArtBase} modelKind={portraitModels.get(hollowGateWandererArt(npc)) ?? 'underground-' + npc.role}
                                            label={friendly ? 'Friendly · Talk' : subtitle ?? 'Hostile patrol'} onSelect={() => onTileClick(npc.tile)} />)}
                                    <TrailFigures project={project} members={partners} plates={nameplates}
                                        focus={watching} width={w} tilePx={tilePx} />
                                    <HollowGateAvatar project={project}
                                        tileX={run.playerX}
                                        tileY={run.playerY}
                                        tilePx={tilePx}
                                        artBase={playerGaits ? modelArtBase : null}
                                        modelKind={starterModel(playerPortrait || '', character.starterWorldModel)} equipped={equipped} sprintStyle={sprintStyle}
                                        flank={guardianFlank(playerTile, guardianTile, w)} name={character.name} facing={attention(playerTile, watching, w)} self
                                    />
                                    </div>
                                    {fissuresInSight && <div className="hg-arena-note" role="status">Fissures vent spirit fire in a rhythm. Cross a crack once its glow dies down.</div>}
                                </div>
                                    );
                                })()}

                                {/* Side panel */}
                                <details className="hg-sidepanel" onToggle={(event) => setJournalOpen(event.currentTarget.open)}><summary>Floor map &amp; expedition journal</summary><div className="hg-expedition-journal">
                                    {/* Minimap — the explored floor at a glance (the camera stays
                                        close, the minimap keeps the run orientable). One span per
                                        cell, so it is built only while the journal is open. */}
                                    {journalOpen && (() => {
                                        const px = Math.max(3, Math.min(7, Math.floor(200 / run.width)));
                                        return (
                                            <div style={{ background: "rgba(23,21,20,0.7)", border: "1px solid rgba(168,85,247,0.3)", borderRadius: 8, padding: 10 }}>
                                                <h4 style={{ margin: "0 0 6px", color: "#d0b17b", fontSize: 12 }}>Floor Map</h4>
                                                <div className="hg-minimap" style={{ gridTemplateColumns: `repeat(${run.width}, ${px}px)`, gridAutoRows: `${px}px` }}>
                                                    {run.tiles.map((t, i) => {
                                                        const x = i % run.width, y = Math.floor(i / run.width);
                                                        const isYou = x === run.playerX && y === run.playerY;
                                                        const seen = visibleSet.has(i) || t.revealed || t.seen;
                                                        const isWall = t.terrain === "wall" || (t.terrain == null && t.kind === "wall") || hollowGateSecretSealed(t);
                                                        // Explored-only: nothing (not even a Rift signal or an
                                                        // Echo Cache) is marked before the player has seen it.
                                                        const cls = isYou ? "hg-mm-you"
                                                            : party?.members.some(m => !m.self && m.trail?.tile === i) ? "hg-mm-ally"
                                                            : !seen && party?.explored?.[i] === '1' ? "hg-mm-trail"
                                                            : !seen ? "hg-mm-dark"
                                                            : run.riftSignalTileIndex === i ? "hg-mm-rift-signal"
                                                            : run.detourTileIndex === i ? "hg-mm-detour"
                                                            : isWall ? "hg-mm-wall"
                                                            : (device?.sites.includes(i) && !device.used.includes(i)) || (water?.wheels.includes(i) && !water.opened.includes(i)) ? "hg-mm-device"
                                                            : t.kind === "descend" || t.kind === "boss" ? "hg-mm-goal"
                                                            : t.kind === "exit" ? "hg-mm-exit"
                                                            : visibleSet.has(i) ? "hg-mm-lit"
                                                            : "hg-mm-floor";
                                                        return <span key={i} className={cls} />;
                                                    })}
                                                </div>
                                                {(device || water) && <small>White diamonds mark unused {device ? deviceInfo[device.region][0].toLowerCase() : 'floodgates'}.</small>}
                                                {party && <small>Jade marks teammates. Ochre marks their tracks.</small>}
                                            </div>
                                        );
                                    })()}
                                    {/* Objectives panel — updates as the run progresses. */}
                                    {run.detourTileIndex != null && <div className="hg-detour-card" role="note">
                                        <b>Optional Echo Cache</b>
                                        <span>Side route adds about {run.detourExtraSteps ?? 0} steps over the direct route. It uses the floor’s standard chest contents; the main route stays open if you skip it.</span>
                                    </div>}
                                    {run.riftDistortionId && RIFT_DISTORTION_LABEL[run.riftDistortionId] && <div className="hg-rift-card" role="note">
                                        <b>This week’s Rift distortion · {RIFT_DISTORTION_LABEL[run.riftDistortionId].label}</b>
                                        <span>{RIFT_DISTORTION_LABEL[run.riftDistortionId].detail} Watch for its signal mark as you explore. The Rift’s boss, daily offer and rewards stay the same.</span>
                                    </div>}
                                    {weeklyAffix && <div className="hg-rift-card" role="note">
                                        <b>This week’s Hollow Gate affix · {weeklyAffix.name}</b>
                                        <span>{weeklyAffix.blurb}</span>
                                    </div>}
                                    {deepStairCap && onDeepStair && <div className="hg-rift-card" role="note">
                                        <b>The deep stair is open</b>
                                        <span>Bank your haul now, or go down toward Floor {deepStairCap}. Enemies hit harder below.</span>
                                        <button type="button" disabled={exitPending || !!hollowGateEvent} onClick={onDeepStair}>Descend to Floor {run.floor + 1}</button>
                                    </div>}
                                    {(() => {
                                        const maxFloor = hollowGateRunMaxFloor(run);
                                        const reachedFinalFloor = run.floor >= maxFloor;
                                        const alphaDefeated = Boolean(run.completed) || run.tiles.some(t => t.kind === "boss" && t.resolved);
                                        const hiddenChamberFound = run.tiles.some(t => t.kind === "shrine" && t.resolved);
                                        const objectives = [
                                            ...(maxFloor > 1 ? [{ label: `Reach Floor ${maxFloor}`, done: reachedFinalFloor }] : []),
                                            { label: `Defeat ${hollowGateBossDisplayName(run)}`, done: alphaDefeated },
                                            { label: "Find a Hidden Chamber (optional)", done: hiddenChamberFound },
                                        ];
                                        return (
                                            <div style={nativePresentationStyle2}>
                                                <h4 style={nativePresentationStyle3}>Objectives</h4>
                                                {objectives.map((obj, i) => (
                                                    <div key={i} style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 4 }}>
                                                        <span style={{ color: obj.done ? "var(--green-300)" : "var(--red-300)" }}>{obj.done ? "✓" : "○"}</span>
                                                        <span style={{ textDecoration: obj.done ? "line-through" : undefined, color: obj.done ? "var(--green-300)" : "var(--sj-gold-bright)" }}>{obj.label}</span>
                                                    </div>
                                                ))}
                                            </div>
                                        );
                                    })()}
                                    <div style={nativePresentationStyle2}>
                                        <h4 style={nativePresentationStyle3}>Map Legend</h4>
                                        {/* Legend uses the same atlas icon as the dungeon when the admin
                                            assigned one via the Atlas Tile Picker. Falls back to the
                                            matching painted game art otherwise. The
                                            "wall" slot uses the room-floor/wall atlas tile instead since
                                            walls render as terrain, not an icon. */}
                                        {(() => {
                                            const legendCell = (kind: HollowGateTileKind | "you", label: string) => {
                                                const img = cellArt.pickRoleIconImage(kind, 0);
                                                const icon = kind === "you" ? "roleDefender" : HOLLOW_GATE_TILE_ART[kind] ?? "warning";
                                                return (
                                                    <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                                                        {img ? (
                                                            <img src={img} alt="" style={{ width: 18, height: 18, objectFit: "contain", imageRendering: "pixelated" }} />
                                                        ) : (
                                                            <GameArtIcon kind={icon} size={18} />
                                                        )}
                                                        <span>{label}</span>
                                                    </span>
                                                );
                                            };
                                            // Discovered-only, like the floor map: a kind joins the legend once
                                            // the player has found one (surprise tiles once they were stepped on).
                                            const surprise = new Set(["trap", "battle", "elite", "pet_event", "pet_battle"]);
                                            const found = new Set<string>();
                                            run.tiles.forEach((t, i) => { if (knownSet.has(i) && (!surprise.has(t.kind) || t.revealed || ((region || rift) && sentry(t.kind) && torchlight.has(i) && !hollowGateWandererOrigin(run.wanderers, i)))) found.add(t.kind); });
                                            const entries: Array<[HollowGateTileKind, string]> = [
                                                ["battle", region ? deepFoe(region, 'battle').name : prison ? 'Escaped spirit' : rift ? riftCast[rift][1] : isQuestRift ? "Encounter" : "Hollow Hound"], ["elite", region ? deepFoe(region, 'elite').name : prison ? 'Elite spirit' : rift ? riftFoe(rift, 'elite').name : isQuestRift ? "Elite" : "Elite Hound"],
                                                ["boss", isQuestRift || prison || region ? bossName : "Alpha Hound"], ["trap", "Trap"], ["chest", "Chest"], ["shrine", "Shrine"],
                                                ["story", "Story"], ["npc", "Keeper"], ["descend", "Descend"], ["exit", "Leave"], ["locked", "Locked Door"],
                                            ];
                                            return (
                                                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
                                                    {legendCell("you", "You")}
                                                    {entries.filter(([kind]) => found.has(kind)).map(([kind, label]) => <span key={kind} style={{ display: "contents" }}>{legendCell(kind, label)}</span>)}
                                                </div>
                                            );
                                        })()}
                                        <div style={{ marginTop: 6, paddingTop: 6, borderTop: "1px solid rgba(168,85,247,0.2)", fontSize: 11, color: "var(--sj-gold-bright)" }}>
                                            Every room has a purpose: guarded stairs, a sealed treasury, a keeper's alcove. Fights hold the doorways. Some walls are cracked: walk into one to break through.
                                        </div>
                                    </div>
                                    <div style={nativePresentationStyle2}>
                                        <h4 style={nativePresentationStyle3}>Active Pet</h4>
                                        {pet ? (
                                            <>
                                                <div><strong>{pet.name}</strong> · Lv. {pet.level}</div>
                                                <div style={{ color: petEligible ? "var(--green-300)" : "var(--red-300)" }}>
                                                    {petEligible ? "Available for companion duels" : isPetOnExpedition(pet) ? "On expedition" : "Not PvE-ready (needs Lv. 50)"}
                                                </div>
                                            </>
                                        ) : <div className="hint">No active pet selected.</div>}
                                    </div>
                                </div></details>
                            </div>

                            {/* Movement and always-available recovery controls. */}
                            <div className="hg-controls">
                                <div style={{ fontSize: 12, color: "#d0b17b" }}>Tap a tile to walk there, or move with WASD, arrow keys, or the left stick.</div>
                                <ExpeditionDirections className="hg-dpad" move={moveHollowGatePlayer}
                                    disabled={!!hollowGateEvent || !!hollowGateHiddenChamber} />
                                {/* Never disabled: this must stay clickable even while an
                                    ordinary leave is settling, or a stalled request traps the run. */}
                                <button
                                    className="danger-button"
                                    type="button"
                                    onClick={onEmergencyForfeit}
                                    title="Ends the run as a defeat. Use this if the run or an encounter is stuck."
                                >
                                    {exitPending ? "Settling run…" : "Emergency forfeit"}
                                </button>
                            </div>

                            </div>
                            {!run.variant && run.runToken && !run.completed &&
                                <SealRelay key={run.runToken} activity="hollow" token={run.runToken} player={character.name}
                                    position={run.playerY * run.width + run.playerX} width={run.width} onTrail={receiveTrail} />}
                            <details className="hg-floor-notes"><summary><span className="hg-floor-notes__epithet">{floorProfile.epithet} · </span>{region ? 'Ledger & guardian intel' : isQuestRift ? 'Rift lore & guardian intel' : prison ? 'Prison records & spirit intel' : 'Cave lore & hound intel'}</summary>
                            <section className="hg-floor-identity" aria-label={`Floor ${run.floor}: ${floorProfile.name}`}>
                                <div className="hg-floor-identity__seal" aria-hidden="true">{run.floor}</div>
                                <div className="hg-floor-identity__story">
                                    <strong>{floorProfile.epithet}</strong>
                                    <span>{floorProfile.atmosphere}</span>
                                    <small>{floorProfile.lore}</small>
                                </div>
                                <div className="hg-floor-identity__hound">
                                    <span>{region ? 'SENTRY SIGNATURE' : isQuestRift ? 'RIFT GUARDIAN' : prison ? 'SPIRIT SIGNATURE' : 'HOUND SIGNATURE'}</span>
                                    <strong>{floorProfile.signature}</strong>
                                    <small>{floorProfile.houndEpithet}</small>
                                </div>
                            </section>
                            <UndergroundJournal character={character} />
                            </details>

                            <details className="hg-run-tools"><summary>Hollow Shard relics &amp; event log</summary>
                            <HollowGateShardBar run={run} character={character} currentScope={currentConsumableScope} setRun={setHollowGateRun} onVersionedCharacter={onVersionedCharacter} pushLog={pushHollowGateLog} />

                            {/* Event log */}
                            <div role="log" aria-live="polite" aria-relevant="additions" style={{ marginTop: 12, background: "rgba(0,0,0,0.45)", border: "1px solid rgba(168,85,247,0.25)", borderRadius: 8, padding: 10, maxHeight: 140, overflowY: "auto", fontSize: 13 }}>
                                <h4 style={nativePresentationStyle3}>Event Log</h4>
                                {hollowGateLog.length === 0 ? <p className="hint">The shrine watches in silence.</p> : hollowGateLog.map((line, i) => (
                                    <p key={i} style={{ margin: "2px 0" }}>• {line}</p>
                                ))}
                            </div>

                            </details>
                            {/* Event modal overlay — shows a generated tile image header
                                when the relevant 'shrine:tile-*' key has art. */}
                            {/* A fresh seal can deliver the augment offer while the introduction is open. */}
                            {hollowGateIntroPage === null && hollowGateEvent && (() => {
                                const tileImageKey =
                                    hollowGateEvent.kind === "trap" ? "shrine:tile-trap"
                                    : hollowGateEvent.kind === "chest" ? "shrine:tile-ancient-chest"
                                    : hollowGateEvent.kind === "pet_event" ? "shrine:tile-pet-encounter"
                                    : hollowGateEvent.kind === "pet_battle" ? "shrine:tile-hollow-beast"
                                    : hollowGateEvent.kind === "tile_game" ? "shrine:tile-tile-game"
                                    : hollowGateEvent.kind === "locked" ? "shrine:tile-sealed-door"
                                    : hollowGateEvent.kind === "npc" ? "shrine:tile-shrine-keeper"
                                    : hollowGateEvent.kind === "story" ? "shrine:tile-story"
                                    : hollowGateEvent.kind === "battle" || hollowGateEvent.kind === "elite" || hollowGateEvent.kind === "boss" ? "shrine:tile-hollow-beast"
                                    : null;
                                const tileImage = hollowGateEvent.image || (prison && ['battle','elite','pet_battle','boss'].includes(hollowGateEvent.kind) ? prisonArt(hollowGateEvent.kind === 'boss') : null) || (tileImageKey ? sharedImages[tileImageKey] : null);
                                if (hollowGateEvent.presentation === "boss-victory") {
                                    return (
                                        <HollowGateBossCinematic
                                            mode="victory"
                                            eyebrow={hollowGateEvent.eyebrow || "SHRINE RECLAIMED"}
                                            title={hollowGateEvent.title}
                                            body={[victoryStory(run.floor, prison, !!run.depthCap, region, rift), hollowGateEvent.body].filter(Boolean).join('\n\n')}
                                            runSummary={hollowGateEvent.runSummary}
                                            image={hollowGateEvent.image || HOLLOW_GATE_ALPHA_CINEMATIC}
                                            actionLabel={hollowGateEvent.choices[0]?.label || "Take final rewards + leave"}
                                            onContinue={() => hollowGateEvent.choices[0]?.onSelect()}
                                            onEmergencyForfeit={onEmergencyForfeit}
                                            exitPending={exitPending}
                                            secondaryLabel={hollowGateEvent.choices[1]?.label}
                                            onSecondary={() => {
                                                const choice = hollowGateEvent.choices[1];
                                                choice?.onSelect();
                                                if (choice?.deepStair) deepStairQueued.current = true;
                                            }}
                                        />
                                    );
                                }
                                return (
                                    <HollowGateEventDialog titleId="hg-event-title" busy={hollowGateEvent.pending || exitPending} onDismiss={hollowGateEvent.onDismiss}>
                                            {tileImage && (
                                                <img src={tileImage} alt={hollowGateEvent.title} style={{ width: "100%", height: 180, objectFit: "contain", borderRadius: 8, marginBottom: 12 }} />
                                            )}
                                            <h3 id="hg-event-title" style={nativePresentationStyle1}>{hollowGateEvent.title}</h3>
                                            <p style={{ whiteSpace: "pre-wrap", lineHeight: 1.5 }}>{hollowGateEvent.body}</p>
                                            {hollowGateEvent.error && <p role="alert" className="hg-event-error">{hollowGateEvent.error}</p>}
                                            {hollowGateEvent.pending && <p role="status" className="hg-event-pending">{hollowGateEvent.kind === 'descend' ? 'Opening the staircase.' : 'Receiving gift…'}</p>}
                                            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 16 }}>
                                                {hollowGateEvent.choices.map((c, i) => (
                                                    <button key={i} autoFocus={i === 0} disabled={hollowGateEvent.pending || exitPending} className={c.tone === "danger" ? "danger-button" : ""} onClick={c.onSelect}>{c.label}</button>
                                                ))}
                                            </div>
                                            <div style={{ marginTop: 18, paddingTop: 12, borderTop: "1px solid rgba(248,113,113,0.25)" }}>
                                                <button
                                                    className="danger-button"
                                                    type="button"
                                                    disabled={exitPending}
                                                    onClick={onEmergencyForfeit}
                                                    title="Ends the run as a defeat if this encounter cannot continue."
                                                >
                                                    {exitPending ? "Settling run…" : "Emergency forfeit run"}
                                                </button>
                                            </div>
                                    </HollowGateEventDialog>
                                );
                            })()}

                            {/* Hidden Chamber overlay — wears the chamber background art if generated. */}
                            {hollowGateHiddenChamber && (() => {
                                const chamberBg = sharedImages["shrine:hidden-chamber-background"];
                                const chamberStyle = chamberBg
                                    ? `linear-gradient(180deg, rgba(33,30,27,0.82), rgba(14,13,13,0.92)), url(${chamberBg}) center/cover no-repeat`
                                    : "var(--sj-surface-high)";
                                return (
                                <HollowGateEventDialog titleId="hg-hidden-title" busy={exitPending} onDismiss={onCloseHiddenChamber} style={{ background: chamberStyle, width: "min(620px, calc(100vw - 24px))" }}>
                                        <p className="act-label" style={nativePresentationStyle0}>HIDDEN CHAMBER</p>
                                        <h2 id="hg-hidden-title" style={nativePresentationStyle1}>Secret Area Discovered</h2>
                                        <p style={{ lineHeight: 1.6 }}>A ritual circle pulses violet at the chamber's center. Spirit lanterns hover above a cracked altar. An ancient tablet hums with sealed chakra, and a shrine relic floats untouched within the seal.</p>
                                        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10, margin: "16px 0", fontSize: 13 }}>
                                            <div style={nativePresentationStyle4}><strong>Shrine Relic</strong><br/>{hollowGateHiddenChamber.relicTaken ? "Claimed" : "Available"}</div>
                                            <div style={nativePresentationStyle4}><strong>Spirit Lantern</strong><br/>Active</div>
                                            <div style={nativePresentationStyle4}><strong>Ancient Tablet</strong><br/>{hollowGateHiddenChamber.searched ? "Read" : "Readable"}</div>
                                        </div>
                                        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                                            <button autoFocus={!hollowGateHiddenChamber.searched} disabled={hollowGateHiddenChamber.searched} onClick={() => { playGameSfx("paper", { gain: 0.72 }); onSearchHiddenChamber(); }}><GameArtIcon kind="map" size={16} /> Search chamber</button>
                                            <button disabled={hollowGateHiddenChamber.relicTaken} onClick={() => { playGameSfx("mythic", { gain: 0.62 }); onTakeHiddenChamberRelic(); }}><GameArtIcon kind="reward" size={16} /> Take relic</button>
                                            <button autoFocus={hollowGateHiddenChamber.searched} onClick={onCloseHiddenChamber} className="danger-button">Return to shrine</button>
                                            <button onClick={onEmergencyForfeit} className="danger-button">
                                                {exitPending ? "Settling run…" : "Emergency forfeit run"}
                                            </button>
                                        </div>
                                </HollowGateEventDialog>
                                );
                            })()}
                        </div>
    );
}
