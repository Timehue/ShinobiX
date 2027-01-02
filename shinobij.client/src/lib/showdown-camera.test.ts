import test from "node:test";
import assert from "node:assert/strict";
import { LatheGeometry, PerspectiveCamera, Vector3 } from "three";
import { ARENA_CEILING, arenaWallProfile } from "./showdown-terrace";
import { PET_CONTACT_DEPTH, PET_RUSH_OUTLINE, PET_WINDUP_BOUNDS } from "../generated/pet-windup-bounds";
import { showdownArrivalClearance, showdownContactOffset, showdownExchangeCamera, showdownLaneCut, showdownPairCommandExtent, showdownPairCommandFrame, showdownPairFieldFov, showdownPairMark, showdownPairOverview, showdownPairView, showdownSignatureCamera, showdownRushCamera, showdownRushFrame, showdownTechniqueCamera, showdownWardFrame, showdownWindupCamera, showdownWinnersCamera } from "./showdown-camera";
import { SHOT_EXTENT, SHOWDOWN_PORTRAIT_FRAMING, fitDistance, framedExtent, horizontalFov, showdownBackdropOffset, showdownWallRepeat, showdownCameraBlend, showdownFov, showdownPortraitComposition, showdownSkyInset, shotWeight } from "./showdown-camera";

test("camera settling is identical at 30, 60 and 144 Hz", () => {
    const positions = [30, 60, 144].map(fps => {
        let x = 0;
        for (let frame = 0; frame < fps; frame++) x += (10 - x) * showdownCameraBlend(1 / fps, 3.4);
        return x;
    });
    assert.ok(Math.max(...positions) - Math.min(...positions) < 1e-9);
    assert.equal(showdownCameraBlend(0, 3.4), 0);
});

test("the upper edge of a low portrait shot stays on the painting through a lens punch", () => {
    const width = 390, height = 844;
    for (const [x, y, z] of [[0, 5, 15], [-8, 6, 11], [8, 4, 9]]) {
        const eye = new Vector3(x, y, z), focus = new Vector3(0, 1.3, -1);
        for (const zoom of [1, .9]) {
            const cam = new PerspectiveCamera(showdownFov(width / height) + 3, width / height, .1, 80);
            cam.position.copy(eye);
            cam.lookAt(focus);
            cam.updateMatrixWorld();
            cam.zoom = zoom;
            const shift = showdownSkyInset(eye, focus, cam.fov, zoom);
            assert.ok(shift > -.02 && shift < .25);
            cam.setViewOffset(width, height, 12, height * shift, width, height);
            for (const edge of [-1, -.5, 0, .5, 1]) {
                const ray = new Vector3(edge, 1, 0).unproject(cam).sub(eye);
                const atCeiling = eye.clone().addScaledVector(ray, (16.4 - y) / ray.y);
                assert.ok(ray.y > 0 && Math.hypot(atCeiling.x, atCeiling.z) > 19);
            }
        }
    }
    const high = new Vector3(0, 15, 9);
    assert.ok(showdownSkyInset(high, new Vector3(0, 1, 0), 74, 1) < -.16);
});

const DESKTOP = 16 / 9;
/** The viewport the too-zoomed report came from. */
const REPORTED = 1520 / 1030;
const PHONE_PORTRAIT = 390 / 844;
const FOV = 48;

function fighter(lane: number, side: number) {
    const [x, z] = showdownPairMark(1.8 * lane, 4.1 * side);
    return [x, 0, z] as const;
}

test("a paired cast on a tall phone leaves the muzzle before the camera follows the stroke", () => {
    const release = .31, hit = .79;
    const phone = showdownLaneCut(release, hit, 390 / 770, true);
    const wide = showdownLaneCut(release, hit, DESKTOP, true);
    assert.ok(release < phone && phone < release + .10 * (hit - release));
    assert.ok(phone < wide && wide < hit);
    assert.equal(wide, showdownLaneCut(release, hit, PHONE_PORTRAIT, false));
});

test("a partner heal keeps the long rear outline in frame when the wall stops the dolly", () => {
    for (const side of [-1, 1]) for (const lane of [-1, 1]) {
        const from = fighter(lane, side), to = fighter(-lane, side);
        const a = new Vector3(...from), b = new Vector3(...to);
        const focus = a.clone().lerp(b, .5).setY(1.15);
        const normal = new Vector3(b.z - a.z, 0, a.x - b.x).normalize();
        if (normal.z * side < 0) normal.negate();
        const caster = "standard-47", ally = "standard-46";
        const span = a.distanceTo(b) / 2 + Math.max(PET_WINDUP_BOUNDS[caster][1], PET_WINDUP_BOUNDS[ally][1]);
        const tail = a.clone().sub(b).setLength(PET_RUSH_OUTLINE[caster][0]).add(a).setY(1.25);
        for (const aspect of [320 / 650, 390 / 770, DESKTOP]) {
            const fov = showdownFov(aspect);
            const camera = new PerspectiveCamera(fov, aspect, .1, 80);
            const distance = fitDistance(span, 0, fov, aspect);
            camera.position.copy(normal).multiplyScalar(8.11).setY(3.4)
                .clampLength(distance, Infinity).add(focus).clampLength(0, 18);
            const frame = showdownRushFrame(camera.position, focus, from, to, caster, ally, aspect, fov);
            camera.zoom = frame.zoom;
            camera.setViewOffset(aspect, 1, frame.offsetX * aspect, 0, aspect, 1);
            camera.lookAt(focus);
            camera.updateMatrixWorld();
            for (const point of [a, b, tail]) assert.ok(Math.abs(point.clone().project(camera).x) <= .98);
        }
    }
});

test("the last shot faces every survivor and keeps both lanes clear of the verdict", () => {
    const pair = [fighter(-1, 1), fighter(1, 1)];
    const trio = [[-3.6, 0, 4.1], [0, 0, 5], [3.6, 0, 4.1]] as const;
    const rosters = [pair, [pair[0]], [pair[1]], trio, [trio[0], trio[2]], [trio[1]]];
    for (const aspect of [.36, PHONE_PORTRAIT, .72, 1.05, REPORTED, DESKTOP, 3.1]) {
        const fov = showdownFov(aspect);
        for (const side of [1, -1]) for (const roster of rosters) {
            const marks = roster.map(([x, y, z]) => [side * x, y, side * z] as const);
            for (const t of [0, .25, .5, .75, 1]) {
                const shot = showdownWinnersCamera(marks, aspect, t);
                const focus = new Vector3(...shot.look);
                const cam = new PerspectiveCamera(fov, aspect, .1, 80);
                const distance = fitDistance(shot.horiz, SHOT_EXTENT.quiet.vert, fov, aspect);
                const view = new Vector3(...shot.position).sub(focus);
                cam.position.copy(focus).add(view.setLength(Math.max(distance, view.length())));
                cam.position.clampLength(0, 18);
                cam.lookAt(focus);
                cam.updateMatrixWorld();
                const inset = Math.max(-.02 * showdownPortraitComposition(aspect), showdownSkyInset(cam.position, focus, fov, 1));
                cam.setViewOffset(aspect * 844, 844, 0, inset * 844, aspect * 844, 844);
                for (const [x, , z] of marks) {
                    assert.ok(side * (z - cam.position.z) > 4, "lens behind a winner");
                    const foot = new Vector3(x, 0, z).project(cam);
                    const head = new Vector3(x, 2.8, z).project(cam);
                    assert.ok(Math.abs(head.x) < .8 && Math.abs(foot.x) < .8);
                    assert.ok(foot.y > -.72 && head.y < .36, "winner overlaps the HUD");
                }
            }
        }
    }
});

test("the winner framing follows the wider silhouette when the lanes swap", () => {
    const pair = [fighter(-1, 1), fighter(1, 1)];
    const bird = PET_WINDUP_BOUNDS["starter-wind-l"][1], stag = PET_WINDUP_BOUNDS["rare-16"][1];
    const [left, right] = [[bird, stag], [stag, bird]].map(radii =>
        showdownWinnersCamera(pair, PHONE_PORTRAIT, .5, radii));
    assert.ok(left.look[0] < -.5 && right.look[0] > .5);
    assert.equal(left.horiz, right.horiz);
    assert.ok(left.horiz > (bird + stag) / 2 + 2.556);
});

