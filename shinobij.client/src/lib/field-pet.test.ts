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
        const { width, height, hasAlpha } = await sharp(fileURLToPath(sheet)).metadata();
        assert.ok(hasAlpha && width === height && width % 8 === 0, id);
    }
});
