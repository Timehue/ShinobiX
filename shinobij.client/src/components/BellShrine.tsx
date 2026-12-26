import { useMemo } from 'react';
import { bellShrine, currentAt, reachedPier, rowBoat, shrineRounds, tideMoves, type TideMove } from '../../../shared/bell-shrine';
import { crossingHint, landingNote, readStroke, tideAction, tideArrows } from '../lib/bell-crossing';
import { playGameSfx } from '../lib/game-audio';
import { trialArt } from './trial-art';
import { TrialControls, TrialHeader, TrialRecord } from './TrialPanels';
import { useTrial } from './use-trial';

const stepKeys: Record<string, TideMove> = { ArrowUp: 'north', ArrowRight: 'east', ArrowDown: 'south', ArrowLeft: 'west', t: 'tide', T: 'tide' };
const names: Record<string, string> = { '#': 'Rock', H: 'Reef, needs high tide', L: 'Arch, needs low tide', D: 'Pier', S: 'Launch', '.': 'Open water' };

function TileMark({ cell, high, rung }: { cell: string; high: boolean; rung: number }) {
    const direction = currentAt(cell, high);
    if (direction >= 0) return <span className="tide-arrow">{tideArrows[direction]}</span>;
    if (cell === 'D') return <span className="tide-pier">Pier</span>;
    if (cell === 'H' || cell === 'L') return <span className="tide-ford">
        <svg viewBox="0 0 44 24" aria-hidden="true" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
            <use href={trialArt + (cell === 'H' ? 'reef' : 'arch')}/>
            <path d={high ? 'M1 8Q6 5 11 8T21 8T31 8T43 8V24H1Z' : 'M1 20Q6 17 11 20T21 20T31 20T43 20V24H1Z'}
                fill="#206481" stroke="#9ae3ea"/>
        </svg>{cell === 'H' ? 'Reef' : 'Arch'}</span>;
    if (Number(cell)) return <span className="tide-bell" data-rung={rung >= Number(cell)}>
        <svg viewBox="0 0 48 48" aria-hidden="true">
            <use href={trialArt + 'bell'}/>
        </svg><b>{rung >= Number(cell) ? '✓' : cell}</b></span>;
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
    for (const move of turns) history.push(rowBoat(chart, history.at(-1)!, move)!);
    const boat = history.at(-1)!;
    const win = reachedPier(chart, boat);
    const left = (chart.limit || 128) - turns.length;
    const out = left <= 0 && !win;
    const target = boat.rung === chart.bells ? 'Reach the pier' : chart.bells === 1 ? 'Ring the bell' : 'Ring bell ' + (boat.rung + 1) + ' of ' + chart.bells;
    const tide = tideAction(boat);
    const strokes = new Map(tideMoves.map(move => [move, readStroke(chart, boat, move)]));
    const tideLock = strokes.get('tide')!.obstacle;
    const locked = busy || out || win;
    const drifts = [...strokes].filter(([, s]) => s.next && s.drift.length);
    const tideOnly = !tideLock && tideMoves.every(m => m === 'tide' || !strokes.get(m)?.next);
    const change = (move: TideMove) => {
        if (locked) return;
        const { next, obstacle, ride } = strokes.get(move)!;
        if (!next) {
            guide(obstacle!);
            return;
        }
        const rang = next.rung > boat.rung;
        playGameSfx(rang ? 'floodbell' : 'evade', { gain: rang ? .6 : .2, playbackRate: rang ? .88 + next.rung * .12 : .85 });
        revise([...turns, move], landingNote(chart, boat, next, ride));
    };
    const hint = () => {
        const { move, text } = crossingHint(chart, boat, left, history);
        guide(text, move ?? 'undo');
    };
    return <section className="trial-panel tide-panel" aria-label="Bell shrine" onKeyDown={e => {
        const move = stepKeys[e.key];
        if (move && !e.altKey && !e.ctrlKey && !e.metaKey) {
            e.preventDefault();
            if (!e.repeat || move !== 'tide') change(move);
        }
    }}>
        <TrialHeader element="Water" phase={phase} title={chart.name}/>
        <p>{!phase ? 'Ring the bell, then land at the pier. Tap a gold edge or use arrow keys. A current carries you along its arrows in one stroke.'
            : 'Ring the bells in order, then land at the pier. Rowing or changing tide costs one stroke, even if a current carries you farther.'}
            {chart.surge && <strong> Each new bell flips the tide.</strong>}</p>
        <div className="tide-status" aria-live="polite">
            <strong>{win ? 'Moored' : target}</strong><span>{chart.limit ? left + (left === 1 ? ' stroke left' : ' strokes left') : 'Practice'}</span>
            {!win && !out && <span className="tide-reader">Boat row {1 + Math.floor(boat.tile / 5)}, column {1 + boat.tile % 5}.
                Available moves {tideMoves.filter(m => strokes.get(m)?.next).map(m => m === 'tide' ? tide : m).join(', ') || 'none, use Undo'}.</span>}
        </div>
        <div className="tide-key" data-high={boat.high} aria-live="polite">
            <strong>{boat.high ? 'High tide' : 'Low tide'}</strong>
            <span data-active={!boat.high}>Arches {boat.high ? 'closed' : 'open'}</span>
            <span data-active={boat.high}>Reefs {boat.high ? 'open' : 'closed'}</span>
        </div>
        <div className="trial-board tide-pool" data-high={boat.high} role="group" aria-label="Shrine pool. Arrow keys to row, T to change tide." tabIndex={0}>
            {[...chart.cells].map((cell, i) => {
                const here = i === boat.tile;
                const dx = i % 5 - boat.tile % 5, dy = Math.floor(i / 5) - Math.floor(boat.tile / 5);
                const move = Math.abs(dx) + Math.abs(dy) === 1 ? tideMoves[dx ? dx > 0 ? 1 : 3 : dy > 0 ? 2 : 0] : undefined;
                const flow = currentAt(cell, boat.high);
                const label = flow >= 0 ? 'Current ' + tideMoves[flow] : names[cell] ?? ('Bell ' + cell);
                const ride = drifts.find(([, s]) => s.next?.tile === i);
                const action = move ?? ride?.[0];
                const stroke = !win && move ? strokes.get(move) : undefined;
                const closed = cell === '#' || cell === (boat.high ? 'L' : 'H') || !!stroke?.obstacle;
                const goal = cell === (boat.rung === chart.bells ? 'D' : String(boat.rung + 1));
                const hintedStep = !!move && move === hinted;
                return <button type="button" key={i} data-step={move} data-rock={cell === '#'} data-closed={closed}
                    data-available={!!stroke?.next && !locked} data-goal={goal && !win} data-hint={hintedStep}
                    data-drift={drifts.some(([, s]) => s.drift.includes(i))} data-landing={!!ride}
                    aria-label={[(here ? 'Paper boat' : move ? 'Row ' + move : ''), label, goal && 'goal', hintedStep && 'hint',
                        stroke?.obstacle || (closed && 'closed'), stroke?.ride, ride && 'current landing'].filter(Boolean).join(', ')}
                    title={stroke?.obstacle || stroke?.ride || ride?.[1].ride || label}
                    tabIndex={-1} disabled={!action || locked} onClick={event => {
                        event.currentTarget.parentElement?.focus({ preventScroll: true });
                        if (action) change(action);
                    }}>
                    {here ? <svg className="reed-boat" viewBox="0 0 64 48" aria-hidden="true">
                        <use href={trialArt + 'boat'}/>
                    </svg> : <TileMark cell={cell} high={boat.high} rung={boat.rung} />}
                </button>;
            })}
        </div>
        <p role="status">{out ? 'The water stills. Undo a stroke or reset to try again.'
            : tideOnly && hinted === undefined ? tide + ' to open a way out. No rowing move is available.' : notice || (win
            ? 'The pier lantern answers your call.' : tideLock || (drifts.length
                ? 'Tap an outlined arrow or its dashed landing to ride the current in one stroke.'
                : 'Low tide clears arches. High tide covers reefs. Changing tide reverses the arrows.'))}</p>
        <TrialControls element="Water" phase={phase} trial={trial} done={win} onClose={onClose} onHint={out ? undefined : hint}>
            <button className="tide-main" data-hint={hinted === 'tide'} aria-keyshortcuts="T"
                title={tideLock || 'Reverse currents and swap crossings (T)'}
                disabled={busy || out || !!tideLock} onClick={() => change('tide')}>{tide}</button>
        </TrialControls>
    </section>;
}
