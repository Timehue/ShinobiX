import test from "node:test";
import assert from "node:assert/strict";
import { InstancedMesh, Matrix4, MeshBasicMaterial, Object3D, Texture, Vector3 } from "three";
import { carrySignatureStone, stoneFragment } from "./showdown-technique-geometry";
import { createSignatureTrails, signatureFreezes, type SignatureFrame } from "./showdown-signature-trails";
import { showdownProjectileSample } from "./showdown-contact-vfx";
import { petArenaStyle } from "./pet-arena-style";

const caster = [1.12, 0, 3.35];
const paint = new Texture();
const aim = [-1, 0, -3.5];
const path = { fromX: .8, fromY: 2.16, fromZ: 2.55, toX: -.72, toZ: -2.78 };
const targets = [aim, [2.4, 0, -3.4], [-3, 0, -3.3]];
const moves = [
    ["Lightning", "Thunder Fang"], ["Earth", "Boulder Crush"], ["Earth", "Verdant Feast"],
    ["Fire", "Inferno Communion"], ["Fire", "Ashen Coronation: Everflame Descent"],
    ["Wind", "Celestial Tempest: Lion's Descent"], ["Wind", "Gale Slash"],
    ["Water", "Tsunami Crash"], ["Water", "Absolute Zero"],
];
function frame(element: string, move = "", travel = 1, after = .22): SignatureFrame {
    return { caster, aim, hits: targets, eye: new Vector3(8, 7, 12),
        element, move, gather: 1, travel, after, siphon: false, portrait: 0,
        source: new Vector3(path.fromX, path.fromY, path.fromZ),
        shot: { active: after < 0 && element !== "Water", progress: travel, arc: 1.7, path } };
}

type Trails = ReturnType<typeof createSignatureTrails>;
function draw(pool: Trails, beat: SignatureFrame) {
    pool.draw(beat);
    const g = pool.mesh.geometry;
    const index = g.index!, length = g.drawRange.count;
    assert.ok(index.count >= length && length % 6 === 0);
    assert.equal(pool.mesh.visible, length > 0);
    if (!length) return [];
    const count = index.getX(length - 1) + 1;
    for (const attr of [g.attributes.position, g.attributes.stroke]) {
        assert.ok(count <= attr.count);
        assert.equal(attr.updateRanges[0].count, count * attr.itemSize);
        assert.ok(attr.array.subarray(0, count * attr.itemSize).every(Number.isFinite));
    }
    return g.attributes.position.array.slice(0, count * 3);
}

test("every element has a distinct contact silhouette, even at low detail and during hit-stop", () => {
    for (const layers of [1, 2, 3]) {
        const pool = createSignatureTrails(layers, paint);
        const identity = pool.mesh.geometry.attributes.position.array;
        const signatures = new Set<string>();
        for (const [element, move] of moves) {
            const contact = frame(element, move, 1, 0);
            const still = draw(pool, contact);
            assert.ok(still.length > 0);
            const crest = draw(pool, frame(element, move));
            assert.notDeepEqual(still, crest);
            signatures.add(JSON.stringify(crest));
            assert.deepEqual(draw(pool, contact), still);
            assert.equal(pool.mesh.geometry.attributes.position.array, identity);
        }
        assert.equal(signatures.size, moves.length);
        assert.equal(pool.mesh.material.depthWrite, false);
        assert.equal(pool.mesh.material.depthTest, true);
        assert.ok(pool.mesh.material.forceSinglePass);
    }
});

test("only landed victims erupt and a return stroke requires actual recovery", () => {
    const pool = createSignatureTrails(3, paint);
    for (const [element, move] of moves) {
        const impact = frame(element, move, 1, .57);
        const one = draw(pool, { ...impact, hits: targets.slice(0, 1) });
        const three = draw(pool, impact);
        assert.ok(three.length > one.length);
        assert.deepEqual(three.slice(0, one.length), one);
        const heal = draw(pool, { ...impact, siphon: true });
        assert.ok(heal.length > three.length);
        assert.deepEqual(heal.slice(0, three.length), three);
        for (const after of [0, .2, .7]) assert.equal(draw(pool, { ...impact, after, hits: [], siphon: true }).length, 0);
        assert.equal(draw(pool, { ...impact, after: 1 }).length, 0);
    }
});

