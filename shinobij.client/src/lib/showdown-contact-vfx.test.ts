import assert from "node:assert/strict";
import test from "node:test";
import { createShowdownSession, resolveShowdownRound, sealShowdownPet } from "../../../api/_pet-showdown/engine";
import { PET_CATALOG } from "../../../api/pet/_catalog";
import type { Pet } from "../../../api/_pet-sim/pet-types";
import { tacticsPreset } from '../../../shared/pet-tactics-roster';
import { showdownImpactPaint, showdownPlumeAim, showdownContactEffectKind, showdownContactOutcome, showdownProjectilePath, showdownProjectileSample } from "./showdown-contact-vfx";
import { boltGeometry } from "./showdown-technique-geometry";

test("the two lightning forks stay welded to the aimed spine, through scale and recoil", () => {
    for (const halo of [false, true]) {
        const [spine, left, right] = [0, 1, 2].map(index => boltGeometry(index, halo));
        const { path } = spine.parameters;
        assert.deepEqual(path.getPointAt(0).toArray(), [0, 7, 0]);
        assert.ok(path.getPointAt(1).length() < 1e-10);
        for (const [index, fork] of [left, right].entries()) {
            const start = fork.parameters.path.getPointAt(0);
            const rings = spine.parameters.tubularSegments;
            assert.ok(Array.from({ length: rings + 1 }, (_, i) => path.getPointAt(i / rings))
                .some(center => center.distanceTo(start) < 1e-8), "fork must touch a spine ring");
            const tip = fork.parameters.path.getPointAt(1);
            assert.ok((tip.x - start.x) * (index ? -1 : 1) > .45);
            assert.ok(Math.abs(tip.x) < 1 && Math.abs(tip.z) < 1);
            const position = fork.attributes.position;
            const first = start.clone().fromBufferAttribute(position, 0);
            const end = tip.clone().fromBufferAttribute(position, position.count - 1);
            assert.ok(end.distanceTo(tip) < .03 * first.distanceTo(start));
        }
        for (const part of [spine, left, right]) part.dispose();
    }
});

test("a tapered jet meets the near side and follows recoil from either direction", () => {
    for (const side of [-1, 1]) {
        const edge = 3 * side;
        assert.equal(showdownPlumeAim(edge, 4 * side, .6), edge);
        const end = side * showdownPlumeAim(edge, 4 * side, 1);
        assert.ok(end > 3.5 && end < 4);
        const recoil = side * showdownPlumeAim(edge, 4.35 * side, 1);
        assert.ok(recoil > end && recoil < 4.35);
    }
});

test("the largest painted contact clears the floor and leaves the striking limb visible", () => {
    for (const signature of [true, false]) for (const melee of [true, false]) {
        for (const burst of [.7, 1.5, 2.4, 4.2]) {
            const { scale, height } = showdownImpactPaint(burst, melee, signature);
            assert.ok(scale > 0 && height > scale * 1.15 * 1.17 / 2);
            if (!signature && melee) assert.ok(scale < 1.5);
        }
    }
    assert.ok(showdownImpactPaint(4.2, false, true).scale > showdownImpactPaint(4.2, false, false).scale);
});

test("projectile wakes follow the lob and retain world spacing across lane lengths", () => {
    for (const distance of [0, 0.1, 2, 8, 12]) {
        const path = { fromX: -2, fromZ: 4, toX: -2 + distance, toZ: 4 };
        for (const p of [0, 0.25, 0.5, 0.75, 1]) {
            const head = showdownProjectileSample(path, p, 1.7);
            const tail = showdownProjectileSample(path, p, 1.7, 0.44);
            assert.ok(Object.values(tail).every(Number.isFinite));
            assert.ok(tail.x <= head.x);
            assert.ok(Math.abs(head.x - tail.x - Math.min(distance * p, 0.44)) < 1e-8);
            assert.ok(Math.abs(tail.y - (1.2 + Math.sin(tail.progress * Math.PI) * 1.7)) < 1e-8);
        }
    }
});

test("contact visuals distinguish damage, guarded damage, protection and a miss", () => {
    assert.equal(showdownContactOutcome({ damage: 40, guarded: false }), "hit");
    assert.equal(showdownContactOutcome({ damage: 20, guarded: true }), "block");
    assert.equal(showdownContactOutcome({ damage: 0, guarded: false, applied: "protect" }), "block");
    assert.equal(showdownContactOutcome({ damage: 0, guarded: false }), "block");
    assert.equal(showdownContactOutcome(undefined), "miss");
    assert.equal(showdownContactOutcome({ damage: 0, guarded: false, applied: "failed" }), "miss");
    assert.equal(showdownContactOutcome({ damage: 0, guarded: false, applied: "stun" }), "hit");
    assert.equal(showdownContactOutcome({ damage: 0, guarded: false, heal: 25 }), "hit");
});

