/** Isolated walking preview for local art review. Only the production map views
 * and pathing run here. No account, saved run, entry payment or live rewards. */
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { advanceStronghold, buildStrongholdTiles, STRONGHOLD_DIMS, STRONGHOLD_INTEL_TILE, STRONGHOLD_ROOMS, strongholdIndex, STRONGHOLD_SPAWN, STRONGHOLD_VAULT, type StrongholdVisit } from '../../../shared/sector-stronghold';
import { ANBU_WINDOW_MS, orderObjective, type FieldOrder } from '../../../shared/stronghold-siege';
import { elementalDungeonFloor, elementalFloorWalkable } from '../../../shared/elemental-dungeon-floor';
import { catacombsBoard, catacombsFloorFromBoard, catacombsMarkVisited, CATACOMBS_FLOOR_DEPTH, CATACOMBS_RUN_MS } from '../../../shared/catacombs';
import { stairCipher } from '../../../shared/catacombs-inscriptions';
import { catacombsBossTiles, CATACOMBS_BOSSES_PER_FLOOR } from '../../../shared/catacombs-boss';
import { CATACOMBS_MOB_LOOKS, catacombsMobs } from '../../../shared/catacombs-mobs';
import type { Character } from '../../src/types/character';
import type { CatacombsRunView } from '../../src/lib/catacombs-api';

const params = new URLSearchParams(location.search);
const root = document.getElementById('root')!;

const leadersByTier = [
    [['ossuary-warden', 'The Ossuary Warden'], ['gravedigger', 'The Gravedigger'], ['shackled-abbot', 'The Shackled Abbot']],
    [['lamp-eater', 'The Lamp Eater'], ['ash-palm-shinobi', 'The Ash-Palm Shinobi'], ['hollow-choir', 'The Hollow Choir']],
    [['pale-regent', 'The Pale Regent'], ['first-interred', 'The First Interred'], ['doorless-king', 'The Doorless King']],
] as const;

const stops = {
    Strongholds: {
        'fort&starter=one&siege&vault&open': 'Moonshadow Anbu',
        'fort&starter=one&siege&vault': 'War garrison · Sealed vault',
        'fort&starter=one&sector=99&vault': 'Obsidian · Blood Altar',
        'fort&starter=two&siege&vault&open&defender=Stormveil+Village': 'Stormveil Anbu',
        'fort&starter=one&siege&vault&open&defender=Ashen+Leaf+Village': 'Ashen Leaf Anbu',
        'fort&starter=two&vault&defender=Frostfang+Village': 'Frostfang Anbu',
        'fort&starter=one&siege&vault&open&rear': 'Vault · Rear approach',
        'fort&starter=one': 'Fortress · Entry Hall',
        'fort&starter=one&chart': 'Fortress · All twelve rooms',
        'fort&starter=one&siege': 'War garrison',
        'fort&starter=one&sector=99': 'Obsidian Stronghold',
    },
    Patrols: Object.fromEntries(Object.entries(CATACOMBS_MOB_LOOKS).map(([id, look]) => ['catacombs=3&patrol=' + id, look.name])),
    Dungeons: {
        'seat=trail': 'Fire', 'seat=water': 'Water', 'seat=wind': 'Wind', 'seat=earth': 'Earth', 'seat=lightning': 'Lightning',
        'seat=trail&secret': 'Hidden Forge', 'seat=water&secret': 'Sunken Shrine', 'seat=wind&secret': 'Cloud Monastery',
        'seat=earth&secret': 'Buried Fortress', 'seat=lightning&secret': 'Storm Temple',
    },
    'Hollow Gate': {
        'intake&route': 'The Drowned Prison',
        'intake&focus=elite': 'Escaped spirit',
        'landing': 'The Last Landing',
        'depth=6': 'Depth 6 · Reliquary',
        'depth=6&focus=medic': 'Wandering Medic',
        'depth=6&focus=wayfarer': 'Relic Wayfarer',
        'depth=10&focus=boss': 'The Last Appraiser',
        'depth=15&focus=boss': 'The Hushed Conductor',
        'depth=20&focus=boss': 'The Starless Abbot',
        'depth=11': 'Depth 11 · Ossuary',
        'depth=11&focus=patrol': 'Ossuary patrol',
        'depth=16': 'Depth 16 · Abyss',
        'depth=16&focus=npc': 'Shrine Keeper',
    },
    Rifts: {
        'rift': 'Mirror-Shard Rift',
        'rift&focus=elite': 'Rift Sentry',
        'rift&depth=2&chart': 'Mirror-Shard Rift · Charted',
    },
    'Rift guardians': {
        'rift=legacy-echo&guardian': 'The Unremembered',
        'rift=hollow-stalker&guardian': 'Hollow Stalker',
        'rift=beast-warren&guardian': 'Warren Alpha',
        'rift=engine-echo&guardian': 'Engine-Echo',
        'rift=hollow-name&guardian': 'The Hollowed Name',
        'rift=mirror-shard&guardian': 'Mirror-Shard Warden',
        'rift=gate-heir&guardian': 'Hollow Gate Heir',
    },
    Catacombs: {
        'catacombs=1': 'Gallery', 'catacombs=3': 'Charnel', 'catacombs=3&keeper': 'Charnel · Shrine Keeper',
        ...Object.fromEntries(leadersByTier.flatMap((tier, i) => tier.map(([id, name]) =>
            ['catacombs=' + [2, 3, 5][i] + '&boss' + (id === 'doorless-king' ? '' : '=' + id), name]))),
    },
};

