/*
 * The Catacombs: the party room and the run, on one screen.
 *
 * Before a run it is the ready room (form a party, invite, ready up, start).
 * During a run it is the floor: each member walks alone, the whole party shares
 * the fog, the stairs and the 30-minute timer. Every step is checked by the
 * server (api/catacombs/step.ts); teammates' steps arrive on the party socket
 * room, and a slow poll repairs anything a dropped frame missed.
 *
 * The floor is drawn with the Hollow Gate's terrain painter, cells and avatar,
 * themed by CATACOMBS_ART_THEME (lib/catacombs-floor.ts).
 */
import { GameLettering } from "../../components/GameLettering";
import { BattleResultDialog } from "../../components/BattleResultDialog";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import "./catacombs.css";
import { UndergroundSectorTerrain } from "../../components/UndergroundSectorTerrain";
import { UndergroundAtmosphere } from "../../components/UndergroundAtmosphere";
import { HollowGateAvatar } from "../hollowGate/HollowGateAvatar";
import { useHollowGateWalk } from "../hollowGate/use-hollow-gate-walk";
import { ExpeditionActor } from '../../components/underground/ExpeditionActor';
import { ExpeditionHeading, ExpeditionMeter } from '../../components/underground/ExpeditionUI';
import { GameArtIcon } from '../../components/GameArtIcon';
import { attention, facesRight } from '../../components/underground/actor-motion';
import { arrangeParty } from '../../components/underground/party-formation';
import { lowerCaption, placeNames, sceneBoard, sceneCell, project } from '../../components/underground/projection';
import { useExpeditionCamera } from '../../components/underground/use-expedition-camera';
import { undergroundRooms } from "../../lib/underground-sector-camera";
import { cryptPassageArt, cryptRoomArt } from "../../lib/hollow-gate-presentation";
import { CATACOMBS_ART_THEME, catacombsFloorRun, catacombsKnown, catacombsSight } from "../../lib/catacombs-floor";
import { catacombsAtEntrance, catacombsMarkVisited } from "../../../../shared/catacombs";
import {
    CatacombsError, fetchCatacombsParty, fetchCatacombsRun, leaveCatacombsRun, postCatacombsBoss, postCatacombsHeal, postCatacombsMob, postCatacombsParty, postCatacombsStep,
    startCatacombsRun, type CatacombsEnvelope, type CatacombsMobFight as MobFight, type CatacombsPosition, type CatacombsRunView,
} from "../../lib/catacombs-api";
import { fetchTowerState, type TowerSession } from "../../lib/towers-api";
import { setScreenFightActive } from "../../lib/screen-guards";
import { setCatacombsRunHealth } from "../../lib/catacombs-run-health";
import { visiblePoll } from "../../lib/poll";
import { emitRealtime, onCatacombs, onStatus, requestRealtime } from "../../lib/presence-socket";
import { fetchClanData } from "../../lib/clan-api";
import { isPlayerModel, starterModel, useSprintStyle } from "../../lib/player-model";
import { usePlayerGaits, useWorldModelArtBase } from "../../lib/sector-obstacles";
import type { Character, HollowGateShrineRun } from "../../types/character";
import type { TileCard } from "../../data/tile-cards";
import { CATACOMBS_MOB_LOOKS } from "../../../../shared/catacombs-mobs";
import { catacombsBriefing } from "../../../../shared/catacombs-tactics";
import { CatacombsMobs } from "./CatacombsMobs";
import type { CatacombsHealPercent, CatacombsHealPreview } from '../../../../shared/catacombs-professions';
import { CatacombsHeal } from "./CatacombsHeal";
import { StairInscriptions } from "./StairInscriptions";
import { useStairInscriptions } from "./use-stair-inscriptions";
import { CacheRewardReveal } from "../../components/CacheRewardReveal";
import { noteCatacombsRun } from "../../lib/catacombs-return";

