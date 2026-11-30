import assert from 'node:assert/strict';
import { before, beforeEach, describe, it, type TestContext } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.ADMIN_PASSWORD = 'image-retire-test-admin';
delete process.env.IMAGE_LEGACY_HASH_WRITE;

type Storage = typeof import('./_storage.js');
type Retire = typeof import('./_image-retire.js');
type Images = Pick<typeof import('./images.js'), 'forgetImageLists' | 'scanCategoryIds' | 'buildManifestIds'>;
type Handler = (req: never, res: never) => Promise<unknown>;

let kv: Storage['kv'];
let retire: Retire;
let images: Images;
let adminHandler: Handler;
let imgHandler: Handler;

before(async () => {
    ({ kv } = await import('./_storage.js'));
    retire = await import('./_image-retire.js');
    images = await import('./images.js');
    adminHandler = (await import('./admin/image-store.js')).default as unknown as Handler;
    imgHandler = (await import('./img.js')).default as unknown as Handler;
});

beforeEach(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
    retire.resetDropPacing();
    delete process.env.IMAGE_LEGACY_HASH_WRITE;
    for (const cat of ['avatar', 'leader', 'misc', 'shrine', 'pet']) images.forgetImageLists(cat, { legacyRows: true });
});

const png = (tag: string) => `data:image/png;base64,${Buffer.from(`image-${tag}`).toString('base64')}`;
const bytesOf = (tag: string) => Buffer.from(`image-${tag}`);
const readNow = <T,>(read: Promise<T | null>) => read;

const WRITE_METHODS = ['set', 'compareSet', 'compareSetMany', 'del', 'delIfEqual', 'incr', 'hset', 'hdel'] as const;
type WriteMethod = (typeof WRITE_METHODS)[number];

/** Record every storage write as "<method> <key>", still performing it. */
function recordWrites(t: TestContext): string[] {
    const seen: string[] = [];
    const methods = kv as unknown as Record<WriteMethod, (...args: unknown[]) => Promise<unknown>>;
    for (const method of WRITE_METHODS) {
        const real = methods[method].bind(kv);
        t.mock.method(methods, method, async (...args: unknown[]) => {
            seen.push(`${method} ${String(args[0])}`);
            return real(...args);
        });
    }
    return seen;
}

// The endpoint allows 30 calls an hour per address; each test calls from its own.
let caller = 0;
beforeEach(() => { caller++; });

function adminReq(query: Record<string, string>, password: string | null = 'image-retire-test-admin') {
    const ip = `10.7.${Math.floor(caller / 250)}.${(caller % 250) + 1}`;
    return {
        method: 'POST',
        query,
        body: {},
        headers: { 'x-forwarded-for': ip, ...(password === null ? {} : { 'x-admin-password': password }) },
        socket: { remoteAddress: ip },
    } as never;
}

function fakeRes() {
    const out = { statusCode: 200, body: undefined as unknown, headers: {} as Record<string, string> };
    const res = {
        setHeader: (name: string, value: string) => { out.headers[name.toLowerCase()] = String(value); return res; },
        status: (code: number) => { out.statusCode = code; return res; },
        json: (body: unknown) => { out.body = body; return res; },
        send: (body: unknown) => { out.body = body; return res; },
        redirect: (code: number, url: string) => { out.statusCode = code; out.body = url; return res; },
        end: () => res,
    };
    return { res: res as never, out };
}

async function admin(query: Record<string, string>) {
    const { res, out } = fakeRes();
    await adminHandler(adminReq(query), res);
    return out as { statusCode: number; body: Record<string, unknown>; headers: Record<string, string> };
}

/** What GET /api/img answers for an id: its bytes, or the status when it has none. */
async function served(id: string): Promise<Buffer | number> {
    const { res, out } = fakeRes();
    await imgHandler({ method: 'GET', query: { id }, headers: {}, socket: {} } as never, res);
    return out.statusCode === 200 ? out.body as Buffer : out.statusCode;
}

