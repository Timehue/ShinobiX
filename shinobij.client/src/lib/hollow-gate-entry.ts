import type { Dispatch, SetStateAction } from "react";
import { gameConfirm } from "../components/GameAlert";
import { gameToast } from "../components/GameToast";
import { RIFT_CONDITIONS, RIFT_CONDITION_BONUS, isRiftConditionId, riftConditionOfDay, riftConditionRule } from "../../../shared/rift-conditions";
import { HOLLOW_GATE_KEY_ID } from "../constants/game";
import { weatherForBiome } from "../data/sectors";
import type { Character, HollowGateEventConfig, HollowGateShrineRun, VersionedCharacterCommit } from "../types/character";
import type { Screen, WeatherType } from "../types/core";
import { countItem } from "./inventory";
import { currentDateKey } from "./utils";
import { attunementDailyBonus } from "./hollow-gate-attunement";
import { buildHollowGateRunFromStart, HOLLOW_GATE_FLOOR_LOAD_FAILED } from "./hollow-gate-run-build";
import type { HollowGateRecoveryParams } from "./hollow-gate-recovery";
import { rememberEntryHollowGateSeal, sealHollowGateFloor } from "./hollow-gate-event-api";
import { startHollowGateServerRun, attachStartedRun } from "./hollow-gate-server";
import { hollowGateRunMaxFloor, hollowGateBossDisplayName, variantFromEventConfig } from "./hollow-gate-variant";
import { isHollowGateUnlocked, loadVillageState } from "./world-state";
import { requireServerSettlement } from "./server-settlement-gate";
import type { HiddenChamberState, HollowGateEventModal } from "./hollow-gate-tile";

// App attaches this to its fire-and-forget entry call (see the module).
export { reportHollowGateEntryFailure } from "./hollow-gate-entry-failure";

type SetState<T> = Dispatch<SetStateAction<T>>;

/** The run log line while the server has not sealed the floor (it refuses every move until it does). */
const FLOOR_SEAL_PENDING_LINE = "This floor is still loading from the server. Reconnect before moving.";

/**
 * recoverHollowGateRun, loaded on demand: a mid-run reload is rare, so its
 * rebuild code stays out of the boot bundle. A chunk that cannot load reports
 * "error", which every caller treats as "the server could not be read".
 */
export function recoverHollowGateRunLazily(params: HollowGateRecoveryParams): Promise<"recovered" | "ended" | "gone" | "error"> {
    return import("./hollow-gate-recovery")
        .then(({ recoverHollowGateRun }) => recoverHollowGateRun(params))
        .catch(() => "error" as const);
}

/** Boot must not trust an older saved drawing after a server-side descent. */
export async function recoverHollowGateRunOnBoot(params: HollowGateRecoveryParams): Promise<void> {
    const character = params.character;
    const scopeToken = character.hollowGateRun?.runToken ?? character.lastHollowGateStart?.token ?? params.currentRunToken();
    if (params.isCurrent?.() === false || character.hollowGateRun?.completed
        || (!character.hollowGateRun?.runToken && !character.lastHollowGateStart?.token) || character.hospitalized) return;
    params.setHollowGateRun(null);
    params.setScreen("hollowGateShrine");
    const outcome = await recoverHollowGateRunLazily(params);
    if (outcome === "gone" && params.isCurrent?.() !== false && params.currentRunToken() === scopeToken) params.setScreen(character.hp <= 0 ? "hospital" : "worldMap");
}

type HollowGateEntryParams = {
    relayCode?: string;
    isCurrent?: () => boolean;
    canEnter?: () => boolean;
    signal?: AbortSignal;
    currentRunToken: () => string | undefined;
    commitCharacter: VersionedCharacterCommit;
    eventCfg?: HollowGateEventConfig;
    character: Character | null;
    setHollowGateRun: SetState<HollowGateShrineRun | null>;
    setHollowGateLog: SetState<string[]>;
    setHollowGateEvent: SetState<HollowGateEventModal>;
    setHollowGateHiddenChamber: SetState<HiddenChamberState>;
    setCharacter: SetState<Character | null>;
    setCurrentBiome: (value: "shadow") => void;
    setCurrentWeather: (value: WeatherType) => void;
    setScreen: (value: Screen) => void;
    setHollowGateIntroPage: SetState<number | null>;
    pushHollowGateLog: (line: string) => void;
};

