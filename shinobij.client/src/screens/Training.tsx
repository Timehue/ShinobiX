import { jutsuArtSrc } from "../lib/jutsu-art";
import { JutsuImage } from "../components/JutsuImage";
import { ScreenHint } from "../components/ScreenHint";
import { GameLettering } from "../components/GameLettering";
import { playerLensDiscipline } from "../lib/player-lens-discipline";
import { trainingRecommendation } from "../lib/training-recommendation";
import { getAllJutsus } from "../lib/jutsu-loadout";
/**
 * Training screens — stat training (Training), jutsu seal/paid training
 * (JutsuSealPanel, JutsuTrainingHall) and the previewSealCost helper.
 * Prop-driven, extracted verbatim from App.tsx with no behavior change
 * (training timers, costs, durations, XP/stat formulas unchanged).
 */
import type React from "react";
import { requestJutsuSpeedup } from "../lib/jutsu-speedup";
import { jutsuHighRyoTrainingCost as highRyoCost, jutsuRyoFinishCost, jutsuRyoTrainingCost as jutsuTrainingCost, jutsuRyoTrainingDuration } from "../../../shared/jutsu-lesson";
import { observeServerDeadline, serverNow } from "../lib/server-clock";
import { useState, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useLiveVitals } from "../lib/idle-vitals-store";
import "../styles/training-skin.css";
import "../styles/hub-screens-skin.css";
import "../styles/jutsu-training-skin.css";
import "../styles/jutsu-frames.css";
import { gameConfirm } from "../components/GameAlert";
import { JutsuDropdownList } from "../components/JutsuDropdownList";
import { JutsuEffectCards } from "../components/JutsuEffectCards";
import { BackToVillageButton } from "../components/BackToVillageButton";
import { Modal } from "../components/ui/Modal";
import { GameArtIcon } from "../components/GameArtIcon";
// Compact local stat and duration glyphs shared with the rest of the game.
import { GiFastForwardButton } from "../components/icons/LightweightGameIcons";
import { getJutsuMastery, jutsuXpNeeded, jutsuResourceDisplay } from "../lib/jutsu-scaling";
import { battlePower } from "../lib/battle-jutsu-display";
import { jutsuRyoTrainCap } from "../lib/jutsu-training-queue";
import { describeJutsuEffects, jutsuDetailDescription, jutsuDisplayAtLevel, jutsuTargetingLabel } from "../lib/jutsu-effects";
import { getJutsuTrainingSpeedBonus, getTrainingXpBonus } from "../lib/village-upgrades";
import { formatStatName, earnedStatPoints, levelForEarned } from "../lib/stats";
import { canEquipElementJutsu, getCharacterBloodlines } from "../lib/bloodline";
import { bloodlineNamesByJutsuId, hasBloodlineMarker } from "../lib/bloodline-marker";
import { getActiveAuraSphereBonuses } from "../lib/aura-sphere";
import { getCharacterElements } from "../lib/elements";
import { useVillageWarMorale } from "../lib/war-debuff";
import { normalizeOnboardingStep } from "../lib/onboarding-step";
import { mutateJutsuRyoTraining } from "../lib/jutsu-ryo-api";
import { friendlyJutsuTrainingError, jutsuHallNoticeTitle, trainingResponseError, type JutsuHallNotice } from "../lib/training-feedback";
import { requireServerSettlement } from "../lib/server-settlement-gate";
import { AMBIGUOUS_ACTION_MESSAGE } from "../lib/ambiguous-action";
import { JUTSU_TRAINING_CAP, SEAL_SPEEDUP_MINUTES_PER_SEAL, jutsuLevelCapForLevel, statCapForLevel } from "../constants/game";
import { masteryBonus, masteryHasCapstone } from "../lib/profession-mastery";

import { previewTrainingGain, trainingTiersFor } from "../lib/training-config";
import { sharedProgressionDials } from "../lib/progression-dials";
import { loadBoostEvent } from "../lib/boost-event-state";
import { BOOST_MAX_MULTIPLIER, boostMultiplierAt } from "../../../shared/boost-event";
import type { Character, VersionedCharacterCommit } from "../types/character";
import type { Jutsu, JutsuMastery, Stats, SavedBloodline, ActiveTraining, ActiveJutsuTraining } from "../types/combat";

// "2h 14m 03s" / "14m 03s" countdown for the Active Training box.
// A training prompt can outlive its screen, lesson or player.
function useLessonConfirm(player: string, token?: string, endsAt?: number, queuedToken?: string) {
    const prompt = useRef<AbortController | null>(null);
    useLayoutEffect(() => () => {
        prompt.current?.abort();
        prompt.current = null;
    }, [player, token, endsAt, queuedToken]);

    return async (message: string) => {
        if (prompt.current) return false;
        const controller = new AbortController();
        prompt.current = controller;
        try {
            return await gameConfirm(message, { signal: controller.signal }) && !controller.signal.aborted;
        } finally {
            if (prompt.current === controller) prompt.current = null;
        }
    };
}

function formatTrainingRemaining(ms: number): string {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return `${h > 0 ? `${h}h ` : ""}${h > 0 ? m.toString().padStart(2, "0") : m}m ${s.toString().padStart(2, "0")}s`;
}

