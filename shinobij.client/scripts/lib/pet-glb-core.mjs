/**
 * Dependency-free GLB helpers (plain Node, no tsx): parse/encode and
 * stripTechniqueTakes. pet-animation-authoring.mjs re-exports them.
 */
export const align4 = (value) => (value + 3) & ~3;

export function invariant(condition, message) {
    if (!condition) throw new Error(message);
}

export function parseGlb(file, id) {
    invariant(file.readUInt32LE(0) === 0x46546c67, `${id}: missing GLB magic`);
    invariant(file.readUInt32LE(4) === 2, `${id}: expected glTF 2.0`);
    const jsonLength = file.readUInt32LE(12);
    invariant(file.readUInt32LE(16) === 0x4e4f534a, `${id}: JSON chunk missing`);
    const json = JSON.parse(file.subarray(20, 20 + jsonLength).toString("utf8").replace(/[\0\s]+$/u, ""));
    const binHeader = 20 + jsonLength;
    invariant(file.readUInt32LE(binHeader + 4) === 0x004e4942, `${id}: BIN chunk missing`);
    const binLength = file.readUInt32LE(binHeader);
    return { json, bin: file.subarray(binHeader + 8, binHeader + 8 + binLength) };
}

/**
 * The GLB as it was before author-pet-technique-takes.mjs appended its move
 * takes: those takes sit wholly after `extras.techniqueTakeBoundary`, so the
 * reviewed core bank is recovered exactly. Returns the input when it has none.
 * Tests that pin a reviewed repair chain compare against this.
 */
export function stripTechniqueTakes(file) {
    const bytes = Buffer.isBuffer(file) ? file : Buffer.from(file);
    const { json, bin } = parseGlb(bytes, "technique takes");
    const boundary = json.extras?.techniqueTakeBoundary;
    if (!boundary) return bytes;
    const takeNames = new Set(json.extras.techniqueTakes ?? []);
    json.accessors = json.accessors.slice(0, boundary.accessorCount);
    json.bufferViews = json.bufferViews.slice(0, boundary.bufferViewCount);
    json.animations = json.animations.filter((animation) => !takeNames.has(animation.name));
    delete json.extras.techniqueTakeBoundary;
    delete json.extras.techniqueTakes;
    json.buffers = [{ ...json.buffers[0], byteLength: boundary.bufferByteLength ?? boundary.binLength }, ...json.buffers.slice(1)];
    return Buffer.from(encodeGlb(json, bin.subarray(0, boundary.binLength)));
}

export function encodeGlb(json, binary) {
    const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
    const jsonLength = align4(jsonBytes.byteLength);
    const binLength = align4(binary.byteLength);
    const output = new Uint8Array(12 + 8 + jsonLength + 8 + binLength);
    const view = new DataView(output.buffer);
    view.setUint32(0, 0x46546c67, true);
    view.setUint32(4, 2, true);
    view.setUint32(8, output.byteLength, true);
    view.setUint32(12, jsonLength, true);
    view.setUint32(16, 0x4e4f534a, true);
    output.fill(0x20, 20, 20 + jsonLength);
    output.set(jsonBytes, 20);
    const binHeader = 20 + jsonLength;
    view.setUint32(binHeader, binLength, true);
    view.setUint32(binHeader + 4, 0x004e4942, true);
    output.set(binary, binHeader + 8);
    return output;
}
