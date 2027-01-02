import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { MERCHANT_VILLAGES } from './merchant-run.js';
import { WORLD_EVENT_DAYS, worldEventDue, worldEventOutlook, worldEventStarts } from './world-event-calendar.js';

const HOUR = 3_600_000, DAY = 24 * HOUR;
const FIRST = 20_800;

describe('the world event calendar', () => {
    it('gives each of the five events one day in five, in turn', () => {
        const kinds = Array.from({ length: 10 }, (_, index) => worldEventStarts(FIRST + index)[0]!.kind);
        assert.equal(new Set(kinds.slice(0, 5)).size, 5);
        assert.deepEqual(kinds.slice(0, 5), kinds.slice(5));
    });

    it('never has two starts open at once, and numbers them in order', () => {
        const starts = Array.from({ length: 60 }, (_, index) => worldEventStarts(FIRST + index)).flat();
        for (const [index, start] of starts.entries()) {
            const next = starts[index + 1];
            assert.ok(start.at < start.until);
            if (start.endsAt !== null) assert.ok(start.until < start.endsAt);
            if (!next) continue;
            assert.ok(next.slot > start.slot);
            assert.ok(start.until <= next.at && (start.endsAt ?? 0) <= next.at);
        }
    });

    it('is due from its hour until its window closes', () => {
        const day = FIRST + WORLD_EVENT_DAYS.findIndex((entry) => entry.kind === 'surge') - (FIRST % 5) + 5;
        const [first, ...rest] = worldEventStarts(day);
        assert.equal(rest.length, 0, 'once a day');
        assert.equal(first!.at, day * DAY, 'at midnight UTC, the evening in the United States');
        assert.equal(first!.kind, 'surge');
        assert.equal(worldEventDue(first!.at)?.slot, first!.slot);
        assert.equal(worldEventDue(first!.until - 1)?.slot, first!.slot);
        assert.equal(worldEventDue(first!.until), null);
    });

    it('sends every village out six times over the messenger\'s twelve pairings', () => {
        const pairs = Array.from({ length: 60 }, (_, index) => worldEventStarts(FIRST + index)).flat().flatMap((start) => start.villages ?? []);
        assert.equal(pairs.length, 12);
        assert.equal(new Set(pairs.map((pair) => `${pair.defend}>${pair.raid}`)).size, 12);
        for (const village of MERCHANT_VILLAGES) assert.equal(pairs.filter((pair) => pair.defend === village || pair.raid === village).length, 6);
    });

    it('says what is on today and what is next', () => {
        const day = FIRST - (FIRST % 5) + 5 + WORLD_EVENT_DAYS.findIndex((entry) => entry.kind === 'migration');
        const { today, tomorrow } = worldEventOutlook(day * DAY + HOUR);
        assert.equal(today, 'migration');
        assert.deepEqual([tomorrow.kind, tomorrow.at], ['holdout', (day + 1) * DAY]);
    });
});