// Both bookmarks and menu choices select a known room. Build frame URLs
// once from the tour catalogue so only its destinations can be loaded.
const destinations = Object.values(stops).flatMap(group =>
    Object.keys(group).map(path => ({ path, src: './expedition.html?' + path })));
const findRoom = (path: string) => destinations.find(room => room.path === path);

export function Tour() {
    const [stop, setStop] = useState(() => findRoom(location.hash.slice(1)) ?? destinations[0]!);
    const [reset, setReset] = useState(0);
    return <div className="tour">
        <header>
            <b>Shinobi Journey</b><small>Tap a floor to walk · Preview only · No fees or rewards</small>
            <select aria-label="Visit an area" value={stop.path} onChange={event => {
                const room = findRoom(event.currentTarget.value);
                if (!room) return;
                setStop(room);
                history.replaceState(null, '', '#' + room.path);
            }}>
                {Object.entries(stops).map(([group, list]) => <optgroup key={group} label={group}>
                    {Object.entries(list).map(([path, label]) => <option key={path} value={path}>{label}</option>)}
                </optgroup>)}
            </select>
            <button type="button" onClick={() => setReset(previous => previous + 1)}>Restart</button>
        </header>
        <iframe key={stop.path + '/' + reset} title="Underground walk-through" src={stop.src} />
    </div>;
}

type Reply = (path: string, body: Record<string, unknown>) => unknown;
function localOnly(reply: Reply) {
    const files = window.fetch.bind(window);
    window.fetch = async (input, init) => {
        const { pathname } = new URL(input instanceof Request ? input.url : String(input), location.href);
        if (!pathname.startsWith('/api/')) return files(input, init);
        if (pathname === '/api/world/sector-layout') return Response.json({ playerGaitsEnabled: false, modelArtBase: null });
        const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const response = reply(pathname, body);
        return response instanceof Response ? response : Response.json(response ?? { ok: true });
    };
}

async function fort() {
    const instance = params.get('layout') || 'test-garrison';
    const order: FieldOrder | undefined = params.has('mission') && params.has('siege') && !params.has('open') ? {
        id: 'preview-order', cycle: 1, kind: Number(params.get('mission')), stage: Number(params.get('stage')),
        route: Number(params.get('route')), steps: 0, alarm: params.has('alerted'),
    } : undefined;
    const site = order && STRONGHOLD_ROOMS[orderObjective(order, instance).room];
    const tile = params.has('at') ? Number(params.get('at')) : site ? strongholdIndex(site.x + 3, site.y + 2)
        : params.has('vault') ? STRONGHOLD_VAULT - 1 - (params.has('rear') ? STRONGHOLD_DIMS.width : 0) : params.has('chart') ? STRONGHOLD_INTEL_TILE + 1 : STRONGHOLD_SPAWN;
    const open = params.has('open');
    let visit: StrongholdVisit = {
        id: 'walkthrough', layoutVersion: 1, sector: Number(params.get('sector') ?? 12), tile,
        version: 0, steps: 0, order, threat: Number(params.get('threat')), visited: [tile],
        siege: params.has('siege') ? { instance, attacker: 'Frostfang Village', target: 3,
            count: open ? 3 : 0, cycle: 1, until: open ? Date.now() + ANBU_WINDOW_MS : 0, endsAt: Date.now() + 2 * ANBU_WINDOW_MS } : undefined,
    };
    if (params.has('chart')) {
        visit.visited = buildStrongholdTiles(visit.sector, visit.siege?.instance)
            .flatMap((t, i) => t.kind === 'empty' && !t.solid ? [i] : []);
    }
    localOnly((_, body) => {
        if (body.action === 'stronghold-state' && params.has('offline')) throw new TypeError('Connection interrupted');
        if (body.action === 'stronghold-step' && !params.has('denyStep')) visit = advanceStronghold(visit, Number(body.tile)) ?? visit;
        if (body.action === 'stronghold-order' && visit.order && body.id === visit.order.id && body.version === visit.version) {
            const active = visit.order;
            const correct = active.stage !== 1 || body.mark === orderObjective(active, instance).original;
            visit = { ...visit, version: visit.version + 1, order: body.abandon || active.stage === 2 ? undefined :
                { ...active, alarm: !correct, stage: correct ? active.stage + 1 : 0 } };
        }
        return { ok: true, visit, peers: [] };
    });
    await import('../../scripts/fixtures/stronghold-qa');
}

