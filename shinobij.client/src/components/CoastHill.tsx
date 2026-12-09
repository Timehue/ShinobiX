/*
 * King of the Hill on The High Sill, shown at the three hill markers
 * (api/coast/_hill.ts, docs/coast-of-exiles-plan.md 10.3). A clan's founder or
 * a leader challenges another clan here and names four members; the other
 * clan answers here. The server scores the match from where the named players
 * stand; this only shows it.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Character } from "../types/character";
import { visiblePoll } from "../lib/poll";
import {
    HILL_ACTIVE_MS, HILL_CAPTURE_MS, HILL_CHALLENGE_MS, HILL_MATCH_MS, HILL_NOTICE_MS, HILL_POINT_MS, HILL_ROSTER, HILL_WIN_POINTS, HILLS, type HillSide,
} from "../../../shared/coast-hill";
import "./coast-records.css";

type Match = {
    id: string; status: string; side: HillSide; you: boolean;
    clans: Record<HillSide, string>; rosters: Record<HillSide, string[]>;
    answerBy: number; startsAt?: number; endsAt?: number;
    points: Record<HillSide, number>; hill: { name: string; index: number } | null; holder: HillSide | null;
    winner?: HillSide | "draw"; harvest: "open" | "taken" | null;
};
type View = { clan: { name: string; canLead: boolean; members: string[] } | null; matches: Match[]; rule: { roster: number; deposit: { items: Array<{ name: string; count: number }>; tideCoins: number } } };

const OPEN = ["challenged", "scheduled", "live"];
const clock = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const minutes = (ms: number) => Math.round(ms / 60_000);
const seconds = (ms: number) => Math.round(ms / 1000);

function Roster({ members, picked, setPicked }: { members: string[]; picked: string[]; setPicked: (names: string[]) => void }) {
    return <fieldset className="coast-record-checks"><legend>Name {HILL_ROSTER} members ({picked.length} named)</legend>
        {members.map(name => <label key={name}><input type="checkbox" checked={picked.includes(name)}
            disabled={!picked.includes(name) && picked.length >= HILL_ROSTER}
            onChange={() => setPicked(picked.includes(name) ? picked.filter(entry => entry !== name) : [...picked, name])} /> {name}</label>)}
    </fieldset>;
}

export default function CoastHill({ character, commit }: { character: Character; commit: (character: Character, version: unknown) => boolean }) {
    const [view, setView] = useState<View | null>(null);
    const [failed, setFailed] = useState(false);
    const [note, setNote] = useState("");
    const [busy, setBusy] = useState(false);
    const [rival, setRival] = useState("");
    const [picked, setPicked] = useState<string[]>([]);
    const [now, setNow] = useState(() => Date.now());
    // The host passes a new `commit` on every render. Read it through a ref, or the
    // poll below would restart, and ask the server again, each time the game re-renders.
    const commitRef = useRef(commit);
    useEffect(() => { commitRef.current = commit; }, [commit]);
    const alive = useRef(true);
    useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

    const playerName = character.name;
    const ask = useCallback(async (body: Record<string, unknown>) => {
        const response = await fetch("/api/coast/hill", { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName, ...body }), signal: AbortSignal.timeout(12_000) });
        const data = await response.json().catch(() => null);
        if (!alive.current) return { ok: false, data: null };
        if (data?.hill) { setView(data.hill); setFailed(false); }
        if (data?.character) commitRef.current(data.character, data._saveVersion);
        return { ok: response.ok, data };
    }, [playerName]);

    const act = async (body: Record<string, unknown>, done: string) => {
        if (busy) return;
        setBusy(true);
        const { ok, data } = await ask(body).catch(() => ({ ok: false, data: null }));
        if (!alive.current) return;
        setBusy(false);
        setNote(ok ? done : data?.error ?? "That did not go through. Try again.");
        if (ok) setPicked([]);
    };

    const running = !!view?.matches.some(match => match.status === "live" || match.status === "scheduled");
    const waiting = !!view?.matches.some(match => OPEN.includes(match.status));
    useEffect(() => visiblePoll(() => ask({}).then(({ data }) => { if (!data?.hill && alive.current) setFailed(true); }).catch(() => { if (alive.current) setFailed(true); }),
        running ? 2_000 : 15_000, 0.1, { immediate: true }), [ask, running]);
    // The countdowns tick each second on their own; only the score needs the server.
    useEffect(() => {
        if (!waiting) return;
        const timer = window.setInterval(() => setNow(Date.now()), 1_000);
        return () => window.clearInterval(timer);
    }, [waiting]);

    if (!view) return <p role="status">{failed ? "The hill record could not be read. Try again in a moment." : "Looking over the hills…"}</p>;
    if (!view.clan) return <section className="coast-record-part"><h3>King of the Hill</h3><p>King of the Hill is fought clan against clan. Join a clan to take part.</p></section>;
    const open = view.matches.find(match => OPEN.includes(match.status));
    const name = (side: HillSide, match: Match) => side === match.side ? `${match.clans[side]} (your clan)` : match.clans[side];
    const deposit = [...view.rule.deposit.items.map(item => `${item.count} ${item.name}`), `${view.rule.deposit.tideCoins} Tide Coins`].join(", ");
    const scored = (match: Match) => match.points.challenger + match.points.defender > 0;

    return <section aria-label="King of the Hill" className="coast-record-part">
        <h3>King of the Hill</h3>
        <p>{view.rule.roster} of your clan stand against {view.rule.roster} of theirs. One of the {HILLS.length} hills is active at a time, for {minutes(HILL_ACTIVE_MS)} minutes each. Stand on it alone for {seconds(HILL_CAPTURE_MS)} seconds to take it, then hold it to score a point every {seconds(HILL_POINT_MS)} seconds. The first clan to {HILL_WIN_POINTS} wins. Otherwise the higher score after {minutes(HILL_MATCH_MS)} minutes wins. The winners take the first harvest of the High Sill iron ledge: {deposit}. It pays each player once a day.</p>
        {note && <p role="status">{note}</p>}
        {view.matches.map(match => <div key={match.id} className="coast-room-duty">
            <h4>{name("challenger", match)} against {name("defender", match)}</h4>
            {match.status === "challenged" && <p>Waiting for {match.clans.defender} to answer. {clock(match.answerBy - now)} left.</p>}
            {match.status === "scheduled" && <p>The match starts in {clock((match.startsAt ?? now) - now)}.{match.you ? " You are named, so be on The High Sill." : ""}</p>}
            {match.status === "live" && <p>
                {match.hill ? `The active hill is ${match.hill.name}. ` : ""}{match.holder ? `${match.clans[match.holder]} hold it. ` : "No one holds it. "}
                {clock((match.endsAt ?? now) - now)} left.</p>}
            {(match.status === "live" || match.status === "done") && <p>Score: {match.clans.challenger} {match.points.challenger}, {match.clans.defender} {match.points.defender}.</p>}
            {match.status === "done" && <p>{match.winner !== "draw" ? `${match.clans[match.winner!]} won.`
                : scored(match) ? "The match ended level. The deposit is open to the named players of both clans."
                    : "Nobody held a hill, so the match ended with no score. The iron ledge stays shut."}</p>}
            {match.status === "declined" && <p>{match.clans.defender} declined.</p>}
            {match.status === "expired" && <p>The challenge went unanswered.</p>}
            {match.status === "cancelled" && <p>The challenge was withdrawn.</p>}
            {match.status !== "challenged" && match.rosters.defender.length > 0 && match.status !== "declined" &&
                <p className="hint">Named: {match.rosters.challenger.join(", ")} against {match.rosters.defender.join(", ")}.</p>}
            {match.harvest === "open" && <>
                <p className="hint">Stand at the High Sill iron ledge to take your harvest.</p>
                <button type="button" disabled={busy} onClick={() => void act({ action: "harvest", id: match.id }, `You took ${deposit} from the ledge.`)}>Take the first harvest</button>
            </>}
            {match.harvest === "taken" && <p className="hint">You took your harvest.</p>}
            {view.clan!.canLead && match.status === "challenged" && match.side === "defender" && <>
                <Roster members={view.clan!.members} picked={picked} setPicked={setPicked} />
                <div className="coast-work-actions">
                    <button type="button" disabled={busy || picked.length !== HILL_ROSTER} onClick={() => void act({ action: "accept", id: match.id, roster: picked }, `You accepted. The match starts in ${minutes(HILL_NOTICE_MS)} minutes.`)}>Accept</button>
                    <button type="button" disabled={busy} onClick={() => void act({ action: "decline", id: match.id }, "You declined the challenge.")}>Decline</button>
                </div>
            </>}
            {view.clan!.canLead && match.status === "challenged" && match.side === "challenger" &&
                <button type="button" disabled={busy} onClick={() => void act({ action: "cancel", id: match.id }, "You withdrew the challenge.")}>Withdraw the challenge</button>}
        </div>)}
        {view.clan.canLead && !open && <div className="coast-room-duty">
            <h4>Challenge a clan</h4>
            <div className="coast-record-form">
                <label htmlFor="coast-hill-rival">Clan to challenge
                    <input id="coast-hill-rival" value={rival} maxLength={40} autoComplete="off" onChange={event => setRival(event.target.value)} /></label>
            </div>
            <Roster members={view.clan.members} picked={picked} setPicked={setPicked} />
            <button type="button" disabled={busy || !rival.trim() || picked.length !== HILL_ROSTER}
                onClick={() => void act({ action: "challenge", clan: rival.trim(), roster: picked }, `Your challenge is sent. They have ${minutes(HILL_CHALLENGE_MS)} minutes to answer.`)}>Send the challenge</button>
        </div>}
        {!view.clan.canLead && !open && <p className="hint">Your clan's founder or a leader can challenge another clan here.</p>}
    </section>;
}
