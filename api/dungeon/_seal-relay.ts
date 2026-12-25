import { randomBytes, randomInt } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { readKvProjection } from '../_storage-projection.js';
import { RoomInvitations } from '../_room-invitations.js';
import { safeName } from '../_utils.js';
import { hollowGateRunKey, type HollowGateRunToken } from '../hollow-gate/_run-token.js';
import { loadHollowGateRunForAction } from '../hollow-gate/_pending-operation.js';
import { dungeonPattern, elementalDungeonFloor } from '../../shared/elemental-dungeon-floor.js';
import { isDungeonElement } from '../../shared/elemental-dungeons.js';
import { readStarterWorldModel } from '../../shared/player-model-ref.js';
import { hollowGateWandererForNode } from '../hollow-gate/_wanderers.js';
import { readPatrol } from '../hollow-gate/_party-patrol.js';
import { hollowGateWandererName } from '../../shared/hollow-gate-wanderers.js';
import { expeditionSeals } from '../../shared/expedition-seals.js';
import { guardianLimit, guardianMask, guardianMasks, guardianTurn, summonGuardian, type GuardianBattle } from '../../shared/party-guardian.js';
import { dungeonMapKey, type DungeonMapRow } from './_ward.js';
import { SEAL_RING, relayClue, relayAnswer, type RelayActivity, type RelayView } from '../../shared/seal-relay.js';

type Member = {
    name: string; token: string; seen: number; mark: number; shift: number;
    message?: number; answer?: number; claimed?: boolean;
    trail?: boolean;
    emblem?: number; title?: string;
    call?: { kind: 'help' | 'regroup'; until: number };
};
type Room = {
    battle?: GuardianBattle;
    activity: RelayActivity; expires: number; members: Member[]; round: number; feedback?: string;
};
export type RelayRoom = Room;
const invitations = { dungeon: new RoomInvitations(), hollow: new RoomInvitations() };
type Result = { error: string } | { relay: RelayView | null; invitations?: ReturnType<RoomInvitations['inbox']> };

async function relayInbox(player: string, activity: RelayActivity) {
    const book = invitations[activity];
    const entries = await Promise.all(book.inbox(player).map(async entry => {
        const room = await kv.get<Room>('seal-relay:v1:' + entry.room);
        if (!room || room.activity !== activity || room.expires <= Date.now() || room.round || room.members.length >= 3
            || room.members[0]?.name !== entry.host || room.members.some(m => m.name === player)) {
            book.decline(entry.id, player);
            return null;
        }
        return book.forPlayer(entry.id, player) ? entry : null;
    }));
    return entries.filter(entry => entry !== null);
}
const duration = 30 * 60_000;
const away = (m: Member, now: number) => now - m.seen >= 60_000;
const roll = (m: Member, round: number, activity: RelayActivity) => {
    m.mark = randomInt(SEAL_RING.length);
    m.shift = activity === 'hollow' ? -round : round - 1;
    delete m.answer;
    delete m.message;
};
const present = (code: string, room: Room, member: Member, now: number): RelayView => {
    const at = room.members.indexOf(member);
    const to = room.members[(at + 1) % room.members.length]!;
    const from = room.members[(at + room.members.length - 1) % room.members.length]!;
    return {
        code, activity: room.activity, round: room.round, expires: room.expires,
        ...(at === 0 && !room.round ? { invited: invitations[room.activity].pending(code, member.name)
            .filter(target => !room.members.some(m => m.name === target)) } : {}),
        members: room.members.map(m => ({ name: m.name, title: m.title, ready: m.answer !== undefined, away: away(m, now), self: m === member })),
        feedback: room.feedback, claimed: member.claimed, battle: room.battle,
        ...(!room.battle && room.round > 0 && room.round <= 3 ? {
            to: to.name, from: from.name, clue: relayClue(to.mark, room.round), shift: member.shift, message: from.message, sent: member.message,
        } : {}),
    };
};

