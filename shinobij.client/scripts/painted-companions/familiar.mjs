import { bind, mix } from "./sculpt.mjs";
import { petElements } from "./affinity.mjs";

// Each lock is a tapered, recurved ridge with an embedded root. Layers on
// the cheek spread away from the skull. The crown tumbles down the brow.
export function foxCrown(s, pet) {
    const [z, y] = pet.head.eye;
    const scale = pet.portrait[8];
    const pup = pet.pace === "pup", guardian = pet.pace === "guardian";
    const cat = pet.design?.cat;
    const flare = (pup ? .76 : guardian ? 1.12 : 1) * (cat ? .76 : 1);
    const lock = (name, knots, streak, sign = 1, angle = 0) => {
        const rows = knots.map(([a, b, depth, width, half]) => [
            z + (a - width * angle) * scale, y + width * scale + b * scale,
            z + (a + width * angle) * scale, y - width * scale + b * scale,
            half * scale, sign * depth * scale,
        ]);
        s.sweep(name, rows, "head", {
            sides: 14, steps: 3, streak,
            map: v => {
                const t = v.t / (rows.length - 1);
                const cheek = name !== "crown lock";
                const pos = knots[0][1];
                if (!pet.mask) {
                    const u = .39 + .186 * t;
                    return cheek ? s.chart("skull", u, .365 + pos * .0119 - .101 * v.c)
                        : s.chart("skull", .138 + v.s * .082, .205 - .14 * t - .035 * v.c);
                }
                const [x, y] = pet.mask;
                const left = x + 14, top = y + 205;
                if (!cheek) return s.mask(left + 282 - t * 151 + sign * 24 * v.s, top + 68 - 47 * t - 9 * v.c);
                const height = pos < 0 ? 42 - t * 23 : pos < 6 ? 58 - t * 7 : pos < 16 ? 94 - t * 23 : 109 + t * 5;
                return s.mask(left + 311 - t * 243, top + 80 + height - v.c * (20 - t * 8));
            },
        });
    };
    for (const k of [-1, 1]) {
        if (pet.trim && pet.id === "starter-lightning-l") {
            // Two swept temple locks and a descending ruff frame the eyes.
            lock("brow lock", [[-20,-12,25,7,7],[-35,-24,40,11,11],[-54,-30,52,9,8],
                [-74,-40,63,6,5],[-94,-64,69,.3,.2]], [.18,.53,.91], k, .62);
            lock("cheek fan", [[-20,10,32,9,9],[-40,18,48,15,14],[-60,22,57,11,10],
                [-83,18,72,6,5],[-99,7,78,.3,.2]], [.26,.57,.86], k, .37);
            lock("cheek fan", [[-22,16,25,8,8],[-31,28,42,12,12],[-45,35,53,10,10],
                [-57,41,63,5,4],[-71,44,69,.3,.2]], [.39,.72], k, .31);
        }
        const edge = (a, b, c) => [-31 + (a + 31) * flare, b, 35 + (c - 35) * flare, .2, .28];
        lock("cheek fan", [[-17, -8, 27, 8, 10], [-30, -10, 43, 12, 13],
            [-49, -12, 50, 11, 12], [-65, -13, 57, 4.7, 4], edge(-81, -26, 62)], [.194, .54, .11, .96], k, .46);
        lock("cheek fan", [[-14, 2, 24, 8, 7], [-29, 2, 43, 13, 12],
            [-45, 1, 54, 13, 14], [-66, .4, 59, 6.4, 8], edge(-86, -9, 69)], [.57, .62], k, .53);
        lock("cheek fan", [[-10, 12, 22, 6, 5], [-21, 12, 40, 11, 9.5],
            [-33, 11, 52, 11, 14], [-54, 9, 63, 5.5, 6], edge(-70, 4, 79)], [.827, .349, .36], k, .46);
        if (!cat) lock("cheek fan", [[-10, 18, 22, 6, 7], [-23, 20, 40, 9, 9],
            [-33, 21, 53, 6, 6], edge(-48, 30, 67)], [.36, .185, .52], k, .4);
        if (guardian || pet.design?.fan) lock("brow lock", [[-39, -16, 30, 10, 7], [-53, -23, 42, 10, 8.7],
            [-63, -27, 49, 6, 6], edge(-75, -45, 49)], [.42, .89], k, .65);
    }
}

