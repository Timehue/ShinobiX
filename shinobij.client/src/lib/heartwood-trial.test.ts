import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CONTINUOUS_WORLD_SPACE } from '../../../shared/continuous-world-layout';
import { buildWorldNavigation } from '../../../shared/continuous-world-navigation';
import { heartwoodPropAnchors, heartwoodToriiPosts } from './heartwood-prop-anchors';
import { heartwoodTrial } from './heartwood-trial';
import { HEARTWOOD } from './heartwood-trial-assets';
import { RESOURCE_NODES } from '../../../shared/resource-nodes';

test('Heartwood scenery leaves walkable cells and exits clear and follows the shrine placement plan', () => {
    const space = CONTINUOUS_WORLD_SPACE;
    const chunk = space.chunks.find(c => c.sector === HEARTWOOD)!;
    const { terrain, nodes } = buildWorldNavigation(space);
    const cell = (x: number, y: number) => Math.floor(x) + ',' + Math.floor(y);
    const walkable = new Set(nodes.map(n => cell(n.x, n.y)));
    const exits = new Set(space.roads.flatMap(r => [r.points[0]!, r.points.at(-1)!]).map(p => cell(p.x, p.y)));
    const seam = RESOURCE_NODES.find(n => n.sector === HEARTWOOD && n.activity === 'mining')!;
    type Art = keyof typeof heartwoodPropAnchors;
    const names = new Map<HTMLImageElement, Art>();
    const counts = new Map<Art, number>();
    const trial = heartwoodTrial(chunk, space.roads, terrain, url => {
        const name = url.split('/').at(-1)!.split('.')[0] as Art;
        assert.ok(Object.hasOwn(heartwoodPropAnchors, name), name);
        // A draw call includes the final rectangle. Its anchor reconstructs the
        // exact world foot independently of the source image's aspect ratio.
        const image = { naturalWidth: 128, naturalHeight: 128 } as HTMLImageElement;
        names.set(image, name);
        return image;
    });
    const recorder = {
        drawImage(image: HTMLImageElement, left: number, top: number, width: number, height: number) {
            const art = names.get(image)!;
            counts.set(art, (counts.get(art) ?? 0) + 1);
            const [anchorX, anchorY] = heartwoodPropAnchors[art];
            const feet = art === 'torii' ? heartwoodToriiPosts : [anchorX];
            for (const x of feet) {
                const at = cell(left + x * width, top + anchorY * height);
                assert(!walkable.has(at), art + ' stands on walkable ground at ' + at);
                assert(!exits.has(at), art + ' stands on an exit at ' + at);
                if(art==='rootbound-ledge') {
                    assert.equal(at,cell(chunk.x+seam.target%12,chunk.y+Math.floor(seam.target/12)));
                    assert(walkable.has(cell(chunk.x+seam.approach%12,chunk.y+Math.floor(seam.approach/12))));
                }
            }
        },
    } as CanvasRenderingContext2D;
    // The foreground pass draws only upright art. Include the outer forest
    // and use the same depth-sorted draw path that covers a passing player.
    trial.objects(recorder, chunk.x-18, chunk.y-18, chunk.x+30, chunk.y+30, -10000);
    for (const art of ['torii','shrine','watchhouse','sacred-cedar','rootbound-ledge'] as const) {
        assert.equal(counts.get(art), 1, art);
    }
    assert.equal(counts.get('lantern'), 4);
    const placed: ReadonlyMap<string, number> = counts;
    for (const art of ['guardian-standing','guardian-fallen','practice-target','iron-outcrop','shale','fallen-log']) {
        assert.equal(placed.has(art), false, art);
    }
    const next: string[]=[];
    const choose=(source:string)=>{if(!next.includes(source))next.push(source);return next.length<2;};
    trial.leadingArt(chunk.x-100,chunk.y,chunk.x-90,chunk.y+7,choose);
    assert.deepEqual(next,[],'distant cameras skip the grove');
    trial.leadingArt(chunk.x+2,chunk.y+2,chunk.x+9,chunk.y+9,choose);
    assert.equal(next.length,2,'the near-grove search stops as soon as the movement budget is spent');
});
