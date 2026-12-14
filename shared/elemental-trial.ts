import type { DungeonElement } from './elemental-dungeons.js';

// Bit i represents the i-th channel from the left. All switches are reversible.
// Build from a known solution so every seed has a path to the target.
export const TRIALS = {
    Fire: { name: 'The fox furnace', action: 'Turn the brass valves to carry heat to all five fox seals.', on: 'Hot', off: 'Cold', links: [3, 7, 14, 28, 24] },
    Water: { name: 'The drowned wheel', action: 'Lower the linked sluices until the crossing is dry.', on: 'Dry', off: 'Flooded', links: [1, 3, 7, 15, 31] },
    Wind: { name: 'The pilgrim’s bridge', action: 'Swing the vanes until all five banners point east.', on: 'East', off: 'West', links: [5, 10, 20, 8, 16] },
    Earth: { name: 'The stone choir', action: 'Balance the stone plates so all five figures kneel.', on: 'Kneeling', off: 'Standing', links: [17, 10, 4, 12, 20] },
    Lightning: { name: 'The storm spire', action: 'Connect the copper relays to charge every spire.', on: 'Charged', off: 'Idle', links: [19, 7, 14, 28, 25] },
} as const satisfies Record<DungeonElement, {name:string; action:string; on:string; off:string; links:readonly number[]}>;

export function trialLights(token: string, element: DungeonElement, levers: number) {
    const links = TRIALS[element].links;
    let h = 2166136261;
    for (const c of token) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    const wiring = (mask: number) => links.reduce<number>((bits, link, i) => mask & (1 << i) ? bits ^ link : bits, 0);
    const starts = new Set<number>();
    for (let mask = 1; mask < 32; mask++) {
        const start = wiring(mask);
        if (start && !links.some(link => link === start)) starts.add(start);
    }
    return 31 ^ [...starts][h % starts.size]! ^ wiring(levers);
}
