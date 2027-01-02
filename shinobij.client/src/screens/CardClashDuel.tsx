import { useOwnAvatar } from "../lib/own-avatar";
import { hasPlayerSave } from "../lib/save-version";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { Character } from "../types/character";
import type { TileCard } from "../data/tile-cards";
import { getAllTileCards } from "../data/tile-cards";
import {
    buildChronicleDeck,
    chronicleAiAction,
    displayCardsById,
    startChronicleAi,
    type ChronicleAiDifficulty,
    type ChronicleAiResult,
    type ChronicleProjection,
    type EchoesSettleSummary,
    type KeeperSettleSummary,
} from "../lib/chronicle-duel";
import { chronicleDuelistAvatar } from "../lib/chronicle-duelist-art";
import { playEchoesSfx } from "../lib/echoes-sfx";
import { ChronicleDuelBoard } from "../components/ChronicleDuelBoard";
import { motionAllowed } from "../lib/chronicle-clash";
import { chronicleReplayDelay } from "../lib/chronicle-presentation";
import "../styles/chronicle-duel.css";


type TileDifficulty = "easy" | "normal" | "hard";
const ENCOUNTER_AI_DIFFICULTY: Record<TileDifficulty, ChronicleAiDifficulty> = {
    easy: "easy",
    normal: "medium",
    hard: "hard",
};

/** Echoes of War campaign binding: the server seals the real opponent deck,
 * difficulty and Chronicle Point reward from the encounter id — these fields
 * only shape the framing copy around the board. */
export type EchoesDuelBinding = {
    encounterId: string;
    floor: number;
    opponentName: string;
    opponentTitle: string;
    isBoss?: boolean;
    /** Resume an interrupted showdown instead of starting a fresh one. */
    resumeMatchId?: string;
};

/** Current-rules PvE host. Encounter callers retain ownership of their reward, HP,
 * torch and seal consequences; the showdown server owns every card-game decision. */
