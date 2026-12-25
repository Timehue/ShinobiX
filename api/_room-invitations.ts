import { randomUUID } from 'node:crypto';
import { isNpcTarget } from './_npc-guard.js';
import { safeName } from './_utils.js';
import { blockListKey, sanitizeBlockList } from './player/_blocks.js';

type Invite = {
    id: string; host: string; target: string; room: string; expires: number; detail?: string;
};

/**
 * Short-lived notices for a single activity on the game server. A restart
 * clears unanswered invitations. Seats, paid entry and matches stay in their
 * existing stores. Always check the live room again under its lock on accept.
 */
export class RoomInvitations {
    private readonly entries = new Map<string, Invite>();
    constructor(private readonly clock: () => number = Date.now) {}

    private active() {
        const now = this.clock();
        for (const [id, entry] of this.entries) if (entry.expires <= now) this.entries.delete(id);
        return [...this.entries.values()];
    }

    inbox(player: string) {
        return this.active().filter(entry => entry.target === player)
            .map(({ id, host, room, detail }) => ({ id, host, room, detail }));
    }

    pending(room: string, host: string) {
        return this.active().filter(entry => entry.room === room && entry.host === host).map(entry => entry.target);
    }

    forPlayer(id: unknown, player: string) {
        const entry = typeof id === 'string' ? this.entries.get(id) : undefined;
        return entry && entry.target === player && entry.expires > this.clock() ? entry : undefined;
    }

    async send(input: {
        room: string; host: string; target: unknown; members: string[]; capacity: number;
        expires: number; detail?: string; store: { get(key: string): Promise<unknown> };
    }): Promise<string | null> {
        const { room, host, members, detail, capacity, store } = input;
        const target = typeof input.target === 'string' ? safeName(input.target) : '';
        if (!target || target === host || members.includes(target) || isNpcTarget(target) || isNpcTarget(host)) {
            return 'Choose another player outside this group.';
        }
        const save = await store.get(`save:${target}`) as { character?: unknown } | null;
        if (!save?.character) return 'That player could not be found.';
        const [hostBlocks, targetBlocks] = await Promise.all([store.get(blockListKey(host)), store.get(blockListKey(target))]);
        if (sanitizeBlockList(hostBlocks).includes(target) || sanitizeBlockList(targetBlocks).includes(safeName(host))) {
            return 'A player block prevents this invitation.';
        }
        const expires = Math.min(input.expires, this.clock() + 10 * 60_000);
        if (expires <= this.clock()) return 'The room has expired.';
        const active = this.active();
        const same = active.find(entry => entry.host === host && entry.target === target);
        if (same?.room === room) return null;
        if (members.length + active.filter(entry => entry.room === room).length >= capacity) {
            return 'No open seats. Cancel a pending invitation first.';
        }
        if (active.length >= 4096 || active.filter(entry => entry.target === target).length >= 8) {
            return 'No more invitations can be sent right now. Try again later.';
        }
        if (same) this.entries.delete(same.id);
        const id = randomUUID();
        this.entries.set(id, { id, room, host, target, expires, detail });
        return null;
    }

    decline(id: unknown, player: string) {
        const entry = this.forPlayer(id, player);
        if (entry) this.entries.delete(entry.id);
    }

    revoke(room: string, host: string, target?: string) {
        for (const [id, entry] of this.entries) {
            if (entry.room === room && entry.host === host && (target === undefined || entry.target === target)) {
                this.entries.delete(id);
            }
        }
    }
}
