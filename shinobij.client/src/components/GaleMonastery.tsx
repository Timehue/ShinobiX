import { useMemo, useState } from 'react';
import { atSummit, bridgeDirection, climb, compass, galeTrials, gustAt, monastery, mountainRoute } from '../../../shared/gale-monastery';
import { playGameSfx } from '../lib/game-audio';
import './trial-panels.css';
import './gale-monastery.css';

export const abbotArt = '/underground/gale-abbot-v1.webp';
const arrows = ['↑', '→', '↓', '←'];
const keyStep: Record<string, number> = { ArrowUp: -4, ArrowRight: 1, ArrowDown: 4, ArrowLeft: -1 };

export function AbbotRecord() {
    return <figure className="abbot-record">
        <img src={abbotArt} alt="The white-maned Gale Abbot with a feather fan and a flowing red scarf" />
        <figcaption><strong>The Gale Abbot</strong>
            When the last bridge fell, the novices tied their prayer flags together. The Abbot sat on the far cliff
            and held his fan still until the youngest had crossed.</figcaption>
    </figure>;
}

function Landmark({ roof, flag, player, summit }: { roof: boolean; flag: boolean; player: boolean; summit: boolean }) {
    return <svg viewBox="0 0 64 64" aria-hidden="true">
        <path d="M6 27L12 53L27 62L48 56L58 27Z" fill="#302b26" stroke="#130e0b" strokeWidth="2"/>
        <path d="M18 38L27 59L30 39M38 37L32 60L47 38" fill="#5e5140"/>
        <ellipse cx="32" cy="29" rx="27" ry="17" fill="#645947" stroke="#231e1b" strokeWidth="3"/>
        <ellipse cx="32" cy="27" rx="22" ry="13" fill="#948571" stroke="#bfa477"/>
        {roof && !player && <g stroke="#291d17" strokeWidth="2">
            <path fill="#60372a" d="M18 15H46V38H18Z"/><path fill="#f0be71" d="M24 18H40V38H24Z"/>
            <path fill="#253034" d="M4 12Q18 15 32 2Q46 15 60 12L51 21H13Z"/>
            {summit && <path fill="#f5deb1" d="M13 7L32 -4L51 7Z"/>}
        </g>}
        {flag && <g stroke="#301a13" strokeWidth="2"><path d="M31 38V-4" strokeWidth="4"/>
            <path d="M30 -4L4 -1L12 9L4 18L30 15Z" fill="#b93317"/><circle cx="21" cy="6" r="4" fill="#ffe5a6"/>
        </g>}
        {player && <g stroke="#291a10" strokeWidth="2">
            <path d="M27 18L40 18L47 42L32 47L16 41Z" fill="#1a3033"/>
            <path d="M27 18H39L60 9L55 21L34 26H23Z" fill="#cb4521"/>
            <path d="M7 17L31 0L56 17L31 25Z" fill="#ffe2a0"/>
            <path d="M31 2L21 20M31 2L42 20" stroke="#ae7747"/>
        </g>}
    </svg>;
}