// Change the silhouette of the free end, leaving the pelvis and all three
// tail pivots at their original bind locations. A flame climbs, the fork
// of a thunder brush hangs over, and a breaker rolls back underneath.
export function plumeForm(pet) {
    const { tail, design: d } = pet;
    if (tail.length < 8 || d?.fan || d?.smoothTail || d?.hoof || d?.river || d?.broad || d?.cat) return pet;
    const element = petElements.get(pet.id);
    const r = tail.reduce((a,row) => Math.max(a,row[4]), 0);
    if (r < 26) return pet;
    const flame = element === "Fire";
    if (flame && tail.at(-1)[0] < tail[4][0]) return pet;
    return { ...pet, tail: tail.map(([a, y, b, h, w, ...rest], i) => {
        if (i <= 4) return tail[i];
        const t = (i - 4) / (tail.length - 5);
        let rise = 0, drift = 0, weight = 1;
        if (flame) {
            rise = 2.57 * t ** 1.78;
            drift = -.18 * t + .31 * Math.sin(5.1 * t);
            weight -= .42 * t;
        } else if (element === "Lightning") {
            rise = .33 * Math.sin(t * Math.PI);
            drift = -.41 * t;
        } else if (element === "Water") {
            rise = .42 * Math.sin(2 * Math.PI * t);
            drift = -.37 * t ** 5;
        } else if (element === "Wind") {
            rise = .83 * t;
            drift = -.24 * t;
        }
        const radius = Math.hypot(b - a, h - y) / 2;
        const z = (a + b) / 2 + r * drift, level = (y + h) / 2 - r * rise;
        const angle = Math.atan2(h - y, b - a) - (flame ? t * t * 2.18 : 0);
        const dz = radius * weight * Math.cos(angle), dy = radius * weight * Math.sin(angle);
        return [z - dz, level - dy, z + dz, level + dy, w * weight, ...rest];
    }) };
}

