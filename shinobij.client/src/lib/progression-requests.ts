import type { Character } from '../types/character';
import { ownedAwakeningElements } from '../../../shared/awakening-roll';
import { capturePlayerSession } from '../authFetch';
import { AWAKENING_FREE_LV2_ID, AWAKENING_FREE_LV20_ID, AWAKENING_PAID_BOTH_ID, AWAKENING_PAID_SINGLE_ID } from '../constants/game';
import { confirmedEconomySave, economyIntentSettled, pendingEconomyIntent } from './economy-request-intent';

type Upgrade = '/api/aura/feed' | '/api/hunter/rank-up' | '/api/awakening/roll';

export type UpgradeReceipt = {
    character: Character;
    _saveVersion: number;
    alreadyApplied: boolean;
};

// A newer save can contain other upgrades. Only this action's server stamp
// confirms it, except when a free milestone was already claimed elsewhere.
function confirmsUpgrade(path: Upgrade, character: Character, id: string, replay: boolean, kind?: string, target?: string): boolean {
    const has = (entries?: string[], value = id) => Array.isArray(entries) && entries.includes(value);
    if (path === '/api/aura/feed') return has(character.redeemedAuraFeeds) && Number.isSafeInteger(character.auraSphereLevel);
    if (path === '/api/hunter/rank-up') return has(character.redeemedHunterRanks) && Number.isSafeInteger(character.hunterRank);
    const free = kind === AWAKENING_FREE_LV2_ID || kind === AWAKENING_FREE_LV20_ID;
    if (free && !has(character.claimedAwakenings, kind)) return false;
    if (!has(character.redeemedAwakeningActions) && !(free && replay)) return false;
    const elements = character.elements ?? [character.element];
    if (!Array.isArray(elements) || elements.length < (kind === AWAKENING_PAID_BOTH_ID ? 2 : 1)) return false;
    const owned = ownedAwakeningElements(character);
    if (owned.length !== elements.length || elements.some((element, slot) => element !== owned[slot])) return false;
    if (character.element != null && character.element !== owned[0]) return false;
    // A replay can include a later roll that brought the replaced element back.
    return replay || !target || (kind !== AWAKENING_PAID_SINGLE_ID && kind !== 'paid') || !owned.includes(target);
}

// Keep the same server action across both transport attempts, manual retries
// and a reload. Distinct element choices must never share a receipt.
export async function postUpgrade(
    path: Upgrade, playerName: string, label: string, selection?: { kind: string; target?: string },
): Promise<UpgradeReceipt> {
    const currentSession = capturePlayerSession();
    const player = playerName.trim().toLowerCase();
    const intent = pendingEconomyIntent('progression', [path, player, selection?.kind, selection?.target]);
    const body = JSON.stringify({ playerName, ...selection, actionId: intent.requestId });
    for (let attempt = 0; attempt < 2 && currentSession(); attempt++) {
        let response: Response;
        try {
            response = await fetch(path, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
                signal: AbortSignal.timeout(20_000),
            });
        } catch {
            continue;
        }
        const data = await response.json().catch(() => null) as Partial<UpgradeReceipt> & { error?: string; ok?: boolean } | null;
        if (!currentSession()) break;
        if (response.ok && data?.ok === true && !data.error && data.character && typeof data._saveVersion === 'number'
            && confirmedEconomySave(data, player) && typeof data.alreadyApplied === 'boolean'
            && confirmsUpgrade(path, data.character, intent.requestId, data.alreadyApplied, selection?.kind, selection?.target)) {
            intent.complete();
            return { character: data.character, _saveVersion: data._saveVersion, alreadyApplied: data.alreadyApplied };
        }
        if (!response.ok && economyIntentSettled(response.status, data)) {
            intent.complete();
            throw new Error(typeof data?.error === 'string' && data.error || `${label} was declined.`);
        }
        if (response.status < 500 && response.status !== 408) break;
    }
    throw new Error(`${label} could not be confirmed. Refresh to check the result before trying the same action again.`);
}
