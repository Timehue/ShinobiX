import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyOfflineNotices } from './offline-notices';
import { heartbeatNoticeAckFields, noteHeartbeatDelivery, resetNoticeAckState } from './notice-ack';

// The heartbeat routes two server kinds elsewhere: exchange sales and tavern
// mentions are toasts in lib/heartbeat-notices.ts, not digest entries.
const HANDLED_BY_HEARTBEAT = new Set(['exchange-sale', 'tavern-mention']);

function kindsIn(path: string): Set<string> {
    const source = readFileSync(new URL(path, import.meta.url), 'utf8');
    const match = source.match(/export type OfflineNoticeKind = ([^;]+);/);
    assert.ok(match, `no OfflineNoticeKind in ${path}`);
    return new Set([...match[1].matchAll(/'([a-z-]+)'/g)].map((m) => m[1]));
}

test('every notice kind the server can queue has a client reader', () => {
    // A kind the server queues but no client parses used to be acknowledged
    // unread and dropped. This fails the build at the moment a new kind lands
    // on one side only.
    const server = kindsIn('../../../api/player/_offline-notices.ts');
    const client = kindsIn('./offline-notices.ts');
    const missing = [...server].filter((kind) => !client.has(kind) && !HANDLED_BY_HEARTBEAT.has(kind));
    assert.deepEqual(missing, [], `server notice kinds the client cannot show: ${missing.join(', ')}`);
    const stale = [...client].filter((kind) => !server.has(kind));
    assert.deepEqual(stale, [], `client notice kinds the server never sends: ${stale.join(', ')}`);
});

test('a notice the client cannot read is not acknowledged', () => {
    resetNoticeAckState();
    const known = { id: 'n1', kind: 'bounty-refunded', by: 'sleeper', sector: 0, at: 1, amount: 2500 };
    const unknown = { id: 'n2', kind: 'a-kind-from-the-future', at: 2 };
    noteHeartbeatDelivery({ pendingNotices: [known, unknown] });
    applyOfflineNotices([known, unknown], () => {});
    assert.deepEqual(heartbeatNoticeAckFields().ackNotices, ['n1'],
        'the unreadable notice stays queued on the server for a newer tab');
    resetNoticeAckState();
});
