import { useState } from 'react';
import { playGameSfx, type GameSfxCue } from '../lib/game-audio';
import { TRIALS, trialLights } from '../../../shared/elemental-trial';
import type { DungeonElement } from '../../../shared/elemental-dungeons';
import './elemental-trial.css';

const voices: Record<DungeonElement, GameSfxCue> = {
    Fire: 'impact-light', Water: 'floodbell', Wind: 'evade', Earth: 'quarry-knocks', Lightning: 'chakra-positive',
};

export function ElementalTrial({ element, token, onSolve, onClose }: {
    element: DungeonElement; token: string; onSolve: (mask: number) => Promise<void>; onClose: () => void;
}) {
    const [mask, setMask] = useState(0);
    const [busy, setBusy] = useState(false);
    const trial = TRIALS[element];
    const lights = trialLights(token, element, mask);
    return <section className="element-trial" aria-label={trial.name}>
        <img src={`/underground/trial-${element.toLowerCase()}-v1.webp`} alt="" />
        <div className="element-trial-body">
            <small>{element} · Gate hall</small>
            <h3>{trial.name}</h3>
            <p>{trial.action} Each lever reverses the seals listed below it.</p>
            <ol aria-live="polite">{trial.links.map((_, i) =>
                <li key={i} data-lit={!!(lights & (1 << i))}>{i + 1}<strong>{lights & (1 << i) ? trial.on : trial.off}</strong></li>
            )}</ol>
            <div className="element-levers">{trial.links.map((link, i) => {
                const changes = trial.links.flatMap((_, n) => link & (1 << n) ? [n + 1] : []).join(' · ');
                return <button key={i} disabled={busy} aria-pressed={!!(mask & (1 << i))}
                    aria-label={`Lever ${String.fromCharCode(65 + i)}, reverses seals ${changes}`} onClick={() => {
                        playGameSfx(voices[element], { gain: .45, playbackRate: .85 + i * .08, pan: (i - 2) * .2 });
                        setMask(mask ^ (1 << i));
                    }}>
                    {String.fromCharCode(65 + i)}<span>{changes}</span>
                </button>;
            })}</div>
            <p role="status">{lights === 31 ? 'The seals are aligned. The passage between the guardians can open.' : 'Open a shortcut between the Card Shrine and Beast Den, or take the long way through the hall.'}</p>
            <footer><button onClick={onClose}>Back to hall</button>
                {lights === 31 ? <button disabled={busy} onClick={async () => {
                    setBusy(true);
                    try { await onSolve(mask); } finally { setBusy(false); }
                }}>Open passage</button> : <button disabled={!mask} onClick={() => setMask(0)}>Reset levers</button>}
            </footer>
        </div>
    </section>;
}
