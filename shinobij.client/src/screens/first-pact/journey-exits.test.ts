import { strict as assert } from 'node:assert';
import { it } from 'node:test';
import { journeyArea, journeyAreas } from '../../../../shared/first-pact-journey-world';
import { exitTracks, frontierOpening } from './journey-exits';

const doors = [...journeyAreas()].flatMap(area => area.sites.filter(site => site.kind === 'door' && site.target)
    .map(site => ({ area, site, to: journeyArea(site.target!.area)! })));

it('a town door onto a main road gets no built opening and no second footpath', () => {
    const roads = doors.filter(({ area, to }) => !area.frontier && to.frontier && to.kind === 'road');
    assert.ok(roads.length > 0);
    for (const { area, site } of roads) {
        assert.equal(frontierOpening(area, site), null, area.id + '/' + site.id);
        assert.deepEqual(exitTracks({ ...area, sites: [site] }, true, () => true), [], area.id + '/' + site.id);
    }
});

it('every other way from an older place onto the frontier still has its opening', () => {
    const byways = doors.filter(({ area, to }) => !area.frontier && to.frontier && to.kind !== 'road');
    assert.ok(byways.length > 0);
    for (const { area, site } of byways) assert.ok(frontierOpening(area, site), area.id + '/' + site.id);
    assert.ok(byways.some(({ area, site }) => exitTracks({ ...area, sites: [site] }, true, () => true).length), 'a footpath is worn to a byway');
});

it('nothing inside the frontier, and no way between older places, gets one', () => {
    for (const { area, site, to } of doors) if (area.frontier || !to.frontier) assert.equal(frontierOpening(area, site), null, area.id + '/' + site.id);
});
