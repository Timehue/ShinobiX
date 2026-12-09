import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { SECTOR_PLACES, sectorArtKey } from '../../../shared/sector-geo';
import { HEARTWOOD } from './heartwood-trial-assets';
import { districtPaintings } from './painted-districts';
import { boardImageFallback, hasPaintedBoardStates, originalFloorThumb, paintedBoardPreview, recoverBoardImage, sectorFloorImage, sectorFloorThumb } from './sector-floor-layout';
import retired from '../../scripts/retired-sector-art.json';
import manifest from '../data/painted-sector-previews.json';
import { liveLandscapeSource } from './world-floor-warm';

const painted = new Set([HEARTWOOD, ...districtPaintings.map(p => p.sector)]);
const publicFile = (url: string) => new URL('../../public/' + url.split('?')[0]!.slice(1), import.meta.url);

test('each playable painting has one versioned, game-sized board shared by the inspector and field orders', async () => {
    assert.deepEqual(new Set(Object.keys(manifest.versions).map(Number)), painted);
    for (const id of painted) {
        const preview = paintedBoardPreview(id)!;
        assert.equal(sectorFloorImage(id), preview);
        assert.equal(sectorFloorThumb(id), preview);
        const bytes = readFileSync(publicFile(preview));
        const digest = createHash('sha256').update(bytes).digest('hex').slice(0, 8);
        assert.equal(preview, '/sector-map/previews/p' + id + '.webp?v=' + digest);
        const {width, height, format} = await sharp(bytes).metadata();
        assert.deepEqual([width, height, format], [480, 480, 'webp']);
    }
});

test('old boards retire only when every supported sector using their art key has a replacement', () => {
    const ids = new Set([...SECTOR_PLACES.map(place => place.id), 0, 99]);
    const stillNeeded = new Set([...ids].filter(id => !painted.has(id)).map(sectorArtKey));
    const retiredBoards = new Set(retired.filter(file => /^sector-map\/s\d+\.webp$/.test(file)));
    const expected = new Set([...painted].map(sectorArtKey).filter(key => !stillNeeded.has(key)).map(key => 'sector-map/s' + key + '.webp'));
    assert.deepEqual(retiredBoards, expected);
    const neededThumbs = new Set([...ids].filter(id => !painted.has(id) || liveLandscapeSource(id)).map(originalFloorThumb));
    for (const id of ids) {
        const thumb = originalFloorThumb(id);
        if (thumb) assert.equal(retired.includes(thumb.slice(1)), !neededThumbs.has(thumb), thumb);
    }
    for (const id of ids) {
        if (painted.has(id)) continue;
        const board = sectorFloorImage(id);
        assert.equal(board.split('?')[0], '/sector-map/s' + sectorArtKey(id) + '.webp');
        assert.equal(paintedBoardPreview(id), undefined);
        assert.equal(sectorFloorThumb(id), originalFloorThumb(id));
    }
    for (const painting of districtPaintings) {
        assert.equal(hasPaintedBoardStates(painting.sector), painting.scenery.some(p => p.restoration || p.workState));
    }
});

test('a missing board drops its responsive candidates and uses the small fallback once', async () => {
    let src = 'broken.webp', assigned = 0;
    const removed: string[] = [];
    const image = {
        removeAttribute: (name: string) => removed.push(name),
        getAttribute: () => src,
        set src(value: string) { assigned++; src = value; },
    } as unknown as HTMLImageElement;
    recoverBoardImage(image);
    recoverBoardImage(image);
    assert.deepEqual(removed, ['srcset', 'srcset']);
    assert.equal(src, boardImageFallback);
    assert.equal(assigned, 1);
    assert.equal((await sharp(readFileSync(publicFile(src))).metadata()).width, 128);
});
