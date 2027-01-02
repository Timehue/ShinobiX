import { useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { hollowRiftById } from '../../src/data/hollow-rifts';
import { HollowGateShrineView } from '../../src/features/hollowGate/HollowGateShrineView';
import type { HollowGateEventModal } from '../../src/lib/hollow-gate-tile';
import { hollowGateRunSummary } from '../../src/lib/hollow-gate-summary';
import { useHollowGateAppFlow } from '../../src/lib/hollow-gate-app-flow';
import { generateHollowGateShrineRun } from '../../src/lib/hollow-gate-dungeon';
import { computeHollowGateSight } from '../../src/lib/hollow-gate-visibility';
import type { Character, HollowGateShrineRun } from '../../src/types/character';
import type { HollowGatePetFightRef } from '../../src/components/HollowGatePetFight';
import { isPlayerModel } from '../../src/lib/player-model';
import { useHollowGateWalk } from '../../src/features/hollowGate/use-hollow-gate-walk';
import { findHollowGatePath, markHollowGateSeen, projectHollowGateMove } from '../../src/lib/hollow-gate-path';
import { pursuitForFloor, pursuitTiming } from '../../../shared/hollow-pursuit';
import { placeDeepSites } from '../../../shared/deep-shrine';
import { placeSluices, turnSluices } from '../../../shared/drowned-prison';
import { createHollowGateWanderers, advanceHollowGateWanderers, type HollowGateWandererRole } from '../../../shared/hollow-gate-wanderers';
import '../../src/index.css';

const query = new URLSearchParams(location.search);
const quest = query.has('rift') ? hollowRiftById('rift-' + (query.get('rift') || 'mirror-shard')) : null;
const variant = quest ? { id: quest.id, maxFloor: quest.floors, width: quest.boardWidth, height: quest.boardHeight,
    label: quest.bossName, bossName: quest.bossName, bossAiId: quest.bossAiId } : undefined;
const guardian = !!variant && query.has('guardian');
const generated = !!variant || query.has('intake') || query.has('landing') || query.has('depth');
const depth = guardian ? variant.maxFloor : query.has('landing') ? 5 : Number(query.get('depth') ?? 1);
const initialRun: HollowGateShrineRun = { ...generateHollowGateShrineRun(depth, variant, 'paid-eye-combat',
    false, true, 'auto', undefined, depth > 5 ? { depthCap: Math.ceil(depth / 5) * 5 } : {}), runToken: 'paid-eye-run' };
const initialCharacter = { name: 'RelicDiver', hp: 100, maxHp: 100, pets: [], inventory: [], hollowShards: 100 } as unknown as Character;
if (query.get('starter') === 'two') initialCharacter.starterWorldModel = 'starter-two';
if (query.has('risk')) {
    initialCharacter.ryo = 80_000;
    initialCharacter.hollowShards = 123_456_789;
    initialCharacter.hp = initialCharacter.maxHp = 10_000;
    initialRun.threat = 95;
    initialRun.keys = 12_000;
    initialRun.entryCurrencies = { hollowShards: 123_436_789, ryo: 40_000 };
}
const modelNpc = query.get('modelNpc');
if (modelNpc) {
    const roles: HollowGateWandererRole[] = ['medic', 'wayfarer', 'bandit', 'night-ninja', 'patrol'];
    const role = roles.find(value => value === modelNpc);
    if (!role && modelNpc !== 'keeper' && modelNpc !== 'hound') throw Error('Unknown model fixture NPC');
    // A small visible room isolates the real shrine renderer and selection path.
    initialRun.width = initialRun.height = 7;
    initialRun.playerX = 2; initialRun.playerY = 3;
    initialRun.tiles = Array.from({ length: 49 }, (_, index) => {
        const wall = index % 7 === 0 || index % 7 === 6 || index < 7 || index >= 42;
        return { kind: wall ? 'wall' : 'empty', terrain: wall ? 'wall' : 'room_floor',
            roomId: wall ? null : 0, revealed: true, resolved: false, seen: true };
    });
    initialRun.roomPrefabs = undefined; initialRun.roomThemes = undefined;
    initialRun.wingThemes = undefined; initialRun.sealedWings = [];
    initialRun.arenaFissures = undefined; initialRun.floorFeatures = [];
    const origin = query.has('regroup') ? 38 : 25;
    initialRun.wanderers = role ? [{ role, origin, tile: origin, nodeId: 'floor:1:tile:' + origin,
        village: 'Stormveil Village', hunting: !['medic', 'wayfarer'].includes(role) }] : [];
    if (modelNpc === 'keeper') initialRun.tiles[25].kind = 'npc';
    if (modelNpc === 'hound') initialRun.tiles[25].kind = 'battle';
}
let patrolBoard: Parameters<typeof advanceHollowGateWanderers>[0] | undefined;
const prison = query.has('prison');
if (prison) {
    initialRun.floor = Number(query.get('prison'));
    initialRun.wanderers = [{ role: 'bandit', origin: 25, tile: 25, nodeId: 'floor:1:tile:25', pursuit: 'tide',
        ...pursuitTiming('tide', 4), sluices: { wheels: [24, 37], opened: [], current: 0 } }];
    initialRun.tiles[17].kind = initialRun.floor === 5 ? 'boss' : 'battle';
}
if (generated) {
    const { width, height, tiles, floor, playerX: x, playerY: y } = initialRun;
    const nodes: Record<string, string> = {};
    const walkable = tiles.map((tile, i) => {
        if (tile.kind !== 'empty' && tile.kind !== 'wall') nodes[i] = tile.kind;
        return tile.kind === 'wall' || tile.terrain === 'wall' ? '0' : '1';
    }).join('');
    const board = { width, height, walkable, floor, nodes, spawn: { x, y } };
    const npcs = createHollowGateWanderers(board, 'paid-eye-combat');
    const reserved = new Set(npcs.map(n => n.tile));
    tiles.forEach((tile, i) => { if (tile.secret) reserved.add(i); });
    const sluices = placeSluices(board, reserved);
    const pursuit = pursuitForFloor(floor, variant?.id);
    const region = !variant && !query.has('legacy') && (pursuit === 'vault' || pursuit === 'sound' || pursuit === 'abyss') ? pursuit : undefined;
    if (variant && query.has('patrol')) patrolBoard = board;
    if (region) {
        patrolBoard = board;
        npcs[0]!.device = { region, sites: placeDeepSites(board, reserved, tiles), used: [], remaining: 0 };
    }
    initialRun.wanderers = npcs.map((npc, i) => ({ ...npc, pursuit, ...(pursuit && pursuitTiming(pursuit, 0)),
        sluices: pursuit === 'tide' && i === 0 ? sluices : undefined }));
    const gate = guardian || query.has('landing') ? tiles.findIndex(t => t.kind === 'boss') : sluices.wheels[0];
    const from = [gate + width, gate - width, gate - 1, gate + 1].find(t => walkable[t] === '1' && !reserved.has(t))!;
    const focus = query.get('focus');
    const resident = focus === 'device' ? npcs[0]?.device?.sites[0] : focus ? npcs.find(npc => npc.role === focus)?.tile : undefined;
    const subject = resident ?? (focus ? tiles.findIndex((tile, i) =>
        tile.kind === focus && !reserved.has(i) && !npcs.some(n => n.origin === i)) : -1);
    if (focus === 'passage') {
        // Visit the connected chamber, then walk back out onto the bridge.
        // Its rear wall remains visible behind the returning player.
        const step = query.has('west') ? 1 : width;
        const link = tiles.findIndex((t, i) => t.terrain === 'corridor_floor' &&
            tiles[i + step]?.terrain === 'door' && !reserved.has(i) &&
            (step !== 1 || i % width < width - 1));
        if (link < 0) throw new Error('Fixture needs a connected bridge');
        tiles[y * width + x].revealed = false;
        for (const i of [link + 2 * step, link + step, link]) {
            initialRun.playerX = i % width;
            initialRun.playerY = Math.floor(i / width);
            Object.assign(initialRun, markHollowGateSeen(initialRun));
        }
    } else if (subject >= 0) {
        // Stand near a real generated resident, leaving the encounter and
        // its surroundings intact. Show surprise art only in this preview.
        const place = (focus === 'device' ? [width, -width, 1, -1] : [width + 1, -1, width, 1, -width, width - 1]).map(d => subject + d).find(i =>
            walkable[i] === '1' && tiles[i]?.roomId === tiles[subject]!.roomId && !reserved.has(i));
        if (place !== undefined) {
            initialRun.tiles[y * width + x].revealed = false;
            initialRun.playerX = place % width;
            initialRun.playerY = Math.floor(place / width);
            if (variant && query.has('patrol')) tiles[place]!.revealed = true;
            if (!region && !variant && resident === undefined) tiles[subject]!.revealed = true;
        }
    } else if (guardian) {
        const place = [gate + width + 1, gate + width, gate - 1, gate + 1, from]
            .find(i => walkable[i] === '1' && !reserved.has(i) && tiles[i].roomId === tiles[gate].roomId);
        initialRun.tiles[y * width + x].revealed = false;
        initialRun.playerX = (place ?? from) % width;
        initialRun.playerY = Math.floor((place ?? from) / width);
    } else if (query.has('route')) {
        // Stamp the same memory a player would accumulate on the way here.
        const steps = findHollowGatePath(initialRun, from, new Set(tiles.keys()))!;
        for (const i of [y * width + x, ...steps]) {
            initialRun.playerX = i % width;
            initialRun.playerY = Math.floor(i / width);
            Object.assign(initialRun, markHollowGateSeen(initialRun));
        }
    } else if (!query.has('spawn') && pursuit === 'tide') {
        // This scenario starts at the mechanism. The generator's original
        // spawn has no visited path connecting it to the new starting room.
        initialRun.tiles[y * width + x].revealed = false;
        initialRun.playerX = from % width;
        initialRun.playerY = Math.floor(from / width);
    }
    if (query.has('chart')) initialRun.diviner = true;
    Object.assign(initialRun, markHollowGateSeen(initialRun));
}
const fitted = { assetId: query.get('assetId'), version: query.get('version') };
if (isPlayerModel(fitted)) initialCharacter.playerModel = fitted;
const noop = () => undefined;

// Real shrine and victory flow; the arena result and purchase API are fixtures.
// Like App, the owner survives while either fight unmounts the entire shrine.
export function Fixture() {
    const [run, setRun] = useState<(HollowGateShrineRun & { stepVersion?: number }) | null>(initialRun);
    const [character, setCharacter] = useState(initialCharacter);
    const [fight, setFight] = useState<'pve' | 'pet' | null>(null);
    const [dialog, setDialog] = useState<HollowGateEventModal>(null);
    const [logs, setLogs] = useState<string[]>([]);
    const [receipts, setReceipts] = useState(0);
    const [wins, setWins] = useState(0);
    const savedVersion = useRef(1);
    const current = useRef({ run, character });
    useLayoutEffect(() => { current.current = { run, character }; }, [run, character]);
    const currentScope = () => {
        const live = current.current;
        return live.run ? { run: live.run, playerName: live.character.name } : null;
    };
    const pushLog = (line: string) => setLogs(prev => [...prev, line]);
    const commitCharacter = (next: Character, version: unknown) => {
        if (version === 2) setReceipts(prev => prev + 1);
        if (typeof version !== 'number' || version <= savedVersion.current) return false;
        savedVersion.current = version;
        if (version === 3) setWins(prev => prev + 1);
        setCharacter(next);
        return true;
    };
    const flow = useHollowGateAppFlow({ character, run, sharedImages: {}, commitCharacter,
        captureSessionScope: name => ({ isCurrent: () => current.current.character.name === name }),
        setRun, setEvent: setDialog, setHiddenChamber: noop, setPetFight: noop, setPveFight: noop, setScreen: noop,
        clearRunState: () => setRun(null), clearLog: noop, pushLog, buildRunSummary: () => hollowGateRunSummary(character, run) });
    const step = (dx: number, dy: number) => setRun(prev => {
        if (!prev) return prev;
        const nx = prev.playerX + dx, ny = prev.playerY + dy;
        if (!generated) return { ...prev, playerX: nx, playerY: ny };
        const index = ny * prev.width + nx;
        if (nx < 0 || nx >= prev.width || findHollowGatePath(prev, index)?.length !== 1) return prev;
        const moved = projectHollowGateMove(prev, nx, ny, { blocked: false }, 'walk').run;
        if (patrolBoard && prev.wanderers) {
            const version = (prev.stepVersion ?? 0) + 1;
            return { ...moved, stepVersion: version, wanderers: advanceHollowGateWanderers(patrolBoard, prev.wanderers,
                { x: nx, y: ny }, version, [], { x: prev.playerX, y: prev.playerY }) };
        }
        return { ...moved, wanderers: moved.wanderers?.map(npc => npc.sluices
            ? { ...npc, sluices: turnSluices(npc.sluices, index) } : npc) };
    });
    const walk = useHollowGateWalk({
        active: !!run && !fight && generated, run, blocked: false,
        moveStep: (dx, dy) => {
            if (query.has('denyStep') && !document.body.dataset.deniedStep) {
                document.body.dataset.deniedStep = 'true';
                return;
            }
            step(dx, dy);
        },
    });
    const settle = useRef(noop);
    function enter(mode: 'pve' | 'pet') {
        if (!run) return;
        const gate = { token: run.runToken!, floor: run.floor, nodeId: 'floor:1:ambush:fixture', kind: 'ambush', mode, runId: 'paid-eye-fight' } as HollowGatePetFightRef;
        setRun({ ...run, activeCombat: { ...gate, mode } });
        setFight(mode);
        // A combat component can retain the callback it had when settlement began.
        settle.current = () => {
            // The server charged the Eye before recording the win. Its response
            // may arrive later, after the versioned win already owns the save.
            const winner = { ...initialCharacter, hollowShards: 75, ryo: 12, hollowGateRun: { ...run, diviner: true } };
            const result = { ok: true, won: true, reward: { ryo: 12 }, character: winner, _saveVersion: 3 };
            if (mode === 'pet') flow.onPetBattleEnd(result, gate);
            else if (commitCharacter(winner, result._saveVersion)) flow.onPveBattleEnd(result, gate);
            setFight(null);
        };
    }
    return <main>
        <output hidden data-testid="relic-state">{JSON.stringify({ run, character, receipts, wins, logs,
            sight: run ? computeHollowGateSight(run).size : 0 })}</output>
        {guardian && query.has('clear') && run && !dialog && <button onClick={() =>
            flow.onBattleWin({ isBoss: true, nodeId: 'floor:' + run.floor + ':tile:' + run.tiles.findIndex(t => t.kind === 'boss') })
        }>Resolve guardian victory</button>}
        {!generated && <>
        <button onClick={() => enter('pve')}>Enter PvE fight</button>
        <button onClick={() => enter('pet')}>Enter pet fight</button>
        <button onClick={() => setRun(prev => prev && { ...prev, floor: 2, diviner: false, keys: 7, torch: 9 })}>Descend fixture</button>
        <button onClick={() => setRun(prev => prev && { ...prev, runToken: 'replacement-run', diviner: false })}>Replace run fixture</button>
        <button onClick={() => setCharacter({ ...initialCharacter, name: 'OtherDiver' })}>Switch account fixture</button>
        <button onClick={() => setRun(null)}>Close run fixture</button>
        {modelNpc && <button onClick={() => setRun(previous => previous && { ...previous,
            wanderers: previous.wanderers?.map(npc => ({ ...npc, previousTile: npc.tile, tile: npc.tile === 25 ? 24 : 25 })),
        })}>Advance NPC fixture</button>}
        </>}
        {fight && <section aria-label="Active combat"><p>{fight}</p><button onClick={() => settle.current()}>Win and return</button></section>}
        {!fight && run && <HollowGateShrineView character={character} hollowGateRun={run} hollowGateLog={logs}
            currentConsumableScope={currentScope} sharedImages={{}} hollowGateIntroPage={null} setHollowGateIntroPage={noop}
            hollowGateEvent={dialog} hollowGateHiddenChamber={null} moveHollowGatePlayer={step}
            onTileClick={index => {
                if (generated) return walk.walkTo(index);
                if (modelNpc) document.body.dataset.npcPicked = String(index);
                if (prison && index === 24) {
                    const player = { x: 3, y: 3 };
                    const board = { floor: run.floor, width: 7, height: 7, spawn: { x: 2, y: 3 },
                        walkable: run.tiles.map(t => t.kind === 'wall' ? '0' : '1').join(''), nodes: { 17: 'battle' } };
                    setRun({ ...run, playerX: 3, wanderers: advanceHollowGateWanderers(board, run.wanderers!, player, 5) });
                }
            }}
            walkTarget={walk.walkTarget} setHollowGateRun={setRun} onVersionedCharacter={commitCharacter} pushHollowGateLog={pushLog}
            petEligible={false} exitPending={false} onEmergencyForfeit={noop} onSearchHiddenChamber={noop}
            onTakeHiddenChamberRelic={noop} onCloseHiddenChamber={noop} />}
    </main>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
