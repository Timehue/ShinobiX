import { useId } from "react";
import "./player-invitations.css";

export function InvitePlayers({ target, change, send, revoke, busy, pending, full, canSend = true }: {
    target: string;
    change: (name: string) => void;
    send: (name: string) => void;
    revoke?: (name: string) => void;
    canSend?: boolean;
    busy: boolean;
    pending: readonly string[];
    full: boolean;
}) {
    const input = useId();
    return <div className="player-invitations">
        {!full && <form onSubmit={event => {
            event.preventDefault();
            if (!busy && canSend && target.trim()) send(target.trim());
        }}>
            <label htmlFor={input}>Invite a player</label>
            <input id={input} value={target} disabled={busy} onChange={event => change(event.target.value)}
                maxLength={32} autoComplete="off" spellCheck={false} placeholder="Player name" />
            <button type="submit" disabled={busy || !canSend || !target.trim()}>Send invite</button>
        </form>}
        {pending.map(name => <div className="player-invitations-row" key={name}>
            <span><strong>{name}</strong> · Invited</span>
            <button type="button" disabled={busy} aria-label={`Cancel invitation for ${name}`} onClick={() => revoke?.(name)}>Cancel invite</button>
        </div>)}
    </div>;
}

export type PlayerInvitation = { id: string; host: string; detail?: string };

export function IncomingInvitations({ invitations, accept, decline, busy, acceptLabel = "Accept", canAccept = true }: {
    invitations: readonly PlayerInvitation[];
    accept: (id: string) => void;
    decline: (id: string) => void;
    busy: boolean;
    acceptLabel?: string;
    canAccept?: boolean;
}) {
    return <div className="player-invitations" aria-live="polite">
        {invitations.length === 0 ? <p>Invitations will appear here.</p> : invitations.map(invite =>
            <div key={invite.id} className="player-invitations-row">
                <span><strong>{invite.host}</strong> invited you{invite.detail && <> · {invite.detail}</>}</span>
                <div>
                    <button type="button" disabled={busy || !canAccept} onClick={() => accept(invite.id)}>{acceptLabel}</button>
                    <button type="button" disabled={busy} onClick={() => decline(invite.id)}>Decline</button>
                </div>
            </div>)}
    </div>;
}
