import { createHash } from 'node:crypto';
import { kv } from '../_storage.js';
import { withKvLock } from '../_lock.js';
import { readKvProjection } from '../_storage-projection.js';
import { bossHoldFloor, bossHoldRaised } from '../solo-pve/_boss-hold.js';
import { soloPveSessionKey } from '../solo-pve/_store.js';
import type { SoloPveSession } from '../solo-pve/_session.js';
import type { RelayRoom } from './_seal-relay.js';
import { bossReadiness } from '../../shared/expedition-combat.js';

type PartyEntry = { name: string; sessionId: string };
type PartyFight = { entries: PartyEntry[] };
type Site = { activity: 'dungeon'; element: string } | { activity: 'hollow'; seed: string; floor: number; node: string; kind: string };
const fightKey = (link: string) => 'expedition-fight:v1:' + link;

export async function partyBossPeers(session: SoloPveSession) {
    const party = session.expedition;
    if (!party?.sharedBoss) return [];
    const group = await kv.get<PartyFight>(fightKey(party.link));
    if (!group?.entries.some(e => e.name === session.ownerSlug && e.sessionId === session.sessionId)) return [];
    return group.entries.filter(e => e.name !== session.ownerSlug && party.allies.some(a => a.name === e.name));
}

// Called only after normal combat admission, including both elemental guardian
// proofs or the sealed shrine node. The invite identifies a room, never a foe.
export async function bindExpeditionCombat(session: SoloPveSession, token: string, invite: unknown, site: Site) {
    if (typeof invite !== 'string' || !/^[a-f0-9]{12}$/.test(invite) || session.enemy.unlimitedHealth) return;
    const room = await kv.get<RelayRoom>('seal-relay:v1:' + invite);
    if (!room || room.activity !== site.activity || room.expires <= Date.now()) return;
    const seats = room.members.filter(m => m.trail);
    const name = session.ownerSlug;
    if (seats.length < 2 || !seats.some(m => m.name === name && m.token === token)) return;
    const link = createHash('sha256').update(JSON.stringify([invite, room.expires, site])).digest('hex');
    const key = fightKey(link);
    const registered = await withKvLock(key, async () => {
        const prior = await kv.get<PartyFight>(key);
        const entries = prior?.entries ?? [];
        // One life per seat and target. Retrying a loss is a personal fight.
        if (entries.length >= 3 || entries.some(e => e.name === name)) return false;
        return kv.compareSet(key, prior, { entries: [...entries, { name, sessionId: session.sessionId }] }, { ex: 2 * 3600 });
    }, { failClosed: true });
    if (registered) {
        session.expedition = {
            link, damage: [0, 0, 0], lastAssist: 0,
            ...(site.activity === 'dungeon' || site.kind === 'boss' ? { sharedBoss: true as const } : {}),
            allies: seats.filter(m => m.name !== name).map(m => ({ name: m.name, received: [0, 0, 0], status: 'joining' })),
        };
        session.log.push('Party linked. Damage from teammates fighting this foe arrives on your next action.');
        if (session.expedition.sharedBoss) session.log.push('Land a hit and clear your required phases to share the finishing blow.');
    }
}

export function expeditionPhase(session: SoloPveSession) {
    const hold = session.bossHold;
    return !hold || hold.broken ? 2 : hold.proof === 'card' ? 0 : 1;
}

