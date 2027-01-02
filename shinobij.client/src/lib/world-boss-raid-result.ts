import type { WorldBossEventClientState, WorldBossSettlement } from './world-boss-event-api';
import { medallionName } from '../../../shared/model-medallions';

export type WorldBossRaidReceipt = { bankedDamage: number; hpRemaining: number };

/** Both the event hub and the map queue display the same server-owned reward. */
export function worldBossRewardLine(reward: WorldBossSettlement['reward'] | undefined): string {
    if (!reward || !Array.isArray(reward.itemIds) || !reward.itemIds.every(id => typeof id === 'string')
        || ![reward.ryo, reward.statPoints, reward.boneCharms].every(n => Number.isSafeInteger(n) && n >= 0)) return '';
    const contents = [...reward.itemIds.map(id => medallionName(id) ?? id.replace(/-/g, ' ')), ...(reward.gearDrop ? ['weapon or armor'] : [])];
    return `+${reward.ryo.toLocaleString()} Ryo · +${reward.statPoints} stat points · +${reward.boneCharms} Bone Charms${contents.length ? ` · ${contents.join(' · ')}` : ''}`;
}

/** A confirmed contribution can fall short of the reward threshold. */
export function worldBossReceiptDetails(
    view: WorldBossEventClientState | null, receipt: WorldBossSettlement | null,
) {
    const match = view?.queue?.match;
    if (!view?.event || !match) return null;
    const current = receipt?.eventId === view.event.eventId && receipt.matchId === match.matchId
        && (!receipt.runId || receipt.runId === match.runId) ? receipt : null;
    const loot = worldBossRewardLine(current?.reward ?? match.reward);
    if (loot) return { title: 'Raid reward secured', detail: loot };
    return typeof current?.rewardSummary === 'string' && current.rewardSummary.trim()
        ? { title: 'Raid contribution', detail: current.rewardSummary } : null;
}

/** Only the shared-health receipt can confirm a world-boss defeat. */
export function worldBossRaidResult(winner: string | null, receipt?: WorldBossRaidReceipt) {
    const defeated = receipt?.hpRemaining === 0;
    return {
        title: defeated ? "World boss defeated" : winner === "squad" ? "Boss driven back" : "The raid has ended",
        objective: defeated ? "Shared boss health depleted" : "Raid damage contributed",
        detail: receipt
            ? defeated
                ? "Your team contribution is recorded. The shared boss health is depleted. Return to the World Boss event to check your rewards."
                : "Your team contribution is recorded. The boss still has health remaining. Rally another team to keep fighting."
            : "A team raid contributes damage to the shared boss health. The world boss is defeated only when that health reaches zero.",
    };
}
