/*
 * A coast expedition, opened from its keeper's building (docs/coast-of-exiles-plan.md, section 9).
 * Every decision is sent to the server, which holds the run; this view only shows what it answers.
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { BattleResultDialog } from "../../components/BattleResultDialog";
import type { Character } from "../../types/character";
import { fetchTowerState, type TowerSession } from "../../lib/towers-api";
import { setScreenFightActive } from "../../lib/screen-guards";
import { playerSlug } from "../../lib/utils";
import { GameArtIcon } from "../../components/GameArtIcon";
import { gameConfirm } from "../../components/GameAlert";
import {
    actCoastExpParty, actCoastExpedition, fetchCoastExpParty, fetchCoastExpedition, fightCoastExpedition, settleCoastExpedition, startCoastExpedition,
    startCoastExpeditionParty, type CoastExpPartyState, type CoastExpeditionRunView, type CoastExpeditionState,
} from "../../lib/coast-expedition-api";
import { COAST_SHRINE_REVEAL_SPOILS } from "../../../../shared/coast-expeditions";
import { COAST_FACTION_NAMES, coastFactionBareName, type CoastFaction } from "../../../../shared/coast-factions";
import { CoastReturn } from "./CoastReturn";
import { CoastLaunch } from "./CoastLaunch";
import { CoastWaypoints } from "./CoastWaypoints";
import { CoastRunBrief } from "./CoastRunBrief";
import { CoastAdvice } from "./CoastAdvice";
import CoastRunField, { type CoastFieldWalk } from "./CoastRunField";
import { COAST_RUN_FLOORS, coastRunFloor, coastRunFloors, coastRunSpot } from "../../lib/coast-run-floor";
import type { CoastWorld } from "../../lib/quest-lines-api";
import "../../components/coast-records.css";

/** How often a party member's view asks again, so the host's choices reach everyone. */
const PARTY_POLL_MS = 4_000;

const BattleTowerFight = lazy(() => import("../BattleTowerFight").then((module) => ({ default: module.BattleTowerFight })));

const STAGE: Record<string, string> = {
    route: "Act I: choose your way", act1: "Act I", check1: "Checkpoint", detour: "The back road", shrine: "The shrine", act2: "Act II",
    check2: "Checkpoint", act3: "Act III", check3: "Checkpoint", champion: "The champion", over: "Over",
};
const coins = (value: number) => value.toLocaleString();

type Props = {
    character: Character;
    sharedImages?: Record<string, string>;
    expedition: string;
    leave: () => void;
    /** Pause gate dismissal and hide its scrim once combat takes the viewport. */
    onFight?: (active: boolean) => void;
    sectors: CoastWorld["sectors"];
    avatar?: string | null;
};

/** Specialty goods a player can use on a run, and where (mirrors api/coast/_expedition.ts). */
const KEPT = [
    { id: "illuminated-page", name: "Illuminated Page", stages: ["route", "act1", "check1", "detour"] },
    { id: "cartographers-seal", name: "Cartographer's Seal", stages: ["route", "act1", "check1", "detour", "shrine", "act2", "check2", "act3", "check3"] },
] as const;

