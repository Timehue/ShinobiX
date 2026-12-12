// Fingerprint of everything a battle LOD shows except its move takes: every
// mesh primitive's decoded attributes and indices, skins, textures, and the
// decoded keyframes of each non-take clip. Two LODs with the same fingerprint
// draw the same body through the same reviewed clips, whatever their bytes.
import { createHash } from "node:crypto";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";

let io;
async function reader() {
    if (!io) {
        await MeshoptDecoder.ready;
        io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
    }
    return io;
}

export async function petLodCoreFingerprint(bytes) {
    const document = await (await reader()).readBinary(new Uint8Array(bytes));
    const root = document.getRoot();
    const takes = new Set(root.getExtras()?.techniqueTakes ?? []);
    const hash = createHash("sha256");
    const array = (accessor) => {
        const data = accessor?.getArray();
        if (!data) return hash.update("-");
        hash.update(`${accessor.getType()}:${accessor.getCount()}:${accessor.getNormalized()}:`);
        hash.update(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    };
    for (const mesh of root.listMeshes()) {
        hash.update(`mesh:${mesh.getName()}`);
        for (const primitive of mesh.listPrimitives()) {
            for (const semantic of primitive.listSemantics().sort()) { hash.update(semantic); array(primitive.getAttribute(semantic)); }
            array(primitive.getIndices());
            hash.update(`material:${primitive.getMaterial()?.getName() ?? ""}`);
        }
    }
    for (const skin of root.listSkins()) {
        hash.update(`skin:${skin.listJoints().map((joint) => joint.getName()).join(",")}`);
        array(skin.getInverseBindMatrices());
    }
    for (const node of root.listNodes()) hash.update(`node:${node.getName()}:${node.getTranslation()}:${node.getRotation()}:${node.getScale()}`);
    for (const texture of root.listTextures()) hash.update(texture.getImage() ?? new Uint8Array());
    for (const animation of root.listAnimations()) {
        if (takes.has(animation.getName())) continue;
        hash.update(`clip:${animation.getName()}`);
        for (const channel of animation.listChannels()) {
            const sampler = channel.getSampler();
            hash.update(`${channel.getTargetNode()?.getName()}:${channel.getTargetPath()}:${sampler.getInterpolation()}`);
            array(sampler.getInput()); array(sampler.getOutput());
        }
    }
    return { sha256: hash.digest("hex"), takes: [...takes] };
}
