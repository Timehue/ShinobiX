import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { kv } from '../_storage.js';
import { invalidateClanDirectory } from '../clans/_clan-public-view.js';
import { withKvLock } from '../_lock.js';
import { clanBareSlug, safeName } from '../_utils.js';
import { mutatePlayerSaveLocked } from '../save/_mutate-player-save.js';
import { releaseTerritory } from '../_territory-lifecycle.js';
import { releaseCoastHoldingsForClan } from '../coast/_land.js';
import { clanChatKey } from './chat/_storage.js';
import { equipmentWithoutClanScroll } from './_clan-scroll-uses.js';
import {
    CLAN_WAR_KEY_PREFIX,
    CLAN_WAR_REMATCH_COOLDOWN_SEC,
    clanWarCooldownKey,
    finalizeClanWarEnd,
    isClanWarRowKey,
    type ClanWar,
} from './war/_storage.js';

const TERRITORY_KEY_PREFIX = 'world:territory:';
const ACTIVE_DISSOLUTION_PREFIX = 'clan-dissolution-active:';
const DISSOLUTION_RECEIPT_PREFIX = 'clan-dissolution:';
const DISSOLUTION_RECEIPT_TTL_SEC = 30 * 24 * 60 * 60;

type ClanDissolutionReceipt = {
    id: string;
    clanKey: string;
    clanName: string;
    clanSlug: string;
    founder: string;
    createdAt: number;
    memberNames: string[];
    clanIdentity: { name: string; founder: string; createdAt: number; digest: string };
    status: 'running' | 'complete';
    completedAt?: number;
};

export type ClanDissolutionResult = {
    memberNames: string[];
    membersCleared: number;
    territoriesReleased: number;
    warsForfeited: number;
    finalizedWars: ClanWar[];
    replayed: boolean;
};

export class ClanDissolutionForbiddenError extends Error {
    constructor() {
        super('Only the current clan founder can delete this clan.');
        this.name = 'ClanDissolutionForbiddenError';
    }
}

export function assertClanDissolutionFounder(actualFounder: unknown, expectedFounder?: string | null): void {
    const expected = safeName(String(expectedFounder ?? ''));
    if (expected && safeName(String(actualFounder ?? '')) !== expected) {
        throw new ClanDissolutionForbiddenError();
    }
}

function clanIdentity(record: Record<string, unknown>): ClanDissolutionReceipt['clanIdentity'] {
    return {
        name: clanBareSlug(String(record.name ?? '')),
        founder: safeName(String(record.founderName ?? '')),
        createdAt: Math.max(0, Math.floor(Number(record.createdAt ?? 0))),
        digest: createHash('sha256').update(JSON.stringify(record)).digest('hex'),
    };
}

function sameClanGeneration(record: Record<string, unknown>, receipt: ClanDissolutionReceipt): boolean {
    return isDeepStrictEqual(clanIdentity(record), receipt.clanIdentity);
}

/**
 * End one war row. A lost reply is settled by reading the row back: under the
 * war lock only this call can have stamped this end time and winner. Without
 * it the retry skips the already-ended war, so its rematch cooldown and the
 * winner's war-end clan XP are never applied.
 */
async function commitWarEnd(warKey: string, war: ClanWar, ended: ClanWar): Promise<boolean> {
    try {
        return await kv.compareSet(warKey, war, ended);
    } catch (error) {
        const recovered = await kv.get<ClanWar>(warKey).catch(() => null);
        if (recovered && recovered.endedAt === ended.endedAt && recovered.winnerClan === ended.winnerClan) return true;
        throw error;
    }
}

function memberNamesFromClan(record: Record<string, unknown>): string[] {
    const names = new Map<string, string>();
    const add = (value: unknown) => {
        const display = String(value ?? '').trim();
        const slug = safeName(display);
        if (slug && !names.has(slug)) names.set(slug, display);
    };
    if (Array.isArray(record.members)) {
        for (const member of record.members) add((member as Record<string, unknown>)?.name);
    }
    add(record.founderName);
    return [...names.values()];
}

