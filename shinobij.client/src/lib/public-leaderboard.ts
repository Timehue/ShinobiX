import { publicTournamentSchedule } from "../../../shared/tournaments";

type PublicTournament = {
    id?: string;
    name?: string;
    createdBy?: string;
    startsAt?: number;
    endsAt?: number;
    participants?: string[];
    advancedPlayers?: string[];
    winnerName?: string;
    endedAt?: number;
} | null;

type PublicLeaderboardBoardId =
    | "ranked"
    | "ranked2v2"
    | "petRanked"
    | "level"
    | "xp"
    | "kills"
    | "pets"
    | "endless"
    | "villageWars"
    | "professions"
    | "battleTower"
    | "hollowGate"
    | "spire"
    | "clans";
export type PublicLeaderboardTab = PublicLeaderboardBoardId | "tournament";
type PublicLeaderboardRow = {
    rank: number;
    name: string;
    value: number;
    label: string;
    level?: number;
    village?: string;
    specialty?: string;
    clan?: string;
    online?: boolean;
    lastSeenAt?: number;
    members?: number;
    onlineMembers?: number;
};
type PublicLeaderboardBoard = {
    id: PublicLeaderboardBoardId;
    label: string;
    valueLabel: string;
    suffix: string;
    rows: PublicLeaderboardRow[];
};

type PublicGateWeek = {
    affix?: { name: string; blurb: string };
    leaderboard: { rank: number; name: string; floor: number; village?: string }[];
};

function optionalText(value: unknown) {
    return value == null || typeof value === "string";
}
function validNames(names: unknown) {
    return names == null || (Array.isArray(names) && names.every(name => typeof name === "string"));
}

export function readPublicTournament(reply: unknown) {
    const data = reply as { tournamentSchedule?: unknown; arenaTournament?: PublicTournament } | null;
    const schedule = publicTournamentSchedule(data?.tournamentSchedule);
    if (schedule) return { schedule, tournament: null };
    const event = data?.arenaTournament;
    if (data?.tournamentSchedule != null || event === undefined || (event !== null && (
        typeof event !== "object" || Array.isArray(event) || !optionalText(event.name)
        || !optionalText(event.createdBy) || !optionalText(event.winnerName)
        || !validNames(event.participants) || !validNames(event.advancedPlayers)
        || (event.endsAt != null && !Number.isFinite(event.endsAt))
        || (event.endedAt != null && !Number.isFinite(event.endedAt))
        || (!event.id && !event.name && !event.participants && !event.endsAt)
    ))) throw new Error("Incomplete public tournament.");
    return { schedule: null, tournament: event };
}

export function readPublicGateWeek(reply: unknown): PublicGateWeek {
    const weekly = reply as PublicGateWeek | null;
    if (!weekly || !Array.isArray(weekly.leaderboard)
        || (weekly.affix != null && (typeof weekly.affix.name !== "string" || typeof weekly.affix.blurb !== "string"))
        || !weekly.leaderboard.every((row, i) => row?.rank === i + 1 && typeof row.name === "string" && row.name.trim()
            && Number.isSafeInteger(row.floor) && row.floor >= 0 && optionalText(row.village))) {
        throw new Error("Incomplete weekly depths.");
    }
    return weekly;
}

/** A malformed board must not take the healthy ones down with it. A missing
 * board is different from a confirmed list with no scores. */
export function readPublicBoards(reply: unknown) {
    const list = (reply as { boards?: PublicLeaderboardBoard[] } | null)?.boards;
    if (!Array.isArray(list)) throw new Error("Missing leaderboard data.");
    const boards = new Map<PublicLeaderboardBoardId, PublicLeaderboardBoard>();
    for (const board of list) {
        if (typeof board?.id !== "string" || !board.id || !optionalText(board.label) || !Array.isArray(board.rows)) continue;
        if (!board.rows.every((row, i) => row?.rank === i + 1 && typeof row.name === "string" && row.name.trim()
            && Number.isFinite(row.value) && optionalText(row.label) && optionalText(row.clan) && optionalText(row.village)
            && (row.members == null || Number.isSafeInteger(row.members))
            && (row.onlineMembers == null || Number.isSafeInteger(row.onlineMembers)))) continue;
        boards.set(board.id, board);
    }
    return boards;
}
