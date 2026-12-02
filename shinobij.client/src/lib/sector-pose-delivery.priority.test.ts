import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

/*
 * The decode order through the real loadPackedImage path: fetch, hash check,
 * the worker, and the shared page cache. Only the browser edges are stubbed
 * (network, Worker, decoded bitmaps). Each worker answers one page at a
 * time, when the test releases it, as the real ones do. There are two: one
 * that only the player's own figure uses, and one for everything.
 */

const decoded: string[] = [];
const releases: Array<() => void> = [];
const bodies = new Map<string, Uint8Array>();
const fetched = new Map<string, RequestPriority | undefined>();

class FakeWorker {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onerror: (() => void) | null = null;
    postMessage(message: { bytes: ArrayBuffer }) {
        const label = new TextDecoder().decode(message.bytes);
        releases.push(() => {
            decoded.push(label);
            this.onmessage?.({ data: { sheet: {close() {}} } });
        });
    }
    terminate() {}
}
Object.assign(globalThis, {
    Worker: FakeWorker,
    ImageData: class {},
    fetch: async (url: string, init?: RequestInit) => {
        const body = bodies.get(url.split("/").pop()!);
        if (body) fetched.set(new TextDecoder().decode(body), init?.priority);
        return body ? new Response(body.slice(), { status: 200 }) : new Response(null, { status: 404 });
    },
});
// Node hashes on its thread pool, so under load pages can finish hashing out of order and take
// the free worker in the wrong order. Hash on this thread so each page reaches the queue in turn.
(globalThis.crypto.subtle as { digest: SubtleCrypto["digest"] }).digest = async (_algorithm, data) => {
    const hash = createHash("sha256").update(new Uint8Array(data as ArrayBuffer)).digest();
    return hash.buffer.slice(hash.byteOffset, hash.byteOffset + hash.length);
};
URL.createObjectURL = () => "blob:fake";
URL.revokeObjectURL = () => {};

/** A page whose bytes carry its own label, served under its content hash. */
function page(label: string) {
    const body = new TextEncoder().encode(label);
    const file = createHash("sha256").update(body).digest("hex") + ".264";
    bodies.set(file, body);
    return { file, cell: [8, 8], frames: 1, cols: 1 };
}
const settle = async () => { for (let i = 0; i < 50; i++) await new Promise(resolve => setImmediate(resolve)); };
/** Release the worker one page at a time until every request has decoded. */
async function drain() {
    for (let guard = 0; guard < 50; guard++) {
        await settle();
        const next = releases.shift();
        if (!next) return;
        next();
    }
}

test("the player's own page decodes ahead of other figures and warm-up pages", async () => {
    const { loadPackedImage } = await import("./sector-pose-delivery");
    decoded.length = 0;
    const loads = [
        loadPackedImage("/art/peer-a/", page("peer-a idle"), 1), // takes the free worker
        loadPackedImage("/art/self/", page("self warm"), 2),
        loadPackedImage("/art/peer-b/", page("peer-b idle"), 1),
        loadPackedImage("/art/self/", page("self idle"), 0),
    ];
    await drain();
    const images = await Promise.all(loads);
    assert.deepEqual(decoded, ["peer-a idle", "self idle", "peer-b idle", "self warm"]);
    images.forEach(image => image.release());
});

test("the player's page decodes on its own worker while a crowd page is still decoding", async () => {
    const { loadPackedImage } = await import("./sector-pose-delivery");
    decoded.length = 0;
    const loads = [
        loadPackedImage("/art/peer-f/", page("peer-f creature"), 1),
        loadPackedImage("/art/peer-g/", page("peer-g idle"), 1),
    ];
    await settle();
    loads.push(loadPackedImage("/art/self/", page("self walk"), 0));
    await settle();
    // peer-f is still on its worker; the player's walk page is already on the other.
    assert.equal(releases.length, 2, "two decodes in flight: the crowd page and the player's page");
    releases.splice(1, 1)[0]!();
    await settle();
    assert.deepEqual(decoded, ["self walk"], "the player's page finished without waiting for peer-f");
    await drain();
    const images = await Promise.all(loads);
    assert.deepEqual(decoded, ["self walk", "peer-f creature", "peer-g idle"]);
    images.forEach(image => image.release());
});

test("a warm-up page the player now needs is raised, not decoded twice", async () => {
    const { loadPackedImage } = await import("./sector-pose-delivery");
    decoded.length = 0;
    const start = page("self start-walk");
    const loads = [
        loadPackedImage("/art/peer-c/", page("peer-c idle"), 1), // takes the free worker
        loadPackedImage("/art/peer-d/", page("peer-d idle"), 1),
        loadPackedImage("/art/self/", start, 2),                 // queued behind peer-d
    ];
    await settle();
    // The player presses a direction: the figure asks for the same start page now.
    loads.push(loadPackedImage("/art/self/", start, 0));
    await drain();
    const images = await Promise.all(loads);
    assert.deepEqual(decoded, ["peer-c idle", "self start-walk", "peer-d idle"]);
    assert.equal(images[2]!.image, images[3]!.image, "both asks share one decoded page");
    images.forEach(image => image.release());
});

test("the network hint follows the same order: own figure high, warm-up low", async () => {
    const { loadPackedImage } = await import("./sector-pose-delivery");
    const loads = [
        loadPackedImage("/art/self/", page("self run"), 0),
        loadPackedImage("/art/peer-e/", page("peer-e idle"), 1),
        loadPackedImage("/art/self/", page("self warm-brake"), 2),
    ];
    await drain();
    const images = await Promise.all(loads);
    assert.equal(fetched.get("self run"), "high");
    assert.equal(fetched.get("peer-e idle"), "auto");
    assert.equal(fetched.get("self warm-brake"), "low");
    images.forEach(image => image.release());
});

test("playback can take an independent lease on a decoded warm page in the same frame", async () => {
    const { loadPackedImage, retainDecodedPage } = await import("./sector-pose-delivery");
    const folder = "/art/first-step/";
    const start = {...page("warmed departure"), cell:[128,128], cols:16, frames:256};
    const loading = loadPackedImage(folder, start, 2);
    assert.equal(retainDecodedPage(folder, start), undefined);
    await drain();
    const warm = await loading;
    const playing = retainDecodedPage(folder, start);
    assert.ok(playing);
    assert.equal(playing.image, warm.image);
    warm.release();
    const other = retainDecodedPage(folder, start);
    assert.ok(other);
    other.release();
    playing.release();
    // This sheet exceeds the idle cache budget and retires with its final lease.
    assert.equal(retainDecodedPage(folder, start), undefined);
});
