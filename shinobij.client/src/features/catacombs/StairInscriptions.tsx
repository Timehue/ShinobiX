import { useRef } from 'react';
import { GameArtIcon } from '../../components/GameArtIcon';
import { STAIR_SIGNS, stairRuleFits, stairRuleText, type StairSign } from '../../../../shared/catacombs-inscriptions';
import { playGameSfx } from '../../lib/game-audio';
import type { useStairInscriptions } from './use-stair-inscriptions';

export function StairInscriptions({ book }: { book: ReturnType<typeof useStairInscriptions> }) {
    const panel = useRef<HTMLDetailsElement>(null);
    const { clues, count, cipher, answer, selected, solved, bosses, target, leg, floor, change } = book;
    if (!clues || !cipher) return null;
    const close = () => {
        if (!panel.current) return;
        panel.current.open = false;
        panel.current.querySelector('summary')?.focus({ preventScroll: true });
    };
    const place = (next: StairSign[]) => {
        const complete = cipher.order.every((s, i) => s === next[i]);
        playGameSfx(complete ? 'chapter-seal' : 'paper');
        change({ orders: [...book.orders, next], selected: undefined });
        if (complete) close();
    };
    const swap = (i: number) => {
        if (selected == null || selected === i) return change({ selected: selected === i ? undefined : i });
        const next = answer.slice();
        [next[selected], next[i]] = [answer[i]!, answer[selected]!];
        place(next);
    };
    const filled = answer.length === STAIR_SIGNS.length;
    return <details className="catacombs-inscriptions expedition-drawer" ref={panel}>
        <summary><GameArtIcon kind="scroll" size={25} />{solved ? target ? <>{target.name} · {leg?.text || 'No clear path'}</> : 'Boss bearings'
            : 'Stair inscriptions · ' + count + '/2'}</summary>
        {solved ? <>
            <p>Choose a boss to follow. Jade arrows mark the next turn on visible ground.</p>
            {bosses.map(b => <button key={b.tile} aria-pressed={b === target}
                onClick={() => { change({ pin: b.tile }); close(); }}>{b.name}</button>)}
            {target && <button onClick={() => { change({ pin: null }); close(); }}>Hide trail</button>}
        </> : <>
            <p>{count < 2 ? 'Stand on both marked stairs on this floor to read the clues for your party.'
                : 'Arrange the tablets from left to right to reveal a trail to a boss. Use each sign once.'}</p>
            {clues.map(clue => <p key={clue.tile}>
                <strong>{floor > 1 ? 'Up' : 'Down'} stair {clue.number}</strong> · {clue.read ? clue.rules.map(rule => {
                    const fits = stairRuleFits(rule, answer);
                    return <span key={stairRuleText(rule)} data-fits={filled ? fits : undefined}>
                        {filled && (fits ? '✓ ' : '✗ ')}{stairRuleText(rule)}{' '}
                    </span>;
                }) : 'Unseen'}
            </p>)}
            {count === 2 && <>
                <div className="catacombs-tablets">
                    {STAIR_SIGNS.map(sign => <button key={sign} disabled={answer.includes(sign)} onClick={() => place([...answer, sign])}>
                        <i data-sign={sign} aria-hidden="true" />{sign}
                    </button>)}
                </div>
                <div className="catacombs-order" role="group" aria-label="Tablet order">
                    {STAIR_SIGNS.map((_, i) => <button key={i} disabled={!answer[i] || answer.length < 2}
                        aria-pressed={selected === i} onClick={() => swap(i)}>
                        <small>{i + 1}</small><i data-sign={answer[i]} aria-hidden="true"/>{answer[i] ?? '—'}
                    </button>)}
                </div>
                <p role="status">{selected != null ? 'Swap ' + answer[selected] + ' with another placed tablet.'
                    : filled ? 'Out of order. Check the ✗ clues, then tap two placed tablets to swap them.'
                    : answer.length ? answer.join(' → ') + ' · Choose sign ' + (answer.length + 1) + '.' : 'Choose the first sign.'}</p>
                <button disabled={!answer.length} onClick={() => change({ orders: book.orders.slice(0, -1), selected: undefined })}>Undo</button>
                <button disabled={!answer.length} onClick={() => change({ orders: [], selected: undefined })}>Reset</button>
            </>}
        </>}
    </details>;
}
