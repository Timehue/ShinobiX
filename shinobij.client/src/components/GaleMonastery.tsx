import { useMemo } from 'react';
import { atSummit, bridgeDirection, climb, compass, galeTrials, gustAt, monastery, mountainRoute } from '../../../shared/gale-monastery';
import { playGameSfx } from '../lib/game-audio';
import { trialArt } from './trial-art';
import { TrialControls, TrialHeader, TrialRecord } from './TrialPanels';
import { useTrial } from './use-trial';

const arrows = ['↑', '→', '↓', '←'];
const keyStep: Record<string, number> = { ArrowUp: -4, ArrowRight: 1, ArrowDown: 4, ArrowLeft: -1 };

function Landmark({ roof, flag, player, summit }: { roof: boolean; flag: boolean; player: boolean; summit: boolean }) {
    return <svg viewBox="0 0 64 64" aria-hidden="true">
        <use href={trialArt + 'landing'}/>
        {roof && !player && <g stroke="#291d17" strokeWidth="2">
            <use href={trialArt + 'roof'}/>
            {summit && <path fill="#f5deb1" d="M13 7L32 -4L51 7Z"/>}
        </g>}
        {flag && <use href={trialArt + 'flag'}/>}
        {player && <use href={trialArt + 'climber'}/>}
    </svg>;
}

