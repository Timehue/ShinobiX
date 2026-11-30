/**
 * Admin endpoint: the shared image store's tools (api/_image-store.ts and
 * api/_image-retire.ts), one category or one row per call. See
 * docs/SHARED_HASH_ROW_SPLIT_PLAN.md and docs/runbooks/retire-legacy-image-rows.md.
 *
 * Usage:
 *   POST /api/admin/image-store?cat=<category>
 *        The read-only audit: per-image rows compared with the frozen legacy
 *        rows. It writes nothing: no image row, no lock row and no counter.
 *   POST /api/admin/image-store?cat=<category>&mode=write-back&confirm=<category>
 *        The rollback (plan §3.8): copies every image the legacy hash lacks into
 *        it, in ONE write. Turn on IMAGE_LEGACY_HASH_WRITE=1 first. `confirm`
 *        must repeat the category, because this rewrites a multi-MB row. It
 *        answers 409 when the hash row does not exist: after Phase 3 dropped
 *        it, this rollback is retired.
 *
 *   Phase 3, retiring the legacy rows:
 *   POST ...?mode=retire-status
 *        Which legacy rows still exist. Key scans only; writes nothing.
 *   POST ...?cat=<category>&mode=retire-plan
 *        Read-only. Per legacy row of the category: its size, the ids no
 *        per-image row covers, and the token a drop must repeat.
 *   POST ...?cat=<category>&mode=retire-copy&confirm=<category>
 *        Gives each image only the legacy rows serve its own row. A few images
 *        per call; `remaining` says whether to call again.
 *   POST ...?mode=retire-export&row=<legacy row key>
 *        Read-only. The row exactly as stored, for a backup before its drop.
 *   POST ...?mode=retire-drop&row=<legacy row key>&confirm=<token>
 *        Deletes that ONE row, after planning it again. Irreversible: take a
 *        backup first. Drops are spaced five minutes apart (429 otherwise).
 *
 * One call runs at a time. The guard is an in-process flag rather than a KV
 * lock, since Railway runs one replica and the audit must write nothing. The
 * rate limit is the in-memory one. A second call while one runs gets 409, so
 * two clicks cannot double the load.
 *
 * Auth: full admin (x-admin-password === ADMIN_PASSWORD, or a full admin token).
 */

