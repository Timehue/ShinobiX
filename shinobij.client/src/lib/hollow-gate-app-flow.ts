import { useEffect, useRef, useState, type RefObject } from "react";
import { gameConfirm } from "../components/GameAlert";
import type { HollowGatePetFightRef } from "../components/HollowGatePetFight";
import type { Character, HollowGateShrineRun, HollowGateTile, VersionedCharacterCommit } from "../types/character";
import type { Screen } from "../types/core";
import { prisonName, prisonArt } from "../../../shared/drowned-prison";
import { questRift, riftCast, riftFoe, riftStandee } from '../../../shared/rift-guardians';
import { deepFoe } from "../../../shared/deep-shrine";
import { hollowGateHoundName, type HollowGateHoundKind } from "../../../shared/hollow-gate-contract";
import { hollowGateNextDepthCap } from "../../../shared/hollow-gate-depth";
import { HOLLOW_GATE_LOSS_HP_PERCENT } from "../../../shared/hollow-gate-loss";
import { applyAttunementToRun } from "./hollow-gate-attunement";
import { settleHollowGateCombat, type HollowGateCombatSettleResult, type HollowGateServerFight } from "./hollow-gate-combat-api";
import { hollowGateDiveEnded, matchesHollowGateFight } from "./hollow-gate-run-scope";
// The procedural floor generator is loaded on demand — see
// ./hollow-gate-generator-loader.
import { loadHollowGateGenerator, warmHollowGateGenerator } from "./hollow-gate-generator-loader";
import { cacheDynamicImport } from "./lazyWithRetry";
import { formatHollowGateCombatReward, type HollowGatePveFightRef } from "./hollow-gate-pve";
import { hollowGateAlphaCinematicImage } from "./hollow-gate-portraits";
import {
    finalizeHollowGateRunEnd,
    reportHollowGateRunError,
} from "./hollow-gate-server";
import type { HiddenChamberState, HollowGateEventModal } from "./hollow-gate-tile";
import {
    hollowGateBossDisplayName,
    hollowGateRunMaxFloor,
} from "./hollow-gate-variant";

function encounterName(run: HollowGateShrineRun | null, floor: number, kind: HollowGateHoundKind) {
    const rift = questRift(run?.variant?.id);
    if (rift) return riftFoe(rift, kind).name;
    const watch = run?.wanderers?.[0];
    return watch?.device ? deepFoe(watch.device.region, kind).name
        : (watch?.pursuit === 'tide' ? prisonName : hollowGateHoundName)(floor, kind);
}

/** A board sealed without patrols retains the original defeat notice. A
 * quest Rift can identify its opponent even with no patrols left on the floor. */
export function hollowGatePetDefeatOpponent(run: HollowGateShrineRun | null, floor: number, kind: HollowGateHoundKind) {
    if (!run?.wanderers?.length && !questRift(run?.variant?.id)) return 'The Hollow Hound';
    return encounterName(run, floor, kind);
}

type SetState<T> = (value: T | ((previous: T) => T)) => void;

/** The identity of the floor a descend was started from. */
export type HollowGateFloorRef = { runToken?: string; floor: number };

/**
 * True when `live` is still the very floor `from` was captured on.
 *
 * A descend generates the next floor behind an await, and anything can happen
 * during it: the player can Leave (which SETTLES the run token server-side),
 * hit Emergency Forfeit, or start a whole new run. Writing floor N+1 after any
 * of those resurrects a run the server considers finished — the mirror effect
 * persists it to character.hollowGateRun, and the next boot resumes a phantom
 * floor whose every step is rejected, with no way out but Emergency Forfeit.
 */
export function isSameHollowGateFloor(
    live: HollowGateShrineRun | null | undefined,
    from: HollowGateFloorRef,
): boolean {
    if (!live) return false;
    return live.runToken === from.runToken && live.floor === from.floor;
}

/**
 * The guarded functional update a completed descend commits with. Returns
 * `previous` UNCHANGED whenever the live run is no longer the floor the
 * descend started from, so a late write can never clobber live state.
 *
 * The carried-forward values come from the `from` snapshot, exactly as the
 * unguarded version used them — the board is locked for the duration of the
 * descend, so no step can have altered them in between.
 */
