/*
 * The Beast migration: a world event for every village at once.
 *
 * A herd of wild beasts crosses the wild sectors, a few minutes in each. It is
 * the same herd for everyone, and everyone is told where it is and which way it
 * is heading.
 *
 *   The pick   In the herd's sector a player picks one of three beasts: a
 *              straggler, a grown beast or the herd's leader. The better the
 *              beast, the further off and the more easily alarmed it is.
 *   The stalk  The beast has a temper the player is never told. Each beat it
 *              does one thing the player can see, and the player answers it:
 *              creep, keep still, circle downwind or lay bait. The right answer
 *              depends on what it is doing AND on its temper, so the way it
 *              takes one beat tells the player how to play the next.
 *   The throw  At any beat the player may stop and throw. How close they are
 *              and how calm the beast is decide how the capture fight opens:
 *              asleep, calm, wary or enraged. Too much alarm and it bolts.
 *   The herd   Every beast that bolts makes the whole herd warier, for every
 *              player, until it has walked on and settled.
 *
 * The capture itself is the game's own (api/pet/wild-binding.ts), and its odds
 * are untouched: the opening only sets the health and Resolve the beast starts
 * the fight with, and how hard an enraged one hits.
 *
 * This file is the rules: pure, no storage, no clock and no dice of its own,
 * safe to import on the client. api/world/_beast-migration.ts holds the rows,
 * makes the rolls and checks where a player really is.
 */
import { HOLDOUT_SECTORS } from './bandit-holdout.js';
import { merchantHash, merchantNeighbours } from './merchant-run.js';

// EVERY NUMBER BELOW IS A PLACEHOLDER that needs the owner's ruling.
/** How long the herd stays in each sector, and how many sectors it crosses. */
export const MIGRATION_HOP_MS = 6 * 60_000;
export const MIGRATION_MIN_HOP_MS = 60_000;
export const MIGRATION_MAX_HOP_MS = 60 * 60_000;
export const MIGRATION_STOPS = 5;
/** Stalks one player has in one migration. */
export const MIGRATION_STALKS = 3;
/** A stalk left this long is lost. The beast stays behind the herd for it, so the herd may walk on. */
export const MIGRATION_STALK_MS = 4 * 60_000;
/** Beats before the beast wanders off after the herd. */
export const MIGRATION_BEATS = 10;
/** Baits carried into one stalk. */
export const MIGRATION_BAITS = 2;
/** How long a beast that has been thrown at waits to be faced. */
export const MIGRATION_FACE_MS = 10 * 60_000;
/** At this much alarm it bolts. */
export const MIGRATION_ALARM_BOLT = 100;
/** Paces off, alarm at the start, and how strongly it takes a mistake. */
export const MIGRATION_BEASTS = {
    straggler: { distance: 5, alarm: 10, nerves: 1 },
    grown: { distance: 7, alarm: 20, nerves: 1.15 },
    leader: { distance: 8, alarm: 25, nerves: 1.3 },
} as const;
/** What an answer does: paces closed, and alarm raised (a right one settles it a little). */
export const MIGRATION_GRADES = {
    quiet: { closes: 2, alarm: -5 },
    stirred: { closes: 1, alarm: 9 },
    startled: { closes: 0, alarm: 26 },
} as const;
/** The furthest off and the most alarmed the beast may be for each opening. Anything worse is enraged. */
export const MIGRATION_OPENING_AT = {
    asleep: { distance: 0, alarm: 30 },
    calm: { distance: 2, alarm: 55 },
    wary: { distance: 4, alarm: 80 },
} as const;
/** How the capture fight starts: share of its health, its Resolve, and how hard it hits. `wary` is the ordinary fight. */
export const MIGRATION_OPENING_FIGHT = {
    asleep: { hp: 0.55, resolve: 40, attack: 1 },
    calm: { hp: 0.75, resolve: 65, attack: 1 },
    wary: { hp: 1, resolve: 100, attack: 1 },
    enraged: { hp: 1, resolve: 100, attack: 1.25 },
} as const;
/** Alarm every new stalk starts with, for each point the herd is wary, and the most points it can hold. */
export const MIGRATION_WARY_ALARM = 5;
export const MIGRATION_WARY_MAX = 5;
/** Points the herd settles by each time it walks on. */
export const MIGRATION_WARY_SETTLES = 2;
/** How often the grown beast is a rare one. A straggler is always standard and the leader always rare. */
export const MIGRATION_GROWN_RARE_CHANCE = 0.5;
/** How much more often a beast shows the two signs its temper is given to. */
export const MIGRATION_HABIT_WEIGHT = 2;

