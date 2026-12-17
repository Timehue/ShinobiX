import { randomBytes } from 'node:crypto';
import { before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { generateSeededHollowGateBoard } from '../../shared/hollow-gate-seeded-floor.js';
import type { HollowGateGeneratedFloor } from '../../shared/hollow-gate-board.js';
import { hollowGateSeededFloor } from './_seeded-floor.js';
import { validateHollowGateFloorManifest } from './_floor-manifest.js';
import type { HollowGateRunToken } from './_run-token.js';

// A new Hollow Gate floor is sealed from the board the run's seed draws, not
// from the client's. Before this, floor-seal sealed whatever legal-looking
// board the client posted, so a forged client could put the stairs three
// steps from the spawn and the chests beside it on every floor.

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = randomBytes(32).toString('hex');

type Handler = (req: never, res: never) => Promise<unknown>;
let kv: typeof import('../_storage.js').kv;
let issuePlayerToken: typeof import('../_auth.js').issuePlayerToken;
let floorSeal: Handler;

const PLAYER = 'seededdiver';
const TOKEN = 'seededdivertoken1';
const KEY = `hg-run:${PLAYER}:${TOKEN}`;
const DIMS = { width: 31, height: 21 };

before(async () => {
    ({ kv } = await import('../_storage.js'));
    ({ issuePlayerToken } = await import('../_auth.js'));
    floorSeal = (await import('./floor-seal.js')).default as unknown as Handler;
});

beforeEach(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
});

function runToken(overrides: Partial<HollowGateRunToken> = {}): HollowGateRunToken {
    return {
        playerName: PLAYER, mintedAt: Date.now(), floorDepth: 5, currentFloor: 1, seed: 'seeded-floor-seed',
        entryCurrencies: {}, offeredAugmentIds: ['keen-edge'], chosenAugmentId: 'keen-edge', dailyRunOrdinal: 1,
        floorWidth: 31, floorHeight: 21, ...overrides,
    };
}

async function seal(board: Pick<HollowGateGeneratedFloor, 'width' | 'height' | 'playerX' | 'playerY' | 'tiles'>) {
    const reply: { status: number; body: Record<string, any> } = { status: 200, body: {} };
    const res = {
        setHeader: () => res,
        status: (status: number) => { reply.status = status; return res; },
        json: (data: Record<string, any>) => { reply.body = data; return res; },
        end: () => res,
    };
    await floorSeal({
        method: 'POST', query: {},
        body: { playerName: PLAYER, token: TOKEN, floor: 1, width: board.width, height: board.height, playerX: board.playerX, playerY: board.playerY,
            tiles: board.tiles.map((tile) => ({ kind: tile.kind, terrain: tile.terrain, roomId: tile.roomId })) },
        headers: { 'x-player-name': PLAYER, 'x-player-token': issuePlayerToken(PLAYER)! },
        socket: { remoteAddress: '127.0.0.1' },
    } as never, res as never);
    return reply;
}

const seeded = (seed = 'seeded-floor-seed', floor = 1) => generateSeededHollowGateBoard(floor, floor >= 5, DIMS, seed, false, true, 'auto');

/** The seeded floor with its stairs moved next to the spawn: every count and
 *  connectivity check floor-seal ran before still passes. */
function forgedShortcut(board: HollowGateGeneratedFloor): HollowGateGeneratedFloor {
    const tiles = board.tiles.map((tile) => ({ ...tile }));
    const stairs = tiles.findIndex((tile) => tile.kind === 'descend');
    const { width, playerX: x, playerY: y } = board;
    const near = [[3, 0], [-3, 0], [0, 3], [0, -3], [2, 1], [1, 2], [-2, 1], [-1, 2], [2, -1], [1, -2], [-2, -1], [-1, -2]]
        .map(([dx, dy]) => (y + dy) * width + x + dx)
        .find((index) => tiles[index]?.kind === 'empty' && tiles[index]?.terrain !== 'wall');
    assert.ok(stairs >= 0 && near != null, 'the fixture finds a tile three steps from the spawn');
    tiles[stairs] = { ...tiles[stairs], kind: 'empty' };
    tiles[near!] = { ...tiles[near!], kind: 'descend' };
    return { ...board, tiles };
}

