import { useMemo, useState } from 'react';
import { bellShrine, crossing, currentAt, reachedPier, rowBoat, shrineRounds, tideMoves, type TideMove } from '../../../shared/bell-shrine';
import { playGameSfx } from '../lib/game-audio';
import './trial-panels.css';
import './bell-shrine.css';

export const heronArt = '/underground/bell-heron-v1.webp';
export function HeronRecord() {
    return <figure className="heron-record">
        <img src={heronArt} alt="An ivory heron wearing an indigo mantle and a bronze bell" />
        <figcaption><strong>The Bell Heron</strong>When the shrine sank, the ferrymen took its bell ashore.
            Every dawn they found it wet. On the seventh morning they followed a trail of white feathers back to the pier.</figcaption>
    </figure>;
}

const stepKeys: Record<string, TideMove> = { ArrowUp: 'north', ArrowRight: 'east', ArrowDown: 'south', ArrowLeft: 'west' };
const directions = ['↑','→','↓','←'];
const names: Record<string, string> = { '#': 'Rock', H: 'Reef, high water', L: 'Arch, low water', D: 'Pier', S: 'Launch', '.': 'Open water' };

function TileMark({ cell, high, rung }: { cell: string; high: boolean; rung: number }) {
    const direction = currentAt(cell, high);
    if (direction >= 0) return <span className="tide-arrow">{directions[direction]}</span>;
    if (cell === 'D') return <span className="tide-pier">Pier</span>;
    if (cell === 'H' || cell === 'L') return <span className="tide-ford">{cell === 'H' ? 'High' : 'Low'}</span>;
    if (Number(cell)) return <span className="tide-bell" data-rung={rung >= Number(cell)}>
        <svg viewBox="0 0 48 48" aria-hidden="true">
            <path fill="none" stroke="currentColor" strokeWidth="3" d="M20 10a4 4 0 1 1 8 0M18 40h12" />
            <path fill="currentColor" d="M6 36Q11 32 11 21A13 12 0 1 1 37 21Q37 32 42 36Z" />
        </svg><b>{rung >= Number(cell) ? '✓' : cell}</b></span>;
    return null;
}

