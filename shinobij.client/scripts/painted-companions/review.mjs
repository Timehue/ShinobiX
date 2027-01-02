import sharp from "sharp";
import { resolve } from "node:path";
import { writeFile } from "node:fs/promises";

const root = resolve(import.meta.dirname, "../../../.ci-evidence/companions");
export async function inspectField(id, battle = false, from = resolve(root, id)) {
    if (!/^[a-z]+-[a-z0-9-]+$/.test(id)) throw Error("Invalid companion id");
    const path = name => resolve(from, (battle ? "battle-" : "") + name);
    const { data, info } = await sharp(path("field.png")).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const size = info.width / 8;
    if (!Number.isInteger(size) || info.height !== size * 24) throw Error("Field dimensions " + id);
    const target = Buffer.alloc(size * size * 4 * 128);
    const pieces = new Uint32Array(size * size), flags = new Uint8Array(size * size);
    const cells = [];
    let saved = 0;
    for (let row = 0; row < 24; row++) for (let col = 0; col < 8; col++) {
        const angular = Math.floor(row / 3) * 45;
        const offset = row * size * info.width + col * size;
        let minX = size, minY = size, maxX = 0, maxY = 0;
        const components = [];
        for (let y = 0; y < size; y++) {
            const start = (offset + y * info.width) * 4;
            if (row % 3) data.copy(target, ((saved + y) * info.width + col * size) * 4, start, start + size * 4);
            for (let x = 0; x < size; x++) {
                const solid = data[start + x * 4 + 3] >= 82;
                flags[y * size + x] = Number(solid);
                if (solid) {
                    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
                    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
                }
            }
        }
        for (let i = 0; i < flags.length; i++) if (flags[i]) {
            flags[i] = 0;
            let n = 1;
            pieces[0] = i;
            for (let p = 0; p < n; p++) {
                const point = pieces[p];
                for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) {
                    const next = point + j * size + k;
                    if (flags[next]) { flags[next] = 0; pieces[n++] = next; }
                }
            }
            components.push(n);
        }
        components.sort((a, b) => b - a);
        const bounds = [minX, minY, maxX, maxY];
        if (!components.length || components[0] < size || minX <= 0 || minY <= 0 || maxX >= size - 1 || maxY >= size - 1) throw Error(id + ": empty or cropped " + [row, col]);
        cells.push({ angular, action: ["idle", "walk", "run"][row % 3], col, bounds, components });
        if (row % 3 && col === 7) saved += size;
    }
    const raw = { width: size * 8, height: size * 16, channels: 4 };
    const image = sharp(target, { raw }).flatten({ background: "#49474a" });
    await image.clone().resize(896).webp({ quality: 92 }).toFile(path("directions.webp"));
    const rows = [0, 2, 4, 5, 6, 8, 10, 12, 13, 14];
    const crop = (c, r, y, height, width) => sharp(target, { raw })
        .extract({ left: c * size, top: r * size + y, width: size, height })
        .flatten({ background: "#49474a" }).resize(width).png().toBuffer();
    const tiles = rows.flatMap((r, i) => [0, 2, 4, 6].map(async (c, j) => ({
        input: await crop(c, r, size / 2, size / 2, 320),
        left: j * 320, top: i * 160,
    })));
    await sharp({ create: { width: 1280, height: 160 * rows.length, channels: 3, background: "#49474a" } })
        .composite(await Promise.all(tiles)).webp({ quality: 93 }).toFile(path("contacts.webp"));
    // Every motion frame, then a magnified contact point at the end of
    // each row. Walk and gallop are adjacent for each of the eight angles.
    const line = 86, large = 224, background = "#49474a";
    const detail = Array.from({ length: 16 }, async (_, r) => {
        const col = [2, 6, 5, 1, 3, 7, 0, 4][r % 8];
        const feet = cells[(Math.floor(r / 2) * 3 + 1 + r % 2) * 8 + col].bounds[3];
        const h = Math.floor(line / large * size);
        const y = Math.max(0, Math.min(size - h, feet + 4 - h));
        return { input: await crop(col, r, y, h, large), left: 8 * line + 2, top: line * r };
    });
    await sharp({ create: { width: line * 8 + 2 + large, height: line * 16, channels: 3, background } })
        .composite([{ input: await image.clone().resize(line * 8).png().toBuffer(), left: 0, top: 0 },
            ...await Promise.all(detail)]).webp({ quality: 94 }).toFile(path("motion.webp"));
    const other = cells.map(c => c.components[1] ?? 0);
    const report = { id, cells, maxIsland: Math.max(...other), islands: other.filter(n => n >= 4).length };
    await writeFile(path("coverage.json"), JSON.stringify(report, null, 2) + "\n");
    console.log(id, report.maxIsland, report.islands);
    return report;
}
if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
    for (const id of process.argv.slice(2).filter(a => a !== "--battle")) await inspectField(id, process.argv.includes("--battle"));
}
