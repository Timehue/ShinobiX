import pages from "../data/combat-motion.json" with { type: "json" };
import { battleSpritePath } from "./battlefield-imports";
import { coastCastMember } from "../../../shared/coast-cast";
import {
    parseWandererId, WANDERER_MAX_INDEX, WANDERER_NIGHT_INDEX, WANDERER_RIFT_INDEX, WANDERER_TRADE_INDEX,
} from "../../../shared/wanderer-roster";

const coastPatrols: Record<string, string> = {
    scout: "underground-patrol", blade: "underground-bandit", warden: "ambush-bandit-3",
    nightwalker: "underground-night-ninja", "saltmarsh-hound": "hollow-hound",
    "brackwater-fox": "ember-fox", "briar-stalker": "riftspawn", "rime-hound": "hollow-hound",
    "crown-shade": "riftspawn",
};

function worldActor(visual: string, still: string) {
    if (visual.startsWith("world-coast-patrol-")) {
        const id = visual.slice("world-coast-patrol-".length);
        if (Object.hasOwn(coastPatrols, id)) return coastPatrols[id];
    }
    if (visual.startsWith("world-bounty-")) return "bounty-hunter";
    if (visual.startsWith("world-patrol-")) return "patrol";
    if (visual.startsWith("world-ambush-")) {
        return ["world-bandit", "ambush-bandit-2", "ambush-bandit-3", "bandit-warlord"][Number(visual.split("-").at(-1))];
    }
    if (visual === "world-wanderer-nemesis") return "nemesis";
    if (visual === "raiju-storm-hound" || /^world-questbook-.+-raiju-storm-hound$/.test(visual)) return "raiju-storm-hound";
    if (visual.startsWith("world-wanderer-")) {
        const slot = parseWandererId(visual.slice("world-wanderer-".length))?.index;
        if (slot === WANDERER_NIGHT_INDEX) return "nightblade";
        if (slot === WANDERER_TRADE_INDEX) return "rival-miner";
        if (slot === WANDERER_RIFT_INDEX) return "riftspawn";
        if (slot != null && slot <= WANDERER_MAX_INDEX) return "world-bandit";
    }
    if (still === "ai-rival-fallback") {
        if (visual.startsWith("world-coast-cast-")) return coastCastMember(visual.slice("world-coast-cast-".length))?.model;
        if (Object.hasOwn(pages, visual)) return visual;
        if (visual.startsWith("world-questbook-")) {
            return Object.keys(pages).filter(key => visual.endsWith("-" + key)).sort((a, b) => b.length - a.length)[0];
        }
    }
}

/** A custom upload, model blob or remote body keeps its own art. */
export function battleMotionArt(src: string, visual?: string, imports?: ReadonlyMap<string, string>) {
    const path = battleSpritePath(src, imports);
    const match = /^\/(?:combat-actors|src\/assets\/combat-actors|world-boss|coast\/bosses|underground|hollow-gate)\/(?:[\w-]+\/)*([\w-]+)\.webp$/.exec(path);
    const base = match?.[1].replace(/-idle$/, "");
    let id: string | undefined;
    if (base) {
        if (path.startsWith("/combat-actors/cinderhold/")) id = "cinderhold-" + base;
        else if (visual && (path.startsWith("/src/assets/") || path.startsWith("/hollow-gate/"))) {
            id = worldActor(visual, base);
        }
        id ??= base === "wanderer-patrol-v1" ? "patrol" : base;
    }
    if (!id || !Object.hasOwn(pages, id)) return;
    return { id, url: "/combat-motion/" + id + ".webp?v=" + pages[id as keyof typeof pages] };
}