export const MIGRATION_KINDS = ['straggler', 'grown', 'leader'] as const;
export type MigrationKind = (typeof MIGRATION_KINDS)[number];
export const isMigrationKind = (value: unknown): value is MigrationKind => typeof value === 'string' && (MIGRATION_KINDS as readonly string[]).includes(value);

export const MIGRATION_MOVES = ['creep', 'freeze', 'circle', 'bait'] as const;
export type MigrationMove = (typeof MIGRATION_MOVES)[number];
export const isMigrationMove = (value: unknown): value is MigrationMove => typeof value === 'string' && (MIGRATION_MOVES as readonly string[]).includes(value);

export const MIGRATION_TEMPERS = ['skittish', 'proud', 'curious', 'hungry'] as const;
export type MigrationTemper = (typeof MIGRATION_TEMPERS)[number];
export const MIGRATION_SIGNS = ['grazing', 'staring', 'scenting', 'listening', 'pawing'] as const;
export type MigrationSign = (typeof MIGRATION_SIGNS)[number];
export type MigrationGrade = keyof typeof MIGRATION_GRADES;
export type MigrationOpening = keyof typeof MIGRATION_OPENING_FIGHT;

type Answer = { right: MigrationMove; fair: MigrationMove };
/** The right answer, and the one it will put up with, for every sign of every temper. The rest startle it. */
export const MIGRATION_READS: Readonly<Record<MigrationTemper, Readonly<Record<MigrationSign, Answer>>>> = {
    skittish: {
        grazing: { right: 'creep', fair: 'freeze' }, staring: { right: 'freeze', fair: 'circle' }, scenting: { right: 'circle', fair: 'freeze' },
        listening: { right: 'freeze', fair: 'circle' }, pawing: { right: 'circle', fair: 'freeze' },
    },
    proud: {
        grazing: { right: 'circle', fair: 'creep' }, staring: { right: 'circle', fair: 'freeze' }, scenting: { right: 'creep', fair: 'circle' },
        listening: { right: 'creep', fair: 'freeze' }, pawing: { right: 'freeze', fair: 'circle' },
    },
    curious: {
        grazing: { right: 'freeze', fair: 'bait' }, staring: { right: 'creep', fair: 'freeze' }, scenting: { right: 'bait', fair: 'circle' },
        listening: { right: 'freeze', fair: 'bait' }, pawing: { right: 'creep', fair: 'freeze' },
    },
    hungry: {
        grazing: { right: 'creep', fair: 'bait' }, staring: { right: 'bait', fair: 'freeze' }, scenting: { right: 'circle', fair: 'bait' },
        listening: { right: 'creep', fair: 'freeze' }, pawing: { right: 'bait', fair: 'circle' },
    },
};
/** The two things a beast of each temper is most often seen doing. */
export const MIGRATION_HABITS: Readonly<Record<MigrationTemper, readonly MigrationSign[]>> = {
    skittish: ['listening', 'staring'], proud: ['pawing', 'staring'], curious: ['scenting', 'staring'], hungry: ['grazing', 'scenting'],
};
/** What a tracker knows of each temper. Everything in MIGRATION_READS and MIGRATION_HABITS, in words. */
export const MIGRATION_NOTES: Readonly<Record<MigrationTemper, string>> = {
    skittish: 'A skittish beast fears anything that moves. It is always listening or staring. Creep only while its head is down, keep still while it stares or listens, and circle when it tests the wind or paws the ground.',
    proud: 'A proud beast will not have anyone come at it head on. It often stares and paws the ground. Circle while it grazes or stares, creep while it is busy with the wind or a sound, and keep still when it paws the ground.',
    curious: 'A curious beast comes to what it cannot make out. It often stares and tests the wind. Keep still while it grazes or listens, creep while it stares or paws the ground, and lay bait when it tests the wind.',
    hungry: 'A hungry beast thinks of food first. It is mostly grazing or testing the wind. Creep while it grazes or listens, lay bait when it stares or paws the ground, and circle when it tests the wind.',
};
export const MIGRATION_SIGN_TEXT: Readonly<Record<MigrationSign, string>> = {
    grazing: 'Its head is down and it is grazing.',
    staring: 'It has lifted its head and is staring straight at you.',
    scenting: 'Its nose is up and it is testing the wind.',
    listening: 'It stands still with its ears turned to listen.',
    pawing: 'It is pawing at the ground.',
};
export const MIGRATION_MOVE_NAMES: Readonly<Record<MigrationMove, string>> = { creep: 'Creep closer', freeze: 'Keep still', circle: 'Circle downwind', bait: 'Lay bait' };
/** What the player did, for the line that says how it was taken. */
const MOVE_DONE: Readonly<Record<MigrationMove, string>> = { creep: 'You crept closer', freeze: 'You kept still', circle: 'You circled downwind', bait: 'You laid bait' };
const GRADE_TEXT: Readonly<Record<MigrationGrade, string>> = {
    quiet: 'It settled, and the gap between you closed.', stirred: 'It shifted uneasily, but let you gain a pace.', startled: 'It started, and you gained nothing.',
};
export const migrationBeatText = (beat: { move: MigrationMove; grade: MigrationGrade }): string => `${MOVE_DONE[beat.move]}. ${GRADE_TEXT[beat.grade]}`;
export const MIGRATION_OPENING_TEXT: Readonly<Record<MigrationOpening, string>> = {
    asleep: 'It would be caught dozing. The fight would open with it badly weakened and easy to settle.',
    calm: 'It would be caught off its guard. The fight would open with it weakened.',
    wary: 'It would see you coming. The fight would open like any other wild pet.',
    enraged: 'It would turn on you. The fight would open with it at full strength and hitting harder.',
};

