import { strict as assert } from "node:assert";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { wildSheetName } from "../../../shared/first-pact-meadows";
import { PET_TACTICS_IDENTITIES } from "../../../shared/pet-tactics-catalog";
import type { PetRarity } from "../types/pet";
import { petCombatModel } from "./pet-3d-models";

it("each pet has eight separate views of idle, walk and run with clear frame edges", async () => {
    for (const [id, name, , rarity] of PET_TACTICS_IDENTITIES) {
        const model = petCombatModel({ id, name, rarity: rarity as PetRarity });
        assert.equal(model?.visualId, id);
        const sheet = new URL("../assets/first-pact/journey/" + wildSheetName(id) + ".webp", import.meta.url);
        const { data, info } = await sharp(fileURLToPath(sheet)).raw().toBuffer({ resolveWithObject: true });
        const side = 96;
        assert.deepEqual([info.width, info.height, info.channels], [8 * side, 24 * side, 4], id);
        const rows = new Set<string>();
        for (let row = 0; row < 24; row++) {
            const frames = new Set<string>();
            for (let col = 0; col < 8; col++) {
                const alpha = Buffer.alloc(side * side);
                let border = 0;
                for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
                    const value = data[((row * side + y) * info.width + col * side + x) * 4 + 3];
                    alpha[y * side + x] = value;
                    if (x < 3 || y < 3 || x >= side - 3 || y >= side - 3) border = Math.max(border, value);
                }
                assert.ok(alpha.some(a => a > 128), id + " empty pose");
                assert.ok(border < 24, id + " frame bleed in row " + row + " cell " + col);
                frames.add(alpha.toString("base64"));
            }
            assert.equal(frames.size, 8, id + " repeated frame in row " + row);
            rows.add([...frames].join("|"));
        }
        assert.equal(rows.size, 24, id + " duplicated direction or gait");
    }
});
