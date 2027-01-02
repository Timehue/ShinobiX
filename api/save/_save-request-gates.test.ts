// The save handler's sign-in and permission checks, one refusal at a time.
//
// These checks were reshaped on 2027-01-02 so the ack, admin-save and delete
// paths call small named helpers instead of branching on a request value right
// next to a sign-in call. The reshaping changes nothing a caller can see:
// every request that was refused is still refused with the same status and
// message, and every request that was allowed still goes through.
//
// One rule was then tightened on purpose (owner-approved, same day): a clan
// record's notice keys can be cleared only by that clan's members or an admin.
// Before, any signed-in player could clear them for any clan.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.ADMIN_PASSWORD = 'save-request-gates-admin-password';
process.env.ADMIN_CONTENT_PASSWORD = 'save-request-gates-content-password';
process.env.SESSION_SECRET = 'save-request-gates-session-secret';

type Handler = (req: never, res: never) => Promise<unknown>;
type Json = Record<string, unknown>;

const OWNER = 'gateowner';
const OTHER = 'gateother';
const GOOGLE_ONLY = 'gategoogle';
const CLAN = 'clan-gatehall';
const CLAN_DISPLAY_NAME = 'Gate Hall';
const OWNER_PASSWORD = 'correct horse battery staple';
const REGISTRY_KEY = 'player:registry';
// What the handler answers once the password check has passed and only the
// 24-hour deletion wait (a later, separate rule) is still in the way.
const DELETION_WAIT = /Request account deletion in Settings/;

const saveKey = (name: string) => `save:${name}`;
const authKey = (name: string) => `auth:${name}`;
const resetSignalKey = (name: string) => `reset-signal:${name}`;
const adminLockKey = (name: string) => `admin-lock:${name}`;

let handler: Handler;
let kv: typeof import('../_storage.js').kv;
let issuePlayerToken: typeof import('../_auth.js').issuePlayerToken;
let hashPw: typeof import('../player-auth.js').hashPw;
// Each request gets its own address so one test's refused passwords cannot use
// up the per-address attempt budget another test needs.
let nextAddress = 10;

async function call(method: 'POST' | 'DELETE', query: Json, headers: Json = {}, body?: Json) {
    const out: { statusCode: number; body?: Json } = { statusCode: 200 };
    const res = {
        setHeader: () => res,
        status(statusCode: number) { out.statusCode = statusCode; return res; },
        json(payload: Json) { out.body = payload; return res; },
        end: () => res,
    };
    await handler({
        method,
        query,
        headers: { 'content-type': 'application/json', ...headers },
        body,
        socket: { remoteAddress: `127.0.9.${nextAddress++}` },
    } as never, res as never);
    return out;
}

// A session names its own player; the route may name someone else's save.
const tokenFor = (name: string) => ({ 'x-player-token': issuePlayerToken(name)!, 'x-player-name': name });
const fullAdmin = () => ({ 'x-admin-password': process.env.ADMIN_PASSWORD! });
const contentAdmin = () => ({ 'x-admin-password': process.env.ADMIN_CONTENT_PASSWORD! });

function ownerSave(): Json {
    return {
        _saveVersion: 4,
        _saveAt: 1_900_000_000_000,
        character: { name: OWNER, level: 9, ryo: 120 },
        currentSector: 3,
    };
}

async function setSignals(name: string) {
    await kv.set(resetSignalKey(name), 1, { ex: 300 });
    await kv.set(adminLockKey(name), 1, { ex: 300 });
}

async function signalsStillSet(name: string) {
    return (await kv.get(resetSignalKey(name))) !== null && (await kv.get(adminLockKey(name))) !== null;
}

async function clearAll() {
    for (const name of [OWNER, OTHER, GOOGLE_ONLY, CLAN]) {
        await kv.del(
            saveKey(name), authKey(name), resetSignalKey(name), adminLockKey(name),
            `save-delete-version:${name}`, `ledger:currency:${name}`, `first-pact:${name}`,
        );
        await kv.hdel(REGISTRY_KEY, name);
    }
}