// Credits are cumulative per phase. Never copy the recipient's damage from
// allies back to them. A refused move discards this entire tentative projection.
export async function receivePartyDamage(source: SoloPveSession, now: number, mode: 'action' | 'preview' = 'action'): Promise<SoloPveSession> {
    if (!source.expedition || source.status !== 'active' || source.player.hp <= 0 || bossHoldRaised(source)) return source;
    const expedition = structuredClone(source.expedition);
    if (mode === 'action') expedition.lastAssist = 0;
    const group = await kv.get<PartyFight>(fightKey(expedition.link));
    if (!group?.entries.some(e => e.sessionId === source.sessionId && e.name === source.ownerSlug)) {
        return { ...source, expedition: undefined };
    }
    const peers = group.entries.filter(e => e.name !== source.ownerSlug);
    const facts = await readKvProjection(kv, peers.map(e => soloPveSessionKey(e.sessionId)), {
        owner: ['ownerSlug'], link: ['expedition', 'link'], damage: ['expedition', 'damage'],
        hp: ['player', 'hp'], max: ['player', 'maxHp'], enemyMax: ['enemy', 'maxHp'],
        status: ['status'], winner: ['winner'], expires: ['expiresAt'], finished: ['terminalEvidence', 'finishedAt'],
        paused: ['bossHold', 'raised'],
        broken: ['bossHold', 'broken'], phases: ['bossForms', 'plan', 'phases'], triggered: ['bossForms', 'triggered'],
    });
    const phase = expeditionPhase(source);
    let hp = source.enemy.hp;
    // Keep the personal finishing blow, each transformation and each proof
    // threshold under the ordinary combat engine, including its loss charges.
    let floor = bossHoldFloor(source) + 1;
    const forms = source.bossForms;
    if (forms) for (const p of forms.plan.phases) {
        if (!forms.triggered.includes(p.id)) floor = Math.max(floor, Math.floor(source.enemy.maxHp * p.atHpPct / 100) + 1);
    }
    const log = [...source.log];
    for (const [i, entry] of peers.entries()) {
        const row = facts[i];
        const ally = expedition.allies.find(a => a.name === entry.name);
        if (!ally || !row || row.owner !== ally.name || row.link !== expedition.link) continue;
        delete ally.readiness;
        const won = row.status === 'done' && row.winner === 'player' && Number(row.finished) >= source.createdAt;
        if (!won && (row.status !== 'active' || !(Number(row.expires) > now))) {
            ally.status = 'out';
            continue;
        }
        ally.status = won ? 'won' : row.paused ? 'duel' : 'fighting';
        ally.health = Math.min(100, Math.max(0, Math.ceil(Number(row.hp) * 100 / Math.max(1, Number(row.max)))));
        if (!Array.isArray(row.damage) || !(Number(row.enemyMax) > 0)) continue;
        if (expedition.sharedBoss && ally.status === 'fighting') {
            ally.readiness = bossReadiness(row.damage, row.broken as boolean | undefined,
                row.phases as { id: string }[] | undefined, row.triggered as string[] | undefined);
        }
        if (mode === 'preview') continue;
        const total = Math.floor(Number(row.damage[phase]) * source.enemy.maxHp / Number(row.enemyMax));
        const credit = Math.min(hp - floor, total - ally.received[phase]!);
        if (!Number.isSafeInteger(credit) || credit <= 0) continue;
        hp -= credit;
        ally.received[phase]! += credit;
        expedition.lastAssist += credit;
        log.push(ally.name + ' joins the attack for ' + credit + ' damage.');
    }
    return { ...source, expedition, log, enemy: { ...source.enemy, hp } };
}

export function recordPartyDamage(before: SoloPveSession, after: SoloPveSession) {
    const link = after.expedition;
    if (!link || before.status !== 'active') return;
    const phase = expeditionPhase(before);
    // Count only applied player hits. Enemy upkeep, shield absorption and
    // reflected damage from the arena are not new attacks by the party.
    let dealt = 0;
    for (const event of after.events) {
        if (event.seq <= before.eventSeq || event.kind !== 'action' || event.actor !== 'player' || !event.combat?.applied) continue;
        for (const hit of event.combat.damage) {
            if (hit.source === 'player' && hit.target === 'enemy') dealt += hit.toHp;
        }
    }
    const delta = Math.max(0, Math.min(dealt, before.enemy.hp - Math.max(0, after.enemy.hp)));
    link.damage[phase] = Math.min(before.enemy.maxHp, link.damage[phase]! + delta);
}
