import { publicFlair } from './_public-flair.js';
import type { VercelRequest, VercelResponse } from '../_vercel.js';
import { kv } from '../_storage.js';
import { cors, safeName } from '../_utils.js';
import { onlineStore } from '../_realtime/online-store.js';
import { battleLockFlagsForPlayers, settleSaveRecord } from '../_elapsed-state.js';
import { REGISTRY_KEY, isPublicPlayerIndexKey, publicIndexKey, publicIndexToLeaderboardRosterEntry } from './_public-index.js';
import { isNpcAccount } from '../../shared/npc-village-roster.js';
import { readPublicPlayerIndex } from './_public-index-store.js';
import { clearSleeperCamp, listSleeperCamps, setSleeperCamp, type SleeperCamp } from '../_realtime/sleeper-camps.js';
import { parseTravelLease, settleTravelLeases, sleeperSectorForTravelLease, travelLeaseKey, type TravelLease } from '../_realtime/travel-lease.js';
import { cachedFor, invalidateProcCache } from '../_proc-cache.js';
import { noteRosterBuilt, setRosterRebuild } from '../_realtime/roster-hint.js';
import { earnedStatPoints } from '../_xp-engine.js';
import { activeCarriedPets } from '../_entitlements.js';
import { createSaveProjectionMemo } from './_roster-save-reads.js';
import { publicAchievementRecord } from '../achievements/_public.js';
import { sectorSleepers } from './_sector-sleepers.js';
import { isWildSector } from '../../shared/sector-geo.js';
import { rosterReply, rosterRevision } from './_roster-delta.js';

const FULL_ROSTER_CACHE_KEY = 'player:roster:full';
const FULL_ROSTER_CACHE_TTL_MS = 60_000;

// Keep all character fields for the existing settlement/public projection.
// Creator catalogs and other top-level save data never enter this read model,
// and it is never written as a save. Only changed saves are re-read.
const readRosterSaves = createSaveProjectionMemo({
    character: ['character'], currentSector: ['currentSector'],
    currentBiome: ['currentBiome'], pendingTravel: ['pendingTravel'],
    worldGeoV: ['worldGeoV'], _saveAt: ['_saveAt'], _regenAt: ['_regenAt'],
    // Only for the equipped bloodline's public name and lore.
    savedBloodlines: ['savedBloodlines'],
});

