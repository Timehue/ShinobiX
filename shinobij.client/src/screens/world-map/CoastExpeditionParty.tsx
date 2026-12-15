/*
 * The expedition's ready room, shown before setting out (api/coast/expedition-party.ts).
 * Up to three players go together; the host sets out for everyone. The Broken
 * Banner's Rally Standard opens the room to the faction without invitations.
 */
import { useState } from "react";
import type { CoastExpPartyState } from "../../lib/coast-expedition-api";
import { GameArtIcon } from "../../components/GameArtIcon";
import { COAST_RALLY_STANDARD_ART } from "../../lib/coast-faction-art";

type Props = {
    /** The player's slug, as the server names the host and members. */
    me: string;
    state: CoastExpPartyState;
    busy: boolean;
    trial: boolean;
    act: (action: string, extra?: Record<string, unknown>) => void;
};

export default function CoastExpeditionParty({ me, state, busy, trial, act }: Props) {
    const [code, setCode] = useState("");
    const [target, setTarget] = useState("");
    const { party, invitations, rallies, entry } = state;
    const bannerPledged = entry.pledge === entry.rallyFaction;

    if (!party) {
        return <section className="coast-room-duty">
            <h4><GameArtIcon kind="clanRoster" size={26} /> Go with a party</h4>
            <p>The host sets out with one or two allies. {trial ? 'Trials leave everyone’s daily run intact.' : 'Each member uses one daily run.'}</p>
            <button type="button" disabled={busy} onClick={() => act("create")}>Form a party</button>
            <form className="coast-record-form" onSubmit={(event) => { event.preventDefault(); if (code.trim()) act("join", { inviteCode: code.trim().toUpperCase() }); }}>
                <label htmlFor="coast-exp-join">Join code (8 characters)
                    <input id="coast-exp-join" spellCheck={false} autoCapitalize="characters" value={code} maxLength={8} autoComplete="off" onChange={(event) => setCode(event.target.value)} /></label>
                <button type="submit" disabled={busy || code.trim().length !== 8}>Join</button>
            </form>
            {invitations.map((invite) => <div key={invite.partyId}>
                <p>{invite.hostDisplayName} invites you ({invite.memberCount} in the party).</p>
                <div className="coast-record-actions">
                    <button type="button" disabled={busy} onClick={() => act("accept", { partyId: invite.partyId })}>Join</button>
                    <button type="button" disabled={busy} onClick={() => act("decline", { partyId: invite.partyId })}>Decline</button>
                </div>
            </div>)}
            {rallies.map((call) => <div key={call.partyId}>
                <p><img src={COAST_RALLY_STANDARD_ART} alt="" width={32} height={32} style={{ verticalAlign: "middle", marginRight: 6 }} />{call.byName} planted a Rally Standard: {call.hostName}'s party ({call.members.length} of {call.max}).</p>
                <div className="coast-record-actions">
                    <button type="button" disabled={busy} onClick={() => act("answer", { partyId: call.partyId })}>Answer the rally</button>
                </div>
            </div>)}
        </section>;
    }

    const host = party.hostSlug === me;
    const mine = party.members.find((member) => member.slug === me);
    const versioned = { partyId: party.id, expectedVersion: party.version };
    const room = party.members.length + party.invitedSlugs.length < party.max;
    return <section className="coast-room-duty">
        <h4><GameArtIcon kind="clanRoster" size={26} /> Your party ({party.members.length} of {party.max})</h4>
        <ul className="coast-record-list">
            {party.members.map((member) => <li key={member.slug} data-ready={member.ready || undefined}>
                <strong>{member.displayName}</strong>{member.slug === party.hostSlug ? " (host)" : ""}: {member.ready ? "ready" : "not ready"}.
                {host && member.slug !== me && <div className="coast-record-actions">
                    <button type="button" disabled={busy} onClick={() => act("kick", { ...versioned, target: member.slug })}>Remove</button></div>}
            </li>)}
            {party.invitedSlugs.map((slug) => <li key={"invited-" + slug}>
                <strong>{slug}</strong>: invited.
                {host && <div className="coast-record-actions">
                    <button type="button" disabled={busy} onClick={() => act("revoke-invite", { ...versioned, target: slug })}>Cancel invite</button></div>}
            </li>)}
        </ul>
        <p className="hint cr-code">Join code <strong>{party.inviteCode}</strong></p>
        {host && room && <form className="coast-record-form" onSubmit={(event) => { event.preventDefault(); if (target.trim()) { act("invite", { ...versioned, target: target.trim() }); setTarget(""); } }}>
            <label htmlFor="coast-exp-invite">Invite a player
                <input id="coast-exp-invite" value={target} maxLength={40} autoComplete="off" onChange={(event) => setTarget(event.target.value)} /></label>
            <button type="submit" disabled={busy || !target.trim()}>Invite</button>
        </form>}
        {party.rally
            ? <p className="hint"><img src={COAST_RALLY_STANDARD_ART} alt="" width={32} height={32} style={{ verticalAlign: "middle", marginRight: 6 }} />{party.rally.byName} planted the Rally Standard. Broken Banner allies can join without an invitation while there is room.</p>
            : bannerPledged && party.members.length < party.max && <>
                <p className="hint"><img src={COAST_RALLY_STANDARD_ART} alt="" width={32} height={32} style={{ verticalAlign: "middle", marginRight: 6 }} />Plant the Rally Standard and Broken Banner allies can join without an invitation. It needs your clan to fly the Broken Banner over a Fortified Dojo.</p>
                <div className="coast-record-actions"><button type="button" disabled={busy} onClick={() => act("rally", { partyId: party.id })}>Plant the Rally Standard</button></div>
            </>}
        <div className="coast-work-actions">
            <button type="button" disabled={busy} onClick={() => act(mine?.ready ? "unready" : "ready", versioned)}>{mine?.ready ? "Not ready" : "Ready"}</button>
            <button type="button" className="expedition-exit" disabled={busy} onClick={() => act("leave", versioned)}>Leave the party</button>
        </div>
        {!host && <p className="hint">The host sets out once everyone is ready.</p>}
    </section>;
}
