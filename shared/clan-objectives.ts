/**
 * Clan Objectives: shared rules (docs/clan-objectives-plan.md).
 *
 * The leader picks one objective. Members fill its three bars by playing:
 * every activity that counts adds points, credited by the server where that
 * activity settles (api/clan/_objective-credit.ts). When all three bars are
 * full the clan's finale fight opens.
 *
 * One point is about one minute of play. Bars scale with the clan's active
 * members, and each member's share of a bar is capped, so a small clan can
 * finish and nobody fills a bar alone.
 */

/** Activities that can add points. Each is credited at a server settle point. */
export const CLAN_OBJECTIVE_ACTIVITIES = [
    'donateCommon', 'donateRare', 'explore', 'gather', 'hunt', 'mission',
    'pvpWin', 'pvpLoss', 'caravan', 'raidWin', 'towerFloor', 'vaultRaid',
    // One point per 5 minutes of settled guard duty (api/village-guard/_duty.ts).
    'guardDuty',
    // A PvP win over a member of the clan an Avenge objective targets.
    'pvpWinRival',
    // A completed craft at the forge (api/craft/forge.ts).
    'craft',
    // A settled pet duel win (api/pet/battle-result.ts, api/pet/showdown.ts).
    'petDuelWin',
    // Co-op and solo fights with their own settle points (owner asked for these
    // to count, 2026-12-04). Spire tiers already count as towerFloor.
    'clanBossAssault', 'worldBossFight', 'hollowGateDive', 'dungeonClear', 'endlessRun', 'cardClashWin',
    // A pet expedition that came home (api/missions/report-pet-event.ts).
    'petExpedition',
    // A Catacombs boss the party brought down, credited to each fighter in the
    // fight (the Catacombs boss settle, api/catacombs/boss.ts).
    'catacombsBoss',
] as const;
export type ClanObjectiveActivity = typeof CLAN_OBJECTIVE_ACTIVITIES[number];

/** Points one completed activity adds to every bar that counts it. */
export const CLAN_OBJECTIVE_POINTS: Readonly<Record<ClanObjectiveActivity, number>> = {
    // Donations are scored per item by the donate action (see donationPoints).
    donateCommon: 0,
    donateRare: 0,
    // Every 5 sector explores add 1 point (see EXPLORES_PER_POINT).
    explore: 1,
    gather: 1,
    // Hunts give 6 to 10 by rank (see huntPoints).
    hunt: 6,
    mission: 5,
    pvpWin: 5,
    pvpLoss: 2,
    caravan: 15,
    raidWin: 4,
    towerFloor: 8,
    vaultRaid: 10,
    guardDuty: 1,
    pvpWinRival: 8,
    // A craft spends gathered materials, which already earned their own points.
    craft: 3,
    petDuelWin: 3,
    // About a minute of play per point, as everywhere else. A Clan Boss assault
    // is a long party fight against the clan's own boss, so it pays the most.
    clanBossAssault: 12,
    // One world boss match the player actually fought in.
    worldBossFight: 10,
    // A Hollow Gate dive brought home (2 a day, 3 with the attunement).
    hollowGateDive: 12,
    // A cleared Relic Dungeon run (it costs a key).
    dungeonClear: 10,
    // An Endless run banked at cash-out, not each wave, so waves cannot be farmed.
    endlessRun: 8,
    // A Chronicle card duel won (AI or PvP).
    cardClashWin: 3,
    // Expeditions run while the player does other things, so they pay little.
    petExpedition: 1,
    // A party boss fight deep underground, paid like a Clan Boss assault.
    catacombsBoss: 12,
};

/** Per-member daily caps, in POINTS, on activities with no daily cap of their own. */
export const CLAN_OBJECTIVE_DAILY_CAPS: Partial<Readonly<Record<ClanObjectiveActivity, number>>> = {
    explore: 20,
    gather: 40,
    guardDuty: 20,
    craft: 30,
    petDuelWin: 20,
    // Counted per fight, so each gets a cap: 6 assaults, 6 world boss matches,
    // 5 banked Endless runs, and 7 card duel wins (the same 20 as pet duels).
    clanBossAssault: 72,
    worldBossFight: 60,
    endlessRun: 40,
    cardClashWin: 20,
    // 6 boss kills a day, the same as Clan Boss assaults.
    catacombsBoss: 72,
};
export const EXPLORES_PER_POINT = 5;
/** PvP counts at most this many fights per opponent per UTC day. */
export const PVP_FIGHTS_PER_OPPONENT_PER_DAY = 3;

