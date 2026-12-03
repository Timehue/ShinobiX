import test from "node:test";
import assert from "node:assert/strict";
import { createMatch, validateDeckIds, CHRONICLE_FIXED_FALLBACK_DECK, getChronicleCard } from "../../shared/chronicle-duel.js";
import {
    KEEPER_PATH_ACTS,
    KEEPER_PATH_CHRONICLE_POINTS,
    KEEPER_PATH_RESOLVE,
    KEEPER_PATH_ROWS,
    KEEPER_BOONS,
    KEEPER_MAX_OATH,
    KEEPER_SCORE,
    chooseKeeperBoon,
    chooseKeeperNode,
    emptyKeeperPath,
    keeperBoonOffer,
    keeperMaxResolve,
    keeperOathCleared,
    keeperOathUnlocked,
    keeperPathOf,
    keeperReachableNodes,
    settleKeeperFight,
    type KeeperBoonId,
    type KeeperNode,
    type KeeperPathRecord,
} from "../../shared/keeper-path-contract.js";
import { applyKeeperModifiers, generateKeeperMap, keeperOpponentDeck, newKeeperRun } from "./_keeper-path.js";

const DAY = Date.UTC(2026, 9, 26, 12);
const deck = [...CHRONICLE_FIXED_FALLBACK_DECK];
const fresh = (seed = 77): KeeperPathRecord => ({ ...emptyKeeperPath(), run: newKeeperRun("run1", seed, deck, DAY) });

test("the map is deterministic, three acts deep, and every node can be reached", () => {
    for (const seed of [1, 77, 4242, 99991]) {
        const nodes = generateKeeperMap(seed);
        assert.deepEqual(generateKeeperMap(seed), nodes, "same seed, same map");
        for (let act = 0; act < KEEPER_PATH_ACTS; act++) {
            for (let row = 0; row < KEEPER_PATH_ROWS; row++) {
                const rowNodes = nodes.filter((node) => node.act === act && node.row === row);
                assert.ok(rowNodes.length >= 2 && rowNodes.length <= 3);
                if (row === 0) assert.ok(rowNodes.every((node) => node.kind === "fight"), "each act opens with fights");
                else {
                    assert.equal(rowNodes.filter((node) => node.kind === "shrine").length, 1);
                    assert.ok(rowNodes.some((node) => node.kind !== "shrine"), "a row is never all shrines");
                }
                const next = row + 1 < KEEPER_PATH_ROWS ? nodes.filter((node) => node.act === act && node.row === row + 1) : [nodes.find((node) => node.id === `a${act}boss`)!];
                for (const target of next) assert.ok(rowNodes.some((node) => node.links.includes(target.id)), `${target.id} has a way in`);
                for (const node of rowNodes) assert.ok(node.links.length >= 1);
            }
        }
        for (const node of nodes.filter((entry) => entry.kind !== "shrine")) {
            const opponentDeck = keeperOpponentDeck(node.opponent!.key);
            assert.ok(opponentDeck && validateDeckIds(opponentDeck).valid, `${node.id} brings a legal deck`);
        }
        assert.equal(nodes.find((node) => node.id === `a${KEEPER_PATH_ACTS - 1}boss`)?.opponent?.key, "echoes-10-halden");
    }
});

test("a node must be reachable, a shrine offers three boons, and a boon is kept once chosen", () => {
    let record = fresh();
    const run = record.run!;
    const second = run.nodes.find((node) => node.act === 0 && node.row === 1)!;
    assert.equal(chooseKeeperNode(record, second.id).changed, false, "row two is not open from the start");
    const opening = keeperReachableNodes(run);
    assert.deepEqual(opening.map((node) => node.row), opening.map(() => 0));
    // Row two always holds a Shrine; take an opening fight that leads to it.
    const isShrine = (id: string) => run.nodes.find((node) => node.id === id)?.kind === "shrine";
    const first = opening.find((node) => node.links.some(isShrine));
    assert.ok(first, "some opening fight leads to row two's Shrine");
    record = chooseKeeperNode(record, first.id).record;
    assert.equal(record.run!.current, first.id);
    assert.deepEqual(keeperReachableNodes(record.run!), [], "nothing else opens until the duel is won");
    record = settleKeeperFight(record, "run1", first.id, "win", "p1", DAY).record;
    const shrine = keeperReachableNodes(record.run!).find((node) => node.kind === "shrine");
    assert.ok(shrine);
    record = chooseKeeperNode(record, shrine.id).record;
    const offer = record.run!.boonOffer!;
    assert.equal(offer.length, 3);
    assert.equal(chooseKeeperBoon(record, "not-a-boon").changed, false);
    record = chooseKeeperBoon(record, offer[0]).record;
    assert.equal(record.run!.boons[offer[0]], 1);
    assert.equal(record.run!.boonOffer, null);
});

