import { Float32BufferAttribute, LatheGeometry, Vector2 } from 'three';

// The command lens can see above the roof on short screens. Keep the
// original panorama up through the stands, then spread the painted sky
// over the extra height. Each step samples one eighth of the same image.
export const ARENA_CEILING = 32;
export const arenaWallProfile = [-4.5, -1.875, .75, 3.375, 6, 8.625, 11.25, 16.25, ARENA_CEILING + .2]
    .map(y => new Vector2(19, y));

// Each step samples a band of the arena's own painted flagstones. Project
// in the floor plane so the texture meets itself at the back of the ring.
// Radius, height, fraction of painted radius, light at the ledge or seam.
const section = [
    [19.12, .96, .92, .35], [18.84, .96, .90, .92],
    [17.65, .96, .82, 1.06], [17.54, .95, .812, 1.62], [17.46, .87, .808, 1.15],
    [17.46, .64, .79, .30], [17.18, .64, .77, .86],
    [16.06, .64, .70, 1.12], [15.95, .63, .694, 1.76], [15.87, .55, .686, 1.20],
    [15.87, .32, .67, .32], [15.51, .32, .65, .89],
    [14.08, .32, .56, 1.08], [13.97, .31, .554, 1.78], [13.89, .23, .546, 1.20],
    [13.89, -.1, .52, .21],
];

export function createShowdownTerrace() {
    const ring = new LatheGeometry(section.map(([radius, y]) => new Vector2(radius, y)), 96);
    const { position, uv } = ring.attributes;
    const shades = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
        const [radius, , distance, light] = section[i % section.length];
        const scale = .5 * distance / radius;
        uv.setXY(i, .5 + position.getX(i) * scale, .5 - position.getZ(i) * scale);
        shades.fill(light, 3 * i, 3 * i + 3);
    }
    ring.setAttribute('color', new Float32BufferAttribute(shades, 3));
    return ring;
}