test("channel follows the moving socket, then a lob stays latched to its own path", () => {
    const pool = createSignatureTrails(2, paint);
    const muzzle = new Vector3(1, 2.52, 2);
    for (const [element, move] of moves) {
        const charge = frame(element, move, 0, -1);
        assert.equal(draw(pool, { ...charge, gather: 0 }).length, 0);
        const before = draw(pool, charge);
        const shifted = draw(pool, { ...charge, source: muzzle });
        assert.notDeepEqual(before, shifted);
        const flying = frame(element, move, .56, -.2);
        const wake = draw(pool, flying);
        assert.ok(wake.length > 0);
        const later = draw(pool, { ...flying, source: muzzle });
        if (element === "Water") assert.notDeepEqual(wake, later);
        else {
            assert.deepEqual(wake, later);
            const end = showdownProjectileSample(path, flying.travel, 1.7);
            for (const [axis, value] of [end.x, end.y, end.z].entries()) {
                const centre = (wake[wake.length - 6 + axis] + wake[wake.length - 3 + axis]) / 2;
                if (element !== "Wind" || axis === 1) assert.ok(Math.abs(centre - value) < 1e-5);
            }
        }
        assert.equal(draw(pool, { ...flying, shot: { ...flying.shot, active: false }, source: undefined }).length, 0);
    }
});

test("paint opens with travel and cannot invert or end in a flat cut at release", () => {
    for (const layers of [1, 2, 3]) {
        const pool = createSignatureTrails(layers, paint);
        const pen = pool.mesh.geometry.attributes.stroke;
        for (const element of ["Fire", "Earth", "Wind", "Water", "Lightning"]) {
            for (const eye of [new Vector3(7, 2, 0), new Vector3(0, 9, -4), new Vector3(-3, 4, 6)]) {
                for (const progress of [.03, .12, .24, .6, .94]) {
                    const beat = frame(element, "", progress, -.1);
                    beat.eye = eye;
                    // Include a nearby target and both sides of the arcing shot.
                    beat.aim = [path.fromX, 0, path.fromZ - 2];
                    beat.shot.path = { ...path, toX: beat.aim[0], toZ: beat.aim[2] };
                    const points = draw(pool, beat);
                    let i = points.length / 3;
                    for (let n = 0; n < (element === "Wind" ? 3 : 2 + layers); n++) {
                        const across = new Vector3();
                        do {
                            i -= 2;
                            assert.ok(i >= 0 && Math.abs(pen.getW(i)) >= 2);
                            const side = new Vector3().fromArray(points, 3 * i)
                                .sub(new Vector3().fromArray(points, 3 * (i + 1)));
                            if (pen.getX(i) === 0 || pen.getX(i) === 1) {
                                assert.equal(side.length(), 0);
                            } else {
                                assert.ok(side.length() > 0 && side.length() < 2 * progress);
                                if (!across.lengthSq()) across.copy(side).normalize();
                                assert.ok(side.normalize().dot(across) > .9999);
                            }
                        } while (pen.getX(i) > 0);
                    }
                }
            }
        }
    }
});