async function loadOrCreateReceipt(
    clanKey: string,
    clanRecord: Record<string, unknown> | null,
): Promise<{ receipt: ClanDissolutionReceipt | null; receiptKey: string | null; replayed: boolean }> {
    const slug = clanKey.slice('save:clan-'.length);
    const activeKey = `${ACTIVE_DISSOLUTION_PREFIX}${slug}`;
    const activeReceiptKey = await kv.get<string>(activeKey);
    if (activeReceiptKey) {
        const active = await kv.get<ClanDissolutionReceipt>(activeReceiptKey);
        if (active && (!clanRecord || sameClanGeneration(clanRecord, active))) {
            return { receipt: active, receiptKey: activeReceiptKey, replayed: true };
        }
    }
    if (!clanRecord) return { receipt: null, receiptKey: null, replayed: false };

    const id = randomUUID();
    const receiptKey = `${DISSOLUTION_RECEIPT_PREFIX}${slug}:${id}`;
    const receipt: ClanDissolutionReceipt = {
        id,
        clanKey,
        clanName: String(clanRecord.name ?? slug),
        clanSlug: slug,
        founder: safeName(String(clanRecord.founderName ?? '')),
        createdAt: Date.now(),
        memberNames: memberNamesFromClan(clanRecord),
        clanIdentity: clanIdentity(clanRecord),
        status: 'running',
    };
    await kv.set(receiptKey, receipt, { ex: DISSOLUTION_RECEIPT_TTL_SEC });
    await kv.set(activeKey, receiptKey, { ex: DISSOLUTION_RECEIPT_TTL_SEC });
    return { receipt, receiptKey, replayed: false };
}

/**
 * Dissolve a clan while the caller holds the clan save lock. Every stage is
 * idempotent so a retry can finish after a process interruption. The founder's
 * player pointer is cleared last, preserving their ability to retry until all
 * other members are detached.
 */
