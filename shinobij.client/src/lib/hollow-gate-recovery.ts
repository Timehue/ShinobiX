import { HOLLOW_GATE_DEEP_MAX_FLOOR, hollowGateBossCleared } from "../../../shared/hollow-gate-depth";
import type { Dispatch, SetStateAction } from "react";
import { weatherForBiome } from "../data/sectors";
import type {
    Character,
    HollowGateAugmentOffer,
    HollowGateShrineRun,
    HollowGateTile,
    HollowGateTileKind,
    HollowGateVariant,
    VersionedCharacterCommit,
} from "../types/character";
import type { Screen, WeatherType } from "../types/core";
import { applyAttunementToRun } from "./hollow-gate-attunement";
import { loadHollowGateGenerator } from "./hollow-gate-generator-loader";
import { resumeHollowGateServerRun } from "./hollow-gate-server";
import type { HiddenChamberState, HollowGateEventModal } from "./hollow-gate-tile";
import { computeHollowGateVisible } from "./hollow-gate-visibility";
import { markHollowGateSeen } from "./hollow-gate-path";

/*
 * Hollow Gate — rebuild a live run's board after a reload.
 *
 * The drawn board never reaches the save. The autosave does not run inside the
 * shrine, and a real save is too large for the unload save, so the save holds
 * only the server's board-less projection of the run. That projection cannot
 * be drawn (normalize-character drops it), so a reload used to land on the
 * village, and re-entering rebuilt floor 1 from the start marker: the augment
 * picker again, a forgotten board, and no way back to a deeper floor.
 *
 * The server holds everything the board needs (api/hollow-gate/resume): the
 * floor and its sealed manifest, the position, resources, chosen augment,
 * resolved encounters and events, the tiles already stepped on, and any open
 * fight with its mode. The floor itself is regenerated from the run's seed,
 * exactly as the descend does, and checked against the sealed manifest; a
 * floor the current generator no longer reproduces is rebuilt from the
 * manifest instead. Nothing is trusted from a client-saved board.
 */

type SetState<T> = Dispatch<SetStateAction<T>>;

export type HollowGateSealedManifest = {
    floor: number;
    width: number;
    height: number;
    spawn: { x: number; y: number };
    walkable: string;
    nodes: Record<string, string>;
    detour?: { tileIndex: number; extraSteps: number; condition: "echo-cache" };
    riftSignal?: { tileIndex: number; kind: string; distortionId: string };
};

/** api/hollow-gate/resume's view of one live run, limited to its current floor. */
export type HollowGateResumeState = {
    token: string;
    seed: string;
    floorDepth: number;
    floor: number;
    variantId?: string;
    variantLabel?: string;
    riftDistortionId?: string;
    riftConditionId?: string;
    stepVersion?: number;
    weeklyAffixId?: string;
    floorWidth?: number;
    floorHeight?: number;
    bossProfileId?: string;
    bossName?: string;
    chosenAugmentId: string | null;
    augmentOffers: HollowGateAugmentOffer[];
    position: { x: number; y: number } | null;
    keys: number;
    torch: number;
    threat: number;
    wardSteps: number;
    divinerUsed: boolean;
    secondWindArmed: boolean;
    resolvedEncounterIds: string[];
    resolvedEventIds: string[];
    visited: string | null;
    divinerVisited?: string | null;
    manifest: HollowGateSealedManifest | null;
    activeCombat: HollowGateShrineRun["activeCombat"] | null;
    wanderers?: HollowGateShrineRun["wanderers"];
    floorFeatures?: HollowGateShrineRun["floorFeatures"];
    pendingAmbush: { nodeId: string; kind: "battle" | "ambush" | "boss" | "card" } | null;
    entryCurrencies: Partial<Record<string, number>>;
};

export type HollowGateResumeResult =
    | { kind: "live"; state: HollowGateResumeState }
    | { kind: "ended"; token: string; character: Character; saveVersion: unknown }
    | { kind: "gone" }
    | { kind: "error"; error: string };

