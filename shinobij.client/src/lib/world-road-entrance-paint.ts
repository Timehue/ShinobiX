import { edgeTile, inward, mouthDepth, type RoadMouth } from './world-road-mouths';
import type { WorldChunk } from '../../../shared/continuous-world-space';

const smooth = (v: number) => { const t = Math.min(1, Math.max(0, v)); return t * t * (3 - 2 * t); };

/** Carry grit from the approach over the first paved stones. The original painting
 * stays visible between the deposits, and the deposit stops before a turn or obstacle. */
export function weatherRoadEntrances(ctx: CanvasRenderingContext2D, size: number, chunk: WorldChunk,
    mouths: readonly RoadMouth[], mask: readonly string[] | undefined, surface: CanvasPattern) {
    if (!mask || !mouths.length) return;
    const patch = document.createElement('canvas');
    const px = size / chunk.size;
    for (const mouth of mouths) {
        const [dx, dy] = inward[mouth.direction];
        const [col, row] = edgeTile(mouth.direction, (mouth.first + mouth.last) / 2, 0);
        const edgeX = chunk.x + col + .5 - dx * .5, edgeY = chunk.y + row + .5 - dy * .5;
        const depth = mouthDepth(mask, mouth);
        const spread = (mouth.last - mouth.first) / 2;
        const half = .82 + spread;
        const left = Math.min(edgeX, edgeX + dx * depth) - Math.abs(dy) * half;
        const top = Math.min(edgeY, edgeY + dy * depth) - Math.abs(dx) * half;
        const width = dx ? depth : 2 * half, height = dy ? depth : 2 * half;
        patch.width = Math.ceil(width * 54); patch.height = Math.ceil(height * 54);
        const layer = patch.getContext('2d')!;
        const sx = patch.width / width, sy = patch.height / height;
        layer.setTransform(sx, 0, 0, sy, -left * sx, -top * sy);
        layer.fillStyle = surface; layer.fillRect(left, top, width, height);
        const alpha = document.createElement('canvas');
        alpha.width = patch.width; alpha.height = patch.height;
        const m = alpha.getContext('2d')!;
        const coverage = m.createImageData(alpha.width, alpha.height);
        for (let y = 0; y < alpha.height; y++) for (let x = 0; x < alpha.width; x++) {
            const u = left + (x + .5) / sx - edgeX, v = top + (y + .5) / sy - edgeY;
            const along = u * dx + v * dy, across = v * dx - u * dy;
            const bank = spread + .69 + .07 * Math.sin(along * 3.4 + mouth.exits[0].tile) + .035 * Math.sin(across * 13 + along);
            coverage.data[(y * alpha.width + x) * 4 + 3] = 242 * smooth((bank - Math.abs(across)) / .26) * smooth(1 - along / depth);
        }
        m.putImageData(coverage, 0, 0);
        layer.setTransform(1, 0, 0, 1, 0, 0); layer.globalCompositeOperation = 'destination-in';
        layer.drawImage(alpha, 0, 0);
        ctx.drawImage(patch, (left - chunk.x) * px, (top - chunk.y) * px, width * px, height * px);
        alpha.width = alpha.height = 0;
    }
    patch.width = patch.height = 0;
}
