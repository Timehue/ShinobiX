/*
 * Legacy system client API (docs/legacy-system-plan.md) — typed wrappers over
 * the /api/legacy/* endpoints.
 *
 * The public live-capability projection is the authoritative availability gate.
 * A local `legacy.v1=off` preference may additionally hide the feature, but can
 * never expose a server-disabled surface.
 */
import type { Character } from "../types/character";
import { playerSlug } from "./utils";
import {
    capabilityMutationAvailability,
    capabilityViewAvailability,
    liveCapabilitiesStore,
} from "./live-capabilities";
import {
    useCapabilityMutationAvailability,
    useCapabilityViewAvailability,
} from "./live-capabilities-context";

export function legacyAvailabilityAllowed(preferenceEnabled: boolean, serverEnabled: boolean | null): boolean {
    return preferenceEnabled && serverEnabled === true;
}

export function isLegacyEnabled(): boolean {
    return legacyAvailabilityAllowed(
        legacyPreferenceEnabled(),
        capabilityViewAvailability(liveCapabilitiesStore.getSnapshot(), "legacy") === "available",
    );
}

export function isLegacyMutationEnabled(): boolean {
    return legacyAvailabilityAllowed(
        legacyPreferenceEnabled(),
        capabilityMutationAvailability(liveCapabilitiesStore.getSnapshot(), "legacy") === "available",
    );
}

// The Legacy system is a gameplay layer, not a per-device preference: the old
// localStorage `legacy.v1 = "off"` switch let one browser hide sages, emissaries
// and legacy rewards that the account still had. It is now a constant (ON); the
// only gate that remains is the SERVER's ENABLE_LEGACY capability, read above via
// the live-capabilities store. Kept as a function so the two availability
// helpers read unchanged.
function legacyPreferenceEnabled(): boolean {
    return true;
}

export type LegacyRarity = "basic" | "rare" | "legendary" | "mythic";

export type CharacterLegacy = {
    legacyId: string;
    stage: 1 | 2 | 3 | 4 | 5;
    acceptedAt: number;
    awakenedAt?: number;
    boundAt?: number;
    provenAt?: number;
    mythicAt?: number;
    /** World Era this legacy was taken up in (1-5) — server-stamped at accept,
     *  permanent. Absent on legacies accepted before this shipped. */
    eraBorn?: number;
    titles: string[];
};

/** Era number → the evocative "Age" name, for pinning a legacy to the world
 *  timeline ("taken up in the Age of Village Dominion"). Mirrors the era roster
 *  in api/_era-defs.ts; kept as a tiny static map so surfacing it needs no fetch. */
export const ERA_AGE_NAMES: Record<number, string> = {
    1: "the Age of Awakening",
    2: "the Age of the Hollow Gate",
    3: "the Age of Village Dominion",
    4: "the Age of the World Boss",
    5: "the Age of Mythic Legacies",
};
export function eraAgeName(n: number | undefined | null): string | null {
    return n != null && ERA_AGE_NAMES[n] ? ERA_AGE_NAMES[n] : null;
}

export type LegacyDefView = {
    id: string; name: string; category: string;
    villageAffinity: string | null; title: string; flavor: string; badge: string | null;
};

export type SageOfferView = {
    status: "spawned" | "declined" | "accepted" | "expired";
    offers: Array<{ legacyId: string; name: string; category: string; flavor: string; title: string; villageAffinity: string | null; badge?: string | null;
        /** Rank-free preview of the signature technique this legacy grants (name,
         *  shape, effect names; NO percents/EP/rank). Unlocks at Stage 2. */
        signature?: { name: string; shape: string; effects: string[]; unlockStage: number } | null;
        trialActivities?: string[] }>;
    sector: number;
    spawnedAt: number;
    expiresAt: number;
};

export type TrialKindView = "awaken" | "bind" | "prove" | "mythic";
export type TrialObjectiveView = { stat: string; delta: number; progress: number; done: boolean };
export type TrialView = {
    id: string;
    legacyId: string; kind: TrialKindView; startedAt: number; attempt: number;
    variant?: number;
    objectives: TrialObjectiveView[];
};

