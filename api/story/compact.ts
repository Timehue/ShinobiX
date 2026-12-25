import { randomUUID } from 'node:crypto';
import type { ApiRequest, ApiResponse } from '../_vercel.js';
import { authedPlayer } from '../_auth.js';
import { cors, safeName } from '../_utils.js';
import { enforceRateLimit } from '../_ratelimit.js';
import { battleLockedFor, isIncapacitated } from '../_elapsed-state.js';
import { findTowerBattleStartConflict } from '../_tower-battle-guard.js';
import { LockContendedError, withKvLock } from '../_lock.js';
import { kv } from '../_storage.js';
import { onlineStore } from '../_realtime/online-store.js';
import { loadAdminCombatContent } from '../_admin-content.js';
import { mutatePlayerSave, type PlayerSaveMutation } from '../save/_mutate-player-save.js';
import { settleHeldFights } from '../pve/_held-fights.js';
import { buildSoloPveAiEncounter } from '../solo-pve/_ai-encounter.js';
import { STANDARD_PVE_AI_POLICY } from '../solo-pve/_ai-turn-policy.js';
import { terminalizeLapsedSoloPveSession } from '../solo-pve/_abandon.js';
import { augmentSaveWithForgedDefs } from '../_forged-item-registry.js';
import { battleStateKey, isBattleStateProjection, retireBattlePresence } from '../_realtime/battle-projection.js';
import { readSoloPveSession, repairSoloPveSessionPublication, repairSoloPveTerminalPublication, writeSoloPveSession } from '../solo-pve/_store.js';
import type { SoloPveSession } from '../solo-pve/_session.js';
import { emptyCompactCampaign, COMPACT_DISPOSITIONS,
    COMPACT_ROUTES, type CompactBattleKind, type CompactCampaign } from '../../shared/compact-case.js';
import { compactFightProfile, compactRosterKit } from './_compact-combat.js';
import { applyCompactCampaign, compactStorySite, type CompactPersonalCommand } from '../../shared/compact-campaign.js';
import { COMPACT_HIDEOUTS, isCompactClan } from '../../shared/compact-hideouts.js';
import { COMPACT_ENABLED } from '../../shared/compact-entry.js';
import { advanceCompactCycle, applyCompactWorld, compactCheckpoint, COMPACT_WORLD_KEY, type CompactWorldCommand, type CompactWorldCycle } from '../../shared/compact-world.js';
import type { CompactDecision } from '../../shared/compact-story.js';

type CompactRequest = CompactPersonalCommand | CompactWorldCommand | { type: 'start-fight'; kind: CompactBattleKind } | { type: 'settle-fight' };
type Reply = { case: CompactCampaign; session: SoloPveSession | null; message?: string; cycle?: CompactWorldCycle; serverNow?: number };
const refuse = (status: number, error: string) => ({ ok: false as const, status, error });

