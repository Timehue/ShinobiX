import { memo, useId, useMemo } from 'react';
import './underground-sector.css';
import './underground/perspective.css';
import { planUndergroundFloorFeatures, type UndergroundFloorFeature as Fixture } from '../../../shared/underground-floor-features';
import { UndergroundFloorFeature } from './UndergroundFloorFeature';
import { RiftBreach, RiftEnergyOverlay } from './RiftBreach';
import { buildArchitecture, doorLight, type ScenePlan } from './underground/architecture';
import { ground, project, sceneWindow, type Camera } from './underground/projection';
import { SceneSurface } from './underground/SceneSurface';
import { FortressStation, RoofMaterials } from './underground/FortressStation';
import type { RiftCourt, SceneTheme } from './underground/finishes';
import type { Tide } from './underground/masonry';

type Props = ScenePlan & {
    camera: Camera;
    theme: SceneTheme;
    court?: RiftCourt;
    vault?: boolean;
    tide?: Tide;
    features?: readonly Fixture[];
    roomArt?: Readonly<Record<number, string>>;
    terrace?: { id: number; south: boolean };
    passageArt?: string;
    /** A stronghold's own room shell and corridor tile, in place of the shared fortress floors. */
    fortressArt?: { room: string; passage: string };
};

/** Painted floors occupy only known ground. The masonry above them, actor feet,
 * visibility masks and hit targets all share the same board projection. */
export const UndergroundSectorTerrain = memo(function UndergroundSectorTerrain({ tiles, width, rooms, floor, visible, known,
    theme, court, camera, vault, breaches, features, roomArt, passageArt, terrace, tide = 'low', fortressArt }: Props) {
    const id = useId().replaceAll(':', '');
    const fortress = vault !== undefined;
    const lit = useMemo(() => doorLight(tiles, width, known, visible), [tiles, width, known, visible]);
    const layout = useMemo(() => buildArchitecture({ tiles, rooms, width, floor, known, visible: lit, breaches }),
        [tiles, rooms, width, floor, known, lit, breaches]);
    const fixtures = useMemo(() => features ?? (fortress ? planUndergroundFloorFeatures(tiles, width, false, vault, 4 * width + 5) : []),
        [features, fortress, vault, tiles, width]);
    const frame = sceneWindow(camera);
    const { left, top, width: cols, height: rows } = frame;
    const { tile } = camera;
    const style = { left: left * tile, top: top * tile, width: cols * tile, height: rows * tile };
    const viewBox = `${left} ${top} ${cols} ${rows}`;
    const near = (x: number, y: number, extra = 2) => {
        const p = project(x, y);
        return p.x >= left - extra && p.y >= top - extra && p.x <= left + cols + extra && p.y <= top + rows + extra;
    };
    const sites = breaches?.filter(s => near(s.x, s.y) && s.cells.every(i => known.has(i)));
    const prison = theme === 'prison';
    const floorCells = prison ? [] : layout.floors.filter(p => near(p.x, p.y));
    const path = (cells: typeof floorCells) => cells.map(p => `M${p.x} ${p.y}h1v1h-1Z`).join('');
    const knownFloor = path(floorCells);
    const texture = fortress ? fortressArt?.passage ?? '/underground/fortress-corridor-floor-v3.webp' : passageArt;
    return <>
        {!prison && <svg className="underground-terrain scene-floor" aria-hidden="true" style={style} viewBox={viewBox} preserveAspectRatio="none">
            <defs>
                <clipPath id={id + '-floor'}><path d={knownFloor} /></clipPath>
                <pattern id={id + '-path'} width="1" height="1" patternUnits="userSpaceOnUse">
                    <rect width="1" height="1" fill="#373341" />
                    {texture && <image href={texture} width="1" height="1" preserveAspectRatio="none" />}
                </pattern>
            </defs>
            <g transform={`matrix(${ground},0,0)`} clipPath={`url(#${id}-floor)`}>
                <path d={knownFloor} fill={`url(#${id}-path)`} />
                {[...layout.chambers].map(roomId => {
                    const room = rooms.get(roomId)!;
                    const { x, y, width: w, height: h } = room;
                    const href = fortress ? fortressArt?.room ?? '/underground/fortress-room-base-v3.webp' : roomArt?.[roomId];
                    if (!href || !near(x + w / 2, y + h / 2, w / 2 + h / 2)) return null;
                    // Sample the painted stone inside the old perimeter. The
                    // actual doors and raised corners come from the board.
                    const crop = fortress ? 0 : terrace?.id === roomId ? .44 : .65;
                    return <svg key={roomId} className="cavern-chamber-floor" data-room={roomId}
                        x={x} y={y} width={w} height={h} overflow="hidden" preserveAspectRatio="none"
                        viewBox={`${crop} ${crop} ${w - crop * 2} ${h - crop * 2}`}>
                        <image href={href} width={w} height={h} preserveAspectRatio="none"
                            transform={terrace?.id === roomId && terrace.south ? `rotate(180 ${w / 2} ${h / 2})` : undefined} />
                    </svg>;
                })}
                <path d={path(floorCells.filter(p => !p.lit))} fill="#030b1c9c" />
            </g>
        </svg>}
        <SceneSurface layout={layout} camera={camera} floor={floor} theme={theme} court={court} tide={tide} />
        {(!!fixtures.length || !!sites?.length) && <svg className="underground-terrain scene-details" aria-hidden="true" style={style} viewBox={viewBox}>
            {fortress && <RoofMaterials id={id} />}
            {fixtures.map((f, i) => {
                const x = f.left + f.span / 2, y = f.top + .5;
                if (!near(x, y) || !f.cells.every(c => known.has(c))) return null;
                const room = rooms.get(f.roomId);
                if (fortress && room) return <FortressStation id={id} key={i} theme={theme} feature={f} x={room.x} north={f.top === room.y} vault={vault} lit={visible.has(f.cells[0])} />;
                const p = project(x, y);
                return <g key={i} transform={`translate(${p.x - x} ${p.y - y - .3})`}>
                    <UndergroundFloorFeature feature={f} cave opacity={visible.has(f.cells[0]) ? 1 : .4} />
                </g>;
            })}
            {sites?.map(site => <RiftBreach key={site.roomId} site={site} active={site.cells.some(i => visible.has(i))} />)}
        </svg>}
        {sites?.filter(site => site.cells.some(i => visible.has(i))).map(site =>
            <RiftEnergyOverlay key={site.roomId} site={site} tilePx={tile} />)}
    </>;
});