test("a pair has distinct forward and rear marks in mirrored lanes", () => {
    const player = [-1.8, 1.8].map(x => showdownPairMark(x, 4.1));
    const enemy = [1.8, -1.8].map(x => showdownPairMark(x, -4.1));
    for (const [i, mark] of player.entries()) {
        assert.deepEqual(enemy[i], [-mark[0], -mark[1]]);
        assert.equal(mark[0], enemy[1 - i][0]);
    }
    assert.ok(player[1][0] - player[0][0] > 5);
    // A front rank, even with two crests reaching towards the seal,
    // leaves a distinct stretch of open floor through the middle.
    assert.ok(player[1][1] - enemy[1][1] >= 7.9);
    assert.ok(player[0][1] - enemy[1][1] >= 10);
    for (const aspect of [1.05, REPORTED, DESKTOP, 3.07]) {
        const camera = new PerspectiveCamera(showdownFov(aspect), aspect, .1, 80);
        camera.position.set(...showdownPairView(aspect, false));
        camera.lookAt(0, 1.15, .55);
        camera.updateMatrixWorld();
        for (const row of [player, enemy]) {
            const [a, b] = row.map(([x, z]) => new Vector3(x, 1.2, z).project(camera));
            for (const p of [a, b]) assert.ok(Math.abs(p.x) < .86 && Math.abs(p.y) < .8);
            // Account for perspective: a far pet occupies fewer pixels. The
            // projected three-unit silhouettes need separate horizontal space.
            const radius = ([x, z]: typeof row[number]) => {
                const right = new Vector3(1.5, 0, 0).applyQuaternion(camera.quaternion);
                const mid = new Vector3(x, 1.2, z);
                return mid.clone().add(right).project(camera).x - mid.project(camera).x;
            };
            assert.ok(Math.abs(a.x - b.x) > radius(row[0]) + radius(row[1]));
        }
    }
});

test("the falcon and eel have a readable gap across the seal between moves", () => {
    for (const aspect of [DESKTOP, 1366 / 740, 1.95, 2.2]) {
        const { position, look } = showdownPairOverview(aspect, true);
        const camera = new PerspectiveCamera(showdownPairFieldFov(aspect, true), aspect, .1, 80);
        camera.position.set(...position);
        camera.lookAt(...look);
        camera.updateMatrixWorld();
        // The front pets lean towards one another. Include their muzzles
        // rather than just checking the floor rings.
        const head = (side: number, y: number) => new Vector3(...fighter(side, side))
            .add(new Vector3(-.35 * side, y, -.9 * side)).project(camera);
        const gap = (head(-1, .76).x - head(1, 2).x) * aspect / 2;
        assert.ok(gap > .21, `front heads separated by ${gap} screen heights`);
    }
});

test("orders keep both rows clear of opponent controls, even after the phone turns", () => {
    for (const [width, height, header] of [
        [320, 354, 158], [390, 371, 158], [768, 467, 174],
        [568, 179, 75], [667, 224, 77], [844, 224, 77],
        [1024, 399, 130], [1366, 426, 115],
    ]) {
        // Height is the visible 3D canvas after the command deck opens.
        const aspect = width / height;
        const shot = showdownPairOverview(aspect, false);
        const camera = new PerspectiveCamera(showdownPairFieldFov(aspect, true), aspect, .1, 80);
        camera.position.set(...shot.position);
        camera.lookAt(...shot.look);
        const { zoom, offsetY } = showdownPairCommandFrame(aspect, height, header);
        camera.zoom = zoom;
        camera.setViewOffset(width, height, 0, offsetY, width, height);
        camera.updateMatrixWorld();
        for (const lane of [-1.8, 1.8]) for (const side of [-4.1, 4.1]) {
            const [x, z] = showdownPairMark(lane, side);
            for (const y of [0, 2.48]) {
                const point = new Vector3(x, y, z).project(camera);
                const pixel = height * (1 - point.y) / 2;
                assert.ok(pixel > header && pixel < height, `${width}×${height} projected at ${pixel}`);
                assert.ok(Math.abs(point.x) < 1);
            }
        }
    }
});

test("the order panorama closes at the seam and keeps the painted stands at their original height", () => {
    const wall = new LatheGeometry(arenaWallProfile, 60);
    const { position, uv, normal } = wall.attributes;
    const rows = arenaWallProfile.length;
    for (let i = 0; i < position.count; i++) {
        const p = new Vector3().fromBufferAttribute(position, i);
        const outward = new Vector3().fromBufferAttribute(normal, i);
        assert.ok(Math.abs(Math.hypot(p.x, p.z) - 19) < .001);
        assert.ok(outward.dot(p) > 18.99);
        if (p.y <= 11.25) assert.ok(Math.abs((p.y + 4.5) / 21 - uv.getY(i)) < .0001);
        if (i >= position.count - rows) {
            const start = new Vector3().fromBufferAttribute(position, i % rows);
            assert.ok(start.distanceTo(p) < .0001);
            assert.equal(uv.getX(i) - uv.getX(i % rows), 1);
        }
    }
    assert.ok(position.getY(rows - 1) > ARENA_CEILING);
    wall.dispose();
});

test("orders keep the planted outline in frame after a larger pet takes either lane", () => {
    for (const [width, height, header] of [
        [320, 354, 158], [390, 371, 158], [768, 467, 174], [568, 179, 75],
        [568, 220, 105], [844, 224, 77], [1024, 399, 130], [1366, 426, 110], [1920, 640, 115],
    ]) {
        const aspect = width / height;
        const shot = showdownPairOverview(aspect, false);
        const focus = new Vector3(...shot.look);
        const camera = new PerspectiveCamera(showdownPairFieldFov(aspect, true), aspect, .1, 80);
        camera.position.set(...shot.position);
        camera.lookAt(focus);
        camera.updateMatrixWorld();
        const toward = camera.position.clone().sub(focus).setY(0).normalize();
        for (const lane of [-1.8, 1.8]) for (const side of [-4.1, 4.1]) {
            const [x, z] = showdownPairMark(lane, side);
            for (const [id, outline] of Object.entries(PET_RUSH_OUTLINE)) {
                const band = { upper: 0, lower: 0, left: 0, right: 0 };
                showdownPairCommandExtent(band, camera.position, focus, camera.fov, [x, 0, z], id);
                const { zoom, offsetY, offsetX = 0 } = showdownPairCommandFrame(aspect, height, header, band);
                camera.zoom = zoom;
                const sky = showdownSkyInset(camera.position, focus, camera.fov, zoom, ARENA_CEILING);
                camera.setViewOffset(width, height, offsetX * width, Math.max(offsetY, height * sky), width, height);
                const pixel = (radius: number, y: number) => height *
                    (1 - new Vector3(x, y, z).addScaledVector(toward, radius).project(camera).y) / 2;
                assert.ok(pixel(outline[6], 0) < height - 4, `${id} foot on ${width}×${height}`);
                assert.ok(pixel(0, 2.48) > header, `${id} head on ${width}×${height}`);
                // Ironback Turtle's hind paw and highest shell tip, sampled
                // independently of the generated bounds across its idle.
                if (id === "rare-5") {
                    assert.ok(pixel(2.9227, 0) < height - 4);
                    assert.ok(pixel(-2.7496, 5.0508) > header + 4);
                }
            }
        }
    }
});

test("a large outer lead can turn across the flank without cutting the other lane off", () => {
    for (const [width, height, header] of [[320, 354, 158], [390, 371, 158], [768, 450, 155], [820, 426, 111], [412, 680, 157]]) {
        const aspect = width / height;
        const { position, look } = showdownPairOverview(aspect, false);
        const focus = new Vector3(...look);
        const camera = new PerspectiveCamera(showdownPairFieldFov(aspect, true), aspect, .1, 80);
        camera.position.set(...position);
        camera.lookAt(focus);
        camera.updateMatrixWorld();
        const marks = [[-1.8, 4.1], [1.8, 4.1], [1.8, -4.1], [-1.8, -4.1]].map(([x, z]) => showdownPairMark(x, z));
        // Widest radii and their heights, sampled independently from 12 idle poses.
        const turns: Record<string, [number, number]> = {
            "rare-5": [3.87, 3.0121], "standard-48": [3.8515, 1.5627], "standard-18": [2.7346, 1.8627],
            "rare-18": [2.8569, 2.097], "rare-4": [3.3234, 1.2141], "standard-45": [2.8681, 1.7121],
            "standard-47": [3.5118, 1.0233], "legendary-1": [3.0948, 1.8531], "standard-13": [2.3429, 1.8586],
        };
        for (const leads of [
            ["rare-5", "standard-48", "rare-4", "standard-45"],
            ["standard-48", "rare-5", "standard-47", "legendary-1"],
            ["standard-18", "rare-18", "rare-5", "standard-13"],
        ]) {
            const band = { upper: 0, lower: 0, left: 0, right: 0 };
            marks.forEach(([x, z], i) => showdownPairCommandExtent(band, camera.position, focus, camera.fov, [x, 0, z], leads[i]));
            const { zoom, offsetY, offsetX = 0 } = showdownPairCommandFrame(aspect, height, header, band);
            camera.zoom = zoom;
            const sky = showdownSkyInset(camera.position, focus, camera.fov, zoom, ARENA_CEILING);
            camera.setViewOffset(width, height, offsetX * width, Math.max(offsetY, height * sky), width, height);
            marks.forEach(([x, z], i) => {
                const [radius, y] = turns[leads[i]];
                for (let step = 0; step < 36; step++) {
                    const yaw = step * Math.PI / 18;
                    const p = new Vector3(x + radius * Math.sin(yaw), y, z + radius * Math.cos(yaw)).project(camera);
                    assert.ok(Math.abs(p.x) < .98, `${leads[i]} x ${p.x} at ${width}×${height}`);
                }
            });
        }
    }
});

