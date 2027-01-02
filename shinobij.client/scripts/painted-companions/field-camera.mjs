import { MathUtils, Vector3 } from "three";

// The export camera and the footprint table must see exactly the same poses,
// including the longest stride and the space reserved for a fanned wing.
export const fieldCapture = {
    poses: ["idle", "walk", "gallop"].flatMap(name => Array.from({ length: 8 }, (_, i) => [name, i / 8])),
    degrees: [0, 45, 90, 135, 180, 225, 270, 315],
    size: 192, columns: 8, pitch: 19, coverage: .93, base: .965,
};

// Use the same framing progression for the card, both atlas levels
// and their contact coordinates. Keep the adult inside the safe frame.
export function growthCamera(camera, id, preview = true) {
    if (!preview || !id.startsWith("starter-") || id.endsWith("-l")) return camera;
    // The hawk's extended primaries set its width. Leave a little more
    // space around the round, nearly square chick for a clear size step.
    const hawk = id.startsWith("starter-wind");
    const proportion = id.endsWith("-r") ? (hawk ? .82 : .88) : (hawk ? .63 : .74);
    return { ...camera, coverage: camera.coverage * proportion };
}

export function frameBounds({ poses, degrees, tilt, focus, heading, pose, meshes }) {
    // Skin each pose once, then project those exact points for every camera.
    const vertex = new Vector3();
    const angles = degrees.map(deg => heading + MathUtils.degToRad(deg));
    const cos = angles.map(Math.cos), sin = angles.map(Math.sin);
    const h = Math.sin(tilt), v = Math.cos(tilt);
    const bounds = degrees.map(() => [Infinity, -Infinity, Infinity, -Infinity]);
    for (const take of poses) {
        pose(take);
        for (const mesh of meshes) {
            const vertices = mesh.geometry.attributes.position.count;
            for (let i = 0; i < vertices; i++) {
                if (focus && !focus.test(mesh.skeleton.bones[mesh.geometry.attributes.skinIndex.getX(i)].name)) continue;
                mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld);
                const { x, y, z } = vertex;
                for (let a = 0; a < angles.length; a++) {
                    const u = x * cos[a] + z * sin[a];
                    const w = y * v - (z * cos[a] - x * sin[a]) * h;
                    const box = bounds[a];
                    if (u < box[0]) box[0] = u;
                    if (u > box[1]) box[1] = u;
                    if (w < box[2]) box[2] = w;
                    if (w > box[3]) box[3] = w;
                }
            }
        }
    }
    return bounds;
}