export type MigrationBeast = { species: string; name: string; rarity: string };
export type MigrationHerd = Record<MigrationKind, MigrationBeast>;

/** The one shared row. Where the herd is follows from the clock, so nothing has to tick. */
export type Migration = {
    version: 1; id: string; stopped: boolean;
    route: number[]; hopMs: number; startedAt: number;
    /** The three beasts to be found in each sector of the route. */
    herds: MigrationHerd[];
    /** Beasts each player has made bolt. The numbers only grow, so counting one twice changes nothing. */
    bolts: Record<string, number>;
    /** How wary the herd was, and the sector of the route it was in, when that last changed. */
    wary: number; waryHop: number;
};

export type MigrationStalk = {
    no: number; hop: number; kind: MigrationKind; beast: MigrationBeast; sector: number;
    /** Server-only. The temper and every sign come from it, and none of the three is ever sent to a player. */
    key: string; temper: MigrationTemper; signs: MigrationSign[];
    distance: number; alarm: number; baits: number;
    history: Array<{ sign: MigrationSign; move: MigrationMove; grade: MigrationGrade }>;
    status: 'stalking' | 'thrown' | 'bolted' | 'lost' | 'left';
    expiresAt: number;
};

/** A throw that was made: the opening it earned, sealed for the capture fight. */
export type MigrationThrow = {
    /** The wild encounter's request id. Only this id can mint the beast, once. */
    requestId: string;
    beast: MigrationBeast; opening: MigrationOpening; sector: number; until: number;
    /** When the capture encounter was minted. From then on it is the wild encounter's own to finish. */
    metAt: number | null;
    result: 'bound' | 'lost' | null;
};

