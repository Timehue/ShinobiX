import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { StormTemple } from '../../src/components/StormTemple';
import { FurnaceCircuit } from '../../src/components/FurnaceCircuit';
import { validFurnaceTurns } from '../../../shared/fox-furnace';
import { BellShrine } from '../../src/components/BellShrine';
import { validCrossing } from '../../../shared/bell-shrine';
import { GaleMonastery } from '../../src/components/GaleMonastery';
import { validAscent } from '../../../shared/gale-monastery';
import { MasonVault } from '../../src/components/MasonVault';
import { validVault } from '../../../shared/stone-vault';
import { SealRelay } from '../../src/components/SealRelay';
import { UndergroundAtmosphere } from '../../src/components/UndergroundAtmosphere';
import { elementalDungeonFloor, elementalFloorTiles } from '../../../shared/elemental-dungeon-floor';
import { DUNGEON_ELEMENTS, type DungeonElement } from '../../../shared/elemental-dungeons';
import { validStorm } from '../../../shared/storm-temple';
import type { Character } from '../../src/types/character';

export function Workshop() {
    const [seed, setSeed] = useState('ember-pass');
    const [element, setElement] = useState<DungeonElement>('Fire');
    const [open, setOpen] = useState(false);
    const [cleared, setCleared] = useState(false);
    const [edits, setEdits] = useState<number[]>([]);
    const floor = elementalDungeonFloor(seed, 2, open, undefined, open && (element === 'Lightning' ? 'temple' : element === 'Earth' ? 'vault' : element === 'Wind' ? 'monastery' : element === 'Water' ? 'shrine' : element === 'Fire'));
    const tiles = elementalFloorTiles(floor, cleared);
    const accessible = tiles.map((t, i) => (t.kind === 'floor') !== edits.includes(i));
    const marks = new Map(Object.entries(floor.rooms).map(([name, room]) => [room.anchor, name === 'side' ? 'W' : name[0].toUpperCase()]));
    if (floor.forge) marks.set(floor.forge.anchor, 'K');
    if (floor.shrine) marks.set(floor.shrine.anchor, 'H');
    if (floor.monastery) marks.set(floor.monastery.anchor, 'A');
    if (floor.vault) marks.set(floor.vault.anchor, 'M');
    if (floor.temple) marks.set(floor.temple.anchor, 'L');
    const seen = new Set([floor.spawn]);
    for (const i of seen) for (const j of [i - 1, i + 1, i - floor.width, i + floor.width]) {
        if (accessible[j] && Math.abs(i % floor.width - j % floor.width) <= 1) seen.add(j);
    }
    const broken = Object.entries(floor.rooms).filter(([name, r]) => seen.has(r.anchor) !== (name !== 'sanctum' || cleared));
    if (floor.forge && !seen.has(floor.forge.anchor)) broken.push(['forge', floor.forge]);
    if (floor.shrine && !seen.has(floor.shrine.anchor)) broken.push(['shrine', floor.shrine]);
    if (floor.monastery && !seen.has(floor.monastery.anchor)) broken.push(['monastery', floor.monastery]);
    if (floor.vault && !seen.has(floor.vault.anchor)) broken.push(['vault', floor.vault]);
    if (floor.temple && !seen.has(floor.temple.anchor)) broken.push(['temple', floor.temple]);
    const reset = () => { setEdits([]); setOpen(false); setCleared(false); };
    return <main>
        <section><h1>Underground workshop</h1>
            <label>Seed <input size={14} value={seed} onChange={e => { reset(); setSeed(e.target.value); }}/></label>
            <label>Nature <select value={element} onChange={e => { reset(); setElement(e.target.value as DungeonElement); }}>
                {DUNGEON_ELEMENTS.map(el => <option key={el}>{el}</option>)}</select></label>
            <div><label><input type="checkbox" checked={cleared} onChange={() => setCleared(!cleared)}/> Guardians defeated</label>
            <label><input type="checkbox" checked={open} onChange={() => setOpen(!open)}/> Shortcut open</label></div>
            <div className="board" style={{gridTemplateColumns: 'repeat(' + floor.width + ', 1fr)'}}>
                {accessible.map((walk, i) => <button key={i} aria-label={'Tile ' + i} disabled={marks.has(i) || i === floor.spawn}
                    data-open={walk} data-mark={marks.has(i)}
                    onClick={() => setEdits(edits.includes(i) ? edits.filter(t => t !== i) : [...edits, i])}>{marks.get(i)}</button>)}
            </div>
            <output>{broken.length ? 'Check access · ' + broken.map(([name]) => name).join(', ') : 'Routes valid'} · {seen.size} reachable tiles</output>
            <p>G Gate · W Ward · C Card · B Beast · S Sanctum{floor.forge && ' · K Keeper'}{floor.shrine && ' · H Heron'}{floor.monastery && ' · A Abbot'}{floor.vault && ' · M Mason'}{floor.temple && ' · L Lynx'}</p>
            <p>Click tiles to cut or close passages. Changes stay in this preview.</p>
            <button onClick={reset}>Restore seed</button>{' '}
            <button onClick={() => navigator.clipboard.writeText(JSON.stringify({ seed, element, open, cleared, edits }))}>Copy layout</button>
        </section>
        {open ? <section><h1>Passage open</h1><button onClick={() => setOpen(false)}>Try again</button></section> :
            element === 'Fire' ? <FurnaceCircuit key={seed} token={seed} phase={0} onClose={reset}
                onSubmit={async turns => { setOpen(validFurnaceTurns(seed, 0, turns)); return undefined; }} /> :
            element === 'Water' ? <BellShrine key={seed} token={seed} phase={0} onClose={reset}
                onSubmit={async turns => { setOpen(validCrossing(seed, 0, turns)); return undefined; }} /> :
            element === 'Earth' ? <MasonVault key={seed} token={seed} phase={0} onClose={reset}
                onSubmit={async turns => { setOpen(validVault(seed, 0, turns)); return undefined; }} /> :
            element === 'Wind' ? <GaleMonastery key={seed} token={seed} phase={0} onClose={reset}
                onSubmit={async turns => { setOpen(validAscent(seed, 0, turns)); return undefined; }} /> :
            <StormTemple key={seed} token={seed} phase={0} onClose={reset}
                onSubmit={async turns => { setOpen(validStorm(seed, 0, turns)); return undefined; }} />}
    </main>;
}

