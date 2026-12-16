import test from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { encodeSaveRequestBody, SAVE_BODY_COMPRESS_MIN_CHARS } from "./save-request-body";

function bigSave(): string {
    const battleHistory = Array.from({ length: 4000 }, (_, i) => ({ id: `battle-${i}`, won: i % 3 !== 0, at: 1797300000000 + i * 61_000 }));
    return JSON.stringify({ character: { name: "Tester", ryo: 1234, battleHistory } });
}

test("a large save body is gzipped and inflates back to the exact JSON", async () => {
    const json = bigSave();
    assert.ok(json.length > SAVE_BODY_COMPRESS_MIN_CHARS);
    const encoded = await encodeSaveRequestBody(json);
    assert.equal(encoded.headers["Content-Encoding"], "gzip");
    assert.ok(encoded.body instanceof ArrayBuffer);
    const bytes = Buffer.from(encoded.body as ArrayBuffer);
    assert.ok(bytes.length < json.length / 4, `expected strong compression, got ${bytes.length} of ${json.length}`);
    assert.equal(gunzipSync(bytes).toString("utf8"), json);
});

test("a non-ASCII save round-trips byte for byte", async () => {
    const json = JSON.stringify({ character: { name: "Tester", title: "影の守り手 ★", notes: "é".repeat(SAVE_BODY_COMPRESS_MIN_CHARS) } });
    const encoded = await encodeSaveRequestBody(json);
    assert.equal(encoded.headers["Content-Encoding"], "gzip");
    assert.equal(gunzipSync(Buffer.from(encoded.body as ArrayBuffer)).toString("utf8"), json);
});

test("a small save body is sent as the plain string", async () => {
    const json = JSON.stringify({ character: { name: "Tester" } });
    const encoded = await encodeSaveRequestBody(json);
    assert.equal(encoded.body, json);
    assert.deepEqual(encoded.headers, {});
});

test("without CompressionStream the plain string is sent", async () => {
    const json = bigSave();
    const encoded = await encodeSaveRequestBody(json, { compressionStream: null });
    assert.equal(encoded.body, json);
    assert.deepEqual(encoded.headers, {});
});

test("a compression failure falls back to the plain string instead of failing the save", async () => {
    const json = bigSave();
    class Broken { constructor() { throw new Error("no gzip here"); } }
    const encoded = await encodeSaveRequestBody(json, { compressionStream: Broken as never });
    assert.equal(encoded.body, json);
    assert.deepEqual(encoded.headers, {});
});
