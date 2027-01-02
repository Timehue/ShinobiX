/*
 * King of the Hill on The High Sill, shown at the three hill markers
 * (api/coast/_hill.ts, docs/coast-of-exiles-plan.md 10.3). A clan's founder or
 * a leader challenges another clan here and names four members; the other
 * clan answers here. The server scores the match from where the named players
 * stand; this only shows it.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Character } from "../types/character";
import { capturePlayerSession } from "../authFetch";
import { hasPlayerSave } from "../lib/save-version";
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
    winner?: HillSide | "draw"; harvest: "open" | "taken" | "daily-paid" | null;
};
type View = { clan: { name: string; canLead: boolean; members: string[] } | null; matches: Match[]; rule: { roster: number; deposit: { items: Array<{ itemId: string; name: string; count: number }>; tideCoins: number } } };

const OPEN = ["challenged", "scheduled", "live"];
const clock = (ms: number) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const minutes = (ms: number) => Math.round(ms / 60_000);
const seconds = (ms: number) => Math.round(ms / 1000);

const text = (v: unknown) => typeof v === "string" && v.trim().length > 0;
const amount = (v: number) => Number.isSafeInteger(v) && v >= 0;
function readableHill(hill?: View): hill is View {
    const rule = hill?.rule;
    return !!hill && rule?.roster === HILL_ROSTER && Array.isArray(rule.deposit?.items)
        && rule.deposit.items.length > 0 && rule.deposit.items.every(i => text(i?.itemId) && text(i.name) && amount(i.count))
        && amount(rule.deposit.tideCoins)
        && (hill.clan === null || (text(hill.clan?.name) && typeof hill.clan.canLead === "boolean"
            && Array.isArray(hill.clan.members) && hill.clan.members.every(text)))
        && Array.isArray(hill.matches) && hill.matches.every(m =>
            text(m?.id) && text(m.status) && (m.side === "challenger" || m.side === "defender")
            && (!m.hill || text(m.hill.name)) && Number.isFinite(m.answerBy)
            && (m.status !== "done" || ["draw", "challenger", "defender"].includes(m.winner ?? ""))
            && (["challenger", "defender"] as const).every(side => text(m.clans?.[side]) && amount(m.points?.[side])
                && Array.isArray(m.rosters?.[side]) && m.rosters[side].every(text)));
}

function confirmedHarvest(data: { items?: View["rule"]["deposit"]["items"]; tideCoins?: number }, hill: View, id: unknown) {
    const { items, tideCoins } = hill.rule.deposit;
    return hill.matches.some(match => match.id === id && match.harvest === "taken")
        && data.tideCoins === tideCoins && Array.isArray(data.items) && data.items.length === items.length
        && items.every(i => data.items!.some(item => item?.itemId === i.itemId && item.count === i.count));
}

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
    const writing = useRef(false);
    const request = useRef(0);
    const rosterFor = useRef("");
    useEffect(() => {
        // Invalidate work from a previous mount before accepting responses again.
        request.current++;
        alive.current = true;
        return () => { alive.current = false; };
    }, []);

    const playerName = character.name;
    const ask = useCallback(async (body: Record<string, unknown>) => {
        const ticket = ++request.current;
        const current = capturePlayerSession();
        const response = await fetch("/api/coast/hill", { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName, ...body }), signal: AbortSignal.timeout(12_000) });
        const data = await response.json().catch(() => null);
        if (!alive.current || ticket !== request.current || !current()) return null;
        const hill = data?.hill;
        if (!response.ok || data?.ok !== true || !readableHill(hill)
            || (body.action === "harvest" && (!hasPlayerSave(data, playerName) || !confirmedHarvest(data, hill, body.id)))) {
            return { ok: false, data };
        }
        // A poll can replace an incoming challenge or remove a member while
        // the roster is open. No invisible selection can count toward four.
        const clan = hill.clan;
        const open = hill.matches.find((match: Match) => OPEN.includes(match.status));
        const scope = clan?.canLead ? JSON.stringify([clan.name, open?.id]) : "";
        if (scope !== rosterFor.current) {
            rosterFor.current = scope;
            setPicked([]);
        } else if (clan?.canLead) {
            setPicked(names => names.every(name => clan.members.includes(name))
                ? names : names.filter(name => clan.members.includes(name)));
        }
        setView(hill);
        setFailed(false);
        if (body.action === "harvest") commitRef.current(data.character, data._saveVersion);
        return { ok: true, data };
    }, [playerName]);

    const act = async (body: Record<string, unknown>, done: string) => {
        if (writing.current) return;
        writing.current = true;
        setBusy(true);
        const result = await ask(body).catch(() => null);
        writing.current = false;
        if (!alive.current) return;
        setBusy(false);
        setNote(result?.ok ? done : typeof result?.data?.error === "string" && result.data.error || "Could not confirm that action. Check the hill record and try again.");
        if (result?.ok) setPicked([]);
    };

    const running = !!view?.matches.some(match => match.status === "live" || match.status === "scheduled");
    const waiting = !!view?.matches.some(match => OPEN.includes(match.status));
    useEffect(() => visiblePoll(async () => {
        if (writing.current) return;
        const result = await ask({}).catch(() => ({ ok: false }));
        if (result && !result.ok && alive.current && !writing.current) setFailed(true);
    }, running ? 2_000 : 15_000, 0.1, { immediate: true }), [ask, running]);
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
        {failed && <p role="status">The hill record has not refreshed. Checking again…</p>}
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
            {match.harvest === "daily-paid" && <p className="hint">You already harvested the ledge today. The daily limit resets at midnight UTC.</p>}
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
