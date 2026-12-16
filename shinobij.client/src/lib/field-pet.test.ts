import { strict as assert } from "node:assert";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { wildSheetName } from "../../../shared/first-pact-meadows";
import { PET_TACTICS_IDENTITIES } from "../../../shared/pet-tactics-catalog";
import type { PetRarity } from "../types/pet";
import { petCombatModel } from "./pet-3d-models";

it("every catalog pet resolves to a directional idle and walking sheet", async () => {
    for (const [id, name, , rarity] of PET_TACTICS_IDENTITIES) {
        const model = petCombatModel({ id, name, rarity: rarity as PetRarity });
        assert.equal(model?.visualId, id);
        const sheet = new URL("../assets/first-pact/journey/" + wildSheetName(id) + ".webp", import.meta.url);
        const { data, info } = await sharp(fileURLToPath(sheet)).raw().toBuffer({ resolveWithObject: true });
        assert.deepEqual([info.width, info.height, info.channels], [352, 352, 4], id);
        for (let row = 0; row < 4; row++) {
            const frames = new Set<string>();
            for (let col = 0; col < 4; col++) {
                const alpha = Buffer.alloc(88 * 88);
                for (let y = 0; y < 88; y++) for (let x = 0; x < 88; x++) {
                    alpha[y * 88 + x] = data[((row * 88 + y) * 352 + col * 88 + x) * 4 + 3];
                }
                assert.ok(alpha.some(a => a > 128), id + " empty pose");
                assert.ok(alpha.subarray(86 * 88).every(a => a < 24), id + " bottom gutter");
                frames.add(alpha.toString("base64"));
            }
            assert.ok(frames.size >= 2, id + " static row " + row);
        }
    }
});
