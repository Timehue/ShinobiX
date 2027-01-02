import { playerSlug } from './utils';
import { CARAVAN_ENCOUNTERS } from './caravan-encounters';
import { CARAVAN_TOOLS, CARAVAN_WEATHER } from '../../../shared/sunscar/caravan-types';
import type { Character } from '../types/character';
import type { SoloPveSession } from './solo-pve-api';
import type { TowerSession } from './towers-api';
import type { CaravanContract, CaravanProgress, CaravanWeather } from '../../../shared/sunscar/caravan-types';

export type CaravanResponse = {
    ok: true; progress: CaravanProgress; daily: { seed: number; weather: CaravanWeather; contracts: CaravanContract[]; baseRewards?: Record<string, number> };
    serverNow: number; character: Character; _saveVersion: number; session?: SoloPveSession | TowerSession;
};

function hasObjective(contract: CaravanContract): boolean {
    return !!contract?.id && !!contract.objective?.label && Number.isFinite(contract.objective.target);
}

function confirmsExpedition(data: CaravanResponse, action?: Record<string, unknown>): boolean {
    const run = data.progress?.current;
    if (run === null) return !action && !data.character.sunscarCaravan?.current;
    const saved = data.character.sunscarCaravan?.current;
    if (!run?.id || saved?.id !== run.id || saved.version !== run.version || saved.status !== run.status
        || !Number.isSafeInteger(run.version) || !hasObjective(run.contract) || !Object.hasOwn(CARAVAN_WEATHER, run.weather)
        || !['travel', 'encounter', 'combat', 'complete', 'failed'].includes(run.status)
        || !!run.result !== (run.status === 'complete' || run.status === 'failed')
        || !Array.isArray(run.log) || !run.log.every(entry => !!entry?.title)
        || !Array.isArray(run.map) || !run.map.length || !run.map.every(node => !!node?.id && Array.isArray(node.next))
        || !Array.isArray(run.visited) || !Array.isArray(run.discoveries) || !Array.isArray(run.flags)
        || !run.tools || Object.keys(run.tools).some(key => !Object.hasOwn(CARAVAN_TOOLS, key))
        || !Array.isArray(run.available) || !run.available.every(id => run.map.some(node => node.id === id))) return false;
    if (run.status === 'encounter') {
        const stop = run.map.find(node => node.id === run.currentNodeId);
        if (!stop || !CARAVAN_ENCOUNTERS.some(event => event.id === stop.eventId)) return false;
    }
    if (!action) return true;
    if (action.action === 'depart') return run.contract.id === action.contractId && !run.result;
    if (run.id !== action.runId) return false;
    switch (action.action) {
        case 'combat':
            return !!data.session && typeof data.session === 'object' && run.status === 'combat' && !!run.combat?.sessionId
                && ('actors' in data.session ? data.session.runId : data.session.sessionId) === run.combat.sessionId;
        case 'combat-result': return run.combat?.settled === true;
        case 'pet-return':
        case 'pet-skip': return run.petEncounter?.state === 'resolved';
        default: return !!run.lastAction && run.lastAction.requestId === action.requestId
            && run.lastAction.fingerprint === JSON.stringify([action.action, action.nodeId, action.choiceId]);
    }
}

export async function requestCaravan(playerName: string, action?: Record<string, unknown>, signal?: AbortSignal): Promise<CaravanResponse> {
    const response = await fetch(action ? '/api/festival/caravan' : `/api/festival/caravan?playerName=${encodeURIComponent(playerName)}`, {
        method: action ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' },
        ...(action ? { body: JSON.stringify({ ...action, playerName }) } : {}), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20_000)]) : AbortSignal.timeout(20_000),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.ok !== true) throw new Error(data?.error || 'The dispatch office is unavailable. Please retry.');
    if (typeof data.character?.name !== 'string' || playerSlug(data.character.name) !== playerSlug(playerName)
        || !Number.isSafeInteger(data._saveVersion) || data._saveVersion < 0
        || !Number.isSafeInteger(data.serverNow) || !Number.isFinite(new Date(data.serverNow).getTime())
        || !Array.isArray(data.daily?.contracts) || !data.daily.contracts.length || !data.daily.contracts.every(hasObjective)
        || !Object.hasOwn(CARAVAN_WEATHER, data.daily.weather)
        || !confirmsExpedition(data, action)) {
        throw new Error('The dispatch office could not confirm your expedition. Read the saved route before continuing.');
    }
    return data;
}