/**
 * Every shape the legacy rows hold:
 *   avatar:a  hash, own row with the same bytes            → covered
 *   avatar:b  hash, own row replaced since                 → covered, differing
 *   avatar:c  blob only, no own row                        → uncovered (blob row)
 *   avatar:d  hash AND an older blob copy, no own row      → uncovered; the hash bytes are what is served
 *   avatar:t  empty hash field                             → tombstone
 *   leader:kage     filed under misc, no own row           → uncovered (misc hash)
 *   shrine:door     filed under misc, no own row           → stray: no reader looks there
 *   landmark:gate   filed under misc, own row exists       → unserved, not a stray
 *   sector-base:n   a real misc id, own row exists         → covered
 */
async function seed() {
    await kv.set('shared:imgfields:avatar', { 'avatar:a': png('a'), 'avatar:b': png('b'), 'avatar:d': png('d'), 'avatar:t': '' });
    await kv.set('shared:images:avatar', { 'avatar:c': png('c'), 'avatar:d': png('d-older') });
    await kv.set('shared:img:avatar:a', png('a'));
    await kv.set('shared:img:avatar:b', png('b-replaced'));
    await kv.set('shared:imgfields:misc', {
        'leader:kage': png('kage'), 'shrine:door': png('door'), 'landmark:gate': png('gate-old'), 'sector-base:n': png('n'),
    });
    await kv.set('shared:img:landmark:gate', png('gate'));
    await kv.set('shared:img:sector-base:n', png('n'));
    // The oldest blob (nested and flat fields), and a row of a category that no longer exists.
    await kv.set('shared:images', { avatar: { 'avatar:a': png('a-ancient'), 'avatar:gone': png('gone') }, 'item:old': png('old') });
    await kv.set('shared:images:retiredcat', { 'retiredcat:x': png('x') });
    // Look-alike keys that are not legacy rows.
    await kv.set('shared:imgver:avatar', 7);
}

const rowOf = (plan: { rows: Array<{ key: string }> }, key: string) => {
    const row = plan.rows.find((r) => r.key === key);
    assert.ok(row, `the plan covers ${key}`);
    return row as import('./_image-retire.js').RowPlan;
};

describe('parseLegacyRowKey', () => {
    it('names the three kinds of legacy row and nothing else', () => {
        assert.deepEqual(retire.parseLegacyRowKey('shared:imgfields:pet'), { key: 'shared:imgfields:pet', kind: 'hash', category: 'pet' });
        assert.deepEqual(retire.parseLegacyRowKey('shared:images:pet'), { key: 'shared:images:pet', kind: 'blob', category: 'pet' });
        assert.deepEqual(retire.parseLegacyRowKey('shared:images'), { key: 'shared:images', kind: 'monolith', category: null });
        for (const key of [
            'shared:img:pet:wolf', 'shared:img:images', 'shared:img:imgfields:x', 'shared:imgver:pet', 'shared:imgfields:',
            'shared:images:', 'shared:imagesx', 'shared:imgfieldsx:pet', 'save:alice', 'shared:img:', '',
        ]) {
            assert.equal(retire.parseLegacyRowKey(key), null, key);
        }
        // An oddly named row still counts, so it is listed and can be dropped.
        assert.equal(retire.parseLegacyRowKey('shared:images:a:b')?.category, 'a:b');
        assert.equal(retire.parseLegacyRowKey('shared:imgfields:pet:wolf')?.kind, 'hash');
    });
});

