/* Sector stronghold: shared exploration, movement patrols, and the final Anbu raid. */
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { StrongholdExplore } from "./StrongholdExplore";
import { useEmbeddedCombat } from '../../lib/use-embedded-combat';
import { strongholdRequest } from "./stronghold-api";
import { StrongholdDialog } from "./StrongholdDialog";
import { useVillageCampaign, type VillageCampaignState } from '../../lib/use-village-campaign';
import { useWithinWindow } from '../../lib/use-within-window';
import { cacheDynamicImport, lazyWithRetry } from '../../lib/lazyWithRetry';
import { campaignRequest } from '../../lib/village-war-campaign';
import { VillageCampaignPanel } from '../villageWar/VillageCampaignPanel';
import { EspionageStronghold } from '../villageWar/EspionageStronghold';
import { WarGuardStronghold } from '../villageWar/WarGuardStronghold';
import { HUSH_RAID_MIN_LEVEL, isDeathsGateStronghold } from '../../../../shared/sector-stronghold';
import type { SectorWarContestView } from '../../lib/sector-war-engagement';
import {
    startInfiltration,
    reportInfiltration,
    fetchInfiltrationState,
    recoverActiveInfiltration,
    hushInfiltrationAdmissionEnabled,
    hushAvatarForVillage,
    hushDisplayName,
    InfiltrationRequestError,
    type InfilReportResponse,
} from "../../lib/hush-infiltration-api";
import { soloPveArenaTransport, soloPveSessionForArena } from "../../lib/solo-pve-arena-adapter";
import type { SoloPveSession } from "../../lib/solo-pve-api";
import type { BattleHistoryEntry, Character, PlayerRecord, VersionedCharacterCommit } from "../../types/character";
import { useCapabilityMutationAvailability, useLiveCapabilities } from "../../lib/live-capabilities-context";

// Refresh-resume: the live runId persists here while a fight is up, so a
// mid-fight reload can rejoin the server run. Cleared on clean exits and on
// resolution.
const INFIL_RUN_KEY = "hushInfiltration.activeRun";
const accountKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
type Phase = "traverse" | "fight" | "result" | "patrol-result";

// The Arena shell (and its battle stylesheet) is a fight's, not exploration's:
// a quarter of a megabyte the stronghold no longer waits for before it opens.
// It is warmed once the interior is up, so the first patrol still opens at once.
const loadMissionArenaFight = cacheDynamicImport(() => import("../../screens/MissionArenaFight"));
const MissionArenaFight = lazyWithRetry(() => loadMissionArenaFight().then(m => ({ default: m.MissionArenaFight })));
const ARENA_WARMUP_MS = 800;