// Fields stripped from EVERY character before the roster goes out the door.
// Previously this endpoint returned `save.character` verbatim, leaking ryo,
// inventory, equipment, jutsu loadouts, currencies, daily-claim ledgers,
// and lifetime mission ledgers to any anonymous caller. The full character
// blob is needed by api/save/[name].ts when the OWNER reads their own save;
// the roster never returns own-save data, so we can safely strip everything
// here.
//
// Since 2026-11-29 the roster sends only ROSTER_PUBLIC_CHAR_FIELDS (below);
// this strip list stays as a second fence that always wins. Keep it aligned with the "sensitive" half of save/[name].ts's
// COMBAT_STRIP_CHAR_FIELDS — anything that hands an attacker scouting info
// (jutsu, equipment, stats) OR an economic target (currencies, inventory)
// belongs here.
const ROSTER_STRIP_CHAR_FIELDS = new Set<string>([
    'playerModelOwnerId',
    'playerModelSlots',
    // Currencies
    'ryo', 'bankRyo', 'honorSeals', 'fateShards', 'boneCharms',
    'auraStones', 'mythicSeals', 'auraDust',
    // Loadout / scouting surface
    'inventory', 'itemStacks', 'tileCards', 'savedTileDeck',
    'jutsu', 'jutsuMastery', 'equippedJutsu', 'equippedJutsuIds', 'signatureJutsu',
    'equipment', 'equippedSet', 'equippedNamedGear',
    'cardClashDeck', 'warfrontLoadout', 'rankedFormatWeaponId', 'unspentStats',
    // Private run / outcome state (not display data)
    'activeDungeonRun', 'worldAiPendingOutcome', 'pendingStoryReports', 'storyChoices',
    'stats', 'trainedStats', 'statPoints',
    'bloodlines', 'activeBloodline',
    // Daily / weekly ledgers
    'dailyAiKills', 'dailyPetWins', 'dailyTilesExplored', 'dailyMissionsCompleted',
    'dailyFateSpins', 'lastDailyReset',
    'dailyHonorSealsEarned', 'dailyHonorSealsByTarget', 'vanguardDailyResetDate',
    'lastExpeditionClaimDate', 'expeditionsClaimedToday',
    'dailyDonatedSeals', 'dailyDonationDate',
    'claimedVillageAgendaDate', 'claimedMapControlDate',
    // Mission / quest journals
    'missions', 'missionLog', 'completedMissions', 'activeMissions',
    'questLog', 'bankLog',
    'totalMissionsCompleted', 'totalStatsTrained',
    // Story-only persistence
    // storyTitle is public since 2026-11-29 (owner ruling).
    'storyTraits', 'storyProgress',
    'defeatedAiIds', 'elderFocus', 'examsPassed',
    'elderWinDays', 'elderRankedWinReceipts',
    'triggeredEvents',
    // Run-state for solo modes
    'hollowGateRun', 'hollowGateWardenKills', 'hollowGateIntroSeen',
    'endlessTowerRun', 'endlessTowerBestWave',
    // Battle Towers: strip the display ledgers, but SURFACE battleTowerBestFloor +
    // battleTowerRating (flat leaderboard stats, like rankedRating).
    'battleTowerClearedFloors', 'battleTowerClaimedRewards', 'battleTowerAssistRewardsClaimed',
    'weeklyBossKills', 'claimedWarCrateIds',
    'unlockedAchievements', 'achievementUnlockedAt', 'claimedAchievementRewards',
    'villageWarMissionDate', 'villageWarRaidProgress', 'villageWarMissionsCompleted', 'villageWarMissionsLifetime',
    'clanBattleContrib', 'clanEventContrib', 'clanMissionContrib', 'clanContribMonth',
    'petEscortBonusReady', 'hunterRank',
    'lastBankInterestAt',
    'creatorAis', 'creatorEvents', 'creatorMissions', 'creatorRaids', 'creatorCards',
    'createdAt', 'professionChosenAt', 'professionRespecUsed',
    // Idempotency receipts and settlement bookkeeping: they only grow with play,
    // no other player's screen reads them, and every client downloads the whole
    // roster every minute (full-game audit 2026-11-29, P8).
    'redeemedDungeonRuns', 'redeemedHollowGateRuns', 'redeemedCrafts', 'redeemedNamedForges', 'redeemedSchematicBuilds',
    'redeemedWandererQuests', 'redeemedQuestbookRuns', 'redeemedAwakeningActions',
    'tournamentWinReceipts', 'sunscarExchangeReceipts', 'riftQuestBossReceipt',
    'petBreedingReceipts', 'petBreedingHatchReceipts', 'petBreedingProgressReceipts',
    'raidProgressionSettlements', 'serverFreeDungeonProbeReceipts', 'serverFieldMissionRuns',
    'pendingGatherFinds', 'pendingCombatMissionClaims', 'expeditionStartAllowance', 'petExpeditionLog',
    'wandererCooldowns', 'wandererMoves', 'wandererMemories',
]);

// Presence is a lightweight status update. The leaderboard fields must come
// from the same saved profile while a player is online and offline.
const SAVED_STANDING_FIELDS = new Set<string>([
    'accountName', 'clan', 'clanFounder', 'profession', 'professionRank', 'professionXp',
    'rankedRating', 'rankedWins', 'rankedLosses', 'petRankedRating',
    'totalPvpKills', 'totalPetWins', 'totalEndlessTowerWins', 'totalVillageRaids',
    'totalTournamentsCompleted', 'warsWon', 'warMvpCount', 'lifetimeWarDamage',
    'battleTowerBestFloor', 'battleTowerRating', 'loginStreak',
]);

