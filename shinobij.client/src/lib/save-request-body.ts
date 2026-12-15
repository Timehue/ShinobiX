/**
 * Gzip a player save's POST body before it leaves the browser.
 *
 * A long-played character's save is ~400-500 KB of JSON (battle history and
 * the many redeemed-reward receipt lists grow with play), and every autosave
 * uploads all of it. On a weak mobile connection that upload, plus the
 * server's work, can run past the 15 s request deadline; two misses in a row
 * raise the red "Couldn't save your progress" banner. Save JSON compresses
 * roughly 8-10x, so the same save leaves as ~50 KB.
 *
 * The server needs no change: Express's JSON parser inflates a
 * `Content-Encoding: gzip` body and still applies its 1 MB limit to the
 * inflated JSON, so an oversized save is refused exactly as before.
 *
 * Bodies under 64 KB (a new or lightly played character, and the hand-made
 * saves the browser tests read back as JSON), and browsers without
 * CompressionStream, send the plain string unchanged. Any compression failure also falls back to the plain string: this
 * helper can only make a save smaller, never stop one.
 */
export const SAVE_BODY_COMPRESS_MIN_CHARS = 64 * 1024;

export type SaveRequestBody = Readonly<{
    body: string | ArrayBuffer;
    headers: Readonly<Record<string, string>>;
}>;

type CompressionStreamCtor = new (format: "gzip") => TransformStream<Uint8Array, Uint8Array>;

function compressionStreamCtor(): CompressionStreamCtor | null {
    const ctor = (globalThis as { CompressionStream?: unknown }).CompressionStream;
    return typeof ctor === "function" ? ctor as CompressionStreamCtor : null;
}

export async function encodeSaveRequestBody(
    serializedBody: string,
    opts: { minChars?: number; compressionStream?: CompressionStreamCtor | null } = {},
): Promise<SaveRequestBody> {
    const plain: SaveRequestBody = { body: serializedBody, headers: {} };
    const minChars = opts.minChars ?? SAVE_BODY_COMPRESS_MIN_CHARS;
    if (serializedBody.length < minChars) return plain;
    const Compression = opts.compressionStream === undefined ? compressionStreamCtor() : opts.compressionStream;
    if (!Compression) return plain;
    try {
        const input = new Blob([serializedBody]).stream() as ReadableStream<Uint8Array>;
        const compressed = await new Response(input.pipeThrough(new Compression("gzip"))).arrayBuffer();
        // Never send a "compressed" body that is not actually smaller.
        if (compressed.byteLength === 0 || compressed.byteLength >= serializedBody.length) return plain;
        return { body: compressed, headers: { "Content-Encoding": "gzip" } };
    } catch {
        return plain;
    }
}