export type SageAcceptResult = {
    ok: boolean;
    reason?: string;
    legacy?: CharacterLegacy;
    trial?: TrialView;
    intro?: string;
    character?: Character;
    _saveVersion?: number;
    /** Newly granted server-owned Chronicle records. Presentation receipt only;
     * callers must never mutate the local tile-card collection from this list. */
    chronicleCards?: string[];
};

export type TrialCompleteResult = {
    ok: boolean;
    reason?: string;
    legacy?: CharacterLegacy;
    title?: string | null;
    completion?: string;
    objectives?: TrialObjectiveView[];
    character?: Character;
    _saveVersion?: number;
    receiptId?: string;
    /** Newly granted server-owned Chronicle records. Presentation receipt only;
     * callers must never mutate the local tile-card collection from this list. */
    chronicleCards?: string[];
};

export type ChronicleRecordReceipt = {
    heading: string;
    message: string;
    count: number;
};

/** Turn a server grant receipt into diegetic ceremony copy. This intentionally
 * carries no card ids and performs no collection write: the save transaction
 * already owns the grant, while the client only announces what was recorded. */
export function buildChronicleRecordReceipt(
    chronicleCards: readonly string[] | null | undefined,
    kind: "sage-acceptance" | "legacy-awakening",
    legacyName?: string | null,
): ChronicleRecordReceipt | null {
    const count = new Set((chronicleCards ?? []).map((id) => id.trim()).filter(Boolean)).size;
    if (count === 0) return null;

    const cardPhrase = count === 1 ? "a new card" : `${count} new cards`;
    const collectionPhrase = count === 1
        ? "The record is already in your Chronicle collection."
        : "The records are already in your Chronicle collection.";
    const witnessedMoment = kind === "sage-acceptance"
        ? "your witnessed covenant with the Wandering Sage"
        : legacyName?.trim()
            ? `the moment ${legacyName.trim()} awakened through your freely chosen, witnessed deeds`
            : "this freely chosen, witnessed Legacy awakening";

    return {
        heading: "Chronicle Record Preserved",
        message: `Chronicle scribes preserve ${witnessedMoment} as ${cardPhrase}. ${collectionPhrase}`,
        count,
    };
}

export type LegacyStatusView = {
    level: number;
    minLevelReached: boolean;
    legacy: CharacterLegacy | null;
    /** Accepted legacy's category (server-resolved) — emissary matching. */
    legacyCategory?: string | null;
    trial: TrialView | null;
    /** The Sage's charge for the active trial (server-authored narrative). */
    trialIntro?: string | null;
    offer: SageOfferView | null;
    strongest: Array<{ category: string; tier: string }>;
    eligibleCount: number;
    /** Present on authenticated reads so a marker-only acceptance repair is
     * adopted atomically instead of waiting for the next full save load. */
    character?: Character;
    _saveVersion?: number;
    repaired?: boolean;
    effectsPending?: boolean;
};

export type AnnouncementView = {
    id: number; ts: number; type: string; importance: "low" | "medium" | "high" | "mythic";
    title: string; message: string; player?: string; village?: string; legacyId?: string;
    meta?: Record<string, unknown>;
};

export type HallEntryView = {
    id: number; ts: number; entryType: string; title: string; description: string;
    player?: string; village?: string; legacyId?: string;
    status: "active" | "corrected" | "revoked" | "hidden"; correctionNote?: string;
};

export const RARITY_COLORS: Record<LegacyRarity, string> = {
    basic: "#9aa3b2", rare: "#60a5fa", legendary: "#f59e0b", mythic: "#c084fc",
};

async function getJson<T>(url: string): Promise<T | null> {
    try {
        const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
        if (!res.ok) return null;
        return (await res.json()) as T;
    } catch { return null; }
}

