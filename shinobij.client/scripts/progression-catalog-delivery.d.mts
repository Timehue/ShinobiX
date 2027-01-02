export function progressionCatalogDelivery(
    supportCards?: typeof import('../../shared/chronicle-duel.js').SUPPORT_CARDS,
    petPool?: readonly { name: string }[],
    rigRevisions?: Readonly<Record<string, string>>,
): import('vite').Plugin;
