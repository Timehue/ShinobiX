import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { chmod, mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { Readable, Transform, pipeline as pipeStreams } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { StringDecoder } from 'node:string_decoder';
import { pathToFileURL } from 'node:url';
import { createGunzip, createGzip, gzip, gunzip } from 'node:zlib';
import { promisify } from 'node:util';
import pg from 'pg';

const zip = promisify(gzip);
const unzip = promisify(gunzip);
const { Client } = pg;
// The v2 format keeps a separate overlay section for the prefixes the retired
// cPanel disk overlay used to hold. Exports since the 2026-07-17 cutover record
// it empty; the section is still validated so older files can be inspected.
const OVERLAY_PATTERNS = ['save:*', 'shared:images*', 'shared:imgfields*'];

function stableDigest(items, projector) {
    const hash = createHash('sha256');
    for (const item of items) hash.update(JSON.stringify(projector(item)) + '\n');
    return hash.digest('hex');
}

export function digestRows(rows) {
    return stableDigest(rows, (row) => [row.key, row.value, row.expires_at, row.updated_at]);
}

export function digestOverlay(entries) {
    return stableDigest(entries, (entry) => [entry.key, entry.value]);
}

function digestValue(value) {
    return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function validatePayload(payload) {
    if (payload?.format !== 'shinobix-kv-v2') throw new Error('Unsupported or incomplete backup format.');
    if (!Array.isArray(payload.base?.rows) || !Array.isArray(payload.overlay?.entries)) throw new Error('Backup stores are missing.');
    if (payload.base.rowCount !== payload.base.rows.length || payload.base.sha256 !== digestRows(payload.base.rows)) {
        throw new Error('Base-store checksum or row count mismatch.');
    }
    if (payload.overlay.keyCount !== payload.overlay.entries.length || payload.overlay.sha256 !== digestOverlay(payload.overlay.entries)) {
        throw new Error('Overlay checksum or key count mismatch.');
    }
    const patterns = payload.overlay.patterns;
    if (!Array.isArray(patterns)
        || patterns.length !== OVERLAY_PATTERNS.length
        || new Set(patterns).size !== OVERLAY_PATTERNS.length
        || OVERLAY_PATTERNS.some((pattern) => !patterns.includes(pattern))) {
        throw new Error('Overlay prefix coverage is incomplete.');
    }
    const keys = payload.overlay.entries.map((entry) => entry.key);
    if (new Set(keys).size !== keys.length || keys.some((key) => typeof key !== 'string' || !OVERLAY_PATTERNS.some((pattern) => key.startsWith(pattern.slice(0, -1))))) {
        throw new Error('Overlay contains duplicate or out-of-scope keys.');
    }
    validateBackupStorageTopology(payload.base.rows, payload.overlay.entries);
    return payload;
}

function safeKeyLabel(key) {
    return createHash('sha256').update(key).digest('hex').slice(0, 16);
}

function categoryForKey(key) {
    if (/^save:clan-/i.test(key) || /^clan:/i.test(key)) return 'clan';
    if (/^save:(?!admin\d*$|health-probe-)/i.test(key)) return 'player-save';
    if (/^pet-sanctuary:/i.test(key)) return 'pet-sanctuary';
    if (/^pvp:/i.test(key)) return 'pvp';
    if (/^receipt:/i.test(key)) return 'receipt';
    if (/^(world:|sector:)/i.test(key)) return 'world';
    if (/^shared:(images|imgfields)/i.test(key)) return 'image';
    return 'other';
}

export function representativeRecords(records, requestedKeys = []) {
    const byKey = new Map();
    for (const record of records) if (!byKey.has(record.key)) byKey.set(record.key, record);
    const chosen = [];
    if (requestedKeys.length) {
        for (const key of [...new Set(requestedKeys)]) {
            const record = byKey.get(key);
            if (!record) throw new Error(`Requested representative key was not present in the backup (label ${safeKeyLabel(key)}).`);
            chosen.push(record);
        }
    } else {
        const seen = new Set();
        for (const record of byKey.values()) {
            const category = categoryForKey(record.key);
            if (category === 'other' || seen.has(category)) continue;
            seen.add(category);
            chosen.push(record);
        }
    }
    return chosen.map((record) => ({
        label: safeKeyLabel(record.key),
        category: categoryForKey(record.key),
        store: record.store,
        valueSha256: digestValue(record.value),
    }));
}

function allRecords(payload) {
    return [
        ...payload.overlay.entries.map((entry) => ({ ...entry, store: 'overlay' })),
        ...payload.base.rows.map((row) => ({ key: row.key, value: row.value, store: 'base' })),
    ];
}

/**
 * Describe the authoritative save store represented by a backup/restore pair.
 *
 * A non-empty overlay means the backup was captured before the 2026-07-17
 * cutover, while the retired cPanel overlay held every disk-routed prefix; such
 * a file can be inspected but no longer restored (assertBaseOnlyRestore). An
 * explicitly empty overlay is the current shape: saves live in the PostgreSQL
 * base rows.
 */
export function backupStorageTopology(baseRows, overlayEntries) {
    const baseSaveCount = baseRows.filter((row) => String(row.key).startsWith('save:')).length;
    const overlaySaveCount = overlayEntries.filter((entry) => String(entry.key).startsWith('save:')).length;
    const enableDiskOverlay = overlayEntries.length > 0;
    return {
        expectedSaveStore: enableDiskOverlay ? 'disk' : 'base-store',
        enableDiskOverlay,
        baseSaveCount,
        overlaySaveCount,
        // Count the saves in the store that the restored application will
        // actually read. Do not add the stores: a rollback backup may contain a
        // stale/base copy of a save whose authoritative value is in the overlay.
        saveCount: enableDiskOverlay ? overlaySaveCount : baseSaveCount,
    };
}

/**
 * Reject a payload whose selected application store would hide every save, or
 * would hide save keys that exist only in the base store. Duplicate base rows
 * remain valid for retired-overlay rollback backups when the overlay contains
 * the same keys and is therefore unambiguously authoritative.
 */
export function validateBackupStorageTopology(baseRows, overlayEntries) {
    const topology = backupStorageTopology(baseRows, overlayEntries);
    if (!topology.enableDiskOverlay) {
        if (topology.baseSaveCount === 0) {
            throw new Error('Base-only backup contains no save:* keys; refusing an incomplete backup.');
        }
        return topology;
    }
    if (topology.overlaySaveCount === 0) {
        throw new Error('Overlay backup contains no overlay save:* keys; enabling it would hide base-store saves.');
    }
    const overlayKeys = new Set(overlayEntries.map((entry) => String(entry.key)));
    const overlaySaveKeys = new Set(
        overlayEntries.filter((entry) => String(entry.key).startsWith('save:')).map((entry) => String(entry.key)),
    );
    const hiddenBaseSaveCount = baseRows.filter(
        (row) => String(row.key).startsWith('save:') && !overlaySaveKeys.has(String(row.key)),
    ).length;
    if (hiddenBaseSaveCount > 0) {
        throw new Error(`Overlay backup would hide ${hiddenBaseSaveCount} base-only save:* key(s); refusing a split-store restore.`);
    }
    const hiddenBaseRoutedCount = baseRows.filter((row) => {
        const key = String(row.key);
        return OVERLAY_PATTERNS.some((pattern) => key.startsWith(pattern.slice(0, -1))) && !overlayKeys.has(key);
    }).length;
    if (hiddenBaseRoutedCount > 0) {
        throw new Error(`Overlay backup would hide ${hiddenBaseRoutedCount} base-only disk-routed key(s); refusing a split-store restore.`);
    }
    return topology;
}

/**
 * Refuse a restore the current server could not serve. A non-empty overlay
 * section means the backup was captured while saves lived on the retired cPanel
 * disk overlay (before the 2026-07-17 cutover). The server dropped overlay
 * support on 2026-10-02 and reads every key from PostgreSQL, so restoring only
 * the base rows would silently lose those saves.
 */
export function assertBaseOnlyRestore(overlayEntries) {
    if (!overlayEntries.length) return;
    throw new Error(
        `This backup holds ${overlayEntries.length} record(s) from the retired cPanel overlay (captured before the 2026-07-17 cutover). `
        + 'The server removed overlay support on 2026-10-02 and reads every key from PostgreSQL, so it cannot serve this restore. '
        + 'Use `inspect` to read it, or restore it with a checkout from before the overlay removal.',
    );
}

/** The cPanel KV proxy is gone, so there is no legacy overlay left to capture. */
export function assertNoLegacyOverlayExport(requested) {
    if (!requested) return;
    throw new Error('--legacy-overlay was removed with the cPanel overlay on 2026-10-02; every key is captured from DATABASE_URL.');
}

export function restoreApplicationStoragePlan(baseRows, overlayEntries) {
    assertBaseOnlyRestore(overlayEntries);
    const topology = validateBackupStorageTopology(baseRows, overlayEntries);
    return {
        ...topology,
        targetOverlay: { kind: 'none' },
        targetOverlayDir: null,
        applicationValidation: {
            expectedSaveStore: topology.expectedSaveStore,
            enableDiskOverlay: false,
            requireDiskOverlay: false,
        },
    };
}

function argsOf(argv) {
    const values = new Map();
    for (let i = 0; i < argv.length; i += 1) {
        const token = argv[i];
        if (!token.startsWith('--')) continue;
        const current = values.get(token) ?? [];
        const next = argv[i + 1];
        current.push(next && !next.startsWith('--') ? next : '');
        values.set(token, current);
        if (next && !next.startsWith('--')) i += 1;
    }
    return {
        one(name) { return values.get(name)?.at(-1) ?? ''; },
        all(name) { return values.get(name) ?? []; },
        has(name) { return values.has(name); },
    };
}

function redactConnection(url) {
    if (!url) return null;
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const username = decodeURIComponent(parsed.username);
    const pooler = /(^|\.)pooler\.supabase\.com$/i.test(host);
    const directProject = /^db\.([a-z0-9-]+)\.supabase\.co$/i.exec(host)?.[1] ?? null;
    const poolerProject = pooler && username.includes('.') ? username.slice(username.lastIndexOf('.') + 1) : null;
    const supabaseProject = directProject || poolerProject;
    return {
        protocol: parsed.protocol,
        host,
        port: parsed.port || '5432',
        database: parsed.pathname.replace(/^\//, ''),
        userHash: safeKeyLabel(username),
        supabaseProjectHash: supabaseProject ? safeKeyLabel(supabaseProject.toLowerCase()) : null,
        sharedSupabasePooler: pooler,
    };
}

export function sameConnection(sourceUrl, targetUrl) {
    if (!sourceUrl || !targetUrl) return false;
    const source = redactConnection(sourceUrl);
    const target = redactConnection(targetUrl);
    if (source.database !== target.database) return false;
    if (source.supabaseProjectHash && target.supabaseProjectHash) {
        return source.supabaseProjectHash === target.supabaseProjectHash;
    }
    if (source.protocol !== target.protocol || source.host !== target.host || source.port !== target.port) return false;
    // A Supabase pooler endpoint is shared by many projects. If a project ref
    // cannot be parsed, only an identical user is safe to classify as the same
    // target; generic PostgreSQL endpoints still identify one database across
    // multiple roles and remain fail-closed.
    if (source.sharedSupabasePooler || target.sharedSupabasePooler) return source.userHash === target.userHash;
    return true;
}

/** Compare connected identities without treating a shared Supabase pooler host
 * or server address as proof that two project-scoped databases are the same. */
export function sameDatabaseIdentity(source, target) {
    if (!source || !target || source.database !== target.database) return false;
    const sourceProject = source.endpoint?.supabaseProjectHash;
    const targetProject = target.endpoint?.supabaseProjectHash;
    if (sourceProject && targetProject) return sourceProject === targetProject;
    if (source.endpoint?.sharedSupabasePooler || target.endpoint?.sharedSupabasePooler) {
        return source.endpoint?.host === target.endpoint?.host
            && source.endpoint?.port === target.endpoint?.port
            && source.endpoint?.database === target.endpoint?.database
            && source.endpoint?.userHash === target.endpoint?.userHash;
    }
    return source.serverAddressHash === target.serverAddressHash;
}

/**
 * The overlay section every export records: empty, because the cPanel overlay
 * it described was retired (2026-07-17) and its code removed (2026-10-02).
 * Keeping the section keeps the v2 format valid end to end, and saves are
 * captured from the base rows.
 */
function retiredOverlayRecord() {
    return {
        source: { kind: 'retired-base-only' },
        patterns: OVERLAY_PATTERNS,
        consistencyPasses: 0,
        keyCount: 0,
        saveCount: 0,
        sha256: digestOverlay([]),
        entries: [],
    };
}

export async function captureBracketedStores(readBase, readStableOverlay, maxAttempts = 3) {
    for (let consistencyAttempt = 1; consistencyAttempt <= maxAttempts; consistencyAttempt += 1) {
        const before = await readBase();
        const overlay = await readStableOverlay();
        const after = await readBase();
        if (before.length === after.length && digestRows(before) === digestRows(after)) {
            return { rows: after, overlay, consistencyAttempt };
        }
    }
    throw new Error('Base store changed throughout the export window; enable the gameplay-mutation freeze and retry.');
}

async function connect(url, label) {
    if (!url) throw new Error(`${label} is required.`);
    const client = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
    await client.connect();
    return client;
}

async function identity(client, url) {
    const { rows } = await client.query(`select current_database() db, current_user db_user, inet_server_addr()::text host, inet_server_port() port`);
    return {
        endpoint: redactConnection(url), database: rows[0].db,
        databaseUserHash: safeKeyLabel(rows[0].db_user),
        serverAddressHash: safeKeyLabel(`${rows[0].host}:${rows[0].port}`),
    };
}

export function validateTargetSchemaEvidence(evidence) {
    const expectedColumns = [
        ['key', 'text', 'NO'],
        ['value', 'jsonb', 'NO'],
        ['expires_at', 'timestamp with time zone', 'YES'],
        ['updated_at', 'timestamp with time zone', 'NO'],
    ];
    const actualColumns = evidence.columns.map((column) => [column.column_name, column.data_type, column.is_nullable]);
    if (JSON.stringify(actualColumns) !== JSON.stringify(expectedColumns)) throw new Error('Target kv_store schema does not match supabase-schema.sql.');
    for (const name of ['kv_store_pkey', 'kv_store_expires_at_idx', 'kv_store_key_pattern_idx']) {
        if (!evidence.indexes.includes(name)) throw new Error(`Target schema is missing index ${name}.`);
    }
    // Hardened since 2026-10-12: RLS on and the anon role with no policy and no
    // privilege at all (supabase-migrations/2026-10-12_drop_anon_kv_read.sql).
    if (!evidence.rlsEnabled || evidence.anonReadPolicy || evidence.anonCanSelect || evidence.anonCanInsert || evidence.anonCanUpdate || evidence.anonCanDelete) {
        throw new Error('Target kv_store RLS or anon privileges do not match the hardened schema. Apply the current supabase-schema.sql (or supabase-migrations/2026-10-12_drop_kv_store_from_realtime.sql then 2026-10-12_drop_anon_kv_read.sql) to the target first.');
    }
    return evidence;
}

async function inspectTargetSchema(client) {
    const columns = (await client.query(`
        select column_name, data_type, is_nullable
        from information_schema.columns
        where table_schema = 'public' and table_name = 'kv_store'
        order by ordinal_position
    `)).rows;
    const indexes = (await client.query(`
        select indexname from pg_indexes
        where schemaname = 'public' and tablename = 'kv_store'
    `)).rows.map((row) => row.indexname);
    const controls = (await client.query(`
        select
            coalesce((select relrowsecurity from pg_class where oid = 'public.kv_store'::regclass), false) as rls_enabled,
            exists(select 1 from pg_policies where schemaname = 'public' and tablename = 'kv_store' and policyname = 'kv_store_anon_select') as anon_read_policy,
            has_table_privilege('anon', 'public.kv_store', 'SELECT') as anon_can_select,
            has_table_privilege('anon', 'public.kv_store', 'INSERT') as anon_can_insert,
            has_table_privilege('anon', 'public.kv_store', 'UPDATE') as anon_can_update,
            has_table_privilege('anon', 'public.kv_store', 'DELETE') as anon_can_delete
    `)).rows[0];
    return validateTargetSchemaEvidence({
        columns,
        indexes,
        rlsEnabled: controls.rls_enabled,
        anonReadPolicy: controls.anon_read_policy,
        anonCanSelect: controls.anon_can_select,
        anonCanInsert: controls.anon_can_insert,
        anonCanUpdate: controls.anon_can_update,
        anonCanDelete: controls.anon_can_delete,
    });
}

async function writeJson(path, value) {
    const absolute = resolve(path);
    await mkdir(dirname(absolute), { recursive: true });
    await writeFile(absolute, JSON.stringify(value, null, 2) + '\n');
    return absolute;
}

// ── Encryption at rest ──────────────────────────────────────────────────────
//
// A backup holds every kv_store row: password hashes, recovery digests,
// session epochs, IP and fingerprint linkage. When KV_BACKUP_PASSPHRASE is set
// the gzip bytes are sealed with AES-256-GCM under a key derived by scrypt.
// Envelope v1 below (whole-buffer, tag up front) is what format v2 files use;
// exports now write format v3 in the streaming envelope v2 (see further down).
//
//   bytes 0-7   magic "SJKVENC" + format version (0x01)
//   bytes 8-23   scrypt salt (random, 16 bytes)
//   bytes 24-35  GCM IV (random, 12 bytes)
//   bytes 36-51  GCM auth tag (16 bytes)
//   bytes 52-    ciphertext of the gzip stream
//
// The first 36 bytes (magic, salt, IV) are bound as additional authenticated
// data, so a tampered header fails just like tampered ciphertext. A file that
// starts with the gzip magic instead is a plaintext backup and still restores.
const ENCRYPTED_MAGIC = Buffer.from([0x53, 0x4a, 0x4b, 0x56, 0x45, 0x4e, 0x43, 0x01]); // "SJKVENC" v1
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = ENCRYPTED_MAGIC.length + SALT_BYTES + IV_BYTES;
// N=2^15, r=8: ~32 MiB and ~160 ms (measured on the dev machine), once per file.
const SCRYPT_PARAMS = { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export function backupPassphrase(env = process.env) {
    return String(env.KV_BACKUP_PASSPHRASE ?? '');
}

export function isEncryptedBackup(bytes) {
    return Buffer.isBuffer(bytes) && bytes.length >= ENCRYPTED_MAGIC.length
        && bytes.subarray(0, ENCRYPTED_MAGIC.length).equals(ENCRYPTED_MAGIC);
}

function backupKey(passphrase, salt) {
    return scryptSync(passphrase, salt, 32, SCRYPT_PARAMS);
}

export function encryptBackupBytes(plain, passphrase) {
    if (!passphrase) throw new Error('A passphrase is required to encrypt a backup.');
    const salt = randomBytes(SALT_BYTES);
    const iv = randomBytes(IV_BYTES);
    const header = Buffer.concat([ENCRYPTED_MAGIC, salt, iv]);
    const cipher = createCipheriv('aes-256-gcm', backupKey(passphrase, salt), iv);
    cipher.setAAD(header);
    const body = Buffer.concat([cipher.update(plain), cipher.final()]);
    return Buffer.concat([header, cipher.getAuthTag(), body]);
}

export function decryptBackupBytes(bytes, passphrase) {
    if (!isEncryptedBackup(bytes)) throw new Error('Not an encrypted backup (unknown header or format version).');
    if (!passphrase) throw new Error('This backup is encrypted; set KV_BACKUP_PASSPHRASE to read it.');
    if (bytes.length < HEADER_BYTES + TAG_BYTES) throw new Error('Encrypted backup is truncated.');
    const header = bytes.subarray(0, HEADER_BYTES);
    const salt = bytes.subarray(ENCRYPTED_MAGIC.length, ENCRYPTED_MAGIC.length + SALT_BYTES);
    const iv = bytes.subarray(ENCRYPTED_MAGIC.length + SALT_BYTES, HEADER_BYTES);
    const tag = bytes.subarray(HEADER_BYTES, HEADER_BYTES + TAG_BYTES);
    const decipher = createDecipheriv('aes-256-gcm', backupKey(passphrase, salt), iv);
    decipher.setAAD(header);
    decipher.setAuthTag(tag);
    try {
        return Buffer.concat([decipher.update(bytes.subarray(HEADER_BYTES + TAG_BYTES)), decipher.final()]);
    } catch {
        throw new Error('Could not decrypt the backup: wrong KV_BACKUP_PASSPHRASE, or the file is corrupt.');
    }
}

/** The bytes a backup file holds for this payload: gzip, sealed when a passphrase is given. */
export async function encodeBackupFile(payload, passphrase) {
    const gz = await zip(Buffer.from(JSON.stringify(payload)), { level: 9 });
    return passphrase ? encryptBackupBytes(gz, passphrase) : gz;
}

/** Parse a backup file's bytes, encrypted or plaintext (older backups). */
export async function decodeBackupFile(bytes, passphrase) {
    const gz = isEncryptedBackup(bytes) ? decryptBackupBytes(bytes, passphrase) : bytes;
    return JSON.parse((await unzip(gz)).toString('utf8'));
}

/** Write a backup readable by its owner only (0600). */
export async function writeBackupFile(file, bytes) {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, bytes, { mode: 0o600 });
    // `mode` only applies when the file is created; tighten a pre-existing one.
    await chmod(file, 0o600).catch(() => undefined);
}

function warnPlaintextBackup() {
    console.warn([
        '',
        '!!! ====================================================================== !!!',
        '!!! WARNING: KV_BACKUP_PASSPHRASE is not set. This backup is written       !!!',
        '!!! UNENCRYPTED. It contains password hashes, recovery digests and player  !!!',
        '!!! IP addresses. Set KV_BACKUP_PASSPHRASE to encrypt it (AES-256-GCM).    !!!',
        '!!! ====================================================================== !!!',
        '',
    ].join('\n'));
}

// ── Streaming format v3 ─────────────────────────────────────────────────────
//
// v2 held the whole table in one JSON document, so one `JSON.stringify` (on
// export) and one `JSON.parse` (on restore) had to fit in a single V8 string,
// which is capped at ~512 MB. Ninety days of `save-snapshot:*` rows put the
// table past that, and the export threw `Invalid string length`. v3 never holds
// the table in one string:
//
//   gzip( NDJSON )            one JSON object per line:
//     line 1      {"t":"header","format":"shinobix-kv-v3","createdAt",...,"source",
//                  "consistency":"repeatable-read-snapshot","includeSnapshots",
//                  "excludedPrefixes"}
//     lines 2..n  {"t":"row","key","value","expires_at","updated_at"}  in key order
//     last line   {"t":"footer","rowCount","sha256","saveCount","completedAt"}
//
// `sha256` is the same row digest v2 recorded (digestRows), computed as the rows
// stream past. A file without its footer is truncated and is refused.
//
// Sealed (KV_BACKUP_PASSPHRASE set), the gzip bytes go through AES-256-GCM as a
// stream. GCM's tag is only known once the last byte is sealed, so envelope v2
// puts it at the END:
//
//   bytes 0-7    magic "SJKVENC" + envelope version (0x02)
//   bytes 8-23   scrypt salt (16)      bytes 24-35  GCM IV (12)
//   bytes 36..   ciphertext of the gzip stream
//   last 16      GCM auth tag
//
// The 36 header bytes are bound as AAD, as in envelope v1. Decryption releases
// plaintext before the tag is checked, so nothing acts on it irreversibly until
// the stream has ended cleanly: a restore inserts inside a transaction that
// commits only after the tag, the footer and the digest all check out.
//
// Older files still read: envelope v1 (tag up front) and plaintext gzip holding
// one v2 JSON document are decoded whole, as before.
export const FORMAT_V3 = 'shinobix-kv-v3';
export const SNAPSHOT_PREFIX = 'save-snapshot:';
const ENCRYPTED_MAGIC_V2 = Buffer.from([0x53, 0x4a, 0x4b, 0x56, 0x45, 0x4e, 0x43, 0x02]); // "SJKVENC" v2 (streaming)
const GZIP_MAGIC = Buffer.from([0x1f, 0x8b]);
const DECRYPT_FAILED = 'Could not decrypt the backup: wrong KV_BACKUP_PASSPHRASE, or the file is corrupt.';
export const DEFAULT_EXPORT_PAGE_ROWS = 500;
const RESTORE_BATCH_ROWS = 500;
const RESTORE_BATCH_BYTES = 8 * 1024 * 1024;

/** Incremental form of digestRows: the same bytes, one row at a time. */
export function createRowDigest() {
    const hash = createHash('sha256');
    let count = 0;
    return {
        add(row) {
            hash.update(JSON.stringify([row.key, row.value, row.expires_at, row.updated_at]) + '\n');
            count += 1;
        },
        get count() { return count; },
        hex() { return hash.copy().digest('hex'); },
    };
}

/** Streaming AES-256-GCM seal, envelope v2: header first, auth tag last. */
export function createEncryptStream(passphrase) {
    if (!passphrase) throw new Error('A passphrase is required to encrypt a backup.');
    const salt = randomBytes(SALT_BYTES);
    const iv = randomBytes(IV_BYTES);
    const header = Buffer.concat([ENCRYPTED_MAGIC_V2, salt, iv]);
    const cipher = createCipheriv('aes-256-gcm', backupKey(passphrase, salt), iv);
    cipher.setAAD(header);
    let headerSent = false;
    const sendHeader = (stream) => { if (!headerSent) { stream.push(header); headerSent = true; } };
    return new Transform({
        transform(chunk, _encoding, callback) {
            sendHeader(this);
            callback(null, cipher.update(chunk));
        },
        flush(callback) {
            sendHeader(this);
            this.push(cipher.final());
            this.push(cipher.getAuthTag());
            callback();
        },
    });
}

/**
 * Streaming open of envelope v2. Holds back the trailing 16 bytes (the tag) and
 * verifies them in flush(); a wrong passphrase, a tampered byte or a truncated
 * file fails the stream there at the latest.
 */
export function createDecryptStream(passphrase) {
    let head = Buffer.alloc(0);
    let tail = Buffer.alloc(0);
    let decipher = null;
    return new Transform({
        transform(chunk, _encoding, callback) {
            try {
                let body = chunk;
                if (!decipher) {
                    head = Buffer.concat([head, chunk]);
                    if (head.length < HEADER_BYTES) return callback();
                    const header = head.subarray(0, HEADER_BYTES);
                    if (!header.subarray(0, ENCRYPTED_MAGIC_V2.length).equals(ENCRYPTED_MAGIC_V2)) {
                        throw new Error('Not a streaming encrypted backup (unknown header or format version).');
                    }
                    if (!passphrase) throw new Error('This backup is encrypted; set KV_BACKUP_PASSPHRASE to read it.');
                    const salt = header.subarray(ENCRYPTED_MAGIC_V2.length, ENCRYPTED_MAGIC_V2.length + SALT_BYTES);
                    const iv = header.subarray(ENCRYPTED_MAGIC_V2.length + SALT_BYTES, HEADER_BYTES);
                    decipher = createDecipheriv('aes-256-gcm', backupKey(passphrase, salt), iv);
                    decipher.setAAD(Buffer.from(header));
                    body = head.subarray(HEADER_BYTES);
                    head = null;
                }
                const buffered = Buffer.concat([tail, body]);
                if (buffered.length <= TAG_BYTES) { tail = buffered; return callback(); }
                tail = Buffer.from(buffered.subarray(buffered.length - TAG_BYTES));
                return callback(null, decipher.update(buffered.subarray(0, buffered.length - TAG_BYTES)));
            } catch (error) {
                return callback(error);
            }
        },
        flush(callback) {
            if (!decipher || tail.length < TAG_BYTES) return callback(new Error('Encrypted backup is truncated.'));
            try {
                decipher.setAuthTag(tail);
                this.push(decipher.final());
                return callback();
            } catch {
                return callback(new Error(DECRYPT_FAILED));
            }
        },
    });
}

async function* splitLines(stream) {
    const decoder = new StringDecoder('utf8');
    let pending = '';
    for await (const chunk of stream) {
        pending += decoder.write(chunk);
        let start = 0;
        let newline;
        while ((newline = pending.indexOf('\n', start)) >= 0) {
            yield pending.slice(start, newline);
            start = newline + 1;
        }
        pending = pending.slice(start);
    }
    pending += decoder.end();
    if (pending.length) yield pending;
}

async function sniffEnvelope(file) {
    const handle = await open(file, 'r');
    try {
        const probe = Buffer.alloc(ENCRYPTED_MAGIC.length);
        const { bytesRead } = await handle.read(probe, 0, probe.length, 0);
        const head = probe.subarray(0, bytesRead);
        if (head.length === ENCRYPTED_MAGIC.length && head.equals(ENCRYPTED_MAGIC)) return 'enc-v1';
        if (head.length === ENCRYPTED_MAGIC_V2.length && head.equals(ENCRYPTED_MAGIC_V2)) return 'enc-v2';
        if (head.length >= 2 && head.subarray(0, 2).equals(GZIP_MAGIC)) return 'gzip';
        return 'unknown';
    } finally {
        await handle.close();
    }
}

function legacyHandle(payload, encrypted) {
    validatePayload(payload);
    const saveCount = payload.base.rows.filter((row) => String(row.key).startsWith('save:')).length;
    return {
        format: payload.format,
        encrypted,
        payload,
        createdAt: payload.createdAt,
        source: payload.source,
        includeSnapshots: true,
        overlayEntries: payload.overlay.entries,
        async *rows() { yield* payload.base.rows; },
        summary() { return { rowCount: payload.base.rowCount, sha256: payload.base.sha256, saveCount }; },
        close() {},
    };
}

function parseLine(line) {
    try { return JSON.parse(line); } catch { throw new Error('Backup line is not valid JSON; the file is corrupt or truncated.'); }
}

/**
 * Open a backup of any supported format. A v2 file is decoded whole (as it
 * always was). A v3 file is read up to its header line only; `rows()` streams
 * the rest and throws at the end unless the footer, row count and digest match.
 * `summary()` is valid once `rows()` has been drained.
 */
export async function openBackup(file, passphrase) {
    const envelope = await sniffEnvelope(file);
    if (envelope === 'enc-v1') return legacyHandle(await decodeBackupFile(await readFile(file), passphrase), true);
    if (envelope === 'unknown') throw new Error('Unrecognised backup file: neither gzip nor an SJKVENC envelope.');
    const encrypted = envelope === 'enc-v2';
    if (encrypted && !passphrase) throw new Error('This backup is encrypted; set KV_BACKUP_PASSPHRASE to read it.');
    const source = createReadStream(file);
    const stages = encrypted ? [source, createDecryptStream(passphrase), createGunzip()] : [source, createGunzip()];
    const output = pipeStreams(...stages, () => undefined);
    const friendly = (error) => {
        if (typeof error?.code === 'string' && error.code.startsWith('Z_')) {
            return new Error(encrypted ? DECRYPT_FAILED : 'Backup is not a valid gzip stream; the file is corrupt or truncated.');
        }
        return error;
    };
    const lines = splitLines(output)[Symbol.asyncIterator]();
    const close = () => { source.destroy(); output.destroy(); };
    let first;
    try {
        first = await lines.next();
    } catch (error) {
        close();
        throw friendly(error);
    }
    if (first.done) { close(); throw new Error('Backup file is empty.'); }
    const header = parseLine(first.value);
    if (header?.format === 'shinobix-kv-v2') {
        // A v2 document is one line, so reaching it means the stream ended.
        close();
        return legacyHandle(header, encrypted);
    }
    if (header?.t !== 'header' || header.format !== FORMAT_V3) {
        close();
        throw new Error('Unsupported or incomplete backup format.');
    }
    const digest = createRowDigest();
    let saveCount = 0;
    let footer = null;
    let drained = false;
    return {
        format: FORMAT_V3,
        encrypted,
        header,
        createdAt: header.createdAt,
        source: header.source,
        includeSnapshots: Boolean(header.includeSnapshots),
        overlayEntries: [],
        async *rows() {
            try {
                while (true) {
                    let next;
                    try { next = await lines.next(); } catch (error) { throw friendly(error); }
                    if (next.done) break;
                    if (!next.value) continue;
                    if (footer) throw new Error('Backup has data after its footer; refusing a tampered file.');
                    const record = parseLine(next.value);
                    if (record?.t === 'row') {
                        if (typeof record.key !== 'string') throw new Error('Backup row has no key.');
                        if (!header.includeSnapshots && record.key.startsWith(SNAPSHOT_PREFIX)) {
                            throw new Error('Backup header excludes save-snapshot:* rows but the file holds one.');
                        }
                        const row = { key: record.key, value: record.value, expires_at: record.expires_at ?? null, updated_at: record.updated_at };
                        digest.add(row);
                        if (row.key.startsWith('save:')) saveCount += 1;
                        yield row;
                    } else if (record?.t === 'footer') {
                        footer = record;
                    } else {
                        throw new Error('Backup holds an unknown record type.');
                    }
                }
                if (!footer) throw new Error('Backup is truncated: it has no footer line.');
                if (footer.rowCount !== digest.count || footer.sha256 !== digest.hex()) {
                    throw new Error('Base-store checksum or row count mismatch.');
                }
                if (saveCount === 0 || footer.saveCount !== saveCount) {
                    throw new Error('Base-only backup contains no save:* keys; refusing an incomplete backup.');
                }
                drained = true;
            } finally {
                close();
            }
        },
        summary() {
            if (!drained) throw new Error('Backup summary requested before every row was read and verified.');
            return { rowCount: digest.count, sha256: digest.hex(), saveCount };
        },
        close,
    };
}

/**
 * Pick redacted representative records as rows stream past, the same choice
 * representativeRecords makes over a base-only record list. Samples keep the
 * key (to query the restored target); strip it with publicSample before output.
 */
export function createRepresentativeCollector(requestedKeys = []) {
    const wanted = [...new Set(requestedKeys)];
    const wantedSet = new Set(wanted);
    const found = new Map();
    const seenCategories = new Set();
    const automatic = [];
    const sample = (record) => ({
        key: record.key,
        label: safeKeyLabel(record.key),
        category: categoryForKey(record.key),
        store: 'base',
        valueSha256: digestValue(record.value),
    });
    return {
        add(record) {
            if (wanted.length) {
                if (wantedSet.has(record.key) && !found.has(record.key)) found.set(record.key, sample(record));
                return;
            }
            const category = categoryForKey(record.key);
            if (category === 'other' || seenCategories.has(category)) return;
            seenCategories.add(category);
            automatic.push(sample(record));
        },
        samples() {
            if (!wanted.length) return automatic;
            return wanted.map((key) => {
                const found_ = found.get(key);
                if (!found_) throw new Error(`Requested representative key was not present in the backup (label ${safeKeyLabel(key)}).`);
                return found_;
            });
        },
    };
}

export function publicSample({ key: _key, ...rest }) {
    return rest;
}

/** Read a backup end to end, verifying it, without touching any database. */
export async function inspectBackupFile(file, passphrase, requestedKeys = []) {
    const handle = await openBackup(file, passphrase);
    if (handle.payload) {
        const payload = handle.payload;
        const topology = backupStorageTopology(payload.base.rows, payload.overlay.entries);
        return {
            format: handle.format, encrypted: handle.encrypted, createdAt: payload.createdAt, includeSnapshots: true,
            baseRowCount: payload.base.rowCount, overlayKeyCount: payload.overlay.keyCount, ...topology,
            baseSha256: payload.base.sha256, overlaySha256: payload.overlay.sha256,
            representatives: representativeRecords(allRecords(payload), requestedKeys),
        };
    }
    const collector = createRepresentativeCollector(requestedKeys);
    for await (const row of handle.rows()) collector.add(row);
    const summary = handle.summary();
    return {
        format: handle.format, encrypted: handle.encrypted, createdAt: handle.createdAt, includeSnapshots: handle.includeSnapshots,
        baseRowCount: summary.rowCount, overlayKeyCount: 0,
        expectedSaveStore: 'base-store', enableDiskOverlay: false,
        baseSaveCount: summary.saveCount, overlaySaveCount: 0, saveCount: summary.saveCount,
        baseSha256: summary.sha256, overlaySha256: digestOverlay([]),
        representatives: collector.samples().map(publicSample),
    };
}

/*
 * v3 pages and digests rows in BYTE order of the key (the text_pattern_ops
 * operators ~<~ / ~>~), not in the database's default collation. The digest is
 * order-sensitive, and a restore re-reads the target in its own order: with
 * `order by key`, a source and a target with different collations (en_US vs C,
 * which order `-`, `:` and case differently) would refuse every restore with a
 * digest mismatch. Byte order is the same everywhere, and the schema's
 * kv_store_key_pattern_idx (key text_pattern_ops) serves it as an index scan.
 * Legacy v2 files were digested in the source's `order by key`, so their
 * restore keeps verifying in the target's default order (digestTarget).
 */
const KEY_AFTER_BYTES = 'key ~>~ $1';
const ORDER_BY_KEY_BYTES = 'order by key using ~<~';

export function exportPageSql(includeSnapshots, afterKey) {
    const where = [];
    if (afterKey !== null) where.push(KEY_AFTER_BYTES);
    if (!includeSnapshots) where.push(`key not like '${SNAPSHOT_PREFIX}%'`);
    const limitParam = afterKey !== null ? '$2' : '$1';
    return `select key, value, expires_at, updated_at from public.kv_store${where.length ? ` where ${where.join(' and ')}` : ''} ${ORDER_BY_KEY_BYTES} limit ${limitParam}`;
}

/** The page query a restore verifies the target with. */
export function targetPageSql(hasAfter, byteOrder = true) {
    const after = byteOrder ? KEY_AFTER_BYTES : 'key > $1';
    const order = byteOrder ? ORDER_BY_KEY_BYTES : 'order by key';
    return `select key, value, expires_at, updated_at from public.kv_store${hasAfter ? ` where ${after}` : ''} ${order} limit ${hasAfter ? '$2' : '$1'}`;
}

/**
 * Stream every kv_store row to `file` as format v3, a page at a time (keyset
 * pagination by key), inside one REPEATABLE READ READ ONLY transaction: every
 * page reads the same snapshot, which replaces v2's read-twice-and-compare
 * bracketing. `save-snapshot:*` rows are skipped unless includeSnapshots is set.
 * Writes to `<file>.partial` and renames on success, so a failed export never
 * leaves a plausible-looking file behind.
 */
export async function exportBackupToFile(client, {
    file, passphrase = '', includeSnapshots = false, pageRows = DEFAULT_EXPORT_PAGE_ROWS, source = null, createdAt = new Date().toISOString(),
}) {
    const absolute = resolve(file);
    const partial = `${absolute}.partial`;
    await mkdir(dirname(absolute), { recursive: true });
    const digest = createRowDigest();
    let saveCount = 0;
    const header = {
        t: 'header', format: FORMAT_V3, createdAt, source,
        consistency: 'repeatable-read-snapshot', includeSnapshots: Boolean(includeSnapshots),
        excludedPrefixes: includeSnapshots ? [] : [SNAPSHOT_PREFIX],
    };
    async function* lines() {
        yield Buffer.from(JSON.stringify(header) + '\n');
        let afterKey = null;
        while (true) {
            const params = afterKey !== null ? [afterKey, pageRows] : [pageRows];
            const { rows } = await client.query(exportPageSql(includeSnapshots, afterKey), params);
            if (!rows.length) break;
            let chunk = '';
            for (const row of rows) {
                const record = { key: row.key, value: row.value, expires_at: row.expires_at ?? null, updated_at: row.updated_at };
                digest.add(record);
                if (String(row.key).startsWith('save:')) saveCount += 1;
                chunk += JSON.stringify({ t: 'row', ...record }) + '\n';
            }
            yield Buffer.from(chunk);
            afterKey = rows[rows.length - 1].key;
            if (rows.length < pageRows) break;
        }
        // Completeness guard: live player saves live in the base rows; an
        // export that finds none is capturing the wrong database.
        if (saveCount === 0) throw new Error('Backup contains no save:* keys; refusing an incomplete backup.');
        yield Buffer.from(JSON.stringify({ t: 'footer', rowCount: digest.count, sha256: digest.hex(), saveCount, completedAt: new Date().toISOString() }) + '\n');
    }
    let transactionOpen = false;
    try {
        await client.query('begin isolation level repeatable read read only');
        transactionOpen = true;
        const stages = [Readable.from(lines()), createGzip({ level: 6 })];
        if (passphrase) stages.push(createEncryptStream(passphrase));
        stages.push(createWriteStream(partial, { mode: 0o600 }));
        await pipeline(...stages);
        await client.query('commit');
        transactionOpen = false;
        await rename(partial, absolute);
        await chmod(absolute, 0o600).catch(() => undefined);
    } catch (error) {
        if (transactionOpen) await client.query('rollback').catch(() => undefined);
        await rm(partial, { force: true }).catch(() => undefined);
        throw error;
    }
    return {
        file: absolute, encrypted: Boolean(passphrase), format: FORMAT_V3, createdAt, source,
        includeSnapshots: Boolean(includeSnapshots), rowCount: digest.count, sha256: digest.hex(), saveCount,
    };
}

async function exportBackup(outPath, { includeSnapshots = false, pageRows = DEFAULT_EXPORT_PAGE_ROWS } = {}) {
    if (!outPath) throw new Error('Pass --out <backup file>.');
    const started = Date.now();
    const client = await connect(process.env.DATABASE_URL, 'DATABASE_URL');
    try {
        const source = await identity(client, process.env.DATABASE_URL);
        const passphrase = backupPassphrase();
        if (!passphrase) warnPlaintextBackup();
        const summary = await exportBackupToFile(client, { file: outPath, passphrase, includeSnapshots, pageRows, source });
        return { ...summary, durationMs: Date.now() - started };
    } finally { await client.end(); }
}

export async function verifyRestoreRepresentatives(target, payload, requestedKeys) {
    const expected = representativeRecords(allRecords(payload), requestedKeys);
    const baseByLabel = new Map(payload.base.rows.map((row) => [safeKeyLabel(row.key), row]));
    for (const sample of expected) {
        // A restore admits only base-only backups (assertBaseOnlyRestore), so
        // every representative must come back from the restored database.
        if (sample.store !== 'base') throw new Error(`Representative ${sample.label} is not a base-store record.`);
        const source = baseByLabel.get(sample.label);
        const result = await target.query(`select value from public.kv_store where key = $1`, [source.key]);
        if (result.rowCount !== 1) throw new Error(`Representative base record missing for label ${sample.label}.`);
        if (digestValue(result.rows[0].value) !== sample.valueSha256) throw new Error(`Representative verification failed for label ${sample.label}.`);
    }
    return expected.map((sample) => ({ ...sample, verified: true }));
}

/*
 * A restored player save must not keep the backup's own write counter
 * (`_writeSeq`, api/save/_save-write-seq.ts): the server replaces a save only
 * when the stored counter is the one the writer read, so a row put back at its
 * old counter could be matched and overwritten by a writer that read the save
 * at that counter. Every restored player save is raised to one above its backup
 * value (a row with no counter gets 1). The target is empty, so the backup
 * value is also the highest stored one. Clan blobs carry no counter and are
 * left alone. Runs inside the restore transaction, after the digest and
 * representative checks: those compare the rows byte for byte with the backup.
 */
export const RESTORE_RAISE_WRITE_SEQ_SQL = `update public.kv_store
    set value = jsonb_set(value, '{_writeSeq}', to_jsonb(
        case when jsonb_typeof(value -> '_writeSeq') = 'number' and (value ->> '_writeSeq') ~ '^[0-9]{1,15}$'
             then (value ->> '_writeSeq')::bigint else 0 end + 1))
    where key like 'save:%' and key not like 'save:clan-%'
      and jsonb_typeof(value) = 'object' and jsonb_typeof(value -> 'character') = 'object'`;

export const RESTORE_INSERT_BATCH_SQL = `insert into public.kv_store(key,value,expires_at,updated_at)
    select * from unnest($1::text[], $2::jsonb[], $3::timestamptz[], $4::timestamptz[])`;

/** Query representative samples (with keys) back from the restored target. */
export async function verifyRepresentativeSamples(target, samples) {
    for (const sample of samples) {
        if (sample.store !== 'base') throw new Error(`Representative ${sample.label} is not a base-store record.`);
        const result = await target.query(`select value from public.kv_store where key = $1`, [sample.key]);
        if (result.rowCount !== 1) throw new Error(`Representative base record missing for label ${sample.label}.`);
        if (digestValue(result.rows[0].value) !== sample.valueSha256) throw new Error(`Representative verification failed for label ${sample.label}.`);
    }
    return samples.map((sample) => ({ ...publicSample(sample), verified: true }));
}

/**
 * Digest the target table a page at a time (keyset by key), in the order the
 * backup was digested: byte order for v3, the default collation for v2.
 */
async function digestTarget(target, pageRows, byteOrder = true) {
    const digest = createRowDigest();
    let saveCount = 0;
    let afterKey = null;
    while (true) {
        const hasAfter = afterKey !== null;
        const params = hasAfter ? [afterKey, pageRows] : [pageRows];
        const { rows } = await target.query(targetPageSql(hasAfter, byteOrder), params);
        for (const row of rows) {
            digest.add(row);
            if (String(row.key).startsWith('save:')) saveCount += 1;
        }
        if (rows.length < pageRows) break;
        afterKey = rows[rows.length - 1].key;
    }
    return { rowCount: digest.count, sha256: digest.hex(), saveCount };
}

/**
 * Insert a backup's rows into an EMPTY target in one transaction, in batches,
 * then verify the whole table (count + digest, paged), the representative
 * records and the save topology before committing. Any failure, including a
 * v3 file whose footer, digest or GCM tag turns out wrong at the very end,
 * rolls the target back. The caller has already checked identity, schema and
 * emptiness.
 */
export async function restoreRowsIntoTarget(target, handle, requestedKeys = [], {
    batchRows = RESTORE_BATCH_ROWS, batchBytes = RESTORE_BATCH_BYTES, verifyPageRows = DEFAULT_EXPORT_PAGE_ROWS,
} = {}) {
    // A pre-cutover overlay backup cannot be served (v2 only; v3 has no overlay).
    assertBaseOnlyRestore(handle.overlayEntries);
    const collector = createRepresentativeCollector(requestedKeys);
    let transactionOpen = false;
    try {
        await target.query('begin');
        transactionOpen = true;
        let batch = { keys: [], values: [], expires: [], updated: [], bytes: 0 };
        const flush = async () => {
            if (!batch.keys.length) return;
            await target.query(RESTORE_INSERT_BATCH_SQL, [batch.keys, batch.values, batch.expires, batch.updated]);
            batch = { keys: [], values: [], expires: [], updated: [], bytes: 0 };
        };
        for await (const row of handle.rows()) {
            collector.add(row);
            const value = JSON.stringify(row.value);
            batch.keys.push(row.key);
            batch.values.push(value);
            batch.expires.push(row.expires_at ?? null);
            batch.updated.push(row.updated_at);
            batch.bytes += value.length + row.key.length;
            if (batch.keys.length >= batchRows || batch.bytes >= batchBytes) await flush();
        }
        await flush();
        // rows() has now verified the file itself (footer, digest, GCM tag).
        const expected = handle.summary();
        // Verify through the same transaction before making the restored base
        // durable. A checksum or representative mismatch can then roll the
        // entire target back instead of leaving a populated failed drill.
        const restored = await digestTarget(target, verifyPageRows, handle.format === FORMAT_V3);
        if (restored.rowCount !== expected.rowCount || restored.sha256 !== expected.sha256) {
            throw new Error('Post-restore base-store verification mismatch.');
        }
        if (restored.saveCount === 0) throw new Error('Base-only backup contains no save:* keys; refusing an incomplete backup.');
        const representatives = await verifyRepresentativeSamples(target, collector.samples());
        // After the byte-for-byte checks above, never before them.
        const writeSeqRaised = (await target.query(RESTORE_RAISE_WRITE_SEQ_SQL)).rowCount ?? 0;
        await target.query('commit');
        transactionOpen = false;
        return {
            format: handle.format,
            includeSnapshots: handle.includeSnapshots,
            targetOverlay: { kind: 'none' }, targetOverlayDir: null,
            applicationValidation: { expectedSaveStore: 'base-store', enableDiskOverlay: false, requireDiskOverlay: false },
            baseRowCount: restored.rowCount, overlayKeyCount: 0,
            saveCount: restored.saveCount, baseSaveCount: restored.saveCount, overlaySaveCount: 0,
            baseSha256: restored.sha256, overlaySha256: digestOverlay([]), representatives, writeSeqRaised,
        };
    } catch (error) {
        if (transactionOpen) await target.query('rollback').catch(() => undefined);
        throw error;
    } finally {
        handle.close();
    }
}

async function restoreBackup(inPath, requestedKeys = []) {
    if (process.env.ALLOW_ISOLATED_RESTORE !== '1') throw new Error('Set ALLOW_ISOLATED_RESTORE=1 for an explicitly isolated target.');
    if (sameConnection(process.env.DATABASE_URL, process.env.TARGET_DATABASE_URL)) throw new Error('Refusing to restore into the source database endpoint.');
    if (!inPath) throw new Error('Pass --in <backup file>.');
    const started = Date.now();
    const file = resolve(inPath);
    const handle = await openBackup(file, backupPassphrase());
    let target;
    let sourceClient;
    try {
        // Before any connection: a pre-cutover overlay backup cannot be served.
        assertBaseOnlyRestore(handle.overlayEntries);
        target = await connect(process.env.TARGET_DATABASE_URL, 'TARGET_DATABASE_URL');
        const targetId = await identity(target, process.env.TARGET_DATABASE_URL);
        if (process.env.DATABASE_URL) {
            sourceClient = await connect(process.env.DATABASE_URL, 'DATABASE_URL');
            const sourceId = await identity(sourceClient, process.env.DATABASE_URL);
            if (sameDatabaseIdentity(sourceId, targetId)) {
                throw new Error('Refusing to restore into the source database.');
            }
        }
        await inspectTargetSchema(target);
        const count = Number((await target.query(`select count(*)::int n from public.kv_store`)).rows[0].n);
        if (count > 0) throw new Error('Target kv_store is not empty; refusing overwrite.');
        const restored = await restoreRowsIntoTarget(target, handle, requestedKeys);
        return { file, target: targetId, ...restored, durationMs: Date.now() - started };
    } finally {
        handle.close();
        if (sourceClient) await sourceClient.end().catch(() => undefined);
        if (target) await target.end().catch(() => undefined);
    }
}

function exportOptions(args) {
    const pageRows = args.has('--page-rows') ? Number(args.one('--page-rows')) : DEFAULT_EXPORT_PAGE_ROWS;
    if (!Number.isInteger(pageRows) || pageRows < 1 || pageRows > 50000) throw new Error('--page-rows must be an integer from 1 to 50000.');
    return { includeSnapshots: args.has('--include-snapshots'), pageRows };
}

async function run(argv = process.argv.slice(2)) {
    const [mode, ...rest] = argv;
    const args = argsOf(rest);
    if (mode === 'export') {
        assertNoLegacyOverlayExport(args.has('--legacy-overlay'));
        const out = await exportBackup(args.one('--out'), exportOptions(args));
        console.log(JSON.stringify({ ok: true, mode, file: out.file, format: out.format, encrypted: out.encrypted, includeSnapshots: out.includeSnapshots, durationMs: out.durationMs, baseRowCount: out.rowCount, overlayKeyCount: 0, saveCount: out.saveCount, baseSaveCount: out.saveCount, overlaySaveCount: 0, expectedSaveStore: 'base-store', baseSha256: out.sha256, overlaySha256: digestOverlay([]) }));
        return;
    }
    if (mode === 'inspect') {
        if (!args.one('--in')) throw new Error('Pass --in <backup file>.');
        const file = resolve(args.one('--in'));
        const out = await inspectBackupFile(file, backupPassphrase(), args.all('--representative-key'));
        console.log(JSON.stringify({ ok: true, mode, file, ...out }));
        return;
    }
    if (mode === 'restore') {
        const out = await restoreBackup(args.one('--in'), args.all('--representative-key'));
        console.log(JSON.stringify({ ok: true, mode, ...out }));
        return;
    }
    if (mode === 'drill') {
        assertNoLegacyOverlayExport(args.has('--legacy-overlay'));
        const drillStartedAt = new Date();
        const exported = await exportBackup(args.one('--out'), exportOptions(args));
        const restored = await restoreBackup(exported.file, args.all('--representative-key'));
        const completedAt = new Date();
        const overlaySha256 = digestOverlay([]);
        const evidence = {
            format: 'shinobix-restore-evidence-v2', ok: true, backupFormat: exported.format, includeSnapshots: exported.includeSnapshots,
            drillStartedAt: drillStartedAt.toISOString(), completedAt: completedAt.toISOString(),
            totalDurationMs: completedAt.getTime() - drillStartedAt.getTime(), exportDurationMs: exported.durationMs,
            restoreDurationMs: restored.durationMs, recoveryPointAgeMsAtCompletion: completedAt.getTime() - new Date(exported.createdAt).getTime(),
            source: { base: exported.source, overlay: retiredOverlayRecord().source },
            target: { base: restored.target, overlay: restored.targetOverlay },
            sourceAndTargetDiffer: JSON.stringify(exported.source.endpoint) !== JSON.stringify(restored.target.endpoint),
            baseRowCount: restored.baseRowCount, overlayKeyCount: restored.overlayKeyCount,
            saveCount: restored.saveCount, baseSaveCount: restored.baseSaveCount, overlaySaveCount: restored.overlaySaveCount,
            applicationValidation: restored.applicationValidation,
            baseSha256: restored.baseSha256, overlaySha256: restored.overlaySha256,
            fullDatasetVerified: restored.baseSha256 === exported.sha256 && restored.baseRowCount === exported.rowCount && restored.overlaySha256 === overlaySha256,
            representatives: restored.representatives,
        };
        if (!evidence.sourceAndTargetDiffer || !evidence.fullDatasetVerified) throw new Error('Restore evidence invariants failed.');
        const evidenceFile = await writeJson(args.one('--evidence-out') || 'release-audit/evidence/backup-restore.json', evidence);
        console.log(JSON.stringify({ ok: true, mode, evidenceFile, targetOverlayDir: restored.targetOverlayDir, ...evidence }));
        return;
    }
    throw new Error('Usage: kv-backup.mjs export --out <file> [--include-snapshots] [--page-rows N] | inspect --in <file> | restore --in <file> | drill --out <file> --evidence-out <file> [--include-snapshots]');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    run().catch((error) => {
        console.error(`kv-backup: ${error instanceof Error ? error.message : String(error)}`);
        process.exitCode = 1;
    });
}
