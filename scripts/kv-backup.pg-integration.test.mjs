import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import pg from 'pg';
import {
    digestRows,
    exportBackupToFile,
    FORMAT_V3,
    inspectBackupFile,
    openBackup,
    restoreRowsIntoTarget,
} from './kv-backup.mjs';

/*
 * scripts/kv-backup.mjs (format v3) against a REAL Postgres.
 *
 * kv-backup.test.mjs drives the export and restore over an in-memory stand-in
 * for a pg client, which can only agree with itself. This file runs the same
 * functions against Postgres 16: the REPEATABLE READ READ ONLY export
 * transaction, keyset paging in byte order (`key ~>~ $1 ... order by key using
 * ~<~`), the batch insert through unnest($1::text[], $2::jsonb[],
 * $3::timestamptz[], $4::timestamptz[]), the paged digest of the target, the
 * _writeSeq raise and a real rollback. The source and target databases are
 * created with DIFFERENT collations where the server allows it, which is the
 * case a collation-ordered digest got wrong.
 *
 * It skips unless PG_INTEGRATION_DATABASE_URL names a THROWAWAY server, and
 * fails instead under PG_INTEGRATION_REQUIRED=1 (CI / pg-integration). It never
 * touches that URL's own database: it creates two fresh databases with random
 * names and drops them afterwards. Locally:
 *
 *   npm run test:ci:postgres -- --pg-bin=PATH --integration-only
 */

const DATABASE_URL = process.env.PG_INTEGRATION_DATABASE_URL?.trim() ?? '';
if (!DATABASE_URL && process.env.PG_INTEGRATION_REQUIRED === '1') {
    throw new Error('PG_INTEGRATION_REQUIRED=1 but PG_INTEGRATION_DATABASE_URL is not set: the kv-backup Postgres suite would skip every test.');
}
const SKIP = DATABASE_URL ? false : 'set PG_INTEGRATION_DATABASE_URL to a throwaway Postgres server to run these';

