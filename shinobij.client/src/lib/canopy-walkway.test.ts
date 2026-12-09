import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { canopyHeights } from './canopy-heights';
import type { Scenery } from './painted-districts';

async function paintedAt(piece:Scenery) {
    const file = fileURLToPath(new URL('../../public'+piece.source.split('?')[0], import.meta.url));
    const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    const [sx, sy, sw, sh] = piece.crop ?? [0,0,info.width,info.height];
    return (x:number, y:number) => {
        const u = piece.anchorX + (x-piece.x)/piece.width;
        const v = piece.anchorY + (y-piece.y)/piece.height;
        if (u<0 || u>=1 || v<0 || v>=1) return false;
        return data[4*((sy+Math.floor(v*sh))*info.width + sx+Math.floor(u*sw))+3]! >= 128;
    };
}

test('Both ends of the high Canopy walk physically connect to painted supports', async () => {
    const pieces = canopyHeights.scenery;
    const walk = pieces.find(p => p.source.includes('/rope-walk-'))!;
    const deck = pieces.find(p => p.source.includes('/guard-platform-') && p.crop?.[1] === 0)!;
    const cedar = pieces.find(p => p.source.includes('/vault-cedar-'))!;
    const onWalk = await paintedAt(walk);
    for (const [support, left, right] of [[deck,7.45,7.95],[cedar,11.22,11.55]] as const) {
        const onSupport = await paintedAt(support);
        let connected = 0;
        // Inspect the elevated joint at native drawing scale, independent of the foot-sorting coordinate.
        for (let x=left; x<right; x+=1/52) {
            for (let y=4.85; y<6.8; y+=1/52) {
                if (onWalk(x,y) && onSupport(x,y)) connected++;
            }
        }
        assert(connected>30,'a walkway end fails to meet '+support.source);
    }
});