export function parseCompactCommand(raw: unknown): CompactRequest | null {
    if (!raw || typeof raw !== 'object') return null;
    const data = raw as Record<string, unknown>;
    switch (data.type) {
        case 'begin': case 'extract': case 'leave': case 'settle-fight': case 'continue-story': case 'read-chapter': case 'survey': case 'world-brief':
            return { type: data.type };
        case 'cameo': return data.impression === 'seal' || data.impression === 'name' ? { type: 'cameo', impression: data.impression } : null;
        case 'world-decide': case 'choose': return COMPACT_DISPOSITIONS.some(x => x === data.disposition) ? { type: data.type, disposition: data.disposition as typeof COMPACT_DISPOSITIONS[number] } : null;
        case 'inspect': return typeof data.leadId === 'string' && data.leadId.length < 64 ? { type: 'inspect', leadId: data.leadId } : null;
        case 'breach': return COMPACT_ROUTES.some(x => x === data.route) ? { type: 'breach', route: data.route as typeof COMPACT_ROUTES[number] } : null;
        case 'world-inspect': return typeof data.leadId === 'string' && data.leadId.length < 64 ? { type: 'world-inspect', leadId: data.leadId } : null;
        case 'world-rival': return data.verify === true ? { type: 'world-rival', verify: true }
            : data.verify === undefined ? { type: 'world-rival' } : null;
        case 'world-breach': return COMPACT_ROUTES.some(x => x === data.route) && (data.handover === undefined || data.handover === true)
            ? { type: 'world-breach', route: data.route as typeof COMPACT_ROUTES[number], ...(data.handover ? { handover: true } : {}) } : null;
        case 'world-extract': return data.support === 'undermine' || isCompactClan(data.support) ? { type: 'world-extract', support: data.support } : null;
        case 'story-decision': return (['rematch', 'hear-out', 'cover', 'expose', 'protect-families', 'keep-evidence', 'trust', 'prepare-alone'] as const)
            .some(choice => choice === data.choice) ? { type: 'story-decision', choice: data.choice as CompactDecision } : null;
        case 'act': return data.site === 'watch' || data.site === 'bell' ? { type: 'act', site: data.site } : null;
        case 'step': return typeof data.dx === 'number' && typeof data.dy === 'number' ? { type: 'step', dx: data.dx, dy: data.dy } : null;
        case 'start-fight': return data.kind === 'rival' || data.kind === 'commander' || data.kind === 'operative'
            || data.kind === 'patrol' || data.kind === 'pursuit' ? { type: 'start-fight', kind: data.kind } : null;
        default: return null;
    }
}

function worldCommand(command: CompactRequest): command is CompactWorldCommand {
    return command.type === 'world-decide' || command.type === 'world-brief' || command.type === 'world-inspect'
        || command.type === 'world-rival' || command.type === 'world-breach' || command.type === 'world-extract';
}
async function worldView(current: CompactCampaign, now: number) {
    return current.story?.ending && current.phase !== 'chapter-end'
        ? advanceCompactCycle(await kv.get<CompactWorldCycle>(COMPACT_WORLD_KEY), now) : undefined;
}

export const compactInfluenceKey = (owner: string, cycle: number) => `compact:influence:${cycle}:${safeName(owner)}`;

class UnsupportedCase extends Error {}
function campaignOf(char: Record<string, unknown>): CompactCampaign {
    const saved = char.compactCase as CompactCampaign | undefined;
    if (saved == null) return emptyCompactCampaign();
    // A rollback must never turn a later save format into an empty case. A
    // revision-zero request could otherwise overwrite all the player's choices.
    if (saved.schema !== 1 || !Number.isSafeInteger(saved.revision) || saved.revision < 0
        || !saved.clues || typeof saved.clues !== 'object' || Array.isArray(saved.clues)
        || !['entry', 'rival', 'choice', 'investigation', 'compound', 'chapter-intro', 'chapter-end', 'decision', 'complete'].includes(saved.phase))
        throw new UnsupportedCase();
    return saved;
}
// start-fight commits the case's pointer, then writes the session after the
// commit. A second tab that reads in between sees a pointer with no session.
// Resetting it then would let the late session write publish an orphaned
// active fight, so a missing session only counts as lost after this grace.
export const COMPACT_START_GRACE_MS = 15_000;
const STARTING = 'The encounter is still starting. Try again in a moment.';
function encounterStarting(current: CompactCampaign, now: number) {
    const at = current.encounter?.startedAt;
    return typeof at === 'number' && now - at < COMPACT_START_GRACE_MS;
}
function compactPreviewEnabled(): boolean {
    return COMPACT_ENABLED;
}
function boundFight(session: SoloPveSession | null, owner: string, current: CompactCampaign) {
    const expected = current.encounter;
    return session && expected && session.ownerSlug === owner && session.sessionId === expected.id
        && session.encounter.kind === `compact-${expected.kind}` && session.encounter.bindingId === expected.id ? session : null;
}

