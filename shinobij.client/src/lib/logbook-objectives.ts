import { isSeatedVillageElder } from "./village-elder-focus";
/*
 * Logbook objectives — the player's structured progression goals: the Academy
 * Training checklist (level 1-14 onboarding), two advancement gates (Genin and
 * Chunin), and two optional prestige ceremonies (Jonin and Special Jonin). Each objective is a list of requirements, each
 * with a current progress and a target.
 *
 * This is the single source of truth shared by the Logbook screen (which renders
 * every objective and lets the player claim them) and the Daily Briefing modal
 * (which surfaces just the one objective the player is currently working toward).
 * Pure — no world-state/cache imports — so it stays unit-testable; the two
 * environment-specific facts the save can't carry (whether the built-in exam AIs
 * still exist, and the player's seated-Kage / Elder standing) are passed in by
 * the caller. Keep the requirement definitions here in lockstep with how the
 * Logbook awards them.
 */
import type { Screen } from "../types/core";
import type { GoalIntent } from "./activity-spine-navigation";
import type { Character } from "../types/character";
import { PROGRESSION_EXAM_HOLDS } from "../../../shared/progression-holds";
import { baseStats, rankFromLevel } from "./stats";
import { getCharacterElements } from "./elements";
import { normalizeOnboardingStep } from "./onboarding-step";
import { PROFESSION_CHANGE_APPROVAL_COST } from "../../../shared/profession-change";
import { AWAKENING_FREE_LV20_ID } from "../constants/game";

const STAT_POINTS_DETAIL = "Counts combat growth and allocated points. Unspent points do not count; completed timed training is one way to grow.";
const JUTSU_MASTERY_DETAIL = "Complete and claim lessons for the same jutsu in the Jutsu Training Hall";

export interface ObjectiveRequirement {
    label: string;
    progress: number;
    target: number;
    detail?: string;
    aiId?: string;
    goScreen?: Screen;
    goLabel?: string;
    /** Open a panel on goScreen, not just the screen (a bare navigate to the
     *  screen the player is already on does nothing). */
    intent?: GoalIntent;
}

export interface LogbookObjective {
    id: string;
    kind: "academy" | "reward" | "chapter" | "exam";
    title: string;
    summary?: string;
    examKey?: string;      // exams only — matches Character.examsPassed entries
    progressionImpact?: "blocking" | "prestige";
    unlockLevel: number;
    requirements: ObjectiveRequirement[];
}

export function examProgressionImpact(examKey: string): "blocking" | "prestige" {
    return PROGRESSION_EXAM_HOLDS.some((gate) => gate.exam === examKey) ? "blocking" : "prestige";
}

/**
 * Environment facts the pure builder can't derive from the save alone:
 *   - whether the built-in exam AIs are still on the roster (detail text only),
 *   - the player's seated-Kage / Elder standing (Special Jonin requirement).
 * Callers that don't know these can omit them; the defaults keep the objective
 * shape stable (Elder is inferred from the save; missing AIs are assumed present).
 */
export interface ObjectiveContext {
    /** Show upcoming holds in the Logbook without making them the active goal. */
    previewAdvancement?: boolean;
    examProctorExists?: boolean;
    rogueNinjaExists?: boolean;
    isKage?: boolean;
    isElder?: boolean;
    /**
     * Equipped jutsu that still RESOLVE to a real technique. A deleted custom
     * jutsu leaves its id in equippedJutsuIds forever (a mastery row keeps it
     * past the server's learned-id filter), so the raw array length can claim a
     * loadout slot the player has neither filled nor can use in combat. The
     * catalog needed to tell the difference is not derivable from the save, so
     * the caller supplies it; the raw length is the behaviour-preserving default.
     */
    equippedJutsuCount?: number;
}

/**
 * Permanent stat growth credited by the progression system. The saved counter
 * includes combat growth and completed training; the allocated-stat delta
 * covers reward points that a player later assigns. Taking the larger value
 * avoids counting training growth twice. Unspent points are intentionally not
 * growth until allocated.
 */
export function qualifyingStatGrowth(character: Character): number {
    const baseStatTotal = Object.values(baseStats()).reduce((sum, value) => sum + value, 0);
    const currentStatTotal = Object.values(character.stats).reduce((sum, value) => sum + value, 0);
    return Math.max(character.totalStatsTrained ?? 0, Math.max(0, currentStatTotal - baseStatTotal));
}