export default function CoastExpedition({ character, sharedImages, expedition, leave, onFight, sectors, avatar }: Props) {
    const me = character.name;
    /** The server names players by slug (leader, members, host). */
    const mySlug = playerSlug(character.name);
    const [state, setState] = useState<CoastExpeditionState | null>(null);
    const [gateAttempt, setGateAttempt] = useState(0);
    const [run, setRun] = useState<CoastExpeditionRunView | null>(null);
    /** When `run` was read, by this device's clock, so the time left keeps counting between reads. */
    const [readAt, setReadAt] = useState(0);
    const [clock, setClock] = useState(0);
    const [busy, setBusy] = useState(false);
    const [note, setNote] = useState("");
    /** The painted spot last reached, kept so a fight returns the player to where they stood. */
    const [reached, setReached] = useState<{ runId: string; floor: number; name: string; tile: number } | null>(null);
    const navigation = useRef<CoastFieldWalk | null>(null);
    const panel = useRef<HTMLDivElement>(null);
    const openChoices = () => {
        const choice = panel.current?.querySelector<HTMLElement>('.coast-record-part') ?? panel.current;
        if (!choice) return;
        choice.focus({ preventScroll: true });
        choice.scrollIntoView({ block: "nearest", behavior: "instant" });
    };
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
    }, [me, showRun, gateAttempt]);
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

    // Party polling refreshes the deadline for a group. A solo player may
    // still be walking when time runs out. Request the actual settlement
    // from the server instead of leaving the field playable at zero.
    useEffect(() => {
        if (!run || run.status !== "active" || fighting || busy || run.members.length > 1) return;
        let alive = true;
        const remaining = run.endsAt - run.now - Math.max(0, Date.now() - readAt);
        const refresh = () => {
            void fetchCoastExpedition(me, run.id).then(next => {
                if (!alive) return;
                setState(next);
                showRun(next.run);
            }).catch(() => {
                if (!alive) return;
                setNote("Checking the tide. Reconnecting to the keeper…");
                timer = window.setTimeout(refresh, 6_000);
            });
        };
        let timer = window.setTimeout(refresh, Math.max(250, remaining + 200));
        return () => { alive = false; window.clearTimeout(timer); };
    }, [run, readAt, busy, fighting, showRun, me]);

    // Keep the visible invitation list current even before the player joins.
    // Undefined while we check for a host, null after a failed check.
    const [room, setRoom] = useState<CoastExpPartyState | null>();
    useEffect(() => {
        let alive = true;
        fetchCoastExpParty(me).then((next) => { if (alive) setRoom(next); }).catch(() => { if (alive) setRoom(null); });
        return () => { alive = false; };
    }, [me]);
    const inRoom = !!room?.party;
    const partyChecked = room !== undefined;
    const expeditionChecked = !!state;
    const waitingForInvites = !run && !!room && !inRoom;
    const onPartyRun = !!run && run.status === "active" && run.members.length > 1;
    useEffect(() => {
        const watchRun = inRoom || onPartyRun;
        if (!expeditionChecked || fight || busy || (!watchRun && !waitingForInvites)) return;
        let alive = true;
        // Poll the two resources independently. A slow read must never
        // arrive after a newer poll and rewind the party or the route.
        let readingParty = false, readingRun = false;
        const timer = window.setInterval(() => {
            if (document.hidden) return;
            if (partyChecked && !readingParty) {
                readingParty = true;
                void fetchCoastExpParty(me).then((next) => { if (alive) setRoom(next); })
                    .catch(() => undefined).finally(() => { readingParty = false; });
            }
            if (watchRun && !readingRun) {
                readingRun = true;
                void fetchCoastExpedition(me, run?.id).then((next) => { if (alive) { setState(next); showRun(next.run); } })
                    .catch(() => undefined).finally(() => { readingRun = false; });
            }
        }, PARTY_POLL_MS);
        // A read sent before a choice must not land over that choice's answer: `alive` drops it.
        return () => { alive = false; window.clearInterval(timer); };
    }, [fight, busy, inRoom, onPartyRun, waitingForInvites, partyChecked, expeditionChecked, me, run?.id, showRun]);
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
    const choose = (action: string, extra: Record<string, unknown> = {}) => act(() => actCoastExpedition(me, action, { ...extra, runId: run?.id }));
    const openFight = async () => {
        if (busy) return;
        setBusy(true);
        setNote("");
        try {
            const started = await fightCoastExpedition(me, run?.id);
            showRun(started.run);
            setFight({ runId: started.fightId, session: await fetchTowerState(started.fightId, me), detour: started.run.stage === "detour" });
        } catch (error) { setNote((error as Error).message); }
        finally { setBusy(false); }
    };
    const turnBack = async () => {
        if (await gameConfirm("Abandon this run? You will lose all unbanked Spoils.")) void choose("forfeit");
    };
    // The fight is played on the Tower's own screen; the run reads its result back.
    const settleFight = useCallback(async () => {
        const result = await settleCoastExpedition(me, run?.id, fight?.runId);
        showRun(result.run);
        return result.outcome;
    }, [me, run?.id, fight?.runId, showRun]);
    const closeFight = () => {
        setFight(null);
        setBusy(true);
        void load(run?.id).catch((error: Error) => setNote(error.message)).finally(() => setBusy(false));
    };

    if (fight) {
        return <Suspense fallback={<div className="coast-site-body"><p role="status">The fight is starting…</p></div>}>
            <BattleTowerFight character={character} sharedImages={sharedImages} runId={fight.runId} initialSession={fight.session}
                settleFn={settleFight} settleOnAnyDone resumeFrom={run?.name ?? "the expedition"} onExit={closeFight} onLeaveActive={closeFight}
                renderResult={({ won, settleState, settleResult, retry, onExit: exit }) => (
                    <BattleResultDialog step={settleState} title={won ? "You won the fight" : "You were beaten"}>
                        <p role="status">{settleState === "failed" ? "The result is unconfirmed. Retry or check the expedition."
                            : settleState !== "settled" ? "Saving the fight result…"
                            : settleResult === "none" ? "The party has already resolved this fight."
                            : run?.trial ? (won ? "The trial fight is won." : "The trial is over.")
                            : fight.detour ? (won ? "The freight is through." : "The outriders took the freight. The expedition goes on.")
                            : won ? "Your Spoils are counted." : "The expedition is over. Anything not banked is lost."}</p>
                        {settleState === "failed" && <button type="button" onClick={retry}>Retry</button>}
                        {settleState === "failed" ? <button type="button" onClick={closeFight}>Check expedition</button>
                            : <button type="button" disabled={settleState !== "settled"} onClick={exit}>Return to the expedition</button>}
                    </BattleResultDialog>
                )} />
        </Suspense>;
    }

    if (!state) return <div className="coast-site-body">
        <p role="status">{note || "Asking the keeper…"}</p>
        {note && <button type="button" onClick={() => { setNote(""); setGateAttempt(n => n + 1); }}>Retry expedition</button>}
        <button type="button" onClick={leave}>Back</button>
    </div>;
    const def = state.expeditions.find((entry) => entry.id === expedition);
    if (!run) {
        if (!def) return <div className="coast-site-body">
            <p role="status">This expedition could not be found. Return to the gate and try again.</p>
            <button type="button" onClick={leave}>Back</button>
        </div>;
        return <CoastLaunch def={def} floors={coastRunFloors(sectors, expedition, def.sector)}
            state={state} room={room} level={character.level} busy={busy} note={note} me={mySlug} roomAct={roomAct} leave={leave}
            start={(picked, party) => void act(() => party
                ? startCoastExpeditionParty(me, expedition, picked, party.id, party.version)
                : startCoastExpedition(me, expedition, picked))} />;
    }

    const activeDef = state.expeditions.find(entry => entry.id === run.expedition);
    if (run.status === "over") return <CoastReturn def={activeDef} run={run} leave={leave} />;

    const minutes = Math.max(0, Math.ceil((run.endsAt - run.now - Math.max(0, clock - readAt)) / 60_000));
    const you = run.members.find((member) => member.slug === mySlug) ?? run.members[0];
    const atCheckpoint = run.stage === "check1" || run.stage === "check2" || run.stage === "check3";
    const leader = run.leader === mySlug;
    const leaderName = run.members.find((member) => member.slug === run.leader)?.displayName ?? "the leader";
    const freightWaiting = run.stage === "check1" && !!run.freight && !run.freight.result;
    const bankWorth = `${coins(run.bankWorth.tideCoins)} Tide Coins${character.coastPledge?.faction && run.bankWorth.standing > 0 ? ` and ${coins(run.bankWorth.standing)} standing` : ""}`;
    const sector = activeDef?.sector;
    const floors = sector === undefined ? undefined : coastRunFloors(sectors, run.expedition, sector);
    const level = floors?.length === COAST_RUN_FLOORS ? coastRunFloor(run.stage) : undefined;
    const floor = level === undefined ? undefined : floors?.[level];
    const spot = floor && coastRunSpot(floor.stations, run.stage, run.fightIndex, run);
    const target = floor?.stations.find(station => station.name === spot);
    const current = reached?.runId === run.id && reached.floor === level ? reached : undefined;
    const here = !target || current?.name === target.name;
    const inspected = floor?.stations.find(station => station.name === current?.name);
    const opening = (name: string) => run.routes?.filter(route => floor && coastRunSpot(
        floor.stations, "act1", 0, { trial: run.trial, route: route.id }) === name);
    // The keeper can explain every route. Scouting its first encounter on
    // foot also offers that approach, still subject to the leader's choice.
    const offered = here ? run.routes : inspected && opening(inspected.name);
    const full = run.members.every(member => member.hpPct >= 100);
    const body = <div className="coast-site-body" ref={panel} tabIndex={-1}>
        {floor ? <CoastRunBrief floor={floor} run={run} title={STAGE[run.stage] ?? run.name}
            minutes={minutes} hp={you?.hpPct ?? 100} bankWorth={bankWorth} here={here} target={spot} />
            : <>
                <p className="coast-world-eyebrow">{run.name} · Infamy {run.infamy} · enemies level {run.level}</p>
                <h3>{STAGE[run.stage] ?? "The expedition"}</h3>
                <p className="hint">{minutes} {minutes === 1 ? "minute" : "minutes"} left. Health {Math.round(you?.hpPct ?? 100)}%. Spoils {coins(run.spoils)}{run.trial ? ", to spend on the way." : `, worth ${bankWorth} if banked.`}</p>
            </>}
        {run.members.length > 1 && <ul className="cr-party" aria-label="Party health">
            {run.members.map(member => <li key={member.slug}>
                <span>{member.displayName}{member.slug === run.leader && <GameArtIcon kind="crown" size={18} title="Leader" />}</span>
                <b>{Math.round(member.hpPct)}%</b>
            </li>)}
        </ul>}
        {!leader && <p className="hint">Only the leader decides where the party goes. {leaderName} is choosing.</p>}
        {run.boons.length > 0 && <p className="hint">Shrine Blessings · {run.boons.map((boon) => boon.name).join(", ")}.</p>}
        {run.prep.length > 0 && <p className="hint">Supplies used · {run.prep.join(", ")}.</p>}
        {KEPT.filter((good) => (character.coastGoods?.[good.id] ?? 0) > 0 && !run.prep.includes(good.name) && (good.stages as readonly string[]).includes(run.stage)).map((good) =>
            <button key={good.id} type="button" disabled={busy} onClick={() => void choose("prep", { good: good.id })}>Use {good.name} ({character.coastGoods?.[good.id]} left)</button>)}

        {run.freightOffer && character.coastPledge?.faction === "veil" && <section className="coast-room-duty">
            <h4>Contraband freight</h4>
            <p>Load the Black Veil's freight for {coins(run.freightOffer.cost)} Tide Coins. Get it past the Watch at the first checkpoint and it pays you {coins(run.freightOffer.payout)}. Straight through, the Watch seizes it 1 time in {run.freightOffer.seizeOneIn}. Take the back road to fight its outriders instead.</p>
            <p className="hint">Needs your clan to fly the Black Veil banner over a Fortified Dojo.</p>
            <button type="button" disabled={busy} onClick={() => void choose("load-freight")}>Load the freight</button>
        </section>}
        {run.freight && <p className="hint">
            {run.freight.by} carries contraband freight.{" "}
            {run.freight.result === "delivered" ? `It got through · ${coins(run.freight.paid ?? run.freight.payout)} Tide Coins paid.`
                : run.freight.result === "seized" ? "The Watch seized it. It pays nothing."
                : run.freight.result === "lost" ? "The outriders took it. It pays nothing."
                : run.freight.way === "detour" ? "It is on the back road."
                : `It pays ${coins(run.freight.payout)} Tide Coins once it is past the Watch.`}
        </p>}

        {run.advice && <CoastAdvice run={run} me={mySlug} busy={busy} send={(option, prior) => void choose("advise", {
            runId: run.id, decision: run.advice?.decision, option, prior,
        })} />}

        {run.stage === "route" && !!offered?.length && <section className="coast-record-part" tabIndex={-1}>
            {!here && <p className="hint">You scouted this approach. Visit {spot} to compare all three routes.</p>}
            {offered.map((route) => <div key={route.id} className="coast-room-duty">
                <h4>{route.name}</h4>
                <p>{route.detail}</p>
                <p className="cr-result">{route.fights === 1 ? '1 fight' : route.fights + ' fights'} in Act I{route.spoils !== undefined ? ` · ${route.spoils} Spoils` : ""} · {route.bypass ? 'Skip the Act II patrol' : 'Face the Act II patrol'}</p>
                {route.pledge && <p className="hint">Requires a pledge to the {COAST_FACTION_NAMES[route.pledge as CoastFaction] ? coastFactionBareName(route.pledge as CoastFaction) : "faction that holds it"}, its banner and a Fortified Dojo.</p>}
                <button type="button" aria-label={"Take this way · " + route.name}
                    disabled={busy || !leader || (!!route.pledge && character.coastPledge?.faction !== route.pledge)} onClick={() => void choose("route", { route: route.id })}>{route.pledge && leader && character.coastPledge?.faction !== route.pledge ? "Pledge required" : "Take this way"}</button>
            </div>)}
        </section>}

        {(here || !!run.fightId) && run.nextFight && <section className="coast-record-part" tabIndex={-1}>
            {!floor && <p>{run.nextFight.situation}</p>}
            <button type="button" disabled={busy} onClick={() => void openFight()}>{run.fightId ? "Back to the fight" : `Fight ${run.nextFight.name}`}</button>
        </section>}

        {here && run.stage === "shrine" && run.shrine && <section className="coast-record-part" tabIndex={-1}>
            <p>Choose a Shrine Blessing for {run.members.length > 1 ? "the party" : "this run"}.</p>
            {run.shrine.offers.map((boon) => <div key={boon.id} className="coast-room-duty">
                <h4>{boon.name}</h4><p>{boon.detail}</p>
                <button type="button" disabled={busy || !leader || (full && boon.id === "second-wind")} onClick={() => void choose("boon", { boon: boon.id })}>
                    {full && boon.id === "second-wind" ? "Everyone is at full health" : "Choose " + boon.name}
                </button>
            </div>)}
            <div className="coast-work-actions">
                {!run.shrine.revealed && run.shrine.more !== 0 && <button type="button" disabled={busy || !leader || run.spoils < COAST_SHRINE_REVEAL_SPOILS} onClick={() => void choose("reveal")}>Show {run.shrine.more === 1 ? "one" : "two"} more ({COAST_SHRINE_REVEAL_SPOILS} Spoils)</button>}
                <button type="button" disabled={busy || !leader} onClick={() => void choose("favour")}>Take your school's favour instead</button>
            </div>
        </section>}

        {here && freightWaiting && <section className="coast-record-part" tabIndex={-1}>
            <p>The Watch checkpoint stands across the road. The freight has to pass it before you bank or go on.</p>
            <div className="coast-work-actions">
                <button type="button" disabled={busy || !leader} onClick={() => void choose("freight", { way: "direct" })}>Straight through (seized 1 time in {run.freight!.seizeOneIn})</button>
                <button type="button" disabled={busy || !leader} onClick={() => void choose("freight", { way: "detour" })}>Round by the back road (fight the outriders)</button>
            </div>
        </section>}

        {here && atCheckpoint && !freightWaiting && <section className="coast-record-part" tabIndex={-1}>
            {!run.trial && <p>Bank now for {bankWorth}, or go on.</p>}
            {run.ahead && <p className="hint">Ahead · {run.ahead.map((foe) => (foe.count > 1 ? `${foe.count} × ${foe.name}` : foe.name) + (foe.extra ? " + reinforcement" : "")).join(", ")}.</p>}
            <div className="coast-work-actions">
                {!run.trial && <button type="button" disabled={busy || !leader} onClick={() => void choose("bank")}>Bank and go home</button>}
                <button type="button" disabled={busy || !leader} onClick={() => void choose("continue")}>Go on</button>
            </div>
            <h4><GameArtIcon kind="supply" size={25} /> {run.keeper}’s pack</h4>
            {full && <p className="hint">Everyone is at full health.</p>}
            <ul className="coast-record-list cr-supplies">
                {run.shop.map((item) => <li key={item.id}>
                    <strong>{item.name}</strong> <small>{item.spoils} Spoils · {item.left} left</small>
                    <p>{item.detail}</p>
                    <div className="coast-record-actions">
                        <button type="button" title={item.name} disabled={busy || !leader || item.left < 1 || run.spoils < item.spoils || (item.healPct > 0 && full)} onClick={() => void choose("shop", { item: item.id })}>
                            {item.left < 1 ? "None left" : item.healPct > 0 && full ? "Full health" : run.spoils < item.spoils ? `${item.spoils - run.spoils} Spoils short` : "Buy"}</button>
                    </div>
                </li>)}
            </ul>
        </section>}

        {floor && level !== undefined && !here && !run.fightId && <CoastWaypoints floor={floor} level={level}
            expedition={run.expedition} target={target} disabled={busy} inspected={inspected}
            approach={station => navigation.current?.(station)} />}
        {note && <p role="status">{note}</p>}
        <div className="cr-return">
            <button type="button" onClick={leave}>{floor ? "Return to gate" : "Back"}</button>
            {leader && !run.fightId && <button type="button" className="expedition-exit" disabled={busy} onClick={() => void turnBack()}>Abandon run</button>}
            {floor && <p className="hint">Returning to the gate keeps this run open. The clock keeps ticking.</p>}
        </div>
    </div>;
    if (!floor || level === undefined) return body;
    return <div className="expedition-ui cr-layout">
        <CoastRunField key={run.id + level} player={character} avatar={avatar} run={run} level={level} floor={floor}
            navigation={navigation} locked={busy} initial={current?.tile} target={target} exit={leave} here={here} openChoices={openChoices}
            inspect={station => {
                setReached(station ? { runId: run.id, floor: level, name: station.name, tile: station.approach } : null);
                if (station && (target === station || opening(station.name)?.length)) requestAnimationFrame(openChoices);
            }} />
        {body}
    </div>;
}
