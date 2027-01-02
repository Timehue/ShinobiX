import type { Character } from '../types/character';
import {
    PROFILE_RESPEC_COST, PROFILE_TITLE_COST, PROFILE_TITLE_ICON_COST, PROFILE_TITLE_STYLE_COST,
    PROFILE_TITLE_MAX_LENGTH, type ProfileSettlementAction,
} from '../../../shared/profile-settlement';
import { AMBIGUOUS_ACTION_MESSAGE } from './ambiguous-action';
import { hasPlayerSave } from './save-version';
import { baseStats, STAT_KEYS } from './stats';

export type { ProfileSettlementAction };

type Receipt = { character: Character; changed: boolean; cost: number; _saveVersion: number };

function matchesChoice(action: ProfileSettlementAction, character: Character, changed: boolean, cost: number): boolean {
    if (changed && (!Number.isSafeInteger(character.fateShards) || character.fateShards < 0)) return false;
    switch (action.type) {
        case 'purchase-title':
            return cost === (changed ? PROFILE_TITLE_COST : 0)
                && character.customTitle === action.title.trim().slice(0, PROFILE_TITLE_MAX_LENGTH);
        case 'purchase-title-style':
            return cost === (changed ? PROFILE_TITLE_STYLE_COST : 0) && character.customTitleStyle === action.styleId;
        case 'purchase-title-icon':
            return cost === (changed ? PROFILE_TITLE_ICON_COST : 0) && character.customTitleIcon === action.icon;
        case 'respec-stats': {
            const base = baseStats();
            return changed && cost === PROFILE_RESPEC_COST
                && Number.isSafeInteger(character.unspentStats) && character.unspentStats > 0
                && STAT_KEYS.every(key => character.stats?.[key] === base[key]);
        }
    }
}

export async function settleProfileAction(
    playerName: string,
    action: ProfileSettlementAction,
): Promise<({ ok: true } & Receipt) | { ok: false; error: string }> {
    try {
        const response = await fetch('/api/profile/settle', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout?.(20_000),
            body: JSON.stringify({ playerName, action }),
        });
        const data = await response.json().catch(() => null) as
            (Partial<Receipt> & { ok?: boolean; error?: string; action?: string }) | null;
        if (!response.ok || data?.ok !== true) {
            const reason = typeof data?.error === 'string' && data.error;
            return { ok: false, error: reason || AMBIGUOUS_ACTION_MESSAGE };
        }
        if (data.action !== action.type || !hasPlayerSave(data, playerName)
            || typeof data.changed !== 'boolean' || typeof data.cost !== 'number'
            || !matchesChoice(action, data.character, data.changed, data.cost)) {
            return { ok: false, error: AMBIGUOUS_ACTION_MESSAGE };
        }
        return { ok: true, character: data.character, changed: data.changed, cost: data.cost, _saveVersion: data._saveVersion };
    } catch {
        return { ok: false, error: AMBIGUOUS_ACTION_MESSAGE };
    }
}
