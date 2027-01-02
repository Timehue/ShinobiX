import { hasPendingForge, postForge } from './forge-request';

export type HollowGateKeyForgeSource = 'hollowShards' | 'dungeonKeys' | 'fateShards';

export function hasPendingGateForge(playerName: string, recipe: HollowGateKeyForgeSource | 'elementalCore'): boolean {
    return hasPendingForge(playerName, [recipe]);
}

export function forgeHollowGateKeyServer(playerName: string, source: HollowGateKeyForgeSource) {
    return postForge('/api/hollow-gate/forge-key', playerName, [source], { source });
}

export function forgeElementalCoreServer(playerName: string) {
    return postForge('/api/weapon/forge-elemental-core', playerName, ['elementalCore'], {});
}
