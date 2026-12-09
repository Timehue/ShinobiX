import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { COAST_EXPEDITIONS } from "../../../shared/coast-expeditions";
import { COAST_WARLORD_RUNS } from "../../../shared/coast-warlord-trials";
import { battlefieldAiSprite } from "./battlefield-actor-art";
import { resolveTowerEnemyPortrait } from "./ai-fight-art";

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), "../../public");

test("every Coast champion and Warlord trial boss fights with its own painted sprite and portrait", () => {
    const champions = [...Object.values(COAST_EXPEDITIONS), ...Object.values(COAST_WARLORD_RUNS)].map((def) => def.champion.visual);
    assert.equal(champions.length, 9);
    assert.equal(new Set(champions).size, 9, "no two share a look");
    for (const visual of champions) {
        assert.match(visual, /^coast-boss-/);
        const sprite = battlefieldAiSprite(visual)!;
        const portrait = resolveTowerEnemyPortrait(visual, {})!;
        assert.equal(sprite, `/coast/bosses/${visual}-idle.webp`);
        assert.equal(portrait, `/coast/bosses/${visual}.webp`);
        assert.ok(existsSync(join(PUBLIC, sprite)), `${sprite} is painted`);
        assert.ok(existsSync(join(PUBLIC, portrait)), `${portrait} is painted`);
    }
});