export function Training({ character: committedCharacter, savedBloodlines = [], onVersionedCharacter, activeTraining, setActiveTraining, onBack, tip }: {
    character: Character;
    savedBloodlines?: SavedBloodline[];
    onVersionedCharacter: VersionedCharacterCommit;
    activeTraining: ActiveTraining | null;
    setActiveTraining: (training: ActiveTraining | null) => void;
    onBack: () => void;
    tip?: React.ReactNode;
}) {
    const character = useLiveVitals(committedCharacter); // idle regen ticks arrive here, not through an App render
    const confirmLesson = useLessonConfirm(character.name, activeTraining?.token, activeTraining?.endsAt);
    const recommendation = trainingRecommendation(character, savedBloodlines);
    const [chosenStat, setSelectedStat] = useState<keyof Stats | null>(null);
    const selectedStat = chosenStat ?? recommendation.stat;
    const currentStatCap = statCapForLevel(character.level);
    const [timerPickerOpen, setTimerPickerOpen] = useState(false);
    const timerOpenerRef = useRef<HTMLButtonElement | null>(null);
    const [trainingBusy, setTrainingBusy] = useState(false);
    const [trainingNotice, setTrainingNotice] = useState<string | null>(null);
    const trainingBusyRef = useRef(false);
    // Live 1s tick so the Active Training box shows a real countdown (not a static
    // end-time) and the Collect button unlocks the moment training is ready. It
    // only runs while a session exists; nothing else on this screen reads `now`.
    const [now, setNow] = useState(() => serverNow());
    const hasActiveTraining = !!activeTraining;
    useEffect(() => {
        if (!hasActiveTraining) return;
        const tick = () => setNow(serverNow());
        // Refresh right away so a session started after a long idle stretch does
        // not count down from the stale mount-time clock until the first tick.
        const first = setTimeout(tick, 0);
        const id = setInterval(tick, 1000);
        return () => { clearTimeout(first); clearInterval(id); };
    }, [hasActiveTraining]);
    const STAT_LABELS: Record<string, { label: string; icon: React.ReactNode }> = {
        strength:         { label: "Strength",      icon: <GameArtIcon kind="attack" size={18} /> },
        speed:            { label: "Speed",          icon: <GameArtIcon kind="speed" size={18} /> },
        intelligence:     { label: "Intelligence",   icon: <GameArtIcon kind="elementLightning" size={18} /> },
        willpower:        { label: "Willpower",      icon: <GameArtIcon kind="roleSage" size={18} /> },
        ninjutsuOffense:  { label: "Ninjutsu Off.",  icon: <GameArtIcon kind="elementFire" size={18} /> },
        ninjutsuDefense:  { label: "Ninjutsu Def.",  icon: <GameArtIcon kind="elementWater" size={18} /> },
        taijutsuOffense:  { label: "Taijutsu Off.",  icon: <GameArtIcon kind="attack" size={18} /> },
        taijutsuDefense:  { label: "Taijutsu Def.",  icon: <GameArtIcon kind="roleDefender" size={18} /> },
        genjutsuOffense:  { label: "Genjutsu Off.",  icon: <GameArtIcon kind="biomeShadow" size={18} /> },
        genjutsuDefense:  { label: "Genjutsu Def.",  icon: <GameArtIcon kind="roleSage" size={18} /> },
        bukijutsuOffense: { label: "Bukijutsu Off.", icon: <GameArtIcon kind="attack" size={18} /> },
        bukijutsuDefense: { label: "Bukijutsu Def.", icon: <GameArtIcon kind="roleDefender" size={18} /> },
    };
    const statGroups = [
        { title: "General", description: "Core stats used across combat and progression.", stats: ["strength", "speed", "intelligence", "willpower"] as (keyof Stats)[] },
        { title: "Offense", description: "Damage scaling by jutsu style.", stats: ["ninjutsuOffense", "taijutsuOffense", "genjutsuOffense", "bukijutsuOffense"] as (keyof Stats)[] },
        { title: "Defense", description: "Damage resistance by incoming style.", stats: ["ninjutsuDefense", "taijutsuDefense", "genjutsuDefense", "bukijutsuDefense"] as (keyof Stats)[] },
    ];
    // Timer tiers come from lib/training-config (per-hour rates + XP trickle +
    // stamina): the table the server's TRAINING_RATE_TABLE dial says is live,
    // as published on the game-state frame.
    const progressionDials = sharedProgressionDials();
    const timers = trainingTiersFor(progressionDials.trainingRateTable);
    const trainingXpBonus = getTrainingXpBonus(character);
    // The level the earned-points ledger supports, ignoring exam holds — this is
    // what the server feeds the rookie multiplier, so the preview must use it too.
    const ledgerLevel = levelForEarned(earnedStatPoints(character));
    // A won Hidden Training Grounds objective multiplies in next to the event
    // boost, capped like api/training/start.ts combineBoosts. 1 on any failure.
    const [clanBoost, setClanBoost] = useState(1);
    useEffect(() => {
        if (!character.clan) return;
        let on = true;
        fetch("/api/clan/objective", { cache: "no-store" }).then(r => r.ok ? r.json() : null).then(d => {
            const b = d?.view?.boost;
            if (on && b?.kind === "training" && b.until > serverNow()) setClanBoost(Math.max(1, Number(b.mult) || 1));
        }).catch(() => undefined);
        return () => { on = false; };
    }, [character.clan]);
    const trainingEventBoost = Math.min(BOOST_MAX_MULTIPLIER, Math.max(1, boostMultiplierAt(loadBoostEvent(), "training", serverNow())) * clanBoost);
    // War morale scales the seal too (rallying ×1.1, Ashfall ×0.95).
    const warMorale = useVillageWarMorale(character.village);
    const showAcademyTrainingHint = normalizeOnboardingStep(character.onboardingStep) === "training" && !activeTraining;
    const selectedStatLabel = STAT_LABELS[selectedStat]?.label ?? formatStatName(selectedStat);
    // Two-axis training: the server seals the reward, debits stamina, persists
    // the active session, and later credits the stored character on redemption.
    async function startTraining(timer: typeof timers[number]) {
        if (trainingBusyRef.current) return;
        if (activeTraining) return alert("You are already training.");
        if (character.stamina < timer.staminaCost) return alert("Not enough stamina.");
        trainingBusyRef.current = true;
        setTrainingBusy(true);
        setTrainingNotice(null);
        try {
            const res = await fetch('/api/training/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ playerName: character.name, stat: selectedStat, tierId: timer.id }) });
            const data = await res.json().catch(() => ({})) as { token?: string; character?: Character; activeTraining?: ActiveTraining; academyStatPoints?: number; _saveVersion?: number; error?: string };
            if (!res.ok || !data?.token || !data?.character || !data?.activeTraining) return alert(trainingResponseError(res.status, data?.error, 'Training could not be started.'));
            // Started even if a newer save was adopted first and this commit is
            // refused as stale, so this is no "unconfirmed" action. The coordinator
            // then reads the stored save back, which installs this session; the
            // setter would force an immediate save of the older local copy ahead
            // of that read, so only an accepted commit sets the session here.
            if (onVersionedCharacter(data.character, data._saveVersion)) setActiveTraining(data.activeTraining as ActiveTraining);
            setTimerPickerOpen(false);
            const academyStatPoints = Math.max(0, Math.floor(Number(data.academyStatPoints) || 0));
            setTrainingNotice(academyStatPoints > 0
                ? `Level 2 reached! The Academy granted +${academyStatPoints} bonus stat points. ${data.activeTraining.label} started; you can keep playing while it runs.`
                : `${data.activeTraining.label} started. You can keep playing while it runs.`);
        } catch {
            alert(AMBIGUOUS_ACTION_MESSAGE);
        } finally {
            trainingBusyRef.current = false;
            setTrainingBusy(false);
        }
    }
    // Cancel an in-progress stat training and bank the prorated reward (server
    // consumes the token and credits the prorated grant. Stamina is not refunded.
    async function cancelTraining() {
        if (trainingBusyRef.current) return;
        if (!activeTraining) return;
        trainingBusyRef.current = true;
        setTrainingBusy(true);
        const totalMs = activeTraining.durationMs ?? timers.find((t) => activeTraining.label.startsWith(t.label))?.ms ?? 0;
        const remaining = Math.max(0, activeTraining.endsAt - serverNow());
        const progress = totalMs > 0 ? Math.min(1, Math.max(0, 1 - remaining / totalMs)) : 1;
        const proratedGain = Math.floor(activeTraining.statGain * progress);
        try {
            if (!(await confirmLesson(`Cancel ${activeTraining.label}? You'll keep ${Math.round(progress * 100)}% of the progress (+${proratedGain} ${formatStatName(activeTraining.stat)}). Stamina already spent is not refunded.`))) return;
            const res = await fetch('/api/training/complete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ playerName: character.name, token: activeTraining.token, legacy: !activeTraining.token, cancel: true }) });
            const data = await res.json().catch(() => ({})) as { granted?: boolean; character?: Character; activeTraining?: ActiveTraining | null; _saveVersion?: number; applied?: number; overflow?: number; error?: string };
            if (!res.ok || !data?.granted || !data?.character) return alert(trainingResponseError(res.status, data?.error, 'Training could not be cancelled.'));
            // Banked even if refused as stale (see startTraining).
            if (onVersionedCharacter(data.character, data._saveVersion)) setActiveTraining(data.activeTraining ?? null);
            const applied = Math.max(0, Math.floor(Number(data.applied) || 0));
            const overflow = Math.max(0, Math.floor(Number(data.overflow) || 0));
            const pooled = overflow > 0 ? ` +${overflow} to your unspent pool.` : "";
            setTrainingNotice(`Training cancelled. ${applied > 0 ? `+${applied} ${formatStatName(activeTraining.stat)} banked.` : "Not enough progress to bank a stat point."}${pooled} Stamina spent was not refunded.`);
        } catch {
            alert(AMBIGUOUS_ACTION_MESSAGE);
        } finally {
            trainingBusyRef.current = false;
            setTrainingBusy(false);
        }
    }
    // Collect a finished training. Token sessions are credited server-side;
    // tokenless sessions are retained only for pre-migration save compatibility.
    async function completeTraining() {
        if (trainingBusyRef.current) return;
        if (!activeTraining) return;
        if (serverNow() < activeTraining.endsAt) return alert(`Training still has ${Math.ceil((activeTraining.endsAt - serverNow()) / 1000)} seconds left.`);
        trainingBusyRef.current = true;
        setTrainingBusy(true);
        try {
            const res = await fetch('/api/training/complete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ playerName: character.name, token: activeTraining.token, legacy: !activeTraining.token }) });
            const data = await res.json().catch(() => ({})) as { granted?: boolean; alreadyGranted?: boolean; character?: Character; activeTraining?: ActiveTraining | null; _saveVersion?: number; applied?: number; overflow?: number; cap?: number; error?: string };
            if (!res.ok || !data?.granted || !data?.character) return alert(trainingResponseError(res.status, data?.error, 'Training could not be collected.'));
            // Collected even if refused as stale (see startTraining).
            if (onVersionedCharacter(data.character, data._saveVersion)) setActiveTraining(data.activeTraining ?? null);
            // A retry after a lost reply finds the session already collected, and
            // the replay carries no applied/cap figures to report.
            if (data.alreadyGranted) {
                setTrainingNotice(`${activeTraining.label} was already collected. Your stats are up to date.`);
                return;
            }
            const applied = Math.max(0, Math.floor(Number(data.applied) || 0));
            const cap = Math.max(0, Math.floor(Number(data.cap) || 0));
            // Points past the rank cap are NOT lost — applyTrainingGrant rolls
            // them into the unspent pool. Say so: early-game sessions routinely
            // out-earn the Academy cap, and silence reads as "my points vanished".
            const overflow = Math.max(0, Math.floor(Number(data.overflow) || 0));
            const pooled = overflow > 0 ? ` +${overflow} to your unspent pool (${formatStatName(activeTraining.stat)} is at its rank cap of ${cap}). Spend it on any stat.` : "";
            setTrainingNotice(`${activeTraining.label} complete. ${applied > 0 ? `+${applied} ${formatStatName(activeTraining.stat)}.` : `${formatStatName(activeTraining.stat)} is already at your rank cap (${cap}).`}${pooled}`);
        } catch {
            alert(AMBIGUOUS_ACTION_MESSAGE);
        } finally {
            trainingBusyRef.current = false;
            setTrainingBusy(false);
        }
    }
    const remainingMs = activeTraining ? Math.max(0, activeTraining.endsAt - now) : 0;
    const trainingReady = !!activeTraining && remainingMs <= 0;
    return (
        <div className="card training-screen" role="region" aria-labelledby="training-ground-title">
            <div className="jutsu-hall-actions">
                <BackToVillageButton onClick={onBack} label="← Back" />
                {tip}
            </div>
            <h2 id="training-ground-title"><GameLettering text="Training Grounds" /></h2>
            <p>Stamina: {character.stamina}/{character.maxStamina} · Growth Bonus: <strong>{trainingXpBonus.toFixed(2)}%</strong></p>
            {trainingNotice && <p className="training-feedback" role="status">{trainingNotice}</p>}

            <div className="training-guide-panel">
                <strong>Training Plan</strong>
                <p id="training-recommendation"><strong>Recommended: {recommendation.label}</strong>{recommendation.benefit}</p>
                <details className="training-guidance">
                    <summary>How training works</summary>
                    <ul>
                        <li>{recommendation.reason}</li>
                        <li>Training raises the selected stat directly. Every point you earn counts toward your next level.</li>
                        <li>Choose 15m while learning. Each timer shows its exact gain and stamina cost.</li>
                        <li>Keep playing while training runs, then return to collect.</li>
                    </ul>
                </details>
            </div>

            {activeTraining && (
                <div className="summary-box">
                    <h3>Active Training</h3>
                    <p>{activeTraining.label}</p>
                    <p>{trainingReady
                        ? <strong style={{ color: "#98b892" }}>Ready to collect!</strong>
                        : <>Time remaining: <strong>{formatTrainingRemaining(remainingMs)}</strong> · ends {new Date(activeTraining.endsAt).toLocaleTimeString()}</>}</p>
                    <p className="hint">{trainingReady
                        ? "Collect your stat points, then start another session or return to your next activity."
                        : "Training continues while you play or log out. Return when it is ready to collect."}</p>
                    <button onClick={completeTraining} disabled={!trainingReady || trainingBusy}>{trainingBusy ? "Settling…" : trainingReady ? "Collect training" : "Training…"}</button>
                    <button onClick={cancelTraining} disabled={trainingBusy} style={{ marginLeft: 8 }}>Cancel (keep prorated stats)</button>
                </div>
            )}

            {showAcademyTrainingHint && (
                <div className="academy-inline-callout academy-training-callout">
                    <strong>Academy Training:</strong> try the highlighted {recommendation.label} tile, then a 15m session. Any stat still completes this lesson.
                </div>
            )}

            <h3>Choose Stat</h3>
            <div className="stat-group-list">
                {statGroups.map((group) => (
                    <section className="stat-group" key={group.title}>
                        <div className="stat-group-heading">
                            <h3>{group.title}</h3>
                            <span>{group.description}</span>
                        </div>
                        <div className="stat-grid">
                            {group.stats.map((stat) => {
                                const info = STAT_LABELS[stat];
                                const statCapped = (character.stats?.[stat] ?? 10) >= currentStatCap;
                                return (
                                    <button
                                        key={stat}
                                        className={`location-button${selectedStat === stat ? " selected" : ""}${!activeTraining && recommendation.stat === stat && !statCapped ? " training-recommended" : ""}${showAcademyTrainingHint && !timerPickerOpen && recommendation.stat === stat && !statCapped ? " academy-click-target" : ""}`}
                                        data-training-stat={stat}
                                        data-academy-autoscroll={showAcademyTrainingHint && !timerPickerOpen && recommendation.stat === stat && !statCapped ? "true" : undefined}
                                        disabled={statCapped}
                                        aria-describedby={recommendation.stat === stat ? "training-recommendation" : undefined}
                                        onClick={(event) => {
                                            timerOpenerRef.current = event.currentTarget;
                                            setSelectedStat(stat);
                                            setTimerPickerOpen(true);
                                        }}
                                        aria-pressed={selectedStat === stat}
                                        title={statCapped ? `${info?.label ?? stat} is at the ${currentStatCap} rank cap.` : recommendation.stat === stat ? recommendation.reason : `${info?.label ?? stat}: train this stat next.`}
                                    >
                                        <span className="tile-icon">{info?.icon ?? "?"}</span>
                                        <span className="training-stat-name">{info?.label ?? stat}</span>
                                        <small>{statCapped ? "Maxed at rank cap" : !activeTraining && recommendation.stat === stat ? "Recommended" : "Choose a timer"}</small>
                                    </button>
                                );
                            })}
                        </div>
                    </section>
                ))}
            </div>

            <Modal
                open={timerPickerOpen}
                onClose={() => setTimerPickerOpen(false)}
                returnFocusRef={timerOpenerRef}
                title={`Train ${selectedStatLabel}`}
                size="md"
                backdropClassName="training-timer-backdrop"
                className="training-timer-modal"
            >
                <p className="training-timer-intro">Choose a session length for {selectedStatLabel}. The gain and stamina cost are shown before you start.</p>
                {/* Every timer greys out while a session runs; say why once, where a phone can read it. */}
                {activeTraining && !trainingBusy && <p className="hint" role="status">A training session is already active. Collect or cancel it before you start another.</p>}
                <div className="location-grid training-timer-grid">
                {timers.map((timer) => {
                    // XP retired — the growth bonus now boosts the STAT gain
                    // itself. previewTrainingGain runs the server seal's own
                    // arithmetic (sealedTrainingGain: base × min(2.5, bonus × era
                    // dial) × rookie on the LEDGER level, which differs from
                    // character.level under an exam hold), then war morale × a
                    // running boost event with applyMoraleToGain's rounding. It
                    // equals the seal unless a morale or event window opens or
                    // closes between this render and the start.
                    const gain = previewTrainingGain({
                        tier: timer,
                        bonusPct: trainingXpBonus,
                        ledgerLevel,
                        eraDial: progressionDials.statGainMultiplier,
                        moraleXpMult: warMorale.xpMult,
                        eventBoost: trainingEventBoost,
                    });
                    const disabledReason = trainingBusy
                        ? "Training action is being saved."
                        : activeTraining
                            ? "A training session is already active."
                            : character.stamina < timer.staminaCost
                            ? `Need ${timer.staminaCost} stamina.`
                            : "";
                    return (
                        <button
                            key={timer.label}
                            className={`location-button${showAcademyTrainingHint && timerPickerOpen && timer.id === "15m" && !disabledReason ? " academy-timer-target academy-click-target" : ""}`}
                            data-academy-hint={showAcademyTrainingHint && timerPickerOpen && timer.id === "15m" && !disabledReason ? "Recommended · start here" : undefined}
                            data-academy-autoscroll={showAcademyTrainingHint && timerPickerOpen && timer.id === "15m" && !disabledReason ? "true" : undefined}
                            onClick={() => startTraining(timer)}
                            disabled={!!disabledReason}
                            title={disabledReason || `Start ${timer.label} ${selectedStatLabel} training.`}
                        >
                            <span className="tile-icon"><GameArtIcon kind="training" size={34} /></span>
                            <span>{trainingBusy ? "Saving…" : `Start ${timer.label}`}</span>
                            <small>+{gain} {formatStatName(selectedStat)}</small>
                            <small>{timer.staminaCost} stamina{character.stamina < timer.staminaCost ? ` · need ${timer.staminaCost - character.stamina} more` : ""}</small>
                        </button>
                    );
                })}
                </div>
            </Modal>
        </div>
    );
}

// Honor Seals train jutsu Lv 30→40 as TIMED LESSONS — the same 30-minute
// lesson and the same two slots as ryo training, bought from the curriculum
// card (api/training/jutsu-ryo.ts, payWith: "honorSeals"). This panel shows
// the balance and the Seal speed-ups, which work on any active lesson. The
// server prices every lesson (Vanguard discounts included); this is a preview.
const SEAL_COST_BY_FROM_LEVEL: Record<number, number> = {
    30: 20, 31: 25, 32: 30, 33: 35, 34: 40,
    35: 45, 36: 50, 37: 55, 38: 60, 39: 65,
};

/** Same arithmetic as the server's jutsuSealTrainingCost (api/training/_jutsu-ryo.ts). */
function previewSealCost(fromLevel: number, character: Character): number {
    let cost = SEAL_COST_BY_FROM_LEVEL[fromLevel] ?? 0;
    if (cost === 0) return 0;
    if (character.profession === "vanguard" && (character.professionRank ?? 0) >= 8) cost *= 0.9;
    // Vanguard mastery (Quartermaster → Efficient Forging) stacks, capped at 50%.
    const masteryPct = Math.min(50, masteryBonus(character, "sealTrainCostPct"));
    if (masteryPct > 0) cost *= 1 - masteryPct / 100;
    return Math.max(1, Math.ceil(cost));
}

/** Seal lessons run from Lv 30 up to 40, never past the player's rank cap. */
const SEAL_LESSON_MIN_LEVEL = 30;
function sealLessonCap(character: Character): number {
    return Math.min(40, jutsuLevelCapForLevel(Number(character.level) || 1));
}

/** The Seal lesson that would train a jutsu FROM `fromLevel`, or null when Seals can't. */
function sealLessonFrom(fromLevel: number, character: Character): { cost: number } | null {
    if (fromLevel < SEAL_LESSON_MIN_LEVEL || fromLevel >= sealLessonCap(character)) return null;
    const cost = previewSealCost(fromLevel, character);
    return cost > 0 ? { cost } : null;
}

/** "150 ryo" or "20 Honor Seals" — what a lesson was paid with. */
function lessonPrice(lesson: { currency?: string; ryoCost: number; sealCost?: number }, share = 1): string {
    return lesson.currency === "honorSeals"
        ? `${Math.floor((lesson.sealCost ?? 0) * share).toLocaleString()} Honor Seals`
        : `${Math.floor(lesson.ryoCost * share).toLocaleString()} ryo`;
}

function JutsuSealPanel({
    character,
    onVersionedCharacter,
    busy,
    beginJutsuAction,
    endJutsuAction,
    selectedJutsu,
    selectedMastery,
    activeJutsuTraining,
    setActiveJutsuTraining,
}: {
    character: Character;
    onVersionedCharacter: VersionedCharacterCommit;
    busy: boolean;
    beginJutsuAction: (action: string) => boolean;
    endJutsuAction: () => void;
    selectedJutsu: Jutsu | null;
    selectedMastery: JutsuMastery | null;
    activeJutsuTraining: ActiveJutsuTraining | null;
    setActiveJutsuTraining: (training: ActiveJutsuTraining | null) => void;
}) {
    const confirmLesson = useLessonConfirm(character.name, activeJutsuTraining?.serverToken, activeJutsuTraining?.endsAt, activeJutsuTraining?.next?.serverToken);
    const [msg, setMsg] = useState<string | null>(null);
    // A throttled speed-up gets a visible wait instead of a bare "Rate limit exceeded."
    const [speedUpReadyAt, setSpeedUpReadyAt] = useState(0);
    const [clock, setClock] = useState(() => Date.now());
    const cooling = clock < speedUpReadyAt;
    useEffect(() => {
        if (!cooling) return;
        const id = setInterval(() => setClock(Date.now()), 500);
        return () => clearInterval(id);
    }, [cooling]);
    const speedUpWaitSec = Math.ceil(Math.max(0, speedUpReadyAt - clock) / 1000);
    const throttledMessage = (retryAfterMs: unknown) => {
        const ms = typeof retryAfterMs === "number" && Number.isFinite(retryAfterMs) && retryAfterMs > 0 ? retryAfterMs : 5_000;
        const now = Date.now();
        setClock(now);
        setSpeedUpReadyAt(now + ms);
        return `Your Seals need a moment to settle. Try again in ${Math.ceil(ms / 1000)}s.`;
    };

    const hasDiscount = character.profession === "vanguard" && (character.professionRank ?? 0) >= 8;
    const fromLevel = selectedMastery?.level ?? 0;
    const sealLesson = selectedJutsu ? sealLessonFrom(fromLevel, character) : null;
    const balance = character.honorSeals ?? 0;
    // "Finish now" buys exactly the 5-minute blocks left (api/jutsu/speedup.ts
    // sells at most that many). A flat Seal count asked for more minutes than
    // remained and was refused on every 30-minute lesson.
    // 2s of margin so a request landing just past a 5-minute boundary is not
    // over the server's count (at worst a second or two remains, which completes).
    const remainingMinutes = activeJutsuTraining ? Math.max(0, Math.ceil((activeJutsuTraining.endsAt - serverNow() - 2_000) / 60_000)) : 0;
    const finishSeals = Math.max(1, Math.min(20, Math.ceil(remainingMinutes / SEAL_SPEEDUP_MINUTES_PER_SEAL)));
    // Same arithmetic as the server's effectiveSpeedupCost (api/jutsu/speedup.ts):
    // Vanguard Rank 8+ pays 90%, and the Quartermaster "Stockpile" node stacks.
    const stockpilePct = Math.min(50, masteryBonus(character, "sealSpeedupCostPct"));
    const speedupCost = (seals: number) =>
        Math.max(1, Math.ceil(seals * (hasDiscount ? 0.9 : 1) * (1 - stockpilePct / 100)));
    const finishCost = speedupCost(finishSeals);

    // Quartermaster "Logistician" capstone: one free Finish-now per week. The
    // server owns the weekly usage; ask it whether this week's is still unused.
    const ownsLogistician = masteryHasCapstone(character, "logistician");
    const [freeSpeedup, setFreeSpeedup] = useState<{ available: boolean; resetsAt: number } | null>(null);
    // Bumped after a refused free finish so the status is re-read from the server.
    const [freeCheck, setFreeCheck] = useState(0);
    const [statusFailed, setStatusFailed] = useState(false);
    useEffect(() => {
        if (!ownsLogistician) return;
        const controller = new AbortController();
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]);
        void fetch(`/api/jutsu/speedup?playerName=${encodeURIComponent(character.name)}`, { signal })
            .then(r => r.ok ? r.json() : null)
            .then(data => {
                if (controller.signal.aborted) return;
                const free = data?.logistician;
                if (typeof free?.available !== "boolean" || !Number.isSafeInteger(free.resetsAt) || free.resetsAt <= 0) throw new Error();
                setStatusFailed(false);
                setFreeSpeedup({ available: free.available, resetsAt: free.resetsAt });
            })
            .catch(() => {
                if (!controller.signal.aborted) { setFreeSpeedup(null); setStatusFailed(true); }
            });
        return () => controller.abort();
    }, [ownsLogistician, character.name, activeJutsuTraining?.serverToken, freeCheck]);
    // Recheck on the server's Monday boundary even if the panel was opened
    // days earlier. A repeated status with the same deadline cannot poll in a loop.
    const weeklyRefreshAt = ownsLogistician && freeSpeedup && !freeSpeedup.available && freeSpeedup.resetsAt > 0
        ? freeSpeedup.resetsAt + 1_000 : 0;
    useEffect(() => observeServerDeadline(weeklyRefreshAt, due => {
        if (due) setFreeCheck(n => n + 1);
    }), [weeklyRefreshAt]);

    async function speedUp(spend: number | "free") {
        const lesson = activeJutsuTraining;
        if (!lesson || Date.now() < speedUpReadyAt || lesson.endsAt <= serverNow()) return;
        if (spend === "free" && !freeSpeedup?.available) return;
        if (!beginJutsuAction("speedup")) return;
        setMsg(null);
        try {
            const data = await requestJutsuSpeedup(character.name, lesson, spend);
            if (!data.ok) {
                if (spend === "free" && [0, 403, 409].includes(data.status)) {
                    setFreeSpeedup(null);
                    setFreeCheck(n => n + 1);
                }
                setMsg(data.status === 429 ? throttledMessage(data.retryAfterMs) : `Error: ${data.error}`);
                return;
            }

            // Adopt both fields from the same save. A response overtaken by a
            // cancellation, queue promotion or a newer spend cannot roll it back.
            if (onVersionedCharacter(data.character, data._saveVersion)) setActiveJutsuTraining(data.activeJutsuTraining);
            if (spend === "free") {
                setFreeSpeedup({ available: false, resetsAt: data.freeResetsAt! });
                setMsg("Success: Lesson finished for free. Your next free speedup comes back next week.");
            } else {
                const { minutesReduced, sealsSpent } = data;
                setMsg(`Success: ${lesson.label} shortened by ${minutesReduced} minute${minutesReduced === 1 ? "" : "s"} for ${sealsSpent} Honor Seal${sealsSpent === 1 ? "" : "s"}.`);
            }
        } finally {
            endJutsuAction();
        }
    }

    // "Finish now" spends a stack of Honor Seals in one tap, so it confirms the
    // way the ryo finish does (finishWithRyo).
    async function finishWithSeals() {
        if (!activeJutsuTraining || busy) return;
        if (!(await confirmLesson(`Finish ${activeJutsuTraining.label} training now for ${finishCost.toLocaleString()} Honor Seal${finishCost === 1 ? "" : "s"}?`))) return;
        await speedUp(finishSeals);
    }

    return (
        <div className="summary-box" style={{ background: "var(--sj-surface-high)", border: "1px solid rgba(230, 196, 119, 0.45)", marginBottom: "0.75rem" }}>
            <strong style={{ color: "#e6c477" }}><GameArtIcon kind="crown" size={18} /> Honor Seal Training</strong>
            <span className="hint" style={{ marginLeft: 10 }}>
                Balance: <strong style={{ color: "#e6c477" }}>{balance.toLocaleString()}</strong>
                {hasDiscount && <span style={{ marginLeft: 8, color: "var(--sj-gold-bright)" }}> · Vanguard 10% off</span>}
                {stockpilePct > 0 && <span style={{ marginLeft: 8, color: "var(--sj-gold-bright)" }}> · Stockpile −{stockpilePct}% speed-ups</span>}
            </span>
            <p className="hint" style={{ margin: "6px 0 8px", fontSize: "0.8rem" }}>
                Past level 30, jutsu lessons are paid in Honor Seals (or ryo) up to level 40. They are the same
                30-minute lessons, started from the curriculum card above. Seals can also shave
                time off an active lesson. Levels 40+ still require PvP.
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <span className="hint" style={{ fontSize: "0.78rem" }}>
                    {!selectedJutsu
                        ? "Select a jutsu to see its Seal lesson."
                        : sealLesson
                            ? `Next Seal lesson: Lv ${fromLevel} → ${fromLevel + 1} for ${sealLesson.cost} Seals.`
                            : fromLevel < SEAL_LESSON_MIN_LEVEL
                                ? `Selected jutsu is Lv ${fromLevel}. Train it to Lv 30 with ryo first.`
                                : fromLevel >= 40
                                    ? "Selected jutsu is past the Seal lessons (Lv 40). PvP from here."
                                    : "Your rank caps this jutsu here. Rank up to keep training it."}
                </span>
                {activeJutsuTraining && serverNow() < activeJutsuTraining.endsAt && (
                    <>
                        <button onClick={() => void speedUp(1)} disabled={busy || balance < speedupCost(1) || speedUpWaitSec > 0} style={{ background: "var(--sj-surface-high)", borderColor: "#b8975a" }}>
                            {busy ? "Spending…" : speedUpWaitSec > 0 ? `Ready in ${speedUpWaitSec}s` : `−${SEAL_SPEEDUP_MINUTES_PER_SEAL} min (1 Seal)`}
                        </button>
                        <button onClick={() => void finishWithSeals()} disabled={busy || balance < finishCost || speedUpWaitSec > 0} style={{ background: "var(--sj-surface-high)", borderColor: "#b8975a" }}>
                            {busy ? "Spending…" : `Finish now (${finishCost} Seal${finishCost === 1 ? "" : "s"})`}
                        </button>
                        {ownsLogistician && freeSpeedup?.available && remainingMinutes >= 2 && (
                            <button onClick={() => void speedUp("free")} disabled={busy || cooling} style={{ background: "#374835", borderColor: "#98b892" }}>
                                {busy ? "Finishing…" : "Finish now · free (Logistician, weekly)"}
                            </button>
                        )}
                    </>
                )}
            </div>
            {ownsLogistician && statusFailed && (
                <p role="alert" className="hint">
                    Weekly finish status unavailable.{" "}
                    <button type="button" disabled={busy} onClick={() => { setStatusFailed(false); setFreeCheck(n => n + 1); }}>
                        Retry weekly status
                    </button>
                </p>
            )}
            {/* The prefix only picks the colour; the player reads the sentence. */}
            {msg && <p role={msg.startsWith("Success:") ? "status" : "alert"} className="hint" style={{ margin: "8px 0 0", color: msg.startsWith("Success:") ? "#e6c477" : "var(--red-300)" }}>{msg.replace(/^(Success|Error):\s*/, "")}</p>}
        </div>
    );
}

export function JutsuTrainingHall({
    character,
    updateCharacter,
    onVersionedCharacter,
    savedBloodlines,
    creatorJutsus,
    activeJutsuTraining,
    setActiveJutsuTraining,
    onBack,
}: {
    character: Character;
    /** Only the hall's hint uses this, to remember it was read. Training results commit through onVersionedCharacter. */
    updateCharacter: (character: Character) => void;
    onVersionedCharacter: VersionedCharacterCommit;
    savedBloodlines: SavedBloodline[];
    creatorJutsus: Jutsu[];
    activeJutsuTraining: ActiveJutsuTraining | null;
    setActiveJutsuTraining: (training: ActiveJutsuTraining | null) => void;
    onBack: () => void;
}) {
    const ownedElements = getCharacterElements(character);
    // Idle regen replaces `character` every second while a vital is below max, so
    // these catalog lists are keyed on the only character fields they read:
    // getAllJutsus and getCharacterBloodlines read bloodline + equippedBloodlineId,
    // and canEquipElementJutsu adds element + elements (hasCharacterElement).
    const { bloodline: characterBloodline, equippedBloodlineId, element: characterElement, elements: characterElements } = character;
    const allJutsus = useMemo(
        () => getAllJutsus(savedBloodlines, creatorJutsus, character),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the fields read (see above)
        [savedBloodlines, creatorJutsus, characterBloodline, equippedBloodlineId],
    );
    const availableJutsus = useMemo(
        () => allJutsus.filter((jutsu) => canEquipElementJutsu(character, jutsu, savedBloodlines)),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the fields read (see above)
        [allJutsus, savedBloodlines, characterBloodline, equippedBloodlineId, characterElement, characterElements],
    );
    const lockedElementCount = allJutsus.length - availableJutsus.length;
    // Jutsu id -> granting bloodline name, for the violet bloodline marker. The
    // same rule as the Profile Jutsu tab (lib/bloodline-marker).
    const bloodlineJutsuNames = useMemo(
        () => bloodlineNamesByJutsuId(getCharacterBloodlines(character, savedBloodlines)),
        // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the fields read (see above)
        [savedBloodlines, characterBloodline, equippedBloodlineId],
    );
    const bloodlineLabel = (jutsu: Jutsu) => {
        if (!hasBloodlineMarker(jutsu, bloodlineJutsuNames)) return "";
        const name = bloodlineJutsuNames.get(jutsu.id);
        return name ? `◆ Bloodline · ${name}` : "◆ Bloodline";
    };
    const academyJutsuStep = normalizeOnboardingStep(character.onboardingStep) === "jutsu";
    const academyUntrainedJutsuId = availableJutsus.find((jutsu) => getJutsuMastery(character, jutsu.id).level < 1)?.id ?? "";
    const [selectedJutsuId, setSelectedJutsuId] = useState(
        (academyJutsuStep ? academyUntrainedJutsuId : "") || availableJutsus[0]?.id || "",
    );
    const [now, setNow] = useState(() => serverNow());
    const [jutsuAction, setJutsuAction] = useState<string | null>(null);
    const [jutsuNotice, setJutsuNotice] = useState<JutsuHallNotice | null>(null);
    const jutsuNoticeRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (jutsuNotice?.tone !== "error") return;
        const frame = requestAnimationFrame(() => {
            jutsuNoticeRef.current?.scrollIntoView({ block: "nearest", behavior: "auto" });
        });
        return () => cancelAnimationFrame(frame);
    }, [jutsuNotice]);
    const [mobileJutsuInfoId, setMobileJutsuInfoId] = useState<string | null>(null);
    const confirmLesson = useLessonConfirm(character.name, activeJutsuTraining?.serverToken, activeJutsuTraining?.endsAt, activeJutsuTraining?.next?.serverToken);
    const jutsuActionRef = useRef(false);
    // Village war morale, for DISPLAY only. The server applies it itself as a
    // separate duration multiplier (api/_war-morale.ts → api/training/jutsu-ryo.ts),
    // so it must NOT be folded into the bonus we send or it would count twice.
    const warMorale = useVillageWarMorale(character.village);
    const aura = getActiveAuraSphereBonuses(character);
    const jutsuTrainingBonus = getJutsuTrainingSpeedBonus(character) + aura.jutsuTrainingSpeedPercent;
    // Ryo training tops out at the Hall cap (30) but never above the player's rank
    // jutsu cap — Academy 10 / Genin 20 / Chunin+ 30 (= the Hall cap).
    const ryoTrainCap = jutsuRyoTrainCap(character.level);

    // The 1s tick only drives the active lesson's countdown (and the Seal panel's
    // finish price), so it runs only while a lesson exists.
    const hasActiveJutsuTraining = !!activeJutsuTraining;
    useEffect(() => {
        if (!hasActiveJutsuTraining) return;
        const tick = () => setNow(serverNow());
        // Refresh right away so a lesson started after a long idle stretch does
        // not count down from the stale mount-time clock until the first tick.
        const first = setTimeout(tick, 0);
        const interval = setInterval(tick, 1000);
        return () => { clearTimeout(first); clearInterval(interval); };
    }, [hasActiveJutsuTraining]);

    // A running jutsu-speed boost event (shared/boost-event.ts) divides lesson
    // time on the server (api/training/jutsu-ryo.ts), so the preview does too.
    const jutsuEventBoost = boostMultiplierAt(loadBoostEvent(), "jutsu", serverNow());
    function jutsuTrainingDuration(level: number) {
        return jutsuRyoTrainingDuration(level, jutsuTrainingBonus, warMorale.jutsuTimeMult / jutsuEventBoost);
    }
    const lessonMinutes = (ms: number) => ms % 60_000 === 0 ? `${ms / 60_000} min` : formatTrainingTime(ms);

    function formatTrainingTime(ms: number) {
        const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
        const minutes = Math.floor(totalSeconds / 60);
        const seconds = totalSeconds % 60;
        return `${minutes}m ${seconds.toString().padStart(2, "0")}s`;
    }

    function beginJutsuAction(action: string): boolean {
        if (jutsuActionRef.current) return false;
        jutsuActionRef.current = true;
        setJutsuAction(action);
        setJutsuNotice(null);
        return true;
    }

    function endJutsuAction(): void {
        jutsuActionRef.current = false;
        setJutsuAction(null);
    }

    function rejectJutsuAction(error: string | undefined): void {
        setJutsuNotice({ tone: "error", message: friendlyJutsuTrainingError(error) });
    }

    // `payRyo === true` buys a Lv 30-40 lesson with ryo instead of Seals (api/training/_jutsu-ryo.ts
    // jutsuHighRyoTrainingCost; owner 2026-11-29). A click event passed as the argument is not `true`.
    async function startPaidJutsuTraining(payRyo?: unknown, techniqueId = selectedJutsuId) {
        const ryoPast = payRyo === true;
        if (!requireServerSettlement("timedJutsuTraining")) return;
        if (activeJutsuTraining) return alert("You are already training a jutsu.");
        if (!techniqueId) return alert("Pick a jutsu first.");

        const selectedJutsu = allJutsus.find((jutsu) => jutsu.id === techniqueId);
        if (!selectedJutsu || !canEquipElementJutsu(character, selectedJutsu, savedBloodlines)) {
            return alert(`You need the ${selectedJutsu?.element ?? "required"} element to train this jutsu.`);
        }

        const mastery = getJutsuMastery(character, techniqueId);
        // Past the ryo cap, Lv 30→40 is the same timed lesson paid in Honor Seals.
        const sealLesson = mastery.level >= ryoTrainCap ? sealLessonFrom(mastery.level, character) : null;
        if (mastery.level >= ryoTrainCap && !sealLesson) {
            return alert(mastery.level >= 40
                ? "Honor Seal lessons stop at level 40. Levels 41-50 must be earned from battles."
                : mastery.level >= JUTSU_TRAINING_CAP
                    ? "Your rank caps this jutsu here. Rank up to keep training it."
                    : "That jutsu is at your rank's training cap. Rank up to train it further.");
        }
        if (!ryoPast && sealLesson && (character.honorSeals ?? 0) < sealLesson.cost) return alert(`Not enough Honor Seals. You need ${sealLesson.cost}.`);

        const cost = ryoPast ? highRyoCost(mastery.level) : jutsuTrainingCost(mastery.level);
        if ((ryoPast || !sealLesson) && mastery.level > 0 && character.ryo < cost) return alert(`Not enough ryo. You need ${cost}.`);
        if (!beginJutsuAction("start")) return;
        try {
            const result = await mutateJutsuRyoTraining(character.name, 'start', {
                jutsuId: selectedJutsu.id, label: selectedJutsu.name, expectedFromLevel: mastery.level, bonusPct: jutsuTrainingBonus,
                ...(ryoPast ? { payWith: "ryo" } : sealLesson ? { payWith: "honorSeals" } : {}),
            });
            if (!result.character) return rejectJutsuAction(result.error);
            // Paid and started even if a newer save was adopted first and this
            // commit is refused as stale. As with stat training, the stored-save
            // read-back installs the session, and the setter's immediate save
            // must not run ahead of it, so only an accepted commit sets it.
            if (onVersionedCharacter(result.character, result._saveVersion)) setActiveJutsuTraining(result.activeJutsuTraining ?? null);
            setJutsuNotice({
                tone: "success",
                message: mastery.level === 0
                    ? `${selectedJutsu.name} unlocked at level 1.`
                    : `${selectedJutsu.name} training started. Your ${sealLesson && !ryoPast ? "Honor Seal" : "ryo"} payment is saved.`,
            });
        } finally {
            endJutsuAction();
        }
    }

    async function completePaidJutsuTraining() {
        if (!requireServerSettlement("timedJutsuTraining")) return;
        if (!activeJutsuTraining) return;
        if (serverNow() < activeJutsuTraining.endsAt) {
            alert(`Training still has ${formatTrainingTime(activeJutsuTraining.endsAt - serverNow())} left.`);
            return;
        }

        // A pre-modern lease has no serverToken. Refusing it here (rather than
        // letting the server settle it from its own sealed fields) is what left
        // these sessions un-collectible AND un-cancellable — a permanent block on
        // starting any new jutsu training. The server admits exactly this case now.
        if (!beginJutsuAction("claim")) return;
        try {
            const result = await mutateJutsuRyoTraining(character.name, 'complete', { serverToken: activeJutsuTraining.serverToken ?? '' });
            if (!result.character) return rejectJutsuAction(result.error);
            // Done even if refused as stale (see startPaidJutsuTraining).
            const current = onVersionedCharacter(result.character, result._saveVersion);
            setJutsuNotice({ tone: "success", message: `${activeJutsuTraining.label} reached level ${activeJutsuTraining.toLevel}.` });
            if (current) setActiveJutsuTraining(result.activeJutsuTraining ?? null);
        } finally {
            endJutsuAction();
        }
    }

    // Cancellation/refund is derived from the server-sealed active session.
    async function cancelPaidJutsuTraining() {
        if (!requireServerSettlement("timedJutsuTraining")) return;
        if (!activeJutsuTraining) return;
        const refund = lessonPrice(activeJutsuTraining, 0.5);
        if (!(await confirmLesson(`Cancel ${activeJutsuTraining.label} training? You'll get ${refund} back (50% of ${lessonPrice(activeJutsuTraining)}) and forfeit the training progress.`))) return;
        if (!beginJutsuAction("cancel")) return;
        try {
            const result = await mutateJutsuRyoTraining(character.name, 'cancel', { serverToken: activeJutsuTraining.serverToken ?? '', queuedToken: '' });
            if (!result.character) return rejectJutsuAction(result.error);
            // Done even if refused as stale (see startPaidJutsuTraining).
            if (onVersionedCharacter(result.character, result._saveVersion)) setActiveJutsuTraining(result.activeJutsuTraining ?? null);
            setJutsuNotice({ tone: "success", message: `Training cancelled. ${refund} returned.` });
        } finally {
            endJutsuAction();
        }
    }

    // The server derives remaining time, debits ryo, and grants the level atomically.
    async function finishWithRyo() {
        if (!requireServerSettlement("timedJutsuTraining")) return;
        if (!activeJutsuTraining) return;
        const remainingMs = activeJutsuTraining.endsAt - serverNow();
        if (remainingMs <= 0) return;
        const cost = jutsuRyoFinishCost(remainingMs);
        if (character.ryo < cost) return alert(`Not enough ryo. You need ${cost.toLocaleString()} ryo to finish instantly.`);
        if (!(await confirmLesson(`Finish ${activeJutsuTraining.label} training now for ${cost.toLocaleString()} ryo?`))) return;
        if (!activeJutsuTraining.serverToken) return rejectJutsuAction('invalid-or-legacy-jutsu-training');
        if (!beginJutsuAction("finish")) return;
        try {
            const result = await mutateJutsuRyoTraining(character.name, 'finish', { serverToken: activeJutsuTraining.serverToken, queuedToken: activeJutsuTraining.next?.serverToken ?? '' });
            if (!result.character) return rejectJutsuAction(result.error);
            // Done even if refused as stale (see startPaidJutsuTraining).
            if (onVersionedCharacter(result.character, result._saveVersion)) setActiveJutsuTraining(result.activeJutsuTraining ?? null);
            setJutsuNotice({ tone: "success", message: `${activeJutsuTraining.label} reached level ${activeJutsuTraining.toLevel}.` });
        } finally {
            endJutsuAction();
        }
    }

    const selectedJutsu = availableJutsus.find((jutsu) => jutsu.id === selectedJutsuId);
    const selectedMastery = selectedJutsu ? getJutsuMastery(character, selectedJutsu.id) : null;
    // Reserving the same technique buys the level AFTER the active lesson.
    const queueLevel = selectedJutsu && activeJutsuTraining?.jutsuId === selectedJutsu.id
        ? activeJutsuTraining.toLevel : selectedMastery?.level ?? 0;
    const queueSeal = sealLessonFrom(queueLevel, character);
    const queueCost = queueSeal?.cost ?? jutsuTrainingCost(queueLevel);
    const queueBalance = queueSeal ? character.honorSeals ?? 0 : character.ryo;
    const altQueuePrice = queueSeal ? highRyoCost(queueLevel) : null;
    const queueHint = !activeJutsuTraining?.serverToken ? "Claim or cancel this older lesson before reserving another."
        : !selectedJutsu ? "Choose a technique below."
        : queueLevel === 0 ? "Unlock this technique for free after your current lesson."
        : queueLevel >= 40 ? "Lessons stop at level 40."
        : queueLevel >= ryoTrainCap && !queueSeal ? "No further lesson is available at your rank." : "";
    const queuePrice = `${queueCost.toLocaleString()} ${queueSeal ? "Honor Seals" : "ryo"}`;

    // Reservation locks the tuition and duration now. The global runner promotes
    // the second lesson when the active one completes.
    async function queueNextJutsuTraining(payRyo = false) {
        if (!requireServerSettlement("timedJutsuTrainingQueue")) return;
        if (!activeJutsuTraining) return alert("Start a training first, then queue the next one.");
        if (activeJutsuTraining.next) return alert("A 2nd jutsu is already queued.");
        if (!selectedJutsu || queueHint) return;
        if (payRyo ? altQueuePrice == null || character.ryo < altQueuePrice : queueBalance < queueCost) return;
        if (!activeJutsuTraining.serverToken) return rejectJutsuAction('invalid-or-legacy-jutsu-training');
        if (!beginJutsuAction("queue")) return;
        try {
            const result = await mutateJutsuRyoTraining(character.name, 'queue', {
                serverToken: activeJutsuTraining.serverToken,
                jutsuId: selectedJutsu.id,
                label: selectedJutsu.name,
                expectedFromLevel: queueLevel, trainingBonusPct: jutsuTrainingBonus,
                ...(payRyo ? { payWith: "ryo" } : queueSeal ? { payWith: "honorSeals" } : {}),
            });
            if (!result.character) return rejectJutsuAction(result.error);
            // Done even if refused as stale (see startPaidJutsuTraining).
            if (onVersionedCharacter(result.character, result._saveVersion)) setActiveJutsuTraining(result.activeJutsuTraining ?? null);
            setJutsuNotice({ tone: "success", message: `${selectedJutsu.name} is queued and already paid for.` });
        } finally {
            endJutsuAction();
        }
    }

    // Refund the prepaid lesson in its original currency.
    async function cancelQueuedJutsuTraining() {
        if (!requireServerSettlement("timedJutsuTrainingQueue")) return;
        if (!activeJutsuTraining?.next) return;
        const queued = activeJutsuTraining.next;
        if (!(await confirmLesson(`Remove the queued ${queued.label} training? You'll get all ${lessonPrice(queued)} back, since it hasn't started.`))) return;
        if (!activeJutsuTraining.serverToken) return rejectJutsuAction('invalid-or-legacy-jutsu-training');
        if (!beginJutsuAction("cancel-queue")) return;
        try {
            const result = await mutateJutsuRyoTraining(character.name, 'cancel-queue', { serverToken: activeJutsuTraining.serverToken, queuedToken: queued.serverToken ?? '' });
            if (!result.character) return rejectJutsuAction(result.error);
            // Done even if refused as stale (see startPaidJutsuTraining).
            if (onVersionedCharacter(result.character, result._saveVersion)) setActiveJutsuTraining(result.activeJutsuTraining ?? null);
            setJutsuNotice({ tone: "success", message: `Queued lesson removed. ${lessonPrice(queued)} returned.` });
        } finally {
            endJutsuAction();
        }
    }

    const selectedCost = selectedMastery ? jutsuTrainingCost(selectedMastery.level) : 0;
    const selectedDuration = selectedMastery ? jutsuTrainingDuration(selectedMastery.level) : 0;
    const activeRemaining = activeJutsuTraining ? activeJutsuTraining.endsAt - now : 0;
    const activeDuration = activeJutsuTraining ? Math.max(1, activeJutsuTraining.endsAt - activeJutsuTraining.startedAt) : 1;
    const activeProgress = activeJutsuTraining
        ? Math.max(0, Math.min(100, ((now - activeJutsuTraining.startedAt) / activeDuration) * 100))
        : 0;
    const tagLensDiscipline = playerLensDiscipline(character, savedBloodlines);
    const mobileInfoJutsu = availableJutsus.find((jutsu) => jutsu.id === mobileJutsuInfoId) ?? null;
    const selectedArt = selectedJutsu && jutsuArtSrc(selectedJutsu.id, selectedJutsu.image, selectedJutsu.name);
    const mobileArt = mobileInfoJutsu && jutsuArtSrc(mobileInfoJutsu.id, mobileInfoJutsu.image, mobileInfoJutsu.name);
    const mobileInfoMastery = mobileInfoJutsu ? getJutsuMastery(character, mobileInfoJutsu.id) : null;
    const mobileInfoCost = mobileInfoMastery ? jutsuTrainingCost(mobileInfoMastery.level) : 0;
    const mobileInfoSealLesson = mobileInfoMastery && mobileInfoMastery.level >= ryoTrainCap ? sealLessonFrom(mobileInfoMastery.level, character) : null;
    const mobileInfoAtCap = !!mobileInfoMastery && mobileInfoMastery.level >= ryoTrainCap && !mobileInfoSealLesson;
    const mobileInfoInsufficientRyo = mobileInfoSealLesson
        ? (character.honorSeals ?? 0) < mobileInfoSealLesson.cost
        : !!mobileInfoMastery && mobileInfoMastery.level > 0 && character.ryo < mobileInfoCost;

    function renderJutsuDetails(jutsu: Jutsu) {
        const mastery = getJutsuMastery(character, jutsu.id);
        const power = battlePower(jutsu, mastery.level);
        const cost = jutsuTrainingCost(mastery.level);
        const duration = jutsuTrainingDuration(mastery.level);
        const displayJutsu = jutsuDisplayAtLevel(jutsu, mastery.level);
        const targeting = jutsuTargetingLabel(jutsu);
        const bloodline = bloodlineLabel(jutsu);
        return (
            <div className="jutsu-detail-stack">
                <div className="jutsu-detail-badges"><span>Lv {mastery.level}/50</span><span>{jutsu.type}</span><span>{jutsu.element}</span>{bloodline && <span className="is-bloodline">{bloodline}</span>}</div>
                <p className="jutsu-detail-description">{jutsuDetailDescription(jutsu, mastery.level)}</p>
                <div className="jutsu-detail-metrics">
                    <span><small>Mastery XP</small><strong>{mastery.xp}/{mastery.level >= 50 ? "MAX" : jutsuXpNeeded(mastery.level)}</strong></span>
                    <span><small>Action points</small><strong>{jutsu.ap}</strong></span>
                    <span><small>Range</small><strong>{jutsu.range}</strong></span>
                    <span><small>Effect power</small><strong>{power.label}</strong></span>
                </div>
                <p><strong>Targeting · {targeting.short}</strong><br />{targeting.detail}</p>
                <p><strong>Resource cost</strong><br />{jutsuResourceDisplay(jutsu, "chakra", character.level, character.specialty, mastery.level)} chakra · {jutsuResourceDisplay(jutsu, "stamina", character.level, character.specialty, mastery.level)} stamina</p>
                <p><strong>Tags</strong><br />{displayJutsu.tags.map((tag) => `${tag.name}${tag.percent ? ` ${tag.percent}%` : ""}`).join(", ") || "None"}</p>
                <p><strong>Training route</strong><br />{mastery.level === 0
                    ? "Free, instant level 1 unlock"
                    : mastery.level < ryoTrainCap
                        ? `${cost.toLocaleString()} ryo · ${lessonMinutes(duration)} · +1 level`
                        : sealLessonFrom(mastery.level, character)
                            ? `${sealLessonFrom(mastery.level, character)!.cost} Honor Seals or ${highRyoCost(mastery.level).toLocaleString()} ryo · ${lessonMinutes(duration)} · +1 level`
                            : "Battle-earned mastery"}</p>
                <p><strong>Effects</strong><br />{describeJutsuEffects(jutsu, mastery.level, tagLensDiscipline)}</p>
                <JutsuEffectCards jutsu={jutsu} scaledEffectPower={power.power} masteryLevel={mastery.level} lensDiscipline={tagLensDiscipline} />
            </div>
        );
    }

    const showAcademyJutsuHint = academyJutsuStep;
    const queued = activeJutsuTraining?.next ?? null;
    const autoSettle = !!activeJutsuTraining?.serverToken && Boolean(queued || activeJutsuTraining.autoClaim);
    const moraleName = String(warMorale.morale);
    const moraleJutsuTimeMult = moraleName === "rallying" ? 0.9 : 1;
    const moralePercent = Math.max(0, Math.round(Math.abs(1 - moraleJutsuTimeMult) * 100));
    const moraleIsPositive = moraleName === "rallying" || moraleName === "triumphant";
    const moraleMessage = moraleName === "rallying"
        ? `Rallying comeback: your village trains jutsu ${moralePercent}% faster until ${new Date(warMorale.until).toLocaleDateString()}.`
        : moraleName === "triumphant"
            ? `Victorious: your village won its last war and stays proud of it until ${new Date(warMorale.until).toLocaleDateString()}.`
            : `Village morale changes jutsu training speed by ${moralePercent}% until ${new Date(warMorale.until).toLocaleDateString()}.`;
    const activeTrainingPanel = activeJutsuTraining ? (
        <section className={`jutsu-session-card${activeRemaining <= 0 ? " is-ready" : ""}`} aria-labelledby="active-jutsu-title">
            <div className="jutsu-panel-title-row">
                <div>
                    <span className="jutsu-eyebrow">Active lesson</span>
                    <h3 id="active-jutsu-title">{activeJutsuTraining.label}</h3>
                </div>
                <span className={`jutsu-status-chip${activeRemaining <= 0 ? " ready" : ""}`}>
                    {activeRemaining <= 0 ? "Ready" : "In progress"}
                </span>
            </div>
            <div className="jutsu-level-route" role="img" aria-label={`Level ${activeJutsuTraining.fromLevel} to level ${activeJutsuTraining.toLevel}`}>
                <strong>Lv {activeJutsuTraining.fromLevel}</strong>
                <div className="jutsu-progress-track" aria-hidden="true"><span style={{ width: `${activeProgress}%` }} /></div>
                <strong>Lv {activeJutsuTraining.toLevel}</strong>
            </div>
            <div className="jutsu-session-metrics">
                <span><small>Time remaining</small><strong>{activeRemaining > 0 ? formatTrainingTime(activeRemaining) : "Complete"}</strong></span>
                <span><small>Paid</small><strong>{lessonPrice(activeJutsuTraining)}</strong></span>
            </div>
            <p className="jutsu-session-message">
                {activeRemaining > 0
                    ? "Your lesson is saved. You can leave this screen and return when it finishes."
                    : autoSettle
                        ? queued ? "Complete. Starting the queued lesson." : "Complete. Claiming your new level."
                        : queued ? "Claim this level to start the queued lesson." : "Lesson complete. Claim the level when ready."}
            </p>
            <div className="jutsu-action-row">
                {!autoSettle && (
                    <button className="jutsu-primary-action" type="button" onClick={completePaidJutsuTraining} disabled={activeRemaining > 0 || !!jutsuAction}>
                        {jutsuAction === "claim" ? "Claiming…" : activeRemaining > 0 ? "Claim when ready" : "Claim jutsu level"}
                    </button>
                )}
                {activeRemaining > 0 && !queued && (
                    <button className="jutsu-secondary-action" type="button" onClick={cancelPaidJutsuTraining} disabled={!!jutsuAction}>Cancel · 50% refund</button>
                )}
                {activeRemaining > 0 && activeJutsuTraining.serverToken && (
                    <button className="jutsu-finish-action" type="button" onClick={finishWithRyo} disabled={!!jutsuAction || character.ryo < jutsuRyoFinishCost(activeRemaining)}>
                        {jutsuAction === "finish" ? "Finishing…" : `Finish now · ${jutsuRyoFinishCost(activeRemaining).toLocaleString()} ryo`}
                    </button>
                )}
            </div>
            {queued ? (
                <div className="jutsu-queue-card">
                    <div><span className="jutsu-eyebrow"><GiFastForwardButton /> Up next</span><strong>{queued.label}</strong></div>
                    <span>Lv {queued.fromLevel} → {queued.toLevel}</span>
                    <span>{lessonPrice(queued)} paid · {lessonMinutes(queued.durationMs)}</span>
                    {activeJutsuTraining.serverToken && <button type="button" onClick={cancelQueuedJutsuTraining} disabled={!!jutsuAction}>{jutsuAction === "cancel-queue" ? "Removing…" : "Remove · full refund"}</button>}
                </div>
            ) : (
                <div className="jutsu-queue-empty">
                    <div>
                        <span className="jutsu-eyebrow">Queue slot{queueSeal && selectedJutsu ? ` · ${selectedJutsu.name}` : ""}</span>
                        <p>{queueHint || `Lv ${queueLevel} → ${queueLevel + 1} · ${queuePrice} · ${lessonMinutes(jutsuTrainingDuration(queueLevel))}`}</p>
                        {!queueHint && queueBalance < queueCost && (altQueuePrice == null || character.ryo < altQueuePrice) && <p>Insufficient funds for this lesson.</p>}
                    </div>
                    <div className="jutsu-queue-actions">
                        <button type="button" onClick={() => void queueNextJutsuTraining()} disabled={!!queueHint || queueBalance < queueCost || !!jutsuAction}>
                            {jutsuAction === "queue" ? "Saving queue…" : queueSeal
                                ? `Queue for ${queuePrice}` : `Queue ${selectedJutsu ? selectedJutsu.name : "selected jutsu"}`}
                        </button>
                        {altQueuePrice != null && !queueHint && (
                            <button type="button" onClick={() => void queueNextJutsuTraining(true)} disabled={character.ryo < altQueuePrice || !!jutsuAction}>
                                Or queue for {altQueuePrice.toLocaleString()} ryo
                            </button>
                        )}
                    </div>
                </div>
            )}
        </section>
    ) : showAcademyJutsuHint ? (
        <div className="academy-inline-callout academy-jutsu-callout">
            <strong>Academy Training:</strong> your bloodline gave you starter jutsu. Unlock one more here, then equip it from Profile so it appears in your battle loadout.
        </div>
    ) : null;

    // Past the ryo cap the next lesson (if any) is a Seal lesson; with none, the
    // card says so instead of pricing a ryo lesson that can't exist.
    const selectedSealLesson = selectedMastery && selectedMastery.level >= ryoTrainCap ? sealLessonFrom(selectedMastery.level, character) : null;
    const selectedAtCap = !!selectedMastery && selectedMastery.level >= ryoTrainCap && !selectedSealLesson;
    // Capped by RANK rather than by the lesson ladder: battles can't raise it
    // either (mastery XP stops at the rank cap), so the way forward is ranking up.
    const rankCapped = (level: number) => level < 40 && level >= jutsuLevelCapForLevel(Number(character.level) || 1);
    const selectedRankCapped = selectedAtCap && rankCapped(selectedMastery!.level);
    const selectedInsufficientRyo = selectedSealLesson
        ? (character.honorSeals ?? 0) < selectedSealLesson.cost
        : !!selectedMastery && selectedMastery.level > 0 && character.ryo < selectedCost;

    return (
        <div className="card jutsu-training-screen">
            <div className="jutsu-hall-actions">
                <BackToVillageButton onClick={onBack} label="← Back" />
                {character.name !== "Admin 1" && character.name !== "Admin 2" && (
                    <ScreenHint screen="jutsuTraining" character={character} updateCharacter={updateCharacter} placement="inline" />
                )}
            </div>

            <header className="jutsu-hall-hero">
                <span className="jutsu-eyebrow">Technique development</span>
                <h2><GameLettering text="Jutsu Training Hall" /></h2>
                <p>Study techniques with ryo through level 30, then with Honor Seals or ryo through level 40. Mastery from levels 41–50 is earned in battle.</p>
                <div className="jutsu-hall-stats" role="group" aria-label="Training hall status">
                    <span><small>Hall cap</small><strong>Lv {sealLessonCap(character)}</strong></span>
                    <span><small>Available ryo</small><strong>{character.ryo.toLocaleString()}</strong></span>
                    <span><small>Elements</small><strong>{ownedElements.length ? ownedElements.join(" · ") : "None awakened"}</strong></span>
                    <span><small>Speed bonus</small><strong>+{jutsuTrainingBonus.toFixed(2)}%</strong></span>
                </div>
            </header>

            {jutsuNotice && (
                <div ref={jutsuNoticeRef} className={`jutsu-notice ${jutsuNotice.tone}`} role={jutsuNotice.tone === "error" ? "alert" : "status"} aria-live="polite">
                    <strong>{jutsuHallNoticeTitle(jutsuNotice.tone)}</strong>
                    <span>{jutsuNotice.message}</span>
                    <button type="button" aria-label="Dismiss training notice" onClick={() => setJutsuNotice(null)}>×</button>
                </div>
            )}

            {(warMorale.morale !== "none" || warMorale.ashfallActive || lockedElementCount > 0) && (
                <div className="jutsu-hall-alerts">
                    {warMorale.morale !== "none" && <p className={moraleIsPositive ? "positive" : "negative"}>{moraleMessage}</p>}
                    {warMorale.ashfallActive && <p className="negative">Ashfall affects {character.village}: training gains are 5% lower and jutsu lessons take 5% longer until {new Date(warMorale.ashfallUntil).toLocaleDateString()}.</p>}
                    {lockedElementCount > 0 && <p>{lockedElementCount} techniques remain hidden until their element is awakened.</p>}
                </div>
            )}

            <div className={`jutsu-training-dashboard${activeJutsuTraining ? " has-session" : ""}`}>
                {activeTrainingPanel}
                <section className="jutsu-plan-card" aria-labelledby="jutsu-plan-title">
                    <div className="jutsu-panel-title-row">
                        <div>
                            <span className="jutsu-eyebrow">Selected curriculum</span>
                            <h3 id="jutsu-plan-title">{selectedJutsu?.name ?? "Choose a technique"}</h3>
                        </div>
                        {selectedMastery && <span className="jutsu-status-chip">Lv {selectedMastery.level}</span>}
                    </div>
                    {selectedJutsu && selectedMastery ? (
                        <>
                            <div className="jutsu-plan-preview">
                                <span className="jutsu-plan-art">{selectedArt ? <JutsuImage src={selectedArt} /> : selectedJutsu.type.slice(0, 3).toUpperCase()}</span>
                                <div>
                                    <span>{selectedJutsu.type} · {selectedJutsu.element}{bloodlineLabel(selectedJutsu) && <em className="jutsu-plan-bloodline"> · {bloodlineLabel(selectedJutsu)}</em>}</span>
                                    <strong>{selectedAtCap ? `Level ${selectedMastery.level}` : `Level ${selectedMastery.level} → ${selectedMastery.level + 1}`}</strong>
                                    <small>{selectedRankCapped ? "Your rank caps this jutsu. Rank up to keep training" : selectedAtCap ? "Battle-earned mastery from here" : selectedSealLesson ? "Honor Seals or ryo · one mastery level" : "One complete mastery level"}</small>
                                </div>
                            </div>
                            {!selectedAtCap && (
                                <div className="jutsu-plan-metrics">
                                    <span><small>Tuition</small><strong>{selectedMastery.level === 0 ? "Free" : selectedSealLesson ? `${selectedSealLesson.cost} Honor Seals` : `${selectedCost.toLocaleString()} ryo`}</strong></span>
                                    <span><small>Duration</small><strong>{selectedMastery.level === 0 ? "Instant" : lessonMinutes(selectedDuration)}</strong></span>
                                    <span><small>Reward</small><strong>+1 level</strong></span>
                                </div>
                            )}
                            <button
                                className={`jutsu-primary-action jutsu-start-action${showAcademyJutsuHint && selectedMastery.level === 0 ? " academy-click-target" : ""}`}
                                data-academy-hint={showAcademyJutsuHint && selectedMastery.level === 0 ? "Next · unlock this" : undefined}
                                data-academy-autoscroll={showAcademyJutsuHint && selectedMastery.level === 0 ? "true" : undefined}
                                type="button"
                                onClick={startPaidJutsuTraining}
                                disabled={!!jutsuAction || !!activeJutsuTraining || selectedAtCap || selectedInsufficientRyo}
                            >
                                {jutsuAction === "start"
                                    ? "Saving lesson…"
                                    : activeJutsuTraining
                                        ? "Another lesson is active"
                                        : selectedAtCap
                                            ? selectedRankCapped ? "Rank up to train further" : "Battle training required"
                                            : selectedSealLesson
                                                ? selectedInsufficientRyo
                                                    ? `Need ${(selectedSealLesson.cost - (character.honorSeals ?? 0)).toLocaleString()} more Honor Seals`
                                                    : `Pay ${selectedSealLesson.cost} Honor Seals & train`
                                                : selectedInsufficientRyo
                                                    ? `Need ${(selectedCost - character.ryo).toLocaleString()} more ryo`
                                                    : selectedMastery.level === 0
                                                        ? "Unlock level 1 · free"
                                                        : `Pay ${selectedCost.toLocaleString()} ryo & train`}
                            </button>
                            {selectedSealLesson && !activeJutsuTraining && (
                                <button type="button" onClick={() => void startPaidJutsuTraining(true)}
                                    disabled={!!jutsuAction || character.ryo < highRyoCost(selectedMastery.level)}>
                                    Or pay {highRyoCost(selectedMastery.level).toLocaleString()} ryo
                                </button>
                            )}
                            <p className="jutsu-plan-footnote">Lesson purchases and collected mastery are saved to your character.</p>
                        </>
                    ) : <p className="jutsu-plan-empty">Choose a technique from the library below to preview its next lesson.</p>}
                </section>
            </div>

            <div className="jutsu-seal-wrap">
                <JutsuSealPanel character={character} onVersionedCharacter={onVersionedCharacter}
                    busy={!!jutsuAction} beginJutsuAction={beginJutsuAction} endJutsuAction={endJutsuAction}
                    selectedJutsu={selectedJutsu ?? null} selectedMastery={selectedMastery} activeJutsuTraining={activeJutsuTraining} setActiveJutsuTraining={setActiveJutsuTraining} />
            </div>

            <section className="jutsu-library" aria-labelledby="jutsu-library-title">
                <div className="jutsu-library-heading">
                    <div><span className="jutsu-eyebrow">Technique archive</span><h3 id="jutsu-library-title">Choose your next jutsu</h3></div>
                    <p>Select a card to update the curriculum panel. Use the filters to narrow a large collection.</p>
                </div>
                <JutsuDropdownList
                    jutsus={availableJutsus}
                    label="Jutsu library"
                    emptyText={ownedElements.length ? "No jutsu match your awakened elements." : "Awaken an element at the Awakening Stone before training elemental jutsu."}
                    selectedJutsuId={selectedJutsuId}
                    highlightJutsuId={showAcademyJutsuHint && selectedMastery?.level !== 0 ? academyUntrainedJutsuId : undefined}
                    renderDetails={renderJutsuDetails}
                    bloodlineJutsuNames={bloodlineJutsuNames}
                    viewToggle
                    onSelectJutsu={(jutsu) => setSelectedJutsuId(jutsu.id)}
                    // Tapping a card only selects it; players found the
                    // automatic popup intrusive. The card's "?" (shown where the
                    // side details panel is hidden, <=800px) opens the details.
                    onShowInfo={(jutsu) => setMobileJutsuInfoId(jutsu.id)}
                />
            </section>

            <Modal
                open={mobileInfoJutsu !== null}
                onClose={() => setMobileJutsuInfoId(null)}
                title={mobileInfoJutsu?.name ?? "Jutsu information"}
                size="md"
                className="jutsu-mobile-info-modal"
            >
                {mobileInfoJutsu && mobileInfoMastery && (
                    <div className="jutsu-mobile-info-content">
                        <div className="jutsu-mobile-info-hero">
                            <span>{mobileArt ? <JutsuImage src={mobileArt} /> : mobileInfoJutsu.type.slice(0, 3).toUpperCase()}</span>
                            <div><strong>{mobileInfoJutsu.name}</strong><small>{mobileInfoJutsu.type} · {mobileInfoJutsu.element} · Level {mobileInfoMastery.level}</small></div>
                        </div>
                        {renderJutsuDetails(mobileInfoJutsu)}
                        <button
                            className={`jutsu-mobile-train-action${showAcademyJutsuHint && mobileInfoMastery.level === 0 ? " academy-click-target" : ""}`}
                            data-academy-hint={showAcademyJutsuHint && mobileInfoMastery.level === 0 ? "Next · unlock this" : undefined}
                            type="button"
                            disabled={!!jutsuAction || !!activeJutsuTraining || mobileInfoAtCap || mobileInfoInsufficientRyo}
                            onClick={() => {
                                setMobileJutsuInfoId(null);
                                void startPaidJutsuTraining(false, mobileInfoJutsu.id);
                            }}
                        >
                            {jutsuAction === "start"
                                ? "Saving lesson…"
                                : activeJutsuTraining
                                    ? "Another lesson is active"
                                    : mobileInfoAtCap
                                        ? rankCapped(mobileInfoMastery.level) ? "Rank up to train further" : "Battle training required"
                                        : mobileInfoSealLesson
                                            ? mobileInfoInsufficientRyo
                                                ? `Need ${(mobileInfoSealLesson.cost - (character.honorSeals ?? 0)).toLocaleString()} more Honor Seals`
                                                : `Train · ${mobileInfoSealLesson.cost} Honor Seals`
                                            : mobileInfoInsufficientRyo
                                                ? `Need ${(mobileInfoCost - character.ryo).toLocaleString()} more ryo`
                                                : mobileInfoMastery.level === 0
                                                    ? "Unlock level 1 · free"
                                                    : `Train · ${mobileInfoCost.toLocaleString()} ryo`}
                        </button>
                        {mobileInfoSealLesson && !activeJutsuTraining && (
                            <button className="jutsu-mobile-train-action" type="button"
                                disabled={!!jutsuAction || character.ryo < highRyoCost(mobileInfoMastery.level)}
                                onClick={() => {
                                    setMobileJutsuInfoId(null);
                                    void startPaidJutsuTraining(true, mobileInfoJutsu.id);
                                }}>
                                Or train for {highRyoCost(mobileInfoMastery.level).toLocaleString()} ryo
                            </button>
                        )}
                    </div>
                )}
            </Modal>
        </div>
    );
}
