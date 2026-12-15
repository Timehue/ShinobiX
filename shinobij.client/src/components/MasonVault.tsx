import { useMemo, useState } from 'react';
import { pressed, shiftStone, stoneVault, vaultRoute, vaultSolved, vaultTrials } from '../../../shared/stone-vault';
import { playGameSfx } from '../lib/game-audio';
import './trial-panels.css';
import './mason-vault.css';

export const masonArt = '/underground/vault-mason-v1.webp';
const directions = ['north', 'east', 'south', 'west'];
const deltas = [-5, 1, 5, -1];
const keys = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'];
const houses = ['sun', 'peak', 'diamond'];
const emblems = ['M24 30a8 8 0 1 0 16 0a8 8 0 1 0 -16 0', 'M21 38L32 20L43 38Z', 'M21 30L32 19L43 30L32 41Z'];

export function MasonSeal({ held }: { held: boolean }) {
    return <svg className="mason-seal" viewBox="0 0 128 64" aria-hidden="true" data-held={held}>
        <defs>
            <linearGradient id="mason-bronze" x2=".65" y2="1">
                <stop stopColor="#fff2ae"/><stop offset=".22" stopColor="#bc8140"/>
                <stop offset=".49" stopColor="#815127"/><stop offset=".7" stopColor="#dc9b4c"/>
                <stop offset="1" stopColor="#684220"/>
            </linearGradient>
            <linearGradient id="mason-slate" x2=".45" y2="1">
                <stop stopColor="#c5af80"/><stop offset=".45" stopColor="#796750"/>
                <stop offset="1" stopColor="#473b31"/>
            </linearGradient>
        </defs>
        <path d="M30 20H98M30 48H98" stroke="#321e0e" strokeWidth="5"/>
        <path d="M30 22H98M30 50H98" stroke="#a98153" strokeWidth="2"/>
        <g stroke="#321e0e" strokeWidth="2">
            <ellipse cx="95" cy="35" rx="31" ry="22" fill="#896136"/>
            <ellipse cx="95" cy="32" rx="29" ry="20" fill="url(#mason-bronze)"/>
            <ellipse cx="95" cy="32" rx="26" ry="18" strokeWidth="1.4" strokeDasharray="1 4" fill="none"/>
            <ellipse cx="95" cy="32" rx="23" ry="16" fill="#58391f"/>
            <path d="M86 32L91 24H99L104 32L99 40H91ZM91 24L84 18M99 24L106 18M86 32H72M104 32H118M91 40L84 46M99 40L106 46" fill="#462b15" stroke="#d69847"/>
            <path d="M90 32L95 27L100 32L95 37Z" stroke="none" fill="#ffe3a0"/>
        </g>
        <g className="mason-stamp" stroke="#2e2115" strokeWidth="2">
            <path d="M11 18L18 10H44L51 18V42L44 49H18L11 42Z" fill="#393329"/>
            <path d="M11 13L18 6H44L51 13V34L44 41H18L11 34Z" fill="url(#mason-slate)"/>
            <path d="M19 37H43L47 33V14M11 22L17 25L20 21M37 6L40 10L37 15" strokeWidth="1" fill="none"/>
            <path d="M14 31V14L19 9H42" stroke="#c3b497" fill="none"/>
            <circle cx="31" cy="23" r="10" fill="#d7a15a"/><circle cx="31" cy="23" r="6" fill="#4b3922"/>
        </g>
    </svg>;
}

export function MasonRecord() {
    return <figure className="abbot-record mason-record">
        <img src={masonArt} alt="A stone tortoise carrying a miniature fortress among the pines on its shell" />
        <figcaption><strong>The Vault Mason</strong>
            The three houses argued over who would hold the mountain pass. When the earth shook, the Mason
            took all three roofs on his back. At dusk you can still hear the supper bells ringing together.</figcaption>
    </figure>;
}

