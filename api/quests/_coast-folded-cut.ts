/*
 * The Folded Cut I to III: the Black Veil's own series (docs/coast-of-exiles-plan.md
 * section 6, owner rulings 2026-12-06 to 12-08).
 *
 * Kakeya, the Black Veil broker, keeps the Smugglers' Den in the Folded Cut
 * (119). The Watch has put a checkpoint across her road at Reedwatch Rise
 * (118), and its seizure captain, Kagitori, takes what she moves.
 *   I.   A freight load is run past the checkpoint under forged papers.
 *   II.  The Watch's register of searched boats is smuggled out of the
 *        Chronicle Ruin (124), past the copyist who keeps it.
 *   III. Kagitori seizes a load and a runner, and is fought at his own gate
 *        through two Holds.
 *
 * They are quests like the twenty in _catalog.ts and pass every rule those
 * pass: real gathering at coast sites, a tool made from what was gathered, and
 * a final boss whose Hold only that tool breaks. They live in their own table
 * because they are not among the plan's twenty: they have no journal painting
 * of their own (no new art was made for them, so the journal shows their
 * region's), and they pay no stat points, no gear and no badge. The owner's
 * 505 stat-point budget is not raised. They pay ryo on the Quest Book curve,
 * Tide Coins, a title, and Black Veil standing, which is credited from the
 * finished quest by shared/coast-factions.ts (COAST_QUEST_CREDITS) and so
 * counts once whenever it was finished.
 *
 * DRAFT (2026-12-08, not yet seen by the owner): every number below. The
 * weights, Tide Coins, marks, gate levels, fight levels and stat bonuses, and
 * the recipe counts. Each is set to match the series it sits beside
 * (The Uncounted) and is marked where it is set.
 */
import { QUEST_LINE_TITLES } from '../../shared/quest-line-titles.js';
import type { QuestLine, QuestLineFight, QuestLineRecipe } from './_types.js';

/** Kakeya's hideout in the Folded Cut, and the Watch checkpoint she has to get past. */
const SMUGGLERS_DEN = 'brackwater-hideout-119';
const WATCH_CHECKPOINT = 'brackwater-checkpoint-118';
const PITCHWRACK = 'brackwater-harvest-115';
const SOUNDING_POOL = 'brackwater-fish-117';
const KEELROOT_FALL = 'briarwood-harvest-123';
const WITNESS_SHRINE = 'briarwood-counter-122';
const CHRONICLE_RUIN = 'briarwood-counter-124';
const BINDING_THORN = 'briarwood-harvest-125';
const SUNDERED_TETHER = 'briarwood-outcrop-128';
const EMBERGLASS_SEAM = 'whitecrown-outcrop-133';
const PASS_RECORD_HOUSE = 'whitecrown-counter-134';

