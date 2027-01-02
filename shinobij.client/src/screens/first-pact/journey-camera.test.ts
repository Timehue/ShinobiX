import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera, Vector3 } from 'three';
import { showdownFov } from '../../lib/showdown-camera';
import { journeyOrderCamera, journeyOrderLens, journeyRankSlot } from './journey-camera';

test('partners stand side by side in menu order and clear of the keeper’s call', () => {
    for (const [width, height, portraits, warning] of [
        [320,250,111,41], [360,282,87,41], [360,282,98,56], [390,372,93,43],
        [568,136,102,24], [667,169,83,24], [812,176,90,25], [768,480,96,43], [1366,420,104,41],
    ]) {
        const camera = new PerspectiveCamera(showdownFov(width / height), width / height, .1, 80);
        const lens = journeyOrderLens(width, height, portraits, warning);
        camera.position.set(...journeyOrderCamera);
        camera.lookAt(0,1,0);
        camera.zoom = lens.zoom;
        camera.setViewOffset(width,height,lens.offsetX,lens.offsetY,width,height);
        camera.updateMatrixWorld();
        const frame = width+'×'+height;
        const point = (side:'player'|'enemy', slot:number, elevation=0, depth=0) => {
            const [x,,z] = journeyRankSlot(slot,2,side);
            const p = new Vector3(x,elevation,z+depth).project(camera);
            return { x:(1+p.x)*width/2, y:(1-p.y)*height/2 };
        };
        const center = width/2 - lens.offsetX;
        const near = point('player',0);
        const far = point('enemy',0);
        assert.ok(near.x < far.x && far.x < center, 'blocked left target at '+frame);
        for (const slot of [0,1]) {
            const [x] = journeyRankSlot(slot,2,'player');
            assert.equal(x,journeyRankSlot(slot,2,'enemy')[0], 'diagonal sightline at '+frame);
            assert.ok(Math.abs(x) <= 4, 'partners too far apart at '+frame);
        }
        if (height > 250 || width < 550) assert.equal(center,width/2, 'off-centre camera at '+frame);
        for (const side of ['player','enemy'] as const) {
            const left = point(side,0);
            const right = point(side,1);
            assert.ok(Math.abs(left.x + right.x - 2*center)<.01, 'off-centre pair at '+frame);
            assert.ok(Math.abs(left.y-right.y)<.01, 'staggered pair at '+frame);
            assert.ok(right.x-left.x > Math.min(width,height)*.17, 'partners overlap at '+frame);
            assert.ok(left.x > .12*width && right.x < .88*width, 'edge clipping at '+frame);
            for (const index of [0,1]) {
                const head = point(side,index,3.1);
                const feet = point(side,index,0,1.5);
                assert.ok(feet.y < height-warning-5, 'ring behind the call at '+frame);
                assert.ok(head.y > portraits || (height < 250 && head.x > .4*width), 'hidden head at '+frame);
            }
        }
        const gap = point('player',0,3.1).y - point('enemy',0,0,1.5).y;
        assert.ok(gap > Math.min(width,height)*.065, 'no ground between the leads and rival rings at '+frame);
    }
});