export function LightStudy() {
    const themes = [...DUNGEON_ELEMENTS, 'Crypt', 'Rift', 'Catacombs', 'Siege', 'Breach'] as const;
    const rooms = { Crypt: 'crypt-kennels-hall-v1', Rift: 'crypt-rift-hall-v1', Catacombs: 'catacombs-deep-hall-v1',
        Siege: 'fortress-room-entry-hall-north-v3', Breach: 'fortress-room-entry-hall-north-v3' };
    const tiles = Array.from({ length: 75 }, (_, i) => ({ kind: i === 33 ? 'exit' : i === 41 ? 'descend' : 'floor' }));
    const visible = new Set(tiles.map((_, i) => i));
    return <main className="light-study">{themes.map(theme => {
        const art = theme in rooms ? rooms[theme as keyof typeof rooms] : 'relic-' + theme.toLowerCase() + '-gate-v1';
        return <section key={theme}><h2>{theme}</h2>
            <div style={{ position:'relative', width:600, height:200 }}>
                <img alt="" width={600} height={200} src={'/underground/' + art + '.webp'} />
                <UndergroundAtmosphere theme={theme} width={15} tilePx={40} visible={visible} tiles={tiles} player={37} />
            </div></section>;
    })}</main>;
}

if (import.meta.env.DEV) {
    const seat = new URLSearchParams(location.search).get('seat');
    const site = new URLSearchParams(location.search).get('site');
    const root = createRoot(document.getElementById('root')!);
    if (seat === 'lights') root.render(<LightStudy />);
    else if (seat === 'trail' || seat === 'water' || seat === 'wind' || seat === 'earth' || seat === 'lightning') {
        void Promise.all([import('../../src/screens/DungeonMap'), import('../../src/styles/index/28-desktop-scaling.css')]).then(([{ default: DungeonMap }]) => {
            const character = { name: 'scout', starterWorldModel: new URLSearchParams(location.search).get('starter') === 'two' ? 'starter-two' : 'starter-one', activeDungeonRun: { entry: 'key' }, redeemedDungeonRuns: ['first'] } as Character;
            root.render(<div style={{ maxWidth: 900, margin: 'auto', padding: 12 }}><DungeonMap character={character}
                runToken={'2'.repeat(32)} element={seat === 'lightning' ? 'Lightning' : seat === 'earth' ? 'Earth' : seat === 'wind' ? 'Wind' : seat === 'water' ? 'Water' : 'Fire'} target={site === 'beast' || site === 'sanctum' ? site : 'card'} actionLabel={site === 'sanctum' ? 'Enter the Sanctum' : 'Chronicle Seal'} onLeave={() => {}} onArrive={() => { document.body.dataset.arrived = site ?? 'card'; }} /></div>);
        });
    } else root.render(seat === '1' || seat === '2' ?
        <main><SealRelay player={'reader' + seat} token={seat.repeat(32)} activity="dungeon" /></main> : <Workshop/>);
}
