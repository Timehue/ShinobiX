import { kv } from '../_storage.js';
import { clanBareSlug, safeName } from '../_utils.js';
import { safeLogValue } from '../_safe-log.js';
import { BEAST_CLOAK, BEAST_CLOAK_WORN_FIELD, beastHostSlug, cleanBeastSeal, type BeastSeal } from '../../shared/beast-seal.js';

/*
 * The Beast Cloak (shared/beast-seal.ts). The week's Beast Host of a clan with
 * a sealed beast fights PvE party fights wrapped in it: more damage dealt and
 * less taken, through the PvE-only multipliers the tower engine already reads
 * (pveDamagePct / pveDamageTakenPct apply only against genuine AI and never in
 * Tower PvP). It is applied with the clan jutsu at the four party fight starts,
 * after sealing, and never in 1v1 PvP (towers/_seal.ts is shared with PvP).
 */

// Party fight starts read the seal; it changes only on a won sealing, so a
// short cache keeps that to one read per clan every few seconds.
const SEAL_CACHE_MS = 10_000;
const sealCache = new Map<string, { at: number; seal: BeastSeal | null }>();
export function evictBeastSealCache(): void { sealCache.clear(); }

async function clanSeal(slug: string, now: number): Promise<BeastSeal | null> {
    const cached = sealCache.get(slug);
    if (cached && now - cached.at < SEAL_CACHE_MS) return cached.seal;
    const record = await kv.get<Record<string, unknown>>(`save:clan-${slug}`);
    const seal = cleanBeastSeal(record?.beastSeal);
    sealCache.set(slug, { at: now, seal });
    return seal;
}

// Characters already cloaked. Kept off the character itself, so no save field
// can claim (or block) the cloak.
const cloaked = new WeakSet<object>();

/** Put the cloak on the host's sealed character. Never stacks if applied twice. */
export function wearBeastCloak(character: Record<string, unknown>): void {
    if (cloaked.has(character)) return;
    cloaked.add(character);
    const dealt = Math.max(0, Number(character.pveDamagePct) || 0);
    const taken = Math.max(0, Number(character.pveDamageTakenPct) || 0);
    // Same ceilings the PvP session merge clamps these fields to.
    character.pveDamagePct = Math.min(100, dealt + BEAST_CLOAK.pveDamagePct);
    character.pveDamageTakenPct = Math.min(75, taken + BEAST_CLOAK.pveDamageTakenPct);
    // So the fight screen can show who wears it (display only).
    character[BEAST_CLOAK_WORN_FIELD] = true;
}

/** Cloak each fighter who is their clan's Beast Host this week. Never throws. */
export async function applyBeastCloakToParty(fighters: Array<{ clan: unknown; character: Record<string, unknown> }>, now = Date.now()): Promise<void> {
    // A save can carry any field, so only this function may leave the badge on.
    for (const fighter of fighters) if (!cloaked.has(fighter.character)) delete fighter.character[BEAST_CLOAK_WORN_FIELD];
    try {
        for (const fighter of fighters) {
            const slug = clanBareSlug(String(fighter.clan ?? ''));
            const player = safeName(String(fighter.character.name ?? ''));
            if (!slug || !player) continue;
            if (beastHostSlug(await clanSeal(slug, now), now) === player) wearBeastCloak(fighter.character);
        }
    } catch (error) {
        console.error('[beast-cloak] apply failed', safeLogValue(error));
    }
}