export function hollowGateDescendUpdate(
    previous: HollowGateShrineRun | null,
    from: HollowGateShrineRun,
    next: HollowGateShrineRun,
): HollowGateShrineRun | null {
    if (!isSameHollowGateFloor(previous, from)) return previous;
    return {
        ...next,
        keys: from.keys,
        torch: Math.min(10, from.torch + 4),
        entryCurrencies: from.entryCurrencies,
        runToken: from.runToken,
        serverSeed: from.serverSeed,
        augmentOffers: from.augmentOffers,
        chosenAugment: from.chosenAugment,
        secondWindArmed: from.secondWindArmed,
        earnedXp: from.earnedXp,
        earnedFragments: from.earnedFragments,
        earnedVeils: from.earnedVeils,
    };
}

/**
 * The open pet-duel encounter, re-pointed at a shinobi fight for the same node.
 * Anything else is returned unchanged. See onPetFightUnavailable below.
 */
export function hollowGateShinobiFallback(run: HollowGateShrineRun | null): HollowGateShrineRun | null {
    return run?.activeCombat?.mode === "pet"
        ? { ...run, activeCombat: { ...run.activeCombat, mode: "pve" } }
        : run;
}

/**
 * The shrine run after a fight that leaves its encounter unresolved: a pet
 * defeat, a shinobi escape, or a Second Wind revival. `saved` is the settle
 * reply's `character.hollowGateRun`, and in a live run that is only the
 * server's own projection, with no board: the autosave does not run inside the
 * shrine, so the drawn tiles never reach the save. Rendering that projection
 * crashed the shrine, so it replaces the live run only when it is a complete
 * board. `patch` carries what else the outcome changes.
 */
export function hollowGateRunAfterUnresolvedFight(
    live: HollowGateShrineRun | null,
    saved: HollowGateShrineRun | null | undefined,
    patch: Partial<HollowGateShrineRun> = {},
): HollowGateShrineRun | null {
    if (!live || saved === null) return null;
    if (saved?.runToken && saved.runToken !== live.runToken) return live;
    const current = saved && Array.isArray(saved.tiles) ? saved : live;
    return current ? { ...current, activeCombat: undefined, threat: 0, ...patch } : null;
}

/** The shrine run after a pet defeat. See hollowGateRunAfterUnresolvedFight. */
export function hollowGateRunAfterPetDefeat(
    live: HollowGateShrineRun | null,
    saved: HollowGateShrineRun | null | undefined,
): HollowGateShrineRun | null {
    return hollowGateRunAfterUnresolvedFight(live, saved);
}

/**
 * The shrine and fight screens, cached so a warm-up and App's lazy render share
 * one import. The shrine starts loading while the player confirms the key.
 */
export const loadHollowGateShrineView = cacheDynamicImport(() => import("../features/hollowGate/HollowGateShrineView"));
export const loadHollowGateFight = cacheDynamicImport(() => import("../screens/HollowGateFight"));

/**
 * While the shrine is on screen (a fresh dive, an admin playtest, or any boot
 * restore straight into a run), warm the generator chunks, and shortly after,
 * the fight screen, so the first encounter opens without a download. The fight
 * is not warmed on Save-Data.
 */
export function useHollowGateShrineWarmup(onShrine: boolean): void {
    useEffect(() => {
        if (!onShrine) return;
        warmHollowGateGenerator();
        if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
        const timer = window.setTimeout(() => { void loadHollowGateFight().catch(() => undefined); }, 1500);
        return () => window.clearTimeout(timer);
    }, [onShrine]);
}

/** The run fields one step changes: the optimistic move and the server's answer to it. */
const HOLLOW_GATE_STEP_FIELDS: ReadonlySet<string> = new Set(["playerX", "playerY", "tiles", "torch", "threat", "wardSteps", "stepVersion", "wanderers"]);

/** True when `next` differs from `previous` only in what a step changes. */
export function hollowGateStepOnlyChange(
    previous: HollowGateShrineRun | null | undefined,
    next: HollowGateShrineRun | null | undefined,
): boolean {
    if (!previous || !next || previous === next) return false;
    const before = previous as unknown as Record<string, unknown>, after = next as unknown as Record<string, unknown>;
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
        if (!HOLLOW_GATE_STEP_FIELDS.has(key) && before[key] !== after[key]) return false;
    }
    return true;
}

