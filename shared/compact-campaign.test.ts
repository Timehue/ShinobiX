import assert from 'node:assert/strict';
import test from 'node:test';
import {
    compactAnchors, compactCanExtract, compactCanInteract, compactEncounterName, compactFeatures, compactFloor, compactPassageOpen,
    compactPatrolLane, compactWalkable, createCompactRun, emptyCompactCampaign, COMPACT_DISPOSITIONS, COMPACT_ROUTES,
    type CompactBattleKind, type CompactCampaign, type CompactContext, type CompactInternalCommand, type CompactRun, type CompactSite,
} from './compact-case.js';
import { applyCompactCampaign, compactPersonalService, compactStoryLeads, compactStoryRoles, type CompactPersonalCommand } from './compact-campaign.js';
import { COMPACT_CLANS, COMPACT_HIDEOUTS } from './compact-hideouts.js';
import { COMPACT_CHAPTERS, COMPACT_STORY, COMPACT_GATE_SCENE, compactConclusion } from './compact-story.js';
import {
    advanceCompactCycle, applyCompactWorld, compactCutoff, compactCycleOf, compactSuccessor, compactWorldLeads, compactWorldReady,
    compactWorldService, emptyCompactCycle, COMPACT_WEEK_MS, type CompactWorldCommand,
} from './compact-world.js';
import { NPC_CLANS } from './npc-clans.js';
import { NPC_ACCOUNT_SLUGS } from './npc-village-roster.js';

const ctx: CompactContext = { level: 100, sector: 58, runId: 'run', now: compactCutoff(47) - 1 };
const veteran = (): CompactCampaign => ({
    schema: 1, revision: 1, clues: {}, phase: 'complete', started: true,
    story: { chapter: 100, completed: [...COMPACT_CHAPTERS], dossier: ['convoy-wheel-scar'], ending: 'truce' },
    extracted: { runId: 'story', route: 'front', at: 1 },
});
function play(state: CompactCampaign, input: CompactPersonalCommand | CompactInternalCommand, overrides: Partial<CompactContext> = {}) {
    const result = applyCompactCampaign(state, input, { ...ctx, ...overrides });
    if (!result.ok) assert.fail(input.type + ': ' + result.error);
    assert.equal(result.state.revision, state.revision + 1);
    return JSON.parse(JSON.stringify(result.state)) as CompactCampaign;
}
const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
function route(run: CompactRun, target: CompactSite) {
    const width = compactFloor(run.clan).width;
    const queue = [{ pos: run.pos, steps: [] as (typeof dirs[number])[] }];
    const seen = new Set([run.pos]);
    for (const node of queue) {
        const snapshot = { ...run, pos: node.pos };
        if (compactCanInteract(snapshot, target)) return node.steps;
        for (const [dx, dy] of dirs) {
            const x = node.pos % width + dx;
            const pos = node.pos + dx + dy * width;
            if (x < 0 || x >= width || seen.has(pos) || !compactWalkable(snapshot, pos)) continue;
            seen.add(pos);
            queue.push({ pos, steps: [...node.steps, [dx, dy] as const] });
        }
    }
    return null;
}
function walk(state: CompactCampaign, target: CompactSite) {
    const steps = route(state.operation!, target);
    assert.ok(steps, 'No path to ' + target + ' in ' + state.operation!.seed);
    for (const [dx, dy] of steps) state = play(state, { type: 'step', dx, dy });
    return state;
}
function fight(state: CompactCampaign, kind: CompactBattleKind, won = true, sector = 58) {
    const id = 'sealed-' + state.revision;
    state = play(state, { type: 'battle-started', kind, id }, { sector });
    assert.equal(applyCompactCampaign(state, { type: 'battle-ended', id: 'old', won: true }, ctx).ok, false);
    return play(state, { type: 'battle-ended', id, won });
}
function clear(state: CompactCampaign, useService = false) {
    const chapter = state.story!.chapter;
    state = play(state, { type: 'breach', route: useService ? 'service' : 'front' });
    const run = state.operation!;
    if (chapter === 50) assert.equal(run.commander, 'kat');
    if (!compactPassageOpen(run)) {
        assert.equal(route(run, 'commander'), null);
        state = play(walk(state, 'watch'), { type: 'act', site: 'watch' });
    }
    state = walk(state, 'commander');
    assert.equal(applyCompactCampaign(state, { type: 'extract' }, ctx).ok, false);
    if (chapter === 85) {
        assert.equal(applyCompactCampaign(state, { type: 'battle-started', id: 'bad', kind: 'commander' }, ctx).ok, false);
        state = play(state, { type: 'survey' });
    } else state = fight(state, 'commander');
    assert.equal(state.phase, 'compound');
    assert.equal(state.story!.ending, undefined);
    state = walk(state, state.operation!.alert === 'lockdown' ? 'bell' : 'exit');
    const out = play(state, { type: 'extract' });
    assert.equal(applyCompactCampaign(out, { type: 'extract' }, ctx).ok, false);
    return out;
}