test("a loss costs Resolve and keeps the node; losing all Resolve ends the run; a draw changes nothing", () => {
    let record = fresh();
    const node = keeperReachableNodes(record.run!)[0];
    record = chooseKeeperNode(record, node.id).record;
    record = settleKeeperFight(record, "run1", node.id, "draw", "d1", DAY).record;
    assert.equal(record.run!.resolve, KEEPER_PATH_RESOLVE);
    record = settleKeeperFight(record, "run1", node.id, "loss", "l1", DAY).record;
    assert.equal(record.run!.resolve, KEEPER_PATH_RESOLVE - 1);
    assert.equal(record.run!.current, node.id, "the same Keeper waits for a rematch");
    assert.equal(settleKeeperFight(record, "run1", node.id, "loss", "l1", DAY).changed, false, "a proof settles once");
    record = settleKeeperFight(record, "run1", node.id, "loss", "l2", DAY).record;
    assert.equal(record.run!.status, "lost");
    assert.equal(settleKeeperFight(record, "run1", node.id, "win", "w9", DAY).changed, false, "a lost run accepts nothing");
});

test("winning every fight completes the run, pays once a day and counts the first clear", () => {
    const walk = (start: KeeperPathRecord, now: number, tag: string) => {
        let record = start;
        let paid = 0;
        let firstClear = false;
        for (let guard = 0; guard < 40 && record.run!.status === "active"; guard++) {
            const run = record.run!;
            if (run.boonOffer) { record = chooseKeeperBoon(record, run.boonOffer[0]).record; continue; }
            const next = keeperReachableNodes(run).find((node) => node.kind !== "shrine") ?? keeperReachableNodes(run)[0];
            record = chooseKeeperNode(record, next.id).record;
            if (next.kind === "shrine") continue;
            const settled = settleKeeperFight(record, run.runId, next.id, "win", `${tag}-${guard}`, now);
            record = settled.record;
            paid += settled.chroniclePoints;
            firstClear ||= settled.firstClear;
        }
        return { record, paid, firstClear };
    };
    const first = walk(fresh(5), DAY, "a");
    assert.equal(first.record.run!.status, "won");
    assert.equal(first.record.clears, 1);
    assert.equal(first.paid, KEEPER_PATH_CHRONICLE_POINTS);
    assert.equal(first.firstClear, true);
    const again = walk({ ...first.record, run: newKeeperRun("run2", 6, deck, DAY) }, DAY + 60_000, "b");
    assert.equal(again.paid, 0, "a second clear the same UTC day pays nothing");
    assert.equal(again.firstClear, false);
    assert.equal(again.record.clears, 2);
});

test("boons change the fresh match before anyone acts", () => {
    const match = createMatch("Hero", deck, "Keeper", deck, () => 0.3, DAY);
    const before = { life: match.p1.lifePoints, keeper: match.p2.lifePoints, hand: match.p1.hand.length };
    applyKeeperModifiers(match, { reserve: 2, pressure: 1, insight: 1, vanguard: 1 });
    assert.equal(match.p1.lifePoints, before.life + 2_000);
    assert.equal(match.p2.lifePoints, before.keeper - 1_000);
    assert.equal(match.p1.hand.length, before.hand + 2, "Foresight and Vanguard each add a card");
    const strongest = Math.max(...deck.map((id) => { const card = getChronicleCard(id); return card?.cardClass === "monster" ? card.attack : -1; }));
    assert.ok(match.p1.hand.some((id) => { const card = getChronicleCard(id); return card?.cardClass === "monster" && card.attack === strongest; }));
    assert.match(match.log.join(" "), /Deep Reserve/);
});

