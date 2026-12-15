import { useRef } from 'react';
import { GameArtIcon } from '../../components/GameArtIcon';
import { STAIR_SIGNS } from '../../../../shared/catacombs-inscriptions';
import { playGameSfx } from '../../lib/game-audio';
import type { useStairInscriptions } from './use-stair-inscriptions';

export function StairInscriptions({ book }: { book: ReturnType<typeof useStairInscriptions> }) {
    const panel = useRef<HTMLDetailsElement>(null);
    const { clues, count, cipher, answer, solved, bosses, target, leg, floor, change } = book;
    if (!clues || !cipher) return null;
    const close = () => {
        if (!panel.current) return;
        panel.current.open = false;
        panel.current.querySelector('summary')?.focus({ preventScroll: true });
    };
    return <details className="catacombs-inscriptions expedition-drawer" ref={panel}>
        <summary><GameArtIcon kind="scroll" size={25} />{solved ? target ? <>{target.name} · {leg?.text || 'No clear path'}</> : 'Boss bearings'
            : 'Stair inscriptions · ' + count + '/2'}</summary>
        {solved ? <>
            <p>Choose a boss to follow. Jade arrows mark the next turn on visible ground.</p>
            {bosses.map(b => <button key={b.tile} aria-pressed={b === target}
                onClick={() => { change({ pin: b.tile }); close(); }}>{b.name}</button>)}
            {target && <button onClick={() => { change({ pin: null }); close(); }}>Hide trail</button>}
        </> : <>
            <p>{count < 2 ? 'Find the marked stairs. Stand on each one to read it for the party. Stay on this floor.' : 'Arrange the four tablets from first to last.'}</p>
            {clues.map(clue => <p key={clue.tile}>
                <strong>{floor > 1 ? 'Up' : 'Down'} stair {clue.number}</strong> · {clue.read ? clue.text : 'Unseen'}
            </p>)}
            {count === 2 && <>
                <div className="catacombs-tablets">
                    {STAIR_SIGNS.map(sign => <button key={sign} disabled={answer.includes(sign)}
                        onClick={() => {
                            const next = [...answer, sign];
                            const complete = cipher.order.every((s, i) => s === next[i]);
                            playGameSfx(complete ? 'chapter-seal' : 'paper');
                            change({ answer: next });
                            if (complete) close();
                        }}>
                        <i data-sign={sign} aria-hidden="true" />{sign}
                    </button>)}
                </div>
                <p role="status">{answer.join(' → ') || 'Choose the first sign.'}
                    {answer.length === 4 && ' · Out of order. Undo a sign or reset.'}</p>
                <button disabled={!answer.length} onClick={() => change({ answer: answer.slice(0, -1) })}>Undo</button>
                <button disabled={!answer.length} onClick={() => change({ answer: [] })}>Reset</button>
            </>}
        </>}
    </details>;
}
