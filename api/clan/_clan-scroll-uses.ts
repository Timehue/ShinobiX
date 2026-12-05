import { safeLogValue } from '../_safe-log.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { CLAN_SCROLL_CHARGES_FIELD, CLAN_SCROLL_USES } from '../../shared/clan-jutsu.js';

export { CLAN_SCROLL_CHARGES_FIELD };

/*
 * Clan scroll uses (owner ruling 2026-12-03). Each member gets CLAN_SCROLL_USES
 * uses of a clan scroll per clan win: a cast of the Forbidden Scroll's jutsu, or
 * one spirit call from the Summoning Contract.
 *
 * - The save keeps `clanScrollUses: { [scrollId]: { grantedAt, used } }`. It is
 *   server-owned (api/save/_state-ownership.ts), so a client save never changes
 *   it. An entry counts only against the grant it names, so a new win (a new
 *   `grantedAt`) refills the scroll with no clean-up pass.
 * - A party fight seals the uses left on the fighter (CLAN_SCROLL_CHARGES_FIELD)
 *   when it seals the scroll. The engine refuses a use at zero and counts each
 *   use down, so a fight can never spend more than the save had.
 * - The action endpoint then debits the save by what the fight spent, and takes
 *   an emptied scroll out of the Scroll slot.
 */

export const CLAN_SCROLL_USES_FIELD = 'clanScrollUses';
/** Sealed beside it: which scroll, and which grant, the uses belong to. */
export const CLAN_SCROLL_SEAL_FIELD = 'clanScrollSeal';

type UseEntry = { grantedAt: number; used: number };
type ScrollSeal = { scrollId: string; grantedAt: number };

function useMap(character: Record<string, unknown> | null | undefined): Record<string, UseEntry> {
    const map = character?.[CLAN_SCROLL_USES_FIELD];
    return map && typeof map === 'object' && !Array.isArray(map) ? map as Record<string, UseEntry> : {};
}

/** Uses already spent of this scroll under this grant. */
export function clanScrollUsed(character: Record<string, unknown> | null | undefined, scrollId: string, grantedAt: number): number {
    const entry = useMap(character)[scrollId];
    if (!entry || Number(entry.grantedAt) !== grantedAt) return 0;
    return Math.max(0, Math.min(CLAN_SCROLL_USES, Math.floor(Number(entry.used) || 0)));
}

export function clanScrollUsesLeft(character: Record<string, unknown> | null | undefined, scrollId: string, grantedAt: number): number {
    return CLAN_SCROLL_USES - clanScrollUsed(character, scrollId, grantedAt);
}

/** Seal the uses left on a fighter. Returns false (and seals nothing) when none are left. */
export function sealClanScrollUses(fighter: Record<string, unknown>, uses: Record<string, unknown> | null | undefined, scrollId: string, grantedAt: number): boolean {
    const left = clanScrollUsesLeft({ [CLAN_SCROLL_USES_FIELD]: uses }, scrollId, grantedAt);
    if (left <= 0) return false;
    fighter[CLAN_SCROLL_CHARGES_FIELD] = left;
    fighter[CLAN_SCROLL_SEAL_FIELD] = { scrollId, grantedAt } satisfies ScrollSeal;
    return true;
}

/** Clear every scroll-use seal; a fight starts from what applyClanJutsuToParty writes. */
export function clearClanScrollSeal(fighter: Record<string, unknown>): void {
    delete fighter[CLAN_SCROLL_CHARGES_FIELD];
    delete fighter[CLAN_SCROLL_SEAL_FIELD];
}

type ActorLike = { id: string; ai?: boolean; ownerSlug?: string | null; character: Record<string, unknown> };

/** Each human fighter's sealed uses left, before an action runs. */
export function clanScrollChargesSnapshot(actors: readonly ActorLike[]): Map<string, number> {
    const before = new Map<string, number>();
    for (const actor of actors) {
        const charges = actor.character?.[CLAN_SCROLL_CHARGES_FIELD];
        if (actor.ai === false && typeof charges === 'number') before.set(actor.id, charges);
    }
    return before;
}

/**
 * The character's equipment with the clan Scroll slot emptied, or null when
 * nothing is worn there. The slot is written as an explicit null, not deleted,
 * so a merging save writer cannot restore the old value. Used wherever a
 * member's clan standing is cleared (leave, kick, dissolve, server reset).
 */
export function equipmentWithoutClanScroll(character: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
    const equipment = character?.equipment;
    if (!equipment || typeof equipment !== 'object' || Array.isArray(equipment)) return null;
    const slots = equipment as Record<string, unknown>;
    if (slots.scroll === undefined || slots.scroll === null) return null;
    return { ...slots, scroll: null };
}

/**
 * Debit each fighter's save by the uses the action spent. Never throws. This
 * runs after the session is written, and the fight has already counted the
 * use down: when the save write fails, the player keeps that use for free.
 * The save still shows it, and nothing retries the debit.
 */
export async function debitClanScrollUses(actors: readonly ActorLike[], before: ReadonlyMap<string, number>): Promise<void> {
    for (const actor of actors) {
        const was = before.get(actor.id);
        const now = actor.character?.[CLAN_SCROLL_CHARGES_FIELD];
        const seal = actor.character?.[CLAN_SCROLL_SEAL_FIELD] as ScrollSeal | undefined;
        if (was === undefined || typeof now !== 'number' || now >= was || !seal || !actor.ownerSlug) continue;
        const spent = was - now;
        try {
            const result = await mutatePlayerSave<null>(actor.ownerSlug, ({ character }) => {
                const used = Math.min(CLAN_SCROLL_USES, clanScrollUsed(character, seal.scrollId, seal.grantedAt) + spent);
                const next: Record<string, unknown> = {
                    ...character,
                    [CLAN_SCROLL_USES_FIELD]: { ...useMap(character), [seal.scrollId]: { grantedAt: seal.grantedAt, used } },
                };
                // An emptied scroll leaves the Scroll slot.
                const equipment = character.equipment as Record<string, unknown> | undefined;
                if (used >= CLAN_SCROLL_USES && equipment && typeof equipment === 'object' && equipment.scroll === seal.scrollId) {
                    const rest = { ...equipment };
                    delete rest.scroll;
                    next.equipment = rest;
                }
                return { ok: true, character: next as typeof character, value: null };
            });
            if (!result.ok) console.error('[clan-scroll-uses] debit refused', safeLogValue({ player: actor.ownerSlug, error: result.error }));
        } catch (error) {
            console.error('[clan-scroll-uses] debit failed', safeLogValue(error));
        }
    }
}