/** Take the first fight or elite open, win it, and return the record (Shrines are taken only when nothing else is open). */
function winNext(record: KeeperPathRecord, tag: string): KeeperPathRecord {
    const open = keeperReachableNodes(record.run!);
    const node: KeeperNode = open.find((entry) => entry.kind !== "shrine") ?? open[0];
    record = chooseKeeperNode(record, node.id).record;
    return node.kind === "shrine" ? record : settleKeeperFight(record, record.run!.runId, node.id, "win", tag, DAY).record;
}

test("Oaths open one at a time, and old records with a clear count as Oath 0 cleared", () => {
    assert.equal(keeperOathCleared(emptyKeeperPath()), -1);
    assert.equal(keeperOathUnlocked(emptyKeeperPath()), 0, "the plain path is always open");
    const legacy: KeeperPathRecord = { clears: 2, best: 9, run: null };
    assert.equal(keeperOathUnlocked(legacy), 1, "a clear from before Oaths opens Oath 1");
    assert.equal(keeperOathUnlocked({ ...legacy, oath: KEEPER_MAX_OATH }), KEEPER_MAX_OATH, "the ladder stops at the last Oath");
    assert.equal(keeperPathOf({ keeperPath: { clears: 1, best: 3, oath: 99, bestScore: -5, run: null } }).oath, KEEPER_MAX_OATH);
    assert.equal(keeperPathOf({ keeperPath: { clears: 1, best: 3, bestScore: -5, run: null } }).bestScore, 0);

    // Clearing a run sworn under Oath 2 records Oath 2 and opens Oath 3.
    const clear = (start: KeeperPathRecord, tag: string) => {
        let record = start;
        for (let guard = 0; guard < 40 && record.run!.status === "active"; guard++) {
            record = record.run!.boonOffer ? chooseKeeperBoon(record, record.run!.boonOffer[0]).record : winNext(record, `${tag}${guard}`);
        }
        assert.equal(record.run!.status, "won");
        return record;
    };
    let record = clear({ ...legacy, oath: 1, run: newKeeperRun("oath2", 9, deck, DAY, 2) }, "o");
    assert.equal(record.oath, 2);
    assert.equal(keeperOathUnlocked(record), 3);
    // A later, easier clear never lowers the record.
    record = clear({ ...record, run: newKeeperRun("easy", 10, deck, DAY, 0) }, "e");
    assert.equal(record.oath, 2);
});

test("a run's score counts each win by kind, and a clear adds Resolve left and its Oath", () => {
    let record: KeeperPathRecord = { ...emptyKeeperPath(), run: newKeeperRun("score", 21, deck, DAY, 1) };
    let expected = 0;
    for (let guard = 0; guard < 40 && record.run!.status === "active"; guard++) {
        const run = record.run!;
        if (run.boonOffer) { record = chooseKeeperBoon(record, run.boonOffer[0]).record; continue; }
        const node = keeperReachableNodes(run).find((entry) => entry.kind !== "shrine") ?? keeperReachableNodes(run)[0];
        record = winNext(record, `s${guard}`);
        if (node.kind !== "shrine") expected += KEEPER_SCORE[node.kind];
    }
    expected += record.run!.resolve * KEEPER_SCORE.resolveLeft + 1 * KEEPER_SCORE.perOath;
    assert.equal(record.run!.score, expected);
    assert.equal(record.bestScore, expected);
    // A worse run later keeps the best score.
    record = { ...record, run: newKeeperRun("worse", 22, deck, DAY, 0) };
    record = winNext(record, "w1");
    assert.equal(record.bestScore, expected);
    assert.equal(record.run!.score, KEEPER_SCORE.fight);
});

test("Oath 3 starts on one Resolve and Oath 4 offers two boons", () => {
    assert.equal(newKeeperRun("o3", 5, deck, DAY, 3).resolve, 1);
    assert.equal(newKeeperRun("o2", 5, deck, DAY, 2).resolve, KEEPER_PATH_RESOLVE);
    for (const [tier, size] of [[3, 3], [4, 2]] as const) {
        const run = newKeeperRun("offer", 5, deck, DAY, tier);
        const shrine = run.nodes.find((node) => node.kind === "shrine")!;
        assert.equal(keeperBoonOffer(run, shrine.id).length, size, `Oath ${tier}`);
    }
});