/** One player's own row. `thrown` outlives the migration it came from, because its fight can. */
export type MigrationPlayer = {
    version: 1; migrationId: string;
    stalks: number; bolts: number;
    /** Beasts this player has already been after, as `<stop>:<kind>`. */
    gone: string[];
    stalk: MigrationStalk | null; thrown: MigrationThrow | null;
};
export type MigrationResult = { ok: true; player: MigrationPlayer } | { ok: false; error: string };
const refuse = (error: string): { ok: false; error: string } => ({ ok: false, error });

// ─── the herd ───────────────────────────────────────────────────────────────

const OPEN = new Set(HOLDOUT_SECTORS);
const roads = (sector: number) => merchantNeighbours(sector).filter((next) => OPEN.has(next));

function walk(path: number[], id: string): number[] | null {
    if (path.length === MIGRATION_STOPS) return path;
    const order = roads(path[path.length - 1]!).filter((next) => !path.includes(next))
        .sort((a, b) => merchantHash(`${id}:${path.length}:${a}`) - merchantHash(`${id}:${path.length}:${b}`) || a - b);
    for (const next of order) {
        const found = walk([...path, next], id);
        if (found) return found;
    }
    return null;
}

/** Open wild sectors a herd can set out from: each has a full route ahead of it. */
export const MIGRATION_STARTS: readonly number[] = HOLDOUT_SECTORS.filter((sector) => walk([sector], 'start') !== null);

/** The sectors a herd crosses, each joined by road to the one before it, and none twice. */
export function planMigrationRoute(id: string, start?: number): number[] | null {
    const from = start ?? MIGRATION_STARTS[merchantHash(`${id}:from`) % Math.max(1, MIGRATION_STARTS.length)];
    return from !== undefined && MIGRATION_STARTS.includes(from) ? walk([from], id) : null;
}

export function newMigration(input: { id: string; now: number; herds: MigrationHerd[]; hopMs?: unknown; sector?: unknown }): Migration | null {
    const route = planMigrationRoute(input.id, input.sector == null ? undefined : Math.floor(Number(input.sector)));
    if (!route || input.herds.length !== route.length) return null;
    const asked = Math.floor(Number(input.hopMs));
    const hopMs = Number.isFinite(asked) && asked > 0 ? Math.min(MIGRATION_MAX_HOP_MS, Math.max(MIGRATION_MIN_HOP_MS, asked)) : MIGRATION_HOP_MS;
    return { version: 1, id: input.id, stopped: false, route, hopMs, startedAt: input.now, herds: input.herds, bolts: {}, wary: 0, waryHop: 0 };
}

export type MigrationStatus = 'walking' | 'gone' | 'stopped';
export const migrationEndsAt = (migration: Migration): number => migration.startedAt + migration.hopMs * migration.route.length;
export const migrationStatus = (migration: Migration, now: number): MigrationStatus => migration.stopped ? 'stopped' : now >= migrationEndsAt(migration) ? 'gone' : 'walking';
/** Which stop of the route the herd is at now. */
export const migrationHop = (migration: Migration, now: number): number => Math.min(migration.route.length - 1, Math.max(0, Math.floor((now - migration.startedAt) / migration.hopMs)));
export const migrationSector = (migration: Migration, now: number): number => migration.route[migrationHop(migration, now)]!;
/** How wary the herd is now. It settles as it walks. */
export const migrationWary = (migration: Migration, now: number): number => Math.max(0, migration.wary - MIGRATION_WARY_SETTLES * Math.max(0, migrationHop(migration, now) - migration.waryHop));