// Owner ruling 2026-11-29 (audit P8): the roster sends ONLY these character
// fields. It used to send everything except a strip list, so a new private
// field leaked until someone remembered to list it. Each field here is read by
// another player's screen (directory, chat cards, profile, leaderboards, seats,
// hospital list, sector sleepers). A new DISPLAY field must be added here, or
// other players will not see it. Gear, jutsu, stats and the bloodline's build
// stay private; the bloodline shows as `publicBloodline` (name and lore only).
const ROSTER_PUBLIC_CHAR_FIELDS = new Set<string>([
    'name', 'level', 'village', 'specialty', 'rank', 'rankTitle',
    'storyTitle',  // Worn title, icon, colour and banner come from publicFlair(fullChar).
    'avatarImage', 'starterWorldModel', 'playerModel',
    ...SAVED_STANDING_FIELDS,
    'equippedDiscipline', 'bloodline', 'element', 'elements', 'legacy',
    'nindo', 'nindoBg', 'unlockedAchievements', 'achievementUnlockedAt',
    'hospitalized', 'hospitalizedAt', 'hospitalizedUntil', 'hp', 'maxHp',
    'pets',
]);

// Pet entries show looks only (owner ruling 2026-11-29). No fight reads an
// opponent's pet stats from the roster: pet fights take the challenge payload
// or load the opponent's save on the server. `expedition` and `unlockedForPve`
// stay for the "available to battle" counts.
const PET_PUBLIC_FIELDS = new Set<string>([
    'id', 'name', 'image', 'rarity', 'level', 'element', 'species', 'paletteVariantId',
    'unlockedForPve', 'expedition',
]);

const BLOODLINE_LORE_MAX = 600;
/** The equipped bloodline's name and lore, never its jutsu, rank or points. */
export function publicBloodline(savedBloodlines: unknown, equippedId: unknown): { name: string; lore?: string } | undefined {
    if (!Array.isArray(savedBloodlines) || typeof equippedId !== 'string' || !equippedId) return undefined;
    const found = savedBloodlines.find((b) => b && typeof b === 'object' && (b as { id?: unknown }).id === equippedId) as { name?: unknown; lore?: unknown } | undefined;
    if (!found || typeof found.name !== 'string' || !found.name) return undefined;
    const lore = typeof found.lore === 'string' ? found.lore.slice(0, BLOODLINE_LORE_MAX) : '';
    return lore ? { name: found.name, lore } : { name: found.name };
}
function projectPet(p: unknown): unknown {
    if (!p || typeof p !== 'object') return p;
    const src = p as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of PET_PUBLIC_FIELDS) if (k in src) out[k] = src[k];
    return out;
}

/** Public, server-authoritative combat roster without exposing Patreon state. */
export function projectEligibleRosterPets(character: unknown): unknown[] {
    return activeCarriedPets<Record<string, unknown>>(character).map(projectPet);
}

// Defense-in-depth pattern guard (audit item #24). The explicit blacklist
// above is intentionally a blacklist (not a whitelist) so a new *display*
// field doesn't silently break opponent rendering — but that means a new
// *sensitive* field would silently LEAK until someone remembers to add it to
// the strip set. This regex auto-strips any field whose name looks like a
// currency, secret, or PII channel even if it's not yet listed explicitly.
// Patterns are deliberately precise to avoid colliding with legitimate public
// display fields. They target (a) the known currency tokens as they actually
// appear in field names and (b) unambiguous secret/PII markers — NOT broad
// substrings like "stone" (would catch "milestone") or "bank" alone. The
// public fields (name/level/village/specialty/avatarImage/rankTitle/
// customTitle/profession/professionRank/rankedRating/clan/pets) match none of
// these, so this only ever removes things that should never be public.
const ROSTER_SENSITIVE_NAME_RE = /\bryo\b|honorseal|fateshard|bonecharm|aurastone|mythicseal|auradust|password|secret|token|apikey|api_key|\bemail\b|\bphone\b|fingerprint|payment|stripe|patreon|\bssn\b/i;

