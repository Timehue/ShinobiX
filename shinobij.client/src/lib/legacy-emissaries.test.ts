import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { rollEmissarySpawn, emissaryForCategory, EMISSARY_DEFS, EMISSARY_MIN_LEVEL, EMISSARY_WANDERER_PREFIX } from "./legacy-emissaries";
import {loiterPositionAt} from './wanderer-loiter';
import {isWalkableTile,nearestWalkableTile} from '../../../shared/sector-walk-mask';
import {
    EMISSARY_ERRAND_GIVER,
    EMISSARY_MIN_LEVEL as SERVER_EMISSARY_MIN_LEVEL,
    EMISSARY_WANDERER_PREFIX as SERVER_EMISSARY_WANDERER_PREFIX,
    WANDERER_QUESTS,
    validateWandererQuestPick,
} from "../../../api/sector/_wanderer-quest";

const CATEGORY = EMISSARY_DEFS[0].categories[0];
const PUBLIC_LEGACY_CATEGORIES = [
    "ninjutsu", "genjutsu", "taijutsu", "bukijutsu", "pvp", "pve",
    "village", "support", "explorer", "pets", "cards", "war",
] as const;

/** A (player, bucket) pair whose window roll is active, so branch logic is testable. */
function activeWindow(): { name: string; bucket: number } {
    for (let bucket = 9000; bucket < 9400; bucket++) {
        if (rollEmissarySpawn("aki", 60, CATEGORY, bucket)) return { name: "aki", bucket };
    }
    throw new Error("no active emissary window found in the probe range");
}

describe("rollEmissarySpawn", () => {
    it("keeps Ojii off Gen’s stop and his entire loop on walkable ground at his own post", () => {
        assert.equal(rollEmissarySpawn("AuditNinja", 85, null, 82999, 55), null);
        const spawn = rollEmissarySpawn("AuditNinja", 85, null, 82999, 25);
        assert.ok(spawn);
        assert.equal(spawn.def.slug, "mapless-ojii");
        const home = nearestWalkableTile(25, spawn.wanderer.homeTile);
        for (let at = 0; at < 60_000; at += 100) {
            const p = loiterPositionAt(spawn.wanderer.id, home, at, tile => isWalkableTile(25, tile));
            assert.ok(isWalkableTile(25, Math.round(p.col) + 12 * Math.round(p.row)));
        }
    });
    it("has exactly one trial-giver for every player-facing Legacy category", () => {
        for (const category of PUBLIC_LEGACY_CATEGORIES) {
            const serving = EMISSARY_DEFS.filter((definition) => definition.categories.includes(category));
            assert.equal(serving.length, 1, `${category} must resolve to exactly one emissary`);
            assert.equal(emissaryForCategory(category), serving[0]);
        }
    });

    it("respects the level gate and empty names", () => {
        assert.equal(rollEmissarySpawn("", 60, CATEGORY, 9000), null);
        assert.equal(rollEmissarySpawn("aki", EMISSARY_MIN_LEVEL - 1, CATEGORY, 9000), null);
    });

    it("post-acceptance: fixed sector, deterministic, caller-independent", () => {
        const { name, bucket } = activeWindow();
        const a = rollEmissarySpawn(name, 60, CATEGORY, bucket);
        const b = rollEmissarySpawn(name, 60, CATEGORY, bucket, 7);      // currentSector must NOT matter
        const c = rollEmissarySpawn(name, 60, CATEGORY, bucket, 44);
        assert.ok(a && b && c);
        assert.equal(a.sector, b.sector);
        assert.equal(a.sector, c.sector);
        assert.ok(a.sector >= 1 && a.sector <= 64);
        assert.notEqual(a.sector, 54);
        assert.equal(a.def.slug, emissaryForCategory(CATEGORY)!.slug);
        assert.ok(a.wanderer.id.startsWith(EMISSARY_WANDERER_PREFIX));
    });

    it("is a WORLD roll: two players in the same sector/window see the same emissary", () => {
        const { bucket } = activeWindow();
        // Post-acceptance: the category emissary stands in the same sector for everyone.
        const a = rollEmissarySpawn("aki", 60, CATEGORY, bucket);
        const b = rollEmissarySpawn("someone-else", 77, CATEGORY, bucket);
        assert.ok(a && b);
        assert.equal(a.sector, b.sector);
        assert.deepEqual(a.wanderer, b.wanderer);
        // Pre-acceptance: the roaming harbinger's presence in a sector is keyed by
        // (slug, sector, window) — not by who is looking.
        for (let b2 = bucket; b2 < bucket + 40; b2++) {
            for (let sector = 1; sector <= 74; sector++) {
                assert.deepEqual(
                    rollEmissarySpawn("aki", 60, null, b2, sector),
                    rollEmissarySpawn("zed", 99, null, b2, sector),
                    `sector ${sector} / window ${b2}`,
                );
            }
        }
    });

    it("assigns every teacher one consistent post during all their shifts", () => {
        const posts = new Map<string, number>();
        let shifts = 0;
        for (let b = 9000; b < 9400; b++) {
            const onDuty = rollEmissarySpawn("aki", 60, null, b);
            if (onDuty) {
                shifts++;
                const slug = onDuty.def.slug;
                assert.equal(posts.get(slug) ?? onDuty.sector, onDuty.sector);
                posts.set(slug, onDuty.sector);
                assert.notEqual(onDuty.sector, 54);
            }
            for (let sector = 1; sector <= 74; sector++) {
                assert.deepEqual(rollEmissarySpawn("aki", 60, null, b, sector), onDuty?.sector === sector ? onDuty : null);
            }
        }
        assert.ok(shifts > 170 && shifts < 265);
        assert.equal(posts.size, EMISSARY_DEFS.length);
    });
});

describe("emissary errands match the server's pick table (I-13)", () => {
    it("every errand an emissary offers is the one the server accepts from it", () => {
        const offered = EMISSARY_DEFS.flatMap((d) => d.quests.map((q) => ({ slug: d.slug, q })));
        assert.deepEqual(Object.keys(EMISSARY_ERRAND_GIVER).sort(), offered.map(({ q }) => q.id).sort());
        for (const { slug, q } of offered) {
            assert.equal(EMISSARY_ERRAND_GIVER[q.id], slug, q.id);
            assert.equal(WANDERER_QUESTS[q.id]?.metric, q.metric, `${q.id} metric`);
            assert.equal(WANDERER_QUESTS[q.id]?.target, q.target, `${q.id} target`);
            const character = { level: EMISSARY_MIN_LEVEL, starterCardsClaimed: true, pets: [{}] };
            assert.equal(validateWandererQuestPick(q.id, `${EMISSARY_WANDERER_PREFIX}${slug}`, false, character).ok, true, q.id);
        }
        assert.equal(SERVER_EMISSARY_MIN_LEVEL, EMISSARY_MIN_LEVEL);
        assert.equal(SERVER_EMISSARY_WANDERER_PREFIX, EMISSARY_WANDERER_PREFIX);
    });
});