before(async () => {
    ({ kv } = await import('../_storage.js'));
    handler = (await import('./[name].js')).default as unknown as Handler;
    ({ issuePlayerToken } = await import('../_auth.js'));
    ({ hashPw } = await import('../player-auth.js'));
    assert.ok(issuePlayerToken(OWNER), 'test player token must be issued');
});

beforeEach(async () => {
    await clearAll();
    await kv.set(saveKey(OWNER), ownerSave());
    await kv.set(authKey(OWNER), { createdAt: 1, salt: 'gate-salt', hash: hashPw(OWNER_PASSWORD, 'gate-salt') });
});

after(async () => {
    await clearAll();
    delete process.env.SHINOBIX_QA_MEMORY_KV;
    delete process.env.ADMIN_PASSWORD;
    delete process.env.ADMIN_CONTENT_PASSWORD;
    delete process.env.SESSION_SECRET;
});

// ── ?ack=1 ──────────────────────────────────────────────────────────────

test('an ack with no sign-in is refused and clears nothing', async () => {
    await setSignals(OWNER);
    const out = await call('POST', { name: OWNER, ack: '1' });
    assert.equal(out.statusCode, 401);
    assert.equal(out.body?.error, 'Authentication required.');
    assert.equal(await signalsStillSet(OWNER), true);
});

test('a player cannot ack another player', async () => {
    await setSignals(OWNER);
    const out = await call('POST', { name: OWNER, ack: '1' }, tokenFor(OTHER));
    assert.equal(out.statusCode, 403);
    assert.equal(out.body?.error, 'Cannot ack another player.');
    assert.equal(await signalsStillSet(OWNER), true);
});

test('the content admin cannot ack a player save, the full admin can', async () => {
    await setSignals(OWNER);
    const content = await call('POST', { name: OWNER, ack: '1' }, contentAdmin());
    assert.equal(content.statusCode, 403);
    assert.equal(content.body?.error, 'Full admin authentication required for that save.');
    assert.equal(await signalsStillSet(OWNER), true);

    const full = await call('POST', { name: OWNER, ack: '1' }, fullAdmin());
    assert.equal(full.statusCode, 200);
    assert.equal(await kv.get(resetSignalKey(OWNER)), null);
    assert.equal(await kv.get(adminLockKey(OWNER)), null);
});

test('the owner acks their own save and both notice keys are cleared', async () => {
    await setSignals(OWNER);
    const out = await call('POST', { name: OWNER, ack: '1' }, tokenFor(OWNER));
    assert.equal(out.statusCode, 200);
    assert.deepEqual(out.body, { ok: true });
    assert.equal(await kv.get(resetSignalKey(OWNER)), null);
    assert.equal(await kv.get(adminLockKey(OWNER)), null);
    assert.deepEqual(await kv.get(saveKey(OWNER)), ownerSave(), 'an ack never writes the save');
});

test('a player outside the clan cannot ack a clan record', async () => {
    await setSignals(CLAN);
    await kv.set(saveKey(OTHER), { ...ownerSave(), character: { name: OTHER, level: 3, ryo: 0, clan: 'Some Other Hall' } });

    const rivalClan = await call('POST', { name: CLAN, ack: '1' }, tokenFor(OTHER));
    assert.equal(rivalClan.statusCode, 403);
    assert.equal(rivalClan.body?.error, 'Cannot ack another clan.');

    await kv.set(saveKey(OTHER), { ...ownerSave(), character: { name: OTHER, level: 3, ryo: 0 } });
    const clanless = await call('POST', { name: CLAN, ack: '1' }, tokenFor(OTHER));
    assert.equal(clanless.statusCode, 403);

    await kv.del(saveKey(OTHER));
    const noSave = await call('POST', { name: CLAN, ack: '1' }, tokenFor(OTHER));
    assert.equal(noSave.statusCode, 403);

    const signedOut = await call('POST', { name: CLAN, ack: '1' });
    assert.equal(signedOut.statusCode, 401);

    assert.equal(await signalsStillSet(CLAN), true);
});

