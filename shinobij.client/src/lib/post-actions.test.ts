import assert from 'node:assert/strict';
import test from 'node:test';
import { NPC_VILLAGE_ROSTER } from '../../../shared/npc-village-roster';
import { approach, assignment, acknowledgement, atHandover, closestGreeter, exchange, pauseBeat, postWindow } from './post-actions';
import { turnStep } from './npc-rest';
import { castAt, lineTension, paintFishingTackle, setWorkGrip, sweepAt, workGrip } from './ground-work-tool';
import { blendPose, postPose } from './post-pose';
import { WORLD_FIGURE_SCALE } from './sector-marker';
import { receptionFor } from '../screens/world-map/coast-duty';
import { patrolCircuit } from '../screens/world-map/coast-grid';
import type { LifeActor } from '../../../shared/sector-life';

test('a passing player, a parked player and edge jitter never produce a chorus', () => {
    const m = { near: false, entered: 0, ready: 0 };
    assert.equal(approach(m, 1, 100), false);
    assert.equal(approach(m, 1.99, 340), false);
    assert.equal(approach(m, 3, 390), false);
    assert.equal(approach(m, 1, 500), false);
    assert.equal(approach(m, 1, 900), true);
    m.ready = 28900;
    for (let ms = 1000; ms < 60000; ms += 250) assert.equal(approach(m, ms % 500 ? 1.7 : 2.2, ms), false);
    approach(m, 3, 60000);
    assert.equal(approach(m, 1, 60200), false);
    assert.equal(approach(m, 1, 60600), true);
});

test('the closest available worker answers regardless of which portrait loaded first', () => {
    const smith = { id: 'smith', gap: 1 };
    const chief = { id: 'chief', gap: Math.SQRT2 };
    const scribe = { id: 'scribe', gap: 1 };
    const select = (people: typeof smith[]) => people.reduce((a, b) => closestGreeter(a, b));
    assert.equal(select([chief, smith]), smith);
    assert.equal(select([smith, chief]), smith);
    assert.equal(select([scribe, smith, chief]), scribe);
    assert.equal(select([chief, smith, scribe]), scribe);
    assert.equal(closestGreeter(undefined, chief), chief);
});

test('each Coast work prop tells the right part of its job, only at the assigned post', () => {
    for (const [job, result] of Object.entries({ net: 'basket', line: 'map', tracks: 'scan', cairn: 'map', sample: 'inspect' })) {
        const worker = { job, id: job };
        assert.deepEqual(assignment(worker, true, false), [job]);
        assert.deepEqual(assignment({ ...worker, finished: true }, true, true), [result]);
        assert.ok(!assignment(worker, false, false).includes(job as 'net'));
    }
});

test('Coast pauses include the repeated station across rounds and finish before the next step', () => {
    const route = patrolCircuit(16, [16,16,17,17,16,16]);
    const begin = route.start + route.repeat * 5;
    const step = route.repeat / 5;
    for (const time of [begin - step * .8, begin + step * .7]) {
        const pause = postWindow(route, time)!;
        assert.ok(Math.abs(pause.start - (begin - step)) < .001);
        assert.ok(Math.abs(pause.end - (begin + step)) < .001);
        const act = (at: number) => pauseBeat({ id: 'dock', job: 'line' }, at, 81, pause, true, false).action;
        assert.equal(act(begin), 'line');
        assert.equal(act(pause.end - 50), 'rest');
    }
    assert.equal(postWindow(route, begin + step * 1.1), undefined);
});

test('the same chief acknowledges earned standing and the pledge of their own faction', () => {
    const chief = { job: 'cinderhold-renji', leader: true, id: 'banner' };
    const who = (standing: number) => acknowledgement({ ...chief, ...receptionFor({ coastStanding: { banner: standing } }, [], 'banner') });
    assert.equal(who(0), 'attend');
    assert.equal(who(100), 'bow');
    const sworn = { coastPledge: { faction: 'banner' as const, at: 5 } };
    assert.equal(acknowledgement({ ...chief, ...receptionFor(sworn, [], 'banner') }), 'respect');
    assert.equal(receptionFor(sworn, [], 'veil').reception, undefined);
    assert.equal(acknowledgement({ job: 'courier', id: 'tetsu', reception: 'familiar' }), 'greet');
});

