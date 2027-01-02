import { makeId, playerSlug } from "./utils";

export type Letter = { from: string; text: string; ts: number; requestId?: string };
export type PendingLetter = { to: string; text: string; requestId: string };

/** Retrying an unchanged draft after a lost response reuses its receipt. */
export function prepareLetter(to: string, text: string, prior?: PendingLetter): PendingLetter {
    if (prior && prior.to === to && prior.text === text) return prior;
    return { to, text, requestId: makeId() };
}

/** The writer may already have a reply. Moderation can change the displayed text. */
export function confirmsLetter(data: readonly Letter[], sender: string, letter: PendingLetter): boolean {
    return data.some(row => row.requestId === letter.requestId && playerSlug(row.from) === playerSlug(sender));
}
