import { useState } from 'react';
import { forgePhases, furnaceBoard, furnaceHeat, rotateStone } from '../../../shared/fox-furnace';
import { playGameSfx } from '../lib/game-audio';
import './trial-panels.css';
import './furnace-circuit.css';

const ports = ['north', 'east', 'south', 'west'];
const paths = ['V0', 'H64', 'V64', 'H0'];
const maskArt = '/underground/kiln-keeper-v1.webp';

function Flue({ upper, lit, wanted }: { upper: boolean; lit: boolean; wanted: boolean }) {
    const label = (upper ? 'Upper' : 'Lower') + ' flue, ' + (lit ? 'lit' : 'dark') + (wanted ? ', goal lit' : ', keep this flue dark');
    return <div className="kiln-flue" role="img" aria-label={label} data-lit={lit} data-wanted={wanted} style={{ gridRow: upper ? 1 : 3 }}>
        <svg viewBox="0 0 56 62" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 25H16V37H0" fill="#2a160f" stroke="#ad8051" strokeWidth="2" />
            <path d="M0 31H16" stroke={lit ? '#ffdc78' : '#8f7967'} strokeWidth="4" />
            <path d="M12 43V17L30 10L48 17V43Z" fill="#64402a" stroke="#170e0b" strokeWidth="2" />
            <path d="M7 16Q20 14 30 4Q40 14 53 16L48 20H12Z" fill="#3b3934" stroke="#b88b55" strokeLinejoin="round" />
            <path d="M18 42V31A12 11 0 0 1 42 31V42Z" fill={lit ? '#c2390f' : '#130f0c'} stroke="#c89e68" />
            {lit ? <>
                <path d="M24 41Q19 37 25 30L27 34Q31 29 30 22Q37 28 35 34L38 31Q41 38 36 41Z" fill="#ffab35" />
                <path d="M28 41Q25 38 31 32Q31 36 34 37L33 41Z" fill="#fffbcf" />
            </> : <path d="M24 25V41M30 23V41M36 25V41" stroke="#80674c" strokeWidth="2" />}
            <path d="M10 43H50" stroke="#d2a161" strokeWidth="3" />
            {!wanted && <path d="M14 41L46 18" stroke="#ff8d80" strokeWidth="4" />}
        </svg>
        <b>{lit ? 'Lit' : 'Dark'}</b>
    </div>;
}

export function KeeperRecord() {
    return <figure className="kiln-record">
        <img src={maskArt} alt="The Kiln Keeper wearing a gold-mended fox mask between two furnaces" />
        <figcaption><strong>The Kiln Keeper</strong>
            The last smith left two fires burning. One tempered the village bells. The other kept the mountain asleep.
            When the forge fell silent, a fox curled up in the ashes and took the next watch.</figcaption>
    </figure>;
}

export function FurnaceCircuit({ token, phase, onSubmit, onClose }: {
    token: string; phase: number; onSubmit: (turns: number[]) => Promise<string | undefined>; onClose: () => void;
}) {
    const [turns, setTurns] = useState<number[]>([]);
    const [turned, setTurned] = useState(-1);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const round = forgePhases[phase];
    if (!round) return <section className="kiln-panel">
        <header role="status">Expedition journal · Illustration unlocked</header>
        <KeeperRecord /><footer><button onClick={onClose}>Return to forge</button></footer>
    </section>;
    const { limit, target } = round;
    const stones = furnaceBoard(token, phase);
    for (const i of turns) stones[i] = rotateStone(stones[i]!);
    const { hot, lit } = furnaceHeat(stones);
    const ready = lit === target;
    const exhausted = !!limit && turns.length >= limit;
    function turn(index: number) {
        if (busy || exhausted) return;
        setError('');
        setTurned(index);
        playGameSfx('impact-light', { gain: .45, playbackRate: .86 + index * .035, pan: (index % 4 - 1.5) * .2 });
        // Unrestricted practice in the hall. Four rotations cancel there only.
        setTurns(!limit && turns.filter(n => n === index).length === 3
            ? turns.filter(n => n !== index) : [...turns, index]);
    }
    async function submit() {
        setBusy(true);
        try { setError(await onSubmit(turns) ?? ''); } finally { setBusy(false); }
    }
    const goal = target === 3 ? 'Light both flues' : target === 1 ? 'Light only the upper flue' : 'Light only the lower flue';
    return <section className="kiln-panel" aria-label={phase ? 'Kiln Keeper' : 'Furnace channels'}>
        <div className="kiln-banner">
            <img src={phase ? maskArt : '/underground/trial-fire-v1.webp'} alt="" />
            <header>{phase ? 'Kiln Keeper · Seal ' + phase + ' of 3' : 'Fire · Gate Hall'}
                <h3>{round.name}</h3></header>
        </div>
        <div className="kiln-body">
            <p><strong>{goal}.</strong> {phase
                ? 'Turn the stones before the Keeper strikes. You can retry this seal freely.'
                : 'Turn each stone clockwise to carry fire from the left. Two flues open the shortcut and a hidden forge.'}</p>
            <div className="kiln-track">
                <div className="kiln-inlet">Fire<span aria-hidden="true">➜</span></div>
                {stones.map((stone, i) => {
                    const exits = ports.filter((_, n) => stone & (1 << n)).join(', ');
                    return <button key={i} className="kiln-stone" data-hot={hot.has(i)} data-turn={turned === i || undefined}
                        style={{ gridArea: (1 + Math.floor(i / 4)) + ' / ' + (2 + i % 4) }}
                        aria-label={'Turn stone ' + (i + 1) + ', ' + exits + (hot.has(i) ? ', hot' : ', cold')}
                        disabled={busy || exhausted} onClick={() => turn(i)}>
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
            <p role="status">{error || (ready ? (phase ? 'The mask cracks. Break the seal!' : 'The stone wall trembles.')
                : exhausted ? 'The Keeper smothers the fire. Reset to try this seal again.'
                : (limit ? (limit - turns.length === 1 ? '1 turn left' : (limit - turns.length) + ' turns left') : 'Unlimited turns') + ' · ' +
                (lit === 3 ? 'Both lit' : lit === 1 ? 'Upper lit' : lit === 2 ? 'Lower lit' : 'Both dark'))}</p>
            <footer>
                <button onClick={onClose}>{phase ? 'Leave duel' : 'Back to hall'}</button>
                <button disabled={busy || !turns.length} onClick={() => { setError(''); setTurned(-1); setTurns([]); }}>Reset</button>
                {ready && <button disabled={busy} onClick={() => void submit()}>{phase ? 'Break seal' : 'Open passage'}</button>}
            </footer>
        </div>
    </section>;
}
