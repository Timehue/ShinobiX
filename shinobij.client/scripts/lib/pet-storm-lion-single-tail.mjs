// Storm Lion (legendary-8) was generated with two tails: the reviewed one curls
// up off the hip into the pale tuft of the concept art and is weighted to the
// tail_1/tail_2 chain; a second, thinner tail droops from the rump along the
// floor and is weighted tail_3 → left shin → left thigh, so it swung with the
// hind leg. This removes the second tail and closes its root.
//
// Selection (bind space, model faces +Z, floor at y≈-0.85):
//  - behind the rump (z < -0.42);
//  - not owned by the reviewed tail's tail_1/tail_2, except the drooping tail's
//    own tip, which sits on the far +X side (x > 0.2);
//  - outside the left hind leg's measured column (the generated leg mesh runs
//    well behind its bones, so a bone-distance test alone cut into the shin
//    and thigh) and away from both hind-leg bone chains;
//  - only the connected piece that contains the tail_3-owned surface.
import * as THREE from 'three';
import {removePetSurfaceRegion} from './pet-surface-removal.mjs';

export const STORM_LION_SOURCE_SHA256 = 'a76a85088f0b27f682581591bacf25f9c8dc79ba1a57b923d1c4cc446d93fdd4';

export function selectStormLionDuplicateTail(mesh) {
    const g = mesh.geometry, p = g.attributes.position, idx = g.index.array, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    const bones = mesh.skeleton.bones.map(b => b.name);
    const bindPos = name => new THREE.Vector3().applyMatrix4(mesh.skeleton.boneInverses[bones.indexOf(name)].clone().invert());
    const chain = side => { const pts = ['hind_upper', 'hind_lower', 'hind_paw'].map(n => bindPos(n + side)); const paw = pts[2].clone(); paw.y = -0.85; return [...pts, paw]; };
    const legs = [chain('L'), chain('R')];
    const seg = new THREE.Line3(), closest = new THREE.Vector3();
    const legDistance = v => { let d = Infinity; for (const c of legs) for (let i = 0; i + 1 < c.length; i++) { seg.set(c[i], c[i + 1]); seg.closestPointToPoint(v, true, closest); d = Math.min(d, closest.distanceTo(v)); } return d; };
    const dominant = v => { let best = 0, w = -1; for (let k = 0; k < 4; k++) if (sw.getComponent(v, k) > w) { w = sw.getComponent(v, k); best = si.getComponent(v, k); } return bones[best]; };
    const V = new THREE.Vector3(), candidate = new Uint8Array(p.count);
    for (let v = 0; v < p.count; v++) {
        V.fromBufferAttribute(p, v);
        const owner = dominant(v);
        const reviewedTail = (owner === 'tail_1' || owner === 'tail_2') && V.x <= 0.2;
        const leftShin = V.x > -0.02 && V.x < 0.38 && V.y < -0.45 && V.z > -0.6;
        const leftThigh = V.x > 0.02 && V.x < 0.42 && V.y >= -0.45 && V.z > -0.56;
        if (V.z < -0.42 && !reviewedTail && legDistance(V) > 0.13 && !leftShin && !leftThigh) candidate[v] = 1;
    }
    // Welded connectivity over candidate triangles; keep the tail_3 piece.
    const keyId = new Map(), weld = new Int32Array(p.count);
    for (let v = 0; v < p.count; v++) { const k = [p.getX(v), p.getY(v), p.getZ(v)].map(x => Math.round(x * 1e5)).join(','); if (!keyId.has(k)) keyId.set(k, keyId.size); weld[v] = keyId.get(k); }
    const parent = Array.from({ length: keyId.size }, (_, i) => i), find = x => { while (parent[x] !== x) x = parent[x] = parent[parent[x]]; return x; };
    for (let t = 0; t < idx.length; t += 3) { const tri = [idx[t], idx[t + 1], idx[t + 2]]; if (!tri.every(v => candidate[v])) continue; const [a, b, c] = tri.map(v => find(weld[v])); parent[b] = a; parent[find(c)] = find(a); }
    const pieces = new Map();
    for (let v = 0; v < p.count; v++) if (candidate[v]) { const r = find(weld[v]); if (!pieces.has(r)) pieces.set(r, { vertices: [], tail3: 0 }); const piece = pieces.get(r); piece.vertices.push(v); if (dominant(v) === 'tail_3') piece.tail3++; }
    const tails = [...pieces.values()].filter(piece => piece.tail3 > 50);
    if (tails.length !== 1) throw new Error(`Expected exactly one drooping-tail piece, found ${tails.length}`);
    return new Set(tails[0].vertices);
}

export async function repairStormLionDuplicateTail(original) {
    return removePetSurfaceRegion(original, {
        expectedSha256: STORM_LION_SOURCE_SHA256,
        indicesName: 'storm-lion-single-tail-indices',
        select: ({ mesh }) => selectStormLionDuplicateTail(mesh),
    });
}
