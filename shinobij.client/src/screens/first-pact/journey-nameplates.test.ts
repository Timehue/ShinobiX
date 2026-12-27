import { test } from 'node:test';
import assert from 'node:assert/strict';
import { journeyArea, journeyAreas, type Tile } from '../../../../shared/first-pact-journey-world';
import { facingFor, paintedNpcKind, paintedNpcModel } from '../../lib/painted-npc';
import { journeyFigure, paintFacingNpc } from './journey-figures';
import { doorTitle, measureNameplate, nameplateTarget, placeNameplate, siteSubject, type JourneyCaption } from './journey-nameplates';

test('standing figures face the same way as the fitted model, including mirrored views', () => {
    const directions: Tile[] = [[0,1],[1,1],[1,0],[1,-1],[0,-1],[-1,-1],[-1,0],[-1,1]];
    for (const kind of ['toma-reed', 'ember-fox'] as const) {
        const model = paintedNpcModel(kind);
        for (const [view, look] of directions.entries()) {
            assert.equal(facingFor(...look), view);
            const clip = model.banks[view].idle;
            let mirrored = false, drawn = false;
            const ctx = {
                save() {}, restore() {}, translate() {},
                scale(x: number) { mirrored = x < 0; },
                drawImage(_: unknown, x: number, y: number, w: number, h: number,
                    dx: number, dy: number, width: number, height: number) {
                    drawn = true;
                    assert.deepEqual([w, h], clip.cell);
                    assert.equal(x, (clip.firstCell ?? 0) % clip.cols * w);
                    assert.equal(y, Math.floor((clip.firstCell ?? 0) / clip.cols) * h);
                    assert.equal(mirrored, view > 4);
                    assert.deepEqual([dx, dy], clip.origins[0]);
                    assert.deepEqual([width, height], [w, h]);
                },
            } as unknown as CanvasRenderingContext2D;
            const image = { naturalWidth: clip.cols * 144 } as HTMLImageElement;
            paintFacingNpc(ctx, kind, look, 20, 50, 132, image);
            assert.ok(drawn);
        }
    }
});

test('every lookout has directional artwork and a cleared encounter loses its challenge styling', () => {
    const posts = [...journeyAreas()].flatMap(area => area.sites.filter(site => site.watch));
    assert.ok(posts.length > 0);
    for (const post of posts) {
        const kind = journeyFigure(post);
        assert.ok(kind && paintedNpcKind(kind), post.name);
        assert.equal(siteSubject(post, []).role, 'challenger');
        assert.equal(siteSubject(post, [post.encounter!]).role, 'resident');
    }
    const house = journeyArea('floodbell-rest')!;
    const role = (id: string) => siteSubject(house.sites.find(site => site.id === id)!, []).role;
    assert.equal(role('healer'), 'resident');
    assert.equal(role('bowls'), 'object');
    assert.equal(role('to-floodbell-town'), 'place');
});

test('a sign names the destination and keeps useful distinctions between different entrances', () => {
    const destination = journeyArea('siv-kitchen')!.name;
    const approach = (from: string) => journeyArea(from)!.sites.find(s => s.target?.area === 'siv-kitchen')!.name;
    assert.equal(doorTitle(approach('lanternwood-town'), destination), 'Siv’s kitchen');
    assert.equal(doorTitle(approach('lanternwood-road'), destination), 'Knock at Siv’s back door');
    assert.equal(doorTitle('Return to Lowbank', 'Lowbank'), 'Lowbank');
    assert.equal(doorTitle('Take the mail boat to Lowbank', 'Lowbank'), 'Take the mail boat to Lowbank');
});

const base: JourneyCaption = {role: 'challenger', text: 'Tovin', x: 120, y: 84, distance: 0};
const type = {challenger:'display', wildlife:'wild', traveler:'peer', detail:'detail'} as Parameters<typeof measureNameplate>[1];
const ctx = {font:'', measureText(text: string) {return {width: text.length * 7};}} as unknown as CanvasRenderingContext2D;

test('statuses share a compact line with their name, while the touch area stays generous', () => {
    const name = measureNameplate(ctx, type, base, 320);
    assert.equal(name.detail, '');
    const busy = measureNameplate(ctx, type, {...base, role: 'traveler', busy: true}, 320);
    assert.equal(busy.detail, 'Busy');
    const wild = measureNameplate(ctx, type, {...base, text:'A', role: 'wildlife', rare:true, alert:true}, 320);
    assert.equal(wild.detail, 'Rare · On guard');
    assert.ok(wild.width >= wild.detail.length * 7 + 7 + wild.padding * 2);
    const bounds = (plate: typeof name) => placeNameplate(base, plate, [], 320, 200, 32, 60)!;
    assert.equal(bounds(name).bottom, bounds(wild).bottom);
    assert.equal(bounds(busy).top, bounds(name).top);
    assert.equal(name.height, 12);
    assert.equal(name.width, 40);
    const tap = nameplateTarget(bounds(name));
    assert.ok(tap.bottom - tap.top >= 26);
    assert.ok(tap.right - tap.left >= 50);
    assert.ok(tap.left < bounds(name).left && tap.right > bounds(name).right);
});

test('labels stay inside narrow fields and clear nearby names and portraits', () => {
    const first = placeNameplate(base, {width:100,height:12}, [], 240, 200, 32, 60)!;
    const body = {left:98, right:142, top:99, bottom:160};
    const second = placeNameplate(base, {width:130,height:12}, [first, body], 240, 200, 32, 60)!;
    assert.ok(second.bottom < first.top);
    const long = measureNameplate(ctx, type, {...base, text:'A'.repeat(75)}, 240);
    const edge = placeNameplate({...base, x:235, y:8},long,[],240,200,32,60)!;
    assert.equal(edge.right,238);
    assert.equal(edge.left,2);
    assert.ok(edge.top >= 0);
    assert.equal(placeNameplate({...base,x:-150},long,[],240,200,32,60),undefined);
});
