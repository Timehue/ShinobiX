import { PET_TACTICS_RULESET, type TacticsMoveOption, type TacticsPetSheet, type TacticsView } from '../../../shared/pet-tactics-contract';
import { tacticsSpecies } from '../../../shared/pet-tactics-roster';
import { hasBattle, playableEvents, playableTeam } from './showdown-response';

async function request(action: string, payload: Record<string, unknown>) {
    const response = await fetch('/api/pet/tactics', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...payload }), signal: AbortSignal.timeout(12_000) });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error ?? 'The arena did not answer. Retry to recover your locked orders.');
    return data;
}

const named = (value: unknown) => typeof value === 'string' && value.trim().length > 0;
const counter = (value: number) => Number.isSafeInteger(value) && value >= 0;
const targetSlot = (value: number) => value === 0 || value === 1;
function validMove(move: TacticsMoveOption) {
    return named(move?.id) && named(move.name) && named(move.element) && named(move.kind)
        && ['foe', 'ally', 'self', 'team'].includes(move.target) && typeof move.effect === 'string'
        && typeof move.available === 'boolean' && Number.isFinite(move.cost)
        && (move.reason === undefined || typeof move.reason === 'string')
        && Array.isArray(move.ranges) && move.ranges.every(r => targetSlot(r?.slot)
            && Number.isFinite(r.min) && Number.isFinite(r.max) && r.min <= r.max);
}

function validSheets(team: TacticsPetSheet[], size: number) {
    return team.length === size && team.every(pet => named(pet?.id) && named(pet.name)
        && tacticsSpecies(pet.speciesId) && named(pet.role) && named(pet.element) && named(pet.trait)
        && (pet.slot === null || targetSlot(pet.slot)) && typeof pet.ko === 'boolean'
        && [pet.hp, pet.maxHp, pet.stamina, pet.meter, pet.guardCost, pet.guardReduction].every(Number.isFinite)
        && pet.maxHp > 0 && pet.stats && Object.values(pet.stats).every(Number.isFinite)
        && Array.isArray(pet.conditions) && pet.conditions.every(named)
        && Array.isArray(pet.moves) && pet.moves.length > 0 && pet.moves.every(validMove) && validMove(pet.signature))
        && new Set(team.map(p => p.id)).size === size;
}

// The command deck only opens for rooms that send separate tactical sheets.
// Coliseum rooms carry their entire line-up in the battle state instead.
function validDeck(view: TacticsView) {
    const { own, enemy, ownOrders, battle } = view;
    if (!Array.isArray(own) || !Array.isArray(enemy)) return false;
    if (view.engine === 'showdown-v1') return own.length === 0 && enemy.length === 0 && ownOrders === null;
    if (!validSheets(own, battle.player.length) || !validSheets(enemy, battle.enemy.length)) return false;
    if (view.phase !== 'planning' || !view.ready.own) return ownOrders === null;
    const active = new Set(own.filter(p => p.slot !== null && !p.ko).map(p => p.id));
    return Array.isArray(ownOrders) && ownOrders.length === active.size && ownOrders.every(order => {
        if (!active.delete(order?.actorId)) return false;
        if (order.kind === 'guard' || order.kind === 'rest') return true;
        if (order.kind === 'switch') return own.some(p => p.id === order.reserveId && p.slot === null && !p.ko);
        return 'targetSlot' in order && targetSlot(order.targetSlot)
            && (order.kind === 'basic' || order.kind === 'signature' || order.kind === 'move'
                && own.some(p => p.id === order.actorId && p.moves.some(move => move.id === order.moveId)));
    });
}

function validBattle(view: TacticsView) {
    const battle = view.battle;
    if (battle?.round !== view.round || battle.sessionId !== view.roomId) return false;
    // While looking for a challenger or after the empty room closed, the
    // one seated player is allowed to have no opposing team yet.
    return view.opponent ? hasBattle({ state: battle }, view.roomId)
        : typeof battle.finished === 'boolean' && playableTeam(battle.player)
            && Array.isArray(battle.enemy) && battle.enemy.length === 0;
}

function validLeads({ ownLeads: leads, battle }: TacticsView) {
    const size = battle.player.length;
    return leads === null || Array.isArray(leads) && leads.length === Math.min(size, 2)
        && new Set(leads).size === leads.length && leads.every(i => counter(i) && i < size);
}

function validRoom(view: TacticsView): boolean {
    return view?.ruleset === PET_TACTICS_RULESET && named(view.roomId)
        && (view.engine === undefined || view.engine === 'showdown-v1')
        && (view.seat === 'a' || view.seat === 'b') && counter(view.revision) && counter(view.round)
        && ['waiting', 'preview', 'planning', 'playback', 'finished'].includes(view.phase)
        && (named(view.opponent) || (view.phase === 'waiting' || view.phase === 'finished') && view.opponent === null)
        && (view.phase !== 'finished' || !view.opponent || ['win', 'loss', 'draw'].includes(view.result ?? ''))
        && Number.isFinite(view.deadline) && Number.isFinite(view.serverNow)
        && typeof view.ready?.own === 'boolean' && typeof view.ready.opponent === 'boolean'
        && (view.invited === undefined || Array.isArray(view.invited) && view.invited.every(named))
        && (view.ranked === undefined || named(view.ranked?.matchToken) && named(view.opponent))
        && validBattle(view) && validLeads(view) && validDeck(view)
        && (view.reason == null || typeof view.reason === 'string')
        && Array.isArray(view.transcript) && view.transcript.every(turn => counter(turn?.round)
            && turn.round > 0 && turn.round <= view.round && Array.isArray(turn.notes) && turn.notes.every(named)
            && playableEvents(turn.events) && hasBattle({ state: turn.state }, view.roomId)
            && hasBattle({ state: turn.initialState }, view.roomId)
            && turn.state.round === turn.round && turn.initialState.round === turn.round - 1);
}

export async function petSparInvitations(declineId?: string): Promise<{ id: string; room: string; host: string }[]> {
    const data = await request(declineId ? 'decline' : 'invitations', { inviteId: declineId });
    if (!Array.isArray(data?.invitations) || !data.invitations.every((invite: { id: string; room: string; host: string }) =>
        named(invite?.id) && named(invite.room) && named(invite.host))) throw new Error('Could not check sparring invitations.');
    return data.invitations;
}

// Only recovery can report the absence of a room. An accepted turn and a
// ranked result must remain attached to the match that was requested.
export async function petTacticsRequest(action: string, payload: Record<string, unknown> = {}, matchToken?: string): Promise<TacticsView | null> {
    const data = await request(action, payload);
    if (action === 'recover' && data?.idle === true) return null;
    if (!validRoom(data) || (payload.roomId !== undefined && data.roomId !== payload.roomId)
        || (matchToken !== undefined && data.ranked?.matchToken !== matchToken)) {
        throw new Error('The arena returned an invalid battle state. Reconnect to recover your match.');
    }
    return data as TacticsView;
}
