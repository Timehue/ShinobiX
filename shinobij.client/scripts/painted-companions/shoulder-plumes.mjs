import { petElements } from "./affinity.mjs";
import { sweepPath } from "./trail.mjs";

// Each row gives the number of paired locks, their reach, lift, lateral
// spread and the shoulder landmark. Measurements are in local rib radii.
export const mantles = {
    "standard-2": [2, 1.04, .72, .84, 6],
    "rare-12": [3, 1.68, 1.14, 1.08, 6],
    "rare-26": [2, 1.8, 1.32, .87, 6],
    "rare-29": [3, 1.25, .9, 1.24, 7],
    "standard-4": [1, 1.69, .58, .89, 6],
    "rare-4": [3, 2.94, 2.08, 1.59, 6],
    "rare-30": [2, 2.28, .89, .93, 5],
    "rare-34": [3, 1.56, 1.07, 1.05, 6],
    "standard-23": [2, .94, .61, .97, 5],
    "rare-23": [3, 1.18, .86, 1.18, 6],
    "rare-28": [3, 2.28, 1.04, .72, 6],
    "rare-43": [1, 1.46, 1.27, 1.12, 7],
    "standard-12": [1, 2.09, .82, .86, 6],
    "rare-15": [3, 2.01, 1.46, 1.04, 6],
    "rare-40": [2, 2.29, 1.81, 1.29, 6],
    "rare-41": [2, 1.67, 1.29, .97, 7],
    "starter-water": [1, 1.22, .54, .72, 6],
    "starter-water-r": [3, 1.71, 1.03, 1.08, 6],
    "rare-31": [3, 1.71, 1.48, 1.25, 6],
};

// Leave the cubs' backs clear. The second forms have swept pinions, and
// the guardians carry a full mantle that flares beyond the shoulder.
const pinions = {
    "starter-lightning-r": [1, 1.37, .91, .93, 6],
    "starter-lightning-l": [3, 1.58, 1.26, 1.13, 6],
    "starter-fire-r": [2, 1.15, .86, .86, 6],
    "starter-fire-l": [3, 1.51, 1.46, 1.18, 6],
    "rare-0": [2, 1.49, 1.21, .82, 5],
    "rare-2": [2, 1.36, .92, 1.13, 6],
    "rare-9": [3, 1.52, 1.02, .76, 5],
    "rare-21": [3, 1.79, 1.46, 1.17, 6],
    "standard-42": [1, 1.61, 1.02, .95, 6],
    "standard-26": [1, 1.26, .93, 1.33, 7],
    "rare-24": [2, 1.61, 1.09, .9, 6],
    "rare-1": [3, 1.34, 1.1, 1.19, 6],
    "rare-25": [3, 1.18, 1.31, .68, 5],
    "rare-32": [2, 1.67, 1.18, .99, 6],
    "legendary-0": [3, 2.34, 1.47, 1.16, 6],
    "legendary-2": [3, 1.97, 2.18, 1.41, 6],
    "legendary-4": [3, 1.76, 1.13, 1.07, 6],
    "legendary-8": [2, 2.07, 1.29, 1.66, 6],
    "legendary-12": [4, 2.61, 1.69, 1.23, 6],
    "legendary-24": [3, 2.09, 1.34, 1.21, 6],
    "mythic-0": [4, 2.14, 1.64, 1.53, 6],
    "mythic-4": [3, 1.89, 1.59, 1.22, 6],
};

// Rearward travel, height and thickness. The sweep starts inside the
// shoulder. Flow joints bend the tips while the roots follow the rib cage.
const paths = {
    Water: [[0,-.41,.11],[.16,-.03,.21],[.41,.29,.195],[.7,.42,.12],[.88,.57,.07],[1,.85,.005]],
    Wind: [[0,-.42,.09],[.18,.04,.14],[.38,.28,.105],[.6,.18,.075],[.84,.22,.054],[1,.57,.004]],
    Fire: [[0,-.42,.12],[.17,-.08,.24],[.38,.17,.26],[.69,.28,.19],[.86,.49,.146],
        [.88,.71,.106],[.94,.88,.062],[1,.98,.005]],
    Lightning: [[0,-.46,.1],[.21,-.04,.23],[.4,.27,.19],[.57,.38,.164],
        [.73,.34,.103],[.93,.57,.081],[1,.87,.004]],
    Earth: [[0,-.4,.16],[.22,.08,.28],[.61,.47,.23],[1,.8,.012]],
};

export function shoulderPlumes(s, pet, torso) {
    const profile = mantles[pet.id] ?? pinions[pet.id];
    if (!profile) return;
    const [count, reach, rise, spread, joint] = profile;
    const element = petElements.get(pet.id);
    const [z, top,, radius] = pet.back[joint];
    const owner = torso({ z });
    for (let i = 0; i < count; i++) {
        // Follow the tangent through a curl. Rotate each successive lock
        // down and out from the one above it, as in a layered winter coat.
        const lane = count === 1 ? 0 : i / (count - 1);
        const ice = pet.id === "rare-31" || pet.id === "rare-1";
        const rows = paths[ice ? "Earth" : element].map(([u, h, width]) => {
            const bend = Math.sin(Math.PI*u);
            const bow = element === "Fire" ? .12 : element === "Wind" ? .18 : .07;
            const x = z - radius * (reach * (1 - .29*lane) * u + lane*.19 + bow*bend*Math.sin(i*2.5));
            const y = top - radius * (rise*h*(1-.68*lane) - lane*(.49+.19*u) + bow*bend*Math.cos(3*i+u));
            const volume = pet.id === "rare-4" ? 1.31 : pet.id === "rare-40" ? 1.35 : element === "Wind" ? 1.36 : 1;
            const r = radius * width * volume * (1 - .18*lane);
            const side = radius * (.34 + lane*.34 + spread*u*(.33+.49*lane) + .19*bend);
            return [x, y, r, r * .88, side];
        });
        for (const sign of [-1, 1]) {
            const stone = element === "Earth";
            const sharp = stone || ice || element === "Lightning";
            const curve = sweepPath(rows.map(([z,y,r,w,x]) => [z,y,r,w,sign*x]));
            s.sweep(stone ? "mineral" : "shoulder plume", curve, () => owner, {
                sides: stone || ice ? 6 : 12, steps: sharp ? 2 : 4,
                distanceSteps: pet.contour && pet.design.slick ? (element === "Wind" ? 3 : 2) : 1,
                streak: [.27 + .46 * lane, 1, .09, .98],
                map: v => ice ? s.wild(i===1?"moonstone":"frost",.5+.416*v.s,v.t/3)
                    : pet.design?.seal ? s.wild("brine",.51+.39*v.s,v.t/(rows.length-1))
                    : s.flank(z - radius * v.t / rows.length, top + radius * (.41 - .22*v.c)),
            });
        }
    }
}