test('fresh, skipped and veteran branches: dispositions, rematches, both entrances, optional intent, callbacks and all endings', () => {
    const endings = new Set<string>();
    let paths = 0;
    for (const disposition of COMPACT_DISPOSITIONS) for (const exchange of ['rematch', 'hear-out'] as const)
        for (const cover of ['cover', 'expose'] as const) for (const promise of ['protect-families', 'keep-evidence'] as const)
            for (const intent of ['trust', 'prepare-alone', undefined] as const) {
                let state = emptyCompactCampaign();
                const cameo = paths % 3 === 0 ? 'seal' : paths % 3 === 1 ? 'name' : undefined;
                const freshman = !!cameo;
                if (cameo) state = play(state, { type: 'cameo', impression: cameo }, { level: 1 });
                state = play(state, { type: 'begin' }, { level: freshman ? 15 : 100 });
                assert.equal(state.impression, cameo);
                state = fight(state, 'rival', false, 59);
                assert.equal(state.phase, 'rival');
                state = fight(state, 'rival', true, 59);
                assert.equal(state.phase, 'choice');
                state = play(state, { type: 'choose', disposition });
                assert.equal(applyCompactCampaign(state, { type: 'choose', disposition: 'turn' }, ctx).ok, false);
                for (const chapter of COMPACT_CHAPTERS.slice(1)) {
                    assert.equal(state.phase, 'chapter-end');
                    assert.equal(applyCompactCampaign(state, { type: 'continue-story' }, { ...ctx, level: chapter - 1 }).ok, false);
                    state = play(state, { type: 'continue-story' }, { level: freshman ? chapter : 100 });
                    assert.deepEqual(state.clues, {});
                    assert.equal(state.story!.chapter, chapter);
                    state = play(state, { type: 'read-chapter' });
                    assert.equal(applyCompactCampaign(state, { type: 'read-chapter' }, ctx).ok, false);
                    if (chapter === 35) {
                        state = play(state, { type: 'story-decision', choice: exchange }, { sector: 60 });
                        if (exchange === 'rematch') state = fight(state, 'rival', true, 60);
                        assert.equal(state.encounter, undefined);
                        continue;
                    }
                    if (chapter === 75) { state = play(state, { type: 'story-decision', choice: promise }); continue; }
                    if (chapter === 85 && intent) state = play(state, { type: 'story-decision', choice: intent });
                    if (chapter !== 100) for (const role of compactStoryRoles(chapter)) {
                        if (state.clues[role]) continue;
                        const leads = compactStoryLeads(state).filter(lead => lead.role === role);
                        assert.equal(leads.length, 2);
                        const choice = leads[paths % 2]!;
                        state = play(state, { type: 'inspect', leadId: choice.id }, { sector: choice.sector });
                        assert.equal(applyCompactCampaign(state, { type: 'inspect', leadId: choice.id }, { ...ctx, sector: choice.sector }).ok, false);
                    }
                    if (chapter === 50) {
                        state = clear(state, compactPersonalService(state));
                        if (disposition === 'turn') assert.equal(state.story!.favorSpent, true);
                        if (disposition === 'release' && exchange === 'rematch') assert.equal(state.story!.releaseHelp, true);
                        state = play(state, { type: 'story-decision', choice: cover });
                    }
                    if (chapter === 85 || chapter === 100) {
                        const available = cover === 'cover' && promise === 'protect-families';
                        assert.equal(compactPersonalService(state), available);
                        if (!available) assert.equal(applyCompactCampaign(state, { type: 'breach', route: 'service' }, ctx).ok, false);
                        state = clear(state, available && chapter === 100);
                    }
                }
                assert.equal(applyCompactWorld(state, { type: 'world-brief' }, emptyCompactCycle(47), ctx).ok, false);
                state = play(state, { type: 'continue-story' });
                assert.equal(state.phase, 'complete');
                assert.deepEqual(state.story!.completed, COMPACT_CHAPTERS);
                assert.equal(state.story!.intent, intent);
                assert.ok(state.story!.ending);
                assert.equal(applyCompactCampaign(state, { type: 'continue-story' }, ctx).ok, false);
                endings.add(state.story!.ending!);
                paths++;
            }
    assert.deepEqual([...endings].sort(), ['ally', 'enemy', 'truce']);
    assert.equal(paths, 72);
    for (const chapter of COMPACT_CHAPTERS) assert.ok(COMPACT_STORY[chapter].returnLine.length);
});