test("flame rises and debris falls away from the same flight arc without lightning kinks", () => {
    for (const layers of [1, 2, 3]) {
        const pool = createSignatureTrails(layers, paint);
        const pen = pool.mesh.geometry.attributes.stroke;
        for (const element of ["Fire", "Earth"]) {
            const travel = .6;
            const points = draw(pool, frame(element, "", travel, -.1));
            let lift = 0;
            const offsets: number[] = [];
            for (let i = 0; i < points.length; i += 6) {
                const t = pen.getX(i / 3);
                const arc = showdownProjectileSample(path, travel * t, 1.7);
                const dy = (points[i + 1] + points[i + 4]) / 2 - arc.y;
                if (!t) offsets.length = 0;
                if (t === .5) lift += dy;
                const n = offsets.length;
                if (n >= 2) assert.ok(Math.abs(dy - 2 * offsets[n - 1] + offsets[n - 2]) < .1);
                offsets.push(dy);
            }
            assert.ok(element === "Fire" ? lift > 0 : lift < 0);
        }
    }
});

test("a tumbling painted boulder tracks the released lob and reuses the same debris through camera cuts", () => {
    const pose = new Object3D(), matrix = new Matrix4(), centre = new Vector3();
    const debris = new InstancedMesh(stoneFragment(), new MeshBasicMaterial(), 24);
    const buffer = debris.instanceMatrix;
    const rocky = (p: number, layers: number) => {
        const hit = showdownProjectileSample(path, p, 1.7);
        carrySignatureStone(debris, pose, { ...hit, dirX: -.6, dirZ: -.8 }, layers);
        assert.equal(debris.visible, p > 0 && layers > 0);
        assert.equal(debris.instanceMatrix, buffer);
        assert.ok(debris.count <= buffer.count);
        if (!debris.visible) return [];
        debris.getMatrixAt(0, matrix);
        centre.setFromMatrixPosition(matrix);
        assert.ok(centre.distanceTo(new Vector3(hit.x, hit.y, hit.z)) < 1e-6);
        assert.ok(matrix.determinant() > 0);
        for (let i = 1; i < debris.count; i++) {
            debris.getMatrixAt(i, matrix);
            assert.ok(new Vector3().setFromMatrixPosition(matrix).distanceTo(centre) < 2.3);
        }
        return buffer.array.slice(0, debris.count * 16);
    };
    rocky(0, 3);
    const high = rocky(.47, 3), low = rocky(.47, 1);
    assert.ok(high.length > low.length);
    assert.deepEqual(high.slice(0, low.length), low);
    for (const t of [.03, .21, .55, .87, .99]) rocky(t, 2);
    assert.deepEqual(rocky(.47, 3), high);
    rocky(.47, 0);
    debris.geometry.dispose();
    debris.material.dispose();
    debris.dispose();
});

test("the tidal crest and ice rain are distinct from the opening pose onwards", () => {
    const pool = createSignatureTrails(2, paint);
    for (const move of ["Absolute Zero", "Glacier Breaker", "Frost Shatter"]) assert.ok(signatureFreezes("Water", move));
    for (const move of ["Moonwell Abyss: Tidal Sovereignty", "Tsunami Crash", "Dragon God's Maelstrom"]) {
        assert.equal(signatureFreezes("Water", move), false);
        assert.notDeepEqual(draw(pool, frame("Water", move, 0, -1)), draw(pool, frame("Water", "Absolute Zero", 0, -1)));
    }
});

test("splash-only impacts centre on the struck companion and never on the evading primary", () => {
    const pool = createSignatureTrails(1, paint);
    const contact = frame("Lightning", "Voltaic Sunder");
    const points = draw(pool, { ...contact, aim: [10, 0, 0], hits: [[-6, 0, 0]] });
    assert.ok(points.length);
    for (let i = 0; i < points.length; i += 3) assert.ok(points[i] < 0);
});

