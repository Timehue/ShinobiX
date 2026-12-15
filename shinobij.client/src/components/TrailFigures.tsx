import { attention } from './underground/actor-motion';
import type { trailMembers } from './underground/party-formation';
import type { Nameplate } from './underground/projection';
import { HollowGateAvatar, type GroundProjection } from '../features/hollowGate/HollowGateAvatar';

export function TrailFigures({ members, plates, width, tilePx, project, focus }: {
    members: ReturnType<typeof trailMembers>; plates: ReadonlyMap<string | number, Nameplate>;
    width: number; tilePx: number; project: GroundProjection; focus: number;
}) {
    return <>{members.map(({ name, partyKey, subtitle, tile, trail, flank }) =>
        <HollowGateAvatar project={project} flank={flank} facing={attention(tile, focus, width)}
            key={name + ':' + trail.floor} name={name} tileX={tile % width} path={trail.path}
            tileY={Math.floor(tile / width)} tilePx={tilePx} modelKind={trail.model ?? 'starter-one'}
            labelSide={flank ?? 'center'} nameplate={plates.get(partyKey)} label={subtitle} />
    )}</>;
}