test("closing an order overlay restores the full image and short stages keep a finite lens", () => {
    assert.deepEqual(showdownPairCommandFrame(2, 300, 0), { zoom: 1, offsetY: 0 });
    assert.deepEqual(showdownPairCommandFrame(1, 0, 100), { zoom: 1, offsetY: 0 });
    const short = showdownPairCommandFrame(3.1, 179, 75);
    assert.ok(short.zoom < 1 && short.offsetY < 0);
    const wrapped = showdownPairCommandFrame(3.1, 179, 119);
    assert.ok(wrapped.zoom > 0 && wrapped.zoom < short.zoom);
    assert.ok(wrapped.offsetY < short.offsetY);
});

test("the near bird has room for trailing feathers and both coiled heads clear at orders", () => {
    const [x, z] = showdownPairMark(-1.8, 4.1);
    for (const aspect of [.94, 1, 1.05, 1.2, 1.24, 1.32, 1.4, 1.48, 1.53, 1.6, DESKTOP, 2.98]) {
        const camera = new PerspectiveCamera(showdownFov(aspect), aspect, .1, 80);
        camera.position.set(...showdownPairView(aspect, false));
        camera.lookAt(0, 1.15, .55);
        camera.updateMatrixWorld();
        const tip = new Vector3(x - 1.1, 1.12, z + 2.1).project(camera);
        assert.ok(Math.abs(tip.x) < .97 && Math.abs(tip.y) < .97, `wing tip at ${aspect}`);
        const [across, along] = showdownPairMark(1.8, 4.1);
        const head = (d: number) => {
            const mid = new Vector3((across - .8) * d, 1.9, (along - .74) * d);
            // Allow the crest to reach 1.1 world units from each head.
            // On the phone both project smaller as the vertical FOV opens.
            const edge = mid.clone().add(new Vector3(0, 1.1, 0).applyQuaternion(camera.quaternion)).project(camera);
            const point = mid.project(camera);
            return { point, radius: edge.y - point.y };
        };
        const a = head(1), b = head(-1);
        const separation = Math.hypot((a.point.x - b.point.x) * aspect, a.point.y - b.point.y);
        assert.ok(separation > a.radius + b.radius, `projected crests at ${aspect}`);
    }
});

test("the near lead can fan its wings and turn home on a narrow 2v2 stage", () => {
    for (const aspect of [320 / 950, .37, .395, PHONE_PORTRAIT, .5, .54, .57, .6, .7, .9, 1.06]) {
        const shot = showdownPairOverview(aspect, true);
        const camera = new PerspectiveCamera(showdownPairFieldFov(aspect, true), aspect, .1, 80);
        camera.position.set(...shot.position);
        camera.lookAt(...shot.look);
        camera.updateMatrixWorld();
        assert.ok(camera.position.length() <= 18);
        for (const lane of [-1.8, 1.8]) for (const side of [-4.1, 4.1]) {
            const [x, z] = showdownPairMark(lane, side);
            for (const dx of [-1.85, 1.85]) for (const dz of [-1.1, 1.1]) {
                const tip = new Vector3(x + dx, 1.8, z + dz).project(camera);
                assert.ok(Math.abs(tip.x) < .985, `wing tip at ${tip.x} on aspect ${aspect}`);
            }
        }
    }
    for (const aspect of [1.05, DESKTOP, 3.07]) {
        assert.equal(showdownPairFieldFov(aspect), showdownFov(aspect));
        assert.deepEqual(showdownPairOverview(aspect, false).position, showdownPairView(aspect, false));
    }
});

test("contact is on the open flank of every defender in a pair", () => {
    for (const sign of [-1, 1]) {
        const pair = (z: number) => [-1.8, 1.8].map(x => {
            const [across, along] = showdownPairMark(x, z);
            return [across, 0, along] as const;
        });
        const defenders = pair(sign * 4.1);
        for (const from of pair(-sign * 4.1)) for (const [i, to] of defenders.entries()) {
            const target = new Vector3(...to).setY(1.1);
            const approach = new Vector3(...from).setY(1.1).sub(target).normalize();
            const aim = target.clone().addScaledVector(approach, 1.05);
            const [dx, height, dz] = showdownContactOffset(from, to);
            const eye = new Vector3(aim.x + dx, height, aim.z + dz);
            const partner = new Vector3(...defenders[1 - i]).setY(1.1);
            assert.ok(eye.distanceTo(partner) > eye.distanceTo(target) + 1.5);
            for (const aspect of [.395, PHONE_PORTRAIT, 1, REPORTED, DESKTOP]) {
                const cam = new PerspectiveCamera(showdownFov(aspect), aspect, .1, 80);
                const distance = fitDistance(3.4, 2.4, cam.fov, aspect);
                cam.position.copy(eye).sub(aim).clampLength(distance, Infinity).add(aim).clampLength(0, 18);
                cam.lookAt(aim);
                cam.updateMatrixWorld();
                const a = target.clone().addScaledVector(approach, 2.1).project(cam);
                const b = target.clone().project(cam);
                assert.ok(Math.max(Math.abs(a.x), Math.abs(b.x)) < .6);
                assert.ok(Math.abs(a.x - b.x) * aspect > .13);
            }
        }
    }
});

test("a painted cast across both rear marks keeps the nearer paws and the far crest in frame", () => {
    const near = fighter(-1, 1), far = fighter(1, -1);
    for (const [from, to] of [[near, far], [far, near]]) {
        for (const aspect of [PHONE_PORTRAIT, .7, 1, 1.25, REPORTED, DESKTOP, 2.4]) {
            for (const brush of ["roar", "wave", "feathers"] as const) {
                const fov = showdownPairFieldFov(aspect);
                for (const phase of [0, .25, .5, .75, 1]) {
                    const shot = showdownExchangeCamera(from, to, aspect, phase, true, brush);
                    const focus = new Vector3(...shot.look);
                    const extent = framedExtent(shot.look, [from, to], "ranged");
                    const min = fitDistance(extent.horiz, extent.vert, fov, aspect);
                    const camera = new PerspectiveCamera(fov, aspect, .1, 80);
                    camera.position.set(...shot.position).sub(focus).clampLength(min, Infinity).add(focus).clampLength(0, 18);
                    camera.lookAt(focus);
                    camera.updateMatrixWorld();
                    const paws = new Vector3(near[0] - .6, 0, near[2] + 1.6).project(camera);
                    const crest = new Vector3(far[0], 3.6, far[2] + .5).project(camera);
                    const message = [aspect, brush, phase, paws.y, crest.y].join(" ");
                    assert.ok(paws.y > -.95 && Math.abs(paws.x) < .96, message);
                    assert.ok(crest.y < .93 && Math.abs(crest.x) < .95, message);
                }
            }
        }
    }
});

test("the opening lens clears Storm Roc's descending wing before settling on its idle pose", () => {
    const form = "legendary-21";
    const direction = { entrance: "descent", entranceLift: 1.24 } as const;
    for (const [width, height, header] of [[1366, 426, 110], [1024, 380, 108], [390, 535, 92]]) {
        const aspect = width / height;
        const shot = showdownPairOverview(aspect, false);
        const focus = new Vector3(...shot.look);
        const camera = new PerspectiveCamera(showdownPairFieldFov(aspect, true), aspect, .1, 80);
        camera.position.set(...shot.position).clampLength(0, 18);
        camera.lookAt(focus);
        camera.updateMatrixWorld();
        const toward = camera.position.clone().sub(focus).setY(0).normalize();
        const [x, z] = showdownPairMark(-1.8, 4.1);
        const fit = (lift?: number) => {
            const band = { upper: 0, lower: 0, left: 0, right: 0 };
            showdownPairCommandExtent(band, camera.position, focus, camera.fov, [x, 0, z], form, lift);
            return showdownPairCommandFrame(aspect, height, header, band);
        };
        let previous = Infinity;
        for (let step = 0; step <= 24; step++) {
            const progress = step / 24;
            const lift = showdownArrivalClearance(direction, 3.8, progress);
            assert.ok(lift >= 0 && lift <= previous);
            previous = lift;
            const { zoom, offsetX = 0, offsetY } = fit(lift);
            camera.zoom = zoom;
            const sky = showdownSkyInset(camera.position, focus, camera.fov, zoom, ARENA_CEILING);
            camera.setViewOffset(width, height, offsetX * width, Math.max(offsetY, height * sky), width, height);
            const arc = 3.8 * (.76 * direction.entranceLift * (1 - progress) ** 2 + .055 * Math.sin(Math.PI * progress));
            const tip = new Vector3(x, 3.96 + arc, z).addScaledVector(toward, -2.94);
            assert.ok(height * (1 - tip.project(camera).y) / 2 > header, [width, height, progress].join(" "));
        }
        assert.equal(previous, 0);
        assert.deepEqual(fit(previous), fit());
    }
});

