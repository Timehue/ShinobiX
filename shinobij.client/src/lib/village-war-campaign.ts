import type { CampaignView, CampaignObjective, CampaignFieldMissionView } from '../../../shared/village-war-campaign';
import type { Character, PlayerRecord } from '../types/character';
import type { SoloPveSession } from './solo-pve-api';
import type { ChronicleProjection } from './chronicle-duel';
import type { Pet } from '../types/pet';
import { capturePlayerSession } from '../authFetch';
import { hasPlayerSave } from './save-version';
export type CampaignBattle = {
    runId: string; mode: 'combat' | 'pet' | 'card'; npc: boolean; defending?: boolean;
    status: 'prepared' | 'active' | 'done'; battleId?: string;
    session?: SoloPveSession | ChronicleProjection | CampaignPetSession;
    warResult?: { scored: boolean; points: number }; _saveVersion?: number; character?: Character;
};
export type CampaignPetSession = { status: 'active' | 'done'; winner: 'p1' | 'p2';
    p1: { name: string; pet: Pet }; p2: { name: string; pet: Pet }; seed: number };
export type CampaignResponse = CampaignBattle & { campaign?: CampaignView;
    mission?: CampaignFieldMissionView | null; peers?: PlayerRecord[]; guard?: { sector: number; inside: boolean };
    room?: { objective: CampaignObjective; serverNow: number;
        players: { name: string; displayName: string; village: string; tile: number; inBattle: boolean; starterWorldModel?: import('../../../shared/player-model-ref').StarterWorldModel }[] };
    defense?: { objectiveId: string; seenAt: number } | null; run?: CampaignBattle | null; error?: string };

const text = (v: unknown) => typeof v === 'string' && v.trim().length > 0;
const expired = 'The player changed. Reopen the war.';
const unconfirmed = 'Could not confirm the war action. Check the current orders and try again.';

export function confirmedWarScore(result: CampaignBattle['warResult']): result is NonNullable<CampaignBattle['warResult']> {
    return !!result && Number.isSafeInteger(result.points) && result.points >= 0 && result.scored === (result.points > 0);
}

function isCampaignBattle(run: CampaignBattle | null | undefined, runId?: unknown): run is CampaignBattle {
    return !!run && text(run.runId) && (runId === undefined || run.runId === runId)
        && (run.mode === 'combat' || run.mode === 'card' || run.mode === 'pet') && typeof run.npc === 'boolean'
        && (run.status === 'prepared' || run.status === 'active' || run.status === 'done');
}

function requireBattleReply(data: CampaignResponse, name: string, action: string, id: unknown) {
    if (!isCampaignBattle(data, id)) throw new Error(unconfirmed);
    if (action === 'resolve' && (data.mode !== 'combat' || !data.npc || data.status !== 'done'
        || !confirmedWarScore(data.warResult) || !hasPlayerSave(data, name))) {
        throw new Error('The battle report could not be confirmed. Retry the report.');
    }
    if (action === 'state' && data.mode === 'pet') {
        const pet = data.session as CampaignPetSession | undefined;
        if (!pet || !text(pet.p1?.name) || !text(pet.p2?.name) || pet.status !== data.status
            || (pet.status === 'done' && pet.winner !== 'p1' && pet.winner !== 'p2')) {
            throw new Error('The stronghold did not return a complete pet battle. Retry.');
        }
    }
}

export async function campaignRequest(name: string, warId: string, action: string, extra: Record<string, unknown> = {}, signal?: AbortSignal): Promise<CampaignResponse> {
    const current = capturePlayerSession();
    signal?.throwIfAborted();
    const response = await fetch('/api/village/war-campaign', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        signal: signal ?? AbortSignal.timeout(action.startsWith('shrine-') || action === 'view' ? 12_000 : 30_000),
        body: JSON.stringify({ ...extra, name, warId, action }) });
    const data = await response.json().catch(() => null);
    signal?.throwIfAborted();
    if (!current()) throw new Error(expired);
    if (!response.ok || !data || typeof data !== 'object' || Array.isArray(data) || data.ok === false || data.error) {
        throw new Error(typeof data?.error === 'string' && data.error || unconfirmed);
    }
    if (action === 'start' || action === 'resolve' || action === 'state') {
        requireBattleReply(data, name, action, extra.runId);
    }
    if (action === 'view' && (!Array.isArray(data.campaign?.shrine) || !Array.isArray(data.campaign?.strongholds)
        || !data.campaign.scores || (data.run != null && !isCampaignBattle(data.run)))) throw new Error(unconfirmed);
    return data;
}
export async function currentVillageCampaign(name: string, village: string): Promise<{ warId: string; response: CampaignResponse } | null> {
    const current = capturePlayerSession();
    const response = await fetch('/api/world-state', { signal: AbortSignal.timeout(12_000) });
    if (!response.ok) throw new Error('Could not load village wars.');
    const data = await response.json() as { wars?: { id: string; villages: string[]; endedAt?: number; campaignVersion?: number }[] };
    if (!current()) throw new Error(expired);
    const war = data.wars?.find(w => !w.endedAt && (w.campaignVersion === 2 || w.campaignVersion === 3) && w.villages.includes(village));
    return war ? { warId: war.id, response: await campaignRequest(name, war.id, 'view') } : null;
}
