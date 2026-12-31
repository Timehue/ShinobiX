import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import revisions from '../../data/expedition-cast.json' with { type: 'json' };
import { guardianMasks } from '../../../../shared/party-guardian';
import { CATACOMBS_MOB_LOOKS } from '../../../../shared/catacombs-mobs';
import { alignStride, attention, facesRight, looking, nearbyFigure, planted, residentAttention, restClips, runningClips, stride, strideClips, twoViews } from './actor-motion';
import { faultEdges, groundInView, guardianFlank, lowerCaption } from './projection';

test('an actor watches the encounter in screen space, including a player coming up behind it', () => {
    const origin = 4 * 9 + 4;
    assert.deepEqual(attention(origin, -1, 9), {});
    assert.deepEqual(attention(origin, origin, 9), {});
    assert.deepEqual(attention(origin, origin - 9, 9), { lookRight: true, lookAway: true });
    assert.deepEqual(attention(origin, origin - 1, 9), { lookRight: false, lookAway: false });
    assert.deepEqual(attention(origin, origin - 10, 9), { lookRight: false, lookAway: true });
    for (let i = 0; i < 81; i++) {
        if (i === origin) continue;
        assert.equal(facesRight(origin, i, 9), attention(origin, i, 9).lookRight);
        assert.notEqual(facesRight(origin, i, 9), facesRight(i, origin, 9));
    }
});

test('residents keep their bearing until close, and a pursuit follows the actual target', () => {
    const home = 44;
    assert.deepEqual(residentAttention(home, 41, 10, false), { lookRight: false, lookAway: false });
    assert.deepEqual(residentAttention(home, 40, 10, false), {});
    assert.deepEqual(residentAttention(home, 40, 10, true), { lookRight: false, lookAway: false });
    assert.deepEqual(residentAttention(home, 4, 10, true), { lookRight: true, lookAway: true });
    assert.deepEqual(residentAttention(home, -1, 10, true), {});
    assert.deepEqual(residentAttention(home, home, 10, true), {});
});

test('the closest visible encounter gets attention and the rear approach frees the label', () => {
    const center = 5 * 11 + 5;
    assert.equal(nearbyFigure(center, 11, [center, -1, center + 5]), -1);
    assert.equal(nearbyFigure(center, 11, [center + 3, center - 1, center + 1]), center - 1);
    assert.equal(lowerCaption(center, center - 12, 11), true);
    assert.equal(lowerCaption(center, center - 1, 11), false);
    assert.equal(lowerCaption(center, center + 12, 11), false);
});

test('feet follow the distance walked, including reversals and a slow frame', () => {
    const attrs = new Set<string>();
    const root = {
        dataset: {} as Record<string, string>,
        toggleAttribute(name: string, value: boolean) {
            if (value) attrs.add(name); else attrs.delete(name);
        },
    } as unknown as HTMLElement;
    for (const held of [0, -1, NaN, Infinity]) assert.equal(stride(root, .4, 0, -1, held), .4);
    assert.equal(stride(null, .4, 0, 1, 1), .4);
    assert.deepEqual(root.dataset, {});
    let phase = stride(root, 0, 0, -1, .5);
    assert.equal(phase, .375);
    assert.equal(root.dataset.heading, 'right');
    assert.ok(attrs.has('data-ascending'));
    assert.equal(root.dataset.step, '1');
    phase = stride(root, phase, 0, 1, .5);
    assert.equal(phase, .75);
    assert.equal(root.dataset.heading, 'left');
    assert.ok(!attrs.has('data-ascending'));
    assert.equal(root.dataset.step, '3');
    assert.equal(stride(root, phase, 1, 0, 2), .25);
    assert.equal(root.dataset.step, '1');
    const oneStep = stride(root, 0, 1, 0, 1);
    let manySteps = 0;
    for (let i = 0; i < 16; i++) manySteps = stride(root, manySteps, 1, 0, 1 / 16);
    assert.equal(manySteps, oneStep);
});

test('a figure that stops keeps the view it walked in, in all four board directions', () => {
    const views = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([dx, dy]) => {
        const attrs = new Set<string>();
        const root = { dataset: {}, toggleAttribute(name: string, on: boolean) { if (on) attrs.add(name); } } as unknown as HTMLElement;
        stride(root, 0, dx, dy, 1);
        const view = looking(dx, dy);
        assert.deepEqual(view, { lookRight: root.dataset.heading === 'right', lookAway: attrs.has('data-ascending') });
        return JSON.stringify(view);
    });
    assert.equal(new Set(views).size, 4);
});

