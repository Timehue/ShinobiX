import { Vector3 } from "three";

// A transported frame keeps the painted dorsal line on the same side of a
// winding tube, even as the path turns out of the side elevation. Inputs
// are transverse distance, height on the painting, depth and local radius.
export function curvedSkin(path, initial) {
    const centers = path.map(([x, y, z]) => new Vector3(x, y, z));
    const u = new Vector3(...initial).normalize();
    const rows = centers.map((p, i) => {
        const t = (centers[i + 1] ?? p).clone().sub(centers[i - 1] ?? p).normalize();
        if (Math.abs(u.dot(t)) > .999) throw Error("Degenerate sweep at " + i);
        u.addScaledVector(t, -u.dot(t)).normalize();
        const v = t.clone().cross(u);
        const radius = path[i][3];
        return [p.z, p.y, p.z, p.y, radius, p.x, ...u.toArray(), ...v.toArray(), ...t.toArray()];
    });
    const shape = p => {
        const [a,b,c,d,e,f] = p.other;
        p.d = p.lateral + (p.c*a + p.s*d) * p.radius;
        p.y = p.cy + (p.c*b + p.s*e) * p.radius;
        p.z = p.cz + (p.c*c + p.s*f) * p.radius;
    };
    return { rows, shape };
}
