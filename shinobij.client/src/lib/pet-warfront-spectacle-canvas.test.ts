import assert from "node:assert/strict";
import test from "node:test";
import { cachedPetElementImpactGeometry } from "./pet-element-impact-texture";
import { PET_ELEMENT_IMPACT_ATLAS_COLUMNS, PET_ELEMENT_IMPACT_ATLAS_ROWS, PET_ELEMENT_IMPACT_CELL_SIZE, petElementImpactPoint, petElementImpactUvCell } from "./pet-element-vfx";
import { warfrontElementSignature } from "./pet-warfront-spectacle";
import { drawWarfrontElementResult, drawWarfrontElementTell, drawWarfrontElementTravel } from "./pet-warfront-spectacle-canvas";

function recordingContext() {
    const calls: { method: string; args: unknown[] }[] = [];
    const state: Record<string, unknown> = {};
    const context = new Proxy(state, {
        get(target, key: string) {
            if (key in target) return target[key];
            return (...args: unknown[]) => { calls.push({ method: key, args }); };
        },
    }) as unknown as CanvasRenderingContext2D;
    return { context, calls };
}

test("lightning draws stable branching geometry while water retains ripples", () => {
    const lightning = recordingContext();
    const repeat = recordingContext();
    const water = recordingContext();
    drawWarfrontElementTell(lightning.context, warfrontElementSignature("Lightning"), 40, 20, 24, 0.8, 3);
    drawWarfrontElementTell(repeat.context, warfrontElementSignature("Lightning"), 40, 20, 24, 0.8, 3);
    drawWarfrontElementTell(water.context, warfrontElementSignature("Water"), 40, 20, 24, 0.8, 3);
    assert.deepEqual(lightning.calls, repeat.calls, "pausing/replaying a move must not randomize its branches");
    assert.equal(lightning.calls.filter((call) => call.method === "lineTo").length, 15);
    assert.equal(lightning.calls.filter((call) => call.method === "ellipse").length, 0);
    assert.equal(water.calls.filter((call) => call.method === "ellipse").length, 2);
});

test("wind travel has a filled crescent and a readable core that arrives at the target", () => {
    const { context, calls } = recordingContext();
    drawWarfrontElementTravel(context, warfrontElementSignature("Wind"), 0, 0, 100, 30, 1, 1, 3);
    assert.ok(calls.some((call) => call.method === "fill"), "a filled blade remains legible at arena scale");
    assert.ok(calls.filter((call) => call.method === "stroke").length >= 3);
    assert.ok(calls.some((call) => call.method === "lineTo" && call.args[0] === 100 && call.args[1] === 30));
});

test("all move families clear completely and keep draw state balanced", () => {
    for (const element of ["Fire", "Water", "Wind", "Earth", "Lightning", "None"]) {
        const signature = warfrontElementSignature(element);
        const cleared = recordingContext();
        drawWarfrontElementTell(cleared.context, signature, 0, 0, 20, 0, 3);
        drawWarfrontElementTravel(cleared.context, signature, 0, 0, 100, 30, 0, 0, 3);
        drawWarfrontElementResult(cleared.context, signature, 100, 30, 20, 0, 0, 4, 3);
        assert.equal(cleared.calls.length, 0, `${element} must not leave residual graphics`);
        const active = recordingContext();
        drawWarfrontElementResult(active.context, signature, 100, 30, 20, 1, 0.5, 4, 3);
        assert.equal(active.calls.filter((call) => call.method === "save").length, active.calls.filter((call) => call.method === "restore").length);
        for (const { args } of active.calls) for (const argument of args) {
            if (typeof argument === "number") assert.ok(Number.isFinite(argument));
        }
    }
});

