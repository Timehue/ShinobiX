import { BannerRewards } from "../components/BannerRewards";
import { hasPlayerSave } from "../lib/save-version";
import { playerSlug } from "../lib/utils";
import { weeklyBossAttemptMatches, weeklyBossReceiptMatches } from "../lib/weekly-boss-settlement";
import { medallionName } from "../../../shared/model-medallions";
import { WeeklyPracticeRoom } from "../components/WeeklyPracticeRoom";
import type { TowerSession } from "../lib/towers-api";
import { useState, useEffect, useCallback, useRef } from "react";
import { useLiveVitals } from "../lib/idle-vitals-store";
import type { ReactNode } from "react";
// Compact local chrome glyphs shared with the rest of the game.
import { GiOgre, GiTrophy, GiTombstone, GiPadlock, GiCrossedSwords } from "../components/icons/LightweightGameIcons";
const nativePresentationStyle0 = { background: "rgba(15,23,42,0.55)", border: "1px solid rgba(148,163,184,0.35)", borderRadius: 6, padding: "0.55rem 0.75rem", margin: "0.5rem 0", fontSize: "0.84rem", color: "var(--slate-300)" } satisfies import('react').CSSProperties;
const WB_ICON = { verticalAlign: "-0.12em", marginRight: "0.3rem" } as const;
// An interrupted reply can leave an accepted attempt on the server.
const WEEKLY_BOSS_UNREACHABLE = "The Weekly Boss could not be reached. Check your connection and try again.";
import { visiblePoll } from "../lib/poll";
import { isWeeklyBossRoamEnabled, weeklyBossBackoff, weeklyBossRoamState } from "../lib/weekly-boss-roam";
import { serverNow } from "../lib/server-clock";
import { weeklyBossFigure } from "../lib/weekly-boss-art";
import { weeklyBossScoreView } from "../lib/weekly-boss-hp";
import { weeklyBossRewardConfirmed, weeklyBossExpiry, weeklyBossStandings, validWeeklyBossStatus } from "../lib/weekly-boss-reward-presentation";
import type { Character, PlayerRecord, VersionedCharacterCommit } from "../types/character";
import type { CreatorAi } from "../types/creator-ai";
import type { Screen } from "../types/core";
import { CentralDestinationHeader } from "../components/CentralDestinationHeader";
import { GameArtIcon } from "../components/GameArtIcon";
import { WeeklyBossFight } from "./WeeklyBossFight";
import type { SoloPveSession } from "../lib/solo-pve-api";
import {
    useCapabilityMutationAvailability,
    useCapabilityViewAvailability,
    useLiveCapabilities,
} from "../lib/live-capabilities-context";
import { capabilityAdmissionAllowed } from "../lib/live-capability-admission";
import { clearWeeklyBossLaunch, peekWeeklyBossLaunch } from "../lib/weekly-boss-launch";
import { setScreenFightActive } from "../lib/screen-guards";

