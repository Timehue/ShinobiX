import { PET_FIELD_CONTACTS, PET_TRAVEL_MS } from "../generated/pet-travel";

// Legacy sheets have four rows, front idle, rear idle, front travel and rear travel.
// Paired sheets hold the rest and alert poses twice each. Their rear view
// only has strides, so plant the feet on the first rear pose when stopped.
const flight = new Set([
    "standard-3", "standard-7", "standard-10", "standard-17", "standard-18", "standard-27",
    "standard-35", "standard-36", "standard-37", "standard-38", "standard-39", "standard-43",
    "rare-3", "rare-7", "rare-10", "rare-17", "rare-18", "rare-27", "rare-35", "rare-36",
    "rare-37", "rare-38", "rare-39", "rare-44", "legendary-1", "legendary-6", "legendary-10",
    "legendary-16", "legendary-21", "legendary-25", "mythic-5", "mythic-10", "starter-wind-r", "starter-wind-l",
]);
const glide = new Set([
    "standard-11", "standard-32", "standard-34", "rare-6", "rare-11", "rare-31", "legendary-7",
    "legendary-18", "legendary-19", "legendary-20", "mythic-6", "mythic-11", "starter-water", "starter-water-l",
]);
const hop = new Set(["standard-1", "standard-8", "standard-19", "rare-1", "rare-8", "rare-19", "rare-42"]);
const heavy = new Set(["standard-5", "standard-45", "rare-5", "starter-earth", "starter-earth-r", "starter-earth-l", "legendary-27", "legendary-29", "mythic-9"]);

const walk = { step: 155, lift: .025 };
const bound = { step: 150, lift: .105 };
const fly = { step: 125, lift: .065 };
const slide = { step: 230, lift: 0 };
const lumber = { step: 235, lift: .012 };

export function petGait(id: string) {
    if (flight.has(id)) return fly;
    if (glide.has(id)) return slide;
    if (hop.has(id)) return bound;
    return heavy.has(id) ? lumber : walk;
}

export const hasRearIdle = (id: string) => id === "standard-7" || id === "rare-26";
export const idleFrameMs = 290;

export function fieldPetFrame(id: string, ms: number, moving: boolean, rear: boolean) {
    const gait = petGait(id);
    const tick = ms / (moving ? gait.step : idleFrameMs);
    const column = !moving && rear && !hasRearIdle(id) ? 0 : Math.floor(tick) % 4;
    const row = (moving ? 2 : 0) + Number(rear);
    const lift = moving ? gait.lift * Math.abs(Math.sin(Math.PI * tick / 2)) : 0;
    return { column, row, lift };
}

// A stationary animal keeps its last heading. A slight diagonal should
// not flip the sprite at every path correction.
export function petHeading(dx: number, dy: number, previous: { right: boolean; rear: boolean }) {
    const distance = Math.hypot(dx, dy);
    if (distance < .00001) return previous;
    return { right: Math.abs(dx) < distance * .1 ? previous.right : dx > 0, rear: dy < -.38 * distance };
}

export type FieldPetMotion = "idle" | "walk" | "run";
export const FIELD_PET_FRAMES = 8;
export const FIELD_PET_ROWS = 24;

export function petDirection(heading: number) {
    return ((Math.round(heading * 4 / Math.PI) % 8) + 8) % 8;
}

export function companionDurations(id: string) {
    return PET_TRAVEL_MS[id] ?? [2200, 880, 520];
}

/** Starting at south, with +π/2 pointing east.
 * Height, lift and the contact plane are baked by the same skeleton as battle. */
export function companionFrame(id: string, elapsedMs: number, motion: FieldPetMotion, heading: number) {
    const direction = petDirection(heading);
    const sequence = motion === "walk" ? 1 : motion === "run" ? 2 : 0;
    const duration = companionDurations(id)[sequence];
    const column = Math.floor(Math.max(0, elapsedMs) / duration * FIELD_PET_FRAMES) % FIELD_PET_FRAMES;
    return { column, row: direction * 3 + sequence };
}

/** Keep one stable floor pivot throughout a stride, including airborne frames. */
export function fieldPetContact(id: string, heading: number) {
    const anchors = PET_FIELD_CONTACTS[id];
    const i = petDirection(heading) * 2;
    return anchors ? { x: anchors[i] / 1000, y: anchors[i + 1] / 1000 } : { x: .5, y: .965 };
}

export function paintFieldPet(
    c: CanvasRenderingContext2D, img: HTMLImageElement, id: string, x: number, feet: number,
    extent: number, heading: number, motion: FieldPetMotion, elapsedMs: number,
) {
    if (!img.naturalWidth || !img.naturalHeight || extent <= 0) return;
    // A previous map may still be open with a 4×4 image in memory.
    if (img.naturalWidth === img.naturalHeight) {
        const unit = img.naturalWidth / 4;
        const { column, row } = fieldPetFrame(id, elapsedMs, motion !== "idle", Math.cos(heading) < -.38);
        const side = extent * unit / (unit - 4);
        c.save();
        c.translate(x, feet);
        if (Math.sin(heading) > .01) c.scale(-1, 1);
        c.drawImage(img, unit * column, unit * row, unit, unit, -side / 2, -side + 2 * side / unit, side, side);
        c.restore();
        return;
    }
    const unit = img.naturalWidth / FIELD_PET_FRAMES;
    const { column, row } = companionFrame(id, elapsedMs, motion, heading);
    const side = extent / .93;
    const pivot = fieldPetContact(id, heading);
    c.drawImage(img, unit * column, unit * row, unit, unit, x - side * pivot.x, feet - side * pivot.y, side, side);
}