test("a focused attack has one advancing tip and a short fading wake on its true flight line", () => {
    for (const element of ["Fire", "Water", "Wind", "Earth", "Lightning", "None"]) {
        const signature = warfrontElementSignature(element);
        for (const distance of [1.5, 55, 515]) {
            for (const progress of [0, .04, .6, 1]) {
                const painted = recordingContext();
                const ordinary = recordingContext();
                const render = (c: CanvasRenderingContext2D, focused: boolean) =>
                    drawWarfrontElementTravel(c, signature, 41, 17, 41 + distance, 17, progress, .65, 8, focused);
                render(painted.context, true);
                render(ordinary.context, false);
                const { calls } = painted;
                if (!progress) {
                    assert.equal(calls.length, 0, "nothing should be ahead of a shot at release");
                    continue;
                }
                const head = calls.find(({ method }) => method === "translate");
                const tail = calls.find(({ method }) => method === "moveTo");
                assert.ok(head && tail);
                const [x, y] = head.args.map(Number);
                assert.ok(Math.abs(x - 41 - distance * progress) < 1e-6);
                assert.ok(Math.abs(y - 17 - 2 * (1 - progress) * progress * distance * signature.travelBend) < 1e-6);
                assert.ok(Math.abs(x - Number(tail.args[0])) <= 48.001);
                assert.deepEqual(head, ordinary.calls.find(({ method }) => method === "translate"));
                assert.deepEqual(head.args, calls.filter(({ method }) => method === "lineTo")[4].args);
                assert.equal(calls.filter(({ method }) => method === "save").length, 1);
                assert.equal(calls.at(-1)?.method, "restore");
                const paused = recordingContext();
                render(paused.context, true);
                assert.deepEqual(calls, paused.calls);
            }
        }
    }
});

test("a stationary self cast does not draw a false horizontal shot", () => {
    const draw = recordingContext();
    drawWarfrontElementTravel(draw.context, warfrontElementSignature("Earth"), 3, 7, 3, 7, 1, 1, 2);
    assert.deepEqual(draw.calls, []);
});

test("the painted flash lands on the target at every scale and incoming angle in both renderers", () => {
    const atlas = {} as CanvasImageSource;
    const size = PET_ELEMENT_IMPACT_CELL_SIZE;
    for (const element of ["Fire", "Water", "Wind", "Earth", "Lightning"]) {
        const signature = warfrontElementSignature(element);
        const cell = petElementImpactUvCell(element)!;
        const [x, y] = petElementImpactPoint(cell);
        const { position: p, uv } = cachedPetElementImpactGeometry(element)!.attributes;
        // Interpolate from the top left to the plane's local origin.
        const du = (uv.getX(1) - uv.getX(0)) / (p.getX(1) - p.getX(0));
        const dv = (uv.getY(2) - uv.getY(0)) / (p.getY(2) - p.getY(0));
        const u = (uv.getX(0) - p.getX(0) * du) * PET_ELEMENT_IMPACT_ATLAS_COLUMNS - cell.column;
        const v = (1 - uv.getY(0) + p.getY(0) * dv) * PET_ELEMENT_IMPACT_ATLAS_ROWS - cell.row;
        assert.ok(Math.abs(u * size - x) < .001 && Math.abs(v * size - y) < .001);
        for (const angle of [-2.2, 0, 1.5]) {
            for (const strength of [1, .45, .08]) {
                const { context, calls } = recordingContext();
                drawWarfrontElementResult(context, signature, 14, 19, 24, strength, 0, 0, 3, atlas, angle);
                const index = calls.findIndex(call => call.method === "drawImage");
                assert.ok(index > 0);
                assert.deepEqual(calls[index - 1], { method: "rotate", args: [angle] });
                const [image, sx, sy, sw, sh, left, top, width, height] = calls[index].args as [CanvasImageSource, ...number[]];
                assert.equal(image, atlas);
                assert.deepEqual([sx, sy, sw, sh], [cell.column * size, cell.row * size, size, size]);
                assert.ok(Math.abs(left + u * width) < .001 && Math.abs(top + v * height) < .001);
            }
        }
    }
    assert.equal(cachedPetElementImpactGeometry("None"), null);
});
