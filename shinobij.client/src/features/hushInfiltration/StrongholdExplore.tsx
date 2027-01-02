import { sharedAvatarFor } from "../../lib/shared-avatar";
import { displayPlayerName } from "../../../../shared/player-name";
import { useEmbeddedCombat } from '../../lib/use-embedded-combat';
import { serverNow } from '../../lib/server-clock';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { advanceStronghold, HUSH_RAID_MIN_LEVEL, strongholdRooms, strongholdTitle, isDeathsGateStronghold, STRONGHOLD_INTEL_ROOM_ID, STRONGHOLD_INTEL_TILE, STRONGHOLD_SPAWN, STRONGHOLD_VAULT, STRONGHOLD_THREAT_PER_STEP, type StrongholdVisit } from '../../../../shared/sector-stronghold';
import type { Character, PlayerRecord } from '../../types/character';
import type { SoloPveSession } from '../../lib/solo-pve-api';
import { computeHollowGateVisible } from '../../lib/hollow-gate-visibility';
import { findHollowGatePath } from '../../lib/hollow-gate-path';
import { MOVEMENT_KEYS, useHeldMovementKey } from '../../lib/held-movement-keys';
import { buildVaultInterior } from './vault-interior';
import { strongholdRequest, type StrongholdResponse } from './stronghold-api';
import { StrongholdDialog } from './StrongholdDialog';
import { ExpeditionActor } from '../../components/underground/ExpeditionActor';
import { ExpeditionHeading, ExpeditionMeter } from '../../components/underground/ExpeditionUI';
import { GameArtIcon } from '../../components/GameArtIcon';
import { ExpeditionDirections } from '../../components/underground/ExpeditionDirections';
import { attention } from '../../components/underground/actor-motion';
import { StrongholdDefender } from './StrongholdDefender';
import { FieldOrders } from './FieldOrders';
import { courierPosition, orderGuide, propLabel, type OrderProp } from './order-guide';
import { StrongholdAvatar } from './StrongholdAvatar';
import { isPlayerModel, useSprintStyle } from '../../lib/player-model';
import { usePlayerGaits, useWorldModelArtBase } from '../../lib/sector-obstacles';
import { resolveOwnAvatar } from '../../lib/own-avatar';
import { UndergroundSectorTerrain } from '../../components/UndergroundSectorTerrain';
import { UndergroundAtmosphere } from '../../components/UndergroundAtmosphere';
import { HollowGateFissureArt } from '../../components/HollowGateFissureArt';
import { useFissureClock } from '../../lib/use-fissure-clock';
import { hollowGateArenaFissures, hollowGateFissureState, type HollowGateFissureState } from '../../lib/hollow-gate-arena';
import { exploredCenter, faultEdges, followCamera, mapCamera, sceneBoard, sceneCell, scenePosition } from '../../components/underground/projection';
import { undergroundRooms } from '../../lib/underground-sector-camera';
import { sectorContestLabel, sectorContestGarrisonReady, sectorEngagementFor, viewerSectorContest, type SectorWarContestView } from '../../lib/sector-war-engagement';
import { playerGaitTilesPerSecond } from '../../../../shared/sector-gait-rates';
import './stronghold.css';
// Painted prop for the War Archives tile (Figma node 17:2, keyed from magenta).
import patrolLedgerArt from '../../assets/stronghold/patrol-ledger-v1.webp';
const strongholdVisibilityCache = new WeakMap<object, Map<number, Set<number>>>();
function visibilityForStrongholdTile(base: ReturnType<typeof buildVaultInterior>, tile: number): Set<number> {
    let byTile = strongholdVisibilityCache.get(base);
    if (!byTile) {
        byTile = new Map();
        strongholdVisibilityCache.set(base, byTile);
    }
    let visible = byTile.get(tile);
    if (!visible) {
        visible = computeHollowGateVisible({ ...base, playerX: tile % base.width, playerY: Math.floor(tile / base.width) });
        byTile.set(tile, visible);
    }
    return visible;
}

/**
 * Each step uses the sector run pace, so the figure covers ground and plays
 * its run clip as it does in a sector. The camera glides over the same time (stronghold.css; the
 * Hollow Gate pace test holds both to the rate). A step
 * leaves no sooner than the previous glide ends, or when the server answers if
 * that is later. It also keeps a held key well inside the stronghold-walk
 * request limit.
 */
const STEP_MS = Math.round(1000 / playerGaitTilesPerSecond.run);
/** Number of taps that can wait behind the step in flight. */
const MAX_QUEUED_INPUTS = 4;
const sameTiles = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((tile, i) => tile === b[i]);

type TileCellProps = {
    idx: number; width: number; tileSize: number; avatarSize: number; overview: boolean;
    known: boolean; lit: boolean; walkable: boolean; movementBlocked: boolean;
    site?: OrderProp; wall: boolean; boss: boolean; vaultSeal?: string; door: boolean; bloodAltar: boolean; intelCache: boolean; intelMarker: boolean;
    hushAvatar: string | null; hushName: string; hushCaption: string; lookRight?: boolean; lookAway?: boolean;
    /** A vault-arena fissure and where it is in its rhythm. */
    fissure?: HollowGateFissureState; edges?: string;
    onClick: (event: ReactMouseEvent<HTMLDivElement>) => void;
    onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
};
/**
 * One floor tile. Memoized on primitives, so a step re-renders the few dozen
 * tiles whose light or occupancy changed instead of all 851, and a presence
 * poll or a parent clock re-renders none. The handlers are shared: they read
 * the tile from data-tile, and walkability from the role it sets.
 */
