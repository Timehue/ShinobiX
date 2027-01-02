import { checkPanels } from "./check-panels.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import { companionDelivery, contourStudies } from "./catalog.mjs";
import { runtimePetModels } from "../lib/pet-runtime-audit.mjs";
import { mantles } from "./shoulder-plumes.mjs";
import { petElements } from "./affinity.mjs";
import { client, fingerprint } from "./manifest.mjs";

test("rounded coats keep both skeletons, move banks and distance budgets", async () => {
    assert.deepEqual(Object.keys(mantles).sort(), [...contourStudies].sort());
    assert.equal(new Set(Object.values(mantles).map(profile => profile.join(","))).size, contourStudies.length);
    const root = resolve(client, "public/pet-models");
    for (const id of contourStudies) {
        const { model, path } = runtimePetModels.find(r => r.pet.id === id);
        const build = async low => {
            const source = readFileSync(low ? resolve(root, "warfront-lod", relative(root, path)) : path);
            const file = await companionDelivery(source, id, model.yawOffset, low, sculpture => {
                checkPanels(sculpture);
                const { geometry } = sculpture;
                const solid = petElements.get(id) === "Earth";
                // The seal family has paired shoulder fins. The runners now
                // have a continuous neck and their own cheek or whisker fans.
                const seal = Boolean(sculpture.pet.design?.seal);
                const soft = new Set(["cheek fan", "whisker", "beard"]);
                const locks = geometry.sections.filter(({ name }) => seal
                    ? name === (solid ? "mineral" : "shoulder plume")
                    : soft.has(name));
                if (seal) assert.equal(locks.length, mantles[id][0] * 2, id);
                else {
                    assert(geometry.sections.some(p => p.name === "ruff"), id + " neck");
                    assert(locks.length >= 2, id + " face");
                }
                for (const { first, rings, stride } of locks) {
                    const joints = [...geometry.joints.keys()];
                    const moving = vertex => {
                        // The owner may follow the spine in the packed influence list.
                        const start = vertex * 4;
                        return geometry.ids.subarray(start, start + 4).some((bone, i) =>
                            geometry.fractions[start + i] > 0 && joints[bone].startsWith("flow_ruff_"));
                    };
                    assert.equal(moving(first), false, id + " unanchored shoulder");
                    assert.equal(moving(first + rings * stride), !(seal && solid), id + " tip skin");
                }
            }, true);
            return fingerprint(source, file, id);
        };
        const full = await build(false);
        const battle = await build(true);
        assert.equal(full.anatomySha256, battle.anatomySha256, id);
        assert(battle.triangles <= Math.min(15000, full.triangles * .4), id);
    }
});
