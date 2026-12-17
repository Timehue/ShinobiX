import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
    assertBaseOnlyRestore,
    assertNoLegacyOverlayExport,
    backupPassphrase,
    backupStorageTopology,
    captureBracketedStores,
    decodeBackupFile,
    decryptBackupBytes,
    encodeBackupFile,
    encryptBackupBytes,
    isEncryptedBackup,
    writeBackupFile,
    digestOverlay,
    digestRows,
    representativeRecords,
    restoreApplicationStoragePlan,
    sameConnection,
    sameDatabaseIdentity,
    validatePayload,
    validateTargetSchemaEvidence,
    verifyRestoreRepresentatives,
    exportBackupToFile,
    inspectBackupFile,
    openBackup,
    restoreRowsIntoTarget,
    RESTORE_RAISE_WRITE_SEQ_SQL,
    FORMAT_V3,
    exportPageSql,
    targetPageSql,
} from './kv-backup.mjs';

describe('v3 key order is collation independent', () => {
    it('pages the export and the v3 restore check in byte order, v2 checks in the default order', () => {
        for (const sql of [exportPageSql(false, 'k'), exportPageSql(true, 'k'), targetPageSql(true)]) {
            assert.match(sql, / where key ~>~ \$1/);
            assert.match(sql, / order by key using ~<~ limit \$2$/);
        }
        assert.match(exportPageSql(false, null), /where key not like 'save-snapshot:%' order by key using ~<~ limit \$1$/);
        assert.match(targetPageSql(false), /from public\.kv_store order by key using ~<~ limit \$1$/);
        // Legacy v2 sha256 was computed in the source's `order by key`.
        assert.equal(targetPageSql(true, false), 'select key, value, expires_at, updated_at from public.kv_store where key > $1 order by key limit $2');
    });
});

const baseRows = [
    { key: 'pvp:battle-1', value: { winner: 'alice' }, expires_at: null, updated_at: '2026-07-12T00:00:02.000Z' },
    { key: 'receipt:shop:1', value: { amount: 10 }, expires_at: null, updated_at: '2026-07-12T00:00:03.000Z' },
];
// The overlay section of a backup captured before the 2026-07-17 cutover.
const overlayEntries = [
    { key: 'save:alice', value: { character: { level: 3 } } },
    { key: 'save:clan-leaf', value: { members: ['alice'] } },
    { key: 'shared:imgfields:avatar', value: { alice: 'data:image/png;base64,AA==' } },
];

function payload() {
    return {
        format: 'shinobix-kv-v2',
        base: { rowCount: baseRows.length, rows: baseRows, sha256: digestRows(baseRows) },
        overlay: { patterns: ['save:*', 'shared:images*', 'shared:imgfields*'], keyCount: overlayEntries.length, entries: overlayEntries, sha256: digestOverlay(overlayEntries) },
    };
}

function baseOnlyPayload() {
    const rows = [
        ...baseRows,
        { key: 'save:alice', value: { character: { level: 3 } }, expires_at: null, updated_at: '2026-07-12T00:00:04.000Z' },
    ];
    return {
        format: 'shinobix-kv-v2',
        base: { rowCount: rows.length, rows, sha256: digestRows(rows) },
        overlay: { patterns: ['save:*', 'shared:images*', 'shared:imgfields*'], keyCount: 0, entries: [], sha256: digestOverlay([]) },
    };
}

