export type ExpeditionHistory = {
    redeemedDungeonRuns?: unknown; hollowGateWardenKills?: unknown; hollowGateDeepestFloor?: unknown;
};

export function expeditionSeals(record: ExpeditionHistory) {
    const clears = new Set(Array.isArray(record.redeemedDungeonRuns)
        ? record.redeemedDungeonRuns.filter(id => typeof id === 'string' && id.length > 0) : []).size;
    const wardens = Number(record.hollowGateWardenKills) || 0;
    const depth = Number(record.hollowGateDeepestFloor) || 0;
    return [
        { name: 'Relic bearer', sign: 'rain', count: clears, target: 1, goal: 'Complete a relic dungeon' },
        { name: 'Crypt guide', sign: 'pine', count: clears, target: 10, goal: 'Complete ten relic dungeons' },
        { name: 'Hound keeper', sign: 'fox', count: wardens, target: 5, goal: 'Defeat five Hollow Gate wardens' },
        { name: 'Bone lantern', sign: 'moon', count: depth, target: 11, goal: 'Reach the Silent Ossuary' },
        { name: 'Abyss walker', sign: 'crane', count: depth, target: 20, goal: 'Reach floor twenty' },
    ];
}