const secrets = {
    trail: [true, 'kilnPhase'], water: ['shrine', 'tidePhase'], wind: ['monastery', 'galePhase'],
    earth: ['vault', 'vaultPhase'], lightning: ['temple', 'stormPhase'],
} as const;

async function dungeon() {
    const [room, phase] = secrets[params.get('seat') as keyof typeof secrets] ?? secrets.trail;
    const secret = params.has('secret');
    const floor = elementalDungeonFloor('2'.repeat(32), 2, secret, 2, secret && room);
    const hidden = floor.temple ?? floor.vault ?? floor.monastery ?? floor.shrine ?? floor.forge;
    const site = params.get('site');
    const sanctumOpen = site === 'sanctum';
    const anchor = site === 'card' || site === 'beast' || site === 'side' || site === 'sanctum'
        ? floor.rooms[site].anchor + (params.has('rear') ? -floor.width : params.has('far') ? -4 : -1) : floor.spawn;
    let position = hidden?.anchor ?? anchor;
    let ward = false;
    const steps = new Set([position]);
    localOnly((path, body) => {
        if (path !== '/api/dungeon/step') return;
        if (body.action === 'ward' && site === 'side') ward = true;
        if (body.from === position && typeof body.to === 'number' && elementalFloorWalkable(floor, body.to, sanctumOpen)) {
            position = body.to;
            steps.add(position);
        }
        return { ok: true, pattern: 2, position, ward, sanctumOpen, floorVersion: 2, shortcut: secret, [phase]: secret ? 1 : 0,
            visited: floor.tiles.map((_, i) => steps.has(i) ? '1' : '0').join('') };
    });
    await import('../../src/index.css');
    await import('./underground');
}

