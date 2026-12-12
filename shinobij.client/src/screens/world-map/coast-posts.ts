import type { CoastSector, QuestLinesList } from "../../lib/quest-lines-api";
import type { CoastJob } from "../../../../shared/coast-work";
import { col, row, neighbours, GRID } from "./coast-grid";

// Distance in tiles from the crop or footprint top to the painted ridge.
const roofOffsets: Readonly<Record<string, number>> = {
    "brackwater-counter-113": 0.28, "briarwood-gate-121": 0.13,
    "brackwater-counter-118": -0.62, "brackwater-tree-120": -0.32,
    "briarwood-counter-122": -0.22, "briarwood-fort-126": -0.33,
    "whitecrown-counter-134": 0.15, "whitecrown-counter-136": 0.18,
    "whitecrown-fort-138": -0.54,
    "hushcrown-trial-141": 0.30, "hushcrown-trial-143": 0.24,
    "hushcrown-counter-144": 0.75, "hushcrown-trial-145": 0.68,
    "hushcrown-gate-147": 0.16, "hushcrown-fort-148": -0.15,
    "hushcrown-fort-150": -0.20, "hushcrown-throne-150": 0.24,
};

/** Use the same painted ridge for the sign and the gap left above the door. */
export function coastDoorSign(layout: Pick<CoastSector, "foreground">, site: CoastSector["sites"][number]) {
    const [left, top, size] = site.footprint;
    const crop = layout.foreground?.find(piece => piece.image === "/coast-map/" + site.sprite);
    return {
        x: crop ? (crop.left + crop.width / 2) * GRID : left + size / 2,
        y: (crop ? crop.top * GRID : top) + (roofOffsets[site.id] ?? 0),
        feet: crop ? crop.feet * GRID : top + size,
        width: Math.max((crop ? crop.width * GRID : size) / 2 + .24, .5 + site.name.length * .075),
    };
}

type Post = { tile: number; round?: number[] };
type Place = { id: string; tile: number };
const gap = (a: number, b: number) => Math.abs(col(a) - col(b)) + Math.abs(row(a) - row(b));

/** A player's destination and each worker's standing ground are reserved
 * before anyone takes a step. Only a patrol uses the road (=) tiles. */
export function coastPosts(sector: number, layout: Pick<CoastSector, "sites" | "exits" | "mask" | "actorMask" | "resources" | "foreground">,
    coast: QuestLinesList["coast"] | undefined, jobs: readonly CoastJob[], progress: Record<string, number>) {
    const posts: Place[] = [];
    const reserved = new Set([
        ...layout.exits.map(exit => exit.tile),
        ...layout.sites.map(site => site.approach),
        ...(layout.resources ?? []).flatMap(node => [node.approach, node.target]),
        ...jobs.flatMap(job => job.steps.filter(step => step.sector === sector).map(step => step.tile)),
    ]);
    // Leave the net rack, its label and the work approach clear, including
    // while Urabe walks along the right-hand side of the rack.
    if (sector === 101) for (const tile of [102, 113, 114, 125, 126]) reserved.add(tile);
    for (const job of jobs) {
        if (job.steps[0].sector !== sector) continue;
        const finished = (progress[job.id] ?? 0) >= job.steps.length;
        const tile = finished && job.prop === "tracks" ? job.steps.at(-1)!.tile : job.workerTile;
        if (finished && job.prop === "tracks") reserved.delete(tile);
        posts.push({ id: job.id, tile });
    }
    for (const figure of coast?.figures ?? []) {
        if (figure.sector === sector) posts.push({ id: figure.label, tile: figure.site === "saltstair-dock-101" ? 103 : figure.tile });
    }
    for (const leader of coast?.leaders ?? []) {
        if (leader.sector === sector) posts.push({ id: leader.id, tile: leader.tile });
    }
    for (const person of coast?.people ?? []) {
        if (person.sector !== sector || sector === 105 || jobs.some(j => j.resident === person.label)) continue;
        // The smith checks the fittings outside the forge. The artificer
        // receives incoming material on the far side of the cart track.
        let tile = person.tile;
        if (sector === 101 && person.model === "coast-sovereign-smith") tile = 128;
        if (sector === 101 && person.model === "coast-sovereign-artificer") tile = 78;
        posts.push({ id: person.label, tile });
    }
    const signs = layout.sites.filter(site => site.floors?.length).map(site => coastDoorSign(layout, site));
    const free = new Set<number>();
    (layout.actorMask ?? layout.mask).forEach((cells, y) => [...cells].forEach((cell, x) => {
        const tile = y * GRID + x;
        if (cell !== "." || reserved.has(tile)) return;
        // Keep heads out of signs and leave a path past the roof, including on small screens.
        if (!signs.some(sign => Math.abs(x + .5 - sign.x) < sign.width && y + .5 > sign.y - 1.2 && y + .5 < sign.feet)) free.add(tile);
    }));
    const result = new Map<string, Post>();
    for (const post of posts) {
        // Keep authored work spots whenever possible. A blocked painted doorway
        // resolves to the nearest open verge, away from the approach button.
        const tile = free.has(post.tile) ? post.tile : [...free].sort((a, b) => gap(a, post.tile) - gap(b, post.tile) || a - b)[0];
        if (tile === undefined) continue;
        free.delete(tile);
        result.set(post.id, { tile });
    }
    for (const post of result.values()) {
        const tile = post.tile;
        const step = neighbours(tile).find(next => free.has(next));
        if (step === undefined) continue; // a glance at the post is still possible
        free.delete(step);
        // A repeated tile is almost three seconds at the resident walking
        // speed. Vary the two pauses, allowing at most two beats at either end.
        post.round = [tile, tile, step, step];
        if (tile % 3 === 1) post.round.push(step);
        post.round.push(tile);
        if (tile % 3 === 2) post.round.push(tile);
    }
    return result;
}