// The weights vary along the comb. At its root every tuft inherits the
// spine of the plume, including the bend between tail joints.
export function foxPlume(s, pet, bones) {
    const tail = pet.tail;
    const width = pet.pace === "pup" ? .78 : pet.pace === "guardian" ? 1.23 : 1;
    const sample = (t, k) => mix(tail[Math.floor(t)][k], tail[Math.ceil(t)][k], t % 1);
    const element = petElements.get(pet.id);
    const lightning = element === "Lightning", fire = element === "Fire";
    const peak = tail.reduce((a,row) => Math.max(a,row[4]), 0);
    function curl(root, locks, tone, sign = 1) {
        const z = (sample(root, 0) + sample(root, 2)) / 2;
        const y = (sample(root, 1) + sample(root, 3)) / 2;
        const line = locks.map(([dz, rise, depth, size], i) => {
            const prev = locks[Math.max(0, i - 1)], next = locks[Math.min(locks.length - 1, i + 1)];
            const turn = Math.atan2(next[1] - prev[1], next[0] - prev[0]);
            const a = peak * size * Math.sin(turn), b = peak * size * Math.cos(turn);
            return [z + dz * peak - a, y - rise * peak - b, z + dz * peak + a, y - rise * peak + b,
                peak * size * .72, depth * peak * sign, root + i / (locks.length - 1) * 1.39];
        });
        s.sweep("brush", line, v => bind(bones, v.other[0]), {
            sides: 12, steps: 3, streak: [tone, 1, .39, 1],
            map: v => s.cloth(8, .5 + v.c * .33, .071 + .882 * v.t / (locks.length - 1)),
        });
    }
    if (lightning && pet.trim && pet.id === "starter-lightning") {
        // The first brush ends in a single soft spark. Bolt Fang splits
        // it in three and the storm guardian grows two lateral forks.
        curl(3.81, [[0,0,0,.29],[-.06,.43,0,.41],[.18,.83,0,.39],
            [.71,1.04,.03,.29],[1.09,1.03,.04,.14],[1.51,.85,.05,.004]], .61);
    } else if (lightning) {
        curl(3.92, [[0,0,0,.35], [-.12,.54,0,.42], [.23,1.09,.02,.39], [.86,1.34,.03,.23],
            [1.09,1.43,.04,.2], [1.91,2.11,.07,.004]], .615);
        for (const sign of [-1,1]) {
            curl(4.42, [[0,.08,.18,.21], [.36,.62,.48,.32], [.96,.83,.67,.23],
                [1.48,.71,.74,.26], [2.32,.9,.82,.004]], .32, sign);
            if (pet.trim && pet.id === "starter-lightning-l") {
                curl(2.53, [[0,0,.21,.18],[-.35,.37,.52,.32],[-.5,.85,.8,.39],
                    [-.35,1.24,1.05,.31],[-.24,1.39,1.21,.23],[-.13,1.63,1.29,.16],
                    [-.24,2.09,1.48,.007]], .78, sign);
            }
        }
    } else if (fire) {
        curl(3.19, [[0,0,0,.36], [-.42,.66,.02,.61], [-.55,1.21,.08,.48],
            [-.38,1.79,.11,.29], [.26,2.27,.12,.15], [.37,2.92,.09,.004]], .62);
        for (const sign of [-1,1]) {
            curl(4.31, [[0,0,.22,.39], [.19,.69,.57,.39], [.57,1.14,.73,.42],
                [1.08,1.57,.83,.31], [1.43,1.98,.72,.18], [1.34,2.44,.63,.004]], .32, sign);
        }
    } else if (element === "Water") {
        for (const sign of [-1,1]) {
            curl(4.17, [[0,0,.14,.32], [-.16,.71,.4,.46], [.11,1.17,.47,.32],
                [.78,1.53,.56,.27], [1.24,1.51,.71,.18], [1.47,1.31,.78,.09], [1.41,1.2,.84,.006]], .34, sign);
        }
    }
    if (!pet.id.startsWith("starter-lightning")) return;
    for (const [start, side, lift, length, tone] of [
        [.63, 0, 15, 2.12, .19], [1.39, 0, 17, 1.85, .61], [2.13, 0, 26, 1.8, .38],
        [2.92, 0, 21, 2.04, .74], [3.77, 0, 19, 2.12, .32], [4.64, 0, 10.4, 2.28, .6],
        ...[-1,1].flatMap(k => [[1.2,k*.69,13,2.34,.72], [2.43,k*.79,16,2.11,.51],
            [3.39,k*.72,14,2.48,.28], [4.63,k*.62,9,2.4,.62]]),
    ]) {
        if (pet.trim && pet.pace === "pup" && side !== 0) continue;
        const rings = [[0, .52, .46, 0], [.22, .83, .39, 0], [.53, .936, .27, .26],
            [.8, .982, .132, .5], [1, 1, .004, 1]].map(([u, r, h, flare]) => {
            const t = start + length * u, d = sample(t, 4);
            const dz = .5 * (sample(t, 2) - sample(t, 0)), dy = .5 * (sample(t, 3) - sample(t, 1));
            const root = r + lift * width * flare / Math.max(1, Math.hypot(dz,dy));
            const offset = root * Math.sqrt(1 - side * side);
            const z = sample(t, 0) + dz * (1 + offset);
            const y = sample(t, 1) + dy * (1 + offset);
            return [z - dz * h, y - dy * h, z + dz * h, y + dy * h, d * h, d * side * root, t];
        });
        s.sweep("brush", rings, v => bind(bones, v.other[0]), {
            sides: 14, steps: 3, streak: [tone, .94, .13 + start * .068, 1],
            map: v => s.cloth(8, .53 + v.c * .33, .061 + .926 * v.t / 4),
        });
    }
}
