import type { HomeSkill } from "../../../shared/residence";
import { loadSectorModel, sectorModelFolder } from "./sector-model-manifest";
import { readModelActionImage } from "./sector-model-action";
import { poses } from "./residence-scenes";

type Action = HomeSkill | "travel";
type Pages = Record<Action, string>;
export type CourtPage = { image: HTMLImageElement; tips?: [number, number][] };

function validPages(value: unknown): value is Pages {
    if (!value || typeof value !== "object") return false;
    const keys = ["travel", ...Object.keys(poses)];
    const pages = Object.values(value);
    return pages.length === keys.length && new Set(pages).size === keys.length
        && keys.every(key => Object.hasOwn(value, key))
        && pages.every(name => typeof name === "string" && /^[a-f0-9]{64}\.webp$/.test(name));
}

// A rod can be a little longer or shorter on each model. Locate its free end
// on the four line-free reaction poses in the court's 256px drawing space.
function rodTips(image: HTMLImageElement): [number, number][] | undefined {
    const scratch = document.createElement("canvas");
    scratch.width = 768;
    scratch.height = 192;
    const ctx = scratch.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(image, 0, -192);
    const { data } = ctx.getImageData(0, 0, 768, 192);
    const tips: [number, number][] = [];
    for (let column = 0; column < 4; column++) {
        let found = false;
        for (let x = 0; x < 96 && !found; x++) {
            for (let y = 0; y < 146; y++) {
                if (data[(y * 768 + column * 192 + x) * 4 + 3] < 128) continue;
                tips.push([x * 4 / 3, y * 4 / 3]);
                found = true;
                break;
            }
        }
        if (!found) return;
    }
    return tips;
}

async function readPage(folder: string, name: string, action: Action): Promise<CourtPage> {
    const image = await readModelActionImage(folder, name, action === "travel", "high");
    return { image, tips: action === "fishing" ? rodTips(image) : undefined };
}

/** Reuse the checked world manifest. Older models continue using the saved starter.
 * Only the travel page and the currently requested activity are needed to enter Home. */
export function courtModel(base: string, assetId: string, revision: string) {
    const folder = sectorModelFolder(base, "", assetId);
    const cache = new Map<Action, Promise<CourtPage | undefined>>();
    return (action: Action) => {
        const ready = cache.get(action);
        if (ready) return ready;
        const request = loadSectorModel(folder, revision, "high").then(model => {
            const home: unknown = model.packed && "home" in model.packed ? model.packed.home : null;
            return validPages(home) ? readPage(folder, home[action], action) : undefined;
        }).catch(() => {
            cache.delete(action);
            return undefined;
        });
        cache.set(action, request);
        return request;
    };
}
