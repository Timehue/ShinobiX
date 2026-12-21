import { loadPins, portraitModels, revisions, residentAssets } from "virtual:sector-model-pins";
import type { Wanderer } from "../../../shared/wanderer-roster";
import { isPlayableWildSector } from "../../../shared/sector-geo";
import { loadContinuousWorld } from "./continuous-world-client";
import { ARRIVAL_WARM_BYTES, arrivalFigures, type ArrivalFigure } from "./sector-arrival-figures";
import { prefetchSectorLife } from "./sector-life-api";
import { loadSectorModel, sectorModelFolder } from "./sector-model-manifest";
import { prefetchSectorPresentation, sectorPlayerGaitsOn, worldModelArtBase } from "./sector-obstacles";
import { wandererAvatar } from "./wanderer-art";
import { arrivalView, paintedFloorSource, warmLifePainting, warmWorldFloors } from "./world-floor-warm";
import { HEARTWOOD } from "./heartwood-trial-assets";
import { sectorSpriteCost } from "./sector-model-tier";
import { terrainStarter } from "./terrain-starter";
import { npcIdleBytes, npcIdleUrl, paintedNpcKind } from "./painted-npc";

const modelForPerson = (person: Wanderer) => portraitModels.get(person.avatarImage || wandererAvatar(person.avatarKey));

/**
 * Decode one figure's first frame ahead of its mount: manifest, the front
 * facing's index, and its standing page. Every step lands in a shared cache the
 * mounted figure reads, at warm-up priority, so a real figure's page always goes
 * first. Returns its share of the 1080-resolution warm-up budget.
 */
async function warmFigure(artBase: string, figure: ArrivalFigure, budget: number, player?: string): Promise<number> {
    const npc = player ? undefined : paintedNpcKind(figure.kind, figure.equipped);
    if (npc) {
        // Turning at a post never needs a movement sheet. All idle headings
        // share this one small page, including on the data saver tier.
        const bytes = sectorSpriteCost(npcIdleBytes(npc), 1620);
        if (bytes > budget) return 0;
        const image = new Image();
        image.fetchPriority = "low";
        image.src = npcIdleUrl(npc);
        await image.decode();
        return bytes;
    }
    const terrain = player ? terrainStarter(figure.kind, player, figure.equipped) : undefined;
    const revision = figure.equipped?.version ?? terrain?.revision ?? revisions[figure.kind];
    if (!revision) return 0;
    const folder = terrain?.folder ?? sectorModelFolder(artBase, figure.kind, figure.equipped?.assetId ?? residentAssets[figure.kind]);
    const model = await loadSectorModel(folder, revision, "low");
    if (terrain) {
        // All directions share a single image. Count each cell once, including
        // when a player clip and the default clip refer to the same poses.
        const idle = model.banks[0]?.idle;
        if (!idle) return 0;
        const count = Math.max(...model.banks.flatMap(bank =>
            Object.values(bank).map(clip => (clip.firstCell ?? 0) + clip.count)));
        const bytes = sectorSpriteCost(count * idle.cell[0]! * idle.cell[1]! * 4, model.mapWidth);
        if (bytes > budget) return 0;
        const image = new Image();
        image.fetchPriority = "low";
        image.src = idle.url;
        await image.decode();
        return bytes;
    }
    if (!model.packed) return 0;
    const delivery = await import("./sector-pose-delivery");
    const bank = await delivery.loadFacing(folder, model.packed.styles[figure.style][0]!, 2);
    const page = bank.idle?.page;
    if (!page) return 0;
    const bytes = sectorSpriteCost(page.cell[0]! * page.cell[1]! * page.cols * Math.ceil(page.frames / page.cols) * 4,model.mapWidth);
    if (bytes > budget) return 0;
    // Released at once: the page stays in the shared cache until a figure takes it.
    (await delivery.loadPackedImage(folder, page, 2,model.mapWidth)).release();
    return bytes;
}

/**
 * Start what a sector needs to appear, during the travel wait before it mounts:
 * the world layout, the road's people, and the first frame of each figure.
 * Best effort only: nothing here changes state, every failure is silent, and the
 * arriving sector loads whatever is still missing exactly as it would have.
 */
export async function warmSectorArrival({ sector, player, self, cast, arrivalTile }: {
    sector: number; player: string; self: ArrivalFigure | null; cast: readonly Wanderer[]; arrivalTile: number;
}): Promise<void> {
    const layout = loadContinuousWorld();
    void layout.catch(() => {});
    const view = paintedFloorSource(sector) ? arrivalView(arrivalTile) : undefined;
    const groveProps = sector === HEARTWOOD && view
        ? Promise.all([layout, import("./heartwood-trial")]).then(([{ space, navigation }, { heartwoodArrivalProps }]) => {
            const chunk = space.chunks.find(chunk => chunk.sector === sector);
            return chunk ? heartwoodArrivalProps(chunk, space.roads, navigation.terrain, view) : [];
        }) : undefined;
    warmWorldFloors(sector, view, groveProps);
    // Only sectors that run a road scene ask for one (the same gate useSectorLife uses).
    const peopleReady = isPlayableWildSector(sector) ? prefetchSectorLife(player, sector).then(reply => {
        if (reply?.view?.painting && !view) warmLifePainting(reply.view.painting);
        return reply?.view?.actors.map(actor => actor.wanderer) ?? [];
    }, () => []) : Promise.resolve([]);
    // After a reload the flags may still be on their way; one answer serves both.
    await Promise.all([prefetchSectorPresentation(), loadPins()]).catch(() => {});
    const artBase = worldModelArtBase();
    if (!artBase) return;
    void import("./sector-pose-delivery").catch(() => {});
    // The player's own figure (shown only with fitted gaits) does not wait on the road's reply.
    let budget = ARRIVAL_WARM_BYTES;
    const own = arrivalFigures(sectorPlayerGaitsOn() ? self : null, [], () => undefined);
    for (const figure of own) budget -= await warmFigure(artBase, figure, budget, player).catch(() => 0);
    const people = await peopleReady;
    const others = arrivalFigures(own[0] ?? null, [...people, ...cast], modelForPerson).slice(own.length);
    for (const figure of others) {
        if (budget <= 0) break;
        budget -= await warmFigure(artBase, figure, budget).catch(() => 0);
    }
}
