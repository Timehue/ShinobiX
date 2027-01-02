import { useCallback, useEffect, useState } from "react";
import { useAdminView } from "../../lib/use-admin-view";
import { gameConfirm } from "../../components/GameAlert";
import type { CoastLand } from "../world-map/coast-service";

const labels = {
    "force-settle": "Settle contest now", "cancel-contest": "Cancel contest",
    "release-claim": "Release claim", "grant-claim": "Grant claim", "set-immunity": "Set protection",
    "restore-landing": "Restore fallen Landing", pause: "Pause contests", resume: "Resume contests",
};
type Action = keyof typeof labels;
type Overview = { paused: { at: number; reason: string } | null; sectors: CoastLand[];
    landings: { clan: string; clanSlug: string; sector: number; status: string; tierName: string; works: string[]; stores: Record<string, number>;
        dormantWeeks: number; destroyedAt?: number; destroyedReason?: string }[] };
const stockName = (id: string) => id.replace(/^(gather|quest)-/, "").replaceAll("-", " ");
const when = (at: number) => new Date(at).toLocaleString();
async function coastAdmin<T>(password: string, action: string, fields: Record<string, unknown>, signal: AbortSignal): Promise<T> {
    const response = await fetch("/api/coast/admin", { method: "POST", headers: { "Content-Type": "application/json", "x-admin-password": password },
        body: JSON.stringify({ action, ...fields }), signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) });
    const result = await response.json();
    if (!response.ok || result?.ok !== true) throw Error(result?.error || "The coast request failed.");
    return result;
}

const clanKey = (name: string) => name.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
const text = (s: unknown): s is string => typeof s === "string" && !!s.trim();
const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
const validPause = (p: Overview["paused"]) => p && count(p.at) && text(p.reason);
function validOverview(view: Overview) {
    if (!Array.isArray(view.sectors) || !Array.isArray(view.landings) || !(view.paused === null || validPause(view.paused))) return false;
    const sectors = new Set<number>();
    for (const row of view.sectors) {
        if (!row || !count(row.sector) || !row.sector || !text(row.name) || sectors.has(row.sector)) return false;
        sectors.add(row.sector);
        const { holder, contest } = row;
        if (holder !== null && !(holder && text(holder.clan) && count(holder.since) && count(holder.immuneUntil))) return false;
        if (contest !== null) {
            if (!contest || !text(contest.id) || !text(contest.clan) || !["posted", "open", "closed"].includes(contest.phase)
                || ![contest.opensAt, contest.closesAt, contest.score, contest.target, contest.roster].every(count)) return false;
            const d = contest.defender;
            if (d !== undefined && !(d && text(d.clan) && count(d.score) && count(d.roster))) return false;
        }
    }
    return view.landings.every(row => row && text(row.clan) && row.clanSlug === clanKey(row.clan) && count(row.sector)
        && ["active", "dormant", "destroyed"].includes(row.status) && text(row.tierName) && count(row.dormantWeeks)
        && Array.isArray(row.works) && row.works.every(text) && row.stores && typeof row.stores === "object" && !Array.isArray(row.stores)
        && Object.values(row.stores).every(Number.isFinite) && (row.status !== "destroyed" || (count(row.destroyedAt!) && typeof row.destroyedReason === "string")));
}

