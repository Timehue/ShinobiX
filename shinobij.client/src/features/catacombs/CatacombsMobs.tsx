/*
 * The Catacombs' roaming mobs on the floor a member stands on.
 *
 * A mob's tile is a rule of the clock (shared/catacombs-mobs.ts), so this
 * component keeps its own short tick and nothing is fetched while mobs walk.
 * When a free mob touches the member it reports the meeting; the server checks
 * it and decides whether the mob has caught them.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { nearbyFigure, residentAttention } from '../../components/underground/actor-motion';
import { placeNames, project, type Badge, type Camera, type Flank } from '../../components/underground/projection';
import { HollowGateAvatar } from "../hollowGate/HollowGateAvatar";
import { CATACOMBS_MOB_LOOKS, catacombsChaseTile, catacombsMobTile, catacombsReturnTile, catacombsTilesTouch } from "../../../../shared/catacombs-mobs";
import type { CatacombsRunView } from "../../lib/catacombs-api";

export function CatacombsMobs({ run, floor, width, walkable, camera, at, visible, boss, artBase, free, onMeet, members, reserved, children }: {
    members: readonly { tile: number; flank?: Flank }[];
    reserved: readonly Badge[];
    run: CatacombsRunView; floor: number; width: number; camera: Camera; boss: number;
    /** Keep the patrol clock and the party reactions out of the terrain render. */
    children: (watching: number) => ReactNode;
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

    const residents = mobs.filter(mob => visible.has(mob.here)).map(mob => ({
        ...mob, tile: mob.here, name: CATACOMBS_MOB_LOOKS[mob.look]?.name ?? 'Mob',
        subtitle: mob.by ? 'In combat' : mob.chase ? mob.chase.slug === me ? 'Hunting you' : 'Chasing ally'
            : mob.back ? 'Returning' : undefined,
        facing: mob.chase ? targetTile(mob.chase.slug) ?? -1 : mob.by ? targetTile(mob.by) ?? -1 : at,
    }));
    const bodies = members.map(({ tile, flank }) => ({ tile, flank }));
    const plates = placeNames(camera, width, at, boss, [...bodies, ...residents], undefined, reserved);
    const watching = nearbyFigure(at, width, [boss, ...residents.map(mob => mob.tile)]);
    return <>
        {residents.map(mob => (
            <HollowGateAvatar project={project} key={mob.id} tileX={mob.tile % width} tileY={Math.floor(mob.tile / width)} tilePx={camera.tile}
                name={mob.name} nameplate={plates.get(mob.tile)}
                label={mob.subtitle ?? (mob.kind === 'card' ? 'Card battle' : mob.kind === 'pet' ? 'Pet battle' : 'Fight')}
                intent={mob.by ? 'engaged' : mob.chase ? 'hunt' : mob.back ? 'return' : undefined}
                disposition="hostile" facing={residentAttention(mob.tile, mob.facing, width, !!(mob.chase || mob.by))} artBase={artBase} modelKind={CATACOMBS_MOB_LOOKS[mob.look]?.model} />
        ))}
        {children(watching)}
    </>;
}