export const FOLDED_CUT_LINES: Readonly<Record<string, QuestLine>> = {
    // DRAFT: level 80 in Brackwater, as The Uncounted I. Weight 12, 50 Tide Coins, 2 marks.
    'folded-cut-1': {
        id: 'folded-cut-1', series: 'folded-cut', kind: 'quest', world: 'coast', tier: 2,
        title: 'The Folded Cut I', marks: 2, giver: 'veil-gambler',
        gate: { level: 80, quests: ['crossing-war-1'], region: 2 },
        stages: [
            { key: 'den', kind: 'enter', buildingId: SMUGGLERS_DEN, text: 'Hear Kakeya out at the Smugglers’ Den in the Folded Cut.' },
            { key: 'checkpoint', kind: 'enter', buildingId: WATCH_CHECKPOINT, text: 'Watch the inspection at the Watch checkpoint on Reedwatch Rise and learn what the seizure captain looks for.' },
            { key: 'seal', kind: 'drop', fightId: 'checkpoint-guards', itemId: 'quest-garrison-seal', count: 1, text: 'Defeat the checkpoint’s night guard on Reedwatch Rise and lift a Watch seal.' },
            { key: 'pitch', kind: 'gather', itemId: 'quest-pitchwood', count: 4, siteIds: [PITCHWRACK], text: 'Harvest 4 Pitchwood at Pitchwrack Strand for the sealing wax. You need a kama.' },
            { key: 'eel', kind: 'gather', itemId: 'quest-caulk-eel', count: 4, siteIds: [SOUNDING_POOL], text: 'Fish 4 Caulk Eel at the Sounding Pool to pack the load in eel oil. You need a fishing kunai.' },
            { key: 'pack', kind: 'deliver', buildingId: SMUGGLERS_DEN, itemId: 'quest-caulk-eel', count: 4, text: 'Bring Kakeya 4 Caulk Eel to pack the freight.' },
            { key: 'manifest', kind: 'make', buildingId: SMUGGLERS_DEN, recipeId: 'freight-manifest', text: 'Forge the freight papers at the Smugglers’ Den, under the lifted seal.' },
            // The Black Veil's gamble: the bolder way pays a quarter more and is the harder fight,
            // one level and three stat points up, as The Uncounted's slower papers are.
            { key: 'route', kind: 'choice', text: 'Decide how the load goes past the checkpoint.', choice: { prompt: 'How does the load go past Kagitori?', options: [
                { key: 'gate', label: 'Take it straight through the toll bar', blurb: 'He checks every paper twice. Kakeya pays a quarter more.', bonusRyoPct: 25 },
                { key: 'reeds', label: 'Take it round through the reeds at night', blurb: 'Slow and wet. Nobody counts anything in the reeds.' },
            ] } },
            { key: 'captain', kind: 'boss', fightId: 'seizure-inspection', fightByChoice: { stage: 'route', fights: { gate: 'seizure-inspection-gate' } }, text: 'Show the forged papers to break the seizure captain’s Oath Guard.' },
        ],
        rewards: { weight: 12, tideCoins: 50, title: QUEST_LINE_TITLES.foldedCut1 },
    },

    // DRAFT: level 85 in Briarwood, as The Uncounted II. Weight 16, 75 Tide Coins, 3 marks.
    'folded-cut-2': {
        id: 'folded-cut-2', series: 'folded-cut', kind: 'quest', world: 'coast', tier: 3,
        title: 'The Folded Cut II', marks: 3, giver: 'veil-gambler',
        gate: { level: 85, quests: ['folded-cut-1', 'crossing-war-2'], region: 3 },
        stages: [
            { key: 'den', kind: 'enter', buildingId: SMUGGLERS_DEN, text: 'Hear what Kakeya’s buyer wants out of the Chronicle Ruin.' },
            { key: 'ruin', kind: 'enter', buildingId: CHRONICLE_RUIN, text: 'Find the Watch’s register of searched boats in the Chronicle Ruin, and see who keeps it.' },
            { key: 'root', kind: 'gather', itemId: 'quest-keelroot', count: 6, siteIds: [KEELROOT_FALL], text: 'Harvest 6 Keelroot at Keelroot Fall for the bark. You need a kama and harvesting skill 4.' },
            { key: 'links', kind: 'gather', itemId: 'quest-tether-link', count: 2, siteIds: [SUNDERED_TETHER], text: 'Mine 2 Tether Links from the sundered tether for their rust. You need a pickaxe and mining skill 4.' },
            { key: 'ink', kind: 'make', buildingId: WITNESS_SHRINE, recipeId: 'gall-ink', text: 'Boil the bark and the rust into Clouding Ink at the Witness Shrine.' },
            { key: 'path', kind: 'reach', place: { sector: 129 }, text: 'Walk the way out through Runner’s Hollow before you take anything.' },
            // A decision with nothing to carry: neither way pays more or fights harder. Kakeya says which it was.
            { key: 'swap', kind: 'choice', text: 'Decide what you leave on the lectern when the register goes.', choice: { prompt: 'What do you leave in the register’s place?', options: [
                { key: 'copy', label: 'Leave a copy with the last pages changed', blurb: 'The Watch will search the wrong boats all season.' },
                { key: 'empty', label: 'Leave the lectern empty', blurb: 'She will know by morning. So will the Watch.' },
            ] } },
            { key: 'keeper', kind: 'boss', fightId: 'ruin-copyist', text: 'Throw Clouding Ink to break the copyist’s Mirror Hold and carry the register out.' },
        ],
        rewards: { weight: 16, tideCoins: 75, title: QUEST_LINE_TITLES.foldedCut2 },
    },

    // DRAFT: level 90 in Whitecrown, as The Uncounted III. Weight 18, 100 Tide Coins, 3 marks.
    // The plan's two-Hold fight at the checkpoint: his Oath Guard, then the hound he keeps for searching.
    'folded-cut-3': {
        id: 'folded-cut-3', series: 'folded-cut', kind: 'quest', world: 'coast', tier: 3,
        title: 'The Folded Cut III', marks: 3, giver: 'veil-gambler',
        gate: { level: 90, quests: ['folded-cut-2', 'crossing-war-3'], region: 4 },
        stages: [
            { key: 'den', kind: 'enter', buildingId: SMUGGLERS_DEN, text: 'Hear what the seizure captain took from Kakeya at the toll bar.' },
            { key: 'house', kind: 'enter', buildingId: PASS_RECORD_HOUSE, text: 'Find the seizure docket that names the Den at the Pass Record House.' },
            { key: 'seal', kind: 'drop', fightId: 'docket-couriers', itemId: 'quest-garrison-seal', count: 1, text: 'Defeat the couriers carrying the seizure dockets at the Courier’s Cleft and lift a seal.' },
            { key: 'glass', kind: 'gather', itemId: 'quest-emberglass', count: 3, siteIds: [EMBERGLASS_SEAM], text: 'Mine 3 Emberglass at the Emberglass Seam to cut the writ. You need a pickaxe and mining skill 4.' },
            { key: 'writ', kind: 'make', buildingId: PASS_RECORD_HOUSE, recipeId: 'release-writ', text: 'Cut a release writ at the toll counter of the Pass Record House, under the lifted seal.' },
            { key: 'thorn', kind: 'gather', itemId: 'quest-binding-thorn', count: 6, siteIds: [BINDING_THORN], text: 'Harvest 6 Binding Thorn at Briar Spindle for a snare. You need a kama and harvesting skill 4.' },
            { key: 'links', kind: 'gather', itemId: 'quest-tether-link', count: 2, siteIds: [SUNDERED_TETHER], text: 'Mine 2 Tether Links from the sundered tether. You need a pickaxe and mining skill 4.' },
            { key: 'snare', kind: 'make', buildingId: SUNDERED_TETHER, recipeId: 'pact-cutter-snare', text: 'Tie Pact-Cutter Snares on the old tether post.' },
            { key: 'rise', kind: 'enter', buildingId: WATCH_CHECKPOINT, text: 'Go back to the Watch checkpoint at dusk, while the seized freight is counted.' },
            { key: 'captain', kind: 'boss', fightId: 'seizure-captain', text: 'Break his two Holds in order. Show the writ for the Oath Guard, then throw a snare for the hound’s Beast Bond.' },
        ],
        rewards: { weight: 18, tideCoins: 100, title: QUEST_LINE_TITLES.foldedCut3 },
    },
};

