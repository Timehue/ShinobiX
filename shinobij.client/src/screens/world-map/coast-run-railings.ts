import { ground, project } from '../../components/underground/projection';
import { col, row } from './coast-grid';
import type { CoastScene } from './coast-run-scene';
import type { Material } from './coast-run-art';

type Texture = (name: Material) => string | CanvasPattern;

/** Silhouette of the walking shelf. A wall faces the back of a yard, a
 * short rail runs along a drop. No crossbars through a station or exit. */
export function paintRailings(c: CanvasRenderingContext2D, scene: CoastScene, texture: Texture) {
    const { path, posts, art, road, expedition } = scene;
    const fortress = ['emptied-garrison', 'throne-of-exiles', 'shattered-standard'].includes(expedition);
    const cliff = art.verge === 'cliff' || art.path === 'boards';
    const ferry = art.verge === 'river';
    const oath = expedition === 'black-covenant';
    const segments: { x: number; y: number; side: boolean; stone: boolean; height: number; depth: number }[] = [];
    for (const t of path) {
        const x = col(t), y = row(t);
        for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) {
            if (road(x + dx, y + dy) || (y === 11 && dy === 1) || (y === 0 && dy === -1)) continue;
            const bx = x + .5 + dx * .48, by = y + .5 + dy * .48;
            if (posts.some(p => Math.hypot(bx - p.x, by - p.y) < 1.47)) continue;
            const back = dx + dy < 0;
            const stone = fortress || oath;
            if (!stone && !cliff && !(ferry && (art.path === 'boards' || y === 4 || y === 9))) continue;
            const side = !!dx;
            // Along interior corners, lower the parapet if a traversable
            // square could be hidden behind it.
            const tall = stone && back && !road(x + dx * 2, y + dy * 2);
            const height = tall ? .91 : stone ? .28 : back ? .54 : .35;
            segments.push({ x: side ? bx : x, y: side ? y : by, side, stone, height, depth: project(bx, by).y });
        }
    }
    // Each end post is painted by one segment. At a corner the higher
    // profile owns the post, so the stone cap has a continuous top.
    const uprights = new Map<number, { x: number; y: number; height: number; stone: boolean }>();
    for (const { x, y, side, stone, height } of segments.sort((a, b) => a.depth - b.depth)) {
        const at = project(x, y);
        c.save();
        c.transform(side ? ground[2] : ground[0], side ? ground[3] : ground[1], 0, 1, at.x, at.y);
        if (stone) {
            c.fillStyle = texture('brick');
            c.fillRect(-.01, -height, 1.02, height + .08);
            c.fillStyle = side ? '#14203444' : '#14162069';
            c.fillRect(-.01, -height, 1.02, height + .08);
            c.fillStyle = '#131e25';
            c.fillRect(0, -height, 1, .08);
            c.fillStyle = '#446064';
            c.fillRect(0, -height, 1, .016);
            if (height > .7) {
                c.fillStyle = texture('boards');
                c.fillRect(0, -.17, 1, .12);
                c.fillStyle = '#17151ead';
                c.fillRect(0, -.17, 1, .12);
            }
        } else {
            c.beginPath();
            c.moveTo(0, -height);
            c.quadraticCurveTo(.5, -height + .16, 1, -height);
            c.lineWidth = .053;
            c.strokeStyle = '#181522';
            c.stroke();
            c.translate(0, -.017);
            c.lineWidth = .019;
            c.strokeStyle = '#ae9378';
            c.stroke();
        }
        c.restore();
        if (stone) {
            c.save();
            c.transform(...ground, 0, -height);
            c.fillStyle = texture('pavers');
            c.beginPath();
            c.rect(x - (side ? .12 : 0), y - (side ? 0 : .12), side ? .24 : 1, side ? 1 : .24);
            c.fill();
            c.lineWidth = .016;
            c.strokeStyle = '#607982';
            c.stroke();
            c.restore();
        }
        for (const end of [0, 1]) {
            const u = x + (side ? 0 : end), v = y + (side ? end : 0);
            const id = Math.round(v) * 30 + Math.round(u);
            if ((uprights.get(id)?.height ?? 0) < height) uprights.set(id, { x: u, y: v, height, stone });
        }
    }
    for (const { x, y, height, stone } of uprights.values()) {
        const at = project(x, y), w = stone ? .23 : .108;
        const lit = height > .72 && (Math.round(x) + Math.round(y) * 2) % 3 === 0;
        c.save();
        c.translate(at.x, at.y - height - .12);
        c.fillStyle = texture(stone ? 'pavers' : 'boards');
        c.fillRect(-w / 2, 0, w, height + .17);
        c.fillStyle = '#09132288';
        c.fillRect(-w / 2, 0, w * .58, height + .17);
        c.fillStyle = stone ? '#283944' : '#332a27';
        c.fillRect(-w * .7, -.02, w * 1.4, .084);
        c.fillStyle = stone ? '#859ca0' : '#b39572';
        c.fillRect(-w * .7, -.03, w * 1.4, .021);
        if (lit) {
            const tint = oath ? '#38e2ff' : '#ff733d';
            const glow = c.createRadialGradient(0, 0, 0, 0, 0, .88);
            glow.addColorStop(0, tint + 'ae');
            glow.addColorStop(.22, tint + '58');
            glow.addColorStop(1, tint + '00');
            c.globalCompositeOperation = 'screen';
            c.fillStyle = glow;
            c.fillRect(-.9, -1, 1.8, 1.86);
            c.fillStyle = oath ? '#9ae8ff' : '#ffba94';
            c.fillRect(-.057, -.18, .114, .15);
            c.globalCompositeOperation = 'source-over';
            c.fillStyle = '#281f23';
            c.fillRect(-.084, -.2, .168, .034);
        }
        c.restore();
    }
}
