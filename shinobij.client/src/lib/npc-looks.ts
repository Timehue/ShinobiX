import { createContext, useContext, useLayoutEffect, useSyncExternalStore } from "react";

/** A costume is independent of the actor's job, interaction and battle spec. */
const uniforms: Record<string, string> = {
    "Scout Riku": "ashenleaf-defender", "Pathfinder Aya": "coast-wild-tracker",
    "Dock Runner Yori": "stormveil-defender", "Dock Runner Hana": "courier",
    "Keeper Yui": "moonshadow-defender", "Keeper Sho": "pilgrim",
    "Trail Watch Emi": "frostfang-defender", "Trail Watch Ryo": "patrol",
    "Gate Watch Jiro": "underground-patrol", "Gate Watch Noe": "patrol",
    "City Runner Toru": "underground-wayfarer", "City Runner Mio": "courier",
    "Tamer Tomoe": "pet-mentor-tomoe", "Scribe Ihara": "chronicle-scribe",
    "Kite Harrow": "kite-harrow", "Wandering Sage": "wandering-sage",
};
const travelers = ["underground-wayfarer", "pilgrim", "merchant", "courier", "gambler", "medic", "sage", "angler", "rival-miner", "tracker"];
const guards = ["underground-patrol", "patrol", "bounty-hunter", "stormveil-defender", "ashenleaf-defender", "moonshadow-defender", "frostfang-defender"];
const foes = ["world-bandit", "ambush-bandit-2", "ambush-bandit-3", "underground-bandit", "nightblade", "underground-night-ninja"];
const alternatives: Record<string, string[]> = {
    medic: ["underground-medic", "pilgrim"], "underground-medic": ["medic"],
    courier: ["underground-wayfarer", "merchant"], tracker: ["bounty-hunter", "angler", "rival-miner"],
    merchant: ["gambler", "courier"], pilgrim: ["sage", "underground-wayfarer"],
    "coast-banner-sentry": ["coast-banner-scout", ...guards], "coast-banner-scout": ["coast-banner-sentry", ...guards],
    "coast-wild-tracker": ["coast-wild-beastkeeper", "tracker"], "coast-wild-beastkeeper": ["coast-wild-tracker", "medic"],
    "coast-sovereign-smith": ["coast-sovereign-artificer", "rival-miner"], "coast-sovereign-artificer": ["coast-sovereign-smith", "merchant"],
    "coast-nameless-scribe": ["coast-nameless-exile", "sage"], "coast-nameless-exile": ["coast-nameless-scribe", "pilgrim"],
    "coast-veil-gambler": ["coast-veil-smuggler", "gambler"], "coast-veil-smuggler": ["coast-veil-gambler", "merchant"],
};
const animals = ["ember-fox", "hollow-hound", "riftspawn", "raiju-storm-hound"];
function choices(kind: string): string[] {
    if (animals.includes(kind)) return animals;
    const related = alternatives[kind] ?? (guards.includes(kind) ? guards : foes.includes(kind) ? foes : travelers);
    return [...related, ...travelers, ...guards, ...foes];
}

type Look = { id: string; kind: string; priority: number };

/** Reserve every first choice before handing out alternatives. A visitor cannot
 * take a second worker's uniform just because it arrived first. */
export function chooseNpcLooks(cast: Iterable<Look>) {
    const sorted = Array.from(cast).sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
    const assigned = new Map<string, string>(), taken = new Set<string>();
    function give(actor: Look, kind: string) {
        assigned.set(actor.id, kind);
        taken.add(kind);
    }
    for (const actor of sorted) {
        if (!taken.has(actor.kind)) give(actor, actor.kind);
    }
    for (const actor of sorted) {
        if (assigned.has(actor.id)) continue;
        const kind = choices(actor.kind).find(option => !taken.has(option));
        give(actor, kind ?? actor.kind);
    }
    return assigned;
}

/** Each visible field or room owns one register. Updates are limited to cast
 * changes and are committed before paint. Positions never drive React state. */
export class NpcLooks {
    private actors = new Map<string, Look>();
    private assigned = new Map<string, string>();
    private listeners = new Set<() => void>();
    subscribe = (listen: () => void) => {
        this.listeners.add(listen);
        return () => { this.listeners.delete(listen); };
    };
    mount(actor: Look) {
        this.actors.set(actor.id, actor);
        if (Array.from(this.assigned.values()).includes(actor.kind)) {
            // Resolve ties over the full cast so arrival order cannot pick a
            // winner. An unrelated arrival or departure changes no costumes.
            this.assigned = chooseNpcLooks(this.actors.values());
            this.listeners.forEach(listen => listen());
        } else this.assigned.set(actor.id, actor.kind);
        return () => {
            if (this.actors.get(actor.id) !== actor) return;
            this.actors.delete(actor.id);
            this.assigned.delete(actor.id);
        };
    }
    get(id: string) { return this.assigned.get(id); }
}

export const NpcLooksContext = createContext<NpcLooks | null>(null);
const outside = () => () => undefined;
export function useNpcLook(id: string, name: string, preferred: string, priority: number, skip = false) {
    const register = useContext(NpcLooksContext);
    const uniform = uniforms[name];
    const kind = uniform ?? preferred;
    const rank = uniform ? Math.min(1, priority) : priority;
    useLayoutEffect(() => skip ? undefined : register?.mount({ id, kind, priority: rank }), [register, id, kind, rank, skip]);
    const read = () => skip ? kind : register?.get(id) ?? kind;
    return useSyncExternalStore(register?.subscribe ?? outside, read, read);
}
