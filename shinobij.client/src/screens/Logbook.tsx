import { GameLettering } from "../components/GameLettering";
import { gainXp } from "../lib/character-level-projection";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import "../styles/hub-screens-skin.css";
import type React from "react";
import type { Screen } from "../types/core";
import type { BeginCharacterSync, Character, VersionedCharacterCommit } from "../types/character";
import type { CreatorAi } from "../types/creator-ai";
import type { CreatorMission, CreatorRaid } from "../types/missions";
import type { Jutsu, SavedBloodline } from "../types/combat";
import { CardVisual } from "../components/Marks";
import { GameArtIcon } from "../components/GameArtIcon";
import { gameConfirm } from "../components/GameAlert";
import { gameToast } from "../components/GameToast";
import { LogbookCareerRecord } from "../components/LogbookCareerRecord";
import { DAILY_MISSION_LIMIT, FIELD_MISSION_STAT_POINTS } from "../constants/game";
import { missionStatPointText } from "../lib/progression-dials";
import { builtinFetchMissions, fieldMissionNextAction, mergeBuiltinMissions, missionRaidProgressKey, missionRaidRequirement } from "../data/missions";
import { rewardSummary, statPointNote } from "../lib/currency";
import { boostAmount, getMissionRewardBonus } from "../lib/village-upgrades";
import { clampNumber, currentDateKey } from "../lib/utils";
import { getActiveAuraSphereBonuses } from "../lib/aura-sphere";
import { hasDailyMissionSlot } from "../lib/character-progress";
import { getAllJutsus, liveEquippedJutsuIds } from "../lib/jutsu-loadout";
import { buildLogbookObjectives, currentLogbookObjective, objectiveComplete, type LogbookObjective, type ObjectiveRequirement } from "../lib/logbook-objectives";
import { postClaimMission, applyServerMissionReward, claimReasonMessage, claimHttpFailureMessage } from "../lib/claim-mission";
import { commitAuthoritativeMissionClaim } from "../lib/versioned-mission-claim";
import {
    type CreatorEvent
} from "../App";
import { activeVillageWarsFor, loadVillageState, VILLAGE_WAR_DAILY_MISSIONS, VILLAGE_WAR_MISSION_DAMAGE, VILLAGE_WAR_RAIDS_PER_MISSION } from "../lib/world-state";
import { applyVillageWarMissionDamage } from "../lib/village-war-mission-damage";
import { requestAiFight } from "../lib/ai-fight-request";
import { missionClaimActionScope } from "../lib/action-deadline-store";
import { setSectorTravelIntent } from "../lib/sector-return";
import { useActionDeadline } from "../lib/use-action-deadline";
import { claimWarMissionServer } from "../lib/world-reward-api";
import { passRankExamServer } from "../lib/exam-api";
import { postFieldTrail, type FieldTrailResult } from "../lib/field-trail-api";
import { useFieldTrailRefreshVersion } from "../lib/use-field-trail-refresh";
import { CAREER_MILESTONES } from "../../../shared/career-milestones";
import { achievementBadgeSrc } from "../lib/achievement-badge";
import { logbookPriority } from "../lib/logbook-priority";
import { compactAcademyLevel, COMPACT_MIN_LEVEL } from "../../../shared/compact-entry";
import { CompactJournal } from "../features/compact/CompactJournal";
import "../styles/logbook-career.css";
import { Modal } from "../components/ui/Modal";
import { openAwakeningStone, openGoal } from "../lib/activity-spine-navigation";

// Folded from shared/compact-entry.ts COMPACT_ENABLED by vite.config.ts.
const CompactEntry = import.meta.env.VITE_COMPACT_ENABLED === '1'
    ? lazy(() => import('../features/compact/CompactEntry')) : null;

