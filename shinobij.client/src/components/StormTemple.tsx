import { useMemo, useRef, useState } from 'react';
import { charged, conduct, drumNames, openLine, stormRoute, stormTemple, stormTrials, type Circuits } from '../../../shared/storm-temple';
import { playGameSfx } from '../lib/game-audio';
import './trial-panels.css';
import './storm-temple.css';

export const lynxArt = '/underground/thunder-lynx-v1.webp';
const hues = ['#ffbd57', '#8cddff', '#9fe8ac', '#ff9cab'];
const crests = [
    'M32 19a13 13 0 1 0 .1 0M32 11V15M32 49V53M11 32H15M49 32H53',
    'M39 14A19 19 0 1 0 50 40A17 17 0 0 1 39 14Z',
    'M12 45L25 24L31 32L39 18L54 45Z',
    'M32 12L38 26L53 32L38 38L32 52L26 38L11 32L26 26Z',
];

function Drum({ index }: { index: number }) {
    return <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="33" r="30" fill="#861f18" stroke="#1b0d0b" strokeWidth="3"/>
        <circle cx="32" cy="31" r="27" fill="#41251b" stroke="#ebad62" strokeWidth="3" strokeDasharray="3 6.42"/>
        <circle cx="32" cy="31" r="23" fill={hues[index]} stroke="#170e12" strokeWidth="2"/>
        <path d="M12 30A21 21 0 0 1 49 18" fill="none" stroke="#fff2cd" strokeWidth="2"/>
        <path d={crests[index]} transform="translate(5 4) scale(.84)" fill="#27202b" stroke="#27202b" strokeWidth="3" strokeLinejoin="round"/>
    </svg>;
}

export function StormDrums({ lit }: { lit: boolean }) {
    return <span data-lit={lit}><Drum index={1}/><Drum index={1}/>
        <svg viewBox="0 0 60 32" aria-hidden="true"><path d="M0 18L20 7L19 17L41 3L36 21L60 15" stroke="#bcecff" strokeWidth="3" fill="none"/></svg>
    </span>;
}

export function LynxRecord() {
    return <figure className="abbot-record lynx-record">
        <img src={lynxArt} alt="The white Thunder Lynx crowned with three red drums" />
        <figcaption><strong>The Thunder Lynx</strong>
            During the flood, the valley heard three drums above the rain. Each time a family reached the temple steps,
            one more drum fell quiet. By dawn the Lynx was asleep and every lantern in the valley had gone out.</figcaption>
    </figure>;
}