async function catacombs() {
    const seed = 'gallery-walkthrough';
    const floor = Math.min(CATACOMBS_FLOOR_DEPTH, Math.max(1, Number(params.get('catacombs')) || 1));
    const board = catacombsBoard(seed, floor);
    const { width, tiles } = board;
    const tier = floor === 5 ? leadersByTier[2] : floor > 2 ? leadersByTier[1] : leadersByTier[0];
    const selected = tier.find(([id]) => id === params.get('boss')) ?? (floor === 5 ? tier[2] : tier[0]);
    const leaders = [selected, ...tier.filter(item => item !== selected)];
    const marks = catacombsBossTiles(board, CATACOMBS_BOSSES_PER_FLOOR);
    const bosses: CatacombsRunView['bosses'] = {};
    marks.forEach((tile, i) => {
        const [bossId, name] = leaders[i]!;
        bosses[bossId] = { bossId, name, floor, tile, call: null, defeated: false };
    });
    const layout = catacombsFloorFromBoard(board, floor);
    const cipher = params.has('readings') ? stairCipher(seed, floor, floor === 1 ? layout.downs : layout.ups) : null;
    const keeper = params.has('keeper') ? layout.keepers?.[0] ?? -1 : -1;
    const center = cipher?.clues[1]?.tile ?? (keeper >= 0 ? keeper : params.has('boss') ? marks[0]! : board.playerY * width + board.playerX);
    const sides = [width + 1, width, 1 - width, -1, 1, -width].map(d => center + d)
        .filter(t => tiles[t]?.roomId === tiles[center]!.roomId && tiles[t]?.terrain !== 'wall' && !marks.includes(t));
    const player = cipher ? sides.find(t => Math.abs(t - center) === 1 || Math.abs(t - center) === width)!
        : keeper >= 0 || params.has('boss') ? sides[0]! : center;
    const mate = floor === 1 ? player : sides.find(i => i !== player)!;
    const you = { slug: 'gallery-scout', floor, x: player % width, y: Math.floor(player / width),
        stepVersion: 0, hp: 1000, fightRunId: null, knockedOutUntil: null };
    // A short, visible stretch of road for checking the normal patrol clock
    // in both directions. No changes to generated routes outside this fixture.
    const mobs = catacombsMobs(seed, floor);
    const look = params.get('patrol');
    if (floor === 3 && look && Object.hasOwn(CATACOMBS_MOB_LOOKS, look)) {
        const kind = CATACOMBS_MOB_LOOKS[look]!.kind;
        const mob = mobs.find(item => item.kind === kind);
        const path = [-width - 2, -2 * width - 2, -2 * width - 1, -2 * width, -2 * width + 1].map(d => center + d);
        if (mob && path.every(i => tiles[i]?.terrain !== 'wall' && tiles[i]?.roomId === tiles[center]!.roomId)) {
            Object.assign(mob, { look, path, phase: 0 });
        }
    }
    const now = Date.now();
    const run: CatacombsRunView = {
        id: 'gallery', seed, floorDepth: CATACOMBS_FLOOR_DEPTH, now, startedAt: now, endsAt: now + CATACOMBS_RUN_MS, status: 'active',
        members: [{ ...you, displayName: 'Scout', left: false }, { slug: 'yuri', displayName: 'Yuri', hp: 900, floor,
            x: mate % width, y: Math.floor(mate / width), left: false, starterWorldModel: 'starter-two' },
            ...(floor === 1 ? [{ slug: 'sora', displayName: 'Sora', hp: 930, floor, x: you.x, y: you.y, left: false }] : [])],
        mobs: cipher ? [] : mobs.map(mob => ({ ...mob, by: null, tile: null })),
        bosses, you, visited: { [floor]: catacombsMarkVisited(undefined, tiles.length, player) },
    };
    for (const clue of cipher?.clues.slice(0, Number(params.get('readings'))) ?? [])
        run.visited[floor] = catacombsMarkVisited(run.visited[floor], tiles.length, clue.tile);
    localOnly((path, body) => {
        if (path.endsWith('/party')) return { entry: { activeRunId: run.id, slug: you.slug, level: 100,
            minLevel: 50, eligible: true, clan: 'Gallery', runsToday: 1, runsPerDay: 2 }, party: null, invitations: [] };
        run.now = Date.now();
        if (path.endsWith('/step')) {
            if (params.has('denyStep')) return Response.json({ errorCode: 'stale-origin', error: 'Step refused', position: you }, { status: 409 });
            const x = Number(body.toX), y = Number(body.toY);
            const i = y * width + x;
            if (Math.abs(x - you.x) + Math.abs(y - you.y) === 1 && tiles[i] && tiles[i].terrain !== 'wall') {
                Object.assign(you, { x, y, stepVersion: you.stepVersion + 1 });
                Object.assign(run.members[0]!, you);
                run.visited[floor] = catacombsMarkVisited(run.visited[floor], tiles.length, i);
            }
            return { position: you };
        }
        return { run };
    });
    const [{ CatacombsScreen }] = await Promise.all([import('../../src/features/catacombs/CatacombsScreen'), import('../../src/index.css')]);
    const character = { name: you.slug, level: 100, hp: 1000, maxHp: 1000, chakra: 100, maxChakra: 100,
        starterWorldModel: params.get('starter') === 'two' ? 'starter-two' : 'starter-one',
        avatarImage: '/starter-avatar-one.webp', stats: {}, equipment: {}, jutsu: [], pets: [], inventory: [] } as unknown as Character;
    createRoot(root).render(<div className="walkthrough"><CatacombsScreen character={character} onExit={() => location.reload()} /></div>);
}

if (import.meta.env.DEV) {
    // Inside the gallery, start on the room. Full-size headers and actions
    // remain available by scrolling, including on a short phone.
    if (window.parent !== window) {
        const ready = new MutationObserver(() => {
            const scene = document.querySelector('[data-scene]:has(.scene-surface[data-material="slate"])');
            if (!scene) return;
            ready.disconnect();
            requestAnimationFrame(() => {
                const rect = scene.getBoundingClientRect();
                if (rect.bottom > innerHeight) scene.scrollIntoView({ block: 'center' });
            });
        });
        ready.observe(root, { attributes: true, childList: true, subtree: true });
    }
    if (params.has('fort')) void fort();
    else if (params.has('seat')) void dungeon();
    else if (params.has('catacombs')) void catacombs();
    else if (params.has('rift') || params.has('intake') || params.has('landing') || params.has('depth')) {
        localOnly(() => undefined);
        void import('./hollow-gate-consumable');
    } else createRoot(root).render(<Tour />);
}
