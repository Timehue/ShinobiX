import type { Camera, Group, MeshStandardMaterial, Object3D, PointLight, Scene, SkinnedMesh, Texture, WebGLRenderer, WebGLRenderTarget } from "three";

/** Hidden reserves already have a posed skeleton and a decoded coat. Pay
 * the first texture upload and Three's depth-sort bounds calculation once
 * here, before the seal opens. Both stay owned by the existing model. */
export function prepareShowdownReserve(gl: Pick<WebGLRenderer, "initTexture">, cast: Object3D) {
    const coats = new Set<Texture>();
    cast.traverse(node => {
        const mesh = node as SkinnedMesh;
        if (!mesh.isSkinnedMesh) return;
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) {
            const map = (material as MeshStandardMaterial).map;
            if (map) coats.add(map);
        }
        if (!mesh.boundingSphere) mesh.computeBoundingSphere();
    });
    for (const coat of coats) gl.initTexture(coat);
}

/** During a switch neither body is on the field for part of the beat.
 * Fill only the vacant light slots. Count the top-level fighter groups
 * after their visibility updates, without walking meshes or guessing times. */
export function coverVacantShowdownLights(standby: Group) {
    if (!standby.parent) return;
    let vacant = standby.children.length;
    for (const group of standby.parent.children) {
        if (group.visible) vacant -= group.userData.showdownLights ?? 0;
    }
    for (let i = 0; i < standby.children.length; i++) standby.children[i].visible = i < vacant;
}

/** A fighter joining after the arena mounts can bring another point light.
 * Three then needs new programs even for the pooled meshes hidden until
 * release and impact. Prepare those programs before they enter the shot. */
export function createShowdownWarmup(gl: WebGLRenderer, scene: Scene, camera: Camera) {
    let lastBeat: object | undefined;
    let lastPrograms: number | undefined;
    let lastLights: number | undefined;
    return (target: WebGLRenderTarget, beat: object) => {
        // A newly visible coat acquires a program with the current light count.
        // Also check at beat boundaries in case a switch reused a cached program.
        if (beat === lastBeat && gl.info.programs?.length === lastPrograms) return;
        let lights = 0;
        scene.traverseVisible(object => {
            if ((object as PointLight).isPointLight && object.layers.test(camera.layers)) lights++;
        });
        if (lights !== lastLights) {
            // The composer's linear buffers and the canvas use different shaders.
            const previous = gl.getRenderTarget();
            try {
                gl.setRenderTarget(target);
                gl.compile(scene, camera);
                lastLights = lights;
            } finally {
                gl.setRenderTarget(previous);
            }
        }
        lastBeat = beat;
        lastPrograms = gl.info.programs?.length;
    };
}