test('a late worker cannot greet an absent partner or exchange news from the road', () => {
    const waiting = { activity: 'wait', line: 'waiting' };
    const life: LifeActor = { id: 'crew:9:0', name: 'Riku', tile: 30, restTile: 30, workTile: 22, art: 'forager',
        ...waiting, motion: { start: 0, repeat: 60000, frames: [[0,22],[3000,30]] },
        cyclePhases: [{ ...waiting, at: 0 }, { activity: 'news', at: 3000, line: 'met', workTile: 30, approach: waiting },
            { activity: 'back', line: 'go', at: 33000 }] };
    assert.equal(atHandover(life, { col: 5, row: 2 }, 4300), undefined);
    assert.equal(atHandover(life, { col: 6, row: 2 }, 64300), 1300);
    assert.equal(atHandover(life, { col: 6, row: 2 }, 35000), undefined);
    assert.equal(exchange(1300, true, 1)?.action, 'report');
    assert.equal(exchange(1300, false, -1), undefined);
    assert.equal(exchange(3300, false, -1)?.action, 'listen');
    assert.equal(exchange(14300, false, -1)?.action, 'report');
});

test('gestures return to breathing without a cut at either end', () => {
    for (const action of ['greet','pet','bow','sash','tracks','scan','net','sample','parcel','report','ledger','pray','fold'] as const) {
        for (const phase of [0,1]) {
            const pose = postPose({ action, phase, side: 1 }, 2.53, 401);
            const idle = postPose({ action: 'rest', phase, side: 1 }, 2.53, 401);
            assert.deepEqual(pose.left, idle.left, action);
            assert.deepEqual(pose.right, idle.right, action);
            assert.equal(pose.reveal, 0);
            assert.equal(pose.sink, 0);
        }
    }
});

test('resting between stops never eliminates an entire part of a job', () => {
    for (const post of [{ job: 'merchant' }, { job: 'cinderhold-riven', leader: true },
        { job: 'pet-mentor-tomoe' }, { job: 'courier' }, { job: 'patrol', hostile: true }]) {
        const actor = { ...post, id: 'road' };
        const seen = new Set<string>();
        for (let i = 0; i < 64; i++) {
            const start = 1230000000 + i * 11765;
            const pause = { start, end: start + 2941 };
            seen.add(pauseBeat(actor, start + 1420, 4320, pause, true, false).action);
        }
        assert.deepEqual(seen, new Set(['rest', ...assignment(actor, true, false)]), post.job);
    }
});

test('shortest turns visit neighboring views, including across the wrap', () => {
    for (let from = 0; from < 8; from++) for (let to = 0; to < 8; to++) {
        let view = from, steps = 0;
        while (view !== to && steps < 5) {
            const next = turnStep(view, to);
            assert.ok([1, 7].includes((next - view + 8) % 8));
            view = next;
            steps++;
        }
        assert.equal(steps, Math.min(Math.abs(from - to), 8 - Math.abs(from - to)));
    }
});

test('an interrupted book action eases the wrist and closes the book', () => {
    const before = postPose({ action: 'ledger', phase: .5, side: 1 }, 3, 91);
    const after = () => postPose({ action: 'attend', phase: .1, side: -1 }, 3.2, 91);
    const middle = after();
    blendPose(before, middle, .25);
    assert.ok(middle.left.lower > before.left.lower && middle.left.lower < after().left.lower);
    assert.ok(middle.reveal > 0 && middle.reveal < 1);
    assert.equal(middle.item, 'ledger');
    const end = after();
    blendPose(before, end, 1);
    assert.equal(end.item, undefined);
    assert.equal(end.reveal, 0);
});

