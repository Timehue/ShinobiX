export type MistView = 'ridge' | 'panorama' | 'portrait' | 'moonshadow';

// A periodic noise field gives the wind an unlimited run without seams. Cache
// the six scales of detail once, then sample between cells as the air moves.
let field: Float32Array | undefined;
function mistNoise() {
    if (field) return field;
    const table = new Float32Array(256 * 256);
    let seed = 74387;
    let weight = 1;
    for (let pitch = 64; pitch >= 2; pitch /= 2) {
        const cells = 256 / pitch;
        const grid = new Float32Array(cells * cells);
        for (let i = 0; i < grid.length; i++) {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            grid[i] = seed / 2147483648 - 1;
        }
        for (let y = 0, index = 0; y < 256; y++) {
            const top = Math.floor(y / pitch) * cells;
            const bottom = (top + cells) % grid.length;
            const v = smooth((y % pitch) / pitch);
            for (let x = 0; x < 256; x++) {
                const left = Math.floor(x / pitch), right = (left + 1) % cells;
                const u = smooth((x % pitch) / pitch);
                const a = grid[top + left] * (1 - u) + grid[top + right] * u;
                const b = grid[bottom + left] * (1 - u) + grid[bottom + right] * u;
                table[index++] += (a + (b - a) * v) * weight;
            }
        }
        weight *= .58;
    }
    field = table;
    return table;
}

function sample(table: Float32Array, x: number, y: number) {
    const i = Math.floor(x), j = Math.floor(y);
    const left = i & 255, right = (i + 1) & 255;
    const top = (j & 255) << 8, bottom = ((j + 1) & 255) << 8;
    const u = x - i, v = y - j;
    const a = table[top + left] * (1 - u) + table[top + right] * u;
    const b = table[bottom + left] * (1 - u) + table[bottom + right] * u;
    return a + (b - a) * v;
}

function smooth(x: number) {
    return x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
}

// The air pools at the base of each ridge. These are coordinates on the
// paintings, independent of the render resolution and the browser zoom.
function bank(view: MistView, x: number, y: number, aspect: number) {
    if (view === 'moonshadow') {
        const gate = smooth(1 - Math.abs(y - .39 + .12 * x) / .24);
        const path = smooth(1 - Math.abs(y - .61 - .12 * x) / .33);
        return (.71 * gate + path) * (.7 + .3 * smooth(Math.abs(x - .5) * 4));
    }
    if (view === 'portrait') {
        const hills = smooth(1 - Math.abs(y - .62 + .09 * x) / .26);
        const roof = smooth(1 - Math.abs(y - .94 + .13 * x) / .24);
        return hills * (.32 + .6 * smooth(Math.abs(x - .5) * 3)) + roof;
    }
    const wide = view === 'panorama';
    const near = smooth(1 - Math.abs(y - 1.12 + .4 * x) / .34);
    const valley = smooth(1 - Math.abs(y - .91 + .78 * x) / .39);
    const trees = wide ? smooth(1 - Math.abs(y - .42 - 1.2 * x) / .36) * smooth((.28 - x) * 7) : 0;
    const copy = smooth((x - (wide ? .398 : .35)) * 6);
    // Project through the same cover crop as the painting. A shallow clearing
    // follows both silhouettes when a shorter viewport crops the sky.
    const ratio = wide ? 3 : 16 / 9;
    const anchorX = wide ? .55 : .62, anchorY = wide ? .31 : .5;
    const u = anchorX + (x - anchorX) * Math.min(1, aspect / ratio);
    const v = anchorY + (y - anchorY) * Math.min(1, ratio / aspect);
    const runner = ((u - (wide ? .743 : .895)) / .118) ** 2 + ((v - .268) / .257) ** 2;
    const wolf = ((u - (wide ? .775 : .945)) / .082) ** 2 + ((v - .554) / .11) ** 2;
    return Math.min(1, trees + (near + valley) * copy) * (.08 + .92 * smooth(Math.min(runner, wolf)));
}

/** Density and lighting for a single scene. Rebuild only when the canvas changes size. */
export function valleyMist(view: MistView, width: number, height: number) {
    const noise = mistNoise();
    const moon = view === 'moonshadow';
    const portrait = view === 'portrait';
    const coverage = new Float32Array(width * height);
    const scale = Math.min(490 / width, 212 / height);
    for (let j = 0; j < height; j++) {
        for (let i = 0; i < width; i++) {
            coverage[j * width + i] = bank(view, i / width, j / height, width / height);
        }
    }

    return (pixels: Uint8ClampedArray, seconds: number) => {
        const time = seconds * (moon ? .8 : 1);
        for (let row = 0, index = 0; row < height; row++) {
            // Vary the wind by height, keeping shear bounded even when the
            // page stays open for hours. Gusts travel down the mountainside.
            const depth = row / height;
            const y = row * scale * 1.85;
            const wind = time * 5.8 + 9 * Math.sin(time * .24 - depth * 3.8);
            const shade = moon ? 132 : 50 + 70 * smooth((depth - .2) * 1.8);
            for (let col = 0; col < width; col++, index++) {
                const amount = coverage[index];
                if (!amount) continue;
                const x = col * scale;
                const roll = sample(noise, x * .72 - wind * .5, y * .72 + time * 2.1);
                const lift = sample(noise, x * .94 - wind + 103, y * .94 - time * 1.1 + 37);
                const u = x - wind + lift * 17;
                const v = y + roll * 23 + time * 2;
                const cloud = sample(noise, u + 71, v + 128);
                const wisp = sample(noise, u * 2.14 - time * 2, v * 2.14 + time * 3.1);
                const density = smooth(.55 + .43 * cloud + .22 * lift + .23 * wisp);
                const light = shade + 69 * roll + 49 * wisp + 25 * density;
                const offset = index * 4;
                pixels[offset] = light;
                pixels[offset + 1] = light + (moon ? 18 : 2);
                pixels[offset + 2] = light + (moon ? 20 : 5);
                pixels[offset + 3] = amount * (15 + density * (moon ? 145 : portrait ? 158 : 180));
            }
        }
    };
}
