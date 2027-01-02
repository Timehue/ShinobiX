import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { VILLAGE_OUTSKIRTS } from './sector-geo.js';
import { merchantNeighbours } from './merchant-run.js';
import {
    MANHUNT_COLD_STEPS, MANHUNT_HEAD_START, MANHUNT_LOSS_STEPS, MANHUNT_MAX_PATH, MANHUNT_MIN_PATH, MANHUNT_STEP_MS, MANHUNT_STUDY_MS, MANHUNT_TRAITS,
    manhuntAbandon, manhuntEscapesAt, manhuntFightSettled, manhuntFightSource, manhuntFightStarted, manhuntGlance, manhuntIndex, manhuntOpeningAt,
    manhuntSearch, manhuntSector, manhuntSeen, manhuntStudy, manhuntTimedOut, manhuntTracks, manhuntView, manhuntWatch, newManhunt, parseManhuntFightSource,
    planManhuntPath, type Manhunt,
} from './manhunt.js';

/*
 * The manhunt's rules: he really walks, his tracks can be told from other
 * travellers' only by reading them, a wrong read costs ground, and how the
 * hunter reaches him decides how the fight opens.
 */

const T0 = 1_800_000_000_000;
const VILLAGES = Object.keys(VILLAGE_OUTSKIRTS);
const hunt = (id = 'abcdef0123456789', village = VILLAGES[0]!): Manhunt => {
    const made = newManhunt({ id, village, now: T0 });
    assert.ok(made);
    return made;
};
const ok = (result: ReturnType<typeof manhuntSearch>): Manhunt => { assert.equal(result.ok, true, JSON.stringify(result)); return (result as { hunt: Manhunt }).hunt; };
const at = (h: Manhunt, index: number) => h.times[index]! + 1;