// The durable fight can outlive its separate busy marker. Never open an
// interactive arena from a GET (or a stale POST) while another fight owns
// that marker. Only an explicit, revision-checked Resume can repair it.
async function entryFor(owner: string, session: SoloPveSession | null, now: number) {
    if (!session || session.status !== 'active' || session.expiresAt <= now) return { session };
    const marker = await kv.get(battleStateKey(owner));
    if (!isBattleStateProjection(marker) || marker.kind !== 'solo-pve' ||
        marker.sessionId !== session.sessionId || marker.expiresAt <= now) return { session: null, resumeRequired: true };
    return { session };
}

class ConcurrentBattle extends Error {}
async function repairMissingMarker(owner: string, session: SoloPveSession) {
    const key = battleStateKey(owner);
    // There is a read/write window even under our save lock: publication
    // by a different combat host must win over this recovery. Restrict the
    // shared Solo-PvE publisher's marker write to a missing key only.
    await repairSoloPveSessionPublication(session.sessionId, { kv: {
        get: <T>(k: string) => kv.get<T>(k),
        set: async (k, value, options) => {
            if (k !== key) return kv.set(k, value, options);
            if (!await kv.compareSet(key, null, value, { ex: options?.ex })) throw new ConcurrentBattle();
            return 'OK';
        },
        hset: (k, fields) => kv.hset(k, fields),
    } });
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
    cors(res, req);
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') return res.status(204).end();
    if (!compactPreviewEnabled()) return res.status(404).json({ error: 'The Compact is not available.' });
    if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).end();
    try {
        const body = req.method === 'POST'
            ? (typeof req.body === 'string' ? JSON.parse(req.body) : req.body ?? {})
            : req.query;
        if (!body || typeof body !== 'object' || Array.isArray(body)) return res.status(400).json({ error: 'Invalid case action.' });
        const owner = safeName(String(body.playerName ?? ''));
        if (!owner) return res.status(400).json({ error: 'Choose a character.' });
        if (!enforceRateLimit(req, res, 'compact-preauth', 480, 60_000)) return;
        if (await authedPlayer(req, owner) !== owner) return res.status(401).json({ error: 'Sign in again to open this case.' });
        // Walking sends one request per tile, so a player holding a key would
        // spend the whole action allowance on steps and be refused mid-corridor.
        // Steps get their own, larger bucket; every other action keeps 150/min.
        const stepping = req.method === 'POST' && (body.command as { type?: unknown } | undefined)?.type === 'step';
        if (!enforceRateLimit(req, res, stepping ? 'compact-step' : 'compact-case', stepping ? 300 : 150, 60_000, owner)) return;
        // A world visitor only needs the current watch, not another player's
        // case or a read of their own full save. Viewing does not settle reviews.
        if (req.method === 'GET' && body.view === 'checkpoint') {
            const stored = await kv.get<CompactWorldCycle>(COMPACT_WORLD_KEY);
            return res.status(200).json(compactCheckpoint(stored, Date.now()));
        }

        const command = req.method === 'POST' ? parseCompactCommand(body.command) : null;
        if (req.method === 'POST' && (!command || !Number.isSafeInteger(body.revision) || body.revision < 0)) {
            return res.status(400).json({ error: 'Invalid case action.' });
        }
        if (!command) {
            const saved = await kv.get<{ character?: Record<string, unknown>; _saveVersion?: number }>(`save:${owner}`);
            if (!saved?.character) return res.status(404).json({ error: 'Character not found.' });
            const current = campaignOf(saved.character);
            const session = current.encounter ? boundFight(await readSoloPveSession(current.encounter.id), owner, current) : null;
            const now = Date.now();
            // Send the owner readback only if requested and the local case
            // differs. Its version must be reconciled with pending edits,
            // never adopted on the strength of a partial case response.
            const refresh = typeof body.knownRevision === 'string' && /^\d+$/.test(body.knownRevision)
                && Number(body.knownRevision) !== current.revision;
            return res.status(200).json({ case: current, ...await entryFor(owner, session, now),
                ...(refresh ? { character: saved.character } : {}), _saveVersion: saved._saveVersion,
                cycle: await worldView(current, now), serverNow: now });
        }

        // Combat settlement and projection retirement fence regeneration under
        // the player's save lock too. Never call them inside mutatePlayerSave:
        // the nested lock can strand an expired fight. Re-read the binding and
        // revision in the mutation below before advancing any case state.
        if (command.type === 'start-fight' || command.type === 'settle-fight') {
            const snapshot = await kv.get<{ character?: Record<string, unknown> }>(`save:${owner}`);
            if (!snapshot?.character) return res.status(404).json({ error: 'Character not found.' });
            const current = campaignOf(snapshot.character);
            if (current.revision === body.revision && command.type === 'start-fight' && !current.encounter) {
                if (await battleLockedFor(owner) || await findTowerBattleStartConflict([owner]))
                    return res.status(409).json({ error: 'Finish your other fight before continuing.' });
                const held = await settleHeldFights(owner);
                if (!held.ok) return res.status(held.status).json({ error: held.error });
            }
            if (current.revision === body.revision && command.type === 'settle-fight' && current.encounter) {
                const { id } = current.encounter;
                const stored = await readSoloPveSession(id);
                const match = boundFight(stored, owner, current);
                if (stored && !match) return res.status(409).json({ error: 'That encounter belongs to a different case.' });
                if (!stored && encounterStarting(current, Date.now())) return res.status(409).json({ error: STARTING });
                if (!match) await retireBattlePresence(kv, owner, id);
                else if (match.status === 'done') await repairSoloPveTerminalPublication(match);
                else if (match.expiresAt <= Date.now()) {
                    const retired = await terminalizeLapsedSoloPveSession(id);
                    if (!retired.ok) return res.status(retired.status).json({ error: retired.error });
                }
            }
        }

        // This preview uses the normal combat admission boundary, but no trial,
        // story chapter, mission reward, world score, or clan record.
        const mutate = () => mutatePlayerSave<Reply>(owner, async ({ character, record }): Promise<PlayerSaveMutation<Reply>> => {
            const current = campaignOf(character);
            const started = current.encounter ? boundFight(await readSoloPveSession(current.encounter.id), owner, current) : null;
            if (body.revision !== current.revision) {
                return { ok: true, character, write: false, value: { case: current, session: started, message: 'Something changed since you opened this. The board is up to date now.' } };
            }
            const now = Date.now();
            const presence = onlineStore.get(owner);
            const online = presence && now - presence.lastSeenAt < 30_000 ? presence : null;
            // A recent continuous-map crossing can precede the travel save.
            // Both sources are server-owned. The browser never supplies a sector.
            const ctx = { level: Number(character.level) || 0, sector: Number(online?.sector ?? record.currentSector) || 0, now };
            const traveling = !!record.pendingTravel || (online?.travelingUntil ?? 0) > now;
            if (command.type === 'cameo' && (character.onboardingStep !== 'done'
                || character.firstContract && !(character.firstContract as { acknowledgedAt?: number }).acknowledgedAt))
                return refuse(409, 'Finish the current Academy scene first.');
            const siteAction = command.type === 'inspect' || command.type === 'breach' || command.type === 'world-inspect' || command.type === 'world-rival' || command.type === 'world-breach'
                || command.type === 'story-decision' && current.story?.chapter === 35 || command.type === 'act' || command.type === 'survey'
                || command.type === 'extract' || command.type === 'world-extract';
            // Movement cannot settle an objective: use presence between sites,
            // then recheck the durable combat lock for each interaction.
            if ((siteAction || command.type === 'step') && (traveling || online?.inBattle || siteAction && await battleLockedFor(owner))) {
                return refuse(409, 'Finish your trip or your fight first.');
            }
            if (worldCommand(command)) {
                const previous = await kv.get<CompactWorldCycle>(COMPACT_WORLD_KEY);
                const run = current.operation;
                const influenceKey = command.type === 'world-extract' && run?.cycle != null ? compactInfluenceKey(owner, run.cycle) : null;
                const marked = influenceKey && await kv.get(influenceKey);
                const at = Date.now();
                const cycle = advanceCompactCycle(previous, at);
                // A separate short-lived receipt also prevents restored/older
                // character snapshots from counting twice in the same review.
                const latest = marked && current.world && run?.cycle === cycle.cycle
                    ? { ...current, world: { ...current.world, influencedCycle: cycle.cycle } } : current;
                const next = applyCompactWorld(latest, command, cycle, { ...ctx, now: at,
                    ...(command.type === 'world-breach' ? { runId: randomUUID() } : {}) });
                if (!next.ok) return refuse(409, next.error);
                const updated = next.updatedCycle ?? cycle;
                // The player's exact extraction receipt and the counted review
                // update are one CAS. A failed write cannot consume only one.
                const atomicProof = updated === previous ? undefined
                    : { key: COMPACT_WORLD_KEY, expected: previous, value: updated,
                        ...(next.updatedCycle && influenceKey ? { additionalOps: [{
                            op: 'cas' as const, key: influenceKey, expected: null, value: next.state.world!.receipt!, ex: 14 * 86_400,
                        }] } : {}) };
                return { ok: true, atomicProof, character: { ...character, compactCase: next.state },
                    value: { case: next.state, session: null, message: next.message, cycle: updated, serverNow: at } };
            }
            if (command.type === 'start-fight') {
                if (started) {
                    if (started.status === 'active' && started.expiresAt > now) {
                        const projection = await kv.get(battleStateKey(owner));
                        if (!projection) await repairMissingMarker(owner, started);
                        else if (!isBattleStateProjection(projection) || projection.kind !== 'solo-pve' ||
                            projection.sessionId !== started.sessionId || projection.expiresAt <= now)
                            return refuse(409, 'Finish your other fight before returning to the case.');
                    }
                    return { ok: true, character, write: false, value: { case: current, session: started } };
                }
                const rivalSector = current.story ? compactStorySite(current.story) : 59;
                if (traveling) return refuse(409, 'Finish your trip before you start a fight.');
                if (command.kind === 'operative') {
                    const cycle = await worldView(current, now);
                    if (!cycle || current.world?.cycle !== cycle.cycle || current.world.ruler !== cycle.ruler)
                        return refuse(409, 'That contact has moved on. Open this week’s brief.');
                }
                if (command.kind === 'rival' && ctx.sector !== rivalSector)
                    return refuse(409, `Meet Ritsu in sector ${rivalSector}.`);
                const id = `compact-${randomUUID()}`;
                const next = applyCompactCampaign(current, { type: 'battle-started', id, kind: command.kind }, ctx);
                if (!next.ok) return refuse(409, next.error);
                if (isIncapacitated(character) || await battleLockedFor(owner) || await findTowerBattleStartConflict([owner]))
                    return refuse(409, 'Finish your other fight or recover before continuing.');
                const clan = (command.kind === 'operative' ? current.world?.ruler : current.operation?.clan) ?? 'caldera';
                const def = COMPACT_HIDEOUTS[clan];
                const hard = current.operation?.purpose === 'finale' || current.operation?.purpose === 'world';
                const profile = compactFightProfile(command.kind, ctx.level, clan, hard, current.operation, current.story?.chapter === 35);
                const session = buildSoloPveAiEncounter({
                    sessionId: id, playerName: owner, save: await augmentSaveWithForgedDefs(record) ?? record,
                    profile, admin: await loadAdminCombatContent(), now,
                    rosterKit: compactRosterKit(profile.id), spar: true, difficultyMode: 'STORY', aiTurnPolicy: STANDARD_PVE_AI_POLICY,
                    encounter: { kind: `compact-${command.kind}`, id: profile.id, bindingId: id },
                    environment: { biome: command.kind === 'rival' ? 'central' : 'volcano' },
                    locationLabel: command.kind === 'rival' ? rivalSector === 59 ? 'Northroad Saddle' : 'Ashbrook Hills'
                        : command.kind === 'operative' ? def.contact.split(' · ')[0] : def.title,
                });
                // The common profile sanitizer intentionally excludes AVIF.
                // Only use a fixed, local portrait from this trusted story roster.
                if (profile.avatarImage === `/npc-portraits/${profile.id}.avif`) session.enemy.character.avatarImage = profile.avatarImage;
                // The durable pointer commits first. If publication fails, a
                // later status/settle request can find or safely reset it,
                // but only after the start grace (see settle-fight).
                const state = { ...next.state, encounter: { ...next.state.encounter!, startedAt: now } };
                return { ok: true, character: { ...character, compactCase: state },
                    value: { case: state, session }, afterCommit: () => writeSoloPveSession(session) };
            }
            if (command.type === 'settle-fight') {
                if (!current.encounter) return { ok: true, character, write: false, value: { case: current, session: null } };
                if (started?.status === 'active') return refuse(409, 'That fight isn’t over yet.');
                if (!started && encounterStarting(current, now)) return refuse(409, STARTING);
                const next = applyCompactCampaign(current, { type: 'battle-ended', id: current.encounter.id,
                    won: started?.status === 'done' && started.winner === 'player' && started.outcome === 'win',
                    expired: !started || !!started.terminalEvidence?.lapsedAt }, ctx);
                if (!next.ok) return refuse(409, next.error);
                return { ok: true, character: { ...character, compactCase: next.state }, value: { case: next.state, session: null, message: next.message } };
            }
            if (command.type === 'extract' && current.operation?.purpose === 'world') return refuse(409, 'Before you leave, choose a clan to back, or undermine the ruler.');
            const next = applyCompactCampaign(current, command, { ...ctx, ...(command.type === 'breach' ? { runId: randomUUID() } : {}) });
            if (!next.ok) return refuse(409, next.error);
            return { ok: true, character: { ...character, compactCase: next.state }, value: { case: next.state, session: null, message: next.message } };
        });
        const changesWorld = worldCommand(command) || command.type === 'start-fight' && command.kind === 'operative';
        const result = changesWorld ? await withKvLock(COMPACT_WORLD_KEY, mutate, { failClosed: true }) : await mutate();
        if (!result.ok) return res.status(result.status).json({ error: result.error });
        const now = result.value.serverNow ?? Date.now();
        return res.status(200).json({ ...result.value, ...await entryFor(owner, result.value.session, now), character: result.character, _saveVersion: result._saveVersion,
            cycle: result.value.cycle ?? await worldView(result.value.case, now), serverNow: now });
    } catch (error) {
        if (error instanceof UnsupportedCase) return res.status(409).json({ error: 'This version cannot read your case. Your progress has not changed.' });
        if (error instanceof SyntaxError) return res.status(400).json({ error: 'Invalid case action.' });
        if (error instanceof Error && error.message === 'player-save-version-conflict')
            return res.status(409).json({ error: 'The case changed in another session. Reload the board to continue.' });
        if (error instanceof ConcurrentBattle) return res.status(409).json({ error: 'Another fight started. Finish it before resuming the case.' });
        if (error instanceof LockContendedError) return res.status(503).json({ error: 'The case is busy. Try again shortly.' });
        console.error('[story/compact]', error);
        return res.status(500).json({ error: 'The case could not sync. Reopen the board to recover.' });
    }
}