/** How long walking must pause before a step's board reaches the character copy. */
export const HOLLOW_GATE_MIRROR_SETTLE_MS = 600;

/** Loading a sealed board is not a terminal run clear. */
export function hollowGateMirroredCharacter<T extends { hollowGateRun?: HollowGateShrineRun | null }>(previous: T | null, run: HollowGateShrineRun | null): T | null {
    if (!previous || !run || previous.hollowGateRun === run) return previous;
    return { ...previous, hollowGateRun: run };
}

/**
 * Mirror the live shrine run into character.hollowGateRun, the copy the save
 * payload and a re-entry read. Copying it on every step re-rendered the whole
 * App a second time per tile. Any other change (a new run, a floor, a fight,
 * an event, the end) is still copied at once; a step's board and position
 * follow once walking pauses. A pending copy is dropped when the run changes
 * again or the shrine screen closes, so it can never write a run that is no
 * longer live (the phantom-floor trap isSameHollowGateFloor describes).
 */
export function useHollowGateRunMirror({ screen, run, characterRef, setCharacter }: {
    screen: Screen;
    run: HollowGateShrineRun | null;
    characterRef: RefObject<Character | null>;
    setCharacter: SetState<Character | null>;
}): void {
    useEffect(() => {
        if (screen !== "hollowGateShrine" || !run) return;
        const mirror = () => setCharacter((prev) => hollowGateMirroredCharacter(prev, run));
        if (!hollowGateStepOnlyChange(characterRef.current?.hollowGateRun, run)) { mirror(); return; }
        const timer = window.setTimeout(mirror, HOLLOW_GATE_MIRROR_SETTLE_MS);
        return () => window.clearTimeout(timer);
    }, [screen, run, characterRef, setCharacter]);
}

