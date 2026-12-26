import { useMemo } from 'react';
import { bellShrine, currentAt, reachedPier, shrineRounds, tideMoves, traceStroke, type TideMove } from '../../../shared/bell-shrine';
import { crossingHint, landingNote, readStroke, sailingRoutes, stairLesson, tideAction } from '../lib/bell-crossing';
import { playGameSfx } from '../lib/game-audio';
import { TrialControls, TrialPiece, TrialHeader, TrialRecord } from './TrialPanels';
import { useTrial } from './use-trial';
import { boardKey, tilePosition } from '../lib/trial-grid';

const names: Record<string, string> = { '#': 'Rock', H: 'Reef, needs high tide', L: 'Arch, needs low tide', D: 'Pier', P: 'Lotus', S: 'Launch', '.': 'Open water' };
const focusPool = (el: HTMLDivElement | null) => el?.focus({ preventScroll: true });

function TileMark({ cell, high, rung, tile }: { cell: string; high: boolean; rung: number; tile: number }) {
    const direction = currentAt(cell, high);
    if (direction >= 0) return <TrialPiece piece="current" className="tide-arrow" style={{ transform: 'rotate(' + (direction - 1) * 90 + 'deg)' }}/>;
    if (cell === '#') return <TrialPiece className="tide-crag" piece={tile % 4 === 2 ? 'pine' : 'crag'}/>;
    if (cell === 'P') return <span className="tide-ford"><img src="/items/relic-zenith-lotus.webp" alt=""/><b>Lotus</b></span>;
    if (cell === 'D' || cell === 'H' || cell === 'L') return <span className="tide-ford">
        <TrialPiece piece={cell === 'D' ? 'pier' : cell === 'H' ? high ? 'shoal' : 'reef' : high ? 'flood' : 'arch'}/>
        <b>{cell === 'D' ? 'Pier' : cell === 'H' ? 'Reef' : 'Arch'}</b>
    </span>;
    if (Number(cell)) return <span className="tide-bell" data-rung={rung >= Number(cell)}>
        <TrialPiece piece="bell"/><b>{rung >= Number(cell) ? '✓' : cell}</b>
    </span>;
    return null;
}

