import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { COAST_JOBS } from '../../shared/coast-work.js';
import { COAST_RESOURCE_NODES } from '../../shared/coast-resource-nodes.js';
import { coastExits, coastLayout, coastSitesInSector, OPEN_COAST_SECTOR_IDS } from '../../shared/coast-world.js';
import { coastActorMask } from '../../api/coast/_actor-mask.js';
import { coastPatrolsIn } from '../../api/coast/_patrols.js';
import coastArt from '../../shared/coast-art.json' with { type: 'json' };
import { coastDoorSign, coastPosts } from '../src/screens/world-map/coast-posts.js';
import { patrolCircuit } from '../src/screens/world-map/coast-grid.js';
import { coastMarkAdvice } from '../src/lib/coast-mark-advice.js';
import { chooseNpcLooks } from '../src/lib/npc-looks.js';
import type { CoastSector, QuestLinesList } from '../src/lib/quest-lines-api.js';
import { QUEST_LINE_CATALOGUE as catalogue } from '../../api/quests/_catalog.js';
import { coastQuestPresence } from '../../api/quests/_coast-presence.js';
import { coastResidents } from '../../api/quests/_coast-residents.js';
import { coastLeaders } from '../../api/quests/_coast-leaders.js';
import { parseQuestLines } from '../../api/quests/_record.js';
import { questLineClientViews } from '../../api/quests/_views.js';

const completed = (...ids: string[]) => Object.fromEntries(ids.map(id => {
    const line = catalogue.lines[id];
    return [id, { at: 1, marks: line.marks, opensRegion: line.rewards.opensRegion, unlocks: line.rewards.unlocks }];
}));
const record = parseQuestLines({ done: completed(...Object.keys(catalogue.lines)) });
const people = coastResidents({ catalogue }, record);
const leaders = coastLeaders(record, people);

test('eight shifts of Coast patrols, workers and keepers have distinct standing art', () => {
    const fingerprints = new Map<string, string>();
    function fallback(kind: string) {
        if (!fingerprints.has(kind)) {
            const contents = readFileSync(new URL('../public/world-figures/v1/' + kind + '.webp', import.meta.url));
            fingerprints.set(kind, createHash('sha256').update(contents).digest('hex'));
        }
        return fingerprints.get(kind);
    }
    const keepers = coastQuestPresence({ catalogue }, record, []).figures;
    for (const sector of OPEN_COAST_SECTOR_IDS) {
        const shift = [
            ...leaders.filter(p => p.sector === sector).map(p => ({ id: p.id, kind: p.standing, priority: 0 })),
            ...keepers.filter(p => p.sector === sector).map(p => ({ id: p.label, kind: p.model, priority: 1 })),
            ...people.filter(p => p.sector === sector && !COAST_JOBS.some(j => j.resident === p.label))
                .map(p => ({ id: p.label, kind: p.model, priority: 2 })),
            ...COAST_JOBS.filter(j => j.steps[0].sector === sector).map(j => ({ id: j.id, kind: j.model, priority: 2 })),
        ];
        for (let day = 0; day < 8; day++) {
            const patrols = coastPatrolsIn(sector, Date.UTC(2026, 11, 1 + day));
            const cast = [...shift, ...patrols.map(p => ({ id: p.id, kind: p.kind.model, priority: 4 }))];
            const looks = chooseNpcLooks(cast);
            const bodies = new Set([...looks.values()].map(fallback));
            assert.equal(bodies.size, cast.length, 'duplicate pose in sector ' + sector + ' on shift ' + day);
        }
    }
    assert.equal([...fingerprints.keys()].filter(id => id.startsWith('coast-')).length, 10);
});

