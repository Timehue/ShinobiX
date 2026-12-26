import { useMemo } from 'react';
import { pressed, shiftStone, stoneVault, vaultRoute, vaultSolved, vaultTrials } from '../../../shared/stone-vault';
import { playGameSfx } from '../lib/game-audio';
import { TrialControls, TrialPiece, TrialHeader, TrialRecord } from './TrialPanels';
import { useTrial } from './use-trial';

const directions = ['north', 'east', 'south', 'west'];
const deltas = [-5, 1, 5, -1];
const keys = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'];
const houses = ['sun', 'peak', 'diamond'];
const emblems = ['M24 30a8 8 0 1 0 16 0a8 8 0 1 0 -16 0', 'M21 38L32 20L43 38Z', 'M21 30L32 19L43 30L32 41Z'];

export function MasonSeal({ held }: { held: boolean }) {
    return <svg className="mason-seal" viewBox="0 0 128 64" aria-hidden="true" data-held={held}>
        <path d="M30 20H98M30 48H98" stroke="#aa7950" strokeWidth="5"/>
        <TrialPiece piece="plate" x="64"/>
        <g className="mason-stamp"><TrialPiece piece="stone" x="4" y="3" width="56" height="56"/>
            <circle cx="32" cy="30" r="10" fill="#ffda8c"/></g>
    </svg>;
}

