import { medallionDrop } from '../_model-medallions.js';
import { medallionName } from '../../shared/model-medallions.js';
import { grantItemIds } from '../../shared/stacked-materials.js';

type Item = { itemId: string; name: string; count: number };

/** The weapon medallion a finished event adds to one player's pay, or none. The same event and player always roll the same. */
export function eventMedallion(source: 'world' | 'weekly', event: string, slug: string): Item[] {
    const itemId = medallionDrop(source, `${event}:${slug}`);
    return itemId ? [{ itemId, name: medallionName(itemId)!, count: 1 }] : [];
}

/** Put the medallion in the pack. Like every medallion drop, it is credited even to a full pack. */
export const withMedallion = (character: Record<string, unknown>, items: readonly Item[]): Record<string, unknown> =>
    items.length ? grantItemIds(character, items.map((item) => item.itemId)) : character;
