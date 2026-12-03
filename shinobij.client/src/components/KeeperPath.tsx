import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import "../styles/keeper-path.css";
import type { Character } from "../types/character";
import type { TileCard } from "../data/tile-cards";
import { CardClashDuel } from "../screens/CardClashDuel";
import {
    KEEPER_BOONS,
    KEEPER_OATHS,
    KEEPER_PATH_ACTS,
    KEEPER_PATH_CHRONICLE_POINTS,
    KEEPER_PATH_ROWS,
    keeperMaxResolve,
    keeperNode,
    keeperOathCleared,
    keeperOathUnlocked,
    keeperReachableNodes,
    keeperRunTier,
    type KeeperBoonId,
    type KeeperNode,
    type KeeperPathRecord,
} from "../../../shared/keeper-path-contract";

type KeeperReply = { keeperPath?: KeeperPathRecord; character?: Character; _saveVersion?: number; error?: string };

/** Keeper's Path transport. The server owns the run; only ids travel. */
async function keeperRunRequest(playerName: string, action: string, extra: Record<string, unknown> = {}): Promise<KeeperReply> {
    try {
        const response = await fetch("/api/card-clash/keeper-run", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ playerName, action, ...extra }),
        });
        const body = await response.json().catch(() => ({})) as KeeperReply;
        return response.ok && body.keeperPath ? body : { error: body.error ?? "The path could not be reached." };
    } catch {
        return { error: "The path could not be reached." };
    }
}

/** A reload mid-duel rejoins that duel instead of dealing (and forfeiting) a
 *  new one. The pointer belongs to one account, run and node: anything else in
 *  the tab is ignored, so another account or a later run never resumes it. */
const RESUME_KEY = "keeperPathMatch.v2";
function readResume(owner: string): string | null {
    try {
        const stored = JSON.parse(window.sessionStorage.getItem(RESUME_KEY) ?? "null") as { owner?: string; matchId?: string } | null;
        return stored?.owner === owner && typeof stored.matchId === "string" ? stored.matchId : null;
    } catch { return null; }
}
function writeResume(owner: string | null, matchId?: string): void {
    try {
        if (owner && matchId) window.sessionStorage.setItem(RESUME_KEY, JSON.stringify({ owner, matchId }));
        else window.sessionStorage.removeItem(RESUME_KEY);
    } catch { /* Storage may be disabled; the server keeps the duel either way. */ }
}

/** An Echoes Keeper wears its campaign portrait; the house Path Keepers wear
 *  their own (scripts/gen-keeper-path-art.mjs). */
const PATH_KEEPER_PORTRAIT: Record<string, string> = {
    "ai:easy": "/chronicle/path-warden.webp",
    "ai:medium": "/chronicle/path-sentinel.webp",
    "ai:hard": "/chronicle/path-arbiter.webp",
};
function keeperPortrait(opponent: NonNullable<KeeperNode["opponent"]>): string {
    return PATH_KEEPER_PORTRAIT[opponent.key] ?? `/portraits/${opponent.name.toLowerCase()}.webp`;
}

const KIND_LABEL: Record<KeeperNode["kind"], string> = { fight: "Duel", elite: "Elite duel", shrine: "Shrine", boss: "Keeper" };

/**
 * Keeper's Path (Card Hall, Play): a seeded three-act run of Keeper duels with
 * boons between them. Every rule and reward is the server's; this view shows
 * the map, sends the chosen node or boon, and hosts the duel.
 */