function rosterProjection(character: unknown, savedCharacter?: unknown): unknown {
    if (!character || typeof character !== 'object') return character;
    const src = character as Record<string, unknown>;
    const saved = savedCharacter && typeof savedCharacter === 'object' ? savedCharacter as Record<string, unknown> : src;
    const out: Record<string, unknown> = {};
    for (const k of ROSTER_PUBLIC_CHAR_FIELDS) {
        const source = saved !== src && SAVED_STANDING_FIELDS.has(k) ? saved : src;
        if (!Object.hasOwn(source, k)) continue;
        const v = source[k];
        // Kept as a second fence: a field on the public list that ever becomes
        // private belongs in the strip list, and the strip list wins.
        if (ROSTER_STRIP_CHAR_FIELDS.has(k)) continue;
        // Belt-and-suspenders: drop anything that looks sensitive by name even
        // if it's not in the explicit strip list (future-field leak guard).
        if (ROSTER_SENSITIVE_NAME_RE.test(k)) continue;
        if (k === 'pets' && Array.isArray(v)) {
            out[k] = v.map(projectPet);
            continue;
        }
        out[k] = v;
    }
    // Character XP is retired (docs/leveling-without-xp-map.md): the stored
    // `xp` field is frozen ballast that nothing earns anymore, so shipping it
    // raw would make the Hall of Legends "Total Stat Points Earned" board rank
    // by dead pre-cutover numbers and show 0 for every character created since.
    // Serve the EARNED ledger in that slot instead — the same value the public
    // leaderboard index computes (api/player/_public-index.ts) — so the two
    // boards agree. Computed from the FULL character before `stats` is
    // stripped, so it leaks no stat block.
    out.xp = earnedStatPoints(saved);
    return out;
}

type RosterPlayer = {
    name: string;
    level: number;
    village: string;
    specialty: string;
    online: boolean;
    character?: unknown;
    eligiblePets: unknown[];
    unrankedRoster?: boolean;
    currentSector?: number;
    lastSeenAt?: number;
    sleeping?: boolean;
};

function normalizeSector(value: unknown, fallback = 40) {
    const sector = Number(value);
    if (!Number.isFinite(sector)) return fallback;
    return Math.max(0, Math.floor(sector));
}

async function compactLeaderboardRoster(onlineNames: Set<string>) {
    const { entries } = await readPublicPlayerIndex({ backfill: true, logContext: 'roster' });
    return [...entries.entries()]
        // Leaderboards rank players; Cinderhold NPC accounts never appear in them.
        .filter(([key, entry]) => isPublicPlayerIndexKey(key) && isPublicPlayerIndexKey(entry.name) && !isNpcAccount(entry.name))
        .map(([, entry]) => (
            publicIndexToLeaderboardRosterEntry(entry, onlineNames.has(publicIndexKey(entry.name)))
        ));
}

/**
 * The full public roster.
 * Railway serves this API from one long-lived process, so keep the
 * expensive all-save projection in the shared process cache. This
 * makes simultaneous public-roster polls join one in-flight mget and
 * reuses the finished snapshot for a minute instead of rescanning
 * every player save once per caller.
 *
 * Each finished build gets a revision (_roster-delta.ts); a new one is announced
 * to every socket as `roster:rev` (api/_realtime/roster-hint.ts).
 */
