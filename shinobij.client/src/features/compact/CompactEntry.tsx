import { lazy, Suspense, useState, type ComponentProps, type ReactNode } from 'react';
import { CompactJournal } from './CompactJournal';
import { rememberCompactJournal, returningToCompact } from './compact-journal-state';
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

    function toggle() {
        rememberCompactJournal(character.name, !open);
        setOpen(!open);
    }
    function renderJournal(body: ReactNode, busy: boolean) {
        return <CompactJournal open={open} busy={busy} onToggle={toggle}>{body}</CompactJournal>;
    }
    if (!open) return renderJournal(null, false);
    return <Suspense fallback={renderJournal(<p role="status">Opening the case…</p>, true)}>
        <Casebook {...props} renderJournal={renderJournal} />
    </Suspense>;
}