test("the full near rim of a ward fits when Tide Otter and other broad pets cast from the outer lane", () => {
    for (const [radius, top] of [[4.6, 3.32], [3.42, 3.35], [2.8, 4.7], [1.36, 1.68]]) {
        for (const protect of [false, true]) {
            const ward = showdownWardFrame(radius, top, protect);
            for (const aspect of [PHONE_PORTRAIT, 4 / 3, 1366 / 740, DESKTOP, 3.2]) {
                const fov = showdownFov(aspect);
                const need = fitDistance(Math.max(3.4, ward.horiz), Math.max(2.4, ward.vert), fov, aspect);
                const focus = new Vector3(2.556, ward.focusY, 6.02);
                const camera = new PerspectiveCamera(fov, aspect, .1, 80);
                camera.position.set(7, ward.lift, 1.5).clampLength(need, Infinity).add(focus).clampLength(0, 18);
                camera.zoom = Math.min(1, camera.position.distanceTo(focus) / need);
                camera.lookAt(focus);
                camera.updateProjectionMatrix();
                camera.updateMatrixWorld();
                const reach = radius * (protect ? 1.34 : 1.145);
                for (let i = 0; i < 64; i++) {
                    const angle = i * Math.PI / 32;
                    const rim = new Vector3(focus.x + reach * Math.sin(angle), .069, focus.z + reach * Math.cos(angle));
                    const p = rim.project(camera);
                    assert.ok(Math.max(Math.abs(p.x), Math.abs(p.y)) < .98, [radius, protect, aspect, angle].join(" "));
                }
            }
        }
    }
});

test("both directions of a rear-rank cast leave room for Ironback Turtle's low shell and feet", () => {
    const near = fighter(-1, 1), far = fighter(1, -1);
    for (const [from, to, caster, target] of [[near, far, "rare-5", "rare-6"], [far, near, "rare-6", "rare-5"]] as const) {
        for (const aspect of [PHONE_PORTRAIT, 4 / 3, 1366 / 820, DESKTOP, 2.4]) {
            const fov = showdownPairFieldFov(aspect);
            for (const phase of [0, .25, .5, .75, 1]) {
                const shot = showdownExchangeCamera(from, to, aspect, phase, true, "seal");
                const focus = new Vector3(...shot.look);
                const bounds = framedExtent(shot.look, [from, to], "ranged");
                const min = fitDistance(bounds.horiz, bounds.vert, fov, aspect);
                const camera = new PerspectiveCamera(fov, aspect, .1, 80);
                camera.position.set(...shot.position).sub(focus).clampLength(min, Infinity).add(focus).clampLength(0, 18);
                const fit = showdownRushFrame(camera.position, focus, from, to, caster, target, aspect, fov);
                camera.zoom = fit.zoom;
                camera.setViewOffset(aspect, 1, fit.offsetX * aspect, 0, aspect, 1);
                camera.lookAt(focus);
                camera.updateMatrixWorld();
                // A measured low point swept to the near side as the turtle turns.
                const foot = camera.position.clone().sub(focus).setY(0).setLength(3.0031)
                    .add(new Vector3(...near)).setY(.0503);
                assert.ok(foot.project(camera).y > -.97, [caster, aspect, phase].join(" "));
            }
        }
    }
});

test("a paired melee rush stays on one side of the action line through impact", () => {
    const mark = (lane: number, side: number) => {
        const [x, z] = showdownPairMark(lane * 1.8, side * 4.1);
        return [x, 0, z] as const;
    };
    for (const side of [-1, 1]) for (const lane of [-1, 1]) for (const target of [-1, 1]) {
        const from = mark(lane, side), to = mark(target, -side);
        const direction = new Vector3(...to).sub(new Vector3(...from)).normalize();
        const normal = new Vector3(-direction.z, 0, direction.x);
        const [x, height, z] = showdownContactOffset(from, to, true);
        const close = new Vector3(x, height - 1.1, z);
        for (const aspect of [320 / 950, PHONE_PORTRAIT, .7, 1, REPORTED, DESKTOP, 2.1]) {
            for (const phase of [0, .25, .5, .75, 1]) {
                const shot = showdownExchangeCamera(from, to, aspect, phase, true);
                const eye = new Vector3(...shot.position).sub(new Vector3(...shot.look));
                // All intermediate views and the damping between them must
                // keep the two pets in the same order on screen.
                assert.ok(eye.dot(normal) * close.dot(normal) > 0);
                for (const drive of [0, .25, .5, .75, 1]) {
                    const view = eye.clone().lerp(close, drive);
                    assert.ok(view.length() > 7, "the lens passed through the attacker");
                    assert.ok(Math.abs(view.normalize().dot(normal)) > .21, "the attacker covers its target");
                }
            }
        }
    }
});

test("a 2v2 dash follows the attacking body and shows both faces in profile at impact", () => {
    const mark = (lane: number, side: number) => {
        const [x, z] = showdownPairMark(lane * 1.8, side * 4.1);
        return [x, 0, z] as const;
    };
    for (const side of [-1, 1]) for (const lane of [-1, 1]) for (const target of [-1, 1]) {
        const from = mark(lane, side), to = mark(target, -side);
        const start = new Vector3(...from), foe = new Vector3(...to);
        const forward = foe.clone().sub(start).normalize();
        const normal = new Vector3(-forward.z, 0, forward.x);
        const partners = [mark(-lane, side), mark(-target, -side)].map(p => new Vector3(...p).setY(1.2));
        for (const aspect of [320 / 950, PHONE_PORTRAIT, .63, 1, REPORTED, DESKTOP]) {
            const fov = showdownPairFieldFov(aspect);
            const camera = new PerspectiveCamera(fov, aspect, .1, 80);
            for (const gap of [1.6, 2.1, 3.3, 4.6, 6.3, 7.5]) {
                const end = foe.clone().addScaledVector(forward, -gap);
                let order = 0;
                for (let i = 0; i <= 20; i++) {
                    const drive = i / 20;
                    const runner = start.clone().lerp(end, drive);
                    const body = [runner.x, 0, runner.z] as const;
                    const shot = showdownRushCamera(from, to, body, aspect, drive);
                    const focus = new Vector3(...shot.look);
                    const extent = framedExtent(shot.look, [body, to], "normal");
                    const min = fitDistance(Math.max(extent.horiz, shot.horiz), extent.vert, fov, aspect);
                    camera.position.set(...shot.position).sub(focus).clampLength(min, Infinity).add(focus).clampLength(0, 18);
                    camera.lookAt(focus);
                    camera.updateMatrixWorld();
                    const view = camera.position.clone().sub(focus).normalize();
                    const flank = view.dot(normal);
                    if (i === 0) order = Math.sign(flank);
                    assert.ok(flank * order > .36, "a dash crosses the line or stacks the two silhouettes");
                    if (i === 20) assert.ok(Math.abs(flank) > (gap <= 4.6 ? .85 : .73), "the near wing can cover the contact point");
                    for (const point of [runner, foe]) {
                        const face = point.clone().setY(1.2);
                        const ray = face.clone().sub(camera.position).normalize();
                        for (const other of partners) {
                            const offset = other.clone().sub(camera.position);
                            const along = offset.dot(ray);
                            if (along > 0 && along < face.distanceTo(camera.position)) {
                                assert.ok(offset.addScaledVector(ray, -along).length() > 1.8, "a partner blocks the action");
                            }
                        }
                        assert.ok(Math.abs(face.project(camera).x) < .86);
                    }
                }
            }
        }
    }
});

test("an inside pair can trade blows above a titan's crest and below the far partner", () => {
    // The viper's lunge and the osprey's returning talon strike share
    // a lane. Both partners remain in place while the camera follows.
    const [left, far] = showdownPairMark(-1.8, -4.1);
    const [right, near] = showdownPairMark(1.8, 4.1);
    const viper = [left, 0, far] as const, osprey = [right, 0, near] as const;
    const [x, z] = showdownPairMark(-1.8, 4.1);
    for (const [from, to, gap] of [
        [viper, osprey, PET_CONTACT_DEPTH["rare-6"][1] + PET_CONTACT_DEPTH["rare-36"][0]],
        [osprey, viper, PET_CONTACT_DEPTH["rare-36"][2] + PET_CONTACT_DEPTH["rare-6"][0]],
    ] as const) {
        const goal = new Vector3(...to);
        const runner = goal.clone().addScaledVector(new Vector3(...from).sub(goal).normalize(), gap).toArray();
        for (const aspect of [320 / 950, PHONE_PORTRAIT, 1, REPORTED, DESKTOP]) {
            const fov = showdownPairFieldFov(aspect);
            const shot = showdownRushCamera(from, to, runner, aspect, 1);
            const focus = new Vector3(...shot.look);
            const camera = new PerspectiveCamera(fov, aspect, .1, 80);
            const min = fitDistance(shot.horiz, SHOT_EXTENT.normal.vert, fov, aspect);
            camera.position.set(...shot.position).sub(focus).clampLength(min, Infinity).add(focus).clampLength(0, 18);
            camera.lookAt(focus);
            camera.updateMatrixWorld();
            const crest = new Vector3(x, 3.4, z).project(camera);
            const feet = new Vector3(-x, 0, -z).project(camera);
            assert.ok(crest.y < -.1, "the near mane crosses the strike");
            assert.ok(feet.y > .05, "the far legs overlap the impact");
        }
    }
});