test("only Elites offer elite boons, an Elite leads with one, and Second Wind waits until Resolve is down", () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
        const run = newKeeperRun("pool", seed, deck, DAY);
        for (const node of run.nodes.filter((entry) => entry.kind === "shrine")) {
            const offer = keeperBoonOffer(run, node.id);
            assert.ok(offer.every((id) => !KEEPER_BOONS[id].elite), "a Shrine offers common boons only");
            assert.ok(!offer.includes("secondWind"), "Second Wind is not offered at full Resolve");
        }
        for (const node of run.nodes.filter((entry) => entry.kind === "elite")) {
            assert.ok(KEEPER_BOONS[keeperBoonOffer(run, node.id)[0]].elite, "an Elite's first boon is an elite boon");
        }
    }
    // Over many seeds, a hurt run does meet Second Wind at a Shrine.
    const met = [...Array(40).keys()].some((seed) => {
        const run = { ...newKeeperRun("sw", seed + 1, deck, DAY), resolve: 1 };
        return run.nodes.some((node) => node.kind === "shrine" && keeperBoonOffer(run, node.id).includes("secondWind"));
    });
    assert.ok(met);
});

test("Second Wind and Iron Resolve give Resolve back, and Iron Resolve raises the cap", () => {
    const base = newKeeperRun("res", 3, deck, DAY);
    const offered = (boonOffer: KeeperBoonId[], resolve: number): KeeperPathRecord => ({ ...emptyKeeperPath(), run: { ...base, resolve, boonOffer } });
    let record = chooseKeeperBoon(offered(["secondWind"], 1), "secondWind").record;
    assert.equal(record.run!.resolve, 2);
    record = chooseKeeperBoon(offered(["ironResolve"], 2), "ironResolve").record;
    assert.equal(keeperMaxResolve(record.run!), KEEPER_PATH_RESOLVE + 1);
    assert.equal(record.run!.resolve, KEEPER_PATH_RESOLVE + 1);
    // An Elite win restores up to the raised cap, not past it.
    const withElite = [...Array(20).keys()].map((seed) => newKeeperRun("el", seed + 1, deck, DAY)).find((run) => run.nodes.some((node) => node.kind === "elite"))!;
    const elite = withElite.nodes.find((node) => node.kind === "elite")!;
    const atElite: KeeperPathRecord = { ...emptyKeeperPath(), run: { ...withElite, boons: { ironResolve: 1 }, resolve: 2, current: elite.id } };
    const won = settleKeeperFight(atElite, withElite.runId, elite.id, "win", "el", DAY).record.run!;
    assert.equal(won.resolve, 3);
    assert.ok(won.boonOffer && !won.boonOffer.includes("ironResolve"), "a boon at its max is not offered again");
    assert.equal(settleKeeperFight({ ...atElite, run: { ...atElite.run!, resolve: 3 } }, withElite.runId, elite.id, "win", "el2", DAY).record.run!.resolve, 3);
});

