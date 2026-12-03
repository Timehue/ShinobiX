import { worldPositionModel } from '../../shared/continuous-world-layout.js';
import { craftMaterialName, SUPPLY_CRAFT_RECIPES } from '../../shared/crafting-recipes.js';
import { RESOURCE_NODE_ATTEMPTS, RESOURCE_REFILL_MS, resourceNodeState, type ResourceNodeState } from '../../shared/resource-gathering.js';
import { RESOURCE_ITEMS } from '../../shared/resource-items.js';
import { HARVEST_BLOOM_MS, HARVEST_NODES, RESOURCE_NODES, resourceNodeOffer, type ResourceNode } from '../../shared/resource-nodes.js';
import { buildingWorkshopRecipes } from '../../shared/sector-building-content.js';
import type { BuildingResourceLead, SectorBuilding } from '../../shared/sector-building-types.js';
import { sectorName } from '../../shared/sector-geo.js';
import { sectorExits } from '../../shared/sector-links.js';
import type { KvLike } from '../_storage.js';
import { sharedResourceNodeKey } from '../world/_shared-resource-nodes.js';

// Only the two guide counters request this index. Bloom and stock are checked per enquiry.
const paths = new Map<string, ResourceNode[]>();
function nearbyNodes(building: SectorBuilding) {
    const cached = paths.get(building.id);
    if (cached) return cached;
    const shelter = building.id === 'flower-pickers-shelter';
    const nearby = new Set([building.sector, ...sectorExits(building.sector).map(exit => exit.destinationSector)]);
    const candidates = shelter ? HARVEST_NODES.filter(node => nearby.has(node.sector)) : [...RESOURCE_NODES, ...HARVEST_NODES];
    const graph = worldPositionModel().nodes;
    const start = `${building.sector}:${building.approach}`;
    const steps = new Map([[start, 0]]);
    const queue = [start];
    for (let i = 0; i < queue.length; i++) {
        const from = queue[i];
        for (const next of graph.get(from)?.neighbors ?? []) {
            if (steps.has(next)) continue;
            steps.set(next, steps.get(from)! + 1);
            queue.push(next);
        }
    }
    const distance = (node: ResourceNode) => steps.get(`${node.sector}:${node.approach}`) ?? Infinity;
    const ordered = candidates.filter(node => Number.isFinite(distance(node))).sort((a,b) => distance(a) - distance(b) || a.id.localeCompare(b.id));
    paths.set(building.id, ordered);
    return ordered;
}

export async function buildingResourceLead(store: Pick<KvLike, 'mget'>, building: SectorBuilding, now: number,
    recipeId?: string, ingredient?: number): Promise<BuildingResourceLead | null> {
    const shelter = building.id === 'flower-pickers-shelter';
    let ids: readonly string[] = [];
    if (!shelter) {
        if (building.id !== 'esplanade-work-yard' || !recipeId || !buildingWorkshopRecipes(building).includes(recipeId)) return null;
        ids = SUPPLY_CRAFT_RECIPES[recipeId]?.ingredients[ingredient ?? -1]?.ids ?? [];
        if (!ids.length) return null;
    }
    const candidates = nearbyNodes(building).flatMap(base => {
        const node = resourceNodeOffer(base, now);
        if (node.dormant) return [];
        const item = shelter ? node.family : ids.find(id => {
            const graded = RESOURCE_ITEMS.find(item => item.id === id);
            const family = graded?.family ?? id;
            return (graded?.grade ?? 0) <= node.ceiling && (family === node.family || family === node.trace);
        });
        if (!item) return [];
        return [{node, item, incidental: (RESOURCE_ITEMS.find(entry => entry.id === item)?.family ?? item) === node.trace}];
    });
    for (let i = 0; i < candidates.length; i += 12) {
        const batch = candidates.slice(i, i + 12);
        const stock = await store.mget<ResourceNodeState[]>(...batch.map(({node}) => sharedResourceNodeKey(node.id)));
        const pick = batch.find((_, index) => resourceNodeState(stock[index] ?? undefined, now).attempts < RESOURCE_NODE_ATTEMPTS);
        if (!pick) continue;
        const {node, item, incidental} = pick;
        const boundary = (period: number) => (Math.floor(now / period) + 1) * period;
        return { material: craftMaterialName(item), incidental,
            validUntil: Math.min(boundary(RESOURCE_REFILL_MS), boundary(HARVEST_BLOOM_MS)),
            target: {sector: node.sector, tile: node.approach, label: node.name, description: sectorName(node.sector) ?? `Sector ${node.sector}`} };
    }
    return null;
}
