/**
 * The clan legendary blade (docs/clan-objectives-plan.md, ruling D3, revised
 * 2026-12-02): one named legendary weapon per clan, forged by the Forge a
 * Legendary Blade objective. The leader names it and picks its picture from
 * the game's existing legendary weapon art; each won objective passes it to
 * the top contributor who has not held it in the last 4 weeks, for 7 days.
 * It works in PvE and PvP, and it is never an inventory item.
 */
export const CLAN_BLADE_ART = [
    { id: 'ashen-dragon', name: 'Ashen Dragon', src: '/items/shop-ashen-dragon-katana-v1.webp' },
    { id: 'worldsplitter', name: 'Worldsplitter', src: '/items/shop-worldsplitter-katana-v1.webp' },
    { id: 'frostfang', name: 'Frostfang Oathblade', src: '/items/shop-frostfang-oathblade-v1.webp' },
    { id: 'tempest-fang', name: 'Tempest Fang', src: '/items/shop-tempest-fang-blade-v1.webp' },
    { id: 'void-leech', name: 'Void Leech Nodachi', src: '/items/shop-void-leech-nodachi-v1.webp' },
    { id: 'embercoil', name: 'Embercoil Scythe', src: '/items/shop-embercoil-scythe-v1.webp' },
    { id: 'elderbranch', name: 'Elderbranch', src: '/items/shop-elderbranch-katana-v1.webp' },
    { id: 'ashglass', name: 'Ashglass', src: '/items/shop-ashglass-katana-v2.webp' },
] as const;
export type ClanBladeArtId = typeof CLAN_BLADE_ART[number]['id'];
export function clanBladeArt(id: unknown) {
    return CLAN_BLADE_ART.find((art) => art.id === id) ?? CLAN_BLADE_ART[0];
}

export const CLAN_BLADE_HOLD_MS = 7 * 24 * 60 * 60 * 1000;
/** A member who held the blade within this window waits before holding it again. */
export const CLAN_BLADE_COOLDOWN_MS = 28 * 24 * 60 * 60 * 1000;
export const CLAN_BLADE_NAME_MAX = 32;

export type ClanBladeHolder = { slug: string; from: number; until: number };
export type ClanBlade = {
    /** The sealed named-weapon definition (stats and tag percentages as rolled). */
    def: Record<string, unknown> & { id: string; name: string };
    art: ClanBladeArtId;
    forgedAt: number;
    holder: ClanBladeHolder | null;
    /** Recent holders, newest first (for the 4-week rule). */
    history: ClanBladeHolder[];
};

/**
 * The clan record fields that hold a blade. The second exists only for an
 * Iron Sovereigns banner clan (docs/coast-of-exiles-plan.md section 7, "Clan
 * blade twice"): it finishes Forge a Legendary Blade a second time and owns two.
 * Under any other banner the second blade rests in the hall and nobody carries it.
 */
export const CLAN_BLADE_SLOTS = ['clanBlade', 'clanBlade2'] as const;
export type ClanBladeSlot = 1 | 2;
export const clanBladeField = (slot: ClanBladeSlot) => CLAN_BLADE_SLOTS[slot - 1];

/** The blade as members see it on the clan card. */
export type ClanBladeView = {
    name: string; art: string; holder: string | null; holderUntil: number | null;
    tags: Array<{ name: string; percent: number }>;
    /** 1 for the clan's first blade, 2 for a Sovereign clan's second. */
    slot?: ClanBladeSlot;
    /** The second blade while the clan does not fly the Iron Sovereigns banner at a Fortified Dojo: nobody carries it. */
    resting?: boolean;
};