function readableRun(run: HollowGateResumeState | undefined): run is HollowGateResumeState {
    if (!run || typeof run.token !== 'string' || !run.token.trim() || typeof run.seed !== 'string' || !run.seed
        || !Number.isSafeInteger(run.floor) || !Number.isSafeInteger(run.floorDepth)
        || run.floor < 1 || run.floor > run.floorDepth || run.floorDepth > HOLLOW_GATE_DEEP_MAX_FLOOR
        || ![run.keys, run.torch, run.threat, run.wardSteps].every(value => Number.isSafeInteger(value) && value >= 0)
        || run.torch > 10 || !Array.isArray(run.augmentOffers) || !Array.isArray(run.resolvedEncounterIds)
        || !Array.isArray(run.resolvedEventIds)) return false;

    const map = run.manifest;
    if (!map) return run.position == null;
    const onFloor = (cell: { x: number; y: number }) => !!cell && Number.isInteger(cell.x) && Number.isInteger(cell.y)
        && cell.x >= 0 && cell.x < map.width && cell.y >= 0 && cell.y < map.height
        && map.walkable[cell.y * map.width + cell.x] === "1";
    return map.floor === run.floor && Number.isSafeInteger(map.width) && Number.isSafeInteger(map.height)
        && map.width > 0 && map.height > 0 && typeof map.walkable === 'string'
        && map.walkable.length === map.width * map.height && !!map.nodes && typeof map.nodes === 'object'
        && onFloor(map.spawn) && (!run.position || onFloor(run.position));
}

export async function fetchHollowGateResume(playerName: string): Promise<HollowGateResumeResult> {
    try {
        const response = await fetch("/api/hollow-gate/resume", {
            method: "POST", signal: AbortSignal.timeout(20_000),
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName }),
        });
        const data = await response.json().catch(() => ({})) as { ok?: boolean; live?: boolean; run?: HollowGateResumeState;
            ended?: boolean; token?: string; character?: Character; _saveVersion?: unknown; error?: string };
        if (!response.ok || data?.ok !== true) return { kind: "error", error: data?.error || 'Your Hollow Gate run could not be recovered. Reopen the shrine to retry.' };
        if (data.ended) return data.ended === true && data.live === false && !data.run && data.character && data.token
            ? { kind: 'ended', token: data.token, character: data.character, saveVersion: data._saveVersion }
            : { kind: 'error', error: 'The ended Hollow Gate save could not be read safely.' };
        if (data.live === false && !data.run) return { kind: "gone" };
        if (data.live !== true || !readableRun(data.run)) return { kind: "error", error: "The shrine could not confirm your saved floor. Try again." };
        return { kind: "live", state: data.run };
    } catch {
        return { kind: "error", error: "The Hollow Gate resume service is unreachable." };
    }
}

/** The variant a run was generated with. Generation reads only its floor count
 *  and dimensions, so these rebuild the same floor the run started with. */
export function hollowGateResumeVariant(state: HollowGateResumeState, previous?: HollowGateVariant): HollowGateVariant | undefined {
    if (!state.variantId) return undefined;
    return {
        id: state.variantId,
        label: state.variantLabel || (previous?.id === state.variantId ? previous.label : undefined)
            || (state.bossName ? `${state.bossName}${state.variantId.startsWith("rift-") ? " Rift" : ""}` : undefined),
        maxFloor: state.floorDepth,
        width: state.floorWidth,
        height: state.floorHeight,
        bossAiId: state.bossProfileId,
        bossName: state.bossName,
    };
}

/** The deeper sealed depth (a standard run below floor 5) and the weekly
 *  affix: what the floor generator needs beyond the variant. */
export function hollowGateResumeShape(state: Pick<HollowGateResumeState, "variantId" | "floorDepth" | "weeklyAffixId">): { depthCap?: number; affixId?: string } {
    return {
        ...(!state.variantId && state.floorDepth > 5 ? { depthCap: state.floorDepth } : {}),
        ...(state.weeklyAffixId ? { affixId: state.weeklyAffixId } : {}),
    };
}