describe('hybrid KV backup evidence helpers', () => {
    it('accepts an intact two-store payload and rejects either store when tampered', () => {
        const good = payload();
        assert.equal(validatePayload(good), good);
        assert.throws(() => validatePayload({ ...good, base: { ...good.base, rows: [{ ...baseRows[0], value: { tampered: true } }, baseRows[1]] } }), /base-store checksum/i);
        assert.throws(() => validatePayload({ ...good, overlay: { ...good.overlay, entries: [{ ...overlayEntries[0], value: { tampered: true } }, ...overlayEntries.slice(1)] } }), /overlay checksum/i);
    });

    it('rejects database-only v1 backups and incomplete overlay prefix coverage', () => {
        assert.throws(() => validatePayload({ format: 'shinobix-kv-v1', rows: [] }), /incomplete backup format/i);
        const good = payload();
        assert.throws(() => validatePayload({ ...good, overlay: { ...good.overlay, patterns: ['save:*'] } }), /prefix coverage/i);
        assert.throws(
            () => validatePayload({ ...good, overlay: { ...good.overlay, patterns: ['save:*', 'save:*', 'save:*'] } }),
            /prefix coverage/i,
        );
        const reordered = { ...good, overlay: { ...good.overlay, patterns: [...good.overlay.patterns].reverse() } };
        assert.equal(validatePayload(reordered), reordered);
    });

    it('rejects save topologies whose selected application store is empty or hides base-only saves', () => {
        const noSaves = {
            format: 'shinobix-kv-v2',
            base: { rowCount: baseRows.length, rows: baseRows, sha256: digestRows(baseRows) },
            overlay: { patterns: payload().overlay.patterns, keyCount: 0, entries: [], sha256: digestOverlay([]) },
        };
        assert.throws(() => validatePayload(noSaves), /no save:\* keys/i);

        const imageOnlyOverlay = overlayEntries.slice(2);
        const baseOnly = baseOnlyPayload();
        assert.throws(
            () => validatePayload({
                ...baseOnly,
                overlay: {
                    ...baseOnly.overlay,
                    keyCount: imageOnlyOverlay.length,
                    entries: imageOnlyOverlay,
                    sha256: digestOverlay(imageOnlyOverlay),
                },
            }),
            /no overlay save:\* keys/i,
        );

        const otherSaveOverlay = [{ key: 'save:bob', value: { character: { level: 2 } } }];
        assert.throws(
            () => validatePayload({
                ...baseOnly,
                overlay: {
                    ...baseOnly.overlay,
                    keyCount: otherSaveOverlay.length,
                    entries: otherSaveOverlay,
                    sha256: digestOverlay(otherSaveOverlay),
                },
            }),
            /hide 1 base-only save:\* key/i,
        );

        const duplicateSaveOverlay = [overlayEntries[0]];
        const covered = {
            ...baseOnly,
            overlay: {
                ...baseOnly.overlay,
                keyCount: duplicateSaveOverlay.length,
                entries: duplicateSaveOverlay,
                sha256: digestOverlay(duplicateSaveOverlay),
            },
        };
        assert.equal(validatePayload(covered), covered);

        const baseWithImageOnly = {
            ...covered,
            base: {
                rows: [
                    ...covered.base.rows,
                    { key: 'shared:images:base-only', value: { hidden: true }, expires_at: null, updated_at: '2026-07-12T00:00:05.000Z' },
                ],
            },
        };
        baseWithImageOnly.base.rowCount = baseWithImageOnly.base.rows.length;
        baseWithImageOnly.base.sha256 = digestRows(baseWithImageOnly.base.rows);
        assert.throws(() => validatePayload(baseWithImageOnly), /hide 1 base-only disk-routed key/i);
    });

    it('validates current base-only saves from PostgreSQL and restores them from the base store', async () => {
        // Since the cPanel overlay retirement (2026-07-17) every export records
        // zero overlay entries and saves live in the base rows; representative
        // saves are verified by reading the restored target database.
        const baseOnly = baseOnlyPayload();
        assert.equal(validatePayload(baseOnly), baseOnly);

        const plan = restoreApplicationStoragePlan(baseOnly.base.rows, baseOnly.overlay.entries);
        assert.deepEqual(plan, {
            expectedSaveStore: 'base-store',
            enableDiskOverlay: false,
            baseSaveCount: 1,
            overlaySaveCount: 0,
            saveCount: 1,
            targetOverlay: { kind: 'none' },
            targetOverlayDir: null,
            applicationValidation: {
                expectedSaveStore: 'base-store',
                enableDiskOverlay: false,
                requireDiskOverlay: false,
            },
        });

        const queriedKeys = [];
        const target = {
            async query(_sql, params) {
                const key = params[0];
                queriedKeys.push(key);
                const row = baseOnly.base.rows.find((candidate) => candidate.key === key);
                return { rowCount: row ? 1 : 0, rows: row ? [{ value: row.value }] : [] };
            },
        };
        const samples = await verifyRestoreRepresentatives(target, baseOnly, ['save:alice']);
        assert.equal(samples.length, 1);
        assert.equal(samples[0].category, 'player-save');
        assert.equal(samples[0].store, 'base');
        assert.deepEqual(queriedKeys, ['save:alice']);
    });

    it('selects redacted representatives with live saves sourced from the overlay', () => {
        // Inspecting a pre-cutover file still reports where each sample lived.
        const records = [
            ...overlayEntries.map((entry) => ({ ...entry, store: 'overlay' })),
            ...baseRows.map((row) => ({ ...row, store: 'base' })),
        ];
        const samples = representativeRecords(records);
        assert.deepEqual(samples.map((sample) => sample.category), ['player-save', 'clan', 'image', 'pvp', 'receipt']);
        assert.equal(samples[0].store, 'overlay');
        assert.ok(samples.every((sample) => /^[a-f0-9]{16}$/.test(sample.label)));
        assert.ok(samples.every((sample) => !JSON.stringify(sample).includes('alice')));
    });

    it('includes separately stored companion sanctuaries in restore-drill evidence', () => {
        const records = [
            { key: 'save:alice', value: { character: { level: 3 } }, store: 'base' },
            { key: 'pet-sanctuary:alice:meta', value: { total: 12, lastPage: 1 }, store: 'base' },
        ];
        const samples = representativeRecords(records);
        assert.deepEqual(samples.map((sample) => sample.category), ['player-save', 'pet-sanctuary']);
        assert.ok(samples.every((sample) => !JSON.stringify(sample).includes('alice')));
    });

    it('refuses to restore a pre-cutover overlay backup the server can no longer serve', async () => {
        // The file is still valid v2 evidence and can be inspected...
        assert.equal(validatePayload(payload()).overlay.keyCount, overlayEntries.length);
        // ...but restoring only its base rows would silently drop the saves that
        // lived on the overlay, so every restore entry point refuses it.
        assert.throws(() => assertBaseOnlyRestore(overlayEntries), /3 record\(s\) from the retired cPanel overlay/);
        assert.throws(() => restoreApplicationStoragePlan(baseRows, overlayEntries), /retired cPanel overlay/);
        assert.doesNotThrow(() => assertBaseOnlyRestore([]));
        await assert.rejects(
            () => verifyRestoreRepresentatives(
                { async query() { throw new Error('an overlay sample must not be read from the base store'); } },
                payload(),
                ['save:alice'],
            ),
            /is not a base-store record/,
        );
    });

    it('reports authoritative save counts from the selected store instead of adding stale copies', () => {
        const baseWithCopy = [
            ...baseRows,
            { key: 'save:alice', value: { stale: true }, expires_at: null, updated_at: '2026-07-12T00:00:01.000Z' },
        ];
        assert.deepEqual(backupStorageTopology(baseWithCopy, overlayEntries), {
            expectedSaveStore: 'disk',
            enableDiskOverlay: true,
            baseSaveCount: 1,
            overlaySaveCount: 2,
            saveCount: 2,
        });
        assert.deepEqual(backupStorageTopology(baseOnlyPayload().base.rows, []), {
            expectedSaveStore: 'base-store',
            enableDiskOverlay: false,
            baseSaveCount: 1,
            overlaySaveCount: 0,
            saveCount: 1,
        });
    });

    it('requires explicitly requested representative keys to exist', () => {
        const records = overlayEntries.map((entry) => ({ ...entry, store: 'overlay' }));
        assert.equal(representativeRecords(records, ['save:alice']).length, 1);
        assert.throws(() => representativeRecords(records, ['save:missing']), /not present/i);
    });

    it('refuses one generic database across users but distinguishes projects on a shared Supabase pooler', () => {
        assert.equal(sameConnection('postgres://source:one@db.example.com:5432/postgres', 'postgres://target:two@db.example.com:5432/postgres'), true);
        assert.equal(sameConnection('postgres://source:one@db.example.com:5432/postgres', 'postgres://target:two@other.example.com:5432/postgres'), false);
        const pooler = 'aws-0-us-east-1.pooler.supabase.com:6543/postgres';
        assert.equal(sameConnection(`postgres://postgres.project-a:one@${pooler}`, `postgres://postgres.project-b:two@${pooler}`), false);
        assert.equal(sameConnection(`postgres://postgres.project-a:one@${pooler}`, `postgres://migration.project-a:two@${pooler}`), true);
        assert.equal(sameConnection(`postgres://postgres:one@db.project-a.supabase.co:5432/postgres`, `postgres://postgres.project-a:two@${pooler}`), true);
    });

    it('uses Supabase project identity instead of a shared pooler server address after connecting', () => {
        const common = {
            database: 'postgres',
            serverAddressHash: 'shared-pooler-address',
            endpoint: {
                host: 'aws-0-us-east-1.pooler.supabase.com',
                port: '6543',
                database: 'postgres',
                sharedSupabasePooler: true,
            },
        };
        const source = { ...common, endpoint: { ...common.endpoint, userHash: 'source-user', supabaseProjectHash: 'project-a' } };
        const isolated = { ...common, endpoint: { ...common.endpoint, userHash: 'target-user', supabaseProjectHash: 'project-b' } };
        const sameProject = { ...common, endpoint: { ...common.endpoint, userHash: 'another-role', supabaseProjectHash: 'project-a' } };
        assert.equal(sameDatabaseIdentity(source, isolated), false);
        assert.equal(sameDatabaseIdentity(source, sameProject), true);
        assert.equal(sameDatabaseIdentity(
            { database: 'game', serverAddressHash: 'one-server', endpoint: {} },
            { database: 'game', serverAddressHash: 'one-server', endpoint: {} },
        ), true);
    });

    it('captures only an overlay bracketed by identical base-store reads', async () => {
        const changed = baseRows.map((row, index) => index ? row : { ...row, value: { changed: true } });
        const reads = [baseRows, changed, changed, changed];
        const result = await captureBracketedStores(async () => reads.shift(), async () => ({ entries: overlayEntries }));
        assert.equal(result.consistencyAttempt, 2);
        assert.deepEqual(result.rows, changed);
        let nonce = 0;
        await assert.rejects(
            () => captureBracketedStores(
                async () => [{ ...baseRows[0], value: { nonce: nonce++ } }],
                async () => ({ entries: overlayEntries }),
                2,
            ),
            /changed throughout/i,
        );
    });

    it('refuses the retired --legacy-overlay export instead of silently ignoring it', () => {
        assert.throws(() => assertNoLegacyOverlayExport(true), /--legacy-overlay was removed/);
        assert.doesNotThrow(() => assertNoLegacyOverlayExport(false));
    });

    it('requires the hardened Supabase table, indexes, RLS policy, and read-only anon grant', () => {
        const good = {
            columns: [
                { column_name: 'key', data_type: 'text', is_nullable: 'NO' },
                { column_name: 'value', data_type: 'jsonb', is_nullable: 'NO' },
                { column_name: 'expires_at', data_type: 'timestamp with time zone', is_nullable: 'YES' },
                { column_name: 'updated_at', data_type: 'timestamp with time zone', is_nullable: 'NO' },
            ],
            indexes: ['kv_store_pkey', 'kv_store_expires_at_idx', 'kv_store_key_pattern_idx'],
            rlsEnabled: true,
            anonReadPolicy: false,
            anonCanSelect: false,
            anonCanInsert: false,
            anonCanUpdate: false,
            anonCanDelete: false,
        };
        assert.equal(validateTargetSchemaEvidence(good), good);
        assert.throws(() => validateTargetSchemaEvidence({ ...good, rlsEnabled: false }), /RLS|privileges/i);
        // The retired Realtime read access must not come back (2026-10-12).
        assert.throws(() => validateTargetSchemaEvidence({ ...good, anonReadPolicy: true }), /RLS|privileges/i);
        assert.throws(() => validateTargetSchemaEvidence({ ...good, anonCanSelect: true }), /RLS|privileges/i);
        assert.throws(() => validateTargetSchemaEvidence({ ...good, anonCanInsert: true }), /RLS|privileges/i);
        assert.throws(() => validateTargetSchemaEvidence({ ...good, indexes: ['kv_store_pkey'] }), /missing index/i);
    });
});

