import { useState } from 'react';
import { forgePhases, furnaceBoard, furnaceHeat, rotateStone } from '../../../shared/fox-furnace';
import { furnaceRoute, practiceTurns } from '../lib/furnace-guide';
import { playGameSfx } from '../lib/game-audio';
import { trialArt, guardians } from './trial-art';
import { TrialControls, TrialRecord } from './TrialPanels';
import { useTrial } from './use-trial';

const ports = ['north', 'east', 'south', 'west'];
const paths = ['V0', 'H64', 'V64', 'H0'];

function Flue({ upper, lit, wanted }: { upper: boolean; lit: boolean; wanted: boolean }) {
    const label = (upper ? 'Upper' : 'Lower') + ' flue, ' + (lit ? 'lit' : 'dark') + (wanted ? ', goal lit' : ', keep this flue dark');
    return <div className="kiln-flue" role="img" aria-label={label} data-lit={lit} data-wanted={wanted} style={{ gridRow: upper ? 1 : 3 }}>
        <svg viewBox="0 0 56 62" preserveAspectRatio="none" aria-hidden="true">
            <use href={trialArt + 'flue'} color={lit ? '#ffdc78' : '#8f7967'} fill={lit ? '#c2390f' : '#130f0c'}/>
            <use href={trialArt + (lit ? 'fire' : 'grate')}/>
            {!wanted && <path d="M14 41L46 18" stroke="#ff8d80" strokeWidth="4" />}
        </svg>
        <b>{lit ? 'Lit' : 'Dark'}</b>
    </div>;
}

export function FurnaceCircuit({ token, phase, onSubmit, onClose }: {
    token: string; phase: number; onSubmit: (turns: number[]) => Promise<string | undefined>; onClose: () => void;
}) {
    const [turned, setTurned] = useState(-1);
    const round = forgePhases[phase];
    const trial = useTrial<number>(turns => onSubmit(round?.limit ? turns : practiceTurns(turns)));
    const { steps: turns, busy, notice, hinted: hint, guide, revise } = trial;
    if (!round) return <TrialRecord element="Fire" onClose={onClose}/>;
    const { limit, target } = round;
    const stones = furnaceBoard(token, phase);
    for (const i of turns) stones[i] = rotateStone(stones[i]!);
    const { hot, lit } = furnaceHeat(stones);
    const ready = lit === target;
    const exhausted = !!limit && turns.length >= limit;
    function turn(index: number) {
        if (busy || exhausted || ready) return;
        setTurned(index);
        playGameSfx('impact-light', { gain: .45, playbackRate: .86 + index * .035, pan: (index % 4 - 1.5) * .2 });
        revise([...turns, index]);
    }
    function suggest() {
        const route = furnaceRoute(stones, target, limit ? limit - turns.length : 36);
        const tile = route?.[0];
        if (!route || tile == null) {
            guide('Too few turns left for this route. Undo a turn or reset.');
            return;
        }
        const count = route.filter(n => n === tile).length;
        const where = 'row ' + (1 + Math.floor(tile / 4)) + ', column ' + (1 + tile % 4);
        guide('Turn the marked stone at ' + where + (count > 1 ? ' ' + count + ' times.' : ' once.'), tile);
    }
    const goal = target === 3 ? 'Light both flues' : target === 1 ? 'Light only the upper flue' : 'Light only the lower flue';
    return <section className="trial-panel kiln-panel" aria-label={phase ? 'Kiln Keeper' : 'Furnace channels'}>
        <div className="kiln-banner">
            <img src={phase ? guardians.Fire.art : '/underground/trial-fire-v1.webp'} alt="" />
            <header>{phase ? 'Kiln Keeper · Seal ' + phase + ' of 3' : 'Fire · Gate Hall'}
                <h3>{round.name}</h3></header>
        </div>
        <div className="kiln-body">
            <p><strong>{goal}.</strong> Tap a stone to turn it clockwise. Fire flows from the left where the channels meet.
                {target !== 3 && ' Keep the crossed-out flue dark.'}</p>
            <div className="kiln-track">
                <div className="kiln-inlet">Fire<span aria-hidden="true">➜</span></div>
                {stones.map((stone, i) => {
                    const exits = ports.filter((_, n) => stone & (1 << n)).join(', ');
                    return <button key={i} className="kiln-stone" data-hot={hot.has(i)} data-turn={turned === i || undefined} data-hint={hint === i}
                        style={{ gridArea: (1 + Math.floor(i / 4)) + ' / ' + (2 + i % 4) }}
                        aria-label={'Turn stone ' + (i + 1) + ', ' + exits + (hot.has(i) ? ', hot' : ', cold') + (hint === i ? ', hint' : '')}
                        disabled={busy || ready || exhausted} onClick={() => turn(i)}>
                        <svg key={stone} viewBox="0 0 64 64" aria-hidden="true">
                            {[15, 11, 5].map(w => <path key={w} strokeWidth={w} strokeLinecap="round" fill="none"
                                d={paths.map((d, n) => stone & (1 << n) ? 'M32 32' + d : '').join(' ')} />)}
                            <circle cx="32" cy="32" r="4" />
                        </svg>
                    </button>;
                })}
                {[1, 2].map(n => <Flue key={n} upper={n === 1} lit={!!(lit & n)} wanted={!!(target & n)} />)}
            </div>
            {!!limit && <div className="kiln-beats" aria-hidden="true">{Array.from({ length: limit }, (_, n) =>
                <i key={n} data-spent={n < turns.length} />)}</div>}
            <p role="status">{notice || (ready ? (phase ? 'The mask cracks. Break the seal!' : 'The stone wall trembles.')
                : exhausted ? 'The Keeper smothers the fire. Undo a turn or reset.'
                : (limit ? (limit - turns.length === 1 ? '1 turn left' : (limit - turns.length) + ' turns left') : 'Unlimited turns') + ' · ' +
                (lit & ~target ? (target === 1 ? 'Lower' : 'Upper') + ' flue must go dark'
                    : lit === 1 ? 'Upper lit' : lit === 2 ? 'Lower lit' : 'Both dark'))}</p>
            <TrialControls element="Fire" phase={phase} trial={trial} done={ready} onClose={onClose}
                onHint={exhausted ? undefined : suggest} undo={all => { setTurned(-1); trial.undo(all); }}/>
        </div>
    </section>;
}
