import { lagoonDress } from "./lagoon-dress.mjs";
import { tortoiseDress } from "./carapace-dress.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { companionSculpt, paintedStudies, studyById } from "./catalog.mjs";

// Each index belongs to a named sweep in the finished skin. The animator and
// the particle system read the very same vertex, even on the distance mesh.
// A station is an authored profile row, independent of tessellation.
function oralSurface(pet, family, section) {
    const rim = (name, station, lower = false) => {
        const part = section(name);
        assert(part, pet.id + ": missing " + name);
        const ring = station == null ? part.rings : Math.round(station * part.steps);
        assert(ring <= part.rings, pet.id + ": profile station outside " + name);
        return part.first + ring * part.stride + (lower ? part.n / 2 : 0);
    };
    if (family === "crag") return rim("skull", 12);
    if (pet.design?.thorax && !pet.design.crab) return rim("skull", 11);
    if (tortoiseDress[pet.id] || lagoonDress[pet.id]) return rim("skull",11);
    if (section("mandible")) return rim("mandible");
    if (section("upper bill")) return rim("upper bill", null, true);
    if (section("upper jaw")) return rim("upper jaw", 3);
    if (section("face wrap")) return rim("face wrap", 5);
    if (section("nose")) return rim("skull", pet.design?.river ? 11 : 12);
    if (pet.design?.muzzle === "tapir") return rim("trunk");
    // The long burrowing muzzles extend beyond the cheek. A breath
    // leaves under the tip, clear of the bridge in side view.
    if (section("nostril") && !section("snout") && pet.paintedParts) return rim("skull",13,true);
    if (section("snout")) return rim("snout", pet.design?.muzzle === "boar" ? 4 : 3, true);
    if (pet.paintedParts && ["mythic-3","legendary-5","mythic-12","mythic-13","legendary-22"].includes(pet.id))
        return rim("skull",14,true);
    if (pet.design?.leather) return rim("pad", 4, true);
    // These skulls were modelled from crown to chin. All other scaled
    // faces run lengthwise from nape to jaw, ending at the tip of the lip.
    const lip = { toad: 8, primate: 12, bat: 11, titan: 13, sentinel: 11, kraken: 15 }[family];
    return rim("skull", lip, lip == null);
}