/** Each tool from the region's own sites. DRAFT counts, the same as the recipes they stand beside. */
export const FOLDED_CUT_RECIPES: Readonly<Record<string, QuestLineRecipe>> = {
    // A Watch seal pressed in pitch wax: the same forged order The Uncounted makes, from Brackwater drift.
    'freight-manifest': { id: 'freight-manifest', inputs: [{ itemId: 'quest-garrison-seal', count: 1 }, { itemId: 'quest-pitchwood', count: 4 }], output: { itemId: 'quest-stand-down-order', count: 2 } },
    // Keelroot bark boiled with tether rust: an iron ink, black and lasting, that blots a copy.
    'gall-ink': { id: 'gall-ink', inputs: [{ itemId: 'quest-keelroot', count: 6 }, { itemId: 'quest-tether-link', count: 2 }], output: { itemId: 'quest-clouding-ink', count: 3 } },
    // A release writ is cut, not written, as the passes' own papers are.
    'release-writ': { id: 'release-writ', inputs: [{ itemId: 'quest-garrison-seal', count: 1 }, { itemId: 'quest-emberglass', count: 3 }], output: { itemId: 'quest-stand-down-order', count: 2 } },
};

/**
 * DRAFT levels and stat bonuses, on the scale of the fights they sit beside. The
 * bosses are meant to be hard (owner, 2026-11-20): Kagitori's last fight is
 * at the top of the Quest Book scale, as the Twin Ward is.
 */
export const FOLDED_CUT_FIGHTS: Readonly<Record<string, QuestLineFight>> = {
    'checkpoint-guards': { id: 'checkpoint-guards', castId: 'unmoored-patrol', sector: 118, levelOffset: 0, statBonus: 2, loadoutId: 'bruiser' },
    'seizure-inspection': { id: 'seizure-inspection', castId: 'seizure-captain', sector: 118, levelOffset: 2, statBonus: 5, loadoutId: 'defender', hold: { breakerItemId: 'quest-stand-down-order', name: 'Oath Guard' } },
    // Straight through the bar: he is on his guard. Same place, same Hold, same tool.
    'seizure-inspection-gate': { id: 'seizure-inspection-gate', castId: 'seizure-captain', sector: 118, levelOffset: 3, statBonus: 8, loadoutId: 'defender', hold: { breakerItemId: 'quest-stand-down-order', name: 'Oath Guard' } },
    // Kazoe keeps the Watch's register as she keeps the roll, and copies back whatever is thrown at her.
    'ruin-copyist': { id: 'ruin-copyist', castId: 'roll-keeper', sector: 124, levelOffset: 2, statBonus: 6, loadoutId: 'burst', hold: { breakerItemId: 'quest-clouding-ink', name: 'Mirror Hold' } },
    'docket-couriers': { id: 'docket-couriers', castId: 'unmoored-courier', sector: 132, levelOffset: 0, statBonus: 3, loadoutId: 'bruiser' },
    'seizure-captain': { id: 'seizure-captain', castId: 'seizure-captain', sector: 118, levelOffset: 3, statBonus: 8, loadoutId: 'boss',
        hold: { breakerItemId: 'quest-stand-down-order', name: 'Oath Guard', next: [{ breakerItemId: 'quest-pact-cutter-snare', name: 'Beast Bond' }] } },
};
