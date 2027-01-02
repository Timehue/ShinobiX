import assert from 'node:assert/strict';
import test from 'node:test';
import { PET_CAST_SOCKETS } from '../../generated/pet-cast-sockets';
import { PET_FIELD_STRIKES } from '../../generated/pet-field-strikes';
import { PET_TRAVEL_MS } from '../../generated/pet-travel';
import { petCastVertex } from '../../lib/pet-cast-sockets';
import { showdownAttackRhythm, showdownCastRelease } from '../../lib/pet-showdown-choreography';
import { roadApproach, roadSocket, roadStrikePose, type RoadActor } from './journey-strike';

const attacker: RoadActor = { id: 'mythic-15', home: 4, x: 104, feet: 390, size: 155 };
const rival: RoadActor = { id: 'rare-12', home: 0, x: 250, feet: 167, size: 98 };

test('painted impacts have a torso and all the strike surfaces of the delivered skin across every heading', () => {
    assert.deepEqual(Object.keys(PET_FIELD_STRIKES).sort(), Object.keys(PET_TRAVEL_MS).sort());
    for (const [id, row] of Object.entries(PET_FIELD_STRIKES)) {
        const skin = PET_CAST_SOCKETS[id][0];
        assert.equal(row.length, 1 + 7 * 8 + 8);
        assert.ok(row.slice(-8).every(edge => edge > 800 && edge <= 1000));
        assert.ok(row[0] >= 0 && Number.isFinite(row[0]));
        for (let socket = 0; socket <= 6; socket++) for (let bearing = 0; bearing < 8; bearing++) {
            const uv = row[1 + socket * 8 + bearing];
            if (skin[socket] < 0) assert.equal(uv, 0);
            else assert.ok((uv & 255) > 0 && (uv >>> 8) > 0 && uv < 65536, id + ' at ' + bearing);
        }
    }
});

test('every melee run turns back, takes fresh strides to the starting mark and settles facing its rival', () => {
    for (const id of Object.keys(PET_FIELD_STRIKES)) {
        for (const [from, to] of [[attacker, rival], [rival, attacker]]) {
            const source = { ...from, id };
            const path = roadApproach(source, to);
            const clock = showdownAttackRhythm({ weight: 'light', delivery: 'melee', superMove: false });
            const out = new Set<number>(), back = new Set<number>();
            const at = (t: number) => roadStrikePose(source, path, clock, t, true);
            assert.equal(at(clock.contact).y, path.y);
            assert.equal(at(clock.contact).direction, path.direction);
            assert.equal(at(clock.contact).track, 2);
            assert.equal(at(clock.contact + .022).y, path.y);
            for (let i = 0; i <= 240; i++) {
                const pose = at(i / 240);
                assert.ok(pose.row >= 0 && pose.row < 24 && pose.column >= 0 && pose.column < 8);
                assert.ok(Number.isFinite(pose.shift.x + pose.shift.y));
                if (pose.track !== 2) continue;
                const returning = i / 240 > clock.contactEnd;
                assert.equal(pose.direction, (path.direction + (returning ? 4 : 0)) % 8);
                (returning ? back : out).add(pose.column);
            }
            assert.equal(out.size, 8, id);
            assert.equal(back.size, 8, id);
            assert.deepEqual(at(1), at(0));
        }
    }
});

test('head-on tackles keep both silhouettes visible and turn through the struck shoulder', () => {
    for (const [from, to] of [[attacker, rival], [rival, attacker]]) {
        for (const dx of [-42, 0, 42]) {
            const path = roadApproach(from, { ...to, x: from.x + dx });
            assert.ok(Math.abs(dx - path.x) > .2 * to.size);
            assert.ok(Math.abs(path.x) < Math.abs(path.y) * .6);
            const turn = showdownAttackRhythm({ weight: 'light', delivery: 'melee', superMove: false });
            const pivot = roadStrikePose(from, path, turn, turn.contactEnd, true);
            assert.equal(pivot.x, path.x);
            assert.equal(Math.sign(Math.sin(pivot.direction * Math.PI / 4)), Math.sign(dx - path.x));
        }
    }
});

test('the lion casts from the surface chosen by the 3D move and holds its footing', () => {
    const path = roadApproach(attacker, rival);
    const clock = showdownAttackRhythm({ weight: 'heavy', delivery: 'ranged', superMove: true });
    const release = roadStrikePose(attacker, path, clock, showdownCastRelease(clock), false);
    assert.equal(release.direction, path.direction);
    assert.equal(release.column, 0);
    assert.equal(release.track, 0);
    assert.equal(Math.hypot(release.x, release.y), 0);
    const skin = PET_CAST_SOCKETS[attacker.id][0];
    const points = new Set<string>();
    for (const moveName of ['Breath', 'Wing Slash', 'Sunfall Judgment']) {
        const move = { moveName, delivery: 'ranged', moveKind: 'damage' };
        const index = skin.indexOf(petCastVertex(skin, move), 1);
        const uv = PET_FIELD_STRIKES[attacker.id][1 + 8 * index + path.direction];
        const point = roadSocket(attacker, release.direction, move);
        const u = (point.x - attacker.x) / attacker.size + .5 - release.shift.x;
        const v = (point.y - attacker.feet) / attacker.size + .97 - release.shift.y;
        assert.equal(Math.round(u * 255) + Math.round(v * 255) * 256, uv);
        points.add(JSON.stringify(point));
    }
    assert.equal(points.size, 3);
});
