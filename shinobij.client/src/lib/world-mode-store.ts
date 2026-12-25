import { useEffect, useSyncExternalStore } from 'react';
import { isCoveredByCombat, subscribeCombatCover } from './combat-cover';
import type { VersionedCharacterCommit } from '../types/character';

/*
 * What this player sees of one mission or world event (api/world/<path>.ts).
 * Each mode makes one store, and it serves every screen that shows the mode:
 * the Mission Hall card, the sector board and the atlas. A mode that changes
 * by itself says how long to wait between reads, and does no work in a hidden
 * tab or under a fight. One that only the player moves is read when a screen
 * opens and after each step, never on a timer.
 */

export type ModeReply = { ok: boolean; error?: string };
type Raw = Record<string, unknown>;
type Seen<View> = View & {
    /** When this was read, for counting timers down. */
    at: number;
};

/** The saved character of the newest read that paid, until a screen has shown it. */
type SavedPayout = { player: string; character: unknown; version: number };
let owed: SavedPayout | null = null;
const owedListeners = new Set<() => void>();
const setOwed = (next: SavedPayout | null) => { owed = next; for (const listener of owedListeners) listener(); };
const subscribeOwed = (listener: () => void) => { owedListeners.add(listener); return () => { owedListeners.delete(listener); }; };

/** Any mode may pay when it is read, in the world or in the Mission Hall. Each of those screens shows the wallet it left. */
export function useWorldPayouts(playerName: string, commit?: VersionedCharacterCommit) {
    const payout = useSyncExternalStore(subscribeOwed, () => owed, () => owed);
    useEffect(() => {
        if (!payout || !commit) return;
        if (payout.player === playerName) commit(payout.character as Parameters<VersionedCharacterCommit>[0], payout.version || undefined);
        setOwed(null);
    }, [payout, playerName, commit]);
}

/** `value` when it has the shape a screen needs, or null. */
export const shaped = <T extends object>(value: unknown, ok: (value: T) => boolean): T | null => value && typeof value === 'object' && ok(value as T) ? value as T : null;

export function createModeStore<View extends object, Extra extends object = object>({ path, empty, read, extra, silent = 'Nothing happened. Try again.', wait, stale }: {
    path: string;
    empty: View;
    read: (data: Raw) => Partial<View>;
    /** What else a reply hands back to whoever asked. */
    extra?: (data: Raw, view: Partial<View>) => Extra;
    /** Said when the server gave no reason. */
    silent?: string;
    /** Milliseconds to the next read. Left out, the mode is never read on a timer. */
    wait?: (seen: Seen<View>) => number;
    /** Whether a screen that opens must read at once, whatever the timer says. */
    stale?: (seen: Seen<View>) => boolean;
}) {
    type Reply = ModeReply & Partial<Extra>;
    const blank: Seen<View> = { ...empty, at: 0 };
    const listeners = new Set<() => void>();
    let seen = blank, player = '', users = 0, timer = 0, revision = 0, opening = false;

    const publish = (next: Partial<Seen<View>>) => {
        seen = { ...seen, ...next };
        for (const listener of listeners) listener();
    };
    const ask = async (body?: object): Promise<Reply> => {
        const name = player;
        const failed = (error?: string) => ({ ok: false, error }) as Reply;
        if (!name) return failed();
        try {
            const url = `/api/world/${path}`, common = { cache: 'no-store' as const, signal: AbortSignal.timeout(12_000) };
            const response = body
                ? await fetch(url, { ...common, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ playerName: name, ...body }) })
                : await fetch(`${url}?playerName=${encodeURIComponent(name)}`, common);
            const data = await response.json().catch(() => null) as Raw | null;
            if (name !== player) return failed();
            if (!response.ok || !data?.ok) return failed(typeof data?.error === 'string' ? data.error : silent);
            const view = read(data);
            const version = Number(data._saveVersion) || 0;
            if (data.character && !(owed && owed.player === name && owed.version > version)) setOwed({ player: name, character: data.character, version });
            publish({ ...view, at: Date.now() } as Partial<Seen<View>>);
            return { ok: true, ...extra?.(data, view) } as Reply;
        } catch {
            return failed(silent);
        }
    };
    const schedule = () => {
        window.clearTimeout(timer);
        if (!wait || !users || !player || document.hidden || isCoveredByCombat()) return;
        const turn = ++revision;
        timer = window.setTimeout(async () => {
            await ask();
            if (turn === revision) schedule();
        }, seen.at === 0 ? 0 : wait(seen));
    };
    const send = async (body?: object) => { const reply = await ask(body); schedule(); return reply; };
    const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
    const current = () => seen;
    const refresh = () => send();
    const act = (action: string, input?: object) => send({ action, ...input });

    function useMode(playerName: string) {
        const view = useSyncExternalStore(subscribe, current, current);
        useEffect(() => {
            if (!playerName) return;
            if (player !== playerName) { player = playerName; seen = blank; opening = false; }
            users += 1;
            // Two parts of one screen may open the mode together: one read serves both.
            if ((!wait || stale?.(seen)) && !opening) { opening = true; void ask().finally(() => { opening = false; }); }
            schedule();
            const unbind = subscribeCombatCover(schedule);
            document.addEventListener('visibilitychange', schedule);
            return () => { users -= 1; unbind(); document.removeEventListener('visibilitychange', schedule); if (!users) { revision += 1; window.clearTimeout(timer); } };
        }, [playerName]);
        return { ...view, refresh, act };
    }
    return { useMode, act, current };
}

/** "a", "a and b", "a, b and c". */
export const sentenceList = (parts: readonly string[]): string => parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0] ?? '';

/**
 * What a player was handed, as a sentence part: "3,850 Ryō, 3 Bone Charms,
 * 4 Field Herb and 2 Iron Sand". Empty when nothing. `more` is a last item not
 * yet counted, as in "660 Ryō, 1 Bone Charm and resources".
 */
export function paidText(paid: { ryo: number; boneCharms?: number; fateShards?: number; items?: ReadonlyArray<{ name: string; count: number }> }, more?: string): string {
    const { ryo, boneCharms = 0, fateShards = 0, items = [] } = paid;
    return sentenceList([
        ...(ryo > 0 ? [`${ryo.toLocaleString()} Ryō`] : []),
        ...(boneCharms > 0 ? [`${boneCharms} Bone ${boneCharms === 1 ? 'Charm' : 'Charms'}`] : []),
        ...(fateShards > 0 ? [`${fateShards} Fate ${fateShards === 1 ? 'Shard' : 'Shards'}`] : []),
        ...items.map((item) => `${item.count} ${item.name}`),
        ...(more ? [more] : []),
    ]);
}
