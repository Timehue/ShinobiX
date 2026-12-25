import { randomUUID, randomInt } from 'node:crypto';
import { safeLogValue } from '../_safe-log.js';
import { campaignSupportTiers, campaignPreparationContext, recordPreparationAttack } from '../_war-preparations.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { authedPlayerOrAdmin } from '../_auth.js';
import { enforceRateLimitKv } from '../_ratelimit.js';
import { withKvLock } from '../_lock.js';
import { campaignWarPlayable, mutateCampaignWar, awardCampaignBattle, type CampaignWarRow } from '../_village-war-campaign.js';
import { campaignView, campaignObjectiveAvailable, reserveCampaignOperation, updateShrineControl, advanceCampaign, WAR_OPERATIONS,
    campaignDay, type WarBattleMode, type WarOperation } from '../../shared/village-war-campaign.js';
import { maskedGarrisonDefenderName } from '../_sector-war-garrison-defender.js';
import { campaignHushAvatar, fieldCampaignHush, sealCampaignHushCombat, sealCampaignHushTeam } from '../_village-war-hush-defender.js';
import { STANDARD_PVE_AI_POLICY } from '../solo-pve/_ai-turn-policy.js';
import { buildGarrisonEncounter } from '../_sector-war-garrison-encounter.js';
import { sealWarTeam } from '../_pet-showdown/war-team.js';
import { resolveWarDuel, type WarDuelInput } from '../_pet-showdown/war-duel.js';
import { replayFromOpposingSide } from '../_pet-showdown/_viewer-replay.js';
import { resolveChronicleDeckMutation, resolveChronicleDeckWithSave } from '../card-clash/_deck.js';
import { createAiMatch, applyPlayerAction, projectAiMatch, advanceAi, type AiMatchSession } from '../card-clash/_ai-engine.js';
import { recordFreePlayParticipation, type FreePlayParticipation } from '../card-clash/_freeplay-legacy.js';
import { cardCpReply, prepareCardGarrisonCpCredit, prepareCardPvpCpCredit, settleCardCpCredit,
    type CardCpCommitted, type CardCpCredit } from '../card-clash/_card-cp.js';
import { createMatch, applyAction, advanceExpiredChronicleTurn, projectMatchForViewer, TURN_TIMEOUT_MS,
    type ChronicleMatch, type ChronicleActionIntent } from '../../shared/chronicle-duel.js';
import { readSoloPveSession, writeSoloPveSession } from '../solo-pve/_store.js';
import type { SoloPveSession } from '../solo-pve/_session.js';
import { buildSoloPveAiEncounter } from '../solo-pve/_ai-encounter.js';
import { settleHeldFights } from '../pve/_held-fights.js';
import { settlePveFightOutcome } from '../pve/_fight-outcome-settlement.js';
import { combatMissionByKey } from '../missions/_mission-catalog.js';
import { missionEnemyTemplate } from '../_authoritative-pve.js';
import { loadAdminCombatContent } from '../_admin-content.js';
import { augmentSaveWithForgedDefs } from '../_forged-item-registry.js';
import { hydrateCharacterFromSave, sealItemCharges, type PvpSession } from '../pvp/session.js';
import pvpHandler from '../pvp/session.js';
import { saveChallengeRecord } from '../pvp/_challenge-authorization.js';
import { loadPvpPendingSessionPointer, publishPvpPendingSessionPointers } from '../pvp/_pending-session.js';
import { projectChallengerCharacter } from '../player/challenge.js';
import { kickPlayer } from '../_realtime/notify.js';
import { pushOfflineNotice } from '../player/_offline-notices.js';
import { onlineStore } from '../_realtime/online-store.js';
import { isIncapacitated } from '../_elapsed-state.js';
import { readSavePresenceFacts, type SavePresenceFacts } from '../_save-presence-facts.js';
import { strongholdLocation, touchStrongholdPresence, leaveStrongholdPresence } from '../_stronghold-presence.js';
import { sectorPresenceBlock } from '../_sector-presence-gate.js';
import { VILLAGE_BIOME, isSectorWarVillage } from '../_war-map-sectors.js';
import { shrineRoomLocation, touchShrineRoom, leaveShrineRoom, shrineRoomPlayers, renewShrineCombatPresence, confirmShrineRoomVillage } from '../_village-war-shrine-presence.js';
import { applyShrineClosingControl, scheduleShrineClosing } from '../_village-war-shrine-closing.js';
import { fieldOperationAction, fieldMissionFor, projectFieldMission, guardStrongholdAction } from '../_village-war-field-operations.js';
import { getSectorOwnerVillage } from '../_sector-war-store.js';
import { isNpcAccount } from '../../shared/npc-village-roster.js';
import { woundNpc } from '../_npc-wounds.js';
import { isNpcPossessed } from '../_npc-possession.js';
import type { NpcGarrisonAssault } from '../_village-war-npc-assault.js';

const RETAIN = 14 * 86_400;
const SHRINE_ROOM_ACTIONS = new Set(['shrine-enter', 'shrine-state', 'shrine-step', 'shrine-leave']);
const DEFENSE_TTL = 86_400;
interface CampaignRun {
    id: string; warId: string; generation: number; objectiveId?: string; operation?: WarOperation;
    mode: WarBattleMode; attacker: string; defender: string; attackerVillage: string; defenderVillage: string;
    npc: boolean; createdAt: number; status: 'prepared' | 'active' | 'done';
    pet?: WarDuelInput; petWinner?: 'from' | 'to';
    card?: ChronicleMatch; aiCard?: AiMatchSession; battleId?: string;
    result?: { scored: boolean; points: number }; saveVersion?: number; endedAt?: number;
    fieldMissionId?: string;
    /** Card mode: the plays each side made, for the Chronicle Point participation rule. */
    participation?: FreePlayParticipation;
    /** Card mode: the Chronicle Point outbox (api/card-clash/_card-cp.ts). */
    cpCredit?: CardCpCredit;
    /**
     * Combat against the AI copy, by a Cinderhold shinobi the server plays: it
     * has no browser for the solo PvE seat a player plays, so both sealed
     * builds fought on the server when the run was prepared
     * (api/_village-war-npc-assault.ts), and the run scores as it is admitted.
     */
    merc?: NpcGarrisonAssault;
}
interface Defense { player: string; village: string; objectiveId: string; seenAt: number; }
function availableDefense(war: CampaignWarRow, row: Defense | null, village: string, now: number) {
    if (!row || row.village !== village || !campaignWarPlayable(war, now) || now - row.seenAt >= DEFENSE_TTL * 1000) return null;
    const objective = war.campaign!.strongholds.find(entry => entry.id === row.objectiveId && entry.village === village);
    return objective && campaignObjectiveAvailable(war.campaign!, objective, village, now) ? row : null;
}
const runKey = (id: string) => `village-campaign-run:${id}`;
const defensePrefix = (war: CampaignWarRow) => `village-campaign-defense:${war.id}:g${war.declarationGeneration}:`;
const activeKey = (war: CampaignWarRow, player: string) => `village-campaign-active:${war.id}:g${war.declarationGeneration}:${player}`;
/** A player-facing refusal: its message is safe to return verbatim. */
export class WarCampaignRefusal extends Error {
    constructor(message: string) { super(message); this.name = 'WarCampaignRefusal'; }
}
function refuse(message: string): never { throw new WarCampaignRefusal(message); }