describe('retirement plan', () => {
    it('finds every legacy row by key scan and no per-image or version row', async () => {
        await seed();
        assert.deepEqual(await retire.listLegacyRowKeys(kv), [
            'shared:images', 'shared:images:avatar', 'shared:images:retiredcat', 'shared:imgfields:avatar', 'shared:imgfields:misc',
        ]);
    });

    it('reports what each row serves, what is uncovered, and what only an admin listing shows', async () => {
        await seed();
        const avatar = await retire.planCategoryRetirement('avatar', { store: kv });
        assert.deepEqual(avatar.rows.map((r) => r.key), ['shared:imgfields:avatar', 'shared:images:avatar']);

        const hash = rowOf(avatar, 'shared:imgfields:avatar');
        assert.deepEqual(hash.counts, { ids: 3, tombstones: 1, served: 3, uncovered: 1, differing: 1, unserved: 0, strays: 0 });
        assert.deepEqual(hash.uncovered, ['avatar:d']);
        assert.deepEqual(hash.differing, ['avatar:b'], 'the replaced image is named, not only counted');
        assert.equal(hash.chars, png('a').length + png('b').length + png('d').length);
        assert.equal(hash.droppable, false);

        const blob = rowOf(avatar, 'shared:images:avatar');
        assert.deepEqual(blob.uncovered, ['avatar:c', 'avatar:d']);
        assert.equal(blob.droppable, false);

        const misc = await retire.planCategoryRetirement('misc', { store: kv });
        assert.deepEqual(misc.rows.map((r) => r.key).sort(), [
            'shared:images', 'shared:images:misc', 'shared:images:retiredcat', 'shared:imgfields:misc',
        ]);
        const miscHash = rowOf(misc, 'shared:imgfields:misc');
        assert.deepEqual(miscHash.counts, { ids: 4, tombstones: 0, served: 2, uncovered: 1, differing: 0, unserved: 2, strays: 1 });
        assert.deepEqual(miscHash.uncovered, ['leader:kage'], 'a leader portrait filed under misc is still served from there');
        assert.deepEqual(miscHash.strays, ['shrine:door']);

        const monolith = rowOf(misc, 'shared:images');
        assert.equal(monolith.counts.served, 0, 'no reader is sent to the oldest blob');
        assert.deepEqual(monolith.strays, ['avatar:gone', 'item:old']);
        assert.equal(monolith.droppable, true);
        assert.equal(rowOf(misc, 'shared:images:retiredcat').droppable, true);
        assert.equal(rowOf(misc, 'shared:images:misc').exists, false);
        assert.equal(rowOf(misc, 'shared:images:misc').droppable, false, 'nothing to drop');
    });

    it('writes nothing', async (t) => {
        await seed();
        const writes = recordWrites(t);
        await retire.planCategoryRetirement('avatar', { store: kv });
        await retire.planCategoryRetirement('misc', { store: kv });
        await retire.retirementStatus({ store: kv });
        assert.deepEqual(writes, []);
    });

    it('gives a row a new token when anything in it changes', async () => {
        await seed();
        const before = rowOf(await retire.planCategoryRetirement('avatar', { store: kv }), 'shared:imgfields:avatar').token;
        assert.equal(rowOf(await retire.planCategoryRetirement('avatar', { store: kv }), 'shared:imgfields:avatar').token, before);
        await kv.hdel('shared:imgfields:avatar', 'avatar:a');
        assert.notEqual(rowOf(await retire.planCategoryRetirement('avatar', { store: kv }), 'shared:imgfields:avatar').token, before);
    });
});

