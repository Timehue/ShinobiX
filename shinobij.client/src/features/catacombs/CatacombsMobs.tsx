/*
 * The Catacombs' roaming mobs on the floor a member stands on.
 *
 * A mob's tile is a rule of the clock (shared/catacombs-mobs.ts), so this
 * component keeps its own short tick and nothing is fetched while mobs walk.
 * When a free mob touches the member it reports the meeting; the server checks
 * it and decides whether the mob has caught them.
 */
import { useEffect, useRef, useState } from "react";
import { HollowGateAvatar } from "../hollowGate/HollowGateAvatar";
import { CATACOMBS_MOB_LOOKS, catacombsChaseTile, catacombsMobTile, catacombsReturnTile, catacombsTilesTouch } from "../../../../shared/catacombs-mobs";
import type { CatacombsRunView } from "../../lib/catacombs-api";

export function CatacombsMobs({ run, floor, width, walkable, tilePx, at, visible, artBase, free, onMeet }: {
    run: CatacombsRunView; floor: number; width: number; tilePx: number;
    /** The floor's open tiles ('1'), for the way a chasing mob runs. */
    walkable: string;
    /** The member's tile, and the tiles the party can see now. */
    at: number; visible: Set<number>; artBase: string | null;
    /** Whether a mob may catch this member now (not held, not knocked out). */
    free: boolean; onMeet: (mobId: string) => void;
}) {
    const startedAt = run.startedAt ?? run.now;
    const [elapsed, setElapsed] = useState(run.now - startedAt);
    useEffect(() => {
        const base = performance.now();
        const timer = window.setInterval(() => setElapsed(run.now - startedAt + performance.now() - base), 200);
        return () => window.clearInterval(timer);
    }, [run.now, startedAt]);

    const me = run.you?.slug;
    /** Where a chased member stands: this member here, a teammate where the party room last put them. */
    const targetTile = (slug: string) => {
        if (slug === me) return at;
        const mate = run.members.find((member) => member.slug === slug && member.floor === floor);
        return mate ? mate.y * width + mate.x : null;
    };
    const mobs = (run.mobs ?? []).filter((mob) => mob.floor === floor).map((mob) => {
        const target = mob.chase ? targetTile(mob.chase.slug) : null;
        const here = mob.tile ?? (mob.chase && target !== null ? catacombsChaseTile(walkable, width, mob.chase.tile, target, elapsed + startedAt - mob.chase.at)
            // After a chase it walks back to its road.
            : (mob.back && catacombsReturnTile(mob, walkable, width, mob.back, startedAt, elapsed + startedAt)) ?? catacombsMobTile(mob, elapsed));
        return { ...mob, here };
    });
    // A mob chasing a teammate is theirs to meet, not this member's.
    const met = free ? mobs.find((mob) => !mob.by && (!mob.chase || mob.chase.slug === me) && catacombsTilesTouch(mob.here, at, width))?.id : undefined;
    // One report per meeting, repeated every second and a half while they still touch.
    const ask = met ? `${met}:${Math.floor(elapsed / 1500)}` : "";
    const asked = useRef("");
    useEffect(() => {
        if (!met || asked.current === ask) return;
        asked.current = ask;
        onMeet(met);
    }, [met, ask, onMeet]);

    return <>{mobs.filter((mob) => visible.has(mob.here)).map((mob) => (
        <HollowGateAvatar key={mob.id} tileX={mob.here % width} tileY={Math.floor(mob.here / width)} tilePx={tilePx}
            name={CATACOMBS_MOB_LOOKS[mob.look]?.name ?? "Mob"} label={mob.kind === "card" ? "Card battle" : mob.kind === "pet" ? "Pet battle" : "Fight"}
            disposition="hostile" artBase={artBase} modelKind={CATACOMBS_MOB_LOOKS[mob.look]?.model} />
    ))}</>;
}
