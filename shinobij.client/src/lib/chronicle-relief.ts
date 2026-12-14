// Build a small volume map in the same coordinates as the visible paint.
// Distance to the cut edge gives the body its rounded cross-section. Fine
// surface detail remains in the full resolution colour texture.
export function roundedVolume(pixels: Uint8ClampedArray, w: number, h: number) {
  const data = new Uint8Array(w * h * 4);
  const distance = new Float32Array(w * h);
  const cap = Math.max(3, Math.min(w, h) * .19);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const alpha = pixels[i * 4 + 3] / 255;
    const d = alpha < .35 ? 0 : alpha < .78 ? alpha : cap;
    distance[i] = !x || !y ? Math.min(1, d) : Math.min(d,
      distance[i - 1] + 1, distance[i - w] + 1, distance[i - w - 1] + 1.414,
      x < w - 1 ? distance[i - w + 1] + 1.414 : 1);
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    distance[i] = x === w - 1 || y === h - 1 ? Math.min(1, distance[i]) : Math.min(distance[i],
      distance[i + 1] + 1, distance[i + w] + 1, distance[i + w + 1] + 1.414,
      x ? distance[i + w - 1] + 1.414 : 1);
  }
  const height = new Float32Array(w * h);
  // Smooth the central ridges before calculating normals. A narrow wing
  // stays much thinner than the torso but still has a lit leading edge.
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const d = (4 * distance[i] + distance[i - w] + distance[i + w] + distance[i - 1] + distance[i + 1]) / (8 * cap);
    if (distance[i]) height[i] = Math.sqrt(d * (2 - d));
  }
  const pack = (v: number) => Math.round(255 * Math.max(0, Math.min(1, v)));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const dx = ((x >= 2 ? height[i - 2] : 0) - (x + 2 < w ? height[i + 2] : 0)) * cap;
    const dy = ((y >= 2 ? height[i - 2 * w] : 0) - (y + 2 < h ? height[i + 2 * w] : 0)) * cap;
    const k = .5 / Math.sqrt(dx * dx + dy * dy + 20);
    data[i * 4] = pack(.5 + dx * k);
    data[i * 4 + 1] = pack(.5 + dy * k);
    data[i * 4 + 2] = pack(height[i]);
    data[i * 4 + 3] = 255;
  }
  return { w, h, data };
}

// Read the decoded local art once before the hold. A blocked canvas read
// leaves neutral normals and the joint depth fully functional.
export function portraitVolume(img: HTMLImageElement) {
  const scale = Math.min(1, 176 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  const w = canvas.width = Math.max(5, Math.round(img.naturalWidth * scale));
  const h = canvas.height = Math.max(5, Math.round(img.naturalHeight * scale));
  try {
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context) {
      context.drawImage(img, 0, 0, w, h);
      return roundedVolume(context.getImageData(0, 0, w, h).data, w, h);
    }
  } catch { /* Restricted readback. */ }
  return { w: 1, h: 1, data: new Uint8Array([128, 128, 110, 255]) };
}