function Carving({ wall, gate, plate, weight, matched, player, marked, link, dir }: {
    wall: boolean; gate: boolean | null; plate: number; weight: number; matched: boolean;
    player: boolean; marked: boolean; link: boolean; dir: number;
}) {
    const symbol = marked ? (weight >= 0 ? weight : plate) : 0;
    return <svg viewBox="0 0 64 64" aria-hidden="true" strokeLinejoin="round">
        {wall && <g stroke="#231c15" strokeWidth="2">
            <path fill="#302d26" d="M0 1H64V63H0Z"/><path fill="#544b3d" d="M1 1H32V24H1ZM32 1H63V24H32ZM1 25H63V46H1ZM1 47H32V62H1ZM32 47H63V62H32Z"/>
            <path stroke="#85755b" d="M3 4H29M35 4H61M3 28H61M3 50H29M35 50H61"/>
            <path stroke="#382e23" d="M29 26L38 31L31 36L34 45"/>
        </g>}
        {gate !== null && <g stroke="#321e12" strokeWidth="2">
            <path fill="#ad683c" d="M1 1H9V63H1ZM55 1H63V63H55Z"/>
            {!gate && <><path stroke="#2a1e15" strokeWidth="9" d="M18 0V64M32 0V64M46 0V64"/>
                <path stroke="#bc7044" strokeWidth="4" d="M18 0V64M32 0V64M46 0V64"/>
                <path fill="#88341e" d="M3 24H61V40H3Z"/></>}
        </g>}
        {plate >= 0 && <g stroke="#392011" strokeWidth="2">
            <path fill={matched ? '#86dec1' : '#efb45c'} d="M4 19L18 5H46L60 19V45L46 59H18L4 45Z"/>
            <circle cx="32" cy="32" r="21" fill="#402919" stroke="#ffe2a0"/>
            <path fill="#ffda8c" stroke="none" d={emblems[marked ? plate : 0]}/>
        </g>}
        {weight >= 0 && <g className="mason-block" stroke="#201d18" strokeWidth="2.5">
            <path fill="#363a37" d="M9 17L16 9H48L55 17V48L47 55H17L9 48Z"/>
            <path fill={matched ? '#267262' : '#59656b'} d="M10 15L17 8H47L54 15V41L47 48H17L10 41Z"/>
            <path fill="none" stroke="#c9cab1" d="M13 31V16L18 11H44M52 23V40L46 45H39"/>
            <path fill="#fff2cf" d={emblems[symbol]}/>
            {matched && <path stroke="#b8ffe2" fill="none" strokeWidth="4" d="M39 46L46 53L59 38"/>}
        </g>}
        {player && <g stroke="#201714" strokeWidth="2.5">
            <ellipse fill="#2b2319" opacity=".6" cx="32" cy="51" rx="20" ry="6"/>
            <path fill="#202e33" d="M21 28H43L49 49L34 54L15 49Z"/>
            <path fill="#b7391d" d="M20 34H42L57 24L54 36L40 40H20Z"/>
            <path fill="#edc283" d="M7 25L31 7L57 25L32 32Z"/>
            <path stroke="#9d6b32" d="M31 10L22 28M32 10L42 28"/>
        </g>}
        {dir >= 0 && weight < 0 && plate < 0 && gate === null &&
            <path transform={'rotate(' + dir * 90 + ' 32 32)'} d="M22 35L32 25L42 35" fill="none" stroke="#ffe9b3" strokeWidth="4"/>}
        {(link || gate !== null) && <g stroke="#38170d" strokeWidth="2">
            <circle cx="11" cy="11" r="9" fill="#aa381e"/><path stroke="#fff2cb" d="M7 16V6M11 16V6M15 16V6"/>
        </g>}
        {plate >= 0 && !matched && (player || weight >= 0) && <g transform="translate(32 33) scale(.64)">
            <circle cx="32" cy="30" r="16" fill="#382411" stroke="#f0ae53" strokeWidth="3"/>
            <path d={emblems[marked ? plate : 0]} fill="#ffdc94"/>
        </g>}
    </svg>;
}