export function useHollowGateAppFlow(params: {
    character: Character | null;
    run: HollowGateShrineRun | null;
    sharedImages: Record<string, string>;
    commitCharacter: VersionedCharacterCommit;
    captureSessionScope: (accountName: string) => { isCurrent: () => boolean };
    setRun: SetState<HollowGateShrineRun | null>;
    setEvent: SetState<HollowGateEventModal>;
    setHiddenChamber: SetState<HiddenChamberState>;
    /** The run-bound Showdown pet encounter, or null when none is open. */
    setPetFight: SetState<HollowGatePetFightRef | null>;
    setPveFight: SetState<HollowGateServerFight | null>;
    setScreen: SetState<Screen>;
    clearRunState: (exit?: boolean) => void;
    clearLog: () => void;
    pushLog: (line: string) => void;
    buildRunSummary: () => string;
}) {
    const {
        character,
        run,
        sharedImages,
        commitCharacter,
        captureSessionScope,
        setRun,
        setEvent,
        setHiddenChamber,
        setPetFight,
        setPveFight,
        setScreen,
        clearRunState,
        clearLog,
        pushLog,
        buildRunSummary,
    } = params;
    const [exitPending, setExitPending] = useState(false);
    // Locks the board while a post-boss descend is in flight. The next floor is
    // built behind an await, and floor N must not be walkable during it: a step
    // taken in that window is discarded by the write that lands after it, and an
    // in-flight step drain can stamp floor-N coordinates onto the floor-N+1
    // board. App threads this into moveHollowGatePlayer's early return.
    const [descending, setDescending] = useState(false);
    // Latest-run ref: `run` is captured per render, so an async continuation
    // cannot ask it whether the run is still the one it started from.
    const runRef = useRef(run);
    runRef.current = run;
    const exitScopeRef = useRef<{ isCurrent: () => boolean } | null>(null);
    // Tracks a forfeit specifically, so abandon() can't double-fire while its
    // own forced leave is settling — without re-blocking it behind exitPending.
    const forfeitInFlight = useRef<{ isCurrent: () => boolean } | null>(null);

    function captureRunScope() {
        const session = captureSessionScope(character?.name ?? "");
        const token = run?.runToken;
        return { isCurrent: () => session.isCurrent() && Boolean(runRef.current) && runRef.current?.runToken === token };
    }

    const clearRunUi = () => {
        // Invalidate overlapping exit replies before React publishes the null run.
        runRef.current = null;
        setRun(null);
        setEvent(null);
        setHiddenChamber(null);
        clearLog();
    };

    async function leave(opts?: { death?: boolean; force?: boolean }) {
        // `force` lets the Emergency Forfeit escape past an in-flight ordinary
        // leave; both settles hit the same run token, so the server decides.
        if ((exitScopeRef.current?.isCurrent() && !opts?.force) || !run || !character) return;
        const scope = captureRunScope();
        if (!scope.isCurrent()) return;
        exitScopeRef.current = scope;
        setExitPending(true);
        try {
            if (!run.runToken) {
                throw new Error("This Hollow Gate run has no valid server settlement token.");
            }
            const result = await finalizeHollowGateRunEnd({
                run,
                outcome: opts?.death ? "death" : "extract",
                character,
                adoption: { commitCharacter, isCurrent: scope.isCurrent, currentRunToken: () => runRef.current?.runToken },
            });
            if (!result.adopted || !scope.isCurrent()) return;
            clearRunUi();
            const died = result.outcome ? result.outcome === "death" : opts?.death;
            setScreen(died ? "hospital" : "worldMap");
        } catch (error) {
            if (!scope.isCurrent()) return;
            reportHollowGateRunError(
                error,
                "The Hollow Gate could not settle this run. Your run remains intact; retry when the connection is stable.",
                () => { if (scope.isCurrent()) { runRef.current = null; clearRunState(true); } },
            );
        } finally {
            if (exitScopeRef.current === scope) {
                exitScopeRef.current = null;
                setExitPending(false);
            }
        }
    }

    async function abandon() {
        if (!run || forfeitInFlight.current?.isCurrent()) return;
        const scope = captureRunScope();
        if (!scope.isCurrent()) return;
        forfeitInFlight.current = scope;
        try {
            const confirmed = await gameConfirm(
                "Forfeit this Hollow Gate run?\n\nThis emergency exit works even if an encounter is broken. The run ends as a defeat, unbanked loot takes the normal death penalty, and you are sent to the hospital.",
                { title: "Emergency Forfeit", confirmLabel: "Forfeit run" },
            );
            if (!confirmed || !scope.isCurrent()) return;
            await leave({ death: true, force: true });
        } finally {
            if (forfeitInFlight.current === scope) forfeitInFlight.current = null;
        }
    }

    /*
     * A sealed pet duel runs on the SHOWDOWN engine, bound to this run, and is
     * drawn like a road-beast challenge: a random 1v1, 2v2 or 3v3 led by the
     * active pet. It stays on the shrine screen rather than detouring through
     * the Pet Arena, because the encounter belongs to the run.
     *
     * Nothing about either team is decided here. The server draws the format,
     * fields the pets and builds the run's own Hounds from the binding. It also
     * decides whether the companion can fight: a new duel needs a ready active
     * pet, while a duel that has begun resumes whatever that pet is doing now.
     * A refusal comes back through onPetFightUnavailable below.
     */
    function launchPetFight(fight: HollowGatePveFightRef) {
        if (!character) return;
        const token = run?.runToken ?? character.hollowGateRun?.runToken;
        if (!token) {
            window.alert("The active pet for this sealed duel is unavailable. Use Emergency Forfeit if the pet cannot be restored.");
            return;
        }
        const leadName = (character.pets ?? []).find((pet) => pet.id === character.activePetId)?.name ?? "Your companion";
        pushLog(`[Pet Duel] ${leadName} enters the seal against ${encounterName(run, fight.floor, fight.kind)}.`);
        setPetFight({
            token,
            runId: fight.runId,
            nodeId: fight.nodeId,
            floor: fight.floor,
            kind: fight.kind,
        });
    }

    /*
     * The pet duel could not open: the companion cannot fight, the encounter
     * was sealed for an older duel, or the connection dropped. Leaving the
     * encounter pointed at the pet made App's resume effect reopen the refused
     * duel in a loop until rate limits cut it off, with movement sealed and
     * Emergency Forfeit as the only exit.
     *
     * Point the open encounter at a shinobi fight instead. The resume effect
     * then asks combat-start for the same node in PvE mode, and the server
     * swaps out the untouched pet duel (retireUnstartedHollowGatePetBinding).
     */
    function onPetFightUnavailable() {
        if (run?.runToken !== runRef.current?.runToken || !run?.activeCombat
            || !matchesHollowGateFight(runRef.current, { ...run.activeCombat, token: run.runToken }, "pet")) return;
        const petName = (character?.pets ?? []).find((pet) => pet.id === character?.activePetId)?.name ?? "Your companion";
        setRun(hollowGateShinobiFallback);
        setPetFight(null);
        pushLog(`${petName} could not enter the seal, so you step into the fight yourself.`);
    }

    function markResolvedTile(tiles: HollowGateTile[], nodeId?: string): HollowGateTile[] {
        const match = /^floor:\d+:tile:(\d+)$/.exec(nodeId ?? "");
        const index = match ? Number(match[1]) : -1;
        if (index < 0 || index >= tiles.length) return tiles;
        const next = tiles.slice();
        next[index] = { ...next[index], resolved: true };
        return next;
    }

    /**
     * Build and commit the floor below `from` after its boss has fallen.
     *
     * Kept out of onBattleWin so the failure path can offer a real retry: the
     * boss tile is already marked resolved, so without this there is no way back
     * to the staircase and a dropped chunk would strand the run on a cleared
     * floor with nothing but Emergency Forfeit.
     */
    async function descendAfterBoss(from: HollowGateShrineRun) {
        setDescending(true);
        try {
            const { generateHollowGateShrineRun } = await loadHollowGateGenerator();
            const generated = generateHollowGateShrineRun(from.floor + 1, from.variant, from.serverSeed, false, true, "auto", { width: from.width, height: from.height });
            const next = character ? applyAttunementToRun(generated, character, false) : generated;
            if (!isSameHollowGateFloor(runRef.current, from)) {
                // Left / forfeited / already advanced while this was building.
                pushLog(`The stair below Floor ${from.floor} closes. That descent is no longer part of this run.`);
                return;
            }
            setRun((previous) => hollowGateDescendUpdate(previous, from, next));
            pushLog(`You descend to Floor ${next.floor}. Torch flares: +4.`);
        } catch (error) {
            const detail = error instanceof Error ? error.message : "the connection dropped";
            pushLog(`The stair below Floor ${from.floor} will not open: ${detail}`);
            if (!isSameHollowGateFloor(runRef.current, from)) return;
            setEvent({
                title: "The Stair Will Not Open",
                body: `The shrine cannot draw the floor below ${from.floor}.\n\n${detail}\n\nYour run and its haul are intact. Try the stair again, or hold position and leave to bank what you carry.`,
                kind: "descend",
                choices: [
                    { label: "Try the stair again", tone: "primary", onSelect: () => { setEvent(null); void descendAfterBoss(from); } },
                    { label: "Hold position", onSelect: () => setEvent(null) },
                ],
            });
        } finally {
            setDescending(false);
        }
    }
    function onBattleWin(resolved?: { isBoss?: boolean; isAmbush?: boolean; nodeId?: string }) {
        const latestRun = runRef.current;
        if (!run || !latestRun || !isSameHollowGateFloor(latestRun, run)) return;
        const isBoss = Boolean(resolved?.isBoss);
        const isAmbush = Boolean(resolved?.isAmbush);
        if (isBoss) {
            const tiles = markResolvedTile(
                latestRun.tiles.map((tile) => tile.kind === "boss" ? { ...tile, resolved: true } : tile),
                resolved?.nodeId,
            );
            const rift = questRift(latestRun.variant?.id);
            const isFinalFloor = latestRun.floor >= hollowGateRunMaxFloor(latestRun);
            // A block boss with a deep stair below leaves the run open: a run
            // marked completed is not restored on reload, which would strand it.
            const deeper = isFinalFloor ? hollowGateNextDepthCap({ floorDepth: hollowGateRunMaxFloor(latestRun), variantId: latestRun.variant?.id }) : null;
            setRun({ ...latestRun, activeCombat: undefined, tiles, completed: isFinalFloor && !deeper, threat: 0 });
            pushLog(`${hollowGateBossDisplayName(latestRun)} falls on Floor ${latestRun.floor}. ${isFinalFloor ? (deeper ? "The floor is cleared, and a deep stair opens below." : rift ? "The breach is sealed." : "The shrine is cleared!") : "A staircase opens below."}`);
            if (isFinalFloor) {
                // Floors 10, 15 and 20 are deep-stair bosses: the shrine was
                // already reclaimed on floor 5, so they get their own copy.
                const deepFloor = Boolean(latestRun.depthCap);
                const prison = latestRun.wanderers?.[0]?.pursuit === 'tide';
                const region = latestRun.wanderers?.[0]?.device?.region;
                setEvent({
                    title: rift ? riftCast[rift][3] + ' defeated' : latestRun.variant?.label ? `${latestRun.variant.label} Cleared` : deepFloor ? `Floor ${latestRun.floor} Cleared` : "Hollow Gate Shrine Cleared",
                    eyebrow: rift ? 'BREACH SEALED · FIELD REPORT' : prison ? 'LAST CROSSING · THE DOCK IS FREE' : deepFloor ? `DEEP SEAL BROKEN · FLOOR ${latestRun.floor}` : "ALPHA SEAL BROKEN · SHRINE RECLAIMED",
                    presentation: "boss-victory",
                    image: rift ? riftStandee(riftCast[rift]) : region ? deepFoe(region, 'boss').avatarImage : prison ? prisonArt(true) : hollowGateAlphaCinematicImage(sharedImages),
                    body: rift ? "Leave the Rift to file your report and collect your reward, including one Veil of the Hollow."
                        : deeper ? `Bank your haul now or descend to Floor ${latestRun.floor + 1}. The next guardian waits on Floor ${deeper}.` : '',
                    runSummary: buildRunSummary(),
                    kind: "boss",
                    choices: [{
                        label: rift ? "Leave the Rift" : deeper ? "Take rewards + leave" : "Take final rewards + leave",
                        tone: "primary",
                        onSelect: () => {
                            setEvent(null);
                            void leave();
                        },
                    }, ...(deeper ? [{
                        label: "Go deeper",
                        deepStair: true,
                        onSelect: () => {
                            setEvent(null);
                            pushLog(`The deep stair waits below Floor ${latestRun.floor}. You can also take it from the side panel.`);
                        },
                    }] : [])],
                });
                return;
            }
            // The floor generator is loaded on demand (see
            // ./hollow-gate-generator-loader). It is warmed the moment the shrine
            // screen mounts, so by the time a boss falls the module is normally
            // already resident and this resolves on a microtask.
            //
            // "Normally" is not "always", so the descend below is fully guarded:
            // the board is LOCKED for its duration (setDescending), the commit is a
            // guarded functional update that drops a stale floor rather than
            // overwriting live state, and a chunk failure is reported with a
            // retry instead of leaving the player on a cleared floor in silence.
            void descendAfterBoss(latestRun);
            return;
        }
        setRun({
            ...latestRun,
            activeCombat: undefined,
            tiles: markResolvedTile(latestRun.tiles, resolved?.nodeId),
            wanderers: latestRun.wanderers?.map(n => n.nodeId === resolved?.nodeId ? { ...n, spent: true } : n),
            threat: 0,
        });
        pushLog(isAmbush
            ? "The ambush ends. Threat fades, but the Torch of Reiki keeps burning down. Find a chest or shrine to rekindle it."
            : `${latestRun.wanderers?.some(n => n.nodeId === resolved?.nodeId) ? 'Hunter' : questRift(latestRun.variant?.id) ? encounterName(latestRun, latestRun.floor, 'battle') : latestRun.wanderers?.[0]?.device ? 'Sentry' : latestRun.wanderers?.[0]?.pursuit === 'tide' ? 'Spirit' : 'Hollow Hound'} defeated. Threat fades, but the Torch of Reiki keeps burning down.`);
    }

    function acceptCombatResult(result: HollowGateCombatSettleResult) {
        const saved = result.character?.hollowGateRun;
        if ((saved?.runToken && saved.runToken !== run?.runToken)
            || (saved?.floor != null && saved.floor !== run?.floor)
            || (saved?.activeCombat && saved.activeCombat.runId !== run?.activeCombat?.runId)) {
            throw new Error("The shrine has moved on. Reload to resume your current dive.");
        }
        if (!result.character || !commitCharacter(result.character, result._saveVersion)) {
            throw new Error("A newer save is available. Retry to confirm the result.");
        }
    }

    async function settlePveBattle(runId: string, playerName: string): Promise<HollowGateCombatSettleResult> {
        const fight = run?.activeCombat;
        const token = run?.runToken;
        const scope = captureRunScope();
        const isCurrent = () => scope.isCurrent() && matchesHollowGateFight(runRef.current, fight ?? null, "pve");
        if (!token || character?.name !== playerName || fight?.runId !== runId || !isCurrent()) {
            throw new Error("This Hollow Gate encounter is no longer active.");
        }
        const result = await settleHollowGateCombat({ playerName, token, runId });
        if (!isCurrent()) throw new Error("This Hollow Gate encounter is no longer active.");
        acceptCombatResult(result);
        return result;
    }

    function closeEndedDive(result: HollowGateCombatSettleResult) {
        clearRunUi();
        clearRunState();
        const defeated = result.character?.hospitalized || (result.character && result.character.hp <= 0);
        setScreen(defeated ? "hospital" : "worldMap");
    }

    function onPveBattleEnd(result: HollowGateCombatSettleResult, fight: HollowGatePveFightRef) {
        if (run?.runToken !== runRef.current?.runToken || !matchesHollowGateFight(runRef.current, fight, "pve")) return;
        setPveFight(null);
        if (hollowGateDiveEnded(result)) {
            closeEndedDive(result);
        } else if (result.won) {
            const rewardLine = result.alreadyReported ? "" : formatHollowGateCombatReward(result);
            if (rewardLine) pushLog(`Server reward banked: ${rewardLine}.`);
            onBattleWin({ isBoss: fight.kind === "boss", isAmbush: fight.kind === "ambush", nodeId: fight.nodeId });
        } else if (result.escaped) {
            setRun(previous => hollowGateRunAfterUnresolvedFight(previous, result.character?.hollowGateRun ?? undefined));
            pushLog("You withdraw. The path remains open and Threat resets.");
        } else if (result.revived) {
            setRun(previous => hollowGateRunAfterUnresolvedFight(previous, result.character?.hollowGateRun ?? undefined, { secondWindArmed: false }));
            pushLog("Second Wind pulls you back from defeat at half health.");
        } else {
            closeEndedDive(result);
        }
    }

    function onPetBattleEnd(result: HollowGateCombatSettleResult, gate: HollowGatePetFightRef) {
        if (!matchesHollowGateFight(runRef.current, gate, "pet")) return;
        acceptCombatResult(result);
        setPetFight(null);
        if (hollowGateDiveEnded(result)) {
            closeEndedDive(result);
            return;
        }
        if (result.won) {
            const rewardLine = result.alreadyReported ? "" : formatHollowGateCombatReward(result);
            if (rewardLine) pushLog(`Server reward banked: ${rewardLine}.`);
            onBattleWin({
                isBoss: gate.kind === "boss",
                isAmbush: gate.kind === "ambush",
                nodeId: gate.nodeId,
            });
            pushLog(`${encounterName(runRef.current, gate.floor, gate.kind)} is driven back by your pet. The sealed path opens.`);
            return;
        }
        const opponent = hollowGatePetDefeatOpponent(runRef.current, gate.floor, gate.kind);
        setRun((previous) => hollowGateRunAfterPetDefeat(previous, result.character?.hollowGateRun ?? undefined));
        pushLog(result.alreadyReported ? "The pet result was already sealed. No HP or rewards are applied again."
            : `${opponent} wins the pet duel. The seal takes ${HOLLOW_GATE_LOSS_HP_PERCENT}% of maximum HP, stopping at 1 HP; the encounter remains unresolved.`);
    }

    return {
        exitPending: exitPending && Boolean(exitScopeRef.current?.isCurrent()),
        descending,
        leave,
        abandon,
        launchPetFight,
        onPetFightUnavailable,
        settlePveBattle,
        onPveBattleEnd,
        onPetBattleEnd,
    };
}