async function ticket(name: string, token: string, activity: RelayActivity) {
    const [record] = await readKvProjection(kv, ['save:' + name], {
        dungeon: ['character', 'activeDungeonRun'], start: ['character', 'lastHollowGateStart', 'token'],
        redeemed: ['character', 'redeemedHollowGateRuns'],
        model: ['character', 'starterWorldModel'],
    });
    const model = readStarterWorldModel(record?.model);
    if (activity === 'dungeon') {
        const run = record?.dungeon as Record<string, unknown> | undefined;
        if (run?.token !== token || run.entry !== 'key' || !run.spentKeyId || run.floorVersion !== 2 || !isDungeonElement(run.element)) return null;
        return { activity, model, element: run.element, pattern: typeof run.partyPattern === 'number' ? run.partyPattern : dungeonPattern(token) } as const;
    }
    if (record?.start !== token || (Array.isArray(record.redeemed) && record.redeemed.includes(token))) return null;
    const run = await kv.get<HollowGateRunToken>(hollowGateRunKey(name, token));
    if (!run || run.playerName !== name || run.variantId || !run.paidRelay || !run.chosenAugmentId) return null;
    return { activity, model, run } as const;
}

// Prepare only. The caller publishes this seat in the very same CAS that
// spends the guest's key. A competing start or last-seat race fails closed.
export async function prepareTrailSeat(name: string, token: string, rawCode: unknown, choice:
    { activity: 'dungeon'; element: unknown } | { activity: 'hollow'; depth: number; affix: string }) {
    const code = String(rawCode).trim().toLowerCase();
    if (!/^[a-f0-9]{12}$/.test(code)) return null;
    const key = 'seal-relay:v1:' + code;
    const expected = await kv.get<Room>(key);
    const host = expected?.members[0];
    if (!expected || !host?.trail || expected.activity !== choice.activity || expected.round
        || expected.members.length >= 3 || expected.members.some(m => m.name === name)) return null;
    if (!invitations[choice.activity].pending(code, host.name).includes(name)) return null;
    const pass = await ticket(host.name, host.token, choice.activity);
    const now = Date.now();
    if (!pass || away(host, now) || expected.expires - now < 60_000) return null;
    const member: Member = { name, token, seen: now, mark: 0, shift: 0, trail: true };
    const value = { ...expected, members: [...expected.members, member] };
    const atomicProof = { key, expected, value, ex: Math.ceil((expected.expires - now) / 1000) };
    if (pass.activity === 'dungeon') {
        if (choice.activity !== 'dungeon' || choice.element !== pass.element) return null;
        return { activity: pass.activity, pattern: pass.pattern, atomicProof };
    }
    const { run } = pass;
    if (choice.activity !== 'hollow' || !run.seed || run.currentFloor !== 1 || run.floorDepth !== choice.depth
        || run.weeklyAffixId !== choice.affix || run.floorWidth !== 31 || run.floorHeight !== 21) return null;
    return { activity: pass.activity, seed: run.seed, code, atomicProof };
}

async function chart(member: Member, activity: RelayActivity) {
    if (!member.trail) return null;
    const pass = await ticket(member.name, member.token, activity);
    if (!pass) return null;
    if (pass.activity === 'dungeon') {
        const board = elementalDungeonFloor(member.token, 2, false, pass.pattern);
        const stored = await kv.get<DungeonMapRow>(dungeonMapKey(member.name));
        const row = stored?.token === member.token ? stored : null;
        return { model: pass.model, shape: pass.element + pass.pattern, floor: 1, tile: row?.position ?? board.spawn, mask: row?.visited, path: row?.partyPath };
    }
    const { run } = pass;
    const floor = run.currentFloor ?? 1;
    const manifest = run.floorManifests?.[String(floor)];
    const pos = run.position ?? manifest?.spawn;
    if (!manifest || !pos) return null;
    const active = run.activeEncounter;
    const hunter = active?.kind === 'battle' && hollowGateWandererForNode(run, active.nodeId);
    const foe = active?.floor === floor && (hunter || active.kind === 'boss')
        ? { node: active.nodeId, name: hunter ? hollowGateWandererName(hunter) : 'Floor boss' } : undefined;
    return { model: pass.model, shape: run.seed, floor, tile: pos.y * manifest.width + pos.x, run,
        mask: run.visitedTiles?.[String(floor)], foe, path: run.partyPath?.floor === floor ? run.partyPath : undefined };
}

