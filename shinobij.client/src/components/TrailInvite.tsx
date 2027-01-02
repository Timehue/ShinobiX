import { useEffect, useState } from 'react';
import type { RelayActivity } from '../../../shared/seal-relay';
import { visiblePoll } from '../lib/poll';
import { IncomingInvitations } from './PlayerInvitations';
import { readRelayInvitations, type RelayInvitation } from '../lib/relay-invitations';
import { GameArtIcon } from './GameArtIcon';
import './underground/expedition-ui.css';
import './seal-relay.css';

export function RelayInvitations({ player, activity, token, busy = false, select }: {
    player: string; activity: RelayActivity; token?: string; busy?: boolean; select: (entry: RelayInvitation) => void;
}) {
    const [entries, setEntries] = useState<RelayInvitation[]>([]);
    const [declining, setDeclining] = useState('');
    const [error, setError] = useState('');
    useEffect(() => {
        if (busy) return;
        const controller = new AbortController();
        const stop = visiblePoll(async () => {
            try {
                const response = await fetch('/api/dungeon/step', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
                    body: JSON.stringify({ action: 'relay', op: declining ? 'decline' : 'invitations',
                        activity, playerName: player, runToken: token, inviteId: declining || undefined }),
                });
                const data = await response.json();
                if (controller.signal.aborted) return;
                const next = response.ok && !data?.error ? readRelayInvitations(data?.invitations) : null;
                if (!next) throw new Error();
                setEntries(next);
                setError('');
            } catch {
                if (!controller.signal.aborted) setError('Could not check party invitations. Reconnecting…');
            } finally {
                if (!controller.signal.aborted && declining) setDeclining('');
            }
        }, 4000, .1, { immediate: true });
        return () => { controller.abort(); stop(); };
    }, [activity, player, token, busy, declining]);
    return <>
        {error && <p role="alert">{error}</p>}
        <IncomingInvitations invitations={entries} busy={busy || !!declining} acceptLabel={token ? 'Accept' : 'Select party'}
            accept={id => { const entry = entries.find(item => item.id === id); if (entry) select(entry); }}
            decline={setDeclining} />
    </>;
}

export function TrailInvite({ value, change, dungeon, player }: {
    value: string; change: (room: string, element?: RelayInvitation['element']) => void; dungeon?: boolean; player: string;
}) {
    const [open, setOpen] = useState(false);
    const [chosen, setChosen] = useState<RelayInvitation>();
    const selected = value && chosen?.room === value ? chosen : null;
    return <details className="expedition-ui expedition-drawer seal-relay trail-invite" onToggle={event => setOpen(event.currentTarget.open)}>
        <summary><GameArtIcon kind="clanRoster" size={25} />{selected
            ? [`${selected.host}'s party`, selected.detail].filter(Boolean).join(' · ') : 'Explore together · 2–3 players'}</summary>
        {selected ? <>
            <p>Enter through {dungeon ? 'the selected element’s door' : 'the standard shrine'} to join. Entry costs one key.</p>
            <button type="button" onClick={() => { change(''); setChosen(undefined); }}>Clear selection</button>
        </> : <>
            <p>One player enters first, creates a seal relay and invites the others by name. Each player spends one key on entry.</p>
            {open && <RelayInvitations key={player} player={player} activity={dungeon ? 'dungeon' : 'hollow'}
                select={entry => { setChosen(entry); change(entry.room, entry.element); }} />}
        </>}
    </details>;
}
