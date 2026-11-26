// The field loads individual figures, scenery and the current atlas on demand.
const sources = import.meta.glob<string>(['./*.webp','!./{travelers,landmarks,maple}.webp','!./atlas.*',
    // Lowbank now draws the weigh house; the live hawk uses its wildlife sheet.
    '!./{floodbell-market,hawk-perch}.webp',
    // Regional studies stay in source until their individual areas pass review.
    '!./{estuary,orchard,quarry,pass}-{court,ground,joinery}.webp',
    '!./{home-bank,slipway,slipway-house,room,tournament-lobby,siv-kitchen,west-shaft,rescue-skiff,letter-steps,gull-rock,rag-mill,sheet-loft,cart-yard,shepherd-steps,fry-pools,signal-notch}.webp',
    ], {
    base:'../../assets/first-pact/journey', eager: true, query: '?url&no-inline', import: 'default',
});

export const journeyArt: Record<string, string> = Object.fromEntries(
    Object.entries(sources).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, path.lastIndexOf('.')), url]),
);
