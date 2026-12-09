/*
 * Faction standing and the daily faction jobs in the World Quests journal
 * (docs/coast-of-exiles-plan.md, 5.2-5.3 and 6). The server works out standing,
 * posts the jobs, counts their progress and pays them; this only shows them.
 */
import { useEffect, useRef, useState } from "react";
import { coastCrestArt } from "../lib/coast-faction-art";
import type { CoastFaction } from "../../../shared/coast-factions";
import "./coast-records.css";

type Faction = { id: string; name: string; standing: number; rankName: string; next: { name: string; at: number } | null; invited: boolean };
type View = { factions: Faction[]; pledge: { faction: string } | null };
type Banner = { clan: string; banner: string | null; bannerName: string | null; hallName: string; dojo: boolean; canSet: boolean };
type Job = { id: string; faction: string; kind: string; need: number; progress: number; tideCoins: number; standing: number; status: "open" | "taken" | "ready" | "claimed"; itemName?: string };
type Jobs = { taken: number; max: number; board: Job[] };

const JOB_TEXT: Record<string, string> = {
    explore: "Explore coast sectors",
    gather: "Gather or fish at coast sites",
    patrol: "Beat a patrol on a coast road",
    garrison: "Win garrison fights in a coast land contest",
    deliver: "Hand materials in at the broker",
};
const coins = (value: number) => value.toLocaleString();

const ask = (playerName: string, body: Record<string, unknown>) =>
    fetch("/api/coast/faction", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ playerName, ...body }), signal: AbortSignal.timeout(12_000) })
        .then(async response => ({ ok: response.ok, data: await response.json().catch(() => null) }));

export default function CoastFactionRecord({ playerName }: { playerName: string }) {
    const [view, setView] = useState<View | null>(null);
    const [jobs, setJobs] = useState<Jobs | null>(null);
    const [banner, setBanner] = useState<Banner | null>(null);
    const [failed, setFailed] = useState(false);
    const [note, setNote] = useState("");
    const [busy, setBusy] = useState(false);
    const busyRef = useRef(false);
    useEffect(() => {
        let alive = true;
        ask(playerName, { action: "state" }).then(({ data }) => { if (!alive) return; if (data?.view) { setView(data.view); setBanner(data.banner ?? null); } else setFailed(true); })
            .catch(() => { if (alive) setFailed(true); });
        ask(playerName, { action: "jobs" }).then(({ data }) => { if (alive && data?.jobs) setJobs(data.jobs); }).catch(() => undefined);
        return () => { alive = false; };
    }, [playerName]);

    const start = () => { if (busyRef.current) return false; busyRef.current = true; setBusy(true); return true; };
    const finish = () => { busyRef.current = false; setBusy(false); };
    const act = (action: "take-job" | "claim-job", job: Job) => {
        if (!start()) return;
        ask(playerName, { action, job: job.id }).then(({ ok, data }) => {
            if (data?.jobs) setJobs(data.jobs);
            if (!ok) { setNote(String(data?.error || "The job board did not answer. Try again.")); return; }
            if (action === "claim-job" && data?.paid) {
                setNote(`You were paid ${coins(data.paid.tideCoins)} Tide Coins and ${coins(data.paid.standing)} standing.`);
                return ask(playerName, { action: "state" }).then(({ data: state }) => { if (state?.view) setView(state.view); });
            }
            setNote("You took the job.");
        }).catch(() => setNote("The job board did not answer. Try again.")).finally(finish);
    };

    const raise = (faction: string) => {
        if (!start()) return;
        ask(playerName, { action: "banner", faction: faction || null }).then(({ ok, data }) => {
            if (data?.banner) setBanner(data.banner);
            setNote(ok ? "Your clan's banner is changed." : String(data?.error || "The banner did not change. Try again."));
        }).catch(() => setNote("The banner did not change. Try again.")).finally(finish);
    };

    if (!view) return failed ? <section aria-label="Faction standing" className="quest-line-group"><h3>Faction standing</h3>
        <div className="mh-fetch-card quest-line-card coast-record-card"><p role="status">The faction record could not be read. Try again in a moment.</p></div></section> : null;
    const name = (id: string) => view.factions.find(f => f.id === id)?.name ?? "A faction";
    return <section aria-label="Faction standing" className="quest-line-group">
        <h3>Faction standing</h3>
        <div className="mh-fetch-card quest-line-card coast-record-card">
            <ul className="coast-record-list">
                {view.factions.map(f => <li key={f.id} className="has-art">
                    <img src={coastCrestArt(f.id as CoastFaction)} alt="" width={44} height={44} loading="lazy" />
                    <div><strong>{f.name}</strong>: {f.rankName}, {coins(f.standing)}{f.next ? ` (${f.next.name} at ${coins(f.next.at)})` : ""}
                    {view.pledge?.faction === f.id ? ". You are pledged to them." : f.invited ? ". They have invited you." : "."}</div>
                </li>)}
            </ul>
            {banner && <>
                <p>{banner.clan} flies {banner.bannerName ? `the ${banner.bannerName} banner` : "no faction banner"}. Its hall is a {banner.hallName}
                    {banner.dojo ? "." : ". Faction actions need a Fortified Dojo."}</p>
                {banner.canSet && <div className="coast-record-form"><label htmlFor="coast-banner-pick">Clan banner
                    <select id="coast-banner-pick" value={banner.banner ?? ""} disabled={busy} onChange={event => raise(event.target.value)}>
                        <option value="">None</option>
                        {view.factions.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                    </select>
                </label></div>}
            </>}
            {jobs && <>
                <h4>Faction jobs today ({jobs.taken} of {jobs.max} taken)</h4>
                <ul className="coast-record-list" aria-label="Faction jobs">
                    {jobs.board.map(job => <li key={job.id} className="has-action">
                        <span><strong>{name(job.faction)}</strong>: {job.kind === "deliver" ? `Hand ${job.need} ${job.itemName ?? "materials"} in at the broker` : <>{JOB_TEXT[job.kind] ?? "Work for the broker"}, {job.status === "open" ? `${job.need} needed` : `${job.progress} of ${job.need}`}</>}.
                        {" "}It pays {coins(job.tideCoins)} Tide Coins and {coins(job.standing)} standing.{job.status === "claimed" ? " You have been paid." : ""}</span>
                        <div className="coast-record-actions">
                            {job.status === "open" && jobs.taken < jobs.max && <button type="button" disabled={busy} onClick={() => act("take-job", job)}>Take job</button>}
                            {job.status === "ready" && job.kind !== "deliver" && <button type="button" disabled={busy} onClick={() => act("claim-job", job)}>Claim pay</button>}
                        </div>
                    </li>)}
                </ul>
            </>}
            {note && <p role="status">{note}</p>}
        </div>
    </section>;
}
