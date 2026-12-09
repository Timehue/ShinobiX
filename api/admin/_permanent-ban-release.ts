/*
 * What a PERMANENT ban releases (owner ruling 2026-11-04).
 *
 * A ban used to write `mod:ban:` and nothing else. A banned Kage held the seat
 * until the 10-day inactivity pass, a banned founder kept the clan's founder
 * gates (dissolve, seal pool, war) locked for everyone, banned Elder and Anbu
 * appointees stayed seated, and the player's Exchange listings stayed buyable.
 *
 * A bounty on the player is also taken down and its backers refunded, since a
 * head on someone who can never log in again can never be claimed.
 *
 * Only a permanent ban does any of this. A timed ban changes nothing, so a
 * short ban can never cost anyone a seat.
 *
 * Unlike account deletion the save stays: an Exchange listing is cancelled
 * through its normal return leg, so the escrow goes back to the banned save,
 * and the banned player stays on the clan roster as an ordinary member, so a
 * ban that is lifted on appeal leaves nobody having to rejoin. Every step is
 * idempotent and runs on its own; a failure is reported, never fatal to the ban.
 */
import { kv } from '../_storage.js';
import { safeName } from '../_utils.js';
import { withKvLock } from '../_lock.js';
import { WAR_VILLAGES } from '../_war-map-sectors.js';
import { applyClanSuccession, resolveEligibleClanSuccession, type ClanSuccessionRecord } from '../clan/_succession.js';
import { clanStandingReleasePatch } from '../clan/_member-release.js';

export type PermanentBanRelease = { released: string[]; failures: string[] };

function clanSlugBare(name: string): string {
    return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Hand a banned founder's clan to the next in line, as Leave does, keeping the roster. */
async function handOffFoundedClan(slug: string, out: PermanentBanRelease): Promise<void> {
    const save = await kv.get<{ character?: { clan?: unknown } }>(`save:${slug}`);
    const clanSlug = clanSlugBare(String(save?.character?.clan ?? ''));
    if (!clanSlug) return;
    const clanKey = `save:clan-${clanSlug}`;
    await withKvLock(clanKey, async () => {
        const record = await kv.get<ClanSuccessionRecord & Record<string, unknown>>(clanKey);
        if (!record) return;
        const succession = await resolveEligibleClanSuccession(record, slug);
        if (succession.kind !== 'succeeded') return;
        const { roleOverrides } = applyClanSuccession(record, slug, succession);
        await kv.set(clanKey, { ...record, founderName: succession.nextFounderName, roleOverrides });
        out.released.push(`clan-founder:${clanSlug}->${succession.successorSlug}`);
    }, { failClosed: true });
}

/**
 * A banned member stays on the roster, but stops holding the clan legendary
 * blade and their Beast Host turns, so a clanmate who can play gets them.
 * Under the clan record's lock, like the founder hand-off.
 */
async function releaseClanBladeAndHost(slug: string, out: PermanentBanRelease): Promise<void> {
    const save = await kv.get<{ character?: { clan?: unknown } }>(`save:${slug}`);
    const clanSlug = clanSlugBare(String(save?.character?.clan ?? ''));
    if (!clanSlug) return;
    const clanKey = `save:clan-${clanSlug}`;
    await withKvLock(clanKey, async () => {
        const record = await kv.get<Record<string, unknown>>(clanKey);
        const patch = clanStandingReleasePatch(record, slug);
        if (!record || !patch) return;
        await kv.set(clanKey, { ...record, ...patch });
        if (patch.clanBlade) out.released.push(`clan-blade:${clanSlug}`);
        if (patch.clanBlade2) out.released.push(`clan-blade-2:${clanSlug}`);
        if (patch.beastSeal) out.released.push(`clan-beast-host:${clanSlug}`);
    }, { failClosed: true });
}

export async function releasePermanentlyBannedStanding(rawName: string): Promise<PermanentBanRelease> {
    const slug = safeName(rawName);
    const out: PermanentBanRelease = { released: [], failures: [] };
    if (!slug) return out;
    const step = async (label: string, run: () => Promise<void>) => {
        try { await run(); } catch (err) { out.failures.push(`${label}: ${err instanceof Error ? err.message : String(err)}`); }
    };
    // Loaded lazily, like account deletion does: these pull in the save pipeline.
    await step('kage seat', async () => {
        const { vacateKageSeatsOf } = await import('../village/_kage-inactivity.js');
        for (const village of await vacateKageSeatsOf(slug)) out.released.push(`kage-seat:${village}`);
    });
    await step('village seats', async () => {
        const { clearAppointments } = await import('../village/_clear-appointments.js');
        for (const village of WAR_VILLAGES) {
            if (await clearAppointments(village, slug)) out.released.push(`village-seats:${village}`);
        }
    });
    await step('clan founder', () => handOffFoundedClan(slug, out));
    await step('clan standing', () => releaseClanBladeAndHost(slug, out));
    // The worn clan scroll empties, as on leave and kick. The uses ledger stays,
    // so a ban lifted on appeal gets the scroll back with the uses it had left.
    await step('clan scroll', async () => {
        const { mutatePlayerSave } = await import('../save/_mutate-player-save.js');
        const { equipmentWithoutClanScroll } = await import('../clan/_clan-scroll-uses.js');
        const result = await mutatePlayerSave(slug, ({ character }) => {
            const equipment = equipmentWithoutClanScroll(character);
            return equipment ? { ok: true, value: true, character: { ...character, equipment } } : { ok: true, value: false, character, write: false };
        });
        if (result.ok && result.value) out.released.push('clan-scroll');
    });
    // A head on someone who can never log in again can never be claimed, so the
    // backers' stakes would sit in escrow for good: refund them, exactly as when
    // the target's account is deleted (each stake once, behind a save receipt).
    await step('pvp bounty', async () => {
        const { refundBountyOnDeletedTarget } = await import('../pvp/_bounty-deleted-target.js');
        const bounty = await refundBountyOnDeletedTarget(slug);
        if (bounty.removedHead) out.released.push(`pvp:bounties[${slug}]`);
        out.failures.push(...bounty.failures);
    });
    await step('exchange', async () => {
        const { pullExchangeListingsOfBannedPlayer } = await import('../festival/_exchange.js');
        const pulled = await pullExchangeListingsOfBannedPlayer(slug);
        for (const id of pulled.closed) out.released.push(`sunscar-exchange:listing:${id}`);
        out.failures.push(...pulled.failures);
    });
    return out;
}
