import type { VillageOutfit, VillageStrip } from '../../../prototypes/frostfang/atlas/game.js';
import { getSprintStyle, type PlayerModel } from './player-model';
import { loadSectorModel, sectorModelFolder, sectorModelHeight, sectorPoseSize, selectSectorGaits } from './sector-model-manifest';
import { prefersStandardSectorSprites } from './sector-model-tier';
import type { SpriteClip } from './sector-pose-delivery';

// Keep the fitted model's authored origin for every pose. The crop can be
// wider on a side view or taller from behind. Neither changes the actor's
// scale or the point where the supporting foot meets the floor.
function strip(clip: SpriteClip, source: CanvasImageSource, samples: number, pixels: number, poseSize: number): VillageStrip {
    const [w, h] = clip.cell;
    const count = Math.min(samples, clip.count);
    const scale = Math.min(1, Math.sqrt(pixels / (w * h)), 144 / Math.max(w, h));
    const width = Math.max(1, Math.floor(w * scale)), height = Math.max(1, Math.floor(h * scale));
    const image = document.createElement('canvas');
    image.width = count * width;
    image.height = height;
    const pen = image.getContext('2d');
    if (!pen) throw new Error('Player poses unavailable');
    const origins = [], times = [];
    for (let i = 0; i < count; i++) {
        const frame = Math.floor(i * clip.count / count);
        const cell = (clip.firstCell ?? 0) + frame;
        pen.drawImage(source, (cell % clip.cols) * w, Math.floor(cell / clip.cols) * h, w, h,
            i * width, 0, width, height);
        origins.push(clip.origins[frame]);
        if (clip.times) times.push(clip.times[frame]);
    }
    if (pen.isContextLost?.()) throw new Error('Player surface lost');
    return { image, cell: clip.cell, count, poseSize, origins, times: times.length ? times : undefined, period: clip.period };
}

// A quick visit to a service should not change the player's clothes on the
// way back. Retain just the last complete set, keyed to the exact appearance.
let returning: { key: string; outfit: VillageOutfit; timeout: number } | undefined;
function discard() {
    if (!returning) return;
    clearTimeout(returning.timeout);
    document.removeEventListener('visibilitychange', discard);
    window.removeEventListener('pagehide', discard);
    returning = undefined;
}

export async function villageOutfit(base: string, equipped: PlayerModel, signal: AbortSignal, lite: boolean) {
    signal.throwIfAborted();
    const style = getSprintStyle();
    const folder = sectorModelFolder(base, '', equipped.assetId);
    const light = lite || prefersStandardSectorSprites();
    const key = [folder, equipped.version, style, light].join('|');
    let outfit = returning?.key === key ? returning.outfit : undefined;
    discard();
    if (!outfit) {
        const [model, delivery] = await Promise.all([
            loadSectorModel(folder, equipped.version), import('./sector-pose-delivery'),
        ]);
        signal.throwIfAborted();
        if (!model.packed) return;
        delivery.startPoseDecoders();
        const directions = model.packed.styles[style];
        const views = await Promise.all(directions.map(async name =>
            selectSectorGaits(await delivery.loadFacing(folder, name, 0), style, true)));
        // The shared packed manifest starts with no headings. Use our
        // decoded views for the same planted-foot sizing as sector travel.
        const fitted = { ...model, banks: views };
        // 8 directions x (4 + 24 + 18) samples. Keep the compact strips
        // below 4/8 MiB. Release each full sector page as soon as it is used.
        const pixels = light ? 2700 : 5400;
        const banks: VillageOutfit['banks'] = [];
        let next = 0, failed = false;
        async function prepare() {
            while (!failed && next < views.length) {
                const face = next++;
                const bank = views[face];
                const read = async (gait: 'idle' | 'walk' | 'run', samples: number) => {
                    const clip = bank[gait];
                    signal.throwIfAborted();
                    if (failed || !clip?.page) throw new Error('Incomplete player movement');
                    const page = await delivery.loadPackedImage(folder, clip.page, 0, model.mapWidth);
                    try {
                        signal.throwIfAborted();
                        return strip(clip, page.image, samples, pixels, sectorPoseSize(fitted, face, gait));
                    } finally { page.release(); }
                };
                banks[face] = {
                    idle: await read('idle', 4),
                    walk: await read('walk', 24),
                    run: await read('run', 18),
                };
            }
        }
        // At most four requests overlap the two decoder lanes. Turning
        // and moving never start a fetch or wait on decompression.
        try { await Promise.all(Array.from({ length: light ? 2 : 4 }, prepare)); }
        catch { failed = true; return; }
        signal.throwIfAborted();
        outfit = { banks, height: model.mapWidth * sectorModelHeight(fitted, views[0]) };
    }
    const ready = outfit;
    signal.addEventListener('abort', () => {
        if (document.hidden) return;
        discard();
        returning = { key, outfit: ready, timeout: window.setTimeout(discard, light ? 10_000 : 20_000) };
        document.addEventListener('visibilitychange', discard);
        window.addEventListener('pagehide', discard);
    }, { once: true });
    return ready;
}
