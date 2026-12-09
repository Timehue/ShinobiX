/*
 * Server-side registry of every EARNABLE title (docs/legacy-system-plan.md §11).
 *
 * customTitle is a client-writable save field, so "is this an earned title the
 * player actually owns?" must be answerable server-side: the save sanitizer
 * allows an earned-looking title only when it appears BOTH here (a real title
 * the game grants) AND in a server-trusted ownership source (character.legacy
 * .titles, which the sanitizer itself protects, or earnedTitles for
 * achievement titles — bounded client trust, same as achievements themselves).
 *
 * Achievement titles are MIRRORED from shinobij.client/src/constants/
 * achievements.ts TITLE_ACHIEVEMENT_IDS — the drift test in
 * _text-moderation-titles.test.ts counts them so a new client title without a
 * registry entry fails npm test.
 */
import { LEGACY_DEFS } from './_legacy-defs.js';
import { ERA_DEFS } from './_era-defs.js';
import { ERA_CHAPTERS } from '../shared/era-chapters.js';
import { SUNSCAR_TITLES } from '../shared/sunscar/prestige.js';
import { ALL_QUEST_LINE_TITLES } from '../shared/quest-line-titles.js';
import { COAST_WARLORD_TITLES } from '../shared/coast-warlord-trials.js';
import { provenTitleFor, mythicTitleFor } from './_legacy-core.js';
import { PLAY_GAMES_REWARD_TITLES } from '../shared/play-games-rewards.js';

/** Every legacy title plus its Stage-4/5 prestige variants ("Proven X",
 *  "Eternal X") — all server-credited, granted only by the trial endpoint. */
const ALL_LEGACY_TITLES: readonly string[] = LEGACY_DEFS.flatMap((d) => [
    d.title, provenTitleFor(d.title), mythicTitleFor(d.title),
]);

/** Wearable achievement titles (client constants/achievements.ts mirror). */
export const ACHIEVEMENT_TITLES: readonly string[] = [
    'Centenarian',          // level-100
    'Slayer of Thousands',  // pve-2500
    'Warlord',              // pvp-250
    'Crimson Sovereign',    // pvp-1000
    'Tempered Steel',       // ranked-1800
    'Apex Predator',        // ranked-2200
    'Season Champion',      // ranked-season-champ
    'Mission Master',       // mission-1000
    'World Walker',         // explore-5000
    'Ryo Tycoon',           // ryo-5m
    'Sealed Legend',        // honor-500
    'Fate Weaver',          // fate-2500
    'Eternal Aura',         // aura-300
    'Village Scourge',      // raid-250
    'Arena Champion',       // tournament-3
    'Tower Survivor',       // tower-25
    'Spire Ascendant',      // spire-5
    'Spire Conqueror',      // spire-10
    'Spire Vanquisher',     // spire-15
    'Spire Immortal',       // spire-20
    'Beast Tamer',          // pet-100
    'Clan Founder',         // clan-founder
    'Encyclopedia',         // secret-bestiary-200
    'Polyelementalist',     // secret-elements-3
    'Weekly Reaper',        // secret-weekly-bosses-5
    'War Veteran',          // secret-war-vet-50
    'Chakra Beast Warden',  // secret-hunter-5 (max Hunter Rank)
    'Living Chronicle',     // story-chapter-9
    'Myth Made Flesh',      // legacy-stage-5
    'Master of the Calling',// profession-rank-10
    'Gatebound',            // hollow-clear-50
    'Apex Handler',         // pet-ranked-1800
    'Duel Archivist',       // chronicle-win-100
    'Named in Steel',       // named-forge-first
    'Pillar of the Clan',   // clan-lifetime-10000
    'Living Banner',        // war-mvp-10
    'Colosseum Legend',     // tournament-10
    'Ranked Dynasty',       // ranked-season-3
    'Shinobi Journey',      // achievements-100
    'Living Legend',        // achievements-125
];

/** Village-story liberator titles (keyed by lowercased village name) —
 *  granted server-side by api/village/kage.ts on a VERIFIED finale unlock
 *  (level >= 100 && storyProgress >= 9, checked against the real save) and
 *  stored in the serverTitles vault. Mirrors the client display map
 *  kageLiberatorTitles in shinobij.client/src/data/storylines.ts. */