export function BellShrine({ token, phase, onSubmit, onClose }: {
    token: string; phase: number; onSubmit: (turns: TideMove[]) => Promise<string | undefined>; onClose: () => void;
}) {
    const chart = useMemo(() => phase < shrineRounds ? bellShrine(token, phase) : null, [token, phase]);
    const [turns, setTurns] = useState<TideMove[]>([]);
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState('');
    if (!chart) return <section className="tide-panel">
        <p role="status">Expedition journal · Illustration unlocked</p>
        <HeronRecord /><footer><button onClick={onClose}>Return to shrine</button></footer>
    </section>;
    const boat = turns.reduce((state, move) => rowBoat(chart, state, move)!, chart.start);
    const win = reachedPier(chart, boat);
    const left = (chart.limit || 128) - turns.length;
    const out = left <= 0 && !win;
    const target = boat.rung === chart.bells ? 'Reach the pier' : 'Ring bell ' + (boat.rung + 1) + ' of ' + chart.bells;
    const tide = boat.high ? 'Lower tide' : 'Raise tide';
    const change = (move: TideMove) => {
        if (busy || out || win) return;
        const next = rowBoat(chart, boat, move);
        if (!next) {
            setNotice(move === 'tide' ? 'Leave the reef or arch before changing the tide.' : 'That route is blocked. Follow the arrows or change the tide.');
            return;
        }
        const rang = next.rung > boat.rung;
        setNotice(rang ? 'Bell ' + next.rung + ' rings.' + (chart.surge ? ' The tide reverses!' : '') : '');
        playGameSfx(rang ? 'floodbell' : 'evade', { gain: rang ? .6 : .2, playbackRate: rang ? .88 + next.rung * .12 : .85 });
        setTurns([...turns, move]);
    };
    const hint = () => {
        const path = crossing(chart, boat);
        const first = path?.[0];
        setNotice(!path || !first || path.length > left ? 'No crossing from here in time. Undo a stroke or reset.'
            : first === 'tide' ? tide + ' to reverse the current.' : 'Row ' + first + ' ' + directions[tideMoves.indexOf(first)] + ' toward the next landing.');
    };
    const submit = async () => {
        setBusy(true);
        try { setNotice(await onSubmit(turns) ?? ''); } finally { setBusy(false); }
    };
    return <section className="tide-panel" aria-label="Bell shrine" onKeyDown={e => {
        const move = stepKeys[e.key];
        if (move && !e.altKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); change(move); }
    }}>
        <header>
            {phase > 0 && <img src={heronArt} alt="" />}
            <small>{phase ? 'Bell Heron · Crossing ' + phase + ' / 3' : 'Water · Gate Hall'}</small>
            <h3>{chart.name}</h3>
        </header>
        <p>{!phase ? 'Tap beside the paper boat or use arrow keys. Pass under arches at low tide and over reefs at high tide.'
            : chart.surge ? 'Ring the bells in order. Each bell flips the tide. Reach the pier before the last stroke.'
                : 'Ring both bells in order, then reach the pier. Riding a current costs one stroke.'}
            {' '}Changing the tide reverses the arrows.</p>
        <div className="tide-status" aria-live="polite">
            <strong>{win ? 'Moored' : target}</strong><span>{boat.high ? 'High' : 'Low'} tide{chart.limit ? ' · ' + left + (left === 1 ? ' stroke' : ' strokes') : ''}</span>
            {!win && !out && <span className="tide-reader">Boat row {1 + Math.floor(boat.tile / 5)}, column {1 + boat.tile % 5}.
                Available moves {tideMoves.filter(m => rowBoat(chart, boat, m)).map(m => m === 'tide' ? tide : m).join(', ') || 'none, use Undo'}.</span>}
        </div>
        <div className="tide-pool" data-high={boat.high} role="group" aria-label="Shrine pool" tabIndex={0}>
            {[...chart.cells].map((cell, i) => {
                const here = i === boat.tile;
                const dx = i % 5 - boat.tile % 5, dy = Math.floor(i / 5) - Math.floor(boat.tile / 5);
                const move = Math.abs(dx) + Math.abs(dy) === 1 ? tideMoves[dx ? dx > 0 ? 1 : 3 : dy > 0 ? 2 : 0] : undefined;
                const flow = currentAt(cell, boat.high);
                const label = flow >= 0 ? 'Current ' + tideMoves[flow] : names[cell] ?? ('Bell ' + cell);
                const closed = cell === '#' || cell === (boat.high ? 'L' : 'H');
                const reachable = move && rowBoat(chart, boat, move);
                return <button type="button" key={i} data-step={move} data-rock={cell === '#'} data-closed={closed}
                    data-available={!!reachable && !out} data-goal={cell === (boat.rung === chart.bells ? 'D' : String(boat.rung + 1))}
                    aria-label={(here ? 'Paper boat, ' : move ? 'Row ' + move + ', ' : '') + label + (closed ? ', blocked' : '')}
                    tabIndex={-1} disabled={!move || busy || out || win} onClick={() => move && change(move)}>
                    {here ? <svg className="reed-boat" viewBox="0 0 64 48" aria-hidden="true">
                        <path d="M3 20L22 25L31 5L44 25L61 20L47 40H18Z" fill="#fff0cd" stroke="#251e19" strokeWidth="2"/>
                        <path d="M31 6L32 28L44 25ZM4 21L47 39L60 21L32 28Z" fill="#db623b"/>
                        <path d="M17 39L32 28L47 39Z" fill="#a64229"/>
                    </svg> : <TileMark cell={cell} high={boat.high} rung={boat.rung} />}
                </button>;
            })}
        </div>
        <p role="status">{out ? 'The water stills. Undo a stroke or reset to try again.' : notice || (win
            ? 'The pier lantern answers your call.' : 'Gold edges mark legal strokes. Arrows carry you to still water.')}</p>
        <footer>
            <button onClick={onClose}>{phase ? 'Leave' : 'Back'}</button>
            <button disabled={busy || !turns.length} onClick={() => { setTurns([]); setNotice(''); }}>Reset</button>
            <button disabled={busy || !turns.length} onClick={() => { setTurns(turns.slice(0, -1)); setNotice(''); }}>Undo</button>
            {!win && <button disabled={busy || out} onClick={hint}>Hint</button>}
            <button className="tide-main" disabled={busy || out} onClick={() => win ? void submit() : change('tide')}>
                {win ? phase ? 'Land at pier' : 'Open passage' : tide}</button>
        </footer>
    </section>;
}