export {
    COMMON_DONATION_IDS, RARE_DONATION_IDS, MAX_DONATION_PER_ACTION, donationPoints, isObjectiveDonationItem,
} from './clan-objective-donations.js';

/** A hunt's points by its required level: 6 for starter hunts, up to 10 for the hardest. */
export function huntPoints(levelReq: unknown): number {
    const level = Math.max(0, Number(levelReq) || 0);
    return level >= 80 ? 10 : level >= 60 ? 9 : level >= 40 ? 8 : level >= 20 ? 7 : 6;
}

export type ClanObjectiveId = 'festival' | 'training-grounds' | 'claim-new-ground' | 'avenge-the-clan' | 'forge-blade' | 'forbidden-scroll' | 'seal-beast' | 'summoning-contract' | 'clear-catacombs';
export type ClanObjectiveBar = { key: string; label: string; activities: readonly ClanObjectiveActivity[]; hint: string };
export type ClanObjectivePayoff =
    | { kind: 'clan-boost'; target: 'growth' | 'training'; multiplier: number; hours: number }
    /** Raise the stored hall tier by one (owner ruling D1). */
    | { kind: 'hall-tier' }
    /** Hang the rival's banner on the hall's trophy wall. */
    | { kind: 'rival-banner' }
    /** Forge the clan's legendary blade (first win) and pass it to the week's top contributor. */
    | { kind: 'clan-blade' }
    /** Every member can wear the Forbidden Scroll and cast the clan jutsu in PvE party fights:
     *  5 casts per member, ending after 4 weeks or when the casts run out (shared/clan-jutsu.ts). */
    | { kind: 'clan-jutsu' }
    /** Seal the week's tailed beast: +1 building level per tail for 4 weeks, and a weekly Beast Host. */
    | { kind: 'beast-seal' }
    /** Every member can wear the Summoning Contract and call any of the four clan spirits in PvE party
     *  fights: 5 calls per member, ending after 4 weeks or when the calls run out (shared/clan-spirits.ts). */
    | { kind: 'clan-spirits' }
    /** Every member may enter the Catacombs one more time a day for `days` days (api/catacombs/_clan-pass.ts). */
    | { kind: 'catacombs-pass'; days: number };
export type ClanObjectiveDef = {
    id: ClanObjectiveId;
    name: string;
    tagline: string;
    /** Minimum hall tier index (0 Camp … 4 Citadel). */
    hallTier: number;
    /** 'next-hall-tier': only while the clan's level has opened a tier its hall has not reached.
     *  'rival': only after another clan beat this one in a clan war (last 30 days).
     *  'beast': only once the tailed beasts' painted art has landed and their floors exist.
     *  'spirits': only once the clan spirits' painted art has landed (shared/clan-spirit-art.ts). */
    unlock?: 'next-hall-tier' | 'rival' | 'beast' | 'spirits';
    bars: readonly [ClanObjectiveBar, ClanObjectiveBar, ClanObjectiveBar];
    finale: { name: string; description: string };
    payoff: ClanObjectivePayoff;
    payoffText: string;
    /** Fate Shards are paid only by the big objectives (owner ruling D2). */
    paysFateShards: boolean;
};

const BATTLES_AND_MISSIONS: readonly ClanObjectiveActivity[] = [
    'pvpWin', 'pvpLoss', 'hunt', 'mission', 'raidWin', 'towerFloor', 'vaultRaid', 'petDuelWin',
    'clanBossAssault', 'worldBossFight', 'hollowGateDive', 'dungeonClear', 'endlessRun', 'cardClashWin', 'petExpedition',
    'catacombsBoss',
];

