import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { WorldSectorCanvasProps } from './WorldSectorCanvas';
import { mountContinuousWorld, STALE_WORLD_STATUS } from '../lib/continuous-world-controller';
import { WorldStandingFigure } from './WorldStandingFigure';
import { terrainStarter } from '../lib/terrain-starter';
import type { CoastPropPiece } from '../../../shared/coast-world-rules';
import { worldFootOrder } from '../lib/world-foot-order';
import { ContinuousWorldPeers } from './ContinuousWorldPeers';
import { GroundContact } from './GroundContact';
import { DayNightSky } from './DayNightSky';
import { SceneAmbience } from './SceneAmbience';
import { RegionSplash } from './WorldWalkFeel';
import './continuous-world.css';
import { WorldCrossing, WorldPlayerPosition } from '../lib/world-player-position';
import { SectorNpcLayerHost } from './SectorNpcLayerHost';
import { ContinuousWorldTiles } from './ContinuousWorldTiles';
import { ResourceWorld } from './ResourceWorld';
import { SectorLife } from './SectorLife';
import { useWorldPayouts } from '../lib/world-mode-store';
import { SectorMerchantRun } from './SectorMerchantRun';
import { SectorSmugglerRun } from './SectorSmugglerRun';
import { SectorManhunt } from './SectorManhunt';
import { SectorInfiltration } from './SectorInfiltration';
import { SectorSealedMessenger } from './SectorSealedMessenger';
import { SectorBanditHoldout } from './SectorBanditHoldout';
import { SectorBeastMigration } from './SectorBeastMigration';
import { SectorWanderingMaster } from './SectorWanderingMaster';
import { SectorRiftSurge } from './SectorRiftSurge';
import { SectorWeeklyOperation } from './SectorWeeklyOperation';
import { SectorBuildings } from './SectorBuildings';
import { SectorModelFigure, type SectorModelHandle } from './SectorModelFigure';
import { usePlayerGaits, useWorldModelArtBase } from '../lib/sector-obstacles';
import { WORLD_FIGURE_SCALE } from '../lib/sector-marker';
import { useSprintStyle, isPlayerModel, starterModel } from '../lib/player-model';
import { WorldRunButton, useWorldRun } from './WorldRunButton';
import { HEARTWOOD } from '../lib/heartwood-trial-assets';
import { bindPaintedPlaceLabels } from '../lib/painted-place-labels';
import { districtPaintings } from '../lib/painted-districts';
import { insideVillageWall } from '../../../shared/village-wall-outline';
import { WorldCompanion } from './WorldCompanion';
import { travellingPet, type CompanionLeader } from '../lib/companion-trail';

/** Current normal-world view. Existing HUD/encounter components retain their owners. */
type SectorViewProps = Pick<WorldSectorCanvasProps, 'sector' | 'playerName' | 'playerTile' | 'playerAvatarImage' | 'playerModel' | 'starterWorldModel' | 'suspended' | 'paused' | 'onWorldAuthority' | 'worldMovementBlocked' | 'biome' | 'showLivePeers' | 'sharedImages' | 'sleeperPeers'> & Partial<WorldSectorCanvasProps> & {
    children?: import('react').ReactNode;
    contactMask?: readonly string[];
    inspectTile?: (tile: number) => void;
    onWalkReady?: () => void;
    /** Crops of the sector painting, in fractions of its width. Feet are measured from its top. */
    foreground?: readonly import('../../../shared/coast-world-rules').CoastForegroundCrop[];
    space?: import('../../../shared/continuous-world-space').VersionedWorldSpace;
};
function upright(crop: CoastPropPiece) {
    return <img key={crop.image} className="world-upright" src={crop.image} alt="" draggable={false} hidden={!crop.sortActors}
        style={{ left: crop.left * 100 + '%', top: crop.top * 100 + '%', width: crop.width * 100 + '%',
            zIndex: crop.sortActors ? worldFootOrder(crop.feet) : undefined }} />;
}

