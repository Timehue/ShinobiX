/*
 * Quest Book — client DISPLAY mirror of the server-sealed epic catalog
 * (api/sector/_questbook.ts owns the authoritative stages + reward; accept /
 * advance / claim are all recomputed there). Same mirror pattern as the wanderer
 * quest catalog + mercenaries. Keep QUEST_BOOK in sync with the server module.
 *
 * QUEST_BOSSES provides the display details for the selected enemy.
 */
import { worldContextWinProofCount } from "../../../shared/world-ai-fight";
import type { AiLoadoutId } from "../types/creator-ai";

// Epic-questbook stages use the first four. `relicSurveyCount` is a WANDERER
// metric that reaches metricLabel() through the Missions bounty card, which
// renders whichever catalog the active quest came from — so the union has to
// cover it or a new wanderer metric fails to typecheck at the call site.
export type QuestMetric = "totalAiKills" | "totalPetWins" | "cardClashWins" | "totalTilesExplored" | "relicSurveyCount";

export interface QuestChoiceOption {
    key: string;
    label: string;
    blurb: string;
    bonusRyoPct?: number;
    bonusFateShards?: number;
    title?: string;
    bossStatBonus?: number;
    standing?: string;
}
export interface QuestTimer {
    durationMs: number;
    failResetToStage?: number;
}
export interface QuestStage {
    key: string;
    text: string;
    metric: QuestMetric;
    count: number;
    bossId?: string;
    choice?: { prompt: string; options: QuestChoiceOption[] };
    timer?: QuestTimer;
}
export interface QuestBookEntry {
    id: string;
    title: string;
    giver: string;
    bandMin: number;
    bandMax: number;
    weight: number;
    fateShards: number;
    award: string;
    requiresWar?: boolean;
    requiresRivalry?: boolean;
    clearsRivalry?: boolean;
    stages: QuestStage[];
}