/** Restore or start one sealed Hollow Gate run, then publish its entry state. */
export async function enterHollowGateShrineFlow(params: HollowGateEntryParams) {
    const {
        eventCfg, character, setHollowGateRun, setHollowGateLog, setHollowGateEvent,
        setHollowGateHiddenChamber, setCharacter, setCurrentBiome, setCurrentWeather,
        setScreen, setHollowGateIntroPage, pushHollowGateLog,
    } = params;
    const interrupted = () => params.isCurrent?.() === false || params.canEnter?.() === false || params.signal?.aborted === true;
    const preserveStartedRun = (start: Awaited<ReturnType<typeof startHollowGateServerRun>>) => {
        if (start?.character && params.isCurrent?.() !== false) {
            params.commitCharacter(start.character, start._saveVersion);
        }
    };
    if (interrupted()) return;
    if (!requireServerSettlement("hollowGateRun")) return;
    if (!character) return;
    if (character.hp <= 0) {
        const token = character.hollowGateRun?.runToken ?? character.lastHollowGateStart?.token;
        if (params.currentRunToken() !== token) return;
        await recoverHollowGateRunLazily({ ...params, character, isCurrent: () => !interrupted() });
        if (!interrupted() && params.currentRunToken() === token) setScreen("hospital");
        return;
    }
    // A live run whose board never reached the save (a reload mid-run): rebuild
    // its current floor from the server instead of replaying the start, which
    // could only redraw floor 1. Only an ordinary gone response falls back to
    // replaying the start marker; terminal and unreadable responses stop entry.
    if (!character.hollowGateRun && character.lastHollowGateStart?.token) {
        const recovered = await recoverHollowGateRunLazily({
            ...params, character, isCurrent: () => !interrupted(),
        });
        if (interrupted() || recovered !== 'gone' || params.currentRunToken() !== character.lastHollowGateStart.token) return;
    }
    if (interrupted()) return;
    // Event gates reshape the run (fewer floors / smaller board / bespoke
    // boss) and may relax the entry gates; the standard shrine when absent.
    const variant = eventCfg ? variantFromEventConfig(eventCfg) : undefined;
    const gateName = eventCfg?.label || (eventCfg ? "Event Gate" : "Hollow Gate Shrine");
    // If the start response or first browser save was interrupted, replay
    // the exact request marker. This neither spends a second key nor bumps
    // the daily count; the start endpoint returns the durable original run.
    // A marker the server reports as spent belongs to a run that already
    // ended; fall through to a fresh start (new request id, full entry checks).
    let recovered: Awaited<ReturnType<typeof startHollowGateServerRun>> = null;
    const pending = !character.hollowGateRun ? character.lastHollowGateStart : undefined;
    if (pending?.requestId) {
        recovered = await startHollowGateServerRun(
            character.name,
            hollowGateRunMaxFloor({ variant }),
            variant?.id,
            pending.requestId,
        );
        if (interrupted()) { preserveStartedRun(recovered); return; }
    }
    if (pending?.requestId && recovered?.reason !== "hollow-gate-start-spent") {
        if (!recovered?.token || recovered.token !== pending.token) {
            alert("Your paid Hollow Gate start could not be recovered safely. No new key was spent; retry after reconnecting.");
            return;
        }
        await publishStartedRun(recovered, recovered.character ?? character);
        return;
    }
    // Restore an in-progress run, if any. Resuming a run is always free —
    // the key was already consumed when the run was started. The Character
    // normalizer resets daily counters at midnight UTC.
    if (character.hollowGateRun && !character.hollowGateRun.completed) {
        const recovered = await recoverHollowGateRunLazily({ character, isCurrent: () => !interrupted(), currentRunToken: params.currentRunToken, commitCharacter: params.commitCharacter, setHollowGateRun, setHollowGateLog,
            setHollowGateEvent, setHollowGateHiddenChamber, setCharacter, setCurrentBiome, setCurrentWeather, setScreen, pushHollowGateLog });
        if (recovered !== "recovered" && recovered !== 'ended' && !interrupted()) alert("Your unfinished Hollow Gate run could not be read safely. Reconnect and retry; no new run was started.");
        return;
    }

    // Entry rules — BOTH conditions required to start a new run:
    //   (1) The Kage has purchased the Hollow Gate upgrade for this village.
    //       (Event gates skip this unless the config demands it.)
    //   (2) The player owns a Hollow Gate Key, consumed on entry (event
    //       gates may set keyCost 0 = free entry).
    const village = loadVillageState(character.village);
    if ((!eventCfg || eventCfg.requiresUnlock) && !isHollowGateUnlocked(village)) {
        alert("The Hollow Gate seal is still bound. Your village Kage must purchase the Hollow Gate upgrade from the Town Hall before anyone can enter.");
        return;
    }
    const keyCost = eventCfg ? (eventCfg.keyCost ?? 1) : 1;
    // Event runs share the UTC allowance. A spent allowance blocks even
    // key-free starts, so don't recommend buying another key first.
    const todayKey = currentDateKey();
    const runsToday = character.lastDailyReset === todayKey ? (character.dailyHollowGateRuns ?? 0) : 0;
    const dailyCap = 2 + attunementDailyBonus(character);
    if (runsToday >= dailyCap) {
        alert(`You have used ${runsToday}/${dailyCap} entries today. The entry seal resets at midnight UTC.`);
        return;
    }
    const ownedKeys = countItem(character, HOLLOW_GATE_KEY_ID);
    if (keyCost > 0 && ownedKeys <= 0) {
        alert("You need a Hollow Gate Key. Open Supplies at the Crafter to forge one with Dungeon Keys or Fate Shards. With Key Forge unlocked, you can also use Hollow Shards in Shrine Attunement.");
        return;
    }
    const floorsLine = eventCfg ? `\nEvent gate: ${hollowGateRunMaxFloor({ variant })} floor${hollowGateRunMaxFloor({ variant }) === 1 ? "" : "s"}, final boss: ${hollowGateBossDisplayName({ variant })}.` : "";
    const keyLine = keyCost > 0 ? `This consumes 1 Hollow Gate Key (${ownedKeys} owned). Keys are one-time use.` : "Entry is free for this event.";
    const ok = await gameConfirm(`Enter the ${gateName}?\n${floorsLine}\n${keyLine}\nDaily runs: ${runsToday}/${dailyCap}.`, { title: gateName, confirmLabel: "Enter", signal: params.signal });
    if (!ok || interrupted()) return;
    // A rift offers one breach condition a day. Taking it is the player's call; the server seals and judges it.
    let condition = false;
    if (eventCfg?.rift) {
        const offered = RIFT_CONDITIONS.find((entry) => entry.id === riftConditionOfDay(eventCfg.id, Date.now()))!;
        condition = await gameConfirm(`Today's breach condition: ${offered.name}.\n${riftConditionRule(offered.id, hollowGateRunMaxFloor({ variant }))}\nKept, it adds ${Math.round(RIFT_CONDITION_BONUS * 100)}% Ryō to this rift's report. Broken, the report pays as usual.`,
            { title: 'Breach condition', confirmLabel: 'Take it on', cancelLabel: 'Go without', signal: params.signal });
        if (interrupted()) return;
    }

    // Server daily-cap HARD-block (audit #7): with the server-auth flag on, ask the
    // server BEFORE spending the Key — a 'daily-cap' reply (e.g. a backdated reset
    // that beat the client gate) blocks the dive. Unreachable / SESSION unset → null
    // → hard stop. A reward-bearing local fallback is never mounted.
    // The settle ledger scales with floorDepth — a short event gate
    // declares its own depth so settlement matches the shorter run.
    const serverStart = params.relayCode && !variant
        ? await startHollowGateServerRun(character.name, hollowGateRunMaxFloor({ variant }), undefined, undefined, params.relayCode)
        : await startHollowGateServerRun(character.name, hollowGateRunMaxFloor({ variant }), variant?.id, undefined, undefined, condition);
    if (serverStart?.riftConditionId && isRiftConditionId(serverStart.riftConditionId)) {
        gameToast(`Breach condition taken: ${riftConditionRule(serverStart.riftConditionId, hollowGateRunMaxFloor({ variant }))}`, { kind: 'info', duration: 10000 });
    }
    if (interrupted()) { preserveStartedRun(serverStart); return; }
    if (serverStart?.reason === 'party-unavailable' || serverStart?.reason === 'start-conflict') {
        alert('The party changed or the invitation expired. Check that the host is on floor one with an open seat. No key was spent.');
        return;
    }
    if (serverStart?.reason === "daily-cap") {
        alert("The daily entry seal has reached its limit. It resets at midnight UTC.");
        return;
    }
    // Named explicitly: the generic fallback below says to retry when the connection is stable, which is unactionable until discharge.
    if (serverStart?.reason === "hospitalized") { alert("You are still being treated. Leave the hospital before descending. No key was spent."); return; }
    if (serverStart?.reason === "rift-claim-pending") { alert("You already broke this rift, and its report is still being sealed. Your reward is safe. If it does not arrive shortly, reload the game."); return; }
    if (serverStart?.reason === "hollow-gate-key-required") {
        alert("You need a Hollow Gate Key. Check your inventory or forge one under Supplies at the Crafter.");
        return;
    }
    if (serverStart?.reason === "hollow-gate-run-active") {
        alert("You have an unfinished dive. Reload to resume it without spending another key.");
        return;
    }
    if (!serverStart?.token || !serverStart.character) {
        alert("The Hollow Gate could not establish a secure server run. No key was spent locally; retry when the connection is stable.");
        return;
    }

    await publishStartedRun(serverStart, serverStart.character, { keyCost });

    // Fresh and replayed starts share the same awaited publication boundary.
    // Recovery keeps its original counters and does not replay the entry intro.
    async function publishStartedRun(start: NonNullable<Awaited<ReturnType<typeof startHollowGateServerRun>>>, base: Character,
        fresh?: { keyCost: number }) {
        const run = await buildHollowGateRunFromStart(start, variant, fresh ? character! : base).catch(() => null);
        if (interrupted()) { preserveStartedRun(start); return; }
        if (!run) { preserveStartedRun(start); alert(HOLLOW_GATE_FLOOR_LOAD_FAILED); return; }
        const floorSeal = await sealHollowGateFloor(character!.name, start.token!, run);
        if (interrupted()) { preserveStartedRun(start); return; }
        // A save may have overtaken the start while the board loaded. The
        // returned character owns the UTC reset, run ordinal and spent key.
        if (start.character && !params.commitCharacter(start.character, start._saveVersion)) {
            alert("Your save changed while the shrine opened. Refresh to resume the dive without spending another key.");
            return;
        }
        rememberEntryHollowGateSeal(start.token!, run.floor, floorSeal);
        const sealedRun = { ...run, wanderers: floorSeal.wanderers, floorFeatures: floorSeal.floorFeatures,
            floorFeaturesVersion: floorSeal.floorFeatures ? 1 as const : undefined, detourTileIndex: floorSeal.detour?.tileIndex,
            detourExtraSteps: floorSeal.detour?.extraSteps, riftSignalTileIndex: floorSeal.riftSignal?.tileIndex };
        setHollowGateRun(sealedRun);
        setHollowGateLog([fresh ? fresh.keyCost > 0
            ? "You press a Hollow Gate Key against the broken torii. The seal bends. You descend."
            : `The ${gateName} stands open because its event seal is already released. You descend.`
            : "You resume your interrupted descent at the broken torii. Your route is restored without spending another key.",
            ...(!floorSeal.ok ? [FLOOR_SEAL_PENDING_LINE] : [])]);
        setHollowGateEvent(null);
        setHollowGateHiddenChamber(null);
        if (fresh) setHollowGateIntroPage(variant || !character!.hollowGateIntroSeen ? 0 : null);
        setCharacter(previous => previous ? {
            ...previous, hollowGateRun: sealedRun,
            ...(fresh && !variant ? { hollowGateIntroSeen: true } : {}),
        } : previous);
        setCurrentBiome("shadow");
        setCurrentWeather(weatherForBiome("shadow"));
        setScreen("hollowGateShrine");
        attachStartedRun(start, { currentRunToken: params.currentRunToken, playerName: character!.name, setRun: setHollowGateRun, setCharacter, setEvent: setHollowGateEvent, pushLog: pushHollowGateLog });
    }
}