export function ContinuousWorldSector(props: SectorViewProps) {
    const canvas = useRef<HTMLCanvasElement>(null), chunk = useRef<HTMLDivElement>(null), marker = useRef<HTMLDivElement>(null), mover = useRef<HTMLDivElement>(null);
    const latest = useRef(props), engine = useRef<Awaited<ReturnType<typeof mountContinuousWorld>> | null>(null);
    const model = useRef<SectorModelHandle>(null);
    const leader = useRef<CompanionLeader | null>(null);
    useWorldPayouts(props.playerName, props.onGatheringCommit);
    const foreground = useRef<HTMLDivElement>(null);
    const ambientMotion = useRef<HTMLCanvasElement>(null), ambientLights = useRef<HTMLCanvasElement>(null);
    const sorted = props.foreground?.filter(p => p.sortActors);
    const legacy = props.foreground?.filter(p => !p.sortActors);
    const localCrops = useRef(legacy);
    const modelArtBase = useWorldModelArtBase(), gaits = usePlayerGaits();
    const { timers, runningUntilRef, lastRunResponseRef, onRunWindow } = useWorldRun();
    const equipped = isPlayerModel(props.playerModel) ? props.playerModel : undefined;
    const sprintStyle = useSprintStyle();
    const peerStyle = useRef(sprintStyle);
    useLayoutEffect(() => { peerStyle.current = sprintStyle; }, [sprintStyle]);
    const gaitEnabled = useRef(gaits);
    useLayoutEffect(() => { gaitEnabled.current = gaits; }, [gaits]);
    const starter = starterModel(props.playerAvatarImage, props.starterWorldModel);
    const [status, setStatus] = useState('Connecting to world…'), [retry, setRetry] = useState(0), [ready, setReady] = useState(false);
    const name = props.playerName, space = props.space;
    const terrainArt = gaits && modelArtBase ? terrainStarter(starter, name, equipped) : undefined;
    const position = useRef<{ sector: number; col: number; row: number } | null>(null);
    // Off the painting, the server's tile is only the nearest painted anchor; don't mark it as underfoot.
    const [onPainting, setOnPainting] = useState(true);
    const [crossing, setCrossing] = useState(false);
    useLayoutEffect(() => { latest.current = props; localCrops.current = legacy; });
    useLayoutEffect(() => {
        if (!space && !props.suspended && chunk.current) return bindPaintedPlaceLabels(chunk.current, props.sector);
    }, [space, props.suspended, props.sector]);
    useEffect(() => {
        const abort = new AbortController(); let alive = true;
        lastRunResponseRef.current = 0;
        runningUntilRef.current = 0;
        const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
        void mountContinuousWorld({ space, canvas: canvas.current!, chunk: chunk.current!, mover: mover.current, marker: marker.current!, signal: abort.signal,
            ambientMotion: space ? null : ambientMotion.current, ambientLights: space ? null : ambientLights.current,
            weather: () => latest.current.weather,
            gait: () => gaitEnabled.current ? performance.now() < runningUntilRef.current ? 'run' : 'walk' : undefined,
            onRunWindow, sprintStyle: () => peerStyle.current,
            // The tile the player is arriving on: its ground paints during the position round trip.
            provisional: { sector: latest.current.sector, tile: latest.current.playerTile },
            // A smaller figure covers less ground with each step. It steps that much quicker, so the
            // player travels at the same speed and the feet stay planted.
            groundStride: (direction, gait, seconds, allowance, afterBrake) => {
                if (!motion.matches) {
                    const step = model.current?.ground(direction, gait, seconds / WORLD_FIGURE_SCALE, allowance / WORLD_FIGURE_SCALE, afterBrake);
                    return step && { ...step, distance: step.distance * WORLD_FIGURE_SCALE };
                }
                model.current?.unground();
                return undefined;
            },
            clipPace: gait => model.current?.pace(gait),
            onFigure: (x, y, width, moving, gait) => {
                if (width > 0) leader.current = { x: 12 * x / width, y: 12 * y / width, tilePx: width / 12, running: moving && gait === 'run' };
                model.current?.place(x, y, width * WORLD_FIGURE_SCALE, moving && !motion.matches, gait);
            },
            paused: () => Boolean(latest.current.suspended || latest.current.paused),
            blocked: () => Boolean(latest.current.suspended || latest.current.worldMovementBlocked?.()
                || document.querySelector('[aria-modal=true],dialog[open]')),
            onAuthority: (sector, tile) => latest.current.onWorldAuthority?.(sector, tile), onStatus: setStatus,
            onPosition: (sector, col, row, betweenSectors) => {
                setCrossing(betweenSectors);
                position.current = { sector, col, row };
                const layer = foreground.current;
                const ground = chunk.current;
                if (layer && ground) {
                    layer.style.width = ground.style.width;
                    layer.style.height = ground.style.height;
                    // The camera's translate rides the mover wrapper, not the chunk (see the controller).
                    layer.style.transform = (mover.current ?? ground).style.transform;
                    const x = (col + .5) / 12, feet = (row + .5) / 12;
                    localCrops.current?.forEach((crop, i) => {
                        const image = layer.children[i] as HTMLImageElement | undefined;
                        if (image) image.hidden = sector !== latest.current.sector || feet >= crop.feet
                            || feet < crop.top || x < crop.left - .04 || x > crop.left + crop.width + .04;
                    });
                }
                setOnPainting(col > -.5 && col < 11.5 && row > -.5 && row < 11.5);
            },
            // The painted building is the landmark, even where its overlay button is not under the tap.
            onTapTile: (tile, localX, localY) => {
                if (!space && insideVillageWall(latest.current.sector, localX, localY)) {
                    const gate = chunk.current?.querySelector<HTMLButtonElement>('.sector-village-entrance:not(:disabled)');
                    if (gate) { gate.click(); return true; }
                }
                const landmark = chunk.current?.querySelector<HTMLButtonElement>(`[data-footprint~="${tile}"]:not(:disabled)`);
                landmark?.click(); return Boolean(landmark);
            },
        }).then(value => { if (!alive) { value.dispose(); return; } engine.current = value; value.externalSector(latest.current.sector); setStatus(''); setReady(true); })
            .catch(error => { if (alive && !abort.signal.aborted) setStatus(error instanceof Error ? error.message : 'World connection unavailable.'); });
        return () => { alive = false; abort.abort(); engine.current?.dispose(); engine.current = null; };
    }, [name, retry, onRunWindow, space, runningUntilRef, lastRunResponseRef]);
    useEffect(() => { void engine.current?.externalSector(props.sector); }, [props.sector, props.suspended]);
    // Issue the last leg only after the controller has adopted the destination.
    useEffect(() => { if (ready) latest.current.onWalkReady?.(); }, [ready, props.sector]);
    // Stable across renders (reads the engine ref at click time), so the memoized grid below can bail.
    const go = useCallback((sector: number, tile: number) => { engine.current?.go(sector, tile); }, []);
    // Coast landmarks and their panel actions both send walks to the mounted controller.
    const showLandmarks = !space || ready;
    const overlayLayer = showLandmarks && props.overlayLayer;
    const petId = props.companionId ?? travellingPet(props.gatheringCharacter);
    const companion = ready && !props.suspended && petId && <WorldCompanion id={petId}
        position={leader} marker={marker} coast={!!space} paused={props.paused} />;
    const selfFigure = <div ref={marker} className="sector-avatar-figure continuous-world-self" aria-hidden="true" data-world-self="true">
        {gaits && modelArtBase && <SectorModelFigure ref={model} kind={starter} accountName={name} equipped={equipped}
            style={sprintStyle} artBase={modelArtBase} terrainArt={terrainArt} self />}
        <span className="sector-avatar-shadow" /><span className="sector-avatar-sprite"><span className="sector-avatar-body">
            <WorldStandingFigure kind={starter} accountName={name} />
        </span></span>
        {gaits && modelArtBase && <span className="sector-peer-label sector-self-label">{name}</span>}
    </div>;
    return <section className={space ? "coast-sector tile-scene sector-stage-panel" : "tile-scene sector-stage-panel"}>
        {!props.suspended && props.hudLayer}
        <div className="pixel-map walkable-sector-map sector-image-map continuous-world-map" data-tile={space && props.playerTile} data-ground-floor="true" aria-busy={!ready} data-suspended={props.suspended || undefined}>
            <canvas ref={canvas} onKeyDown={event => { if (showLandmarks && event.key === 'Enter') props.inspectTile?.(props.playerTile); }} className={props.suspended ? undefined : "world-terrain-visible"} tabIndex={0}
                aria-label="World terrain. Hold WASD or arrows, tap, drag or hold to walk. Scroll or pinch to zoom." />
            {/* Ambient overlays (lib/world-ambient). Each canvas sits in a wrapper so `.continuous-world-map > canvas`
                still names only the terrain. Water and leaves go under the day/night veil, lamps above it. */}
            {!space && <div className="world-ambient" aria-hidden="true"><canvas ref={ambientMotion} className="world-ambient-motion" aria-hidden="true" hidden /></div>}
            <DayNightSky className="on-floor" />
            {!space && <div className="world-ambient" aria-hidden="true"><canvas ref={ambientLights} className="world-ambient-lights" aria-hidden="true" hidden /></div>}
            {!props.suspended && !props.paused && props.ambienceBiome && props.weather && <SceneAmbience biome={props.ambienceBiome} weather={props.weather} weatherSector={props.sector} weatherBiome={props.biome}
                weatherOnly={!space && (props.sector===HEARTWOOD || districtPaintings.some(p => p.sector===props.sector))} />}
            {props.regionSplash && props.onRegionSplashDone && <RegionSplash {...props.regionSplash} onDone={props.onRegionSplashDone} />}
            <div className="continuous-world-mover" ref={mover}>
            <div className="pixel-map continuous-world-chunk" ref={chunk} data-world-chunk={props.sector} data-foot-sort={sorted?.length || undefined}>
                {ready && !props.suspended && !props.paused && <GroundContact key={props.sector} sector={props.sector} biome={props.biome}
                    player={position} weather={props.weather} mask={props.contactMask} />}
                {space && selfFigure}
                {space && companion}
                {!props.suspended && sorted?.map(upright)}
                {/* A stronghold covers a suspended world: its tiles would only re-render, unseen, on every map update. */}
                {!props.suspended && props.roadExits && <ContinuousWorldTiles sector={props.sector} playerTile={props.playerTile} onPainting={onPainting} ready={ready} roadExits={props.roadExits} go={go} />}
                {props.showLivePeers && !props.suspended && <ContinuousWorldPeers space={space} sector={props.sector} selfName={props.playerName} sharedImages={props.sharedImages} sleepers={props.sleeperPeers} />}
                <SectorNpcLayerHost>
                <WorldCrossing.Provider value={crossing}>
                <WorldPlayerPosition.Provider value={position}>{overlayLayer}{props.encounterLayer}
                    {/* Held for `ready`: the road's people and their work points are interactive, so they
                        appear once the world can be walked and tapped, not during the first-frame preview. */}
                    {!space && !props.suspended && ready && <SectorLife key={`${props.playerName}:${props.sector}`} sector={props.sector} player={props.playerName} tile={props.playerTile} biome={props.biome}
                        traces={props.lifeTraces} openReports={props.onOpenLifeTraces} onTrack={props.onLifeTrack} commit={props.onGatheringCommit} walk={(sector, tile) => engine.current?.go(sector, tile)} />}
                    {!space && !props.suspended && ready && <SectorMerchantRun sector={props.sector} player={props.playerName} level={props.gatheringCharacter?.level ?? 1} onAttack={props.onContestResource} />}
                    {!space && !props.suspended && ready && <SectorSealedMessenger sector={props.sector} player={props.playerName} tile={props.playerTile} biome={props.biome} level={props.gatheringCharacter?.level ?? 1} onAttack={props.onContestResource} />}
                    {!space && !props.suspended && ready && <SectorWeeklyOperation sector={props.sector} player={props.playerName} tile={props.playerTile} biome={props.biome} level={props.gatheringCharacter?.level ?? 1} />}
                    {!space && !props.suspended && ready && <SectorSmugglerRun sector={props.sector} player={props.playerName} tile={props.playerTile} biome={props.biome} level={props.gatheringCharacter?.level ?? 1} />}
                    {!space && !props.suspended && ready && <SectorManhunt sector={props.sector} player={props.playerName} tile={props.playerTile} biome={props.biome} level={props.gatheringCharacter?.level ?? 1} />}
                    {!space && !props.suspended && ready && <SectorInfiltration sector={props.sector} player={props.playerName} tile={props.playerTile} biome={props.biome} level={props.gatheringCharacter?.level ?? 1} character={props.gatheringCharacter} />}
                    {!space && !props.suspended && ready && <SectorWanderingMaster sector={props.sector} player={props.playerName} tile={props.playerTile} biome={props.biome} level={props.gatheringCharacter?.level ?? 1} character={props.gatheringCharacter} sharedImages={props.sharedImages} />}
                    {!space && !props.suspended && ready && <SectorBeastMigration sector={props.sector} player={props.playerName} tile={props.playerTile} biome={props.biome} sharedImages={props.sharedImages} onWildEncounter={props.onWildEncounter} />}
                    {!space && !props.suspended && ready && <SectorBanditHoldout sector={props.sector} player={props.playerName} tile={props.playerTile} biome={props.biome} level={props.gatheringCharacter?.level ?? 1} character={props.gatheringCharacter} />}
                    {!space && !props.suspended && ready && <SectorRiftSurge sector={props.sector} player={props.playerName} tile={props.playerTile} biome={props.biome} commit={props.onGatheringCommit} />}
                    {!props.suspended && ready && props.gatheringCharacter && props.onGatheringCommit && <SectorBuildings key={props.gatheringCharacter.name} character={props.gatheringCharacter} sector={props.sector} tile={props.playerTile} commit={props.onGatheringCommit} onAtlas={props.onOpenAtlas} paintedRoadPlaces={!space} walk={(sector,tile)=>engine.current?.go(sector,tile)} />}
                </WorldPlayerPosition.Provider>
                </WorldCrossing.Provider>
                </SectorNpcLayerHost>
                {!props.suspended && props.gatheringCharacter && props.onGatheringCommit && <ResourceWorld character={props.gatheringCharacter} sector={props.sector} tile={props.playerTile} commit={props.onGatheringCommit} walk={(sector, tile) => { engine.current?.go(sector, tile); }} worldBossCrystals={props.worldBossCrystals} onContest={props.onContestResource} />}
            </div>
            </div>
            {!space && selfFigure}
            {!space && companion}
            {!props.suspended && ready && !!legacy?.length && <div ref={foreground} aria-hidden="true"
                style={{ position: 'absolute', top: 0, left: 0, pointerEvents: 'none', zIndex: 13 }}>
                {legacy.map(upright)}
            </div>}
            {gaits && ready && !props.suspended && !props.paused && <WorldRunButton timers={timers} onWindow={onRunWindow} />}
            {props.mapHudLayer}
            <div className="continuous-world-status" role="status" aria-live="polite" data-connecting={status === 'Connecting to world…' || undefined}>{status}
                {status === STALE_WORLD_STATUS ? <button type="button" onClick={() => window.location.reload()}>Reload</button>
                    : !ready && status !== 'Connecting to world…' && <button type="button" onClick={() => { setStatus('Connecting to world…'); setRetry(value => value + 1); }}>Retry</button>}
            </div>
        </div>
        {showLandmarks && props.children}
    </section>;
}