test("blocked attacks cannot show successful damage or status paint in sibling VFX layers", () => {
    for (const kind of ["damage", "burn", "crush", "freeze", "stun"]) {
        assert.equal(showdownContactEffectKind(kind, { damage: 0, guarded: true, applied: "protect" }), "protect");
        assert.equal(showdownContactEffectKind(kind, { damage: 0, guarded: false }), "protect");
        assert.equal(showdownContactEffectKind(kind, undefined), null);
        assert.equal(showdownContactEffectKind(kind, { damage: 20, guarded: true }), kind);
    }
    assert.equal(showdownContactEffectKind("protect", { damage: 0, guarded: false, applied: "failed" }), null);
    assert.equal(showdownContactEffectKind("burn", { damage: 0, guarded: false, applied: "burn" }), "burn");
    assert.equal(showdownContactEffectKind("heal", { damage: 0, guarded: false, heal: 25 }), "heal");
});

test("live engine verdicts agree with contact paint for Protect, absorption and dodge", () => {
    const protector = { ...PET_CATALOG['starter-earth-r'], templateId: 'starter-earth-r', id: 'defender', level: 30,
        rankedBuild: { ...tacticsPreset('starter-earth-r'), moveIds: ['earth-strike', 'earth-pulse', 'earth-breaker', 'protect'] },
    } as unknown as Pet;
    assert.ok(sealShowdownPet(protector, 'progression-v3').moves.some(move => move.kind === 'protect'), 'the defender retains its saved, earned Protect choice');
    for (const defense of ["protect", "shield", "dodge"] as const) {
        const player = { ...PET_CATALOG["standard-0"], id: "attacker", level: 30 } as unknown as Pet;
        const session = createShowdownSession({
            sessionId: "contact-test", playerName: "Tester", format: "1v1", tier: "warrior", seed: 12345,
            playerPets: [player], enemyPets: [protector], enemyTeamName: "Foes", rewardEligible: false,
        });
        const defender = session.enemy[0];
        if (defense === "dodge") {
            defender.consumable = { id: "smoke-test", name: "Smoke", dodge: 1, mitigate: 0, thorns: 0, endure: 0, lifeline: 0, cleanse: 0 };
        } else if (defense === "shield") {
            defender.statuses.push({ kind: defense, rounds: 2, magnitude: Math.floor(defender.maxHp * .225), bornRound: session.round });
        }
        const protectIndex = defender.moves.findIndex((move) => move.kind === "protect");
        assert.ok(protectIndex >= 0, "the selected defender's real kit includes Protect");
        const events = resolveShowdownRound(session,
            [{ kind: "move", petId: "attacker", moveIndex: 0, targetId: "defender" }],
            defense === "protect"
                ? [{ kind: "move", petId: "defender", moveIndex: protectIndex, targetId: "defender" }]
                : [{ kind: "rest", petId: "defender" }]);
        const action = events.find((event) => event.t === "action" && event.actorId === "attacker");
        assert.ok(action?.t === "action");
        const target = action.targets.find((entry) => entry.id === "defender");
        assert.equal(showdownContactOutcome(target), defense === "dodge" ? "miss" : "block", defense);
        assert.equal(showdownContactEffectKind(action.moveKind, target), defense === "dodge" ? null : "protect", defense);
    }
});

test("projectiles leave and arrive at visible surfaces in straight and diagonal lanes", () => {
    for (const x of [-3.6, 0, 3.6]) for (const radius of [0.62, 1.1, 1.58]) {
        const path = showdownProjectilePath(-3.6, 4.1, x, -4.1, radius, 1.58);
        assert.ok(Math.abs(Math.hypot(path.fromX + 3.6, path.fromZ - 4.1) - radius - 0.12) < 1e-8);
        assert.ok(Math.abs(Math.hypot(path.toX - x, path.toZ + 4.1) - 1.7) < 1e-8);
        assert.ok((path.toX - path.fromX) * path.dx + (path.toZ - path.fromZ) * path.dz > 0);
    }
});

test("overlapping or coincident projectile endpoints stay finite and never reverse", () => {
    for (const distance of [0, 0.05, 0.1, 0.5, 2]) {
        const path = showdownProjectilePath(0, 0, distance, 0, 1.58, 1.58);
        assert.ok(Object.values(path).every(Number.isFinite));
        assert.ok(path.toX >= path.fromX);
    }
});