/** The walkable mask and node kinds floor-seal derives from a board. */
export function hollowGateBoardManifest(tiles: HollowGateTile[]): { walkable: string; nodes: Record<string, string> } {
    const nodes: Record<string, string> = {};
    let walkable = "";
    tiles.forEach((tile, index) => {
        const kind = String(tile?.kind ?? "");
        walkable += kind !== "wall" && tile?.terrain !== "wall" ? "1" : "0";
        if (kind !== "empty" && kind !== "wall") nodes[String(index)] = kind;
    });
    return { walkable, nodes };
}

/** True when a freshly generated board is the one the server sealed. */
export function hollowGateBoardMatchesManifest(run: HollowGateShrineRun, manifest: HollowGateSealedManifest): boolean {
    if (run.width !== manifest.width || run.height !== manifest.height || run.tiles.length !== manifest.width * manifest.height) return false;
    if (run.playerX !== manifest.spawn.x || run.playerY !== manifest.spawn.y) return false;
    const derived = hollowGateBoardManifest(run.tiles);
    if (derived.walkable !== manifest.walkable) return false;
    const keys = Object.keys(derived.nodes);
    return keys.length === Object.keys(manifest.nodes).length && keys.every((key) => manifest.nodes[key] === derived.nodes[key]);
}

/**
 * A playable board from the sealed manifest alone, for a floor the current
 * generator no longer reproduces. Every open cell is corridor, so visibility
 * still floods along it; the rooms' look is lost, the gameplay is not, because
 * every endpoint judges the run against this same manifest.
 */
export function hollowGateBoardFromManifest(manifest: HollowGateSealedManifest): Pick<HollowGateShrineRun, "width" | "height" | "tiles" | "playerX" | "playerY"> {
    const tiles = Array.from({ length: manifest.width * manifest.height }, (_, index): HollowGateTile => (
        manifest.walkable[index] === "1"
            ? { kind: (manifest.nodes[String(index)] ?? "empty") as HollowGateTileKind, terrain: "corridor_floor", roomId: null, revealed: false, resolved: false }
            : { kind: "wall", terrain: "wall", roomId: null, revealed: false, resolved: false }
    ));
    return { width: manifest.width, height: manifest.height, tiles, playerX: manifest.spawn.x, playerY: manifest.spawn.y };
}

/** The board tile a resolved encounter or event id names on `floor`, or -1. */
export function hollowGateResolvedTileIndex(id: string, floor: number): number {
    const match = /^(?:event:)?(\d+):[a-z-]+:floor:(\d+):tile:(\d+)$/.exec(id);
    return match && Number(match[1]) === floor && Number(match[2]) === floor ? Number(match[3]) : -1;
}

/**
 * The live run rebuilt onto `generated`, the floor regenerated from the run's
 * seed. Pure: the caller loads the generator.
 */