export const QUEST_BOOK: Record<string, QuestBookEntry> = {
    "qb-bell": {
        id: "qb-bell", title: "The Bell That Doesn't Ring", giver: "Sister Yuki",
        bandMin: 20, bandMax: 45, weight: 8, fateShards: 1, award: "Bellbearer",
        stages: [
            { key: "thief",  text: "Defeat the Ashbound Raider using this quest's Fight button to recover Yuki's stolen bell clapper.", metric: "totalAiKills", count: 1, bossId: "ashbound-raider" },
            { key: "curse",  text: "The clapper still has Sunken Court seals on it, and they keep trying to ring the temple's old alarm. How will you carry it?", metric: "totalAiKills", count: 0,
                choice: { prompt: "“If that clapper completes one ring, the old guardian will answer. Decide how much time we can spare.”", options: [
                    { key: "raw",     label: "Wrap it and run",   blurb: "Leave the seals active. Face a stronger Bell-Wraith and earn 1 extra Fate Shard when you finish the quest.", bossStatBonus: 4, bonusFateShards: 1, standing: "bell-raw" },
                    { key: "cleanse", label: "Quiet the seals first", blurb: "Disable the alarm seals before carrying the clapper. The Bell-Wraith will be weaker; this choice adds no extra Fate Shard.", standing: "bell-cleansed" },
                ] } },
            { key: "carry",  text: "Use Explore 4 times within 30 minutes to carry the clapper to safety. If time runs out, this stage starts over.", metric: "totalTilesExplored", count: 4,
                timer: { durationMs: 1_800_000, failResetToStage: 2 } }, // 30 minutes
            { key: "wraith", text: "Defeat the Bell-Wraith using this quest's Fight button to stop the temple guardian.", metric: "totalAiKills", count: 1, bossId: "bell-wraith" },
        ],
    },
    "qb-caravan": {
        id: "qb-caravan", title: "The Hollow Caravan", giver: "Caravan-master Doteki",
        bandMin: 12, bandMax: 35, weight: 7, fateShards: 0, award: "Caravan's Shield",
        stages: [
            { key: "trail",   text: "Use Explore 3 times to follow the missing caravan's trail. Repeat visits count.", metric: "totalTilesExplored", count: 3 },
            { key: "ambush",  text: "Defeat both opponents in each of 3 waves using this quest's Fight button. Face Goro and his bodyguard in the final wave to secure the caravan wreck.", metric: "totalAiKills", count: 3, bossId: "bandit-captain-goro" },
            { key: "judgment", text: "Goro drops his blade. Genjutsu marks behind his ears explain the empty look in his eyes. What now?", metric: "totalAiKills", count: 0,
                choice: { prompt: "Goro was forced to lead the attack, but caravan guards still died. Decide what happens to him.", options: [
                    { key: "spare",   label: "Spare Goro",   blurb: "Bind his wounds and take his testimony. He may help on the road later.", standing: "goro-spared" },
                    { key: "execute", label: "Execute Goro", blurb: "Carry out the caravan guards' sentence and collect their larger bounty. Goro's allies will remember it.", bonusRyoPct: 50, standing: "goro-executed" },
                ] } },
            { key: "strings", text: "Defeat Itoguchi using this quest's Fight button to stop the puppeteer behind the attack.", metric: "totalAiKills", count: 1, bossId: "puppeteer-itoguchi" },
        ],
    },
    "qb-defector": {
        id: "qb-defector", title: "The Frostfang Defector", giver: "The Defector",
        bandMin: 40, bandMax: 65, weight: 9, fateShards: 1, award: "Frostfang Survivor", requiresWar: true,
        stages: [
            { key: "offer", text: "A Frostfang signaler offers copied routes and testimony in exchange for protection from the unit hunting them. What do you do?", metric: "totalAiKills", count: 0,
                choice: { prompt: "“I copied the altered roll calls and the order behind them. Protect my testimony or arrest me, but decide now. The erasure team is close.”", options: [
                    { key: "trust",  label: "Protect the witness", blurb: "Escort them to an independent waystation, where a neutral courier can carry their testimony without returning them to Frostfang custody. Earns the title Border-Walker.", title: "Border-Walker", standing: "defector-trusted" },
                    { key: "turnin", label: "Make the arrest",      blurb: "Deliver the prisoner and route copies to your village's intelligence office for interrogation and a larger bounty. Earns the title Kage's Blade.", title: "Kage's Blade", bonusRyoPct: 40, standing: "defector-turned" },
                ] } },
            { key: "silencer", text: "Defeat Shirakawa and both members of the erasure team using this quest's Fight button to protect the signaler.", metric: "totalAiKills", count: 1, bossId: "hunter-shirakawa" },
        ],
    },
    "qb-gauntlet": {
        id: "qb-gauntlet", title: "The Colosseum Gauntlet", giver: "Tamer Tomoe",
        bandMin: 1, bandMax: 100, weight: 9, fateShards: 1, award: "Beast-Crowned",
        stages: [
            { key: "gauntlet",   text: "Win 3 rewarded pet battles to prepare your companion for Tomoe's gauntlet.", metric: "totalPetWins", count: 3 },
            { key: "stormhound", text: "Win 1 more rewarded pet battle to finish Tomoe's gauntlet. Pet Colosseum wins count until its daily reward limit; practice fights do not.", metric: "totalPetWins", count: 1 },
        ],
    },
    "qb-debt": {
        id: "qb-debt", title: "The Gambler's Debt", giver: "Saji Two-Coins",
        bandMin: 1, bandMax: 100, weight: 5, fateShards: 0, award: "House Breaker",
        stages: [
            { key: "table", text: "Win 2 Shinobi Chronicle Showdowns to help Saji repay the House. Any opponent counts.", metric: "cardClashWins", count: 2 },
            { key: "collection", text: "Defeat Kuroban and both House collectors using this quest's Fight button to clear Saji's debt.", metric: "totalAiKills", count: 1, bossId: "house-kuroban" },
        ],
    },
    "qb-ashes": {
        id: "qb-ashes", title: "Ashes of the Ashbound", giver: "Old Hermit Roku",
        bandMin: 50, bandMax: 100, weight: 12, fateShards: 1, award: "Ash-Ender",
        requiresRivalry: true, clearsRivalry: true,
        stages: [
            { key: "cinder", text: "Defeat Cinder and both Ashbound scouts using this quest's Fight button to drive off Kazan's scout team.", metric: "totalAiKills", count: 1, bossId: "ashbound-cinder" },
            { key: "slag",   text: "Defeat Slag using this quest's Fight button to clear the road into Kazan's lair.", metric: "totalAiKills", count: 1, bossId: "ashbound-slag" },
            { key: "kazan",  text: "Defeat Kazan using this quest's Fight button to finish the rivalry. His strength scales with your rivalry.", metric: "totalAiKills", count: 1, bossId: "kazan-ashbound" },
        ],
    },
};

