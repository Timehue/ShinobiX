import test from 'node:test';
import {cellCentre, sectorGridSpacing} from '../lib/sector-marker.ts';
import {postRhythm} from '../lib/npc-rest.ts';
import {PET_MENTOR_WANDERER_ID} from '../lib/pet-tutorial-mentor.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

// Execute the actual component's hooks and movement closure with a minimal
// host. JSX rendering and React scheduling are deliberately outside this unit
// harness; browser tests remain responsible for the real DOM integration.
// A Windows checkout (core.autocrlf) has CRLF; the boundaries below are LF.
function actorHooks(name: 'SectorWanderer' | 'SectorWeeklyBossActor') {
    const source = readFileSync(new URL(`./${name}.tsx`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    const start = source.indexOf('const GRID_W =');
    const end = source.lastIndexOf('    return inNpcLayer(npcLayer, (\n');
    assert.ok(start >= 0 && end > start, 'component fixture boundaries must exist');
    const component = source.slice(start, end).replace('export function ' + name, 'function ' + name);
    return stripTypeScriptTypes(component + '\nreturn modelRef;\n}\n' + name + ';', { mode: 'strip' });
}
const wandererHooks = actorHooks('SectorWanderer');
const bossHooks = actorHooks('SectorWeeklyBossActor');

function mount({ boss = false, reduced = false, width = 0, height = width, near = false, routine = false, native = false, unconsumedMs = 0,
    worldPlayer = true, movement = 'pursue', playerCol = near ? 4 : 1 } = {}) {
    let covered = false, scheduler = '';
    const coverChanges = new Set<() => void>(), motionChanges = new Set<() => void>();
    let now = 100, reads = 0, nextId = 0, refIndex = 0;
    let rect = { width, height };
    const queue = new Map<number, (at: number) => void>();
    const layouts: (() => unknown)[] = [], effects: (() => unknown)[] = [], cleanups: (() => void)[] = [];
    const motion: { elapsedMs: number; speed: number; position: { col: number; row: number } }[] = [];
    let engagements = 0, greetings = 0, disconnected = false;
    let observer: (() => void) | undefined;
    const classes = new Set<string>();
    const style: Record<string, unknown> = { setProperty() {} };
    const figure = { style, dataset: {} as Record<string, string>, title: '', setAttribute() {},
        classList: { toggle(name: string, on: boolean) { if (on) classes.add(name); else classes.delete(name); } } };
    const grid = { getBoundingClientRect() { reads++; return rect; } };
    const schedule = (fn: (at: number) => void) => { const id = ++nextId; queue.set(id, fn); return id; };
    const life = routine ? { id: 'resident', name: 'Resident', restTile: 64, activity: 'rest' } : undefined;
    const context = {
        cellCentre, sectorGridSpacing, SECTOR_BOSS_SCALE: 1.5, nearestSectorGait: () => 'run',
        subscribeMotionPreference: (notify: () => void) => { motionChanges.add(notify); return () => motionChanges.delete(notify); },
        useRef(value: unknown) {
            const index = refIndex++;
            return { current: index === 0 ? { parentElement: grid } : index === 1 ? figure : index === 2 ? { style } : value };
        },
        useCallback: (fn: unknown) => fn,
        // Supply each context's value directly. The player can be on the road
        // view without being in the middle of a sector crossing.
        useContext: (value: unknown) => value,
        WorldPlayerPosition: worldPlayer ? { current: { sector: native ? 6 : 24, col: boss && near ? 5 : playerCol, row: boss ? 4 : 5 } } : null,
        WorldCrossing: false,
        useLayoutEffect: (fn: () => unknown) => layouts.push(fn),
        useEffect: (fn: () => unknown) => effects.push(fn),
        useState: (initial: unknown) => [initial, () => { greetings++; }],
        safeSectorTile: (_sector: number, tile: number) => tile,
        isWalkableTile: () => true, sectorObstaclesOn: () => true,
        useSectorServiceRoutine: () => undefined,
        lifeActorPosition: () => ({ col: 4, row: 5 }), isPlaceFigure: () => false, loiterPositionAt: () => ({ col: 4, row: 5, facing: 1 }),
        serverNow: () => now, useSectorModelPins: () => ({ portraitModels: new Map() }),
        postRhythm, PET_MENTOR_WANDERER_ID, useNpcLook: (_id: string, _name: string, kind: string) => kind,
        // The boss's painted stride is drawn by its own hook; this harness has no canvas.
        useWeeklyBossStride: () => ({ canvas: { current: null }, pose: { current() {} } }),
        useWorldModelArtBase: () => undefined, usePlayerGaits: () => true, wandererAvatar: () => 'actor.webp',
        SECTOR_MARKER_ANCHOR: 80, WORLD_FIGURE_SCALE: 1,
        sectorMarkerBox: (tile: number) => ({ w: tile * 0.58, h: tile }),
        publishFigureGroundPosition() {}, layoutWandererLabels() {}, paintGroundWorkTool() {},
        // No board layer: the NPC measures its own parent, as on any host without one.
        useSectorNpcLayer: () => undefined, layerNpcByDepth() {},
        npcBoard: (overlay: { parentElement?: unknown } | null) => overlay?.parentElement ?? null,
        groundWorkPresentation: (_life: unknown, presentation: unknown) => presentation,
        lifeActivityAtPosition: () => ({ activity: 'rest' }), lifeActivityAt: () => ({ activity: 'rest' }),
        sectorTrackerAway: () => false, isCoveredByCombat: () => covered,
        subscribeCombatCover: (notify: () => void) => { coverChanges.add(notify); return () => coverChanges.delete(notify); },
        sectorGaitTilesPerSecond: { walk: 1, run: 2 }, createSectorNavigator: () => (_sector: number, _p: unknown, target: unknown) => target,
        advanceAuthoredGroundMotion(args: { elapsedMs: number; speed: number; position: { col: number; row: number } }) {
            motion.push(args); return { position: { col: args.position.col + (args.elapsedMs > 0 ? 0.01 : 0), row: args.position.row },
                unconsumedMs, facingDelta: 0, remainingDistance: 0.5 };
        },
        ResizeObserver: class { constructor(fn: () => void) { observer = fn; } observe() {} disconnect() { disconnected = true; } },
        getComputedStyle: () => ({ paddingLeft: '8px', paddingTop: '8px', columnGap: '1px', rowGap: '1px' }),
        performance: { now: () => now },
        requestAnimationFrame: (fn: (at: number) => void) => { scheduler = 'frame'; return schedule(fn); },
        cancelAnimationFrame: (id: number) => queue.delete(id),
        document: { hidden: false, addEventListener() {}, removeEventListener() {} },
        window: { matchMedia: () => ({ matches: reduced }), clearTimeout: (id: number) => queue.delete(id),
            setTimeout: (fn: () => void) => { scheduler = 'timer'; return schedule(fn); } },
    };
    const Component = runInNewContext(boss ? bossHooks : wandererHooks, context);
    const modelRef = Component({ wanderer: { id: `bandit-${native ? 6 : 24}`, name: 'Road shinobi', homeTile: 64,
        waypoints: [64, 67], movement, verb: native ? 'angler' : 'attack', avatarKey: 'bandit' },
        sector: native ? 6 : 24, playerIndex: worldPlayer ? (near ? 64 : 61) : 60 + playerCol, biome: 'forest', routine: life,
        onEngage: () => { engagements++; return true; } });
    for (const effect of [...layouts, ...effects]) { const cleanup = effect(); if (typeof cleanup === 'function') cleanups.push(cleanup as () => void); }
    return {
        figure, motion, classes, modelRef,
        get scheduler() { return scheduler; },
        cover(next: boolean) { covered = next; for (const change of coverChanges) change(); },
        reduce(next: boolean) { reduced = next; for (const change of motionChanges) change(); },
        get reads() { return reads; }, get engagements() { return engagements; }, get greetings() { return greetings; },
        get queued() { return queue.size; }, get disconnected() { return disconnected; },
        resize(w: number, h = w, notify = true) { rect = { width: w, height: h }; if (notify) observer!(); },
        tick(at: number) { now = at; const entry = queue.entries().next().value; assert.ok(entry, 'ordinary scheduler must continue'); queue.delete(entry[0]); entry[1](at); },
        dispose() { for (const cleanup of cleanups.reverse()) cleanup(); },
    };
}

for (const native of [false, true]) {
    for (const reduced of [false, true]) {
        test(`geometry loss clears routine debt (${native ? 'native' : 'ordinary'}, ${reduced ? 'reduced' : 'animated'})`, () => {
            const host = mount({ routine: true, native, reduced, unconsumedMs: 450 });
            host.resize(637); // Deliver the owner's normal ResizeObserver notification.
            host.tick(1000);
            host.tick(reduced ? 1200 : 1016);
            assert.equal(host.motion[1].elapsedMs, 450 + (reduced ? 200 : 16),
                'fixture must carry nonzero routine debt before losing geometry');
            host.resize(0);
            const count = host.motion.length;
            host.tick(5000);
            assert.equal(host.motion.length, count, 'invalid geometry must not advance the routine');
            host.resize(637); // Recovery uses the existing observer, not a fallback.
            host.tick(15000);
            assert.equal(host.motion.at(-1)!.elapsedMs, 0,
                'recovery must discard prior routine debt as well as the stale timestamp');
            assert.match(String(host.figure.style.transform), /^translate\(/);
            host.dispose();
            assert.equal(host.disconnected, true);
            assert.equal(host.queued, 0);
        });
    }
    test(`geometry loss stops the walking presentation (${native ? 'native' : 'ordinary'})`, () => {
        const host = mount({ routine: true, native });
        host.resize(637);
        host.tick(1000); host.tick(1016);
        assert.equal(host.classes.has('is-walking'), true, 'fixture must first be visibly walking');
        host.resize(0); host.tick(5000);
        assert.equal(host.classes.has('is-walking'), false, 'a paused routine must not keep its walking presentation');
        host.resize(637); host.tick(6000); host.tick(6016);
        assert.equal(host.classes.has('is-walking'), true, 'normal presentation resumes after valid geometry');
        host.dispose();
    });
}

for (const reduced of [false, true]) {
    test(`a scheduled patrol reports its path across a long frame (${reduced ? 'reduced' : 'animated'})`, () => {
        const host = mount({ routine: true, reduced });
        const placements: { moving: boolean; routed: boolean }[] = [];
        host.modelRef.current = {
            roadDepartureReady: () => true,
            stop() {},
            place(_x: number, _y: number, _width: number, moving: boolean, _gait: unknown, routed: boolean) {
                placements.push({ moving, routed });
            },
        };
        host.resize(637);
        host.tick(1000);
        host.tick(1700);
        assert.equal(host.motion.at(-1)!.elapsedMs, 700);
        assert.deepEqual(placements.at(-1), { moving: !reduced, routed: !reduced });
        host.resize(0);
        host.tick(2100);
        host.resize(637);
        host.tick(4000);
        assert.deepEqual(placements.at(-1), { moving: false, routed: false });
        host.dispose();
    });
}

for (const worldPlayer of [true, false]) {
    test(`a patrolling NPC walks at its authored pace (${worldPlayer ? 'road view' : 'sector board'})`, () => {
        // Off the road view this used to be WALK_TILES_PER_SEC (5 tiles/s), which
        // played the run clip at 3.75x: arms swinging at player speed.
        const host = mount({ worldPlayer, movement: 'patrol', playerCol: 11 });
        host.resize(637);
        host.tick(1000); host.tick(1016);
        assert.ok(host.motion.length > 0, 'fixture must move the patrol');
        assert.equal(host.motion.at(-1)!.speed, 1, 'patrol travels at sectorGaitTilesPerSecond.walk');
        host.dispose();
    });
}

test('a hunter locked on off the road view still closes at the old pace', () => {
    const host = mount({ worldPlayer: false, playerCol: 2 });
    host.resize(637);
    host.tick(1000); host.tick(4000); host.tick(4016);
    assert.equal(host.motion.at(-1)!.speed, 5, 'the encounter on the sector board plays out as before');
    host.dispose();
});

for (const reduced of [false, true]) {
    test(`initial readiness guard and first-valid arming stay intact (${reduced ? 'reduced' : 'animated'})`, () => {
        const host = mount({ near: true, reduced });
        host.tick(3000); host.tick(5000);
        assert.equal(host.motion.length, 0);
        assert.equal(host.engagements, 0);
        host.resize(637); host.tick(6000);
        assert.equal(host.engagements, 0, 'first valid geometry must not skip the owner arm delay');
        host.tick(8199);
        assert.equal(host.engagements, 0);
        host.tick(8200);
        assert.equal(host.engagements, 1, 'the existing 2200 ms first-valid arm delay is preserved');
        host.dispose();
    });
}

for (const reduced of [false, true]) {
    test(`the weekly boss waits for a visible board before arming (${reduced ? 'reduced' : 'animated'})`, () => {
        const host = mount({ boss: true, near: true, reduced });
        host.tick(3000);
        assert.equal(host.engagements, 0);
        host.resize(637);
        host.tick(4000);
        host.tick(5399);
        assert.equal(host.engagements, 0);
        host.cover(true);
        assert.equal(host.queued, 0);
        host.cover(false);
        host.tick(5500);
        assert.equal(host.engagements, 1);
        host.tick(5700);
        assert.equal(host.engagements, 1);
        host.dispose();
        assert.equal(host.queued, 0);
        assert.equal(host.disconnected, true);
    });
}

for (const boss of [false, true]) {
    test(`${boss ? 'weekly boss' : 'wanderer'} switches schedulers in place as motion preferences change`, () => {
        const host = mount({ boss, routine: !boss });
        host.resize(600);
        host.tick(500);
        host.tick(2400);
        assert.equal(host.queued, 1);
        assert.equal(host.classes.has('is-walking'), true);
        host.reduce(true);
        assert.equal(host.queued, 1);
        assert.equal(host.scheduler, 'timer');
        host.tick(2600);
        assert.equal(host.classes.has('is-walking'), false);
        host.cover(true);
        assert.equal(host.queued, 0);
        host.reduce(false);
        assert.equal(host.queued, 0);
        host.cover(false);
        assert.equal(host.queued, 1);
        assert.equal(host.scheduler, 'frame');
        host.tick(3600);
        host.tick(3616);
        assert.equal(host.classes.has('is-walking'), true);
        host.resize(0);
        host.tick(3700);
        assert.equal(host.classes.has('is-walking'), false);
        host.dispose();
        host.reduce(true);
        host.cover(false);
        assert.equal(host.queued, 0);
    });
}