async function loadFullRoster(): Promise<RosterPlayer[]> {
    const players = await cachedFor<RosterPlayer[]>(FULL_ROSTER_CACHE_KEY, FULL_ROSTER_CACHE_TTL_MS, async () => {
        // Live presence comes from the in-memory store (no DB scan).
        const presenceEntries = onlineStore.list();
        const livePresenceByName = new Map(presenceEntries.map(p => [p.name, p]));
        const onlineNames = new Set(livePresenceByName.keys());

        // Primary: persistent registry (every player who ever connected)
        const [rawRegistry, sleeperCamps] = await Promise.all([
            kv.hgetall<Record<string, string>>(REGISTRY_KEY).then((value) => value ?? {}),
            listSleeperCamps(),
        ]);
        const registryKeys = Object.keys(rawRegistry);

        // Batch-fetch all saves in one command instead of N sequential kv.get() calls.
        const saveKeys = registryKeys.map(k => `save:${k}`);
        const travelLeaseKeys = registryKeys.map(travelLeaseKey);
        const [saves, battleLocks, rawTravelLeases] = saveKeys.length > 0
            ? await Promise.all([
                readRosterSaves(kv, saveKeys),
                battleLockFlagsForPlayers(registryKeys),
                kv.mget<unknown[]>(...travelLeaseKeys),
            ])
            : [[], new Map<string, boolean>(), []];

        const players: RosterPlayer[] = [];
        const arrivals = new Map<string, TravelLease>();
        const pendingCamps = new Map<string, SleeperCamp>();
        const campRows = new Map<string, RosterPlayer>();
        const campsToClear = new Set<string>();
        const now = Date.now();

        for (let i = 0; i < registryKeys.length; i++) {
            const key = registryKeys[i]!;
            const value = rawRegistry[key]!;
            try {
                const entry = typeof value === 'string' ? JSON.parse(value) : value;
                const rawSave = saves[i] ?? null;
                const save = rawSave
                    ? settleSaveRecord(rawSave, { battleLocked: battleLocks.get(key) === true }).record
                    : null;
                const livePresence = livePresenceByName.get(safeName(String(entry.name ?? key)));
                const slug = safeName(String(entry.name ?? key));
                // A Cinderhold NPC off the map is away, never a sleeper in the field.
                const npcRow = isNpcAccount(slug);
                let sleeperCamp = livePresence || npcRow ? undefined : sleeperCamps.get(slug);
                const persistedTravel = parseTravelLease(rawTravelLeases[i]);
                const rawCharacter = livePresence?.character ?? save?.character;
                const character = rosterProjection(rawCharacter, save?.character);
                // The Nindo creed + its banner preset live only in the full save,
                // not the slim presence character preferred above for online
                // players — graft them back so they show regardless of online
                // status. Display-only; safe to surface publicly.
                const fullChar = save?.character as Record<string, unknown> | undefined;
                if (character && typeof character === 'object' && fullChar) {
                    // Presence is deliberately slim and client-reported. Derive the
                    // public achievement display from the authoritative save instead.
                    Object.assign(character, publicAchievementRecord(fullChar));
                    Object.assign(character, publicFlair(fullChar));
                    for (const k of ['nindo', 'nindoBg', 'storyTitle']) {
                        const v = fullChar[k];
                        if (typeof v === 'string' && v) (character as Record<string, unknown>)[k] = v;
                    }
                    const bloodline = publicBloodline((rawSave as Record<string, unknown> | null)?.savedBloodlines, fullChar.equippedBloodlineId);
                    if (bloodline) (character as Record<string, unknown>).publicBloodline = bloodline;
                    // Hospital admission is server-owned and lives only in the
                    // save; the slim presence character cannot carry it. Without
                    // this an ONLINE patient's row said nothing about the stay —
                    // and nearly every patient is online, since they were just
                    // knocked out while playing. The save's HP comes with it:
                    // admission zeroes it, and a presence frame can be stale.
                    if (livePresence && fullChar.hospitalized === true) {
                        const row = character as Record<string, unknown>;
                        row.hospitalized = true;
                        row.hp = fullChar.hp;
                        if (fullChar.hospitalizedAt !== undefined) row.hospitalizedAt = fullChar.hospitalizedAt;
                        if (fullChar.hospitalizedUntil !== undefined) row.hospitalizedUntil = fullChar.hospitalizedUntil;
                    }
                }
                const savedSector = normalizeSector(save?.currentSector, 0);
                const fullCharacter = save?.character as Record<string, unknown> | undefined;
                let recovery: TravelLease | undefined;
                if (!livePresence && !npcRow && persistedTravel) {
                    const ready = now >= persistedTravel.arrivalAt && fullCharacter
                        && fullCharacter.hospitalized !== true && battleLocks.get(key) !== true;
                    // Town arrivals also have to commit, even though they never make a camp.
                    if (ready) recovery = persistedTravel;
                    const sector = ready ? sleeperSectorForTravelLease(persistedTravel, now) : null;
                    if (sector === null) {
                        if (sleeperCamp) campsToClear.add(slug);
                        sleeperCamp = undefined;
                    } else if (sleeperCamp?.sector !== sector) {
                        sleeperCamp = { name: slug, displayName: String(entry.name ?? slug), sector, createdAt: now };
                    }
                }
                // One-time compatibility bridge for players who were already
                // sleeping before explicit camp records shipped.
                if (!livePresence && !npcRow && !sleeperCamp && !persistedTravel && savedSector >= 1 && fullCharacter && fullCharacter.hospitalized !== true && battleLocks.get(key) !== true) {
                    sleeperCamp = {
                        name: slug,
                        displayName: String(entry.name ?? slug),
                        sector: savedSector,
                        createdAt: Number(entry.lastSeen ?? Date.now()),
                    };
                }
                const row: RosterPlayer = {
                    name: entry.name ?? '',
                    level: entry.level ?? 1,
                    village: entry.village ?? '',
                    specialty: entry.specialty ?? '',
                    online: onlineNames.has(slug),
                    // Online rows carry the slim presence character, so the index supplies this.
                    character: entry.equippedDiscipline ? { ...(character as object), equippedDiscipline: entry.equippedDiscipline } : character,
                    eligiblePets: projectEligibleRosterPets(fullCharacter),
                    unrankedRoster: !fullChar || npcRow || !isPublicPlayerIndexKey(key) || !isPublicPlayerIndexKey(slug),
                    currentSector: livePresence ? normalizeSector(livePresence.sector, 0) : (sleeperCamp?.sector ?? 0),
                    lastSeenAt: livePresence?.lastSeenAt ?? entry.lastSeen ?? 0,
                    sleeping: !livePresence && !!sleeperCamp,
                };
                if (recovery) arrivals.set(slug, recovery);
                if (sleeperCamp && sleeperCamp !== sleeperCamps.get(slug)) pendingCamps.set(slug, sleeperCamp);
                if (sleeperCamp || recovery) campRows.set(slug, row);
                players.push(row);
            } catch { /* skip malformed */ }
        }

        // Never publish a camp for a failed or superseded arrival. The next
        // roster build can retry the durable lease without moving a newer trip.
        const committed = await settleTravelLeases(arrivals, now);
        for (const name of arrivals.keys()) {
            if (committed.has(name)) continue;
            pendingCamps.delete(name);
            if (sleeperCamps.has(name)) campsToClear.add(name);
            const row = campRows.get(name)!;
            row.sleeping = false;
            row.currentSector = 0;
        }
        await Promise.all([...pendingCamps.values()].map(setSleeperCamp));
        // A reconnect during the writes wins in both the saved camps and the
        // cached roster. Otherwise a live player appears attackable for a minute.
        for (const [name, row] of campRows) {
            const live = onlineStore.get(name);
            if (!live) continue;
            campsToClear.add(name);
            row.sleeping = false;
            row.online = true;
            row.currentSector = normalizeSector(live.sector, 0);
            row.lastSeenAt = live.lastSeenAt;
        }
        await Promise.all([...campsToClear].map(clearSleeperCamp));

        // Supplement: online players missing from the registry. Each save:<name>
        // is written atomically with its registry entry (save/[name].ts uses one
        // Promise.all for kv.set + kv.hset, and deletes both together), so the
        // registry already covers every saved player — the previous full
        // `keys('save:*')` directory walk added nothing in normal operation and
        // cost a recursive scan of the entire save tree on every (cache-miss)
        // call. The only players Block A above can miss are those online yet
        // absent from the registry: a brand-new character that hasn't saved yet,
        // or the rare window where a save's registry upsert lagged. We already
        // hold every live presence (no extra reads), so source the supplement
        // from there instead of scanning the save tree.
        const seen = new Set(players.map(p => safeName(p.name)));
        for (const entry of presenceEntries) {
            const lname = entry.name.toLowerCase();
            if (seen.has(lname)) continue;
            // Need character data to render the row (presence carries a trimmed
            // copy — same source Block A uses for online players).
            if (!entry.character) continue;
            seen.add(lname);
            const rawCharacter = entry.character as Record<string, unknown>;
            const character = rosterProjection(rawCharacter) as Record<string, unknown>;
            players.push({
                name: (rawCharacter.name as string) ?? entry.name,
                level: (rawCharacter.level as number) ?? 1,
                village: (rawCharacter.village as string) ?? '',
                specialty: (rawCharacter.specialty as string) ?? '',
                online: true,
                character,
                // Presence is client-originated and omits authoritative Patreon
                // state. Fail closed until a persisted save exists.
                eligiblePets: [],
                unrankedRoster: true,
                currentSector: normalizeSector(entry.sector, 40),
                lastSeenAt: entry.lastSeenAt ?? 0,
            });
        }

        players.sort((a, b) => {
            if (a.online !== b.online) return a.online ? -1 : 1;
            return a.name.localeCompare(b.name);
        });

        // Once per BUILD, never per request: the early-rebuild gap in
        // roster-hint.ts is measured from here, and a cached read is not a build.
        noteRosterBuilt(rosterRevision(players).rev);
        return players;
    });
    return players;
}

