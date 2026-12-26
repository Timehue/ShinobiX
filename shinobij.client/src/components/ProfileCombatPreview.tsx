import { useEffect, useRef, useState } from 'react';
import { MODEL_MEDALLIONS } from '../../../shared/model-medallions';
import type { PlayerModel } from '../../../shared/player-model-ref';
import { useBattlefieldModelSprite } from '../lib/use-battlefield-model-sprite';
import { castFlight } from '../lib/battlefield-cues';
import { playBattlefieldReaction } from '../lib/battlefield-reactions';

/** Load only on request. A preview reads the same verified files and pose
 * clock as the board, without starting another generation or equipping it. */
export function ProfileCombatPreview({ model }: { model: PlayerModel }) {
    const [open, setOpen] = useState(false);
    return <>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Hide combat preview' : 'Preview combat'}
        </button>
        {open && <Fighter model={model} />}
    </>;
}

function Fighter({ model }: { model: PlayerModel }) {
    const sprite = useBattlefieldModelSprite(model);
    const stage = useRef<HTMLDivElement>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const [slow, setSlow] = useState(false);
    useEffect(() => {
        if (sprite) return;
        const timer = window.setTimeout(() => setSlow(true), 8000);
        return () => window.clearTimeout(timer);
    }, [sprite]);
    useEffect(() => {
        if (!sprite) return;
        let dispose: (() => void) | undefined;
        let closed = false;
        void import('../lib/battlefield-motion').then(({ mountBattleMotion }) => {
            if (!closed && stage.current && canvas.current)
                dispose = mountBattleMotion(stage.current, canvas.current, sprite.url, undefined, sprite);
        }).catch(() => { /* The model's combat still remains visible. */ });
        return () => { closed = true; dispose?.(); };
    }, [sprite]);
    if (!sprite) return <small role="status">{slow ? 'Combat preview unavailable.' : 'Loading combat preview…'}</small>;
    const weapon = sprite.combatWeapon && MODEL_MEDALLIONS[sprite.combatWeapon];
    function play(kind: 'lunge' | 'hit' | 'heavy' | 'cast' | 'heal' | 'ko') {
        if (!stage.current) return;
        const board = stage.current.parentElement;
        if (!board) return;
        const struck = kind === 'hit' || kind === 'heavy' || kind === 'ko';
        playBattlefieldReaction(stage.current, kind, { x: struck ? -1 : 1, y: 0 }, kind === 'cast'
            ? { flight: castFlight(4), key: 'water',
                point: { x: board.clientWidth - 22, y: stage.current.offsetTop + stage.current.offsetHeight * .4 } }
            : { key: kind === 'heal' ? 'heal' : 'impact', preview: true });
    }
    return <section className="model-combat-preview" aria-label="Combat preview">
        <strong>{weapon?.name ?? 'Unarmed'}</strong>
        <div className="model-combat-stage">
            <div ref={stage} role="img" aria-label="Combat stance">
                <img src={sprite.url} alt="" />
                <canvas ref={canvas} width={160} height={160} />
            </div>
            <div className="profile-model-slots">
                <button type="button" onClick={() => play('lunge')}>{weapon ? 'Strike' : 'Punch'}</button>
                <button type="button" onClick={() => play('cast')}>Cast</button>
                <button type="button" onClick={() => play('heal')}>Heal</button>
                <button type="button" onClick={() => play('hit')}>Hit</button>
                <button type="button" onClick={() => play('heavy')}>Heavy hit</button>
                <button type="button" onClick={() => play('ko')}>Defeat</button>
            </div>
        </div>
    </section>;
}
