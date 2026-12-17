import { lazy, Suspense, useState, type ComponentProps, type ReactNode } from 'react';
import { compactAcademyLevel, COMPACT_MIN_LEVEL } from '../../../../shared/compact-entry';
import { rememberCompactJournal, returningToCompact } from './compact-client';
import { compactScriptReady } from '../../../../shared/compact-script';
import './compact.css';

// Merely visiting the Logbook should not import the tactical arena, dungeon
// generator, painted terrain, or any of the story script. The active case
// mounts directly on a return visit, including after a mid-fight reload.
// The production build ships the fixed scenes as JSON (compactScriptReady).
const Casebook = lazy(() => Promise.all([import('./CompactCasebook'), compactScriptReady()]).then(([m]) => m));
type Props = Omit<ComponentProps<typeof Casebook>, 'renderJournal'>;

export default function CompactEntry(props: Props) {
    const { character } = props;
    const [open, setOpen] = useState(() => returningToCompact(character.name) || !!character.compactCase?.encounter);
    if (character.level < COMPACT_MIN_LEVEL && (!compactAcademyLevel(character.level)
        || (character.firstContract && !character.firstContract.acknowledgedAt))) return null;

    function toggle() {
        rememberCompactJournal(character.name, !open);
        setOpen(!open);
    }
    function renderJournal(body: ReactNode, busy: boolean) {
        return <section className="summary-box mission-board-section compact-casebook" aria-label="The Compact">
            <div className="compact-heading"><div><h3>The Compact</h3><p className="hint">An optional Cinderhold investigation.</p></div>
                <button type="button" aria-expanded={open} onClick={toggle} disabled={busy}>{open ? 'Close case' : 'Open case'}</button></div>
            {body}
        </section>;
    }
    if (!open) return renderJournal(null, false);
    return <Suspense fallback={renderJournal(<p role="status">Opening the case…</p>, true)}>
        <Casebook {...props} renderJournal={renderJournal} />
    </Suspense>;
}