export function GaleMonastery({ token, phase, onClose, onSubmit }: {
    token: string; phase: number; onClose: () => void; onSubmit: (turns: number[]) => Promise<string | undefined>;
}) {
    const board = useMemo(() => phase < galeTrials.length ? monastery(token, phase) : null, [token, phase]);
    const trial = useTrial(onSubmit);
    const { steps, busy, notice: message, hinted, guide, revise } = trial;
    if (!board) return <TrialRecord element="Wind" onClose={onClose}/>;

    const state = steps.reduce((s, tile) => climb(board, s, tile)!, board.start);
    const win = atSummit(board, state);
    const left = (board.limit || 128) - steps.length;
    const gust = gustAt(board, state);
    const missing = board.banners.filter((_, i) => !(state.flags & (1 << i)));
    const shelter = board.shelters.includes(state.at);
    const valid = [state.at - 4, state.at + 1, state.at + 4, state.at - 1].filter(tile => climb(board, state, tile));
    const describe = (to: number) => to === state.at ? 'wait' : compass[bridgeDirection(state.at, to)];
    const bridgeTo = (to: number) => board.bridges.find(({ a, b }) => a === state.at && b === to || b === state.at && a === to);
    const waitFor = (to: number) => {
        const edge = bridgeTo(to);
        if (!edge || win || !left || valid.includes(to)) return '';
        const dir = bridgeDirection(state.at, to);
        const need = edge.silk ? 'Red silk needs a ' + compass[dir] + 'ward gust.' : 'The wind blows against you.';
        if (!shelter) return need + ' Find a roof to wait under.';
        let waiting = state;
        for (let beats = 1; beats < board.gusts.length; beats++) {
            waiting = climb(board, waiting, state.at)!;
            if (!climb(board, waiting, to)) continue;
            if (beats >= left) return need + ' You need ' + (beats + 1) + ' beats to wait and cross. Undo a beat or try another bridge.';
            return need + ' Wait ' + beats + (beats === 1 ? ' beat' : ' beats') + ' to cross ' + describe(to) + '.';
        }
        return need;
    };
    const choose = (to: number) => {
        if (busy || win || !left) return;
        const next = climb(board, state, to);
        if (!next) {
            guide(to === state.at ? 'You’re exposed. Only a roof lets you wait.' : waitFor(to) || 'No bridge here. Look for a rope to the next landing.');
            return;
        }
        const flag = next.flags !== state.flags;
        playGameSfx(flag ? 'chapter-seal' : 'evade', { gain: flag ? .42 : .25, playbackRate: .87 + gust * .09 });
        revise([...steps, to], flag ? board.reverse ? 'Pennant taken. The forecast reverses. Wind now blows ' + compass[gustAt(board, next)] + '.' : 'Pennant taken.'
            : to === board.summit && !atSummit(board, next) ? 'Collect every pennant before returning to the summit.' : '');
    };
    const hint = () => {
        const path = mountainRoute(board, state);
        if (!path || path.length > left) return guide('No route left in time. Undo a beat or reset.');
        guide(path[0] === state.at ? 'Wait under this roof. The next gust blows ' + compass[gustAt(board, state, 1)] + '.'
                : 'Cross ' + describe(path[0]!) + (missing.includes(path[0]!) ? ' to take the pennant.' : ' on this gust.'), path[0]);
    };
    return <section className="trial-panel gale-panel" aria-label="Wind bridges" onKeyDown={e => {
        const delta = keyStep[e.key];
        if (delta && !e.altKey && !e.metaKey && !e.ctrlKey) { e.preventDefault(); choose(state.at + delta); }
    }}>
        <TrialHeader element="Wind" phase={phase} title={galeTrials[phase]}/>
        <p>{phase === 0 ? 'Take the red pennant to the peak. Tap a gold ring or use arrow keys. Cross with the wind or sideways. Wait only under a roof.'
            : 'Collect every pennant, then reach the peak. Headwinds block crossings. Wait under a roof to change the wind.'}
            {phase >= 2 && ' On red ropes, move with the wind.'}
            {board.reverse && ' Each new pennant reverses the forecast.'}</p>
        <div className="gale-forecast">
            <span>Now <b>{arrows[gust]}</b> {compass[gust]}</span>
            <span>{board.reverse && missing.length ? 'If no pickup' : 'Next'} {[1, 2, 3].map(i => <b key={i} aria-label={compass[gustAt(board, state, i)]}>{arrows[gustAt(board, state, i)]}</b>)}</span>
        </div>
        <div className="trial-board gale-range" role="group" aria-label="Mountain paths" tabIndex={0}>
            <svg className="gale-spans" viewBox="0 0 400 400" aria-hidden="true">
                {board.bridges.map(({ a, b, silk }) => {
                    const x = a % 4 * 100 + 50, y = Math.floor(a / 4) * 100 + 50;
                    const angle = (bridgeDirection(a, b) - 1) * 90;
                    return <g key={a + '-' + b} transform={'translate(' + x + ' ' + y + ') rotate(' + angle + ')'}>
                        <use href={trialArt + 'bridge'} color={silk ? '#e04c27' : '#bf9863'} stroke={silk ? '#b32912' : '#493425'}/>
                        {silk && <path d="M50 -9L59 0L50 9L41 0Z" fill="#ffe4b3" stroke="#862911" strokeWidth="3"/>}
                    </g>;
                })}
            </svg>
            <div className="gale-wind" aria-hidden="true" style={{ transform: 'rotate(' + (gust - 1) * 90 + 'deg)' }}><i key={steps.length}/></div>
            {Array.from({ length: 16 }, (_, tile) => {
                const player = tile === state.at, roof = board.shelters.includes(tile), summit = tile === board.summit;
                const flag = missing.includes(tile), open = valid.includes(tile);
                const blocked = waitFor(tile);
                return <button key={tile} type="button" data-landing={tile} data-open={open} data-player={player} tabIndex={-1}
                    disabled={busy || win || !left || (!open && !player && !blocked)}
                    data-hint={hinted === tile && !player} title={blocked || undefined}
                    aria-label={[player ? 'You' : open ? 'Cross ' + describe(tile) : 'Landing', flag && 'red pennant', summit && 'summit', roof && 'shelter', blocked].filter(Boolean).join(', ')}
                    onClick={event => { event.currentTarget.parentElement?.focus({ preventScroll: true }); choose(tile); }}>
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
        <TrialControls element="Wind" phase={phase} trial={trial} done={win} onClose={onClose} onHint={left ? hint : undefined}>
            <button className="gale-main" data-hint={hinted === state.at} disabled={busy || !shelter || !left} onClick={() => choose(state.at)}>Wait</button>
        </TrialControls>
    </section>;
}
