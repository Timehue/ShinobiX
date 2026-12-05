/*
 * The clan spirits (Clan Objectives Phase 3 summons, docs/clan-objectives-plan.md).
 *
 * Owner rulings 2026-12-03:
 * - Won from the "Summoning Contract" objective. One win gives the clan all four
 *   spirits, and each member picks which one to call in a fight. Each member's
 *   contract holds 5 calls and ends after 4 weeks or when the calls run out,
 *   whichever comes first (CLAN_SCROLL_USES in shared/clan-jutsu.ts).
 * - One per player: a fighter can have their own spirit OR their pet on the
 *   board, never both, so a party of four can field four.
 * - "Make the animals more extraordinary", then "go even bigger": they are
 *   legendary spirits, painted fresh from a Codex brief.
 *
 * Spirits are PvE only (ruling D4). They are injected for party fights only
 * (api/clan/_clan-spirits.ts) and the engine refuses them in Tower PvP.
 *
 * A spirit runs the pet companion engine (api/towers/_engine.ts
 * runCompanionActions) with its own kit. Four move kinds exist only for them:
 * `ward`, `twin`, `break` and `miasma`. The numbers are provisional, to be tuned
 * from the sims after release (ruling D4).
 */

export type ClanSpiritId = 'templeshell' | 'inkstorm' | 'skyriver' | 'lanternqueen';
export type ClanSpiritRole = 'guardian' | 'striker' | 'breaker' | 'poisoner';

export type ClanSpiritMove = {
    name: string;
    kind: 'damage' | 'taunt' | 'ward' | 'twin' | 'break' | 'miasma' | 'mark' | 'wound';
    power: number;
    cooldown: number;
    rounds: number;
    signature: boolean;
};

/** What the client shows: the picker cards and the fight log need no combat kit. */
export type ClanSpiritInfo = {
    id: ClanSpiritId;
    name: string;
    title: string;
    role: ClanSpiritRole;
    /** one sentence for the summon picker */
    blurb: string;
};

/** How a spirit fights. Server side only, so it stays out of the client bundle. */
export type ClanSpiritKit = {
    /** the spirit's health as a share of its summoner's max health */
    hpShare: number;
    /** multiplies the spirit's base strike (clanSpiritBaseDamage) */
    damageMult: number;
    /** how far its strikes reach, in tiles (the pet companion reaches 2) */
    range: number;
    /** which enemy it goes after */
    targeting: 'nearest' | 'weakest';
    moves: readonly ClanSpiritMove[];
};

export type ClanSpiritDef = ClanSpiritInfo & ClanSpiritKit;

export const CLAN_SPIRIT_INFO: readonly ClanSpiritInfo[] = [
    {
        id: 'templeshell', name: 'Templeshell', title: 'the World-Bearing Tortoise', role: 'guardian',
        blurb: 'A tortoise the size of a hill, with a temple and its pines on its back. It shields every ally near it once, then hardens its shell against blows.',
    },
    {
        id: 'inkstorm', name: 'Inkstorm', title: 'the Brush-Born Tiger', role: 'striker',
        blurb: 'A tiger poured from a god\'s inkstone. It hunts the weakest enemy and splits into two ink shadows to strike twice.',
    },
    {
        id: 'skyriver', name: 'Skyriver', title: 'the Thunder Koi', role: 'breaker',
        blurb: 'A koi climbing the sky on lightning, halfway to a dragon. It strikes from afar, and its bolt breaks a boss\'s charged strike.',
    },
    {
        id: 'lanternqueen', name: 'Lanternqueen', title: 'the Moth of a Thousand Lights', role: 'poisoner',
        blurb: 'Her wings carry the lanterns of the dead. Her dust poisons and weakens every enemy near her target.',
    },
];