export const CLAN_OBJECTIVES: Readonly<Record<ClanObjectiveId, ClanObjectiveDef>> = {
    festival: {
        id: 'festival',
        name: 'Clan Festival',
        tagline: 'Throw the clan a party, then defend it from bandits.',
        hallTier: 0,
        bars: [
            { key: 'ingredients', label: 'Ingredients', activities: ['gather', 'donateCommon', 'donateRare'], hint: 'Gather herbs or catch fish, or donate them here.' },
            { key: 'deliveries', label: 'Deliveries', activities: ['caravan'], hint: 'Finish Sunscar caravan contracts.' },
            { key: 'peace', label: 'Keep the peace', activities: BATTLES_AND_MISSIONS, hint: 'Win battles or finish missions.' },
        ],
        finale: { name: 'Bandits crash the festival', description: 'The party must defeat every bandit.' },
        payoff: { kind: 'clan-boost', target: 'growth', multiplier: 1.5, hours: 24 },
        payoffText: 'Lanterns hang in the clan hall for 24 hours, and every member earns 1.5× stat growth from battles and missions for those 24 hours.',
        paysFateShards: false,
    },
    'training-grounds': {
        id: 'training-grounds',
        name: 'Hidden Training Grounds',
        tagline: 'Build a secret dojo in the mountains.',
        hallTier: 0,
        bars: [
            { key: 'map', label: 'Map the mountain', activities: ['explore'], hint: 'Explore sectors.' },
            { key: 'bandits', label: 'Clear the bandits', activities: BATTLES_AND_MISSIONS, hint: 'Win battles or finish missions.' },
            { key: 'dojo', label: 'Build the dojo', activities: ['donateCommon', 'donateRare', 'gather'], hint: 'Donate gathered materials here, or gather them.' },
        ],
        finale: { name: 'The bandit chief', description: 'The party must bring down the bandit chief, who rages at half health.' },
        payoff: { kind: 'clan-boost', target: 'training', multiplier: 1.25, hours: 7 * 24 },
        payoffText: 'For 7 days, every member earns 25% more stats from stat training, inside the game\'s existing training cap.',
        paysFateShards: false,
    },
    'claim-new-ground': {
        id: 'claim-new-ground',
        name: 'Claim New Ground',
        tagline: 'Build an outpost so the hideout can grow.',
        hallTier: 0,
        unlock: 'next-hall-tier',
        bars: [
            { key: 'materials', label: 'Materials', activities: ['donateCommon', 'donateRare', 'gather'], hint: 'Donate gathered materials here, or gather them.' },
            { key: 'site', label: 'Clear the site', activities: ['mission', 'hunt', 'towerFloor'], hint: 'Finish missions or win Battle Tower floors.' },
            { key: 'hold', label: 'Hold it', activities: ['pvpWin', 'pvpLoss', 'guardDuty'], hint: 'Fight PvP battles or stand guard duty.' },
        ],
        finale: { name: 'Siege of the outpost', description: 'The party must survive every wave of attackers.' },
        payoff: { kind: 'hall-tier' },
        payoffText: 'The clan hall moves up one tier, with new art and new objectives on the board.',
        paysFateShards: false,
    },
    'avenge-the-clan': {
        id: 'avenge-the-clan',
        name: 'Avenge the Clan',
        tagline: 'A rival clan beat yours. Make them answer for it.',
        hallTier: 3,
        unlock: 'rival',
        bars: [
            { key: 'track', label: 'Track them', activities: ['explore'], hint: 'Explore sectors to find their trail.' },
            { key: 'sabotage', label: 'Sabotage', activities: ['pvpWinRival', 'vaultRaid'], hint: 'Beat their members in PvP, or win Anbu Vault raids.' },
            { key: 'storm', label: 'Storm their ground', activities: ['raidWin'], hint: 'Win territory raids.' },
        ],
        finale: { name: 'Raid on the rival', description: 'The party must break the rival’s guard.' },
        payoff: { kind: 'rival-banner' },
        payoffText: 'Their clan banner goes on your hall’s trophy wall for everyone to see.',
        // A new-build objective (owner ruling D2).
        paysFateShards: true,
    },
    'forge-blade': {
        id: 'forge-blade',
        name: 'Forge a Legendary Blade',
        tagline: 'Gather rare metal and beast parts, then keep the smith safe while the blade is forged.',
        hallTier: 1,
        bars: [
            { key: 'ore', label: 'Mine the ore', activities: ['gather', 'donateCommon', 'donateRare'], hint: 'Gather or mine ore, or donate materials here. Rare ones count more.' },
            { key: 'beast', label: 'Beast parts', activities: ['hunt'], hint: 'Win beast hunts. Rarer hunts count more.' },
            { key: 'smith', label: 'Escort the smith', activities: ['caravan'], hint: 'Finish Sunscar caravan contracts.' },
        ],
        finale: { name: 'Raid on the forge', description: 'The party must keep the smith alive.' },
        payoff: { kind: 'clan-blade' },
        payoffText: 'The clan forges a legendary blade. The leader names it, and each win passes it to the top contributor, who wields it in every fight for 7 days. A clan flying the Iron Sovereigns banner at a Fortified Dojo forges a second blade on its next win.',
        paysFateShards: true,
    },
    'forbidden-scroll': {
        id: 'forbidden-scroll',
        name: 'Recover a Forbidden Scroll',
        tagline: 'Scout a rival village, break into its vault and run out with a secret scroll.',
        hallTier: 2,
        bars: [
            { key: 'intel', label: 'Intel', activities: ['explore'], hint: 'Explore sectors to learn the guard routes.' },
            { key: 'rotations', label: 'Guard rotations', activities: ['vaultRaid', 'raidWin'], hint: 'Win Anbu Vault infiltrations or territory raids.' },
            { key: 'gear', label: 'Gear up', activities: ['craft'], hint: 'Craft items at the forge.' },
        ],
        finale: { name: 'The escape', description: 'The party must reach the exit while the vault guards give chase.' },
        payoff: { kind: 'clan-jutsu' },
        payoffText: 'Every member can equip the scroll in their inventory\'s Scroll slot. Worn, it adds its technique, Binding Circle, to PvE party fights. It hits harder for each clanmate fighting beside you. Each member gets 5 casts, and the scroll ends after 4 weeks or when the casts run out.',
        paysFateShards: true,
    },
    'seal-beast': {
        id: 'seal-beast',
        name: 'Seal a Tailed Beast',
        tagline: 'Track this week\'s tailed beast, prepare the seals, and bind it to the clan.',
        hallTier: 2,
        unlock: 'beast',
        bars: [
            { key: 'track', label: 'Track it', activities: ['explore', 'hunt'], hint: 'Explore sectors or win beast hunts.' },
            { key: 'seals', label: 'Prepare the seals', activities: ['craft', 'donateCommon', 'donateRare'], hint: 'Craft items at the forge, or donate materials here.' },
            { key: 'wear', label: 'Wear it down', activities: BATTLES_AND_MISSIONS, hint: 'Win battles or finish missions.' },
        ],
        finale: { name: 'The sealing', description: 'The party must break the Seal Stones and bring the beast down.' },
        payoff: { kind: 'beast-seal' },
        payoffText: 'For 4 weeks, every clan building with a level counts one level higher for each of the beast\'s tails. Each week the top contributor becomes the Beast Host and wears the Beast Cloak in PvE party fights.',
        paysFateShards: true,
    },
    'summoning-contract': {
        id: 'summoning-contract',
        name: 'Summoning Contract',
        tagline: 'Find the old shrines, bring the offerings, and prove the clan to the Keeper of the Contract.',
        hallTier: 2,
        unlock: 'spirits',
        bars: [
            { key: 'shrines', label: 'Find the shrines', activities: ['explore', 'gather'], hint: 'Explore sectors or gather herbs, ore and fish.' },
            { key: 'offerings', label: 'Offerings', activities: ['craft', 'donateCommon', 'donateRare'], hint: 'Craft items at the forge, or donate materials here.' },
            { key: 'worth', label: 'Prove the clan', activities: BATTLES_AND_MISSIONS, hint: 'Win battles or finish missions.' },
        ],
        finale: { name: 'The Keeper\'s trial', description: 'The party must defeat the Keeper of the Contract and the spirits it calls.' },
        payoff: { kind: 'clan-spirits' },
        payoffText: 'Every member holds the Summoning Contract, good for 5 calls over 4 weeks. Equip it in your Scroll slot to call one of four legendary spirits, once per PvE party fight: Templeshell, Inkstorm, Skyriver or Lanternqueen. A spirit fights at your side for 4 rounds, in place of your pet. The Scroll slot holds one scroll, so the contract takes the Forbidden Scroll\'s place.',
        paysFateShards: true,
    },
    'clear-catacombs': {
        id: 'clear-catacombs',
        name: 'Clear the Catacombs',
        tagline: 'Map the tunnels under the Hollow Gate, thin out what lives there, and break the guardian of the lowest vault.',
        hallTier: 1,
        bars: [
            { key: 'tunnels', label: 'Map the tunnels', activities: ['explore'], hint: 'Explore sectors to find the old ways down.' },
            { key: 'depths', label: 'Fight below ground', activities: ['catacombsBoss', 'hollowGateDive', 'dungeonClear'], hint: 'Kill Catacombs bosses, bring Hollow Gate dives home, or clear Relic Dungeons.' },
            { key: 'supplies', label: 'Lamps and rope', activities: ['craft', 'donateCommon', 'donateRare'], hint: 'Craft items at the forge, or donate materials here.' },
        ],
        finale: { name: 'The deepest guardian', description: 'The party must bring down the guardian of the lowest vault and the dead that answer it.' },
        payoff: { kind: 'catacombs-pass', days: 7 },
        payoffText: 'For 7 days, every member may enter the Catacombs 3 times a day, not 2.',
        // The extra runs are the reward: each one can pay Hollow Shards.
        paysFateShards: false,
    },
};
export const CLAN_OBJECTIVE_IDS = Object.keys(CLAN_OBJECTIVES) as ClanObjectiveId[];
export function isClanObjectiveId(value: unknown): value is ClanObjectiveId {
    return typeof value === 'string' && Object.prototype.hasOwnProperty.call(CLAN_OBJECTIVES, value);
}

