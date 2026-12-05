/** The west road at Ashbrook Hills crosses a dry seasonal drainage bed. */
export function ashbrookCrossing(landscape: HTMLImageElement, bridge: HTMLImageElement) {
    const patch = document.createElement('canvas');
    patch.width = 160; patch.height = 224;
    const ctx = patch.getContext('2d')!;
    const cell = landscape.naturalWidth / 12;
    // Carry the hillside's gravel up to the deck across the walkable west bank.
    ctx.globalAlpha = .46;
    ctx.drawImage(landscape, 0, 6.5 * cell, 1.24 * cell, 2.3 * cell, 48, 16, 66, 205);
    ctx.globalAlpha = 1;
    const edge = ctx.createRadialGradient(79, 112, 46, 79, 112, 112);
    edge.addColorStop(0, '#fff'); edge.addColorStop(1, '#fff0');
    ctx.globalCompositeOperation = 'destination-in'; ctx.fillStyle = edge; ctx.fillRect(0, 0, 160, 224);
    const banks = ctx.createLinearGradient(36, 0, 128, 0);
    banks.addColorStop(0, '#fff0'); banks.addColorStop(.16, '#fff'); banks.addColorStop(.72, '#fff'); banks.addColorStop(1, '#fff0');
    ctx.fillStyle = banks; ctx.fillRect(0, 0, 160, 224);
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(bridge, 4, 15, 152, 76);
    return patch;
}

/** The live painting can add a lamp, an awning, a delivery or a restoration to the old landscape.
 * Keep those changed pixels, including the soft shadows at their edges, over the new terrain. */
export function landscapeMask(difference: Uint8ClampedArray, size: number) {
    const mask = new Uint8ClampedArray(difference.length);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        let delta = 0;
        for (let yy = Math.max(0, y - 1); yy <= Math.min(size - 1, y + 1); yy++) {
            for (let xx = Math.max(0, x - 1); xx <= Math.min(size - 1, x + 1); xx++) {
                const k = (yy * size + xx) * 4;
                delta = Math.max(delta, difference[k], difference[k + 1], difference[k + 2]);
            }
        }
        const mix = Math.min(1, Math.max(0, (delta - 3) / 15));
        mask[(y * size + x) * 4 + 3] = 255 * (1 - mix * mix * (3 - 2 * mix));
    }
    return mask;
}

export function paintLiveLandscape(ctx: CanvasRenderingContext2D, size: number, phase: HTMLImageElement,
    original: HTMLImageElement, landscape: HTMLImageElement) {
    const mask = document.createElement('canvas');
    const samples = mask.width = mask.height = 120;
    const pixels = mask.getContext('2d', { willReadFrequently: true })!;
    pixels.drawImage(original, 0, 0, samples, samples);
    pixels.globalCompositeOperation = 'difference';
    pixels.drawImage(phase, 0, 0, samples, samples);
    const differences = pixels.getImageData(0, 0, samples, samples);
    differences.data.set(landscapeMask(differences.data, samples));
    pixels.putImageData(differences, 0, 0);

    const overlay = document.createElement('canvas');
    overlay.width = overlay.height = Math.min(size, landscape.naturalWidth);
    const layer = overlay.getContext('2d')!;
    layer.drawImage(landscape, 0, 0, overlay.width, overlay.height);
    layer.globalCompositeOperation = 'destination-in';
    layer.drawImage(mask, 0, 0, overlay.width, overlay.height);
    ctx.drawImage(overlay, 0, 0, size, size);
    overlay.width = overlay.height = mask.width = mask.height = 0;
}