export interface QuestBossSpec {
    name: string;
    icon: string;
    statBonus: number;
    loadoutId: AiLoadoutId;
    levelOffset: number;
    /** key WorldMap maps to a portrait image (reuses the wanderer art for now) */
    portraitKey: "bandit2" | "bandit3" | "boss" | "nemesis" | "beast";
    boss?: boolean;
    /** the capstone boss escalates with the player's wanderer-rivalry tier */
    scalesWithRivalry?: boolean;
}

export const QUEST_BOSSES: Record<string, QuestBossSpec> = {
    "ashbound-raider":     { name: "Ashbound Raider",      icon: "elementFire", statBonus: 2, loadoutId: "bruiser", levelOffset: 1, portraitKey: "bandit2" },
    "bell-wraith":         { name: "The Bell-Wraith",      icon: "", statBonus: 6, loadoutId: "boss",    levelOffset: 2, portraitKey: "boss", boss: true },
    "bandit-captain-goro": { name: "Bandit Captain Goro",  icon: "roleAssassin", statBonus: 3, loadoutId: "bruiser", levelOffset: 1, portraitKey: "bandit3" },
    "puppeteer-itoguchi":  { name: "Itoguchi, the Hand",   icon: "", statBonus: 5, loadoutId: "boss",    levelOffset: 2, portraitKey: "nemesis", boss: true },
    "raiju-storm-hound":   { name: "Raijū, the Storm-Hound", icon: "elementLightning", statBonus: 4, loadoutId: "boss",  levelOffset: 2, portraitKey: "beast", boss: true },
    "hunter-shirakawa":    { name: "Hunter-Nin Shirakawa",  icon: "roleAssassin", statBonus: 6, loadoutId: "burst", levelOffset: 2, portraitKey: "nemesis", boss: true },
    "house-kuroban":       { name: "Kuroban, the Bodyguard", icon: "attack", statBonus: 4, loadoutId: "bruiser",  levelOffset: 1, portraitKey: "boss", boss: true },
    "ashbound-cinder":     { name: "Cinder",                 icon: "elementFire", statBonus: 3, loadoutId: "burst",    levelOffset: 0, portraitKey: "bandit2" },
    "ashbound-slag":       { name: "Slag",                   icon: "elementEarth", statBonus: 4, loadoutId: "defender", levelOffset: 0, portraitKey: "bandit3" },
    "kazan-ashbound":      { name: "Kazan the Ashbound",     icon: "biomeVolcano", statBonus: 8, loadoutId: "boss",     levelOffset: 3, portraitKey: "boss", boss: true, scalesWithRivalry: true },
};

export function questbookEntry(id: string | null | undefined): QuestBookEntry | null {
    if (!id || !Object.prototype.hasOwnProperty.call(QUEST_BOOK, id)) return null;
    return QUEST_BOOK[id];
}

export function questbookStage(id: string | null | undefined, stage: number): QuestStage | null {
    const entry = questbookEntry(id);
    if (!entry) return null;
    const s = Math.floor(Number(stage) || 0);
    return s >= 0 && s < entry.stages.length ? entry.stages[s] : null;
}

/**
 * The (stable) epic a given sage offers — band-matched, deterministic from its id.
 * War-gated epics (requiresWar) are only offered while the player's village is at war.
 */
export function epicForWanderer(wandererId: string, level: number, opts?: { atWar?: boolean; hasRivalry?: boolean }): QuestBookEntry | null {
    const lvl = Math.floor(Number(level) || 1);
    const atWar = !!opts?.atWar;
    const hasRivalry = !!opts?.hasRivalry;
    const matching = Object.values(QUEST_BOOK).filter(q =>
        lvl >= q.bandMin && lvl <= q.bandMax && (!q.requiresWar || atWar) && (!q.requiresRivalry || hasRivalry));
    if (matching.length === 0) return null;
    let h = 0;
    for (let i = 0; i < wandererId.length; i++) h = (Math.imul(h, 31) + wandererId.charCodeAt(i)) >>> 0;
    return matching[h % matching.length];
}