export const KAGE_LIBERATOR_TITLES: Readonly<Record<string, string>> = {
    'stormveil village': 'Stormbreaker',
    'ashen leaf village': 'Root Liberator',
    'frostfang village': 'Oathbreaker',
    'moonshadow village': 'Moon Unmasked',
};

/** The First Pact's completion titles — server-credited by
 *  api/first-pact/state.ts against the STORED progress once the crossing (or,
 *  on the Six Shrines, the journey) closes, and kept in the serverTitles vault. `Pactbound` is the
 *  crossing itself; the three vow titles record which answer the player gave
 *  the Court, so a second run through a different vow earns a different one;
 *  `The Withheld` is the run that also answered every district writ and kept
 *  Vale Stable on the ledger; on the Six Shrines journey it is a closed
 *  journey with every road note and a spur fight won on every road.
 *  `Court Overruled` is the postgame: one full
 *  Standing Court challenge won after the crossing. */
export const FIRST_PACT_TITLES: Readonly<Record<string, string>> = {
    complete: 'Pactbound',
    'open-road': 'Road Unclosed',
    'shared-reason': 'Reason Kept',
    'kept-future': 'Future Unedited',
    thorough: 'The Withheld',
    standing: 'Court Overruled',
    // Postgame (2026-10-26): Orin's Stable Exhibition and the Court Replays.
    exhibition: 'Stable Champion',
    unbent: 'Unbent',
    'iron-docket': 'Iron Docket',
};

/** Echoes of War's completion title — server-credited by
 *  card-clash/echoes-witness when the fourth age's witness record is sealed,
 *  into the serverTitles vault. No currency rides with it. */
export const ECHOES_TITLES: Readonly<Record<string, string>> = {
    chapterOne: 'Chronicler of the Sunken Court',
};

/** Keeper's Path's first full run -- server-credited by card-clash/ai-move in
 *  the same write as the run's last settlement. */
export const KEEPER_PATH_TITLE = 'Pathbreaker';

/** Every title the game can grant, lowercased for comparisons. */
export const KNOWN_EARNED_TITLES: ReadonlySet<string> = new Set([
    ...ACHIEVEMENT_TITLES,
    ...ALL_LEGACY_TITLES,
    ...ERA_DEFS.flatMap((e) => (e.trigger ? [e.trigger.title] : [])),
    ...ERA_CHAPTERS.map(chapter => chapter.rewardTitle),
    ...Object.values(KAGE_LIBERATOR_TITLES),
    ...Object.values(FIRST_PACT_TITLES),
    ...Object.values(ECHOES_TITLES),
    KEEPER_PATH_TITLE,
    ...SUNSCAR_TITLES,
    ...PLAY_GAMES_REWARD_TITLES,
    ...ALL_QUEST_LINE_TITLES,
    ...COAST_WARLORD_TITLES,
].map((t) => t.toLowerCase()));

/**
 * Quest-line titles and the Warlord trials' titles (api/coast/_warlord.ts),
 * lowercased. Server-credited: see isServerCreditedTitle.
 */
const QUEST_LINE_TITLE_SET: ReadonlySet<string> = new Set([...ALL_QUEST_LINE_TITLES, ...COAST_WARLORD_TITLES].map((t) => t.toLowerCase()));

/**
 * LEGACY titles demand the STRICT ownership source: stored
 * character.legacy.titles, which only the trial endpoint writes and the save
 * sanitizer re-injects. earnedTitles is client-writable (achievements are
 * client-trusted by long-standing precedent), so accepting it for legacy
 * titles would let a tampered save wear "Moonlit Ghost" without the trial —
 * exactly the impersonation the handoff forbids.
 */
export const LEGACY_ONLY_TITLES: ReadonlySet<string> = new Set(
    ALL_LEGACY_TITLES.map((t) => t.toLowerCase()),
);

/** Era trigger titles ("Herald of the Mythic Age") are server-credited
 *  once-ever rewards — like legacy titles they must NOT be verifiable against
 *  the client-writable earnedTitles. They live in the server-owned title vault
 *  (character.serverTitles), which the save sanitizer re-injects. */
export const ERA_TRIGGER_TITLES: ReadonlySet<string> = new Set(
    ERA_DEFS.flatMap((e) => (e.trigger ? [e.trigger.title.toLowerCase()] : [])),
);