test('a clan member acks their own clan record, and so does the full admin', async () => {
    await kv.set(saveKey(OWNER), { ...ownerSave(), character: { name: OWNER, level: 9, ryo: 120, clan: CLAN_DISPLAY_NAME } });

    await setSignals(CLAN);
    const member = await call('POST', { name: CLAN, ack: '1' }, tokenFor(OWNER));
    assert.equal(member.statusCode, 200, JSON.stringify(member.body));
    assert.equal(await kv.get(resetSignalKey(CLAN)), null);
    assert.equal(await kv.get(adminLockKey(CLAN)), null);

    await setSignals(CLAN);
    const admin = await call('POST', { name: CLAN, ack: '1' }, fullAdmin());
    assert.equal(admin.statusCode, 200, JSON.stringify(admin.body));
    assert.equal(await kv.get(resetSignalKey(CLAN)), null);
    assert.equal(await kv.get(adminLockKey(CLAN)), null);
});

// ── ?signal=1 (admin save) and the ordinary save ────────────────────────

test('an admin-flagged save needs admin sign-in, even from the save\'s own player', async () => {
    const body = { ...ownerSave(), character: { name: OWNER, level: 99, ryo: 999_999 } };

    const asOwner = await call('POST', { name: OWNER, signal: '1' }, tokenFor(OWNER), body);
    assert.equal(asOwner.statusCode, 401);
    assert.equal(asOwner.body?.error, 'Admin authentication required.');

    const asContentAdmin = await call('POST', { name: OWNER, signal: '1' }, contentAdmin(), body);
    assert.equal(asContentAdmin.statusCode, 401);
    assert.equal(asContentAdmin.body?.error, 'Admin authentication required.');

    const withNothing = await call('POST', { name: OWNER, signal: '1' }, {}, body);
    assert.equal(withNothing.statusCode, 401);

    assert.deepEqual(await kv.get(saveKey(OWNER)), ownerSave(), 'a refused admin save writes nothing');
    assert.equal(await kv.get(adminLockKey(OWNER)), null, 'a refused admin save raises no lock signal');
});

test('an ordinary save needs the save\'s own player', async () => {
    const body = { _baseSaveVersion: 4, character: { name: OWNER, level: 99, ryo: 999_999 }, currentSector: 1 };

    const withNothing = await call('POST', { name: OWNER }, {}, body);
    assert.equal(withNothing.statusCode, 401);
    assert.equal(withNothing.body?.error, 'Authentication required.');

    const asOther = await call('POST', { name: OWNER }, tokenFor(OTHER), body);
    assert.equal(asOther.statusCode, 403);
    assert.equal(asOther.body?.error, 'Cannot save another player.');

    assert.deepEqual(await kv.get(saveKey(OWNER)), ownerSave());
});

test('a full admin save writes the save and its registry row under the save\'s name', async () => {
    const out = await call('POST', { name: OWNER, signal: '1' }, fullAdmin(), {
        ...ownerSave(),
        character: { name: OWNER, level: 10, ryo: 130 },
    });
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    assert.equal(((await kv.get<Json>(saveKey(OWNER)))?.character as Json).level, 10);

    const registry = await kv.hgetall<Json>(REGISTRY_KEY);
    assert.ok(registry && Object.hasOwn(registry, OWNER), 'the registry row is keyed by the save name');
    assert.equal(Object.hasOwn(registry!, OTHER), false);
});

test('a player\'s own first save writes its registry row under their name', async () => {
    const out = await call('POST', { name: OTHER }, tokenFor(OTHER), {
        _baseSaveVersion: 0,
        character: { name: OTHER, level: 1, ryo: 0 },
        currentSector: 1,
    });
    assert.equal(out.statusCode, 200, JSON.stringify(out.body));
    const registry = await kv.hgetall<Json>(REGISTRY_KEY);
    assert.ok(registry && Object.hasOwn(registry, OTHER), 'the registry row is keyed by the save name');
});

