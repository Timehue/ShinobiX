/**
 * Cross-build-root value parity guards (server ⇄ client).
 *
 * api/ (server tsc) and shinobij.client/ (Vite) are separate build roots.
 * Rules not yet shared are parity-pinned here; shared rules are checked for
 * common ownership alongside their behavioral tests.
 * Companion to api/_combat-formula-parity.test.ts and api/save/_save-clamp-parity.test.ts.
 *
 * Static text analysis only — reads source, imports nothing, opens no DB. Paths
 * resolve from process.cwd() (npm test runs from the repo root), so no import.meta
 * (the cPanel CJS build rejects it).
 */
import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');

const HEAL = read('api', 'player', 'heal.ts');
const PROGRESS = read('api', 'missions', '_progress.ts');
const EVOLUTION = read('api', 'pet', '_evolution.ts');
const EXPEDITION = read('api', 'missions', 'expedition-start.ts');
const PET_EXPEDITION_CONTRACT = read('shared', 'pet-expedition-contract.ts');
const DOCTRINES = read('shinobij.client', 'src', 'lib', 'clan-doctrines.ts');
const PROFESSION = read('shinobij.client', 'src', 'professionLogic.ts');
const PETCONFIG = read('shinobij.client', 'src', 'data', 'pet-config.ts');
const GAME = read('shinobij.client', 'src', 'constants', 'game.ts');
const STATS = read('shinobij.client', 'src', 'lib', 'stats.ts');
const XPENGINE = read('api', '_xp-engine.ts');
const VILLAGE_UP = read('shinobij.client', 'src', 'lib', 'village-upgrades.ts');
const BANK_INT = read('api', '_bank-interest.ts');
const BANK_RULES = read('shared', 'bank-interest.ts');
const BANK_SCREEN = read('shinobij.client', 'src', 'lib', 'use-bank-controller.ts');
const SERVER_ENTITLEMENTS = read('api', '_entitlements.ts');
const CLIENT_ENTITLEMENTS = read('shinobij.client', 'src', 'lib', 'entitlements.ts');
const CLIENT_PET = read('shinobij.client', 'src', 'lib', 'pet.ts');
const CLIENT_APP = read('shinobij.client', 'src', 'App.tsx');
// Save hydration moved out of App.tsx into its own module; the carried-slot
// assertions below follow it there.
const CLIENT_HYDRATION = read('shinobij.client', 'src', 'lib', 'normalize-character.ts');
const PET_POLICY_COPY = [
    read('shinobij.client', 'src', 'screens', 'PetYard.tsx'),
    read('shinobij.client', 'src', 'screens', 'PetArena.tsx'),
    read('shinobij.client', 'src', 'components', 'PetSanctuary.tsx'),
    // PatreonLink.tsx was here until the Patreon rail was removed. The three
    // assertions below are all `doesNotMatch` guards against the retired 3/5
    // pet policy resurfacing in copy, so dropping a deleted source narrows the
    // sweep rather than weakening it.
    read('shinobij.client', 'src', 'data', 'guides.ts'),
].join('\n');

// Extract a (possibly underscore-grouped) number captured by `pattern`.
function numFrom(src: string, pattern: RegExp, label: string): number {
    const m = src.match(pattern);
    assert.ok(m, `${label} not found`);
    return Number(String(m![1]).replace(/_/g, ''));
}

function numArray(src: string, name: string): number[] {
    const m = src.match(new RegExp(name + '\\s*=\\s*\\[([^\\]]*)\\]'));
    assert.ok(m, `array ${name} not found`);
    const nums = m![1].split(',').map(s => Number(s.trim())).filter(n => !Number.isNaN(n));
    assert.ok(nums.length > 0, `array ${name} parsed empty`);
    return nums;
}

function singleNum(src: string, name: string): number {
    // \b end so DOCTRINE_HOSPITAL_DISCOUNT doesn't match DOCTRINE_HOSPITAL_DISCOUNT_PCT.
    const m = src.match(new RegExp(name + '\\s*=\\s*(\\d+)'));
    assert.ok(m, `constant ${name} not found`);
    return Number(m![1]);
}

// Like singleNum but tolerates a TS type annotation (e.g. `NAME: number = 1`).
function annotatedNum(src: string, name: string): number {
    const m = src.match(new RegExp(name + '(?::\\s*\\w+)?\\s*=\\s*(\\d+)'));
    assert.ok(m, `constant ${name} not found`);
    return Number(m![1]);
}

