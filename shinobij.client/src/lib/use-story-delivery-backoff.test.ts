import { test } from 'node:test';
import assert from 'node:assert/strict';
import { storyReportRetryDelay } from './use-story-delivery';

test('a refused story report backs off instead of retrying every 6 s forever', () => {
    assert.equal(storyReportRetryDelay(1), 6_000, 'the first retry is as quick as before');
    assert.equal(storyReportRetryDelay(2), 12_000);
    assert.equal(storyReportRetryDelay(3), 24_000);
    assert.equal(storyReportRetryDelay(8), 600_000, 'capped at 10 minutes');
    assert.equal(storyReportRetryDelay(500), 600_000);
});