test('all 50 Coast fields reserve exits, approaches, fieldwork, gathering tiles and separate paths for each shift', () => {
    assert.equal(OPEN_COAST_SECTOR_IDS.length, 50);
    const bosses = Object.values(catalogue.lines).flatMap(line => line.stages.flatMap((stage, i) => {
        if (stage.kind !== "boss") return [];
        const state = parseQuestLines({ active: { [line.id]: { stage: i, at: 1 } } });
        return coastQuestPresence({ catalogue }, state, [{ id: line.id, state: 'active' }]).figures.filter(f => f.boss);
    }));
    const keepers = coastQuestPresence({ catalogue }, record, []).figures;
    const special = coastResidents({ catalogue }, parseQuestLines({ active: {
        'uncounted-3': { at: 1, stage: catalogue.lines['uncounted-3'].stages.findIndex(s => s.key === 'cairn') },
        'crossing-war-4': { at: 1, stage: catalogue.lines['crossing-war-4'].stages.findIndex(s => s.key === 'sentry') },
    } })).filter(p => p.sector === 137 || p.sector === 140);
    assert.equal(special.length, 5);
    for (const sector of OPEN_COAST_SECTOR_IDS) {
        const layout = { ...coastLayout(sector), foreground: (coastArt.floors as Record<string, Pick<CoastSector, "foreground">>)[sector]?.foreground, exits: coastExits(sector), actorMask: coastActorMask(sector), sites: coastSitesInSector(sector),
            resources: COAST_RESOURCE_NODES.filter(n => n.sector === sector) } as unknown as CoastSector;
        const priority = [...keepers, ...bosses].filter(f => f.sector === sector);
        const figures = [...new Map(priority.map(f => [f.label, f])).values()];
        const cast = [...people, ...special].filter(p => p.sector === sector && sector !== 105 && !COAST_JOBS.some(job => job.resident === p.label));
        const arrivals = new Set([...layout.sites.map(s => s.approach), ...layout.exits.map(e => e.tile),
            ...layout.resources!.flatMap(n => [n.target, n.approach]), ...COAST_JOBS.flatMap(j => j.steps.filter(s => s.sector === sector).map(s => s.tile))]);
        const posts = coastPosts(sector, layout, { level: 100, boat: true, region: 5, figures, people: cast, leaders }, COAST_JOBS, {});
        if (sector === 101) {
            for (const tile of [102, 113, 114, 125, 126]) arrivals.add(tile);
            const urabe = [...posts].find(([name]) => name.startsWith('Urabe,'))?.[1];
            assert.deepEqual([...new Set(urabe?.round)], [103, 115], 'Urabe walks beside the net rack');
            const forge = [...posts].filter(([name]) => name.startsWith('An Iron Sovereigns '));
            assert.deepEqual(forge.map(([, post]) => post.tile).sort((a, b) => a - b), [78, 128]);
        }
        const count = figures.length + cast.length + leaders.filter(p => p.sector === sector).length + COAST_JOBS.filter(j => j.steps[0].sector === sector).length;
        assert.equal(posts.size, count, 'complete field cast at ' + sector);
        const used = new Set<number>();
        for (const [id, p] of posts) {
            if (p.round) {
                const { frames } = patrolCircuit(p.tile, p.round);
                assert.equal(frames[0][1], frames.at(-1)![1], id + ' returns to its own post');
                let still = 0;
                // The end and start of adjacent rounds can be one long pause.
                for (let loop = 0; loop < 2; loop++) {
                    for (let i = 1; i < frames.length; i++) {
                        const [time, tile] = frames[i], [previous, from] = frames[i - 1];
                        still = tile === from ? still + time - previous : 0;
                        assert.ok(still <= 6000, id + ' rests for ' + still + 'ms');
                    }
                }
            }
            for (const tile of new Set(p.round ?? [p.tile])) {
                assert.ok(!arrivals.has(tile) && !used.has(tile), id + ' blocks tile ' + tile + ' at ' + sector);
                assert.equal(layout.actorMask![Math.floor(tile / 12)][tile % 12], '.');
                for (const site of layout.sites.filter(site => site.floors?.length)) {
                    const sign = coastDoorSign(layout, site);
                    const y = Math.floor(tile / 12) + .5;
                    assert.ok(Math.abs(tile % 12 + .5 - sign.x) >= sign.width || y <= sign.y - 1.2 || y >= sign.feet, id + " hidden by " + site.name);
                }
                used.add(tile);
            }
        }
    }
});

test('after Rime Lock Orito recommends reachable work that earns marks without a clan', () => {
    const done = completed('shuttered-boat', 'first-footing', 'crossing-war-1', 'crossing-war-2', 'crossing-war-3', 'crossing-war-4');
    const get = () => questLineClientViews({ catalogue }, parseQuestLines({ done }), { level: 100, inventory: [], itemStacks: [] }, { level: 100, inClan: false });
    const list = get();
    assert.equal(list.marks, 12);
    const advice = coastMarkAdvice(list as unknown as QuestLinesList);
    assert.ok(advice?.includes('16 marks') && advice.includes('12'));
    const job = list.lines.find(line => advice?.includes(line.title) && line.state === 'open');
    assert.ok(job && job.marks > 0);
    assert.ok(!job.id.startsWith('clan-gate'));
    Object.assign(done, completed('boatwright-tools-1', 'boatwright-tools-2', 'boatwright-tools-3'));
    assert.equal(get().lines.find(l => l.id === 'crossing-war-5')?.state, 'open');
    Object.assign(done, completed('crossing-war-5'));
    assert.equal(get().lines.find(l => l.id === 'the-unmoored')?.state, 'open');
});
