import type { PetCastAction } from "./pet-cast-sockets";
import { DUEL_TPS, type DuelEvent, type DuelResult } from "./pet-duel-sim";
import { warfrontAttackCues } from "./pet-warfront-attack-causality";
import { createActorPoseSample, sampleActorByIdInto } from "./pet-warfront-rite-presentation";
import { warfrontReleaseTick } from "./pet-warfront-rig-motion";

export type WarfrontActionVisual = Readonly<{
    actorId: string;
    targetId: string;
    element: string | null;
    kind: "attack" | "support";
    technique: PetCastAction;
    effect: 'strike' | 'miss' | 'restore' | 'ward' | 'boost' | 'fizzle';
    start: number;
    contact: number;
    end: number;
    ox: number; oz: number; tx: number; tz: number;
}>;

type ScheduledAction = Pick<WarfrontActionVisual, "actorId" | "targetId" | "effect" | "technique" | "element"> &
    Readonly<{ tellTick: number; contactTick: number }>;

// The VFX, the caster and the low-detail atlas must agree on the release.
// Keep the named technique on its contact even in an overlapping replay.
export function warfrontPerformances(events: readonly DuelEvent[]): ScheduledAction[] {
    const actions: ScheduledAction[] = [];
    const key = (id: string, tick: number) => id + ":" + tick;
    const hits = new Map<string, DuelEvent>();
    for (const e of events) {
        if (e.type === "hit" && !hits.has(key(e.actorId, e.t))) hits.set(key(e.actorId, e.t), e);
    }
    const seen = new Set<string>();
    for (const cue of warfrontAttackCues(events)) {
        const { actorId, targetId, contactTick, element, ranged } = cue;
        const delivery = ranged ? "ranged" : "melee";
        const id = key(actorId, contactTick);
        if (seen.has(id)) continue;
        seen.add(id);
        const hit = hits.get(id);
        const tellTick = cue.tellTick < contactTick ? cue.tellTick : contactTick - 10;
        const technique = { moveName: hit?.move ?? "", moveKind: hit?.kind ?? "damage", delivery };
        actions.push({ actorId, targetId, contactTick, tellTick, element, effect: "strike", technique });
    }
    // Support and misses have no hit cue. Use the caster's original tell
    // even if the intended ally changes before a heal lands. A hit consumes
    // its own tell so a later passive cannot reuse that windup.
    const starts = new Map<string, DuelEvent>();
    for (const e of events) {
        if (e.type === "cast" || e.type === "ultimate" || e.type === "windup") {
            starts.set(e.actorId, e);
            continue;
        }
        if (e.type === "hit" || e.type === "ko") {
            starts.delete(e.actorId);
            continue;
        }
        if (e.type !== "heal" && e.type !== "shield" && e.type !== "buff" && e.type !== "whiff") continue;
        const start = starts.get(e.actorId);
        const tell = start && start.t < e.t && e.t - start.t <= DUEL_TPS * 1.5
            && (!e.move || !start.move || e.move === start.move) ? start : undefined;
        if (tell || e.type === "whiff") starts.delete(e.actorId);
        if (!e.targetId) continue;
        const id = key(e.actorId, e.t);
        if (seen.has(id)) continue;
        seen.add(id);
        // A patient can fall, leave reach or finish healing during the windup.
        // Keep the casting gesture. Older events can omit the amount.
        const effect = e.type === "heal" && e.dmg === 0 ? "fizzle"
            : e.type === "whiff" ? "miss" : e.type === "shield" ? "ward"
            : e.type === "heal" || e.kind === "cleanse" ? "restore" : "boost";
        const delivery = effect === "miss" && !e.ranged ? "melee" : "ranged";
        const technique = { moveName: e.move ?? tell?.move ?? "", moveKind: e.kind ?? tell?.kind ?? e.type, delivery };
        actions.push({ actorId: e.actorId, targetId: e.targetId, contactTick: e.t, tellTick: tell?.t ?? e.t - 8,
            element: e.element ?? tell?.element ?? null, effect, technique });
    }
    return actions.sort((a, b) => a.contactTick - b.contactTick);
}

/** One visible action per actor, including melee, misses and support. Snapshot
 * projectiles are born AFTER damage in this simulation, so they cannot own
 * attack presentation. Index the small windows once, not the entire replay
 * on every frame. A multi-target move still has one travelling silhouette. */
export function buildWarfrontActionTimeline(
    result: DuelResult,
    elements: ReadonlyMap<string, string | null | undefined>,
): readonly (readonly WarfrontActionVisual[])[] {
    const actions: WarfrontActionVisual[] = [];
    const origin = createActorPoseSample();
    const target = createActorPoseSample();
    for (const scheduled of warfrontPerformances(result.events)) {
        const { actorId, targetId, element, tellTick, contactTick: contact, effect, technique } = scheduled;
        const start = warfrontReleaseTick(tellTick, contact);
        sampleActorByIdInto(result, actorId, start, origin);
        sampleActorByIdInto(result, targetId, contact, target);
        const kind = effect === "strike" || effect === "miss" ? "attack" : "support";
        actions.push({ effect, actorId, targetId, element: element ?? elements.get(actorId) ?? null, kind, technique,
            start, contact, end: contact + (kind === 'support' ? 9 : 3),
            ox: origin.x, oz: origin.z, tx: target.x, tz: target.z });
    }
    const timeline: WarfrontActionVisual[][] = Array.from({ length: result.ticks + 10 }, () => []);
    for (const action of actions) {
        for (let tick = action.start; tick <= action.end && tick < timeline.length; tick++) {
            const slots = timeline[tick];
            const previous = slots.findIndex((entry) => entry.actorId === action.actorId);
            if (previous < 0) slots.push(action);
            else if (Math.abs(action.contact - tick) < Math.abs(slots[previous].contact - tick)) slots[previous] = action;
        }
    }
    return timeline;
}

export function warfrontActionProgress(action: WarfrontActionVisual, tick: number): number {
    return Math.max(0, Math.min(1, (tick - action.start) / Math.max(1, action.contact - action.start)));
}

/** Keep the elemental trail, then resolve aid around the recipient. */
export function warfrontContactStyle(effect: WarfrontActionVisual["effect"]) {
    switch (effect) {
        case "restore": return { color: "#65ffae", glyph: "ripple" } as const;
        case "ward": return { color: "#85dcff", glyph: "fault" } as const;
        case "boost": return { color: "#ffe188", glyph: "crescent" } as const;
        default: return null;
    }
}
