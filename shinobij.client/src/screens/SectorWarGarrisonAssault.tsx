/*
 * SectorWarGarrisonAssault — the Sector War garrison liveness-fallback screen.
 *
 * Two phases (no traverse minigame — this is a direct siege action off the War
 * Map, not a dungeon):
 *   1. fight — starts the server-auth assault (api/village/sector-war action
 *      'garrison-start') and REUSES the whole normal Solo PvE Arena shell
 *      (MissionArenaFight), same as Anbu Infiltration. The defender is a
 *      server-sealed snapshot of the defending village's real Anbu.
 *   2. result — the assault report: whether the garrison fell or held, and
 *      the sector-war contest's new score. The returned server character
 *      replaces local state; this screen does not reconstruct combat costs.
 *
 * Entry context (sector) is stashed to sessionStorage by VillageWarMap before
 * navigating here (mirrors SectorWarCardBattle / SectorWarPetBattle), and the
 * server independently re-derives the contest from the sector, so the client
 * can neither pick the contest nor influence the fight. The screen adds the run
 * it opened to that stash, and marks it `done` once its result is in, so a
 * refresh on the result shows the result again instead of starting a new
 * assault (garrisonMountPlan).
 */
import { useLayoutEffect, useEffectEvent, useRef, useState } from "react";
import type { Character } from "../types/character";
import type { Screen } from "../types/core";
import type { VersionedCharacterCommit } from "../types/character";
import {
    clearGarrisonStash,
    garrisonMountPlan,
    garrisonReportCopy,
    readGarrisonStash,
    resolveGarrisonAssault,
    startGarrisonAssault,
    writeGarrisonStash,
    GARRISON_IDLE_LAPSE_MINUTES,
    type GarrisonResolveResponse,
    type GarrisonStash,
} from "../lib/sector-war-garrison-api";
import { MissionArenaFight } from "./MissionArenaFight";
import { soloPveArenaTransport, soloPveSessionForArena } from "../lib/solo-pve-arena-adapter";
import type { SoloPveSession } from "../lib/solo-pve-api";

type Phase = "starting" | "fight" | "result";

type GarrisonAssaultProps = {
    character: Character;
    sharedImages: Record<string, string>;
    onVersionedCharacter: VersionedCharacterCommit;
    setScreen: (s: Screen) => void;
};

export function SectorWarGarrisonAssault(props: GarrisonAssaultProps) {
    const [owner] = useState(props.character.name);
    return <GarrisonTable key={props.character.name} {...props} selected={owner === props.character.name} />;
}