export function GaleMonastery({ token, phase, onClose, onSubmit }: {
    token: string; phase: number; onClose: () => void; onSubmit: (turns: number[]) => Promise<string | undefined>;
}) {
    const board = useMemo(() => phase < galeTrials.length ? monastery(token, phase) : null, [token, phase]);
    const [steps, setSteps] = useState<number[]>([]);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    if (!board) return <section className="gale-panel">
        <p role="status">Expedition journal · Illustration unlocked</p><AbbotRecord/>
        <footer><button onClick={onClose}>Return to monastery</button></footer>
    </section>;

    const state = steps.reduce((s, tile) => climb(board, s, tile)!, board.start);
    const win = atSummit(board, state);
    const left = (board.limit || 128) - steps.length;
    const gust = gustAt(board, state);
    const missing = board.banners.filter((_, i) => !(state.flags & (1 << i)));
    const shelter = board.shelters.includes(state.at);
    const valid = [state.at - 4, state.at + 1, state.at + 4, state.at - 1].filter(tile => climb(board, state, tile));
    const describe = (to: number) => to === state.at ? 'wait' : compass[bridgeDirection(state.at, to)];
    const choose = (to: number) => {
        if (busy || win || !left) return;
        const next = climb(board, state, to);
        if (!next) {
            setMessage(to === state.at ? 'Wait under a roof to let the wind change.' : 'That crossing is closed. Follow a gold ring or wait under a roof.');
            return;
        }
        const flag = next.flags !== state.flags;
        playGameSfx(flag ? 'chapter-seal' : 'evade', { gain: flag ? .42 : .25, playbackRate: .87 + gust * .09 });
        setSteps([...steps, to]);
        setMessage(flag ? board.reverse ? 'Pennant taken. The forecast runs backward.' : 'Pennant taken.'
            : to === board.summit && !atSummit(board, next) ? 'Collect every pennant before returning to the summit.' : '');
    };
    const hint = () => {
        const path = mountainRoute(board, state);
        setMessage(!path || path.length > left ? 'No route left in time. Undo a beat or reset.'
            : path[0] === state.at ? 'Wait here for the next gust.' : 'Cross ' + describe(path[0]!) + ' on this gust.');
    };
    const submit = async () => {
        setBusy(true);
        try { setMessage(await onSubmit(steps) ?? ''); } finally { setBusy(false); }
    };
    return <section className="gale-panel" aria-label="Wind bridges" onKeyDown={e => {
        const delta = keyStep[e.key];
        if (delta && !e.altKey && !e.metaKey && !e.ctrlKey) { e.preventDefault(); choose(state.at + delta); }
    }}>
        <header>{phase > 0 && <img src={abbotArt} alt="" />}
            <small>{phase ? 'Gale Abbot · Trial ' + phase + ' / 3' : 'Wind · Gate Hall'}</small>
            <h3>{galeTrials[phase]}</h3>
        </header>
        <p>{phase === 0 ? 'Take the red pennant and reach the summit. Tap a gold ring or use the arrow keys. You can cross with the wind or sideways.'
            : phase === 1 ? 'Take both pennants in either order. Headwinds close bridges. Wait under a roof to advance the forecast.'
            : phase === 2 ? 'Red bridges need a tailwind. Wait under a roof until the gust points along the bridge.'
            : 'Each new pennant reverses the forecast. Red bridges still need a tailwind.'}</p>
        <div className="gale-forecast">
            <span>Now <b>{arrows[gust]}</b> {compass[gust]}</span>
            <span>Next {[1, 2, 3].map(i => <b key={i} aria-label={compass[gustAt(board, state, i)]}>{arrows[gustAt(board, state, i)]}</b>)}</span>
        </div>
        <div className="gale-range" role="group" aria-label="Mountain paths" tabIndex={0}>
            <svg className="gale-spans" viewBox="0 0 400 400" aria-hidden="true">
                {board.bridges.map(({ a, b, silk }) => {
                    const x = a % 4 * 100 + 50, y = Math.floor(a / 4) * 100 + 50;
                    const angle = (bridgeDirection(a, b) - 1) * 90;
                    return <g key={a + '-' + b} transform={'translate(' + x + ' ' + y + ') rotate(' + angle + ')'}>
                        <path d="M0 0H100" stroke="#302419" strokeWidth="17"/>
                        <path d="M0 0H100" stroke={silk ? '#e04c27' : '#bf9863'} strokeDasharray="6 3" strokeWidth="13"/>
                        <path d="M0 -10Q50 -2 100 -10M0 10Q50 2 100 10" stroke={silk ? '#b32912' : '#493425'} strokeWidth="3" fill="none"/>
                        {silk && <path d="M50 -9L59 0L50 9L41 0Z" fill="#ffe4b3" stroke="#862911" strokeWidth="3"/>}
                    </g>;
                })}
            </svg>
            <div className="gale-wind" aria-hidden="true" style={{ transform: 'rotate(' + (gust - 1) * 90 + 'deg)' }}><i key={steps.length}/></div>
            {Array.from({ length: 16 }, (_, tile) => {
                const player = tile === state.at, roof = board.shelters.includes(tile), summit = tile === board.summit;
                const flag = missing.includes(tile), open = valid.includes(tile);
                return <button key={tile} type="button" data-landing={tile} data-open={open} data-player={player} tabIndex={-1}
                    disabled={busy || win || !left || (!open && !player)}
                    aria-label={[player ? 'You' : open ? 'Cross ' + describe(tile) : 'Landing', flag && 'red pennant', summit && 'summit', roof && 'shelter'].filter(Boolean).join(', ')}
                    onClick={() => choose(tile)}>
                    <Landmark roof={roof} player={player} summit={summit} flag={flag}/>
                    {summit && <b>Peak</b>}
                </button>;
            })}
        </div>
        <div className="gale-count" aria-live="polite">
            <strong>{missing.length ? 'Pennants ' + (board.banners.length - missing.length) + ' / ' + board.banners.length : win ? 'Summit reached' : 'Reach the peak'}</strong>
            <span>{board.limit ? left + (left === 1 ? ' beat left' : ' beats left') : 'Practice'} · {shelter ? 'Sheltered' : 'Exposed'}</span>
            <span className="gale-reader">Row {Math.floor(state.at / 4) + 1}, column {state.at % 4 + 1}. Wind {compass[gust]}.
                Open crossings {valid.map(describe).join(', ') || 'none'}.</span>
        </div>
        <p role="status">{!left && !win ? 'The gale closes in. Undo a beat or reset.' : message || (win ? 'The mountain falls silent.'
            : !valid.length && !shelter ? 'Stranded. Undo a beat to find another approach.' : 'Each crossing or sheltered wait spends one beat.')}</p>
        <footer>
            <button onClick={onClose}>{phase ? 'Leave' : 'Back'}</button>
            <button disabled={!steps.length || busy} onClick={() => { setSteps([]); setMessage(''); }}>Reset</button>
            <button disabled={!steps.length || busy} onClick={() => { setSteps(steps.slice(0, -1)); setMessage(''); }}>Undo</button>
            {!win && <button onClick={hint} disabled={busy || !left}>Hint</button>}
            {win ? <button className="gale-main" disabled={busy} onClick={() => void submit()}>{phase ? 'Seal climb' : 'Open passage'}</button>
                : <button className="gale-main" disabled={busy || !shelter || !left} onClick={() => choose(state.at)}>Wait</button>}
        </footer>
    </section>;
}