export function rebuildHollowGateRun(
    state: HollowGateResumeState,
    generated: HollowGateShrineRun,
    variant?: HollowGateVariant,
): HollowGateShrineRun {
    const board: HollowGateShrineRun = !state.manifest || hollowGateBoardMatchesManifest(generated, state.manifest)
        ? generated
        : { ...generated, ...hollowGateBoardFromManifest(state.manifest), roomThemes: undefined, wingThemes: undefined };
    const width = board.width;
    const tiles = board.tiles.slice();
    const onBoard = (index: number) => Number.isInteger(index) && index >= 0 && index < tiles.length;

    for (const id of [...state.resolvedEncounterIds, ...state.resolvedEventIds]) {
        const index = hollowGateResolvedTileIndex(id, state.floor);
        if (onBoard(index)) tiles[index] = { ...tiles[index], resolved: true, revealed: true };
    }

    if (hollowGateBossCleared(state.resolvedEncounterIds, state.floor)) {
        const boss = tiles.findIndex(tile => tile.kind === "boss");
        if (boss >= 0) tiles[boss] = { ...tiles[boss], resolved: true };
    }

    const spawn = state.manifest?.spawn ?? { x: board.playerX, y: board.playerY };
    const position = state.position ?? spawn;
    const stepped = new Set<number>([position.y * width + position.x]);
    if (state.visited && state.visited.length === tiles.length) {
        for (let index = 0; index < state.visited.length; index += 1) if (state.visited[index] === "1") stepped.add(index);
    }
    for (const index of stepped) {
        if (!onBoard(index)) continue;
        tiles[index] = { ...tiles[index], revealed: true };
    }

    // Map memory: everything the room-flood lit from any tile stood on.
    const walked: HollowGateShrineRun = { ...board, tiles, playerX: position.x, playerY: position.y };
    const seen = new Set<number>();
    for (const index of stepped) {
        if (!onBoard(index)) continue;
        for (const lit of computeHollowGateVisible({ ...walked, playerX: index % width, playerY: Math.floor(index / width) })) seen.add(lit);
    }
    const remembered = tiles.map((tile, index) => (seen.has(index) && !tile.seen ? { ...tile, seen: true } : tile));

    // Wing gating: a player can enter only one detour, which seals the others.
    let wings: Pick<HollowGateShrineRun, "committedDetour" | "sealedWings"> = {};
    const themes = board.wingThemes;
    if (themes) {
        const detour = [...stepped].map((index) => remembered[index]?.wing)
            .find((wing): wing is number => wing !== undefined && themes[wing] !== "trial");
        wings = detour === undefined
            ? { committedDetour: null, sealedWings: [] }
            : { committedDetour: detour, sealedWings: Object.keys(themes).map(Number).filter((wing) => wing !== detour && themes[wing] !== "trial") };
    }

    const recovered: HollowGateShrineRun = {
        ...walked,
        ...wings,
        tiles: remembered,
        floor: state.floor,
        keys: state.keys,
        torch: state.torch,
        threat: state.threat,
        wardSteps: state.wardSteps,
        secondWindArmed: state.secondWindArmed,
        diviner: state.divinerUsed || undefined,
        completed: false,
        runToken: state.token,
        detourTileIndex: state.manifest?.detour?.tileIndex,
        detourExtraSteps: state.manifest?.detour?.extraSteps,
        riftDistortionId: state.riftDistortionId,
        ...(state.riftConditionId ? { riftConditionId: state.riftConditionId, stepVersion: state.stepVersion } : {}),
        riftSignalTileIndex: state.manifest?.riftSignal?.tileIndex,
        serverSeed: state.seed,
        augmentOffers: state.augmentOffers,
        chosenAugment: state.augmentOffers.find((offer) => offer.id === state.chosenAugmentId) ?? null,
        entryCurrencies: state.entryCurrencies,
        activeCombat: state.activeCombat ?? undefined,
        wanderers: state.wanderers,
        floorFeatures: state.floorFeatures,
        ...(state.floorFeatures ? { floorFeaturesVersion: 1 as const } : {}),
        ...(variant ? { variant } : {}),
    };
    // The authoritative purchase flag restores the whole floor, even for
    // legacy runs without an Eye path mask. No purchase or reward is replayed.
    return recovered.diviner ? markHollowGateSeen(recovered) : recovered;
}

export type HollowGateRecoveryParams = {
    /** A delayed recovery must not publish into a different account/session. */
    isCurrent?: () => boolean;
    currentRunToken: () => string | undefined;
    commitCharacter: VersionedCharacterCommit;
    character: Character;
    setHollowGateRun: SetState<HollowGateShrineRun | null>;
    setHollowGateLog: SetState<string[]>;
    setHollowGateEvent: SetState<HollowGateEventModal>;
    setHollowGateHiddenChamber: SetState<HiddenChamberState>;
    setCharacter: SetState<Character | null>;
    setCurrentBiome: (value: "shadow") => void;
    setCurrentWeather: (value: WeatherType) => void;
    setScreen: (value: Screen) => void;
    pushHollowGateLog: (line: string) => void;
};

/**
 * Rebuild the live run from the server and return the player to the shrine.
 * "gone" means the save's run has ended; "error" means it could not be read or
 * drawn right now. Neither starts a run or spends anything.
 */
