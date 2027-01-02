export const RATE = 22_050;
function seeded(text: string) {
    let n = 2166136261;
    for (const letter of text) n = Math.imul(n ^ letter.charCodeAt(0), 16777619);
    return () => {
        n = Math.imul(n ^ (n >>> 15), 2246822519) + 0x6d2b79f5 | 0;
        return ((n ^ (n >>> 13)) >>> 0) / 4294967296;
    };
}
/** Bigger, rarer animals speak lower and longer. */
const depth: Record<string, number> = { standard: 1, rare: .74, legendary: .5, mythic: .38 };

/** Every species has one call, worked out from its id, so it always sounds the same. */
export function petCrySamples(id: string, element = '', rarity = 'standard') {
    const random = seeded(id), size = depth[rarity] ?? 1;
    const syllables = 1 + Math.floor(random() * 3);
    const base = (300 + random() * 520) * size, ratio = 1 + Math.floor(random() * 3) / 2, bite = .6 + random() * 2.2;
    const parts = Array.from({ length: syllables }, () => ({ length: (.1 + random() * .16) / Math.sqrt(size), from: .8 + random() * .7, to: .55 + random() * .8 }));
    const gap = Math.round(.035 * RATE);
    const out = new Float32Array(parts.reduce((total, part) => total + Math.round(part.length * RATE) + gap, 0));
    let at = 0, phase = 0, breath = 0;
    for (const part of parts) {
        const length = Math.round(part.length * RATE);
        for (let i = 0; i < length; i++) {
            const t = i / length;
            phase += 2 * Math.PI * base * (part.from + (part.to - part.from) * t) / RATE;
            let voice = Math.sin(phase + bite * (1 - t * .6) * Math.sin(phase * ratio));
            breath += (random() * 2 - 1 - breath) * .35;
            if (element === 'Water') voice *= .7 + .3 * Math.sin(2 * Math.PI * 24 * i / RATE);
            else if (element === 'Lightning') voice = voice * .6 + Math.sign(voice) * .22;
            else if (element === 'Earth') voice = voice * .7 + Math.sin(phase / 2) * .4;
            const air = element === 'Wind' ? .55 : element === 'Fire' ? .35 : .12;
            out[at + i] = (voice * (1 - air * .6) + breath * air) * Math.min(1, t * 14) * (1 - t) ** .7 * .62;
        }
        at += length + gap;
    }
    return out;
}
/** Short, irregular closed-mouth rumble. Two chest resonances follow
 * a single exhale, with a different rate and rasp on each animal. */
export function petGrowlSamples(id: string, rarity = "standard") {
    const random = seeded(id + ":breath");
    const mass = Math.sqrt(depth[rarity] ?? 1);
    const n = Math.round(RATE * (.41 + .18 * random()) / mass);
    const frequency = mass * (117 + 34 * random());
    const out = new Float32Array(n);
    let throat = 0, rumble = 0, air = 0;
    for (let i = 0; i < n; i++) {
        const t = i / n;
        air += .19 * (random() * 2 - 1 - air);
        rumble += .022 * (air - rumble);
        throat += Math.PI * 2 * frequency / RATE * (1.16 - .41 * t + 1.48 * rumble);
        const grain = Math.sin(throat + .81 * Math.sin(2 * throat)) + .42 * Math.sin(throat * 2.96);
        const chest = .49 + .27 * Math.sin(throat * .23) + .23 * Math.sin(throat * .37);
        out[i] = (grain * chest * .44 + air * .46) * Math.sin(Math.PI * t) ** .77;
    }
    return out;
}

export type StepGround = 'earth' | 'grass' | 'wood' | 'stone' | 'snow' | 'wet';
const steps: Record<StepGround, { length: number; soft: number; thud: number }> = {
    earth: { length: .06, soft: .22, thud: .5 }, grass: { length: .08, soft: .5, thud: .15 }, wood: { length: .05, soft: .16, thud: 1 },
    stone: { length: .035, soft: .6, thud: .35 }, snow: { length: .1, soft: .34, thud: .1 }, wet: { length: .09, soft: .3, thud: .3 },
};
export function stepSamples(ground: StepGround) {
    const { length, soft, thud } = steps[ground], random = seeded(ground);
    const out = new Float32Array(Math.round(length * RATE));
    let low = 0;
    for (let i = 0; i < out.length; i++) {
        const t = i / out.length;
        low += (random() * 2 - 1 - low) * soft;
        out[i] = (low + Math.sin(2 * Math.PI * 92 * i / RATE) * thud * (1 - t)) * Math.min(1, t * 20) * (1 - t) ** 2;
    }
    return out;
}
