import { test } from 'node:test';
import assert from 'node:assert/strict';
import { takeClanFirstGroup } from './_queue.js';
import type { WorldBossQueueTicket } from './_event.js';

/*
 * World Boss teams fill clanmates first (docs/clan-objectives-plan.md, Phase 2),
 * while staying anchored on the longest-waiting player so nobody waits longer.
 */
const t = (slug: string, clan: string, joinedAt: number): WorldBossQueueTicket =>
    ({ ticketId: `t-${slug}`, slug, name: slug, joinedAt, village: 'stormveil', clan });

test('the oldest ticket anchors a team that takes its clanmates before strangers', () => {
    const queue = [t('a', 'Azure', 1), t('x', 'Ember', 2), t('y', '', 3), t('b', 'azure', 4), t('c', 'Azure', 5)];
    const group = takeClanFirstGroup(queue);
    assert.deepEqual(group.map((m) => m.slug), ['a', 'b', 'c']);
    assert.deepEqual(queue.map((m) => m.slug), ['x', 'y'], 'strangers keep their order for the next team');
});

test('with too few clanmates the rest of the seats go in queue order', () => {
    const queue = [t('a', 'Azure', 1), t('x', 'Ember', 2), t('b', 'Azure', 3), t('y', 'Ember', 4)];
    assert.deepEqual(takeClanFirstGroup(queue).map((m) => m.slug), ['a', 'b', 'x']);
    assert.deepEqual(queue.map((m) => m.slug), ['y']);
});

test('a clanless anchor keeps plain first-come order', () => {
    const queue = [t('a', '', 1), t('x', 'Ember', 2), t('y', 'Ember', 3), t('z', 'Ember', 4)];
    assert.deepEqual(takeClanFirstGroup(queue).map((m) => m.slug), ['a', 'x', 'y']);
});

test('an empty queue yields an empty team', () => {
    assert.deepEqual(takeClanFirstGroup([]), []);
});