export async function recoverHollowGateRun(params: HollowGateRecoveryParams): Promise<"recovered" | "ended" | "gone" | "error"> {
    const requestedToken = params.character.hollowGateRun?.runToken ?? params.character.lastHollowGateStart?.token;
    const scopeToken = requestedToken ?? params.currentRunToken();
    const current = () => params.isCurrent?.() !== false && params.currentRunToken() === scopeToken
        && (!requestedToken || scopeToken === requestedToken);
    const resumed = await fetchHollowGateResume(params.character.name);
    if (!current()) return "error";
    if (resumed.kind === 'ended') {
        if (!requestedToken || resumed.token !== requestedToken || params.currentRunToken() !== requestedToken
            || resumed.character.name !== params.character.name || resumed.character.hollowGateRun !== null
            || !params.commitCharacter(resumed.character, resumed.saveVersion)) return 'error';
        params.setHollowGateRun(null);
        params.setHollowGateEvent(null);
        params.setHollowGateHiddenChamber(null);
        params.setScreen(resumed.character.hospitalized || resumed.character.hp <= 0 ? 'hospital' : 'worldMap');
        return 'ended';
    }
    if (resumed.kind !== "live") {
        if (resumed.kind === "gone" && params.character.hp <= 0) {
            params.setHollowGateRun(null);
            params.setScreen("hospital");
        }
        return resumed.kind;
    }
    const state = resumed.state;
    if (scopeToken && state.token !== scopeToken) return "error";
    const variant = hollowGateResumeVariant(state, params.character.hollowGateRun?.variant);
    let run: HollowGateShrineRun;
    try {
        const { generateHollowGateShrineRun, HOLLOW_GATE_BOARD_GENERATIONS } = await loadHollowGateGenerator();
        // The immutable manifest identifies the old count without a save migration.
        // Reproduce its original seeded layout, rooms and fog before rebuilding.
        const legacyPacing = state.manifest && Object.values(state.manifest.nodes).filter(kind => kind === 'battle').length === 4 + Math.min(5, state.floor);
        const sealedDims = { width: state.floorWidth, height: state.floorHeight };
        // A run below floor 5 and this week's affix draw their floors too.
        const shape = hollowGateResumeShape(state);
        let generated = generateHollowGateShrineRun(state.floor, variant, state.seed, Boolean(legacyPacing), true, "auto", sealedDims, shape);
        // A floor sealed by an earlier generator (before temple layouts or
        // secret passages): redraw it the way it was drawn, rather than
        // falling back to the bare manifest.
        if (state.manifest && !hollowGateBoardMatchesManifest(generated, state.manifest)) {
            for (const { secrets, layout } of HOLLOW_GATE_BOARD_GENERATIONS.slice(1)) {
                const earlier = generateHollowGateShrineRun(state.floor, variant, state.seed, Boolean(legacyPacing), secrets, layout, sealedDims, shape);
                if (hollowGateBoardMatchesManifest(earlier, state.manifest)) { generated = earlier; break; }
            }
        }
        run = applyAttunementToRun(rebuildHollowGateRun(state, generated, variant), params.character, false);
    } catch {
        return "error";
    }
    if (!current()) return "error";
    params.setHollowGateRun(run);
    params.setHollowGateLog(["You return to your unfinished run. The floor, your path and every cleared tile are as you left them."]);
    params.setHollowGateEvent(null);
    params.setHollowGateHiddenChamber(null);
    params.setCharacter((previous) => (previous ? { ...previous, hollowGateRun: run } : previous));
    params.setCurrentBiome("shadow");
    params.setCurrentWeather(weatherForBiome("shadow"));
    params.setScreen("hollowGateShrine");
    // An augment still unchosen (a reload during the pick) is offered again.
    resumeHollowGateServerRun({
        currentRunToken: params.currentRunToken,
        playerName: params.character.name,
        run,
        setRun: params.setHollowGateRun,
        setCharacter: params.setCharacter,
        setEvent: params.setHollowGateEvent,
        pushLog: params.pushHollowGateLog,
    });
    return "recovered";
}