test('each authored map: playable collision, distinct silhouettes and guaranteed fallback from both entries in every alert', () => {
    const maps = new Set<string>();
    assert.equal(NPC_ACCOUNT_SLUGS.length, 30);
    assert.ok(!NPC_ACCOUNT_SLUGS.includes('compact-ritsu'));
    for (const clan of COMPACT_CLANS) {
        const def = COMPACT_HIDEOUTS[clan];
        const existing = NPC_CLANS.find(c => c.name === def.existingClan)!;
        assert.equal(existing.founder, def.commanderId);
        assert.ok(existing.officers.includes(def.operative.toLowerCase()));
        assert.ok(existing.members.includes(def.patrol.toLowerCase()));
        const floor = compactFloor(clan), anchors = compactAnchors(clan);
        maps.add(floor.tiles.map(t => t.kind === 'wall' ? '.' : 'o').join(''));
        const features = compactFeatures(clan);
        assert.ok(features.length);
        for (const entry of COMPACT_ROUTES) for (const alert of ['quiet', 'suspicious', 'lockdown'] as const) {
            const run = { ...createCompactRun('test', clan, entry), alert, guarded: true as const };
            const positions = [...Object.values(anchors), ...compactPatrolLane(def.seed, clan)];
            for (const pos of positions) assert.ok(compactWalkable({ ...run, pos }, pos));
            for (const prop of features) for (const cell of prop.cells) assert.ok(!compactWalkable(run, cell));
            const approach = route(run, 'watch');
            assert.ok(approach);
            const passed = { ...run, signalled: true, pos: anchors.watch };
            assert.ok(route(passed, 'commander'));
            const won = { ...passed, pos: anchors.commander, defeated: true };
            assert.ok(route(won, 'exit'));
            assert.ok(route(won, 'bell'));
            assert.ok(compactCanExtract({ ...won, pos: alert === 'lockdown' ? anchors.bell : anchors.exit }));
            assert.equal(compactCanExtract({ ...won, pos: anchors.exit }), alert !== 'lockdown');
            assert.equal(compactEncounterName('commander', run), def.commander);
        }
    }
    assert.equal(maps.size, 3);
});

test('review calendar: exact Monday edge, no extraction, counted support, fair tie, skipped reviews and stable ordering', () => {
    const at = compactCutoff(47);
    assert.equal(new Date(at).getUTCDay(), 1);
    assert.equal(compactCycleOf(at - 1), 47);
    assert.equal(compactCycleOf(at), 48);
    const empty = emptyCompactCycle(47);
    assert.equal(advanceCompactCycle(empty, at).ruler, 'caldera');
    const tied = { ...empty, qualifyingExtractions: 1 };
    assert.deepEqual(compactSuccessor(tied), { clan: 'iron', reason: 'stable-order' });
    const longest = { ...tied, lastRuled: { caldera: 47, iron: 45, census: 22 } };
    assert.deepEqual(compactSuccessor(longest), { clan: 'census', reason: 'longest-out' });
    assert.equal(advanceCompactCycle(longest, at - 1), longest);
    const after = advanceCompactCycle(longest, at);
    assert.equal(after.ruler, 'census');
    assert.equal(advanceCompactCycle(after, at), after);
    assert.deepEqual(compactSuccessor({ ...longest, support: { caldera: 0, iron: 2, census: 1 } }), { clan: 'iron', reason: 'more-support' });
    const gap = advanceCompactCycle(longest, at + COMPACT_WEEK_MS * 1000);
    assert.equal(gap.ruler, 'census');
    assert.equal(gap.reviews.length, 8);
    assert.equal(gap.reviews.at(-1)!.cycle, gap.cycle - 1);
});