export function MasonVault({ token, phase, onClose, onSubmit }: {
    token: string; phase: number; onClose: () => void; onSubmit: (turns: number[]) => Promise<string | undefined>;
}) {
    const board = useMemo(() => phase < vaultTrials.length ? stoneVault(token, phase) : null, [token, phase]);
    const [steps, setSteps] = useState<number[]>([]);
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState('');
    if (!board) return <section className="gale-panel mason-panel">
        <p role="status">Expedition journal · Illustration unlocked</p><MasonRecord/>
        <p>The Mason’s warning · When the Warden sheds its plates and gathers a quake, stun it or strike hard before its next turn. Attack again while it staggers.</p>
        <footer><button onClick={onClose}>Return to fortress</button></footer>
    </section>;
    const state = steps.reduce((s, to) => shiftStone(board, s, to)!, board.start);
    const held = board.plates.map((_, i) => pressed(board, state, i));
    const done = vaultSolved(board, state);
    const gated = board.gate >= 0;
    const locked = busy || done || steps.length >= 256;
    const describe = (tile: number) => (state.stones.includes(tile) ? 'Push ' : 'Walk ') + directions[deltas.indexOf(tile - state.at)];
    const move = (tile: number) => {
        if (locked) return;
        const next = shiftStone(board, state, tile);
        if (!next) {
            setNote('Blocked. Leave a free space behind the stone and push from the opposite side.');
            return;
        }
        let feedback = '';
        if (next.stones !== state.stones) {
            const changed = held.some((p, i) => pressed(board, next, i) !== p);
            playGameSfx(changed ? 'chapter-seal' : 'evade', { gain: .4, playbackRate: changed ? .78 : .53 });
            if (!vaultRoute(board, next)) feedback = 'A stone is trapped. Undo to recover it.';
            else if (gated && held[0] !== pressed(board, next, 0)) feedback = held[0] ? 'The gate drops.' : 'The gate rises. Keep the striped plate held.';
            else if (board.marked && next.stones.some((s, i) => board.plates.includes(s) && s !== board.plates[i])) feedback = 'Wrong carving. Match the shape on each stone to its plate.';
        }
        setSteps([...steps, tile]);
        setNote(feedback);
    };
    const hint = () => {
        const path = vaultRoute(board, state);
        setNote(path && path.length + steps.length <= 256 ? describe(path[0]!) + ' next.' : 'No route remains. Undo a push or reset this room.');
    };
    const submit = async () => {
        setBusy(true);
        try { setNote(await onSubmit(steps) ?? ''); } finally { setBusy(false); }
    };
    return <section className="gale-panel mason-panel" aria-label="Fortress plates" onKeyDown={e => {
        const delta = deltas[keys.indexOf(e.key)];
        if (delta && !e.altKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); move(state.at + delta); }
    }}>
        <header>{phase > 0 && <img src={masonArt} alt="" />}
            <small>{phase ? 'Vault Mason · Trial ' + phase + ' / 3' : 'Earth · Gate Hall'}</small>
            <h3>{vaultTrials[phase]}</h3>
        </header>
        <p>{[
            'Push the stone onto the bronze plate. Tap a gold edge or use the arrow keys. Stand behind the stone to push.',
            'Hold both plates at once. Leave room to get behind the second stone. You can push but never pull.',
            'Push a stone onto the striped plate to lift the gate. Send the other stone through.',
            'Match sun, peak and diamond to their plates. Keep the sun on the striped plate to hold the gate open.',
        ][phase]}</p>
        <div className="mason-grid" role="group" tabIndex={0} aria-label="Stone vault, five rows of five. Use the arrow keys.">
            {Array.from({ length: 25 }, (_, tile) => {
                const wall = board.walls.includes(tile), player = tile === state.at;
                const weight = state.stones.indexOf(tile), plate = board.plates.indexOf(tile);
                const gate = board.gate === tile ? !!held[0] : null;
                const link = gated && plate === 0;
                const matched = !!held[plate];
                const open = !!shiftStone(board, state, tile);
                return <button type="button" key={tile} data-slab={tile} data-open={open} data-held={matched}
                    disabled={!open || locked} tabIndex={-1} onClick={event => {
                        event.currentTarget.parentElement?.focus({ preventScroll: true });
                        move(tile);
                    }}
                    aria-label={['Row ' + (1 + Math.floor(tile / 5)) + ' column ' + (tile % 5 + 1), player && 'You', wall && 'Wall',
                        gate !== null && (gate ? 'Open gate' : 'Closed gate'), link && 'Gate switch',
                        weight >= 0 && (board.marked ? houses[weight] + ' stone' : 'stone'),
                        plate >= 0 && (board.marked ? houses[plate] + ' plate' : 'plate'), matched && 'held', open && describe(tile)].filter(Boolean).join(', ')}>
                    <Carving {...{ wall, gate, plate, weight, player, matched, link }} marked={board.marked} dir={open ? deltas.indexOf(tile - state.at) : -1}/>
                </button>;
            })}
        </div>
        <div className="gale-count" aria-live="polite">
            <strong>Plates {held.filter(Boolean).length} / {held.length}</strong>
            <span>{done ? 'All plates held' : gated ? (held[0] ? 'Gate open' : 'Gate closed') : 'Moves ' + steps.length}</span>
            <span className="gale-reader">Row {Math.floor(state.at / 5) + 1} column {state.at % 5 + 1}. {deltas.map(d => state.at + d).filter(t => shiftStone(board, state, t)).map(describe).join(', ')}</span>
        </div>
        <p role="status">{note || (done ? 'The foundations settle into place.' : locked ? 'Move limit reached. Undo or reset.' : 'A gold edge marks your next moves.')}</p>
        <footer>
            <button onClick={onClose}>Leave</button>
            <button disabled={busy || !steps.length} onClick={() => { setSteps([]); setNote(''); }}>Reset</button>
            <button disabled={busy || !steps.length} onClick={() => { setSteps(steps.slice(0, -1)); setNote(''); }}>Undo</button>
            {done ? <button disabled={busy} className="gale-main" onClick={submit}>{phase ? 'Seal chamber' : 'Open passage'}</button>
                : <button disabled={busy} onClick={hint}>Hint</button>}
        </footer>
    </section>;
}
