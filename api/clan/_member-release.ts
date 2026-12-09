import { safeName } from '../_utils.js';

/*
 * What a member stops holding on the clan record when they leave, are kicked,
 * or are permanently banned: the clan legendary blade (when they hold it) and
 * their turns as Beast Host. Pure, so each caller applies it inside the clan
 * record's own lock, in the same write as its roster change.
 */

/** The clan record fields to overwrite, or null when the member holds neither. */
export function clanStandingReleasePatch(record: Record<string, unknown> | null | undefined, memberSlug: string): Record<string, unknown> | null {
    const slug = safeName(String(memberSlug ?? ''));
    if (!record || !slug) return null;
    const patch: Record<string, unknown> = {};
    // Both blades: the clan's first, and an Iron Sovereigns clan's second.
    for (const field of ['clanBlade', 'clanBlade2'] as const) {
        const blade = record[field] as { holder?: { slug?: unknown } | null } | null | undefined;
        if (blade && typeof blade === 'object' && blade.holder && safeName(String(blade.holder.slug ?? '')) === slug) {
            // The blade rests in the hall until the next won objective passes it on.
            patch[field] = { ...blade, holder: null };
        }
    }
    const seal = record.beastSeal as { hosts?: unknown } | null | undefined;
    if (seal && typeof seal === 'object' && Array.isArray(seal.hosts)
        && seal.hosts.some((host) => safeName(String(host ?? '')) === slug)) {
        patch.beastSeal = { ...seal, hosts: seal.hosts.filter((host) => safeName(String(host ?? '')) !== slug) };
    }
    return Object.keys(patch).length ? patch : null;
}