// ─── Weekly Boss Arena ────────────────────────────────────────────────────────
// Unlimited-health score attack available during its 72h event.
// The server derives each contribution from the terminal sealed session and
// distributes the weekly leaderboard rewards after the spawn expires.
export function WeeklyBossArena({
    character: committedCharacter,
    onVersionedCharacter,
    creatorAis,
    setScreen,
    playerRoster,
    sharedImages = {},
    worldBossTabs,
    onPractice,
    screenGuardKey = "weeklyBoss",
}: {
    character: Character;
    onVersionedCharacter: VersionedCharacterCommit;
    creatorAis: CreatorAi[];
    setPendingAiProfileId?: (id: string) => void;
    setTemporaryStoryAi?: (ai: CreatorAi | null) => void;
    setArenaKey?: (fn: (k: number) => number) => void;
    setScreen: (s: Screen) => void;
    playerRoster: PlayerRecord[];
    sharedImages?: Record<string, string>;
    worldBossTabs?: ReactNode;
    onPractice: (session: TowerSession) => void;
    screenGuardKey?: Screen;
}) {
    const character = useLiveVitals(committedCharacter); // the stamina gate follows idle regen without an App render
    const weeklyBossViewAvailability = useCapabilityViewAvailability();
    const weeklyBossMutationAvailability = useCapabilityMutationAvailability();
    const guardCycleAvailability = useCapabilityViewAvailability("weeklyBossGuardCycle");
    const { mutationAvailability, viewAvailability } = useLiveCapabilities();
    const weeklyBossViewOpen = capabilityAdmissionAllowed(weeklyBossViewAvailability);
    const weeklyBossActionsAvailable = capabilityAdmissionAllowed(weeklyBossMutationAvailability);
    const [bossState, setBossState] = useState<WeeklyBossState | null>(null);
    const [fightEnabled, setFightEnabled] = useState(true);
    const [fightDisabledReason, setFightDisabledReason] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    // `error` belongs to the last action and clears when the next one starts;
    // `loadError` belongs to the status poll and clears on its next success.
    const [error, setError] = useState("");
    const [loadError, setLoadError] = useState(false);
    const statusRequest = useRef(0);
    const [startingFight, setStartingFight] = useState(false);
    const [fight, setFight] = useState<{ runId: string; session: SoloPveSession } | null>(null);
    // "Stand & Fight" on the World Map stages a launch (lib/weekly-boss-launch).
    // Roaming mode has no fight button here, so this is how the roaming boss is
    // fought at all; the player goes back to where they stood when it ends.
    const [launch] = useState(() => peekWeeklyBossLaunch());
    const launchHandledRef = useRef(false);
    const backScreen: Screen = launch?.returnScreen ?? "centralHub";

    // The fight lives in this screen's state, which App's nav lock cannot see.
    // Announce it so the menus cannot walk the player out of a live boss fight.
    useEffect(() => {
        if (screenGuardKey === "weeklyBoss") {
            setScreenFightActive("weeklyBoss", fight !== null);
            return () => setScreenFightActive("weeklyBoss", false);
        }
        setScreenFightActive(screenGuardKey, fight !== null);
        return () => setScreenFightActive(screenGuardKey, false);
    }, [fight, screenGuardKey]);

    const refresh = useCallback(async () => {
        // This return sits before the try/finally below, so it must settle the
        // spinner itself or a closed capability gate leaves "loading" stuck on.
        if (!capabilityAdmissionAllowed(viewAvailability())) { setLoading(false); return; }
        const request = ++statusRequest.current;
        try {
            const r = await fetch("/api/weekly-boss", { method: "GET", signal: AbortSignal.timeout(12_000) });
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const data = await r.json();
            if (statusRequest.current !== request) return;
            if (!validWeeklyBossStatus(data?.boss)) throw new Error("Incomplete boss status.");
            setBossState(data.boss);
            setFightEnabled(data.fightEnabled !== false);
            setFightDisabledReason(typeof data.fightDisabledReason === "string" ? data.fightDisabledReason : null);
            setLoadError(false);
        } catch {
            // The poll retries on its own; the banner says so instead of an HTTP code.
            if (statusRequest.current === request) setLoadError(true);
        } finally {
            if (statusRequest.current === request) setLoading(false);
        }
    }, [viewAvailability]);

    useEffect(() => {
        if (!weeklyBossViewOpen) return;
        return visiblePoll(refresh, 15000, 0.1, { immediate: true });
    }, [refresh, weeklyBossViewOpen]);

    async function launchAuthoritativeFight() {
        if (startingFight) return;
        setError("");
        if (!weeklyBossActionsAvailable || !capabilityAdmissionAllowed(mutationAvailability())) {
            setError("New Weekly Boss fights are paused. Leaderboard status and accepted-fight recovery remain available.");
            return;
        }
        setStartingFight(true);
        try {
            const response = await fetch("/api/weekly-boss", {
                method: "POST",
                signal: AbortSignal.timeout(20_000),
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ kind: "startFight", weekKey: bossState?.weekKey, spawnId: launch?.spawnId ?? bossState?.spawnId }),
            });
            const data = await response.json().catch(() => ({})) as { runId?: string; session?: SoloPveSession; character?: Character; _saveVersion?: number; error?: string };
            if (!response.ok || !weeklyBossAttemptMatches(data, character.name, bossState)) {
                setError(data?.error ?? "The Weekly Boss fight could not be started.");
                return;
            }
            // The attempt and stamina are spent even if a newer save was adopted
            // first and this commit is refused as stale (the coordinator then reads
            // the stored save back), so open the fight that was paid for.
            if (hasPlayerSave(data, character.name)) onVersionedCharacter(data.character, data._saveVersion);
            setFight({ runId: data.runId, session: data.session });
        } catch {
            setError(WEEKLY_BOSS_UNREACHABLE);
        } finally {
            setStartingFight(false);
        }
    }

    async function recoverAuthoritativeFight() {
        if (startingFight) return;
        setError("");
        if (!capabilityAdmissionAllowed(viewAvailability())) {
            setError("Weekly Boss recovery status is temporarily unavailable.");
            return;
        }
        const weekKey = bossState?.weekKey;
        if (!weekKey) {
            setError("Weekly Boss status changed. Refresh and try recovery again.");
            return;
        }
        setStartingFight(true);
        try {
            let response = await fetch(`/api/weekly-boss?recoverFight=1&weekKey=${encodeURIComponent(weekKey)}`, {
                method: "GET",
                signal: AbortSignal.timeout(12_000),
                cache: "no-store",
                headers: { Accept: "application/json" },
            });
            let data = await response.json().catch(() => ({})) as {
                runId?: string;
                session?: SoloPveSession;
                character?: Character;
                _saveVersion?: number;
                code?: string;
                error?: string;
            };

            const discoveredId = data?.runId;
            // A process can fail after persisting a prepared session but before
            // its idempotent attempt/stamina saga reaches ready. Discovery above
            // remains read-only; this separately named mutation may finish only
            // that exact accepted run and is incapable of creating a new one.
            if (response.status === 409
                && data.code === "weekly-boss-recovery-needs-finalization"
                && data.runId) {
                if (!capabilityAdmissionAllowed(mutationAvailability())) {
                    setError("Your interrupted fight was found. Resume it after progress-changing actions reopen.");
                    return;
                }
                response = await fetch("/api/weekly-boss", {
                    method: "POST",
                    signal: AbortSignal.timeout(20_000),
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ kind: "resumeFight", weekKey, runId: data.runId }),
                });
                data = await response.json().catch(() => ({})) as typeof data;
            }

            if (!response.ok || !weeklyBossAttemptMatches(data, character.name, bossState, discoveredId)) {
                setError(data?.error ?? "No interrupted Weekly Boss fight is available.");
                return;
            }
            // Open the recovered fight even if refused as stale (see launchAuthoritativeFight).
            if (hasPlayerSave(data, character.name)) onVersionedCharacter(data.character, data._saveVersion);
            setFight({ runId: data.runId, session: data.session });
        } catch {
            setError(WEEKLY_BOSS_UNREACHABLE);
        } finally {
            setStartingFight(false);
        }
    }

    async function settleAuthoritativeFight(runId: string): Promise<unknown> {
        if (!capabilityAdmissionAllowed(mutationAvailability())) {
            throw new Error("Saving Weekly Boss results is paused. Keep this fight open and try again when live actions return.");
        }
        const response = await fetch("/api/weekly-boss", {
            method: "POST",
            signal: AbortSignal.timeout(9_500),
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ kind: "logFight", runId }),
        });
        const data = await response.json().catch(() => ({})) as { ok?: boolean; code?: string; runId?: string; dealt?: number; boss?: WeeklyBossState; character?: Character; _saveVersion?: number; error?: string };
        // This exact run was refused at the deadline. Retrying cannot add its score.
        if (response.status === 409 && data?.code === "weekly-boss-score-expired" && data.runId === runId) {
            void refresh();
            return { scoreExpired: true };
        }
        if (!response.ok || !weeklyBossReceiptMatches(data, runId, character.name)) throw new Error(data?.error ?? "Your Weekly Boss result is not confirmed yet. Try again to finish saving this attempt.");
        if (data?.boss && validWeeklyBossStatus(data.boss)) {
            // An older poll must not roll back damage already recorded on the server.
            statusRequest.current++;
            setBossState(data.boss);
            setLoadError(false);
        }
        // Logged even if refused as stale; throwing reported a paid fight as failed.
        if (hasPlayerSave(data, character.name)) onVersionedCharacter(data.character, data._saveVersion);
        return data;
    }

    // Act on a staged "Stand & Fight" once the boss state has loaded. A refusal
    // (no attempts left, too little stamina, admitted to the hospital) shows on
    // this screen, whose Back returns to the map. Guarded by a ref so StrictMode's
    // double effect run cannot start two fights.
    useEffect(() => {
        if (!launch || launchHandledRef.current || loading || fight) return;
        launchHandledRef.current = true;
        clearWeeklyBossLaunch(launch);
        // One-shot, ref-guarded start of the fight the player chose on the map.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (bossState?.aiId) void launchAuthoritativeFight();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [launch, loading, fight, bossState]);

    // Leaving a fight returns to where it began: the World Map for the roaming
    // boss (same sector — the map never moved), otherwise this tracker. A
    // knockout goes to the Hospital instead, as every other fight's exit does;
    // `character` is the settled server state by the time the result shows.
    function exitFight() {
        setFight(null);
        if (character.hospitalized) setScreen("hospital");
        else if (launch) setScreen(launch.returnScreen);
        else void refresh();
    }

    if (fight) {
        return (
            <>
                {!weeklyBossActionsAvailable && (
                    <div className="card" role="status" style={{ padding: "0.8rem 1rem", maxWidth: 720, margin: "1rem auto" }}>
                        <strong><GiPadlock style={WB_ICON} />Weekly Boss actions paused.</strong>{" "}
                        This accepted fight stays mounted for inspection and recovery; combat requests resume only after live admission returns.
                    </div>
                )}
                <WeeklyBossFight
                    character={character}
                    sharedImages={sharedImages}
                    runId={fight.runId}
                    initialSession={fight.session}
                    settleFn={settleAuthoritativeFight}
                    onExit={exitFight}
                    exitLabel={character.hospitalized ? "Go to Hospital" : launch?.returnScreen === "worldMap" ? "Return to the World Map" : undefined}
                />
            </>
        );
    }

    // Resolve the picked boss AI so the arena page can show its art.
    // Admins pick the active boss in the Admin → AIs / Weekly Boss panel;
    // each AI's image is uploaded via the AI Creator (`ai:<id>` shared
    // image key) and merged onto the AI's `image` field at load time.
    // Prefer sharedImages directly in case the creatorAis list arrived
    // before the image bulk-load finished hydrating.
    const bossAi = bossState ? creatorAis.find(ai => ai.id === bossState.aiId) : null;
    const bossImage = bossState
        ? (sharedImages[`ai:${bossState.aiId}`] || bossAi?.image || sharedImages[`ai:${bossState.aiId}:body`] || weeklyBossFigure(bossState.aiId) || "/portraits/hollow-warden.webp")
        : "";

    if (!weeklyBossViewOpen) return <div className="card" role="status" style={{ padding: "1.4rem", maxWidth: 720, margin: "1rem auto" }}>Checking Weekly Boss availability…</div>;
    if (loading) return <div className="card" style={{ padding: "1.4rem", maxWidth: 720, margin: "1rem auto" }}>Loading weekly boss…</div>;

    if (!bossState || !bossState.aiId) {
        return (
            <div className="card weekly-boss-screen weekly-boss-screen-empty">
                <CentralDestinationHeader
                    art="/legacy/eras/era-4-world-boss-awakening.webp"
                    eyebrow="The Thousand Gates · World Threat"
                    title="Weekly Boss"
                    subtitle="Track the shared boss, the damage window, your attempts and the reward tiers."
                    icon={<GiOgre />}
                    tone="crimson"
                    statusLabel="Ritual status"
                    statusValue="Dormant"
                    onBack={() => setScreen(backScreen)}
                />
                {worldBossTabs}
                <BannerRewards ids={["fang", "hunt"]} character={character} navigate={setScreen} />
                {/* A failed first read is not "no boss": say so until the poll recovers. */}
                {loadError ? (
                    <div role="status" style={{ color: "#e6c477", margin: "0.8rem 0" }}><GameArtIcon kind="warning" size={16} /> The Weekly Boss status could not be loaded. It will try again automatically.</div>
                ) : (
                    <section className="weekly-boss-empty-state" aria-label="Weekly Boss status">
                        <span aria-hidden="true"><GiTombstone /></span>
                        <div>
                            <p className="weekly-boss-kicker">No active incursion</p>
                            <h2>No boss is active right now.</h2>
                            <p>No boss has been summoned this week. Return when the next world threat is announced.</p>
                        </div>
                    </section>
                )}
            </div>
        );
    }

    const nowMs = serverNow();
    const expiresAt = weeklyBossExpiry(bossState, nowMs);
    const msToDespawn = Math.max(0, expiresAt - nowMs);
    const expired = bossState.rewardsDistributed || msToDespawn <= 0;
    const myKey = playerSlug(character.name);
    const { totalDamage } = weeklyBossScoreView(bossState);
    const { ranked, top25, staffDamage } = weeklyBossStandings(bossState.damageByPlayer ?? {});
    const myRank = ranked.findIndex(([name]) => playerSlug(name) === myKey);
    const myDamage = ranked[myRank]?.[1] ?? 0;
    const myRankDisplay = myRank >= 0 ? myRank + 1 : null;
    const mySummary = bossState.distributionSummary?.find(e => playerSlug(e.name) === myKey);
    const medallion = medallionName(mySummary?.medallionId);
    // The server sends its live per-contributor ryo caps (api/weekly-boss.ts
    // publicWeeklyBossState), so the copy quotes what the payout will apply.
    const rewardCaps = bossState.rewardCaps;
    const mySummaryRyoNote = !mySummary
        ? ""
        : mySummary.ryoCappedAt !== undefined
            ? ` (${mySummary.isMvp ? "MVP, " : ""}capped at ${mySummary.ryoCappedAt.toLocaleString()})`
            : mySummary.isMvp ? " (MVP ×2 ryo)" : "";
    const myRewardConfirmed = weeklyBossRewardConfirmed(bossState, character.name);
    // Server caps the player at 3 arena attempts per boss spawn. Show the
    // counter prominently so the player knows when they're about to burn
    // their last try.
    const WEEKLY_BOSS_MAX_ATTEMPTS = 3;
    const attemptsUsed = bossState.attemptsByPlayer?.[myKey] ?? 0;
    const attemptsLeft = Math.max(0, WEEKLY_BOSS_MAX_ATTEMPTS - attemptsUsed);
    const lockedOut = attemptsLeft <= 0;
    const staminaBlocked = (character.stamina ?? 0) < 20;
    // When local guards or the global mutation freeze block the ordinary
    // button, expose the server's read-only accepted-run probe. The probe cannot
    // turn stale local state into a fresh attempt or stamina debit.
    const acceptedFightRecoveryNeeded = lockedOut || staminaBlocked || !weeklyBossActionsAvailable || expired;
    const contributionDisabled = !fightEnabled;
    const contributionDisabledCopy = fightDisabledReason === "weekly_boss_server_authority_required"
        ? "Weekly Boss fights are paused for now. You can still check the leaderboard here, or switch to the Roaming Boss tab above."
        : "Weekly Boss contribution is currently disabled.";

    // hh:mm:ss countdown to despawn. Re-renders every interval via the
    // existing refresh() poll (15s); even between polls the countdown
    // calc above re-evaluates whenever React re-renders for any reason.
    const hours = Math.floor(msToDespawn / 3_600_000);
    const minutes = Math.floor((msToDespawn % 3_600_000) / 60_000);
    const seconds = Math.floor((msToDespawn % 60_000) / 1000);
    const countdown = expired
        ? "Despawned"
        : `${hours}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;

    // Roaming mode (weeklyBossRoam.v1): the boss is fought by finding it on the
    // world map, so this screen becomes a TRACKER — where it's roaming + the
    // leaderboard + your attempts — rather than a menu fight-launcher. Flag off →
    // this screen behaves exactly as before.
    const roaming = isWeeklyBossRoamEnabled();
    const roam = roaming && !expired ? weeklyBossRoamState(bossState, nowMs) : null;
    const practiceEnabled = weeklyBossActionsAvailable && !!roam?.active && !startingFight && fightEnabled;
    const backoff = weeklyBossBackoff(bossState, character.name, character.wandererCooldowns, nowMs);

    return (
        <div className="card weekly-boss-screen">
            <CentralDestinationHeader
                art="/legacy/eras/era-4-world-boss-awakening.webp"
                eyebrow="The Thousand Gates · World Threat"
                title="Weekly Boss"
                subtitle={`Incursion ${bossState.weekKey} · every verified strike advances the shared leaderboard.`}
                icon={<GiOgre />}
                tone="crimson"
                statusLabel={expired ? "Incursion" : "Time remaining"}
                statusValue={countdown}
                onBack={() => setScreen(backScreen)}
            />
            {worldBossTabs}
            {loadError && <div role="status" style={{ color: "#e6c477", marginBottom: "0.5rem" }}><GameArtIcon kind="warning" size={16} /> The Weekly Boss status could not be refreshed. It will try again automatically.</div>}
            {error && <div role="alert" style={{ color: "var(--red-400)", marginBottom: "0.5rem" }}><GameArtIcon kind="warning" size={16} /> {error}</div>}
            {guardCycleAvailability !== "available" && (
                <div role="status" style={nativePresentationStyle0}>
                    <GiPadlock style={WB_ICON} />{guardCycleAvailability === "unknown" ? "Guard-cycle status is being checked. The core Weekly Boss fight remains available." : "The Weekly Boss guard cycle is temporarily disabled. The core fight remains available."}
                </div>
            )}
            <div style={{ background: "#1a1a2e", border: "1px solid var(--red-400)", borderRadius: 8, padding: "0.8rem", margin: "0.8rem 0" }}>
                <div style={{ display: "flex", gap: 12, alignItems: "stretch" }}>
                    {bossImage && (
                        <div style={{ flex: "0 0 96px", width: 96, height: 96, background: "#0a0a1a", border: "1px solid rgba(248,113,113,0.5)", borderRadius: 6, overflow: "hidden" }}>
                            <img
                                src={bossImage}
                                alt={bossState.bossName ?? "Weekly Boss"}
                                style={{ width: "100%", height: "100%", objectFit: "contain" }}
                                onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                            />
                        </div>
                    )}
                    <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                            <strong style={{ color: "var(--red-400)", fontSize: "1.05rem" }}>{bossState.bossName ?? bossAi?.name ?? "Weekly Boss"}</strong>
                            <span style={{ fontFamily: "monospace", color: expired ? "var(--text-dim)" : "var(--gold)" }}>
                                {expired ? <><GiTombstone style={WB_ICON} />Despawned</> : <><GameArtIcon kind="mission" size={15} /> {countdown}</>}
                            </span>
                        </div>
                        <p style={{ margin: "0 0 6px", fontWeight: 700 }}>∞ Unlimited health</p>
                        <p className="hint" style={{ margin: 0, fontSize: "0.78rem" }}>
                            Total damage: {totalDamage.toLocaleString()}. Every hit adds to the leaderboard.
                            The boss remains active until its event timer ends. Each player has 3 attempts per spawn.
                        </p>
                    </div>
                </div>
            </div>
            {roaming && roam?.active && (
                <div style={{ background: "rgba(236,91,56,0.12)", border: "1px solid rgba(236,91,56,0.5)", borderRadius: 6, padding: "0.55rem 0.75rem", margin: "0 0 0.5rem", fontSize: "0.85rem" }}>
                    <GameArtIcon kind="biomeShadow" size={17} /> Now rampaging in <strong>Sector {roam.currentSector}</strong> · moves on in ~{Math.max(1, Math.ceil(roam.nextHopInMs / 60000))}m.
                    <span style={{ color: "var(--text-dim)" }}> {backoff ?? "Find it there on the World Map to challenge it."}</span>
                </div>
            )}
            <WeeklyPracticeRoom key={JSON.stringify([bossState.spawnId, character.name, practiceEnabled])} spawnId={bossState.spawnId} aiId={bossState.aiId}
                player={character.name} enabled={practiceEnabled}
                onEnter={onPractice} />
            <p>
                Your damage: <strong style={{ color: "var(--gold)" }}>{myDamage.toLocaleString()}</strong>
                {myRankDisplay !== null && (
                    <span style={{ color: "var(--text-dim)", marginLeft: "0.5rem" }}>· Rank #{myRankDisplay}</span>
                )}
                <span style={{ color: lockedOut ? "var(--red-400)" : "var(--text-dim)", marginLeft: "0.5rem" }}>
                    · Attempts: <strong>{attemptsUsed}/{WEEKLY_BOSS_MAX_ATTEMPTS}</strong>
                </span>
            </p>
            <div style={{ background: "rgba(15,23,42,0.5)", border: "1px solid rgba(230, 196, 119, 0.25)", borderRadius: 6, padding: "0.5rem 0.7rem", margin: "0.4rem 0", fontSize: "0.82rem" }}>
                <div><GiTrophy style={WB_ICON} /><strong>Rewards at despawn</strong></div>
                <div>· Top 10 by damage → <strong style={{ color: "var(--gold)" }}>1 Weekly Boss Core</strong> each</div>
                <div>· Top 25 by damage → <strong style={{ color: "var(--blue-400)" }}>1 Dungeon Key</strong> each</div>
                <div>
                    · Every contributor → a ryo share by damage
                    {rewardCaps ? <>, up to <strong>{rewardCaps.playerRyo.toLocaleString()}</strong> ryo</> : null}
                    {" "}+ 10 stat points (MVP = top 1 gets <strong>×2</strong>
                    {rewardCaps ? <>, up to <strong>{rewardCaps.mvpRyo.toLocaleString()}</strong></> : null})
                </div>
                <div>· Every contributor → a 5% chance of an <strong style={{ color: "var(--gold)" }}>upgrade gear piece</strong>, a weapon or armor a little stronger than your tier</div>
                <div style={{ marginTop: 4, color: "var(--text-dim)" }}>
                    {roaming
                        ? "Find the boss roaming the World Map and challenge it where it stands. Each fight adds your damage to the leaderboard. "
                        : "Each attack launches a damage challenge against an unlimited-health boss. All damage you deal is added to the leaderboard. "}
                    <strong>3 attempts per spawn.</strong>
                </div>
            </div>
            <BannerRewards ids={["fang", "hunt"]} character={character} navigate={setScreen} />
            {contributionDisabled && (
                <div style={nativePresentationStyle0}>
                    <GiPadlock style={WB_ICON} />{contributionDisabledCopy}
                </div>
            )}
            {!weeklyBossActionsAvailable && (
                <div role="status" style={nativePresentationStyle0}>
                    <GiPadlock style={WB_ICON} />New fights are paused. Leaderboard and attempt status remain readable.
                </div>
            )}
            {/* Roaming mode has no fight button on this screen, so a fight a reload
                interrupted would otherwise be reachable only by finding the boss
                on the map again. The probe is read-only and resumes, never starts. */}
            {(!expired || attemptsUsed > 0) && (roaming || acceptedFightRecoveryNeeded) && (
                <button
                    type="button"
                    disabled={startingFight || !weeklyBossViewOpen}
                    style={{ width: "100%", padding: "0.65rem", opacity: weeklyBossViewOpen ? 1 : 0.6 }}
                    onClick={() => { void recoverAuthoritativeFight(); }}
                >
                    {startingFight ? "Checking for interrupted fight…" : expired ? "Check for an interrupted result" : "Check for interrupted fight"}
                </button>
            )}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem", marginTop: "0.6rem" }}>
                {roaming ? (
                    <button
                        disabled={expired || lockedOut || contributionDisabled}
                        style={{ padding: "0.8rem", background: expired || lockedOut || contributionDisabled ? "#333" : "#6b271e", borderColor: "var(--red-400)", fontWeight: 700, opacity: expired || lockedOut || contributionDisabled ? 0.6 : 1 }}
                        onClick={() => setScreen("worldMap")}
                    >
                        {expired
                            ? <><GiTombstone style={WB_ICON} />Despawned</>
                            : contributionDisabled
                                ? <><GiPadlock style={WB_ICON} />Contribution paused</>
                            : lockedOut
                                ? <><GiPadlock style={WB_ICON} />No attempts left</>
                                : <><GiCrossedSwords style={WB_ICON} />Hunt it on the World Map</>}
                    </button>
                ) : (
                    <button
                        disabled={startingFight || !weeklyBossActionsAvailable || expired || lockedOut || contributionDisabled || staminaBlocked}
                        style={{
                            padding: "0.8rem",
                            background: expired || lockedOut || contributionDisabled ? "#333" : "#6b271e",
                            borderColor: "var(--red-400)",
                            fontWeight: 700,
                            opacity: expired || lockedOut || contributionDisabled || !weeklyBossActionsAvailable ? 0.6 : 1,
                        }}
                        onClick={() => { void launchAuthoritativeFight(); }}
                    >
                        {expired
                            ? <><GiTombstone style={WB_ICON} />Despawned</>
                            : !weeklyBossActionsAvailable
                                ? <><GiPadlock style={WB_ICON} />Fight paused</>
                            : contributionDisabled
                                ? <><GiPadlock style={WB_ICON} />Contribution paused</>
                            : lockedOut
                                ? <><GiPadlock style={WB_ICON} />No attempts left</>
                                : <><GiCrossedSwords style={WB_ICON} />Fight boss ({attemptsLeft} left · 20 stamina)</>}
                    </button>
                )}
                <button className="back-btn" onClick={() => setScreen(backScreen)}>× Back</button>
            </div>
            <h3 style={{ marginTop: "1.2rem" }}>Top 25 Contributors</h3>
            <div style={{ display: "grid", gap: 4 }}>
                {top25.length === 0 && <em style={{ color: "var(--text-muted)" }}>No ranked damage yet.</em>}
                {top25.map(([name, dmg], i) => {
                    const player = playerRoster.find(p => playerSlug(p.name) === playerSlug(name));
                    // Tier coloring: MVP gold (rank 1), top-10 core tier (ranks 2-10),
                    // top-25 key tier (ranks 11-25). Self gets a subtle outline.
                    const isMvp = i === 0;
                    const inCoreTier = i < 10;
                    const inKeyTier = i < 25;
                    const isMe = playerSlug(name) === myKey;
                    const bg = isMvp
                        ? "rgba(230, 196, 119, 0.18)"
                        : inCoreTier
                            ? "rgba(230, 196, 119, 0.07)"
                            : inKeyTier
                                ? "rgba(96,165,250,0.07)"
                                : "transparent";
                    const tierLabel = isMvp
                        ? "MVP · core + key"
                        : inCoreTier
                            ? "core + key"
                            : inKeyTier
                                ? "key"
                                : "";
                    return (
                        <div
                            key={name}
                            style={{
                                display: "grid",
                                gridTemplateColumns: "auto 1fr auto auto",
                                gap: 8,
                                padding: "0.3rem 0.55rem",
                                background: bg,
                                outline: isMe ? "1px solid rgba(74,222,128,0.45)" : undefined,
                                borderRadius: 4,
                                alignItems: "center",
                            }}
                        >
                            <span style={{ color: "var(--text-dim)", fontSize: "0.85rem" }}>#{i + 1}</span>
                            <span>{player?.name ?? name} {player?.village ? <span style={{ color: "var(--text-dim)", fontSize: "0.78rem" }}>· {player.village}</span> : null}</span>
                            <small style={{ color: "var(--slate-300)", fontSize: "0.72rem" }}>{tierLabel}</small>
                            <strong>{(dmg as number).toLocaleString()}</strong>
                        </div>
                    );
                })}
                {staffDamage > 0 && <small>Staff damage {staffDamage.toLocaleString()} · Unranked</small>}
            </div>
            {expired && mySummary && (
                <div style={{ background: "rgba(15,118,110,0.18)", border: "1px solid rgba(74,222,128,0.4)", borderRadius: 6, padding: "0.6rem 0.8rem", margin: "0.8rem 0 0.4rem", fontSize: "0.85rem" }}>
                    <strong style={{ color: "var(--green-400)" }}>{myRewardConfirmed ? "✓ Weekly reward delivery confirmed." : "Reward delivery pending."}</strong> {myRewardConfirmed ? "Weekly reward allocation:" : "Scheduled reward:"}
                    <ul style={{ margin: "4px 0 0 18px" }}>
                        <li>+{mySummary.ryo.toLocaleString()} ryo · +10 stat points{mySummaryRyoNote}</li>
                        {mySummary.gotCore && <li>+1 Weekly Boss Core (top 10)</li>}
                        {mySummary.gotKey && <li>+1 Dungeon Key (top 25)</li>}
                        {medallion && <li>+1 {medallion} · Use in Make Model</li>}
                        {myRewardConfirmed && <li>Check Inventory for any additional item drops. Weekly Boss rewards are paid once per week.</li>}
                    </ul>
                </div>
            )}
            {expired && !mySummary && myDamage > 0 && (
                <p style={{ color: "var(--text-dim)", marginTop: "0.8rem", fontSize: "0.85rem" }}>
                    {myRewardConfirmed ? "Your weekly reward delivery is confirmed. Refresh to see your updated totals." : "Your reward delivery is not confirmed yet. This page will keep checking."}
                </p>
            )}
        </div>
    );
}

type WeeklyBossRewardEntry = {
    name: string;
    damage: number;
    rank: number;
    ryo: number;
    xp: number;
    gotCore: boolean;
    gotKey: boolean;
    /** Sealed by the server with the summary; absent on payouts made before gear drops. */
    gotGear?: boolean;
    medallionId?: string;
    /** The per-contributor cap that clipped `ryo`; absent when the share was under it. */
    ryoCappedAt?: number;
    isMvp: boolean;
};

type WeeklyBossState = {
    spawnId?: string;
    weekKey: string;
    aiId: string;
    bossName?: string;
    healthMode?: "unlimited";
    hpMax: number | null;
    /** Legacy API fields are null for unlimited health. */
    hpRemaining: number | null;
    /** Legacy compatibility only; weekly bosses no longer break. */
    broken?: boolean;
    scaleFactor?: number;
    damageByPlayer: Record<string, number>;
    attemptsByPlayer?: Record<string, number>;
    startedAt: number;
    expiresAt?: number;
    rewardsDistributed?: boolean;
    creditedPlayers?: string[];
    distributedAt?: number;
    distributionSummary?: WeeklyBossRewardEntry[];
    /** The server's live per-contributor ryo caps (absent from an older server). */
    rewardCaps?: { playerRyo: number; mvpRyo: number };
    // Legacy fields — kept for type-compat with pre-despawn state shapes.
    lastKillRewardedAt?: number;
    killRewardedTo?: string[];
};
