import type { AnnouncementView, EraView, HallEntryView } from "./legacy";
import type { Character, PlayerRecord } from "../types/character";
import { isAdminAccountName } from "./admin-identity";
import { earnedStatPoints } from "./stats";
import { playerSlug } from "./utils";

/** The Hall may keep the last complete table during a failed refresh. */
type Place = { name: string; village?: string; rank: number };
export type SeasonArchiveRow = Place & { rating: number };
export type SeasonInfo = {
    current: { id: number; startedAt: number; endsAt: number } | null;
    lastSeason: { id: number; endedAt: number; player: SeasonArchiveRow[]; pet: SeasonArchiveRow[] } | null;
};
export type PetLadderRow = Place & { record: { wins: number; losses: number } };

/** The roster's public xp slot holds points. The local character still has the old XP field. */
export function hallPlayers(viewer: Character, roster: PlayerRecord[]): Character[] {
    const players = new Map<string, Character>();
    const self = playerSlug(viewer.name);
    for (const record of roster) {
        if (!record.character) continue;
        const key = playerSlug(record.name || record.character.name || "");
        if (key && key !== self && !record.unrankedRoster) {
            players.set(key, record.character.name === record.name || !record.name ? record.character : { ...record.character, name: record.name });
        }
    }
    if (self && !isAdminAccountName(viewer.name)) {
        players.set(self, { ...viewer, xp: earnedStatPoints(viewer) });
    }
    return Array.from(players.values());
}

/** The season archive and rewards break equal ratings by stable player key. */
export function hallTop(players: Character[], field: (c: Character) => number, limit = 10) {
    return [...players]
        .sort((a, b) => field(b) - field(a) || playerSlug(a.name).localeCompare(playerSlug(b.name)))
        .slice(0, limit);
}

export function seasonChampion(table: SeasonArchiveRow[]): SeasonArchiveRow | undefined {
    return table.find(row => row.rank === 1 && row.rating > 1000);
}

function validPlace(row: Place) {
    return typeof row?.name === "string" && row.name.trim().length > 0
        && (row.village == null || typeof row.village === "string")
        && Number.isSafeInteger(row.rank) && row.rank > 0;
}

export function readWarfrontStandings(reply: unknown): PetLadderRow[] {
    const rows = (reply as { ladder?: PetLadderRow[] } | null)?.ladder;
    if (!Array.isArray(rows) || !rows.every((row, i) => validPlace(row) && row.rank === i + 1
        && Number.isSafeInteger(row.record?.wins) && row.record.wins >= 0
        && Number.isSafeInteger(row.record.losses) && row.record.losses >= 0)) {
        throw new Error("Incomplete Warfront standings.");
    }
    return rows;
}

export function readRankedSeason(reply: unknown): SeasonInfo {
    const data = reply as SeasonInfo | null;
    const current = data?.current, previous = data?.lastSeason;
    const validTable = (rows: SeasonArchiveRow[]) => Array.isArray(rows)
        && rows.every(row => validPlace(row) && Number.isFinite(row.rating));
    if (!data || current === undefined || previous === undefined
        || (current !== null && (!Number.isSafeInteger(current.id) || !Number.isFinite(current.startedAt)
            || !Number.isFinite(current.endsAt) || current.endsAt <= current.startedAt))
        || (previous !== null && (!Number.isSafeInteger(previous.id) || !Number.isFinite(previous.endedAt)
            || !validTable(previous.player) || !validTable(previous.pet)))) {
        throw new Error("Incomplete ranked season.");
    }
    return data;
}

function stampedTitle(row: AnnouncementView | HallEntryView) {
    return Number.isSafeInteger(row?.id) && Number.isFinite(row.ts) && typeof row.title === "string";
}

export function validHallEntries(rows: HallEntryView[] | undefined): rows is HallEntryView[] {
    return Array.isArray(rows) && rows.every(row => stampedTitle(row)
        && typeof row.description === "string" && (row.correctionNote == null || typeof row.correctionNote === "string")
        && ["active", "corrected", "revoked", "hidden"].includes(row.status));
}

export function validAnnouncements(rows: AnnouncementView[] | undefined): rows is AnnouncementView[] {
    return Array.isArray(rows) && rows.every(row => stampedTitle(row)
        && typeof row.message === "string" && typeof row.type === "string"
        && ["low", "medium", "high", "mythic"].includes(row.importance));
}

export function validEras(rows: EraView[] | undefined): rows is EraView[] {
    return Array.isArray(rows) && rows.every(era => typeof era?.id === "string" && !!era.id
        && Number.isSafeInteger(era.number) && ["locked", "admin_available", "milestone_active", "unlocked"].includes(era.status)
        && [era.name, era.description, era.lore, era.banner].every(text => typeof text === "string")
        && [era.unlockedBy, era.unlockedVillage].every(text => text == null || typeof text === "string")
        && (era.unlockedAt == null || Number.isFinite(era.unlockedAt))
        && (era.chronicle == null || (Array.isArray(era.chronicle) && era.chronicle.every(line => typeof line === "string")))
        && (era.trigger == null || (typeof era.trigger.label === "string" && typeof era.trigger.fired === "boolean"
            && [era.trigger.firedBy, era.trigger.firedByVillage].every(text => text == null || typeof text === "string")))
        && Array.isArray(era.milestones) && era.milestones.every(goal =>
            typeof goal?.label === "string" && typeof goal.metric === "string" && typeof goal.done === "boolean"
            && Number.isFinite(goal.required) && Number.isFinite(goal.current)));
}