test('world contacts, independent evidence, post-review outcomes, repeat practice and non-combat fallback', () => {
    for (const clan of COMPACT_CLANS) for (const disposition of [...COMPACT_DISPOSITIONS, undefined] as const) {
        const def = COMPACT_HIDEOUTS[clan];
        let state = veteran(), cycle = emptyCompactCycle(47, clan);
        function playWorld(command: CompactWorldCommand, sector = def.sector) {
            const result = applyCompactWorld(state, command, cycle, { ...ctx, sector });
            if (!result.ok) assert.fail(result.error);
            state = structuredClone(result.state);
            if (result.updatedCycle) cycle = result.updatedCycle;
        }
        playWorld({ type: 'world-brief' });
        assert.equal(applyCompactWorld(state, { type: 'world-decide', disposition: 'turn' }, cycle, ctx).ok, false);
        if (disposition) {
            state = fight(state, 'operative', true, def.contactSector);
            assert.equal(state.world?.contact, 'pending');
            assert.equal(applyCompactWorld(state, { type: 'world-breach', route: 'front' }, cycle, ctx).ok, false);
            playWorld({ type: 'world-decide', disposition });
            assert.equal(applyCompactWorld(state, { type: 'world-decide', disposition }, cycle, ctx).ok, false);
        }
        for (const role of ['who', 'where', 'access'] as const) {
            const sources = compactWorldLeads(clan).filter(lead => lead.role === role);
            assert.equal(sources.length, 2);
            if (state.world?.clues[role]) continue;
            const lead = sources[disposition ? 0 : 1]!;
            playWorld({ type: 'world-inspect', leadId: lead.id }, lead.sector);
            assert.equal(applyCompactWorld(state, { type: 'world-inspect', leadId: lead.id }, cycle, { ...ctx, sector: lead.sector }).ok, false);
        }
        assert.ok(compactWorldReady(state.world));
        const service = disposition === 'turn' || !disposition;
        assert.equal(compactWorldService(state.world), service);
        playWorld({ type: 'world-breach', route: service ? 'service' : 'front' });
        if (disposition === 'turn') assert.equal(compactWorldService(state.world), false);
        if (disposition === 'release') assert.equal(state.operation!.signalled, true);
        if (!compactPassageOpen(state.operation!)) {
            state = fight(walk(state, 'watch'), 'patrol');
            assert.equal(state.operation!.alert, 'lockdown');
        }
        state = fight(walk(state, 'commander'), 'commander');
        assert.equal(applyCompactCampaign(state, { type: 'extract' }, ctx).ok, false);
        if (state.operation!.alert === 'lockdown') {
            state = fight(walk(state, 'exit'), 'pursuit', false);
            assert.ok(!state.operation!.defeated);
            assert.equal(state.world?.receipt, undefined);
            state = fight(state, 'commander');
            state = walk(state, 'bell');
        } else state = walk(state, 'exit');
        const before = state;
        assert.equal(applyCompactWorld(state, { type: 'world-extract', support: clan }, cycle, ctx).ok, false);
        playWorld({ type: 'world-extract', support: 'undermine' });
        assert.equal(state.world!.receipt?.counted, true);
        assert.equal(cycle.qualifyingExtractions, 1);
        assert.equal(state.story?.ending, 'truce');
        assert.equal(applyCompactWorld(state, { type: 'world-extract', support: 'undermine' }, cycle, ctx).ok, false);
        const practice = applyCompactWorld({ ...before, world: state.world }, { type: 'world-extract', support: 'undermine' }, cycle, ctx);
        assert.ok(practice.ok && practice.state.world?.receipt?.reason === 'already-counted' && !practice.updatedCycle);
        const next = advanceCompactCycle(cycle, compactCutoff(47));
        const stale = applyCompactWorld(before, { type: 'world-extract', support: 'undermine' }, next, { ...ctx, now: compactCutoff(47) });
        assert.ok(stale.ok && stale.state.world?.receipt?.reason === 'after-cutoff' && !stale.updatedCycle);
        if (stale.ok) {
            const renewed = applyCompactWorld(stale.state, { type: 'world-brief' }, next, { ...ctx, now: compactCutoff(47) });
            assert.ok(renewed.ok && renewed.state.world?.ruler === next.ruler);
            assert.deepEqual(renewed.state.world?.clues, {});
            assert.deepEqual(renewed.state.story, state.story);
        }
    }
});

test('veterans learn who Mina is and make the mill promise before the guide is taken, on either report path', () => {
    const gate = COMPACT_GATE_SCENE.map(line => line.text).join(' ');
    assert.match(gate, /mother. Mina/);
    assert.match(gate, /listed her as dead/);
    for (const cover of ['cover', 'expose'] as const) {
        const story = { chapter: 65 as const, completed: [], dossier: [], cover };
        const report = compactConclusion(50, story).map(line => line.text).join(' ');
        assert.match(report, /Mina/);
        const terms = compactConclusion(65, story).map(line => line.text).join(' ');
        assert.match(terms, /carter.*signed page.*guide.*every door.*old mill.*I promise/);
    }
});