test('switching from a sprint to a walk between frames keeps the leading foot in the four-pose sheet', () => {
    const root = { dataset: {} } as HTMLElement;
    for (let i = 0; i < 8; ++i) {
        const phase = (i + .75) / 8;
        root.dataset.runner = 'true';
        alignStride(root, phase);
        assert.equal(root.dataset.step, String(i));
        delete root.dataset.runner;
        alignStride(root, phase);
        assert.equal(root.dataset.step, String(Math.floor(i / 2)));
    }
});

test('the player covers two tiles in eight poses, changing arms and planting each boot once around the corner', () => {
    const root = { dataset: { runner: 'true' }, toggleAttribute() {} } as unknown as HTMLElement;
    let phase = 0;
    const poses: string[] = [], contacts: string[] = [];
    for (let tick = 0; tick < 32; tick++) {
        const next = stride(root, phase, tick < 16 ? 1 : 0, tick < 16 ? 0 : 1, 1 / 16);
        const frame = root.dataset.step;
        assert.ok(frame);
        if (poses.at(-1) !== frame) poses.push(frame);
        if (planted(phase, next)) contacts.push(frame);
        assert.equal(root.dataset.heading, tick < 16 ? 'right' : 'left');
        phase = next;
    }
    assert.deepEqual(poses, ['0', '1', '2', '3', '4', '5', '6', '7', '0']);
    assert.deepEqual(contacts, ['1', '5']);
    assert.equal(planted(.99, .01), false);
    assert.equal(planted(.96, .21), true);
    assert.equal(planted(.3, .71), true);
    assert.equal(planted(0, .5), true);
});

test('a cropped fire seam gives no warning and a patrol can displace a guardian name', () => {
    const camera = { x: 50, y: 20, tile: 60, w: 320, h: 400 };
    assert.equal(groundInView(camera, 0, 11), true);
    assert.equal(groundInView(camera, 9, 11), false);
    assert.equal(groundInView({ ...camera, tile: 20 }, 9, 11), true);
    const boss = 60;
    assert.equal(lowerCaption(boss, boss - 1, 11, [{ tile: boss - 22 }]), true);
    assert.equal(lowerCaption(boss, boss + 11, 11, [{ tile: boss - 22 }]), false);
});

test('only a traveler behind the guardian moves to the clearer side of their tile', () => {
    const boss = 60;
    assert.equal(guardianFlank(boss - 11, boss, 11), 'right');
    assert.equal(guardianFlank(boss - 12, boss, 11), 'left');
    for (const tile of [boss, boss - 1, boss + 1, boss + 11, boss + 12, boss - 23]) {
        assert.equal(guardianFlank(tile, boss, 11), undefined);
    }
    assert.equal(guardianFlank(boss, -1, 11), undefined);
});

test('a fire seam joins neighbouring ground without wrapping across a row or an opening', () => {
    const line = new Map([4, 5, 6, 7, 15, 20, 25].map(i => [i, 0]));
    assert.deepEqual([4, 5, 6, 7, 15, 20, 25].map(i => faultEdges(line, i, 5)), ['', 'e', 'we', 'w', 's', 'ns', 'n']);
});

type Painting = { file: string; cell?: number; rows?: number; bytes: number; sha256: string; width?: number; height?: number };

// Inspect the exposed edge, where a rim would travel with the character.
// Fabric, insignia and other details inside the silhouette retain their colors.
function checkModelContour(data: Buffer, width: number, label: string) {
    let edge = 0, yellow = 0;
    for (let i = 4 * width; i < data.length - 4 * width; i += 4) {
        const alpha = data[i + 3]!;
        if (alpha < 32) continue;
        if (alpha >= 140 && data[i + 7]! >= 32 && data[i - 1]! >= 32
            && data[i + 4 * width + 3]! >= 32 && data[i - 4 * width + 3]! >= 32) continue;
        edge++;
        const r = data[i]!, g = data[i + 1]!, b = data[i + 2]!;
        if (r > 170 && g > 125 && g - b > 44 && r - b > 60) yellow++;
    }
    assert.ok(edge && yellow / edge < .01, label + ' has a yellow fringe');
}