async function postJson<T>(url: string, body: Record<string, unknown>): Promise<T | null> {
    try {
        const res = await fetch(url, {
            method: "POST",
            signal: AbortSignal.timeout(15_000),
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
        if (!res.ok && res.status !== 409) return null;
        const reply = await res.json();
        if (!res.ok && reply?.ok !== false) return null;
        return reply as T;
    } catch { return null; }
}

const text = (value: unknown) => typeof value === "string" && value.trim().length > 0;
const positive = (value: number) => Number.isSafeInteger(value) && value > 0;
const trialKinds = ["awaken", "bind", "prove", "mythic"];

function validLegacy(legacy?: CharacterLegacy | null): legacy is CharacterLegacy {
    return !!legacy && text(legacy.legacyId) && positive(legacy.stage) && legacy.stage <= 5
        && Number.isFinite(legacy.acceptedAt) && Array.isArray(legacy.titles) && legacy.titles.every(text);
}

function validObjectives(rows?: TrialObjectiveView[]) {
    return Array.isArray(rows) && rows.length > 0 && rows.every(row =>
        text(row?.stat) && positive(row.delta) && Number.isSafeInteger(row.progress)
        && row.progress >= 0 && row.progress <= row.delta && row.done === (row.progress === row.delta));
}

function validTrial(trial: TrialView | undefined, legacy: CharacterLegacy) {
    return !!trial && text(trial.id) && trial.legacyId === legacy.legacyId
        && trialKinds.includes(trial.kind) && trial.kind === trialKinds[legacy.stage - 1]
        && positive(trial.attempt) && Number.isFinite(trial.startedAt) && validObjectives(trial.objectives);
}

function matchingSnapshot(name: string, reply: Partial<Pick<LegacyStatusView, "character" | "_saveVersion" | "legacy">>) {
    const { character, _saveVersion, legacy } = reply;
    return !!character && text(character.name) && playerSlug(character.name) === playerSlug(name)
        && Number.isSafeInteger(_saveVersion) && _saveVersion! >= 0 && positive(character.level)
        && Number.isFinite(character.ryo) && Array.isArray(character.inventory) && !!character.stats
        && validLegacy(legacy) && validLegacy(character.legacy)
        && legacy.legacyId === character.legacy.legacyId && legacy.stage === character.legacy.stage;
}

export async function fetchLegacyStatus(playerName: string): Promise<LegacyStatusView | null> {
    const status = await getJson<LegacyStatusView>(`/api/legacy/stats?playerName=${encodeURIComponent(playerName)}`);
    if (!status || !Number.isFinite(status.level) || typeof status.minLevelReached !== "boolean"
        || !Array.isArray(status.strongest) || !status.strongest.every(s => text(s?.category) && text(s.tier))
        || !Number.isFinite(status.eligibleCount) || (status.legacy !== null && !validLegacy(status.legacy))
        || (status.trial !== null && (!status.legacy || !validTrial(status.trial, status.legacy)))
        || (status.trialIntro != null && typeof status.trialIntro !== "string")
        || (status.offer != null && !validSageOffer(status.offer))) return null;
    if ((status.repaired || status.character !== undefined || status._saveVersion !== undefined)
        && !matchingSnapshot(playerName, status)) return null;
    return status;
}

export async function fetchLegacyDefinitions(): Promise<{ minLevel: number; legacies: LegacyDefView[] } | null> {
    const data = await getJson<{ minLevel: number; legacies: LegacyDefView[] }>("/api/legacy/definitions");
    return data && positive(data.minLevel) && Array.isArray(data.legacies) && data.legacies.length
        && data.legacies.every(d => text(d?.id) && text(d.name) && text(d.category) && typeof d.flavor === "string"
            && typeof d.title === "string" && (d.badge == null || typeof d.badge === "string")) ? data : null;
}

/** Compatibility entry point for non-React callers. It reads the same live
 * projection as the hook and never probes a feature endpoint for availability. */
export async function isLegacyServerLive(): Promise<boolean> {
    return isLegacyEnabled();
}

/**
 * Server availability is the only enable gate. A local preference may hide
 * the feature, but it cannot expose a server-disabled Legacy surface. The
 * hook subscribes to the shared provider and re-renders every entry point when
 * authoritative availability changes.
 */
export function useLegacyAvailability(): boolean {
    const availability = useCapabilityViewAvailability("legacy");
    return legacyAvailabilityAllowed(legacyPreferenceEnabled(), availability === "available");
}


export function useLegacyMutationAvailability(): boolean {
    const availability = useCapabilityMutationAvailability("legacy");
    return legacyAvailabilityAllowed(legacyPreferenceEnabled(), availability === "available");
}

function validSageOffer(offer: SageOfferView) {
    const paths = offer?.offers;
    return offer?.status === "spawned" && Number.isSafeInteger(offer.sector)
        && Number.isFinite(offer.spawnedAt) && Number.isFinite(offer.expiresAt) && offer.expiresAt > offer.spawnedAt
        && Array.isArray(paths) && paths.length > 0 && paths.every(path =>
            text(path?.legacyId) && text(path.name) && text(path.category) && typeof path.flavor === "string"
            && text(path.title) && (path.badge == null || text(path.badge))
            && (path.villageAffinity == null || typeof path.villageAffinity === "string")
            && (path.signature == null || (text(path.signature.name) && text(path.signature.shape)
                && Array.isArray(path.signature.effects) && path.signature.effects.every(text))))
        && new Set(paths.map(path => path.legacyId)).size === paths.length;
}

type SageState = Pick<LegacyStatusView, "offer" | "character" | "_saveVersion" | "legacy">;

/** The map only polls while it has no Legacy. A completed choice in a
 * different tab or after Step away may need one full save read to catch up. */
export async function fetchSageState(playerName: string): Promise<SageState | null> {
    const state = await getJson<SageState>(`/api/legacy/sage?playerName=${encodeURIComponent(playerName)}`);
    if (!state || (state.offer !== null && !validSageOffer(state.offer))) return null;
    if (state.legacy == null) return { offer: state.offer, legacy: null };
    if (state.offer || !validLegacy(state.legacy)) return null;
    const snapshot = state.character ? state : await getJson<Pick<SageState, "character" | "_saveVersion">>(`/api/save/${encodeURIComponent(playerName.toLowerCase())}`);
    const result = { offer: null, legacy: state.legacy, character: snapshot?.character, _saveVersion: snapshot?._saveVersion };
    return matchingSnapshot(playerName, result) ? result : null;
}

export function sageDecline(playerName: string, spawnedAt: number): Promise<{ ok: boolean; reason?: string } | null> {
    return postJson(`/api/legacy/sage`, { action: "decline", playerName, spawnedAt });
}

export async function sageAccept(playerName: string, legacyId: string, spawnedAt: number): Promise<SageAcceptResult | null> {
    const reply = await postJson<SageAcceptResult>(`/api/legacy/sage`, { action: "accept", playerName, legacyId, spawnedAt });
    if (reply?.ok !== true) return reply?.ok === false ? reply : null;
    if (!matchingSnapshot(playerName, reply) || reply.legacy?.legacyId !== legacyId
        || ((reply.legacy.stage === 1 || reply.trial != null) && !validTrial(reply.trial, reply.legacy))
        || (reply.intro != null && typeof reply.intro !== "string")
        || (reply.chronicleCards != null && (!Array.isArray(reply.chronicleCards) || !reply.chronicleCards.every(text)))) {
        return { ok: false, reason: "unverified" };
    }
    return reply;
}

type TrialStartResult = { ok: boolean; reason?: string; trial?: TrialView; intro?: string };

async function requestTrial(playerName: string, legacy: CharacterLegacy, previous?: TrialView): Promise<TrialStartResult | null> {
    const command = previous ? { action: "reroll", trialId: previous.id } : { action: "start" };
    const result = await postJson<TrialStartResult>("/api/legacy/trial", { playerName, ...command });
    if (result?.ok === false) return result;
    const trial = result?.trial;
    if (result?.ok !== true || !trial || !validTrial(trial, legacy)
        || (result.intro != null && typeof result.intro !== "string")
        || (previous && (trial.id === previous.id || trial.attempt !== previous.attempt + 1))) return null;
    return result;
}

export function trialStart(playerName: string, legacy: CharacterLegacy) {
    return requestTrial(playerName, legacy);
}

/** Reset only the attempt shown in the confirmation. Never reroll an unseen replacement. */
export function trialReroll(playerName: string, legacy: CharacterLegacy, trial: TrialView) {
    if (!validTrial(trial, legacy)) return Promise.resolve(null);
    return requestTrial(playerName, legacy, trial);
}

export async function trialComplete(playerName: string, trialId?: string): Promise<TrialCompleteResult | null> {
    if (!trialId) return null;
    const result = await postJson<TrialCompleteResult>("/api/legacy/trial", { action: "complete", playerName, ...(trialId ? { trialId } : {}) });
    if (result?.ok === false) {
        if (result.reason === "incomplete") return validObjectives(result.objectives) ? result : null;
        return { ok: false, reason: result.reason };
    }
    if (result?.ok !== true || result.receiptId !== trialId || !matchingSnapshot(playerName, result)
        || (result.title != null && typeof result.title !== "string")
        || (result.completion != null && typeof result.completion !== "string")
        || (result.chronicleCards != null && (!Array.isArray(result.chronicleCards) || !result.chronicleCards.every(text)))) return null;
    return result;
}

export function fetchAnnouncements(limit = 20): Promise<{ announcements: AnnouncementView[]; latestId: number } | null> {
    return getJson(`/api/announcements?limit=${limit}`);
}

export function fetchHallOfLegends(): Promise<{ entries: HallEntryView[] } | null> {
    return getJson(`/api/hall-of-legends`);
}

export type EraMilestoneView = { metric: string; label: string; required: number; current: number; done: boolean };
export type EraView = {
    id: string; number: number; name: string; description: string; lore: string; banner: string;
    chronicle?: string[];
    status: "locked" | "admin_available" | "milestone_active" | "unlocked";
    milestones: EraMilestoneView[];
    trigger: { label: string; fired: boolean; firedBy?: string; firedByVillage?: string } | null;
    unlockedBy: string | null; unlockedVillage: string | null; unlockedAt: number | null;
};

// Brief overlapping reads from the Hall and Daily Briefing can share a
// response. A later retry starts its own request if a previous read stalls.
const ERAS_SHARE_MS = 1_000;
let erasInFlight: { request: Promise<{ eras: EraView[] } | null>; startedAt: number } | null = null;
export function fetchEras(): Promise<{ eras: EraView[] } | null> {
    const now = Date.now();
    if (erasInFlight && now - erasInFlight.startedAt < ERAS_SHARE_MS) return erasInFlight.request;
    const request = getJson<{ eras: EraView[] }>(`/api/eras`);
    const entry = { request, startedAt: now };
    erasInFlight = entry;
    void request.finally(() => { if (erasInFlight === entry) erasInFlight = null; });
    return request;
}

// ── Custom-title cosmetics (handoff §Title System pricing tiers) ────────────
// Style + icon are pure cosmetics on the title chip; the SERVER allowlists
// both fields at save-sanitize (api/save/[name].ts), so nothing outside these
// sets ever persists. Costs follow the plan's recommendation: base text title
// stays 10 shards (grandfathered pricing); the new options are the premium.
export {
    PROFILE_TITLE_STYLE_COST as TITLE_STYLE_COST,
    PROFILE_TITLE_ICON_COST as TITLE_ICON_COST,
} from "../../../shared/profile-settlement";
export const TITLE_STYLES: ReadonlyArray<{ id: string; label: string; color: string }> = [
    { id: "", label: "Classic Gold", color: "#fde68a" },
    { id: "ember", label: "Ember", color: "#fb923c" },
    { id: "frost", label: "Frost", color: "#7dd3fc" },
    { id: "verdant", label: "Verdant", color: "#86efac" },
    { id: "shadow", label: "Shadow", color: "#c084fc" },
    { id: "royal", label: "Royal", color: "#818cf8" },
    { id: "crimson", label: "Crimson", color: "#f87171" },
];
// Persisted title IDs must stay compatible with the server.
export const TITLE_ICON_LABELS = new Map([
    ["", "None"], ["\u2694\uFE0F", "Crossed swords"], ["\u{1F319}", "Moon"],
    ["\u{1F525}", "Fire"], ["\u2744\uFE0F", "Snow"], ["\u{1F343}", "Leaf"],
    ["\u{1F451}", "Crown"], ["\u{1F43A}", "Wolf"], ["\u2B50", "Star"],
]);
export const TITLE_ICONS: readonly string[] = [...TITLE_ICON_LABELS.keys()];
export function titleStyleColor(styleId: string | undefined | null): string {
    return TITLE_STYLES.find((s) => s.id === (styleId ?? ""))?.color ?? "#fde68a";
}

/** Human labels for trial objective stats (server stat keys → player words). */
// Human labels for every stat a trial objective can surface. Drift-guarded:
// the server lint (api/_legacy-defs.test.ts) fails if a trial template uses a
// stat with no label here.
export const TRIAL_STAT_LABELS: Record<string, string> = {
    towerClears: "Battle Tower clears", towerCleanClears: "Tower clears with no squad knockouts",
    towerParClears: "Tower clears within par", towerMechanicClears: "Tower clears with a successful boss-mechanic response",
    spireClears: "Endless Spire clears", clanBossOperations: "active Clan Boss operation victories",
    worldBossOperations: "active World Boss operations", riftQuests: "Rift quests completed",
    gatheringClaims: "gathering finds collected", craftsCompleted: "items forged",
    professionActions: "verified profession deeds",
    ninjutsuKills: "Ninjutsu specialist victories", genjutsuKills: "Genjutsu specialist victories",
    taijutsuKills: "Taijutsu specialist victories", bukijutsuKills: "Bukijutsu specialist victories",
    ninjutsuDamage: "damage dealt as a Ninjutsu specialist", genjutsuDamage: "damage dealt as a Genjutsu specialist",
    taijutsuDamage: "damage dealt as a Taijutsu specialist", bukijutsuDamage: "damage dealt as a Bukijutsu specialist",
    pvpWins: "PvP wins", pvpKills: "PvP takedowns", rankedWins: "ranked player wins",
    sameRankWins: "wins within your level band", defensiveWins: "defensive wins",
    missionCompletions: "missions completed",
    pveKills: "foes defeated", eliteKills: "elite foes defeated",
    huntCompletions: "hunts completed", dungeonClears: "dungeons cleared",
    hollowGateClears: "Hollow Gate clears", raidsCompleted: "raids or infiltrations completed",
    bossContribution: "weekly-boss damage dealt", warMissions: "war missions",
    villageDonations: "ryo value donated to your village", healingDone: "HP healed in battle",
    shieldsApplied: "shields granted", damageBlocked: "damage absorbed by shields",
    comebackWins: "clutch wins at 15% HP or less", higherLevelWins: "upset wins (5+ levels higher, or 100+ ranked rating higher at level 96+)",
    sectorDefenses: "guard or sector defenses held",
    tilesExplored: "tiles explored", sectorDiscoveries: "sector discoveries",
    hiddenFinds: "Wanderer ambushes cleared", wandererQuests: "wanderer quests finished",
    petDuelWins: "pet duel wins", petExpeditions: "pet expeditions completed",
    cardClashWins: "Chronicle Showdown wins",
    warContribution: "war contribution earned", warPvpKills: "war PvP takedowns",
};