type Receipt = {
    claim?: { sector: number; clanSlug: string; since: number; immuneUntil: number };
    landing?: Overview["landings"][number];
    result?: { sector: number; id: string; outcome: string } | null;
    paused?: Overview["paused"]; released?: boolean; resumed?: boolean;
};
type Change = { action: Action; fields: Record<string, unknown>; summary: string };
function confirmed({ action, fields }: Change, reply: Receipt) {
    const { result, claim, landing } = reply;
    switch (action) {
        case "grant-claim": return claim && claim.sector === fields.sector && claim.clanSlug === clanKey(String(fields.clan));
        case "release-claim": return reply.released === true;
        case "set-immunity": {
            const holder = fields.expectedHolder as CoastLand["holder"];
            return claim && holder && claim.sector === fields.sector && claim.clanSlug === clanKey(holder.clan)
                && claim.since === holder.since && count(claim.immuneUntil);
        }
        case "pause": return reply.paused && validPause(reply.paused) && reply.paused.reason === fields.reason;
        case "resume": return reply.resumed === true;
        case "restore-landing": return landing?.clanSlug === clanKey(String(fields.clan)) && landing.status === "active";
        case "force-settle":
        case "cancel-contest": return result && result.sector === fields.sector && result.id === fields.expectedContestId
            && (action === "cancel-contest" ? result.outcome === "void" : ["won", "lost", "void"].includes(result.outcome));
    }
}

type ReadResult = { view?: Overview; notice?: string };
export default function AdminCoastPanel({ adminPw }: { adminPw: string }) {
    const { view: result, request, busy, message } = useAdminView<ReadResult>(adminPw);
    const view = result?.view;
    const readOverview = useCallback(async (signal: AbortSignal) => {
        const data = await coastAdmin<Overview>(adminPw, "overview", {}, signal);
        if (!validOverview(data)) throw Error("Invalid coast overview.");
        return { view: data };
    }, [adminPw]);
    useEffect(() => { void request(readOverview); }, [request, readOverview]);

    function submit(change: Change) {
        const { action, fields, summary } = change;
        void request(async signal => {
            const reply = await coastAdmin<Receipt>(adminPw, action, fields, signal);
            if (!confirmed(change, reply)) throw Error("The server did not confirm the requested coast change.");
            const notice = labels[action] + " completed.";
            try {
                signal.throwIfAborted();
                return { ...await readOverview(signal), notice };
            } catch {
                return { notice: notice + " Could not refresh the overview. Reload before making another change." };
            }
        }, response => response.notice ?? "", signal => gameConfirm(summary + "?", {
            title: "Change coast records", confirmLabel: labels[action], danger: true, signal,
        }));
    }
    return <section className="summary-box" aria-label="Coast administration">
        <h2>Unmapped Coast</h2>
        <button type="button" disabled={!adminPw || busy} onClick={() => void request(readOverview)}>Refresh overview</button>
        {message && <p role={busy || view ? "status" : "alert"}>{message}</p>}
        {view && <>
            <p>{view.paused ? "Contests paused · " + view.paused.reason + " · " + when(view.paused.at) : "Land contests are running."}</p>
            <h3>Contest grounds</h3>
            {view.sectors.map(row => <details key={row.sector}><summary>{row.name} · {row.holder?.clan ?? "Unmoored"}{row.contest ? " · " + row.contest.phase : ""}</summary>
                {row.holder && <p>Held since {when(row.holder.since)} · protected until {when(row.holder.immuneUntil)}.</p>}
                {row.contest && <><p>{row.contest.clan} · {row.contest.score}/{row.contest.target} points · {row.contest.roster} on roster.</p>
                    <p>Opens {when(row.contest.opensAt)} · closes {when(row.contest.closesAt)}.</p>
                    {row.contest.defender && <p>{row.contest.defender.clan} defending · {row.contest.defender.score} points · {row.contest.defender.roster} on roster.</p>}</>}
            </details>)}
            <h3>Landings</h3>{!view.landings.length && <p>No clan has staked a Landing.</p>}
            {view.landings.map(row => <details key={row.clan}><summary>{row.clan} · sector {row.sector} · {row.tierName} · {row.status}</summary>
                <p>Dormant weeks · {row.dormantWeeks}</p><p>Works · {row.works.map(stockName).join(", ") || "None"}</p>
                <p>Stores · {Object.entries(row.stores).map(([id, n]) => n + " " + stockName(id)).join(", ") || "Empty"}</p>
                {row.destroyedAt && <p>Fell {when(row.destroyedAt)} · {row.destroyedReason}</p>}
            </details>)}
            <CoastActions view={view} busy={busy} submit={submit} />
        </>}
    </section>;
}