describe('backup encryption at rest (L14)', () => {
    const PASS = 'correct horse battery staple';

    it('round-trips an encrypted backup and the file carries no plaintext', async () => {
        const good = baseOnlyPayload();
        const bytes = await encodeBackupFile(good, PASS);
        assert.equal(isEncryptedBackup(bytes), true);
        assert.equal(bytes.subarray(0, 7).toString('latin1'), 'SJKVENC');
        assert.equal(bytes[7], 1, 'format version byte');
        assert.equal(bytes.includes(Buffer.from('save:alice')), false);
        assert.deepEqual(await decodeBackupFile(bytes, PASS), good);
        // Fresh salt + IV every time.
        assert.notDeepEqual(await encodeBackupFile(good, PASS), bytes);
    });

    it('requires the right passphrase and detects tampering anywhere', async () => {
        const bytes = await encodeBackupFile(baseOnlyPayload(), PASS);
        await assert.rejects(decodeBackupFile(bytes, ''), /encrypted; set KV_BACKUP_PASSPHRASE/);
        await assert.rejects(decodeBackupFile(bytes, 'wrong'), /wrong KV_BACKUP_PASSPHRASE|corrupt/);
        for (const offset of [10, 30, 40, bytes.length - 1]) {
            const tampered = Buffer.from(bytes);
            tampered[offset] ^= 0xff;
            assert.throws(() => decryptBackupBytes(tampered, PASS), /wrong KV_BACKUP_PASSPHRASE|corrupt/, `byte ${offset}`);
        }
        assert.throws(() => decryptBackupBytes(bytes.subarray(0, 40), PASS), /truncated/);
        const futureVersion = Buffer.from(bytes);
        futureVersion[7] = 2;
        assert.throws(() => decryptBackupBytes(futureVersion, PASS), /unknown header or format version/);
    });

    it('still reads a plaintext gzip backup, with or without a passphrase', async () => {
        const good = baseOnlyPayload();
        const legacy = gzipSync(Buffer.from(JSON.stringify(good)));
        assert.equal(isEncryptedBackup(legacy), false);
        assert.deepEqual(await decodeBackupFile(legacy, ''), good);
        assert.deepEqual(await decodeBackupFile(legacy, PASS), good);
        // An unset passphrase writes plaintext, so the existing workflow keeps working.
        assert.deepEqual(await encodeBackupFile(good, ''), gzipSync(Buffer.from(JSON.stringify(good)), { level: 9 }));
    });

    it('encryption does not touch the pre-cutover restore refusal', async () => {
        const decoded = validatePayload(await decodeBackupFile(await encodeBackupFile(payload(), PASS), PASS));
        assert.throws(() => assertBaseOnlyRestore(decoded.overlay.entries), /retired cPanel overlay/);
    });

    it('reads the passphrase from KV_BACKUP_PASSPHRASE', () => {
        assert.equal(backupPassphrase({ KV_BACKUP_PASSPHRASE: 'x' }), 'x');
        assert.equal(backupPassphrase({}), '');
        assert.throws(() => encryptBackupBytes(Buffer.from('x'), ''), /passphrase is required/);
    });

    it('writes backup files owner-only (0600), tightening an existing file', { skip: process.platform === 'win32' && 'POSIX modes only' }, async () => {        const dir = await mkdtemp(join(tmpdir(), 'kv-backup-mode-'));
        try {
            const fresh = join(dir, 'nested', 'a.json.gz');
            await writeBackupFile(fresh, Buffer.from('x'));
            assert.equal((await stat(fresh)).mode & 0o777, 0o600);
            const existing = join(dir, 'b.json.gz');
            await writeFile(existing, 'old', { mode: 0o644 });
            await writeBackupFile(existing, Buffer.from('new'));
            assert.equal((await stat(existing)).mode & 0o777, 0o600);
            assert.equal((await readFile(existing)).toString(), 'new');
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });
});

// ── Streaming format v3 ─────────────────────────────────────────────────────

/**
 * A small in-memory stand-in for a pg client: enough SQL to page kv_store by
 * key, run the restore's batch insert, read one key, raise _writeSeq, and
 * roll a transaction back. Unknown SQL throws, so a new query is noticed.
 */
function fakeDb(initialRows = []) {
    let rows = structuredClone(initialRows);
    let snapshot = null;
    const log = [];
    const sorted = () => [...rows].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    return {
        log,
        get rows() { return sorted(); },
        async query(sql, params = []) {
            log.push(sql.trim().split('\n')[0]);
            if (/^begin/i.test(sql)) { snapshot = structuredClone(rows); return { rowCount: 0, rows: [] }; }
            if (sql === 'commit') { snapshot = null; return { rowCount: 0, rows: [] }; }
            if (sql === 'rollback') { rows = snapshot ?? rows; snapshot = null; return { rowCount: 0, rows: [] }; }
            if (sql.startsWith('insert into public.kv_store')) {
                const [keys, values, expires, updated] = params;
                keys.forEach((key, index) => {
                    if (rows.some((row) => row.key === key)) throw new Error(`duplicate key ${key}`);
                    rows.push({
                        key,
                        value: JSON.parse(values[index]),
                        expires_at: expires[index] ? new Date(expires[index]) : null,
                        updated_at: new Date(updated[index]),
                    });
                });
                return { rowCount: keys.length, rows: [] };
            }
            if (sql === RESTORE_RAISE_WRITE_SEQ_SQL) {
                let raised = 0;
                for (const row of rows) {
                    if (!row.key.startsWith('save:') || row.key.startsWith('save:clan-')) continue;
                    if (!row.value || typeof row.value !== 'object' || typeof row.value.character !== 'object') continue;
                    row.value = { ...row.value, _writeSeq: (Number.isInteger(row.value._writeSeq) ? row.value._writeSeq : 0) + 1 };
                    raised += 1;
                }
                return { rowCount: raised, rows: [] };
            }
            if (/where key = \$1/.test(sql)) {
                const row = rows.find((candidate) => candidate.key === params[0]);
                return { rowCount: row ? 1 : 0, rows: row ? [{ value: structuredClone(row.value) }] : [] };
            }
            if (/from public\.kv_store/.test(sql) && /limit \$\d/.test(sql)) {
                // v3 pages in byte order (~>~ / using ~<~); JS string order is
                // the same for the ASCII and BMP keys these tests use.
                const hasAfter = /key (?:~>~|>) \$1/.test(sql);
                const skipSnapshots = /not like 'save-snapshot:%'/.test(sql);
                const limit = params[params.length - 1];
                const page = sorted()
                    .filter((row) => (!hasAfter || row.key > params[0]) && !(skipSnapshots && row.key.startsWith('save-snapshot:')))
                    .slice(0, limit);
                return { rowCount: page.length, rows: structuredClone(page) };
            }
            throw new Error(`fake pg: unexpected SQL: ${sql}`);
        },
    };
}

function manyRows(count) {
    const rows = [];
    const at = Date.UTC(2026, 11, 1);
    for (let i = 0; i < count; i += 1) {
        const id = String(i).padStart(5, '0');
        const kind = i % 6;
        const key = kind === 0 ? `save:p${id}`
            : kind === 1 ? `save-snapshot:p${id}:${at + i}`
                : kind === 2 ? `pvp:battle-${id}`
                    : kind === 3 ? `receipt:shop:${id}`
                        : kind === 4 ? `save:clan-${id}`
                            : `misc:${id}`;
        const value = kind === 0 || kind === 1
            ? { character: { level: i % 99, name: `p${id}`, bio: 'line one\nline "two" — 忍' }, _writeSeq: i }
            : { n: i, text: 'x'.repeat(i % 50) };
        rows.push({
            key,
            value,
            expires_at: i % 7 === 0 ? new Date(at + 90 * 86400000 + i) : null,
            updated_at: new Date(at + i * 1000),
        });
    }
    return rows;
}

const sortedByKey = (rows) => [...rows].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
const withoutSnapshots = (rows) => rows.filter((row) => !row.key.startsWith('save-snapshot:'));
const withoutWriteSeq = (rows) => rows.map((row) => {
    if (!row.value || typeof row.value !== 'object') return row;
    const { _writeSeq: _seq, ...value } = row.value;
    return { ...row, value };
});

async function withTempDir(fn) {
    const dir = await mkdtemp(join(tmpdir(), 'kv-backup-v3-'));
    try { return await fn(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}

async function drain(handle) {
    const rows = [];
    for await (const row of handle.rows()) rows.push(row);
    return rows;
}

describe('streaming backup format v3', () => {
    const PASS = 'correct horse battery staple';
    const SOURCE = { endpoint: { host: 'fake' }, database: 'fake' };

    it('round-trips many rows as plaintext NDJSON, paged, and skips save-snapshot:* by default', async () => {
        await withTempDir(async (dir) => {
            const source = manyRows(3000);
            const db = fakeDb(source);
            const file = join(dir, 'plain.backup');
            const out = await exportBackupToFile(db, { file, pageRows: 97, source: SOURCE });
            const expected = sortedByKey(withoutSnapshots(source));
            assert.equal(out.format, FORMAT_V3);
            assert.equal(out.encrypted, false);
            assert.equal(out.includeSnapshots, false);
            assert.equal(out.rowCount, expected.length);
            assert.equal(out.sha256, digestRows(expected), 'v3 records the same digest v2 did');
            assert.match(db.log[0], /^begin isolation level repeatable read read only$/i, 'every page reads one snapshot');
            assert.ok(db.log.filter((sql) => /limit/.test(sql)).length > 20, 'paged, not one query');
            assert.ok(db.log.includes('commit'));

            const bytes = await readFile(file);
            assert.deepEqual([...bytes.subarray(0, 2)], [0x1f, 0x8b], 'plaintext v3 is gzip');
            const lines = gunzipSync(bytes).toString('utf8').trimEnd().split('\n');
            assert.equal(lines.length, expected.length + 2, 'header + one line per row + footer');
            assert.equal(JSON.parse(lines[0]).format, FORMAT_V3);
            assert.equal(JSON.parse(lines.at(-1)).t, 'footer');
            assert.deepEqual(JSON.parse(lines[0]).excludedPrefixes, ['save-snapshot:']);
            assert.ok(!lines.slice(1).some((line) => line.includes('save-snapshot:')), 'no snapshot rows');

            const handle = await openBackup(file, '');
            const rows = await drain(handle);
            assert.deepEqual(rows.map((row) => row.key), expected.map((row) => row.key));
            assert.deepEqual(rows[0].value, expected[0].value);
            assert.equal(handle.summary().sha256, out.sha256);

            const inspected = await inspectBackupFile(file, '');
            assert.equal(inspected.baseRowCount, expected.length);
            assert.equal(inspected.saveCount, expected.filter((row) => row.key.startsWith('save:')).length);
            assert.ok(inspected.representatives.length >= 3);
            assert.ok(inspected.representatives.every((sample) => !('key' in sample)), 'samples are redacted');

            const target = fakeDb();
            const restored = await restoreRowsIntoTarget(target, await openBackup(file, ''), [], { batchRows: 128, verifyPageRows: 113 });
            assert.equal(restored.baseRowCount, expected.length);
            assert.equal(restored.baseSha256, out.sha256, 'target digest matches the export');
            assert.ok(target.log.filter((sql) => sql.startsWith('insert')).length > 10, 'inserted in batches');
            assert.equal(restored.writeSeqRaised, expected.filter((row) => /^save:(?!clan-)/.test(row.key)).length);
            assert.deepEqual(withoutWriteSeq(target.rows), withoutWriteSeq(expected));
            const save = target.rows.find((row) => row.key === 'save:p00000');
            assert.equal(save.value._writeSeq, 1, 'restored saves are raised one above their backup counter');
        });
    });

    it('keeps save-snapshot:* rows with includeSnapshots', async () => {
        await withTempDir(async (dir) => {
            const source = manyRows(300);
            const file = join(dir, 'with-snapshots.backup');
            const out = await exportBackupToFile(fakeDb(source), { file, includeSnapshots: true, pageRows: 50, source: SOURCE });
            assert.equal(out.rowCount, source.length);
            assert.equal(out.sha256, digestRows(sortedByKey(source)));
            const inspected = await inspectBackupFile(file, '');
            assert.equal(inspected.includeSnapshots, true);
            assert.equal(inspected.baseRowCount, source.length);
        });
    });

    it('round-trips encrypted (envelope v2, tag at the end) and refuses wrong keys and tampering', async () => {
        await withTempDir(async (dir) => {
            const source = manyRows(1200);
            const file = join(dir, 'sealed.backup');
            const out = await exportBackupToFile(fakeDb(source), { file, passphrase: PASS, pageRows: 200, source: SOURCE });
            assert.equal(out.encrypted, true);
            const bytes = await readFile(file);
            assert.equal(bytes.subarray(0, 7).toString('latin1'), 'SJKVENC', 'the nightly workflow checks this header');
            assert.equal(bytes[7], 2, 'streaming envelope version');
            assert.equal(bytes.includes(Buffer.from('save:p')), false, 'no plaintext');

            const inspected = await inspectBackupFile(file, PASS);
            assert.equal(inspected.encrypted, true);
            assert.equal(inspected.baseSha256, out.sha256);

            await assert.rejects(openBackup(file, ''), /encrypted; set KV_BACKUP_PASSPHRASE/);
            await assert.rejects(inspectBackupFile(file, 'wrong'), /wrong KV_BACKUP_PASSPHRASE|corrupt/);

            const target = fakeDb();
            await restoreRowsIntoTarget(target, await openBackup(file, PASS), [], { batchRows: 100 });
            assert.deepEqual(withoutWriteSeq(target.rows), withoutWriteSeq(sortedByKey(withoutSnapshots(source))));

            // A flipped byte anywhere fails, and a restore that already inserted
            // rows is rolled back: GCM is only checked at the end of the stream.
            for (const offset of [12, 30, Math.floor(bytes.length / 2), bytes.length - 1]) {
                const tampered = Buffer.from(bytes);
                tampered[offset] ^= 0xff;
                const bad = join(dir, `tampered-${offset}.backup`);
                await writeFile(bad, tampered);
                const victim = fakeDb();
                await assert.rejects(
                    async () => restoreRowsIntoTarget(victim, await openBackup(bad, PASS), [], { batchRows: 50 }),
                    /wrong KV_BACKUP_PASSPHRASE|corrupt|truncated/,
                    `byte ${offset}`,
                );
                assert.equal(victim.rows.length, 0, `byte ${offset}: target rolled back`);
                assert.ok(!victim.log.includes('commit'), `byte ${offset}: never committed`);
            }
            const truncated = join(dir, 'truncated.backup');
            await writeFile(truncated, bytes.subarray(0, bytes.length - 40));
            await assert.rejects(inspectBackupFile(truncated, PASS), /wrong KV_BACKUP_PASSPHRASE|corrupt|truncated/);
        });
    });

    it('refuses a plaintext v3 file that lost its footer, gained a line, or had a row edited', async () => {
        await withTempDir(async (dir) => {
            const file = join(dir, 'plain.backup');
            await exportBackupToFile(fakeDb(manyRows(200)), { file, source: SOURCE });
            const lines = gunzipSync(await readFile(file)).toString('utf8').trimEnd().split('\n');
            const variant = async (name, body) => {
                const path = join(dir, name);
                await writeFile(path, gzipSync(Buffer.from(body.join('\n') + '\n')));
                return path;
            };
            await assert.rejects(inspectBackupFile(await variant('no-footer', lines.slice(0, -1)), ''), /no footer/);
            await assert.rejects(inspectBackupFile(await variant('after-footer', [...lines, lines[1]]), ''), /after its footer/);
            const edited = [...lines];
            edited[2] = edited[2].replace('"n":', '"n":1');
            await assert.rejects(inspectBackupFile(await variant('edited', edited), ''), /checksum or row count mismatch/);
            const target = fakeDb();
            await assert.rejects(
                async () => restoreRowsIntoTarget(target, await openBackup(await variant('edited-2', edited), ''), [], { batchRows: 10 }),
                /checksum or row count mismatch/,
            );
            assert.equal(target.rows.length, 0);
            assert.ok(target.log.includes('rollback'));
        });
    });

    it('refuses to export a database with no save:* keys and leaves no file behind', async () => {
        await withTempDir(async (dir) => {
            const db = fakeDb(manyRows(60).filter((row) => !row.key.startsWith('save:')));
            const file = join(dir, 'empty.backup');
            await assert.rejects(exportBackupToFile(db, { file, source: SOURCE }), /no save:\* keys/);
            await assert.rejects(stat(file), /ENOENT/);
            await assert.rejects(stat(`${file}.partial`), /ENOENT/);
            assert.ok(db.log.includes('rollback'));
        });
    });

    it('still reads and restores v2 files (envelope v1 and plaintext gzip)', async () => {
        await withTempDir(async (dir) => {
            const good = baseOnlyPayload();
            const sealed = join(dir, 'v2-sealed.json.gz');
            await writeFile(sealed, await encodeBackupFile(good, PASS));
            const plain = join(dir, 'v2-plain.json.gz');
            await writeFile(plain, gzipSync(Buffer.from(JSON.stringify(good))));
            for (const [file, passphrase, encrypted] of [[sealed, PASS, true], [plain, '', false]]) {
                const handle = await openBackup(file, passphrase);
                assert.equal(handle.format, 'shinobix-kv-v2');
                assert.equal(handle.encrypted, encrypted);
                assert.deepEqual(await drain(handle), good.base.rows);
                const inspected = await inspectBackupFile(file, passphrase);
                assert.equal(inspected.baseSha256, good.base.sha256);
                const target = fakeDb();
                const restored = await restoreRowsIntoTarget(target, await openBackup(file, passphrase), ['save:alice']);
                assert.equal(restored.baseRowCount, good.base.rowCount);
                assert.equal(restored.representatives[0].category, 'player-save');
                assert.equal(target.rows.length, good.base.rowCount);
            }
            // A pre-cutover overlay file still inspects but never restores, and
            // the refusal comes before the target is touched.
            const overlay = join(dir, 'v2-overlay.json.gz');
            await writeFile(overlay, await encodeBackupFile(payload(), PASS));
            assert.equal((await inspectBackupFile(overlay, PASS)).overlayKeyCount, overlayEntries.length);
            const target = fakeDb();
            await assert.rejects(restoreRowsIntoTarget(target, await openBackup(overlay, PASS)), /retired cPanel overlay/);
            assert.equal(target.log.length, 0);
        });
    });
});