const StrongholdTileCell = memo(function StrongholdTileCell({ idx, width, tileSize, avatarSize, overview, known, lit, walkable, movementBlocked,
    site, wall, boss, vaultSeal, door, bloodAltar, intelCache, intelMarker, hushAvatar, hushName, hushCaption, lookRight, lookAway, fissure, edges, onClick, onKeyDown }: TileCellProps) {
    return <div data-tile={idx} data-caption-below={lookAway || undefined} aria-description={known && boss ? hushName + ' · ' + hushCaption : undefined}
        role={walkable ? 'button' : known && vaultSeal ? 'img' : undefined} aria-disabled={walkable && movementBlocked ? true : undefined} tabIndex={walkable && !movementBlocked ? 0 : -1} aria-label={walkable ? `${site ? 'Inspect ' + propLabel(site) : boss ? 'Anbu vault' : bloodAltar ? 'Blood Altar' : known && intelMarker ? 'Patrol ledger' : door ? 'Passage' : 'Dungeon floor'}, row ${Math.floor(idx / width) + 1}, column ${idx % width + 1}` : known ? vaultSeal : undefined}
        className={`stronghold-tile ${wall ? 'is-wall' : 'is-floor'}${lit ? '' : ' hg-dim'}${bloodAltar ? ' is-blood-altar' : ''}${intelCache ? ' is-intel-cache' : ''}`} onClick={onClick}
        onKeyDown={onKeyDown}
        style={{ ...sceneCell(idx % width, Math.floor(idx / width)), ...(boss ? { zIndex: 410 } : fissure ? { zIndex: 1 } : {}), opacity: lit ? 1 : .3 }}>
        {known && walkable && (boss || intelMarker || (site && !movementBlocked)) && <span className="scene-hit" aria-hidden="true" />}
        {site && <span className="stronghold-order-site" aria-hidden="true">
            <img alt="" src={'/underground/war-' + site + '-v1.webp'} draggable={false} />
            <b>{propLabel(site)}</b>
        </span>}
        {known && fissure && <HollowGateFissureArt state={fissure} index={idx} edges={edges} />}
        {known && vaultSeal && <span className="stronghold-seal" aria-hidden="true">
            <img draggable={false} src="/underground/vault-seal-v1.webp" alt="" />
            <ExpeditionActor kind="vault-seal" />
            {!overview && <b>{vaultSeal}</b>}
        </span>}
        {known && bloodAltar && <>
            <img className="stronghold-altar" src="/underground/blood-altar-v1.webp" alt="" draggable={false} />
            <ExpeditionActor kind="blood-altar" />
            {walkable && <span className="scene-hit" aria-hidden="true" />}
        </>}
        {known && intelMarker && <img className="stronghold-ledger-prop" src={patrolLedgerArt} alt="" aria-hidden="true" draggable={false} decoding="async" />}
        {known && boss && <StrongholdDefender lookRight={lookRight} lookAway={lookAway} portrait={hushAvatar} name={hushName} caption={hushCaption}
            size={avatarSize} tileSize={tileSize} overview={overview} />}
    </div>;
});