export function KeeperPath({ character, creatorCards, deck, onVersionedCharacter, onClose, onDuelChange }: {
    character: Character;
    creatorCards: TileCard[];
    deck: string[];
    onVersionedCharacter?: (character: Character, saveVersion: number) => boolean;
    onClose: () => void;
    /** Told when a duel opens or closes, so the Card Hall can give it the whole screen. */
    onDuelChange?: (active: boolean) => void;
}) {
    const [record, setRecord] = useState<KeeperPathRecord | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [oath, setOath] = useState<number | null>(null);
    const [fighting, setFighting] = useState(false);
    const headingRef = useRef<HTMLHeadingElement>(null);
    const mountedRef = useRef(false);
    const busyRef = useRef(false);
    const commitRef = useRef(onVersionedCharacter);
    useEffect(() => { commitRef.current = onVersionedCharacter; }, [onVersionedCharacter]);
    useEffect(() => {
        mountedRef.current = true;
        return () => { mountedRef.current = false; };
    }, []);
    useEffect(() => { if (!fighting) headingRef.current?.focus(); }, [fighting]);

    const send = useCallback(async (action: string, extra: Record<string, unknown> = {}) => {
        if (busyRef.current) return null;
        busyRef.current = true;
        setBusy(true);
        setError("");
        try {
            const reply = await keeperRunRequest(character.name, action, extra);
            if (!mountedRef.current) return null;
            if (reply.error || !reply.keeperPath) { setError(reply.error ?? "The path could not be reached."); return null; }
            if (reply.character) {
                if (!Number.isSafeInteger(reply._saveVersion) || reply._saveVersion! < 1) {
                    setError("Your updated character could not be confirmed. Refresh the path before continuing.");
                    return null;
                }
                if (commitRef.current?.(reply.character, reply._saveVersion!) === false) {
                    setError("Your character changed while this action was pending. Refresh the path to load your current progress.");
                    return null;
                }
            }
            setRecord(reply.keeperPath);
            return reply.keeperPath;
        } catch {
            if (mountedRef.current) setError("The path could not be updated. Refresh the path and try again.");
            return null;
        } finally {
            busyRef.current = false;
            if (mountedRef.current) setBusy(false);
        }
    }, [character.name]);

    useEffect(() => {
        const timer = window.setTimeout(() => void send("state"), 0);
        return () => window.clearTimeout(timer);
    }, [send]);

    const run = record?.run ?? null;
    const current = run ? keeperNode(run, run.current) : null;
    const dueling = fighting && !!current?.opponent;
    // The duel board fills the screen. Drawn under the Card Hall's title and
    // tabs, its bottom edge, where the hand sits, fell below the screen.
    const duelChangeRef = useRef(onDuelChange);
    useEffect(() => { duelChangeRef.current = onDuelChange; });
    useEffect(() => { duelChangeRef.current?.(dueling); }, [dueling]);
    useEffect(() => () => duelChangeRef.current?.(false), []);
    if (dueling && current?.opponent) {
        const owner = `${character.name}:${run!.runId}:${current.id}`;
        const back = () => { writeResume(null); setFighting(false); void send("state"); };
        const resumeMatchId = readResume(owner) ?? undefined;
        return <CardClashDuel character={character} creatorCards={creatorCards} opponentAvatar={keeperPortrait(current.opponent)}
            keeperRun={{ label: `Act ${current.act + 1} · ${KIND_LABEL[current.kind]} · ${current.opponent.name}`, opponentName: current.opponent.name, resumeMatchId }}
            onMatchStarted={(matchId) => writeResume(owner, matchId)}
            onVersionedCharacter={onVersionedCharacter} onDungeonWin={back} onDungeonLose={back} onDungeonDraw={back} onDungeonLeave={() => { setFighting(false); void send("state"); }} />;
    }

    const reachable = new Set(run ? keeperReachableNodes(run).map((node) => node.id) : []);
    const live = run?.status === "active";
    const unlocked = record ? keeperOathUnlocked(record) : 0;
    // The highest open Oath is the default pick; a choice the record no longer allows falls back to it.
    const chosenOath = Math.min(oath ?? unlocked, unlocked);
    const held = run ? (Object.entries(run.boons) as [KeeperBoonId, number][]).filter(([id, count]) => count > 0 && KEEPER_BOONS[id]) : [];
    // Where the player stands: the chosen node, or the last one cleared; a beaten Keeper moves on to the next act.
    const at = run ? keeperNode(run, run.current) ?? keeperNode(run, run.position) : null;
    const hereAct = !at ? 0 : at.kind === "boss" && at.id === run?.position ? Math.min(at.act + 1, KEEPER_PATH_ACTS - 1) : at.act;
    const nodeState = (node: KeeperNode) => node.id === run?.current ? "current" : node.id === run?.position ? "here"
        : reachable.has(node.id) ? "open" : at && (node.act < at.act || (node.act === at.act && node.row < at.row)) ? "past" : "ahead";
    const choose = async (node: KeeperNode) => {
        const next = await send("choose-node", { nodeId: node.id });
        if (next?.run?.current === node.id) setFighting(true);
    };

    return <section className="chronicle-panel keeper-path" aria-label="Keeper's Path">
        <img src="/chronicle/keeper-path-hero.webp" alt="" width={1536} height={640} decoding="async" />
        <h2 ref={headingRef} tabIndex={-1}>Keeper's Path</h2>
        <p>Pick your route through three acts with your saved deck. Elites give your Resolve back with a rare blessing, and shrines grant a blessing for the run. Each lost duel costs one Resolve.</p>
        <p>Your first full clear each day pays {KEEPER_PATH_CHRONICLE_POINTS} Chronicle Points, at any Oath. Runs cleared: {record?.clears ?? 0} · highest Oath cleared: {record && keeperOathCleared(record) >= 0 ? keeperOathCleared(record) : "none"} · best score: {record?.bestScore ?? 0}.</p>
        {error ? <div className="chronicle-error" role="alert"><p>{error}</p>
            <button type="button" disabled={busy} onClick={() => void send("state")}>Refresh path</button>
        </div> : null}
        {live && run ? <>
            <p className="kp-status" role="status"><strong>Resolve {run.resolve} / {keeperMaxResolve(run)}</strong> · {keeperRunTier(run) ? `Oath ${keeperRunTier(run)}` : "No Oath"} · score {run.score ?? 0} · duels won {run.wins}</p>
            {held.length ? <ul className="kp-held" aria-label="Your blessings">{held.map(([id, count]) => <li key={id} title={KEEPER_BOONS[id].text}>{KEEPER_BOONS[id].name}{count > 1 ? ` x${count}` : ""}</li>)}</ul> : null}
            {run.boonOffer ? <div className="kp-offer" role="group" aria-label="Choose a blessing">
                {run.boonOffer.map((id) => <button key={id} type="button" disabled={busy} onClick={() => void send("choose-boon", { boonId: id })}>
                    {KEEPER_BOONS[id].elite ? <small>Rare blessing</small> : null}<strong>{KEEPER_BOONS[id].name}</strong> {KEEPER_BOONS[id].text}</button>)}
            </div> : null}
            {current?.opponent ? <p><button type="button" className="kp-go" disabled={busy} onClick={() => setFighting(true)}>Duel {current.opponent.name}, {current.opponent.title}</button></p> : null}
            <ol className="kp-map" aria-label="The path">
                {Array.from({ length: KEEPER_PATH_ACTS }, (_, act) => {
                    const rows = Array.from({ length: KEEPER_PATH_ROWS + 1 }, (_, row) => run.nodes.filter((node) => node.act === act && node.row === row)).filter((row) => row.length);
                    return <li key={act} className={act < hereAct ? "is-past" : act > hereAct ? "is-ahead" : undefined}>
                        <h3>Act {act + 1}</h3>
                        {rows.map((row, r) => <Fragment key={r}>
                            {r ? <svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
                                {rows[r - 1].flatMap((from) => from.links.map((id) => {
                                    const to = row.find((node) => node.id === id);
                                    return to ? <line key={id} x1={(from.index + .5) * 100 / rows[r - 1].length} y1="0" x2={(to.index + .5) * 100 / row.length} y2="10"
                                        className={from.id === run.position && (reachable.has(id) || id === run.current) ? "on" : undefined} /> : null;
                                }))}
                            </svg> : null}
                            <div style={{ gridTemplateColumns: `repeat(${row.length}, 1fr)` }}>
                                {row.map((node) => <button key={node.id} type="button" className={`is-${nodeState(node)} k-${node.kind}`}
                                    aria-pressed={node.id === run.position || node.id === run.current}
                                    disabled={busy || !reachable.has(node.id)} onClick={() => void choose(node)}>
                                    <img src={node.opponent ? keeperPortrait(node.opponent) : "/chronicle/keeper-path-entrance-v1.webp"} alt="" width={44} height={44} loading="lazy" />
                                    <strong>{KIND_LABEL[node.kind]}</strong> {node.opponent ? <>{node.opponent.name} <small>{node.opponent.difficulty}</small></> : <small>blessing</small>}
                                </button>)}
                            </div>
                        </Fragment>)}
                    </li>;
                })}
            </ol>
            <button type="button" disabled={busy} onClick={() => { writeResume(null); void send("abandon"); }}>Abandon the run</button>
        </> : <>
            {run?.status === "won" ? <p role="status"><strong>The path is yours.</strong> Every Keeper fell{keeperRunTier(run) ? ` under Oath ${keeperRunTier(run)}` : ""}, for a score of {run.score ?? 0}.</p> : null}
            {run?.status === "lost" ? <p role="status">The last run ended after {run.wins} duel{run.wins === 1 ? "" : "s"} won, with a score of {run.score ?? 0}.</p> : null}
            {unlocked > 0 ? <label className="chronicle-toolbar"><strong>Oath</strong>
                <select value={chosenOath} disabled={busy} onChange={(event) => setOath(Number(event.target.value))}>
                    {Array.from({ length: unlocked + 1 }, (_, tier) => <option key={tier} value={tier}>{tier ? `Oath ${tier}` : "No Oath"}</option>)}
                </select></label> : null}
            {chosenOath > 0 ? <ul aria-label={`Oath ${chosenOath} rules`}>{KEEPER_OATHS.slice(0, chosenOath).map((rule) => <li key={rule}>{rule}</li>)}</ul> : null}
            <button type="button" disabled={busy || !record} onClick={() => void send("start", { deck, tier: chosenOath })}>{busy ? "Drawing the path…" : "Begin a new run"}</button>
        </>}
        <button type="button" style={{ marginLeft: 8 }} onClick={onClose}>Back to the Hall</button>
    </section>;
}