test("charge, travel and contact reuse each element's painting without painting over the casting socket", () => {
    const cells = { Fire: [0, 3], Water: [1, 3], Wind: [2, 3], Lightning: [0, 2], Earth: [1, 2] };
    for (const layers of [1, 2, 3]) {
        const pool = createSignatureTrails(layers, paint);
        const { uniforms } = pool.mesh.material;
        const cell = uniforms.cell.value;
        const stroke = pool.mesh.geometry.attributes.stroke;
        for (const [element, expected] of Object.entries(cells)) {
            for (const phase of [frame(element, "", 0, -1), frame(element, "", .58, -.3), frame(element)]) {
                const points = draw(pool, phase);
                assert.equal(uniforms.pigment.value, paint);
                assert.equal(uniforms.cell.value, cell);
                assert.deepEqual(cell.toArray(), expected);
                const tones = Array.from({ length: points.length / 3 }, (_, i) => stroke.getW(i));
                assert.ok(tones.some(t => t >= 2));
                assert.ok(tones.some(t => t <= -2));
                assert.ok(tones.some(t => Math.abs(t) > 2.5));
                for (let i = 0; i < tones.length; i += 2) {
                    // The fragment shader divides by the interpolated radius,
                    // even on the last, fully tapered triangle.
                    assert.ok(stroke.getY(i) < 0);
                    assert.equal(-stroke.getY(i), stroke.getY(i + 1));
                }
                if (!phase.travel) {
                    const noSocket = draw(pool, { ...phase, source: undefined });
                    const feed = tones.slice(noSocket.length / 3);
                    assert.ok(feed.length && feed.every(t => t >= 0 && t <= 1));
                }
            }
        }
    }
});

test("portrait framing pulls the fan inward without shrinking the seal or shifting the attack", () => {
    const pool = createSignatureTrails(3, paint);
    const pen = pool.mesh.geometry.attributes.stroke;
    for (const [element, move] of moves) {
        const start = frame(element, move, 0, -1);
        const wide = draw(pool, start);
        const phone = draw(pool, { ...start, portrait: 1 });
        assert.equal(wide.length, phone.length);
        let painted = 0;
        for (let i = 0; i < phone.length; i += 6) {
            if (Math.abs(pen.getW(i / 3)) < 1.5) {
                for (let j = i; j < i + 6; j++) assert.equal(phone[j], wide[j]);
                continue;
            }
            const distance = (points: typeof phone) => Math.hypot(
                (points[i] + points[i + 3]) / 2 - caster[0],
                (points[i + 2] + points[i + 5]) / 2 - caster[2]);
            if (distance(wide) > .1) {
                assert.ok(distance(phone) < distance(wide));
                painted++;
            }
        }
        assert.ok(painted > 0);
        for (const phase of [frame(element, move, .55, -.3), frame(element, move)]) {
            assert.deepEqual(draw(pool, phase), draw(pool, { ...phase, portrait: 1 }));
        }
    }
});

test("the same elemental finish keeps the form's strike on its primary and its wake off missed targets", () => {
    const forms = ["starter-lightning-l", "mythic-15", "legendary-20", "mythic-11", "mythic-13",
        "legendary-27", "mythic-10", "standard-0"];
    for (const detail of [1, 2, 3]) {
        const pool = createSignatureTrails(detail, paint);
        for (const element of ["Lightning", "Fire", "Water", "Wind", "Earth"]) {
            const shapes = new Set<string>();
            for (const id of forms) {
                const style = petArenaStyle(id);
                assert.ok(style);
                const strike = { ...frame(element), style, after: .11 };
                const one = draw(pool, { ...strike, hits: [aim] });
                const full = draw(pool, strike);
                assert.deepEqual(full.slice(0, one.length), one);
                if (element === "Fire") shapes.add(JSON.stringify(one));
                assert.equal(draw(pool, { ...strike, hits: [] }).length, 0);
                // A three-target drain can carry the returning stroke while
                // the debris and live impact still occupy the same buffer.
                for (const after of [0, .08, .19, .36, .39, .5, .69, .85]) {
                    const points = draw(pool, { ...strike, after, siphon: true });
                    assert.ok(points.length > 0);
                }
            }
            if (element === "Fire") assert.equal(shapes.size, forms.length);
        }
        pool.mesh.geometry.dispose();
        pool.mesh.material.dispose();
    }
});
