import { memo, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { worldFootOrder } from '../lib/world-foot-order';
import { useLiveSectorPlayers } from '../lib/presence-store';
import { loadContinuousWorld, worldMovementRequest } from '../lib/continuous-world-client';
import { peerWorldPath, advanceTimedPeerPath, peerPoseInMotion, type PeerWaypoint } from '../lib/world-peer-motion';
import { playerNameTile } from '../lib/sector-tile';
import { SectorModelFigure, type SectorModelHandle } from './SectorModelFigure';
import { usePlayerGaits, useWorldModelArtBase } from '../lib/sector-obstacles';
import { isPlayerModel, starterModel, type PlayerModel } from '../lib/player-model';
import { residentStrideFile } from '../lib/peer-standing-kind';
import { WorldStandingFigure } from './WorldStandingFigure';
import { terrainStarter } from '../lib/terrain-starter';
import { PostGesture } from './PostGesture';
import type { WorldPosition } from '../../../shared/world-position';
import type { PlayerRecord } from '../types/character';
import { worldPeerRoster, sameContinuousWorldPeersProps, type ContinuousWorldPeersProps } from '../lib/world-peer-roster';
import { publishFigureGroundPosition } from '../lib/figure-ground-position';
import { sharedAvatarFor } from '../lib/shared-avatar';
import { GameIcon } from './icons/GameIcon';
import { applySeamMove, getLocalWorldPosition, onSeamMove, onSeamSocketLive, SEAM_VIEW_RADIUS, startSeamPoller } from '../lib/world-seam-peers';
import { playerSlug } from '../lib/utils';
import { playerGaitTilesPerSecond, sectorGaitTilesPerSecond } from '../../../shared/sector-model-motion';
import { nearestSectorGait } from '../../../shared/sector-gait-rates';

// `peer` is the record last reconciled; `element`/`x`/`y` the transform last written.
type Motion = { cursor: WorldPosition; point: PeerWaypoint; points: PeerWaypoint[]; sequence: number;
    peer: PlayerRecord; updated:number; strideDistance?: number; lastMovementAt?: number; element?: HTMLDivElement; x?: number; y?: number };
type PeerFigure = { name: string; level: PlayerRecord['level']; sleeping: boolean; local: boolean; starter: ReturnType<typeof starterModel>;
    model?: PlayerModel; style?: NonNullable<PlayerRecord['gaitPresentation']>['style'] };
// A poll reply is plain JSON, so equal text means equal records.
const samePlayers = (a: readonly PlayerRecord[], b: readonly PlayerRecord[]) => a.length === b.length && JSON.stringify(a) === JSON.stringify(b);
const sameFigures = (a: PeerFigure[], b: PeerFigure[]) => a.length === b.length
    && a.every((figure, i) => figure.name === b[i].name && Object.is(figure.level, b[i].level) && figure.starter === b[i].starter && figure.local === b[i].local && figure.sleeping === b[i].sleeping && figure.style === b[i].style && figure.model?.assetId===b[i].model?.assetId && figure.model?.version===b[i].model?.version);
/** The figures alone: a peer walking changes none of their inputs, so a move message skips this subtree. */
const PeerFigures = memo(function PeerFigures({ figures, elements, models, artBase }: {
    figures: PeerFigure[]; elements: RefObject<Map<string, HTMLDivElement>>;
    models: RefObject<Map<string,SectorModelHandle>>; artBase: string;
}) {
    return <>{figures.map(({ name, level, sleeping, local, model, starter, style }) => {
        const terrainArt = artBase && local && !sleeping ? terrainStarter(starter, name, model) : undefined;
        return <div key={name}
            ref={node => { if (node) elements.current.set(name, node); else elements.current.delete(name); }}
            className="sector-avatar-figure continuous-world-peer" title={`${name} (Lv ${level})${sleeping ? ' — Sleeping' : ''}`}>
            {artBase && local && !sleeping && <SectorModelFigure idleAtPost={Boolean(residentStrideFile(name))} postId={name} kind={starter} accountName={name} equipped={model} style={style} playerGaits={Boolean(style || terrainArt)} artBase={artBase} terrainArt={terrainArt}
                ref={figure=>{if(figure) models.current.set(name,figure);else models.current.delete(name);}} />}
            {local && !sleeping && residentStrideFile(name) && <PostGesture id={name} job="resident" kind={'cinderhold-' + name.trim().toLowerCase()} />}
            {artBase && local && !sleeping && residentStrideFile(name) && <span className="resident-stride" hidden>
                <img src={artBase + '/strides/' + residentStrideFile(name)} alt="" /></span>}
            <span className="sector-avatar-shadow" /><span className="sector-avatar-sprite"><span className="sector-avatar-body">
                <WorldStandingFigure kind={starter} accountName={name} standing={terrainArt?.standing} /></span></span><span className="sector-peer-label">{name}{sleeping && <> <GameIcon name="moon" size={12} title="Sleeping" /></>}</span>
        </div>;
    })}</>;
}, (a, b) => a.artBase === b.artBase && a.models === b.models && a.elements === b.elements && sameFigures(a.figures, b.figures));
/**
 * Bounded nearby presentation; actions remain in the current sector's HUD.
 * Memoized by content (sameContinuousWorldPeersProps) so a parent render that
 * changes nothing here — App's one-second idle-regen tick — skips it. Live peers
 * and the poll arrive through this component's own store subscription and
 * state, which re-render it regardless of the memo.
 */
export const ContinuousWorldPeers = memo(function ContinuousWorldPeers({ space, sector, selfName, sharedImages, sleepers }: ContinuousWorldPeersProps) {
    const live = useLiveSectorPlayers();
    const artBase=useWorldModelArtBase(), gaits=usePlayerGaits();
    const models=useRef(new Map<string,SectorModelHandle>());
    const [nearby, setNearby] = useState<readonly PlayerRecord[]>([]);
    // Full records seen lately, so a border push can place a player without a poll.
    const known = useRef(new Map<string, PlayerRecord>()), nearbyNow = useRef(nearby);
    useEffect(() => { if (known.current.size > 500) known.current.clear(); for (const p of live) known.current.set(playerSlug(p.name), p); }, [live]);
    // Players over the border: pushed while the socket is live, reconciled by a poll (lib/world-seam-peers.ts).
    useEffect(() => {
        let alive = true, model: Awaited<ReturnType<typeof loadContinuousWorld>>['model'] | null = null;
        void loadContinuousWorld(space).then(world => { if (alive) model = world.model; }).catch(() => { /* Pushes wait for the poll. */ });
        const show = (players: readonly PlayerRecord[]) => { nearbyNow.current = players; setNearby(players); };
        const poller = startSeamPoller({
            request: signal => worldMovementRequest(undefined, undefined, signal),
            onPlayers: players => { for (const p of players) known.current.set(playerSlug(p.name), p);
                if (!samePlayers(nearbyNow.current, players)) show(players); },
            onExpire: () => { known.current.clear(); if (nearbyNow.current.length) show([]); },
        });
        // Within the server's nearby radius of us; null while our own position or the map is unknown.
        const inView = (position: WorldPosition): boolean | null => {
            const me = getLocalWorldPosition(), a = me && model?.read(me), b = model?.read(position);
            if (!model || !a) return null;
            if (!b) return false;
            const p = model.point(a), q = model.point(b);
            return Math.hypot(p.x - q.x, p.y - q.y) <= SEAM_VIEW_RADIUS;
        };
        const offMove = onSeamMove(move => {
            const view = inView(move.worldPosition);
            const key = playerSlug(move.name);
            if (view === null && !nearbyNow.current.some(p => playerSlug(p.name) === key)) return;
            const next = applySeamMove(nearbyNow.current, move, known.current, view !== false);
            if (view === false && !known.current.has(key) && !next.record) poller.noteMove(move, null);
            if (next.unknown) poller.soon();
            else if (next.record) {
                known.current.set(key, next.record);
                poller.noteMove(move, view === false ? null : next.record);
                if (next.players !== nearbyNow.current) show(next.players);
            }
        });
        const offLive = onSeamSocketLive(isLive => { if (!isLive) poller.soon(); });
        return () => { alive = false; poller.stop(); offMove(); offLive(); };
    }, [selfName, space]);
    const allPeers = worldPeerRoster(sector, selfName, nearby, live, sleepers);
    const peers = allPeers.slice(0, 48);
    // Mounted by name, not in the server's nearest-first order: that order changes
    // as anyone moves, and two peers on one tile then swapped in front every poll.
    const figures = [...peers].sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0).map((peer): PeerFigure => ({ name: peer.name, level: peer.level,
        local: Boolean(space) || peer.currentSector===sector, style: peer.gaitPresentation?.style,
        starter: starterModel(peer.character?.avatarImage || sharedAvatarFor(sharedImages, peer.name) || '', peer.character?.starterWorldModel),
        model: isPlayerModel(peer.character?.playerModel) ? peer.character.playerModel : undefined,
        sleeping: peer.sleeping === true }));
    const latest = useRef(peers), elements = useRef(new Map<string, HTMLDivElement>()), root = useRef<HTMLDivElement>(null);
    const wake = useRef<(() => void) | null>(null);
    useLayoutEffect(() => { latest.current = peers; wake.current?.(); });
    useEffect(() => {
        let alive = true, frame = 0, last = 0;
        const motion = new Map<string, Motion>();
        const reduced=matchMedia('(prefers-reduced-motion: reduce)');
        // Measured on resize, not per frame: a per-frame clientWidth, read just after the
        // world controller writes its styles, forced a layout every frame.
        const parent = root.current?.parentElement;
        let width = parent?.clientWidth ?? 0;
        const resize = parent && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => {
            width = parent.clientWidth;
            wake.current?.();
        }) : null;
        if (parent) resize?.observe(parent);
        void loadContinuousWorld(space).then(world => {
            if (!alive) return;
            const chunk = world.space.chunks.find(c => c.sector === sector)!;
            const tick = (now: number) => {
                frame = 0;
                let animating = false;
                // The buffered road ends at the last server position. A slow phone frame
                // can consume its elapsed time without predicting beyond that point.
                const dt = (now - (last || now)) / 1000; last = now;
                const scale = width / 12;
                const present = new Set<string>();
                for (const peer of latest.current) {
                    let item = motion.get(peer.name);
                    // The record reconciled last frame reads the same cursor and makes the same
                    // no-op decision again, so only a new record is read and compared.
                    if (item?.peer !== peer) {
                        const cursor = world.model.read(peer.worldPosition) ?? world.model.fallback(peer.currentSector ?? sector, peer.tile ?? playerNameTile(peer.name));
                        if (!cursor) continue;
                        // Camps have no live movement sequence. Reset on sleep/wake so
                        // a previous session's sequence cannot pin the marker offscreen.
                        if (!item || Boolean(item.peer.sleeping) !== Boolean(peer.sleeping)) { const point = world.model.point(cursor); item = { cursor, point, points: [point], sequence: peer.movementSequence ?? 0, peer, updated:now }; motion.set(peer.name, item); }
                        else if ((peer.movementSequence ?? 0) >= item.sequence && JSON.stringify(cursor) !== JSON.stringify(item.cursor)) {
                            // Finish the buffered graph path before adopting the next partial edge.
                            const path = peerWorldPath(world.nodes, item.cursor, cursor);
                            const previous=world.model.point(item.cursor), next=world.model.point(cursor);
                            const speed=Math.hypot(next.x-previous.x,next.y-previous.y)*1000/Math.max(1,now-item.updated);
                            // A player with world models sends a gait presentation and is replayed
                            // at the player pace. Without one (NPCs, portrait-only players) the
                            // measured speed is clamped to the authored rates, as before.
                            const rate = peer.gaitPresentation ? playerGaitTilesPerSecond[peer.gaitPresentation.gait]
                                : Math.min(sectorGaitTilesPerSecond.run, Math.max(sectorGaitTilesPerSecond.walk, speed));
                            if (path && item.points.length + path.length <= 64) {
                                for (const end of path.slice(1)) item.points.push({x:end.x, y:end.y, rate});
                            } else item.points = [next];
                            item.updated=now;
                            item.cursor = cursor;
                        }
                        item.sequence = Math.max(item.sequence, peer.movementSequence ?? 0);
                        item.peer = peer;
                    }
                    present.add(peer.name);
                    const sprite=models.current.get(peer.name), previous=item.point;
                    const routeRate = item.points[1]?.rate;
                    item.point = advanceTimedPeerPath(item.points, dt, sprite ? undefined : 8) ?? previous;
                    const element = elements.current.get(peer.name);
                    if (!element) continue;
                    element.classList.toggle('is-walking', item.points.length > 1);
                    if (item.points.length > 1) animating = true;
                    const x = (item.point.x - chunk.x) * scale, y = (item.point.y - chunk.y) * scale;
                    if (sprite && (dt > 1 || (item.point.rate === undefined && previous !== item.point))) {
                        item.lastMovementAt=undefined;
                        sprite.snap(x,y,width);
                    } else {
                        if (previous.x!==item.point.x || previous.y!==item.point.y) item.lastMovementAt=now;
                        // A zero-distance moving update holds the painted foot. A brief
                        // missing packet must not restart the authored stop/start graph.
                        const moving = !reduced.matches && peerPoseInMotion(item.lastMovementAt,now);
                        sprite?.place(x,y,width,moving,
                            nearestSectorGait(item.point.rate ?? sectorGaitTilesPerSecond.walk, Boolean(peer.gaitPresentation)),true);
                        if (sprite && (moving || sprite.stop())) animating = true;
                    }
                    // A cold streamed pose can take longer than a short server route. Draw the
                    // same resident's native stride until the full loop paints for this heading.
                    if (routeRate !== undefined || element.classList.contains('has-resident-stride')) {
                        const strip = element.querySelector<HTMLElement>('.resident-stride');
                        const image = strip?.firstElementChild as HTMLImageElement | null;
                        if (strip && image) {
                            const dx = item.point.x - previous.x, dy = item.point.y - previous.y;
                            const distance = Math.hypot(dx, dy) * 90;
                            const gait = nearestSectorGait(routeRate ?? sectorGaitTilesPerSecond.walk, Boolean(peer.gaitPresentation));
                            const facing = (Math.round(Math.atan2(dx, dy) / (Math.PI / 4)) + 8) % 8;
                            const model = element.querySelector<HTMLElement>('.sector-model-figure');
                            const native = distance > 0 && !reduced.matches && image.complete && image.naturalWidth > 0 &&
                                !(element.classList.contains('has-sector-model') && model?.dataset.clip === gait && Number(model.dataset.facing) === facing);
                            strip.hidden = !native;
                            element.classList.toggle('has-resident-stride', native);
                            if (distance) item.strideDistance = (item.strideDistance ?? 0) + distance;
                            if (native) {
                                const phase = Math.floor((item.strideDistance ?? 0) * 8 / (gait === 'walk' ? 32.6 : 72)) % 8;
                                strip.style.width = (width * 96 / 1080) + 'px';
                                const cellHeight = image.naturalHeight / 16;
                                strip.style.height = (width * cellHeight / 1080) + 'px';
                                strip.style.transform = `translate(-50%, ${(24 / cellHeight - 1) * 100}%)`;
                                image.style.transform = 'translate(' + (-phase * 12.5) + '%, ' + (-(facing * 2 + Number(gait === 'run')) * 6.25) + '%)';
                                if (strip.dataset.clip !== gait) strip.dataset.clip = gait;
                                animating = true;
                            } else if (strip.dataset.clip) delete strip.dataset.clip;
                        }
                    }
                    // A standing peer would be handed the very same transform string again.
                    if (element === item.element && x === item.x && y === item.y) continue;
                    element.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`;
                    publishFigureGroundPosition(element, {col:item.point.x-chunk.x-.5, row:item.point.y-chunk.y-.5});
                    element.style.zIndex = String(parent?.hasAttribute('data-foot-sort')
                        ? worldFootOrder((item.point.y - chunk.y) / 12) : Math.round(y));
                    item.element = element; item.x = x; item.y = y;
                }
                for (const name of motion.keys()) if (!present.has(name)) motion.delete(name);
                if (animating) frame = requestAnimationFrame(tick);
                else last = 0;
            };
            wake.current = () => { if (!frame) frame = requestAnimationFrame(tick); };
            if (latest.current.length) wake.current();
        }).catch(() => { /* The terrain connection shows its own retry state. */ });
        return () => { alive = false; wake.current = null; cancelAnimationFrame(frame); resize?.disconnect(); };
    }, [sector, space]);
    return <div className="continuous-world-peers" ref={root} aria-hidden="true"><PeerFigures figures={figures} elements={elements} models={models} artBase={gaits && artBase || ''} />
        {allPeers.length > peers.length && <div className="sector-peers-overflow">+{allPeers.length - peers.length} more here</div>}</div>;
}, sameContinuousWorldPeersProps);