import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors } from '../_utils.js';
import { isFullAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { KNOWN_PREFIXES, buildLegacyManifestIds, isManifestCategory } from '../images.js';
import { auditImageCategory, LegacyHashAbsentError, ManifestUnavailableForAuditError, writeBackImageCategory } from '../_image-store.js';
import {
    copyLegacyOnlyImages, dropLegacyRow, exportLegacyRow, parseLegacyRowKey, planCategoryRetirement, retirementStatus,
} from '../_image-retire.js';

const CATEGORIES = [...new Set([...Object.values(KNOWN_PREFIXES), 'misc'])].sort();

const MODES = ['dry-run', 'write-back', 'retire-status', 'retire-plan', 'retire-copy', 'retire-export', 'retire-drop'] as const;
type Mode = (typeof MODES)[number];
/** Modes that work on one category. The other two name a row, or nothing. */
const CATEGORY_MODES: readonly Mode[] = ['dry-run', 'write-back', 'retire-plan', 'retire-copy'];
/** Modes that write, and so must repeat the category as `confirm`. */
const CONFIRMED_MODES: readonly Mode[] = ['write-back', 'retire-copy'];

let running = false;

const queryText = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') {
        res.status(405).json({ error: 'POST only' });
        return;
    }
    if (!enforceRateLimit(req, res, 'admin-image-store', 30, 60 * 60_000)) return;
    if (!isFullAdmin(req)) {
        res.status(401).json({ error: 'invalid admin password' });
        return;
    }
    const mode = (queryText(req.query?.mode) || 'dry-run') as Mode;
    if (!MODES.includes(mode)) {
        res.status(400).json({ error: `Unknown mode. Use one of: ${MODES.join(', ')} (dry-run is the default).` });
        return;
    }
    const cat = queryText(req.query?.cat);
    if (CATEGORY_MODES.includes(mode) && !isManifestCategory(cat)) {
        res.status(400).json({ error: `Unknown image category. Use one of: ${CATEGORIES.join(', ')}.` });
        return;
    }
    if (CONFIRMED_MODES.includes(mode) && req.query?.confirm !== cat) {
        const what = mode === 'write-back' ? `rewrites the ${cat} hash` : `writes ${cat} image rows`;
        res.status(400).json({ error: `${mode} ${what}: pass confirm=${cat} to run it.` });
        return;
    }
    const row = queryText(req.query?.row);
    const token = queryText(req.query?.confirm);
    if (mode === 'retire-export' && !parseLegacyRowKey(row)) {
        res.status(400).json({ error: 'retire-export returns one legacy row: pass row=<its key>.' });
        return;
    }
    if (mode === 'retire-drop' && (!parseLegacyRowKey(row) || !token)) {
        res.status(400).json({ error: 'retire-drop deletes one legacy row: pass row=<its key> and confirm=<the token from retire-plan>.' });
        return;
    }
    if (running) {
        res.status(409).json({ ok: false, error: 'Another image-store call is already running.' });
        return;
    }

    running = true;
    try {
        if (mode === 'write-back') {
            try {
                // `create=<category>` allows building a hash that never existed
                // (a small category). Never pass it once Phase 3 dropped the row.
                const result = await writeBackImageCategory(cat, { store: kv, allowCreate: req.query?.create === cat });
                res.status(200).json({ ok: true, mode, ...result });
            } catch (err) {
                if (!(err instanceof LegacyHashAbsentError)) throw err;
                res.status(409).json({
                    ok: false, mode, reason: 'hash-absent',
                    error: `The ${cat} hash row does not exist. If Phase 3 dropped it, this rollback is retired: writing it back would store the whole category in one row write. Pass create=${cat} only for a category that never had a hash.`,
                });
            }
            return;
        }
        if (mode === 'retire-status') {
            res.status(200).json({ ok: true, mode, ...await retirementStatus({ store: kv }) });
            return;
        }
        if (mode === 'retire-plan') {
            res.status(200).json({ ok: true, mode, ...await planCategoryRetirement(cat, { store: kv }) });
            return;
        }
        if (mode === 'retire-copy') {
            res.status(200).json({ ok: true, mode, ...await copyLegacyOnlyImages(cat, { store: kv }) });
            return;
        }
        if (mode === 'retire-export') {
            // The stored row, for the operator's backup. Never cached anywhere.
            res.setHeader('Cache-Control', 'private, no-store');
            res.status(200).json({ ok: true, mode, key: row, value: await exportLegacyRow(row, { store: kv }) });
            return;
        }
        if (mode === 'retire-drop') {
            const result = await dropLegacyRow(row, token, { store: kv });
            if (result.dropped || result.reason === 'already-gone') {
                if (result.dropped) console.log(`[admin/image-store] dropped legacy row ${row} (${result.chars} chars)`);
                res.status(200).json({ ok: true, mode, ...result });
                return;
            }
            if (result.reason === 'too-soon') {
                res.setHeader('Retry-After', String(Math.ceil((result.retryAfterMs ?? 0) / 1000)));
                res.status(429).json({ ok: false, mode, ...result, error: result.detail });
                return;
            }
            res.status(409).json({ ok: false, mode, ...result, error: result.detail });
            return;
        }
        const report = await auditImageCategory(cat, {
            store: kv,
            // The legacy rows alone: what the manifest listed before the split.
            todayManifest: (category) => buildLegacyManifestIds(category, <T,>(read: Promise<T | null>) => read),
        });
        res.status(200).json({ ok: true, mode, ...report });
    } catch (err) {
        if (err instanceof ManifestUnavailableForAuditError) {
            res.status(503).json({ ok: false, error: 'The image index could not be read. Retry in a moment.' });
            return;
        }
        console.error(`[admin/image-store] ${mode} failed:`, err);
        res.status(500).json({ ok: false, error: 'Internal server error.' });
    } finally {
        running = false;
    }
}