test('the seeded floor is recognised; a forged, other-seed or resized one is not', () => {
    const run = runToken();
    const board = seeded();
    assert.deepEqual(hollowGateSeededFloor(run, 1, board)?.tiles, board.tiles);

    const forged = forgedShortcut(board);
    const looksLegal = validateHollowGateFloorManifest({ floor: 1, finalFloor: false, width: forged.width, height: forged.height,
        playerX: forged.playerX, playerY: forged.playerY, tiles: forged.tiles });
    assert.equal(looksLegal.ok, true, 'the structural checks alone accept the forged board');
    assert.equal(hollowGateSeededFloor(run, 1, forged), null);

    // The manifest only caps traps, so a board with its traps blanked out
    // passes the structural checks; the seed comparison is what refuses it.
    const trapless = { ...board, tiles: board.tiles.map(tile => tile.kind === 'trap' ? { ...tile, kind: 'empty' as const } : tile) };
    assert.ok(board.tiles.some(tile => tile.kind === 'trap'), 'the seeded floor has traps to remove');
    assert.equal(hollowGateSeededFloor(run, 1, trapless), null, 'a floor with its traps removed');

    assert.equal(hollowGateSeededFloor(run, 1, seeded('another-seed')), null, 'another run\'s floor');
    assert.equal(hollowGateSeededFloor(run, 1, { ...board, playerX: board.playerX + 1 }), null, 'a moved spawn');
    assert.equal(hollowGateSeededFloor(run, 2, board), null, 'another floor of the same run');
    assert.equal(hollowGateSeededFloor(runToken({ seed: '' }), 1, board), null, 'a run with no seed');
});

test('a floor drawn by an earlier generation of the same seed is still recognised', () => {
    const run = runToken();
    const legacyBsp = generateSeededHollowGateBoard(1, false, DIMS, run.seed, false, false, 'bsp');
    assert.deepEqual(hollowGateSeededFloor(run, 1, legacyBsp)?.tiles, legacyBsp.tiles);
    const legacyPacing = generateSeededHollowGateBoard(1, false, DIMS, run.seed, true, true, 'auto');
    assert.deepEqual(hollowGateSeededFloor(run, 1, legacyPacing)?.tiles, legacyPacing.tiles);
});

test('a run minted before its board size was recorded uses the posted size', () => {
    const run = runToken({ floorWidth: undefined, floorHeight: undefined });
    const small = generateSeededHollowGateBoard(1, false, { width: 19, height: 15 }, run.seed, false, true, 'auto');
    assert.deepEqual(hollowGateSeededFloor(run, 1, small)?.tiles, small.tiles);
    assert.equal(hollowGateSeededFloor(run, 1, { ...small, width: 99 }), null, 'out of the shrine\'s bounds');
});

test('floor-seal refuses a forged floor and seals nothing', async () => {
    await kv.set(KEY, runToken());
    const refused = await seal(forgedShortcut(seeded()));
    assert.equal(refused.status, 409, JSON.stringify(refused.body));
    assert.match(String(refused.body.error), /seed/);
    const run = (await kv.get<HollowGateRunToken>(KEY))!;
    assert.equal(run.floorManifests?.['1'], undefined);
    assert.equal(run.position, undefined);
});

test('floor-seal seals the seeded floor, and a reseal still matches it', async () => {
    await kv.set(KEY, runToken());
    const board = seeded();
    const sealed = await seal(board);
    assert.equal(sealed.status, 200, JSON.stringify(sealed.body));
    const run = (await kv.get<HollowGateRunToken>(KEY))!;
    const manifest = run.floorManifests!['1'];
    assert.deepEqual(manifest.spawn, { x: board.playerX, y: board.playerY });
    assert.equal(Object.values(manifest.nodes).filter((kind) => kind === 'descend').length, 1);
    const stairs = board.tiles.findIndex((tile) => tile.kind === 'descend');
    assert.equal(manifest.nodes[String(stairs)], 'descend', 'the stairs are where the seed put them');
    const again = await seal(board);
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal(again.body.alreadyReported, true);
});

test('a floor sealed before this check keeps resealing from its manifest', async () => {
    // An in-flight run whose floor was sealed from a client board: its
    // manifest is the authority, so the run keeps working after the deploy.
    const board = forgedShortcut(seeded());
    const legacy = validateHollowGateFloorManifest({ floor: 1, finalFloor: false, width: board.width, height: board.height,
        playerX: board.playerX, playerY: board.playerY, tiles: board.tiles });
    assert.ok(legacy.ok);
    await kv.set(KEY, runToken({ floorManifests: { '1': legacy.manifest }, position: legacy.manifest.spawn }));
    const resealed = await seal(board);
    assert.equal(resealed.status, 200, JSON.stringify(resealed.body));
    assert.equal(resealed.body.alreadyReported, true);
});
