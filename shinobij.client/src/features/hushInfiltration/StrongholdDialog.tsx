import { useRef, type ReactNode } from 'react';
import { usePriorityNativeModal } from '../../lib/use-priority-native-modal';
import '../../components/underground/expedition-ui.css';
import './stronghold.css';

/** Native modal supplies focus containment, focus restoration and inert background. */
export function StrongholdDialog({ title, children, onClose, busy = false }: {
    title: string; children: ReactNode; onClose: () => void; busy?: boolean;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    usePriorityNativeModal(dialog);
    // Dismiss only this view. Its parent still owns any submitted action and
    // must reconcile the response even after the dialog is gone.
    return <dialog ref={dialog} className="stronghold-dialog expedition-ui" aria-label={title} aria-busy={busy}
        onCancel={event => { event.preventDefault(); onClose(); }}
        onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
        <div className="stronghold-dialog-content expedition-menu">
            <div className="stronghold-dialog-heading"><h2>{title}</h2><button className="secondary" aria-label="Close dialog" onClick={onClose}>×</button></div>
            {children}
        </div>
    </dialog>;
}
