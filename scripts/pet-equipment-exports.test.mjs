import { strict as assert } from "node:assert";
import test from "node:test";
import * as saved from "../api/_pet-sim/pet-config.ts";
import * as battle from "../api/_pet-sim/pet-battle-gear.ts";

// Some consumers load the generated server tables from an ES module.
// The established configuration module must expose the same gear, by name.
test("the pet catalog keeps every named battle export", () => {
    for (const [name, value] of Object.entries(battle)) {
        if (name === "default" || name === "module.exports") continue;
        assert.equal(saved[name], value, name);
    }
    assert.equal(saved.petPvpGearById("pvp-aegis-pendant").shieldStartPctOfHp, 25);
    assert.equal(saved.petConsumableById("consum-smoke-pellet").effect, "mitigate");
});