async function shareTrails(room: Room, me: Member, view: RelayView, now: number) {
    if (!me.trail || room.members.filter(m => m.trail).length < 2) return view;
    const trails = await Promise.all(room.members.map(m => chart(m, room.activity)));
    const self = trails[room.members.indexOf(me)];
    if (!self) return view;
    if ('run' in self && self.run?.patrolRoom === view.code) {
        view.patrol = await readPatrol(self.run, me.token, room);
    }
    const explored: string[] = [];
    for (const [i, t] of trails.entries()) {
        if (!t || t.shape !== self.shape) continue;
        const m = room.members[i]!;
        const here = t.floor === self.floor;
        const foe = here && 'foe' in t ? t.foe : undefined;
        if (away(m, now) && !foe) continue;
        view.members[i]!.trail = { floor: t.floor, model: t.model, tile: here ? t.tile : undefined,
            path: here && me !== m ? t.path : undefined, foe, call: m.call && m.call.until > now ? m.call.kind : undefined };
        if (!here || m === me || !t.mask) continue;
        if (!explored.length) explored.push(...'0'.repeat(t.mask.length));
        for (let j = 0; j < t.mask.length; j++) if (t.mask[j] === '1') explored[j] = '1';
    }
    if (explored.length) view.explored = explored.join('');
    return view;
}

// A link never debits a save. Each seat is backed by its owner's existing paid run.
// Every use is personal and idempotent, even after a lost room acknowledgement.
async function claim(member: Member, activity: RelayActivity) {
    const { name, token } = member;
    if (activity === 'hollow') {
        const key = hollowGateRunKey(name, token);
        return withKvLock(key, async () => {
            const run = await loadHollowGateRunForAction(kv, key, name, token);
            if (!run?.paidRelay || run.variantId || run.playerName !== name || run.activeEncounter || run.pendingAmbush) return false;
            if (!run.relayUsed) await kv.set(key, { ...run, relayUsed: true, relaySteps: 8 });
            return true;
        }, { failClosed: true });
    }
    const key = dungeonMapKey(name);
    return withKvLock(key, async () => {
        const pass = await ticket(name, token, activity);
        if (pass?.activity !== 'dungeon') return false;
        const old = await kv.get<DungeonMapRow>(key);
        const board = elementalDungeonFloor(token, 2, false, pass.pattern);
        const row = old?.token === token ? old : { token, position: board.spawn,
            visited: '0'.repeat(board.spawn) + '1' + '0'.repeat(board.tiles.length - board.spawn - 1), recent: [] };
        if (board.tiles[row.position]?.roomId !== board.rooms.gate.id) return false;
        await kv.set(key, { ...row, shortcut: true }, { ex: 6 * 3600 });
        return true;
    }, { failClosed: true });
}

