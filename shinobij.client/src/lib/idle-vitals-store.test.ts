import { strict as assert } from "node:assert";
import test from "node:test";
import { readFileSync } from "node:fs";
import { isIdleRegenOnlyChange, regenerateIdleVitals } from "./loaded-vitals";
import { refreshPlayerSaveSnapshot } from "./player-save-tracking";
import { isIdleRegenTickOnly } from "./use-capability-guarded-autosave";
import {
    liveIdleVitals, sameIdleVitalsRoot, setIdleVitalsCharacter,
    subscribeIdleVitals, tickIdleVitals, withLiveVitals,
} from "./idle-vitals-store";

type Vitals = { name: string; hp: number; maxHp: number; chakra: number; maxChakra: number; stamina: number; maxStamina: number; ryo: number; hospitalized?: boolean };

// Pools of different sizes, so the three vitals rise by different steps per tick
// (3, 1 and 2). That is the shape the one-tick check cannot recognise across
// several ticks, and what most characters above the early levels look like.
const damaged = (): Vitals => ({ name: "Aki", hp: 10, maxHp: 5400, chakra: 10, maxChakra: 1800, stamina: 10, maxStamina: 3600, ryo: 50 });
const regen = (current: Vitals) => regenerateIdleVitals(current, 1);

function countNotifications(run: () => void): number {
    let seen = 0;
    const stop = subscribeIdleVitals(() => { seen += 1; });
    try { run(); } finally { stop(); }
    return seen;
}

test("a tick regenerates outside React state and tells subscribers", () => {
    const state = damaged();
    setIdleVitalsCharacter(state);
    const notified = countNotifications(() => tickIdleVitals(regen));
    const live = liveIdleVitals(state);
    assert.equal(notified, 1);
    assert.notEqual(live, state, "the state object itself is never mutated or replaced");
    assert.deepEqual([state.hp, state.chakra, state.stamina], [10, 10, 10]);
    assert.deepEqual([live.hp, live.chakra, live.stamina], [13, 11, 12]);
    assert.equal(liveIdleVitals(live), live, "a component holding the live object keeps reading the newest one");
});

test("ticks accumulate at exactly the per-second rate the tick used to apply through setCharacter", () => {
    const state = damaged();
    setIdleVitalsCharacter(state);
    let expected = state;
    for (let second = 0; second < 40; second += 1) {
        tickIdleVitals(regen);
        expected = regen(expected);
    }
    assert.deepEqual(liveIdleVitals(state), expected);
});

test("full vitals and a hospital stay notify nobody", () => {
    const full: Vitals = { ...damaged(), hp: 5400, chakra: 1800, stamina: 3600 };
    setIdleVitalsCharacter(full);
    assert.equal(countNotifications(() => tickIdleVitals(regen)), 0);
    assert.equal(liveIdleVitals(full), full);

    const admitted: Vitals = { ...damaged(), hp: 0, hospitalized: true };
    setIdleVitalsCharacter(admitted);
    assert.equal(countNotifications(() => tickIdleVitals(regen)), 0);
    assert.equal(liveIdleVitals(admitted).hp, 0, "hospital discharge stays server-authoritative");
});

test("no character, no tick", () => {
    setIdleVitalsCharacter(null);
    assert.equal(countNotifications(() => tickIdleVitals(regen)), 0);
    assert.equal(liveIdleVitals(null), null);
});

test("a functional update is computed on top of the regen already earned", () => {
    const state = damaged();
    setIdleVitalsCharacter(state);
    for (let second = 0; second < 5; second += 1) tickIdleVitals(regen);
    const spend = withLiveVitals<Vitals | null>((prev) => prev && { ...prev, stamina: prev.stamina - 5, ryo: prev.ryo + 1 }) as (prev: Vitals | null) => Vitals | null;
    const next = spend(state)!;
    assert.deepEqual([next.hp, next.chakra, next.stamina, next.ryo], [25, 15, 15, 51]);
});

test("an updater that changes nothing keeps the state object, so App does not render", () => {
    const state = damaged();
    setIdleVitalsCharacter(state);
    tickIdleVitals(regen);
    const noop = withLiveVitals<Vitals | null>((prev) => prev) as (prev: Vitals | null) => Vitals | null;
    assert.equal(noop(state), state);
    const guarded = withLiveVitals<Vitals | null>((prev) => (prev && prev.ryo !== 50 ? { ...prev, ryo: 50 } : prev)) as (prev: Vitals | null) => Vitals | null;
    assert.equal(guarded(state), state);
});

test("a plain value replaces the character untouched, as an authoritative commit must", () => {
    const state = damaged();
    setIdleVitalsCharacter(state);
    tickIdleVitals(regen);
    const fromServer = { ...damaged(), hp: 7 };
    assert.equal(withLiveVitals<Vitals | null>(fromServer), fromServer);
    setIdleVitalsCharacter(fromServer);
    assert.equal(liveIdleVitals(fromServer), fromServer, "regen earned on the old character does not leak onto the new one");
    tickIdleVitals(regen);
    assert.equal(liveIdleVitals(fromServer).hp, 10);
});

