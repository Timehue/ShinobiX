import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { kv } from '../_storage.js';
import { isIncapacitated } from '../_elapsed-state.js';
import { cors, safeName } from '../_utils.js';
import { CATACOMBS_MIN_LEVEL } from '../../shared/catacombs.js';
import { isPlayerModel, readStarterWorldModel, type PlayerModel, type StarterWorldModel } from '../../shared/player-model-ref.js';

export type CatacombsCaller = { slug: string; admin: boolean; input: Record<string, unknown> };

/**
 * CORS, the method check and the caller's identity, the same for every
 * Catacombs endpoint. Returns null after answering when the request stops here.
 */
export async function catacombsCaller(req: ApiRequest, res: ApiResponse, methods: ReadonlyArray<'GET' | 'POST'>): Promise<CatacombsCaller | null> {
    cors(res, req);
    if (req.method === 'OPTIONS') { res.status(200).end(); return null; }
    if (!methods.includes(req.method as 'GET' | 'POST')) { res.status(405).end(); return null; }
    let input: Record<string, unknown>;
    try {
        input = (req.method === 'GET' ? req.query : typeof req.body === 'string' ? JSON.parse(req.body) : req.body) as Record<string, unknown> ?? {};
    } catch {
        res.status(400).json({ error: 'The request could not be read.', errorCode: 'invalid-body' });
        return null;
    }
    if (typeof input !== 'object') input = {};
    const slug = safeName(String(input.playerName ?? ''));
    if (!slug) { res.status(400).json({ error: 'Missing player.', errorCode: 'invalid-player' }); return null; }
    const identity = await authedPlayerOrAdmin(req, slug);
    if (!identity) { res.status(401).json({ error: 'Authentication required.' }); return null; }
    if (!identity.admin && identity.name !== slug) { res.status(403).json({ error: 'Not your character.' }); return null; }
    res.setHeader('Cache-Control', 'private, no-store');
    return { slug, admin: identity.admin, input };
}

/** The model a teammate is drawn with. Never the portrait itself, which can be a large data URL. */
export type CatacombsModel = { starterWorldModel?: StarterWorldModel; playerModel?: PlayerModel };

export type CatacombsCharacter = {
    displayName: string; level: number; eligible: boolean;
    /** The clan named on the save, or '' for a player in none. */
    clan: string;
    /** In hospital (or at zero health) on the save: such a player starts no fight anywhere. */
    hospitalized: boolean;
    model: CatacombsModel;
};

/** Owner ruling 2026-12-03: a Catacombs party is one clan's. */
export const sameCatacombsClan = (a: string, b: string) => !!a && a.toLowerCase() === b.toLowerCase();

/** A player's name, level, clan and model from their save, or null when they have none. */
export async function catacombsCharacter(slug: string): Promise<CatacombsCharacter | null> {
    const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${slug}`);
    const character = save?.character;
    if (!character) return null;
    const level = Math.max(1, Math.floor(Number(character.level) || 1));
    const starter = readStarterWorldModel(character.starterWorldModel, character.avatarImage);
    const worn = character.playerModel;
    return {
        displayName: String(character.name ?? slug).slice(0, 40), level, eligible: level >= CATACOMBS_MIN_LEVEL,
        clan: typeof character.clan === 'string' ? character.clan.trim() : '',
        hospitalized: isIncapacitated(character),
        model: {
            ...(starter ? { starterWorldModel: starter } : {}),
            ...(isPlayerModel(worn) ? { playerModel: { assetId: worn.assetId, version: worn.version } } : {}),
        },
    };
}