export function HushVaultRaid({ initialCampaign, ...props }: Parameters<typeof HushVaultRaidLegacy>[0] & {
    /** The World Map's own campaign reading, so entry need not wait on a second one. */
    initialCampaign?: { state: VillageCampaignState; loaded: boolean };
}) {
    const { state, loaded } = useVillageCampaign(props.character.name, props.character.village, initialCampaign);
    const campaignActive = useWithinWindow(state?.campaign.startsAt, state?.campaign.endsAt) && !!state;
    const objective = campaignActive ? state.campaign.strongholds.find(o => o.sector === props.sector) : undefined;
    const objectiveId = objective?.id;
    const campaignWarId = state?.warId;
    const [entered, setEntered] = useState(false);
    const [entryError, setEntryError] = useState('');
    useEffect(() => {
        if (!campaignWarId || !objectiveId) return;
        let active = true;
        // Let a discarded mount cancel before it sends an entry for the same objective.
        queueMicrotask(() => {
            if (!active) return;
            campaignRequest(props.character.name, campaignWarId, 'enter', { objectiveId })
                .then(() => { if (active) setEntered(true); else void campaignRequest(props.character.name, campaignWarId, 'leave', { objectiveId }).catch(() => undefined); })
                .catch(reason => { if (active) setEntryError(reason instanceof Error ? reason.message : 'Could not enter the stronghold.'); });
        });
        return () => { active = false; };
    }, [props.character.name, campaignWarId, objectiveId]);
    if (!loaded) return <p>Checking stronghold orders…</p>;
    if (campaignActive && state?.mission?.kind === 'espionage' && state.mission.status === 'active' && state.mission.sectors[0] === props.sector)
        return <EspionageStronghold {...props} warId={state.warId} mission={state.mission} />;
    const leave = () => {
        if (campaignWarId && objectiveId) void campaignRequest(props.character.name, campaignWarId, 'leave', { objectiveId }).catch(() => undefined);
        props.onExit();
    };
    if (objective && state) return entered ? <VillageCampaignPanel character={props.character} warId={state.warId}
        sector={props.sector} sharedImages={props.sharedImages} onVersionedCharacter={props.onVersionedCharacter} onExit={leave} />
        : <div className='summary-box'><p>{entryError || 'Entering the war stronghold…'}</p><button onClick={leave}>Leave</button></div>;
    if (campaignActive && state && props.targetVillage === props.character.village && !isDeathsGateStronghold(props.sector))
        return <WarGuardStronghold {...props} warId={state.warId} />;
    return <HushVaultRaidLegacy {...props} />;
}
function HushVaultRaidLegacy({
    character,
    sharedImages,
    sector,
    targetVillage,
    onVersionedCharacter,
    onRecordBattle,
    onAttackPlayer,
    onExit,
    sectorContest,
    onOpenSectorContest,
    onFightSectorGarrison,
}: {
    character: Character;
    sharedImages: Record<string, string>;
    sector: number;
    targetVillage: string;
    onVersionedCharacter: VersionedCharacterCommit;
    onRecordBattle?: (entry: BattleHistoryEntry) => void;
    onAttackPlayer: (player: PlayerRecord) => void | Promise<void>;
    onExit: () => void;
    sectorContest?: SectorWarContestView | null;
    onOpenSectorContest?: () => void;
    onFightSectorGarrison?: () => void;
}) {
    const hushMutationAvailability = useCapabilityMutationAvailability("hushInfiltration");
    const { mutationAvailability, viewAvailability } = useLiveCapabilities();
    const actionsAvailable = hushInfiltrationAdmissionEnabled(hushMutationAvailability);
    const raidLevelEligible = (character.level ?? 0) >= HUSH_RAID_MIN_LEVEL;
    const defendingVillage = targetVillage === character.village;
    const recoveryAvailable = viewAvailability('hushInfiltration') === 'available';
    const [phase, setPhase] = useState<Phase>("traverse");
    const [fight, setFight] = useState<{ runId: string; session: SoloPveSession; hushName: string; patrol?: boolean; sector?: number; targetVillage?: string } | null>(null);
    const [report, setReport] = useState<InfilReportResponse | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [starting, setStarting] = useState(false);
    const [startUncertain, setStartUncertain] = useState(false);
    const [resumeError, setResumeError] = useState('');
    const [resumeAttempt, setResumeAttempt] = useState(0);
    const runKey = `${INFIL_RUN_KEY}:${accountKey(character.name)}`;
    const mounted = useRef(false);
    const lifetime = useRef<object | null>(null);
    // Warm the fight while the player explores (not on Save-Data), so a patrol
    // or the Anbu opens without a download. A failed warm-up is the real load's
    // failure too, and that path already recovers through the error boundary.
    useEffect(() => {
        if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
        const timer = window.setTimeout(() => { void loadMissionArenaFight().catch(() => undefined); }, ARENA_WARMUP_MS);
        return () => window.clearTimeout(timer);
    }, []);
    useLayoutEffect(() => {
        const owner = {};
        lifetime.current = owner;
        mounted.current = true;
        return () => { mounted.current = false; lifetime.current = null; };
    }, [runKey, sector]);
    // Boss room: true once the player reaches the Anbu at the vault, opening the
    // Challenge / Retreat confrontation (the fight no longer auto-starts on step).
    const [challenge, setChallenge] = useState(false);
    // The masked, anonymous face of this village's vault defender.
    const hushAvatar = hushAvatarForVillage(fight?.targetVillage ?? targetVillage);
    const hushName = hushDisplayName(targetVillage);
    // Refresh-resume: a stored runId from an interrupted fight is probed once on
    // mount; success jumps straight back into the live fight (the server run
    // lives 45 min). Failure (expired/settled) clears the key and the vault is
    // entered fresh. Note: the run stays bound to ITS sector server-side even if
    // the player reopened a different sector's vault to get here.
    const [resumeRunId, setResumeRunId] = useState<string | null>(() => {
        if (isDeathsGateStronghold(sector)) return null;
        try { return localStorage.getItem(runKey) ?? localStorage.getItem(INFIL_RUN_KEY) ?? ''; } catch { return ''; }
    });
    useEmbeddedCombat(character.name, phase === 'fight' || starting || startUncertain || resumeRunId !== null);
    useEffect(() => {
        if (resumeRunId === null) return;
        if (!recoveryAvailable) return;
        let alive = true;
        const controller = new AbortController();
        const recovery = resumeRunId ? fetchInfiltrationState(resumeRunId, character.name, controller.signal)
            : recoverActiveInfiltration(character.name, sector, controller.signal);
        recovery
            .then(res => {
                if (!alive) return;
                setFight({ runId: res.runId, session: res.session, hushName: res.hush.name, sector: res.sector, targetVillage: res.targetVillage });
                try { localStorage.setItem(runKey, res.runId); localStorage.removeItem(INFIL_RUN_KEY); } catch { /* storage disabled */ }
                setPhase("fight");
                setResumeRunId(null);
            })
            .catch((e: unknown) => {
                if (!alive) return;
                if (e instanceof InfiltrationRequestError && ((e.status === 404 && e.message === 'Run not found or expired.') || e.status === 403)) {
                    try { localStorage.removeItem(runKey); localStorage.removeItem(INFIL_RUN_KEY); } catch { /* storage disabled */ }
                    setResumeRunId(null);
                } else setResumeError(resumeRunId ? 'Your fight is saved. We could not reconnect yet. Retry when your connection returns.' : 'We could not check this stronghold visit. Retry when your connection returns.');
            });
        return () => { alive = false; controller.abort(); };
    }, [resumeRunId, recoveryAvailable, resumeAttempt, runKey, character.name, sector]);

    const startingRef = useRef(false);
    function leaveResolvedRaid() {
        // Retire interior presence immediately when leaving a completed fight/report.
        if (startingRef.current) return;
        startingRef.current = true;
        setStarting(true);
        const owner = lifetime.current;
        const ownsAction = () => mounted.current && lifetime.current === owner;
        void strongholdRequest(character.name, fight?.sector ?? sector, 'leave')
            .then(() => { if (ownsAction()) onExit(); })
            .catch(e => { if (ownsAction()) setError((e as Error).message); })
            .finally(() => { if (ownsAction()) { startingRef.current = false; setStarting(false); } });
    }
    // ── the vault: start the server-auth Anbu fight (fired from the boss-room
    //    Challenge confirm, not on step) ────────────────────────────────────────
    async function enterVault() {
        if (isDeathsGateStronghold(sector)) return;
        if (startingRef.current || phase !== "traverse") return;
        if (defendingVillage) return;
        if (!raidLevelEligible) {
            setError(`Anbu treasury raids require level ${HUSH_RAID_MIN_LEVEL}. You can continue exploring the stronghold.`);
            return;
        }
        if (!hushInfiltrationAdmissionEnabled(mutationAvailability("hushInfiltration"))) {
            setError("Anbu infiltration actions are paused. No raid attempt was started.");
            return;
        }
        startingRef.current = true;
        setStarting(true); setError(null);
        const owner = lifetime.current;
        const ownsAction = () => mounted.current && lifetime.current === owner;
        try {
            const res = await startInfiltration(character.name, sector);
            // An acknowledged server run remains recoverable for its original
            // account even if this view was replaced while the request ran.
            try { localStorage.setItem(runKey, res.runId); } catch { /* storage disabled */ }
            if (!ownsAction()) return;
            setStartUncertain(false);
            setChallenge(false);
            setFight({ runId: res.runId, session: res.session, hushName: res.hush.name });
            setPhase("fight");
        } catch (e) {
            if (!ownsAction()) return;
            const uncertain = !(e instanceof InfiltrationRequestError) || e.status >= 500;
            setStartUncertain(uncertain);
            setError(uncertain
                ? 'The challenge could not be confirmed. Reconnect to recover it before continuing.'
                : String((e as Error)?.message ?? e));
        } finally {
            if (ownsAction()) { startingRef.current = false; setStarting(false); }
        }
    }

    // Report the terminal Solo PvE evidence through the vault economy route and
    // install the authoritative settled character it returns.
    function adoptSettledCharacter(next: Character, version: unknown) {
        if (accountKey(next.name) !== accountKey(character.name) || typeof version !== 'number' || !Number.isFinite(version)) {
            throw new Error('Your result came back for the wrong save. Try again to reconnect.');
        }
        // False also means a newer save is already installed. Keep that newer
        // snapshot and still complete this server-confirmed encounter.
        onVersionedCharacter(next, version);
    }
    async function settleInfiltration(runId: string, _playerName: string, signal?: AbortSignal): Promise<unknown> {
        if (!hushInfiltrationAdmissionEnabled(mutationAvailability("hushInfiltration"))) {
            throw new Error("Saving Anbu results is paused. Keep this run open and try again when live actions return.");
        }
        const owner = lifetime.current;
        const r = await reportInfiltration(runId, character.name, signal);
        if (!mounted.current || lifetime.current !== owner || signal?.aborted) return r;
        if (r.ok && "character" in r && r.character) adoptSettledCharacter(r.character, r._saveVersion);
        try { localStorage.removeItem(runKey); localStorage.removeItem(INFIL_RUN_KEY); } catch { /* storage disabled */ }
        setReport(r);
        setPhase("result");
        return r;
    }

    async function settlePatrol(runId: string, _playerName: string, signal?: AbortSignal): Promise<unknown> {
        if (!hushInfiltrationAdmissionEnabled(mutationAvailability("hushInfiltration"))) {
            throw new Error('Saving Stronghold results is paused. Try again when live actions return.');
        }
        const owner = lifetime.current;
        const result = await strongholdRequest(character.name, sector, 'patrol-report', { runId }, signal);
        if (!mounted.current || lifetime.current !== owner || signal?.aborted) return result;
        if (result.character) adoptSettledCharacter(result.character, result._saveVersion);
        if (result.won) { setFight(null); setPhase('traverse'); }
        else setPhase('patrol-result');
        return result;
    }

    const guardedArenaTransport = useMemo(() => ({
        ...soloPveArenaTransport,
        fetchState: (sessionId: string, playerName: string) => {
            if (viewAvailability("hushInfiltration") !== "available") {
                return Promise.reject(new Error("Anbu recovery status is temporarily unavailable."));
            }
            return soloPveArenaTransport.fetchState(sessionId, playerName);
        },
        submitAction: (...args: Parameters<typeof soloPveArenaTransport.submitAction>) => {
            if (!hushInfiltrationAdmissionEnabled(mutationAvailability("hushInfiltration"))) {
                return Promise.reject(new Error("Anbu combat actions are temporarily paused."));
            }
            return soloPveArenaTransport.submitAction(...args);
        },
    }), [mutationAvailability, viewAvailability]);

    // ── phases ─────────────────────────────────────────────────────────────────
    if (resumeRunId !== null) {
        return (
            <div className="stronghold-recovery" role="status">
                <h2>{resumeRunId ? 'Rejoining your infiltration' : 'Checking your stronghold visit'}</h2>
                <p>{resumeError || (viewAvailability('hushInfiltration') !== 'available' ? 'Fight recovery is temporarily paused. Your fight remains saved.' : resumeRunId ? 'Reconnecting to your saved fight…' : 'Checking for an active raid…')}</p>
                {resumeError && <button onClick={() => { setResumeError(''); setResumeAttempt(value => value + 1); }}>Retry connection</button>}
                <button onClick={onExit}>Back to sector</button>
            </div>
        );
    }

    if (phase === "fight" && fight) {
        // Reuse the normal Arena shell (MissionArenaFight) — the same server-authoritative
        // 1v1 board PvE/missions/story use — instead of the tower rail. The vault fight is
        // a plain server-owned 1v1 Solo PvE session using the shared action/state routes.
        // The raider's loadout is already sealed at startInfiltration. On resolve,
        // settleInfiltration flips
        // this screen to its own `phase === "result"` spoils panel, so the in-fight result
        // card only shows transiently (while the report is in flight) or on report failure.
        return (
            <Suspense fallback={<div className="stronghold-recovery" role="status"><p>Preparing the fight…</p></div>}>
            <MissionArenaFight
                character={character}
                sharedImages={sharedImages}
                runId={fight.runId}
                initialSession={soloPveSessionForArena(fight.session)}
                transport={guardedArenaTransport}
                onExit={() => {
                    // Leaving pre-report abandons the run (the attempt stays
                    // burned — the raid-start mint-cap rule); post-report just
                    // returns to the spoils panel.
                    if (report) setPhase("result"); else leaveResolvedRaid();
                }}
                onRecordBattle={onRecordBattle}
                recordMode={fight.patrol ? (isDeathsGateStronghold(sector) ? "Obsidian Patrol" : "Stronghold Patrol") : "Anbu Vault"}
                enemyAvatarOverride={fight.patrol ? undefined : hushAvatar ?? undefined}
                settleFn={fight.patrol ? settlePatrol : settleInfiltration}
                settleOnAnyDone
                renderResult={({ settleState, retry }) => (
                    <div className="battle-ended-overlay">
                        <div className="card battle-ended-card">
                            {settleState === "failed" ? (
                                <>
                                    <h2>Report Failed</h2>
                                    <p>The fight finished, but its outcome could not be synchronized. Retry to finish reporting it.</p>
                                    <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
                                        <button className="start-primary-btn" onClick={retry}>Retry</button>
                                        <button disabled={starting} onClick={leaveResolvedRaid}>{starting ? 'Leaving…' : 'Leave'}</button>
                                    </div>
                                </>
                            ) : (
                                <>
                                    <h2>{fight.patrol ? 'Patrol resolved' : 'Raid resolved'}</h2>
                                    <p>Saving the outcome…</p>
                                </>
                            )}
                            {error && <p role="alert">{error}</p>}
                        </div>
                    </div>
                )}
            />
            </Suspense>
        );
    }

    if (phase === 'patrol-result') return <div className="stronghold-recovery">
        <h2>Patrol encounter ended</h2>
        <p>The patrol sent you back to the entrance. Any active field order has ended. Recover in the sector before returning.</p>
        {error && <p className="stronghold-error" role="alert">{error}</p>}
        <button disabled={starting} onClick={leaveResolvedRaid}>{starting ? 'Leaving…' : 'Return to sector'}</button>
    </div>;

    if (phase === "result") {
        const won = report?.ok && report.won ? report : null;
        const fresh = won && !("alreadySettled" in won && won.alreadySettled)
            ? (won as Extract<InfilReportResponse, { won: true; alreadySettled: false }>)
            : null;
        return (
            <div style={{ maxWidth: 560, margin: "0 auto", padding: "1.2rem", textAlign: "center" }}>
                <h2 style={{ margin: "0.4rem 0" }}>{won ? "Vault Breached" : "The Anbu Held"}</h2>
                <p style={{ opacity: 0.85 }}>
                    {won
                        ? `You slipped past ${fight?.targetVillage ?? targetVillage}'s defenses and cracked the war vault in Sector ${fight?.sector ?? sector}.`
                        : `${fight?.hushName ?? "The defending Anbu"} repelled your raid on Sector ${fight?.sector ?? sector}. You take no spoils.`}
                </p>
                {fresh && (
                    <div style={{ display: "grid", gap: 8, margin: "1rem auto", maxWidth: 380, textAlign: "left" }}>
                        {fresh.overflowLost > 0 && (
                            <div role="status">
                                You kept {fresh.supplyCaches + fresh.wrCaches - fresh.overflowLost} of {fresh.supplyCaches + fresh.wrCaches} caches.
                                {" "}{fresh.overflowLost} couldn’t fit in your inventory. The haul below includes those losses.
                            </div>
                        )}
                        {fresh.supplyCaches > 0 && (
                            <div style={{ display: "flex", alignItems: "center", gap: 10, background: "rgba(58,65,80,0.35)", border: "1px solid rgba(120,130,150,0.35)", borderRadius: 10, padding: "8px 12px" }}>
                                <img src="/items/war-supply-cache.webp" alt="" style={{ width: 40, height: 40 }} />
                                <div><b>{fresh.supplyCaches}× War Supply Cache</b><div style={{ fontSize: 12, opacity: 0.75 }}>Turn in to your CLAN (2 : 1 clan points)</div></div>
                            </div>
                        )}
                        {fresh.wrCaches > 0 && (
                            <div style={{ display: "flex", alignItems: "center", gap: 10, background: "rgba(58,65,80,0.35)", border: "1px solid rgba(120,130,150,0.35)", borderRadius: 10, padding: "8px 12px" }}>
                                <img src="/items/war-resource-cache.webp" alt="" style={{ width: 40, height: 40 }} />
                                <div><b>{fresh.wrCaches}× War Resource Cache</b><div style={{ fontSize: 12, opacity: 0.75 }}>Turn in to your VILLAGE (1 : 1 merit)</div></div>
                            </div>
                        )}
                        {fresh.supplyCaches === 0 && fresh.wrCaches === 0 && (
                            <div style={{ opacity: 0.8, fontSize: 13 }}>No caches were available from this raid.</div>
                        )}
                        <div style={{ fontSize: 14 }}>+{fresh.ryo.toLocaleString()} ryo</div>
                    </div>
                )}
                {error && <p role="alert">{error}</p>}
                <button className="spire-result-btn" disabled={starting} onClick={leaveResolvedRaid}>{starting ? 'Leaving…' : 'Slip away'}</button>
            </div>
        );
    }

    // traverse
    return (
        <>
            <StrongholdExplore
                sectorContest={sectorContest} onOpenSectorContest={onOpenSectorContest} onFightSectorGarrison={onFightSectorGarrison}
                character={character} sector={sector} targetVillage={targetVillage} sharedImages={sharedImages}
                hushAvatar={hushAvatar} hushName={hushName} blocked={challenge || starting || startUncertain || !actionsAvailable}
                admissionPending={starting || startUncertain} admissionError={error}
                onRetryAdmission={startUncertain && !starting ? () => void enterVault() : undefined}
                onChallenge={() => { if (!isDeathsGateStronghold(sector)) setChallenge(true); }}
                defending={targetVillage === character.village}
                onPatrol={session => {
                    if (startingRef.current || startUncertain) return;
                    setFight({ runId: session.sessionId, session, hushName: session.enemy.name, patrol: true });
                    setPhase('fight');
                }}
                onAttackPlayer={onAttackPlayer}
                onExit={onExit}
            />
            {/* Boss room — the Challenge / Retreat confrontation at the vault. */}
            {challenge && <StrongholdDialog title={defendingVillage ? "Your village’s Anbu" : "Challenge the Anbu"} busy={starting} onClose={() => setChallenge(false)}>
                {hushAvatar && <img className="stronghold-boss-portrait" src={hushAvatar} alt={hushName} />}
                <h3>{hushName}</h3>
                <p>{defendingVillage ? 'This Anbu protects your village’s war reserves. Explore the stronghold and confront rival players. Your own treasury cannot be raided.' : 'The masked operative guards the vault at full strength. Defeat them to raid this sector’s war reserves. Your current health and supplies carry into the fight.'}</p>
                {!defendingVillage && !raidLevelEligible && <p role="status">Anbu treasury raids unlock at level {HUSH_RAID_MIN_LEVEL}. You can continue exploring and fighting patrols or rival players.</p>}
                {error && <p className="stronghold-error" role="alert">{error}</p>}
                <div className="stronghold-dialog-actions">
                    {!defendingVillage && <button className="stronghold-attack" onClick={() => void enterVault()} disabled={starting || !actionsAvailable || !raidLevelEligible}>{starting ? 'Engaging…' : !raidLevelEligible ? `Requires level ${HUSH_RAID_MIN_LEVEL}` : 'Challenge'}</button>}
                    <button onClick={() => setChallenge(false)}>{defendingVillage ? 'Return to stronghold' : 'Retreat'}</button>
                </div>
            </StrongholdDialog>}
        </>
    );
}
