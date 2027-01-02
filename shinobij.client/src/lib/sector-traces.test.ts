import test from 'node:test';
import assert from 'node:assert/strict';
import { applyTraceChange, fetchSectorTraces, hasPendingShrineOffering, leaveTrailSign, offerAtShrine, sparkTrailSign } from './sector-traces';

const sign = { id: 'east', name: 'Reed', tile: 25, text: 'Turn east.', at: 123, sparks: 1 };
const shrine = {
    id: 'heartwood', name: 'Heartwood Shrine', theme: 'village', region: 'Grove', lore: 'A grove.', blessing: 'Rest',
    tier: 1, total: 25_000, weekTotal: 250, topWeek: [{ name: 'Reed', amount: 250 }], lastWeek: null,
};
const valid = { ok: true, sector: 15, footfallToday: 1, signs: [sign], mySparked: ['east'], shrine };

test('a trace read needs the requested sector, readable trail signs and a usable shrine meter', async t => {
    let response: object = valid;
    t.mock.method(globalThis, 'fetch', async () => Response.json(response));
    for (const patch of [
        { sector: 4 }, { signs: {} }, { signs: [null] }, { signs: [{ ...sign, text: {} }] },
        { mySparked: 1 }, { footfallToday: -1 }, { shrine: { ...shrine, tier: 12 } },
        { shrine: { ...shrine, lastWeek: { topWeek: [null] } } }, { shrine: { ...shrine, id: 'tide' } },
    ]) {
        response = { ...valid, ...patch };
        assert.equal(await fetchSectorTraces(15, 'Reed'), null, JSON.stringify(patch));
    }
    response = valid;
    assert.deepEqual(await fetchSectorTraces(15, 'Reed'), valid);
    response = { ...valid, sector: 2, shrine: undefined };
    assert.equal((await fetchSectorTraces(2, 'Reed'))?.signs[0].text, sign.text);
});

test('an invalid shrine meter leaves the original offering available to confirm', async t => {
    const sent: string[] = [];
    const offer = ['PineQA', 'heartwood', 250] as const;
    t.mock.method(globalThis, 'fetch', async (_url: unknown, init: RequestInit) => {
        sent.push(JSON.parse(String(init.body)).requestId);
        return Response.json({ ok: true, shrine: sent.length === 1 ? { ...shrine, tier: -1 } : shrine, ryo: 0, _saveVersion: 7 });
    });
    assert.equal((await offerAtShrine(...offer)).ok, false);
    assert.ok(hasPendingShrineOffering(...offer));
    assert.equal((await offerAtShrine(...offer)).ok, true);
    assert.equal(sent[1], sent[0]);
    assert.equal(hasPendingShrineOffering(...offer), false);
});

test('a trail sign or spark is shown only after the server returns a usable result', async t => {
    let response: object = { ok: true, signs: [null], sparks: {} };
    t.mock.method(globalThis, 'fetch', async () => Response.json(response));
    const leave = () => leaveTrailSign('Pine', 15, 25, sign.text);
    const spark = () => sparkTrailSign('Pine', 15, 'east');
    assert.equal((await leave()).ok, false);
    assert.equal((await spark()).ok, false);
    response = { ok: true, signs: [sign], sparks: 2 };
    assert.deepEqual(await leave(), { ok: true, signs: [sign] });
    assert.deepEqual(await spark(), { ok: true, sparks: 2 });
});

test('receipts from the same visit keep independent actions and never move the meter or sign backwards', () => {
    const start = { ...valid, shrine: { ...shrine, theme: 'village' as const }, mySparked: [] };
    const spark = { sparkId: 'east', sparks: 4 };
    const payment = { shrine: { ...start.shrine, total: 26_000 } };
    const updated = applyTraceChange(applyTraceChange(start, spark), payment);
    assert.deepEqual(updated, applyTraceChange(applyTraceChange(start, payment), spark));
    assert.deepEqual(applyTraceChange(updated, { ...spark, sparks: 3 }), updated);
    assert.equal(applyTraceChange(updated, { shrine: start.shrine }), updated);
    const mine = { ...sign, id: 'west', name: 'Pine', at: 200, text: 'Turn west' };
    const signed = applyTraceChange(updated, { playerName: 'Pine', signs: [mine, sign] });
    assert.deepEqual(signed.mySparked, ['east']);
    assert.equal(signed.signs[1].sparks, 4);
    assert.equal(signed.shrine?.total, 26_000);
    assert.equal(applyTraceChange(signed, { playerName: 'Pine', signs: [{ ...mine, at: 190 }, sign] }), signed);
    assert.equal(sign.sparks, 1);
});