// A login or logout rebuilds the roster a few seconds later (roster-hint.ts).
setRosterRebuild(() => { invalidateProcCache(FULL_ROSTER_CACHE_KEY); return loadFullRoster(); });

export default async function handler(req: VercelRequest, res: VercelResponse) {
    cors(res, req);
    if (req.method === 'OPTIONS') return res.status(200).end();
    if (req.method !== 'GET') return res.status(405).end();

    // Intentionally unauthenticated — StartScreen renders the public
    // leaderboard pre-login. The security boundary for this endpoint is
    // `rosterProjection` below, NOT an auth gate: only the fields in
    // ROSTER_PUBLIC_CHAR_FIELDS go out, and pet entries get their own
    // PET_PUBLIC_FIELDS whitelist.

    try {
        if (req.query.sector !== undefined) {
            const sector = Number(req.query.sector);
            if (typeof req.query.sector !== 'string' || (!isWildSector(sector) && sector !== 99))
                return res.status(400).json({ error: 'Invalid sector.' });
            res.setHeader('Cache-Control', 'no-store');
            return res.status(200).json({ sector, sleepers: await sectorSleepers(sector) });
        }
        if (req.query.leaderboards === '1') {
            // Live presence comes from the in-memory store (no DB scan).
            const players = await compactLeaderboardRoster(new Set(onlineStore.list().map(p => p.name)));
            res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=10');
            return res.status(200).json({ players });
        }

        const cachedPlayers = await loadFullRoster();

        // Two caches sit in front of this: the 60s process cache above (which owns the
        // expensive all-save projection AND bakes in the online flags) and the shared
        // edge cache here.
        //
        // The edge TTL was 1s, chosen so the two wouldn't "stack" to two minutes of
        // staleness. The cost of that choice was that essentially every client poll
        // reached the origin — 150+ players polling once a minute, each forcing a
        // re-serialise and re-gzip of the whole roster on a single-threaded process.
        //
        // 30s is the compromise: worst-case staleness is 90s instead of 120s, while the
        // edge now absorbs most polls. This response is a player DIRECTORY (names,
        // levels, villages, an online dot) — live sector positions come from the
        // presence socket, not from here — so tens of seconds of staleness is not
        // player-visible. `stale-while-revalidate` keeps the edge serving instantly
        // while it refreshes in the background.
        res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=30');
        // `?since=<rev>`: only the rows changed since that build. Without one, the
        // players active in the last week unless `?all=1` (api/player/_roster-delta.ts).
        // A hinted poll adds `&to=<rev>` only to miss an edge copy cached before that build.
        return res.status(200).json(rosterReply(cachedPlayers, req.query.since, { all: req.query.all === '1' }));
    } catch (err) {
        console.error('[roster]', err);
        return res.status(500).json({ error: 'Internal server error.' });
    }
}