/** Members counted for bar size: at least 3, at most 25. */
export const MIN_COUNTED_MEMBERS = 3;
export const MAX_COUNTED_MEMBERS = 25;
export const POINTS_PER_MEMBER = 20;
export const MIN_MEMBER_CAP = 40;
/** Active = played in the 7 days before the objective started. */
export const ACTIVE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export function clanObjectiveBarSize(activeMembers: number): number {
    const counted = Math.min(MAX_COUNTED_MEMBERS, Math.max(MIN_COUNTED_MEMBERS, Math.floor(activeMembers) || 0));
    return counted * POINTS_PER_MEMBER;
}
/** Each member may add up to 40 points to a bar, or a fifth of it in big clans. */
export function clanObjectiveMemberCap(barSize: number): number {
    return Math.max(MIN_MEMBER_CAP, Math.ceil(barSize / 5));
}

/** Personal tiers by contribution score (bar points + finale bonus).
 *  Ryo scales by tier (owner, 2026-12-03). */
export const CLAN_OBJECTIVE_TIERS = [
    { id: 'elite', min: 80, ryo: 4000, fateShards: 3, clanPoints: 120 },
    { id: 'veteran', min: 40, ryo: 2500, fateShards: 2, clanPoints: 80 },
    { id: 'field', min: 10, ryo: 1500, fateShards: 1, clanPoints: 40 },
] as const;
export type ClanObjectiveTierId = typeof CLAN_OBJECTIVE_TIERS[number]['id'];
export function clanObjectiveTier(score: number): typeof CLAN_OBJECTIVE_TIERS[number] | null {
    return CLAN_OBJECTIVE_TIERS.find((tier) => score >= tier.min) ?? null;
}
export const FINALE_BONUS: Readonly<Record<'field' | 'veteran' | 'elite' | 'none', number>> = { none: 0, field: 10, veteran: 20, elite: 30 };