test('tool tips stay on the approach and the float stays in its authored water cell', () => {
    for (let now = 0; now < 12000; now += 97) {
        const grip = { x: 14, y: -32 + 4 * Math.sin(now / 1000) };
        const { reach, angle } = sweepAt(grip, Math.sin(now / 650));
        const contact = grip.y + reach * Math.cos(angle * Math.PI / 180);
        assert.ok(Math.abs(contact - 4) < .001);
        for (const water of [52,54,41,65]) {
            const lift = lineTension(now);
            const cast = castAt(grip, 550, 450, { bank: 53, water }, lift);
            assert.ok(cast.rod.startsWith('M564 '));
            assert.equal(Math.floor(cast.bob / 100) * 12 + Math.floor(cast.wx / 100), water);
            assert.ok(cast.cord.endsWith(cast.wx + ' ' + cast.bob));
        }
    }
});

test('residents keep their personality while a Coast chief wearing that outfit keeps the duties of the office', () => {
    for (const resident of NPC_VILLAGE_ROSTER) {
        const post = { id: resident.name, job: 'resident' };
        assert.deepEqual(assignment(post, true, false), assignment({ ...post, job: resident.personality }, true, false), resident.id);
    }
    const chief = { id: 'Kanetsu', job: 'resident', leader: true, group: 'sovereigns' };
    assert.deepEqual(assignment(chief, true, false), ['inspect', 'cuff']);
    assert.deepEqual(assignment({ ...chief, group: 'nameless' }, true, false), ['ledger', 'bow']);
});

test('still fishing follows a fitted grip and a new water tile without reanimating the line', () => {
    let writes = 0;
    const part = () => {
        const values = new Map<string, string>();
        return {
            setAttribute(key: string, value: string) { values.set(key, value); writes++; },
            getAttribute(key: string) { return values.get(key); },
        };
    };
    const edge = part(), rod = part(), cord = part(), ripple = part();
    const float = { ...part(), firstElementChild: ripple };
    const svg = { children: [edge, rod, cord, float], style: {} } as unknown as SVGSVGElement;
    const host = {
        classList: { contains: (name: string) => name === 'has-sector-model' },
        style: { getPropertyValue: () => '0.5' },
    } as unknown as HTMLElement;
    const site = { startsAt: 500, until: 8000, bank: 53, water: 54, rod: '', cord: '' };
    const draw = (now: number, width = 600, x = 550, atBank = true) =>
        paintFishingTackle(svg, site, atBank, x, 450, now, true, workGrip(host, width, 1));
    draw(499);
    assert.equal(svg.style.visibility, 'hidden');
    draw(500);
    assert.equal(svg.style.visibility, 'visible');
    // Before a fitted grip arrives the hand sits at the default spot, which shrinks with the world figures.
    assert.ok(rod.getAttribute('d')!.startsWith(`M${550 + 13 * WORLD_FIGURE_SCALE} ${450 - 32 * WORLD_FIGURE_SCALE} `));
    const initial = writes;
    draw(1100);
    assert.equal(writes, initial, 'no idle animation or needless SVG work');
    setWorkGrip(host, { x: 16, y: -21, height: 100 });
    draw(1200);
    assert.match(rod.getAttribute('d')!, /^M566 429 /);
    draw(1500, 300);
    assert.match(rod.getAttribute('d')!, /^M582 408 /);
    site.water = 52;
    draw(1700, 300, 548);
    assert.match(rod.getAttribute('d')!, /^M580 408 /);
    assert.equal(edge.getAttribute('d'), rod.getAttribute('d'));
    assert.equal(float.getAttribute('transform'), 'translate(450 450)');
    assert.match(cord.getAttribute('d')!, / 450 450$/);
    draw(1800, 300, 548, false);
    assert.equal(svg.style.visibility, 'hidden');
    draw(1900, 300, 548);
    assert.equal(svg.style.visibility, 'visible');
    draw(site.until);
    assert.equal(svg.style.visibility, 'hidden');
});
