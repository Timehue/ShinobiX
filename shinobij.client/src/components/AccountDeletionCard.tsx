import { useCallback, useEffect, useRef, useState } from 'react';
import { gameConfirm } from './GameAlert';
import { capturePlayerSession } from '../authFetch';
import { confirmedDeletionStatus, type DeletionStatus } from '../lib/account-deletion-client';

async function fetchDeletionStatus(playerName: string, owner: AbortSignal, action?: 'request' | 'cancel'): Promise<DeletionStatus> {
    const signal = AbortSignal.any([owner, AbortSignal.timeout(15_000)]);
    const response = await fetch('/api/player/account-deletion', action ? {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }), signal,
    } : { signal });
    const data = await response.json().catch(() => null);
    if (!response.ok || !confirmedDeletionStatus(data, playerName, action)) {
        throw new Error(typeof data?.error === 'string' && data.error || 'Could not verify the request. Check deletion status before trying again.');
    }
    return data;
}

export function AccountDeletionCard({ playerName, onDelete }: { playerName: string; onDelete: () => Promise<void> }) {
    const [status, setStatus] = useState<DeletionStatus | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [remaining, setRemaining] = useState(0);
    const pending = useRef(false);
    const lifetime = useRef<AbortController | null>(null);

    const showStatus = useCallback((data: DeletionStatus) => {
        setRemaining(data.availableAt === null ? 0 : Math.max(0, data.availableAt - data.serverNow));
        setStatus(data);
        setError('');
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        const current = capturePlayerSession();
        lifetime.current = controller;
        void fetchDeletionStatus(playerName, controller.signal).then(data => {
            if (!controller.signal.aborted && current()) showStatus(data);
        }).catch(() => {
            if (!controller.signal.aborted && current()) setError('Could not load deletion status. Please retry.');
        });
        return () => controller.abort();
    }, [playerName, showStatus]);

    useEffect(() => {
        if (!status?.availableAt || status.ready) return;
        const duration = status.availableAt - status.serverNow;
        const start = performance.now();
        const timer = window.setInterval(() => {
            const left = Math.max(0, duration - (performance.now() - start));
            setRemaining(left);
            if (!left) window.clearInterval(timer);
        }, 1000);
        return () => window.clearInterval(timer);
    }, [status]);

    async function act(action: 'request' | 'cancel' | 'delete' | 'retry') {
        const signal = lifetime.current?.signal;
        if (pending.current || !signal || signal.aborted) return;
        const current = capturePlayerSession();
        pending.current = true;
        setBusy(true);
        try {
            if (action === 'request' && !await gameConfirm('Start the 24-hour waiting period? You can cancel it in Settings. After the wait, return here to confirm permanent deletion.', { title: 'Request account deletion', confirmLabel: 'Start 24-hour wait', danger: true, signal })) return;
            if (signal.aborted || !current()) return;
            if (action === 'delete') {
                await onDelete();
                if (signal.aborted || !current()) return;
            }
            const status = await fetchDeletionStatus(playerName, signal, action === 'request' || action === 'cancel' ? action : undefined);
            if (!signal.aborted && current()) showStatus(status);
        } catch (err) {
            if (!signal.aborted && current()) {
                setStatus(null);
                setError(err instanceof Error && err.name !== 'TimeoutError' ? err.message : 'Could not confirm the request. Please retry.');
            }
        } finally { pending.current = false; if (!signal.aborted) setBusy(false); }
    }

    const waiting = !!status?.availableAt && remaining > 0;
    const minutes = Math.ceil(remaining / 60_000);
    return <section className="settings-section settings-danger" aria-labelledby="deletion-heading">
        <h2 id="deletion-heading">Delete account</h2>
        <p>Deletion permanently removes your character, save, and sign-in details. Request it first, wait 24 hours, then return here to confirm. Nothing is deleted automatically.</p>
        {!status && !error && <p role="status">Checking deletion status…</p>}
        {status?.availableAt ? <>
            <p>{waiting ? `Waiting period: ${Math.floor(minutes / 60)}h ${minutes % 60}m remaining.` : 'The waiting period has ended. You can now confirm deletion.'}</p>
            <p className="hint">Available after {new Date(status.availableAt).toLocaleString()}. You can keep playing or cancel the request.</p>
            <div className="settings-actions">
                <button disabled={busy} onClick={() => void act('cancel')}>Cancel deletion request</button>
                <button className="danger-button" disabled={busy || waiting} onClick={() => void act('delete')}>Delete account permanently</button>
            </div>
        </> : status && <button className="danger-button" disabled={busy} onClick={() => void act('request')}>Request account deletion</button>}
        {error && <div role="alert"><p>{error}</p><button disabled={busy} onClick={() => void act('retry')}>Retry deletion status</button></div>}
    </section>;
}