const TIER_LABELS: Readonly<Record<ClanObjectiveTierId, string>> = { elite: 'Elite', veteran: 'Veteran', field: 'Field' };
/** The fewest points that earn a share (the Field tier). */
export const CLAN_OBJECTIVE_SHARE_MIN = CLAN_OBJECTIVE_TIERS[CLAN_OBJECTIVE_TIERS.length - 1]!.min;
/** A contributor's tier as the board shows it. */
export function clanObjectiveTierLabel(tier: ClanObjectiveTierId | null | undefined): string {
    return tier ? TIER_LABELS[tier] : `Under ${CLAN_OBJECTIVE_SHARE_MIN} pts`;
}
/** The clan-only boost line: "Clan boost: 1.5× stat growth, 23h left". */
export function clanObjectiveBoostText(boost: { kind: 'growth' | 'training'; mult: number; until: number }, now: number): string {
    const hours = Math.max(1, Math.ceil((boost.until - now) / 3_600_000));
    const left = hours > 48 ? `${Math.ceil(hours / 24)} days left` : `${hours}h left`;
    return `Clan boost: ${boost.mult}× stat ${boost.kind === 'growth' ? 'growth from battles and missions' : 'training'}, ${left}`;
}
/** One sentence naming a member's own payout, for the toast and the card. Null when nothing was paid. */
export function clanObjectiveRewardText(reward: { tier?: ClanObjectiveTierId | null; ryo?: number; fateShards?: number; clanPoints?: number } | null | undefined): string | null {
    const ryo = Math.max(0, Math.floor(Number(reward?.ryo) || 0));
    const shards = Math.max(0, Math.floor(Number(reward?.fateShards) || 0));
    const points = Math.max(0, Math.floor(Number(reward?.clanPoints) || 0));
    if (!ryo && !shards && !points) return null;
    const parts = [
        ryo ? `${ryo.toLocaleString('en-US')} ryo` : '',
        shards ? `${shards} Fate ${shards === 1 ? 'Shard' : 'Shards'}` : '',
        points ? `${points} Clan Points` : '',
    ].filter(Boolean);
    const tier = reward?.tier ? `${TIER_LABELS[reward.tier]} tier. ` : '';
    return `Your share: ${tier}You earned ${parts.join(', ')}.`;
}
export const CLAN_OBJECTIVE_CLAN_XP = 1000;