const CLAN_SPIRIT_KITS: Record<ClanSpiritId, ClanSpiritKit> = {
    templeshell: {
        hpShare: 0.9, damageMult: 0.6, range: 2, targeting: 'nearest',
        moves: [
            { name: 'Temple Bell Ward', kind: 'ward', power: 0, cooldown: 99, rounds: 2, signature: true },
            { name: 'Mountain Stillness', kind: 'taunt', power: 0, cooldown: 3, rounds: 2, signature: false },
            { name: 'Shell Quake', kind: 'damage', power: 40, cooldown: 1, rounds: 1, signature: false },
        ],
    },
    inkstorm: {
        hpShare: 0.5, damageMult: 1.15, range: 2, targeting: 'weakest',
        moves: [
            { name: 'Twin Brushstroke', kind: 'twin', power: 50, cooldown: 2, rounds: 1, signature: true },
            { name: 'Ink Claw', kind: 'wound', power: 45, cooldown: 1, rounds: 2, signature: false },
        ],
    },
    skyriver: {
        hpShare: 0.45, damageMult: 0.95, range: 4, targeting: 'nearest',
        moves: [
            { name: 'Dragon Gate Bolt', kind: 'break', power: 50, cooldown: 2, rounds: 1, signature: true },
            { name: 'Rain of Scales', kind: 'mark', power: 40, cooldown: 1, rounds: 2, signature: false },
        ],
    },
    lanternqueen: {
        hpShare: 0.5, damageMult: 0.8, range: 3, targeting: 'nearest',
        moves: [
            { name: 'Lantern Dust', kind: 'miasma', power: 45, cooldown: 2, rounds: 2, signature: true },
            { name: 'Wingbeat', kind: 'damage', power: 40, cooldown: 1, rounds: 1, signature: false },
        ],
    },
};

/** The full spirits, kit included, for the server, the sims and the tests. */
export const CLAN_SPIRITS: readonly ClanSpiritDef[] = /* @__PURE__ */ CLAN_SPIRIT_INFO.map((info) => ({ ...info, ...CLAN_SPIRIT_KITS[info.id] }));

export const CLAN_SPIRIT_IDS: readonly ClanSpiritId[] = /* @__PURE__ */ CLAN_SPIRIT_INFO.map((spirit) => spirit.id);

/** A spirit with its combat kit (server side). */
export function clanSpirit(id: unknown): ClanSpiritDef | undefined {
    return CLAN_SPIRITS.find((spirit) => spirit.id === id);
}

/** A spirit's name, title and blurb, without the kit (client side). */
export function clanSpiritInfo(id: unknown): ClanSpiritInfo | undefined {
    return CLAN_SPIRIT_INFO.find((spirit) => spirit.id === id);
}

/** AP to call a spirit, the same as an unranked pet summon (the deck: 20 AP, 4 rounds). */
export const CLAN_SPIRIT_SUMMON_AP = 20;
/** Rounds a spirit holds the field. */
export const CLAN_SPIRIT_FIELD_ROUNDS = 4;
/** How long one Summoning Contract win lasts; a win while it is live extends it. */
export const CLAN_SPIRITS_DURATION_MS = 28 * 24 * 60 * 60 * 1000;

/** Templeshell's ward: a shield worth this share of each ally's max health, within this many tiles. */
export const CLAN_SPIRIT_WARD_PCT = 15;
export const CLAN_SPIRIT_WARD_RANGE = 3;
/** Lanternqueen's dust: Poison at this percent, and this much less damage dealt. */
export const CLAN_SPIRIT_MIASMA_POISON_PCT = 4;
export const CLAN_SPIRIT_MIASMA_WEAKEN_PCT = 15;

/** The actor id of the spirit a fighter calls. One per fighter, so ids never collide. */
export function clanSpiritActorId(summonerActorId: string): string {
    return `spirit-${summonerActorId}`;
}

/** The `visual` a spirit actor carries, which the client resolves to its painted art. */
export function clanSpiritVisual(id: ClanSpiritId): string {
    return `spirit:${id}`;
}

export function clanSpiritFromVisual(visual: unknown): ClanSpiritInfo | undefined {
    const text = String(visual ?? '');
    return text.startsWith('spirit:') ? clanSpiritInfo(text.slice('spirit:'.length)) : undefined;
}

/** A spirit's base strike for a summoner of this level, before its kit and the 16% cap. */
export function clanSpiritBaseDamage(spirit: ClanSpiritDef, summonerLevel: unknown): number {
    const level = Math.max(1, Math.min(200, Math.floor(Number(summonerLevel) || 1)));
    return Math.max(20, Math.floor((60 + level * 3) * spirit.damageMult));
}

/** A spirit's health for a summoner with this max health. */
export function clanSpiritHp(spirit: ClanSpiritDef, summonerMaxHp: unknown): number {
    return Math.max(50, Math.floor(Math.max(1, Number(summonerMaxHp) || 1) * spirit.hpShare));
}

export type ClanSpiritGrant = { grantedAt: number; until: number };

/**
 * The Summoning Contract scroll (owner ruling 2026-12-03): a member equips it in
 * the inventory's Scroll slot to call spirits, so it takes the place of the
 * Forbidden Scroll there. Like that scroll it is not an owned item; it lasts as
 * long as the clan's grant.
 */
export const CLAN_SPIRIT_SCROLL_ID = 'clan-summoning-contract';
export const CLAN_SPIRIT_SCROLL_NAME = 'Summoning Contract';
