import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { cors } from '../_utils.js';
import { isFullAdmin } from '../_auth.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { recordAudit } from '../_audit.js';
import { listOpenCatacombsRuns, loadCatacombsMember, loadCatacombsRun } from '../catacombs/_run.js';
import { catacombsClosed, setCatacombsClosed } from '../catacombs/_switch.js';

/**
 * The owner's view of the Catacombs: whether the mode is open, and the runs
 * being played now. POST closes or reopens the mode (api/catacombs/_switch.ts).
 * Nothing here ends a run, moves a member or changes what a run pays.
 */
async function snapshot() {
    const now = Date.now();
    const open = await listOpenCatacombsRuns();
    const runs = (await Promise.all(open.map(async (entry) => {
        const run = await loadCatacombsRun(entry.id);
        if (!run) return null;
        const rows = await Promise.all(run.members.map((member) => loadCatacombsMember(run.id, member.slug)));
        const bosses = Object.values(run.bosses ?? {});
        return {
            id: run.id,
            clan: run.clan ?? '',
            status: run.status,
            startedAt: run.startedAt,
            endsAt: run.endsAt,
            bossesDead: bosses.filter((boss) => !!boss.defeatedAt).length,
            bosses: bosses.length,
            members: run.members.map((member, index) => ({
                name: member.displayName,
                floor: rows[index]?.floor ?? 0,
                points: rows[index]?.points ?? 0,
                left: !!rows[index]?.leftAt,
                fighting: !!rows[index]?.fightRunId || !!rows[index]?.mobId,
            })),
        };
    }))).filter((run) => !!run).sort((a, b) => a.endsAt - b.endsAt);
    return {
        generatedAt: now,
        closed: await catacombsClosed(),
        // A run still listed after its time is one the sweep has not closed yet.
        overdue: open.filter((entry) => entry.endsAt <= now).length,
        runs,
    };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).end();
    if (!isFullAdmin(req)) return res.status(403).json({ error: 'Full admin access required.' });
    if (!enforceRateLimit(req, res, 'admin-catacombs-operations', req.method === 'GET' ? 60 : 10, 60_000)) return;
    try {
        res.setHeader('Cache-Control', 'no-store');
        if (req.method === 'POST') {
            let body: Record<string, unknown> = {};
            try { body = (typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {})) as Record<string, unknown>; } catch { /* refused below */ }
            if (body.action !== 'set-closed' || typeof body.closed !== 'boolean' || body.confirm !== true) {
                return res.status(400).json({ error: 'Closing or opening the Catacombs requires action, closed and confirm=true.' });
            }
            const before = await catacombsClosed();
            await setCatacombsClosed(body.closed);
            await recordAudit({
                domain: 'combat', actor: 'admin', action: body.closed ? 'catacombs.close' : 'catacombs.open',
                entityType: 'catacombs', entityId: 'switch', before: { closed: before }, after: { closed: body.closed },
            });
        }
        return res.status(200).json({ ok: true, ...(await snapshot()) });
    } catch (error) {
        console.error('[admin/catacombs-operations]', error);
        return res.status(500).json({ error: 'The Catacombs view could not be read.' });
    }
}
