import { tidalShore } from './coastal-shore-registration';

const terrain = '/sector-map/world-terrain/';

/** The two halves of the registration mask describe exposed stone and offshore
 * water. The actual brushwork comes from the full-resolution paintings. */
export function coastalShorePainter(material: (path: string) => HTMLImageElement | undefined) {
    let scratch: HTMLCanvasElement | undefined;
    const patterns = new Map<HTMLImageElement, CanvasPattern>();

    function paint(ctx: CanvasRenderingContext2D, left: number, top: number, right: number, bottom: number) {
        let visible = false;
        for (let y = Math.floor(top / 12) * 12; y < bottom; y += 12) {
            if (tidalShore.rows[y]?.some(x => x < right && x + 12 > left)) { visible = true; break; }
        }
        if (!visible) return;
        const mask = material(terrain + 'tidal-shore.webp');
        const stone = material(terrain + 'tidal-shelf.webp');
        const water = material(terrain + 'open-sea.webp');
        if (!mask?.complete || !mask.naturalWidth) return;
        scratch ??= document.createElement('canvas');
        if (scratch.width !== ctx.canvas.width || scratch.height !== ctx.canvas.height) {
            scratch.width = ctx.canvas.width;
            scratch.height = ctx.canvas.height;
        }
        const brush = scratch.getContext('2d')!;
        const half = mask.naturalHeight / 2;
        for (const [i, image] of [stone, water].entries()) {
            if (!image?.complete || !image.naturalWidth) continue;
            let pattern = patterns.get(image);
            if (!pattern) {
                pattern = brush.createPattern(image, 'repeat') ?? undefined;
                if (!pattern) continue;
                pattern.setTransform(new DOMMatrix().scale(1 / 64));
                patterns.set(image, pattern);
            }
            brush.resetTransform();
            brush.clearRect(0, 0, scratch.width, scratch.height);
            brush.setTransform(ctx.getTransform());
            brush.fillStyle = pattern;
            brush.fillRect(left, top, right - left, bottom - top);
            brush.globalCompositeOperation = 'destination-in';
            brush.drawImage(mask, 0, i * half, mask.naturalWidth, half,
                tidalShore.x, tidalShore.y, tidalShore.width, tidalShore.height);
            brush.globalCompositeOperation = 'source-over';
            ctx.save();
            ctx.resetTransform();
            ctx.drawImage(scratch, 0, 0);
            ctx.restore();
        }
    }
    return { paint, dispose() {
        if (scratch) scratch.width = scratch.height = 1;
        patterns.clear();
    } };
}