test("the rear diagonal clears the near partner's shell throughout a viper strike", () => {
    const from = fighter(1, -1), to = fighter(-1, 1);
    const back = new Vector3(...from), front = new Vector3(...to);
    const gap = PET_CONTACT_DEPTH["rare-6"][1] + PET_CONTACT_DEPTH["rare-49"][0];
    const at = front.clone().addScaledVector(back.clone().sub(front).normalize(), gap);
    const tall = PET_WINDUP_BOUNDS["rare-5"][0];
    for (const aspect of [320 / 950, 390 / 770, .7, 1, REPORTED, DESKTOP]) {
        const fov = showdownPairFieldFov(aspect);
        for (const height of [0, 2.8, 3.3, tall]) {
            for (let i = 0; i <= 20; i++) {
                const drive = i / 20;
                const runner = back.clone().lerp(at, drive);
                const body = runner.toArray();
                const shot = showdownRushCamera(from, to, body, aspect, drive, height);
                const focus = new Vector3(...shot.look);
                const extent = framedExtent(shot.look, [body, to], "normal");
                const min = fitDistance(Math.max(extent.horiz, shot.horiz), extent.vert, fov, aspect);
                const camera = new PerspectiveCamera(fov, aspect, .1, 80);
                camera.position.set(...shot.position).sub(focus).clampLength(min, Infinity).add(focus).clampLength(0, 18);
                camera.lookAt(focus);
                camera.updateMatrixWorld();
                // Keep the viewer on the player's half. Both bodies stay in front
                // of the near partner rather than passing behind its high shell.
                assert.ok(camera.position.z > 0, "the lens crossed the formation");
                const head = runner.clone().setY(1.2).project(camera);
                const face = front.clone().setY(1.2).project(camera);
                assert.ok(Math.abs(head.x) < .89 && Math.abs(face.x) < .89);
                assert.ok(face.x > head.x, "the attack changed direction");
                if (drive > .72) {
                    // The crest may be closer to a high lens than the runners,
                    // provided it also projects clear above both silhouettes.
                    for (let k = 0; k <= 12; k++) {
                        const shell = new Vector3(...fighter(1, 1)).setY(height * k / 12).project(camera);
                        const higher = shell.y > Math.max(head.y, face.y) + .1;
                        const farther = shell.z > Math.max(head.z, face.z);
                        assert.ok(farther || higher, "the near partner eclipsed the strike");
                        if (height === tall && drive === 1) assert.ok(higher, "the shell merged with the faces");
                    }
                }
            }
        }
    }
});

test("a charge across a staggered team never flips the direction of travel", () => {
    const row = (side: number) => [
        [-3.6, 0, side * 4.1], [0, 0, side * 5], [3.6, 0, side * 4.1],
        [0, 0, side * 4.1], fighter(-1, side), fighter(1, side),
    ] as const;
    for (const side of [-1, 1]) for (const from of row(side)) for (const to of row(-side)) {
        const start = new Vector3(...from), end = new Vector3(...to);
        const forward = end.clone().sub(start).normalize();
        const flank = new Vector3(-forward.z, 0, forward.x);
        const arrival = end.clone().addScaledVector(forward, -2.3);
        for (const aspect of [320 / 950, .7, 1.2, DESKTOP]) {
            let order = 0;
            for (let i = 0; i <= 10; i++) {
                const drive = i / 10;
                const runner = start.clone().lerp(arrival, drive);
                const shot = showdownRushCamera(from, to, runner.toArray(), aspect, drive);
                const view = new Vector3(...shot.position).sub(new Vector3(...shot.look));
                assert.ok(view.length() > 7, "the camera cut through the charge");
                const across = view.normalize().dot(flank);
                if (!i) order = Math.sign(across);
                assert.ok(order * across > .4, "the attacker crossed over its target");
            }
        }
    }
});

test("the launch and arrival keep the outer wing, tail and shell inside a paired shot", () => {
    assert.deepEqual(Object.keys(PET_RUSH_OUTLINE), Object.keys(PET_WINDUP_BOUNDS));
    for (const outline of Object.values(PET_RUSH_OUTLINE)) {
        assert.ok(outline.length === 7 && outline.every(value => Number.isFinite(value) && value > 0));
        assert.ok(outline[6] <= outline[5]);
    }
    // Outer vertices on the painted attack at takeoff, mid-stride and landing.
    // Measure the actual projection, including the arena wall and optical shift.
    const tips = {
        "mythic-15": [[2.141, 3.069, -1.323], [.34, .872, -2.284], [.259, .741, -2.086]],
        "legendary-27": [[.428, 3.196, -2.271], [.554, 3.142, -2.079], [.756, 2.877, -1.831]],
        "rare-3": [[2.269, 3.431, -1.762], [2.908, 3.727, -.422], [3.051, 3.743, .296]],
        "rare-5": [[1.651, 3.009, -3.648], [1.798, 3.224, -3.391], [2.164, 3.571, -2.875]],
        "standard-48": [[1.307, 2.055, -3.457], [.71, 2.07, -3.666], [.499, 1.959, -3.477]],
    };
    const mark = (lane: number, side: number) => {
        const [x, z] = showdownPairMark(lane * 1.8, side * 4.1);
        return [x, 0, z] as const;
    };
    const up = new Vector3(0, 1, 0);
    for (const side of [-1, 1]) for (const lane of [-1, 1]) for (const target of [-1, 1]) {
        const from = mark(lane, side), to = mark(target, -side);
        const start = new Vector3(...from), end = new Vector3(...to);
        const yaw = Math.atan2(end.x - start.x, end.z - start.z);
        for (const aspect of [320 / 950, PHONE_PORTRAIT, .7, 1.2, DESKTOP]) {
            const fov = showdownPairFieldFov(aspect);
            for (const [id, poses] of Object.entries(tips)) {
                const defender = id === "legendary-27" ? "starter-lightning" : "legendary-15";
                const gap = PET_CONTACT_DEPTH[id][1] + PET_CONTACT_DEPTH[defender][0];
                const arrival = end.clone().addScaledVector(start.clone().sub(end).normalize(), gap);
                poses.forEach(([x, y, z], index) => {
                    const drive = index / 2;
                    const runner = start.clone().lerp(arrival, drive);
                    const at = [runner.x, 0, runner.z] as const;
                    const shot = showdownRushCamera(from, to, at, aspect, drive);
                    const focus = new Vector3(...shot.look);
                    const camera = new PerspectiveCamera(fov, aspect, .1, 80);
                    const min = fitDistance(shot.horiz, SHOT_EXTENT.normal.vert, fov, aspect);
                    camera.position.set(...shot.position).sub(focus).clampLength(min, Infinity).add(focus).clampLength(0, 18);
                    const fit = showdownRushFrame(camera.position, focus, at, to, id, defender, aspect, fov);
                    assert.ok(fit.zoom > .58 && fit.zoom <= 1);
                    camera.zoom = fit.zoom;
                    camera.setViewOffset(aspect, 1, fit.offsetX * aspect, 0, aspect, 1);
                    camera.lookAt(focus);
                    camera.updateMatrixWorld();
                    for (const sign of [-1, 1]) {
                        const p = new Vector3(sign * x, y, z).applyAxisAngle(up, yaw).add(runner).project(camera);
                        assert.ok(Math.abs(p.x) < 1 && Math.abs(p.y) < .85, `${id} (${index}) at ${aspect} · ${p.x} ${p.y}`);
                    }
                });
            }
        }
    }
});

test("the near hind foot stays on screen in a charge through the centre slot", () => {
    const from = fighter(-1, -1), to = [0, 0, 4.1] as const;
    const start = new Vector3(...from), target = new Vector3(...to);
    const toward = start.clone().sub(target).normalize();
    const [rest, strike] = PET_CONTACT_DEPTH["rare-5"];
    const stop = target.clone().addScaledVector(toward, rest + strike);
    // The rearmost claw of the resting turtle, facing the approaching pet.
    const foot = new Vector3(1.441, .032, -2.547)
        .applyAxisAngle(new Vector3(0, 1, 0), Math.atan2(toward.x, toward.z)).add(target);
    for (const aspect of [1.55, DESKTOP, 1.93]) {
        const fov = showdownPairFieldFov(aspect);
        const camera = new PerspectiveCamera(fov, aspect, .1, 80);
        for (const drive of [.5, .65, .75, .9, 1]) {
            const runner = start.clone().lerp(stop, drive).toArray();
            const shot = showdownRushCamera(from, to, runner, aspect, drive);
            const focus = new Vector3(...shot.look);
            const min = fitDistance(shot.horiz, SHOT_EXTENT.normal.vert, fov, aspect);
            camera.position.set(...shot.position).sub(focus).clampLength(min, Infinity).add(focus).clampLength(0, 18);
            const fit = showdownRushFrame(camera.position, focus, runner, to, "rare-5", "rare-5", aspect, fov);
            camera.zoom = fit.zoom;
            camera.setViewOffset(aspect, 1, fit.offsetX * aspect, 0, aspect, 1);
            camera.lookAt(focus);
            camera.updateMatrixWorld();
            assert.ok(foot.clone().project(camera).y > -.98, "the lens clipped the back foot");
        }
    }
});

