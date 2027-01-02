import { describe, it } from 'node:test'; import { strict as assert } from 'node:assert'; import { DUNGEON_CLEAR_REWARD, DUNGEON_MIN_RUN_MS, mutateDungeonRun, resolveFreeDungeonMiss } from './_run.js';
import { medallionDrop } from '../_model-medallions.js';
import { keyedSchematicRoll, rollSchematicDrops } from '../_schematic-drops.js';
import { heldUnits } from '../../shared/stacked-materials.js';
import { applyDungeonWardenSettlement, defeatedWardenLevel } from './_ai-fight.js';
import { elementalBossProfile } from './_elemental-bosses.js';
import { parseSchematicItemId } from '../../shared/schematic-roll.js';
import { DUNGEON_ELEMENTS, ELEMENTAL_DUNGEONS } from '../../shared/elemental-dungeons.js';
import { applyDungeonCardTerminal, applyDungeonPetTerminal, dungeonCardMatchId } from './_encounter-proof.js';
describe('dungeon run authority', () => {
    it('binds each element door once, with a wildcard key, without changing proof requirements', () => {
        for (const element of DUNGEON_ELEMENTS) {
            const id = ELEMENTAL_DUNGEONS[element].id;
            const start = mutateDungeonRun({ inventory: ['dungeon-key'], pets: [{ id: 'pet-1' }] }, 'start', '', 'theme12345678', 1, 0, undefined, undefined, id);
            assert.equal(start.ok, true); if (!start.ok) continue;
            const run = start.character.activeDungeonRun as Record<string, unknown>;
            assert.equal(run.presentationEventId, id);
            assert.equal(run.element, element);
            assert.equal(run.spentKeyId, 'dungeon-key');
            const replay = mutateDungeonRun(start.character, 'start', '', 'unused123456', 2, 0, undefined, undefined, 'relic-dungeon-other');
            assert.equal(replay.ok, true);
            if (replay.ok) assert.equal(replay.character, start.character);
            assert.equal(mutateDungeonRun(start.character, 'settle', 'theme12345678', 'unused123456', 999999).ok, false);
        }
        for (const bad of ['/arbitrary-art', 'craft-dungeon-snow', undefined]) {
            const refused = mutateDungeonRun({ inventory: ['dungeon-key'], pets: [{ id: 'pet-1' }] }, 'start', '', 'theme12345678', 1, 0, undefined, undefined, bad);
            assert.equal(refused.ok, false, String(bad));
            if (!refused.ok) assert.equal(refused.reason, 'dungeon-element-required');
        }
        assert.equal(mutateDungeonRun({}, 'start', '', 'theme12345678', 1, 0, undefined, undefined, 'relic-dungeon-water').ok, false);
    });
    it('spends the door\'s own elemental key before a wildcard, and never another element\'s key', () => {
        const bag = { itemStacks: [{ itemId: 'dungeon-key', count: 1 }, { itemId: 'dungeon-key-fire', count: 1 }, { itemId: 'dungeon-key-earth', count: 2 }], pets: [{ id: 'pet-1' }] };
        const fire = mutateDungeonRun(bag, 'start', '', 'firetoken123', 1, 0, undefined, undefined, 'relic-dungeon-fire');
        assert.equal(fire.ok, true); if (!fire.ok) return;
        assert.equal(fire.spentKeyId, 'dungeon-key-fire');
        assert.deepEqual(fire.character.itemStacks, [{ itemId: 'dungeon-key', count: 1 }, { itemId: 'dungeon-key-earth', count: 2 }]);
        const water = mutateDungeonRun({ ...bag, itemStacks: [{ itemId: 'dungeon-key-earth', count: 2 }] }, 'start', '', 'watertoken12', 1, 0, undefined, undefined, 'relic-dungeon-water');
        assert.equal(water.ok, false);
        if (!water.ok) assert.equal(water.reason, 'dungeon-key-required');
    });
    it('spends a whole key when an invalid elemental row precedes the real one', () => {
        const itemId = 'dungeon-key-fire';
        const broken = { itemId, count: 'Infinity' };
        const bag = { itemStacks: [broken, { itemId, count: 2 }], pets: [{ id: 'pet-1' }] };
        const fire = mutateDungeonRun(bag, 'start', '', 'firetoken123', 1, 0, undefined, undefined, 'relic-dungeon-fire');
        assert.ok(fire.ok);
        assert.equal(fire.spentKeyId, itemId);
        assert.deepEqual(fire.character.itemStacks, [{ itemId, count: 1 }]);
        const missing = mutateDungeonRun({ ...bag, itemStacks: [broken] }, 'start', '', 'firetoken456', 1, 0, undefined, undefined, 'relic-dungeon-fire');
        assert.equal(missing.ok, false);
    });
    it('consumes one key and settles once only after every authoritative win proof, guardians first', () => {
        const start = mutateDungeonRun({ name: 'Kiri', inventory: ['dungeon-key'], itemStacks: [], pets: [{ id: 'pet-1' }] }, 'start', '', 'token12345', 1000, 0, undefined, undefined, 'relic-dungeon-water'); assert.equal(start.ok, true); if (!start.ok) return;
        assert.deepEqual(start.character.inventory, []);
        assert.equal(mutateDungeonRun(start.character, 'settle', 'token12345', 'x', 1000 + DUNGEON_MIN_RUN_MS - 1).ok, false);
        const unproved = mutateDungeonRun(start.character, 'settle', 'token12345', 'x', 1000 + DUNGEON_MIN_RUN_MS);
        assert.equal(unproved.ok, false);
        if (!unproved.ok) assert.equal(unproved.reason, 'dungeon-warden-proof-required');

        // An elemental run opens on its Card guardian: no Warden win is needed first.
        const card = applyDungeonCardTerminal({
            character: start.character, dungeonRunToken: 'token12345', matchId: dungeonCardMatchId('Kiri', 'token12345'), outcome: 'player', now: 2000,
        });
        assert.equal(card.ok, true, card.ok ? '' : card.error); if (!card.ok) return;
        const pet = applyDungeonPetTerminal({
            character: card.character, dungeonRunToken: 'token12345', proofId: 'petfightproof123',
            outcome: 'win', petIds: ['pet-1'], now: 3000,
        });
        assert.equal(pet.ok, true, pet.ok ? '' : pet.error); if (!pet.ok) return;
        const missingWarden = mutateDungeonRun(pet.character, 'settle', 'token12345', 'x', 1000 + DUNGEON_MIN_RUN_MS);
        if (!missingWarden.ok) assert.equal(missingWarden.reason, 'dungeon-warden-proof-required');

        // The boss fight's two Holds, then the boss itself.
        const cardHold = applyDungeonCardTerminal({
            character: pet.character, dungeonRunToken: 'token12345', matchId: dungeonCardMatchId('Kiri', 'token12345', 'hold'), outcome: 'player', now: 4000, slot: 'hold',
        });
        assert.equal(cardHold.ok, true, cardHold.ok ? '' : cardHold.error); if (!cardHold.ok) return;
        const proved = applyDungeonWardenSettlement({ character: cardHold.character, dungeonRunToken: 'token12345', opponentId: 'dungeon-warden-50', proofId: 'aifightproof123', outcome: 'win', now: 5000 });
        assert.equal(proved.ok, true); if (!proved.ok) return;
        const missingHold = mutateDungeonRun(proved.character, 'settle', 'token12345', 'x', 1000 + DUNGEON_MIN_RUN_MS);
        assert.equal(missingHold.ok, false);
        if (!missingHold.ok) assert.equal(missingHold.reason, 'dungeon-hold-proof-required');
        const beastHold = applyDungeonPetTerminal({
            character: proved.character, dungeonRunToken: 'token12345', proofId: 'petholdproof1234',
            outcome: 'win', petIds: ['pet-1'], now: 6000, slot: 'hold',
        });
        assert.equal(beastHold.ok, true, beastHold.ok ? '' : beastHold.error); if (!beastHold.ok) return;
        for (const result of [card, pet, cardHold, proved, beastHold]) {
            assert.equal((result.character.activeDungeonRun as Record<string, unknown>).presentationEventId, 'relic-dungeon-water',
                'battle settlements must preserve the scene identity saved at entry');
        }
        const tooShort = mutateDungeonRun(beastHold.character, 'settle', 'token12345', 'x', 1000 + DUNGEON_MIN_RUN_MS - 1);
        assert.equal(tooShort.ok, false);
        if (!tooShort.ok) assert.equal(tooShort.reason, 'dungeon-run-too-short');
        const settled = mutateDungeonRun(beastHold.character, 'settle', 'token12345', 'x', 1000 + DUNGEON_MIN_RUN_MS); assert.equal(settled.ok, true); if (!settled.ok) return;
        // 2026-10 rebalance: Fate Shards 5 → 2; Bone Charms and Aura Stones unchanged.
        assert.deepEqual(DUNGEON_CLEAR_REWARD, { boneCharms: 10, auraStones: 5, fateShards: 2 });
        assert.equal(settled.character.fateShards, 2); assert.equal(settled.character.boneCharms, 10); assert.equal(settled.character.auraStones, 5);
        const bonus = medallionDrop('dungeon', 'token12345');
        assert.deepEqual(settled.character.inventory, ['dungeon-legendary-relic', ...(bonus ? [bonus] : [])]);
        const replay = mutateDungeonRun(settled.character, 'settle', 'token12345', 'x', 999999); assert.equal(replay.ok, true); if (replay.ok) assert.equal(replay.alreadyApplied, true);

        // A single clear can award a loose medallion and a stacked schematic together.
        const token = Array.from({ length: 2000 }, (_, i) => 'bonusclear' + i).find(t =>
            medallionDrop('dungeon', t) && rollSchematicDrops(50, 'boss', keyedSchematicRoll('dungeon:' + t),
                { contentLevel: 50 }).some(id => parseSchematicItemId(id)));
        assert.ok(token);
        const cleared = { ...beastHold.character, level: 50, activeDungeonRun: { ...beastHold.character.activeDungeonRun as object, token } };
        const award = mutateDungeonRun(cleared, 'settle', token, 'unused', 999999);
        assert.ok(award.ok && 'medallionId' in award && award.medallionId);
        assert.equal(award.medallionId, medallionDrop('dungeon', token));
        const schematic = award.schematics?.find(id => parseSchematicItemId(id));
        assert.ok(schematic);
        assert.equal(heldUnits(award.character, schematic), 1);
        const again = mutateDungeonRun(award.character, 'settle', token, 'unused', 999999);
        assert.ok(again.ok && again.alreadyApplied);
        assert.deepEqual(again.character, award.character);
        assert.equal(heldUnits(again.character, schematic), 1);
        assert.equal((again.character.inventory as string[]).filter(id => id === award.medallionId).length, 1);
    });
    it('caps a schematic drop by the level of the boss that was beaten', () => {
        for (const element of DUNGEON_ELEMENTS) for (const level of [50, 75, 100] as const) {
            assert.equal(defeatedWardenLevel({ wardenProfileId: elementalBossProfile({}, element, level).id }), level);
        }
        assert.equal(defeatedWardenLevel({ wardenProfileId: 'dungeon-warden-75' }), 75);
        assert.equal(defeatedWardenLevel(null), undefined);
        const tiersFrom = (level: 50 | 75 | 100) => {
            const tiers = new Set<string>();
            for (let i = 0; i < 400; i++) {
                const token = `captoken${level}x${i}`;
                let character: Record<string, unknown> = { name: 'Kiri', level: 100, inventory: [], itemStacks: [], pets: [{ id: 'pet-1' }], activeDungeonRun: { token, startedAt: 0, entry: 'key', floorVersion: 1 } };
                const step = (out: { ok: boolean; character?: Record<string, unknown>; error?: string }) => { assert.ok(out.ok, out.error ?? 'step refused'); character = out.character!; };
                step(applyDungeonWardenSettlement({ character, dungeonRunToken: token, opponentId: `dungeon-warden-${level}`, proofId: 'aifightproof123', outcome: 'win', now: 1000 }));
                step(applyDungeonCardTerminal({ character, dungeonRunToken: token, matchId: dungeonCardMatchId('Kiri', token), outcome: 'player', now: 2000 }));
                step(applyDungeonPetTerminal({ character, dungeonRunToken: token, proofId: 'petfightproof123', outcome: 'win', petIds: ['pet-1'], now: 3000 }));
                const settled = mutateDungeonRun(character, 'settle', token, 'x', DUNGEON_MIN_RUN_MS + 1);
                assert.ok(settled.ok, settled.ok ? '' : settled.reason);
                for (const id of (settled as { schematics?: string[] }).schematics ?? []) { const got = parseSchematicItemId(id); if (got) tiers.add(got.tier); }
            }
            return [...tiers].sort();
        };
        assert.deepEqual(tiersFrom(50), ['epic']);
        assert.deepEqual(tiersFrom(75), ['legendary']);
        assert.deepEqual(tiersFrom(100), ['legendary', 'mythic']);
    });
    it('preserves redeemed-run replay but does not grandfather an active Warden-only run', () => {
        const redeemed = mutateDungeonRun({
            redeemedDungeonRuns: ['redeemedtoken01'], activeDungeonRun: null, inventory: ['kept-item'],
        }, 'settle', 'redeemedtoken01', 'unusedtoken01', 999999);
        assert.equal(redeemed.ok, true);
        if (redeemed.ok) {
            assert.equal(redeemed.alreadyApplied, true);
            assert.deepEqual(redeemed.character.inventory, ['kept-item']);
        }

        const legacyActive = mutateDungeonRun({
            activeDungeonRun: {
                token: 'legacyactive01', startedAt: 1, combatAuthorityVersion: 1,
                wardenDefeated: true, wardenProofId: 'wardenproof001',
            },
        }, 'settle', 'legacyactive01', 'unusedtoken02', 999999);
        assert.equal(legacyActive.ok, false);
        if (!legacyActive.ok) assert.equal(legacyActive.reason, 'dungeon-card-proof-required');
    });
    it('rejects keyless starts and supports abandon without payout', () => {
        const keyless = mutateDungeonRun({ inventory: [], pets: [{ id: 'pet-1' }] }, 'start', '', 'token12345', 1, 0, undefined, undefined, 'relic-dungeon-wind');
        assert.equal(keyless.ok, false); if (!keyless.ok) assert.equal(keyless.reason, 'dungeon-key-required');
        const start = mutateDungeonRun({ itemStacks: [{ itemId: 'dungeon-key', count: 2 }], pets: [{ id: 'pet-1' }] }, 'start', '', 'token12345', 1, 0, undefined, undefined, 'relic-dungeon-wind'); assert.equal(start.ok, true); if (!start.ok) return;
        const abandoned = mutateDungeonRun(start.character, 'abandon', 'token12345', 'x', 2); assert.equal(abandoned.ok, true); if (abandoned.ok) assert.equal(abandoned.character.activeDungeonRun, null);
    });
    it('refuses a start with no carried pet before the key is spent', () => {
        const character = { inventory: ['dungeon-key'], pets: [] };
        const refused = mutateDungeonRun(character, 'start', '', 'token12345', 1);
        assert.equal(refused.ok, false);
        if (!refused.ok) assert.equal(refused.reason, 'dungeon-pet-required');
        assert.deepEqual(character.inventory, ['dungeon-key'], 'the key stays in the bag');
        const noRoster = mutateDungeonRun({ itemStacks: [{ itemId: 'dungeon-key', count: 1 }] }, 'start', '', 'token12345', 1);
        assert.equal(noRoster.ok, false);
    });
    it('server-rolls one free probe per explored tile and seals a winning probe', () => {
        const base = { level: 50, serverExploreDate: '2026-08-07', serverExploresToday: 0 };
        const miss = mutateDungeonRun(base, 'probe-free', '', 'miss-token', Date.UTC(2026, 7, 7), 0.5, 66, 'dungeonprobe0001');
        assert.equal(miss.ok, true); if (!miss.ok) return;
        assert.equal(miss.found, false);
        assert.equal(miss.character.serverFreeDungeonProbesToday, 1);
        const crossDevice = mutateDungeonRun(miss.character, 'probe-free', '', 'reroll-token', Date.UTC(2026, 7, 7), 0, 1, 'dungeonprobe0002');
        assert.equal(crossDevice.ok, true); if (!crossDevice.ok) return;
        assert.equal(crossDevice.found, false);
        assert.equal(crossDevice.requestId, 'dungeonprobe0001');
        assert.equal(crossDevice.sector, 66);
        const resolved = resolveFreeDungeonMiss(miss.character, 'dungeonprobe0001', Date.UTC(2026, 7, 7) + 1);
        const earned = { ...resolved, serverExploresToday: 1 };
        // elementRoll 0.65 → Earth (owner ruling 2026-12-03: a found dungeon is a random element).
        const hit = mutateDungeonRun(earned, 'probe-free', '', 'free-token', Date.UTC(2026, 7, 7) + 2, 0.01, 61, 'dungeonprobe0002', undefined, 0.65);
        assert.equal(hit.ok, true); if (!hit.ok) return;
        assert.equal(hit.found, true);
        const run = hit.character.activeDungeonRun as Record<string, unknown>;
        assert.equal(run.entry, 'free');
        assert.equal(run.sector, 61);
        assert.equal(run.element, 'Earth');
        assert.equal(run.presentationEventId, 'relic-dungeon-earth');
        // The element is sealed on the receipt, so an exact replay reopens the same dungeon.
        const receipts = hit.character.serverFreeDungeonProbeReceipts as Array<Record<string, unknown>>;
        assert.equal(receipts.at(-1)?.element, 'Earth');
        const replay = mutateDungeonRun({ ...hit.character, activeDungeonRun: null }, 'probe-free', '', 'other-token', Date.UTC(2026, 7, 7) + 3, 0.9, 61, 'dungeonprobe0002', undefined, 0.01);
        assert.equal(replay.ok, true); if (!replay.ok) return;
        assert.equal((replay.character.activeDungeonRun as Record<string, unknown>).element, 'Earth');
    });
    it('rejects invalid World sectors and key-entry recovery as a free probe', () => {
        for (const sector of [0, -1, 75, 99]) { // 75: one past MAX_WILD_SECTOR (Cinderhold ends at 74)
            const out = mutateDungeonRun({ level: 50 }, 'probe-free', '', 'token12345', 1000, 0, sector, `probeinvalid${Math.abs(sector)}`);
            assert.equal(out.ok, false, `sector ${sector}`);
        }
        const conflict = mutateDungeonRun({ level: 50, activeDungeonRun: { token: 'keytoken123', entry: 'key' } }, 'probe-free', '', 'free-token', 1000, 0, 1, 'probeconflict01');
        assert.equal(conflict.ok, false);
        if (!conflict.ok) assert.equal(conflict.reason, 'active-dungeon-conflict');
    });
});
