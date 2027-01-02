import assert from "node:assert/strict";
import sharp from "sharp";
import { resolve } from "node:path";
import { wildSheetName } from "../../../shared/first-pact-meadows.ts";
import { client, distancePath } from "./manifest.mjs";

// Reopen the compressed strips that a player receives. An intact source
// render alone can't rule out a duplicate frame or clipped edge on export.
export async function checkStrip(image, name, size, columns, rows, distinct = false) {
    const { data, info } = await sharp(image).extractChannel("alpha").raw().toBuffer({ resolveWithObject: true });
    assert.equal(info.width, size * columns, name + " width");
    assert.equal(info.height, size * rows, name + " height");
    for (let row = 0; row < rows; row++) {
        const seen = [];
        for (let col = 0; col < columns; col++) {
            let count = 0;
            const cell = distinct ? Buffer.allocUnsafe(size * size) : null;
            for (let y = 0; y < size; y++) {
                const start = (row * size + y) * info.width + col * size;
                if (cell) data.copy(cell, y * size, start, start + size);
                for (let x = 0; x < size; x++) {
                    if (data[start + x] < 40) continue;
                    if (x === 0 || y === 0 || x === size - 1 || y === size - 1) {
                        throw Error(name + " touches the edge at row " + row + ", column " + col);
                    }
                    count++;
                }
            }
            assert(count > size, name + " empty cell at " + row + "," + col);
            if (cell) {
                assert(!seen.some(frame => frame.equals(cell)), name + " repeats a frame in row " + row);
                seen.push(cell);
            }
        }
    }
}

export async function checkPetStrips(id, sourcePath, root = client) {
    const atlas = distancePath(sourcePath).replace("warfront-lod/", "warfront-impostors/").replace(/\.glb$/, ".webp");
    await checkStrip(resolve(root, "public", atlas), id + " Warfront", 128, 4, 4);
    await checkStrip(resolve(root, "public/pet-capture", id + ".webp"), id + " capture", 256, 4, 1);
    await checkStrip(resolve(root, "public/pet-rally", id + ".webp"), id + " Rally", 192, 6, 1);
    await checkStrip(resolve(root, "src/assets/first-pact/journey", wildSheetName(id) + ".webp"),
        id + " field", 96, 8, 24, true);
}
