/*
 * A coast expedition, opened from its keeper's building (docs/coast-of-exiles-plan.md, section 9).
 * Every decision is sent to the server, which holds the run; this view only shows what it answers.
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { Character } from "../../types/character";
import { fetchTowerState, type TowerSession } from "../../lib/towers-api";
import { setScreenFightActive } from "../../lib/screen-guards";
import { playerSlug } from "../../lib/utils";
import { gameConfirm } from "../../components/GameAlert";
import {
    actCoastExpParty, actCoastExpedition, fetchCoastExpParty, fetchCoastExpedition, fightCoastExpedition, settleCoastExpedition, startCoastExpedition,
    startCoastExpeditionParty, type CoastExpPartyState, type CoastExpeditionRunView, type CoastExpeditionState,
} from "../../lib/coast-expedition-api";
import { COAST_INFAMY_MAX, COAST_SHRINE_REVEAL_SPOILS } from "../../../../shared/coast-expeditions";
import { COAST_FACTION_NAMES, coastFactionBareName, type CoastFaction } from "../../../../shared/coast-factions";
import CoastExpeditionParty from "./CoastExpeditionParty";
import CoastInterior from "./CoastInterior";
import { COAST_RUN_FLOORS, coastRunFloor, coastRunSpot } from "../../lib/coast-run-floor";
import type { CoastFloor } from "../../../../shared/coast-world-rules";
import "../../components/coast-records.css";

/** How often a party member's view asks again, so the host's choices reach everyone. */
const PARTY_POLL_MS = 4_000;

const BattleTowerFight = lazy(() => import("../BattleTowerFight").then((module) => ({ default: module.BattleTowerFight })));

const STAGE: Record<string, string> = {
    route: "Act I: choose your way", act1: "Act I", check1: "Checkpoint", detour: "The back road", shrine: "The shrine", act2: "Act II",
    check2: "Checkpoint", act3: "Act III", check3: "Checkpoint", champion: "The champion", over: "Over",
};
const ENDED: Record<string, string> = {
    banked: "You banked your Spoils.", lost: "You were beaten. Nothing you had not banked was kept.",
    expired: "The tide turned before you banked. Nothing was kept.", forfeit: "You turned back. Nothing was kept.",
};
const coins = (value: number) => value.toLocaleString();

type Props = {
    character: Character;
    sharedImages?: Record<string, string>;
    expedition: string;
    leave: () => void;
    /** Told while a fight is on screen, so the sheet that holds this view fills the window and cannot be closed under it. */
    onFight?: (active: boolean) => void;
    /** The gate's painted floors. With one per act, an active run is walked; otherwise it is all buttons. */
    floors?: CoastFloor[];
    avatar?: string | null;
};

/** Specialty goods a player can use on a run, and where (mirrors api/coast/_expedition.ts). */
const KEPT = [
    { id: "illuminated-page", name: "Illuminated Page", stages: ["route", "act1", "check1", "detour"] },
    { id: "cartographers-seal", name: "Cartographer's Seal", stages: ["route", "act1", "check1", "detour", "shrine", "act2", "check2", "act3", "check3"] },
] as const;