export async function dissolveClanUnderLock(
    clanKey: string,
    clanRecord: Record<string, unknown> | null,
    expectedFounder?: string | null,
): Promise<ClanDissolutionResult> {
    if (clanRecord) assertClanDissolutionFounder(clanRecord.founderName, expectedFounder);
    const loaded = await loadOrCreateReceipt(clanKey, clanRecord);
    if (!loaded.receipt || !loaded.receiptKey) {
        return { memberNames: [], membersCleared: 0, territoriesReleased: 0, warsForfeited: 0, finalizedWars: [], replayed: true };
    }
    const { receipt, receiptKey } = loaded;
    assertClanDissolutionFounder(receipt.founder, expectedFounder);
    const activeKey = `${ACTIVE_DISSOLUTION_PREFIX}${receipt.clanSlug}`;
    if (receipt.status === 'complete') {
        await kv.del(activeKey).catch(() => 0);
        return {
            memberNames: receipt.memberNames,
            membersCleared: 0,
            territoriesReleased: 0,
            warsForfeited: 0,
            finalizedWars: [],
            replayed: true,
        };
    }

    let territoriesReleased = 0;
    const territoryKeys = await kv.keys(`${TERRITORY_KEY_PREFIX}*`);
    for (const territoryKey of territoryKeys) {
        await withKvLock(territoryKey, async () => {
            const territory = await kv.get<Record<string, unknown>>(territoryKey);
            if (!territory || clanBareSlug(String(territory.ownerClan ?? '')) !== receipt.clanSlug) return;
            const released = releaseTerritory(territory, Date.now(), 'clan-dissolved');
            if (!(await kv.compareSet(territoryKey, territory, released))) throw new Error('clan-dissolution-territory-conflict');
            territoriesReleased += 1;
        }, { failClosed: true, maxAttempts: 10, baseBackoffMs: 30 });
    }

    const finalizedWars: ClanWar[] = [];
    const warKeys = (await kv.keys(`${CLAN_WAR_KEY_PREFIX}*`)).filter(isClanWarRowKey);
    for (const warKey of warKeys) {
        const before=await kv.get<ClanWar>(warKey);
        if(before?.campaign&&!before.endedAt&&before.clans.some(name=>clanBareSlug(name)===receipt.clanSlug)){
            const {reconcileClanWarBattleResults}=await import('./war/_campaign-reconcile.js');
            await reconcileClanWarBattleResults(before);
        }
        await withKvLock(warKey, async () => {
            const war = await kv.get<ClanWar>(warKey);
            if (!war || war.endedAt || !war.clans.some((name) => clanBareSlug(name) === receipt.clanSlug)) return;
            const winner = war.clans.find((name) => clanBareSlug(name) !== receipt.clanSlug);
            const ended = finalizeClanWarEnd(war, { endedAt: Date.now(), winnerClan: winner, reason: 'dissolution' });
            if (!(await commitWarEnd(warKey, war, ended))) throw new Error('clan-dissolution-war-conflict');
            await kv.set(clanWarCooldownKey(war.clans[0], war.clans[1]), '1', { ex: CLAN_WAR_REMATCH_COOLDOWN_SEC });
            finalizedWars.push(ended);
        }, { failClosed: true, maxAttempts: 10, baseBackoffMs: 30 });
    }

    // Delete only the exact clan generation captured in the receipt. A newly
    // created clan that happens to reuse the same display name is never removed.
    const currentClan = await kv.get<Record<string, unknown>>(clanKey);
    if (currentClan) {
        if (!sameClanGeneration(currentClan, receipt)) throw new Error('clan-recreated-during-dissolution');
        if (!(await kv.delIfEqual(clanKey, currentClan))) throw new Error('clan-dissolution-delete-conflict');
        invalidateClanDirectory();
    }

    // The Honor Seal pool is keyed by clan NAME only (seal-pool/_storage.ts), and
    // nothing can reach it once the clan is gone. Left in place, the next clan
    // founded under the same name inherited the balance and its founder could
    // distribute it or fund a war with it. It goes with the clan, under the lock
    // its donate/declare writers take.
    const sealPoolKey = `clan-seal-pool:${receipt.clanName.toLowerCase()}`;
    await withKvLock(sealPoolKey, () => kv.del(sealPoolKey), { failClosed: true, maxAttempts: 10, baseBackoffMs: 30 });

    // Land on the Unmapped Coast is keyed by clan name too. What the clan held
    // or had posted there goes back to the Unmoored, and its coast identity is
    // dropped, so the next clan under this name starts with nothing. Runs under
    // the coast's own lock (api/coast/_land.ts), which never takes a clan lock.
    await releaseCoastHoldingsForClan(receipt.clanName);

    // Chat and the weekly mission latches/baselines are keyed by slug as well.
    // A clan refounded under this name read the old chat and found its counter
    // missions already "claimed" against the dead clan's baseline.
    await kv.del(clanChatKey(receipt.clanSlug)).catch(() => 0);
    // So do its objective run, finale lobby, clan-only boost and rival: a clan
    // refounded under this name must not inherit a live run, a lobby, a growth
    // boost, a Catacombs pass, or an Avenge the Clan grudge against a clan it
    // never fought.
    await kv.del(
        `clan-objective:${receipt.clanSlug}`, `clan-objective-finale:${receipt.clanSlug}`, `clan-boost:${receipt.clanSlug}`,
        `clan-rival:${receipt.clanSlug}`, `catacombs-pass:${receipt.clanSlug}`,
    ).catch(() => 0);
    for (const pattern of [`clan:missions-claimed:${receipt.clanSlug}:*`, `clan:mission-claimed:${receipt.clanSlug}:*`, `clan:mission-baseline:${receipt.clanSlug}:*`]) {
        const keys = await kv.keys(pattern).catch(() => [] as string[]);
        if (keys.length) await kv.del(...keys);
    }

    const founder = receipt.founder;
    const orderedMembers = [...receipt.memberNames].sort((a, b) => {
        const aFounder = safeName(a) === founder ? 1 : 0;
        const bFounder = safeName(b) === founder ? 1 : 0;
        return aFounder - bFounder;
    });
    let membersCleared = 0;
    for (const memberName of orderedMembers) {
        const memberSlug = safeName(memberName);
        if (!memberSlug) continue;
        const memberKey = `save:${memberSlug}`;
        // The member's save lock keeps its own retry budget, so the write runs
        // as mutatePlayerSaveLocked inside it. That keeps the idle recovery each
        // member earned since their last save; most are offline when a clan
        // dissolves.
        await withKvLock(memberKey, () => mutatePlayerSaveLocked(memberSlug, ({ character }) => {
            if (clanBareSlug(String(character.clan ?? '')) !== receipt.clanSlug) {
                return { ok: true, value: undefined, character, write: false };
            }
            const nextCharacter: Record<string, unknown> = { ...character };
            // Keep explicit JSON values so mergePreservingImages sees the
            // overwrite and every storage adapter persists it. Omitting these
            // keys would make the partial-save merge restore the stored clan.
            nextCharacter.clan = null;
            nextCharacter.clanUpgradeLevels = null;
            nextCharacter.clanDoctrine = null;
            nextCharacter.clanBeastBoost = null;
            // The clan's scrolls go with the clan.
            const equipment = equipmentWithoutClanScroll(character);
            if (equipment) nextCharacter.equipment = equipment;
            nextCharacter.clanFounder = false;
            nextCharacter.guardQueued = false;
            return {
                ok: true,
                value: undefined,
                character: nextCharacter,
                afterCommit: async () => {
                    await kv.set(`reset-signal:${memberSlug}`, 1, { ex: 300 });
                    membersCleared += 1;
                },
            };
        }), { failClosed: true, maxAttempts: 10, baseBackoffMs: 30 });
    }

    const complete: ClanDissolutionReceipt = { ...receipt, status: 'complete', completedAt: Date.now() };
    await kv.set(receiptKey, complete, { ex: DISSOLUTION_RECEIPT_TTL_SEC });
    await kv.del(activeKey);
    return {
        memberNames: receipt.memberNames,
        membersCleared,
        territoriesReleased,
        warsForfeited: finalizedWars.length,
        finalizedWars,
        replayed: loaded.replayed,
    };
}