test("an Oath and Keeper's Bane change the opponent's opening before anyone acts", () => {
    const plain = createMatch("Hero", deck, "Keeper", deck, () => 0.3, DAY);
    const hand = plain.p2.hand.length;
    const boss = createMatch("Hero", deck, "Keeper", deck, () => 0.3, DAY);
    applyKeeperModifiers(boss, {}, { tier: 5, boss: true });
    assert.equal(boss.p2.lifePoints, plain.p2.lifePoints + 2_000, "Oaths 1 and 2 stack on a Keeper");
    assert.equal(boss.p2.hand.length, hand + 1, "Oath 5 gives a Keeper one more opening card");
    const duel = createMatch("Hero", deck, "Keeper", deck, () => 0.3, DAY);
    applyKeeperModifiers(duel, {}, { tier: 1, boss: false });
    assert.equal(duel.p2.lifePoints, plain.p2.lifePoints, "Oath 1 touches only the act's Keeper");
    const baned = createMatch("Hero", deck, "Keeper", deck, () => 0.3, DAY);
    const deckSize = baned.p2.deck.length;
    applyKeeperModifiers(baned, { bane: 1 });
    assert.equal(baned.p2.hand.length, hand - 1);
    assert.equal(baned.p2.deck.length, deckSize + 1, "the card goes back under the deck, not out of the game");
    assert.match(baned.log.join(" "), /Keeper's Bane/);
});

test("Home Ground and Hidden Snare set the board, Blood Pact trades life for cards", () => {
    // A legal deck with a Field Jutsu: swap one non-Snare Jutsu for Volcano.
    const swap = deck.findIndex((id) => getChronicleCard(id)?.cardClass === "magic");
    const fieldDeck = deck.map((id, i) => (i === swap ? "chronicle-field-volcano" : id));
    assert.ok(validateDeckIds(fieldDeck).valid);

    const run = newKeeperRun("run-f", 7, fieldDeck, DAY);
    assert.deepEqual(run.deckHas, { field: true, snare: true }, "the run records what the sealed deck holds");
    assert.equal(newKeeperRun("run-p", 7, deck, DAY).deckHas?.field, false);

    const match = createMatch("Hero", fieldDeck, "Keeper", deck, () => 0.3, DAY);
    // Home Ground searches the deck, so keep Volcano out of the opening hand.
    const inHand = match.p1.hand.indexOf("chronicle-field-volcano");
    if (inHand >= 0) [match.p1.hand[inHand], match.p1.deck[0]] = [match.p1.deck[0], match.p1.hand[inHand]];
    const before = { life: match.p1.lifePoints, hand: match.p1.hand.length, deck: match.p1.deck.length };
    applyKeeperModifiers(match, { homeGround: 1, hiddenSnare: 1, bloodPact: 1 });
    assert.deepEqual(match.activeField, { cardId: "chronicle-field-volcano", fieldId: "volcano", owner: "p1" });
    assert.ok(!match.p1.deck.includes("chronicle-field-volcano"), "the Field leaves the deck");
    const set = match.p1.magicTrapZones.filter((zone) => zone);
    assert.equal(set.length, 1);
    assert.equal(getChronicleCard(set[0]!.cardId)?.cardClass, "trap");
    assert.equal(set[0]!.faceUp, false);
    assert.ok(set[0]!.setOnTurn < match.turnNumber, "the Snare may spring from the first turn");
    assert.equal(new Set([...match.p1.magicTrapZones, ...match.p1.monsterZones].filter(Boolean).map((zone) => zone!.instanceId)).size, set.length);
    assert.equal(match.p1.lifePoints, before.life - 2_000);
    assert.equal(match.p1.hand.length, before.hand + 2, "Blood Pact draws two");
    assert.equal(match.p1.deck.length, before.deck - 2 - 1 - 1);
    assert.doesNotMatch(match.log.join(" "), new RegExp(getChronicleCard(set[0]!.cardId)!.name), "the Snare stays secret");
    assert.match(match.log.join(" "), /Home Ground|Hidden Snare/);

    // Blood Pact never takes the duelist below 1,000 life.
    const low = createMatch("Hero", deck, "Keeper", deck, () => 0.3, DAY);
    low.p1.lifePoints = 1_500;
    applyKeeperModifiers(low, { bloodPact: 1 });
    assert.equal(low.p1.lifePoints, 1_000);
});

test("Home Ground and Hidden Snare are offered only to a deck that can use them", () => {
    const offeredAnywhere = (run: ReturnType<typeof newKeeperRun>, id: KeeperBoonId) =>
        run.nodes.some((node) => (node.kind === "shrine" || node.kind === "elite") && keeperBoonOffer(run, node.id).includes(id));
    let seenField = false;
    let seenSnare = false;
    for (let seed = 1; seed <= 60; seed++) {
        const run = newKeeperRun(`r${seed}`, seed, deck, DAY);
        const bare = { ...run, deckHas: { field: false, snare: false } };
        assert.ok(!offeredAnywhere(bare, "homeGround") && !offeredAnywhere(bare, "hiddenSnare"), `seed ${seed}`);
        const legacy = { ...run, deckHas: undefined };
        assert.ok(!offeredAnywhere(legacy, "homeGround"), "a run from before the flag offers neither");
        seenField ||= offeredAnywhere({ ...run, deckHas: { field: true, snare: true } }, "homeGround");
        seenSnare ||= offeredAnywhere(run, "hiddenSnare");
    }
    assert.ok(seenField && seenSnare, "both turn up when the deck can use them");
});