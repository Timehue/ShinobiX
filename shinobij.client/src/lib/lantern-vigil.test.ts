import assert from 'node:assert/strict';
import test from 'node:test';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { isWalkableTile, walkPath } from '../../../shared/sector-walk-mask';
import { lanternVigil } from './lantern-vigil';

test('the rock banks occupy solid ground and leave the east road mouth and approaches clear', async () => {
    const pieces = lanternVigil.scenery.filter(p => p.source.includes('/roadside-banks.'));
    assert(pieces.length > 0);
    const asset = pieces[0]!.source.split('?')[0]!;
    const {data, info} = await sharp(resolve('shinobij.client/public', asset.slice(1))).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    const bankTiles = new Set([11,23,35,47,95,107,119,131, ...Array.from({length:12}, (_,x) => 132+x)]);
    for (let tile=0; tile<144; tile++) {
        const x=tile%12+.5, y=Math.floor(tile/12)+.5;
        const onRock = pieces.some(p => {
            assert.equal(p.source.split('?')[0], asset);
            const u=(x-p.x)/p.width+p.anchorX, v=(y-p.y)/p.height+p.anchorY;
            if (u<0 || u>=1 || v<0 || v>=1) return false;
            const [left,top,w,h]=p.crop!;
            return data[(Math.floor(top+v*h)*info.width+Math.floor(left+u*w))*4+3]! > 160;
        });
        assert.equal(onRock,bankTiles.has(tile), 'painted rock at tile '+tile);
        if (onRock) assert(!isWalkableTile(64,tile), 'walks into bank at '+tile);
    }
    for (const destination of [71,57,103]) assert(walkPath(64,60,destination), 'lost approach '+destination);
});