export function Logbook({
    character,
    updateCharacter,
    creatorAis,
    savedBloodlines,
    creatorJutsus,
    creatorMissions,
    creatorEvents,
    creatorRaids,
    acceptedMissionIds,
    setAcceptedMissionIds,
    missionProgress,
    currentSector = 0,
    setMissionProgress,
    setScreen,
    onVersionedCharacter,
    onServerVersion,
    beginCharacterSync,
    onCompactBattleActive,
    onCompactSceneActive,
}: {
    character: Character;
    updateCharacter: React.Dispatch<React.SetStateAction<Character | null>>;
    creatorAis: CreatorAi[];
    savedBloodlines: SavedBloodline[];
    creatorJutsus: Jutsu[];
    creatorMissions: CreatorMission[];
    creatorEvents: CreatorEvent[];
    creatorRaids: CreatorRaid[];
    acceptedMissionIds: string[];
    setAcceptedMissionIds: React.Dispatch<React.SetStateAction<string[]>>;
    missionProgress: Record<string, number>;
    currentSector?: number;
    setMissionProgress: React.Dispatch<React.SetStateAction<Record<string, number>>>;
    setScreen: (screen: Screen) => void;
    onVersionedCharacter: VersionedCharacterCommit;
    onServerVersion: (version: unknown) => boolean;
    beginCharacterSync: BeginCharacterSync;
    onCompactBattleActive?: (active: boolean) => void;
    onCompactSceneActive?: (active: boolean) => void;
    // Adopt the save version returned by the server-settled war-mission claim,
    // so the next autosave isn't rejected as stale.
}) {
    const onVersionedCharacterRef = useRef(onVersionedCharacter);
    useLayoutEffect(() => { onVersionedCharacterRef.current = onVersionedCharacter; }, [onVersionedCharacter]);
    const [ceremony, setCeremony] = useState<{ title: string; prestige: boolean; examKey: string } | null>(null);
    const ceremonyReturnRef = useRef<HTMLElement | null>(null);
    const [warMissionPending, setWarMissionPending] = useState(false);
    const claimCooldownMs = useActionDeadline(missionClaimActionScope(character.name));
    const [fieldTrailPending, setFieldTrailPending] = useState<string | null>(null);
    const fieldClaimInFlight = useRef(false);
    const [claimingFieldMissionId, setClaimingFieldMissionId] = useState<string | null>(null);
    const missionRewardBonus = getMissionRewardBonus(character) + getActiveAuraSphereBonuses(character).missionRewardPercent;
    const defeatedAiIds = character.defeatedAiIds ?? [];
    const availableLogbookMissions = mergeBuiltinMissions(creatorMissions);
    const assignedMissions = acceptedMissionIds
        .map((id) => availableLogbookMissions.find((mission) => mission.id === id))
        .filter((mission): mission is CreatorMission => Boolean(mission));
    const acceptedFieldMissionKey = acceptedMissionIds
        .filter((id) => builtinFetchMissions.some((mission) => mission.id === id))
        .sort()
        .join("|");
    const acceptedFieldMissionIds = acceptedFieldMissionKey ? acceptedFieldMissionKey.split("|") : [];
    const fieldTrailRefreshVersion = useFieldTrailRefreshVersion(character.name, acceptedFieldMissionIds);
    const acceptedFieldRunKey = acceptedFieldMissionIds
        .map((id) => `${id}:${character.serverFieldMissionRuns?.[id]?.runId ?? ""}`)
        .join("|");
    const fieldTrailScope = `${character.name.trim().toLowerCase()}|${acceptedFieldMissionKey}|${acceptedFieldRunKey}`;
    const fieldTrailScopeRef = useRef(fieldTrailScope);
    useLayoutEffect(() => { fieldTrailScopeRef.current = fieldTrailScope; }, [fieldTrailScope]);
    const dailyMissions = availableLogbookMissions.filter((mission) => mission.rank === "Daily");
    const logbookEvents = creatorEvents.filter((event) => (event.eventKind ?? "reward") !== "visualNovel");
    const logbookRaids = creatorRaids;
    const activeVillageWar = activeVillageWarsFor(character.village)[0];
    const activeVillageWarEnemy = activeVillageWar?.villages.find(village => village !== character.village);
    const todayWarProgress = character.villageWarMissionDate === currentDateKey() ? character.villageWarRaidProgress ?? 0 : 0;
    const todayWarCompleted = character.villageWarMissionDate === currentDateKey() ? character.villageWarMissionsCompleted ?? 0 : 0;
    const villageWarDailyMissions = Array.from({ length: VILLAGE_WAR_DAILY_MISSIONS }, (_, index) => ({
        index,
        title: `Village War Raid Mission ${index + 1}`,
        progress: clampNumber(todayWarProgress - index * VILLAGE_WAR_RAIDS_PER_MISSION, 0, VILLAGE_WAR_RAIDS_PER_MISSION),
        complete: todayWarCompleted > index,
    }));
    // Count only slots that resolve to a real jutsu: a deleted custom jutsu
    // leaves a dead id behind that combat skips, so the raw array length
    // would credit a loadout slot the player cannot actually field. Idle regen
    // replaces `character` every second while a vital is below max, so this is
    // keyed on the only fields it reads: getAllJutsus reads bloodline +
    // equippedBloodlineId, and the count reads equippedJutsuIds.
    const { bloodline: characterBloodline, equippedBloodlineId, equippedJutsuIds } = character;
    const equippedJutsuCount = useMemo(
        () => liveEquippedJutsuIds(
            getAllJutsus(savedBloodlines, creatorJutsus, character),
            equippedJutsuIds,
        ).length,
        // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the fields read (see above)
        [savedBloodlines, creatorJutsus, characterBloodline, equippedBloodlineId, equippedJutsuIds],
    );
    // Structured progression objectives (Academy checklist + rank exams) are
    // built by the shared lib so the Daily Briefing surfaces the same data and
    // the requirement definitions live in one place. Only the env facts the pure
    // builder can't derive from the save are supplied here.
    const objectiveContext = {
        examProctorExists: creatorAis.some((ai) => ai.id === "builtin-ai-exam-proctor"),
        rogueNinjaExists: creatorAis.some((ai) => ai.id === "builtin-ai-rogue-ninja"),
        isKage: character.level >= 80 && loadVillageState(character.village).seatedKage?.toLowerCase() === character.name.toLowerCase(),
        equippedJutsuCount,
    };
    const objectives = buildLogbookObjectives(character, { ...objectiveContext, previewAdvancement: true });
    const currentObjective = currentLogbookObjective(character, objectiveContext);
    const academyChecklist = objectives.find((o) => o.kind === "academy") ?? null;
    const academyComplete = academyChecklist ? objectiveComplete(academyChecklist) : false;
    const chapterObjectives = objectives.filter((o) => o.kind === "chapter");
    const examMissions = objectives.filter(
        (o): o is LogbookObjective & { examKey: string } => o.kind === "exam" && o.examKey !== undefined,
    );
    const blockingExams = examMissions.filter((exam) => exam.progressionImpact === "blocking");
    const prestigeMilestones = examMissions.filter((exam) => exam.progressionImpact === "prestige");
    const ceremonyMilestone = CAREER_MILESTONES.find((milestone) => milestone.examKey === ceremony?.examKey);
    const priority = logbookPriority(character, objectives, currentObjective);
    const nextRequirement = priority?.requirements.find((requirement) => requirement.progress < requirement.target);
    const priorityIsHold = priority?.progressionImpact === "blocking" && character.level >= priority.unlockLevel;
    const priorityLabel = priorityIsHold ? "Continue your advancement"
        : priority?.progressionImpact === "prestige" ? "An optional distinction"
        : priority?.kind === "exam" ? "Prepare for your next advancement" : "Your next milestone";
    const priorityHeading = priority ? "Your next milestone" : "Your advancement is open";
    // During the guided Academy the coach's button is the one next step, so the
    // Logbook only shows the goals (no buttons of its own competing with it).
    // Same rule as isAcademyOnboardingActive (any step but "done"), inlined so
    // this lazy screen does not split lib/onboarding-step into a startup chunk.
    const academyGuided = Boolean(character.onboardingStep) && character.onboardingStep !== "done";

    function openAchievements() {
        try { sessionStorage.setItem("profile.initialTab", "achievements"); } catch { /* Profile remains reachable without storage. */ }
        setScreen("profile");
    }

    function reviewPriority() {
        if (!priority) return;
        // A reward has no section of its own here; its button goes to the claim.
        if (priority.kind === "reward") { openAwakeningStone(setScreen); return; }
        const section = document.getElementById(`logbook-${priority.id}`);
        section?.scrollIntoView({ block: "start" });
        section?.focus({ preventScroll: true });
    }

    // Paid once the server applied it, even when this commit is refused as stale
    // (see Missions.tsx), so every caller finishes its step after this.
    function applySuccessfulMissionClaim(result: Extract<NonNullable<Awaited<ReturnType<typeof postClaimMission>>>, { applied: true }>): void {
        if (commitAuthoritativeMissionClaim(result, onVersionedCharacter) !== null) return;
        if (!onServerVersion(result._saveVersion)) return;
        updateCharacter((prev) => (prev ? applyServerMissionReward(prev, result, gainXp) : prev));
    }

    // Server-authoritative field claims. Unknown/creator-authored mission ids are
    // rejected by the server instead of paid locally.
    async function claimMission(mission: CreatorMission) {
        if (fieldClaimInFlight.current) return;
        fieldClaimInFlight.current = true;
        setClaimingFieldMissionId(mission.id);
        try {
            await claimMissionOnce(mission);
        } finally {
            fieldClaimInFlight.current = false;
            setClaimingFieldMissionId(null);
        }
    }

    async function claimMissionOnce(mission: CreatorMission) {
        if (claimCooldownMs > 0) return;
        const progress = missionProgress[mission.id] ?? 0;
        const raidReq = missionRaidRequirement(mission);
        const raidProgress = missionProgress[missionRaidProgressKey(mission.id)] ?? 0;
        if (progress < mission.exploreCount) return alert(`Explore Sector ${mission.targetSector} ${mission.exploreCount - progress} more time(s).`);
        if (raidProgress < raidReq) return alert(`Raid one of the other three villages ${raidReq - raidProgress} more time(s).`);
        if (!hasDailyMissionSlot(character)) return alert(`Daily mission limit reached (${DAILY_MISSION_LIMIT}/${DAILY_MISSION_LIMIT}). Resets at midnight UTC.`);
        const result = await postClaimMission(character.name, "field", mission.id);
        if (result === null) return alert("Could not reach the server. Try again.");
        if (result.ok === false) return alert(claimHttpFailureMessage(result));
        if (result.applied === true) {
            applySuccessfulMissionClaim(result);
            setAcceptedMissionIds((prev) => prev.filter((id) => id !== mission.id));
            setMissionProgress((prev) => ({ ...prev, [mission.id]: 0, [missionRaidProgressKey(mission.id)]: 0 }));
            alert(`${mission.name} complete. ${statPointNote(result.reward.statPoints)}${rewardSummary(result.reward.ryo, result.reward.stamina, result.reward.currency, character)}.${result.statBudget ? ` Stat points today: ${result.statBudget.spent} / ${result.statBudget.cap}.` : ""}`);
            return;
        }
        if (result.applied === false) {
            if (result.reason === "already-claimed-today"
                || result.reason === "already-claimed"
                || result.reason === "not-accepted") {
                const state = await postFieldTrail({ playerName: character.name, missionId: mission.id, action: "state" });
                if (!adoptFieldTrail(state)) {
                    return alert("The reward status is still syncing with the Mission Hall. Try Claim again to reconcile it safely.");
                }
                return alert(claimReasonMessage(result.reason, result));
            }
            if (result.serverProgress) {
                const { exploreCount, raidCount } = result.serverProgress;
                setMissionProgress((prev) => ({
                    ...prev,
                    [mission.id]: Math.min(mission.exploreCount, Math.max(0, exploreCount)),
                    [missionRaidProgressKey(mission.id)]: Math.min(raidReq, Math.max(0, raidCount)),
                }));
                return alert(`The Mission Hall corrected this contract to ${exploreCount}/${mission.exploreCount} sweeps${raidReq > 0 ? ` and ${raidCount}/${raidReq} village raids` : ""}. Explore Sector ${mission.targetSector} if needed${raidReq > 0 ? ", then raid one of the other three villages for any remaining raid count" : ""} before claiming again.`);
            }
            return alert(claimReasonMessage(result.reason, result));
        }
    }

    const adoptFieldTrail = useCallback((result: FieldTrailResult): boolean => {
        if (!result.character || !onVersionedCharacterRef.current(result.character, result._saveVersion)) return false;
        if (result.acceptedMissionIds) setAcceptedMissionIds(result.acceptedMissionIds);
        if (result.missionProgress) setMissionProgress(result.missionProgress);
        return true;
    }, [setAcceptedMissionIds, setMissionProgress]);

    async function acceptMission(mission: CreatorMission) {
        if (character.level < mission.levelReq) return alert(`Requires level ${mission.levelReq}.`);
        if (!builtinFetchMissions.some((entry) => entry.id === mission.id)) {
            return alert("This creator field mission is awaiting a published server contract. Nothing was accepted.");
        }
        if (acceptedMissionIds.includes(mission.id) || fieldTrailPending) return;
        if (!hasDailyMissionSlot(character)) return alert(`Daily mission limit reached (${DAILY_MISSION_LIMIT}/${DAILY_MISSION_LIMIT}). Resets at midnight UTC.`);
        setFieldTrailPending(mission.id);
        try {
            const result = await postFieldTrail({ playerName: character.name, missionId: mission.id, action: "accept" });
            const adopted = adoptFieldTrail(result);
            if (!result.ok) return alert(result.error === "mission_not_eligible"
                ? claimReasonMessage(result.reason ?? "not-yet-unlocked", result as Parameters<typeof claimReasonMessage>[1])
                : result.error ?? "The Mission Hall could not accept this contract.");
            if (!adopted) return alert("The Mission Hall accepted this contract, but your updated progress could not be loaded. Reopen the board to load it.");
            if (result.reason === "already-claimed-today") {
                return alert("That contract was already claimed today. The Mission Hall refreshed your ledger instead of accepting it again.");
            }
            if (!result.state) return alert("The Mission Hall did not issue an active run. Reopen the board before attempting this contract.");
            const raidReq = missionRaidRequirement(mission);
            alert(`${mission.name} accepted. Explore Sector ${mission.targetSector} ${mission.exploreCount} times${raidReq > 0 ? ` and raid a guard at any of the other three villages ${raidReq} time(s)` : ""}, then claim the reward.`);
        } finally {
            setFieldTrailPending(null);
        }
    }

    function startRaid(raid: CreatorRaid) {
        if (character.level < raid.levelReq) return alert(`Requires level ${raid.levelReq}.`);
        if (!raid.targetSector || !raid.aiProfileId) return alert("This raid has not been published with a verified guard and sector.");
        setSectorTravelIntent(character.name, raid.targetSector);
        setScreen("worldMap");
    }

    function goToWarGround() {
        if (!activeVillageWar) return alert("Your village is not in an active war.");
        setSectorTravelIntent(character.name, activeVillageWar.warGroundSector);
        setScreen("worldMap");
    }

    // The player half of this mission is settled by /api/village/war-mission —
    // every counter it awards is frozen by the save sanitizer, so the old inline
    // claim burned the day's stamp and paid nothing. Commit the reward FIRST,
    // then apply the war damage, so a claim the server refuses leaves the war
    // untouched. The damage is announced only once the server has accepted it:
    // the note says "HP -30" only on success and carries the server's refusal
    // otherwise.
    async function claimWarMission(index: number) {
        if (warMissionPending) return;
        setWarMissionPending(true);
        try {
            const settled = await claimWarMissionServer(character.name, index);
            if (!settled.character) {
                return alert(settled.error === "not-enough-raids"
                    ? "Raid the enemy village more times before claiming this mission."
                    : settled.error === "out-of-order"
                        ? "Claim earlier village war missions first."
                        : settled.error === "no-village"
                            ? "Your village is not in an active war."
                            : "The mission could not be claimed right now. Try again in a moment.");
            }
            // The server paid this claim even if a newer save was adopted first and
            // the commit is refused as stale. Its single-use token is the only way
            // the mission's war damage lands, so spend it either way; the
            // world-state write refuses a token minted for anyone else.
            onVersionedCharacter(settled.character, settled.saveVersion);
            const war = await applyVillageWarMissionDamage(settled.character, settled.warMissionToken);
            alert(war.note);
        } finally {
            setWarMissionPending(false);
        }
    }

    async function abandonMission(missionId: string) {
        if (fieldTrailPending) return;
        if (!builtinFetchMissions.some((entry) => entry.id === missionId)) {
            return alert("This assignment is not on the mission board any more, so it can't be abandoned.");
        }
        // Same danger confirm as the Hunter Board: the server zeroes this run's explore and raid progress.
        const missionName = availableLogbookMissions.find((mission) => mission.id === missionId)?.name;
        if (!await gameConfirm(`Abandon ${missionName ? `"${missionName}"` : "this contract"}? You'll lose your progress on this contract.`, { title: "Abandon contract", confirmLabel: "Abandon", danger: true })) return;
        setFieldTrailPending(missionId);
        try {
            const result = await postFieldTrail({ playerName: character.name, missionId, action: "abandon" });
            const adopted = adoptFieldTrail(result);
            if (!result.ok) alert(result.error ?? "The Mission Hall could not abandon this contract.");
            else if (!adopted) alert("The Mission Hall is still syncing this contract. Reopen the board to recover it.");
        } finally {
            setFieldTrailPending(null);
        }
    }

    // Same trap as Missions: adoptFieldTrail changes identity every App render,
    // so it is read through a ref to keep this sync from re-running (and
    // spending the field-trail rate limit) on every render.
    const adoptFieldTrailRef = useRef(adoptFieldTrail);
    useEffect(() => { adoptFieldTrailRef.current = adoptFieldTrail; }, [adoptFieldTrail]);
    useEffect(() => {
        const owner = character.name;
        const ids = acceptedFieldMissionKey ? acceptedFieldMissionKey.split("|") : [];
        if (ids.length === 0) return;
        let cancelled = false;
        const controller = new AbortController();
        const requestScope = fieldTrailScope;
        void (async () => {
            for (const missionId of ids) {
                if (cancelled || fieldTrailScopeRef.current !== requestScope) return;
                let result: FieldTrailResult;
                try { result = await postFieldTrail({ playerName: owner, missionId, action: "state" }, controller.signal); }
                catch { if (controller.signal.aborted) return; else continue; }
                if (cancelled || fieldTrailScopeRef.current !== requestScope) return;
                if (!adoptFieldTrailRef.current(result)) continue;
                if (result.migrated) gameToast("An older field contract was updated to the current rules.", { kind: "info" });
            }
        })();
        return () => { cancelled = true; controller.abort(); };
    }, [acceptedFieldMissionKey, acceptedFieldRunKey, character.name, fieldTrailRefreshVersion, fieldTrailScope]);

    function startExamFight(aiId: string) {
        const ai = creatorAis.find((candidate) => candidate.id === aiId);
        if (!ai) return alert("Exam AI is not available.");
        // A practice bout: `practice` grants nothing on either route (see
        // lib/ai-fight-settle) — the exam is a skill check, not a faucet.
        requestAiFight({
            opponentId: ai.id,
            opponentLevel: ai.level ?? character.level,
            battleKind: "practice",
            opponentName: ai.name,
            enemyAvatar: ai.image,
        });
    }

    // Academy graduation capstone — one-time, server-authoritative reward for
    // finishing all of the Academy Training goals. Mirrors claimAcademyTrial in
    // Missions.tsx: the client posts only the type/id, the server resolves the
    // sealed reward (XP + ryo + stamina + Fate Shards), enforces the one-time
    // latch, and returns the amounts we mirror locally.
    async function claimAcademyReward() {
        if (claimCooldownMs > 0) return;
        const result = await postClaimMission(character.name, "academy-checklist", "academy-checklist");
        if (result === null) return alert("Could not reach the server. Try again.");
        if (result.ok === false) return alert(claimHttpFailureMessage(result));
        if (result.applied === false) return alert(claimReasonMessage(result.reason));
        applySuccessfulMissionClaim(result);
        const shards = result.reward.currency?.fateShards ?? 0;
        alert(`Academy Training complete! +${result.reward.statPoints ?? 0} stat points, +${result.reward.ryo} ryo, +${result.reward.stamina} stamina${shards ? `, +${shards} Fate Shards` : ""}. Keep following your Logbook path toward Genin.`);
    }

    function renderRequirement(requirement: ObjectiveRequirement, readOnly = false) {
        const complete = requirement.progress >= requirement.target;
        const progressText = requirement.target === 1
            ? complete ? "Complete" : "Incomplete"
            : `${Math.min(requirement.progress, requirement.target)}/${requirement.target}`;
        return (
            <div key={requirement.label} className={`logbook-requirement-card${complete ? " complete" : ""}`}>
                <h4><span>{complete ? "Done" : "Open"}</span>{requirement.label}</h4>
                <p>{progressText}{requirement.detail ? ` | ${requirement.detail}` : ""}</p>
                <div className="mission-progress" role="progressbar" aria-label={requirement.label}
                    aria-valuenow={Math.min(requirement.progress, requirement.target)} aria-valuemax={requirement.target}
                    aria-valuetext={progressText}><span style={{ width: `${Math.min(100, (requirement.progress / requirement.target) * 100)}%` }}></span></div>
                {!readOnly && requirement.aiId && !complete && <button onClick={() => startExamFight(requirement.aiId as string)}>Fight {requirement.label.replace("Defeat ", "")}</button>}
                {!readOnly && !academyGuided && requirement.goScreen && !complete && <button onClick={() => openGoal(setScreen, requirement.goScreen as Screen, requirement.intent)}>{requirement.goLabel ?? "Go"}</button>}
            </div>
        );
    }

    function renderExam(exam: LogbookObjective & { examKey: string }) {
        const passed = (character.examsPassed ?? []).includes(exam.examKey);
        const complete = objectiveComplete(exam);
        const prestige = exam.progressionImpact === "prestige";
        const isBlocking = !prestige && !passed && character.level >= exam.unlockLevel;
        const upcoming = character.level < exam.unlockLevel;
        const milestone = CAREER_MILESTONES.find((entry) => entry.examKey === exam.examKey);
        return (
            <section className="summary-box mission-board-section" key={exam.id} id={`logbook-${exam.id}`} tabIndex={-1}>
                <h3>{exam.title} {prestige ? <small className="activity-spine-returner">Optional Prestige</small> : null} {passed ? "✓" : ""}</h3>
                {!passed && exam.summary && <p className="hint">{exam.summary}</p>}
                {passed
                    ? <p className="hint"><strong>{prestige ? "Distinction earned" : "Passed"}</strong>{milestone ? ` · ${milestone.name}` : ""}</p>
                    : prestige
                    ? <p className="hint">Recognition of your service. This distinction does not block leveling, stats, jutsu, or content.</p>
                    : <p className="hint">Progression hold: level {exam.unlockLevel}. Status: <strong>{upcoming ? "Upcoming. Prepare now" : complete ? "Ready to pass" : "In progress"}</strong></p>}
                {isBlocking && !complete && <p style={{ color: "var(--red-400)", fontWeight: "bold" }}>You cannot level past {exam.unlockLevel} until you pass this exam.</p>}
                {passed ? <details className="logbook-completed-requirements"><summary>Review exam requirements</summary><p className="hint">Current progress is shown below. This milestone is already earned; you do not need to repeat these requirements.</p><div className="location-grid">{exam.requirements.map((requirement) => renderRequirement(requirement, true))}</div></details>
                    : <div className="location-grid">{exam.requirements.map((requirement) => renderRequirement(requirement))}</div>}
                {!passed && <div className="menu">
                    <button disabled={upcoming || !complete} onClick={() => {
                        void passRankExamServer(character.name, exam.examKey).then((next) => {
                            ceremonyReturnRef.current = document.getElementById(`logbook-${exam.id}`);
                            updateCharacter(next);
                            setCeremony({ title: exam.title, prestige, examKey: exam.examKey });
                        }).catch((error) => alert(error instanceof Error ? error.message : "Rank exam could not be verified."));
                    }}>{upcoming ? `Opens at level ${exam.unlockLevel}` : complete ? prestige ? "Claim distinction" : `Pass ${exam.title}` : "Requirements incomplete"}</button>
                </div>}
            </section>
        );
    }

    // Check before the lazy boundary so unavailable cases never flash a placeholder.
    const compactAvailable = character.level >= COMPACT_MIN_LEVEL || (compactAcademyLevel(character.level)
        && (!character.firstContract || !!character.firstContract.acknowledgedAt));

    return (
        <div className="card logbook-screen">
            <h2><GameLettering text="Logbook" /></h2>
            {CompactEntry && compactAvailable && !ceremony && !academyGuided && <Suspense fallback={<CompactJournal />}>
                <CompactEntry key={character.name} character={character}
                    onSceneActive={onCompactSceneActive} beginCharacterSync={beginCharacterSync}
                    currentSector={currentSector} onVersionedCharacter={onVersionedCharacter} onBattleActive={onCompactBattleActive}
                    savedBloodlines={savedBloodlines} creatorJutsus={creatorJutsus}
                    goToSector={sector => { setSectorTravelIntent(character.name, sector); setScreen("worldMap"); }} />
            </Suspense>}
            {ceremony && (
                <Modal open onClose={() => setCeremony(null)} bare size="sm" ariaLabelledBy="logbook-ceremony-title" className="logbook-ceremony" backdropClassName="logbook-ceremony-backdrop" returnFocusRef={ceremonyReturnRef}>
                        {ceremonyMilestone ? <img className="logbook-ceremony-art" src={achievementBadgeSrc(ceremonyMilestone.id)} alt="" width={128} height={128} /> : <GameArtIcon kind="crown" size={48} />}
                        <h2 id="logbook-ceremony-title" style={{ marginTop: 0 }}>{ceremonyMilestone?.title ?? `${ceremony.title} complete`}</h2>
                        <p>{ceremonyMilestone?.body ?? `Your achievement is recorded, ${character.name}.`}</p>
                        {ceremonyMilestone && <p><strong>{ceremonyMilestone.name}</strong><br />A career achievement for your record.</p>}
                        {ceremony.prestige && <p className="hint">Optional recognition; your level progression remains open.</p>}
                        <button className="start-primary-btn" style={{ width: "100%" }} onClick={() => setCeremony(null)}>Return to Logbook</button>
                </Modal>
            )}
            <p className="hint">Your next milestone, the work you have taken on, and the career you are building.</p>
            <section className="logbook-priority" aria-labelledby="logbook-priority-heading">
                {priorityLabel !== priorityHeading && <p className="logbook-eyebrow">{priorityLabel}</p>}
                <h3 id="logbook-priority-heading">{priorityHeading}</h3>
                {priority && <p className="logbook-priority-title"><strong>{priority.title}</strong></p>}
                {priority ? <>
                    <p>{priorityIsHold ? `Pass this exam to continue beyond level ${priority.unlockLevel}.` : priority.summary}</p>
                    <p><strong>{nextRequirement ? "Work toward: " : "Ready: "}</strong>{nextRequirement ? nextRequirement.label : priority.progressionImpact === "prestige" ? "Claim your distinction below." : "Review your completed requirements below."}</p>
                    {!academyGuided && <button className="start-primary-btn" onClick={reviewPriority}>{priority.kind === "reward" ? "Awakening Stone" : "Review milestone"}</button>}
                </> : <>
                    <p>Your available advancement milestones are complete. Choose your next ambition from the activities you already enjoy.</p>
                    <div className="menu"><button onClick={() => setScreen("missions")}>Visit Mission Hall</button><button onClick={openAchievements}>Browse achievements</button></div>
                </>}
            </section>
            {academyChecklist && (
                <>
                    <h3>Academy Training</h3>
                    <section className="academy-logbook-panel mission-board-section" id={`logbook-${academyChecklist.id}`} tabIndex={-1}>
                        <p className="hint">Complete these goals to learn the core loop, then follow the Path to Genin chapters.</p>
                        <div className="logbook-requirement-grid">{academyChecklist.requirements.map((requirement) => renderRequirement(requirement))}</div>
                        {academyComplete && (
                            <div className="menu">
                                <button className="start-primary-btn academy-reward-btn" disabled={claimCooldownMs > 0} onClick={claimAcademyReward}>{claimCooldownMs > 0 ? `Retry in ${Math.max(1, Math.ceil(claimCooldownMs / 1000))}s` : "Claim Academy reward"}</button>
                            </div>
                        )}
                    </section>
                </>
            )}
            {chapterObjectives.length > 0 && (
                <>
                    <h3>Path to Genin</h3>
                    <section className="academy-logbook-panel chapter-logbook-panel mission-board-section">
                        <p className="hint">Follow these chapters after the tutorial. You become Genin at level 15; the Genin Advancement Exam is the level-20 progression hold.</p>
                        {chapterObjectives.map((chapter) => {
                            const complete = objectiveComplete(chapter);
                            const active = currentObjective?.id === chapter.id;
                            return (
                                <div key={chapter.id} id={`logbook-${chapter.id}`} tabIndex={-1} className={`logbook-chapter-card${complete ? " complete" : ""}${active ? " active" : ""}`}>
                                    <div className="logbook-chapter-header">
                                        <div>
                                            <h4>{chapter.title}</h4>
                                            {chapter.summary && <p className="hint">{chapter.summary}</p>}
                                        </div>
                                        <span>{complete ? "Complete" : active ? "Current" : `Lvl ${chapter.unlockLevel}+`}</span>
                                    </div>
                                    <div className="logbook-requirement-grid">{chapter.requirements.map((requirement) => renderRequirement(requirement))}</div>
                                </div>
                            );
                        })}
                    </section>
                </>
            )}
            <details className="summary-box mission-board-section" style={{ marginBottom: 12 }}>
                <summary className="guide-summary" style={{ fontWeight: 600 }}>Academy Help - quick basics</summary>
                <div style={{ marginTop: 8, lineHeight: 1.5, fontSize: 14 }}>
                    <p><strong>Next step.</strong> Follow the Academy goals above from top to bottom.</p>
                    <p><strong>Combat.</strong> Spend AP on Basic Attack and Jutsu. When AP runs low, press Wait to end the turn and recover.</p>
                    <p><strong>Growth.</strong> Training raises stats over time. Jutsu grow from Training Hall levels and battle use.</p>
                    <p><strong>Missions.</strong> Finish the task, return to Mission Hall, then claim the reward.</p>
                    <p><strong>Story.</strong> Once the Academy path is complete, your village story finds you on its own. Revisit past chapters and choices any time in the Story Hall.</p>
                </div>
            </details>
            {blockingExams.length > 0 && (
                <>
                    <h3>Rank Exams</h3>
                    {blockingExams.map(renderExam)}
                </>
            )}
            {assignedMissions.length > 0 && (
                <section aria-label="Assigned missions">
                <h3>Assigned Missions</h3>
                <div className="location-grid">
                    {assignedMissions.map((mission) => {
                        const progress = missionProgress[mission.id] ?? 0;
                        const raidReq = missionRaidRequirement(mission);
                        const raidProgress = missionProgress[missionRaidProgressKey(mission.id)] ?? 0;
                        const complete = progress >= mission.exploreCount && raidProgress >= raidReq;
                        const nextAction = fieldMissionNextAction(mission, progress, raidProgress, currentSector);
                        const progressPercent = Math.min(100, ((Math.min(mission.exploreCount, progress) + Math.min(raidReq, raidProgress)) / Math.max(1, mission.exploreCount + raidReq)) * 100);
                        const boostedRyo = boostAmount(mission.ryoReward, missionRewardBonus);
                        const boostedStamina = boostAmount(mission.staminaReward, missionRewardBonus);
                        return (
                            <div key={mission.id} className="location-button mission-card">
                                <CardVisual image={creatorAis.find((ai) => ai.id === mission.aiProfileId)?.image} icon={mission.rank} label={mission.name} />
                                <span>{mission.name}</span>
                                <small>Sector {mission.targetSector} | Explore {progress}/{mission.exploreCount}{raidReq > 0 ? ` | Raid ${raidProgress}/${raidReq}` : ""}</small>
                                <small>Lvl {mission.levelReq} | {rewardSummary(boostedRyo, boostedStamina, mission.currencyRewards, character)}</small>
                                <p>{mission.description}</p>
                                <p><strong>Next:</strong> {nextAction.instruction}</p>
                                <div className="mission-progress"><span style={{ width: `${progressPercent}%` }}></span></div>
                                <div className="menu">
                                    {complete ? <button disabled={claimingFieldMissionId !== null || claimCooldownMs > 0} onClick={() => { void claimMission(mission); }}>{claimingFieldMissionId === mission.id ? "Claiming…" : claimCooldownMs > 0 ? `Retry in ${Math.max(1, Math.ceil(claimCooldownMs / 1000))}s` : "Claim reward"}</button> : nextAction.objective === "explore" ? null : <button onClick={() => {
                                        setScreen("worldMap");
                                    }}>{nextAction.label}</button>}
                                    <button className="danger-button" disabled={fieldTrailPending !== null || claimingFieldMissionId !== null} onClick={() => { void abandonMission(mission.id); }}>Abandon</button>
                                </div>
                            </div>
                        );
                    })}
                </div>
                </section>
            )}
            <LogbookCareerRecord character={character} village={loadVillageState(character.village)} onOpenAchievements={openAchievements} />
            {prestigeMilestones.length > 0 && (
                <>
                    <h3>Prestige Milestones</h3>
                    <p className="hint">Optional recognition for veteran accomplishments. These milestones never hold progression.</p>
                    {prestigeMilestones.map(renderExam)}
                </>
            )}
            <details className="logbook-board-overview">
                <summary>Activity board overview</summary>
                <p>Daily missions: <strong>{dailyMissions.length + (activeVillageWar ? VILLAGE_WAR_DAILY_MISSIONS : 0)}</strong> · Events: <strong>{logbookEvents.length}</strong> · Raids: <strong>{logbookRaids.length}</strong> · Assigned missions: <strong>{assignedMissions.length}</strong></p>
            </details>
            {activeVillageWar && (
                <>
                    <h3>Village War Missions</h3>
                    <section className="summary-box mission-board-section">
                        <h3>{character.village} vs {activeVillageWarEnemy}</h3>
                        <p className="hint">War Ground: Sector {activeVillageWar.warGroundSector}. Each mission needs 3 successful enemy-village raids and claims for -30 enemy village HP.</p>
                        <div className="location-grid">{villageWarDailyMissions.map((mission) => {
                            const canClaim = !mission.complete && todayWarCompleted === mission.index && mission.progress >= VILLAGE_WAR_RAIDS_PER_MISSION;
                            return <div key={mission.title} className="location-button mission-card"><span className="tile-icon">WAR</span><span>{mission.title}</span><small>Raid enemy village from Sector {activeVillageWar.warGroundSector}: {mission.progress}/{VILLAGE_WAR_RAIDS_PER_MISSION}</small><small>Reward: -{VILLAGE_WAR_MISSION_DAMAGE} enemy village HP</small><div className="mission-progress"><span style={{ width: `${(mission.progress / VILLAGE_WAR_RAIDS_PER_MISSION) * 100}%` }}></span></div><div className="menu">{mission.complete ? <button disabled>Complete today</button> : canClaim ? <button disabled={warMissionPending} onClick={() => { void claimWarMission(mission.index); }}>{warMissionPending ? "Claiming…" : "Claim war damage"}</button> : <button onClick={goToWarGround}>Go to War Ground</button>}</div></div>;
                        })}</div>
                    </section>
                </>
            )}
            {dailyMissions.length > 0 && (
                <>
                    <h3>Daily Missions</h3>
                    <div className="location-grid">{dailyMissions.map((mission) => {
                        const accepted = acceptedMissionIds.includes(mission.id);
                        const progress = missionProgress[mission.id] ?? 0;
                        const raidReq = missionRaidRequirement(mission);
                        const raidProgress = missionProgress[missionRaidProgressKey(mission.id)] ?? 0;
                        const complete = progress >= mission.exploreCount && raidProgress >= raidReq;
                        const nextAction = fieldMissionNextAction(mission, progress, raidProgress, currentSector);
                        const progressPercent = Math.min(100, ((Math.min(mission.exploreCount, progress) + Math.min(raidReq, raidProgress)) / Math.max(1, mission.exploreCount + raidReq)) * 100);
                        const boostedRyo = boostAmount(mission.ryoReward, missionRewardBonus);
                        const boostedStamina = boostAmount(mission.staminaReward, missionRewardBonus);
                        return (
                            <div key={mission.id} className="location-button mission-card">
                                <CardVisual icon="📜" label={mission.name} />
                                <span>{mission.name}</span>
                                <small>Sector {mission.targetSector} | Explore {progress}/{mission.exploreCount}{raidReq > 0 ? ` | Raid ${raidProgress}/${raidReq}` : ""}</small>
                                <small>Lvl {mission.levelReq} | {missionStatPointText(character.name, FIELD_MISSION_STAT_POINTS)} / {rewardSummary(boostedRyo, boostedStamina, mission.currencyRewards, character)}</small>
                                <p>{mission.description}</p>
                                <div className="mission-progress"><span style={{ width: `${progressPercent}%` }}></span></div>
                                {accepted && !complete && <p><strong>Next:</strong> {nextAction.instruction}</p>}
                                <div className="menu">
                                    {!accepted ? <button disabled={fieldTrailPending !== null || claimingFieldMissionId !== null || !hasDailyMissionSlot(character)} onClick={() => { void acceptMission(mission); }}>{hasDailyMissionSlot(character) ? "Accept" : "Daily limit reached"}</button> : complete ? <button disabled={claimingFieldMissionId !== null || claimCooldownMs > 0} onClick={() => { void claimMission(mission); }}>{claimingFieldMissionId === mission.id ? "Claiming…" : claimCooldownMs > 0 ? `Retry in ${Math.max(1, Math.ceil(claimCooldownMs / 1000))}s` : "Claim reward"}</button> : null}
                                </div>
                            </div>
                        );
                    })}</div>
                </>
            )}
            {logbookEvents.length > 0 && (
                <>
                    <h3>Events</h3>
                    <div className="location-grid">{logbookEvents.map((event) => (
                        <div key={event.id} className="location-button mission-card">
                            <CardVisual image={(event.image || event.avatarImage || '')} icon={event.icon} label={event.name} />
                            <span>{event.name}</span>
                            {/* Creator events pay nothing (api/events/_claim.ts pays only
                                the Aura Sphere), so the card shows no reward and no claim. */}
                            <small>Lvl {event.levelReq} | {event.biome} | Story only, no reward</small>
                            <p>{event.dialogue.join(" ")}</p>
                        </div>
                    ))}</div>
                </>
            )}
            {logbookRaids.length > 0 && (
                <>
                    <h3>Raids</h3>
                    <div className="location-grid">{logbookRaids.map((raid) => {
                        const raidAi = raid.aiProfileId ? creatorAis.find((ai) => ai.id === raid.aiProfileId) : undefined;
                        return (
                            <div key={raid.id} className="location-button mission-card">
                                <CardVisual image={raidAi?.image} icon={raid.icon} label={raid.name} />
                                <span>{raid.name}</span>
                                <small>{raid.waves} waves | Lvl {raid.levelReq} | {raid.biome}</small>
                                <small>Boss: {raidAi?.name ?? raid.aiProfileId ?? "Default arena AI"} | Reward: {rewardSummary(raid.ryoReward, raid.staminaReward, raid.currencyRewards, character)}</small>
                                <p>{raid.description}</p>
                                <div className="menu"><button onClick={() => startRaid(raid)}>Go to raid sector</button></div>
                            </div>
                        );
                    })}</div>
                </>
            )}
            {defeatedAiIds.length > 0 && (
                <>
                    <h3>Bestiary</h3>
                    <p className="hint">Foes defeated: <strong>{defeatedAiIds.length}</strong> logged. Repeated kills raise each foe's rank (Novice → Veteran 10 → Expert 25 → Master 100).</p>
                    <div className="location-grid">
                        {defeatedAiIds.map((id) => {
                            const ai = creatorAis.find((a) => a.id === id);
                            const kills = character.aiKills?.[id] ?? 0;
                            const shown = kills || 1; // legacy entries (logged before kill-counts) show ×1
                            const tier = shown >= 100 ? "Master" : shown >= 25 ? "Expert" : shown >= 10 ? "Veteran" : "Novice";
                            const nextThreshold = shown >= 25 ? 100 : shown >= 10 ? 25 : 10;
                            return (
                                <div key={id} className="location-button mission-card">
                                    <CardVisual image={ai?.image} icon={ai?.icon} label={ai?.name ?? "Unknown"} />
                                    <span>{ai?.name ?? "Unknown Foe"}</span>
                                    <small>{ai ? `Lv ${ai.level} · ${ai.village}` : "No longer roams the world"}</small>
                                    <small>Defeated ×{shown} · {tier}</small>
                                    <div className="mission-progress"><span style={{ width: `${Math.min(100, (shown / nextThreshold) * 100)}%` }} /></div>
                                </div>
                            );
                        })}
                    </div>
                </>
            )}
        </div>
    );
}
