import assert from "node:assert/strict";
import test from "node:test";
import { fieldSwitch, formationProgress, lineupAfterSwitch, lineupFromState, lineupPets, usesPairedLanes } from "./pet-showdown-lineup";

const member = (id: string, ko = false, benched = false) => ({ id, ko, benched });
const lion = member("mythic-15");
const selkie = member("starter-water-r");
const roc = member("starter-wind-l");
const stag = member("rare-16");
const kraken = member("legendary-20");
const chimera = member("legendary-15", true);
const hound = member("starter-lightning-l");
const genbu = member("starter-earth-l", false, true);

test("a seal keeps its mark after the server returns roster order", () => {
    const player = [lion, selkie, { ...roc, benched: true }, { ...stag, benched: true }];
    const start = lineupFromState({ player, enemy: [] });
    const first = lineupAfterSwitch(start, "player", lion.id, stag.id, false);
    const team = [{ ...lion, benched: true }, selkie, player[2], stag];
    const revised = lineupFromState({ player: team, enemy: [] }, first);
    assert.deepEqual(revised.playerField, [stag.id, selkie.id]);
    assert.deepEqual(lineupPets(team, revised.playerField, revised.playerBench), [stag, selkie, team[0], team[2]]);
    assert.deepEqual(team.map(p => p.id), [lion.id, selkie.id, roc.id, stag.id]);
    assert.deepEqual(start.playerField, [lion.id, selkie.id]);
});

test("a second reinforcement replaces the current casualty even if the record names the first one", () => {
    const team = [kraken, chimera, hound, genbu];
    const current = lineupFromState({ player: [], enemy: team });
    const event = { t: "switch", side: "enemy", outId: chimera.id, inId: genbu.id, reinforcement: true } as const;
    const display = { [kraken.id]: kraken, [chimera.id]: chimera, [hound.id]: { ko: true } };
    const cue = fieldSwitch(current, event, display);
    assert.equal(cue.outId, hound.id);
    assert.equal(event.outId, chimera.id);
    const after = lineupAfterSwitch(current, cue.side, cue.outId, cue.inId, cue.reinforcement);
    assert.deepEqual(after.enemyField, [kraken.id, genbu.id]);
    assert.deepEqual(after.enemyBench, []);
    assert.deepEqual(lineupPets(team, after.enemyField, after.enemyBench, true), [genbu, kraken]);
    assert.deepEqual(after.enemyField, [kraken.id, genbu.id]);
});

test("a resumed match never treats a fallen pet as an extra field or reserve slot", () => {
    const player = [{ ...lion, ko: true }, { ...selkie, ko: true }, roc, stag];
    const enemy = [kraken, chimera, { ...hound, ko: true }, { ...genbu, ko: true }];
    const order = lineupFromState({ player, enemy });
    assert.deepEqual(order, { playerField: [roc.id, stag.id], playerBench: [], enemyField: [kraken.id], enemyBench: [] });
    assert.deepEqual(lineupPets(player, order.playerField, order.playerBench), [roc, stag]);
    const next = lineupFromState({ player: player.map(p => ({ ...p, ko: true })), enemy }, order);
    assert.deepEqual(next.playerField, []);
});

test("players keep their lane through consecutive handoffs when both sides command a switch", () => {
    const first = lineupFromState({ player: [lion, selkie], enemy: [kraken, hound] });
    const second = lineupAfterSwitch(first, "enemy", hound.id, genbu.id, false);
    const third = lineupAfterSwitch(second, "player", lion.id, stag.id, true);
    const round = lineupFromState({
        player: [{ ...lion, ko: true }, selkie, { ...roc, benched: true }, stag],
        enemy: [{ ...genbu, benched: false }, { ...hound, benched: true }, kraken],
    }, third);
    assert.deepEqual(round.playerField, [stag.id, selkie.id]);
    assert.deepEqual(round.enemyField, [kraken.id, genbu.id]);
    assert.deepEqual(round.playerBench, [roc.id]);
    assert.deepEqual(round.enemyBench, [hound.id]);
});

test("the camera holds the pair as either side loses its last partner", () => {
    for (const n of [0, 1, 2, 3]) for (const m of [0, 1, 2, 3]) {
        const lineup = lineupFromState({ player: [roc, stag, lion].slice(0, n), enemy: [hound, kraken, { ...genbu, benched: false }].slice(0, m) });
        assert.equal(usesPairedLanes(lineup), (n === 2 && m <= 2) || (m === 2 && n <= 2));
    }
});

test("a change of formation gathers before pushing and slows before the last paw lands", () => {
    for (const d of [.1, 1.46, 3.71, 5.2]) {
        const duration = Math.max(.32, d / 7.2);
        const progress = (time: number) => formationProgress(d, duration * time);
        assert.equal(progress(0), 0);
        assert.ok(progress(.1) < .05);
        assert.equal(progress(.5), .5);
        assert.ok(progress(.9) > .95);
        assert.equal(progress(1), 1);
        assert.equal(progress(2), 1);
    }
});