function CoastActions({ view, busy, submit }: { view: Overview; busy: boolean; submit: (change: Change) => void }) {
    const [action, selectAction] = useState<Action>("grant-claim");
    const [sector, selectSector] = useState(view.sectors[0]?.sector);
    const [clan, setClan] = useState(""), [hours, setHours] = useState("24"), [reason, setReason] = useState("");
    const land = view.sectors.find(row => row.sector === sector);
    const bySector = !["pause", "resume", "restore-landing"].includes(action);
    const byClan = action === "grant-claim" || action === "restore-landing";
    const key = clanKey(clan);
    const holder = land?.holder;
    const contest = land?.contest;
    function available() {
        switch (action) {
            case "resume": return !!view.paused;
            case "pause": return !view.paused && !!reason.trim();
            case "grant-claim": return land && !contest && !!key && (!holder || clanKey(holder.clan) !== key);
            case "release-claim": return !!holder;
            case "set-immunity": return holder && hours.trim() !== "" && Number(hours) >= 0 && Number(hours) <= 8760;
            case "force-settle":
            case "cancel-contest": return !!contest;
            case "restore-landing": return !!key && view.landings.some(row => row.clanSlug === key && row.status === "destroyed")
                && view.sectors.some(row => row.holder && clanKey(row.holder.clan) === key);
        }
    }
    const valid = !busy && available();
    function review() {
        if (!valid) return;
        const forContest = action === "force-settle" || action === "cancel-contest";
        const fields = {
            ...(bySector ? { sector } : {}), ...(byClan ? { clan: clan.trim() } : {}),
            ...(bySector && !forContest ? { expectedHolder: holder ? { clan: holder.clan, since: holder.since } : null } : {}),
            ...(forContest ? { expectedContestId: contest?.id } : {}),
            ...(action === "set-immunity" ? { hours: Number(hours) } : {}),
            ...(action === "pause" ? { reason: reason.trim() } : {}),
            ...(action === "resume" ? { expectedPauseAt: view.paused?.at } : {}),
        };
        const details = [bySector && land?.name, byClan && clan.trim(), forContest && contest?.clan,
            action === "set-immunity" && holder?.clan, action === "set-immunity" && hours + " hours",
            action === "pause" && reason.trim(), action === "resume" && view.paused?.reason];
        if (holder && (action === "grant-claim" || action === "release-claim")) {
            details.push(holder.clan + " will lose this ground and any Landing on it");
        }
        const summary = [labels[action], ...details].filter(Boolean).join(" · ");
        submit({ action, fields, summary });
    }
    return <>
        <h3>Coast actions</h3>
        <form className="menu" onSubmit={event => { event.preventDefault(); review(); }}>
            <label>Action <select value={action} disabled={busy} onChange={e => selectAction(e.target.value as Action)}>
                {(Object.keys(labels) as Action[]).map(key => <option key={key} value={key}>{labels[key]}</option>)}</select></label>
            {bySector && <label>Sector <select value={land?.sector ?? ""} disabled={busy} onChange={e => selectSector(Number(e.target.value))}>
                {!land && <option value="" disabled>Choose a sector</option>}
                {view.sectors.map(row => <option key={row.sector} value={row.sector}>{row.sector} · {row.name}</option>)}</select></label>}
            {byClan && <label>Clan name <input required maxLength={80} disabled={busy} value={clan} onChange={e => setClan(e.target.value)} /></label>}
            {action === "set-immunity" && <label>Protection in hours <input required type="number" min="0" max="8760" step="any" disabled={busy} value={hours} onChange={e => setHours(e.target.value)} /></label>}
            {action === "pause" && <label>Reason <input required maxLength={200} disabled={busy} value={reason} onChange={e => setReason(e.target.value)} /></label>}
            <button type="submit" disabled={!valid}>Review change</button>
        </form>
    </>;
}
