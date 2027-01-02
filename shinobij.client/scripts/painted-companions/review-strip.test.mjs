import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { checkStrip } from "./review-strip.mjs";

const render = (left, right) => sharp({
    create: { width: 32, height: 16, channels: 4, background: "#0000" },
}).composite([left, right].filter(Number.isFinite).map(x => ({
    input: { create: { width: 6, height: 7, channels: 4, background: "#ffff" } }, left: x, top: 3,
}))).png().toBuffer();

test("field export checks each cell individually, including the last one", async () => {
    const check = async (a, b) => checkStrip(await render(a, b), "test", 16, 2, 1, true);
    await check(3, 24);
    await assert.rejects(check(3, 19), /repeats/);
    await assert.rejects(check(3), /empty/);
    await assert.rejects(check(3, 26), /edge/);
    await assert.rejects(check(10, 24), /edge/);
    await assert.rejects(checkStrip(await render(3, 24), "test", 16, 1, 1), /width/);
});
