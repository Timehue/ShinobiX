/*
 * A coast broker at their hideout (docs/coast-of-exiles-plan.md, sections 5.3,
 * 6 and 7): the pledge, this week's goods for Tide Coins, the pledged-only
 * specialty goods and this broker's jobs. The server decides every price,
 * limit, draw and payout; this only shows them and asks.
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Character } from "../../types/character";
import { hasPlayerSave } from "../../lib/save-version";
import { pendingEconomyIntent, pendingEconomyOrders, readPendingEconomyIntent, economyIntentSettled, type EconomyIntent } from "../../lib/economy-request-intent";
import { serverNow } from "../../lib/server-clock";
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
type Jobs = { day: string; taken: number; max: number; board: Job[] };
type Bracket = { picks: number; restock: { faction: CoastFaction; until: number; used: boolean } | null };
type Reply = {
    ok?: boolean; error?: string; errorCode?: string; replayed?: boolean;
    order?: string; requestId?: string; goodId?: string; itemId?: string; bought?: number; remaining?: number;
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
        .then(async response => ({ ok: response.ok, status: response.status, data: await response.json().catch(() => null) as Reply | null }));

const whole = (amount: unknown): amount is number => Number.isSafeInteger(amount) && Number(amount) >= 0;
const validShelves = (value?: Brokers): value is Brokers => !!value && whole(value.tideCoins)
    && !!value.kept && typeof value.kept === "object" && Array.isArray(value.brokers)
    && value.brokers.every(b => Array.isArray(b?.goods) && Array.isArray(b.specialty)
        && [...b.goods, ...b.specialty].every(g => typeof g?.id === "string" && whole(g.price) && whole(g.remaining)));
const validJobs = (value?: Jobs): value is Jobs => !!value && typeof value.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.day)
    && whole(value.taken) && whole(value.max) && Array.isArray(value.board) && value.board.every(job => typeof job?.id === "string");
const validDate = (time: unknown): time is number => whole(time) && time <= 8_640_000_000_000_000;
const validBracket = (value?: Bracket): value is Bracket => whole(value?.picks)
    && (!value?.restock || (validDate(value.restock.until) && typeof value.restock.used === "boolean"));
const validView = (value?: View): value is View => !!value && validDate(value.repledgeAt) && Array.isArray(value.factions) && value.factions.every(f => typeof f?.id === "string");

function confirmed(body: Record<string, unknown>, data: Reply | null, playerName: string): data is Reply {
    if (data?.ok !== true) return false;
    if (body.requestId) {
        const action = body.action;
        const lookup = action === "check-buy" || action === "check-bracket-pick";
        if (data.requestId !== body.requestId || data.goodId !== body.good ||
            data.order !== (lookup ? action.slice(6) : action) || (lookup && data.replayed !== true)) return false;
    }
    switch (body.action) {
        case "check-buy":
        case "buy":
            return hasPlayerSave(data, playerName) && validShelves(data.brokers) && whole(data.tideCoins)
                && whole(data.bought) && whole(data.remaining) && typeof data.replayed === "boolean";
        case "check-bracket-pick":
        case "bracket-pick":
            return hasPlayerSave(data, playerName) && validShelves(data.brokers) && validBracket(data.bracket)
                && whole(data.count) && data.count > 0 && !!data.itemId && typeof data.replayed === "boolean";
        case "bracket-restock":
            return validShelves(data.brokers) && validBracket(data.bracket) && data.bracket.restock?.used === true;
        case "pledge":
            return hasPlayerSave(data, playerName) && validView(data.view) && data.view.pledge?.faction === body.faction;
        case "take-job":
            return validJobs(data.jobs) && data.jobs.day === body.day && data.jobs.board.some(j => j.id === body.job && (j.status === "taken" || j.status === "ready"));
        case "claim-job":
            return hasPlayerSave(data, playerName) && validJobs(data.jobs) && data.jobs.day === body.day
                && data.jobs.board.some(j => j.id === body.job && j.status === "claimed")
                && whole(data.paid?.tideCoins) && whole(data.paid?.standing);
        default:
            return false;
    }
}

type BrokerOrder = { action: "buy" | "bracket-pick"; good: string; intent: EconomyIntent };

function pendingOrder(playerName: string, faction: CoastFaction): BrokerOrder | null {
    const owner = [playerName.trim().toLowerCase(), faction];
    for (const { fields } of pendingEconomyOrders("coast-broker", owner)) {
        const [action, good] = fields;
        if (fields.length !== 2 || (action !== "buy" && action !== "bracket-pick") ||
            typeof good !== "string" || !good.startsWith(faction + ":") || !/^[a-z0-9_-]{1,96}$/i.test(good.slice(faction.length + 1))) continue;
        const intent = readPendingEconomyIntent("coast-broker", [...owner, action, good]);
        if (intent) return { action, good, intent };
    }
    return null;
}

function Good({ good, children }: { good: Shelf; children: ReactNode }) {
    const art = (good.itemId ? starterItemArtworkFor(good.itemId) : "") || coastGoodArt(good.id);
    return <li className={art ? "has-art" : undefined}>
        {art && <img src={art} alt="" width={44} height={44} loading="lazy" />}
        <div>{children}</div>
    </li>;
}

type BrokerProps = {
    character: Character;
    faction: CoastFaction;
    commit: (character: Character, version: unknown) => boolean;
    leave: () => void;
    sharedImages?: Record<string, string>;
};

export default function CoastBroker(props: BrokerProps) {
    return <BrokerSession key={JSON.stringify([props.character.name, props.faction])} {...props} />;
}

function BrokerSession({ character, faction, commit, leave, sharedImages }: BrokerProps) {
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
    const [pending, setPending] = useState(() => pendingOrder(playerName, faction));
    const busyRef = useRef(false);
    const [failed, setFailed] = useState(false);
    const [readAt, setReadAt] = useState(0);
    const waitUntil = view?.pledge && view.pledge.faction !== faction && view.repledgeAt > readAt ? view.repledgeAt : 0;
    const restockUntil = bracket?.restock && bracket.restock.until > readAt ? bracket.restock.until : 0;
    useEffect(() => {
        const at = waitUntil && restockUntil ? Math.min(waitUntil, restockUntil) : waitUntil || restockUntil;
        if (!at) return;
        const update = () => setReadAt(serverNow());
        const timer = window.setTimeout(update, Math.max(0, Math.min(at - serverNow(), 2_147_483_647)));
        document.addEventListener("visibilitychange", update);
        return () => {
            window.clearTimeout(timer);
            document.removeEventListener("visibilitychange", update);
        };
    }, [waitUntil, restockUntil, readAt]);
    const active = useRef(false);
    const readId = useRef(0);
    const load = useCallback(async () => {
        const current = ++readId.current;
        try {
            const [state, stock, work] = await Promise.all([
                ask(playerName, { action: "state" }),
                ask(playerName, { action: "brokers" }),
                ask(playerName, { action: "jobs" }),
            ]);
            if (!active.current || current !== readId.current) return;
            if (!state.ok || state.data?.ok !== true || !validView(state.data.view) ||
                !stock.ok || stock.data?.ok !== true || !validShelves(stock.data.brokers)) {
                setFailed(true);
                return;
            }
            setView(state.data.view);
            setReadAt(serverNow());
            setBrokers(stock.data.brokers);
            setBracket(validBracket(stock.data.bracket) ? stock.data.bracket : null);
            setJobs(work.ok && work.data?.ok === true && validJobs(work.data.jobs) ? work.data.jobs : null);
        } catch {
            if (active.current && current === readId.current) setFailed(true);
        }
    }, [playerName]);
    useEffect(() => {
        active.current = true;
        const initial = window.setTimeout(() => { void load(); }, 0);
        return () => { active.current = false; window.clearTimeout(initial); };
    }, [load]);

    const run = (body: Record<string, unknown>, done: (data: Reply) => string, intent?: EconomyIntent) => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(true);
        setNote("");
        readId.current++;
        ask(playerName, body).then(({ ok, status, data }) => {
            if (!active.current) return;
            if (!ok || !confirmed(body, data, playerName)) {
                const lookup = body.action === "check-buy" || body.action === "check-bracket-pick";
                if (intent && !ok && data?.errorCode && economyIntentSettled(status, data)
                    && (!lookup || ["receipt-missing", "request-conflict", "already-claimed", "unknown-good", "not-on-offer"].includes(data.errorCode))) {
                    intent.complete();
                }
                if (status === 409 && (body.action === "take-job" || body.action === "claim-job")) {
                    if (data?.errorCode === "board-changed" && validJobs(data.jobs)) setJobs(data.jobs);
                    if (data?.errorCode === "claimed" && body.action === "claim-job" && validJobs(data.jobs)
                        && data.jobs.day === body.day && data.jobs.board.some(j => j.id === body.job && j.status === "claimed")
                        && hasPlayerSave(data, playerName)) {
                        setJobs(data.jobs);
                        commit(data.character, data._saveVersion);
                        void load();
                    }
                }
                setNote(data?.error || "The broker could not confirm this action. Try again.");
                return;
            }
            intent?.complete();
            if (body.action !== "take-job" && body.action !== "bracket-restock" && data.character
                && !commit(data.character, data._saveVersion)) {
                setNote("The broker confirmed your action. Refreshing the latest totals.");
                void load();
                return;
            }
            setNote(done(data));
        }).catch(() => {
            if (active.current) setNote("The broker did not answer. Try again.");
        }).finally(() => {
            busyRef.current = false;
            if (active.current) {
                if (intent) setPending(pendingOrder(playerName, faction));
                setBusy(false);
            }
        });
    };

    const pledge = () => run({ action: "pledge", faction }, data => {
        if (data.view) setView(data.view);
        void load();
        return `You are pledged to ${COAST_FACTION_NAMES[faction]}.`;
    });
    const order = (action: BrokerOrder["action"], good: Shelf) => {
        if (busyRef.current || pending) return;
        const unresolved = pendingOrder(playerName, faction);
        if (unresolved) { setPending(unresolved); return; }
        const intent = pendingEconomyIntent("coast-broker", [playerName.trim().toLowerCase(), faction, action, good.id]);
        run({ action, good: good.id, requestId: intent.requestId }, data => completeOrder(data, good.name), intent);
    };
    const check = ({ action, good, intent }: BrokerOrder) => {
        const listed = [...(broker?.goods ?? []), ...(broker?.specialty ?? [])].find(entry => entry.id === good);
        run({ action: `check-${action}`, good, requestId: intent.requestId }, data => completeOrder(data, listed?.name), intent);
    };
    const completeOrder = (data: Reply, goodName?: string) => {
        if (data.brokers) setBrokers(data.brokers);
        if (data.order === "bracket-pick") {
            if (data.bracket) setBracket(data.bracket);
            return `You took ${data.count} × ${data.name ?? goodName ?? "the item"} as your bracket prize.`;
        }
        if (data.drawn) return `The crate held ${data.drawn.count} × ${data.drawn.name ?? "something from the stock"}.`;
        const paid = goodName ? `You bought ${goodName}.` : "Your purchase is confirmed.";
        return `${paid} You have ${coins(data.tideCoins)} Tide Coins left.`;
    };
    const restock = () => run({ action: "bracket-restock" }, data => {
        if (data.brokers) setBrokers(data.brokers);
        if (data.bracket) setBracket(data.bracket);
        return `The ${name} broker restocked your goods for this week.`;
    });
    const job = (action: "take-job" | "claim-job", entry: Job) => run({ action, job: entry.id, day: jobs?.day }, data => {
        if (data.jobs) setJobs(data.jobs);
        if (action === "claim-job" && data.paid) {
            void load();
            return `You were paid ${coins(data.paid.tideCoins)} Tide Coins and ${coins(data.paid.standing)} standing.`;
        }
        return "You took the job.";
    });

    if (failed) return <section className="coast-record-part">
        <p role="status">The broker's records could not be read.</p>
        <button type="button" onClick={() => { setFailed(false); void load(); }}>Try again</button>
        <button type="button" onClick={leave}>Back</button>
    </section>;
    if (!view || !brokers) return <section className="coast-record-part"><p role="status">The broker looks up from the ledger…</p><button type="button" onClick={leave}>Back</button></section>;
    const standing = view.factions.find(entry => entry.id === faction);
    const broker = brokers.brokers.find(entry => entry.faction === faction);
    const pledged = view.pledge?.faction === faction;
    const board = jobs?.board.filter(entry => entry.faction === faction) ?? [];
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

        {pending && <div className="coast-record-actions">
            <p>Your last {pending.action === "buy" ? "purchase" : "bracket pick"} is unconfirmed. Checking the receipt won’t spend coins or use another pick.</p>
            <button type="button" disabled={busy} onClick={() => check(pending)}>Check receipt</button>
        </div>}
        <h4>This week's goods</h4>
        {broker?.open ? <ul className="coast-record-list">
            {broker.goods.map(good => <Good key={good.id} good={good}>
                <strong>{good.name}</strong>{good.count && good.count > 1 ? ` × ${good.count}` : ""}: {coins(good.price)} Tide Coins. {good.remaining} of {good.weekly} left this week.
                <div className="coast-record-actions">
                    <button type="button" disabled={busy || !!pending || good.remaining < 1 || brokers.tideCoins < good.price} onClick={() => order("buy", good)}>{why(good)}</button>
                </div>
            </Good>)}
        </ul> : <p className="hint">The broker sells to those who reach {TRUSTED.name} standing ({TRUSTED.min}).</p>}

        {!!bracket?.picks && !!broker?.goods.length && <>
            <h4>Your bracket prize</h4>
            <p>You have {bracket.picks} free {bracket.picks === 1 ? "pick" : "picks"} from any broker's goods this week. They do not count against the weekly limits.</p>
            <ul className="coast-record-list">
                {broker.goods.map(good => <Good key={good.id} good={good}>
                    <strong>{good.name}</strong>{good.count && good.count > 1 ? ` × ${good.count}` : ""}
                    <div className="coast-record-actions"><button type="button" disabled={busy || !!pending} onClick={() => order("bracket-pick", good)}>Take it free</button></div>
                </Good>)}
            </ul>
        </>}
        {pledged && restockUntil > 0 && bracket?.restock?.faction === faction && <>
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
                        ? <div className="coast-record-actions"><button type="button" disabled={busy || !!pending || good.remaining < 1 || brokers.tideCoins < good.price} onClick={() => order("buy", good)}>{why(good)}</button></div>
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
