import type { JourneyArea, Tile } from '../../../../shared/first-pact-journey-world';
import { naturalPattern } from './journey-materials';

// Stamp these details into the cached terrain. Every patch uses the same world
// coordinates, so the stone joints and fence rails meet across patch boundaries.
export function paintPassageApproach(patch: HTMLCanvasElement, atlas: HTMLImageElement,
    area: JourneyArea, ox: number, oy: number, pixels: number) {
    const site = area.sites.find(s => s.workSide || s.style==='yard-gate');
    if (!site?.paint) return;
    const [x, y] = site.paint;
    if (ox > x + 4 || oy > y + 4 || ox + patch.width / pixels < x - 5 || oy + patch.height / pixels < y - 6) return;
    const c = patch.getContext('2d')!;
    const px = (dx: number) => (x + .5 + dx) * pixels;
    const py = (dy: number) => (y + .85 + dy) * pixels;
    c.save();
    c.setTransform(1, 0, 0, 1, -ox * pixels, -oy * pixels);
    function shape(points: Tile[], fill: string | CanvasPattern) {
        c.beginPath();
        c.moveTo(px(points[0][0]), py(points[0][1]));
        for (const [dx, dy] of points.slice(1)) c.lineTo(px(dx), py(dy));
        c.closePath();
        c.fillStyle = fill;
        c.fill();
    }
    if (site.passage === 'tile-hoist') {
        const stone = naturalPattern(c, atlas, 11, 4, 400);
        // Four low, split slabs follow the south-facing cut. The apron widens
        // at the bottom where the carrier turns onto the yard track.
        for (let step = 0; step < 4; step++) {
            const top = step * .47 - .24, bottom = top + .48;
            const left = -.73 - step * .09, right = .8 + step * .08;
            const joint = step % 2 ? .34 : -.23;
            for (const [start, end] of [[left, joint - .016], [joint + .016, right]]) {
                shape([[start+.06,top],[end-.04,top],[end,bottom-.15],[start,bottom-.10]], stone);
                shape([[start,bottom-.10],[end,bottom-.15],[end-.01,bottom],[start+.02,bottom+.035]], '#574b3d');
                shape([[start,bottom-.12],[end,bottom-.17],[end,bottom-.13],[start,bottom-.08]], '#c8b89b');
            }
        }
    } else if (site.passage === 'pear-gate') {
        const wood = naturalPattern(c, atlas, 3, 4, 400);
        // The gate is set into the corner of the growing plot. Keep both
        // wings behind its jambs and inside the planted side of the lane.
        const posts: Tile[] = [[-4.2,-.32],[-2.85,-.20],[-1.57,-.06]];
        const returnPosts: Tile[] = [[1.57,-.06],[2.04,-1.14],[1.98,-2.44],[1.94,-3.58]];
        for (const run of [posts, returnPosts]) {
            for (let i = 1; i < run.length; i++) {
                const [ax, ay] = run[i-1], [bx, by] = run[i];
                shape([[ax,ay],[bx,by],[bx+.26,by+.13],[ax+.26,ay+.13]], '#302b232d');
                for (const height of [.26,.60]) {
                    const corners: Tile[] = [[ax-.035,ay-height],[bx-.035,by-height],[bx+.05,by-height+.09],[ax+.05,ay-height+.09]];
                    shape(corners, wood);
                    shape([[ax+.05,ay-height+.09],[bx+.05,by-height+.09],[bx+.05,by-height+.13],[ax+.05,ay-height+.13]], '#4f412d');
                }
            }
            for (const [dx, dy] of run) {
                shape([[dx-.09,dy-.80],[dx+.06,dy-.83],[dx+.08,dy],[dx-.08,dy+.02]], wood);
                shape([[dx+.045,dy-.82],[dx+.09,dy-.78],[dx+.10,dy],[dx+.055,dy]], '#564733');
            }
        }
    }
    c.restore();
}
