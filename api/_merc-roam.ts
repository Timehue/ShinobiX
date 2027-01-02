/*
 * Roaming-merc shared core (Phase 5 — roaming rebuild). The pure targeting rule +
 * the server-authoritative anti-spam cooldown, shared by BOTH the autonomous cron
 * (api/_merc-auto.ts) and the player-encounter endpoint so the two never drift.
 *
 * Behaviour the Kage hires for (owner spec):
 *   - target: ANY enemy-village player a merc can reach — LOWEST-HP first (the
 *     "snipe" is just the opening pick; there is no min-health gate, mercs engage
 *     anyone). Contrast the retired snipe rule, which only hit players <= 50% HP.
 *   - per-target cooldown: once a merc fights a given player, NO merc may attack
 *     that same player again for 15 minutes ("can't spam attack the same person").
 *     Enforced server-side (keyed by the target), so neither the cron nor a
 *     hand-deploy can bypass it.
 *
 * Where a merc roams + what its win damages is the caller's job (sector war →
 * contested-sector Control-HP; village war → enemy-village war HP) — this module
 * only owns "who does it hit" and "is that player off-limits right now".
 */
import { kv } from './_storage.js';
import { safeName } from './_utils.js';
import { warMercenaryCombatProfile } from '../shared/war-mercenary-profile.js';

// After a merc fights a player, that player is off-limits to ALL mercs for this
// long. Tunable. (Owner: "add a 15 min cd so they can't spam attack the same
// person trying to get fights in".)
export const MERC_TARGET_COOLDOWN_MS = 15 * 60 * 1000;

export interface RoamTarget {
    name: string;
    /** the player's home village — must equal the merc's enemy village to be a mark */
    village: string;
    hp: number;
    maxHp: number;
}

/** Pure: the merc's mark from the players present — the LOWEST current-HP enemy
 *  (by fraction of max), or null if none. No min-health gate: a merc attacks
 *  anyone in the enemy village, it just goes for the most-hurt target first. Ties
 *  break by name so the pick is deterministic. */
export function pickMercTarget(candidates: readonly RoamTarget[], enemyVillage: string): RoamTarget | null {
    const eligible = candidates
        .filter((c) => c.village === enemyVillage && c.hp > 0 && c.maxHp > 0)
        .sort((a, b) => (a.hp / a.maxHp - b.hp / b.maxHp) || (a.name < b.name ? -1 : 1));
    return eligible[0] ?? null;
}

// ── per-target cooldown (server-authoritative anti-spam) ──────────────────────
// Keyed by the TARGET (not the merc), so the whole band — and the cron — respects
// one shared 15-min window per hunted player. We store the expiry timestamp and
// treat a past/absent value as "free", so a stale key is self-invalidating.
function mercTargetCdKey(targetPlayer: string): string {
    return `merc:target-cd:${safeName(targetPlayer).toLowerCase()}`;
}

/** True if a merc fought this player within the last MERC_TARGET_COOLDOWN_MS. */
export async function isMercTargetOnCooldown(targetPlayer: string, now: number): Promise<boolean> {
    const until = await kv.get<number>(mercTargetCdKey(targetPlayer));
    return typeof until === 'number' && until > now;
}

/** Advisory target selection only; deployments still recheck under the save lock. */
export async function mercTargetsOnCooldown(targetPlayers: readonly string[], now: number): Promise<Set<string>> {
    if (!targetPlayers.length) return new Set();
    const values = await kv.mget<number[]>(...targetPlayers.map(mercTargetCdKey));
    return new Set(targetPlayers.filter((_, index) => typeof values[index] === 'number' && values[index]! > now));
}

/** Put a player off-limits to mercs until now + MERC_TARGET_COOLDOWN_MS. */
export async function setMercTargetCooldown(targetPlayer: string, now: number): Promise<void> {
    if (await kv.set(mercTargetCdKey(targetPlayer), now + MERC_TARGET_COOLDOWN_MS) === null) {
        throw new Error('Mercenary cooldown write rejected.');
    }
}

// ── Roaming-merc NPC identity + roster synthesis ──────────────────────────────
// A roaming merc renders client-side like a Sector Wanderer. Its id encodes the
// band it belongs to (the band's village + tier) so the engage endpoint can
// re-derive + validate that band against live leases server-side. The trailing
// index distinguishes the mercs of that village's bands of that tier (a band of
// count 4 shows 4 NPCs; two such bands count on from where the first stopped).

export function mercVillageSlug(village: string): string {
    return safeName(village).toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function mercNpcId(village: string, tierId: string, index: number): string {
    return `merc-${mercVillageSlug(village)}-${tierId}-${index}`;
}

/** Parse a roaming-merc NPC id back to its band (village slug + tier), or null if it
 *  isn't a merc id. Only a CANDIDATE extraction — the caller re-validates the band
 *  against live leases, so a forged id can't conjure a merc that isn't really there. */
export function parseMercNpcId(id: string): { villageSlug: string; tierId: string } | null {
    // Live WR tiers are themselves hyphenated (`merc-ronin`, etc.). Capture the
    // whole middle tier segment up to the final numeric render index so an id
    // synthesized from a real lease round-trips through the engage route.
    const m = /^merc-([a-z0-9]+)-([a-z0-9]+(?:-[a-z0-9]+)*)-\d+$/.exec(String(id));
    return m ? { villageSlug: m[1], tierId: m[2] } : null;
}

// Cap how many merc NPCs render in one sector so a stacked siege can't flood the
// board (a band's own remaining count, 3-5, is usually the real limit).
export const ROAMING_MERC_RENDER_CAP = 6;

export interface HostileBand {
    village: string;   // the band's own village (hostile to the viewer)
    tierId: string;
    level: number;
    count: number;     // mercs remaining in the band
    /** 'sector': a defender's band in its contested Combat sector;
     *  'village': a band of an all-out village war. */
    context: 'sector' | 'village';
}

export interface RoamingMercView {
    id: string;
    village: string;
    tierId: string;
    level: number;
    context: 'sector' | 'village';
    combatProfile: ReturnType<typeof warMercenaryCombatProfile>;
}

/** Pure: flatten the bands hostile to a viewer into individual roaming merc NPCs
 *  (one per remaining merc), capped, each with a stable id — unique even when a
 *  village fields two bands of the same tier. */
export function synthRoamingMercs(bands: readonly HostileBand[]): RoamingMercView[] {
    const out: RoamingMercView[] = [];
    const nextIndex = new Map<string, number>();
    for (const b of bands) {
        const n = Math.max(0, Math.floor(b.count));
        const band = `${mercVillageSlug(b.village)}|${b.tierId}`;
        for (let i = 0; i < n; i++) {
            if (out.length >= ROAMING_MERC_RENDER_CAP) return out;
            const index = nextIndex.get(band) ?? 0;
            nextIndex.set(band, index + 1);
            out.push({ id: mercNpcId(b.village, b.tierId, index), village: b.village, tierId: b.tierId, level: b.level, context: b.context, combatProfile: warMercenaryCombatProfile(b.level) });
        }
    }
    return out;
}
