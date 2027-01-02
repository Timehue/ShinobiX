import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { equippedEmblem, markSharedTrail, rememberTrail, trailKey } from '../lib/trail-invite';
import { SEAL_RING, type RelayActivity, type RelayView } from '../../../shared/seal-relay';
import { playGameSfx } from '../lib/game-audio';
import { PartyGuardian } from './PartyGuardian';
import { GameArtIcon } from './GameArtIcon';
import { InvitePlayers } from './PlayerInvitations';
import { RelayInvitations } from './TrailInvite';
import { confirmedRelay } from '../lib/expedition-replies';
import { visiblePoll } from '../lib/poll';
import './seal-relay.css';

type RelayProps = {
    player: string; token: string; activity: RelayActivity; onClaim?: () => void;
    onTrail?: (view: RelayView | null) => void; position?: number; width?: number;
};

export function SealRelay(props: RelayProps) {
    return <RelayRoom key={JSON.stringify([props.activity, props.player, props.token])} {...props} />;
}

function RelayRoom({ player, token, activity, onClaim, onTrail, position, width }: RelayProps) {
    const storage = trailKey(activity, player);
    const [code, setCode] = useState(() => {
        try { return sessionStorage.getItem(storage) || ''; } catch { return ''; }
    });
    const [room, setRoom] = useState<RelayView | null>(null);
    const [restore] = useState(Boolean(code));
    const [open, setOpen] = useState(false);
    const [target, setTarget] = useState('');
    const [pending, setPending] = useState(false);
    const [note, setNote] = useState('');
    const [offline, setOffline] = useState(false);
    const ticket = useRef(0);
    const active = useRef(false);
    const claim = useRef(onClaim);
    const appliedClaim = useRef(false);
    // A finished action can outlive its map. Only the current visit may
    // update the reconnect hint or apply a shortcut to its own floor.
    useLayoutEffect(() => () => { ticket.current++; active.current = false; }, [activity, player, token]);
    useLayoutEffect(() => { claim.current = onClaim; });
    useEffect(() => { onTrail?.(room); }, [onTrail, room]);
    const round = room?.round;
    const invite = room?.code;
    const battleId = room?.battle?.id;
    const turn = room?.battle?.turn;
    const dungeon = activity === 'dungeon';
    const send = useCallback(async (op: string, sign?: number, options?: { target?: string; room?: string }) => {
        if (active.current) return;
        if (op !== 'poll') { setPending(true); active.current = true; }
        const id = ++ticket.current;
        const selected = options?.room || invite || code;
        try {
            const response = await fetch('/api/dungeon/step', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(12000),
                body: JSON.stringify({ action: 'relay', op, code: selected, target: options?.target, sign, round, battleId, turn, activity, playerName: player, runToken: token, emblem: equippedEmblem(player) }),
            });
            const data = await response.json() as { error?: string; relay?: RelayView | null };
            if (ticket.current !== id) return;
            setOffline(false);
            const reason = typeof data?.error === 'string' ? data.error : '';
            if (!response.ok || data?.error || (op === 'leave' ? data?.relay !== null
                : !confirmedRelay(data?.relay, activity, player, op === 'host' ? undefined : selected))) {
                setNote(reason || 'The relay did not respond.');
                if (response.status === 409 && (op === 'poll' || op === 'leave')
                    && ['Invalid run.', 'No open relay for this activity.', 'This relay is no longer available.', 'Another run holds this seat.', 'Join this relay first.'].includes(reason)) {
                    setRoom(null);
                    setCode('');
                    markSharedTrail(activity, token);
                    rememberTrail(activity, player, '');
                }
                return;
            }
            if (data.relay === undefined) return;
            setRoom(data.relay);
            if (op !== 'poll' || data.relay?.claimed) setNote('');
            else setNote(previous => previous === 'The relay did not respond.' ? '' : previous);
            if (op === 'invite' || op === 'leave') setTarget('');
            const next = data.relay?.code ?? '';
            markSharedTrail(activity, token, data.relay?.members.some(m => m.self && m.trail) ? next : undefined);
            setCode(next);
            rememberTrail(activity, player, next);
            if (round && data.relay && data.relay.round > round) playGameSfx('chapter-seal');
            else if (turn && data.relay?.battle && data.relay.battle.turn > turn) playGameSfx('impact-heavy');
            // The acknowledgement may have been lost after the server
            // opened the passage. A later poll confirms the same claim.
            if (data.relay?.claimed && !appliedClaim.current) {
                appliedClaim.current = true;
                claim.current?.();
            }
        } catch {
            if (ticket.current === id) setOffline(true);
        } finally {
            if (op !== 'poll' && ticket.current === id) { setPending(false); active.current = false; }
        }
    }, [activity, player, token, code, round, invite, battleId, turn]);

    const latest = useRef(send);
    useLayoutEffect(() => { latest.current = send; });
    useEffect(() => {
        if (!restore) return;
        const id = window.setTimeout(() => void latest.current('poll'), 0);
        return () => window.clearTimeout(id);
    }, [restore]);
    useEffect(() => {
        if (!invite && !code) return;
        return visiblePoll(() => send('poll'), battleId ? 1800 : 3000);
    }, [invite, code, send, battleId]);

    const self = room?.members.find(m => m.self);
    const picking = (type: 'answer' | 'signal') => <div className="seal-relay-signs" role="group"
        aria-label={type === 'signal' ? 'Send your clue' : 'Answer the received sign'}>
        {SEAL_RING.map((label, i) => <button key={label} aria-label={(type === 'answer' ? 'Choose ' : 'Send ') + label}
            data-received={type === 'answer' && room?.message === i}
            aria-pressed={type === 'signal' ? room?.sent === i : undefined} disabled={pending || (type === 'answer' && (room?.message == null || self?.ready))}
            onClick={() => void send(type, i)}>
            <img src={`/underground/seal-${label.toLowerCase()}-v1.webp`} alt="" width={40} height={40} />
            {label}
        </button>)}
    </div>;
    const explorers = room?.members.filter(m => m.trail && !m.self) ?? [];
    const bearing = (tile?: number) => {
        if (tile == null || position == null || !width) return '';
        const dx = tile % width - position % width;
        const dy = Math.floor(tile / width) - Math.floor(position / width);
        return [dy && Math.abs(dy) + (dy < 0 ? ' north' : ' south'), dx && Math.abs(dx) + (dx < 0 ? ' west' : ' east')].filter(Boolean).join(' · ') || 'Beside you';
    };
    return <>
    {!!explorers.length && <aside className="trail-party" aria-label="Exploration party">
        <div aria-live="polite">{room?.patrol && <small>Shared patrol · Each step moves the hunt</small>}{explorers.map(({ name, trail }) => <div key={name}>
            <strong>{name}</strong> {trail?.tile == null ? 'Floor ' + trail?.floor : bearing(trail.tile)}
            {trail?.foe && <small> · Fighting {trail.foe.name}</small>}
            {trail?.call && <b>{trail.call === 'help' ? 'Needs help' : 'Regroup'}</b>}
        </div>)}</div>
        <button disabled={pending} onClick={() => void send('help')}>Help</button>
        <button disabled={pending} onClick={() => void send('regroup')}>Regroup</button>
        {self?.trail?.call && <small role="status">Signal sent</small>}
    </aside>}
    <details className="seal-relay expedition-drawer" onToggle={event => setOpen(event.currentTarget.open)}>
        <summary><GameArtIcon kind="clanRoster" size={25} />Co-op seal relay · {room ? room.members.length + '/3' : '2–3 players'}{room?.battle && ' · Battle in progress'}</summary>
        {!room ? <>
            <p>Invite teammates before they enter through {dungeon ? 'the same elemental door' : 'the standard shrine on floor one'}. Players already inside can also accept here to join the puzzle.</p>
            <p>{dungeon ? 'Open the passage between the guardians for each player.' : 'Earn eight steps of protection from roaming hunters once per dive.'}</p>
            {code ? <p role="status">Restoring your party…</p> : <>
                <button disabled={pending} onClick={() => void send('host')}>Create relay</button>
                {open && <RelayInvitations activity={activity} player={player} token={token} busy={pending}
                    select={entry => void send('join', undefined, { room: entry.room })} />}
            </>}
        </> : <>
            <p>Ends {new Date(room.expires).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})}</p>
            {!room.round && room.members[0] === self && <>
                <p>Choose a puzzle or a party guardian. Both earn {dungeon ? 'the shortcut' : 'eight steps of hunter protection'}.</p>
                <InvitePlayers target={target} change={setTarget} busy={pending} pending={room.invited ?? []}
                    full={room.members.length + (room.invited?.length ?? 0) >= 3}
                    send={name => void send('invite', undefined, { target: name })}
                    revoke={name => void send('revoke-invite', undefined, { target: name })} />
            </>}
            {!!explorers.length && <p>Fight the same {dungeon ? 'Warden' : 'hunter or boss'} together to share damage. {dungeon ? 'Land a hit and break your own Holds.' : 'Finish hunters yourself. For bosses, land a hit and clear your required phases.'} One finishing blow wins the boss fight for everyone alive and ready. Retries are solo.</p>}
            <p>{room.members.map(m => m.name + (m.title ? ' — ' + m.title : '') + (m.away ? ' (away)' : m.ready ? ' (ready)' : '')).join(' · ')}</p>
            {room.feedback && <p role="status">{room.feedback}</p>}
            {room.battle ? <PartyGuardian battle={room.battle} members={room.members} pending={pending} send={send} />
            : !room.round ? room.members[0] === self ? <>
                <button disabled={pending || room.members.length < 2} onClick={() => void send('start')}>Begin relay</button>
                {explorers.length > 0 && explorers.length === room.members.length - 1 &&
                    <button disabled={pending} onClick={() => void send('summon')}>Challenge party guardian</button>}
                </> : <p>Waiting for the host to begin.</p>
            : room.round <= 3 ? <>
                <strong>Seal {room.round} of 3</strong>
                <p>The signs form a ring. Right from Pine is Rain. Left from Rain is Pine.</p>
                <p>Send to {room.to} · {room.clue}</p>
                {picking('signal')}
                {room.sent != null && <p>Sent {SEAL_RING[room.sent]} to {room.to}.</p>}
                <p className="seal-relay-answer" aria-live="polite"><strong>Your answer</strong> · {self?.ready
                    ? 'Locked in. Waiting for the party.'
                    : room.message == null
                    ? 'Waiting for ' + room.from + ' to send a sign.'
                    : room.from + ' sent ' + SEAL_RING[room.message] + '. ' + (room.shift
                        ? 'Count ' + Math.abs(room.shift) + (room.shift < 0 ? ' left' : ' right') + ' from the marked sign, starting with its neighbor.'
                        : 'Choose that same sign below.')}</p>
                {!self?.ready && picking('answer')}
            </> : room.claimed ? <p>Seal restored. {dungeon ? 'The passage is open.' : 'Your ward has been applied.'}</p>
                : <button disabled={pending} onClick={() => void send('claim')}>{dungeon ? 'Open passage' : 'Ward off hunters'}</button>}
            {room.round < 4 && room.members.some(m => m.away) && <button disabled={pending} onClick={() => void send('reset')}>Release away seats</button>}
            {room.round < 4 && <p>After a minute away your seat can be released. Leaving resets the challenge for the party.</p>}
            <button disabled={pending} onClick={() => void send('leave')}>Leave relay</button>
        </>}
        {offline ? <p role="alert">Connection lost. Try again to resume the relay.</p> : note && <p role="alert">{note}</p>}
    </details></>;
}
