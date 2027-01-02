import { test } from "node:test";
import assert from "node:assert/strict";
import {
    DAILY_HUNT_LIMIT,
    DAILY_MISSION_LIMIT,
    STARTING_STAT_POINTS,
} from "../constants/game";
import {
    ROOKIE_STAT_PEAK_MULTIPLIER,
    ROOKIE_TAPER_END_LEVEL,
    TRAINING_TIERS,
} from "../lib/training-config";
import { BATTLE_FLOOR_FEE, BATTLE_FREE_FLOORS } from "../../../api/towers/_entry-fee";
import {
    CHRONICLE_CARD_CATALOG,
    CHRONICLE_ELEMENT_BATTLE_BONUS,
    CHRONICLE_FOUNDING_FORMAT,
    MAIN_DECK_SIZE,
    OPENING_HAND_SIZE,
    STARTING_LIFE_POINTS,
} from "../../../shared/chronicle-duel";
import { HOLLOW_GATE_DEPTH } from "../../../shared/hollow-gate-contract";
import { NAMED_FORGE_FATE_SHARD_COST } from "../../../shared/named-forge-economy";
import { BLOODLINE_FORGE_COSTS } from "../../../shared/bloodline-forge-costs";
import {
    SHOWDOWN_BENCH_SIZE,
    SHOWDOWN_TURN_CAP,
} from "../../../shared/pet-showdown-contract";
import { MAX_WILD_SECTOR } from "../../../shared/sector-geo";
import { FIRST_PACT_MIN_LEVEL } from "../../../shared/first-pact-contract";
import { HUSH_RAID_MIN_LEVEL, STRONGHOLD_MIN_LEVEL } from "../../../shared/sector-stronghold";
import { LOADOUT_CAP_BASE, LOADOUT_CAP_SUB, PET_CAP_BASE, PET_CAP_SUB } from "../lib/entitlements";
import { PET_TUTORIAL_LESSONS } from "../lib/pet-tutorial";
import { GUIDE_CATEGORIES, GUIDES } from "./guides";
import { BANDIT_TOLL_RYO } from "../../../shared/road-toll";
import { CARD_CHRONICLE_POINTS_DEFAULTS } from "../../../shared/card-chronicle-points";
import { DAILY_SECTOR_EXPLORE_LIMIT, DAILY_RESOURCE_ATTEMPT_LIMIT, RESOURCE_SUCCESS_XP, RESOURCE_FAILURE_XP } from "../../../shared/resource-gathering";
import { NPC_PEACE_MIN_LEAD } from "../../../shared/village-war-campaign";

function textForGuide(id: string): string {
    const guide = GUIDES.find((candidate) => candidate.id === id);
    assert.ok(guide, `missing guide ${id}`);
    const parts = [guide.title, guide.tagline, guide.blurb, guide.audience, ...guide.quickTake];

    for (const section of guide.sections) {
        parts.push(section.heading);
        for (const block of section.blocks) {
            switch (block.type) {
                case "p":
                case "h":
                    parts.push(block.text);
                    break;
                case "list":
                    parts.push(...block.items);
                    break;
                case "table":
                    parts.push(block.caption, ...block.head, ...block.rows.flat());
                    break;
                case "callout":
                    parts.push(block.label, block.text);
                    break;
                case "figure":
                    parts.push(block.alt, block.caption);
                    break;
            }
        }
    }

    return parts.join(" ");
}