test("a low camera sees the Ironback Turtle's near crystal as a small starter closes", () => {
    const from = fighter(-1, 1), to = fighter(1, -1);
    const target = new Vector3(...to);
    const toward = new Vector3(...from).sub(target).normalize();
    const reach = PET_CONTACT_DEPTH["starter-water"][1] + PET_CONTACT_DEPTH["rare-5"][0];
    const runner = target.clone().addScaledVector(toward, reach).toArray();
    const yaw = Math.atan2(toward.x, toward.z);
    for (const aspect of [1366 / 816, 1.93]) {
        const fov = showdownPairFieldFov(aspect);
        const shot = showdownRushCamera(from, to, runner, aspect, 1);
        const focus = new Vector3(...shot.look);
        const camera = new PerspectiveCamera(fov, aspect, .1, 80);
        camera.position.set(...shot.position);
        const fit = showdownRushFrame(camera.position, focus, runner, to, "starter-water", "rare-5", aspect, fov);
        camera.zoom = fit.zoom;
        camera.setViewOffset(aspect, 1, fit.offsetX * aspect, 0, aspect, 1);
        camera.lookAt(focus);
        camera.updateMatrixWorld();
        for (const x of [-2.18, 2.18]) {
            const tip = new Vector3(x, 5.031, -1.672)
                .applyAxisAngle(new Vector3(0, 1, 0), yaw).add(target).project(camera);
            assert.ok(tip.y < .96 && Math.abs(tip.x) < 1);
        }
    }
});

test("diagonal ranged shots keep the partners clear of the beam in both directions", () => {
    const mark = (lane: number, side: number) => {
        const [x, z] = showdownPairMark(lane * side * 1.8, side * 4.1);
        return [x, 0, z] as const;
    };
    for (const lane of [-1, 1]) for (const side of [-1, 1]) {
        const a = mark(lane, side), b = mark(lane, -side);
        const near = mark(-lane, 1), far = mark(-lane, -1);
        for (const aspect of [1.16, 1.25, REPORTED, DESKTOP, 2.05]) {
            const camera = new PerspectiveCamera(showdownPairFieldFov(aspect), aspect, .1, 80);
            const project = (at: typeof a, y: number) => new Vector3(at[0], y, at[2]).project(camera);
            for (const phase of [0, .25, .5, .75, 1]) {
                const shot = showdownExchangeCamera(a, b, aspect, phase, true);
                camera.position.set(...shot.position).clampLength(0, 18);
                camera.lookAt(...shot.look);
                camera.updateMatrixWorld();
                const start = project(a, 1.65), end = project(b, 1.2);
                const lineY = (p: Vector3) => start.y + (end.y - start.y) * (p.x - start.x) / (end.x - start.x);
                const crown = project(near, 2.6), base = project(far, .3);
                assert.ok(crown.y < lineY(crown) - .1, "near partner covers the beam");
                assert.ok(base.y > lineY(base) + .06, "beam covers the far partner");
                if (lane < 0) {
                    // A hovering bat alongside a low, swimming caster.
                    const nozzle = project(a, 1.3), wing = project(near, 3.4);
                    const jet = nozzle.y + (end.y - nozzle.y) * (wing.x - nozzle.x) / (end.x - nozzle.x);
                    assert.ok(wing.y < jet - .32, "a raised wing intercepts the stream");
                }
            }
        }
        assert.deepEqual(showdownExchangeCamera(a, b, PHONE_PORTRAIT, .6, true),
            showdownExchangeCamera(a, b, PHONE_PORTRAIT, .6));
    }
});

test("the windup fits spread wings, raised crests and planted feet on either side", () => {
    assert.equal(Object.keys(PET_WINDUP_BOUNDS).length, 161);
    for (const [height, radius] of Object.values(PET_WINDUP_BOUNDS)) {
        assert.ok(Number.isFinite(height + radius) && height > 0 && radius > 0);
    }
    // World-space tips measured through the rising stroke and release on
    // the painted bodies, before turning the whole animal towards its mark.
    const checks: [string, number, number, number][] = [
        ["mythic-15", 2.9, 3.76, .51], ["mythic-15", 3.16, 3.59, 1.08],
        ["mythic-15", .5, 0, 1.35],
        ["rare-3", 2.89, 4.11, .58], ["rare-5", 2.19, 4.59, -2],
        ["mythic-10", 1.96, 3.49, 1.07], ["standard-48", 1.25, 2.12, -3.46],
    ];
    const mark = (lane: number, side: number) => {
        const [x, z] = showdownPairMark(lane * 1.8, side * 4.1);
        return [x, 0, z] as const;
    };
    for (const team of [-1, 1]) for (const slot of [-1, 1]) for (const lane of [-1, 1]) {
        const a = mark(slot, team), b = mark(lane, -team);
        const yaw = Math.atan2(b[0] - a[0], b[2] - a[2]);
        for (const aspect of [.39, PHONE_PORTRAIT, .65, 1, DESKTOP]) {
            const fov = showdownFov(aspect);
            const cam = new PerspectiveCamera(fov, aspect, .1, 80);
            for (const [id, x, y, z] of checks) for (const progress of [0, .5, 1]) for (const variant of [0, 2]) {
                const shot = showdownWindupCamera(a, b, team < 0, progress, variant, true, PET_WINDUP_BOUNDS[id]);
                const centre = new Vector3(...shot.look);
                const min = fitDistance(Math.max(SHOT_EXTENT.windup.horiz, shot.horiz), SHOT_EXTENT.windup.vert, fov, aspect);
                cam.position.set(...shot.position).sub(centre).clampLength(min, Infinity).add(centre).clampLength(0, 18);
                cam.lookAt(centre);
                cam.updateMatrixWorld();
                for (const side of [-1, 1]) {
                    const p = new Vector3(x * side, y, z).applyAxisAngle(new Vector3(0, 1, 0), yaw);
                    p.add(new Vector3(...a)).project(cam);
                    assert.ok(Math.abs(p.x) < .97 && Math.abs(p.y) < .81, `${id} at ${aspect} · ${p.x} ${p.y}`);
                }
            }
        }
    }
});

test("the opening pair keeps a clear silhouette behind each caster during windup", () => {
    for (const side of [-1, 1]) for (const slot of [-1, 1]) {
        const mark = (lane: number, team: number) => {
            const [x, z] = showdownPairMark(lane * 1.8, team * 4.1);
            return [x, 0, z] as const;
        };
        const actor = mark(slot, side);
        const ally = mark(-slot, side);
        for (const lane of [-1, 1]) for (const progress of [0, .25, .5, .75, 1]) {
            for (const variant of [0, 1, 2]) for (const aspect of [.395, PHONE_PORTRAIT, .65, 1, REPORTED, DESKTOP]) {
                const enemy = mark(lane, -side);
                const shot = showdownWindupCamera(actor, enemy, side < 0, progress, variant, true);
                const fov = showdownFov(aspect);
                const camera = new PerspectiveCamera(fov, aspect, .1, 80);
                const centre = new Vector3(...shot.look);
                const view = new Vector3(...shot.position).sub(centre);
                const { horiz, vert } = SHOT_EXTENT.windup;
                view.setLength(Math.max(view.length(), fitDistance(horiz, vert, fov, aspect)));
                camera.position.copy(centre).add(view);
                camera.lookAt(centre);
                camera.updateMatrixWorld();
                // Bound the caster's head and its partner's folded wings
                // separately. The farther body projects to a smaller radius.
                const project = (at: typeof actor, radius: number) => {
                    const p = new Vector3(...at).setY(1.3).applyMatrix4(camera.matrixWorldInverse);
                    const half = -p.z * Math.tan(horizontalFov(fov, aspect) / 2);
                    return { x: p.x / half, width: radius / half };
                };
                const front = slot === side && lane === slot;
                const a = project(actor, 1.4), b = project(ally, front ? 2.25 : 1.75);
                assert.ok(Math.abs(a.x) + a.width < .8);
                assert.ok(Math.abs(a.x - b.x) > a.width + b.width);
            }
        }
    }
});

test("a windup separates the caster from a large partner and the diagonal rival", () => {
    // A crane's pale beak could disappear against a bear's shoulder even
    // with the whole bear farther from the camera. Check both silhouettes.
    const mark = (slot: number, team: number) => {
        const [x, z] = showdownPairMark(slot * 1.8, team * 4.1);
        return [x, 0, z] as const;
    };
    for (const side of [-1, 1]) for (const slot of [-1, 1]) {
        const caster = mark(side, side), partner = mark(-side, side), diagonal = mark(-side, -side);
        for (const id of ["legendary-14", "legendary-12", "mythic-15", "rare-5"]) {
            for (const aspect of [.35, PHONE_PORTRAIT, 1, DESKTOP]) for (const t of [0, .25, .5, .75, 1]) {
                const shot = showdownWindupCamera(caster, mark(slot, -side), side < 0, t, 2, true,
                    PET_WINDUP_BOUNDS[id], PET_WINDUP_BOUNDS["legendary-11"][1]);
                const centre = new Vector3(...shot.look);
                const min = fitDistance(Math.max(shot.horiz, SHOT_EXTENT.windup.horiz), SHOT_EXTENT.windup.vert,
                    showdownFov(aspect), aspect);
                const eye = new Vector3(...shot.position).sub(centre).clampLength(min, Infinity).add(centre);
                const ray = centre.clone().sub(eye).setY(0).normalize();
                const margin = (at: typeof caster) => {
                    const offset = new Vector3(...at).sub(eye).setY(0);
                    return offset.addScaledVector(ray, -offset.dot(ray)).length();
                };
                assert.ok(margin(partner) > PET_WINDUP_BOUNDS["legendary-13"][1] + .2);
                assert.ok(margin(diagonal) > 3);
            }
        }
    }
});

