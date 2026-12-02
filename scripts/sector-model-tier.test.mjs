import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {loadSectorModel,selectSectorGaits} from "../shinobij.client/src/lib/sector-model-manifest.ts";
import {nearestSectorGait} from "../shared/sector-gait-rates.ts";

test("a change in phone preference selects the corresponding immutable facing bank", async t => {
    const facings = digit => Object.fromEntries(["A","B","C"].map(style => [style,Array(8).fill(digit.repeat(64)+".gz")]));
    const high = facings("a"), standard = facings("b");
    const payload = JSON.stringify({format:"sector-motion-v2", mapWidth:1620, styles:high, styles1x:standard});
    const revision = createHash("sha256").update(payload).digest("hex");
    const original = Object.getOwnPropertyDescriptor(globalThis,"navigator");
    t.after(() => {
        if (original) Object.defineProperty(globalThis,"navigator",original);
        else delete globalThis.navigator;
    });
    const request = t.mock.method(globalThis,"fetch",async () => new Response(payload));
    for (const [deviceMemory,saveData,width] of [[8,false,1620],[4,false,1080],[8,true,1080],[undefined,false,1620]]) {
        Object.defineProperty(globalThis,"navigator",{configurable:true,value:{deviceMemory,connection:{saveData}}});
        const model = await loadSectorModel("/models/",revision);
        assert.equal(model.mapWidth,width);
        assert.deepEqual(model.packed.styles,width===1620 ? high : standard);
    }
    assert.equal(request.mock.callCount(),2);
    assert.ok(request.mock.calls.every(call=>call.arguments[0]==="/models/"+revision+".json"));
});

test("a walking player and a running resident select the correct authored cadences", () => {
    for (const [pixels,player,gait] of [[186,true,"walk"],[450,true,"run"],[31,false,"walk"],[120,false,"run"]]) {
        assert.equal(nearestSectorGait(pixels/90,player),gait);
    }
});

test("each role enters and brakes from its own clips, and both retain the turn", () => {
    const bank = {idle:{},pivot:{endView:4},walk:{speed:31},run:{speed:120},
        "player-walk":{speed:186},"player-run":{speed:450},
        "start-walk":{target:"walk"},"player-start-walk":{target:"player-walk"},
        "brake":{source:"walk",target:"idle"},"player-brake":{source:"player-walk",target:"idle"},
        "player-change":{entryGait:"player-walk",target:"player-run"}};
    const resident = selectSectorGaits(bank,"C",false), player = selectSectorGaits(bank,"C",true);
    assert.equal(resident.walk.speed,31);
    assert.equal(resident.brake,bank.brake);
    assert.equal(resident.change,undefined);
    assert.equal(player.walk.speed,186);
    assert.equal(player["start-walk"].target,"walk");
    assert.equal(player.change.entryGait,"walk");
    assert.equal(player.change.target,"run");
    assert.equal(player.brake.source,"walk");
    assert.equal(player.pivot,bank.pivot);
    assert.equal(bank["player-brake"].source,"player-walk");
});