function GarrisonTable({ character, sharedImages, onVersionedCharacter, setScreen, selected }: GarrisonAssaultProps & { selected: boolean }) {
    const [stashed] = useState(() => selected ? readGarrisonStash() : null);
    const bookmark = useRef(stashed);

    // A late report can still update this character, but it does not own a
    // later War Map selection, even when the two assaults share a sector.
    function saveSelection(next: GarrisonStash | null) {
        if (!bookmark.current || JSON.stringify(readGarrisonStash()) !== JSON.stringify(bookmark.current)) return;
        if (next) writeGarrisonStash(next);
        else clearGarrisonStash();
        bookmark.current = next;
    }

    const [phase, setPhase] = useState<Phase>("starting");
    const [fight, setFight] = useState<{ runId: string; session: SoloPveSession | null; hushName: string } | null>(null);
    const [report, setReport] = useState<GarrisonResolveResponse | null>(null);
    // The result on screen is an EARLIER assault's, settled on this visit.
    const [earlier, setEarlier] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [attempt, setAttempt] = useState(0);
    const activePlayer = useRef("");

    function backToWarMap() {
        if (activePlayer.current !== character.name) return;
        activePlayer.current = "";
        saveSelection(null);
        setScreen("villageWarMap");
    }

    /** Show a settled assault's result. Installs the server-settled character
     *  (item usage + surviving HP/hospital) first — and a `false` from the
     *  commit only means a NEWER save is already installed: keep it and still
     *  finish (HushVaultRaid's contract). This used to return early there and
     *  leave the player on "Reporting the outcome…" for good. */
    function adoptResult(runId: string, hushName: string, r: GarrisonResolveResponse, fromEarlier = false) {
        if (activePlayer.current !== character.name) return;
        onVersionedCharacter(r.character, r._saveVersion);
        if (stashed) saveSelection({ sector: stashed.sector, runId, hushName, done: true });
        setFight((current) => current ?? { runId, session: null, hushName });
        setEarlier(fromEarlier);
        setReport(r);
        setPhase("result");
    }
    const adoptResultFromMount = useEffectEvent(adoptResult);

    useLayoutEffect(() => {
        let live = true;
        activePlayer.current = character.name;
        const plan = garrisonMountPlan(stashed);
        (async () => {
            // Strict Mode can tear down the first mount before the request is sent.
            await Promise.resolve();
            if (!live) return;
            try {
                if (plan.kind === "lost") throw new Error("The assault context was lost.");
                if (plan.kind === "show-result") {
                    // A finished assault's result, re-read (the server replays its
                    // cached settlement) — never a new assault behind the player's back.
                    const r = await resolveGarrisonAssault(plan.runId, character.name);
                    if (live) adoptResultFromMount(plan.runId, plan.hushName, r);
                    return;
                }
                const res = await startGarrisonAssault(character.name, plan.sector, plan.resumeRunId);
                if (!live || activePlayer.current !== character.name) return;
                if (res.settledPrevious) {
                    adoptResultFromMount(res.runId, res.hush.name, res.result, !plan.resumeRunId);
                    return;
                }
                saveSelection({ sector: plan.sector, runId: res.runId, hushName: res.hush.name });
                setFight({ runId: res.runId, session: res.session, hushName: res.hush.name });
                setPhase("fight");
            } catch (e) {
                if (live) setError(String((e as Error)?.message ?? e));
            }
        })();
        return () => {
            live = false;
            activePlayer.current = "";
        };
    }, [attempt, character.name, stashed]);

    async function settleGarrison(runId: string, _playerName: string): Promise<unknown> {
        const r = await resolveGarrisonAssault(runId, character.name);
        adoptResult(runId, fight?.hushName ?? "", r);
        return r;
    }

    if (error) {
        return (
            <div className="garrison-report">
                <h2>Assault Unconfirmed</h2>
                <p role="alert">{error}</p>
                {stashed && (
                    <button className="spire-result-btn" onClick={() => { setError(null); setAttempt((n) => n + 1); }}>Retry</button>
                )}
                <button className="spire-result-btn" onClick={backToWarMap}>Back to War Map</button>
            </div>
        );
    }

    if (phase === "fight" && fight?.session) {
        return (
            <MissionArenaFight
                character={character}
                sharedImages={sharedImages}
                runId={fight.runId}
                initialSession={soloPveSessionForArena(fight.session)}
                transport={soloPveArenaTransport}
                onExit={() => { if (report) setPhase("result"); else backToWarMap(); }}
                eventLabel={`Garrison Assault · lapses after ${GARRISON_IDLE_LAPSE_MINUTES} min idle`}
                recordMode="Sector Garrison"
                settleFn={settleGarrison}
                settleOnAnyDone
                renderResult={({ settleState, retry }) => (
                    <div className="battle-ended-overlay">
                        <div className="card battle-ended-card">
                            {settleState === "failed" ? (
                                <>
                                    <h2>Report Failed</h2>
                                    <p>The fight ended, but its report didn&apos;t load. Retry to confirm the score and your condition. Leaving returns you to the War Map.</p>
                                    <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
                                        <button className="start-primary-btn" onClick={retry}>Retry</button>
                                        <button onClick={backToWarMap}>Leave</button>
                                    </div>
                                </>
                            ) : (
                                <>
                                    <h2>Assault Resolved</h2>
                                    <p>Reporting the outcome to the sector war…</p>
                                </>
                            )}
                        </div>
                    </div>
                )}
            />
        );
    }

    if (phase === "result") {
        const copy = garrisonReportCopy(report, fight?.hushName ?? "", earlier);
        return (
            <div className="garrison-report">
                <h2>{copy.title}</h2>
                <p role="status">{copy.detail}</p>
                {copy.note && <p className="garrison-report-note">{copy.note}</p>}
                {report?.ok && (
                    <p className="garrison-score">
                        War score now <b>{report.attackerPoints}</b> : <b>{report.defenderPoints}</b>
                    </p>
                )}
                <button className="spire-result-btn" onClick={backToWarMap}>Back to War Map</button>
            </div>
        );
    }

    return (
        <div style={{ display: "grid", placeItems: "center", minHeight: "40dvh", color: "var(--sj-text-secondary)", textAlign: "center" }}>
            <p>Squaring off against the garrison…</p>
            <p style={{ fontSize: 13, opacity: 0.75 }}>An assault left idle for {GARRISON_IDLE_LAPSE_MINUTES} minutes counts as a retreat.</p>
        </div>
    );
}