/** Normalize a title for comparison: collapse internal whitespace + lowercase
 *  so "Moonlit  Ghost" can't wear a pixel-identical unowned title. */
export function normalizeTitleKey(text: string): string {
    return text.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Title-cosmetic allowlists (canonical server copy — mirror of the client's
 *  TITLE_STYLES/TITLE_ICONS in shinobij.client/src/lib/legacy.ts). Used by the
 *  save sanitizer AND the presence slimmer so a hostile client can neither
 *  persist nor broadcast an off-list value. '' = the free default. */
export const TITLE_STYLE_IDS: ReadonlySet<string> = new Set([
    '', 'ember', 'frost', 'verdant', 'shadow', 'royal', 'crimson',
]);
export const TITLE_ICON_SET: ReadonlySet<string> = new Set([
    '', '⚔️', '🌙', '🔥', '❄️', '🍃', '👑', '🐺', '⭐',
]);

export function isKnownEarnedTitle(text: string): boolean {
    return KNOWN_EARNED_TITLES.has(normalizeTitleKey(text));
}

/** Liberator titles, lowercased — like era titles they live in the
 *  server-owned serverTitles vault and demand the strict ownership source. */
const LIBERATOR_TITLE_SET: ReadonlySet<string> = new Set(
    Object.values(KAGE_LIBERATOR_TITLES).map((t) => t.toLowerCase()),
);

/** First Pact and Echoes of War titles, lowercased. Like era and liberator titles they are only
 *  ever written into the server-owned vault, so a tampered save cannot wear
 *  one by listing it in the client-writable earnedTitles. */
const FIRST_PACT_TITLE_SET: ReadonlySet<string> = new Set(
    [...Object.values(FIRST_PACT_TITLES), ...Object.values(ECHOES_TITLES), KEEPER_PATH_TITLE].map((t) => t.toLowerCase()),
);
const PLAY_GAMES_REWARD_TITLE_SET: ReadonlySet<string> = new Set(
    PLAY_GAMES_REWARD_TITLES.map((title) => title.toLowerCase()),
);

/** Server-credited titles that require the strict (server-owned) ownership
 *  source rather than client-writable earnedTitles. */
export function isServerCreditedTitle(text: string): boolean {
    const key = normalizeTitleKey(text);
    return LEGACY_ONLY_TITLES.has(key) || ERA_TRIGGER_TITLES.has(key)
        || ERA_CHAPTERS.some(chapter => chapter.rewardTitle.toLowerCase() === key)
        || LIBERATOR_TITLE_SET.has(key) || FIRST_PACT_TITLE_SET.has(key)
        || PLAY_GAMES_REWARD_TITLE_SET.has(key)
        || QUEST_LINE_TITLE_SET.has(key)
        || SUNSCAR_TITLES.some(title => title.toLowerCase() === key);
}

export function isLegacyOnlyTitle(text: string): boolean {
    return LEGACY_ONLY_TITLES.has(normalizeTitleKey(text));
}

// ─── Custom-title review log ────────────────────────────────────────────────
// Every NEW free-text title a save adopts is recorded here (newest-first ring,
// capped) so admins can review + revoke after the fact — the filter-first
// moderation model from docs/legacy-system-plan.md §11.4. Best-effort.

export type CustomTitleLogEntry = { ts: number; player: string; title: string };

export const CUSTOM_TITLE_LOG_KEY = 'titles:custom-log';
const CUSTOM_TITLE_LOG_CAP = 200;

export async function appendCustomTitleLog(player: string, title: string): Promise<void> {
    try {
        const { kv } = await import('./_storage.js');
        const { withKvLock } = await import('./_lock.js');
        await withKvLock(CUSTOM_TITLE_LOG_KEY, async () => {
            const list = (await kv.get<CustomTitleLogEntry[]>(CUSTOM_TITLE_LOG_KEY)) ?? [];
            const arr = Array.isArray(list) ? list : [];
            // Collapse repeat saves of the same title by the same player.
            if (arr[0]?.player === player && arr[0]?.title === title) return;
            await kv.set(CUSTOM_TITLE_LOG_KEY, [{ ts: Date.now(), player, title }, ...arr].slice(0, CUSTOM_TITLE_LOG_CAP));
        });
    } catch (err) {
        console.error('[titles] custom-log append failed:', err instanceof Error ? err.message : err);
    }
}