export const WAR_CAMPAIGN_BUSY_MESSAGE = 'Village war is busy. Please retry.';
// The shared war helpers (_village-war-campaign.ts, _village-war-field-
// operations.ts) refuse with a plain `new Error('One player-facing sentence.')`.
// Only that exact shape is echoed; anything else (a lock-contention error that
// names its KV key, a storage/driver/runtime error, a TypeError) is logged and
// answered with the generic busy message so internals never reach the client.
const PLAYER_SENTENCE = /^[A-Z][A-Za-z0-9 ,.'’!?()-]{2,159}[.!?]$/;
export function warCampaignErrorMessage(error: unknown): { message: string; internal: boolean } {
    if (error instanceof WarCampaignRefusal) return { message: error.message, internal: false };
    if (error instanceof Error && Object.getPrototypeOf(error) === Error.prototype
        && !('code' in error) && PLAYER_SENTENCE.test(error.message)) {
        return { message: error.message, internal: false };
    }
    return { message: WAR_CAMPAIGN_BUSY_MESSAGE, internal: true };
}
async function notify(to: string, notice: Record<string, unknown>) {
    const key = `challenges:${to}`;
    await withKvLock(key, async () => {
        const notices = await kv.get<Record<string, unknown>[]>(key) ?? [];
        if (!notices.some(n => n.id === notice.id)) await kv.set(key, [...notices, notice].slice(-20), { ex: 600 });
    }, { failClosed: true });
    kickPlayer(to, 'challenge');
}
async function legalDeck(slug: string): Promise<string[] | null> {
    const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${slug}`);
    if (!save?.character) return null;
    const deck = resolveChronicleDeckMutation(save.character, []);
    return deck.ok ? deck.value.deck : null;
}
/**
 * `facts` carries the save facts already read in this request. A shrine
 * request takes the roster before and after its change under the war-row lock,
 * and every player in the room polls through that lock, so each name is read
 * once and only as the projected facts, never the whole save.
 */
async function shrineRoster(war: CampaignWarRow, sector: number, facts = new Map<string, SavePresenceFacts>()) {
    const candidates = shrineRoomPlayers(war, sector);
    const missing = [...new Set(candidates.map(({ player }) => player.name).filter(name => !facts.has(name)))];
    (await readSavePresenceFacts(missing)).forEach((row, index) => facts.set(missing[index], row));
    return candidates.flatMap(({ player, tile }) => {
        const character = facts.get(player.name)?.character, village = String(character?.village ?? '');
        const eligible = !!character && war.villages.includes(village) && Number(character.level) >= 15 && !isIncapacitated(character);
        confirmShrineRoomVillage(player.name, eligible ? village : undefined);
        return eligible ? [{ name: player.name, displayName: String(character!.name ?? player.displayName), village, tile, inBattle: !!player.inBattle,
            starterWorldModel: player.starterWorldModel }] : [];
    });
}
/**
 * One step inside the golden shrine, without the war-row lock or a war-row
 * write. Every shrine request used to queue on the war-wide lock to rewrite the
 * whole row, so a busy room refused steps as "Village war is busy". A step
 * cannot change who is inside: it needs a live room lease (shrineRoomLocation)
 * and only renews it. Control time is measured in memory from presence
 * (_village-war-shrine-closing.ts) and saved by that module's own 5 s timer and
 * by every room poll, so nothing a step did to the row was the only record of
 * anything. The checks are the locked path's, in its order, and the reply is
 * built from a copy of the row, so it shows the same live control and totals.
 */
async function stepShrineRoom(war: CampaignWarRow, me: string, character: Record<string, unknown>, village: string, body: Record<string, unknown>) {
    const now = Date.now(), objective = war.campaign!.shrine.find(o => o.id === body.objectiveId);
    if (!objective) refuse('This shrine belongs to another war.');
    if (!campaignWarPlayable(war) || isIncapacitated(character) || Number(character.level) < 15) refuse('Recover and reach level 15 before entering the shrine.');
    const block = sectorPresenceBlock(me, objective.sector);
    if (block) refuse(block.error);
    const player = onlineStore.get(me);
    if (player?.locationUnverified || (player?.travelingUntil ?? 0) > now) refuse('Finish your travel before entering the shrine.');
    const location = shrineRoomLocation(me, war, objective.sector, now);
    if (!location || location.objectiveId !== objective.id) refuse('Travel to the shrine sector and enter its golden shrine first.');
    const next = Number(body.tile), x = next % 12, y = Math.floor(next / 12), tile = location.tile;
    if (player?.inBattle || !Number.isInteger(next) || x < 1 || x > 10 || y < 1 || y > 10
        || Math.abs(x - tile % 12) + Math.abs(y - Math.floor(tile / 12)) !== 1) refuse('Choose an adjacent floor tile while out of battle.');
    touchShrineRoom(me, war, objective.sector, objective.id, next, now);
    const view = structuredClone(war), shown = view.campaign!.shrine.find(o => o.id === objective.id)!;
    applyShrineClosingControl(view, now);
    advanceCampaign(view.campaign!, now);
    const players = await shrineRoster(view, objective.sector);
    updateShrineControl(view.campaign!, shown, players.map(p => p.village), now);
    const { controlParticipantMs: _private, ...publicObjective } = shown;
    return { ok: true, room: { objective: publicObjective, players, serverNow: now }, campaign: campaignView(view.campaign!, view.villages, village, now) };
}
async function shrineOpponent(war: CampaignWarRow, objectiveId: string, enemy: string, target?: string): Promise<Defense | null> {
    const objective = war.campaign!.shrine.find(o => o.id === objectiveId)!;
    for (const player of await shrineRoster(war, objective.sector)) {
        if (player.village !== enemy || player.inBattle || (target && player.name !== safeName(target))) continue;
        if (await loadPvpPendingSessionPointer(kv, player.name)) continue;
        if (isNpcAccount(player.name) && !(await (await import('../_npc-village-campaign.js')).npcCampaignFighterFree(player.name, { allowPossessed: true }))) continue;
        const active = await kv.get<string>(activeKey(war, player.name));
        const run = await refreshCombatRun(active ? await kv.get<CampaignRun>(runKey(active)) : null);
        if (run && run.status !== 'done') continue;
        return { player: player.name, village: enemy, objectiveId, seenAt: Date.now() };
    }
    return null;
}
// Call with the run lock held. Combat owns its terminal state; campaign polling
// must not be required to release a completed attack or defense assignment.
async function syncCompletedCombat(run: CampaignRun): Promise<CampaignRun> {
    if (run.mode !== 'combat' || run.npc || !run.battleId || (run.status === 'done' && run.result)) return run;
    const combat = await kv.get<{ status: string; winner?: string; endedAt?: number }>(`pvp:${run.battleId}`);
    if (!combat && run.status === 'prepared') return releaseUndispatchedCombat(run);
    if (combat?.status !== 'done') return run;
    if (combat.winner !== 'p1' && combat.winner !== 'p2') {
        await scoreRun(run, 'draw', combat.endedAt ?? Date.now());
        return run;
    }
    const war = await kv.get<CampaignWarRow>(`world:war:${run.warId}`);
    const receipt = war?.declarationGeneration === run.generation ? war.campaign?.receipts[`combat:${run.battleId}`] : undefined;
    run.status = 'done';
    if (receipt) run.result = { scored: receipt.points > 0, points: receipt.points };
    await kv.set(runKey(run.id), run, { ex: RETAIN });
    await kv.delIfEqual(`village-campaign-assigned:${run.defender}`, run.id);
    return run;
}
/**
 * An assignment whose PvP battle was refused stays prepared, so the attacker can
 * retry it. Once its objective closes no battle can be admitted for it any more:
 * end it without points, or both fighters would be held to it all war long.
 * Call with the run lock held; dispatch creates the battle under the same lock.
 */
async function releaseUndispatchedCombat(run: CampaignRun): Promise<CampaignRun> {
    const war = await kv.get<CampaignWarRow>(`world:war:${run.warId}`), now = Date.now();
    if (!war?.campaign?.admissions[run.id] || war.endedAt || war.declarationGeneration !== run.generation) return run;
    const objective = [...war.campaign.shrine, ...war.campaign.strongholds].find(o => o.id === run.objectiveId);
    if (!objective || now < objective.closesAt) return run;
    await scoreRun(run, 'draw', now);
    return run;
}
async function refreshCombatRun(run: CampaignRun | null): Promise<CampaignRun | null> {
    if (!run || run.mode !== 'combat' || run.npc || (run.status === 'done' && run.result)) return run;
    return withKvLock(runKey(run.id), async () => {
        const current = await kv.get<CampaignRun>(runKey(run.id));
        return current ? syncCompletedCombat(current) : null;
    }, { failClosed: true });
}
/**
 * The turn clock of a card defense a queued Cinderhold shinobi plays (run.aiCard
 * with run.npc false). Against a player defender the clock runs on every poll
 * and the defender's own polls end a walked-out attacker's duel; the server-
 * played seat never polls, so the attacker's expired turns are passed here,
 * each at its own deadline with the seat answering at once, and the AFK rule
 * forfeits a duel the attacker left. Returns whether anything changed.
 */
function lapseNpcCardDefense(run: CampaignRun, now: number): boolean {
    const session = run.aiCard;
    if (!session || run.npc || session.state.status !== 'active') return false;
    let changed = false;
    for (let pass = 0; pass < 8 && session.state.status === 'active'; pass++) {
        const state = session.state;
        const due = state.responseWindow ? state.responseWindow.expiresAt : state.turnStartedAt + TURN_TIMEOUT_MS;
        if (due > now) break;
        const passed = advanceExpiredChronicleTurn(state, due);
        if (passed === state) break;
        session.state = passed;
        changed = true;
        advanceAi(session, due);
    }
    if (changed && session.state.status === 'complete') run.endedAt ??= now;
    return changed;
}
/** Under the run lock: an NPC-defended card run whose attacker walked out ends by its clock (and scores). */
async function refreshNpcCardDefense(run: CampaignRun | null): Promise<CampaignRun | null> {
    if (!run?.aiCard || run.npc || run.status === 'done') return run;
    return withKvLock(runKey(run.id), async () => {
        const current = await kv.get<CampaignRun>(runKey(run.id));
        if (!current || !lapseNpcCardDefense(current, Date.now())) return current;
        await kv.set(runKey(current.id), current, { ex: RETAIN });
        if (current.aiCard!.state.status === 'complete') await scoreRun(current, current.aiCard!.state.winner ?? 'draw', current.endedAt!);
        return current;
    }, { failClosed: true });
}
async function chooseDefense(war: CampaignWarRow, objectiveId: string, enemy: string, mode: WarBattleMode): Promise<Defense | null> {
    const keys = await kv.keys(`${defensePrefix(war)}*`);
    const rows = keys.length ? await kv.mget<Defense[]>(...keys) : [];
    for (const row of rows.filter((r): r is Defense => !!r && r.village === enemy && r.objectiveId === objectiveId && Date.now() - r.seenAt < DEFENSE_TTL * 1000)
        .sort((a, b) => a.seenAt - b.seenAt)) {
        const save = await kv.get<{ character?: Record<string, unknown> }>(`save:${row.player}`);
        const presence = onlineStore.get(row.player);
        if (!presence || !save?.character || save.character.village !== enemy || !(Number(save.character.level) >= 15) || isIncapacitated(save.character)
            || presence?.inBattle || (presence?.travelingUntil ?? 0) > Date.now()) continue;
        if (await loadPvpPendingSessionPointer(kv, row.player)) continue;
        // A queued Cinderhold defender (Push 4b) must still be free to fight:
        // not wounded, logged off, admin-played or already in a server-played fight.
        if (isNpcAccount(row.player) && !(await (await import('../_npc-village-campaign.js')).npcCampaignFighterFree(row.player, { allowPossessed: true }))) continue;
        if (mode === 'pet' && !(await sealWarTeam(row.player))?.length) continue;
        if (mode === 'card' && !(await legalDeck(row.player))) continue;
        const active = await kv.get<string>(activeKey(war, row.player));
        const attacking = await refreshCombatRun(await refreshNpcCardDefense(active ? await kv.get<CampaignRun>(runKey(active)) : null));
        if (attacking && attacking.status !== 'done') continue;
        // One assignment per defender, across all modes/objectives.
        const assignment = await kv.get<string>(`village-campaign-assigned:${row.player}`);
        if (assignment) {
            const prior = await refreshCombatRun(await refreshNpcCardDefense(await kv.get<CampaignRun>(runKey(assignment))));
            if (prior && prior.warId === war.id && prior.generation === war.declarationGeneration && prior.status !== 'done') continue;
            await kv.delIfEqual(`village-campaign-assigned:${row.player}`, assignment);
        }
        return row;
    }
    return null;
}
/**
 * Pay a finished card battle's Chronicle Points (call with the run lock held).
 * A duel against a defending player pays like every other PvP card duel; a won
 * assault on the Anbu or Kage deck pays like a sector-war garrison, and the
 * personal daily support allowance it reserves bounds it.
 */
async function settleCampaignCardPoints(run: CampaignRun): Promise<CardCpCommitted> {
    const state = run.card ?? run.aiCard?.state;
    if (state?.status !== 'complete') return {};
    let created = false;
    if (!run.cpCredit) {
        const receiptId = `village-campaign-card:${run.id}`;
        const endedAt = run.endedAt ?? Date.now();
        const credit = run.card
            ? prepareCardPvpCpCredit({ p1Name: run.attacker, p2Name: run.defender, state: run.card,
                participation: run.participation, updatedAt: endedAt }, receiptId, 'war')
            : prepareCardGarrisonCpCredit({ receiptId, attackerName: run.attacker, won: state.winner === 'p1', endedAt });
        if (credit) { run.cpCredit = credit; created = true; }
    }
    const points = await settleCardCpCredit(run.cpCredit);
    if (created || points.changed) await kv.set(runKey(run.id), run, { ex: RETAIN });
    return points.committed;
}
/** `deliver` hands the viewer's save back once after their points commit; only under the run lock. */
async function projectRun(run: CampaignRun, me: string, points?: { committed?: CardCpCommitted; deliver: boolean }) {
    if (run.status === 'prepared') return { runId: run.id, mode: run.mode, npc: run.npc, defending: !run.npc && me === run.defender, status: run.status };
    const side = me === run.attacker ? 'p1' : 'p2';
    let session: unknown;
    if (run.card) session = projectMatchForViewer(run.card, side);
    if (run.aiCard) session = projectAiMatch(run.aiCard);
    if (run.mode === 'combat' && run.npc) session = run.merc ? { status: run.status, winner: run.merc.winner, rounds: run.merc.rounds } : await readSoloPveSession(run.id);
    if (run.pet) session = { status: run.status, winner: run.petWinner === 'from' ? 'p1' : 'p2',
        p1: { name: run.attacker, pet: run.pet.fromPets[0] }, p2: { name: run.pet.toName, pet: run.pet.toPets[0] }, seed: run.pet.seed };
    const reply = run.cpCredit ? await cardCpReply(run.cpCredit, me, { committed: points?.committed, deliver: !!points?.deliver }) : { body: {}, changed: false };
    if (reply.changed) await kv.set(runKey(run.id), run, { ex: RETAIN });
    return { runId: run.id, mode: run.mode, npc: run.npc, defending: !run.npc && me === run.defender, status: run.status, battleId: run.battleId,
        session, warResult: run.result, ...(run.saveVersion === undefined ? {} : { _saveVersion: run.saveVersion }), ...reply.body };
}
async function scoreRun(run: CampaignRun, winner: 'p1' | 'p2' | 'draw', at: number): Promise<void> {
    const result = await mutateCampaignWar(run.warId, async war => {
        if (war.declarationGeneration !== run.generation || !war.campaign?.admissions[run.id]) refuse('This battle belongs to another war.');
        const receipt = run.fieldMissionId ? `field:${run.fieldMissionId}` : `run:${run.id}`;
        war.campaign!.admissions[run.id].finished = true;
        const field = run.fieldMissionId ? war.campaign!.admissions[run.fieldMissionId]?.field : undefined;
        if (field?.status === 'active' && field.battleRunId === run.id) {
            field.status = winner === 'p1' && at < war.campaign!.endsAt && !war.endedAt ? 'complete' : 'failed'; field.finishedAt = at;
            war.campaign!.admissions[field.id].finished = true;
        }
        if (war.campaign!.receipts[receipt]) return { row: war, value: { points: war.campaign!.receipts[receipt].points, fresh: false } };
        if (winner === 'draw' || (run.npc && winner !== 'p1')) {
            war.campaign!.receipts[receipt] = { points: 0, village: run.attackerVillage, player: run.attacker, at };
            return { row: war, value: { points: 0, fresh: true } };
        }
        const village = winner === 'p1' ? run.attackerVillage : run.defenderVillage;
        const player = winner === 'p1' ? run.attacker : run.defender;
        const awarded = awardCampaignBattle(war, { receipt, village, player, createdAt: run.createdAt, at,
            objectiveId: run.objectiveId, pve: run.npc, operation: run.operation }, player);
        return { row: awarded.row, value: { points: awarded.points, fresh: true } };
    });
    run.status = 'done'; run.result = { scored: result.points > 0, points: result.points };
    await kv.set(runKey(run.id), run, { ex: RETAIN });
    if (!run.npc) await kv.delIfEqual(`village-campaign-assigned:${run.defender}`, run.id);
    // A queued Cinderhold defender beaten in a pet or card defense is wounded
    // off the map like any war loss (a combat defense wounds through its PvP
    // claim, api/_npc-duel-driver.ts). Its AI copy losing (run.npc) is not it.
    // Once, when this battle's receipt is written: a complete card run is
    // re-scored on every poll, and a later wound must never be rewritten.
    if (result.fresh && !run.npc && winner === 'p1' && run.mode !== 'combat' && isNpcAccount(run.defender)) {
        await woundNpc(safeName(run.defender), at, run.attacker).catch(() => undefined);
    }
    // A Cinderhold raider beaten at a player stronghold (owner ruling
    // 2026-11-10) is wounded the same way: by the defender in a pet or card
    // duel, or by the defending village's AI copy. A beaten raider in a combat
    // duel against a defending player is wounded through its PvP claim.
    if (result.fresh && winner === 'p2' && (run.npc || run.mode !== 'combat') && isNpcAccount(run.attacker)) {
        await woundNpc(safeName(run.attacker), at, run.npc ? undefined : run.defender).catch(() => undefined);
    }
}
export async function settleTerminalCampaignSession(session: SoloPveSession): Promise<void> {
    if (session.status !== 'done' || !session.encounter.kind.startsWith('village-war-')) return;
    await withKvLock(runKey(session.sessionId), async () => {
        const run = await kv.get<CampaignRun>(runKey(session.sessionId));
        if (!run?.npc || run.attacker !== session.ownerSlug || session.encounter.bindingId !== run.id) return;
        const physical = await settlePveFightOutcome(session, run.attacker);
        if (!physical.ok) refuse(physical.error);
        await scoreRun(run, session.winner === 'player' ? 'p1' : session.winner === 'enemy' ? 'p2' : 'draw', session.terminalEvidence!.finishedAt);
    }, { failClosed: true });
}
async function finishPreparedRun(war: CampaignWarRow, run: CampaignRun, solo: SoloPveSession | undefined, req: VercelRequest) {
    return withKvLock(runKey(run.id), async () => {
        // A failed cleanup can leave prepared inputs behind after players have already
        // acted. Resume the published runtime instead of rewinding that battle.
        const published = await kv.get<CampaignRun>(runKey(run.id));
        if (published && published.status !== 'prepared') run = published;
        run = await syncCompletedCombat(run);
        await kv.set(activeKey(war, run.attacker), run.id, { ex: RETAIN });
        if (!run.npc && run.status !== 'done') {
            await kv.set(`village-campaign-assigned:${run.defender}`, run.id, { ex: RETAIN });
            await kv.set(activeKey(war, run.defender), run.id, { ex: RETAIN });
            // A shrine opponent was found in person. Their unrelated Town Hall
            // assignment remains queued until they are dispatched to that post.
            const key = `${defensePrefix(war)}${run.defender}`;
            const queued = await kv.get<Defense>(key);
            if (queued && queued.objectiveId === run.objectiveId) await kv.delIfEqual(key, queued);
        }
        if (solo && !(await readSoloPveSession(run.id))) await writeSoloPveSession(solo);
        if (run.pet && run.status !== 'done') {
            run.petWinner = resolveWarDuel(run.pet).outcome;
            await scoreRun(run, run.petWinner === 'from' ? 'p1' : 'p2', run.createdAt);
        } else if (run.merc && run.status !== 'done') {
            await scoreRun(run, run.merc.winner, run.createdAt);
        } else if (run.status !== 'done' && (run.card || run.aiCard || solo)) run.status = 'active';
        await kv.set(runKey(run.id), run, { ex: RETAIN });
        if (run.mode === 'combat' && !run.npc && run.status !== 'done') await resumeCombat(run, req, war, run.attacker);
        if (!run.npc && !isNpcAccount(run.defender) && ((run.card && run.status !== 'done') || (run.pet && run.status === 'done'))) {
            await pushOfflineNotice(run.defender, { kind: run.pet ? 'village-war-pet-defense' : 'village-war-card-defense', by: run.attacker,
                sector: war.campaign!.strongholds.find(o => o.id === run.objectiveId)!.sector, at: run.createdAt, campaignRunId: run.id });
            kickPlayer(run.defender, 'challenge');
        }
        await mutateCampaignWar(war.id, async fresh => {
            if (fresh.declarationGeneration !== run.generation) refuse('War declaration changed.');
            delete fresh.campaign!.admissions[run.id].prepared;
            return { row: fresh, value: true };
        });
        const objective = war.campaign!.strongholds.find(o => o.id === run.objectiveId);
        const context = objective?.village ? campaignPreparationContext(war, objective.village, run.createdAt) : null;
        if (objective && context) await recordPreparationAttack(context, objective.village!, run.id, objective.sector, run.mode, run.createdAt)
            .catch(error => console.warn('[war-watchtower] alert deferred', safeLogValue(error)));
        return run;
    }, { failClosed: true });
}
async function resumeCombat(run: CampaignRun, req: VercelRequest, war: CampaignWarRow, me: string) {
    if (run.npc || run.mode !== 'combat') return;
    const challengeId = `campaign-${run.id}`, resuming = run.status === 'active';
    // The battle belongs to the attacker who created it, so the create endpoint
    // refuses the defender. They rejoin the live board through its own record.
    const live = me === run.defender && run.battleId ? await kv.get<PvpSession>(`pvp:${run.battleId}`) : null;
    const session = live?.status === 'active' && live.villageWarObjective?.runId === run.id
        && safeName(live.p1.name) === run.attacker && safeName(live.p2.name) === run.defender
        ? live : await dispatchCombat(run, req, challengeId);
    if (!session) return;
    await publishPvpPendingSessionPointers(kv, session);
    if (war.campaign!.shrine.some(o => o.id === run.objectiveId)) {
        renewShrineCombatPresence(run.attacker, war, run.objectiveId!, run.battleId!);
        renewShrineCombatPresence(run.defender, war, run.objectiveId!, run.battleId!);
    }
    run.status = 'active';
    await kv.set(runKey(run.id), run, { ex: RETAIN });
    const attackerSave = await kv.get<{ character?: Record<string, unknown> }>(`save:${run.attacker}`);
    // A client never reopens a notice it has already handled, so a player asking
    // to rejoin needs a notice of their own.
    const noticeId = (to: string) => resuming && to === me ? `${challengeId}-r${Date.now().toString(36)}` : challengeId;
    const common = { fromName: run.attacker, toName: run.defender, mode: 'standard',
        challenger: projectChallengerCharacter(attackerSave?.character), createdAt: run.createdAt, battleId: run.battleId };
    await notify(run.defender, { ...common, id: noticeId(run.defender), sectorAttack: true });
    if (session !== live) await notify(run.attacker, { ...common, id: noticeId(run.attacker), toName: run.attacker, fromName: run.defender, accepted: true });
}
/** Creates the sealed battle, or returns the attacker's existing one. Null when it is already over. */
async function dispatchCombat(run: CampaignRun, req: VercelRequest, challengeId: string): Promise<PvpSession | null> {
    const binding = { warId: run.warId, generation: run.generation, objectiveId: run.objectiveId!, runId: run.id };
    await saveChallengeRecord({ id: challengeId, from: run.attacker, to: run.defender, mode: 'standard', status: 'pending',
        createdAt: run.createdAt, challenge: { villageWarObjective: binding } });
    let status = 200; let answer: Record<string, unknown> = {};
    const response = { status(code: number) { status = code; return this; }, json(value: Record<string, unknown>) { answer = value; return this; },
        setHeader() {}, end() { return this; } };
    // Express reads headers through the IncomingMessage prototype. Inherit the
    // authenticated POST request and replace only its body for combat dispatch.
    const dispatch = Object.create(req) as typeof req;
    dispatch.body = { challengeId, battleId: run.battleId, p1Character: { name: run.attacker },
        p2Character: { name: run.defender }, useCurrentVitals: true, baseRewards: false };
    await pvpHandler(dispatch, response as unknown as VercelResponse);
    if (status !== 200) refuse(String(answer.error ?? 'Could not dispatch the combat defense.'));
    run.battleId = String(answer.battleId ?? run.battleId ?? run.id);
    if ((answer.session as { status?: string } | undefined)?.status === 'done') { await syncCompletedCombat(run); return null; }
    // Campaign dispatch seats both real players immediately. Publish their
    // battle presence now, before room cleanup or another assignment can run.
    const session = answer.session as PvpSession | undefined;
    if (!session || session.battleId !== run.battleId || session.villageWarObjective?.runId !== run.id) refuse('The dispatched battle authority is incomplete. Retry the same battle.');
    return session;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    res.setHeader('Cache-Control', 'private, no-store');
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'POST required.' });
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body ?? {});
    const identity = await authedPlayerOrAdmin(req, String(body.name ?? ''));
    if (!identity) return res.status(401).json({ error: 'Authentication required.' });
    const me = identity.admin ? safeName(String(body.name ?? '')) : identity.name;
    if (!(await enforceRateLimitKv(req, res, 'village-campaign', 90, 60_000, me))) return;
    try {
        const action = String(body.action ?? 'view');
        // The shrine room is walked tile by tile and polled every 5 s. It
        // decides only on the save facts, so it never reads the whole save.
        const shrineAction = SHRINE_ROOM_ACTIONS.has(action);
        const save = shrineAction ? (await readSavePresenceFacts([me]))[0] : await kv.get<Record<string, unknown>>(`save:${me}`);
        const character = save?.character as Record<string, unknown> | undefined;
        if (!character) return res.status(404).json({ error: 'Player save missing.' });
        const village = String(character.village ?? '');
        const warId = String(body.warId ?? '');
        const war = await kv.get<CampaignWarRow>(`world:war:${warId}`);
        if (!war?.campaign || !war.villages.includes(village)) return res.status(403).json({ error: 'You are not a participant in this village war.' });
        if (action.startsWith('guard-')) {
            if (action !== 'guard-leave' && (isIncapacitated(character) || !Number.isFinite(Number(character.level)) || Number(character.level) < 15)) refuse('Recover and reach level 15 before taking guard duty.');
            if (action === 'guard-enter' && await loadPvpPendingSessionPointer(kv, me)) refuse('Finish the pending PvP settlement before taking guard duty.');
            return res.status(200).json(await guardStrongholdAction(warId, war.declarationGeneration!, me, village, action, body.sector, body.visitId));
        }
        if (action.startsWith('operation-')) {
            if (!['operation-leave', 'operation-abandon'].includes(action) && (isIncapacitated(character) || Number(character.level) < 15)) refuse('Recover and reach level 15 before carrying out field orders.');
            return res.status(200).json(await fieldOperationAction(warId, war.declarationGeneration!, me, village, action, body.operation, body.missionId));
        }
        if (action === 'shrine-step') return res.status(200).json(await stepShrineRoom(war, me, character, village, body));
        if (shrineAction) {
            const result = await mutateCampaignWar(warId, async current => {
                const facts = new Map<string, SavePresenceFacts>();
                const now = Date.now(), objective = current.campaign!.shrine.find(o => o.id === body.objectiveId);
                if (!objective || current.declarationGeneration !== war.declarationGeneration) refuse('This shrine belongs to another war.');
                applyShrineClosingControl(current, now);
                advanceCampaign(current.campaign!, now);
                // Record the old roster before changing membership, so leaving or
                // entering from another village cannot preserve a stale sole hold.
                const before = await shrineRoster(current, objective.sector, facts);
                updateShrineControl(current.campaign!, objective, before.map(p => p.village), now);
                if (action === 'shrine-leave') {
                    // Navigating into combat also unmounts the room. Its
                    // cleanup must leave both fighters' visits intact.
                    if (onlineStore.get(me)?.inBattle) {
                        if (body.ifIdle !== true) refuse('Finish your battle before leaving the shrine.');
                    } else leaveShrineRoom(me, { warId: current.id, generation: current.declarationGeneration, objectiveId: objective.id });
                } else if (action === 'shrine-state' && now >= objective.closesAt) {
                    // The room can show its final result without extending an
                    // expired entry lease or requiring a new admission.
                } else {
                    if (!campaignWarPlayable(current) || isIncapacitated(character) || Number(character.level) < 15) refuse('Recover and reach level 15 before entering the shrine.');
                    const block = sectorPresenceBlock(me, objective.sector);
                    if (block) refuse(block.error);
                    const player = onlineStore.get(me);
                    if (player?.locationUnverified || (player?.travelingUntil ?? 0) > now) refuse('Finish your travel before entering the shrine.');
                    const location = shrineRoomLocation(me, current, objective.sector, now);
                    if (action === 'shrine-enter') {
                        if (!campaignObjectiveAvailable(current.campaign!, objective, village, now)) refuse('The shrine is locked or its scoring window is complete.');
                        if (strongholdLocation(me, objective.sector, now)?.room?.startsWith('clan-shrine:')) refuse('Leave the clan shrine before entering the village shrine.');
                        if (player?.inBattle || await loadPvpPendingSessionPointer(kv, me)) refuse('Finish your battle and settlement before entering.');
                        // Entry is a fresh visit. Drop the old lease before its
                        // replacement so a concurrent exterior move or reconnect
                        // cannot carry a sole occupant's previous hold forward.
                        leaveShrineRoom(me);
                        const enteringRoster = await shrineRoster(current, objective.sector, facts);
                        updateShrineControl(current.campaign!, objective, enteringRoster.map(p => p.village), now);
                        touchShrineRoom(me, current, objective.sector, objective.id, undefined, now, village);
                        scheduleShrineClosing(current, objective);
                    } else {
                        // shrine-state: a step takes stepShrineRoom, outside this lock.
                        if (!location || location.objectiveId !== objective.id) refuse('Travel to the shrine sector and enter its golden shrine first.');
                        touchShrineRoom(me, current, objective.sector, objective.id, location.tile, now);
                    }
                }
                const players = await shrineRoster(current, objective.sector, facts);
                updateShrineControl(current.campaign!, objective, players.map(p => p.village), now);
                applyShrineClosingControl(current, now);
                current.updatedAt = now;
                const { controlParticipantMs: _private, ...publicObjective } = objective;
                return { row: current, value: { ok: true, room: { objective: publicObjective, players, serverNow: now },
                    campaign: campaignView(current.campaign!, current.villages, village, now) } };
            });
            return res.status(200).json(result);
        }
        if (action === 'view') {
            const active = await kv.get<string>(activeKey(war, me));
            const assigned = await kv.get<string>(`village-campaign-assigned:${me}`);
            let run = assigned ? await kv.get<CampaignRun>(runKey(assigned)) : null;
            if (run?.warId !== warId || run.generation !== war.declarationGeneration || run.status === 'done') {
                // The assignment spans campaigns. An old view can arrive while
                // a later declaration has already dispatched this defender.
                if (assigned && (!run || run.status === 'done')) await kv.delIfEqual(`village-campaign-assigned:${me}`, assigned);
                run = active ? await kv.get<CampaignRun>(runKey(active)) : null;
            }
            run = await refreshCombatRun(run);
            // An interrupted admission can precede publication of the active pointer.
            // Only the attacker can finish dispatch, using the sealed admission.
            if (!run || run.status === 'done') {
                const pending = Object.values(war.campaign.admissions).find(a => a.player === me && a.prepared);
                if (pending?.prepared) {
                    const sealed = pending.prepared.run as CampaignRun;
                    run = await kv.get<CampaignRun>(runKey(sealed.id)) ?? sealed;
                }
            }
            const mine = availableDefense(war, await kv.get<Defense>(`${defensePrefix(war)}${me}`), village, Date.now());
            // Keep an entered interior alive while its objective panel is open.
            const sector = onlineStore.get(me)?.sector;
            if (sector !== undefined && war.campaign.strongholds.some(o => o.sector === sector) && strongholdLocation(me, sector) && !strongholdLocation(me, sector)?.room) touchStrongholdPresence(me, sector, 0);
            return res.status(200).json({ campaign: { ...campaignView(war.campaign, war.villages, village, Date.now()),
                supportTiers: await campaignSupportTiers(war, village, Date.now()),
                espionageBonusUsed: !!war.campaign.espionageIntelBonuses?.[`${village}:${me}:${campaignDay(war.campaign, Date.now())}`] },
                mission: projectFieldMission(war, me),
                defense: mine, run: run && run.warId === warId && run.generation === war.declarationGeneration && (run.attacker === me || (!run.npc && run.defender === me)) ? await projectRun(run, me) : null });
        }
        if (action === 'defend' || action === 'dequeue') {
            // Serialize with the attacker choosing a defender. Repeating the
            // same request must keep both the FIFO position and original lease.
            await withKvLock(`village-campaign-dispatch:${warId}`, async () => {
                const key = `${defensePrefix(war)}${me}`, queued = await kv.get<Defense>(key);
                if (action === 'dequeue') {
                    if (queued && (!body.objectiveId || queued.objectiveId === body.objectiveId)
                        && (body.seenAt === undefined || queued.seenAt === body.seenAt)) await kv.delIfEqual(key, queued);
                    return;
                }
                const current = await kv.get<CampaignWarRow>(`world:war:${warId}`);
                const now = Date.now();
                if (!current?.campaign || current.declarationGeneration !== war.declarationGeneration || !campaignWarPlayable(current, now)) refuse('This war is not active.');
                if (isIncapacitated(character) || !(Number(character.level) >= 15)) refuse('Recover and reach level 15 before defending.');
                const objective = [...current.campaign.shrine, ...current.campaign.strongholds].find(o => o.id === body.objectiveId);
                if (objective && !objective.village) refuse('Travel to the golden shrine and enter it to defend. Shrine defenders cannot queue from town.');
                if (!objective || objective.village !== village || !campaignObjectiveAvailable(current.campaign, objective, village, now)) refuse('Choose one of your available village objectives.');
                if (availableDefense(current, queued, village, now)?.objectiveId === objective.id) return;
                if (objective.mode === 'pet' && !(await sealWarTeam(me))?.length) refuse('You need an available pet team.');
                if (objective.mode === 'card' && !(await legalDeck(me))) refuse('Save a legal Chronicle deck before defending.');
                await kv.set(key, { player: me, village, objectiveId: objective.id, seenAt: now }, { ex: DEFENSE_TTL });
            }, { failClosed: true });
            return res.status(200).json({ ok: true });
        }
        if (action === 'leave') {
            const objective = war.campaign.strongholds.find(o => o.id === body.objectiveId);
            const interior = objective && strongholdLocation(me, objective.sector);
            if (interior && !interior.room && !onlineStore.get(me)?.inBattle) leaveStrongholdPresence(me);
            return res.status(200).json({ ok: true });
        }
        if (action === 'enter') {
            if (!campaignWarPlayable(war) || isIncapacitated(character) || Number(character.level ?? 0) < 15) refuse('Recover and reach level 15 before entering a war stronghold.');
            const objective = campaignView(war.campaign, war.villages, village, Date.now()).strongholds.find(o => o.id === body.objectiveId);
            if (!objective) refuse('Discover this stronghold through war operations first.');
            const block = sectorPresenceBlock(me, objective.sector);
            if (block) refuse(block.error);
            if (strongholdLocation(me, objective.sector)?.room) refuse('Leave your current interior before entering the stronghold.');
            if (onlineStore.get(me)?.inBattle || (onlineStore.get(me)?.travelingUntil ?? 0) > Date.now()) refuse('Finish your battle or travel before entering.');
            touchStrongholdPresence(me, objective.sector, 0);
            return res.status(200).json({ ok: true });
        }
        if (action === 'start') {
            const started = await withKvLock(`village-campaign-dispatch:${warId}`, async () => {
                const freshWar = await kv.get<CampaignWarRow>(`world:war:${warId}`);
                if (!freshWar?.campaign || freshWar.declarationGeneration !== war.declarationGeneration) refuse('This campaign has changed. Refresh and try again.');
                // A retry can resume the selected post, never a fight at a different post.
                const requireSameObjective = (run: CampaignRun) => {
                    if (body.runId !== undefined && body.runId !== run.id) refuse('This battle assignment has changed. Refresh and try again.');
                    if (body.objectiveId && body.objectiveId !== run.objectiveId) refuse('Finish your current war battle before attacking another objective.');
                };
                const pending = Object.values(freshWar.campaign.admissions).find(a => a.player === me && a.prepared);
                if (pending?.prepared) {
                    const sealed = pending.prepared.run as CampaignRun;
                    // Reject a different post before dispatching or notifying either fighter.
                    // A finished battle can still need cleanup after a lost acknowledgement.
                    const otherPost = body.objectiveId && body.objectiveId !== sealed.objectiveId;
                    if (!otherPost || (await refreshCombatRun(await kv.get<CampaignRun>(runKey(sealed.id))))?.status !== 'done') requireSameObjective(sealed);
                    const recovered = await finishPreparedRun(freshWar, sealed, pending.prepared.solo as SoloPveSession | undefined, req);
                    if (!otherPost) return recovered;
                }
                const active = await kv.get<string>(activeKey(war, me));
                const previous = await refreshCombatRun(active ? await kv.get<CampaignRun>(runKey(active)) : null);
                if (previous && previous.status !== 'done') {
                    requireSameObjective(previous);
                    return withKvLock(runKey(previous.id), async () => {
                        const current = await kv.get<CampaignRun>(runKey(previous.id));
                        if (!current) refuse('The previous battle is unavailable.');
                        await syncCompletedCombat(current);
                        if (current.status !== 'done' && current.mode === 'combat' && !current.npc) await resumeCombat(current, req, freshWar, me);
                        return current;
                    }, { failClosed: true });
                }
                if (body.runId !== undefined) refuse('This battle has already ended. Refresh to see its result.');
                if (isIncapacitated(character) || Number(character.level ?? 0) < 15) refuse('Recover and reach level 15 before joining the war.');
                if (await loadPvpPendingSessionPointer(kv, me)) refuse('Finish the pending PvP battle settlement before starting another war battle.');
                const currentPresence = onlineStore.get(me);
                if (currentPresence?.inBattle || (currentPresence?.travelingUntil ?? 0) > Date.now()) refuse('Finish your battle or travel before joining another war battle.');
                const now = Date.now();
                const objective = [...freshWar.campaign.shrine, ...freshWar.campaign.strongholds].find(o => o.id === body.objectiveId);
                const operation = WAR_OPERATIONS.includes(body.operation) ? body.operation as WarOperation : undefined;
                const field = fieldMissionFor(freshWar, me);
                const spy = body.fieldMissionId && field && field.id === body.fieldMissionId && field.village === village && field.status === 'active' && field.kind === 'espionage' ? field : undefined;
                if (operation && !spy) refuse('Accept a field mission from Town Hall and travel to its objectives.');
                if (body.fieldMissionId && !spy) refuse('This espionage order is not active.');
                if (body.fieldMissionId && body.objectiveId) refuse('Choose a field order or a war objective.');
                if (spy) {
                    const block = sectorPresenceBlock(me, spy.sectors[0]); if (block) refuse(block.error);
                    if (onlineStore.get(me)?.locationUnverified || !strongholdLocation(me, spy.sectors[0]) || strongholdLocation(me, spy.sectors[0])?.room
                        || await getSectorOwnerVillage(spy.sectors[0]) !== spy.enemy) refuse('Enter your assigned enemy stronghold before fighting its sentry.');
                } else if (field?.status === 'active' && !objective) refuse('Finish or abandon your field order first.');
                if (body.objectiveId && body.operation) refuse('Choose an objective or a supporting operation, not both.');
                if (!operation && !objective && !spy) refuse('Choose a war objective or operation.');
                if (objective && !campaignObjectiveAvailable(freshWar.campaign, objective, village, now)) refuse('This objective is locked, undiscovered, or complete.');
                if (objective?.village === village) refuse('Queue to defend your own stronghold from Town Hall.');
                if (objective) {
                    const block = sectorPresenceBlock(me, objective.sector);
                    if (block) refuse(block.error);
                }
                if (objective?.village && (!strongholdLocation(me, objective.sector) || strongholdLocation(me, objective.sector)?.room)) refuse('Find and enter this sector stronghold before attacking its Anbu defense.');
                if (objective && !objective.village && !shrineRoomLocation(me, war, objective.sector)) refuse(`Travel to shrine sector ${objective.sector} and enter the golden shrine before fighting.`);
                const enemy = war.villages.find(v => v !== village)!;
                const mode = objective?.mode ?? 'combat';
                const defense = objective ? objective.village ? await chooseDefense(freshWar, objective.id, enemy, mode)
                    : await shrineOpponent(freshWar, objective.id, enemy, typeof body.target === 'string' ? body.target : undefined) : null;
                if (objective && !objective.village && !defense) refuse('No available enemy player is inside the shrine. Keep control until the window closes to earn its bonus.');
                const id = `vwc${randomUUID().replace(/-/g, '')}`;
                const run: CampaignRun = { id, warId, generation: war.declarationGeneration ?? 1,
                    objectiveId: objective?.id, operation: spy ? 'espionage' : operation ?? (!defense ? 'sabotage' : undefined), fieldMissionId: spy?.id,
                    mode, attacker: me, defender: defense?.player ?? '', attackerVillage: village,
                    defenderVillage: enemy, npc: !defense, createdAt: now, status: 'prepared' };
                if (mode === 'combat' && defense) run.battleId = `pvp-${randomUUID()}`;
                let solo: SoloPveSession | undefined;
                if (mode === 'combat' && run.npc) {
                    const held = await settleHeldFights(me);
                    if (!held.ok) refuse(held.error);
                    const fresh = await augmentSaveWithForgedDefs(await kv.get<Record<string, unknown>>(`save:${me}`));
                    const freshChar = fresh?.character as Record<string, unknown> | undefined;
                    if (!fresh || !freshChar || isIncapacitated(freshChar)) refuse('Recover before starting a war operation.');
                    const admin = await loadAdminCombatContent();
                    // A Cinderhold raider the server plays (not an admin playing it
                    // by hand) has no browser for the solo PvE seat below.
                    const serverSeat = !!objective && isNpcAccount(me) && !identity.admin && !(await isNpcPossessed(me));
                    if (objective && serverSeat) {
                        const fielded = await fieldCampaignHush(enemy, sealCampaignHushCombat);
                        if (!fielded.ok) refuse('The enemy village has no Anbu or Kage able to defend this stronghold.');
                        run.defender = fielded.fielded.slug;
                        const { resolveNpcGarrisonAssault } = await import('../_village-war-npc-assault.js');
                        run.merc = await resolveNpcGarrisonAssault({ npcName: String(freshChar.name ?? me), save: fresh, character: freshChar, admin,
                            copy: { slug: fielded.fielded.slug, name: maskedGarrisonDefenderName(enemy, fielded.defender, fielded.appointees), character: fielded.fielded.character }, now });
                    } else if (objective) {
                        const fielded = await fieldCampaignHush(enemy, sealCampaignHushCombat);
                        if (!fielded.ok) refuse('The enemy village has no Anbu or Kage able to defend this stronghold.');
                        run.defender = fielded.fielded.slug;
                        solo = buildGarrisonEncounter({ runId: id, now, attacker: { slug: me, name: me,
                            character: hydrateCharacterFromSave(freshChar, {}, fresh, admin), itemCharges: sealItemCharges(freshChar, freshChar) },
                            hush: { ...fielded.fielded, name: maskedGarrisonDefenderName(enemy, fielded.defender, fielded.appointees),
                                character: { ...fielded.fielded.character, avatarImage: campaignHushAvatar(enemy, fielded.fielded.character.avatarImage) } }, terrain: isSectorWarVillage(enemy) ? VILLAGE_BIOME[enemy] : 'central', sector: objective.sector,
                            contestId: warId, attackerVillage: village, defenderVillage: enemy });
                        solo.encounter.kind = 'village-war-garrison';
                        delete solo.enemy.character.boss;
                        solo.enemy.character.aiTurnPolicy = STANDARD_PVE_AI_POLICY;
                        solo.enemy.character.masterAi = true;
                        solo.encounter.sourceId = 'village-war-hush';
                        delete solo.encounter.metadata?.hushSlug;
                    } else {
                        const mission = combatMissionByKey('combat-c-patrol')!;
                        solo = buildSoloPveAiEncounter({ sessionId: id, playerName: me, save: fresh,
                            profile: { ...missionEnemyTemplate(mission), id: 'war-espionage', name: 'Enemy Stronghold Sentry' },
                            scaling: { level: Math.max(15, Math.min(100, Number(freshChar.level))) }, difficultyMode: 'MISSION', now, admin,
                            continuousVitals: true, encounter: { kind: 'village-war-operation', id: 'espionage', bindingId: id } });
                    }
                    if (solo) {
                        solo.encounter.bindingId = id;
                        solo.encounter.metadata = { ...solo.encounter.metadata, warId, generation: run.generation, objectiveId: run.objectiveId ?? null, operation: run.operation ?? null,
                            ...(spy ? { fieldMissionId: spy.id, sector: spy.sectors[0] } : {}) };
                    }
                }
                if (mode === 'pet') {
                    const team = await sealWarTeam(me);
                    if (!team?.length) refuse('You need an available pet team.');
                    let theirTeam;
                    let defenderName = run.defender;
                    if (defense) theirTeam = await sealWarTeam(defense.player);
                    else {
                        const fielded = await fieldCampaignHush(enemy, sealCampaignHushTeam);
                        if (!fielded.ok) refuse('No enemy Anbu or Kage can field a pet team.');
                        run.defender = fielded.defender.slug; theirTeam = fielded.fielded;
                        defenderName = maskedGarrisonDefenderName(enemy, fielded.defender, fielded.appointees);
                    }
                    if (!theirTeam?.length) refuse('The defender cannot field pets right now.');
                    run.pet = { rulesetVersion: 'progression-v3', sessionId: id, seed: randomInt(0x1_0000_0000), fromName: me, toName: defenderName,
                        fromPets: team, toPets: theirTeam, terrain: isSectorWarVillage(enemy) ? VILLAGE_BIOME[enemy] : 'central' };
                }
                if (mode === 'card') {
                    const mine = await resolveChronicleDeckWithSave(me, [], identity.admin);
                    if (!mine) refuse('Save a legal Chronicle deck before attacking.');
                    run.saveVersion = mine.saveVersion;
                    if (defense && isNpcAccount(defense.player)) {
                        // A queued Cinderhold defender has no browser: the server
                        // plays its own legal deck at hard (the fielded-deck AI),
                        // scored as the PvP defense it is, not as PvE (run.npc).
                        const theirs = await legalDeck(defense.player);
                        if (!theirs) refuse('The defender has no legal deck.');
                        const npcSave = await kv.get<{ character?: Record<string, unknown> }>(`save:${defense.player}`);
                        run.aiCard = createAiMatch(id, me, mine.deck, 'hard', now, Math.random, 'external', undefined,
                            { name: String(npcSave?.character?.name ?? defense.player), deck: theirs });
                    } else if (defense) {
                        const theirs = await legalDeck(defense.player);
                        if (!theirs) refuse('The defender has no legal deck.');
                        run.card = createMatch(me, mine.deck, defense.player, theirs, Math.random, now);
                        run.participation = { startedAt: now, p1Actions: 0, p2Actions: 0 };
                    } else {
                        const fielded = await fieldCampaignHush(enemy, legalDeck);
                        if (!fielded.ok) refuse('No enemy Anbu or Kage can field a Chronicle deck.');
                        run.defender = fielded.defender.slug;
                        run.aiCard = createAiMatch(id, me, mine.deck, 'hard', now, Math.random, 'external', undefined,
                            { name: maskedGarrisonDefenderName(enemy, fielded.defender, fielded.appointees), deck: fielded.fielded });
                    }
                }
                // Prepared inputs precede admission. A crash cannot award an unadmitted run.
                await kv.set(runKey(id), run, { ex: RETAIN });
                await mutateCampaignWar(warId, async fresh => {
                    if (!campaignWarPlayable(fresh, now) || fresh.declarationGeneration !== run.generation) refuse('This war is not active.');
                    const c = fresh.campaign!;
                    const o = [...c.shrine, ...c.strongholds].find(o => o.id === run.objectiveId);
                    if (o && !campaignObjectiveAvailable(c, o, village, now)) refuse('The objective has closed.');
                    if (o?.village && !run.npc && o.bouts + Object.values(c.admissions).filter(a => !a.npc && !a.finished && a.objectiveId === o.id).length >= o.limit) refuse('All remaining objective battles are already assigned.');
                    if (run.fieldMissionId) {
                        const mission = c.admissions[run.fieldMissionId]?.field;
                        if (!mission || mission.status !== 'active' || mission.kind !== 'espionage' || mission.battleRunId) refuse('Your espionage order has already been assigned.');
                        mission.battleRunId = run.id;
                    } else if (run.npc && !reserveCampaignOperation(c, village, me, run.operation!, now)) refuse('Your personal daily PvE allowance is exhausted.');
                    c.admissions[id] = { player: me, objectiveId: run.objectiveId, operation: run.operation, createdAt: now, npc: run.npc,
                        ...(run.npc ? { supportTiers: run.fieldMissionId ? c.admissions[run.fieldMissionId]?.supportTiers
                            : await campaignSupportTiers(fresh, village, now) } : {}),
                        prepared: { run, ...(solo ? { solo } : {}) } };
                    return { row: fresh, value: true };
                });
                return finishPreparedRun(war, run, solo, req);
            }, { failClosed: true });
            return res.status(200).json(await projectRun(started, me));
        }
        const id = String(body.runId ?? '');
        if (!/^vwc[a-f0-9]{32}$/.test(id)) refuse('Invalid campaign battle.');
        const result = await withKvLock(runKey(id), async () => {
            const run = await kv.get<CampaignRun>(runKey(id));
            if (!run || run.warId !== warId || run.generation !== war.declarationGeneration
                || (me !== run.attacker && (run.npc || me !== run.defender))) refuse('This battle does not belong to you.');
            if (!war.campaign!.admissions[id]) refuse('Battle admission is missing.');
            if (run.status === 'prepared') refuse('This battle is still being assigned. Retry the original attack.');
            await syncCompletedCombat(run);
            if (action === 'watch') {
                if (!run.pet || !run.petWinner) refuse('No pet replay is ready.');
                const script = resolveWarDuel(run.pet).script;
                return { script: me === run.defender ? replayFromOpposingSide(script, run.pet.fromName) : script };
            }
            if (run.card || run.aiCard) {
                if (run.card) run.card = advanceExpiredChronicleTurn(run.card, Date.now());
                lapseNpcCardDefense(run, Date.now());
                if (action !== 'state' && action !== 'join' && action !== 'resolve') {
                    const intent = { ...body, action } as ChronicleActionIntent;
                    if (run.card) {
                        const side = me === run.attacker ? 'p1' : 'p2';
                        const applied = applyAction(run.card, side, intent, Date.now());
                        if (!applied.ok) refuse(applied.error);
                        run.card = applied.state;
                        run.participation = recordFreePlayParticipation(run.participation ?? { startedAt: run.createdAt, p1Actions: 0, p2Actions: 0 },
                            side, intent.action, run.card.status === 'complete');
                    } else {
                        const applied = applyPlayerAction(run.aiCard!, intent, Date.now());
                        if (!applied.ok) refuse(applied.error);
                    }
                }
                const state = run.card ?? run.aiCard!.state;
                if (state.status === 'complete') run.endedAt ??= Date.now();
                await kv.set(runKey(id), run, { ex: RETAIN });
                if (state.status === 'complete') {
                    await scoreRun(run, state.winner ?? 'draw', run.endedAt!);
                    return await projectRun(run, me, { committed: await settleCampaignCardPoints(run), deliver: !identity.admin });
                }
            }
            if (action === 'resolve' && run.mode === 'combat' && run.npc) {
                const session = await readSoloPveSession(id);
                if (!session || session.ownerSlug !== me || session.encounter.bindingId !== id || session.status !== 'done') refuse('Finish the server battle before reporting its outcome.');
                const physical = await settlePveFightOutcome(session, me);
                if (!physical.ok) refuse(physical.error);
                await scoreRun(run, session.winner === 'player' ? 'p1' : session.winner === 'enemy' ? 'p2' : 'draw', session.terminalEvidence!.finishedAt);
                return { ...await projectRun(run, me), character: physical.character, _saveVersion: physical._saveVersion };
            }
            return await projectRun(run, me);
        }, { failClosed: true });
        return res.status(200).json(result);
    } catch (error) {
        const { message, internal } = warCampaignErrorMessage(error);
        if (internal) console.error('[village/war-campaign]', safeLogValue(error instanceof Error ? (error.stack ?? error.message) : String(error), 2000));
        return res.status(409).json({ error: message });
    }
}
