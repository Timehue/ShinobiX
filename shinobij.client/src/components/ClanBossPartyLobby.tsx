import { playerSlug as accountSlug } from "../lib/utils";
import type { ClanBossPartyEnvelope, ClanBossPartyView } from "../../../shared/clan-boss-operation";

export type ClanBossPartyAction = (action: string, extras?: { target?: string; visibility?: "public" | "private"; ping?: string }) => void;

function PartySummary({ party, actionLabel, busy, onAction }: { party: ClanBossPartyView; actionLabel: string; busy: boolean; onAction: () => void }) {
    return (
        <div className="operation-finder-row">
            <div>
                <strong>{party.members.length}/4 shinobi</strong>
                <span>{party.members.map((member) => member.displayName).join(", ")}</span>
            </div>
            <button type="button" disabled={busy} onClick={onAction}>{actionLabel}</button>
        </div>
    );
}

export function ClanBossPartyLobby({
    envelope,
    playerSlug,
    clanmates,
    busy,
    onAction,
    onStart,
}: {
    envelope: ClanBossPartyEnvelope;
    playerSlug: string;
    clanmates: string[];
    busy: boolean;
    onAction: ClanBossPartyAction;
    onStart: () => void;
}) {
    const party = envelope.party;
    if (!party) {
        return (
            <section className="operation-lobby" aria-labelledby="operation-lobby-title">
                <div className="operation-lobby-heading">
                    <div><h4 id="operation-lobby-title">Operation Party</h4><p>Clanmates must join and mark themselves ready before the assault can begin.</p></div>
                    <span className="operation-population">{envelope.population.publicParties} open {envelope.population.publicParties === 1 ? "party" : "parties"} · {envelope.population.openSeats} seats</span>
                </div>
                {envelope.invitations.length > 0 ? (
                    <div className="operation-finder-list">
                        <h5>Invitations</h5>
                        {envelope.invitations.map((invite) => (
                            <div className="operation-invite-row" key={invite.id}>
                                <PartySummary busy={busy} party={invite} actionLabel="Accept" onAction={() => onAction("join", { target: invite.id })} />
                                <button type="button" className="operation-link-button" disabled={busy} onClick={() => onAction("decline", { target: invite.id })}>Decline</button>
                            </div>
                        ))}
                    </div>
                ) : null}
                {envelope.publicParties.length > 0 ? (
                    <div className="operation-finder-list">
                        <h5>Clan Finder</h5>
                        {envelope.publicParties.map((candidate) => <PartySummary busy={busy} key={candidate.id} party={candidate} actionLabel="Join" onAction={() => onAction("join", { target: candidate.id })} />)}
                    </div>
                ) : <p className="operation-empty">No public clan parties are waiting. Create a party or ask a clanmate to start one.</p>}
                <div className="operation-create-actions">
                    <button type="button" disabled={busy} onClick={() => onAction("create", { visibility: "public" })}>Create public party</button>
                    <button type="button" disabled={busy} onClick={() => onAction("create", { visibility: "private" })}>Create private / solo party</button>
                </div>
            </section>
        );
    }

    const self = party.members.find((member) => member.slug === playerSlug);
    const isLeader = party.leaderSlug === playerSlug;
    const leader = party.members.find((member) => member.slug === party.leaderSlug);
    const isPreStart = party.status === "forming" || party.status === "queued";
    const availableInvites = clanmates.filter((name) => {
        const slug = accountSlug(name);
        return !!slug && !party.members.some((member) => member.slug === slug) && !party.invitedSlugs.includes(slug);
    }).slice(0, 12);

    return (
        <section className="operation-lobby" aria-labelledby="operation-lobby-title">
            <div className="operation-lobby-heading">
                <div>
                    <h4 id="operation-lobby-title">Operation Party · {party.members.length}/4</h4>
                    <p>{party.visibility === "public" ? "Public to your clan" : "Private invitation party"} · status: <strong>{party.status}</strong> · version {party.version}</p>
                </div>
                {party.status === "queued" ? <span className="operation-queue-badge">Finder active</span> : null}
            </div>

            <div className="operation-roster" role="list" aria-label="Operation party roster">
                {party.members.map((member) => (
                    <div className="operation-member" role="listitem" key={member.slug}>
                        <div className="operation-member-identity">
                            <span className={`operation-presence is-${member.connection}`} role="img" aria-label={member.connection}>{member.connection === "online" ? "●" : "○"}</span>
                            <div><strong>{member.displayName}</strong><small>{member.slug === party.leaderSlug ? "Leader" : "Member"}{member.snapshot?.profession ? ` · ${member.snapshot.profession}` : ""}{member.snapshot?.level ? ` · Lv ${member.snapshot.level}` : ""}</small></div>
                        </div>
                        <span className={`operation-ready is-${member.ready ? "ready" : "not-ready"}`}>{member.ready ? "Ready" : "Not ready"}</span>
                        {isLeader && member.slug !== playerSlug && isPreStart ? (
                            <div className="operation-member-actions">
                                <button type="button" disabled={busy} onClick={() => onAction("transfer", { target: member.slug })}>Make leader</button>
                                <button type="button" disabled={busy} onClick={() => onAction("kick", { target: member.slug })}>Remove</button>
                            </div>
                        ) : null}
                    </div>
                ))}
            </div>

            {party.invitedSlugs.length > 0 ? <p className="operation-invited">Awaiting response: {party.invitedSlugs.join(", ")}</p> : null}

            {isLeader && party.members.length < 4 && party.status === "forming" && availableInvites.length > 0 ? (
                <div className="operation-invite-grid" role="group" aria-label="Invite clanmates">
                    {availableInvites.map((name) => <button type="button" key={name} disabled={busy} onClick={() => onAction("invite", { target: name })}>Invite {name}</button>)}
                </div>
            ) : null}

            {isPreStart ? (
                <div className="operation-primary-actions">
                    {!isLeader && leader?.connection === "stale" ? <button type="button" disabled={busy} onClick={() => onAction("claim-leadership")}>Recover leadership</button> : null}
                    {party.status === "forming" ? <button type="button" aria-pressed={self?.ready ?? false} disabled={busy} onClick={() => onAction(self?.ready ? "unready" : "ready")}>{self?.ready ? "Mark not ready" : "Seal loadout & ready"}</button> : null}
                    {isLeader && party.status === "forming" && party.allReady && party.members.length === 1 && party.visibility === "public" && !party.soloFallbackAccepted ? <button type="button" disabled={busy} onClick={() => onAction("queue")}>Enter Clan Finder</button> : null}
                    {isLeader && party.status === "queued" ? <button type="button" disabled={busy} onClick={() => onAction("cancel-queue")}>Cancel Finder</button> : null}
                    {isLeader && party.fallbackAvailable ? <button type="button" disabled={busy} onClick={() => onAction("solo-fallback")}>Continue solo</button> : null}
                    {isLeader && party.status === "forming" && party.canStart ? <button type="button" className="operation-start" disabled={busy} onClick={onStart}>Start operation</button> : null}
                    <button type="button" disabled={busy} onClick={() => onAction("leave")}>{isLeader && party.members.length === 1 ? "Disband" : "Leave party"}</button>
                </div>
            ) : null}

            {party.status === "queued" && party.members.length === 1 && !party.fallbackAvailable ? <p className="operation-wait-note">Waiting for a clanmate. You can start alone after two minutes.</p> : null}
            {party.status === "starting" ? <p className="operation-state-message" role="status">Sealing the encounter…</p> : null}
            {party.status === "active" ? <p className="operation-state-message" role="status">Operation active. Rejoin through the combat banner if your browser refreshed.</p> : null}
            {party.status === "completed" ? <p className="operation-state-message is-complete" role="status">Operation complete. Your contribution and the sector results have been saved.</p> : null}
            {party.status === "completed" && isLeader ? <button type="button" className="operation-new-party" onClick={() => onAction("disband")}>Close summary & form again</button> : null}
        </section>
    );
}