export default function CoastExpedition({ character, sharedImages, expedition, leave, onFight, floors, avatar }: Props) {
    const me = character.name;
    /** The server names players by slug (leader, members, host). */
    const mySlug = playerSlug(character.name);
    const [state, setState] = useState<CoastExpeditionState | null>(null);
    const [run, setRun] = useState<CoastExpeditionRunView | null>(null);
    /** When `run` was read, by this device's clock, so the time left keeps counting between reads. */
    const [readAt, setReadAt] = useState(0);
    const [clock, setClock] = useState(0);
    const [picked, setPicked] = useState<string[]>([]);
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState("");
    /** The painted spot last reached, kept so a fight returns the player to where they stood. */
    const [reached, setReached] = useState<{ floor: number; name: string; tile: number } | null>(null);
    // The choices sit under the painted floor, so reaching a spot brings them into view.
    const panel = useRef<HTMLDivElement>(null);
    useEffect(() => { if (reached) panel.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [reached]);
    const [fight, setFight] = useState<{ runId: string; session: TowerSession; detour: boolean } | null>(null);

    const showRun = useCallback((next: CoastExpeditionRunView | null) => { setRun(next); setReadAt(Date.now()); setClock(Date.now()); }, []);
    const load = useCallback(async (runId?: string) => {
        const next = await fetchCoastExpedition(me, runId);
        setState(next);
        showRun(next.run);
    }, [me, showRun]);
    useEffect(() => {
        let alive = true;
        fetchCoastExpedition(me).then((next) => { if (alive) { setState(next); showRun(next.run); } })
            .catch((error: Error) => { if (alive) setNote(error.message); });
        return () => { alive = false; };
    }, [me, showRun]);
    const fighting = !!fight;
    useEffect(() => {
        setScreenFightActive("worldMap", fighting);
        onFight?.(fighting);
        return () => { setScreenFightActive("worldMap", false); onFight?.(false); };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- onFight is the host's setter; only the fight starting or ending matters
    }, [fighting]);
    const active = run?.status === "active";
    useEffect(() => {
        if (!active || fighting) return;
        const timer = window.setInterval(() => setClock(Date.now()), 20_000);
        return () => window.clearInterval(timer);
    }, [active, fighting]);

    // The ready room. Read once on open, then kept current while the player is in a room or on a party run.
    const [room, setRoom] = useState<CoastExpPartyState | null>(null);
    useEffect(() => {
        let alive = true;
        fetchCoastExpParty(me).then((next) => { if (alive) setRoom(next); }).catch(() => undefined);
        return () => { alive = false; };
    }, [me]);
    const inRoom = !!room?.party;
    const onPartyRun = !!run && run.status === "active" && run.members.length > 1;
    useEffect(() => {
        if (fight || busy || (!inRoom && !onPartyRun)) return;
        let alive = true;
        const timer = window.setInterval(() => {
            if (document.hidden) return;
            void fetchCoastExpParty(me).then((next) => { if (alive) setRoom(next); }).catch(() => undefined);
            void fetchCoastExpedition(me, run?.id).then((next) => { if (alive) { setState(next); showRun(next.run); } }).catch(() => undefined);
        }, PARTY_POLL_MS);
        // A read sent before a choice must not land over that choice's answer: `alive` drops it.
        return () => { alive = false; window.clearInterval(timer); };
    }, [fight, busy, inRoom, onPartyRun, me, run?.id, showRun]);
    const roomAct = (action: string, extra: Record<string, unknown> = {}) => {
        if (busy) return;
        setBusy(true);
        setNote("");
        actCoastExpParty(me, action, extra).then(setRoom).catch((error: Error) => setNote(error.message)).finally(() => setBusy(false));
    };

    const act = async (work: () => Promise<{ run: CoastExpeditionRunView }>) => {
        if (busy) return;
        setBusy(true);
        setNote("");
        try { showRun((await work()).run); }
        catch (error) { setNote((error as Error).message); }
        finally { setBusy(false); }
    };
    const choose = (action: string, extra: Record<string, unknown> = {}) => act(() => actCoastExpedition(me, action, extra));
    const openFight = async () => {
        if (busy) return;
        setBusy(true);
        setNote("");
        try {
            const started = await fightCoastExpedition(me);
            showRun(started.run);
            setFight({ runId: started.fightId, session: await fetchTowerState(started.fightId, me), detour: started.run.stage === "detour" });
        } catch (error) { setNote((error as Error).message); }
        finally { setBusy(false); }
    };
    const turnBack = async () => {
        if (await gameConfirm("Turn back? Anything you have not banked is lost.")) void choose("forfeit");
    };
    // The fight is played on the Tower's own screen; the run reads its result back.
    const settleFight = useCallback(async () => { showRun((await settleCoastExpedition(me)).run); return {}; }, [me, showRun]);
    const closeFight = () => { setFight(null); void load(run?.id).catch(() => undefined); };

    if (fight) {
        return <Suspense fallback={<div className="coast-site-body"><p role="status">The fight is starting…</p></div>}>
            <BattleTowerFight character={character} sharedImages={sharedImages} runId={fight.runId} initialSession={fight.session}
                settleFn={settleFight} settleOnAnyDone resumeFrom={run?.name ?? "the expedition"} onExit={closeFight} onLeaveActive={closeFight}
                renderResult={({ won, settleState, retry, onExit: exit }) => (
                    <div className="battle-ended-overlay"><div className="card battle-ended-card" role="status">
                        <h2>{won ? "You won the fight" : "You were beaten"}</h2>
                        <p>{settleState === "failed" ? "The outcome could not be saved."
                            : fight.detour ? (won ? "The freight is through." : "The outriders took the freight. The expedition goes on.")
                            : won ? "Your Spoils are counted." : "The expedition is over. Anything not banked is lost."}</p>
                        {settleState === "failed" && <button type="button" onClick={retry}>Retry</button>}
                        <button type="button" disabled={settleState === "pending" || settleState === "idle"} onClick={exit}>Return to the expedition</button>
                    </div></div>
                )} />
        </Suspense>;
    }

    if (!state) return <div className="coast-site-body"><p role="status">{note || "Asking the keeper…"}</p><button type="button" onClick={leave}>Back</button></div>;
    const def = state.expeditions.find((entry) => entry.id === expedition);
    const trial = !!def?.trial;

    if (!run) {
        const infamy = state.infamy.filter((option) => picked.includes(option.id)).reduce((sum, option) => sum + option.cost, 0);
        const toggle = (id: string) => setPicked((current) => current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]);
        const party = room?.party ?? null;
        return <div className="coast-site-body">
            <p className="coast-world-eyebrow">{trial ? "Warlord trial" : "Expedition"}</p>
            <h3>{def?.name ?? "Expedition"}</h3>
            <p>{trial ? `Three acts and its master. Spoils buy from the shrine and the pack on the way, and are not banked. Beat the master once for its title${expedition === "throne-of-exiles" ? "" : " and 2,000 ryo"}. A lost trial can be tried again at once.`
                : "Three acts and a champion. At each checkpoint you bank your Spoils and go home, or go on for more. Lose a fight and everything you have not banked is lost."}</p>
            {!trial && <p className="hint">{state.runsLeft > 0 ? `You can set out ${state.runsLeft === 1 ? "once" : `${state.runsLeft} times`} more today.` : "You have been on an expedition today. Come back tomorrow."}</p>}
            <fieldset className="coast-record-checks">
                <legend>Infamy {infamy} of {COAST_INFAMY_MAX}. Higher Infamy pays more Spoils.</legend>
                {state.infamy.map((option) => {
                    const on = picked.includes(option.id);
                    return <label key={option.id}>
                        <input type="checkbox" checked={on} disabled={!on && infamy + option.cost > COAST_INFAMY_MAX} onChange={() => toggle(option.id)} />
                        <span><strong>{option.name}</strong> ({option.cost}): {option.detail}</span>
                    </label>;
                })}
            </fieldset>
            {room && <CoastExpeditionParty me={mySlug} state={room} busy={busy} act={roomAct} />}
            {note && <p role="status">{note}</p>}
            {!party && <button type="button" disabled={busy || (!trial && state.runsLeft < 1)} onClick={() => void act(() => startCoastExpedition(me, expedition, picked))}>Set out alone</button>}
            {party && party.hostSlug === mySlug && <button type="button" disabled={busy || (!trial && state.runsLeft < 1) || !party.canStart}
                onClick={() => void act(() => startCoastExpeditionParty(me, expedition, picked, party.id, party.version))}>
                {party.canStart ? "Set out with the party" : `Set out with the party (${party.members.length < party.min ? `needs ${party.min} or more` : "everyone must be ready"})`}
            </button>}
            <button type="button" onClick={leave}>Back</button>
        </div>;
    }

    const minutes = Math.max(0, Math.ceil((run.endsAt - run.now - Math.max(0, clock - readAt)) / 60_000));
    const you = run.members.find((member) => member.slug === mySlug) ?? run.members[0];
    const atCheckpoint = run.stage === "check1" || run.stage === "check2" || run.stage === "check3";
    const leader = run.leader === mySlug;
    const leaderName = run.members.find((member) => member.slug === run.leader)?.displayName ?? "the leader";
    const freightWaiting = run.stage === "check1" && !!run.freight && !run.freight.result;
    const bankWorth = `${coins(run.bankWorth.tideCoins)} Tide Coins${run.bankWorth.standing > 0 ? ` and ${coins(run.bankWorth.standing)} standing` : ""}`;
    const level = floors?.length === COAST_RUN_FLOORS && run.status === "active" ? coastRunFloor(run.stage) : undefined;
    const floor = level === undefined ? undefined : floors![level];
    const spot = floor && coastRunSpot(floor.stations, run.stage, run.fightIndex);
    /** Without floors every step is offered here; on them, only at its lit spot. */
    const here = !floor || (!!reached && reached.floor === level && reached.name === spot);
    const body = <div className="coast-site-body" ref={panel}>
        <p className="coast-world-eyebrow">{run.name} · Infamy {run.infamy} · enemies level {run.level}</p>
        <h3>{STAGE[run.stage] ?? "The expedition"}</h3>
        {run.status === "active" && <p className="hint">{minutes} {minutes === 1 ? "minute" : "minutes"} left. Health {Math.round(you?.hpPct ?? 100)}%. Spoils {coins(run.spoils)}{run.trial ? ", to spend on the way." : `, worth ${bankWorth} if banked.`}</p>}
        {run.members.length > 1 && <p className="hint">Party: {run.members.map((member) => `${member.displayName}${member.slug === run.leader ? " (leader)" : ""} ${Math.round(member.hpPct)}%`).join(", ")}.</p>}
        {run.status === "active" && !leader && <p className="hint">Only the leader decides where the party goes. {leaderName} is choosing.</p>}
        {run.boons.length > 0 && <p className="hint">Boons: {run.boons.map((boon) => boon.name).join(", ")}.</p>}
        {run.prep.length > 0 && <p className="hint">Used on this run: {run.prep.join(", ")}.</p>}
        {run.status === "active" && KEPT.filter((good) => (character.coastGoods?.[good.id] ?? 0) > 0 && !run.prep.includes(good.name) && (good.stages as readonly string[]).includes(run.stage)).map((good) =>
            <button key={good.id} type="button" disabled={busy} onClick={() => void choose("prep", { good: good.id })}>Use {good.name} ({character.coastGoods?.[good.id]} left)</button>)}

        {run.status === "active" && run.freightOffer && character.coastPledge?.faction === "veil" && <section className="coast-room-duty">
            <h4>Contraband freight</h4>
            <p>Load the Black Veil's freight for {coins(run.freightOffer.cost)} Tide Coins. Get it past the Watch at the first checkpoint and it pays you {coins(run.freightOffer.payout)}. Straight through, the Watch seizes it 1 time in {run.freightOffer.seizeOneIn}; round by the back road, you fight its outriders instead.</p>
            <p className="hint">Needs your clan to fly the Black Veil banner over a Fortified Dojo.</p>
            <button type="button" disabled={busy} onClick={() => void choose("load-freight")}>Load the freight</button>
        </section>}
        {run.freight && <p className="hint">
            {run.freight.by} carries contraband freight.{" "}
            {run.freight.result === "delivered" ? `It got through: ${coins(run.freight.paid ?? run.freight.payout)} Tide Coins paid.`
                : run.freight.result === "seized" ? "The Watch seized it. It pays nothing."
                : run.freight.result === "lost" ? "The outriders took it. It pays nothing."
                : run.freight.way === "detour" ? "It is on the back road."
                : `It pays ${coins(run.freight.payout)} Tide Coins once it is past the Watch.`}
        </p>}

        {floor && !here && <p role="status">Walk to {spot}, marked ◇.</p>}

        {run.status === "over" && <section className="coast-record-part">
            <p>{run.trial ? (run.end === "banked" ? "The trial is won. Its title is in your title list." : "The trial is lost. You can try it again at once.") : run.end ? ENDED[run.end] : ""}</p>
            {run.paid && !run.trial && <p><strong>{coins(run.paid.tideCoins)} Tide Coins</strong>{run.paid.standing > 0 ? ` and ${coins(run.paid.standing)} standing` : ""}{run.paid.standing === 0 && run.end === "banked" ? ". Pledge to a faction and your expeditions earn its standing too." : "."}</p>}
        </section>}

        {here && run.status === "active" && run.stage === "route" && run.routes && <section className="coast-record-part">
            {run.routes.map((route) => <div key={route.id} className="coast-room-duty">
                <h4>{route.name}</h4>
                <p>{route.detail}</p>
                {route.pledge && <p className="hint">Only for those pledged to the {COAST_FACTION_NAMES[route.pledge as CoastFaction] ? coastFactionBareName(route.pledge as CoastFaction) : "faction that holds it"}.</p>}
                <button type="button" disabled={busy || !leader} onClick={() => void choose("route", { route: route.id })}>Take this way</button>
            </div>)}
        </section>}

        {(here || !!run.fightId) && run.status === "active" && run.nextFight && <section className="coast-record-part">
            <p>{run.nextFight.situation}</p>
            <button type="button" disabled={busy} onClick={() => void openFight()}>{run.fightId ? "Back to the fight" : `Fight ${run.nextFight.name}`}</button>
        </section>}

        {here && run.status === "active" && run.stage === "shrine" && run.shrine && <section className="coast-record-part">
            <p>Take one boon for the rest of the run.</p>
            {run.shrine.offers.map((boon) => <div key={boon.id} className="coast-room-duty">
                <h4>{boon.name}</h4><p>{boon.detail}</p>
                <button type="button" disabled={busy || !leader} onClick={() => void choose("boon", { boon: boon.id })}>Take it</button>
            </div>)}
            <div className="coast-work-actions">
                {!run.shrine.revealed && <button type="button" disabled={busy || !leader || run.spoils < COAST_SHRINE_REVEAL_SPOILS} onClick={() => void choose("reveal")}>Show two more ({COAST_SHRINE_REVEAL_SPOILS} Spoils)</button>}
                <button type="button" disabled={busy || !leader} onClick={() => void choose("favour")}>Take your school's favour instead</button>
            </div>
        </section>}

        {here && run.status === "active" && freightWaiting && <section className="coast-record-part">
            <p>The Watch checkpoint stands across the road. The freight has to pass it before you bank or go on.</p>
            <div className="coast-work-actions">
                <button type="button" disabled={busy || !leader} onClick={() => void choose("freight", { way: "direct" })}>Straight through (seized 1 time in {run.freight!.seizeOneIn})</button>
                <button type="button" disabled={busy || !leader} onClick={() => void choose("freight", { way: "detour" })}>Round by the back road (fight the outriders)</button>
            </div>
        </section>}

        {here && run.status === "active" && atCheckpoint && !freightWaiting && <section className="coast-record-part">
            {!run.trial && <p>Bank now for {bankWorth}, or go on.</p>}
            {run.ahead && <p className="hint">Your seal shows what waits ahead: {run.ahead.map((foe) => foe.count > 1 ? `${foe.count} × ${foe.name}` : foe.name).join(", ")}.</p>}
            <div className="coast-work-actions">
                {!run.trial && <button type="button" disabled={busy || !leader} onClick={() => void choose("bank")}>Bank and go home</button>}
                <button type="button" disabled={busy || !leader} onClick={() => void choose("continue")}>Go on</button>
            </div>
            <h4>{run.keeper}'s pack</h4>
            <ul className="coast-record-list">
                {run.shop.map((item) => <li key={item.id}>
                    <strong>{item.name}</strong> ({item.spoils} Spoils, {item.left} left): {item.detail}
                    <div className="coast-record-actions">
                        <button type="button" disabled={busy || !leader || item.left < 1 || run.spoils < item.spoils} onClick={() => void choose("shop", { item: item.id })}>
                            {item.left < 1 ? "None left" : run.spoils < item.spoils ? `${item.spoils - run.spoils} Spoils short` : "Buy"}</button>
                    </div>
                </li>)}
            </ul>
        </section>}

        {note && <p role="status">{note}</p>}
        {run.status === "active" && leader && !run.fightId && <button type="button" disabled={busy} onClick={() => void turnBack()}>Turn back</button>}
        <button type="button" onClick={leave}>Back</button>
    </div>;
    if (!floor) return body;
    return <>
        <CoastInterior key={level} floors={[{ ...floor, stairs: [] }]} player={character} avatar={avatar} leave={leave} outdoors
            initialTile={reached && reached.floor === level ? reached.tile : undefined} marked={spot ? [spot] : []}
            onArrive={(station) => setReached({ floor: level!, name: station.name, tile: station.approach })} />
        {body}
    </>;
}