describe('parity: carried-pet entitlements (server ⇄ client)', () => {
    for (const name of ['PET_CAP_BASE', 'PET_CAP_SUB']) {
        it(`${name} matches`, () => {
            assert.equal(singleNum(SERVER_ENTITLEMENTS, name), singleNum(CLIENT_ENTITLEMENTS, name), `${name} drifted — sync both entitlement modules`);
        });
    }

    it('the base carried roster can field a complete Tactical Arena team', () => {
        assert.ok(
            singleNum(CLIENT_ENTITLEMENTS, 'PET_CAP_BASE') >= singleNum(CLIENT_PET, 'TACTICAL_ARENA_PET_REQUIREMENT'),
            'base pet capacity must not lock free players out of Tactical Arena',
        );
    });

    it('the expedition launch burst covers every supporter carried slot', () => {
        assert.match(EXPEDITION, /enforceRateLimit\(req, res, 'expedition-start', PET_CAP_SUB,/);
    });

    it('client hydration preserves every supporter carried slot', () => {
        assert.match(CLIENT_HYDRATION, /pets:\s*\(parsed\.pets \?\? \[\]\)\.map\(normalizePet\)/);
        assert.doesNotMatch(CLIENT_HYDRATION, /pets:\s*\(parsed\.pets \?\? \[\]\)\.slice\(/);
        // The hydration path must not drift back into App: a second copy there
        // would be the one that silently truncates a supporter's roster.
        assert.doesNotMatch(CLIENT_APP, /pets:\s*\(parsed\.pets \?\? \[\]\)\./);
    });

    it('Pet Home and supporter copy never advertises the retired 3/5 policy', () => {
        assert.doesNotMatch(PET_POLICY_COPY, /Base:\s*3 carried[^\n]*Supporter:\s*5/i);
        assert.doesNotMatch(PET_POLICY_COPY, /5 Pet Companions[^\n]*up from 3/i);
        assert.doesNotMatch(PET_POLICY_COPY, /carry 3 battle-ready companions[^\n]*5 for Shinobi Supporters/i);
    });
});

describe('parity: Healer rank perk arrays (_progress.ts ⇄ professionLogic.ts)', () => {
    for (const name of ['HEALER_PER_TARGET_COOLDOWN_SEC', 'HEALER_HEAL_XP_BONUS_PCT']) {
        it(`${name} matches (compared by name, order-independent)`, () => {
            assert.deepEqual(numArray(PROGRESS, name), numArray(PROFESSION, name), `${name} drifted — sync both files`);
        });
    }
});

describe('parity: pet evolution stat deltas (_evolution.ts ⇄ pet-evolutions.ts)', () => {
    // Evolution no longer clamps to per-tier caps (HP/ATK/DEF/SPD are uncapped now —
    // training builds them up to the level-100 ceiling), so the mirrored data is the
    // additive tier-gap deltas. Keep the server + client copies identical.
    const PETEVO = read('shinobij.client', 'src', 'data', 'pet-evolutions.ts');
    function objNums(src: string, name: string): Record<string, number> {
        const m = src.match(new RegExp(name + '[^{]*\\{([^}]*)\\}'));
        assert.ok(m, `object ${name} not found`);
        const out: Record<string, number> = {};
        for (const f of m![1].matchAll(/(\w+):\s*(-?\d+)/g)) out[f[1]] = Number(f[2]);
        return out;
    }
    for (const name of ['RARE_DELTA', 'LEGENDARY_DELTA']) {
        it(`${name} matches`, () => {
            const server = objNums(EVOLUTION, name);
            const client = objNums(PETEVO, name);
            for (const stat of ['hp', 'attack', 'defense', 'speed', 'moveRange']) {
                assert.ok(server[stat] !== undefined, `server ${name}.${stat} not parsed`);
                assert.equal(server[stat], client[stat], `${name}.${stat} drifted — sync both evolution files`);
            }
        });
    }
});

describe('parity: pet expedition routes use the shared contract', () => {
    it('server and client derive scout/forage/ruins durations from one source', () => {
        const routes = [...PET_EXPEDITION_CONTRACT.matchAll(/^\s*(scout|forage|ruins):\s*\{[^}]*?durationMinutes:\s*(\d+)/gm)];
        assert.deepEqual(routes.map((match) => match[1]), ['scout', 'forage', 'ruins']);
        assert.deepEqual(routes.map((match) => Number(match[2])), [45, 120, 240]);
        assert.match(EXPEDITION, /PET_EXPEDITION_ROUTES\[expType\]\.durationMinutes/);
        assert.match(PETCONFIG, /PET_EXPEDITION_ROUTES\[type as PetExpeditionType\]\.durationMinutes\s*\*\s*60_000/);
    });
});

describe('parity: medics doctrine hospital discount (heal.ts ⇄ clan-doctrines.ts)', () => {
    it('server DOCTRINE_HOSPITAL_DISCOUNT_PCT matches client DOCTRINE_HOSPITAL_DISCOUNT', () => {
        assert.equal(
            singleNum(HEAL, 'DOCTRINE_HOSPITAL_DISCOUNT_PCT'),
            singleNum(DOCTRINES, 'DOCTRINE_HOSPITAL_DISCOUNT'),
            'medics hospital discount drifted between heal.ts and clan-doctrines.ts',
        );
    });
});

// Guards the BALANCE-CRITICAL XP/level/stat-budget invariant across the two build
// roots. _xp-engine.test.ts already compares the server port against a hand-copied
// replica; this closes the THIRD side — the real client modules (constants/game.ts
// + lib/stats.ts) — so a client-only drift (re-adding the testing boost, changing
// the curve coefficient, or diverging the budget formula) fails npm test.
describe('parity: XP engine constants + formulas (game.ts + stats.ts ⇄ api/_xp-engine.ts)', () => {
    it('CHARACTER_XP_GAIN_MULTIPLIER matches and stays the real ×1 (testing boost off)', () => {
        const client = annotatedNum(GAME, 'CHARACTER_XP_GAIN_MULTIPLIER');
        const server = annotatedNum(XPENGINE, 'CHARACTER_XP_GAIN_MULTIPLIER');
        assert.equal(client, server, 'XP multiplier drifted between game.ts and _xp-engine.ts');
        assert.equal(client, 1, 'XP multiplier is not 1 — the testing boost must stay off in production');
    });
    for (const name of ['MAX_LEVEL', 'MAX_STAT', 'STARTING_STAT_POINTS']) {
        it(`${name} matches across build roots`, () => {
            assert.equal(singleNum(GAME, name), singleNum(XPENGINE, name), `${name} drifted between game.ts and _xp-engine.ts`);
        });
    }
    it('the retired XP curve stays deleted on BOTH sides (no zombie leveling math)', () => {
        // Character XP is retired (docs/leveling-without-xp-map.md). These pins
        // used to guard the 6·L² curve and the linear stat BUDGET; both are
        // deleted now, so the pin inverts: if either formula reappears, someone
        // is rebuilding XP leveling next to the live earned-points curve.
        for (const [label, src] of [['client lib/stats.ts', STATS], ['server api/_xp-engine.ts', XPENGINE]] as const) {
            assert.ok(!src.includes('Math.round(6 * level * level)'), `${label} resurrected the 6·L² xpNeeded curve`);
            assert.ok(!src.includes('STAT_POINTS_FROM_XP_TO_CAP'), `${label} resurrected the XP→stat-budget formula`);
        }
    });
    it('the stat-derived level curve matches on both sides', () => {
        // A one-sided coefficient or formula change silently forks player level
        // between client display and server authority.
        for (const coefficient of [
            '191.67876990268087',
            '1.1074354304268461',
            '-0.02226330146888855',
            '0.00021623956441357866',
        ]) {
            assert.ok(STATS.includes(coefficient), `client lib/stats.ts lost curve coefficient ${coefficient}`);
            assert.ok(XPENGINE.includes(coefficient), `server api/_xp-engine.ts lost curve coefficient ${coefficient}`);
        }
        const polynomial = 'LEVEL_CURVE_QUARTIC_COEFFICIENT * n * n * n * n';
        assert.ok(STATS.includes(polynomial), 'client earnedForLevel polynomial drifted');
        assert.ok(XPENGINE.includes(polynomial), 'server earnedForLevel polynomial drifted');
    });
});

describe('parity: bank interest rate + cap (village-upgrades.ts + Bank.tsx ⇄ api/_bank-interest.ts)', () => {
    it('both build roots use the shared per-level rate and the same upgrade limit', () => {
        const clientMax = numFrom(VILLAGE_UP, /VILLAGE_UPGRADE_MAX_LEVEL\s*=\s*(\d+)/, 'client upgrade limit');
        const bankMax = numFrom(BANK_RULES, /BANK_INTEREST_MAX_LEVEL\s*=\s*(\d+)/, 'Bank upgrade limit');
        assert.equal(clientMax, bankMax);
        assert.match(VILLAGE_UP, /from ['"]\.\.\/\.\.\/\.\.\/shared\/bank-interest['"]/);
        assert.match(VILLAGE_UP, /key:\s*"bank"[^}]*?perLevel:\s*BANK_INTEREST_PERCENT_PER_LEVEL/);
        assert.match(BANK_INT, /Math\.min\(BANK_INTEREST_MAX_LEVEL,/);
        assert.match(BANK_INT, /return level \* BANK_INTEREST_PERCENT_PER_LEVEL/);
    });
    it('both build roots use the shared interest projection and principal cap', () => {
        assert.equal(numFrom(BANK_RULES, /BANK_INTEREST_PRINCIPAL_CAP\s*=\s*([\d_]+)/, 'shared BANK_INTEREST_PRINCIPAL_CAP'), 20_000_000);
        assert.equal(numFrom(BANK_RULES, /BANK_INTEREST_PAYOUT_CAP\s*=\s*([\d_]+)/, 'shared BANK_INTEREST_PAYOUT_CAP'), 1_000_000);
        assert.match(BANK_INT, /from ['"]\.\.\/shared\/bank-interest\.js['"]/);
        assert.match(BANK_SCREEN, /from ['"]\.\.\/\.\.\/\.\.\/shared\/bank-interest['"]/);
        assert.match(BANK_INT, /const interest = projectedBankInterest\(bankRyo, interestPercent, bankInterestPrincipalCap\(\)\)/);
        assert.match(BANK_SCREEN, /const projectedInterest = projectedBankInterest\(character\.bankRyo, interestPercent\)/);
        assert.doesNotMatch(BANK_INT, /const BANK_INTEREST_PRINCIPAL_CAP\s*=/);
        assert.doesNotMatch(BANK_SCREEN, /const BANK_INTEREST_PRINCIPAL_CAP\s*=/);
    });
});

describe('parity: pet jutsu-power caps (pet-stats.ts petStatCaps ⇄ api/_pet-stat-ceil.ts PET_JUTSU_POWER_CAP)', () => {
    // The client petStatCaps[rarity].jutsuPower is the authoritative cap that
    // capPetStats enforces; the server clamp (snapshotJutsu in pet-ladder/_core.ts)
    // must mirror it exactly, or a tampered pet seals an over-cap jutsu into the
    // deterministic ranked duel that auto-resolves server-side.
    const PETSTATS = read('shinobij.client', 'src', 'data', 'pet-stats.ts');
    const PETCEIL = read('api', '_pet-stat-ceil.ts');
    const RARITIES = ['standard', 'rare', 'legendary', 'mythic'] as const;
    function clientJutsuPower(rarity: string): number {
        // Scope to the petStatCaps block (the post-training CAPS) — NOT
        // balancedPetBaseStats, which also has a jutsuPower field and appears first.
        const capsBlock = PETSTATS.match(/petStatCaps[^=]*=\s*\{([\s\S]*?)\n\};/);
        assert.ok(capsBlock, 'client petStatCaps block not found');
        const m = capsBlock![1].match(new RegExp(rarity + ':\\s*\\{[^}]*jutsuPower:\\s*(\\d+)'));
        assert.ok(m, `client petStatCaps.${rarity}.jutsuPower not found`);
        return Number(m![1]);
    }
    function serverJutsuPower(rarity: string): number {
        const block = PETCEIL.match(/PET_JUTSU_POWER_CAP[^{]*\{([^}]*)\}/);
        assert.ok(block, 'server PET_JUTSU_POWER_CAP block not found');
        const m = block![1].match(new RegExp(rarity + ':\\s*(\\d+)'));
        assert.ok(m, `server PET_JUTSU_POWER_CAP.${rarity} not found`);
        return Number(m![1]);
    }
    for (const rarity of RARITIES) {
        it(`${rarity} jutsu-power cap matches across build roots`, () => {
            assert.equal(
                serverJutsuPower(rarity), clientJutsuPower(rarity),
                `${rarity} jutsuPower cap drifted between pet-stats.ts and _pet-stat-ceil.ts`,
            );
        });
    }
});

describe('parity: Card Hall pack disclosure and live server pools', () => {
    const PACKS = read('api', 'card-clash', '_pack.ts');
    const GALLERY = read('shinobij.client', 'src', 'components', 'ChroniclePackGallery.tsx');
    const CLIENT = read('shinobij.client', 'src', 'lib', 'card-pack.ts');

    it('accepts the same pack types on client and server', () => {
        const serverTypes = PACKS.match(/CARD_PACK_TYPES = \[([^\]]+)\]/)?.[1];
        const clientTypes = CLIENT.match(/export type CardPackType = ([^;]+);/)?.[1];
        assert.ok(serverTypes && clientTypes);
        const quoted = (value: string) => [...value.matchAll(/'([^']+)'/g)].map((match) => match[1]);
        assert.deepEqual(quoted(clientTypes), quoted(serverTypes));
    });

    it('discloses equal per-card odds within the eligible pool', () => {
        assert.match(GALLERY, /Pack odds:/);
        assert.match(GALLERY, /Within each eligible pool, every card is equally likely/i);
        assert.match(GALLERY, /Elemental packs draw only matching-element Monsters/);
        assert.match(GALLERY, /drawn independently from the full eligible pool/);
        assert.match(GALLERY, /duplicates can appear within a pack or across packs regardless of owned copies/);
        assert.match(GALLERY, /There are no weighted tiers or pity timer/);
    });

    it('shows the rarities and element restriction implemented by the server', () => {
        assert.match(PACKS, /const BASIC_PACK:[^\n]*rarities: \['common', 'rare'\]/);
        for (const element of ['Fire', 'Water', 'Earth', 'Wind', 'Lightning']) {
            assert.match(PACKS, new RegExp(`element: '${element}'`));
        }
        assert.match(PACKS, /source\?\.cardClass === 'monster' && source\.element === def\.element/);
        assert.match(PACKS, /epic: \{[^\n]*rarities: \['rare', 'epic'\]/);
        assert.match(PACKS, /legendary: \{[^\n]*rarities: \['legendary'\]/);
        assert.match(GALLERY, /Elite draws a Marketplace Rare or Epic/);
        assert.match(GALLERY, /Legendary is always Legendary/);
        // The three-card premium packs: what the server draws must match the odds text.
        assert.match(PACKS, /'epic-five': \{[^\n]*count: 3, rarities: \['epic'\], pool: 'marketplace'/);
        assert.match(PACKS, /'legendary-five': \{[^\n]*count: 3, rarities: \['legendary'\], pool: 'marketplace'/);
        assert.match(GALLERY, /Epic Trio draws three Marketplace Epics; Legendary Trio draws three Marketplace Legendaries/);
    });

    it('draws uniformly from eligible playable cards', () => {
        assert.match(PACKS, /pickIndex\(pool\.length\)/);
        assert.doesNotMatch(PACKS, /luckBonus|pityCounter|weightedPick/i);
    });

    it('discloses the duplicate conversion and the Mythic-tier Legendary', () => {
        assert.match(GALLERY, /converts instead: Common and Rare cards give 5 Chronicle Points, Epic cards give 1 Fate Shard, and Legendary cards give 3 Fate Shards/);
        assert.match(GALLERY, /The Legendary pool includes one Mythic-tier card, drawn at the same rate as every Legendary/);
        assert.match(PACKS, /common: Object\.freeze\(\{ chroniclePoints: 5, fateShards: 0 \}\)/);
        assert.match(PACKS, /rare: Object\.freeze\(\{ chroniclePoints: 5, fateShards: 0 \}\)/);
        assert.match(PACKS, /epic: Object\.freeze\(\{ chroniclePoints: 0, fateShards: 1 \}\)/);
        assert.match(PACKS, /legendary: Object\.freeze\(\{ chroniclePoints: 0, fateShards: 3 \}\)/);
    });
});

describe('parity: bloodline forge price (B = 100 Bone Charms)', () => {
    const FORGE = read('api', 'bloodlines', '_forge.ts');
    const HUB = read('shinobij.client', 'src', 'screens', 'CentralHub.tsx');

    it('the route and the Awakening Stone both read the shared table', () => {
        assert.match(FORGE, /from '\.\.\/\.\.\/shared\/bloodline-forge-costs\.js'/);
        assert.match(HUB, /from "\.\.\/\.\.\/\.\.\/shared\/bloodline-forge-costs"/);
        assert.match(HUB, /BLOODLINE_FORGE_COSTS\[tier\.rank[^\]]*\]\.cost/);
    });

    it('the screen derives all prices and shortage text from the shared table', () => {
        assert.doesNotMatch(HUB, /awakeningCreateBloodline\(tier\.rank, tier\.materialKey, 100/);
        assert.doesNotMatch(HUB, /100 - balance/);
        assert.doesNotMatch(HUB, /<strong>100 \{tier\.materialName\}/);
    });
});
