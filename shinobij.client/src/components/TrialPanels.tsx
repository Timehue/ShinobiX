import type { ReactNode } from 'react';
import type { useTrial } from './use-trial';
import { guardians, type TrialElement } from './trial-art';
import './trial-panels.css';
import './gale-monastery.css';
import './mason-vault.css';
import './storm-temple.css';
import './bell-shrine.css';
import './furnace-circuit.css';

type TrialProps = { element: TrialElement; phase: number };

export function TrialRecord({ element, onClose, children }: {
    element: TrialElement; onClose?: () => void; children?: ReactNode;
}) {
    const { art, alt, name, story, figure, panel, room } = guardians[element];
    const picture = <figure className={figure}>
        <img src={art} alt={alt}/>
        <figcaption><strong>The {name}</strong>{story}</figcaption>
    </figure>;
    if (!onClose) return picture;
    return <section className={'trial-panel ' + panel}>
        <p role="status">Expedition journal · Illustration unlocked</p>
        {picture}{children}
        <footer><button onClick={onClose}>Return to {room}</button></footer>
    </section>;
}

export function TrialHeader({ element, phase, title }: TrialProps & { title: string }) {
    const { art, name } = guardians[element];
    return <header>
        {phase > 0 && <img src={art} alt=""/>}
        <small>{phase ? name + (element === 'Water' ? ' · Crossing ' : ' · Trial ') + phase + ' / 3' : element + ' · Gate Hall'}</small>
        <h3>{title}</h3>
    </header>;
}

type Controls = Pick<ReturnType<typeof useTrial>, 'busy' | 'steps' | 'submit' | 'undo' | 'hinted'>;
export function TrialControls({ trial, element, phase, done, onClose, onHint, undo = trial.undo, lift, children }: TrialProps & {
    trial: Controls; done: boolean; onClose: () => void; onHint?: () => void;
    undo?: (reset: boolean) => void; lift?: () => void; children?: ReactNode;
}) {
    const { busy, steps, submit, hinted } = trial;
    const { finish, back } = guardians[element];
    const locked = busy || !steps.length;
    const main = element === 'Water' ? 'tide-main' : element === 'Fire' ? 'kiln-main' : 'gale-main';
    return <footer>
        <button onClick={onClose}>{phase ? element === 'Fire' ? 'Leave duel' : 'Leave' : back}</button>
        <button disabled={locked} onClick={() => undo(true)}>Reset</button>
        <button data-hint={hinted === 'undo'} disabled={locked} onClick={() => undo(false)}>Undo</button>
        {lift && <button disabled={locked} onClick={lift}>Lift line</button>}
        {done ? <button className={main} disabled={busy} onClick={submit}>{phase ? finish : 'Open passage'}</button>
            : <><button disabled={busy || !onHint} onClick={onHint}>Hint</button>{children}</>}
    </footer>;
}