/** Count the beasts one player has made bolt. Returns the same row when there is nothing new. */
export function migrationCredit(migration: Migration, slug: string, bolts: number, now: number): Migration {
    const fresh = bolts - (migration.bolts[slug] ?? 0);
    if (!slug || fresh <= 0 || migrationStatus(migration, now) !== 'walking') return migration;
    return {
        ...migration, bolts: { ...migration.bolts, [slug]: bolts },
        wary: Math.min(MIGRATION_WARY_MAX, migrationWary(migration, now) + fresh), waryHop: migrationHop(migration, now),
    };
}

// ─── the stalk ──────────────────────────────────────────────────────────────

/** A new player row. A throw from an earlier migration comes along: its fight may still be open. */
export function newMigrationPlayer(migrationId: string, thrown: MigrationThrow | null = null): MigrationPlayer {
    return { version: 1, migrationId, stalks: 0, bolts: 0, gone: [], stalk: null, thrown };
}
const pick = <T>(list: readonly T[], roll: number): T => list[Math.min(list.length - 1, Math.floor(roll * list.length))]!;
/** What a beast of this temper does for a roll from 0 to 1. */
export function migrationSign(temper: MigrationTemper, roll: number): MigrationSign {
    return pick(MIGRATION_SIGNS.flatMap((sign) => Array<MigrationSign>(MIGRATION_HABITS[temper].includes(sign) ? MIGRATION_HABIT_WEIGHT : 1).fill(sign)), roll);
}
export function migrationGrade(temper: MigrationTemper, sign: MigrationSign, move: MigrationMove): MigrationGrade {
    const { right, fair } = MIGRATION_READS[temper][sign];
    return move === right ? 'quiet' : move === fair ? 'stirred' : 'startled';
}
/** How the fight would open for a throw from this far at a beast this alarmed. */
export function migrationOpening(distance: number, alarm: number): MigrationOpening {
    for (const opening of ['asleep', 'calm', 'wary'] as const) {
        const limit = MIGRATION_OPENING_AT[opening];
        if (distance <= limit.distance && alarm <= limit.alarm) return opening;
    }
    return 'enraged';
}

export const migrationStalking = (player: MigrationPlayer): boolean => player.stalk?.status === 'stalking';
/** A throw whose beast is still there to be faced. Once it is met, only the capture's own result ends it. */
export const migrationThrowOpen = (thrown: MigrationThrow | null, now: number): thrown is MigrationThrow => !!thrown && !thrown.result && (thrown.metAt !== null || now < thrown.until);
const beastKey = (hop: number, kind: MigrationKind) => `${hop}:${kind}`;

/** Bring a player's row up to now. Returns the same row when nothing changed. */
export function migrationPlayerSettle(player: MigrationPlayer, migration: Migration, now: number): MigrationPlayer {
    if (!migrationStalking(player) || (!migration.stopped && now < player.stalk!.expiresAt)) return player;
    return { ...player, stalk: { ...player.stalk!, status: migration.stopped ? 'left' : 'lost' } };
}

/**
 * Go after a beast. `key` and `roll` are the server's: a roll is a number from
 * 0 to 1 drawn from the key, different for every label.
 */
export function migrationStalkStart(player: MigrationPlayer, migration: Migration, kind: unknown, dice: { key: string; roll: (label: string) => number }, now: number): MigrationResult {
    if (migrationStatus(migration, now) !== 'walking') return refuse('The herd has gone.');
    if (!isMigrationKind(kind)) return refuse('Choose a beast to stalk.');
    if (migrationStalking(player)) return refuse('You are already stalking a beast.');
    if (migrationThrowOpen(player.thrown, now)) return refuse(`Face the ${player.thrown.beast.name} you threw at first.`);
    if (player.stalks >= MIGRATION_STALKS) return refuse('You have used every stalk on this migration.');
    const hop = migrationHop(migration, now);
    if (player.gone.includes(beastKey(hop, kind))) return refuse('That beast will not let you near it again.');
    const beast = MIGRATION_BEASTS[kind];
    const temper = pick(MIGRATION_TEMPERS, dice.roll('temper'));
    return {
        ok: true,
        player: {
            ...player, stalks: player.stalks + 1, gone: [...player.gone, beastKey(hop, kind)],
            stalk: {
                no: player.stalks + 1, hop, kind, beast: migration.herds[hop]![kind], sector: migration.route[hop]!, key: dice.key, temper,
                signs: Array.from({ length: MIGRATION_BEATS }, (_, beat) => migrationSign(temper, dice.roll(`sign:${beat}`))),
                distance: beast.distance, alarm: beast.alarm + migrationWary(migration, now) * MIGRATION_WARY_ALARM, baits: MIGRATION_BAITS,
                history: [], status: 'stalking', expiresAt: now + MIGRATION_STALK_MS,
            },
        },
    };
}