// The boss fight is the Tower's fight screen, loaded only when a fight opens.
const BattleTowerFight = lazy(() => import("../../screens/BattleTowerFight").then((module) => ({ default: module.BattleTowerFight })));
// A card or pet mob's fight screen, loaded only when one opens.
const CatacombsMobFight = lazy(() => import("./CatacombsMobFight").then((module) => ({ default: module.CatacombsMobFight })));
const CatacombsShop = lazy(() => import("./CatacombsShop").then((module) => ({ default: module.CatacombsShop })));
// A boss stands on its tile as the sprite its fight uses, so what a member walks up to is what they fight.
const bossArt = (id: string) => `/underground/catacombs-${id}-idle.webp`;
/** For a request whose failure the next poll repairs. */
const quiet = () => undefined;
const failure = (error: unknown) => error instanceof Error ? error.message : "That did not go through.";
const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const clock = (ms: number) => {
    const seconds = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

export function CatacombsScreen({ character, sharedImages, creatorCards, onVersionedCharacter, onExit }: {
    character: Character; sharedImages?: Record<string, string>; creatorCards?: TileCard[];
    /** Takes the save a closed run paid into. */
    onVersionedCharacter?: (character: Character, saveVersion: number) => boolean; onExit: () => void;
}) {
    const me = character.name;
    const [envelope, setEnvelope] = useState<CatacombsEnvelope | null>(null);
    const [run, setRun] = useState<CatacombsRunView | null>(null);
    const [note, setNote] = useState("");
    const [busy, setBusy] = useState(false);
    const hasRun = run !== null;
    // The run this browser was last in, and how it ended once it has.
    const lastRun = useRef("");
    const writing = useRef(false);
    const revision = useRef(0);
    useEffect(() => () => { revision.current++; }, [me]);
    useEffect(() => { if (run) lastRun.current = run.id; });
    const [ended, setEnded] = useState<CatacombsRunView | null>(null);
    // This browser remembers a live run, so a member who closes the game is offered the way back (lib/catacombs-return.ts).
    const runEndsAt = run?.endsAt ?? null, noRun = !run && !!envelope && !envelope.entry.activeRunId;
    useEffect(() => { if (runEndsAt !== null || noRun) noteCatacombsRun(me, runEndsAt); }, [me, runEndsAt, noRun]);

    const loadRun = useCallback(async (afterLeave = false) => {
        if (writing.current && !afterLeave) return;
        const stamp = revision.current, previous = lastRun.current;
        const { run: next, character: paid, _saveVersion } = await fetchCatacombsRun(me, previous);
        if (stamp !== revision.current || previous !== lastRun.current) return;
        if (next?.status === "active" && next.you && next.members.some(member => member.slug === next.you?.slug && !member.left)) {
            return setRun(current => current?.id === next.id && current.now > next.now ? current : next);
        }
        revision.current++;
        lastRun.current = "";
        if (next?.status === "settled" && next.you && next.id === previous) {
            setEnded(next);
            if (paid && _saveVersion) onVersionedCharacter?.(paid, _saveVersion);
        }
        setRun(null);
    }, [me, onVersionedCharacter]);
    const refresh = useCallback(async () => {
        if (writing.current) return;
        const stamp = revision.current;
        try {
            const next = await fetchCatacombsParty(me);
            if (stamp !== revision.current) return;
            setEnvelope(next);
            // An answer clears the note a failed poll left; any other note stays until the next action.
            setNote((current) => current === SILENT ? "" : current);
            if (next.entry.activeRunId) await loadRun();
        } catch { if (stamp === revision.current) setNote(SILENT); }
    }, [me, loadRun]);

    // The ready room is polled; a run is repaired by a slower poll (steps ride the socket).
    useEffect(() => hasRun ? visiblePoll(() => loadRun().catch(quiet), 8000) : visiblePoll(refresh, 5000, 0.1, { immediate: true }),
        [hasRun, loadRun, refresh]);

    const act = async (work: () => Promise<void>) => {
        if (writing.current) return;
        writing.current = true;
        revision.current++;
        setBusy(true); setNote("");
        try { await work(); } catch (error) {
            setNote(failure(error));
            if (error instanceof CatacombsError) queueMicrotask(() => void refresh());
        } finally { writing.current = false; setBusy(false); }
    };
    const party = (action: string, extra?: Record<string, unknown>) => act(async () => setEnvelope(await postCatacombsParty(me, action, envelope?.party, extra)));

    return (
        <div className="catacombs" data-testid="catacombs">
            {run
                ? <CatacombsRun key={run.id} character={character} sharedImages={sharedImages} creatorCards={creatorCards} run={run} setRun={setRun} reload={loadRun} note={note} setNote={setNote}
                    onLeave={() => act(async () => {
                        const reply = await leaveCatacombsRun(me, run.id);
                        if (reply.settled) return loadRun(true);
                        lastRun.current = "";
                        setRun(null); setNote("You left the Catacombs.");
                    })} />
                : ended ? (
                    <section className="card expedition-ui catacombs-hall" data-testid="catacombs-ended" aria-label="Run summary">
                        <header className="catacombs-head">
                            <ExpeditionHeading icon={ended.cleared ? 'crown' : 'boneCharm'} label="The Catacombs · Run summary">
                                {ended.cleared ? "Every boss is dead" : "The run is over"}
                            </ExpeditionHeading>
                        </header>
                        <div className="catacombs-lobby expedition-menu">
                            <div className="catacombs-bounty">
                                <GameArtIcon kind="hollowShard" size={50} />
                                <strong>+{(ended.you?.paid ?? 0).toLocaleString()}</strong> Hollow Shards
                            </div>
                            <ul className="catacombs-members">
                                {ended.members.map((member) => (
                                    <li key={member.slug} className="catacombs-row" data-you={member.slug === ended.you?.slug || undefined}><b>{member.displayName}</b>
                                        <span>{member.left ? "left early" : `${(member.points ?? 0).toLocaleString()} points`}</span></li>
                                ))}
                            </ul>
                            <p className="catacombs-lead" data-testid="catacombs-paid">{ended.you?.paid
                                ? `You were paid ${ended.you.paid.toLocaleString()} Hollow Shards, one for every 10 points.`
                                : "You earned no Hollow Shards. They are paid one for every 10 points to members who stay to the end."}
                                {ended.you?.withheld ? ` ${ended.you.withheld.toLocaleString()} more were held back because you have reached this week's limit.` : ""}</p>
                            {ended.you?.clanCredit ? <p className="catacombs-lead" data-testid="catacombs-clan-credit">
                                Your boss kills added {ended.you.clanCredit.points.toLocaleString()} points to your clan's objective, {ended.you.clanCredit.objective}.</p> : null}
                            <div className="catacombs-actions"><button onClick={() => { setEnded(null); void refresh(); }}>Continue</button></div>
                        </div>
                    </section>
                )
                : <CatacombsLobby character={character} creatorCards={creatorCards} onVersionedCharacter={onVersionedCharacter} envelope={envelope} note={note} busy={busy} party={party} onExit={onExit}
                    onStart={() => act(async () => { if (envelope?.party) setRun((await startCatacombsRun(me, envelope.party)).run); })} />}
        </div>
    );
}

const SILENT = "The Catacombs did not answer.";

function CatacombsLobby({ character, creatorCards, onVersionedCharacter, envelope, note, busy, party, onStart, onExit }: {
    character: Character; creatorCards?: TileCard[]; onVersionedCharacter?: (character: Character, saveVersion: number) => boolean;
    envelope: CatacombsEnvelope | null; note: string; busy: boolean;
    party: (action: string, extra?: Record<string, unknown>) => void; onStart: () => void; onExit: () => void;
}) {
    const [shop, setShop] = useState(false);
    const [target, setTarget] = useState("");
    const [clanmates, setClanmates] = useState<string[]>([]);
    useEffect(() => {
        if (!character.clan) return;
        let alive = true;
        void fetchClanData(character.clan).then((clan) => { if (alive && clan) setClanmates(clan.members.map((member) => member.name)); });
        return () => { alive = false; };
    }, [character.clan]);

    const entry = envelope?.entry;
    const room = envelope?.party ?? null;
    const host = !!room && !!entry && room.hostSlug === entry.slug;
    const mine = room?.members.find((member) => member.slug === entry?.slug);
    const runsLeft = entry ? Math.max(0, entry.runsPerDay - entry.runsToday) : 0;
    const taken = (name: string) => sameName(name, character.name)
        || !!room?.members.some((member) => sameName(member.displayName, name) || sameName(member.slug, name))
        || !!room?.invitedSlugs.some((slug) => sameName(slug, name));
    const inClan = !!entry?.clan;
    const mayEnter = !!entry?.eligible && inClan && !entry.closed;
    const suggestions = clanmates.filter((name) => !taken(name)).slice(0, 12);
    const invite = (name: string) => { if (name.trim()) { party("invite", { target: name.trim() }); setTarget(""); } };

    return (
        <section className="card expedition-ui catacombs-hall" aria-labelledby="catacombs-title">
            <header className="catacombs-head">
                <ExpeditionHeading id="catacombs-title" icon="boneCharm" label={shop ? "Hollow Shard shop" : "Clan expedition · 30 minutes"}><GameLettering text="The Catacombs" /></ExpeditionHeading>
                <div className="expedition-actions">
                    <button className="secondary" data-testid="catacombs-shop-toggle" aria-pressed={shop}
                        onClick={() => setShop(!shop)}><GameArtIcon kind={shop ? "clanRoster" : "hollowShard"} size={21} /> {shop ? "Party" : "Shard shop"}</button>
                    <button className="secondary" onClick={onExit}>Back</button>
                </div>
            </header>
            <div className="catacombs-lobby expedition-menu">
                {shop ? <Suspense fallback={<p role="status">Opening the shop…</p>}><CatacombsShop key={character.name} character={character} creatorCards={creatorCards} onVersionedCharacter={onVersionedCharacter} /></Suspense> : <>
                    <p className="catacombs-lead">Split up to uncover the stairs, then call your clanmates to fight the bosses. Everyone shares the map and the clock.</p>
                    {entry && (
                        <ul className="catacombs-facts" aria-label="Entry rules">
                            <li data-unmet={!entry.eligible || undefined}><GameArtIcon kind="crown" size={23} /> <b>Level {entry.minLevel}</b> or higher{entry.eligible ? "" : ` (you are level ${entry.level})`}</li>
                            <li data-unmet={!runsLeft || undefined} data-testid="catacombs-runs"><GameArtIcon kind="key" size={23} /> <b>{runsLeft}</b> of {entry.runsPerDay} runs left today</li>
                            <li data-unmet={!inClan || undefined}><GameArtIcon kind="clanRoster" size={23} /> Party of <b>2 or 3</b> clanmates{inClan ? "" : " (you are in no clan)"}</li>
                        </ul>
                    )}
                    {entry?.closed && <p className="catacombs-note" data-testid="catacombs-closed">The Catacombs are closed for now. The shard shop is still open.</p>}
                    {note && <p className="catacombs-note" role="status">{note}</p>}
                    {!envelope ? <p className="catacombs-muted">Opening the gate…</p> : !room ? (
                        <>
                            {envelope.invitations.map((invitation) => (
                                <div className="catacombs-row" key={invitation.partyId}>
                                    <span><b>{invitation.hostDisplayName}</b> invited you ({invitation.memberCount} in the party)</span>
                                    <span className="catacombs-actions">
                                        <button disabled={busy || !mayEnter} onClick={() => party("accept", { partyId: invitation.partyId })}>Accept</button>
                                        <button className="secondary" disabled={busy} onClick={() => party("decline", { partyId: invitation.partyId })}>Decline</button>
                                    </span>
                                </div>
                            ))}
                            <div className="catacombs-entry">
                                <button disabled={busy || !mayEnter} onClick={() => party("create")}>Form a party</button>
                                <span className="catacombs-muted">A clanmate can also invite you by name. Accept their invitation here.</span>
                            </div>
                        </>
                    ) : (
                        <>
                            <div className="catacombs-party">
                                <strong className="expedition-caption">Party · {room.members.length}/{room.max}</strong>
                                <span>{host ? "You lead this party" : "Waiting for the leader"}</span>
                            </div>
                            <ul className="catacombs-members" aria-label="Party members">
                                {room.members.map((member) => (
                                    <li key={member.slug} className="catacombs-row">
                                        <span><GameArtIcon kind={member.slug === room.hostSlug ? "crown" : "clanRoster"} size={26} /> <b>{member.displayName}</b>{member.slug === room.hostSlug ? " (leader)" : ""}</span>
                                        <span className="catacombs-actions">
                                            <span className={member.ready ? "catacombs-ready" : "catacombs-muted"}>{member.ready ? "Ready" : "Not ready"}</span>
                                            {host && member.slug !== entry?.slug && <button className="secondary" disabled={busy} onClick={() => party("kick", { target: member.slug })}>Remove</button>}
                                        </span>
                                    </li>
                                ))}
                                {room.invitedSlugs.map((slug) => (
                                    <li key={slug} className="catacombs-row">
                                        <span>{slug} <span className="catacombs-muted">(invited)</span></span>
                                        {host && <button className="secondary" disabled={busy} onClick={() => party("revoke-invite", { target: slug })}>Cancel invite</button>}
                                    </li>
                                ))}
                            </ul>
                            {host && room.members.length + room.invitedSlugs.length < room.max && (
                                <>
                                    <form className="catacombs-inline" onSubmit={(event) => { event.preventDefault(); invite(target); }}>
                                        <label htmlFor="catacombs-invite">Invite a clanmate</label>
                                        <input id="catacombs-invite" value={target} onChange={(event) => setTarget(event.target.value)} autoComplete="off" maxLength={32} />
                                        <button type="submit" disabled={busy || !target.trim()}>Invite</button>
                                    </form>
                                    {suggestions.length > 0 && (
                                        <div className="catacombs-actions catacombs-invites" role="group" aria-label="Clanmates">
                                            {suggestions.map((name) => <button key={name} className="secondary" disabled={busy} onClick={() => invite(name)}>{name}</button>)}
                                        </div>
                                    )}
                                </>
                            )}
                            <div className="catacombs-actions catacombs-depart">
                                <button className={mine?.ready ? "secondary" : undefined} disabled={busy} onClick={() => party(mine?.ready ? "unready" : "ready")}>{mine?.ready ? "Not ready" : "Ready"}</button>
                                {host && <button disabled={busy || !room.canStart || runsLeft < 1} onClick={onStart}>Enter the Catacombs</button>}
                                <button className="secondary" disabled={busy} onClick={() => party("leave")}>Leave party</button>
                            </div>
                            {host && (runsLeft < 1 || !room.canStart) && <p className="catacombs-muted">{runsLeft < 1 ? "You have no runs left today."
                                : `The party enters once ${room.min} or ${room.max} members are all ready.`}</p>}
                        </>
                    )}
                </>}
            </div>
        </section>
    );
}

function CatacombsRun({ character, sharedImages, creatorCards, run, setRun, reload, note, setNote, onLeave }: {
    character: Character; sharedImages?: Record<string, string>; creatorCards?: TileCard[]; run: CatacombsRunView; setRun: (update: (current: CatacombsRunView | null) => CatacombsRunView | null) => void;
    reload: () => Promise<void>; note: string; setNote: (note: string) => void; onLeave: () => void;
}) {
    const me = character.name;
    const mySlug = run.you?.slug ?? "";
    const [position, setPosition] = useState<CatacombsPosition>(() => run.you ?? { floor: 1, x: 0, y: 0, stepVersion: 0 });
    const positionRef = useRef(position);
    useEffect(() => { positionRef.current = position; });
    const [confirmLeave, setConfirmLeave] = useState(false);

    // ── The timer: the server's clock decides; the browser only counts down.
    const [left, setLeft] = useState(() => run.endsAt - run.now);
    // How far the server's clock is ahead of this browser's. Every reply is a little old by the time it
    // lands, so each one can only read low: the highest reading is the nearest. Restarting the count from
    // every reply (as this did) made the timer jump back up and skip seconds whenever one arrived.
    const clockAhead = useRef<number | null>(null);
    const endsAt = useRef(run.endsAt);
    useEffect(() => {
        const reading = run.now - performance.now();
        // A reading far below the kept one means this browser's clock stood still (a sleeping tab): start over.
        const kept = clockAhead.current;
        clockAhead.current = kept === null || kept - reading > 3000 ? reading : Math.max(kept, reading);
        endsAt.current = run.endsAt;
    }, [run.endsAt, run.now]);
    useEffect(() => {
        let asked = 0;
        const tick = () => {
            if (clockAhead.current === null) return;
            const remaining = endsAt.current - (performance.now() + clockAhead.current);
            // Whole seconds, so the screen is drawn again once a second and no second is shown twice or missed.
            setLeft(Math.ceil(remaining / 1000) * 1000);
            if (remaining <= 0 && performance.now() - asked >= 1000) { asked = performance.now(); void reload().catch(quiet); }
        };
        tick();
        const timer = window.setInterval(tick, 250);
        return () => window.clearInterval(timer);
    }, [reload]);

    const [signal, setSignal] = useState<{ slug: string; kind: string; floor: number; x: number; y: number } | null>(null);
    const [cooling, setCooling] = useState(false);
    useEffect(() => {
        if (!signal) return;
        const timer = window.setTimeout(() => setSignal(null), 12000);
        return () => window.clearTimeout(timer);
    }, [signal]);
    useEffect(() => {
        if (!cooling) return;
        const timer = window.setTimeout(() => setCooling(false), 3000);
        return () => window.clearTimeout(timer);
    }, [cooling]);
    function callParty(kind: string) {
        if (emitRealtime('catacombs:signal', { runId: run.id, kind })) setCooling(true);
        else setNote('Party signals need a live connection.');
    }
    // ── The party room: teammates' steps, and hints to read the run again.
    useEffect(() => {
        const join = () => { void requestRealtime("catacombs:subscribe", { runId: run.id })?.catch(quiet); };
        join();
        const offStatus = onStatus((connected) => { if (connected) join(); });
        const offEvents = onCatacombs((event, data) => {
            if (event === "catacombs:kick") { void reload().catch(quiet); return; }
            const step = data as { runId?: string; slug?: string; floor?: number; x?: number; y?: number } | null;
            if (!step || step.runId !== run.id || typeof step.slug !== "string" || step.slug === mySlug) return;
            const { slug, floor, x, y } = step;
            if (!Number.isInteger(floor) || !Number.isInteger(x) || !Number.isInteger(y)) return;
            if (event === 'catacombs:signal') {
                const { kind } = data as { kind: string };
                if (['help', 'regroup', 'danger'].includes(kind)) setSignal({ slug, kind, floor: floor!, x: x!, y: y! });
                return;
            }
            setRun((current) => current && current.id === run.id ? {
                ...current,
                members: current.members.map((member) => member.slug === slug ? { ...member, floor: floor!, x: x!, y: y! } : member),
            } : current);
        });
        return () => { offStatus(); offEvents(); emitRealtime("catacombs:unsubscribe", { runId: run.id }); };
    }, [run.id, mySlug, reload, setRun]);

    // ── The floor this member stands on, drawn from the run's seed.
    const floorRun = useMemo(() => catacombsFloorRun(run.seed, position.floor, run.floorDepth), [run.seed, position.floor, run.floorDepth]);
    const walkable = useMemo(() => floorRun.tiles.map((tile) => tile.kind === "wall" || tile.terrain === "wall" ? "0" : "1").join(""), [floorRun.tiles]);
    const { width, height } = floorRun;
    const stairNumbers = useMemo(() => {
        let up = 0, down = 0;
        return floorRun.tiles.map(t => t.kind === 'descend' ? ++down : t.kind === 'exit' ? ++up : 0);
    }, [floorRun]);
    const size = width * height;
    // Tiles this browser has stepped on since the last read of the run (the server's mask catches up on the poll).
    const [walked, setWalked] = useState<{ floor: number; mask: string }>({ floor: position.floor, mask: "" });
    const mates = useMemo(() => run.members.filter((member) => member.slug !== mySlug && !member.left), [run.members, mySlug]);
    const matesHere = useMemo(() => mates.filter((member) => member.floor === position.floor), [mates, position.floor]);
    const visible = useMemo(() => {
        const lit = catacombsSight(floorRun, position.x, position.y);
        for (const mate of matesHere) for (const index of catacombsSight(floorRun, mate.x, mate.y)) lit.add(index);
        return lit;
    }, [floorRun, position.x, position.y, matesHere]);
    const serverMask = run.visited[String(position.floor)];
    const bosses = useMemo(() => Object.entries(run.bosses ?? {}).filter(([, entry]) =>
        entry.floor === position.floor && !entry.defeated), [run.bosses, position.floor]);
    const book = useStairInscriptions(run.seed, floorRun, serverMask, walkable, position.y * width + position.x, bosses.map(([, b]) => b));
    const record = book.record;
    const known = useMemo(() => {
        let mask = catacombsMarkVisited(serverMask, size, position.y * width + position.x);
        if (walked.floor === position.floor && walked.mask.length === size) {
            let merged = "";
            for (let index = 0; index < size; index += 1) merged += mask[index] === "1" || walked.mask[index] === "1" ? "1" : "0";
            mask = merged;
        }
        const set = catacombsKnown(floorRun, mask);
        for (const index of visible) set.add(index);
        return set;
    }, [floorRun, serverMask, walked, size, width, position.floor, position.x, position.y, visible]);

    // The walker plots over tiles marked seen, so the fog decides where a tap can lead.
    const walkRun = useMemo<HollowGateShrineRun>(() => ({
        ...floorRun, runToken: run.id, playerX: position.x, playerY: position.y,
        tiles: floorRun.tiles.map((tile, index) => known.has(index) ? { ...tile, seen: true } : tile),
    }), [floorRun, run.id, position.x, position.y, known]);

    // ── Steps: shown at once, sent in order, and put back where the server says on a refusal.
    const queue = useRef<Promise<unknown>>(Promise.resolve());
    const foundUntil = useRef(0);
    // A chest this member has just opened: the game's reward reveal plays over the floor.
    const [opened, setOpened] = useState<{ key: string; points: number } | null>(null);
    const send = useCallback((body: Record<string, unknown>, apply: boolean) => {
        queue.current = queue.current.then(() => postCatacombsStep(me, run.id, body)).then((reply) => {
            if (reply.chest) setOpened(reply.chest);
            // What the Keeper gave stays up for a few seconds of walking on.
            const found = reply.healed ? "The Keeper restores you to full health." : "";
            if (found) foundUntil.current = Date.now() + 5000;
            if (found || Date.now() > foundUntil.current) setNote(found);
            if (reply.position) record(reply.position);
            if (apply && reply.position) setPosition(reply.position);
            if (reply.mobId || reply.mobs || reply.chest || reply.healed) void reload().catch(quiet);
        }).catch((error) => {
            const refused = error instanceof CatacombsError ? error : null;
            const back = refused?.body.position as CatacombsPosition | undefined;
            if (back) setPosition(back);
            if (refused?.code === "run-ended" || refused?.code === "left-run") void reload().catch(quiet);
            else if (refused?.code !== "stale-origin") setNote(refused?.message ?? "That step did not reach the server.");
        });
    }, [me, run.id, reload, setNote, record, setOpened, setPosition]);
    const moveStep = useCallback((dx: number, dy: number) => {
        const from = positionRef.current;
        const x = from.x + dx, y = from.y + dy;
        if (x < 0 || y < 0 || x >= width || y >= height) return;
        if (walkable[y * width + x] !== "1") return;
        const next = { ...from, x, y };
        positionRef.current = next;
        setPosition(next);
        setWalked((current) => ({ floor: from.floor, mask: catacombsMarkVisited(current.floor === from.floor ? current.mask : undefined, size, y * width + x) }));
        send({ floor: from.floor, fromX: from.x, fromY: from.y, toX: x, toY: y }, false);
    }, [walkable, width, height, size, send]);
    // ── The floor's bosses (two, so a party can split up): the call, the fight, and the knockout. Times are read against the server's clock.
    const serverNow = run.endsAt - left;
    // The boss this member is dealing with: the one whose call they joined, else one a teammate is calling, else the one underfoot.
    const mine = bosses.find(([, entry]) => entry.call?.joined.includes(mySlug))
        ?? bosses.find(([, entry]) => entry.call && !entry.call.fightRunId && entry.call.closesAt > serverNow)
        ?? bosses.find(([, entry]) => entry.tile === position.y * width + position.x);
    const bossKey = mine?.[0];
    const boss = mine?.[1];
    const call = boss?.call;
    const callLeft = call && !call.fightRunId ? call.closesAt - serverNow : 0;
    const joined = !!call?.joined.includes(mySlug);
    const onBoss = !!boss && position.y * width + position.x === boss.tile;
    const briefing = boss && !boss.defeated && (onBoss || call) ? catacombsBriefing(boss.bossId) : undefined;
    const knockedOutUntil = run.you?.knockedOutUntil ?? null;
    const knockLeft = (knockedOutUntil ?? 0) - serverNow;
    const fightId = run.you?.fightRunId ?? null;
    // The mob that has caught this member: they stand until that fight is settled.
    const mobId = run.you?.mobId ?? null;
    const mob = mobId ? run.mobs?.find((entry) => entry.id === mobId) : undefined;
    const mobName = (mob && CATACOMBS_MOB_LOOKS[mob.look]?.name) || "The mob";
    const held = !!fightId || knockLeft > 0 || !!mobId;
    const atEntrance = catacombsAtEntrance(position.floor, { spawn: { x: floorRun.playerX, y: floorRun.playerY } }, position.x, position.y);
    const [fight, setFight] = useState<{ runId: string; session: TowerSession; mob?: string } | null>(null);
    const [mobFight, setMobFight] = useState<MobFight | null>(null);
    const [dismissed, setDismissed] = useState("");
    // A knockout moves this member to the stairs: stand where the server says.
    const [wakeSeen, setWakeSeen] = useState(knockedOutUntil);
    if (wakeSeen !== knockedOutUntil) {
        setWakeSeen(knockedOutUntil);
        if (knockedOutUntil && run.you) setPosition(run.you);
    }
    const { walkTo, stopWalk, walkTarget } = useHollowGateWalk({ active: true, run: walkRun, blocked: confirmLeave || held, moveStep });

    // The boss a request is about is read when it is sent, so the callback keeps its identity.
    const bossKeyNow = useRef(bossKey);
    useEffect(() => { bossKeyNow.current = bossKey; });
    const bossAct = useCallback((action: "call" | "join" | "fight" | "settle", solo = false) =>
        postCatacombsBoss(me, run.id, action, solo, bossKeyNow.current).then((reply) => { setRun(current => current?.id === run.id && current.now <= reply.run.now ? reply.run : current); return reply.run; }), [me, run.id, setRun]);
    const bossTry = (action: "call" | "join" | "fight", solo = false) => {
        stopWalk();
        void bossAct(action, solo).catch(oops);
    };
    // When the call closes, everyone who joined asks for the fight; the server starts it once.
    const due = joined && !!call && !call.fightRunId && callLeft <= 0;
    useEffect(() => { if (due) void bossAct("fight").catch(quiet); }, [due, bossAct]);
    // A fight this member is seated in opens by itself, on each read of the run until it has.
    const fightOpen = fight?.runId ?? "";
    useEffect(() => {
        if (!fightId || fightId === dismissed || fightId === fightOpen) return;
        let alive = true;
        void fetchTowerState(fightId, me).then((session) => { if (alive) setFight({ runId: fightId, session }); }).catch(quiet);
        return () => { alive = false; };
    }, [fightId, dismissed, fightOpen, me, run.now]);
    const fighting = !!fightOpen || !!mobFight;
    // A member a mob has caught, or who is in a fight, loses the chest's reveal for good: the points are theirs already.
    if (opened && (fighting || mobId)) setOpened(null);
    useEffect(() => { setScreenFightActive("catacombs", fighting); return () => setScreenFightActive("catacombs", false); }, [fighting]);
    // A member who has not fought yet enters their first fight at full health.
    const runHealth = run.you ? Math.min(run.you.hp ?? character.maxHp, character.maxHp) : null;
    useEffect(() => { setCatacombsRunHealth(runHealth); return () => setCatacombsRunHealth(null); }, [runHealth]);
    const mobAct = useCallback((action: "meet" | "join" | "fight" | "settle", id?: string) =>
        postCatacombsMob(me, run.id, action, id).then((reply) => { setRun(current => current?.id === run.id && current.now <= reply.run.now ? reply.run : current); return reply; }), [me, run.id, setRun]);
    const meetMob = useCallback((id: string) => { void mobAct("meet", id).catch(quiet); }, [mobAct]);
    // Open the fight with the mob that has caught this member. Asking again returns the same fight.
    const openMobFight = useCallback(async () => {
        const { fight: next } = await mobAct("fight");
        if (!next) return;
        if (next.kind !== "combat") return setMobFight(next);
        const session = await fetchTowerState(next.id, me);
        setFight({ runId: next.id, session, mob: next.name });
    }, [mobAct, me]);
    const oops = (error: unknown) => setNote(failure(error));
    const mobTry = () => { void openMobFight().catch(oops); };
    // A mob that has just caught this member starts its fight by itself, once. The server has already
    // pulled in every teammate standing in the same room (owner ruling 2026-12-06), so nothing waits.
    const mobMine = mob?.by === mySlug;
    const mobSeen = useRef("");
    useEffect(() => {
        if (!mobId || !mobMine || mobSeen.current === mobId) return;
        mobSeen.current = mobId;
        stopWalk();
        void openMobFight().catch(quiet);
    }, [mobId, mobMine, openMobFight, stopWalk]);
    // A combat fight this member is in (their own, or one they joined) opens when the server has started it.
    const mobCombat = run.you?.mobFight?.kind === "combat" ? run.you.mobFight.id : "";
    useEffect(() => {
        if (!mobCombat || mobCombat === dismissed || mobCombat === fightOpen) return;
        let alive = true;
        void fetchTowerState(mobCombat, me).then((session) => { if (alive) setFight({ runId: mobCombat, session, mob: mobName }); }).catch(quiet);
        return () => { alive = false; };
    }, [mobCombat, dismissed, fightOpen, me, mobName, run.now]);
    // A teammate's combat mob in this member's room can be joined until its fight starts.
    const hereTile = floorRun.tiles[position.y * width + position.x];
    // The Keeper keeps his seat. Visitors take the two sides, then the front
    // when all three members are standing on the same floor tile.
    const shrine = hereTile?.kind !== 'npc' ? undefined
        : matesHere.filter(m => m.x === position.x && m.y === position.y).length === 2 ? 'front' : 'right';
    const roomHere = hereTile?.roomId;
    const joinable = held || roomHere == null ? undefined : run.mobs?.find((entry) => entry.floor === position.floor && entry.kind === "combat"
        && !!entry.by && entry.by !== mySlug && !entry.fighting && entry.tile !== null && floorRun.tiles[entry.tile]?.roomId === roomHere);
    // A Healer heals between fights: themselves, or a wounded teammate in the same room.
    const heal = async (offer: CatacombsHealPreview, percent: CatacombsHealPercent) => {
        const target = offer.target === mySlug ? undefined : offer.target;
        try {
            const { run: next, heal: receipt } = await postCatacombsHeal(me, run.id, target, percent, offer);
            setRun(current => current?.id === next.id && current.now <= next.now ? next : current);
            const who = receipt.target === mySlug ? "yourself" : next.members.find(m => m.slug === receipt.target)?.displayName ?? "your teammate";
            setNote(`You heal ${who} · +${receipt.restored.toLocaleString()} HP for ${receipt.cost.toLocaleString()} chakra.`);
        } catch (error) {
            void reload().catch(quiet);
            throw error;
        }
    };
    const fightMob = fight?.mob;
    const settleFight = useCallback(async () => { await (fightMob ? mobAct("settle") : bossAct("settle")); return {}; }, [bossAct, mobAct, fightMob]);
    const closeFight = () => { setDismissed(fightOpen); setFight(null); };

    const here = hereTile?.kind;
    const stairs = held ? null : here === "descend" ? "down" : here === "exit" && position.floor > 1 ? "up" : null;
    const takeStairs = () => { if (stairs) { stopWalk(); send({ stairs }, true); } };

    // ── Camera, as in the Hollow Gate: the measured viewport follows the member.
    const viewportRef = useRef<HTMLDivElement | null>(null);
    const [view, setView] = useState({ width: 0, height: 0 });
    useLayoutEffect(() => {
        const element = viewportRef.current;
        if (!element) return;
        const observer = new ResizeObserver(() => {
            const box = element.getBoundingClientRect();
            setView((current) => current.width === box.width && current.height === box.height ? current : { width: box.width, height: box.height });
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    const rooms = useMemo(() => undergroundRooms(floorRun.tiles, width), [floorRun.tiles, width]);
    const scene = position.floor <= 2 ? 'gallery' : position.floor <= 4 ? 'charnel' : 'deep';
    const nearestBoss = bosses.find(([, entry]) => visible.has(entry.tile))?.[1].tile ?? -1;
    const { camera, zoom } = useExpeditionCamera(view, { tiles: floorRun.tiles, width, rooms, known },
        position.x, position.y, undefined, false, nearestBoss);
    const tilePx = camera.tile;
    const captions = useMemo(() => {
        const here = position.y * width + position.x;
        const keepers = [];
        const reserved = [{ x: camera.w - 32, y: 32, halfWidth: 31, halfHeight: 31 }];
        const sites = [];
        for (const tile of visible) {
            const kind = floorRun.tiles[tile]?.kind;
            if (kind === 'npc') {
                keepers.push({ tile });
                const p = project(tile % width + .5, Math.floor(tile / width) + .5);
                reserved.push({ x: camera.x + p.x * camera.tile, y: camera.y + (p.y - .74) * camera.tile,
                    halfWidth: camera.tile * .36, halfHeight: camera.tile * .4 });
            }
            if (kind === 'exit' || kind === 'descend')
                sites.push({ tile, name: 'Stairs down', subtitle: 'Inscription read', site: tile !== here });
        }
        const members = arrangeParty(matesHere.map(mate => ({ mate, name: mate.displayName, partyKey: mate.slug,
            tile: mate.y * width + mate.x, subtitle: 'Party' })), here, width, nearestBoss, keepers);
        const below = nearestBoss >= 0 && lowerCaption(nearestBoss, here, width, members);
        const plates = placeNames(camera, width, here, nearestBoss, [...members, ...sites], below, reserved);
        return { below, plates, members, reserved: [...reserved, ...Array.from(plates.values(), p => p.bounds)] };
    }, [matesHere, width, position.y, position.x, camera, nearestBoss, visible, floorRun.tiles]);
    const roomArt = useMemo(() => cryptRoomArt(CATACOMBS_ART_THEME, position.floor, false, floorRun.roomPrefabs),
        [position.floor, floorRun.roomPrefabs]);
    const passageArt = cryptPassageArt(CATACOMBS_ART_THEME, position.floor);

    const modelArtBase = useWorldModelArtBase();
    const playerGaits = usePlayerGaits();
    const sprintStyle = useSprintStyle();
    const isWall = (x: number, y: number) => x < 0 || x >= width || walkable[y * width + x] !== "1";

    const callOpen = !!call && callLeft > 0;
    // A beaten boss leaves the list, so its name is kept for the result banner.
    const [bossSeen, setBossSeen] = useState("The boss");
    if (boss && boss.name !== bossSeen) setBossSeen(boss.name);
    const bossName = fight?.mob ?? bossSeen;
    return (<>
        {fight && (
            <Suspense fallback={<p className="catacombs-note" role="status">{bossName} turns to face you…</p>}>
                <BattleTowerFight character={character} sharedImages={sharedImages} runId={fight.runId} initialSession={fight.session}
                    settleFn={settleFight} settleOnAnyDone resumeFrom="the Catacombs" onExit={closeFight} onLeaveActive={closeFight}
                    renderResult={({ won, settleState, retry, onExit: exit }) => (
                        <BattleResultDialog step={settleState} title={won ? `${bossName} is dead` : "You were knocked out"}>
                            <p role="status">{settleState === "failed" ? "The outcome could not be saved." : won ? "It stays dead for the whole party."
                                : `You wake at this floor's stairs in a minute.${fight.mob ? "" : " The boss is whole again."}`}</p>
                            {settleState === "failed" && <button onClick={retry}>Retry</button>}
                            <button disabled={settleState === "pending" || settleState === "idle"} onClick={exit}>Return to the Catacombs</button>
                        </BattleResultDialog>
                    )} />
            </Suspense>
        )}
        {mobFight && (
            <Suspense fallback={null}>
                <CatacombsMobFight character={character} creatorCards={creatorCards ?? []} sharedImages={sharedImages ?? {}} fight={mobFight}
                    onSettle={() => mobAct("settle")} onClose={() => setMobFight(null)} />
            </Suspense>
        )}
        <section className="card expedition-ui catacombs-run underground-world underground-world--cave" data-testid="catacombs-run" data-floor={position.floor} hidden={fighting}
            style={{ ["--hg-step-duration" as string]: "200ms", ["--hg-floor-accent-soft" as string]: "transparent" }}>
            <header className="catacombs-hud">
                <div className="expedition-bar">
                    <ExpeditionHeading icon="boneCharm" label={<>The Catacombs · <span data-testid="catacombs-floor">Floor {position.floor} of {run.floorDepth}</span></>}>
                        {position.floor < 3 ? 'Upper Galleries' : position.floor < 5 ? 'Charnel Halls' : 'Deep Vault'}
                    </ExpeditionHeading>
                    <div className="catacombs-stats">
                        <span className={left < 5 * 60_000 ? "catacombs-timer is-low" : "catacombs-timer"} role="timer" aria-label="Time left" data-testid="catacombs-timer">{clock(left)}</span>
                        <span data-testid="catacombs-points">Points <b>{(run.you?.points ?? 0).toLocaleString()}</b></span>
                    </div>
                    <div className="catacombs-meters">
                        {runHealth != null && <ExpeditionMeter label="Health" testId="catacombs-hp" value={runHealth} max={character.maxHp} kind="health" />}
                        {character.profession === "healer" && <ExpeditionMeter label="Healing chakra" kind="chakra"
                            value={character.maxChakra - (run.you?.healChakraSpent ?? 0)} max={character.maxChakra} />}
                    </div>
                </div>
                <div className="catacombs-command">
                    <ul className="catacombs-party" aria-label="Party">
                        {run.members.map((member) => (
                            <li key={member.slug} data-you={member.slug === mySlug || undefined} className={member.left ? "is-left" : undefined}>
                                <b>{member.displayName}</b> {member.left ? "left" : `floor ${member.slug === mySlug ? position.floor : member.floor}`}
                            </li>
                        ))}
                    </ul>
                    <div className="catacombs-actions expedition-actions">
                        {stairs && <button data-testid="catacombs-stairs" onClick={takeStairs}>{stairs === "down" ? "Go down" : "Go up"} · {stairNumbers[position.y * width + position.x]}</button>}
                        <details className="catacombs-signals"><summary><GameArtIcon kind="clanChat" size={22} /> Signal party</summary>
                            <div>{['Regroup', 'Danger', 'Help'].map(label => <button key={label} disabled={cooling}
                                onClick={e => {
                                    const menu = e.currentTarget.closest('details');
                                    if (menu) { menu.open = false; menu.querySelector('summary')?.focus({ preventScroll: true }); }
                                    callParty(label.toLowerCase());
                                }}>{label}</button>)}</div>
                        </details>
                        {mobId ? <button data-testid="catacombs-mob-fight" onClick={mobTry}>Fight {mobName}</button>
                            : joinable ? <button onClick={() => { stopWalk(); void mobAct("join", joinable.id).catch(oops); }}>Join the fight</button>
                            : fightId ? <button onClick={() => setDismissed("")}>Resume the fight</button>
                            : knockLeft > 0 ? null
                            : due ? <button onClick={() => bossTry("fight")}>Start the fight</button>
                            : callOpen ? (joined ? <span role="status" data-testid="catacombs-boss-wait">The fight begins in {clock(callLeft)}</span>
                                : <button data-testid="catacombs-boss-join" onClick={() => bossTry("join")}>Join the fight ({clock(callLeft)})</button>)
                            : onBoss && !call?.fightRunId && <>
                                <button data-testid="catacombs-boss-call" onClick={() => bossTry("call")}>Call the party</button>
                                <button className="secondary" data-testid="catacombs-boss-solo" onClick={() => bossTry("call", true)}>Fight alone</button>
                            </>}
                        {character.profession === "healer" && !held && <CatacombsHeal player={me} run={run} mySlug={mySlug} floor={position.floor} x={position.x} y={position.y}
                            width={width} tiles={floorRun.tiles} maxHp={character.maxHp} onOpen={stopWalk} onHeal={heal} />}
                        {confirmLeave
                            ? <><button className="expedition-exit" onClick={onLeave}>Leave the run</button><button className="secondary" onClick={() => setConfirmLeave(false)}>Stay</button></>
                            : <button className="secondary" onClick={() => { stopWalk(); setConfirmLeave(true); }}>Leave</button>}
                    </div>
                </div>
            </header>
            {signal && <p className="catacombs-note" role="status">{run.members.find(m => m.slug === signal.slug)?.displayName ?? 'Teammate'} · {signal.kind} · Floor {signal.floor}
                {position.floor === signal.floor ? ` · ${signal.y === position.y && signal.x === position.x ? 'Here' :
                    [signal.y !== position.y && Math.abs(signal.y - position.y) + (signal.y < position.y ? ' north' : ' south'),
                        signal.x !== position.x && Math.abs(signal.x - position.x) + (signal.x < position.x ? ' west' : ' east')].filter(Boolean).join(', ')}`
                    : ` · Take the stairs ${signal.floor > position.floor ? 'down' : 'up'}`}</p>}
            {confirmLeave && <p className="catacombs-note" role="status">If you leave now you are paid nothing for this run, and it still counts as one of today's runs.</p>}
            <StairInscriptions key={position.floor} book={book} />
            {briefing && !held && !confirmLeave && <aside className="catacombs-note" aria-label="Boss tactics">
                <strong>{bossName} · {briefing.signature.name}</strong>
                <div>Round {briefing.signature.firstRound}, then every {briefing.signature.everyRounds} rounds. {briefing.warning}</div>
            </aside>}
            {note && !confirmLeave && <p className="catacombs-note" role="status">{note}</p>}
            {knockLeft > 0 ? <p className="catacombs-note" role="status" data-testid="catacombs-knockout">You are knocked out. You wake in {clock(knockLeft)}.</p>
                : mobId ? <p className="catacombs-note" role="status" data-testid="catacombs-mob-caught">{mobName} has caught you. You cannot walk on until the fight is over.</p>
                : callOpen && !joined && <p className="catacombs-note" role="status">
                    {run.members.find((member) => member.slug === call.by)?.displayName ?? "A teammate"} is calling the party to fight {bossName}.</p>}
            <div className="hg-viewport" ref={viewportRef} data-scene={scene} style={{ ["--hg-bh" as string]: `${height * tilePx}px` }} role="group" aria-label={`Catacombs floor ${position.floor} map`}>
                {zoom}
                <div key={position.floor} className="hg-board" data-angled="" data-shrine={shrine} data-tile-size={tilePx} data-gamepad-mode="sector" role="grid" aria-label={`Floor ${position.floor} grid`}
                    aria-rowcount={height} aria-colcount={width}
                    style={sceneBoard(camera, width, height)}>
                    <UndergroundSectorTerrain tiles={floorRun.tiles} width={width} rooms={rooms} floor={position.floor} camera={camera}
                        known={known} visible={visible} theme={scene} roomArt={roomArt} passageArt={passageArt} />
                    <UndergroundAtmosphere tiles={floorRun.tiles} visible={visible} width={width} tilePx={tilePx}
                        player={position.y * width + position.x} theme="Catacombs" />
                    {floorRun.tiles.map((tile, index) => {
                        if (!known.has(index)) return null;
                        const x = index % width, y = Math.floor(index / width);
                        const wall = isWall(x, y);
                        const self = x === position.x && y === position.y;
                        const clickable = !wall && !self;
                        const bossHere = bosses.find(([, entry]) => entry.tile === index)?.[1];
                        // A chest the party has opened stays, open. A Keeper who has healed this member looks as he did (owner, 2026-12-05).
                        const spent = tile.kind === "chest" && !!run.chests?.includes(`${position.floor}:${index}`);
                        const stairPlate = captions.plates.get(index);
                        const inscription = book.clues?.find(clue => clue.tile === index);
                        const rubbing = inscription ? (inscription.read ? 'Inscription read' : 'Inscription') : '';
                        const stair = bossHere ? bossHere.name
                            : tile.kind === "chest" ? (spent ? "Opened chest" : "Chest") : tile.kind === "npc" ? "Shrine Keeper"
                            : tile.kind === "descend" ? `Stairs down · ${stairNumbers[index]}` : tile.kind === "exit" ? (position.floor > 1 ? `Stairs up · ${stairNumbers[index]}` : "The way in") : "";
                        return (
                            <div key={index} role="gridcell" aria-rowindex={y + 1} aria-colindex={x + 1} aria-current={self ? "location" : undefined}
                                aria-label={`${self ? `${me}, current location` : wall ? "Wall" : stair || "Floor"}${rubbing ? ", " + rubbing : ""}, row ${y + 1}, column ${x + 1}`}
                                tabIndex={clickable ? 0 : -1}
                                className={`hg-cell${tile.kind === "npc" ? " is-keeper" : ""} ${visible.has(index) ? "hg-lit" : "hg-dim"}${clickable ? " hg-clickable" : ""}${walkTarget === index ? " hg-dest" : ""}`}
                                data-caption-below={stairPlate?.below || (bossHere && (index === nearestBoss ? captions.below : lowerCaption(index, position.y * width + position.x, width))) || undefined}
                                style={sceneCell(x, y)}
                                onClick={clickable ? () => walkTo(index) : undefined}
                                onKeyDown={clickable ? (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); walkTo(index); } } : undefined}>
                                {book.trace.has(index) && visible.has(index) && !stair && <i className="catacombs-trace" data-turn={book.leg?.direction} aria-hidden="true" />}
                                {stair && clickable && <span className="scene-hit" aria-hidden="true" />}
                                {stair && tile.kind !== "chest" && tile.kind !== "npc" && <span className="hg-cave-waypoint"
                                    data-stair={!!stairPlate || undefined} style={stairPlate ? { marginLeft: stairPlate.shift } : undefined} data-reading={inscription ? (inscription.read ? 'read' : 'marked') : undefined} aria-hidden="true">{stair}{rubbing && <b>{rubbing}</b>}</span>}
                                {bossHere && <>
                                    <img className="hg-painted-prop catacombs-boss" src={bossArt(bossHere.bossId)} alt="" draggable={false} />
                                    <ExpeditionActor kind={'catacombs-' + bossHere.bossId} right={facesRight(index, position.y * width + position.x, width)} />
                                </>}
                                {tile.kind === 'npc' && <ExpeditionActor kind="catacombs-keeper" seed={String(index)} right={self || facesRight(index, position.y * width + position.x, width)} />}
                                {(tile.kind === "descend" || tile.kind === "exit") && <img className="hg-painted-prop hg-waypoint-prop" src={`/underground/catacombs-prop-${tile.kind}-v1.webp`} alt="" draggable={false} />}
                                {(tile.kind === "chest" || tile.kind === "npc") && <img className={tile.kind === "chest" ? "hg-painted-prop catacombs-prop is-chest" : "hg-painted-prop catacombs-prop"} data-testid={`catacombs-${tile.kind}`}
                                    src={`/underground/catacombs-prop-${tile.kind === "npc" ? "keeper" : spent ? "chest-open" : "chest"}-v1.webp`} alt="" draggable={false} />}
                            </div>
                        );
                    })}
                    <CatacombsMobs members={captions.members} reserved={captions.reserved}
                        run={run} floor={position.floor} width={width} walkable={walkable} camera={camera}
                        at={position.y * width + position.x} visible={visible} boss={nearestBoss} artBase={modelArtBase}
                        free={!held && !joined && !atEntrance} onMeet={meetMob}>
                        {watching => <>
                            {captions.members.map(({ mate, flank, tile, name, partyKey, subtitle }) =>
                                <HollowGateAvatar project={project} key={partyKey} tileX={mate.x} tileY={mate.y} tilePx={tilePx}
                                    facing={attention(tile, watching, width)} name={name} label={subtitle} flank={flank}
                                    nameplate={captions.plates.get(partyKey)} labelSide={flank ?? 'center'}
                                    artBase={playerGaits ? modelArtBase : null} modelKind={starterModel("", mate.starterWorldModel)}
                                    equipped={isPlayerModel(mate.playerModel) ? mate.playerModel : undefined} sprintStyle={sprintStyle} />)}
                            <HollowGateAvatar project={project} tileX={position.x} tileY={position.y} tilePx={tilePx} name={me} self
                                facing={shrine ? { lookRight: false, lookAway: shrine === 'front' } : attention(position.y * width + position.x, watching, width)}
                                artBase={playerGaits ? modelArtBase : null} modelKind={starterModel(character.avatarImage || "", character.starterWorldModel)}
                                equipped={isPlayerModel(character.playerModel) ? character.playerModel : undefined} sprintStyle={sprintStyle} />
                        </>}
                    </CatacombsMobs>
                </div>
            </div>
        </section>
        <CacheRewardReveal open={!!opened && !fighting} rewardKey={opened?.key} title="Burial chest" overline="THE CATACOMBS" autoRevealAfterMs={700}
            closedSrc="/underground/catacombs-prop-chest-v1.webp" openSrc="/underground/catacombs-prop-chest-open-v1.webp"
            intro="The lid grinds back…" deliveryCopy="These points count for you in this run." collectLabel="Walk on"
            rewards={opened ? [{ id: "points", name: "Run points", quantity: opened.points, prefix: "+" }] : []} onClose={() => setOpened(null)} />
    </>);
}