test("a caster stays clear of the opposite wing even when the shot backs past that row", () => {
    const mark = (lane: number, team: number) => {
        const [x, z] = showdownPairMark(lane * 1.8, team * 4.1);
        return [x, 0, z] as const;
    };
    for (const [caster, rival] of [["rare-4", "mythic-10"], ["rare-12", "rare-40"], ["mythic-15", "legendary-27"]]) {
        const bounds = PET_WINDUP_BOUNDS[caster], radius = PET_WINDUP_BOUNDS[rival][1];
        for (const side of [-1, 1]) for (const lane of [-1, 1]) for (const recipient of [-1, 1]) {
            const actor = mark(lane, side), opposite = mark(lane, -side);
            for (const aspect of [320 / 950, PHONE_PORTRAIT, .65, 1, DESKTOP]) for (const t of [0, .5, 1]) {
                const shot = showdownWindupCamera(actor, mark(recipient, -side), side < 0, t, 1, true, bounds, radius);
                const centre = new Vector3(...shot.look);
                const view = new Vector3(...shot.position).sub(centre);
                const min = fitDistance(Math.max(shot.horiz, SHOT_EXTENT.windup.horiz), SHOT_EXTENT.windup.vert,
                    showdownFov(aspect), aspect);
                const eye = view.clampLength(min, Infinity).add(centre).clampLength(0, 18);
                const ray = centre.clone().sub(eye).setY(0).normalize();
                const wing = new Vector3(...opposite).sub(eye).setY(0);
                const margin = wing.addScaledVector(ray, -wing.dot(ray)).length() - radius;
                assert.ok(margin > .83, caster + " / " + rival + " clearance " + margin);
            }
        }
    }
});

test("the wing height at the apex does not pull the lens away from grounded talons", () => {
    const camera = new Vector3(8.1, 3.8, .64), centre = new Vector3(0, 1.47, 0);
    const frame = (drive: number) => showdownRushFrame(camera, centre, [0, 0, -2.2], [0, 0, 2.2],
        "rare-3", "legendary-15", DESKTOP, showdownPairFieldFov(DESKTOP), undefined, drive);
    assert.ok(frame(.5).zoom < frame(1).zoom);
    assert.ok(frame(1).zoom > .58);
    assert.deepEqual(frame(0), frame(1));
});

test("windup keeps the actor on screen and ranged releases fit both ends of the lane", () => {
    for (const spacing of [[-3.6, 0, 3.6], [-1.8, 1.8], [0]]) {
        const marks = spacing.map((v, i) => {
            const [x, z] = spacing.length === 2 ? showdownPairMark(v, 4.1) : [v, i % 2 ? 5 : 4.1];
            return [x, 0, z] as const;
        });
        for (const a of marks) for (const [x, , z] of marks) {
            const b = [-x, 0, -z] as const;
            for (const aspect of [.395, PHONE_PORTRAIT, .63, 1, 1.28, REPORTED, DESKTOP]) {
                const camera = new PerspectiveCamera(showdownFov(aspect), aspect, .1, 80);
                const project = (shot: ReturnType<typeof showdownExchangeCamera>) => {
                    camera.position.set(...shot.position).clampLength(0, 18);
                    camera.lookAt(...shot.look);
                    camera.updateMatrixWorld();
                    return [a, b].map(at => new Vector3(at[0], 1.25, at[2]).project(camera));
                };
                for (const p of [0, .5, 1]) {
                    const [actor, target] = project(showdownExchangeCamera(a, b, aspect, p));
                    for (const point of [actor, target]) {
                        assert.ok(Math.abs(point.x) < .8 && Math.abs(point.y) < .7, "actor and target clear the edges");
                    }
                    assert.ok(Math.hypot((actor.x - target.x) * aspect, actor.y - target.y) > .31);
                    const reverse = showdownWindupCamera(b, a, true, p, 1);
                    assert.ok(reverse.position[2] > b[2]);
                    assert.ok(Math.abs(project(reverse)[1].x) < .25);
                    assert.ok(Math.abs(project(showdownWindupCamera(a, b, false, p, 2))[0].x) < .25);
                }
            }
        }
    }
});

function signatureAngles(marks: readonly (readonly number[])[]) {
    type Point = readonly [number, number, number];
    const angles: [Point?, Point?][] = [[]];
    if (marks.length === 4) {
        for (const [x, z] of marks) for (const [u, w] of marks) {
            if (z * w < 0) angles.push([[x, 0, z], [u, 0, w]]);
        }
    }
    return angles;
}

test("a signature keeps each rank's feet and heads in view as the effect opens", () => {
    const formations = [
        [[0, 4.1], [0, -4.1]],
        [4.1, -4.1].flatMap(z => [-1.8, 1.8].map(x => showdownPairMark(x, z))),
        [1, -1].flatMap(side => [[-3.6, side * 4.1], [0, side * 5], [3.6, side * 4.1]]),
    ];
    const actor = new Vector3();
    for (const aspect of [320 / 950, 390 / 844, .75, 1, 1.2, 1.45, DESKTOP, 1920 / 630]) {
        for (const element of ["Earth", "Wind", "Water", "Fire", "Lightning"]) {
            for (const marks of formations) for (const t of [0, .25, .5, .75, 1]) {
                for (const [from, to] of signatureAngles(marks)) {
                    const shot = showdownSignatureCamera(aspect, t, element, marks.length / 2, from, to);
                    const look = new Vector3(...shot.look);
                    const eye = new Vector3(...shot.position).sub(look);
                    const min = fitDistance(SHOT_EXTENT.super.horiz, SHOT_EXTENT.super.vert, shot.fov, aspect);
                    eye.clampLength(min, Infinity).add(look).clampLength(0, 18);
                    assert.ok(eye.z > 0, "the near rank must stay on the player's side");
                    const cam = new PerspectiveCamera(shot.fov, aspect, .1, 80);
                    cam.position.copy(eye);
                    cam.lookAt(look);
                    const offset = Math.max(-.02 * showdownPortraitComposition(aspect), showdownSkyInset(eye, look, shot.fov, 1));
                    cam.setViewOffset(1000 * aspect, 1000, 0, 1000 * offset, 1000 * aspect, 1000);
                    cam.updateMatrixWorld();
                    for (const [x, z] of marks) for (let j = 0; j < 12; j++) {
                        const angle = Math.PI * j / 6;
                        for (const y of [0, 3.5]) {
                            actor.set(x + 1.65 * Math.sin(angle), y, z + 1.65 * Math.cos(angle)).project(cam);
                            assert.ok(Math.max(Math.abs(actor.x), Math.abs(actor.y)) < .99,
                                `${element} ${aspect} ${marks.length} fighters at ${t}: (${x},${y},${z}) clipped`);
                        }
                    }
                }
            }
        }
    }
});

test("elemental signature framing separates both pets on every lane", () => {
    for (const a of [[-3.4, 0, 4.1], [0, 0, 4.1], [3.4, 0, 4.1]]) {
        for (const b of [[-3.4, 0, -4.1], [0, 0, -4.1], [3.4, 0, -4.1]]) {
            for (const ground of [false, true]) {
                const shot = showdownTechniqueCamera(a, b, ground);
                const camera = new PerspectiveCamera(48, 16 / 9, .1, 80);
                camera.position.set(...shot.position); camera.lookAt(...shot.look); camera.updateMatrixWorld();
                const actor = new Vector3(a[0], 1, a[2]).project(camera);
                const target = new Vector3(b[0], 1, b[2]).project(camera);
                assert.ok(Math.abs(actor.x - target.x) > .55, "victim silhouette must not sit behind caster");
                assert.ok(Math.abs(actor.x) < 1 && Math.abs(target.x) < 1, "both bodies fit");
                const enemyShot = showdownTechniqueCamera(b, a, ground);
                assert.ok(enemyShot.position[2] > b[2], "enemy casts must not put the camera behind the enemy row");
            }
        }
    }
});

/** Is a half-extent of `horiz` wide and `vert` tall inside the frustum at `distance`? */
function fits(horiz: number, vert: number, distance: number, fovDeg: number, aspect: number): boolean {
    if (distance <= 0) return horiz <= 0 && vert <= 0;
    const v = (fovDeg * Math.PI) / 180;
    const h = horizontalFov(fovDeg, aspect);
    return horiz / distance <= Math.sin(h / 2) + 1e-9 && vert / distance <= Math.sin(v / 2) + 1e-9;
}

test("horizontal FOV widens with aspect and collapses on portrait", () => {
    assert.ok(horizontalFov(FOV, DESKTOP) > (FOV * Math.PI) / 180);
    assert.ok(horizontalFov(FOV, PHONE_PORTRAIT) < (FOV * Math.PI) / 180);
});