export function BellShrine({ token, phase, onSubmit, onClose }: {
    token: string; phase: number; onSubmit: (turns: TideMove[]) => Promise<string | undefined>; onClose: () => void;
}) {
    const chart = useMemo(() => phase < shrineRounds ? bellShrine(token, phase) : null, [token, phase]);
    const trial = useTrial<TideMove, TideMove | 'undo'>(onSubmit);
    const { steps: turns, busy, notice, hinted, guide, revise } = trial;
    if (!chart) return <TrialRecord element="Water" onClose={onClose}/>;
    const history = [chart.start];
    const wake = [chart.start.tile];
    for (const move of turns) {
        const next = traceStroke(chart, history.at(-1)!, move, wake).next!;
        if (move === 'tide') wake.length = 0;
        wake.push(next.tile);
        history.push(next);
    }
    const boat = history.at(-1)!;
    const win = reachedPier(chart, boat);
    const left = (chart.limit || 128) - turns.length;
    const out = left <= 0 && !win;
    const target = boat.rung === chart.bells ? 'D' : String(boat.rung + 1);
    const tide = tideAction(boat);
    const routes = sailingRoutes(chart, boat, left);
    const strokes = new Map(tideMoves.map(move => [move, readStroke(chart, boat, move)]));
    const tideLock = strokes.get('tide')!.obstacle;
    const locked = busy || out || win;
    const lesson = !phase && !win && !out ? stairLesson(chart, boat, routes) : null;
    const feedback = out ? 'The water stills. Undo or reset.' : notice;
    const turn = lesson?.[0] === 'tide';
    const change = (moves: TideMove[]) => {
        if (locked) return;
        let at = boat;
        let note = '';
        for (const move of moves) {
            const { next, obstacle, ride } = readStroke(chart, at, move);
            if (!next) return guide(obstacle!);
            note = landingNote(chart, at, next, ride);
            at = next;
        }
        const rang = at.rung > boat.rung;
        playGameSfx(rang ? 'floodbell' : 'evade', { gain: rang ? .6 : .2, playbackRate: rang ? .88 + at.rung * .12 : .85 });
        revise([...turns, ...moves], phase ? note : '');
    };
    const hint = () => {
        const { move, text } = crossingHint(chart, boat, left, history);
        guide(text, move ?? 'undo');
    };
    return <section className="trial-panel tide-panel" aria-label="Bell shrine" onKeyDown={e => {
        const move = tideMoves[boardKey(e, true)];
        if (move && (!e.repeat || move !== 'tide')) change([move]);
    }}>
        <TrialHeader element="Water" phase={phase} title={chart.name}/>
        <p>{!phase ? 'Tap bright water to sail. Ring the bell, then reach the pier.'
            : 'Ring the bells in order, then reach the pier. Tap lit tiles or use arrow keys. Each tide change costs one stroke.'}
            {chart.surge && <strong> Each new bell flips the tide.</strong>}</p>
        <div className="tide-status" aria-live="polite">
            {!phase ? <strong role="status">{feedback || lesson?.[1] || 'Moored. Tap Open passage.'}</strong>
                : <><strong>{win ? 'Moored' : target === 'D' ? 'Reach the pier' : 'Ring bell ' + target + ' of ' + chart.bells}</strong>
                    <span>{left} stroke{left === 1 ? '' : 's'} left</span></>}
            {!win && !out && <span className="tide-reader">Boat at {tilePosition(boat.tile)}.
                Available moves {tideMoves.filter(m => strokes.get(m)?.next).map(m => m === 'tide' ? tide : m).join(', ') || 'none, use Undo'}.</span>}
        </div>
        <TrialControls element="Water" phase={phase} trial={trial} done={win} onClose={onClose} onHint={out ? undefined : hint}>
            <button className="tide-main" data-hint={hinted === 'tide' || !hinted && (turn || !routes.size)}
                aria-keyshortcuts="T" aria-label={tide} title={tideLock || 'Reverse currents and swap crossings (T)'}
                disabled={busy || out || !!tideLock} onClick={() => change(['tide'])}>{tide} <kbd>T</kbd></button>
        </TrialControls>
        <div className="tide-key" data-high={boat.high} aria-live="polite">
            <strong>{boat.high ? 'High tide' : 'Low tide'}</strong>
            <span data-active={!boat.high}>Arches {boat.high ? 'closed' : 'open'}</span>
            <span data-active={boat.high}>Reefs {boat.high ? 'open' : 'closed'}</span>
        </div>
        <div ref={focusPool} className="trial-board tide-pool" data-high={boat.high} role="group" aria-label="Shrine pool. Arrow keys to row, T to change tide." tabIndex={0}>
            {[...chart.cells].map((cell, i) => {
                const here = i === boat.tile;
                const dx = i % 5 - boat.tile % 5, dy = Math.floor(i / 5) - Math.floor(boat.tile / 5);
                const move = Math.abs(dx) + Math.abs(dy) === 1 ? tideMoves[dx ? dx > 0 ? 1 : 3 : dy > 0 ? 2 : 0] : undefined;
                const flow = currentAt(cell, boat.high);
                const label = flow >= 0 ? 'Current ' + tideMoves[flow] : names[cell] ?? ('Bell ' + cell);
                const route = routes.get(i);
                const ride = route?.length === 1 && !move && flow < 0;
                const gate = cell === (boat.high ? 'L' : 'H');
                const action: TideMove[] | undefined = turn && gate ? ['tide'] : route ?? (move && [move]);
                const stroke = !win && move ? strokes.get(move) : undefined;
                const closed = cell === '#' || gate || (!route && !!stroke?.obstacle);
                const goal = cell === (lesson?.[0] ?? target);
                const hintedStep = !!move && move === hinted;
                const cost = route && route.length > 1 ? route.length + ' strokes' : '';
                return <button type="button" key={i} data-step={move} data-closed={closed} data-sail={!!route}
                    data-available={!!stroke?.next && !locked} data-goal={goal && !win} data-hint={hintedStep}
                    data-drift={route?.length === 1 && flow >= 0} data-landing={ride}
                    aria-label={[(here ? 'Paper boat' : turn && gate ? tide : cost ? 'Sail to' : move ? 'Row ' + move : ''), label, cost, goal && 'goal', hintedStep && 'hint',
                        closed && (stroke?.obstacle || 'closed'), stroke?.ride, ride && 'current landing'].filter(Boolean).join(', ')}
                    title={cost || stroke?.obstacle || stroke?.ride || label}
                    tabIndex={-1} disabled={!action || locked} onClick={event => {
                        event.currentTarget.parentElement?.focus({ preventScroll: true });
                        if (action) change(action);
                    }}>
                    <TileMark cell={cell} high={boat.high} rung={boat.rung} tile={i}/>
                    {!!phase && cost && <small>−{route!.length}</small>}
                    {here && <TrialPiece className="reed-boat" piece="boat"/>}
                </button>;
            })}
            {wake.length > 1 && <svg className="tide-wake" aria-hidden="true" viewBox="0 0 10 10">
                <polyline points={wake.map(i => [i % 5 * 2 + 1, Math.floor(i / 5) * 2 + 1].join(',')).join(' ')}/>
            </svg>}
        </div>
        {!!phase && <p role="status">{!routes.size && !locked && !tideLock && !hinted ? tide + ' to open a way out.'
            : feedback || tideLock || 'Small numbers show the stroke cost. Changing tide reverses currents.'}</p>}
    </section>;
}
