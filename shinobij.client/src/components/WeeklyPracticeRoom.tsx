import { useLayoutEffect, useRef, useState } from "react";
import { AWAKEN_ROUND, TEMPEST_ROUND, weeklyStyle } from "../../../shared/weekly-boss-styles";
import { practiceFight, weeklyPracticeRoom, type PracticeView } from "../lib/weekly-practice-room";
import { visiblePoll } from "../lib/poll";
import { fetchTowerState, type TowerSession } from "../lib/towers-api";
import { IncomingInvitations, InvitePlayers } from "./PlayerInvitations";
import "../styles/weekly-practice.css";

type Action = "create" | "accept" | "decline" | "invite" | "revoke-invite" | "ready" | "unready" | "start" | "leave" | "enter";

export function WeeklyPracticeRoom({ aiId, spawnId, player, enabled, onEnter }: {
    aiId: string; spawnId?: string; player: string; enabled: boolean; onEnter: (fight: TowerSession) => void;
}) {
    const style = weeklyStyle(aiId);
    const [open, setOpen] = useState(false);
    const [view, setView] = useState<PracticeView>();
    const [target, setTarget] = useState("");
    const [error, setError] = useState("");
    const [pollError, setPollError] = useState("");
    const [busy, setBusy] = useState(false);
    const pending = useRef<AbortController | null>(null);
    const waitingRoom = useRef<string | undefined>(undefined);
    const party = view?.party;
    const self = party?.members.find(member => member.slug === view?.me);
    const inRoom = Boolean(party);
    const host = party?.host === view?.me;
    const available = enabled && !!spawnId;


    useLayoutEffect(() => {
        if (!open || !available || busy) return;
        const controller = new AbortController();
        const stop = visiblePoll(async () => {
            try {
                const data = await weeklyPracticeRoom(player, spawnId, controller.signal);
                if (controller.signal.aborted || pending.current) return;
                setView(data);
                setPollError("");
                const room = data.party;
                // Only follow a launch we just watched. Reopening after Leave
                // must offer a deliberate resume instead of pulling us back in.
                if (room?.runId && waitingRoom.current === room.id) {
                    const fight = await fetchTowerState(room.runId, player, controller.signal);
                    if (!controller.signal.aborted && !pending.current && waitingRoom.current === room.id) {
                        onEnter(practiceFight(fight));
                        waitingRoom.current = undefined;
                    }
                } else {
                    waitingRoom.current = room?.members.some(m => m.slug === data.me && m.ready) && !room.runId
                        ? room.id : undefined;
                }
            } catch (e) {
                if (!controller.signal.aborted) setPollError(e instanceof Error ? e.message : "Room unavailable.");
            }
        }, inRoom ? 3000 : 4000, 0.1, { immediate: true });
        return () => { controller.abort(); stop(); };
    }, [open, available, busy, spawnId, inRoom, onEnter, player]);
    useLayoutEffect(() => () => pending.current?.abort(), []);

    async function act(action: Action, options?: { partyId?: string; target?: string }) {
        if (pending.current || !available || !view) return;
        const controller = new AbortController();
        const { signal } = controller;
        pending.current = controller;
        setBusy(true);
        setError("");
        try {
            let runId = party?.runId;
            if (action !== "enter") {
                const data = await weeklyPracticeRoom(player, spawnId, signal, {
                    action, target: options?.target, partyId: options?.partyId ?? party?.id, version: party?.version,
                });
                if (signal.aborted) return;
                setPollError("");
                setView(data);
                if (action === "invite" || action === "leave") setTarget("");
                waitingRoom.current = action === "ready" ? data.party?.id : undefined;
                runId = data.party?.runId;
            }
            if (runId) {
                const fight = await fetchTowerState(runId, player, signal);
                if (!signal.aborted) onEnter(practiceFight(fight));
            }
        } catch (e) {
            if (!signal.aborted) setError(e instanceof Error ? e.message : "Check the room and try again.");
        } finally {
            pending.current = null;
            if (!signal.aborted) setBusy(false);
        }
    }

    if (!style && !available) return null;
    return <section className="weekly-practice" aria-label="Weekly boss tactics and practice">
        {style && <div className="weekly-practice-tells">
            <strong>{style.signature}</strong> · {style.element} {style.school}
            <div>Round {AWAKEN_ROUND} · {style.signature} {style.tell}.</div>
            <div>Round {TEMPEST_ROUND} · Gains one tile of reach and a radius-{style.radius} burst. Spread out.</div>
        </div>}
        {available && <>
            <button type="button" aria-expanded={open} disabled={busy} onClick={() => { waitingRoom.current = undefined; setOpen(!open); }}>
                {open ? "Hide" : "Open"} co-op practice · 2–3 players
            </button>
            {open && <div aria-busy={busy}>
                <p>Defeat the boss together in 20 rounds. Practice uses no solo attempts, items or stamina. No rewards or ranked damage.</p>
                {(error || pollError) && <p role="alert">{error || pollError}</p>}
                {!view && !error && !pollError && <p role="status">Checking for your room…</p>}
                {view && !party && <>
                    <button type="button" disabled={busy} onClick={() => void act("create")}>Create room</button>
                    <IncomingInvitations busy={busy} invitations={view.invitations.map(invite => ({
                        ...invite, detail: `${invite.memberCount}/3 players`,
                    }))} accept={partyId => void act("accept", { partyId })} decline={partyId => void act("decline", { partyId })} />
                </>}
                {party && <>
                    <strong>Practice squad · {party.members.length}/3</strong>
                    <ul>{party.members.map(m => <li key={m.slug}>
                        <span>{m.displayName}{m.slug === party.host ? " · Host" : ""}{m.slug === view?.me ? " (you)" : ""}</span>
                        <strong>{m.ready ? "Ready" : "Waiting"}</strong>
                    </li>)}</ul>
                    {host && party.status === "forming" && <InvitePlayers target={target} change={setTarget} busy={busy}
                        pending={party.invited} full={party.members.length + party.invited.length >= 3}
                        send={name => void act("invite", { target: name })} revoke={name => void act("revoke-invite", { target: name })} />}
                    <div className="weekly-practice-actions">
                        {party.status === "forming" ? <>
                            <button disabled={busy} onClick={() => void act(self?.ready ? "unready" : "ready")}>{self?.ready ? "Unready" : "Ready up"}</button>
                            {host && <button disabled={busy || party.members.length < 2 || !party.members.every(m => m.ready)}
                                onClick={() => void act("start")}>Start practice</button>}
                            <button disabled={busy} onClick={() => void act("leave")}>Leave room</button>
                        </> : party.runId ? <button disabled={busy} onClick={() => void act("enter")}>Enter fight</button>
                            : <span role="status">Preparing the fight…</span>}
                    </div>
                </>}
            </div>}
        </>}
    </section>;
}
