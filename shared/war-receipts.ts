/** Existing payout stamps in claimedWarCrateIds. The server creates them.
 * The client only uses a matching stamp to recognize a save it missed. */
type Declaration = { id: string; declarationGeneration?: number };

export function villageWarRewardToken(war: Declaration): string {
    const generation = Math.floor(Number(war.declarationGeneration));
    return Number.isSafeInteger(generation) && generation > 0
        ? `${war.id}-g${generation}`
        : war.id;
}

export function villageWarReceiptIds(war: Declaration) {
    const token = villageWarRewardToken(war);
    return {
        mvpId: `mvp-crate-${token}`,
        consolationFloorId: `consolation-floor-${token}`,
        purseId: `purse-${token}`,
        statsId: `stats-${token}`,
    };
}

export function clanWarReceiptIds(warId: string, clan: string, playerName: string) {
    const clanSlug = clan.toLowerCase().replace(/[^a-z0-9]/g, '');
    const player = playerName.toLowerCase();
    return {
        mvpId: `clan-war-mvp-${warId}-${clanSlug}`,
        consolationId: `clan-war-consol-${warId}-${player}`,
        statsId: `clan-war-stats-${warId}-${player}`,
    };
}

export const SECTOR_PURSE_PREFIX = 'sector-purse:';