describe('copy step', () => {
    it('gives each legacy-only image its own row with the bytes /api/img serves today', async (t) => {
        await seed();
        const before = { c: await served('avatar:c'), d: await served('avatar:d'), kage: await served('leader:kage') };
        assert.deepEqual(before.c, bytesOf('c'));
        assert.deepEqual(before.d, bytesOf('d'), 'the hash copy wins over the older blob copy');
        assert.deepEqual(before.kage, bytesOf('kage'));

        const writes = recordWrites(t);
        const avatar = await retire.copyLegacyOnlyImages('avatar', { store: kv });
        assert.deepEqual(avatar, { category: 'avatar', copied: ['avatar:c', 'avatar:d'], remaining: 0, raced: [] });
        const leader = await retire.copyLegacyOnlyImages('leader', { store: kv });
        assert.deepEqual(leader.copied, ['leader:kage']);
        assert.deepEqual(writes, ['set shared:img:avatar:c', 'set shared:img:avatar:d', 'set shared:img:leader:kage'],
            'only per-image rows are written, never a legacy row');

        assert.equal(await kv.get('shared:img:avatar:c'), png('c'));
        assert.equal(await kv.get('shared:img:avatar:d'), png('d'));
        assert.equal(await kv.get('shared:img:leader:kage'), png('kage'));
        assert.equal(await kv.get('shared:img:avatar:b'), png('b-replaced'), 'a newer row is never overwritten');
        assert.equal(await kv.get('shared:img:avatar:t'), null, 'a tombstone is not an image');
    });

    it('copies nothing the second time', async (t) => {
        await seed();
        await retire.copyLegacyOnlyImages('avatar', { store: kv });
        const writes = recordWrites(t);
        assert.deepEqual(await retire.copyLegacyOnlyImages('avatar', { store: kv }), { category: 'avatar', copied: [], remaining: 0, raced: [] });
        assert.deepEqual(writes, []);
    });

    it('leaves a stray alone: an id filed in a row no reader looks in is not brought back', async () => {
        await seed();
        assert.equal(await served('shrine:door'), 404);
        for (const cat of ['misc', 'shrine']) await retire.copyLegacyOnlyImages(cat, { store: kv });
        assert.equal(await kv.get('shared:img:shrine:door'), null);
        assert.equal(await served('shrine:door'), 404);
    });

    it('never replaces a row an upload wrote between its read and its write', async (t) => {
        await seed();
        const set = kv.set.bind(kv);
        let raced = false;
        t.mock.method(kv, 'set', async (key: string, value: unknown, options?: { nx?: boolean }) => {
            if (key === 'shared:img:avatar:c' && !raced) {
                raced = true;
                await set(key, png('c-uploaded'));
            }
            return set(key, value, options);
        });
        const result = await retire.copyLegacyOnlyImages('avatar', { store: kv });
        assert.deepEqual(result.raced, ['avatar:c']);
        assert.deepEqual(result.copied, ['avatar:d']);
        assert.equal(await kv.get('shared:img:avatar:c'), png('c-uploaded'));
    });

    it('replaces an empty row, which serves nothing', async () => {
        await kv.set('shared:imgfields:avatar', { 'avatar:e': png('e') });
        await kv.set('shared:img:avatar:e', '');
        assert.deepEqual(await served('avatar:e'), bytesOf('e'));
        assert.deepEqual((await retire.copyLegacyOnlyImages('avatar', { store: kv })).copied, ['avatar:e']);
        assert.equal(await kv.get('shared:img:avatar:e'), png('e'));
    });

    it('does not replace an upload that lands on an empty row before the copy writes', async (t) => {
        await kv.set('shared:imgfields:avatar', { 'avatar:e': png('e') });
        await kv.set('shared:img:avatar:e', '');
        const delIfEqual = kv.delIfEqual.bind(kv);
        t.mock.method(kv, 'delIfEqual', async (key: string, expected: unknown) => {
            await kv.set(key, png('e-uploaded'));
            return delIfEqual(key, expected);
        });
        assert.deepEqual(await retire.copyLegacyOnlyImages('avatar', { store: kv }), { category: 'avatar', copied: [], remaining: 0, raced: ['avatar:e'] });
        assert.equal(await kv.get('shared:img:avatar:e'), png('e-uploaded'));
    });

    it('lists and drops a legacy row with an odd name', async () => {
        await kv.set('shared:images:a:b', { 'x:1': png('1') });
        assert.deepEqual((await retire.retirementStatus({ store: kv })).remaining, ['shared:images:a:b']);
        const row = rowOf(await retire.planCategoryRetirement('misc', { store: kv }), 'shared:images:a:b');
        assert.equal(row.droppable, true);
        assert.equal((await retire.dropLegacyRow(row.key, row.token, { store: kv })).dropped, true);
        assert.equal((await retire.retirementStatus({ store: kv })).retired, true);
    });

    it('stops at the per-call limit and finishes on later calls', async () => {
        const total = retire.COPY_MAX_IMAGES * 2 + 3;
        const fields: Record<string, string> = {};
        for (let i = 0; i < total; i++) fields[`avatar:p${String(i).padStart(2, '0')}`] = png(`p${i}`);
        await kv.set('shared:imgfields:avatar', fields);

        const first = await retire.copyLegacyOnlyImages('avatar', { store: kv });
        assert.equal(first.copied.length, retire.COPY_MAX_IMAGES);
        assert.equal(first.remaining, total - retire.COPY_MAX_IMAGES);
        const second = await retire.copyLegacyOnlyImages('avatar', { store: kv });
        assert.equal(second.remaining, 3);
        const third = await retire.copyLegacyOnlyImages('avatar', { store: kv });
        assert.deepEqual([third.copied.length, third.remaining], [3, 0]);
        assert.equal((await images.scanCategoryIds('avatar', kv)).length, total);
        assert.equal(rowOf(await retire.planCategoryRetirement('avatar', { store: kv }), 'shared:imgfields:avatar').droppable, true);
    });
});

