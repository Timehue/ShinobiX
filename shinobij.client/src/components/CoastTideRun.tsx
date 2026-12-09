/*
 * The Tide Run in the World Quests journal (api/coast/tide-run.ts,
 * shared/coast-tide-run.ts): this week's two sides, their bars and payroll
 * chests, the chest fights open to the player, and the faction points. The
 * server fills the bars, judges every fight and scores the week; this only shows
 * them and starts a fight the server already said is open.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { requestAiFight } from "../lib/ai-fight-request";
import { COAST_FACTION_NAMES, coastFactionBareName } from "../../../shared/coast-factions";
import { TIDE_RUN_ESCORT_NEED, TIDE_RUN_REFIT_NEED, TIDE_SIDE_NAMES, type TideChestState, type TideRunFight, type TideRunView, type TideSide } from "../../../shared/coast-tide-run";
import "./coast-records.css";

const CHEST_TEXT: Record<TideChestState, string> = {
    camp: "waits at the Wreck Camp",
    carried: "is on its way to the Refit Slip",
    stolen: "was raided",
    delivered: "is delivered",
};
/** A week has three things to bank: the crew escort, the boat refit and the payroll chest. */
const BANK_MAX = 3;

type Contract = { id: string; title: string; detail: string; need: number; progress: number; claimed: boolean; tideCoins: number; standing: number };
type Leads = {
    leads: Partial<Record<TideSide, { clan: string; factionName: string }>>;
    volunteer: { clan: string; volunteered: boolean; canSet: boolean } | null;
    contracts: { set: "escort" | "interception"; list: Contract[] } | null;
};
const ask = (playerName: string, body: Record<string, unknown>) =>
    fetch("/api/coast/tide-run", { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ playerName, ...body }), signal: AbortSignal.timeout(12_000) })
        .then(async response => ({ ok: response.ok, data: await response.json().catch(() => null) }));

const sideFactions = (view: TideRunView, side: TideSide) => view.sides[side].factions.map(faction => COAST_FACTION_NAMES[faction]).join(", ");
const sideTitle = (side: TideSide) => TIDE_SIDE_NAMES[side][0].toUpperCase() + TIDE_SIDE_NAMES[side].slice(1);
const coins = (value: number) => value.toLocaleString();

