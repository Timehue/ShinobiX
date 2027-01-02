import { memo, useEffect, useRef } from 'react';
import { ground, project } from '../../components/underground/projection';
import { col, row } from './coast-grid';
import { groundArt, type Material } from './coast-run-art';
import type { CoastScene } from './coast-run-scene';
import { paintRailings } from './coast-run-railings';

const left = -9, top = -4, width = 23, height = 19;
const textures = '/coast/runs/ground-v1.webp';
const colors: Record<Material, string> = {
    pavers: '#5d6365', boards: '#655749', track: '#817364', river: '#174359', shingle: '#848683',
    moss: '#354b33', earth: '#675747', scree: '#69748a', snow: '#c3cfde', maples: '#593936',
    clay: '#834c3e', basalt: '#273344', roots: '#586459', jade: '#667275', cliff: '#3b495b', brick: '#303a41',
};

function paint(canvas: HTMLCanvasElement, scene: CoastScene, unit: number, image?: HTMLImageElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const scale = Math.max(16, Math.min(92, Math.round(unit * Math.min(1.8, devicePixelRatio || 1))));
    canvas.width = scale * width;
    canvas.height = scale * height;
    ctx.setTransform(scale, 0, 0, scale, -left * scale, -top * scale);
    const { path, posts, art, scenery, road } = scene;
    const river = art.verge === 'river';
    const ledge = art.verge === 'cliff';
    const planks = art.path === 'boards';
    const stone = ['jade', 'pavers', 'basalt', 'roots'].includes(art.path);
    const drop = ledge ? 1.18 : river ? .29 : .36;
    const tiles = new Map<Material, CanvasPattern>();
    const surfaces: HTMLCanvasElement[] = [];
    let textured = !!image && image.naturalWidth > 8 && image.naturalHeight > 8;
    const material = (name: Material) => {
        const cached = tiles.get(name);
        if (cached) return cached;
        if (!image || !textured) return colors[name];
        const square = image.naturalWidth / 4;
        const tile = document.createElement('canvas'), index = groundArt.indexOf(name);
        surfaces.push(tile);
        tile.width = tile.height = 2 * square;
        const tex = tile.getContext('2d');
        if (tex) {
            try {
                for (const i of [-1, 1]) for (const j of [-1, 1]) {
                    tex.setTransform(i, 0, 0, j, square, square);
                    tex.drawImage(image, index % 4 * square + 1, Math.floor(index / 4) * square + 1, square - 2, square - 2, 0, 0, square, square);
                }
                const pattern = ctx.createPattern(tile, 'repeat');
                if (pattern) {
                    const ratio = (name === 'boards' ? 2.4 : name === 'brick' ? 2 : name === 'shingle' ? 2.55 : 3.4) / square;
                    pattern.setTransform(new DOMMatrix().scale(ratio));
                    tiles.set(name, pattern);
                    return pattern;
                }
            } catch (error) {
                // WebKit can reject a temporary surface even after the atlas loaded.
                if (!(error instanceof DOMException && error.name === 'InvalidStateError')) throw error;
            }
        }
        textured = false;
        return colors[name];
    };
    // Soft shadows live on the ground. They stay in place when a sprite
    // turns or the player moves through foliage.
    const pool = (x: number, y: number, w: number, h: number, color: string) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(w, h);
        const light = ctx.createRadialGradient(0, 0, .01, 0, 0, 1);
        light.addColorStop(0, color);
        light.addColorStop(1, color.slice(0, 7) + '00');
        ctx.fillStyle = light;
        ctx.fillRect(-1, -1, 2, 2);
        ctx.restore();
    };
    const floor = new Path2D();
    const edges = new Path2D();
    const sides: { x: number; y: number; east: boolean }[] = [];
    for (const t of path) {
        const x = col(t), y = row(t);
        const radius = stone || planks ? .026 : .14;
        const n = !road(x, y - 1), s = !road(x, y + 1), w = !road(x - 1, y), e = !road(x + 1, y);
        floor.roundRect(x - .003, y - .003, 1.006, 1.006, [n && w ? radius : 0, n && e ? radius : 0, s && e ? radius : 0, s && w ? radius : 0]);
        if (w) { edges.moveTo(x, y + 1); edges.lineTo(x, y); }
        if (n) { edges.moveTo(x, y); edges.lineTo(x + 1, y); }
        if (e) { edges.moveTo(x + 1, y); edges.lineTo(x + 1, y + 1); }
        if (s) { edges.moveTo(x + 1, y + 1); edges.lineTo(x, y + 1); }
        if (e) sides.push({ x: x + 1, y, east: true });
        if (s) sides.push({ x, y: y + 1, east: false });
    }

    // Lower contour, riverbed and the dark base below the masonry.
    ctx.save();
    ctx.transform(...ground, 0, drop);
    // Banks are continuous. Only the walking shelf has a straight drop.
    ctx.fillStyle = material(art.verge);
    ctx.fillRect(-24, -24, 60, 60);
    ctx.fillStyle = ledge ? '#071522c2' : river ? '#03162734' : '#08172277';
    ctx.fillRect(-24, -24, 60, 60);
    ctx.shadowColor = '#010710ae';
    ctx.shadowBlur = scale * 1.08;
    ctx.shadowOffsetY = .44 * scale;
    ctx.fillStyle = '#101722';
    ctx.fill(floor);
    ctx.shadowColor = 'transparent';
    if (river) {
        // Broken highlights on the water, never over the actors.
        for (let i = 0; i < 285; i++) {
            const x = ((i * 733) % 1829) / 100 - 3, y = ((i * 463) % 2003) / 100 - 4;
            ctx.fillStyle = i % 3 ? '#97fdf32c' : '#e4fef749';
            ctx.fillRect(x, y, .12 + .03 * (i % 8), .014);
        }
    }
    ctx.strokeStyle = river ? '#b4f3ef52' : '#07141cc4';
    ctx.lineWidth = river ? .16 : .29;
    ctx.shadowColor = river ? '#54fff1' : '#050611';
    ctx.shadowBlur = scale * .25;
    ctx.stroke(edges);
    ctx.shadowColor = 'transparent';
    for (const p of posts) {
        if (!river && !ledge) continue;
        const dock = new Path2D();
        dock.roundRect(p.x - .6 * p.size, p.y - .47 * p.size - drop * .7, p.size * 1.18, p.size * .94, .18);
        ctx.save();
        ctx.translate(.04, .13);
        ctx.fillStyle = material('cliff');
        ctx.fill(dock);
        ctx.translate(-.04, -.13);
        ctx.fillStyle = material(river ? 'boards' : 'scree');
        ctx.fill(dock);
        ctx.strokeStyle = '#051520ad';
        ctx.lineWidth = .045;
        ctx.stroke(dock);
        ctx.restore();
    }
    ctx.restore();

    // Elevation is a pair of vertical faces in the camera basis. Draw far
    // faces first so narrow bridges have an unbroken near edge.
    sides.sort((a, b) => project(a.x, a.y).y - project(b.x, b.y).y);
    for (const side of sides) {
        const p = project(side.x, side.y), east = side.east;
        ctx.save();
        ctx.transform(east ? ground[2] : ground[0], east ? ground[3] : ground[1], 0, 1, p.x, p.y);
        ctx.fillStyle = material(ledge || river ? 'cliff' : planks ? 'boards' : 'brick');
        ctx.fillRect(-.008, -.01, 1.016, drop + .028);
        const shade = ctx.createLinearGradient(0, 0, 0, drop);
        shade.addColorStop(0, east ? '#06102388' : '#07142136');
        shade.addColorStop(1, '#060d1bcf');
        ctx.fillStyle = shade;
        ctx.fillRect(-.005, 0, 1.01, drop + .023);
        ctx.fillStyle = east ? '#92bcce57' : '#d6e3df6e';
        ctx.fillRect(.008, 0, .982, .019);
        ctx.restore();
    }

    ctx.save();
    ctx.transform(...ground, 0, 0);
    ctx.fillStyle = material(art.path);
    ctx.fill(floor);
    ctx.save();
    ctx.clip(floor);
    const sky = ctx.createLinearGradient(0, 0, 9, 13);
    sky.addColorStop(0, '#b2e6fc32');
    sky.addColorStop(.66, '#57647c0a');
    sky.addColorStop(1, '#08122556');
    ctx.fillStyle = sky;
    ctx.fillRect(-1, -1, 14, 14);
    // Occasional timber links on the crossing; a continuous stone path
    // on land. Narrow, exposed spans have heavier load-bearing rails.
    for (const t of path) {
        const x = col(t), y = row(t);
        if (river && !planks && (y === 4 || y === 9)) {
            ctx.fillStyle = material('boards');
            ctx.fillRect(x - .01, y, 1.02, 1);
        }
        if (planks || river || ledge) {
            for (const edge of [-1, 1]) {
                if (road(x + edge, y)) continue;
                const at = edge < 0 ? x : x + .92;
                ctx.fillStyle = planks ? '#261f22' : '#0c273160';
                ctx.fillRect(at, y, .08, 1.01);
                ctx.fillStyle = '#cff3f58c';
                ctx.fillRect(at + .012, y, .015, 1);
            }
        }
    }
    ctx.strokeStyle = '#08171e70';
    ctx.lineWidth = .09;
    ctx.stroke(edges);
    ctx.restore();
    ctx.strokeStyle = river ? '#9beaea96' : art.path === 'snow' ? '#e9ffffa8' : '#c9d7d661';
    ctx.lineWidth = .019;
    ctx.stroke(edges);
    for (const obj of [...scenery, ...posts]) {
        const d = obj.size;
        pool(obj.x + d * .15, obj.y + .13, d * .86, d * .58, '#030918cd');
    }
    ctx.restore();
    paintRailings(ctx, scene, material);
    // Contact and bounced light. These effects are beneath all characters.
    for (const obj of [...scenery, ...posts]) {
        const { x, y } = obj.at, s = obj.size;
        pool(x, y - .055, s * .57, s * .19, '#020718ee');
        if (obj.art === 'lantern' || obj.art === 'camp' || obj.art === 'shrine' || obj.art === 'basin') {
            ctx.globalCompositeOperation = 'screen';
            pool(x, y, 1.76, .8, obj.art === 'camp' ? '#fa805462' : '#65ece674');
            ctx.globalCompositeOperation = 'source-over';
        }
    }
    for (const surface of surfaces) surface.width = 0;
    return textured;
}

/** One static surface per floor at the current zoom. Moving, changing a
 * recommendation or polling the clock never rebuilds the texture atlas. */
export const CoastRunTerrain = memo(function CoastRunTerrain({ scene, tile }: { scene: CoastScene; tile: number }) {
    const ref = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const canvas = ref.current;
        if (!canvas) return;
        const image = new Image();
        delete canvas.dataset.paint;
        image.onload = () => { canvas.dataset.paint = paint(canvas, scene, tile, image) ? 'ready' : 'fallback'; };
        image.onerror = () => { paint(canvas, scene, tile); canvas.dataset.paint = 'fallback'; };
        image.src = textures;
        if (!image.complete) paint(canvas, scene, tile);
        return () => { image.onload = null; image.onerror = null; };
    }, [scene, tile]);
    return <canvas className="cr-ground" aria-hidden="true" ref={ref}
        style={{ left: left * tile, top: top * tile, width: width * tile, height: height * tile }} />;
});