// ── DELETE ──────────────────────────────────────────────────────────────

test('deleting another player\'s save is refused without that player\'s password', async () => {
    const noPassword = await call('DELETE', { name: OWNER }, tokenFor(OTHER));
    assert.equal(noPassword.statusCode, 403);
    assert.equal(noPassword.body?.error, 'Cannot delete another player\'s save.');

    const emptyPassword = await call('DELETE', { name: OWNER }, { ...tokenFor(OTHER), 'x-player-password': '' });
    assert.equal(emptyPassword.statusCode, 403);

    const wrongPassword = await call('DELETE', { name: OWNER }, { ...tokenFor(OTHER), 'x-player-password': 'not the password' });
    assert.equal(wrongPassword.statusCode, 403);
    assert.equal(wrongPassword.body?.error, 'Cannot delete another player\'s save.');

    assert.deepEqual(await kv.get(saveKey(OWNER)), ownerSave());
});

test('deleting another player\'s save is refused when that save has no sign-in record at all', async () => {
    await kv.del(authKey(OWNER));
    const out = await call('DELETE', { name: OWNER }, { ...tokenFor(OTHER), 'x-player-password': OWNER_PASSWORD });
    assert.equal(out.statusCode, 403);
    assert.equal(out.body?.error, 'Cannot delete another player\'s save.');
    assert.deepEqual(await kv.get(saveKey(OWNER)), ownerSave());
});

test('deleting a save with no sign-in at all is refused', async () => {
    const out = await call('DELETE', { name: OWNER }, { 'x-player-password': OWNER_PASSWORD });
    assert.notEqual(out.statusCode, 200);
    assert.deepEqual(await kv.get(saveKey(OWNER)), ownerSave());
});

test('deleting your own password account needs the password, not the session alone', async () => {
    const noPassword = await call('DELETE', { name: OWNER }, tokenFor(OWNER));
    assert.equal(noPassword.statusCode, 401);
    assert.equal(noPassword.body?.error, 'Enter your password to delete this account.');

    const emptyPassword = await call('DELETE', { name: OWNER }, { ...tokenFor(OWNER), 'x-player-password': '' });
    assert.equal(emptyPassword.statusCode, 401);

    const wrongPassword = await call('DELETE', { name: OWNER }, { ...tokenFor(OWNER), 'x-player-password': 'not the password' });
    assert.equal(wrongPassword.statusCode, 401);
    assert.equal(wrongPassword.body?.error, 'Enter your password to delete this account.');

    assert.deepEqual(await kv.get(saveKey(OWNER)), ownerSave());
});

test('deleting your own password account with the right password passes the password check', async () => {
    const out = await call('DELETE', { name: OWNER }, { ...tokenFor(OWNER), 'x-player-password': OWNER_PASSWORD });
    assert.equal(out.statusCode, 409, JSON.stringify(out.body));
    assert.match(String(out.body?.error), DELETION_WAIT);
});

test('deleting another player\'s save with that player\'s own password passes the password check', async () => {
    const out = await call('DELETE', { name: OWNER }, { ...tokenFor(OTHER), 'x-player-password': OWNER_PASSWORD });
    assert.equal(out.statusCode, 409, JSON.stringify(out.body));
    assert.match(String(out.body?.error), DELETION_WAIT);
});

test('a Google-only account has no password to give and is not asked for one', async () => {
    await kv.set(authKey(GOOGLE_ONLY), { createdAt: 1, googleSub: 'gate-google-sub' });
    await kv.set(saveKey(GOOGLE_ONLY), { ...ownerSave(), character: { name: GOOGLE_ONLY, level: 2, ryo: 5 } });
    const out = await call('DELETE', { name: GOOGLE_ONLY }, tokenFor(GOOGLE_ONLY));
    assert.equal(out.statusCode, 409, JSON.stringify(out.body));
    assert.match(String(out.body?.error), DELETION_WAIT);
});