export function castSockets(id, low, sculpture = companionSculpt(id, low)) {
    const { pet, geometry: g } = sculpture;
    const family = studyById(id).sculpt.name;
    const section = name => g.sections.find(part => part.name === name);
    const names = [...g.joints.keys()];
    const count = g.position.length / 3;
    const mouth = oralSurface(pet, family, section);
    // Only scan the intended anatomy. Exclude duplicate UV seams and loose
    // guard hairs. Prefer the forward edge on the animal's attacking side.
    function pick(parts, rank) {
        let best = -Infinity, selected = -1;
        for (const part of g.sections) {
            if (!parts.test(part.name)) continue;
            const end = part.first + (part.rings + 1) * part.stride;
            for (let i = part.first; i < end; i++) {
                const x = g.position[3 * i], y = g.position[3 * i + 1], z = g.position[3 * i + 2];
                let k = i * 4;
                for (let j = k + 1; j < i * 4 + 4; j++) if (g.fractions[j] > g.fractions[k]) k = j;
                const joint = names[g.ids[k]];
                const score = rank(x, y, z, joint, part.name);
                if (score > best) { best = score; selected = i; }
            }
        }
        return selected;
    }
    const kraken = family === "kraken";
    const forelegs = section("front_upper.L"), pincers = section("pincer");
    const arm = kraken ? pick(/^tendril$/, (x, y, z, joint) => joint.startsWith("curl_2_") ? z + x * .14 : -Infinity)
        : pick(/^(?:front_paw\.[LR]|claw|talon|digit|toe|knuckle|palm|pincer|tip|web toe|hind claw|arm|thumb|pectoral)$/,
            (x, y, z, joint, name) => {
                if (/^(?:hind|wing_)/.test(joint) && forelegs) return -Infinity;
                if (/^(?:arm|pectoral)$/.test(name) && !joint.startsWith("front_")) return -Infinity;
                if (pincers && name !== "pincer") return -Infinity;
                return z + x * .18 + y * .04;
            });
    const wing = pick(/^(?:forearm|wing[ _]arm|wing[ _]finger|wing claw|thumb|primary|wing_high\.[LR])$/,
        (x, y, z, joint) => /wing/.test(joint) ? z + x * .59 + y * .12 : -Infinity);
    const sting = section("stinger");
    const tail = sting ? sting.first + sting.rings * sting.stride : pick(/^(?:tail|fluke|trunk)$/, (x, y, z, joint) =>
        (/^(?:tail|fluke)/.test(joint) || (family === "seal" && joint.startsWith("hind_"))) ? Math.hypot(x, y, z - g.joints.get("pelvis").point.z)
            + (/^tail_[12]$/.test(joint) ? 0 : .4) : -Infinity);
    const horn = pick(/^(?:horn|antler|stone horn|antler\.[LR])$/, (x, y, z) => y + z * .55 + x * .1);
    const shell = pick(/^(?:shell|carapace|housing|scute|armour|mantle|elytra|ribs|back plate)$/,
        (x, y, z) => z + y * .21 - Math.abs(x) * .55);
    const upper = section("bill");
    const palate = section("mandible") && upper
        ? upper.first + Math.round((pet.design.rook || pet.design.crane ? 7 : 5) * upper.steps) * upper.stride + upper.n / 2
        : g.lowerLip ?? -1;
    const row = [count, mouth, arm, wing, tail, horn, shell, palate];
    for (const i of row.slice(1)) assert(Number.isInteger(i) && i >= -1 && i < count, id + ": invalid landmark");
    if (section("mandible")) {
        assert.equal(names[g.ids[mouth * 4]], "lower_bill", id + ": detached lower beak");
        assert(palate >= 0 && names[g.ids[palate * 4]] === "head", id + ": missing upper beak");
        assert.equal(g.joints.get("lower_bill").parent, "head");
    } else assert(["head", "lip"].includes(names[g.ids[mouth * 4]]), id + ": mouth detached from head");
    if (g.joints.has("lower_jaw")) {
        assert.equal(names[g.ids[palate * 4]], "lower_jaw", id + ": detached lower jaw");
        assert.equal(g.joints.get("lower_jaw").parent, "head");
    }
    if (family === "avian") assert(wing >= 0 && arm >= 0, id + ": missing wing or talon");
    if (kraken) assert(arm >= 0, id + ": missing lifting arm");
    if (pet.design?.crab) assert(arm >= 0 && wing === -1, id + ": pincers cannot cast as wings");
    if (section("wing_high.L") || section("wing finger")) assert(wing >= 0, id + ": missing wing");
    return row;
}

export function emitCastSockets() {
    const rows = paintedStudies.slice().sort().map(id => {
        const pair = [castSockets(id, false), castSockets(id, true)];
        assert.notEqual(pair[0][0], pair[1][0]);
        return "    " + JSON.stringify(id) + ": " + JSON.stringify(pair) + ",";
    });
    return [
        "// Generated by scripts/painted-companions/cast-sockets.mjs using both finished skins.",
        "// A missing landmark (-1) is resolved by the species' actual anatomy at cast time.",
        "type Skin = readonly [vertices: number, mouth: number, arm: number, wing: number, tail: number, horn: number, shell: number, palate: number];",
        "export const PET_CAST_SOCKETS: Readonly<Record<string, readonly [Skin, Skin]>> = {",
        ...rows, "};", "",
    ].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const file = new URL("../../src/generated/pet-cast-sockets.ts", import.meta.url);
    const source = emitCastSockets();
    if (process.argv.includes("--write")) writeFileSync(file, source);
    else assert.equal(readFileSync(file, "utf8").replaceAll("\r\n", "\n"), source);
    console.log("Verified casting landmarks on both skins of " + paintedStudies.length + " pets.");
}