/** One beat. `beat` is the one the player was looking at, so a request sent twice plays once. */
export function migrationBeat(player: MigrationPlayer, move: MigrationMove, beat: unknown): MigrationResult {
    const stalk = player.stalk;
    if (!stalk || stalk.status !== 'stalking') return refuse('You are not stalking a beast.');
    if (Number(beat) !== stalk.history.length) return refuse('The beast has already moved. Look again.');
    if (move === 'bait' && stalk.baits <= 0) return refuse('You have no bait left.');
    const sign = stalk.signs[stalk.history.length]!;
    const grade = migrationGrade(stalk.temper, sign, move);
    const effect = MIGRATION_GRADES[grade];
    const alarm = Math.min(MIGRATION_ALARM_BOLT, Math.max(0, stalk.alarm + (effect.alarm > 0 ? Math.round(effect.alarm * MIGRATION_BEASTS[stalk.kind].nerves) : effect.alarm)));
    const history = [...stalk.history, { sign, move, grade }];
    const status = alarm >= MIGRATION_ALARM_BOLT ? 'bolted' : history.length >= MIGRATION_BEATS ? 'lost' : 'stalking';
    return {
        ok: true,
        player: {
            ...player, bolts: player.bolts + (status === 'bolted' ? 1 : 0),
            stalk: { ...stalk, alarm, history, status, distance: Math.max(0, stalk.distance - effect.closes), baits: stalk.baits - (move === 'bait' ? 1 : 0) },
        },
    };
}

export function migrationThrowNow(player: MigrationPlayer, requestId: string, beat: unknown, now: number): MigrationResult {
    const stalk = player.stalk;
    if (!stalk || stalk.status !== 'stalking') return refuse('You are not stalking a beast.');
    if (Number(beat) !== stalk.history.length) return refuse('The beast has already moved. Look again.');
    return {
        ok: true,
        player: {
            ...player, stalk: { ...stalk, status: 'thrown' },
            thrown: { requestId, beast: stalk.beast, opening: migrationOpening(stalk.distance, stalk.alarm), sector: stalk.sector, until: now + MIGRATION_FACE_MS, metAt: null, result: null },
        },
    };
}

export function migrationLeave(player: MigrationPlayer): MigrationResult {
    if (!migrationStalking(player)) return refuse('You are not stalking a beast.');
    return { ok: true, player: { ...player, stalk: { ...player.stalk!, status: 'left' } } };
}

// ─── the capture fight ──────────────────────────────────────────────────────

/** Every request id of a thrown stalk, and nothing else, looks like this. */
export const isMigrationRequestId = (value: unknown): value is string => typeof value === 'string' && value.startsWith('herd_');

/** Set the beast's side of a new capture fight to its opening. Returns the Resolve it starts with. */
export function applyMigrationOpening(foe: { hp: number; maxHp: number; attack: number; spAttack: number }, opening: MigrationOpening): number {
    const fight = MIGRATION_OPENING_FIGHT[opening];
    foe.hp = Math.max(1, Math.round(foe.maxHp * fight.hp));
    foe.attack = Math.round(foe.attack * fight.attack);
    foe.spAttack = Math.round(foe.spAttack * fight.attack);
    return fight.resolve;
}

