import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { parseGlb, stripTechniqueTakes } from "../lib/pet-glb-core.mjs";

const digest = b => createHash("sha256").update(b).digest("hex");

// Compaction can change offsets and accessor numbers. Follow the actual
// sampler references, and hash the unmodified bytes plus their interpretation.
// A stale digest in GLB extras cannot conceal a changed animation channel.
export function bankFingerprint(file, names, delivered = false) {
    const { json, bin } = parseGlb(file, "companion moves");
    const accessors = new Map();
    function sample(i) {
        if (accessors.has(i)) return accessors.get(i);
        const { bufferView, ...format } = json.accessors[i];
        assert(!format.sparse, "unsupported sparse animation accessor");
        const { byteOffset = 0, extensions, buffer, ...layout } = json.bufferViews[bufferView];
        const packed = extensions?.EXT_meshopt_compression;
        const start = packed?.byteOffset ?? byteOffset;
        const n = packed?.byteLength ?? layout.byteLength;
        assert.equal(packed?.buffer ?? buffer, 0, "external move data");
        assert(start >= 0 && n > 0 && start + n <= bin.length, "missing move data");
        const data = digest(bin.subarray(start,start+n));
        const decoder = packed && [packed.mode, packed.filter, packed.byteStride, packed.count];
        const tag = digest(JSON.stringify([format,layout,decoder,data]));
        accessors.set(i,tag);
        return tag;
    }
    const animations = json.animations.filter(a=>names.includes(a.name)).map(a=>({
        name:a.name,
        samplers:a.samplers.map(({ input, output, ...format })=>[format,sample(input),sample(output)]),
        channels:a.channels.map(({ sampler, target: { node, path } })=>{
            const name=json.nodes[node].name;
            if (delivered) assert(name.startsWith("bank_"),"move outside source armature");
            return [sampler,node,delivered ? name.slice(5) : name,path];
        }),
    }));
    assert.deepEqual(animations.map(a=>a.name),names);
    return digest(JSON.stringify(animations));
}

export function verifyCompanionBank(source, delivery, id) {
    const core = stripTechniqueTakes(source);
    const original = parseGlb(source,id).json.animations.map(a=>a.name);
    const names = parseGlb(core,id).json.animations.map(a=>a.name);
    const { json } = parseGlb(delivery,id);
    const metadata = json.extras.companionPaint;
    assert.equal(metadata.id,id);
    assert.equal(metadata.sourceSha256,digest(source));
    assert.equal(metadata.coreSha256,digest(core));
    assert.deepEqual(json.animations.map(a=>a.name),[...original,"trail_idle","trail_walk","trail_gallop","greeting"]);
    const bank = bankFingerprint(core,names);
    const withTechniques = bankFingerprint(source,original);
    assert.equal(bankFingerprint(delivery,names,true),bank,id+" changed a core move");
    assert.equal(bankFingerprint(delivery,original,true),withTechniques,id+" changed a technique take");
    return { coreSha256:digest(core), coreChannelsSha256:bank, channelsSha256:withTechniques };
}
