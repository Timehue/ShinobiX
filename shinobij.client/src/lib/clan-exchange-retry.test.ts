import assert from 'node:assert/strict';
import {afterEach, beforeEach, test} from 'node:test';
import {postClanExchangePurchase, postClanUpgradePurchase} from './player-api';
import {noteServerTime, resetServerClock} from './server-clock';

const originalFetch = globalThis.fetch;
const originalAlert = globalThis.alert;
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
beforeEach(() => {
    const entries = new Map<string, string>();
    Object.defineProperty(globalThis, 'sessionStorage', {configurable:true, value:{getItem:(key:string)=>entries.get(key) ?? null, setItem:(key:string,value:string)=>entries.set(key,value), removeItem:(key:string)=>entries.delete(key)}});
    globalThis.alert = () => undefined;
});
afterEach(() => {
    resetServerClock();
    globalThis.fetch = originalFetch;
    globalThis.alert = originalAlert;
    if (originalStorage) Object.defineProperty(globalThis, 'sessionStorage', originalStorage);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
});
const success = (name = 'Retry', id = 'warSupplyGrant') => new Response(JSON.stringify({ok:true, character:{name}, item:{id}, purchaseCount:1, remaining:1, _saveVersion:2}), {status:200});

test('a lost Exchange response retains its intent; a later genuine purchase gets a new one', async () => {
    const requests: Array<Record<string,unknown>> = [];
    globalThis.fetch = async (_url, init) => {
        requests.push(JSON.parse(String(init?.body)) as Record<string,unknown>);
        if (requests.length === 1) throw new Error('response lost');
        return success();
    };
    assert.equal(await postClanExchangePurchase('Retry','Retry Clan','warSupplyGrant'),null);
    assert(await postClanExchangePurchase('Retry','Retry Clan','warSupplyGrant'));
    assert(await postClanExchangePurchase('Retry','Retry Clan','warSupplyGrant'));
    assert.match(String(requests[0].requestId), /^cex-\d{13}-[a-f0-9]{32}$/);
    assert.equal(requests[1].requestId,requests[0].requestId);
    assert.notEqual(requests[2].requestId,requests[0].requestId);
});

test('ambiguous malformed success keeps the same treasury intent on retry', async () => {
    const ids: unknown[]=[];
    globalThis.fetch=async (_url,init)=>{
        ids.push((JSON.parse(String(init?.body)) as Record<string,unknown>).requestId);
        return ids.length===1 ? new Response('{}',{status:200}) : success('Malformed');
    };
    assert.equal(await postClanExchangePurchase('Malformed','Retry Clan','warSupplyGrant'),null);
    assert(await postClanExchangePurchase('Malformed','Retry Clan','warSupplyGrant'));
    assert.equal(typeof ids[0],'string');
    assert.equal(ids[0],ids[1]);
});

test('personal-only Exchange purchases keep their existing request shape', async () => {
    let request: Record<string,unknown>={};
    globalThis.fetch=async (_url,init)=>{request=JSON.parse(String(init?.body)) as Record<string,unknown>;return success('Personal','smallRyoPouch');};
    assert(await postClanExchangePurchase('Personal','Retry Clan','smallRyoPouch'));
    assert.deepEqual(request,{playerName:'Personal',clan:'Retry Clan',itemId:'smallRyoPouch'});
});

test('Exchange uses the established server clock when the player clock is ahead',async()=>{
    const serverStamp=Date.now()-180_000;
    noteServerTime(serverStamp);
    let id='';
    globalThis.fetch=async(_url,init)=>{id=JSON.parse(String(init?.body)).requestId;return success('Clock');};
    assert(await postClanExchangePurchase('Clock','Retry Clan','warSupplyGrant'));
    assert(Math.abs(Number(id.split('-')[1])-serverStamp)<1000);
});


test('the treasury retry belongs to the same buyer and grant until the full receipt arrives', async () => {
    const ids: string[] = [];
    const paid = { ok: true, character: { name: 'River' }, item: { id: 'warSupplyGrant' }, purchaseCount: 1, remaining: 2, _saveVersion: 4 };
    const mismatches = [
        { ok: 'yes' }, { character: { name: 'Else' } }, { _saveVersion: 0 }, { _saveVersion: undefined },
        { item: { id: 'greaterWarSupplyGrant' } }, { item: undefined }, { purchaseCount: 0 }, { remaining: -1 },
    ];
    const signals: Array<AbortSignal | null | undefined> = [];
    globalThis.fetch = async (_url, init) => {
        signals.push(init?.signal);
        ids.push(JSON.parse(String(init?.body)).requestId);
        return Response.json({ ...paid, ...mismatches[ids.length - 1] });
    };
    const buy = () => postClanExchangePurchase('River', 'Retry Clan', 'warSupplyGrant');
    for (const mismatch of mismatches) assert.equal(await buy(), null, JSON.stringify(mismatch));
    assert.equal((await buy())?.remaining, 2);
    assert.equal(new Set(ids).size, 1);
    assert.ok(ids[0]);
    assert.ok(await buy());
    assert.notEqual(ids.at(-1), ids[0]);
    assert.ok(signals.every(signal => signal instanceof AbortSignal));
    assert.equal(new Set(signals).size, signals.length);
});

test('a clan upgrade acknowledges only the next rank and a nonnegative treasury', async () => {
    const confirmed = { upgrades: { warRoom: 2 }, treasury: { ryo: 0, warSupply: 4 } };
    const responses = [
        { upgrades: { warRoom: 1 } }, { treasury: { ryo: -1, warSupply: 4 } },
        { treasury: { ryo: 8, warSupply: -1 } }, { treasury: { ryo: 0 } }, {},
    ];
    const requests: RequestInit[] = [];
    globalThis.fetch = async (_url, init) => {
        requests.push(init!);
        return Response.json({ ok: true, ...confirmed, ...responses.shift() });
    };
    const upgrade = () => postClanUpgradePurchase('River', 'Retry Clan', 'warRoom', 1);
    while (responses.length > 1) assert.equal(await upgrade(), null);
    assert.deepEqual(await upgrade(), confirmed);
    for (const req of requests) {
        assert.deepEqual(JSON.parse(String(req.body)), { playerName: 'River', clan: 'Retry Clan', upgradeKey: 'warRoom', expectedLevel: 1 });
        assert.ok(req.signal instanceof AbortSignal);
    }
});

test('a damaged gear reveal does not hide a paid cache or break the item dialog', async () => {
    const receipt = { ok: true, character: { name: 'Reed' }, _saveVersion: 8, item: { id: 'armorCache' }, purchaseCount: 1, remaining: 0 };
    const reveal = { kind: 'item', itemId: 'reed-vest', name: 'Reed Vest', rarity: 'rare', slot: 'body' };
    for (const damage of [{ rarity: 4 }, { itemId: '' }, { name: {} }, { slot: null }, { kind: 'other' }, {}]) {
        globalThis.fetch = async () => Response.json({ ...receipt, reveal: { ...reveal, ...damage } });
        const paid = await postClanExchangePurchase('Reed', 'Retry Clan', 'armorCache');
        assert.equal(paid?._saveVersion, 8);
        assert.deepEqual(paid?.reveal, Object.keys(damage).length ? undefined : reveal);
    }
});
