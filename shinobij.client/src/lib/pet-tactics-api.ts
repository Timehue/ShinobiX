import { PET_TACTICS_RULESET, type TacticsView } from '../../../shared/pet-tactics-contract';

async function request(action: string, payload: Record<string, unknown>) {
    const response = await fetch('/api/pet/tactics', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...payload }), signal: AbortSignal.timeout(12_000) });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error ?? 'The arena did not answer. Retry to recover your locked orders.');
    return data;
}

export async function petSparInvitations(declineId?: string): Promise<{ id: string; room: string; host: string }[]> {
    const data = await request(declineId ? 'decline' : 'invitations', { inviteId: declineId });
    if (!Array.isArray(data?.invitations)) throw new Error('Could not check sparring invitations.');
    return data.invitations;
}

export async function petTacticsRequest(action: string, payload: Record<string, unknown> = {}): Promise<TacticsView | null> {
    const data = await request(action, payload);
    if (data?.idle === true) return null;
    if (data?.ruleset !== PET_TACTICS_RULESET || !Array.isArray(data.own) || !Array.isArray(data.enemy) || !Array.isArray(data.transcript)) throw new Error('The arena returned an invalid battle state.');
    return data as TacticsView;
}