test("regen is recognised across many ticks, and a real change never is", () => {
    const state = damaged();
    setIdleVitalsCharacter(state);
    tickIdleVitals(regen);
    const afterOne = liveIdleVitals(state);
    for (let second = 0; second < 14; second += 1) tickIdleVitals(regen);
    const afterFifteen = liveIdleVitals(state);

    assert.equal(sameIdleVitalsRoot(state, afterFifteen), true);
    assert.equal(sameIdleVitalsRoot(afterOne, afterFifteen), true);
    assert.equal(isIdleRegenOnlyChange(afterOne, afterFifteen), true);
    assert.equal(sameIdleVitalsRoot(afterFifteen, afterFifteen), false, "the same object is not a change");

    // The sector Recover button: stamina only, on top of the live character.
    const recovered = { ...afterFifteen, stamina: afterFifteen.stamina + 40 };
    assert.equal(isIdleRegenOnlyChange(afterFifteen, recovered), false);
    const paid = { ...afterFifteen, ryo: 10 };
    assert.equal(isIdleRegenOnlyChange(afterFifteen, paid), false);

    // Committing the live object to state keeps the chain: later ticks still read as regen.
    setIdleVitalsCharacter(afterFifteen);
    tickIdleVitals(regen);
    assert.equal(isIdleRegenOnlyChange(afterOne, liveIdleVitals(afterFifteen)), true);
});

test("the autosave countdown survives App rendering several ticks at once", () => {
    const state = damaged();
    setIdleVitalsCharacter(state);
    for (let second = 0; second < 15; second += 1) tickIdleVitals(regen);
    const triggers = { accountName: "Aki", sector: 4, pendingTravel: null, missionBattleActive: false };
    assert.equal(isIdleRegenTickOnly({ ...triggers, character: state }, { ...triggers, character: liveIdleVitals(state) }), true);
    assert.equal(isIdleRegenTickOnly({ ...triggers, character: state }, { ...triggers, character: { ...liveIdleVitals(state), ryo: 1 } }), false);
});

function saveCoordinator() {
    return {
        latestSaveRef: { current: null as null | { character: Vitals; name: string; payload: unknown; revision: number } },
        savePayloadIdentityRef: { current: null as readonly unknown[] | null },
        prevCharRef: { current: null as Vitals | null },
        charDirtyRef: { current: false },
        savePayloadRevisionRef: { current: 0 },
    };
}

test("the save snapshot follows every tick without dirtying the save or moving its revision", () => {
    const state = damaged();
    setIdleVitalsCharacter(state);
    const coordinator = saveCoordinator();
    const fields = { buildPlayerSavePayload: (character: Vitals) => ({ character }) };
    const publish = () => refreshPlayerSaveSnapshot(liveIdleVitals(state) as never, "Aki", fields as never, coordinator as never);

    publish();
    coordinator.charDirtyRef.current = false; // the first publish after a load is seeded clean by its caller
    const revision = coordinator.savePayloadRevisionRef.current;
    const stop = subscribeIdleVitals(publish);
    try {
        for (let second = 0; second < 30; second += 1) {
            tickIdleVitals(regen);
            assert.equal(coordinator.latestSaveRef.current!.character, liveIdleVitals(state), `second ${second}: the snapshot a save would send carries this second's vitals`);
        }
    } finally { stop(); }
    assert.equal(coordinator.charDirtyRef.current, false, "an open tab must not autosave on regen alone");
    assert.equal(coordinator.savePayloadRevisionRef.current, revision, "an in-flight save acknowledgement stays valid");

    // A render that committed just before a tick publishes the live character, not its own older one.
    publish();
    assert.equal(coordinator.charDirtyRef.current, false);

    // A real change on top of the live character still dirties and bumps the revision.
    const spent = { ...liveIdleVitals(state), ryo: 0 };
    refreshPlayerSaveSnapshot(spent as never, "Aki", fields as never, coordinator as never);
    assert.equal(coordinator.charDirtyRef.current, true);
    assert.notEqual(coordinator.savePayloadRevisionRef.current, revision);
});

test("App's regen tick writes to the store and never to React state", () => {
    const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");
    const tick = app.slice(app.indexOf("Anonymous landing/account views have no vitals to regenerate."));
    const effect = tick.slice(0, tick.indexOf("return () => clearInterval(interval);"));
    assert.match(effect, /tickIdleVitals<Character>\(/);
    assert.doesNotMatch(effect, /setCharacter\(/, "setCharacter here re-renders the whole App once a second");
    assert.match(effect, /regenerateIdleVitals\(prev, 1 \+ getActiveAuraSphereBonuses\(prev\)\.regen\)/, "rate unchanged");
    assert.match(effect, /if \(isPresenceBattleActive\(screen\)\) return;/, "no regen during a fight, as before");
});
