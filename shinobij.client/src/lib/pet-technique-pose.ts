export type PetTechniqueStyle = 'neutral' | 'jab' | 'sweep' | 'heavy' | 'lunge' | 'channel' | 'roar' | 'rise';
export type PetTechniquePose = { pitch: number; yaw: number; roll: number };

/** Hexes, binds and taunts: the pet rears its head and shakes out a cry. */
const ROAR_KINDS = new Set(['stun', 'freeze', 'confuse', 'debuff', 'mark', 'slow', 'movelock', 'taunt']);
/** Buffs, wards and mending: the pet rises and opens its chest. */
const RISE_KINDS = new Set(['buff', 'haste', 'shield', 'barrier', 'absorb', 'heal', 'weather', 'protect', 'cleanse']);

/** Resolve once when the move changes. Reuse the rig's authored take: no extra
 * tracks, geometry, particles or per-frame skeleton traversal. The engine's
 * move kind decides first, because a hex or a ward should not borrow the
 * body language of a bite just because its name sounds like one. */
export function petTechniqueStyle(name?: string, casting = false, kind?: string): PetTechniqueStyle {
    if (!name) return 'neutral';
    const k = String(kind ?? '').toLowerCase();
    if (ROAR_KINDS.has(k)) return 'roar';
    if (RISE_KINDS.has(k)) return 'rise';
    if (k === 'crush' || k === 'push') return 'heavy';
    if (k === 'lifesteal') return 'lunge';
    if (casting) return 'channel';
    if (/breaker|slam|crush|quake|impact|crash|maul|overrun/i.test(name)) return 'heavy';
    if (/sweep|tail|claw|slash|rend|wound|whip/i.test(name)) return 'sweep';
    if (/pounce|fang|bite|rush|tackle|lunge|charge/i.test(name)) return 'lunge';
    return 'jab';
}

/** The move takes scripts/author-pet-technique-takes.mjs appends to a pet's
 * GLB, one per strike style: a cast (blast) for elemental attacks and a rise
 * for buffs, wards and mending. A pet without them plays its attack take. */
export const PET_TECHNIQUE_TAKES = ['bite', 'swipe', 'slam', 'roar', 'blast', 'rise'] as const;
export type PetTechniqueTake = typeof PET_TECHNIQUE_TAKES[number];

export function petTechniqueTake(style: PetTechniqueStyle): PetTechniqueTake | null {
    return style === 'lunge' ? 'bite' : style === 'sweep' ? 'swipe' : style === 'heavy' ? 'slam' : style === 'roar' ? 'roar'
        : style === 'channel' ? 'blast' : style === 'rise' ? 'rise' : null;
}

/** A small, grounded torso accent. Host-owned progress keeps contact aligned
 * with the actual hit and pauses perfectly with the battle clock. Zero at the
 * phrase boundaries prevents a lingering move from leaking into idle/KO. */
export function petTechniquePose(style: PetTechniqueStyle, motion: string, progress: number): PetTechniquePose {
    const pose = { pitch: 0, yaw: 0, roll: 0 };
    if (style === 'neutral' || !['windup', 'strike', 'recover'].includes(motion)) return pose;
    const p = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
    const anticipation = p * p * (3 - 2 * p);
    const release = (1 - p) ** 2;
    const beat = motion === 'windup' ? -anticipation : motion === 'strike' ? release : .22 * release;
    if (beat === 0) return pose;
    if (style === 'sweep') { pose.yaw = beat * .1; pose.roll = beat * -.035; }
    else if (style === 'heavy') pose.pitch = beat * .095;
    else if (style === 'lunge') { pose.pitch = beat * .055; pose.yaw = beat * .025; }
    else if (style === 'channel') { pose.pitch = beat * -.035; pose.roll = beat * .025; }
    else if (style === 'roar') {
        // Head up through the windup, then a cry that shakes side to side and
        // dies away. sin(0) keeps the phrase boundaries at rest.
        pose.pitch = motion === 'windup' ? beat * .09 : -.08 * Math.abs(beat);
        pose.yaw = motion === 'windup' ? 0 : Math.sin(p * Math.PI * 5) * .06 * Math.abs(beat);
    } else if (style === 'rise') {
        // Draw in low, then lift the chest and hold it open as the power lands.
        pose.pitch = motion === 'windup' ? -beat * .04 : -.085 * Math.abs(beat);
        pose.roll = motion === 'windup' ? 0 : Math.sin(p * Math.PI) * .03 * Math.abs(beat);
    }
    else { pose.pitch = beat * .025; pose.yaw = beat * -.035; }
    return pose;
}
