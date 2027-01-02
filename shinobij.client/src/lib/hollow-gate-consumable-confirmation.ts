import type { HollowGateShrineRun, VersionedCharacterCommit } from "../types/character";
import { HOLLOW_SHARD_CONSUMABLES } from "./hollow-gate-shards";
import { requestHollowGateServerConsumable } from "./hollow-gate-server";
import { projectShrineResources } from "./hollow-gate-step-resources";
import { markHollowGateSeen } from "./hollow-gate-path";
import { pendingEconomyIntent, readPendingEconomyIntent } from "./economy-request-intent";
import { capturePlayerSession } from "../authFetch";

const active = new Set<string>();

export function hasPendingRelic(playerName: string, run: HollowGateShrineRun, id: string) {
    return !!run.runToken && !!readPendingEconomyIntent("hollow-gate-relic", [playerName, run.runToken, run.floor, id]);
}

export type HollowGateConsumableScope = { run: HollowGateShrineRun; playerName: string };
type Confirmation = {
    current: () => HollowGateConsumableScope | null;
    onVersionedCharacter: VersionedCharacterCommit;
    pushLog: (line: string) => void;
} & ({ setRun: (run: HollowGateShrineRun) => void }
    | { updateRun: (update: (previous: HollowGateShrineRun | null) => HollowGateShrineRun | null) => void });

/** Keep a paid receipt, but apply its run effects only to its original floor. */
export async function activateHollowGateConsumable(id: string, requested: HollowGateConsumableScope, confirm: Confirmation): Promise<void> {
    const { run, playerName } = requested;
    if (!run.runToken) {
        confirm.pushLog("Shrine relics cannot be used in this older run. Leave and start a new run to use them.");
        return;
    }
    const actions = {
        reignite: "reignite", "skeleton-key": "skeleton-key", "hollow-ward": "hollow-ward",
        "diviner-eye": "diviner-eye", sanctify: "sanctify", "second-wind": "arm-second-wind",
    } as const;
    const action = actions[id as keyof typeof actions];
    if (!action) return confirm.pushLog("Unknown shrine relic.");
    // A double click can precede React disabling the bar. Keep one request
    // per dive and the same order ID after a dropped or incomplete reply.
    if (active.has(run.runToken)) return;
    const currentSession = capturePlayerSession();
    const order = pendingEconomyIntent("hollow-gate-relic", [playerName, run.runToken, run.floor, id]);
    active.add(run.runToken);
    let result;
    try {
        result = await requestHollowGateServerConsumable(playerName, run.runToken, action, order.requestId, run.floor);
    } finally {
        active.delete(run.runToken);
    }
    if (!currentSession()) return;
    if (result?.ok || result?.refused) order.complete();
    const current = confirm.current();
    // The run owner survives combat unmounts; a closed run or another account does not.
    if (!current || current.playerName !== playerName) return;
    const latest = current.run;
    const sameFloor = latest.runToken === run.runToken && latest.floor === run.floor && !latest.completed;
    if (!result?.ok || !result.character || !result.runState) {
        if (sameFloor) confirm.pushLog(result?.error ?? "The relic use could not be confirmed. Retry this relic to check the original purchase.");
        return;
    }
    const { runState, stepVersion, entryCurrencies } = result;
    const apply = (live: HollowGateShrineRun): HollowGateShrineRun => {
        const confirmed: HollowGateShrineRun = {
            ...projectShrineResources(live, { ...runState, stepVersion }, "relic"),
            keys: runState.keys,
            diviner: runState.divinerUsed || live.diviner,
            secondWindArmed: runState.secondWindArmed,
            entryCurrencies: entryCurrencies ?? live.entryCurrencies,
        };
        return confirmed.diviner ? markHollowGateSeen(confirmed) : confirmed;
    };
    const nextRun = sameFloor ? apply(latest) : latest;
    // Preserve purchase accounting through the versioned coordinator (including
    // its stale-receipt readback), without replacing a newer floor/run projection.
    confirm.onVersionedCharacter({ ...result.character, hollowGateRun: nextRun }, result._saveVersion);
    if (!sameFloor) return;
    // A refused stale character receipt must still display the confirmed relic
    // on this floor, so pressing it again cannot spend under a new request id.
    if ("updateRun" in confirm) {
        // A movement reply can already be queued in the same React batch.
        confirm.updateRun(live => live === latest ? nextRun
            : live && live.runToken === run.runToken && live.floor === run.floor && !live.completed ? apply(live) : live);
    } else confirm.setRun(nextRun);
    const consumable = HOLLOW_SHARD_CONSUMABLES.find((entry) => entry.id === id);
    confirm.pushLog(`${consumable?.label ?? "Shrine relic"} activated.`);
}