test('the underground artwork matches its receipts and new characters have neutral contours', async () => {
    const files = new Set<string>();
    const base = new URL('../../../', import.meta.url);
    for (const set of ['underground-actors', 'hollow-depths', 'relic-wardens', 'rift-sentries', 'war-orders', 'catacombs-tablets', 'expedition-walk', 'coast-champions', 'coast-outposts', 'coast-reserves']) {
        const receipt = JSON.parse(readFileSync(new URL('art-source/' + set + '.json', base), 'utf8'));
        let bytes = 0, poses = 0;
        for (const item of receipt.files as Painting[]) {
            const { file, cell } = item;
            assert.match(file, /^shinobij\.client\/public\/underground\/(actors\/)?[a-z0-9-]+\.webp$/);
            assert.ok(!files.has(file), file);
            files.add(file);
            const body = readFileSync(new URL(file.slice('shinobij.client/'.length), base));
            assert.equal(body.length, item.bytes, file);
            assert.equal(createHash('sha256').update(body).digest('hex'), item.sha256, file);
            bytes += body.length;
            const { data, info } = await sharp(body).raw().toBuffer({ resolveWithObject: true });
            assert.equal(info.channels, 4, file);
            if (file.includes('/actors/')) {
                assert.ok(cell && item.rows, file);
                assert.equal(info.height, item.rows * cell, file);
                assert.equal(info.width % cell, 0, file);
                poses += item.rows * info.width / cell;
            } else {
                assert.equal(info.width, item.width ?? cell, file);
                assert.equal(info.height, item.height ?? cell, file);
            }
            // The original sheets use the live ink treatment, checked at
            // gameplay scale in the browser. Devices are scenery.
            const scenery = file.includes('/device-') || set === 'catacombs-tablets'
                || (set === 'war-orders' && !file.includes('/actors/'));
            if (set !== 'underground-actors' && !scenery) {
                checkModelContour(data, info.width, file);
            }
        }
        assert.equal(bytes, receipt.totalBytes, set);
        assert.equal(poses, receipt.poses, set);
    }
    for (const kind of restClips) {
        const prefix = 'shinobij.client/public/underground/actors/' + kind;
        assert.ok(files.has(prefix + '-idle-v1.webp'), kind);
        if (strideClips.has(kind)) assert.ok(files.has(prefix + '-step-v1.webp'), kind);
        if (runningClips.has(kind)) assert.ok(files.has(prefix + '-walk-v1.webp'), kind);
    }
});

test('the projected cast invalidates cached outfits whenever a pose strip changes', () => {
    const dir = new URL('../../../public/underground/actors/', import.meta.url);
    const keys = [...twoViews].filter(kind => kind !== 'war-courier').concat('bell-wraith', 'hollow-hound');
    assert.deepEqual(Object.keys(revisions).sort(), keys.sort());
    for (const [kind, revision] of Object.entries(revisions)) {
        const modes = runningClips.has(kind) ? ['idle', 'walk', 'step'] : strideClips.has(kind) ? ['idle', 'step'] : ['idle'];
        const digest = createHash('sha256');
        for (const mode of modes) digest.update(readFileSync(new URL(kind + '-' + mode + '-v1.webp', dir)));
        assert.equal(digest.digest('hex').slice(0, 16), revision, kind);
    }
});

test('the full roster has packed clips, with clear borders and a ground contact in each unique pose', async () => {
    for (const [, kind] of guardianMasks) assert.ok(restClips.has('catacombs-' + kind), kind);
    for (const actor of Object.values(CATACOMBS_MOB_LOOKS)) assert.ok(strideClips.has(actor.model), actor.model);
    const dir = new URL('../../../public/underground/actors/', import.meta.url);
    const files = new Set(readdirSync(dir).filter(file => file.endsWith('.webp')));
    const poses = new Set<string>();
    for (const kind of strideClips) assert.ok(restClips.has(kind), kind);
    for (const kind of restClips) {
        for (const mode of runningClips.has(kind) ? ['idle', 'walk', 'step'] : strideClips.has(kind) ? ['idle', 'step'] : ['idle']) {
            const file = kind + '-' + mode + '-v1.webp';
            assert.ok(files.delete(file), file);
            const { data, info } = await sharp(fileURLToPath(new URL(file, dir))).raw().toBuffer({ resolveWithObject: true });
            const size = info.width / (mode === 'step' && runningClips.has(kind) ? 8 : 4);
            assert.ok(Number.isInteger(size) && size >= 120, file);
            assert.equal(info.channels, 4, file);
            assert.equal(info.height, size * (twoViews.has(kind) ? 2 : 1), file);
            for (let y = 0; y < info.height; y += size) for (let x = 0; x < info.width; x += size) {
                const label = file + ' at ' + x + ',' + y;
                const hash = createHash('sha256');
                let contact = -1, edge = 0, area = 0;
                for (let row = 0; row < size; row++) {
                    const start = ((row + y) * info.width + x) * 4;
                    const pixels = data.subarray(start, start + size * 4);
                    hash.update(pixels);
                    for (let col = 0; col < size; col++) {
                        const alpha = pixels[col * 4 + 3]!;
                        if (!col || !row || col === size - 1 || row === size - 1) edge = Math.max(edge, alpha);
                        if (alpha > 63) { contact = row; area++; }
                    }
                }
                assert.ok(edge < 32, 'paint on the cut edge of ' + label);
                assert.ok(contact >= size - 6 && area > size * size * .18, 'floating or empty pose in ' + label);
                const digest = hash.digest('hex');
                assert.ok(!poses.has(digest), 'duplicate pose in ' + label);
                poses.add(digest);
            }
        }
    }
    assert.deepEqual([...files], []);
});
