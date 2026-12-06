/**
 * The Catacombs party room on the shared socket, after chat-rooms.ts.
 *
 * A member with the run open asks to join its room; the server checks they are
 * in that run, then joins. The step endpoint emits each accepted step to the
 * room (notify.ts pushCatacombsStep), so members see each other walk. The
 * endpoints stay the authority: a frame only moves a teammate's marker, and the
 * run's poll corrects anything a dropped frame left behind.
 *
 * Membership is checked at join time only. Nobody joins a run after it starts,
 * so a socket in the room belongs to someone who entered it. A member who
 * leaves the run is not removed from the room here: their own screen
 * unsubscribes when it closes, and a socket that stays hears only where
 * clanmates stand, until the run ends (30 minutes at most).
 */
import type { Socket } from 'socket.io';
import {
    CATACOMBS_RUN_ID,
    CATACOMBS_SUBSCRIBE_EVENT,
    CATACOMBS_UNSUBSCRIBE_EVENT,
    catacombsRoom,
} from '../../shared/catacombs.js';
import { catacombsRunHasMember, loadCatacombsRun } from '../catacombs/_run.js';

/** Each subscribe costs a run read. A real client sends one per mount and per reconnect. */
const SUBSCRIBE_WINDOW_MS = 10_000;
const SUBSCRIBES_PER_WINDOW = 8;

type Result = { ok: true } | { ok: false; reason: 'throttled' | 'invalid' | 'forbidden' | 'unavailable' };

const runIdOf = (payload: unknown): string => {
    const id = (payload as { runId?: unknown } | null)?.runId;
    return typeof id === 'string' && CATACOMBS_RUN_ID.test(id) ? id : '';
};

export function wireCatacombsRoom(socket: Socket): void {
    const name: string = socket.data.name;
    let windowStart = 0;
    let windowCount = 0;
    // An unsubscribe can land while a subscribe is still reading the run.
    const withdrawn = new Set<string>();

    socket.on(CATACOMBS_SUBSCRIBE_EVENT, async (payload: unknown, acknowledge?: (result: Result) => void) => {
        const reply = (result: Result) => { if (typeof acknowledge === 'function') acknowledge(result); };
        const now = Date.now();
        if (now - windowStart >= SUBSCRIBE_WINDOW_MS) { windowStart = now; windowCount = 0; }
        if (++windowCount > SUBSCRIBES_PER_WINDOW) return reply({ ok: false, reason: 'throttled' });
        const runId = runIdOf(payload);
        if (!runId) return reply({ ok: false, reason: 'invalid' });
        withdrawn.delete(runId);
        let allowed: boolean;
        try {
            const run = await loadCatacombsRun(runId);
            allowed = !!run && run.status === 'active' && catacombsRunHasMember(run, name);
        } catch {
            return reply({ ok: false, reason: 'unavailable' });
        }
        if (!allowed) return reply({ ok: false, reason: 'forbidden' });
        if (withdrawn.delete(runId)) return reply({ ok: false, reason: 'unavailable' });
        if (!socket.connected) return;
        socket.join(catacombsRoom(runId));
        reply({ ok: true });
    });

    socket.on(CATACOMBS_UNSUBSCRIBE_EVENT, (payload: unknown) => {
        const runId = runIdOf(payload);
        if (!runId) return;
        // Bounded by the subscribe throttle: only ids a subscribe is reading matter.
        if (withdrawn.size < SUBSCRIBES_PER_WINDOW) withdrawn.add(runId);
        socket.leave(catacombsRoom(runId));
    });
}