test("the mirrored arena backdrop centres its painted landmark on the resting camera", () => {
    const repeat = 2.5;
    const cameraX = 5.2;
    const cameraZ = 14;
    const angle = Math.atan2(-cameraX, -cameraZ);
    const u = ((angle / (Math.PI * 2)) % 1 + 1) % 1;
    const repeatedU = u * repeat + showdownBackdropOffset(cameraX, cameraZ, repeat);
    // A half-integer is the source image's centre under mirrored repeat.
    assert.ok(Math.abs((repeatedU - 0.5) - Math.round(repeatedU - 0.5)) < 1e-9);
    assert.ok(Math.abs(showdownBackdropOffset(cameraX, cameraZ, repeat)) < 0.5);
    assert.equal(showdownBackdropOffset(cameraX, cameraZ, 0), 0);
});

test("the painted wall joins continuously behind both teams on reverse shots", () => {
    const mirror = (tile: number) => 1 - Math.abs(tile - 2 * Math.floor(tile / 2) - 1);
    for (const panoramic of [false, true]) {
        const count = showdownWallRepeat(panoramic);
        assert.ok(count > 0);
        for (const [x, z] of [[5.2, 14], [-5.2, -14], [3, -9], [0, 14]]) {
            const offset = showdownBackdropOffset(x, z, count);
            // The value and sampling direction must both match at the cylinder seam.
            for (const delta of [-.002, 0, .002]) {
                assert.ok(Math.abs(mirror(offset + delta) - mirror(offset + count + delta)) < 1e-9);
            }
        }
    }
});

test("fit distance puts the whole extent on screen, and no further", () => {
    for (const aspect of [DESKTOP, REPORTED, 4 / 3, 1, PHONE_PORTRAIT]) {
        for (const weight of Object.keys(SHOT_EXTENT) as (keyof typeof SHOT_EXTENT)[]) {
            const { horiz, vert } = SHOT_EXTENT[weight];
            const d = fitDistance(horiz, vert, FOV, aspect);
            assert.ok(fits(horiz, vert, d, FOV, aspect), `${weight} @${aspect.toFixed(2)} did not fit at ${d.toFixed(2)}`);
            assert.ok(!fits(horiz, vert, d * 0.98, FOV, aspect), `${weight} @${aspect.toFixed(2)} pulled back further than needed`);
        }
    }
});

test("the two frame axes are asked for independently", () => {
    // A wide, flat ground effect must not be charged for vertical room it does
    // not use. Fitting it as a sphere would demand the taller of the two.
    const flat = fitDistance(4.6, 0.5, FOV, DESKTOP);
    const ball = fitDistance(4.6, 4.6, FOV, DESKTOP);
    assert.ok(flat < ball, "a flat ring should sit closer than a ball of the same width");
});

test("a narrow viewport demands more distance than a wide one", () => {
    assert.ok(fitDistance(4.6, 2.8, FOV, PHONE_PORTRAIT) > fitDistance(4.6, 2.8, FOV, DESKTOP) * 2);
});

test("effect budget scales with the weight of the blow", () => {
    // The ordering is the point: a signature's ring needs room a jab does not,
    // and pulling back for every light hit drains the punch out of all of them.
    assert.ok(SHOT_EXTENT.super.horiz > SHOT_EXTENT.heavy.horiz);
    assert.ok(SHOT_EXTENT.heavy.horiz > SHOT_EXTENT.ranged.horiz);
    assert.ok(SHOT_EXTENT.ranged.horiz > SHOT_EXTENT.normal.horiz);
    assert.ok(SHOT_EXTENT.normal.horiz > SHOT_EXTENT.windup.horiz);
    // ShockRing in PetShowdownVfx3d opens to 0.7 + 4.6; a signature must clear it.
    assert.ok(SHOT_EXTENT.super.horiz >= 5.3);
});

test("shot weight picks the budget the beat draws on", () => {
    assert.equal(shotWeight({ superMove: true, heavy: true, ranged: true, windup: true }), "super");
    assert.equal(shotWeight({ superMove: false, heavy: true, ranged: false, windup: true }), "windup");
    assert.equal(shotWeight({ superMove: false, heavy: true, ranged: true, windup: false }), "heavy");
    assert.equal(shotWeight({ superMove: false, heavy: false, ranged: true, windup: false }), "ranged");
    assert.equal(shotWeight({ superMove: false, heavy: false, ranged: false, windup: false }), "normal");
});

test("a lunging body widens the shot but cannot drag the lens into orbit", () => {
    const victim: [number, number, number] = [0, 0, -4.1];
    const beside: [number, number, number] = [1.6, 0, -4.1];
    const acrossTheArena: [number, number, number] = [0, 0, 4.1];
    assert.ok(
        framedExtent(victim, [beside, victim], "normal").horiz >= SHOT_EXTENT.normal.horiz,
        "a caster beside its victim must not be cropped",
    );
    // 8.2 units apart: fitting both literally would exceed the arena shell, so
    // the far body is capped rather than allowed to dictate the distance.
    const far = framedExtent(victim, [acrossTheArena, victim], "normal");
    assert.ok(far.horiz <= 3.2 + 1.2 + 1e-9, "a far body must be capped, not fitted");
});

test("the beat that read as too zoomed now clears its effect", () => {
    // Reported case: a landed heavy, lens on the victim, at the viewport the
    // screenshot came from. The old rule was a flat 7.6-unit floor regardless of
    // viewport shape or how much the move actually threw.
    const OLD_SUBJECT_MIN = 7.6;
    const { horiz, vert } = framedExtent([0, 0, 0], [[0, 0, 0]], "heavy");
    assert.ok(!fits(horiz, vert, OLD_SUBJECT_MIN, FOV, REPORTED), "the old floor should NOT have fit the effect");
    assert.ok(fits(horiz, vert, fitDistance(horiz, vert, FOV, REPORTED), FOV, REPORTED));
    // And a signature has to open up further still than an ordinary heavy.
    const sig = SHOT_EXTENT.super;
    assert.ok(fitDistance(sig.horiz, sig.vert, FOV, REPORTED) > fitDistance(horiz, vert, FOV, REPORTED));
});

test("zero extent asks for no distance, so quiet beats keep their authored framing", () => {
    assert.equal(fitDistance(0, 0, FOV, DESKTOP), 0);
    assert.equal(fitDistance(-1, -1, FOV, DESKTOP), 0);
});

test("the lens opens on narrow viewports and is left alone on wide ones", () => {
    assert.equal(showdownFov(REPORTED), 48, "the reported desktop viewport must not change lens");
    assert.equal(showdownFov(DESKTOP), 48);
    assert.ok(showdownFov(1) > 48);
    assert.ok(showdownFov(PHONE_PORTRAIT) > showdownFov(1));
    // The elevated portrait master shot supports a wider lens while desktop
    // retains the original perspective.
    assert.ok(showdownFov(PHONE_PORTRAIT) <= 74);
    assert.ok(showdownFov(0.2) <= 74, "the ceiling must hold for any absurd aspect");
});

test("opening the lens keeps phone framing inside the arena shell", () => {
    // Containment clamps the camera at 18; the backdrop cylinder is at 19. A
    // landed heavy has to fit without the clamp silently eating the difference.
    const { horiz, vert } = SHOT_EXTENT.heavy;
    const fixed = fitDistance(horiz, vert, 48, PHONE_PORTRAIT);
    const responsive = fitDistance(horiz, vert, showdownFov(PHONE_PORTRAIT), PHONE_PORTRAIT);
    assert.ok(fixed > 18, "a fixed 48-degree lens could NOT frame this inside the shell");
    assert.ok(responsive <= 18, `responsive lens should fit inside containment, got ${responsive.toFixed(1)}`);
    const signature = SHOT_EXTENT.super;
    assert.ok(fitDistance(signature.horiz, signature.vert, showdownFov(PHONE_PORTRAIT), PHONE_PORTRAIT) <= 18, 'signature extent must fit too');
});

test("portrait master shot keeps all six bodies above the command deck", () => {
    const camera = new PerspectiveCamera(showdownFov(PHONE_PORTRAIT), PHONE_PORTRAIT, 0.1, 80);
    camera.position.set(...SHOWDOWN_PORTRAIT_FRAMING.position);
    camera.lookAt(0, 1, -0.6);
    camera.setViewOffset(390, 844, 0, Math.round(844 * SHOWDOWN_PORTRAIT_FRAMING.opticalShift), 390, 844);
    camera.updateMatrixWorld();
    assert.ok(camera.position.length() < 18);
    // Include one unit of silhouette width outside the left and right slots.
    for (const x of [-4.6, 0, 4.6]) for (const z of [-4.1, 4.1]) for (const y of [0, 2.7]) {
        const point = new Vector3(x, y, z).project(camera);
        assert.ok(Math.abs(point.x) < 1, 'body must fit horizontally');
        assert.ok(point.y > 0.08, 'feet must remain above the lower command/party panels');
        assert.ok(point.y < 0.8, 'head must remain below the top HUD');
    }
});
