// Mentor rewards are applied through the server's versioned character snapshot.
import type { Character } from "../types/character";
import { AMBIGUOUS_ACTION_MESSAGE } from "./ambiguous-action";
import { saveConflictAccountKey } from "./save-conflict";

export type MentorStudent = { student: string; startedAt: number; claimed: string[]; claimable: string[] };
export type MentorView = { asSensei: { students: MentorStudent[] }; asStudent: { sensei: string | null } };

export const MENTOR_MILESTONE_LABEL: Record<string, string> = {
    academy: "Academy graduate",
    level20: "Level 20",
    level40: "Level 40",
    rankedWin: "First ranked win",
};

/** An unavailable list must not be presented as a confirmed empty roster. */
export async function fetchMentorView(player: string): Promise<MentorView | null> {
    try {
        const res = await fetch(`/api/clan/mentor?player=${encodeURIComponent(player)}`);
        if (!res.ok) return null;
        const data = await res.json() as MentorView;
        const students = data?.asSensei?.students;
        const sensei = data?.asStudent?.sensei;
        if (sensei !== null && typeof sensei !== "string") return null;
        const list = (value: string[]) => Array.isArray(value) && value.every(item => typeof item === "string");
        return Array.isArray(students) && students.every(s => typeof s?.student === "string" && s.student.trim()
            && list(s.claimed) && list(s.claimable)) ? data : null;
    } catch {
        return null;
    }
}

type MentorPayment = {
    claimed: number; seals: number; contrib: number; milestones: string[];
    character?: Character; _saveVersion?: number;
};
type MentorFailure = { ok: false; error: string };
const unknownResult: MentorFailure = { ok: false, error: AMBIGUOUS_ACTION_MESSAGE };

async function postMentor(action: string, playerName: string, studentName: string): Promise<({ ok: true } & Partial<MentorPayment>) | MentorFailure> {
    try {
        const res = await fetch("/api/clan/mentor", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action, playerName, studentName }),
        });
        const data = await res.json();
        if (res.ok && data?.ok === true) return data;
        if (typeof data?.error === "string" && data.error) return { ok: false, error: data.error };
    } catch { /* The server may already have acted. Check the roster before retrying. */ }
    return unknownResult;
}

export async function assignStudent(playerName: string, studentName: string): Promise<{ ok: boolean; error?: string }> {
    const result = await postMentor("assign", playerName, studentName);
    return result.ok ? { ok: true } : result;
}

export async function claimMentor(playerName: string, studentName: string): Promise<MentorPayment & { ok: boolean; error?: string }> {
    const empty = { claimed: 0, seals: 0, contrib: 0, milestones: [] };
    const result = await postMentor("claim", playerName, studentName);
    if (!result.ok) return { ...empty, ...result };
    const { claimed, seals, contrib, milestones, character, _saveVersion } = result;
    if (claimed === 0) return { ...empty, ok: true };
    const count = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;
    if (!count(claimed) || !count(seals) || !count(contrib) || !count(_saveVersion)
        || !Array.isArray(milestones) || milestones.length !== claimed
        || typeof character?.name !== "string" || saveConflictAccountKey(character.name) !== saveConflictAccountKey(playerName)) {
        return { ...empty, ...unknownResult };
    }
    return { ok: true, claimed, seals, contrib, milestones, character, _saveVersion };
}

export async function releaseStudent(playerName: string, studentName: string, onError?: (message: string) => void): Promise<boolean> {
    const result = await postMentor("release", playerName, studentName);
    if (!result.ok) onError?.(result.error);
    return result.ok;
}
