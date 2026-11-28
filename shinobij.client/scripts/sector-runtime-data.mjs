/** Keep authoring diagnostics in the canonical file, outside the browser bundle. */
export function sectorRuntimeData(source) {
    const data = JSON.parse(source);
    for (const layout of Object.values(data.layouts)) {
        // Names come from sector-geo; roads come from sector-links. Hydrology is
        // an art-review input. Runtime collision and landmark records stay exact.
        delete layout.name;
        delete layout.exits;
        delete layout.hydrology;
    }
    return JSON.stringify(data);
}

/** Road rehearsals read the site names and design notes from the source JSON. */
export function journeyRoadRuntimeData(source) {
    const roads = JSON.parse(source);
    for (const road of roads) {
        delete road.returnJob;
        // The field renderer paints the district terrain. The atlas labels the
        // actual landmarks. Swatches and working path names stay in the source.
        delete road.ground;
        for (const path of road.paths) delete path.name;
        for (const handler of road.handlers) {
            delete handler.site;
            delete handler.lesson;
        }
    }
    return JSON.stringify(roads);
}
