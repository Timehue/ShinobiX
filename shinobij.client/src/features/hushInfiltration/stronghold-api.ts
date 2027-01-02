import { STRONGHOLD_DIMS, type StrongholdVisit } from '../../../../shared/sector-stronghold';
import type { Character, PlayerRecord } from '../../types/character';
import { hasPlayerSave } from '../../lib/save-version';
import { readableBattle, type SoloPveSession } from '../../lib/solo-pve-api';

export type StrongholdResponse = {
    ok: true;
    visit: StrongholdVisit;
    peers: PlayerRecord[];
    patrol?: SoloPveSession;
    combatBlocked?: boolean;
    character?: Character;
    _saveVersion?: number;
    won?: boolean;
    runId?: string;
};
export async function strongholdRequest(playerName: string, sector: number, action: string, fields: Record<string, unknown> = {}, signal?: AbortSignal): Promise<StrongholdResponse> {
    const response = await fetch('/api/village/hush-infiltration', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerName, sector, action: `stronghold-${action}`, ...fields }),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000),
    });
    const body = await response.json().catch(() => ({ error: 'The stronghold could not be reached. Try again.' }));
    if (!response.ok || body?.ok !== true) throw new Error(body?.error || 'The stronghold could not be reached. Try again.');
    if (action === 'leave') return body;
    const { visit, patrol, peers } = body as StrongholdResponse;
    const tile = (n: number) => Number.isSafeInteger(n) && n >= 0 && n < STRONGHOLD_DIMS.width * STRONGHOLD_DIMS.height;
    if (typeof visit?.id !== 'string' || !visit.id || visit.sector !== sector || !tile(visit.tile)
        || ![visit.version, visit.steps, visit.threat].every(n => Number.isSafeInteger(n) && n >= 0)
        || !Array.isArray(visit.visited) || !visit.visited.every(tile)
        || !Array.isArray(peers) || !peers.every(p => typeof p?.name === 'string')
        || (patrol != null && (!visit.patrolId || !readableBattle(patrol, visit.patrolId, playerName, false)
            || patrol.encounter.kind !== 'stronghold-patrol' || patrol.encounter.bindingId !== visit.id
            || patrol.encounter.metadata?.sector !== sector))
        || (action === 'patrol-report' && (body.runId !== fields.runId || typeof body.won !== 'boolean'))
        || (body.character != null && !hasPlayerSave(body, playerName))) {
        throw new Error('Could not confirm this stronghold visit. Try again.');
    }
    return body;
}