function numberText(value: number): string {
    return ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"][value]
        ?? value.toLocaleString("en-US");
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

test("guide catalog has stable unique ids and complete editorial metadata", () => {
    assert.ok(GUIDES.length >= 10, "the field archive should cover the major live systems");
    assert.equal(new Set(GUIDES.map((guide) => guide.id)).size, GUIDES.length, "guide ids must be unique");
    assert.equal(GUIDES.filter((guide) => guide.featured).length, 1, "exactly one guide should lead the archive");

    for (const guide of GUIDES) {
        assert.ok(GUIDE_CATEGORIES.includes(guide.category), `${guide.id} has an unknown category`);
        assert.match(guide.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
        assert.ok(guide.title.length >= 8);
        assert.ok(guide.tagline.length >= 24);
        assert.ok(guide.blurb.length >= 32);
        assert.ok(guide.hero.length > 0);
        assert.ok(guide.heroAlt.length >= 20);
        assert.ok(guide.readMinutes >= 3);
        assert.match(guide.reviewedAt, /^[A-Z][a-z]+ 20\d{2}$/);
        assert.equal(guide.quickTake.length, 3);
        assert.ok(guide.sections.length >= 4);

        const sectionIds = guide.sections.map((section) => section.id);
        assert.equal(new Set(sectionIds).size, sectionIds.length, `${guide.id} section ids must be unique`);
        for (const section of guide.sections) {
            assert.match(section.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
            assert.ok(section.heading.length >= 8);
            assert.ok(section.blocks.length > 0);
            for (const block of section.blocks) {
                if (block.type === "table") {
                    assert.ok(block.caption.length >= 8);
                    assert.ok(block.head.length >= 2);
                    for (const row of block.rows) {
                        assert.equal(row.length, block.head.length, `${guide.id}/${section.id} table row width drifted`);
                    }
                }
                if (block.type === "figure") {
                    assert.ok(block.src.length > 0);
                    assert.ok(block.alt.length >= 20);
                    assert.ok(block.caption.length >= 20);
                }
            }
        }
    }
});

test("guide relationships resolve and every category is represented", () => {
    const ids = new Set(GUIDES.map((guide) => guide.id));
    for (const category of GUIDE_CATEGORIES) {
        assert.ok(GUIDES.some((guide) => guide.category === category), `${category} has no guide`);
    }
    for (const guide of GUIDES) {
        assert.equal(new Set(guide.relatedGuideIds).size, guide.relatedGuideIds.length);
        for (const relatedId of guide.relatedGuideIds) {
            assert.notEqual(relatedId, guide.id);
            assert.ok(ids.has(relatedId), `${guide.id} links to missing guide ${relatedId}`);
        }
    }
});

test("player guides exclude retired routes, implementation notes, and exploration spoilers", () => {
    const copy = GUIDES.map((guide) => textForGuide(guide.id)).join(" ");

    assert.doesNotMatch(copy, /server[- ]sealed|server[- ]resolved|claim seal|compatibility path/i);
    assert.doesNotMatch(copy, /client[- ]authoritative|server[- ]authoritative|live code|API endpoint|implementation detail/i);
    assert.doesNotMatch(copy, /retired Tile Seal|old auto-battle|old guide|anti-abuse|anti-cheat/i);
    assert.doesNotMatch(copy, /25\s*[×x]\s*17|hidden chambers?/i);
});

test("guide copy does not use em dashes", () => {
    const copy = JSON.stringify([GUIDES, PET_TUTORIAL_LESSONS]);

    assert.doesNotMatch(copy, /\u2014/, "guide copy must not use em dashes");
});

test("group guides point players to matchmaking and named invitations", () => {
    const copy = GUIDES.map((guide) => textForGuide(guide.id)).join(" ");
    assert.doesNotMatch(copy, /\b(?:lobby|party|room|invite|join|relay) (?:join )?codes?\b/i);
    assert.match(textForGuide("clans-and-war"), /Find 2v2 match.*clanmate/i);
    assert.match(textForGuide("companions"), /sparring[^.]*invite your opponent by name/i);
    assert.match(textForGuide("endgame"), /seal relay[^.]*invites the others by name/i);
});

test("high-drift guide numbers stay aligned with current game constants", () => {
    const firstHour = textForGuide("first-hour");
    const progression = textForGuide("progression");
    const world = textForGuide("world");
    const economy = textForGuide("professions-economy");
    const builds = textForGuide("builds");
    const companions = textForGuide("companions");
    const chronicle = textForGuide("chronicle-showdown");
    const endgame = textForGuide("endgame");

    assert.match(firstHour, new RegExp(`${STARTING_STAT_POINTS.toLocaleString("en-US")} starting stat points`, "i"));
    assert.match(progression, new RegExp(`up to ${DAILY_MISSION_LIMIT.toLocaleString("en-US")} missions`, "i"));
    assert.match(
        progression,
        new RegExp(`begin with ${DAILY_HUNT_LIMIT.toLocaleString("en-US")} hunts per day.*up to ${(DAILY_HUNT_LIMIT + 5).toLocaleString("en-US")}`, "i"),
    );
    assert.match(progression, new RegExp(`${numberText(ROOKIE_STAT_PEAK_MULTIPLIER)} times.*level ${ROOKIE_TAPER_END_LEVEL}`, "i"));
    for (const tier of TRAINING_TIERS) {
        const gain = Math.round(tier.ratePerHour * (tier.ms / (60 * 60 * 1000)));
        assert.match(
            progression,
            new RegExp(`${escapeRegExp(tier.label)}\\s+\\+${gain}\\s+${tier.staminaCost}`, "i"),
        );
    }

    assert.match(world, new RegExp(`${MAX_WILD_SECTOR} ordinary sectors`, "i"));
    assert.match(world, new RegExp(`Each UTC day you get ${DAILY_SECTOR_EXPLORE_LIMIT} explores and ${DAILY_RESOURCE_ATTEMPT_LIMIT} attempts each at Mining, Fishing, Harvesting and Woodcutting`, "i"));
    assert.match(world, /Explore, Fishing, Mining, Harvesting and Woodcutting draw from the sector's shared daily pool/i);
    assert.match(economy, new RegExp(`success awards ${RESOURCE_SUCCESS_XP} skill XP`, "i"));
    assert.match(economy, new RegExp(`completed failure awards ${RESOURCE_FAILURE_XP} XP`, "i"));
    assert.match(economy, new RegExp(`Mining, Fishing, Harvesting and Woodcutting each have a separate daily allowance of ${DAILY_RESOURCE_ATTEMPT_LIMIT} attempts`, "i"));
    assert.match(economy, new RegExp(`in addition to ${DAILY_SECTOR_EXPLORE_LIMIT} explores`, "i"));
    assert.doesNotMatch(`${world} ${economy}`, /share 100(?: total)? actions|100 actions per UTC day across Explore/i);
    assert.match(world, new RegExp(`Road bandits offer Fight or Pay ${BANDIT_TOLL_RYO} ryo`, "i"));
    assert.match(world, /Paying uses carried ryo and costs no HP/);
    assert.match(world, /Other hostile road encounters offer Fight or Flee/);
    assert.match(textForGuide("clans-and-war"), /20 seconds to join.*[Ff]ight alone.*boss and guards keep their full strength/);
    assert.match(endgame, new RegExp(`${numberText(HOLLOW_GATE_DEPTH)}-floor`, "i"));
    assert.match(
        endgame,
        new RegExp(`first ${numberText(BATTLE_FREE_FLOORS)} entries into uncleared floors.*${BATTLE_FLOOR_FEE.toLocaleString("en-US")} ryo`, "i"),
    );

    assert.match(chronicle, new RegExp(`exactly ${MAIN_DECK_SIZE} cards`, "i"));
    assert.match(chronicle, new RegExp(`open with ${numberText(OPENING_HAND_SIZE)}`, "i"));
    assert.match(chronicle, new RegExp(`${STARTING_LIFE_POINTS.toLocaleString("en-US")} Health`, "i"));
    assert.match(chronicle, new RegExp(`advantage adds ${CHRONICLE_ELEMENT_BATTLE_BONUS}`, "i"));
    assert.equal(CHRONICLE_FOUNDING_FORMAT.firstPlayerDrawsOnFirstTurn, false, "the guide says the first player skips its draw");
    assert.match(chronicle, /player who takes the first turn skips that turn's draw/i);
    const callCosts = new Set(
        CHRONICLE_CARD_CATALOG.flatMap((card) =>
            card.cardClass === "magic" && card.effect.kind === "callSummon" ? [card.effect.healthCost] : []),
    );
    assert.equal(callCosts.size, 1, "every Call Jutsu should share one Health cost for the guide to name");
    assert.match(chronicle, new RegExp(`Level 8 beast for ${[...callCosts][0]?.toLocaleString("en-US")} Health`, "i"));
    // Card-battle Chronicle Points (api/card-clash/_card-cp.ts dial defaults).
    const points = CARD_CHRONICLE_POINTS_DEFAULTS;
    assert.match(chronicle, new RegExp(`pays ${points.pvpWin} Chronicle Points for a win and ${points.pvpLoss} for a loss`, "i"));
    assert.equal(points.dungeon, points.gate, "the guide names one amount for Dungeon seals and Rift ambushes");
    assert.match(chronicle, new RegExp(`Rift card ambush pays ${points.gate}\\b`, "i"));
    assert.match(chronicle, new RegExp(`Sector War garrison pays ${points.garrison}\\b`, "i"));
    assert.doesNotMatch(chronicle, /Echoes of War supplies the Chronicle Points/i, "Echoes is no longer the only source");

    assert.match(companions, new RegExp(`${numberText(SHOWDOWN_BENCH_SIZE)} reserves`, "i"));
    assert.match(companions, new RegExp(`round ${SHOWDOWN_TURN_CAP}`, "i"));
    assert.match(companions, new RegExp(`carry ${numberText(PET_CAP_BASE)} companions, or ${numberText(PET_CAP_SUB)}`, "i"));

    assert.match(builds, new RegExp(`equip ${LOADOUT_CAP_BASE} jutsu, or ${LOADOUT_CAP_SUB}`, "i"));
    assert.match(builds, new RegExp(`${NAMED_FORGE_FATE_SHARD_COST} Fate Shards`, "i"));
    assert.match(builds, /Named gear accepts Fate Shards only/i);
    // Owner ruling 2026-10-15: the price is paid to roll, and every roll is kept.
    assert.match(builds, /paid when you roll, and every roll is yours to keep/i);
    assert.doesNotMatch(builds, /forge the revealed roll/i);

    assert.match(endgame, new RegExp(`Stronghold exploration opens at character level ${STRONGHOLD_MIN_LEVEL}`, "i"));
    assert.match(endgame, new RegExp(`Anbu treasury raids are a separate level-${HUSH_RAID_MIN_LEVEL} activity`, "i"));
    assert.match(endgame, new RegExp(`The First Pact opens at character level ${FIRST_PACT_MIN_LEVEL}`, "i"));
});

test("the Cinderhold section quotes its peace rule (shared npcAcceptsPeace)", () => {
    assert.match(textForGuide("clans-and-war"), new RegExp(`at least double its score and leads by ${NPC_PEACE_MIN_LEAD} or more`));
});

test("economy guidance distinguishes catalogs, currency transfers, and claimable bank interest", () => {
    const copy = `${textForGuide("builds")} ${textForGuide("professions-economy")}`;

    assert.match(copy, /Shop and Grand Marketplace for catalog purchases/i);
    assert.match(copy, /Direct player transfers send currency, not items/i);
    assert.match(copy, /Bank interest requires banked ryo and at least one Town Hall Bank upgrade/i);
    assert.match(copy, /must be collected manually/i);
});

test("the Awakening Stone forge table quotes the server's bloodline prices", () => {
    const awakening = GUIDES.flatMap((guide) => guide.sections).find((section) => section.heading === "Awakenings and forged Bloodlines");
    assert.ok(awakening, "the awakening section exists");
    const table = awakening.blocks.find((block) => block.type === "table");
    assert.ok(table && table.type === "table", "the forge table exists");
    const row = (rank: string) => table.rows.find((cells) => cells[0] === rank)?.[3];
    assert.equal(row("B"), `${BLOODLINE_FORGE_COSTS["B Rank"].cost} Bone Charms`);
    assert.equal(row("A"), `${BLOODLINE_FORGE_COSTS["A Rank"].cost} Aura Stones`);
    const text = awakening.blocks.filter((block) => block.type === "p").map((block) => block.text).join(" ");
    assert.match(text, /A paid roll always changes your elements/);
});