describe('drop step', () => {
    const planned = async (cat: string, key: string) => rowOf(await retire.planCategoryRetirement(cat, { store: kv }), key);

    it('refuses while an image is served only by the row', async (t) => {
        await seed();
        const row = await planned('avatar', 'shared:images:avatar');
        const writes = recordWrites(t);
        const result = await retire.dropLegacyRow(row.key, row.token, { store: kv });
        assert.equal(result.dropped, false);
        assert.equal(result.dropped === false && result.reason, 'uncovered');
        assert.deepEqual(writes, []);
        assert.deepEqual(await served('avatar:c'), bytesOf('c'));
    });

    it('refuses a token from before the row changed', async (t) => {
        await seed();
        await retire.copyLegacyOnlyImages('avatar', { store: kv });
        const row = await planned('avatar', 'shared:imgfields:avatar');
        await kv.hdel('shared:imgfields:avatar', 'avatar:a');
        const writes = recordWrites(t);
        const result = await retire.dropLegacyRow(row.key, row.token, { store: kv });
        assert.equal(result.dropped === false && result.reason, 'stale-token');
        assert.deepEqual(writes, []);
    });

    it('refuses while the rollback lever would write the row back', async (t) => {
        await seed();
        await retire.copyLegacyOnlyImages('avatar', { store: kv });
        const row = await planned('avatar', 'shared:imgfields:avatar');
        process.env.IMAGE_LEGACY_HASH_WRITE = '1';
        const writes = recordWrites(t);
        const result = await retire.dropLegacyRow(row.key, row.token, { store: kv });
        assert.equal(result.dropped === false && result.reason, 'lever-on');
        assert.deepEqual(writes, []);
    });

    it('refuses any key that is not a legacy row', async () => {
        await seed();
        for (const key of ['shared:img:avatar:a', 'shared:imgver:avatar', 'save:alice']) {
            await assert.rejects(retire.dropLegacyRow(key, 'x', { store: kv }), /not a legacy image row/);
        }
        assert.equal(await kv.get('shared:img:avatar:a'), png('a'));
    });

    it('deletes exactly one row with one DELETE, and every image keeps serving the same bytes', async (t) => {
        await seed();
        await retire.copyLegacyOnlyImages('avatar', { store: kv });
        const ids = ['avatar:a', 'avatar:b', 'avatar:c', 'avatar:d'];
        const beforeDrop = await Promise.all(ids.map(served));
        const manifestBefore = (await images.buildManifestIds('avatar', readNow))?.sort();

        const row = await planned('avatar', 'shared:imgfields:avatar');
        const keysBefore = (await kv.keys('*')).sort();
        const writes = recordWrites(t);
        const result = await retire.dropLegacyRow(row.key, row.token, { store: kv });
        assert.deepEqual(result, { key: row.key, dropped: true, chars: row.chars, strays: [], strayCount: 0 });
        assert.deepEqual(writes, ['del shared:imgfields:avatar'], 'a plain delete: no legacy row is rewritten');
        assert.deepEqual((await kv.keys('*')).sort(), keysBefore.filter((key) => key !== row.key));

        assert.deepEqual(await Promise.all(ids.map(served)), beforeDrop);
        assert.deepEqual((await images.buildManifestIds('avatar', readNow))?.sort(), manifestBefore);
    });

    it('treats a row that is already gone as done, so a re-run skips it', async (t) => {
        await seed();
        const writes = recordWrites(t);
        assert.deepEqual(await retire.dropLegacyRow('shared:imgfields:pet', 'anything', { store: kv }),
            { key: 'shared:imgfields:pet', dropped: false, reason: 'already-gone' });
        assert.deepEqual(writes, []);
    });

    it('spaces drops one checkpoint interval apart', async () => {
        await seed();
        let clock = 1_000_000;
        const now = () => clock;
        const monolith = await planned('misc', 'shared:images');
        const retired = await planned('misc', 'shared:images:retiredcat');

        const first = await retire.dropLegacyRow(monolith.key, monolith.token, { store: kv, now });
        assert.equal(first.dropped, true);
        assert.deepEqual(first.dropped && first.strays, ['avatar:gone', 'item:old']);

        clock += retire.DROP_MIN_INTERVAL_MS - 1_000;
        const early = await retire.dropLegacyRow(retired.key, retired.token, { store: kv, now });
        assert.equal(early.dropped === false && early.reason, 'too-soon');
        assert.equal(early.dropped === false && 'retryAfterMs' in early && early.retryAfterMs, 1_000);
        assert.notEqual(await kv.get(retired.key), null);

        // A row that is already gone costs no wait.
        assert.equal((await retire.dropLegacyRow(monolith.key, monolith.token, { store: kv, now })).dropped, false);

        clock += 1_000;
        assert.equal((await retire.dropLegacyRow(retired.key, retired.token, { store: kv, now })).dropped, true);
    });

    it('does not start the wait when the delete fails', async (t) => {
        await seed();
        const monolith = await planned('misc', 'shared:images');
        const del = kv.del.bind(kv);
        let failed = false;
        t.mock.method(kv, 'del', async (...keys: string[]) => {
            if (!failed) { failed = true; throw new Error('database unavailable'); }
            return del(...keys);
        });
        await assert.rejects(retire.dropLegacyRow(monolith.key, monolith.token, { store: kv }), /database unavailable/);
        assert.equal((await retire.dropLegacyRow(monolith.key, monolith.token, { store: kv })).dropped, true);
    });
});