function clientConfig(database) {
    const url = new URL(DATABASE_URL);
    return {
        host: url.hostname,
        port: url.port ? Number(url.port) : 5432,
        user: decodeURIComponent(url.username),
        password: decodeURIComponent(url.password),
        database: database ?? url.pathname.replace(/^\//, ''),
        ssl: false,
        connectionTimeoutMillis: 10_000,
    };
}

async function openClient(database) {
    const client = new pg.Client(clientConfig(database));
    client.on('error', () => undefined);
    await client.connect();
    return client;
}

/** One statement out of supabase-schema.sql, verbatim, from `start` through `end`. */
function schemaStatement(schema, start, end) {
    const from = schema.indexOf(start);
    const to = from < 0 ? -1 : schema.indexOf(end, from);
    if (from < 0 || to < 0) throw new Error(`supabase-schema.sql no longer contains "${start}" ... "${end.trim()}"; update this suite.`);
    return schema.slice(from, to + end.length);
}

/** Create a database with the first locale clause the server accepts. */
async function createDatabase(control, name, localeClauses) {
    for (const clause of localeClauses) {
        try {
            await control.query(`CREATE DATABASE ${name} TEMPLATE template0 ENCODING 'UTF8' ${clause}`);
            return clause;
        } catch (error) {
            if (/already exists/i.test(String(error?.message))) throw error;
        }
    }
    throw new Error(`could not create ${name} with any of: ${localeClauses.join(' | ')}`);
}

async function createKvStore(client) {
    const schema = (await readFile(new URL('../supabase-migrations/supabase-schema.sql', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
    await client.query(schemaStatement(schema, 'create table if not exists public.kv_store (', '\n);'));
    await client.query(schemaStatement(schema, 'create index if not exists kv_store_expires_at_idx', ';'));
    await client.query(schemaStatement(schema, 'create index if not exists kv_store_key_pattern_idx', ';'));
}

const byteOrder = (a, b) => Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));

// jsonb edge cases: top-level scalars and null, empty containers, deep nesting,
// escapes, non-BMP unicode, numeric-looking keys (JS reorders them), and
// numbers at the edge of what a double holds exactly.
const VALUES = [
    null,
    'plain string',
    '',
    'null',
    'quote " backslash \\ newline \n tab \t carriage \r',
    'unicode 忍者 🥷 é     ✓',
    0, -1, 3.25, 1e-7, 2 ** 53 - 1, -(2 ** 53 - 1), true, false,
    [], {},
    [null, 1, 'two', [3, [4, [5]]], { five: 5, six: [] }],
    { nested: { deep: { deeper: [1, { x: null, y: '', z: [{}] }] } }, null: 'null', emptyObj: {}, emptyArr: [] },
    { 10: 'numeric-looking key', 2: 'two', b: 1, a: 2, 'ключ': 'значение', '': 'empty key', 'a"b': 'quoted key' },
];

// Keys whose byte order differs from most collations: case, `-` `_` `:`,
// spaces, non-ASCII and non-BMP characters, and the empty key.
const SPECIAL_KEYS = [
    '', 'ZZZ', 'aaa', '-dash', '_under', 'misc:', 'misc:a b', 'misc:a\tb', 'misc:quote\'"', 'misc:back\\slash',
    'save:Zed', 'save:alpha', 'save:alpha-1', 'save:alpha_1', 'save:alpha:1', 'save:ÄÖ', 'save:日本', 'save:🥷',
    'save:clan-x', 'save:clan-Y',
];

function sourceRows() {
    const rows = [];
    const stamp = (i) => `2026-12-0${1 + (i % 9)}T10:11:12.${String((i * 7919) % 1_000_000).padStart(6, '0')}Z`;
    const expires = (i) => (i % 3 === 0 ? `2027-01-02T03:04:05.${String(i).padStart(6, '0')}Z` : null);
    SPECIAL_KEYS.forEach((key, i) => rows.push({ key, value: VALUES[i % VALUES.length], expires_at: expires(i), updated_at: stamp(i) }));
    for (let i = 0; i < 300; i += 1) {
        const id = String(i).padStart(4, '0');
        const character = { name: `Shinobi ${id} 忍`, level: i % 99, bio: `line one\nline "two" ${i % 2 ? '🥷' : 'é'}`, tags: i % 4 ? ['a', i] : [] };
        const value = { character, inventory: VALUES[i % VALUES.length], flags: { done: i % 2 === 0, nothing: null } };
        // _writeSeq: a plain counter, missing, a string, or past the 15-digit guard.
        if (i % 5 === 1) value._writeSeq = i;
        else if (i % 5 === 2) value._writeSeq = String(i);
        else if (i % 5 === 3) value._writeSeq = 2 ** 53 - 1;
        rows.push({ key: `save:p${id}`, value, expires_at: expires(i), updated_at: i % 4 === 0 ? null : stamp(i) });
    }
    for (let i = 0; i < 80; i += 1) {
        rows.push({ key: `misc:${String(i).padStart(3, '0')}`, value: VALUES[(i * 3) % VALUES.length], expires_at: expires(i + 1), updated_at: stamp(i + 2) });
    }
    for (let i = 0; i < 40; i += 1) {
        rows.push({ key: `save-snapshot:p${String(i).padStart(4, '0')}:${1_700_000_000_000 + i}`, value: { character: { level: i } }, expires_at: null, updated_at: stamp(i) });
    }
    return rows;
}

/** The restore raises _writeSeq on player saves only: an object with a `character` object. */
function expectRaised(row) {
    return row.key.startsWith('save:') && !row.key.startsWith('save:clan-')
        && row.value !== null && typeof row.value === 'object' && !Array.isArray(row.value)
        && row.value.character !== null && typeof row.value.character === 'object';
}

/** Every row, as stored, in byte order: canonical jsonb text and pg's own Date parsing. */
async function storedRows(client, where = 'true') {
    const { rows } = await client.query(`
        select key, value, value::text as value_text,
               (case when jsonb_typeof(value) = 'object' then value - '_writeSeq' else value end)::text as value_without_seq,
               expires_at, updated_at
        from public.kv_store where ${where} order by convert_to(key, 'UTF8')`);
    return rows;
}

test('a v3 export of a real kv_store restores into an empty one, byte for byte, across collations', { skip: SKIP, timeout: 180_000 }, async (t) => {
    const suffix = randomBytes(6).toString('hex');
    const sourceName = `pgit_kvbackup_src_${suffix}`;
    const targetName = `pgit_kvbackup_dst_${suffix}`;
    const control = await openClient();
    const dir = await mkdtemp(join(tmpdir(), 'kv-backup-pg-'));
    let source;
    let target;
    const created = [];
    try {
        await createDatabase(control, sourceName, [`LC_COLLATE 'C' LC_CTYPE 'C'`]);
        created.push(sourceName);
        const targetLocale = await createDatabase(control, targetName, [
            `LOCALE_PROVIDER icu ICU_LOCALE 'en-US' LC_COLLATE 'C' LC_CTYPE 'C'`,
            `LC_COLLATE 'en_US.utf8' LC_CTYPE 'en_US.utf8'`,
            `LC_COLLATE 'C' LC_CTYPE 'C'`,
        ]);
        created.push(targetName);
        t.diagnostic(`source collation C; target ${targetLocale}`);
        source = await openClient(sourceName);
        target = await openClient(targetName);
        await createKvStore(source);
        await createKvStore(target);

        // The restore's schema check compares these exact strings.
        const columns = (await target.query(`
            select column_name, data_type, is_nullable from information_schema.columns
            where table_schema = 'public' and table_name = 'kv_store' order by ordinal_position`)).rows
            .map((column) => [column.column_name, column.data_type, column.is_nullable]);
        assert.deepEqual(columns, [
            ['key', 'text', 'NO'], ['value', 'jsonb', 'NO'],
            ['expires_at', 'timestamp with time zone', 'YES'], ['updated_at', 'timestamp with time zone', 'NO'],
        ]);

        // Written with plain single-row SQL, independent of the code under test.
        const input = sourceRows();
        for (const row of input) {
            await source.query(
                'insert into public.kv_store(key, value, expires_at, updated_at) values ($1, $2::jsonb, $3::timestamptz, coalesce($4::timestamptz, now()))',
                [row.key, JSON.stringify(row.value), row.expires_at, row.updated_at],
            );
        }
        const kept = input.filter((row) => !row.key.startsWith('save-snapshot:'));
        assert.ok(kept.length >= 400, 'a few hundred rows');

        // ── Export (encrypted, small pages so keyset paging runs many times) ──
        const file = join(dir, 'kv.shinobix-kv-v3.enc');
        const passphrase = 'pg integration passphrase';
        const exported = await exportBackupToFile(source, { file, passphrase, pageRows: 37, source: { endpoint: { host: 'pg-integration' }, database: sourceName } });
        assert.equal(exported.format, FORMAT_V3);
        assert.equal(exported.rowCount, kept.length, 'save-snapshot:* rows are left out by default');
        assert.equal(exported.saveCount, kept.filter((row) => row.key.startsWith('save:')).length);

        // The recorded digest is the v2 digest of every kept row in byte order,
        // read back by Postgres itself.
        const sourceKept = await storedRows(source, `key not like 'save-snapshot:%'`);
        assert.equal(exported.sha256, digestRows(sourceKept), 'digest = digestRows over the stored rows in byte order');

        // The file holds the rows in byte order, whatever the collation.
        const keysInFile = [];
        const reading = await openBackup(file, passphrase);
        for await (const row of reading.rows()) keysInFile.push(row.key);
        assert.deepEqual(keysInFile, [...kept.map((row) => row.key)].sort(byteOrder));
        assert.equal(reading.summary().sha256, exported.sha256);

        // ── Restore into the empty target ────────────────────────────────────
        const restored = await restoreRowsIntoTarget(target, await openBackup(file, passphrase), [], { batchRows: 64, verifyPageRows: 41 });
        assert.equal(restored.baseRowCount, exported.rowCount);
        assert.equal(restored.baseSha256, exported.sha256, 'the target digest matches the export');
        assert.equal(restored.saveCount, exported.saveCount);
        assert.ok(restored.representatives.length >= 2 && restored.representatives.every((sample) => sample.verified));
        assert.equal(restored.writeSeqRaised, kept.filter(expectRaised).length);

        const targetCollationDiffers = (await target.query(`select key from public.kv_store order by key`)).rows
            .map((row) => row.key).join('\n') !== keysInFile.join('\n');
        t.diagnostic(`target default order ${targetCollationDiffers ? 'DIFFERS from' : 'matches'} byte order`);

        // Row for row: key, canonical jsonb text, and both timestamps at the
        // millisecond precision the backup keeps.
        const after = await storedRows(target);
        assert.equal(after.length, sourceKept.length);
        const original = new Map(input.map((row) => [row.key, row]));
        for (let i = 0; i < after.length; i += 1) {
            const before = sourceKept[i];
            const now = after[i];
            assert.equal(now.key, before.key);
            assert.equal(now.expires_at?.getTime() ?? null, before.expires_at?.getTime() ?? null, `expires_at of ${before.key}`);
            assert.equal(now.updated_at.getTime(), before.updated_at.getTime(), `updated_at of ${before.key}`);
            if (!expectRaised(original.get(before.key))) {
                assert.equal(now.value_text, before.value_text, `value of ${before.key}`);
                continue;
            }
            assert.equal(now.value_without_seq, before.value_without_seq, `value of ${before.key} apart from _writeSeq`);
            const seq = before.value._writeSeq;
            const expected = typeof seq === 'number' && Number.isInteger(seq) && String(seq).length <= 15 ? seq + 1 : 1;
            assert.equal(now.value._writeSeq, expected, `_writeSeq of ${before.key}`);
        }
        // The jsonb null, the top-level scalars and the deep value came back as jsonb, not as text.
        const probes = ['', 'aaa', 'misc:a b', 'save:alpha-1', 'save:alpha:1', 'save:ÄÖ'];
        const types = Object.fromEntries((await target.query(`select key, jsonb_typeof(value) t from public.kv_store where key = any($1::text[])`, [probes])).rows.map((row) => [row.key, row.t]));
        assert.deepEqual(types, { '': 'null', aaa: 'string', 'misc:a b': 'number', 'save:alpha-1': 'boolean', 'save:alpha:1': 'array', 'save:ÄÖ': 'object' });
        assert.equal((await target.query(`select value::text v from public.kv_store where key = ''`)).rows[0].v, 'null', 'a jsonb null stays a jsonb null, not SQL NULL');

        // ── A failed restore rolls the whole target back ─────────────────────
        // Every key already exists, so the first batch insert hits the primary key.
        const digestBefore = digestRows(await storedRows(target));
        await assert.rejects(restoreRowsIntoTarget(target, await openBackup(file, passphrase), [], { batchRows: 64 }), /duplicate key|kv_store_pkey/);
        assert.equal(digestRows(await storedRows(target)), digestBefore, 'the refused restore left the target unchanged');
        await target.query('truncate public.kv_store');
        const tampered = await readFile(file);
        tampered[tampered.length - 1] ^= 0xff;
        const tamperedFile = join(dir, 'tampered.enc');
        await writeFile(tamperedFile, tampered);
        // The tag can fail while the file is still being opened or only once its rows are
        // read, depending on timing. Either refusal is right, so both run inside the check.
        await assert.rejects(async () => restoreRowsIntoTarget(target, await openBackup(tamperedFile, passphrase), [], { batchRows: 16 }), /wrong KV_BACKUP_PASSPHRASE|corrupt/);
        assert.equal(Number((await target.query('select count(*)::int n from public.kv_store')).rows[0].n), 0,
            'nothing from a file that fails its GCM tag stays in the target');

        // ── With --include-snapshots every row is kept ───────────────────────
        const withSnapshots = join(dir, 'kv-with-snapshots.backup');
        const all = await exportBackupToFile(source, { file: withSnapshots, includeSnapshots: true, pageRows: 50, source: null });
        assert.equal(all.rowCount, input.length);
        assert.equal(all.sha256, digestRows(await storedRows(source)));
        const inspected = await inspectBackupFile(withSnapshots, '');
        assert.equal(inspected.baseRowCount, input.length);
        assert.equal(inspected.baseSha256, all.sha256);
    } finally {
        await source?.end().catch(() => undefined);
        await target?.end().catch(() => undefined);
        for (const name of created) await control.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`).catch(() => undefined);
        await control.end().catch(() => undefined);
        await rm(dir, { recursive: true, force: true });
    }
});