export function StrongholdExplore({ character, sector, targetVillage, sharedImages, hushAvatar, hushName, blocked,
    admissionPending = false, admissionError, onRetryAdmission,
    onChallenge, onPatrol, onAttackPlayer, onExit, defending = false, sectorContest, onOpenSectorContest, onFightSectorGarrison }: {
    character: Character; sector: number; targetVillage: string; sharedImages: Record<string, string>;
    hushAvatar: string | null; hushName: string; blocked: boolean;
    admissionPending?: boolean; admissionError?: string | null; onRetryAdmission?: () => void;
    onChallenge: () => void; onPatrol: (session: SoloPveSession) => void;
    onAttackPlayer: (player: PlayerRecord) => void | Promise<void>; onExit: () => void;
    defending?: boolean;
    sectorContest?: SectorWarContestView | null;
    onOpenSectorContest?: () => void;
    onFightSectorGarrison?: () => void;
}) {
    const [state, setState] = useState<(StrongholdResponse & { receivedAt: number; courier?: number }) | null>(null);
    // The step in flight, shown before the server confirms it. advanceStronghold
    // is the rule the server applies, so its answer replaces this unchanged; a
    // refusal clears it and the avatar returns to the confirmed tile.
    const [predicted, setPredicted] = useState<StrongholdVisit | null>(null);
    useEmbeddedCombat(character.name, !!(predicted?.patrolId || state?.visit.patrolId || state?.combatBlocked));
    const predictedRef = useRef<StrongholdVisit | null>(null);
    const [error, setError] = useState('');
    const [actionError, setActionError] = useState('');
    const [overview, setOverview] = useState(false);
    const [playersOpen, setPlayersOpen] = useState(false);
    const [intelOpen, setIntelOpen] = useState(false);
    const [selectedPeer, setSelectedPeer] = useState<PlayerRecord | null>(null);
    const [pending, setPending] = useState<'attack' | 'leave' | null>(null);
    const [intelPending, setIntelPending] = useState(false);
    const [reconnect, setReconnect] = useState(0);
    const [metrics, setMetrics] = useState({ width: 0, height: 0 });
    const viewport = useRef<HTMLDivElement>(null);
    const current = useRef<StrongholdVisit | null>(null);
    const busy = useRef(false);
    const polling = useRef(false);
    const alive = useRef(false);
    const stopped = useRef(false);
    const lifetime = useRef<{ controller: AbortController; presenceId: string } | null>(null);
    const actionPending = useRef(false);
    const path = useRef<number[]>([]);
    // Only ever cleared or replaced; clearing a fired timer is a no-op.
    const walkTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
    // Deliberate inputs that arrived while a step was in flight or gliding (a
    // fresh key press, a D-pad tap, a tile click). They run in order, one glide
    // apart. Held-key repeats are never queued, so letting go cannot add a step;
    // a tile click replaces the queue, since it names a destination.
    const queued = useRef<Array<{ dx: number; dy: number } | { tile: number }>>([]);
    // Physically held movement keys. A held key keeps walking from the first
    // press, one glide apart, instead of waiting out the OS key repeat's delay.
    const held = useHeldMovementKey();
    const lastStepAt = useRef(Number.NEGATIVE_INFINITY);
    const lastStepReplyAt = useRef(Number.NEGATIVE_INFINITY);
    const movementBlocked = blocked || !!state?.combatBlocked || overview || !!pending || playersOpen || intelOpen || !!selectedPeer || !!error || !!actionError;
    const callbacks = useRef({ onPatrol, blocked: movementBlocked });
    useLayoutEffect(() => { callbacks.current = { onPatrol, blocked: movementBlocked }; });
    const obsidian = isDeathsGateStronghold(sector);
    const rooms = strongholdRooms(sector);
    const title = strongholdTitle(sector);
    const ownAvatar = resolveOwnAvatar(character, sharedImages);
    const modelArtBase = useWorldModelArtBase();
    const playerGaits = usePlayerGaits();
    const sprintStyle = useSprintStyle();
    const equipped = isPlayerModel(character.playerModel) ? character.playerModel : undefined;
    const siege = state?.visit.siege;
    const base = useMemo(() => buildVaultInterior(sector, siege?.instance), [sector, siege?.instance]);
    const chamberBounds = useMemo(() => undergroundRooms(base.tiles, base.width), [base]);
    const shownVisit = predicted ?? state?.visit;
    const playerTile = shownVisit?.tile ?? base.playerY * base.width + base.playerX;
    const run = useMemo(() => ({ ...base, playerX: playerTile % base.width,
        playerY: Math.floor(playerTile / base.width) }), [base, playerTile]);
    // Stronghold polls every two seconds, and its visit history can contain a
    // tile for every step. Reuse each tile's line-of-sight result across polls
    // and movement; the WeakMap naturally releases it when this floor unmounts.
    const visible = useMemo(() => visibilityForStrongholdTile(base, playerTile), [base, playerTile]);
    const seen = useMemo(() => {
        const known = new Set<number>();
        for (const tile of shownVisit?.visited ?? []) {
            visibilityForStrongholdTile(base, tile).forEach(i => known.add(i));
        }
        return known;
    }, [base, shownVisit?.visited]);
    const discovered = useMemo(() => new Set([...seen].map(i => base.tiles[i].roomId).filter(id => id != null)), [base, seen]);
    const intelKnown = discovered.has(STRONGHOLD_INTEL_ROOM_ID);
    // Vault arena: fissures vent fire in a rhythm across the Anbu's chamber
    // (lib/hollow-gate-arena). Raiders time their approach; defenders and the
    // Blood Altar's open duelling floor are unaffected. Movement-only: no damage.
    const fissures = useMemo(() => obsidian || defending ? new Map<number, number>() : hollowGateArenaFissures(base), [base, obsidian, defending]);
    const fissuresInSight = fissures.size > 0 && [...fissures.keys()].some(i => visible.has(i));
    const arenaNow = useFissureClock(fissuresInSight);
    const [arenaNote, setArenaNote] = useState('');
    // The goal joins the map once it has been seen, or once the War Archives
    // ledger (an earned clue, found by exploring) has been read.
    const goalMarked = seen.has(STRONGHOLD_VAULT) || (!obsidian && !!state?.visit.intelClaimed);
    const roomId = run.tiles[run.playerY * run.width + run.playerX].roomId;
    const roomName = roomId == null ? 'Connecting passage' : rooms[roomId].name;
    const atIntelCache = !obsidian && playerTile === STRONGHOLD_INTEL_TILE;
    const threat = shownVisit?.threat ?? 0;
    const remaining = Math.ceil((100 - threat) / STRONGHOLD_THREAT_PER_STEP);
    // Even if a tab loses its connection, never show a defender past the
    // end of the earned window. The next snapshot starts the new cycle.
    const [elapsedUntil, setElapsedUntil] = useState(0);
    const cutoff = siege && (siege.until || siege.endsAt);
    useEffect(() => {
        if (!cutoff) return;
        const timer = window.setTimeout(() => setElapsedUntil(cutoff), Math.max(0, cutoff - serverNow()));
        return () => window.clearTimeout(timer);
    }, [cutoff]);
    const presenceTime = Math.max(state?.receivedAt ?? 0, cutoff === elapsedUntil ? elapsedUntil : 0);
    const siegeOpen = !!siege && siege.until > presenceTime;
    const minutes = siegeOpen ? Math.ceil((siege.until - presenceTime) / 60_000) : 0;
    const windowLeft = [minutes >= 60 && Math.floor(minutes / 60) + 'h', minutes % 60 && minutes % 60 + 'm'].filter(Boolean).join(' ');
    const refreshing = !!siege && (siege.endsAt <= presenceTime || (!!siege.until && !siegeOpen));
    const assignment = !refreshing && siege?.attacker === character.village ? shownVisit?.order : undefined;
    const guide = useMemo(() => assignment && shownVisit ? orderGuide(shownVisit) : undefined, [assignment, shownVisit]);
    const courier = !refreshing && siege?.attacker === character.village ? state?.courier : undefined;
    const sealed = !!siege && (!siegeOpen || siege.attacker !== character.village);
    const contest = viewerSectorContest(sectorContest, sector, character.village, presenceTime);
    function engagementFor(peer: PlayerRecord) {
        return sectorEngagementFor({ contest, sector, myVillage: character.village, targetVillage: peer.village, now: presenceTime });
    }
    const selectedEngagement = selectedPeer ? engagementFor(selectedPeer) : null;

    function stopWalk() {
        path.current = [];
        queued.current = [];
        clearTimeout(walkTimer.current);
    }
    function showStep(visit: StrongholdVisit | null) {
        predictedRef.current = visit;
        setPredicted(visit);
    }
    function adopt(next: StrongholdResponse, context = lifetime.current) {
        if (!alive.current || stopped.current || context !== lifetime.current || context?.controller.signal.aborted) return;
        if (current.current && next.visit.id === current.current.id && next.visit.version < current.current.version) return;
        // Polls refresh presence, but unchanged exploration must retain its
        // identity so the full fog-of-war history is not recomputed every 2s.
        // A step's answer keeps the identity its shown prediction already used.
        const previous = [predictedRef.current?.visited, current.current?.visited].find(tiles => tiles && sameTiles(tiles, next.visit.visited));
        if (previous) next = { ...next, visit: { ...next.visit, visited: previous } };
        current.current = next.visit;
        const receivedAt = serverNow();
        setState(old => ({ ...next, receivedAt, courier: courierPosition(next.visit, old?.visit, old?.courier) }));
        setError('');
        if (next.patrol) { stopWalk(); stopped.current = true; callbacks.current.onPatrol(next.patrol); }
    }
    useEffect(() => {
        alive.current = true;
        stopped.current = false;
        busy.current = false;
        polling.current = false;
        actionPending.current = false;
        current.current = null;
        const context = { controller: new AbortController(), presenceId: crypto.randomUUID() };
        lifetime.current = context;
        let timer: ReturnType<typeof setTimeout>;
        async function refresh(enter = false) {
            if (context.controller.signal.aborted) return;
            let ownsRequest = false;
            try {
                // Each step's answer carries the roster and renews the interior
                // lease, so a poll while steps are landing only adds a request
                // that the next step would wait on. It resumes once walking stops.
                const walking = !enter && performance.now() - lastStepReplyAt.current < 1500;
                if (!busy.current && !polling.current && !stopped.current && !walking) {
                    ownsRequest = true;
                    polling.current = true;
                    adopt(await strongholdRequest(character.name, sector, enter ? 'enter' : 'state', { presenceId: context.presenceId }, context.controller.signal), context);
                }
            } catch (e) { if (!context.controller.signal.aborted) setError((e as Error).message || 'Connection interrupted. Reconnect to continue.'); }
            finally { if (ownsRequest && context === lifetime.current) polling.current = false; }
            // Continue scheduling while exit/attack is pending: failed actions must
            // resume presence and patrol recovery without needing a page reload.
            if (!context.controller.signal.aborted) timer = setTimeout(() => void refresh(!current.current), 2000);
        }
        void refresh(true);
        return () => { alive.current = false; context.controller.abort(); clearTimeout(timer); stopWalk(); };
        // The visit belongs to this player/sector; live callbacks are mirrored above.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [character.name, sector, reconnect]);
    useLayoutEffect(() => {
        const element = viewport.current;
        if (!element) return;
        const observer = new ResizeObserver(() => setMetrics(previous => previous.width === element.clientWidth && previous.height === element.clientHeight
            ? previous : { width: element.clientWidth, height: element.clientHeight }));
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    async function step(tile: number): Promise<boolean> {
        const visit = current.current;
        if (!visit || document.hidden || busy.current || callbacks.current.blocked || stopped.current || visit.threat >= 100) return false;
        const target = base.tiles[tile];
        if (!target || target.kind === 'wall' || target.solid) return false;
        const distance = Math.abs(tile % base.width - visit.tile % base.width) + Math.abs(Math.floor(tile / base.width) - Math.floor(visit.tile / base.width));
        if (distance !== 1) return false;
        if (target.kind === 'boss') {
            stopWalk();
            // Friendly Anbu open the vault's guard briefing. A sealed vault has no Anbu to speak to.
            if (!sealed) onChallenge();
            return false;
        }
        const stripe = fissures.get(tile);
        if (stripe !== undefined && hollowGateFissureState(stripe, Date.now()) === 'erupting') {
            stopWalk(); setArenaNote('Spirit fire erupts from the fissure. Wait for it to die down, then cross.'); return false;
        }
        setArenaNote(note => note ? '' : note);
        busy.current = true;
        lastStepAt.current = performance.now();
        const context = lifetime.current;
        // Move now. The server applies the same rule, so its answer normally
        // replaces this with an identical visit; otherwise the avatar returns.
        const shown = advanceStronghold(visit, tile);
        showStep(shown);
        try {
            const next = await strongholdRequest(character.name, sector, 'step', { tile, version: visit.version, presenceId: context?.presenceId }, context?.controller.signal);
            if (context === lifetime.current) lastStepReplyAt.current = performance.now();
            adopt(next, context);
            return context === lifetime.current && !context?.controller.signal.aborted && next.visit.tile === tile && next.visit.threat < 100 && !next.patrol;
        } catch (e) {
            stopWalk();
            if (alive.current && context === lifetime.current && !context?.controller.signal.aborted) setError((e as Error).message);
            return false;
        } finally {
            if (context === lifetime.current) busy.current = false;
            if (alive.current && predictedRef.current === shown) showStep(null);
        }
    }
    /**
     * Once the last step's glide has ended, run the next queued input, else
     * the next tile of a walked path, else a step toward the key still held.
     * Nothing is taken from the queue until it runs, so rescheduling this
     * never loses an input.
     */
    function continueWalk() {
        if (!queued.current.length && !path.current.length && !held.current) return;
        clearTimeout(walkTimer.current);
        walkTimer.current = setTimeout(() => {
            if (!alive.current) return;
            const input = queued.current.shift();
            const hold = held.current && MOVEMENT_KEYS[held.current];
            if (input) { if ('tile' in input) startWalk(input.tile); else void stepToward(input.dx, input.dy); }
            else if (path.current.length || !hold) void pump();
            else void stepToward(hold[0], hold[1]);
        }, Math.max(0, STEP_MS - (performance.now() - lastStepAt.current)));
    }
    async function pump() {
        const next = path.current.shift();
        if (next == null || !await step(next)) { stopWalk(); return; }
        if (alive.current) continueWalk();
    }
    async function stepToward(dx: number, dy: number) {
        const visit = current.current;
        if (!visit) return;
        const x = visit.tile % base.width + dx, y = Math.floor(visit.tile / base.width) + dy;
        if (x < 0 || y < 0 || x >= base.width || y >= base.height) { stopWalk(); return; }
        if (await step(y * base.width + x)) { if (alive.current) continueWalk(); } else stopWalk();
    }
    function startWalk(tile: number) {
        if (!current.current) return;
        // A tap beyond the defender must never issue a challenge in passing.
        // The Blood Altar is ordinary walkable ground, even on a through route.
        const passable = new Set(seen);
        if (!obsidian && (sealed || tile !== STRONGHOLD_VAULT)) passable.delete(STRONGHOLD_VAULT);
        // Only an explicit entry into the Armory should put a rescue at risk.
        const order = current.current.order;
        if (order?.kind === 4 && order.stage === 2 && !order.alarm && base.tiles[tile]?.roomId !== 2) {
            for (const i of passable) if (base.tiles[i].roomId === 2) passable.delete(i);
        }
        const route = findHollowGatePath({ ...base, playerX: current.current.tile % base.width, playerY: Math.floor(current.current.tile / base.width) }, tile, passable);
        if (!route?.length) return;
        stopWalk(); path.current = route; continueWalk();
    }
    function walkTo(tile: number) {
        if (document.hidden || movementBlocked || overview || !current.current || stopped.current) return;
        if (tile === siteTile) {
            if (!busy.current) { stopWalk(); setIntelOpen(true); }
            return;
        }
        // A tap during a step re-targets the walk from where that step lands.
        if (busy.current) { stopWalk(); queued.current = [{ tile }]; return; }
        startWalk(tile);
    }
    function direction(dx: number, dy: number, repeat = false) {
        if (!current.current) return;
        const pacing = busy.current || performance.now() - lastStepAt.current < STEP_MS;
        // A held key walks at the glide's pace. Its repeats are never queued,
        // so letting go cannot add a step after the key is up.
        if (repeat && pacing) return;
        if (pacing) {
            // A deliberate press is never dropped: it waits its turn. Keys cancel
            // a tapped walk, and the queue is short so taps cannot run far ahead.
            path.current = [];
            if (queued.current.length < MAX_QUEUED_INPUTS) queued.current.push({ dx, dy });
            if (!busy.current) continueWalk();
            return;
        }
        stopWalk();
        void stepToward(dx, dy);
    }
    useEffect(() => {
        const key = (event: KeyboardEvent) => {
            // A hidden page receives no key events, and step() checks document.hidden itself.
            const element = event.target as HTMLElement;
            if (element?.closest('input, textarea, select, dialog, [contenteditable="true"]') || event.ctrlKey || event.metaKey || event.altKey) return;
            const k = event.key.toLowerCase(), delta = MOVEMENT_KEYS[k];
            if (!delta) return;
            event.preventDefault();
            // A real key's OS repeats add nothing: continueWalk walks it while it
            // is held. The controller layer re-sends a held stick as synthetic
            // presses (lib/gamepad-navigation.ts), which stay paced repeats.
            if (event.isTrusted) { if (event.repeat) return; held.current = k; }
            direction(delta[0], delta[1], !event.isTrusted);
        };
        window.addEventListener('keydown', key);
        return () => window.removeEventListener('keydown', key);
    });
    // Shared tile handlers (see StrongholdTileCell), calling the latest walkTo.
    const walkToRef = useRef(walkTo);
    useLayoutEffect(() => { walkToRef.current = walkTo; });
    const onTileClick = useCallback((event: ReactMouseEvent<HTMLDivElement>) => walkToRef.current(Number(event.currentTarget.dataset.tile)), []);
    const onTileKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
        if (event.currentTarget.getAttribute('role') !== 'button' || (event.key !== 'Enter' && event.key !== ' ')) return;
        event.preventDefault();
        walkToRef.current(Number(event.currentTarget.dataset.tile));
    }, []);
    const hushCaption = targetVillage === character.village ? 'Village vault · Protected' : (character.level ?? 0) < HUSH_RAID_MIN_LEVEL ? `Treasury raid · Level ${HUSH_RAID_MIN_LEVEL}` : 'Vault defender · Challenge to raid';
    // A held key needs no clearing here: the window keyup still releases it
    // while a dialog is open, and a hidden tab blurs the window.
    useEffect(() => { if (movementBlocked || overview) stopWalk(); }, [movementBlocked, overview]);
    useEffect(() => {
        const onVisibility = () => { if (document.hidden) stopWalk(); };
        document.addEventListener('visibilitychange', onVisibility);
        window.addEventListener('pagehide', stopWalk);
        return () => {
            document.removeEventListener('visibilitychange', onVisibility);
            window.removeEventListener('pagehide', stopWalk);
        };
    }, []);

    const scene = obsidian ? 'obsidian' : siege ? 'siege' : 'fortress';
    const explored = useMemo(() => new Set([...seen, ...visible]), [seen, visible]);
    const camera = useMemo(() => {
        const view = { w: metrics.width, h: metrics.height };
        return overview ? mapCamera(view, base.width, base.height, exploredCenter(base.tiles, base.width, explored))
            : followCamera(view, run.playerX, run.playerY, roomId == null ? undefined : chamberBounds.get(roomId), false);
    }, [metrics, overview, base.width, base.height, base.tiles, explored, run.playerX, run.playerY, roomId, chamberBounds]);
    const tileSize = camera.tile;
    const avatarSize = Math.min(64, tileSize * .76);
    const peers = state?.peers ?? [];
    const peerTiles = new Map<number, PlayerRecord[]>();
    for (const peer of peers) {
        const tile = peer.stronghold?.tile;
        if (tile != null && visible.has(tile)) peerTiles.set(tile, [...(peerTiles.get(tile) ?? []), peer]);
    }
    const siteTile = !overview && !predicted && guide?.site != null && guide.site !== playerTile
        && !peerTiles.has(guide.site) && !base.tiles[guide.site].solid && visible.has(guide.site) ? guide.site : undefined;
    const availablePeers = peers.filter(peer => !peer.inBattle && !(peer.travelingUntil && peer.travelingUntil > (state?.receivedAt ?? 0)));
    async function leave() {
        if (actionPending.current || admissionPending) return;
        actionPending.current = true; setPending('leave'); setError('');
        stopWalk(); stopped.current = true;
        const context = lifetime.current;
        const ownsAction = () => alive.current && context === lifetime.current && !context?.controller.signal.aborted;
        try {
            await strongholdRequest(character.name, sector, 'leave', { presenceId: context?.presenceId });
            if (ownsAction()) onExit();
        } catch (e) { if (ownsAction()) { stopped.current = false; setError((e as Error).message); } }
        finally { if (ownsAction()) { actionPending.current = false; setPending(null); } }
    }
    async function attack(peer: PlayerRecord) {
        const target = availablePeers.find(p => p.name === peer.name);
        if (actionPending.current || blocked || threat >= 100 || !target) return;
        actionPending.current = true; setPending('attack'); setActionError(''); setError(''); stopWalk(); stopped.current = true;
        const context = lifetime.current;
        const ownsAction = () => alive.current && context === lifetime.current && !context?.controller.signal.aborted;
        try { await onAttackPlayer(target); if (ownsAction()) setSelectedPeer(null); }
        catch (e) { if (ownsAction()) setActionError((e as Error).message || 'Could not start the fight. Try again.'); }
        finally { if (ownsAction()) { actionPending.current = false; stopped.current = false; setPending(null); } }
    }
    function reconnectPresence() {
        // A reconnect replaces the presence owner. Keep submitted actions with
        // that owner until their response has been reconciled.
        if (actionPending.current || admissionPending) return;
        setActionError('');
        setReconnect(value => value + 1);
    }
    const playerList = <div className="stronghold-roster"><h3><GameArtIcon kind="clanRoster" size={26} />Players inside <span>{peers.length + (state ? 1 : 0)}</span></h3>
        {peers.length === 0 && <p>No other shinobi inside yet.</p>}
        {/* The roster button IS the attack: it skips the confirm dialog that the
            map avatar opens. The panels close so the footer's "Connecting to
            battle…" status and any start error stay visible. */}
        {peers.map(peer => {
            const engagement = engagementFor(peer);
            const mode = !peer.inBattle && engagement.kind === 'contest' ? sectorContestLabel(engagement.winCondition) : undefined;
            return <div className="stronghold-roster-row" key={peer.name}>
                <div><b>{displayPlayerName(peer.name)}</b><span>Lv {peer.level} · {peer.inBattle ? 'In battle' : peer.village}</span>
                    {mode && <span>{mode}</span>}</div>
                <button className="stronghold-attack" aria-label={`Attack ${displayPlayerName(peer.name)}`} title={mode}
                    disabled={blocked || !!pending || threat >= 100 || !availablePeers.includes(peer)}
                    onClick={() => { setPlayersOpen(false); setIntelOpen(false); void attack(peer); }}>Attack</button>
            </div>;
        })}
    </div>;

    return <section className={`stronghold-shell expedition-ui underground-world${obsidian ? ' stronghold-obsidian underground-world--obsidian' : ''}`} aria-label={title} data-gamepad-mode="sector">
        <header className="stronghold-header expedition-bar">
            <div>
                <ExpeditionHeading icon={obsidian ? 'biomeVolcano' : 'guard'}
                    label={obsidian ? 'Death’s Gate · Open PvP' : targetVillage + (defending ? ' · Guard duty' : ' territory')}>
                    {title}
                </ExpeditionHeading>
                <p>{obsidian ? 'Rival shinobi gather at the Blood Altar.' : defending
                    ? 'Use Players to confront enemy spies. Your Anbu stays on defense.'
                    : siege && !siegeOpen ? 'Follow infiltration orders to expose the Anbu.' : 'Reach the Anbu vault through twelve connected chambers.'}</p>
            </div>
            <div className="stronghold-threat">
                <ExpeditionMeter kind="threat" label="Threat" name="Stronghold threat" value={threat} max={100} />
                <span>{threat >= 100 ? 'Patrol closing in…' : remaining + (remaining === 1 ? ' step' : ' steps') + ' until a patrol'}
                    {threat >= 80 && threat < 100 && <b> · Ambush imminent</b>}</span>
            </div>
            <div className="expedition-actions">
                <button className="stronghold-leave expedition-exit" onClick={() => void leave()} disabled={!!pending || admissionPending}>
                    {pending === 'leave' ? 'Leaving…' : 'Leave stronghold'}
                </button>
            </div>
        </header>
        {obsidian && <div className="stronghold-reward-banner"><strong>1.5× PvP rewards</strong><span>Ryo · Jutsu XP</span></div>}
        {contest && <div className="stronghold-war-banner expedition-menu" role="status"><span><b>Sector {sector} war · {sectorContestLabel(contest.winCondition)}</b><small>{contest.attackerVillage} vs {contest.defenderVillage} · Eligible battles inside count toward this sector.</small></span>
            {onOpenSectorContest && <button disabled={movementBlocked || !state || threat >= 100} onClick={() => { stopWalk(); onOpenSectorContest(); }}>Open {sectorContestLabel(contest.winCondition).toLowerCase()}</button>}
            {onFightSectorGarrison && sectorContestGarrisonReady(contest, presenceTime) && <button disabled={movementBlocked || !state || threat >= 100} onClick={() => { stopWalk(); onFightSectorGarrison(); }}>Attack garrison</button>}
        </div>}
        {siege && <div className="stronghold-war-banner siege-banner expedition-menu" data-open={siegeOpen || undefined}>
            <GameArtIcon kind={siegeOpen ? 'roleAssassin' : 'scroll'} size={32} />
            <span><b>Infiltration · {siege.count}/{siege.target}</b>
                <small>{siegeOpen ? `Anbu exposed · ${windowLeft} remaining`
                    : refreshing ? 'Waiting for new orders…'
                    : assignment?.alarm && assignment.stage === 2 ? 'Alarm raised · Regroup in Orders'
                    : assignment?.kind === 3 && assignment.stage === 2 && !assignment.patrolWon ? 'Defeat the next patrol'
                    : guide ? guide.name + ' · ' + (guide.site != null && siteTile == null ? 'Open Orders here' : guide.hint) : siege.attacker === character.village ? 'Anbu concealed · Choose an order' : 'The Anbu is concealed.'}</small>
                {courier != null && !assignment?.alarm && <small>Courier in tow · Avoid the Armory</small>}
                {guide?.alarm && <small className="siege-clock" data-urgent={!guide.alarm.safe || undefined}>
                    {guide.alarm.distance} to go · {guide.alarm.quiet} quiet steps left
                </small>}
            </span>
            {siege.attacker === character.village && !siegeOpen && !refreshing && <button onClick={() => { stopWalk(); setIntelOpen(true); }}>Orders</button>}
        </div>}
        <div className="stronghold-body">
            <div className="stronghold-viewport" data-scene={scene} ref={viewport}>
                <div className="stronghold-location"><b>{roomName}</b><span>{discovered.size} / {rooms.length} chambers discovered</span></div>
                <div key={overview ? 'overview' : 'follow'} className="stronghold-map" data-angled="" data-overview={overview || undefined} data-tile-size={tileSize}
                    style={sceneBoard(camera, base.width, base.height)}>
                    <UndergroundSectorTerrain tiles={base.tiles} width={base.width} rooms={chamberBounds} known={explored} visible={visible}
                        theme={scene} vault={!obsidian} floor={1} camera={camera} />
                    {siege && !overview && <UndergroundAtmosphere tiles={base.tiles} visible={visible} width={base.width}
                        player={playerTile} tilePx={tileSize} theme={siegeOpen ? 'Breach' : 'Siege'} />}
                    {run.tiles.map((tile, idx) => {
                        const known = seen.has(idx), lit = visible.has(idx);
                        if (!known && !lit) return null;
                        const walkable = known && tile.kind !== 'wall' && !tile.solid && idx !== playerTile && !(sealed && tile.kind === 'boss');
                        return <StrongholdTileCell key={idx} idx={idx} width={base.width} tileSize={tileSize} avatarSize={avatarSize} overview={overview}
                            site={idx === siteTile ? guide?.prop : undefined} known={known} lit={lit} walkable={walkable} movementBlocked={movementBlocked}
                            wall={tile.kind === 'wall' || (sealed && tile.kind === 'boss')} boss={!sealed && tile.kind === 'boss'} door={tile.terrain === 'door'}
                            vaultSeal={sealed && known && tile.kind === 'boss' && siege
                                ? siegeOpen ? 'Defended vault' : `Sealed · ${siege.count}/${siege.target} infiltrations` : undefined}
                            bloodAltar={obsidian && idx === STRONGHOLD_VAULT} intelCache={intelKnown && idx === STRONGHOLD_INTEL_TILE} intelMarker={!obsidian && idx === STRONGHOLD_INTEL_TILE}
                            hushAvatar={hushAvatar} hushName={hushName} hushCaption={hushCaption}
                            {...tile.kind === 'boss' && lit ? attention(idx, playerTile, base.width) : {}}
                            edges={fissures.has(idx) ? faultEdges(fissures, idx, base.width) : undefined}
                            fissure={fissures.has(idx) ? hollowGateFissureState(fissures.get(idx)!, arenaNow) : undefined} onClick={onTileClick} onKeyDown={onTileKeyDown} />;
                    })}
                    {rooms.map(room => {
                        const center = (room.y + 2) * base.width + room.x + 3;
                        if (!seen.has(center) || (!overview && room.id === roomId)) return null;
                        const compact = overview && metrics.width < 620;
                        const landmark = center === STRONGHOLD_SPAWN ? 'entry' : center === STRONGHOLD_VAULT ? 'vault' : undefined;
                        if (compact && !landmark) return null;
                        const at = compact ? scenePosition(room.x + 3.5, room.y + 2.5, tileSize)
                            : scenePosition(room.x + 3.5, room.y + .35, tileSize, .85);
                        return <span key={room.id} className="stronghold-room-label" data-landmark={compact ? landmark : undefined}
                            style={{ ...at, fontSize: compact ? 11 : overview ? 9 : 12 }}>{room.name}</span>;
                    })}
                    {!overview && courier != null && <StrongholdAvatar courier name="Courier" tile={courier}
                        tileX={courier % base.width} tileY={Math.floor(courier / base.width)}
                        {...attention(courier, playerTile, base.width)} stepMs={STEP_MS}
                        tileSize={tileSize} size={avatarSize * .94} artBase={null} playerGaits={false} />}
                    <StrongholdAvatar tileX={run.playerX} tileY={run.playerY} tileSize={tileSize} size={avatarSize}
                        {...attention(playerTile, visible.has(STRONGHOLD_VAULT) ? STRONGHOLD_VAULT : -1, base.width)}
                        stepMs={STEP_MS} name={displayPlayerName(character.name)} portrait={ownAvatar} overview={overview}
                        artBase={modelArtBase} playerGaits={playerGaits} playerModel={equipped} starterWorldModel={character.starterWorldModel} sprintStyle={sprintStyle} self />
                    {!overview && [...peerTiles].map(([tile, occupants]) => {
                        const peer = occupants[0];
                        const avatar = sharedAvatarFor(sharedImages, peer.name) || peer.character?.avatarImage;
                        return <StrongholdAvatar key={peer.name} tile={tile} {...attention(tile, playerTile, base.width)}
                            tileX={tile % base.width + (tile === playerTile ? .4 : 0)}
                            tileY={Math.floor(tile / base.width) - (tile === playerTile ? .28 : 0)}
                            tileSize={tileSize} size={avatarSize} stepMs={STEP_MS}
                            name={displayPlayerName(peer.name)} portrait={avatar} count={occupants.length}
                            artBase={modelArtBase} playerGaits={playerGaits} playerModel={peer.character?.playerModel}
                            starterWorldModel={peer.character?.starterWorldModel}
                            sprintStyle={peer.gaitPresentation?.style}
                            title={`${displayPlayerName(peer.name)} · Lv ${peer.level}${peer.inBattle ? ' · In battle' : ''}`}
                            disabled={blocked || !!pending || overview}
                            onSelect={() => { stopWalk(); if (occupants.length > 1) setPlayersOpen(true); else setSelectedPeer(peer); }} />;
                    })}
                </div>
                {!state && <div className="stronghold-loading" role="status">{error || 'Entering the stronghold…'}{error && <button disabled={!!pending || admissionPending} onClick={reconnectPresence}>Reconnect</button>}</div>}
                <button className="stronghold-zoom" aria-pressed={overview} onClick={() => setOverview(value => !value)}>{overview ? 'Follow player' : 'View full map'}</button>
                <button className="stronghold-intel-toggle" aria-label="Dungeon intel" onClick={() => { stopWalk(); setIntelOpen(true); }}>
                    <span>Dungeon </span>intel
                </button>
            </div>
            {intelOpen && <StrongholdDialog title="Dungeon intel" onClose={() => setIntelOpen(false)}><aside className="stronghold-sidebar">
            {state && !refreshing && siege?.attacker === character.village && <FieldOrders visit={state.visit} room={roomId}
                busy={intelPending || threat >= 100 || !!state.patrol} act={input => void sendOrder(input)} />}
            <div>
                <h3>Patrols</h3>
                <p>Each step adds {STRONGHOLD_THREAT_PER_STEP}% threat. At 100%, you fight with your current HP, chakra and stamina. A loss sends you back to the entrance and cancels any active field order.</p>
                <p>Before you set out, recover your strength, check your armor and equip your best-trained techniques.</p>
            </div>
            <div className="stronghold-intel"><h3><GameArtIcon kind="map" size={26} />Stronghold map</h3>
                    <svg className="stronghold-minimap" viewBox={`0 0 ${base.width} ${base.height}`} role="img" aria-label={`${discovered.size} of ${rooms.length} chambers discovered. Only explored ground is drawn. Your position is white${goalMarked ? `; the ${obsidian ? 'Blood Altar' : 'vault'} is gold` : ''}.`}>
                        {/* Explored-only: unexplored passages are never drawn, and the goal
                            is marked only once it has been seen or the War Archives ledger
                            has been read, so the map records the route instead of giving it. */}
                        {run.tiles.map((tile, idx) => tile.kind === 'wall' || !seen.has(idx) ? null : <rect key={idx} x={idx % base.width} y={Math.floor(idx / base.width)} width={1} height={1} fill={obsidian ? '#aa7865' : '#978365'} />)}
                        {goalMarked && <rect x={STRONGHOLD_VAULT % base.width} y={Math.floor(STRONGHOLD_VAULT / base.width)} width={1} height={1} fill="#e6c477" />}
                        {peers.filter(peer => peer.stronghold && visible.has(peer.stronghold.tile)).map(peer => <circle key={peer.name} cx={peer.stronghold!.tile % base.width + 0.5} cy={Math.floor(peer.stronghold!.tile / base.width) + 0.5} r={0.65} fill="#ef735a" />)}
                        <circle cx={run.playerX + 0.5} cy={run.playerY + 0.5} r={0.8} fill="white" />
                    </svg>
                    <p>You appear in white and other players in red.{goalMarked && ` Gold marks the ${obsidian ? 'Blood Altar' : 'vault'}.`} Only explored ground is drawn.</p>
                </div>
                {playerList}
                {atIntelCache && <div className="stronghold-intel-cache" aria-live="polite">
                    <h3>War Archives</h3>
                    {state?.visit.intelClaimed
                        ? <p>A patrol ledger marks the southeast vault and a quiet route through the central chambers. Patrol pressure is unchanged.</p>
                        : <><p>A sealed patrol ledger rests here. Inspect it for route intel. Patrol pressure stays the same.</p>
                            <button disabled={intelPending || !!pending || threat >= 100 || !!state?.patrol} onClick={() => void claimIntel()}>{intelPending ? 'Reading…' : 'Inspect patrol ledger'}</button></>}
                </div>}
                <p className="stronghold-hint">{obsidian ? 'Rival shinobi gather at the Blood Altar somewhere below. PvP wins anywhere inside earn more than Death’s Gate’s rewards. Patrols do not earn this bonus. Normal reward limits apply.' : 'The Anbu guards the vault somewhere in these halls. Your map records only the ground you have explored.'}</p>
                <p className="stronghold-hint underground-field-note">Sector {sector} · Shared dungeon<br />Your sector, village allegiance and active war follow you inside. Rival battles use this sector’s combat rules. {obsidian ? 'Patrols keep their normal rewards.' : 'Patrols and the Anbu keep their own rewards and event credit.'}</p>
            </aside></StrongholdDialog>}
        </div>
        <footer className="stronghold-footer"><div className="stronghold-guidance"><span className={!admissionError && !actionError && !error && !admissionPending && pending !== 'attack' && !state?.combatBlocked && !overview && !arenaNote && !fissuresInSight ? 'stronghold-control-help' : undefined} role={admissionError || actionError ? 'alert' : 'status'}>{admissionError || actionError || error || (admissionPending ? 'Connecting to the Anbu fight… Closing the dialog does not cancel the challenge.' : pending === 'attack' ? 'Connecting to battle…' : state?.combatBlocked ? 'Resolve your PvP fight, then return to face the patrol.' : overview ? 'Map overview · Return to follow view to move.' : arenaNote || (fissuresInSight ? 'Fissures vent spirit fire in a rhythm. Cross a crack once its glow dies down.' : '') || 'Tap a floor tile or move with the arrows, WASD or left stick. Use the D-pad to navigate.')}</span>
            {onRetryAdmission && <button onClick={onRetryAdmission}>Reconnect to challenge</button>}
            {(error || actionError) && state && <button disabled={!!pending || admissionPending} onClick={reconnectPresence}>Reconnect</button>}
            <button className="stronghold-players-toggle" onClick={() => { stopWalk(); setPlayersOpen(true); }}>Players <b>{peers.length + (state ? 1 : 0)}</b></button>
            </div>
            <ExpeditionDirections className="stronghold-dpad" move={direction}
                disabled={movementBlocked || overview || !state || threat >= 100} />
        </footer>
        {playersOpen && <StrongholdDialog title="Shinobi in the stronghold" onClose={() => setPlayersOpen(false)}>{playerList}</StrongholdDialog>}
        {selectedPeer && <StrongholdDialog title={selectedPeer.name} busy={!!pending} onClose={() => setSelectedPeer(null)}>
            <p>Level {selectedPeer.level} · {selectedPeer.village}</p>
            <p>{selectedEngagement?.kind === 'contest' ? `Challenge this shinobi to a ${sectorContestLabel(selectedEngagement.winCondition).toLowerCase()}. The result counts toward the active sector war.` : 'Challenge this shinobi to a sector battle. Your current health and supplies carry into the fight.'}</p>
            {obsidian && <p className="stronghold-reward-detail"><b>1.5× normal Ryo and Jutsu XP on a PvP win.</b> Both fighters must be inside when the battle starts. Ryo and XP for jutsu you cast receive the bonus; repeat-opponent and short-fight reductions apply.</p>}
            <div className="stronghold-dialog-actions"><button className="stronghold-attack" disabled={blocked || !!pending || threat >= 100 || !availablePeers.some(p => p.name === selectedPeer.name)} onClick={() => void attack(selectedPeer)}>{pending === 'attack' ? 'Connecting…' : 'Attack'}</button><button onClick={() => setSelectedPeer(null)}>Cancel</button></div>
        </StrongholdDialog>}
    </section>;

    async function sendOrder(input: Record<string, unknown>) {
        const context = lifetime.current;
        if (!context || busy.current || !current.current) return;
        busy.current = true;
        setIntelPending(true);
        setActionError('');
        try {
            const next = await strongholdRequest(character.name, sector, 'order', {
                ...input, version: current.current.version, presenceId: context.presenceId,
            }, context.controller.signal);
            adopt(next, context);
            if (!next.visit.order || input.kind !== undefined) setIntelOpen(false);
        } catch (e) {
            if (context === lifetime.current) { setIntelOpen(false); setActionError((e as Error).message); }
        } finally {
            if (context === lifetime.current) busy.current = false;
            setIntelPending(false);
        }
    }
    async function claimIntel() {
        const context = lifetime.current;
        if (!context || busy.current || !current.current || current.current.tile !== STRONGHOLD_INTEL_TILE) return;
        busy.current = true;
        setIntelPending(true);
        setActionError('');
        try {
            const next = await strongholdRequest(character.name, sector, 'intel', { presenceId: context.presenceId });
            adopt(next, context);
        } catch (e) {
            if (alive.current && context === lifetime.current) setActionError((e as Error).message || 'The patrol ledger could not be read.');
        } finally {
            if (context === lifetime.current) busy.current = false;
            setIntelPending(false);
        }
    }
}