export function objectiveComplete(objective: LogbookObjective): boolean {
    return objective.requirements.every((r) => r.progress >= r.target);
}

/**
 * Every progression objective the player has currently unlocked, in priority
 * order: the Academy checklist (while it's open) followed by each advancement
 * gate or prestige ceremony they
 * have reached. The Logbook renders the whole list; the briefing picks one.
 */
export function buildLogbookObjectives(character: Character, ctx: ObjectiveContext = {}): LogbookObjective[] {
    const {
        examProctorExists = true,
        rogueNinjaExists = true,
        isKage = false,
        isElder = isSeatedVillageElder(character),
        equippedJutsuCount = character.equippedJutsuIds.length,
    } = ctx;

    const ownedElements = getCharacterElements(character);
    const academyComplete = normalizeOnboardingStep(character.onboardingStep) === "done";
    const academyAwakeningRequirement: ObjectiveRequirement = ownedElements.length > 0
        ? {
            label: "Awaken your first element",
            progress: ownedElements.length,
            target: 1,
            detail: ownedElements[0],
            goScreen: "centralHub",
            goLabel: "Awakening Stone",
            intent: "openAwakening",
        }
        : !academyComplete
            ? {
                label: "Finish the guided Academy first",
                progress: 0,
                target: 1,
                detail: "The Awakening Stone story follows the Academy handoff",
                goScreen: "village",
                goLabel: "Continue Academy",
            }
            : character.level < 2
                ? {
                    label: "Reach Level 2 to awaken your first element",
                    progress: character.level,
                    target: 2,
                    detail: "The Awakening Stone story leads you there at Level 2",
                    goScreen: "training",
                    goLabel: "Go train",
                }
                : {
                    label: "Awaken your first element",
                    progress: 0,
                    target: 1,
                    detail: "Your free roll is ready",
                    goScreen: "centralHub",
                    goLabel: "Awakening Stone",
                    intent: "openAwakening",
                };
    const statsTrained = qualifyingStatGrowth(character);
    const defeatedAiIds = character.defeatedAiIds ?? [];
    const highestJutsuMastery = Math.max(0, ...((character.jutsuMastery ?? []).map((m) => m.level)));
    const totalAiKills = character.totalAiKills ?? 0;
    // Advancement accepts either saved counter; a present zero must not hide
    // larger clan contributions from the player before the exam is submitted.
    const totalMissionsCompleted = Math.max(character.totalMissionsCompleted ?? 0, character.clanMissionContrib ?? 0);
    const totalTilesExplored = character.totalTilesExplored ?? 0;
    const hasGeninExamPassed = (character.examsPassed ?? []).includes("genin");
    const academyPathOpen =
        character.academyChecklistClaimed ||
        character.academyTrialClaimed ||
        academyComplete ||
        character.level >= 3;

    const objectives: LogbookObjective[] = [];

    // Academy Training — soft, teach-by-doing onboarding goals that fill the gap
    // before the first advancement gate. Hidden once claimed or once the player
    // outgrows Academy rank.
    if (!character.academyChecklistClaimed && rankFromLevel(character.level) === "Academy Student") {
        objectives.push({
            id: "academy-training",
            kind: "academy",
            title: "Academy Training",
            summary: "Learn the basic growth loop before the village sends you into real work.",
            unlockLevel: 1,
            requirements: [
                academyAwakeningRequirement,
                { label: "Equip 4 jutsu", progress: equippedJutsuCount, target: 4, detail: "Fill four equipped jutsu slots in your Profile", goScreen: "profile", goLabel: "Open jutsu loadout", intent: "openJutsuLoadout" },
                { label: "Win your first AI battle", progress: totalAiKills, target: 1, detail: "Complete the E-Rank Drill or another Arena or hunt fight", goScreen: "battleArena", goLabel: "Go Arena" },
                { label: "Gain 5 permanent stat points", progress: statsTrained, target: 5, detail: "Combat growth and assigned points count. Unspent points do not; completed timed training is one way to grow.", goScreen: "training", goLabel: "Go train" },
                { label: "Complete your first mission", progress: totalMissionsCompleted, target: 1, detail: "Claim the Academy Trial or a rookie mission reward", goScreen: "missions", goLabel: "Go to Mission Hall" },
                { label: "Train one jutsu to mastery Lv 3", progress: highestJutsuMastery, target: 3, detail: JUTSU_MASTERY_DETAIL, goScreen: "jutsuTraining", goLabel: "Train jutsu" },
            ],
        });
    }

    // The level-20 element roll is free and nothing announces it, so it stands as
    // the next goal until it is claimed. With no element yet, the first-element
    // goals already point at the same stone.
    if (character.level >= 20 && ownedElements.length === 1 && !(character.claimedAwakenings ?? []).includes(AWAKENING_FREE_LV20_ID)) {
        objectives.push({
            id: "second-element",
            kind: "reward",
            title: "A Second Element",
            summary: "Your second element is waiting at the Awakening Stone in Central Hub. The roll is free.",
            unlockLevel: 20,
            requirements: [
                { label: "Awaken your second element", progress: ownedElements.length, target: 2, detail: "Free roll at Level 20", goScreen: "centralHub", goLabel: "Awakening Stone", intent: "openAwakening" },
            ],
        });
    }

    // Rank exams unlock at their holds; the Logbook can preview the requirements earlier.
    // Early chapters bridge the gap between the tutorial and the first rank gate.
    // They do not mint rewards themselves; they point into existing server-paid
    // combat, mission, and training loops.
    const showEarlyChapters = academyPathOpen && !hasGeninExamPassed && character.level < 20;
    if (showEarlyChapters) {
        const firstStepsRequirements: ObjectiveRequirement[] = [
            { label: "Reach level 3", progress: character.level, target: 3, detail: "Train stats and run your dailies. Every point counts toward your level", goScreen: "training", goLabel: "Go train" },
            { label: "Win 3 AI battles", progress: totalAiKills, target: 3, detail: "AI victories count when the fight is settled; mission rewards are claimed separately", goScreen: "missions", goLabel: "Go combat" },
            { label: "Complete 3 missions", progress: totalMissionsCompleted, target: 3, detail: "Return to Mission Hall to claim rewards", goScreen: "missions", goLabel: "Go missions" },
            { label: "Gain 18 permanent stat points", progress: statsTrained, target: 18, detail: STAT_POINTS_DETAIL, goScreen: "training", goLabel: "Go train" },
            { label: "Equip 4 jutsu", progress: equippedJutsuCount, target: 4, detail: "Keep a full starter loadout", goScreen: "jutsuTraining", goLabel: "Go jutsu" },
        ];
        if ((character.pets ?? []).length > 0 || character.activePetId) {
            firstStepsRequirements.push({
                label: "Select an active companion",
                progress: character.activePetId ? 1 : 0,
                target: 1,
                detail: "Select a pet as your active companion in the Pet Yard",
                goScreen: "pets",
                goLabel: "Visit Pet Yard",
            });
        }

        const firstSteps: LogbookObjective = {
            id: "first-steps",
            kind: "chapter",
            title: "First Steps as a Shinobi",
            summary: "Repeat the core loop: fight, claim rewards, train, and keep your loadout ready.",
            unlockLevel: 1,
            requirements: firstStepsRequirements,
        };
        objectives.push(firstSteps);

        const firstStepsComplete = objectiveComplete(firstSteps);
        if (firstStepsComplete || character.level >= 5 || totalMissionsCompleted >= 3 || totalAiKills >= 3) {
            const fieldTraining: LogbookObjective = {
                id: "field-training",
                kind: "chapter",
                title: "Field Training",
                summary: "Step outside the village carefully and learn how field work feeds progression.",
                unlockLevel: 5,
                requirements: [
                    { label: "Reach level 7", progress: character.level, target: 7, detail: "Keep training running and clear your field/hunt dailies", goScreen: "training", goLabel: "Go train" },
                    { label: "Use Explore 5 times on the World Map", progress: totalTilesExplored, target: 5, detail: "Explore safely and return for rewards", goScreen: "worldMap", goLabel: "Open World Map" },
                    { label: "Complete 5 missions", progress: totalMissionsCompleted, target: 5, detail: "Combat and field claims both count", goScreen: "missions", goLabel: "Go missions" },
                    { label: "Win 5 AI battles", progress: totalAiKills, target: 5, detail: "Use Basic Attack, jutsu, then Wait when AP is low", goScreen: "missions", goLabel: "Go combat" },
                    { label: "Gain 60 permanent stat points", progress: statsTrained, target: 60, detail: STAT_POINTS_DETAIL, goScreen: "training", goLabel: "Go train" },
                ],
            };
            objectives.push(fieldTraining);

            const fieldTrainingComplete = objectiveComplete(fieldTraining);
            if (fieldTrainingComplete || character.level >= 10 || totalMissionsCompleted >= 7 || totalAiKills >= 7) {
                objectives.push({
                    id: "ready-for-genin",
                    kind: "chapter",
                    title: "Ready for Genin",
                    summary: "Pick a profession at level 13, reach Genin rank at level 15, then prepare for the level-20 exam hold.",
                    unlockLevel: 10,
                    requirements: [
                        {
                            label: "Choose a profession",
                            progress: character.profession ? 1 : 0,
                            target: 1,
                            detail: `Unlocks at level 13: Healer, Vanguard, or Pet Tamer. Changes unlock at level 20 and consume a Profession Change Scroll (base ${PROFESSION_CHANGE_APPROVAL_COST} Fate Shards), resetting profession rank, XP, and mastery.`,
                            ...(character.level >= 13 ? { goScreen: "professions" as Screen, goLabel: "Pick path" } : {}),
                        },
                        { label: "Reach level 15", progress: character.level, target: 15, detail: "Level 15 changes your rank to Genin; level 20 is the first exam hold", goScreen: "training", goLabel: "Earn points" },
                        { label: "Complete 10 missions", progress: totalMissionsCompleted, target: 10, detail: "Claim rewards back at Mission Hall", goScreen: "missions", goLabel: "Go missions" },
                        { label: "Win 10 AI battles", progress: totalAiKills, target: 10, detail: "Rookie combat missions are safe practice", goScreen: "missions", goLabel: "Go combat" },
                        { label: "Gain 120 permanent stat points", progress: statsTrained, target: 120, detail: STAT_POINTS_DETAIL, goScreen: "training", goLabel: "Go train" },
                        { label: "Use Explore 10 times on the World Map", progress: totalTilesExplored, target: 10, detail: "Learn the field route before harder work", goScreen: "worldMap", goLabel: "Open World Map" },
                        { label: "Keep 4 jutsu equipped", progress: equippedJutsuCount, target: 4, detail: "A complete loadout matters more than one trick", goScreen: "jutsuTraining", goLabel: "Go jutsu" },
                        { label: "Train one jutsu to mastery Lv 3", progress: highestJutsuMastery, target: 3, detail: JUTSU_MASTERY_DETAIL, goScreen: "jutsuTraining", goLabel: "Train jutsu" },
                    ],
                });
            }
        }
    }

    if (character.level >= 20 || (ctx.previewAdvancement && character.level >= 10)) {
        objectives.push({
            id: "exam-genin",
            kind: "exam",
            title: "Genin Advancement Exam",
            summary: "Genin rank begins at level 15. Prepare these requirements before the level-20 advancement hold to keep progressing toward Chunin.",
            examKey: "genin",
            progressionImpact: examProgressionImpact("genin"),
            unlockLevel: 20,
            requirements: [
                { label: "Reach the Genin advancement gate (Level 20)", progress: character.level, target: 20, detail: "The level hold lifts once you pass", goScreen: "training", goLabel: "Earn points" },
                { label: "Awaken your first element", progress: ownedElements.length, target: 1, detail: ownedElements[0] ?? "No element awakened", goScreen: "centralHub", goLabel: "Awakening Stone", intent: "openAwakening" },
                { label: "Gain 400 permanent stat points", progress: statsTrained, target: 400, detail: STAT_POINTS_DETAIL, goScreen: "training", goLabel: "Go train" },
                { label: "Complete 20 missions", progress: totalMissionsCompleted, target: 20, goScreen: "missions", goLabel: "Go missions" },
                { label: "Win 20 AI battles", progress: totalAiKills, target: 20, goScreen: "missions", goLabel: "Go combat" },
                { label: "Use Explore 50 times", progress: totalTilesExplored, target: 50, goScreen: "worldMap", goLabel: "Open World Map" },
                { label: "Train one jutsu to mastery Lv 3", progress: highestJutsuMastery, target: 3, detail: JUTSU_MASTERY_DETAIL, goScreen: "jutsuTraining", goLabel: "Train jutsu" },
            ],
        });
    }
    if (character.level >= 39 || (ctx.previewAdvancement && character.level >= 30)) {
        objectives.push({
            id: "exam-chunin",
            kind: "exam",
            title: "Chunin Advancement Exam",
            summary: "Chunin rank begins at level 30. The level-39 advancement hold requires clan membership: join a clan or found your own; no invitation is needed to found one.",
            examKey: "chunin",
            progressionImpact: examProgressionImpact("chunin"),
            unlockLevel: 39,
            requirements: [
                { label: "Reach the Chunin advancement gate (Level 39)", progress: character.level, target: 39, detail: "The level hold lifts once you pass", goScreen: "training", goLabel: "Earn points" },
                { label: "Awaken your second element", progress: ownedElements.length, target: 2, detail: ownedElements[1] ?? "Second element not awakened", goScreen: "centralHub", goLabel: "Awakening Stone", intent: "openAwakening" },
                { label: "Complete 50 missions", progress: totalMissionsCompleted, target: 50, goScreen: "missions", goLabel: "Go missions" },
                { label: "Use Explore 100 times", progress: character.totalTilesExplored ?? 0, target: 100, goScreen: "worldMap", goLabel: "Open World Map" },
                // Solo-clearable on a low-population server: founding your own clan
                // satisfies this just as well as joining one — no invite needed (L-2).
                { label: "Join or found a clan", progress: character.clan ? 1 : 0, target: 1, detail: character.clan ?? "Join one, or create your own at the Clan Hall. No invite needed", goScreen: "clan", goLabel: "Go clan" },
                { label: "Defeat Exam Proctor", progress: defeatedAiIds.includes("builtin-ai-exam-proctor") ? 1 : 0, target: 1, detail: examProctorExists ? "Level 25 arena AI" : "Exam Proctor missing", aiId: "builtin-ai-exam-proctor" },
            ],
        });
    }
    if (character.level >= 50) {
        objectives.push({
            id: "exam-jonin",
            kind: "exam",
            title: "Jonin Exam",
            summary: "Jonin rank begins automatically at level 50. This optional veteran ceremony recognizes advanced combat and raid work.",
            examKey: "jonin",
            progressionImpact: examProgressionImpact("jonin"),
            unlockLevel: 50,
            requirements: [
                { label: "Win 10 PvP battles", progress: character.totalPvpKills ?? 0, target: 10 },
                { label: "Complete 20 village raids", progress: character.totalVillageRaids ?? 0, target: 20 },
                { label: "Defeat Rogue Ninja", progress: defeatedAiIds.includes("builtin-ai-rogue-ninja") ? 1 : 0, target: 1, detail: rogueNinjaExists ? "Level 47 arena AI" : "Rogue Ninja missing", aiId: "builtin-ai-rogue-ninja" },
            ],
        });
    }
    if (character.level >= 80) {
        objectives.push({
            id: "exam-special-jonin",
            kind: "exam",
            title: "Special Jonin Distinction",
            summary: "Special Jonin rank begins automatically at level 80. This optional leadership and PvP ceremony is prestige only.",
            examKey: "specialJonin",
            progressionImpact: examProgressionImpact("specialJonin"),
            unlockLevel: 80,
            requirements: [
                { label: "Win 100 PvP battles", progress: character.totalPvpKills ?? 0, target: 100 },
                { label: "Become Kage or Elder", progress: (isKage || isElder) ? 1 : 0, target: 1, detail: isKage ? `Seated Kage of ${character.village}` : isElder ? "Village Elder" : "Not a Kage or Elder" },
            ],
        });
    }

    return objectives;
}

/**
 * The one objective the player is actively working toward, for the Daily
 * Briefing: the Academy checklist while it's still open, then an unclaimed free
 * reward, otherwise the
 * lowest blocking exam they've unlocked but not yet passed. Optional prestige
 * ceremonies stay visible in the Logbook but never displace a required goal.
 */
export function currentLogbookObjective(character: Character, ctx: ObjectiveContext = {}): LogbookObjective | null {
    const objectives = buildLogbookObjectives(character, ctx);
    const academy = objectives.find((o) => o.kind === "academy");
    if (academy) return academy;
    const reward = objectives.find((o) => o.kind === "reward");
    if (reward) return reward;
    const chapter = objectives.find((o) => o.kind === "chapter" && !objectiveComplete(o));
    if (chapter) return chapter;
    const passed = new Set(character.examsPassed ?? []);
    return objectives.find((o) => o.kind === "exam" && character.level >= o.unlockLevel && o.progressionImpact === "blocking" && !passed.has(o.examKey ?? "")) ?? null;
}