/** Short, honest label for a stage's counter (the foe name carries the flavor). */
export function metricLabel(metric: QuestMetric): string {
    switch (metric) {
        case "totalPetWins": return "rewarded pet battles won";
        case "cardClashWins": return "Chronicle Showdowns won";
        case "totalTilesExplored": return "Explore actions completed";
        case "relicSurveyCount": return "regions explored";
        default: return "AI battles won";
    }
}

type QuestProgress = { id: string; stage: number; baseline: number };

/** The latest receipt identifies the attempt after a dropped report. Once
 * identified, include its earlier waves, even those before the pending fight. */
export function questbookBossWins(character: object, epic: QuestProgress, since = 0): number {
    const rows = (character as Record<string, unknown>).worldAiContextWins;
    if (!Array.isArray(rows)) return 0;
    const prefix = `${epic.id}:${epic.stage}:${epic.baseline}:`;
    let sealVersion = "", latest = since;
    for (const row of rows) {
        if (row?.kind !== "questbook-boss" || row.sourceId !== epic.id
            || (row.stage !== epic.stage && row.stage !== String(epic.stage))
            || typeof row.sealVersion !== "string" || !row.sealVersion.startsWith(prefix)
            || typeof row.proofId !== "string" || !row.proofId.trim()) continue;
        const at = Number(row.at ?? 0);
        if (Number.isFinite(at) && at >= latest) {
            latest = at;
            sealVersion = row.sealVersion;
        }
    }
    return sealVersion ? worldContextWinProofCount(character, {
        kind: "questbook-boss", sourceId: epic.id, stage: epic.stage, sealVersion,
    }) : 0;
}

export function questbookStageProgress(character: object, epic: QuestProgress, stage: QuestStage): number {
    if (stage.metric === "totalAiKills" && stage.bossId) return questbookBossWins(character, epic);
    const fields = character as Record<string, unknown>;
    return Math.max(0, (Number(fields[stage.metric]) || 0) - epic.baseline);
}

/** Choice-aware copy for the shared pursuit fight after the defector decision. */
export function questbookStageText(stage: QuestStage, choices?: Record<string, string> | null): string {
    if (stage.key !== "silencer") return stage.text;
    if (choices?.offer === "trust") {
        return "Defeat Shirakawa and both members of the erasure team using this quest's Fight button to protect the witness on the way to the courier.";
    }
    if (choices?.offer === "turnin") {
        return "Defeat Shirakawa and both members of the erasure team using this quest's Fight button to protect the prisoner and route copies on the way to your intelligence office.";
    }
    return stage.text;
}

/** A branch stage — the player must pick an option to advance. */
export function stageIsChoice(stage: QuestStage | null | undefined): boolean {
    return !!stage?.choice && stage.choice.options.length > 0;
}

/**
 * Extra boss difficulty earned from the sealed branch choices (e.g. carrying the
 * cursed bell raw wakes the Bell-Wraith enraged). Summed across all made choices and
 * applied client-side when the next boss is built (the bonus reward is server-sealed).
 */
export function bossStatBonusFromChoices(
    id: string | null | undefined,
    choices: Record<string, string> | null | undefined,
): number {
    const entry = questbookEntry(id);
    if (!entry || !choices) return 0;
    let bonus = 0;
    for (const stage of entry.stages) {
        if (!stage.choice) continue;
        const opt = stage.choice.options.find(o => o.key === choices[stage.key]);
        if (opt?.bossStatBonus) bonus += opt.bossStatBonus;
    }
    return bonus;
}

/**
 * The capstone's Kazan reflects YOUR specific rivalry: the more times your nemesis
 * has bested you on the road (wandererNemesis.tier), the harder his promoted form —
 * extra level + stat bonus, both capped so it stays very-hard, not impossible. A
 * fresh tier-1 rivalry barely bumps him; a long-running grudge makes him a wall.
 */
export function rivalryEscalation(tier: number | null | undefined): { level: number; stat: number } {
    const t = Math.max(0, Math.floor(Number(tier) || 0));
    return { level: Math.min(12, t * 2), stat: Math.min(8, t * 2) };
}

/** Round up while any time remains. Only an expired timer reads 0:00. */
export function timeLeftLabel(deadline: number | null | undefined, now: number): string | null {
    if (!deadline) return null;
    const ms = deadline - now;
    if (ms <= 0) return "0:00";
    const total = Math.ceil(ms / 1000);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
}