/** A member's points on the live run: one entry per bar. */
export type ClanObjectiveMemberPoints = {
    runId: string;
    clan: string;
    bars: [number, number, number];
    /** Event ids already credited, newest last (bounded). */
    seen: string[];
    /** Per-day counters for capped activities: `${day}:${activity}` → count. */
    daily: Record<string, number>;
    updatedAt: number;
};

export type ClanObjectiveRun = {
    runId: string;
    objectiveId: ClanObjectiveId;
    clan: string;
    startedAt: number;
    pickedBy: string;
    countedMembers: number;
    barSize: number;
    memberCap: number;
    status: 'filling' | 'finale' | 'won';
    wonAt?: number;
    /**
     * A won finale's payout inputs, sealed when the run is marked won. `paidAt`
     * is stamped once every member's share and the clan payoff have committed;
     * until then the run cannot be replaced, so a failed save can still be paid.
     */
    payout?: { bonus: Record<string, number>; beastTails?: number; paidAt?: number };
    /** Avenge the Clan: the clan it targets, sealed when the objective was picked. */
    rival?: string;
};

export type ClanObjectiveView = {
    serverNow: number;
    clan: string;
    canPick: boolean;
    /** Account slug → the member's display name, for every name the card shows. */
    names: Record<string, string>;
    /** The clan's legendary blade, once forged (shared/clan-blade.ts). */
    blade?: import('./clan-blade.js').ClanBladeView | null;
    /** An Iron Sovereigns clan's second blade, once forged (`resting` while the clan may not carry it). */
    blade2?: import('./clan-blade.js').ClanBladeView | null;
    /** Only the leader names the blade and picks its picture. */
    canStyleBlade?: boolean;
    /** The clan's sealed tailed beast while it is bound (shared/beast-seal.ts). */
    beast?: import('./beast-seal.js').BeastSealView | null;
    run: (ClanObjectiveRun & {
        /** Display text, so the client card needs none of the catalog. */
        name: string; tagline: string; finaleText: string; payoffText: string; takesDonations: boolean;
        bars: Array<{ key: string; label: string; hint: string; total: number; size: number; mine: number }>;
        contributors: Array<{ name: string; points: number; tier: ClanObjectiveTierId | null }>;
        me: { name: string; points: number; rank: number } | null;
        finaleOpen: boolean;
        /** A won run: what it paid the caller, read from their own save's receipt. */
        myReward?: { tier: ClanObjectiveTierId | null; ryo: number; fateShards: number; clanPoints: number } | null;
    }) | null;
    /** `lockReason`: why a locked objective cannot be picked yet, as one sentence for the player. */
    board: Array<{ id: ClanObjectiveId; name: string; tagline: string; payoffText: string; locked: boolean; lockReason?: string }>;
    /** The caller's clan scrolls that are live with uses left (api/clan/_clan-jutsu.ts clanScrollStatus). */
    scrolls: Array<{ id: string; name: string; until: number; usesLeft: number; worn: boolean }>;
    /** The hall's trophy wall, newest first (rival banners from Avenge the Clan). */
    trophies: Array<{ label: string; at: number }>;
    /** The clan's live clan-only boost (api/clan/_clan-boost.ts), or null. */
    boost: { kind: 'growth' | 'training'; mult: number; until: number } | null;
    finale?: {
        ready: string[];
        imReady: boolean;
        active: { towerRunId: string; party: string[]; startedAt: number } | null;
        last: { won: boolean; settledAt: number } | null;
    } | null;
};
