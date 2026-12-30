import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildingsInSector} from '../../../shared/sector-buildings';
import {districtPaintings} from './painted-districts';
import {sectorFloorLayout} from './sector-floor-layout';
import {paintedPlaceRoofs} from './painted-place-roofs';
import {placeRoofLabels} from './painted-place-labels';

const view = {x: 0, y: 0, width: 368, height: 368};
const place = {id: 'welcome', center: 100, roof: 66, base: 150, buildingWidth: 94, width: 100, height: 20};

test('the roof carries one centred plate with a three-pixel gap at either height', () => {
    for (const height of [14, 30]) {
        const box = placeRoofLabels([{...place, height}], view, []).get(place.id)!;
        assert.equal(box.x + box.width / 2, place.center);
        assert.equal(box.y + box.height + 3, place.roof);
    }
});
test('a lower building uses its own footing when two roof plates would overlap', () => {
    const lower = {...place, id: 'workshop', center: 107, roof: 73, base: 161};
    const boxes = placeRoofLabels([lower, place], view, []);
    assert.equal(boxes.get(place.id)?.y, 43);
    assert.equal(boxes.get(lower.id)?.y, 164);
});
test('a doorstep and the actual phone viewport bound the name even near the map edge', () => {
    const door = {x: 4, y: 40, width: 45, height: 45};
    const label = placeRoofLabels([{...place, center: 7}], view, [door]).get(place.id)!;
    assert.equal(label.x, 0);
    assert.equal(label.y, 153);
    assert.ok(label.y > door.y + door.height);
    assert.equal(placeRoofLabels([{...place, center: -300}], view, []).size, 0);
});
test('a tall village gate keeps its name over the arch when the roof leaves the view', () => {
    const gate = {...place, roof: -40, base: 220, lintel: 115};
    const label = placeRoofLabels([gate], view, []).get(gate.id)!;
    assert.equal(label.x + label.width / 2, gate.center);
    assert.equal(label.y + label.height + 3, gate.lintel);
});
test('the kitchen name stays at its roof when the phone clips the ridge', () => {
    const kitchen = {...place, id: 'lower-road-kitchen', center: 335, roof: 9, base: 102};
    const box = placeRoofLabels([kitchen], view, []).get(kitchen.id)!;
    assert.equal(box.y, view.y);
    assert.ok(box.x <= kitchen.center && box.x + box.width >= kitchen.center);
    assert.equal(placeRoofLabels([{...kitchen, roof: -90, base: 40}], view, []).size, 0);
});
test('a clipped Cinderhold roof keeps its name on the highest visible part of the building', () => {
    const hall = {...place, id: 'stronghold', keepAtRoof: true};
    for (const roof of [12, 0, -80]) {
        const label = placeRoofLabels([{...hall, roof}], view, []).get(hall.id)!;
        assert.equal(label.y, view.y);
        assert.ok(label.y + label.height < hall.base);
    }
    const partial = placeRoofLabels([{...hall, center: -5, roof: -10}], view, []).get(hall.id)!;
    assert.equal(partial.x, view.x);
    assert.equal(partial.y, view.y);
});

test('a name on the village arch uses the lintel at full height and clears an approaching player', () => {
    const gate = {...place, id: 'village', lintel: 115, nameOnLintel: true};
    const sign = placeRoofLabels([gate], view, []).get(gate.id)!;
    assert.equal(sign.y + sign.height + 3, gate.lintel);
    const clipped = placeRoofLabels([{...gate, roof: -80, lintel: 3}], view, []).get(gate.id)!;
    assert.equal(clipped.y, view.y);
    assert.equal(clipped.x + clipped.width / 2, gate.center);
    const moved = placeRoofLabels([gate], view, [sign]).get(gate.id)!;
    assert.equal(moved.y + moved.height + 3, gate.roof);
});
test('a bare counter keeps its name above the pad when a visitor stands beside it', () => {
    const door = {x: 65, y: 35, width: 30, height: 50};
    const label = placeRoofLabels([{...place, bare: true, door}], view, []).get(place.id)!;
    assert.equal(label.y + label.height + 3, place.roof);
    assert.equal(label.x, door.x + door.width + 3);
    assert.ok(label.x <= place.center);
});
test('the existing site and counter registries own interaction geometry; every rebuilt named place has an art anchor', () => {
    for (const sector of new Set([15, ...districtPaintings.map(p => p.sector)])) {
        const layout = sectorFloorLayout(sector)!;
        const sites = buildingsInSector(sector);
        for (const b of sites) {
            const id = ['shrine','village','stronghold'].includes(b.kind) ? b.kind : b.id;
            const roof = paintedPlaceRoofs[sector]?.[id];
            assert.ok(roof && roof.every(Number.isFinite) && roof[1]<roof[2], sector + ' ' + id);
            assert.ok(b.footprint.length && b.approach >= 0);
            if (b.kind === 'stronghold' || b.kind === 'shrine') assert.equal(b.approach, layout.sites[b.kind]?.approach);
        }
    }
    assert.deepEqual(buildingsInSector(52).map(({id, approach, footprint}) => [id, approach, footprint]), [
        ['festival-welcome', 40, [2,13,14,15,25,26]],
        ['festival-lantern-house', 113, [111,112,123]],
        ['festival-steps-house', 88, [85,86,97,98]],
        ['festival-tea-counter', 104, [93,105]],
    ]);
});
