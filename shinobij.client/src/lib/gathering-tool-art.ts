/** One artwork source for shop cards, inventory, loadouts and gathering panels. */
export function gatheringToolArtwork(id: string): string {
    if (id === 'tool-basic-fishing-pole') return '/items/tool-basic-fishing-kunai-v1.webp';
    if (id === 'tool-golden-fishing-pole') return '/items/tool-golden-fishing-kunai-v1.webp';
    if (id === 'tool-basic-harvest-kama') return '/items/tool-basic-harvest-kama-v1.webp';
    if (id === 'tool-golden-harvest-kama') return '/items/tool-golden-harvest-kama-v1.webp';
    if (id === 'tool-basic-felling-axe') return '/items/tool-basic-felling-axe-v1.webp';
    if (id === 'tool-golden-felling-axe') return '/items/tool-golden-felling-axe-v1.webp';
    return `/items/${id}.svg${id === 'tool-basic-pickaxe' || id === 'tool-golden-pickaxe' ? '?v=veinbreaking-2' : ''}`;
}
