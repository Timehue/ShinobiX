import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { COAST_SPECIALTY_GOODS } from "../../../shared/coast-broker-catalog";
import { COAST_FACTION_NAMES, type CoastFaction } from "../../../shared/coast-factions";
import { COAST_RALLY_STANDARD_ART, COAST_TIDE_COIN_ART, coastCrestArt, coastGoodArt } from "./coast-faction-art";

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), "../../public");

test("every faction crest, the Tide Coin and every specialty good is painted", () => {
    const factions = Object.keys(COAST_FACTION_NAMES) as CoastFaction[];
    assert.equal(factions.length, 5);
    for (const faction of factions) assert.ok(existsSync(join(PUBLIC, coastCrestArt(faction))), faction);
    assert.ok(existsSync(join(PUBLIC, COAST_TIDE_COIN_ART)));
    assert.ok(existsSync(join(PUBLIC, COAST_RALLY_STANDARD_ART)));
    for (const good of COAST_SPECIALTY_GOODS) {
        const art = coastGoodArt(good.id);
        assert.ok(art, `${good.id} has an icon`);
        assert.ok(existsSync(join(PUBLIC, art)), art);
    }
    assert.equal(coastGoodArt("banner:not-a-good"), "");
});