describe('the manhunt rules', () => {
    it('plans a connected road away from every village gate', () => {
        for (const village of VILLAGES) for (let seed = 0; seed < 60; seed += 1) {
            const path = planManhuntPath(village, seed);
            assert.ok(path, `${village} seed ${seed}`);
            assert.ok(path.length >= MANHUNT_MIN_PATH && path.length <= MANHUNT_MAX_PATH);
            assert.equal(new Set(path).size, path.length, 'never the same sector twice');
            const gate = VILLAGE_OUTSKIRTS[village]!, near = merchantNeighbours(gate);
            assert.ok(near.some((sector) => merchantNeighbours(sector).includes(path[0]!)), 'last seen two roads out');
            for (const sector of path) assert.ok(sector !== gate && !near.includes(sector), 'he keeps clear of the village');
            for (let i = 1; i < path.length; i += 1) {
                assert.ok(merchantNeighbours(path[i - 1]!).includes(path[i]!), 'each step is a real road');
                for (let j = 0; j < i - 1; j += 1) assert.ok(!merchantNeighbours(path[i]!).includes(path[j]!), 'never beside where he has been');
            }
        }
    });

    it('walks him one sector a step, and he escapes after the crossing', () => {
        const h = hunt();
        assert.equal(manhuntIndex(h, T0), MANHUNT_HEAD_START);
        assert.equal(manhuntSector(h, T0 + MANHUNT_STEP_MS), h.path[MANHUNT_HEAD_START + 1]);
        assert.equal(manhuntTimedOut(h, manhuntEscapesAt(h) - 1), h);
        assert.equal(manhuntTimedOut(h, manhuntEscapesAt(h)).status, 'escaped');
    });

    it('lays exactly one track that matches the notice in everything', () => {
        for (let n = 0; n < 40; n += 1) {
            const h = hunt(`feed${String(n).padStart(12, '0')}`, VILLAGES[n % VILLAGES.length]!);
            for (let index = 0; index < h.path.length - 1; index += 1) {
                const tracks = manhuntTracks(h, index);
                const his = tracks.filter((track) => track.values.every((value, trait) => value === h.profile[trait]));
                assert.equal(his.length, 1);
                assert.equal(his[0]!.sector, h.path[index + 1], 'and it leaves by the road he took');
                assert.equal(new Set(tracks.map((track) => track.sector)).size, tracks.length);
                for (const track of tracks) assert.ok(merchantNeighbours(h.path[index]!).includes(track.sector));
                assert.equal(manhuntGlance(h, index).length, 2);
            }
        }
    });

    it('makes other travellers look more like him further down the road', () => {
        const like = (h: Manhunt, index: number) => manhuntTracks(h, index).filter((track) => track.sector !== h.path[index + 1])
            .map((track) => track.values.filter((value, trait) => value === h.profile[trait]).length);
        const h = hunt();
        for (const matches of like(h, 0)) assert.equal(matches, 1);
        for (const matches of like(h, 4)) assert.equal(matches, MANHUNT_TRAITS.length - 1);
    });

    it('finds his trail where he has been, and charges for searching where he has not', () => {
        let h = hunt();
        const now = at(h, 3);
        h = ok(manhuntSearch(h, h.path[1]!, now));
        assert.equal(h.found[1], 0);
        assert.equal(h.wrongReads, 0);
        const before = [...h.times];
        const stray = merchantNeighbours(h.path[1]!).find((sector) => !h.path.includes(sector))!;
        h = ok(manhuntSearch(h, stray, now));
        assert.equal(h.wrongReads, 1);
        assert.equal(h.times[5], before[5]! - MANHUNT_COLD_STEPS * MANHUNT_STEP_MS, 'he gains ground');
        assert.equal(h.times[4], Math.max(now, before[4]! - MANHUNT_COLD_STEPS * MANHUNT_STEP_MS), 'but never into the past');
        assert.equal(ok(manhuntSearch(h, stray, now)).wrongReads, 1, 'the same cold sector is charged once');
        // A sector on his road that he has not reached yet is cold too: nothing gives his road away.
        const ahead = h.path[h.path.length - 1]!;
        assert.equal(ok(manhuntSearch(h, ahead, now)).wrongReads, 2);
        assert.equal(manhuntSearch(h, manhuntSector(h, now), now).ok, false, 'where he stands there is no sign to search, only him');
    });

    it('shows two marks at a glance and all four once studied', () => {
        let h = hunt();
        const now = at(h, 3);
        h = ok(manhuntSearch(h, h.path[1]!, now));
        const glance = manhuntView(h, h.path[1]!, 1000, now).here;
        assert.ok(glance && glance.kind === 'sign');
        assert.ok(glance.sign.roads.every((road) => road.marks.length === 2));
        h = ok(manhuntStudy(h, h.path[1]!, now));
        assert.equal(manhuntStudy(h, h.path[1]!, now).ok, false);
        const waiting = manhuntView(h, h.path[1]!, 1000, now + 1).here;
        assert.ok(waiting && waiting.kind === 'sign' && !waiting.sign.studied && waiting.sign.studyInMs > 0);
        const studied = manhuntView(h, h.path[1]!, 1000, now + MANHUNT_STUDY_MS).here;
        assert.ok(studied && studied.kind === 'sign' && studied.sign.studied);
        assert.ok(studied.sign.roads.every((road) => road.marks.length === MANHUNT_TRAITS.length));
    });

    it('never tells the browser where he is unless the hunter stands there', () => {
        const h = hunt();
        const now = at(h, 3);
        const text = JSON.stringify(manhuntView(h, h.path[0]!, 1000, now));
        assert.ok(!text.includes('"path"') && !text.includes('"times"') && !text.includes('"profile"'));
        assert.equal(manhuntView(h, h.path[0]!, 1000, now).here?.kind, 'unsearched');
        assert.equal(manhuntView(h, h.path[3]!, 1000, now).here?.kind, 'target');
        assert.equal(manhuntView(h, null, 1000, now).here, null);
    });

    it('opens cornered on a clean hunt, alert after a wrong turn, and as an ambush when the hunter was waiting', () => {
        const h = hunt();
        const now = at(h, 3);
        assert.equal(manhuntOpeningAt(h, h.path[2]!, now), null);
        assert.equal(manhuntOpeningAt(h, h.path[3]!, now), 'cornered');
        const strayed = ok(manhuntSearch(h, h.path[h.path.length - 1]!, at(h, 2)));
        assert.equal(manhuntOpeningAt(strayed, manhuntSector(strayed, now), now), 'alert');
        // Camping a sector he happens to walk into is not an ambush: the hunter has to have watched him set out for it.
        const camping = manhuntSeen(h, h.path[4]!, at(h, 3));
        assert.equal(manhuntOpeningAt(camping, h.path[4]!, at(h, 4)), 'cornered');
        assert.equal(manhuntWatch(h, h.path[2]!, at(h, 3)).ok, false, 'he can only be watched where he is');
        assert.equal(manhuntWatch(strayed, manhuntSector(strayed, now), now).ok, false, 'a hunter he has noticed cannot shadow him');
        const watched = ok(manhuntWatch(h, h.path[3]!, at(h, 3)));
        const view = manhuntView(watched, h.path[3]!, 1000, at(h, 3));
        assert.equal(view.shadow?.sector, h.path[4]);
        const waiting = manhuntSeen(watched, h.path[4]!, at(h, 3) + 5);
        assert.equal(manhuntOpeningAt(waiting, h.path[4]!, at(h, 4)), 'ambush');
        const late = manhuntSeen(watched, h.path[4]!, at(h, 4));
        assert.equal(manhuntOpeningAt(late, h.path[4]!, at(h, 4) + 1), 'cornered', 'arriving after him is not an ambush');
        const last = h.path.length - 1;
        assert.equal(manhuntWatch(h, h.path[last]!, at(h, last)).ok, false, 'at the border there is nowhere left to follow him');
    });

    it('ends in a catch on a win; on a loss he runs and is ready next time', () => {
        const h = hunt();
        const now = at(h, 3);
        assert.equal(manhuntFightStarted(h, h.path[2]!, 0, now).ok, false, 'not where he is');
        const fighting = ok(manhuntFightStarted(h, h.path[3]!, 0, now));
        assert.equal(fighting.opening, 'cornered');
        const long = { ...fighting, fightUntil: manhuntEscapesAt(fighting) + 10 };
        assert.equal(manhuntTimedOut(long, manhuntEscapesAt(long) + 1), long, 'a fight in progress may finish');
        assert.equal(manhuntFightSettled(fighting, 0, true, now).status, 'caught');
        const lost = manhuntFightSettled(fighting, 0, false, now);
        assert.equal(lost.status, 'hunting');
        assert.equal(lost.losses, 1);
        assert.equal(lost.times[5], Math.max(now, h.times[5]! - MANHUNT_LOSS_STEPS * MANHUNT_STEP_MS));
        assert.equal(manhuntFightSettled(lost, 0, true, now), lost, 'the old fight cannot be settled twice');
        assert.equal(manhuntOpeningAt(lost, manhuntSector(lost, now + 1), now + 1), 'alert');
        assert.deepEqual(parseManhuntFightSource(manhuntFightSource(lost)), { id: h.id, attempt: 1 });
        assert.equal(parseManhuntFightSource('hunt-x:1'), null);
    });

    it('can be given up, once', () => {
        const gone = ok(manhuntAbandon(hunt(), T0));
        assert.equal(gone.status, 'abandoned');
        assert.equal(manhuntAbandon(gone, T0).ok, false);
        assert.equal(manhuntSearch(gone, gone.path[0]!, T0).ok, false);
    });
});

describe('what only the server knows', () => {
    const keyed = (key: string) => newManhunt({ id: 'abcdef0123456789', village: VILLAGES[0]!, now: T0, key })!;
    it('leaves the key out of what the hunter is sent, and hunts differ by key and not by id', () => {
        const h = keyed('c0ffee00c0ffee00');
        for (const sector of [...h.path, null]) assert.equal(JSON.stringify(manhuntView(h, sector, 1000, T0)).includes('c0ffee00'), false);
        assert.equal(manhuntFightSource(h).includes('c0ffee00'), false);
        assert.ok(new Set(Array.from({ length: 20 }, (_, n) => { const other = keyed(`key${n}`); return `${other.profile.join()}|${other.path.join()}`; })).size > 10);
    });
});
