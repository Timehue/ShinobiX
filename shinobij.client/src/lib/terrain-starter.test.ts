import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import sharp from "sharp";
import residents from "../data/cinderhold-standing-ids.json";
import { playerGaitTilesPerSecond, advanceSectorStride } from "../../../shared/sector-model-motion";
import { stride } from "../components/underground/actor-motion";
import { selectSectorGaits, type SectorModel } from "./sector-model-manifest";
import { terrainStarter } from "./terrain-starter";

const player = "Ford Scout";

function verified(path: string) {
    const bytes = readFileSync(new URL("../../public" + path, import.meta.url));
    const hash = createHash("sha256").update(bytes).digest("hex");
    assert.equal(path.split("/").pop()?.split(".")[0], hash);
    return bytes;
}

test("the terrain pilot respects equipped gear and reserved residents", () => {
    const equipped = { assetId: "b".repeat(32), version: "c".repeat(64) };
    assert.equal(terrainStarter("starter-one", player, undefined, false), undefined);
    assert.equal(terrainStarter("starter-one", player, equipped, true), undefined);
    assert.equal(terrainStarter("starter-two", player, equipped, true), undefined);
    assert.equal(terrainStarter("starter-two", player, undefined, false), undefined);
    assert.equal(terrainStarter("merchant", player, undefined, true), undefined);
    assert.equal(terrainStarter("starter-two", player, undefined, true)?.folder, "/sector-starters/two/");
    for (const name of Object.keys(residents))
        assert.equal(terrainStarter("starter-one", name.toUpperCase(), undefined, true), undefined);
    assert.ok(terrainStarter("starter-one", player, undefined, true));
    // Both painted starters are the default for every player without a model of their own.
    assert.equal(terrainStarter("starter-one", player)?.folder, "/sector-starters/one/");
    assert.equal(terrainStarter("starter-two", player)?.folder, "/sector-starters/two/");
});

for (const kind of ["starter-one", "starter-two"]) for (const memory of [4, 8]) test(kind + " at " + memory + " GiB follows dungeon footfalls through every turn", async t => {
    const original = Object.getOwnPropertyDescriptor(navigator, "deviceMemory");
    Object.defineProperty(navigator, "deviceMemory", { value: memory, configurable: true });
    t.after(() => {
        if (original) Object.defineProperty(navigator, "deviceMemory", original);
        else Reflect.deleteProperty(navigator, "deviceMemory");
    });
    const art = terrainStarter(kind, player, undefined, true)!;
    const sheet: SectorModel = JSON.parse(verified(art.folder + art.revision + ".json").toString());
    assert.equal(sheet.placement, "continuous");
    assert.equal(sheet.mapWidth, memory === 4 ? 1080 : 1620);
    assert.equal(sheet.banks.length, 8);
    assert.ok(verified(art.standing).length > 0);
    const idle = sheet.banks[0]!.idle!;
    const file = verified(art.folder + idle.url);
    const {data,info} = await sharp(file).raw().toBuffer({resolveWithObject:true});
    assert.equal(info.channels, 4);
    assert.equal(info.width, idle.cols * idle.cell[0]!);
    const cells = new Set<number>();
    for (const [view, facing] of sheet.banks.entries()) {
        const bank = selectSectorGaits(facing, "A", true);
        for (const gait of ["idle", "walk", "run"] as const) {
            const clip = bank[gait]!;
            assert.equal(clip.count, gait === "idle" ? 4 : 8);
            assert.equal(clip.url, idle.url);
            if (gait !== "idle") {
                const rate = playerGaitTilesPerSecond[gait];
                assert.equal(clip.speed! / (sheet.mapWidth / 12), rate);
                // Compare the *distance* of each sector pose to the underground
                // controller, including the extra in-between poses on the walk.
                const actor = {dataset: gait === "run" ? {runner:""} : {}, toggleAttribute() {}} as unknown as HTMLElement;
                for (let step = 0; step < clip.count; step++) {
                    const time = clip.period * (step + .5) / clip.count;
                    const pose = advanceSectorStride(bank, {page:"idle",time:0}, gait, time);
                    assert.equal(pose.cell, step);
                    const phase = stride(actor, 0, 1, 0, time * rate);
                    assert.equal(Math.floor(phase * clip.count), step);
                }
            }
            for (const [i, [x,y]] of clip.origins.entries()) {
                const cell = clip.firstCell! + i;
                const [w,h] = clip.cell;
                const left = cell % clip.cols * w!, top = Math.floor(cell / clip.cols) * h!;
                assert.ok(!cells.has(cell) && top + h! <= info.height);
                cells.add(cell);
                assert.equal(x, -w! / 2);
                let foot = 0, edge = 0, yellow = 0, area = 0;
                for (let row = 0; row < h!; row++) for (let col = 0; col < w!; col++) {
                    const j = 4 * ((row + top) * info.width + left + col);
                    const a = data[j + 3]!;
                    if (a < 32) continue;
                    assert.ok(col && row && row < h! - 1 && col < w! - 1, "cropped pose " + cell);
                    if (a > 92) {foot = row + 1; area++;}
                    if (a >= 140 && data[j-1]! >= 32 && data[j+7]! >= 32 &&
                        data[j+3-4*info.width]! >= 32 && data[j+3+4*info.width]! >= 32) continue;
                    edge++;
                    const r=data[j]!,g=data[j+1]!,b=data[j+2]!;
                    if (r > 170 && g > 125 && g-b > 44 && r-b > 60) yellow++;
                }
                const label = [view,gait,i].join("/");
                assert.ok(edge && area > w! * h! * .15, label + " is empty");
                assert.ok(yellow / edge < .01, label + " has a yellow rim");
                if (gait !== "run" || i % 4 === 1)
                    assert.ok(Math.abs(foot + y!) <= 2, label + " misses its plant");
            }
        }
    }
    assert.equal(cells.size, 160);
});