export function StormTemple({ token, phase, onClose, onSubmit }: {
    token: string; phase: number; onClose: () => void; onSubmit: (turns: number[]) => Promise<string | undefined>;
}) {
    const board = useMemo(() => phase < stormTrials.length ? stormTemple(token, phase) : null, [phase, token]);
    const [lines, setLines] = useState<Circuits>([]);
    const drag = useRef<{ id: number; last: number } | null>(null);
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState('');
    const [hint, setHint] = useState(-1);
    if (!board) return <section className="gale-panel storm-panel">
        <p role="status">Expedition journal · Illustration unlocked</p><LynxRecord/>
        <p>The Lynx’s warning · Interrupt Thunderfall before the Warden’s next turn. When its heart overloads, weather the surge as its strength drains away.</p>
        <footer><button onClick={onClose}>Return to temple</button></footer>
    </section>;

    const { width, cells, pairs } = board;
    const index = (tile: number) => pairs.indexOf(cells[tile]!);
    const location = (tile: number) => 'row ' + (Math.floor(tile / width) + 1) + ', column ' + (tile % width + 1);
    const active = openLine(board, lines);
    const done = charged(board, lines);
    const complete = lines.length - Number(!!active);
    const gap = board.length - lines.flat().length;
    const update = (next: Circuits) => { setLines(next); setHint(-1); setNote(''); };
    const undo = () => {
        const last = lines.at(-1);
        if (!last) return;
        update(last.length === 1 ? lines.slice(0, -1) : [...lines.slice(0, -1), last.slice(0, -1)]);
    };
    const choose = (tile: number, dragging = false) => {
        if (busy || done) return;
        if (active && tile === active.at(-2)) { undo(); return; }
        if (active && tile === active.at(-1)) return;
        let next = conduct(board, lines, tile);
        // Fast swipes can skip pointer events. Fill only a straight run
        // of legal steps, stopping at the first other drum.
        const head = active?.at(-1);
        if (!next && dragging && head != null && (head % width === tile % width || Math.floor(head / width) === Math.floor(tile / width))) {
            const delta = Math.sign(tile - head) * (head % width === tile % width ? width : 1);
            next = lines;
            for (let t = head + delta; ; t += delta) {
                next = conduct(board, next, t);
                if (!next || t === tile || !openLine(board, next)) break;
            }
        }
        if (!next) {
            setNote(!active ? 'Start on an unlinked drum.' : 'Use an adjacent free tile. Follow rails straight and finish on the matching crest.');
            return;
        }
        update(next);
        if (!openLine(board, next)) {
            playGameSfx('chapter-seal', { gain: .36, playbackRate: .8 + index(next.at(-1)![0]!) * .14 });
            if (!charged(board, next) && !stormRoute(board, next)) setNote('This line cuts off the remaining tiles. Undo or lift the last line.');
        }
    };
    const suggest = () => {
        const tile = stormRoute(board, lines)?.[0];
        setHint(tile ?? -1);
        setNote(tile == null ? 'No route remains. Undo a step or lift the last line.'
            : (active ? 'Continue to ' : 'Start on the ' + drumNames[index(tile)] + ' drum at ') + location(tile) + '.');
    };
    const submit = async () => {
        setBusy(true);
        try { setNote(await onSubmit(lines.flat()) ?? ''); } finally { setBusy(false); }
    };
    const center = (tile: number) => [tile % width * 64 + 32, Math.floor(tile / width) * 64 + 32].join(',');
    return <section className="gale-panel storm-panel" aria-label="Lightning circuits">
        <header>{phase > 0 && <img src={lynxArt} alt=""/>}
            <small>{phase ? 'Thunder Lynx · Trial ' + phase + ' / 3' : 'Lightning · Gate Hall'}</small>
            <h3>{stormTrials[phase]}</h3>
        </header>
        <p>{[
            'Join matching drums. Tap or drag through neighboring tiles, moving up, down or sideways. Cover every tile without crossing lines.',
            'Join all four pairs and fill the floor. Leave room for the last line. Trace back one step to undo.',
            'Follow the copper rails straight through. Link every pair and light every tile.',
            'Send two different lines through the center, one across and one down. Follow the rails and fill every tile.',
        ][phase]}</p>
        <div className="storm-grid" style={{ gridTemplateColumns: 'repeat(' + width + ',1fr)' }} role="group"
            aria-label="Drum circuits. Arrow keys move focus. Enter or Space selects a tile."
            onPointerMove={event => {
                const trace = drag.current;
                if (!trace || event.pointerId !== trace.id) return;
                const rect = event.currentTarget.getBoundingClientRect();
                const x = Math.floor((event.clientX - rect.left) / rect.width * width);
                const y = Math.floor((event.clientY - rect.top) / rect.height * width);
                const tile = y * width + x;
                if (x < 0 || x >= width || y < 0 || y >= width || tile === trace.last) return;
                trace.last = tile;
                if (active) choose(tile, true);
            }}
            onLostPointerCapture={() => { drag.current = null; }}>
            {Array.from(cells, (mark, tile) => {
                const drum = index(tile), head = active?.at(-1) === tile;
                const path = lines.find(line => line.includes(tile));
                const label = drum >= 0 ? drumNames[drum] + ' drum' : mark === '+' ? 'Crossing' : mark === '-' ? 'Horizontal rail' : mark === '|' ? 'Vertical rail' : 'Socket';
                return <button type="button" data-socket={tile} key={tile} disabled={busy || done}
                    data-hint={tile === hint} data-head={head} data-used={!!path} data-mark={mark}
                    aria-label={[label, location(tile), path && drumNames[index(path[0]!)] + ' current', head && 'active', tile === hint && 'hint'].filter(Boolean).join(', ')}
                    onKeyDown={event => {
                        const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -width, ArrowDown: width }[event.key];
                        if (!delta) return;
                        event.preventDefault();
                        const to = tile + delta;
                        if (Math.abs(delta) === 1 && Math.floor(tile / width) !== Math.floor(to / width)) return;
                        event.currentTarget.parentElement?.querySelector<HTMLButtonElement>('[data-socket="' + to + '"]')?.focus();
                    }}
                    onPointerDown={event => {
                        if (!event.isPrimary || event.button !== 0) return;
                        drag.current = { id: event.pointerId, last: tile };
                        event.currentTarget.setPointerCapture(event.pointerId);
                        choose(tile);
                    }}
                    onClick={event => { if (!event.detail) choose(tile); }}>
                    {drum >= 0 ? <Drum index={drum}/> : <i/>}
                </button>;
            })}
            <svg className="storm-lines" viewBox={'0 0 ' + width * 64 + ' ' + width * 64} aria-hidden="true">
                {lines.map(line => <g key={line[0]} stroke={hues[index(line[0]!)]}>
                    <polyline stroke="#0c1522" strokeWidth="12" points={line.map(center).join(' ')}/>
                    <polyline strokeWidth="7" points={line.map(center).join(' ')}/>
                    <polyline className="storm-pulse" stroke="#fff" strokeWidth="2" points={line.map(center).join(' ')}/>
                </g>)}
            </svg>
        </div>
        <div className="gale-count" aria-live="polite">
            <strong>Pairs {complete} / {pairs.length}</strong>
            <span>{done ? 'Temple charged' : active ? drumNames[index(active[0]!)] + ' current' : gap + ' sockets left'}</span>
        </div>
        <p role="status">{note || (done ? 'The drums answer in unison.' : active ? 'Continue from the bright ring.' : complete === pairs.length ? 'Lift a line to reach the empty tiles.' : 'Choose an unlinked drum to start a line.')}</p>
        <footer>
            <button onClick={onClose}>Leave</button>
            <button disabled={busy || !lines.length} onClick={() => update([])}>Reset</button>
            <button disabled={busy || !lines.length} onClick={undo}>Undo</button>
            <button disabled={busy || !lines.length} onClick={() => update(lines.slice(0, -1))}>Lift line</button>
            {done ? <button className="gale-main" disabled={busy} onClick={submit}>{phase ? 'Seal circuit' : 'Open passage'}</button>
                : <button disabled={busy} onClick={suggest}>Hint</button>}
        </footer>
    </section>;
}