// ─── the view ───────────────────────────────────────────────────────────────

export type MigrationView = {
    id: string; status: MigrationStatus;
    /** Where the herd is, where it came from (null at its first stop), where it goes next (null at its last), and how long it has been and will stay. */
    sector: number; previous: number | null; next: number | null; stop: number; stops: number; hereMs: number; leavesInMs: number;
    wary: number; waryMax: number;
    /** The beasts in the herd's sector, and what each stalk would start at. */
    beasts: Array<MigrationBeast & { kind: MigrationKind; distance: number; alarm: number; gone: boolean }>;
    me: { here: boolean; stalksLeft: number; seals: number };
    /** The stalk under way, or the last one. Never its key, its temper or a sign that has not been seen. */
    stalk: {
        no: number; kind: MigrationKind; beast: MigrationBeast; sector: number; status: MigrationStalk['status']; here: boolean;
        beat: number; beatsLeft: number; leftMs: number; distance: number; alarm: number; baits: number;
        sign: MigrationSign | null; opening: MigrationOpening | null; history: MigrationStalk['history'];
    } | null;
    thrown: { requestId: string; beast: MigrationBeast; opening: MigrationOpening; sector: number; here: boolean; open: boolean; met: boolean; leftMs: number; result: MigrationThrow['result'] } | null;
};

/** The migration as one player sees it. `here` answers whether they stand in a sector now. */
export function migrationView(migration: Migration, player: MigrationPlayer, viewer: { here: (sector: number) => boolean; seals: number }, now: number): MigrationView {
    const status = migrationStatus(migration, now), hop = migrationHop(migration, now), walking = status === 'walking';
    const sector = migration.route[hop]!, wary = walking ? migrationWary(migration, now) : 0;
    const { stalk, thrown } = player;
    const live = stalk?.status === 'stalking';
    return {
        id: migration.id, status, sector, previous: migration.route[hop - 1] ?? null, next: walking ? migration.route[hop + 1] ?? null : null, stop: hop + 1, stops: migration.route.length,
        hereMs: Math.max(0, now - migration.startedAt - hop * migration.hopMs),
        leavesInMs: walking ? Math.max(0, migration.startedAt + (hop + 1) * migration.hopMs - now) : 0, wary, waryMax: MIGRATION_WARY_MAX,
        beasts: walking ? MIGRATION_KINDS.map((kind) => ({
            kind, ...migration.herds[hop]![kind], distance: MIGRATION_BEASTS[kind].distance, alarm: MIGRATION_BEASTS[kind].alarm + wary * MIGRATION_WARY_ALARM,
            gone: player.gone.includes(beastKey(hop, kind)),
        })) : [],
        me: { here: walking && viewer.here(sector), stalksLeft: Math.max(0, MIGRATION_STALKS - player.stalks), seals: viewer.seals },
        stalk: stalk ? {
            no: stalk.no, kind: stalk.kind, beast: stalk.beast, sector: stalk.sector, status: stalk.status, here: viewer.here(stalk.sector),
            beat: stalk.history.length, beatsLeft: MIGRATION_BEATS - stalk.history.length, leftMs: live ? Math.max(0, stalk.expiresAt - now) : 0,
            distance: stalk.distance, alarm: stalk.alarm, baits: stalk.baits,
            sign: live ? stalk.signs[stalk.history.length] ?? null : null, opening: live ? migrationOpening(stalk.distance, stalk.alarm) : null, history: stalk.history,
        } : null,
        thrown: thrown ? {
            requestId: thrown.requestId, beast: thrown.beast, opening: thrown.opening, sector: thrown.sector, here: viewer.here(thrown.sector),
            open: migrationThrowOpen(thrown, now), met: thrown.metAt !== null, leftMs: thrown.metAt === null ? Math.max(0, thrown.until - now) : 0, result: thrown.result,
        } : null,
    };
}
