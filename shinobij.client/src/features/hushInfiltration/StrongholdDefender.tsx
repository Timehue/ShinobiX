import { ExpeditionActor } from '../../components/underground/ExpeditionActor';
import { restDirection } from '../../components/underground/actor-motion';
import { useLayoutEffect, useRef } from "react";
import { useSectorModelPins } from "../../lib/sector-model-pins";
import { WorldStandingFigure } from '../../components/WorldStandingFigure';
import { SectorModelFigure, type SectorModelHandle } from "../../components/SectorModelFigure";
import { useWorldModelArtBase } from "../../lib/sector-obstacles";
import { HUSH_AVATAR_ASSET_REVISION } from "../../lib/hush-infiltration-api";

export function StrongholdDefender({ portrait, name, caption, size, tileSize, overview, lookRight, lookAway }: {
    portrait: string | null; name: string; caption: string; size: number; tileSize: number; overview: boolean; lookRight?: boolean; lookAway?: boolean;
}) {
    const artBase = useWorldModelArtBase();
    const {portraitModels} = useSectorModelPins();
    // Village portraits use this cache revision. The build pins their underlying files.
    const suffix = "?v=" + HUSH_AVATAR_ASSET_REVISION;
    const source = portrait?.endsWith(suffix) ? portrait.slice(0, -suffix.length) : portrait;
    const kind = source && portraitModels.get(source);
    const village = source?.match(/^\/hush\/(moonshadow|ashenleaf|stormveil|frostfang)\.webp$/)?.[1];
    const portraitKind = kind || (village ? village + '-defender' : 'patrol');
    const figure = useRef<SectorModelHandle>(null);
    useLayoutEffect(() => {
        figure.current?.place(0, 0, tileSize * 12, false);
    }, [artBase, kind, tileSize]);
    return <span className="stronghold-hush-station" style={{ width: size, height: size * 1.28 }}>
        <i aria-hidden="true" />
        <WorldStandingFigure className="stronghold-hush" kind={portraitKind} name={name} />
        <ExpeditionActor kind={portraitKind} right={lookRight} away={lookAway} />
        {artBase && kind && <SectorModelFigure idleAtPost restLook={restDirection(lookRight, lookAway)} key={kind} ref={figure} kind={kind} artBase={artBase} />}
        {!overview && <b>{name}<small>{caption}</small></b>}
    </span>;
}
