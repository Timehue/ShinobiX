/*
 * A coast broker at their hideout (docs/coast-of-exiles-plan.md, sections 5.3,
 * 6 and 7): the pledge, this week's goods for Tide Coins, the pledged-only
 * specialty goods and this broker's jobs. The server decides every price,
 * limit, draw and payout; this only shows them and asks.
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Character } from "../../types/character";
import { starterItemArtworkFor } from "../../data/starter-items";
import { COAST_FACTION_NAMES, COAST_STANDING_RANKS, type CoastFaction } from "../../../../shared/coast-factions";
import { coastBrokerPortrait } from "../../../../shared/coast-cast-portraits";
import { COAST_TIDE_COIN_ART, coastCrestArt, coastGoodArt } from "../../lib/coast-faction-art";
import "../../components/coast-records.css";

const CoastWhistle = lazy(() => import("./CoastWhistle"));

type Shelf = { id: string; name: string; detail?: string; itemId?: string; count?: number; price: number; weekly: number; remaining: number };
type Broker = { faction: CoastFaction; name: string; standing: number; open: boolean; pledged: boolean; goods: Shelf[]; specialty: Shelf[] };
type Brokers = { tideCoins: number; kept: Record<string, number>; brokers: Broker[] };
type Faction = { id: string; standing: number; rankName: string; next: { name: string; at: number } | null; invited: boolean };
type View = { factions: Faction[]; pledge: { faction: string } | null; repledgeAt: number };
type Job = { id: string; faction: string; kind: string; need: number; progress: number; tideCoins: number; standing: number; status: "open" | "taken" | "ready" | "claimed"; itemName?: string };
type Jobs = { taken: number; max: number; board: Job[] };
type Bracket = { picks: number; restock: { faction: CoastFaction; until: number; used: boolean } | null };
type Reply = {
    bracket?: Bracket; name?: string; count?: number;
    view?: View; brokers?: Brokers; jobs?: Jobs; character?: Character; _saveVersion?: unknown; tideCoins?: number;
    drawn?: { itemId: string; name?: string; count: number }; paid?: { tideCoins: number; standing: number };
};

const JOB_TEXT: Record<string, string> = {
    explore: "Explore coast sectors",
    gather: "Gather or fish at coast sites",
    patrol: "Beat a patrol on a coast road",
    garrison: "Win garrison fights in a coast land contest",
    deliver: "Hand materials in at the broker",
};
const KEPT_NAMES: Record<string, string> = {
    "cartographers-seal": "Cartographer's Seal", "illuminated-page": "Illuminated Page", "fate-cord": "Fate Cord", "trait-cord": "Trait Cord", "tracked-whistle": "Tracked Whistle",
};
const rank = (id: string) => COAST_STANDING_RANKS.find(entry => entry.id === id)!;
const TRUSTED = rank("trusted");
const PROVEN = rank("proven");
const coins = (value: number | undefined) => (value ?? 0).toLocaleString();
const dateTime = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

const ask = (playerName: string, body: Record<string, unknown>) =>
    fetch("/api/coast/faction", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ playerName, ...body }), signal: AbortSignal.timeout(12_000) })
        .then(async response => ({ ok: response.ok, status: response.status, data: await response.json().catch(() => null) }));

const newRequestId = () => `buy-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

function Good({ good, children }: { good: Shelf; children: ReactNode }) {
    const art = (good.itemId ? starterItemArtworkFor(good.itemId) : "") || coastGoodArt(good.id);
    return <li className={art ? "has-art" : undefined}>
        {art && <img src={art} alt="" width={44} height={44} loading="lazy" />}
        <div>{children}</div>
    </li>;
}

export default function CoastBroker({ character, faction, commit, leave, sharedImages }: {
    character: Character;
    faction: CoastFaction;
    commit: (character: Character, version: unknown) => boolean;
    leave: () => void;
    sharedImages?: Record<string, string>;
}) {
    const playerName = character.name;
    const name = COAST_FACTION_NAMES[faction];
    const portrait = coastBrokerPortrait(faction);
    const [view, setView] = useState<View | null>(null);
    const [brokers, setBrokers] = useState<Brokers | null>(null);
    /** Coast bracket prizes (api/coast/_bracket-prize.ts): free picks and the champion faction's restock. */
    const [bracket, setBracket] = useState<Bracket | null>(null);
    const [jobs, setJobs] = useState<Jobs | null>(null);
    const [note, setNote] = useState("");
    const [busy, setBusy] = useState(false);
    const busyRef = useRef(false);
    const [failed, setFailed] = useState(false);
    /** When the standing was read, to tell whether the 7-day pledge wait is still running. */
    const [readAt, setReadAt] = useState(0);
    /**
     * One request id per purchase, kept until the server answers it. If the answer is
     * lost, pressing Buy again sends the same id, so the server finishes that purchase
     * and does not charge twice.
     */
    const pending = useRef(new Map<string, string>());
    const requestFor = (key: string) => {
        const held = pending.current.get(key) ?? newRequestId();
        pending.current.set(key, held);
        return held;
    };

    const load = useCallback(() => Promise.all([
        ask(playerName, { action: "state" }).then(({ data }) => { if (data?.view) { setView(data.view); setReadAt(Date.now()); } else setFailed(true); }),
        ask(playerName, { action: "brokers" }).then(({ data }) => { if (data?.brokers) setBrokers(data.brokers); else setFailed(true); if (data?.bracket) setBracket(data.bracket); }),
        ask(playerName, { action: "jobs" }).then(({ data }) => { if (data?.jobs) setJobs(data.jobs); }),
    ]).catch(() => setFailed(true)), [playerName]);
    useEffect(() => { void load(); }, [load]);

    /** `key` names a spend whose request id must survive a lost answer. */
    const run = (body: Record<string, unknown>, done: (data: Reply) => string, key?: string) => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        setNote("");
        ask(playerName, key ? { ...body, requestId: requestFor(key) } : body).then(({ ok, status, data }) => {
            // A done or refused request is settled. A lost answer or a server fault keeps its id for the retry.
            if (key && status < 500) pending.current.delete(key);
            if (!ok) { setNote(String(data?.error || "The broker did not answer. Try again.")); return; }
            setNote(done(data ?? {}));
        }).catch(() => setNote("The broker did not answer. Try again.")).finally(() => { busyRef.current = false; setBusy(false); });
    };

    const pledge = () => run({ action: "pledge", faction }, data => {
        if (data.view) setView(data.view);
        void load();
        return `You are pledged to ${COAST_FACTION_NAMES[faction]}.`;
    });
    const buy = (good: Shelf) => run({ action: "buy", good: good.id }, data => {
        if (data.character) commit(data.character, data._saveVersion);
        if (data.brokers) setBrokers(data.brokers);
        if (data.drawn) return `The crate held ${data.drawn.count} × ${data.drawn.name ?? "something from the stock"}.`;
        return `You bought ${good.name}. You have ${coins(data.tideCoins)} Tide Coins left.`;
    }, "buy:" + good.id);
    const pick = (good: Shelf) => run({ action: "bracket-pick", good: good.id }, data => {
        if (data.character) commit(data.character, data._saveVersion);
        if (data.brokers) setBrokers(data.brokers);
        if (data.bracket) setBracket(data.bracket);
        return `You took ${data.count ?? 1} × ${data.name ?? good.name} as your bracket prize.`;
    }, "pick:" + good.id);
    const restock = () => run({ action: "bracket-restock" }, data => {
        if (data.brokers) setBrokers(data.brokers);
        if (data.bracket) setBracket(data.bracket);
        return `The ${name} broker restocked your goods for this week.`;
    });
    const job = (action: "take-job" | "claim-job", entry: Job) => run({ action, job: entry.id }, data => {
        if (data.jobs) setJobs(data.jobs);
        if (data.character) commit(data.character, data._saveVersion);
        if (action === "claim-job" && data.paid) {
            void load();
            return `You were paid ${coins(data.paid.tideCoins)} Tide Coins and ${coins(data.paid.standing)} standing.`;
        }
        return "You took the job.";
    });

    if (failed) return <section className="coast-record-part"><p role="status">The broker's records could not be read. Try again in a moment.</p><button type="button" onClick={leave}>Back</button></section>;
    if (!view || !brokers) return <section className="coast-record-part"><p role="status">The broker looks up from the ledger…</p><button type="button" onClick={leave}>Back</button></section>;
    const standing = view.factions.find(entry => entry.id === faction);
    const broker = brokers.brokers.find(entry => entry.faction === faction);
    const pledged = view.pledge?.faction === faction;
    const board = jobs?.board.filter(entry => entry.faction === faction) ?? [];
    const waitUntil = view.pledge && !pledged && view.repledgeAt > readAt ? view.repledgeAt : 0;
    const why = (good: Shelf) => good.remaining < 1 ? "None left this week" : brokers.tideCoins < good.price ? `${coins(good.price - brokers.tideCoins)} Tide Coins short` : `Buy for ${coins(good.price)}`;
    const carried = Object.entries(brokers.kept).filter(([id, count]) => count > 0 && KEPT_NAMES[id]);

    return <section className="coast-record-part" aria-label={`${name} broker`}>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 12 }}>
            {portrait && <img src={portrait} alt="" width={107} height={160} style={{ flex: "none", objectFit: "contain" }} />}
            <div>
                <p className="coast-world-eyebrow">Broker</p>
                <h3><img src={coastCrestArt(faction)} alt="" width={32} height={32} style={{ verticalAlign: "middle", marginRight: 8 }} />{name}</h3>
            </div>
        </div>
        <p><img src={COAST_TIDE_COIN_ART} alt="" width={24} height={24} style={{ verticalAlign: "middle", marginRight: 6 }} />You hold <strong>{coins(brokers.tideCoins)}</strong> Tide Coins.</p>
        {standing && <p>Your standing here is {standing.rankName}, {coins(standing.standing)}{standing.next ? ` (${standing.next.name} at ${coins(standing.next.at)})` : ""}.</p>}
        {pledged ? <p>You are pledged to {name}.</p>
            : standing?.invited ? <>
                <p>{name} has invited you.{waitUntil ? <> You can change your pledge after <time dateTime={new Date(waitUntil).toISOString()}>{dateTime(waitUntil)}</time>.</> : ""}</p>
                {!waitUntil && <div className="coast-record-actions"><button type="button" disabled={busy} onClick={pledge}>{view.pledge ? `Pledge to ${name} instead` : `Pledge to ${name}`}</button></div>}
            </>
            : <p className="hint">{name} invites those who reach {PROVEN.name} standing ({PROVEN.min}).</p>}

        <h4>This week's goods</h4>
        {broker?.open ? <ul className="coast-record-list">
            {broker.goods.map(good => <Good key={good.id} good={good}>
                <strong>{good.name}</strong>{good.count && good.count > 1 ? ` × ${good.count}` : ""}: {coins(good.price)} Tide Coins. {good.remaining} of {good.weekly} left this week.
                <div className="coast-record-actions">
                    <button type="button" disabled={busy || good.remaining < 1 || brokers.tideCoins < good.price} onClick={() => buy(good)}>{why(good)}</button>
                </div>
            </Good>)}
        </ul> : <p className="hint">The broker sells to those who reach {TRUSTED.name} standing ({TRUSTED.min}).</p>}

        {!!bracket?.picks && !!broker?.goods.length && <>
            <h4>Your bracket prize</h4>
            <p>You have {bracket.picks} free {bracket.picks === 1 ? "pick" : "picks"} from any broker's goods this week. They do not count against the weekly limits.</p>
            <ul className="coast-record-list">
                {broker.goods.map(good => <Good key={good.id} good={good}>
                    <strong>{good.name}</strong>{good.count && good.count > 1 ? ` × ${good.count}` : ""}
                    <div className="coast-record-actions"><button type="button" disabled={busy} onClick={() => pick(good)}>Take it free</button></div>
                </Good>)}
            </ul>
        </>}
        {pledged && bracket?.restock?.faction === faction && <>
            <p>{name} won the coast bracket. {bracket.restock.used ? "You have used your free restock."
                : <>You may restock this broker's goods for free once before <time dateTime={new Date(bracket.restock.until).toISOString()}>{dateTime(bracket.restock.until)}</time>.</>}</p>
            {!bracket.restock.used && <div className="coast-record-actions"><button type="button" disabled={busy} onClick={restock}>Restock</button></div>}
        </>}

        {!!broker?.specialty.length && <>
            <h4>For the pledged</h4>
            <ul className="coast-record-list">
                {broker.specialty.map(good => <Good key={good.id} good={good}>
                    <strong>{good.name}</strong>: {good.detail} {coins(good.price)} Tide Coins. {good.remaining} of {good.weekly} left this week.
                    {pledged && broker.open
                        ? <div className="coast-record-actions"><button type="button" disabled={busy || good.remaining < 1 || brokers.tideCoins < good.price} onClick={() => buy(good)}>{why(good)}</button></div>
                        : <span className="hint"> Only pledged members at {TRUSTED.name} standing can buy it.</span>}
                </Good>)}
            </ul>
        </>}
        {carried.length > 0 && <p>You carry {carried.map(([id, count]) => `${count} × ${KEPT_NAMES[id]}`).join(", ")}.</p>}
        {faction === "wild" && pledged && <Suspense fallback={null}><CoastWhistle character={character} sharedImages={sharedImages} commit={commit} /></Suspense>}

        {jobs && !!board.length && <>
            <h4>Jobs today ({jobs.taken} of {jobs.max} taken across all brokers)</h4>
            <ul className="coast-record-list" aria-label={`${name} jobs`}>
                {board.map(entry => <li key={entry.id}>
                    {entry.kind === "deliver" ? `Hand in ${entry.need} ${entry.itemName ?? "materials"}` : <>{JOB_TEXT[entry.kind] ?? "Work for the broker"}, {entry.status === "open" ? `${entry.need} needed` : `${entry.progress} of ${entry.need}`}</>}.
                    {" "}It pays {coins(entry.tideCoins)} Tide Coins and {coins(entry.standing)} standing.{entry.status === "claimed" ? " You have been paid." : ""}
                    <div className="coast-record-actions">
                        {entry.status === "open" && jobs.taken < jobs.max && <button type="button" disabled={busy} onClick={() => job("take-job", entry)}>Take job</button>}
                        {entry.status === "ready" && <button type="button" disabled={busy} onClick={() => job("claim-job", entry)}>{entry.kind === "deliver" ? "Hand in" : "Claim pay"}</button>}
                    </div>
                </li>)}
            </ul>
        </>}
        {note && <p role="status">{note}</p>}
        <button type="button" onClick={leave}>Back</button>
    </section>;
}