describe('the whole retirement, through the admin endpoint', () => {
    it('plans, copies and drops every row without changing what any id serves', async () => {
        await seed();
        const ids = [
            'avatar:a', 'avatar:b', 'avatar:c', 'avatar:d', 'avatar:t', 'leader:kage', 'landmark:gate', 'sector-base:n',
            'shrine:door', 'avatar:gone', 'item:old',
        ];
        const before = await Promise.all(ids.map(served));
        assert.deepEqual(before.slice(0, 4), [bytesOf('a'), bytesOf('b-replaced'), bytesOf('c'), bytesOf('d')]);

        const status = await admin({ mode: 'retire-status' });
        assert.equal(status.body.retired, false);
        const categories = ['avatar', 'leader', 'misc', 'pet', 'shrine'];

        // A drop before the copy is refused with the reason and the row's plan.
        const early = rowOf((await admin({ mode: 'retire-plan', cat: 'avatar' })).body as never, 'shared:images:avatar');
        const refused = await admin({ mode: 'retire-drop', row: early.key, confirm: early.token });
        assert.equal(refused.statusCode, 409);
        assert.equal(refused.body.reason, 'uncovered');

        for (const cat of categories) {
            const copy = await admin({ mode: 'retire-copy', cat, confirm: cat });
            assert.equal(copy.statusCode, 200);
            assert.equal(copy.body.remaining, 0);
        }

        let dropped = 0;
        for (const cat of categories) {
            const plan = await admin({ mode: 'retire-plan', cat });
            assert.equal(plan.statusCode, 200);
            for (const row of (plan.body.rows as Array<import('./_image-retire.js').RowPlan>).filter((r) => r.exists)) {
                assert.equal(row.droppable, true, row.key);
                retire.resetDropPacing();
                const drop = await admin({ mode: 'retire-drop', row: row.key, confirm: row.token });
                assert.equal(drop.statusCode, 200, row.key);
                dropped++;
            }
        }
        assert.equal(dropped, 5);
        assert.deepEqual((await admin({ mode: 'retire-status' })).body, { ok: true, mode: 'retire-status', remaining: [], retired: true });
        assert.deepEqual(await Promise.all(ids.map(served)), before, 'no id serves anything different');
        assert.deepEqual((await kv.keys('shared:img:*')).sort(), [
            'shared:img:avatar:a', 'shared:img:avatar:b', 'shared:img:avatar:c', 'shared:img:avatar:d',
            'shared:img:landmark:gate', 'shared:img:leader:kage', 'shared:img:sector-base:n',
        ]);
    });

    it('validates each mode before it reads or writes anything', async () => {
        await seed();
        const anonymous = fakeRes();
        await adminHandler(adminReq({ mode: 'retire-status' }, null), anonymous.res);
        assert.equal(anonymous.out.statusCode, 401);

        assert.equal((await admin({ mode: 'retire-plan', cat: 'nope' })).statusCode, 400);
        const unconfirmed = await admin({ mode: 'retire-copy', cat: 'avatar' });
        assert.equal(unconfirmed.statusCode, 400);
        assert.match(String(unconfirmed.body.error), /confirm=avatar/);
        assert.equal((await admin({ mode: 'retire-drop', row: 'shared:img:avatar:a', confirm: 'x' })).statusCode, 400);
        assert.equal((await admin({ mode: 'retire-drop', row: 'shared:images' })).statusCode, 400, 'a drop needs its token');
        assert.equal(await kv.get('shared:img:avatar:a'), png('a'));
        assert.notEqual(await kv.get('shared:images'), null);
    });

    it('exports one legacy row as stored, read-only, and nothing but a legacy row', async (t) => {
        await seed();
        const writes = recordWrites(t);
        const exported = await admin({ mode: 'retire-export', row: 'shared:images:avatar' });
        assert.equal(exported.statusCode, 200);
        assert.deepEqual(exported.body.value, { 'avatar:c': png('c'), 'avatar:d': png('d-older') });
        assert.equal(exported.headers['cache-control'], 'private, no-store');
        assert.equal((await admin({ mode: 'retire-export', row: 'shared:imgfields:pet' })).body.value, null);
        assert.equal((await admin({ mode: 'retire-export', row: 'save:alice' })).statusCode, 400);
        assert.equal((await admin({ mode: 'retire-export', row: 'shared:img:avatar:a' })).statusCode, 400);
        assert.deepEqual(writes, []);
    });

    it('answers a drop that comes too soon with 429 and Retry-After', async () => {
        await seed();
        const plan = (await admin({ mode: 'retire-plan', cat: 'misc' })).body as never;
        const monolith = rowOf(plan, 'shared:images');
        const retired = rowOf(plan, 'shared:images:retiredcat');
        assert.equal((await admin({ mode: 'retire-drop', row: monolith.key, confirm: monolith.token })).statusCode, 200);
        const early = await admin({ mode: 'retire-drop', row: retired.key, confirm: retired.token });
        assert.equal(early.statusCode, 429);
        assert.ok(Number(early.headers['retry-after']) > 0 && Number(early.headers['retry-after']) <= 300);
        assert.notEqual(await kv.get(retired.key), null);
    });
});
