import { createHash } from 'node:crypto';
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { cors, safeName } from '../_utils.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { onlineStore } from '../_realtime/online-store.js';
import { loadAdminJutsuObjects } from '../_admin-jutsu-catalog.js';
import { LockContendedError } from '../_lock.js';
import { mutatePlayerSave, type PlayerSaveMutation } from '../save/_mutate-player-save.js';
import { HOME_SKILLS, type HomeProgress, type HomeSkill } from '../../shared/residence.js';
import { advanceHome, type HomeAction } from './_home.js';
import { liveHomeCharacter, persistHomeDecision } from './_home-visit.js';

export default async function handler(req: ApiRequest, res: ApiResponse) {
    cors(res, req);
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).end();
    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body ?? {};
        const name = safeName(String(body.playerName ?? ''));
        const action = body.action as HomeAction;
        if (!name || !['start', 'pulse', 'stop', 'pause', 'resume', 'wake'].includes(action)
            || typeof body.hidden !== 'boolean' || typeof body.visit !== 'string' || !/^[a-f0-9-]{36}$/.test(body.visit)) {
            return res.status(400).json({ error: 'Invalid Home visit.' });
        }
        const identity = await authedPlayerOrAdmin(req, name);
        if (!identity || (!identity.admin && identity.name !== name)) return res.status(401).json({ error: 'Sign in again to practice.' });
        if (!identity.admin && !(await enforceRateLimitKv(req, res, 'village-home', 30, 60_000, name))) return;
        const skill = body.skill as HomeSkill;
        const id = skill === 'pet' || skill === 'jutsu' ? String(body.id ?? '').trim() : '';
        if (action === 'start' && (!HOME_SKILLS.includes(skill) || id.length > 128 || ((skill === 'pet' || skill === 'jutsu') && !id))) {
            return res.status(400).json({ error: 'Choose a valid practice target.' });
        }
        const owner = createHash('sha256').update(body.visit).digest('hex');
        const decide = async (character: Record<string, unknown>, record: Record<string, unknown>): Promise<PlayerSaveMutation<{ message: string }>> => {
            const admin = new Map<string, unknown>();
            if (skill === 'jutsu' || (character.residence as HomeProgress | undefined)?.active?.skill === 'jutsu') {
                for (const [key, entry] of await loadAdminJutsuObjects()) admin.set(key.toLowerCase(), entry);
            }
            const now = Date.now();
            const presence = onlineStore.get(name, now);
            if (!presence || presence.sector !== 0 || presence.inBattle || Number(presence.travelingUntil) > now) {
                const home = character.residence as HomeProgress | undefined;
                // On unlock the first presence heartbeat may still be in flight.
                // Keep the visit intact until the village location is verified.
                if (!presence && home?.active?.owner === owner && (action === 'wake' || (action === 'pulse' && (home.active.hidden || body.hidden)))) {
                    return { ok: false as const, status: 503, error: 'Waiting for village presence.' };
                }
                if (home?.active?.owner === owner) {
                    return { ok: true as const, character: { ...character, residence: { ...home, active: null } },
                        value: { message: 'Practice ended. Return to the village to begin again.' } };
                }
                return { ok: false as const, status: 409, error: 'Wait for village presence before starting practice.' };
            }
            return advanceHome(character, record, { action, owner, hidden: body.hidden, interrupted: body.interrupted === true, target: action === 'start' ? { skill, id } : undefined }, now, admin);
        };
        // Idle check-ins write only the small visit row; see _home-visit.ts.
        const result = await mutatePlayerSave<{ message: string }>(name, async ({ character: stored, record }) => {
            const character = await liveHomeCharacter(name, stored);
            return persistHomeDecision(name, stored, character, await decide(character, record));
        });
        if (!result.ok) return res.status(result.status).json({ error: result.error });
        return res.status(200).json({ ...result.value, character: result.character, _saveVersion: result._saveVersion, serverNow: Date.now() });
    } catch (error) {
        if (error instanceof SyntaxError) return res.status(400).json({ error: 'Invalid visit.' });
        if (error instanceof LockContendedError) return res.status(503).json({ error: 'Your save is busy. Retry shortly.' });
        return res.status(500).json({ error: 'Practice could not sync. Reconnecting…' });
    }
}