function Carving({ wall, gate, plate, weight, matched, player, marked, link, dir }: {
    wall: boolean; gate: boolean | null; plate: number; weight: number; matched: boolean;
    player: boolean; marked: boolean; link: boolean; dir: number;
}) {
    const symbol = marked ? (weight >= 0 ? weight : plate) : 0;
    return <svg viewBox="0 0 64 64" aria-hidden="true" strokeLinejoin="round">
        {wall && <TrialPiece piece="wall"/>}
        {gate !== null && <TrialPiece piece={gate ? 'open' : 'gate'}/>}
        {plate >= 0 && <g>
            <TrialPiece piece="plate"/>
            <path fill="#ffda8c" d={emblems[marked ? plate : 0]}/>
        </g>}
        {weight >= 0 && <g className="mason-block" stroke="#201d18" strokeWidth="2.5">
            <TrialPiece piece="stone"/>
            <path fill="#fff2cf" d={emblems[symbol]}/>
            {matched && <path stroke="#9effcd" fill="none" strokeWidth="5" d="M35 45L42 52L55 37"/>}
        </g>}
        {player && <TrialPiece piece="mason"/>}
        {dir >= 0 && weight < 0 && plate < 0 && gate === null &&
            <path transform={'rotate(' + dir * 90 + ' 32 32)'} d="M22 35L32 25L42 35" fill="none" stroke="#ffe9b3" strokeWidth="4"/>}
        {(link || gate !== null) && <g strokeWidth="2"><circle cx="11" cy="11" r="9" fill="#aa381e" stroke="#38170d"/><path stroke="#fff2cb" d="M7 16V6M11 16V6M15 16V6"/></g>}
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
    const trial = useTrial(onSubmit);
    const { steps, busy, notice: note, hinted, guide, revise } = trial;
    if (!board) return <TrialRecord element="Earth" onClose={onClose}>
        <p>The Mason’s warning · When the Warden sheds its plates and gathers a quake, stun it or strike hard before its next turn. Attack again while it staggers.</p>
    </TrialRecord>;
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
            if (tile < 0 || tile >= 25 || Math.abs(tile % 5 - state.at % 5) > 1) {
                guide('The vault ends here. Try another direction.');
                return;
            }
            const pushing = state.stones.includes(tile);
            const blocked = pushing ? tile + (tile - state.at) : tile;
            guide(gated && blocked === board.gate && !held[0] ? 'The gate is down. Hold the striped plate ' + (board.marked ? 'with the sun stone.' : 'with a stone.')
                : pushing && state.stones.includes(blocked) ? 'Two stones block each other. Move one from the side.'
                    : pushing ? 'No space beyond the stone. Push from a different side.' : 'A wall blocks that step.');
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
        revise([...steps, tile], feedback);
    };
    const hint = () => {
        const path = vaultRoute(board, state);
        if (!path || path.length + steps.length > 256) {
            guide('No route remains. Undo a push or reset this room.');
            return;
        }
        const push = path.findIndex(tile => state.stones.includes(tile));
        const weight = state.stones.indexOf(path[push]!);
        const name = board.marked ? houses[weight] + ' stone' : 'stone';
        const direction = directions[deltas.indexOf(path[push]! - (path[push - 1] ?? state.at))];
        guide(push === 0 ? 'Push the ' + name + ' ' + direction + '.' : describe(path[0]!) + ' to line up a push ' + direction + ' on the ' + name + '.', path[0]);
    };
    return <section className="trial-panel gale-panel mason-panel" aria-label="Fortress plates" onKeyDown={e => {
        const delta = deltas[keys.indexOf(e.key)];
        if (delta && !e.altKey && !e.ctrlKey && !e.metaKey) { e.preventDefault(); move(state.at + delta); }
    }}>
        <TrialHeader element="Earth" phase={phase} title={vaultTrials[phase]}/>
        <p>{[
            'Push the stone onto the bronze plate. Tap a gold edge or use the arrow keys. Stand behind the stone to push.',
            'Hold both plates at once. Leave room to get behind the second stone. You can push but never pull.',
            'Push a stone onto the striped plate to lift the gate. Send the other stone through.',
            'Match sun, peak and diamond to their plates. Keep the sun on the striped plate to hold the gate open.',
        ][phase]}</p>
        <div className="trial-board mason-grid" role="group" tabIndex={0} aria-label="Stone vault, five rows of five. Use the arrow keys.">
            {Array.from({ length: 25 }, (_, tile) => {
                const wall = board.walls.includes(tile), player = tile === state.at;
                const weight = state.stones.indexOf(tile), plate = board.plates.indexOf(tile);
                const gate = board.gate === tile ? !!held[0] : null;
                const link = gated && plate === 0;
                const matched = !!held[plate];
                const open = !!shiftStone(board, state, tile);
                const adjacent = Math.abs(tile % 5 - state.at % 5) + Math.abs(Math.floor(tile / 5) - Math.floor(state.at / 5)) === 1;
                return <button type="button" key={tile} data-slab={tile} data-open={open} data-held={matched} data-hint={hinted === tile}
                    disabled={!adjacent || locked} tabIndex={-1} onClick={event => {
                        event.currentTarget.parentElement?.focus({ preventScroll: true });
                        move(tile);
                    }}
                    aria-label={['Row ' + (1 + Math.floor(tile / 5)) + ' column ' + (tile % 5 + 1), player && 'You', wall && 'Wall',
                        gate !== null && (gate ? 'Open gate' : 'Closed gate'), link && 'Gate switch',
                        weight >= 0 && (board.marked ? houses[weight] + ' stone' : 'stone'),
                        plate >= 0 && (board.marked ? houses[plate] + ' plate' : 'plate'), matched && 'held', open && describe(tile)].filter(Boolean).join(', ')}>
                    <Carving {...{ wall, gate, plate, weight, player, matched, link }} marked={board.marked} dir={open ? deltas.indexOf(tile - state.at) : -1}/>
                    {weight >= 0 && open && <span className="mason-push" aria-hidden="true">{'↑→↓←'[deltas.indexOf(tile - state.at)]}</span>}
                </button>;
            })}
        </div>
        <div className="gale-count" aria-live="polite">
            <strong>Plates {held.filter(Boolean).length} / {held.length}</strong>
            <span>{done ? 'All plates held' : gated ? (held[0] ? 'Gate open' : 'Gate closed') : 'Moves ' + steps.length}</span>
            <span className="gale-reader">Row {Math.floor(state.at / 5) + 1} column {state.at % 5 + 1}. {deltas.map(d => state.at + d).filter(t => shiftStone(board, state, t)).map(describe).join(', ')}</span>
        </div>
        <p role="status">{note || (done ? 'The foundations settle into place.' : locked ? 'Move limit reached. Undo or reset.' : 'A gold edge marks your next moves.')}</p>
        <TrialControls element="Earth" phase={phase} trial={trial} done={done} onClose={onClose} onHint={hint}/>
    </section>;
}
