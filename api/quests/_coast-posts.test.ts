import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { coastSitesInSector } from '../../shared/coast-world.js';
import { QUEST_LINE_CATALOGUE as catalogue } from './_catalog.js';
import { coastFightSite, coastQuestPresence } from './_coast-presence.js';
import { coastResidents } from './_coast-residents.js';
import { cinderholdWorldModel } from '../../shared/cinderhold-world-models.js';
import { coastLeaders } from './_coast-leaders.js';
import { parseQuestLines } from './_record.js';

const completed = (...ids: string[]) => Object.fromEntries(ids.map(id => {
    const line = catalogue.lines[id];
    return [id, { at: 1, marks: line.marks, opensRegion: line.rewards.opensRegion, unlocks: line.rewards.unlocks }];
}));
const atFight = (id: string, who: string) => {
    const stage = catalogue.lines[id].stages.findIndex(stage => stage.kind === 'boss' && catalogue.fights[stage.fightId].castId === who);
    assert.ok(stage >= 0);
    return { stage, at: 1 };
};
const record = parseQuestLines({ done: completed(...Object.keys(catalogue.lines)) });
const people = coastResidents({ catalogue }, record);
const leaders = coastLeaders(record, people);

test('five field leaders have real, distinct costumes and never replace the broker', () => {
    assert.deepEqual(leaders.map(p => [p.sector, p.name]), [[104, 'Yorito'], [101, 'Kanetsu'], [109, 'Yobane'], [116, 'Sumiha'], [119, 'Nokiba']]);
    const models = leaders.map(p => cinderholdWorldModel(p.standing.slice('cinderhold-'.length), p.portrait));
    assert.ok(models.every(model => model?.version));
    assert.equal(new Set(models.map(model => model?.assetId)).size, 5);
    const fresh = coastLeaders(parseQuestLines({}), people);
    assert.equal(fresh.length, 4);
    assert.ok(!fresh.some(p => p.sector === 104));
    for (const leader of leaders) {
        const root = resolve('shinobij.client/public');
        assert.ok(existsSync(resolve(root, leader.portrait.slice(1))));
        assert.ok(existsSync(resolve(root, 'world-figures/v1/' + leader.standing + '.webp')));
        assert.ok(!people.some(p => p.sector === leader.sector && p.tile === leader.tile));
        assert.ok(!leader.brief.toLowerCase().includes(leader.standing.replace('cinderhold-', '')));
        assert.ok(coastSitesInSector(leader.sector).some(site => site.id === leader.site && site.role === 'Faction hideout'));
        assert.ok(leader.brief.split(/\s+/).length <= 55);
        assert.notEqual(leader.brief, fresh.find(p => p.id === leader.id)?.brief);
    }
});

test('the same opponent has one body and both active quest actions, including either order of completion', () => {
    for (const [cast, site, ids] of [
        ['roll-keeper', 'briarwood-counter-124', ['uncounted-2', 'folded-cut-2']],
        ['seizure-captain', 'brackwater-checkpoint-118', ['folded-cut-1', 'folded-cut-3']],
    ] as const) {
        for (const remaining of [[...ids], [ids[0]], [ids[1]]]) {
            const active = Object.fromEntries(remaining.map(id => [id, atFight(id, cast)]));
            const record = parseQuestLines({ active });
            const result = coastQuestPresence({ catalogue }, record, remaining.map(id => ({ id, state: 'active' })));
            const fights = result.figures.filter(p => p.boss);
            assert.equal(fights.length, 1);
            assert.equal(fights[0].site, site);
            assert.deepEqual(fights[0].questIds, remaining);
            assert.equal(result.marks.length, 1);
            assert.deepEqual(result.marks[0].questIds, remaining);
        }
    }
    for (const [sector, site] of [[104, 'saltstair-fish-104'], [116, 'brackwater-dock-116'], [119, 'brackwater-tracks-119'], [150, 'hushcrown-fort-150']] as const) {
        assert.equal(coastFightSite(sector)?.id, site);
    }
});