export function CardClashDuel({
    character, creatorCards, tileDifficulty = "normal", dungeonSceneImage, storyEventName,
    opponentAvatar, dungeonRunToken, dungeonSlot, echoes, keeperRun, hollowGateCardMatchId, catacombsMob, tableDuel, onVersionedCharacter, onEchoesSettled, onMatchStarted,
    onDungeonWin, onDungeonLose, onDungeonDraw, onDungeonLeave,
}: {
    /** Keeper's Path: the server names this node's Keeper; these fields frame the board. */
    keeperRun?: { label: string; opponentName: string; resumeMatchId?: string; onInterruptedHall?: (id: string) => void };
    character: Character;
    creatorCards: TileCard[];
    tileDifficulty?: TileDifficulty;
    dungeonSceneImage?: string;
    storyEventName?: string;
    opponentAvatar?: string;
    dungeonRunToken?: string;
    /** "hold": the Card Hold duel an Elemental Dungeon boss fight waits on. */
    dungeonSlot?: "hold";
    echoes?: EchoesDuelBinding;
    /** Already bound to the server-owned rift ambush. */
    hollowGateCardMatchId?: string;
    /** The Catacombs mob this server-owned duel is against (its name frames the result). */
    catacombsMob?: string;
    /** A server-owned match at somebody's table in the world: their name heads the board. */
    tableDuel?: string;
    onVersionedCharacter?: (character: Character, saveVersion: number) => boolean;
    /** Fires once the server has committed an Echoes settlement (null on a
     * loss/draw settle). Settlement lands BEFORE the replay animation ends. */
    onEchoesSettled?: (summary: EchoesSettleSummary | null) => void;
    /** Fires with the live match id so hosts can persist a resume pointer. */
    onMatchStarted?: (matchId: string) => void;
    onDungeonWin: () => void | Promise<void>;
    onDungeonLose?: () => void | Promise<void>;
    onDungeonDraw?: () => void | Promise<void>;
    onDungeonLeave: () => void;
}) {
    const cardsById = useMemo(() => displayCardsById(getAllTileCards(creatorCards)), [creatorCards]);
    const deck = useMemo(() => buildChronicleDeck(character.cardClashDeck ?? [], character.tileCards ?? []), [character.cardClashDeck, character.tileCards]);
    const ownAvatar = useOwnAvatar(character);
    const [matchId, setMatchId] = useState("");
    const [duel, setDuel] = useState<ChronicleProjection | null>(null);
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(true);
    const [aiActing, setAiActing] = useState(false);
    const [resolutionReady, setResolutionReady] = useState(false);
    const [dungeonTerminalReady, setDungeonTerminalReady] = useState(false);
    const [echoesSummary, setEchoesSummary] = useState<EchoesSettleSummary | null>(null);
    const [keeperSummary, setKeeperSummary] = useState<KeeperSettleSummary | null>(null);
    /** Chronicle Points the server paid with a won Dungeon Card seal. */
    const [sealPoints, setSealPoints] = useState(0);
    const started = useRef(false);
    const mounted = useRef(false);
    const replayToken = useRef(0);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; replayToken.current += 1; };
    }, []);

    /** Replay the Keeper's captured moves one beat at a time, then settle. */
    async function presentSession(result: ChronicleAiResult) {
        const final = result.session;
        if (!mounted.current || !final) return false;
        if (hollowGateCardMatchId && final.status === "complete") setDungeonTerminalReady(true);
        if ((dungeonRunToken || echoes || keeperRun) && final.status === "complete") {
            if (!hasPlayerSave(result, character.name) || result._saveVersion < 1) {
                setError(echoes || keeperRun
                    ? "The showdown result is not confirmed yet. Retry the final action. Nothing is lost."
                    : "Your Dungeon card battle result could not be confirmed. Retry the final action.");
                return false;
            }
            if (!onVersionedCharacter?.(result.character, result._saveVersion)) {
                setError(echoes || keeperRun
                    ? "This showdown belongs to an older game session. Reopen it to load your current progress."
                    : "This Dungeon card battle belongs to an older game session. Reopen the Dungeon to load your current progress.");
                return false;
            }
            if (keeperRun) setKeeperSummary(result.reward?.keeperPath ?? null);
            if (echoes) {
                const summary = result.reward?.echoes ?? null;
                setEchoesSummary(summary);
                onEchoesSettled?.(summary);
            }
            if (dungeonRunToken) {
                const points = Number(result.chroniclePoints);
                setSealPoints(Number.isSafeInteger(points) && points > 0 ? points : 0);
            }
            setDungeonTerminalReady(true);
        }
        const steps = result.aiSteps ?? [];
        const token = ++replayToken.current;
        if (steps.length > 0) {
            let previous = duel;
            for (const step of steps) {
                // A final, actionable projection can be shown immediately.
                if (step === steps.at(-1) && (final.responseWindow?.responder === final.viewerSide ||
                    (!final.responseWindow && final.activePlayer === final.viewerSide && final.status === "active"))) break;
                setAiActing(step.activePlayer !== step.viewerSide || Boolean(step.responseWindow && step.responseWindow.responder !== step.viewerSide));
                setDuel(step);
                const beat = chronicleReplayDelay(previous, step, !motionAllowed());
                await new Promise<void>((resolve) => window.setTimeout(resolve, beat));
                if (replayToken.current !== token) return false;
                previous = step;
            }
            setAiActing(false);
        }
        setDuel(final);
        return true;
    }

    async function prepareTable() {
        try {
            let resumeMatchId = matchId || echoes?.resumeMatchId || keeperRun?.resumeMatchId;
            const startFresh = () => startChronicleAi(
                character.name,
                deck,
                ENCOUNTER_AI_DIFFICULTY[tileDifficulty],
                !echoes && !keeperRun,
                dungeonRunToken,
                echoes?.encounterId,
                !!keeperRun,
                undefined,
                dungeonRunToken ? dungeonSlot : undefined,
            );
            let result = hollowGateCardMatchId
                ? await chronicleAiAction(hollowGateCardMatchId, { action: "state" }, character.name)
                : resumeMatchId
                ? await chronicleAiAction(resumeMatchId, { action: "state" }, character.name)
                : await startFresh();
            if (!mounted.current) return;
            // Only replace a campaign match the server says is gone. A
            // temporary error must leave the original match recoverable.
            if (!hollowGateCardMatchId && (keeperRun || echoes) && resumeMatchId && result.matchUnavailable) {
                resumeMatchId = undefined;
                result = await startFresh();
                if (!mounted.current) return;
            }
            if (!result.ok || !result.session) {
                if (result.interruptedMatchId && keeperRun?.onInterruptedHall) {
                    keeperRun.onInterruptedHall(result.interruptedMatchId);
                    return;
                }
                setError(result.error ?? "The card battle could not be prepared.");
                return;
            }
            const liveMatchId = hollowGateCardMatchId ?? resumeMatchId ?? result.matchId ?? result.session.matchId;
            setMatchId(liveMatchId);
            if (result.session.status !== "complete") onMatchStarted?.(liveMatchId);
            let authoritative = result;
            if (dungeonRunToken && result.session.status === "complete" && (!result.character || !result._saveVersion)) {
                authoritative = await chronicleAiAction(result.matchId!, { action: "state" }, character.name);
                if (!authoritative.ok || !authoritative.session) {
                    setError(authoritative.error ?? "Your Dungeon card battle result could not be loaded.");
                    return;
                }
            }
            await presentSession(authoritative);
        } catch {
            setError("The card battle could not be prepared.");
        } finally {
            setBusy(false);
        }
    }

    useEffect(() => {
        if (started.current) return;
        started.current = true;
        void prepareTable();
        // Retry reads the known id from the current render, never a second mount request.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [character.name, deck, tileDifficulty]);

    async function act(intent: Parameters<typeof chronicleAiAction>[1]) {
        if (!matchId || busy) return;
        setBusy(true); setError("");
        try {
            const result = await chronicleAiAction(matchId, intent, character.name);
            if (!result.ok || !result.session) { setError(result.error ?? "That action was not legal."); return; }
            await presentSession(result);
        } catch {
            setError("That action could not be resolved. Try again.");
        } finally {
            setBusy(false);
        }
    }

    async function resolve() {
        if ((dungeonRunToken || echoes || keeperRun || hollowGateCardMatchId) && !dungeonTerminalReady) {
            setError(hollowGateCardMatchId
                ? "The rift card result is still waiting for server confirmation."
                : echoes
                ? "The showdown result is still waiting for server confirmation."
                : "Your Dungeon card battle result has not been confirmed yet.");
            return;
        }
        setBusy(true);
        try {
            if (duel && duel.winner === duel.viewerSide) await onDungeonWin();
            else if (duel?.winner === "draw") await (onDungeonDraw ?? onDungeonLose ?? onDungeonLeave)();
            else await (onDungeonLose ?? onDungeonLeave)();
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "The encounter result could not be confirmed. Select Continue to try again.");
        } finally {
            setBusy(false);
        }
    }

    function leaveShowdown() {
        if (hollowGateCardMatchId && dungeonTerminalReady) {
            if (!busy) void resolve();
            return;
        }
        onDungeonLeave();
    }

    const done = duel?.status === "complete" && resolutionReady;
    const won = Boolean(done && duel && duel.winner === duel.viewerSide);
    const draw = done && duel.winner === "draw";
    // The server settles a Keeper win under its minimum duration as a draw, so the
    // settled result outranks the board's winner once it has arrived.
    const keeperWon = keeperSummary ? keeperSummary.result === "win" : won;
    const keeperDraw = keeperSummary ? keeperSummary.result === "draw" : draw;

    // One result cue per campaign duel, when the outcome panel first shows.
    // Sound only — no state writes — so the effect stays lint-clean.
    const resultCuePlayed = useRef(false);
    useEffect(() => {
        if (!done || !echoes || resultCuePlayed.current) return;
        resultCuePlayed.current = true;
        playEchoesSfx(!won
            ? "memory-holds"
            : echoesSummary?.bossBonus
                ? "chapter-complete"
                : echoesSummary?.firstClear
                    ? "record-sealed"
                    : "reward");
    }, [done, echoes, won, echoesSummary]);
    const sceneStyle = dungeonSceneImage ? { "--chronicle-scene": `url(${dungeonSceneImage})` } as CSSProperties : undefined;
    // Encounter hosts don't pass an avatar, so the Keeper resolves its own.
    const foeName = duel ? duel[duel.viewerSide === "p1" ? "p2" : "p1"].name : "";
    const headerSmall = tableDuel ? `At the table with ${tableDuel}` : storyEventName ? `Story encounter · ${storyEventName}` : catacombsMob ? `The Catacombs · ${catacombsMob}` : hollowGateCardMatchId
        ? "Rift · Chronicle Ambush"
        : echoes
        ? `Echoes of War · Floor ${echoes.floor} · ${echoes.opponentName}, ${echoes.opponentTitle}`
        : keeperRun
        ? `Keeper's Path · ${keeperRun.label}`
        : tileDifficulty === "hard" ? "Card battle · Hard" : tileDifficulty === "easy" ? "Card battle · Easy" : "Card battle · Medium";

    const playing = !!duel && !done;
    return <section className={`chronicle-shell chronicle-encounter ${playing ? "chronicle-shell--duel-active" : ""}`} style={sceneStyle}>
        <header className={playing ? "ui-sr-only" : "chronicle-header"}>
            {/* The board has its own exit. Keep the encounter title available
                to screen readers and the exit usable during an initial load. */}
            {!playing && <button onClick={leaveShowdown}>Leave Showdown</button>}
            <h1>Shinobi Chronicle Showdown<small>{headerSmall}</small></h1>
        </header>
        {busy && !duel ? <section className="chronicle-panel"><h2>Preparing the table</h2><p>The server is validating the 40-card decks.</p></section> : null}
        {error && !duel ? <section className="chronicle-panel"><div className="chronicle-error" role="alert">{error}</div>
            <button disabled={busy} onClick={() => { setBusy(true); setError(""); void prepareTable(); }}>Retry showdown</button>
            <button onClick={onDungeonLeave}>Leave encounter</button></section> : null}
        {done && echoes ? (
            <section className={`chronicle-panel echoes-result-panel ${won ? "" : "echoes-result--defeat"}`} style={{ marginBottom: 12, textAlign: "center" }}>
                <h2 className="echoes-result-title">{won ? "Victory" : draw ? "Draw" : "Defeat"}</h2>
                <p className="echoes-result-sub">
                    {won
                        ? `The Showdown with ${echoes.opponentName} is entered in the Chronicle.`
                        : draw
                            ? "A draw settles nothing. The record stays open."
                            : `${echoes.opponentName} holds the memory. It will wait.`}
                </p>
                {won && echoesSummary ? (
                    <>
                        <div className="echoes-reward-lines">
                            <span className="echoes-reward-row">Victory <strong>+{echoesSummary.basePoints}</strong> Chronicle Points</span>
                            {echoesSummary.firstClearBonus > 0 ? (
                                <span className="echoes-reward-row echoes-reward-row--first">First clear <strong>+{echoesSummary.firstClearBonus}</strong> Chronicle Points</span>
                            ) : null}
                            {(echoesSummary.dailyFirstWinBonus ?? 0) > 0 ? (
                                <span className="echoes-reward-row echoes-reward-row--first">First win today <strong>+{echoesSummary.dailyFirstWinBonus}</strong> Chronicle Points</span>
                            ) : null}
                            {echoesSummary.bossBonus > 0 ? (
                                <span className="echoes-reward-row echoes-reward-row--chapter">Chapter completed <strong>+{echoesSummary.bossBonus}</strong> Chronicle Points</span>
                            ) : null}
                            <span className="echoes-reward-row echoes-reward-row--balance">Balance <strong>{echoesSummary.balance}</strong> Chronicle Points</span>
                        </div>
                        {echoesSummary.unlockedFloor ? (
                            <p className="echoes-result-unlock">Floor {echoesSummary.unlockedFloor} is now open.</p>
                        ) : null}
                    </>
                ) : won ? (
                    <p>The record is complete. No Chronicle Points this time. The win came too fast to enter the Chronicle.</p>
                ) : null}
                <button className="echoes-primary" onClick={resolve}>Continue</button>
            </section>
        ) : done && keeperRun ? (
            <section className={`chronicle-panel echoes-result-panel ${keeperWon ? "" : "echoes-result--defeat"}`} style={{ marginBottom: 12, textAlign: "center" }}>
                <h2 className="echoes-result-title">{keeperSummary?.finished ? "The Path Is Yours" : keeperWon ? "Victory" : keeperDraw ? "Draw" : "Defeat"}</h2>
                <p className="echoes-result-sub">
                    {keeperSummary?.finished
                        ? "Every Keeper on the path has fallen."
                        : keeperWon
                            ? `${keeperRun.opponentName} steps aside. The path goes on.`
                            : keeperDraw
                                ? `A draw costs nothing. ${keeperRun.opponentName} is waiting for a rematch.`
                                : `${keeperRun.opponentName} holds the path. Losing cost one Resolve.`}
                </p>
                {keeperSummary?.chroniclePoints ? <div className="echoes-reward-lines"><span className="echoes-reward-row">Run complete <strong>+{keeperSummary.chroniclePoints}</strong> Chronicle Points</span></div> : null}
                {keeperSummary?.title ? <p className="echoes-result-unlock">New title: {keeperSummary.title}</p> : null}
                <button className="echoes-primary" onClick={() => void resolve()} disabled={busy}>Back to the path</button>
            </section>
        ) : done && tableDuel ? (
            <section className="chronicle-panel" style={{ marginBottom: 12, textAlign: "center" }} data-testid="table-card-result">
                <h2>{won ? "You won the match" : draw ? "Nobody won the match" : "You lost the match"}</h2>
                <button onClick={() => void resolve()} disabled={busy}>Continue</button>
            </section>
        ) : done && storyEventName ? (
            <section className="chronicle-panel" style={{ marginBottom: 12, textAlign: "center" }}>
                <h2>{won ? "Victory" : draw ? "Draw" : "Defeat"}</h2>
                <button onClick={() => void resolve()} disabled={busy}>Continue</button>
            </section>
        ) : done && catacombsMob ? (
            <section className="chronicle-panel" style={{ marginBottom: 12, textAlign: "center" }} data-testid="catacombs-card-result">
                <h2>{won ? "Victory" : draw ? "Draw" : "You were knocked out"}</h2>
                <button onClick={() => void resolve()} disabled={busy}>Continue</button>
            </section>
        ) : done ? (
            <section className="chronicle-panel" style={{ marginBottom: 12, textAlign: "center" }}><h2>{won ? "Seal Claimed" : hollowGateCardMatchId ? draw ? "Draw: Ambush Fades" : "Keeper Wins" : draw ? "Draw: Seal Holds" : "Seal Holds"}</h2><p>{won ? `You won the Chronicle Showdown.${sealPoints > 0 ? ` +${sealPoints} Chronicle Points.` : ""}` : hollowGateCardMatchId ? "The ambush fades after 33% max HP recoil, stopping at 1 HP." : draw ? "A draw is not enough to break the seal." : "The Chronicle Keeper won the showdown."}</p><button onClick={() => void resolve()} disabled={busy}>Continue</button></section>
        ) : null}
        {duel ? <ChronicleDuelBoard key={matchId || "duel"} state={duel} onResolutionReadyChange={setResolutionReady} cardsById={cardsById} playerAvatar={ownAvatar} opponentAvatar={opponentAvatar ?? chronicleDuelistAvatar(foeName)} busy={busy} aiActing={aiActing} error={error} onExit={leaveShowdown} exitLabel="Leave encounter" onAction={(intent) => void act(intent)} /> : null}
    </section>;
}