export async function sealRelay(name: string, token: string, input: Record<string, unknown>): Promise<Result> {
    const { op, activity, sign } = input;
    if (activity !== 'dungeon' && activity !== 'hollow') return { error: 'Invalid activity.' };
    const book = invitations[activity];
    if (op === 'invitations' || op === 'decline') {
        if (op === 'decline') book.decline(input.inviteId, name);
        return { relay: null, invitations: await relayInbox(name, activity) };
    }
    if (!/^[a-f0-9]{32}$/.test(token)) return { error: 'Invalid run.' };
    const code = op === 'host' ? randomBytes(6).toString('hex') : String(input.code ?? '').trim().toLowerCase();
    if (!/^[a-f0-9]{12}$/.test(code)) return { error: 'This relay is no longer available.' };
    const key = 'seal-relay:v1:' + code;
    return withKvLock(key, async (): Promise<Result> => {
        const stored = await kv.get<Room>(key);
        const now = Date.now();
        if (op === 'host' && stored) return { error: 'Try opening the relay again.' };
        const room: Room | null = op === 'host' ? { members: [], activity, round: 0, expires: now + duration } : structuredClone(stored);
        if (!room || room.expires <= now || activity !== room.activity) return { error: 'No open relay for this activity.' };
        let me = room.members.find(m => m.name === name);
        if (me && me.token !== token) return { error: 'Another run holds this seat.' };
        if (!me && op !== 'host' && op !== 'join') return { error: 'Join this relay first.' };
        if (!me && (room.members.length >= 3 || room.round)) return { error: 'The party has already formed.' };
        const pass = op !== 'leave' && op !== 'poll' ? await ticket(name, token, activity) : null;
        if (op !== 'leave' && op !== 'poll' && !pass)
            return { error: 'Each player needs their own paid entry. Free runs, events and Rifts cannot link.' };
        if (!me && op === 'join' && !book.pending(code, room.members[0]?.name ?? '').includes(name)) {
            return { error: 'This invitation is no longer available.' };
        }
        if (!me) {
            me = { name, token, seen: now, mark: 0, shift: 0, trail: op === 'host' };
            room.members.push(me);
        }
        const since = now - me.seen;
        me.seen = now;
        const emblem = input.emblem;
        const changed = typeof emblem === 'number' && Number.isInteger(emblem) && emblem >= -1 && emblem < 5 && emblem !== (me.emblem ?? -1);
        if (changed) {
            me.emblem = emblem;
            delete me.title;
            if (emblem >= 0) {
                const [record] = await readKvProjection(kv, ['save:' + name], {
                    redeemedDungeonRuns: ['character', 'redeemedDungeonRuns'],
                    hollowGateWardenKills: ['character', 'hollowGateWardenKills'],
                    hollowGateDeepestFloor: ['character', 'hollowGateDeepestFloor'],
                });
                const seal = expeditionSeals(record ?? {})[emblem];
                if (seal && seal.count >= seal.target) me.title = seal.name;
            }
        }
        let inviteDetail: string | undefined;
        if (op === 'invite' || op === 'revoke-invite') {
            if (me !== room.members[0] || room.round || !pass) return { error: 'Only the host of an open party can invite players.' };
            if (op === 'invite') {
                if (room.members.length >= 3) return { error: 'The party is full.' };
                inviteDetail = pass.activity === 'dungeon' ? pass.element + ' door' : 'Standard shrine · Floor 1';
            }
        } else if (op === 'help' || op === 'regroup') {
            if (!me.trail) return { error: 'Enter together to signal on the map.' };
            me.call = { kind: op, until: now + 15_000 };
        } else if (op === 'leave') {
            room.members = room.members.filter(m => m !== me);
            delete room.battle;
            if (room.round < 4) {
                room.round = 0;
                room.feedback = 'A member left. Start again with the remaining party.';
                for (const m of room.members) roll(m, 1, activity);
            }
        } else if (op === 'start' || op === 'summon') {
            if (room.members[0] !== me || room.round !== 0) return { error: 'Only the host can begin.' };
            room.members = room.members.filter(m => !away(m, now));
            if (room.members.length < 2) return { error: 'Wait for a second player to join.' };
            const passes = await Promise.all(room.members.map(m => ticket(m.name, m.token, activity)));
            if (!passes.every(Boolean))
                return { error: 'Wait for everyone to choose an augment and check that each run is still active.' };
            room.round = 1;
            room.feedback = undefined;
            if (op === 'summon') {
                const host = passes[0]!;
                const floor = host.activity === 'hollow' ? host.run.currentFloor ?? 1 : 1;
                if (room.members.some(m => !m.trail) || passes.some(p => p?.activity === 'hollow'
                    && ((p.run.currentFloor ?? 1) !== floor || p.run.activeEncounter || p.run.pendingAmbush)))
                    return { error: 'Regroup on the same shared floor and finish any encounters first.' };
                const mask = guardianMask(activity, host.activity === 'dungeon' ? host.element : '', floor);
                room.battle = summonGuardian(randomBytes(8).toString('hex'), mask, room.members.length);
            } else for (const m of room.members) roll(m, room.round, activity);
        } else if (op === 'move' || op === 'retreat') {
            const battle = room.battle;
            if (!battle || input.battleId !== battle.id || input.turn !== battle.turn)
                return { error: 'That turn has ended. Check the next move.' };
            if (op === 'retreat') {
                if (me !== room.members[0]) return { error: 'Only the host can withdraw the party.' };
                delete room.battle;
                room.round = 0;
                room.feedback = 'The party drew back. Choose a new challenge.';
            } else {
                const next = typeof sign === 'number' ? guardianTurn(battle, room.members.indexOf(me), sign) : null;
                if (!next) return { error: 'That move is unavailable.' };
                const won = next.hp === 0 && next.bond > 0;
                if (won || next.turn > guardianLimit || next.bond === 0) {
                    room.round = won ? 4 : 0;
                    room.feedback = next.report + (won ? ' · ' + guardianMasks[next.mask]![0] + ' defeated.' :
                        next.bond ? ' · Time ran out. Try again.' : ' · The bond broke. Try again.');
                    delete room.battle;
                } else room.battle = next;
            }
        } else if (op === 'signal' || op === 'answer') {
            if (room.battle || !room.round || room.round > 3 || input.round !== room.round || typeof sign !== 'number' || !Number.isInteger(sign) || !SEAL_RING[sign])
                return { error: 'Refresh the current round.' };
            if (op === 'signal') {
                const next = room.members[(room.members.indexOf(me) + 1) % room.members.length]!;
                if (me.message !== sign) delete next.answer;
                me.message = sign;
            }
            else {
                const prior = room.members[(room.members.indexOf(me) + room.members.length - 1) % room.members.length]!;
                if (prior.message == null) return { error: 'Wait for your partner’s signal.' };
                me.answer = sign;
                if (room.members.every(m => m.answer !== undefined)) {
                    if (room.members.every(m => m.answer === relayAnswer(m.mark, m.shift))) {
                        room.round++;
                        room.feedback = undefined;
                    } else room.feedback = 'The seals slipped. Read the new clues and try this round again.';
                    for (const m of room.members) roll(m, room.round, activity);
                }
            }
        } else if (op === 'claim') {
            if (room.round !== 4) return { error: 'Finish all three seals first.' };
            if (!me.claimed && !await claim(me, activity)) return { error: 'Return to the Gate hall or finish the current encounter first.' };
            me.claimed = true;
        } else if (op === 'reset') {
            if (room.round >= 4 || !room.members.some(m => away(m, now))) return { error: 'Allow one minute to reconnect.' };
            room.members = room.members.filter(m => !away(m, now));
            room.round = 0;
            room.feedback = 'Away seats released. The party can begin again.';
            delete room.battle;
            for (const m of room.members) roll(m, 1, activity);
        } else if (op !== 'host' && op !== 'join' && op !== 'poll') return { error: 'Unknown relay action.' };
        if (op !== 'poll' || changed || since >= 10_000) {
            const ex = room.members.length ? Math.max(1, Math.ceil((room.expires - now) / 1000)) : 1;
            if (activity === 'hollow' && op === 'host') {
                const runKey = hollowGateRunKey(name, token);
                const linked = await withKvLock(runKey, async () => {
                    const run = await loadHollowGateRunForAction(kv, runKey, name, token);
                    if (!run?.paidRelay || run.variantId || run.playerName !== name) return false;
                    if (run.patrolRoom) {
                        const old = await kv.get<Room>('seal-relay:v1:' + run.patrolRoom);
                        if (old && old.expires > now && old.members.some(m => m.token === token && m.name === name)) return false;
                    }
                    return kv.compareSetMany?.([
                        { op: 'cas', key: runKey, expected: run, value: { ...run, patrolRoom: code } },
                        { op: 'cas', key, expected: stored, value: room, ex },
                    ]);
                }, { failClosed: true });
                if (!linked) return { error: 'Leave the current party before hosting another.' };
            } else if (!await kv.compareSet(key, stored, room, { ex })) return { error: 'The party changed. Try again.' };
        }
        // Publish or withdraw a notice only after the room update succeeds.
        // A paid seat can race this write through the entry transaction.
        const host = stored?.members[0]?.name;
        if (host) {
            if (room.round || room.members.length >= 3 || room.members[0]?.name !== host) book.revoke(code, host);
            else for (const member of room.members.slice(1)) book.revoke(code, host, member.name);
        }
        if (op === 'revoke-invite') book.revoke(code, name, safeName(String(input.target ?? '')));
        if (inviteDetail) {
            // Up to two outstanding offers. The entry transaction still
            // decides simultaneous requests for the last place.
            const error = await book.send({ room: code, host: name, target: input.target,
                members: room.members.map(m => m.name), capacity: room.members.length + 2,
                detail: inviteDetail, expires: room.expires, store: kv });
            if (error) return { error };
        }
        return { relay: op === 'leave' ? null : await shareTrails(room, me, present(code, room, me, now), now) };
    }, { failClosed: true });
}
