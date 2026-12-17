import { randomUUID } from 'node:crypto';
import type { HomeProgress } from '../../shared/residence.js';
import { kv } from '../_storage.js';
import type { PlayerSaveMutation } from '../save/_mutate-player-save.js';

/**
 * Village Home's live visit state lives in a small side row, not in the save.
 *
 * A practicing client checks in about once a minute, yet earns roughly one XP
 * every six. Rewriting the whole save for every check-in was pure write load,
 * so a check-in that moves nothing but the visit clock (lease cursor, hidden
 * flag, accrued fraction, elapsed budget) writes only `home-visit:<name>`.
 * The save is written when something durable changes: XP lands (pet, jutsu,
 * profession, gathering skill or the hunter field guide), the daily earned
 * total moves, or a legacy save needs its first checkpoint mark.
 *
 * Crash safety. The save's residence carries a `mark`, and the row is valid
 * only while its `mark` equals the save's. Every save write here stamps a fresh
 * mark, then deletes the row. A crash after the save commit and before the
 * delete leaves a row whose mark no longer matches, so it is ignored and the
 * save (which already holds the reward and the state that produced it) wins.
 * A crash before the commit changes nothing, and the next check-in recomputes
 * the same reward from the same row. Both writes happen under the
 * `save:<name>` lock that mutatePlayerSave holds, so concurrent check-ins
 * serialize and none of them can settle the same interval twice.
 */
export type MarkedHome = HomeProgress & { mark?: string };
type VisitRow = { mark: string; residence: MarkedHome };

/** Longer than any interval a returning visit can still settle (one UTC day). */
export const HOME_VISIT_TTL_SEC = 2 * 86_400;
export const homeVisitKey = (playerName: string) => `home-visit:${playerName}`;

type Data = Record<string, unknown>;

/** The residence a check-in should start from: the row when it is bound to this save, else the save's own. */
export async function liveResidence(playerName: string, character: Data): Promise<MarkedHome | undefined> {
    const saved = character.residence as MarkedHome | undefined;
    if (!saved || typeof saved !== 'object' || typeof saved.mark !== 'string' || !saved.mark) return saved;
    const row = await kv.get<VisitRow>(homeVisitKey(playerName));
    if (!row || row.mark !== saved.mark || !row.residence || typeof row.residence !== 'object') return saved;
    return { ...row.residence, mark: saved.mark };
}

/**
 * The character with its live Home visit, for busy checks in other endpoints
 * (homeTrainingBusy / petBusyReason). Read under the save lock, like the save.
 */
export async function liveHomeCharacter<T extends Data>(playerName: string, character: T): Promise<T> {
    const residence = await liveResidence(playerName, character);
    return residence === character.residence ? character : { ...character, residence };
}

function durableHomeChange(before: MarkedHome | undefined, after: MarkedHome | undefined): boolean {
    if (!before || !after) return before !== after;
    return before.earned !== after.earned || before.guide !== after.guide
        || JSON.stringify(before.gathered ?? {}) !== JSON.stringify(after.gathered ?? {});
}

function otherFieldsChanged(before: Data, after: Data): boolean {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    keys.delete('residence');
    for (const key of keys) if (before[key] !== after[key]) return true;
    return false;
}

/**
 * Turn a Home decision into the save mutation that persists it. `stored` is
 * the save's character as read under the lock, `before` the same character
 * with its live residence, and `decision` what advanceHome made of `before`.
 */
export async function persistHomeDecision<T>(
    playerName: string,
    stored: Data,
    before: Data,
    decision: PlayerSaveMutation<T>,
): Promise<PlayerSaveMutation<T>> {
    if (!decision.ok) return decision;
    const next = decision.character;
    const nextHome = next.residence as MarkedHome | undefined;
    const savedMark = (stored.residence as MarkedHome | undefined)?.mark;
    const durable = !nextHome || typeof savedMark !== 'string' || !savedMark
        || otherFieldsChanged(before, next)
        || durableHomeChange(before.residence as MarkedHome | undefined, nextHome);
    if (durable) {
        const residence = nextHome ? { ...nextHome, mark: randomUUID() } : nextHome;
        return {
            ...decision,
            character: { ...next, residence },
            afterCommit: async () => {
                // The fresh mark already retired the row; this only tidies it.
                try { await kv.del(homeVisitKey(playerName)); } catch (error) {
                    console.error('[village-home] could not remove the retired visit row:', error);
                }
            },
        };
    }
    const residence: MarkedHome = { ...nextHome, mark: savedMark };
    await kv.set(homeVisitKey(playerName), { mark: savedMark, residence } satisfies VisitRow, { ex: HOME_VISIT_TTL_SEC });
    return { ...decision, character: { ...next, residence }, write: false };
}