/** `sector`: shown at a painted Tide Run site or a hideout, with only the fights that are fought there. */
export default function CoastTideRun({ playerName, level, sector }: { playerName: string; level: number; sector?: number }) {
    const [view, setView] = useState<TideRunView | null>(null);
    const [leads, setLeads] = useState<Leads | null>(null);
    const [failed, setFailed] = useState(false);
    const [note, setNote] = useState("");
    const [busy, setBusy] = useState(false);
    const busyRef = useRef(false);
    const atSite = sector !== undefined;
    useEffect(() => {
        let alive = true;
        ask(playerName, { action: "state" })
            .then(({ data }) => { if (!alive) return; if (data?.tideRun) { setView(data.tideRun); setLeads(data.leads ?? null); } else setFailed(true); })
            .catch(() => { if (alive) setFailed(true); });
        return () => { alive = false; };
    }, [playerName]);
    const act = (body: Record<string, unknown>, done: (data: { paid?: { tideCoins: number; standing: number } }) => string) => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        ask(playerName, body).then(({ ok, data }) => {
            if (!ok) { setNote(String(data?.error || "The Tide Run record did not answer. Try again.")); return; }
            if (data?.tideRun) setView(data.tideRun);
            if (data?.leads) setLeads(data.leads);
            setNote(done(data ?? {}));
        }).catch(() => setNote("The Tide Run record did not answer. Try again.")).finally(() => { busyRef.current = false; setBusy(false); });
    };

    /** In the journal the record is one of its cards; at a site it is part of the site sheet. */
    const frame = (children: ReactNode) => atSite
        ? <section aria-label="Tide Run" className="coast-record-part"><h3>The Tide Run</h3>{children}</section>
        : <section aria-label="Tide Run" className="quest-line-group"><h3>The Tide Run</h3><div className="mh-fetch-card quest-line-card coast-record-card">{children}</div></section>;

    if (!view) return failed ? frame(<p role="status">The Tide Run record could not be read. Try again in a moment.</p>) : atSite ? <p role="status">Reading the tide…</p> : null;
    const fight = (entry: TideRunFight) => {
        const started = requestAiFight({
            opponentId: entry.sourceId, opponentLevel: level, opponentName: entry.name, battleKind: "world", returnScreen: "worldMap", sector: entry.sector,
            worldEncounter: { kind: "tide-run", sourceId: entry.sourceId, sector: entry.sector },
        });
        if (!started) setNote("The fight could not start. Try again.");
    };
    const fights = atSite ? view.fights.filter(entry => entry.sector === sector) : view.fights;
    const ends = new Date(view.endsAt).toLocaleString(undefined, { weekday: "long", hour: "numeric", minute: "2-digit" });
    const last = view.lastWeek;
    const slot = view.freight?.slot;
    return frame(<>
        <p>This week {sideFactions(view, "flood")} run as {TIDE_SIDE_NAMES.flood}, against {sideFactions(view, "ebb")} as {TIDE_SIDE_NAMES.ebb}. It ends {ends}.
            {view.side ? ` You run with ${TIDE_SIDE_NAMES[view.side]}.`
                : view.blocked === "region" ? " Open Brackwater Fields to take part." : " Pledge to a faction to take part."}</p>
        <ul className="coast-record-list">
            {(["flood", "ebb"] as const).map(side => {
                const entry = view.sides[side];
                return <li key={side}>
                    <strong>{sideTitle(side)}</strong>{leads?.leads[side] ? `, led by ${leads.leads[side]!.clan}` : ""}: {entry.score} of {BANK_MAX} banked.
                    {" "}Crew escort {entry.escort} of {TIDE_RUN_ESCORT_NEED} (coast patrol and garrison wins).
                    {" "}Boat refit {entry.refit} of {TIDE_RUN_REFIT_NEED} (coast gathers).
                    {" "}The payroll chest {CHEST_TEXT[entry.chest]}{entry.chest === "stolen" && entry.heldBy ? ` to the ${coastFactionBareName(entry.heldBy)} hideout` : ""}.
                </li>;
            })}
        </ul>
        {!!fights.length && <ul className="coast-record-list" aria-label="Tide Run fights">
            {fights.map(entry => <li key={entry.sourceId}>
                {entry.detail}
                <div className="coast-record-actions"><button type="button" onClick={() => fight(entry)}>Fight the {entry.name}</button></div>
            </li>)}
        </ul>}
        {atSite && !fights.length && <p className="hint">There is no Tide Run fight for you here now.</p>}
        {view.freight && slot && <p>
            Contraband freight rides with your side's chest{slot.mine ? " (yours)" : ""}, {slot.way === "direct" ? "straight through the Watch" : "round by the back road"}.{" "}
            {slot.result === "delivered" ? `It got through and paid ${coins(view.freight.payout)} Tide Coins.`
                : slot.result === "seized" ? "The Watch seized it."
                    : slot.result === "lost" ? "It was lost with the raided chest."
                        : slot.way === "detour" && !slot.escorted ? "Its loader must still win the back-road fight." : "It waits on the chest's delivery."}
        </p>}
        {view.freight && !slot && view.freight.canLoad && <>
            <p>Black Veil freight: load your side's one freight slot for {coins(view.freight.cost)} Tide Coins. Delivered, it pays {coins(view.freight.payout)}.
                {" "}Straight through the Watch, it is seized 1 time in {view.freight.seizeOneIn} when the chest is delivered. By the back road, you must win a fight with a Watch Outrider instead.</p>
            <div className="coast-record-actions">
                <button type="button" disabled={busy} onClick={() => act({ action: "load-freight", way: "direct" }, () => "Your freight is loaded for the direct crossing.")}>Load it straight through</button>
                <button type="button" disabled={busy} onClick={() => act({ action: "load-freight", way: "detour" }, () => "Your freight is loaded for the back road.")}>Load it for the back road</button>
            </div>
        </>}
        {!atSite && leads?.contracts && <>
            <h4>{leads.contracts.set === "escort" ? "Escort contracts" : "Interception jobs"}</h4>
            <p>Your clan led {leads.contracts.set === "escort" ? "the winning" : "the losing"} side last week, so this week it holds these.</p>
            <ul className="coast-record-list">
                {leads.contracts.list.map(entry => <li key={entry.id}>
                    <strong>{entry.title}</strong>: {entry.detail} {entry.progress} of {entry.need}. It pays {coins(entry.tideCoins)} Tide Coins and {coins(entry.standing)} standing.{entry.claimed ? " You have been paid." : ""}
                    <div className="coast-record-actions">
                        {!entry.claimed && entry.progress >= entry.need && <button type="button" disabled={busy}
                            onClick={() => act({ action: "claim-contract", contract: entry.id }, data => data.paid ? `You were paid ${coins(data.paid.tideCoins)} Tide Coins and ${coins(data.paid.standing)} standing.` : "")}>Claim pay</button>}
                    </div>
                </li>)}
            </ul>
        </>}
        {!atSite && leads?.volunteer?.canSet && <>
            <p>{leads.volunteer.volunteered ? `${leads.volunteer.clan} is offered to lead its side.` : `${leads.volunteer.clan} can offer to lead its side.`} Leads rotate weekly among the clans offered.</p>
            <div className="coast-record-actions">
                <button type="button" disabled={busy} onClick={() => act({ action: leads.volunteer!.volunteered ? "withdraw" : "volunteer" }, () => leads.volunteer!.volunteered ? "Your clan is no longer offered." : "Your clan is offered to lead.")}>
                    {leads.volunteer.volunteered ? "Withdraw the offer" : "Offer to lead"}</button>
            </div>
        </>}
        <p>Faction points: {view.points.map(entry => `${COAST_FACTION_NAMES[entry.faction]} ${entry.points}`).join(", ")}.
            {last && (last.idle ? " Nobody ran the tide last week."
                : last.draw ? " Last week was a draw."
                    : last.winner ? ` Last week ${TIDE_SIDE_NAMES[last.winner]} won.` : "")}</p>
        {note && <p role="status">{note}</p>}
    </>);
}
