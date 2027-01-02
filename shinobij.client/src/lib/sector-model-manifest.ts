import type { PackedMotion, SpriteView } from "./sector-pose-delivery";
import { readSectorModelObject } from "./sector-model-object";
import { prefersStandardSectorSprites } from "./sector-model-tier";
import type { SprintStyle } from "./player-model";

export type SectorModel = { mapWidth: number; standingMapWidth?: number; placement?: "continuous"; banks: SpriteView[]; packed?: PackedMotion };

/** A figure's height as a share of the map width. Name tags sit on it.
 * Portrait-built players are the painted height of the starters and villagers, yet their manifest still
 * carries the older rigged height (.068). Only painted rests time each frame, which tells the two apart. */
export const sectorModelHeight = (model: SectorModel, bank?: SpriteView) =>
    model.placement || bank?.idle?.times ? 1/12 : .068;

/** How much larger than its page a walking or running portrait-built player is drawn, by facing (south first).
 * The model maker fits every pose to its guide's height, and the running guide crouches 9% lower. Seen from the
 * front or behind, the painter draws an upright runner, so the whole body came out small and the player seemed
 * to grow on stopping. Measured on four finished models on 2027-01-01. From the side the runner really leans, so
 * that view gets less: any more and the running body looks bigger than the standing one. */
const POSE_SIZE = {
    walk: [1.02, 1.015, 1.015, 1.015, 1.02, 1.015, 1.015, 1.015],
    run: [1.08, 1.06, 1.04, 1.08, 1.1, 1.08, 1.04, 1.06],
} as const;
export function sectorPoseSize(model: SectorModel, view: number, page: string): number {
    if (!model.packed || !model.banks[view]?.idle?.times) return 1;
    // "start-run", "brake-run-3" and "change-run-0" all show a running pose.
    const gait = /(?:^|-)(walk|run)/.exec(page)?.[1] as keyof typeof POSE_SIZE | undefined;
    return gait ? POSE_SIZE[gait][view]! : 1;
}

/** Resolve one role's complete transition graph before the stride controller indexes its exits. */
export function selectSectorGaits(bank: SpriteView, style: SprintStyle, player: boolean): SpriteView {
    if (!bank["player-walk"] || !bank["player-run"]) {
        return bank["run"+style] ? {...bank, run:bank["run"+style]!} : bank;
    }
    const selected: SpriteView = {idle:bank.idle!};
    for (const [key,clip] of Object.entries(bank)) {
        if (key.startsWith("pivot")) selected[key] = clip;
        if (key.startsWith("player-") !== player || /[BC]$/.test(key)) continue;
        const name = player ? key.slice(7) : key;
        const styled = bank[key+style] ?? clip;
        selected[name] = player ? {
            ...styled,
            target:styled.target?.replace(/^player-/,""),
            source:styled.source?.replace(/^player-/,""),
            entryGait:styled.entryGait?.replace(/^player-/,""),
        } : styled;
    }
    return selected;
}

// Least-recently-used: every distinct equipped peer adds a manifest, so a long session in busy sectors
// must not keep all of them. 96 covers the 53-model roster plus a crowded sector of player models.
// An evicted entry that a mounted figure still uses stays alive through that figure; a later mount
// re-reads the immutable manifest from the HTTP cache.
const MODEL_CACHE_LIMIT = 96;
const models = new Map<string, Promise<SectorModel>>();

/** The folder a figure's files live in: a player's own model, or a roster model by kind. */
export function sectorModelFolder(artBase: string, kind: string, equippedAssetId?: string): string {
    return artBase.replace(/\/$/, "") + "/" + (equippedAssetId ? "players/" + equippedAssetId : kind) + "/";
}

/** One figure manifest, shared by every figure (and every warm-up) that asks for it. */
export function loadSectorModel(folder: string, revision: string, priority: RequestPriority = "auto"): Promise<SectorModel> {
    const standard = prefersStandardSectorSprites();
    const url = folder + revision + ".json" + (standard ? "#1x" : "");
    const existing = models.get(url);
    if (existing) { models.delete(url); models.set(url, existing); return existing; }
    const request = readSectorModelObject(folder,revision+".json",".json",8*1024**2,priority).then(bytes => {
        const decoded = JSON.parse(new TextDecoder().decode(bytes));
        if (decoded.mapWidth !== 1080 && decoded.mapWidth !== 1620) throw new Error("Invalid sector model scale");
        if (decoded.format === "sector-motion-v2") {
            for (const tier of decoded.mapWidth===1620 ? [decoded.styles,decoded.styles1x] : [decoded.styles]) {
                for (const style of ["A", "B", "C"]) {
                    const indexes = tier?.[style];
                    if (!Array.isArray(indexes) || indexes.length !== 8 || indexes.some(name =>
                        typeof name !== "string" || !/^[a-f0-9]{64}\.gz$/.test(name))) throw new Error("Invalid motion index");
                }
            }
            const packed = standard && decoded.mapWidth===1620 ? {...decoded,styles:decoded.styles1x,mapWidth:1080} : decoded;
            // Front-pose artwork is trimmed from the original A view. The
            // lighter motion tier changes its own pixels, never those units.
            return {mapWidth:packed.mapWidth, standingMapWidth:decoded.mapWidth, banks:[], packed};
        }
        const model: SectorModel = decoded;
        for (const view of model.banks) for (const clip of Object.values(view)) {
            const filename = clip.url.split("/").pop();
            if (!filename || !/^[a-f0-9]{64}\.webp$/.test(filename)) throw new Error("Invalid sector model page");
            clip.url = folder + filename;
            clip.count = clip.origins.length;
        }
        return model;
    }).catch(error => { if (models.get(url) === request) models.delete(url); throw error; });
    models.set(url, request);
    while (models.size > MODEL_CACHE_LIMIT) models.delete(models.keys().next().value!);
    return request;
}
