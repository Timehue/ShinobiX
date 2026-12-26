import { useMemo, useRef } from 'react';
import { charged, conduct, drumNames, openLine, stormRoute, stormTemple, stormTrials, type Circuits } from '../../../shared/storm-temple';
import { playGameSfx } from '../lib/game-audio';
import { trialArt } from './trial-art';
import { TrialControls, TrialHeader, TrialRecord } from './TrialPanels';
import { useTrial } from './use-trial';

const hues = ['#ffbd57', '#8cddff', '#9fe8ac', '#ff9cab'];

function Drum({ index }: { index: number }) {
    return <svg viewBox="0 0 64 64" aria-hidden="true">
        <use href={trialArt + 'drum'} fill={hues[index]}/>
        <use href={trialArt + 'drum-' + index}/>
    </svg>;
}

export function StormDrums({ lit }: { lit: boolean }) {
    return <span data-lit={lit}><Drum index={1}/><Drum index={1}/>
        <svg viewBox="0 0 60 32" aria-hidden="true"><path d="M0 18L20 7L19 17L41 3L36 21L60 15" stroke="#bcecff" strokeWidth="3" fill="none"/></svg>
    </span>;
}

export function StormTemple({ token, phase, onClose, onSubmit }: {
    token: string; phase: number; onClose: () => void; onSubmit: (turns: number[]) => Promise<string | undefined>;
}) {
    const board = useMemo(() => phase < stormTrials.length ? stormTemple(token, phase) : null, [phase, token]);
    const drag = useRef<{ id: number; last: number } | null>(null);
    const trial = useTrial<Circuits[number]>(lines => onSubmit(lines.flat()));
    const { steps: lines, busy, notice: note, hinted: hint, guide, revise: update } = trial;
    if (!board) return <TrialRecord element="Lightning" onClose={onClose}>
        <p>The Lynx’s warning · Interrupt Thunderfall before the Warden’s next turn. When its heart overloads, weather the surge as its strength drains away.</p>
    </TrialRecord>;

    const { width, cells, pairs } = board;
    const index = (tile: number) => pairs.indexOf(cells[tile]!);
    const location = (tile: number) => 'row ' + (Math.floor(tile / width) + 1) + ', column ' + (tile % width + 1);
    const active = openLine(board, lines);
    const head = active?.at(-1);
    const options = head == null ? [] : [head - width, head + 1, head + width, head - 1].filter(tile => conduct(board, lines, tile));
    const crest = active && drumNames[index(active[0]!)];
    const done = charged(board, lines);
    const complete = lines.length - Number(!!active);
    const gap = board.length - lines.flat().length;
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
        if (!next && dragging && head != null && (head % width === tile % width || Math.floor(head / width) === Math.floor(tile / width))) {
            const delta = Math.sign(tile - head) * (head % width === tile % width ? width : 1);
            next = lines;
            for (let t = head + delta; ; t += delta) {
                next = conduct(board, next, t);
                if (!next || t === tile || !openLine(board, next)) break;
            }
        }
        if (!next) {
            const mark = cells[tile]!;
            guide(!active ? 'Start on an unlinked drum.'
                : pairs.includes(mark) && mark !== cells[active[0]!] ? 'That crest doesn’t match. Aim for the other ' + crest + ' drum.'
                : '+-|'.includes(cells[head!]!) ? 'Keep going straight through the rail or back up one step.'
                : mark === '-' ? 'Enter this rail from the left or right.'
                : mark === '|' ? 'Enter this rail from above or below.'
                : mark !== '+' && lines.some(line => line.includes(tile)) ? 'That tile is already wired. Back up or lift the last line.'
                : 'Continue from the bright ring, one tile at a time.');
            return;
        }
        update(next);
        if (!openLine(board, next)) {
            playGameSfx('chapter-seal', { gain: .36, playbackRate: .8 + index(next.at(-1)![0]!) * .14 });
            if (!charged(board, next) && !stormRoute(board, next)) guide('This line cuts off the remaining tiles. Undo or lift the last line.');
        }
    };
    const suggest = () => {
        const tile = stormRoute(board, lines)?.[0];
        guide(tile == null ? 'No route remains. Undo a step or lift the last line.'
            : (active ? 'Continue to ' : 'Start on the ' + drumNames[index(tile)] + ' drum at ') + location(tile) + '.', tile);
    };
    const center = (tile: number) => [tile % width * 64 + 32, Math.floor(tile / width) * 64 + 32].join(',');
    return <section className="trial-panel gale-panel storm-panel" aria-label="Lightning circuits">
        <TrialHeader element="Lightning" phase={phase} title={stormTrials[phase]}/>
        <p>{[
            'Join matching drums. Tap or drag through neighboring tiles, moving up, down or sideways. Cover every tile without crossing lines.',
            'Join all four pairs and fill the floor. Leave room for the last line. Trace back one step to undo.',
            'Follow the copper rails straight through. Link every pair and light every tile.',
            'Send two different lines through the center, one across and one down. Follow the rails and fill every tile.',
        ][phase]}</p>
        <div className="trial-board storm-grid" style={{ gridTemplateColumns: 'repeat(' + width + ',1fr)' }} role="group"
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
                const drum = index(tile), tip = head === tile;
                const match = !!active && tile !== active[0] && mark === cells[active[0]!];
                const available = options.includes(tile);
                const currents = lines.filter(line => line.includes(tile)).map(line => drumNames[index(line[0]!)] + ' current');
                const label = drum >= 0 ? drumNames[drum] + ' drum' : mark === '+' ? 'Crossing' : mark === '-' ? 'Horizontal rail' : mark === '|' ? 'Vertical rail' : 'Socket';
                return <button type="button" data-socket={tile} key={tile} disabled={busy || done}
                    data-hint={tile === hint} data-head={tip} data-used={currents.length > 0} data-mark={mark}
                    data-next={available} data-match={match}
                    aria-label={[label, location(tile), ...currents, tip && 'active',
                        available && 'available', match && 'target', tile === hint && 'hint'].filter(Boolean).join(', ')}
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
            <span>{done ? 'Temple charged' : active ? crest + ' current' : gap + (gap === 1 ? ' socket left' : ' sockets left')}</span>
        </div>
        <p role="status">{note || (done ? 'The drums answer in unison.' : active
            ? !options.length ? 'No way forward. Trace back one tile or undo.'
                : '+-|'.includes(cells[head!]!) ? 'Continue straight through the marked rail.'
                : 'Follow the gold edges to the other ' + crest + ' drum. Cover every tile.'
            : complete === pairs.length ? 'Lift a line to reach the empty tiles.' : 'Choose an unlinked drum to start a line.')}</p>
        <TrialControls element="Lightning" phase={phase} trial={trial} done={done} onClose={onClose} onHint={suggest}
            undo={all => all ? update([]) : undo()} lift={() => update(lines.slice(0, -1))}/>
    </section>;
}
