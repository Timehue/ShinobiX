import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import test from 'node:test';
import residents from '../../../shared/cinderhold-world-models.json' with { type: 'json' };
import { advanceSectorStride, playerGaitTilesPerSecond, sectorGaitTilesPerSecond } from '../../../shared/sector-model-motion';
import { PAINTED_NPC_HEIGHT, npcCell, npcIdleBytes, npcIdleUrl, npcRevision, paintedNpcKind, paintedNpcModel } from './painted-npc';
import { peerStandingKind } from './peer-standing-kind';

test('only known NPCs and registered resident outfits get painted world figures', () => {
    for (const id of ['', '__proto__', 'constructor', 'starter-one', 'starter-two', 'cinderhold-unknown'])
        assert.equal(paintedNpcKind(id), undefined);
    assert.equal(paintedNpcKind('merchant'), 'merchant');
    for (const resident of residents) {
        const kind = peerStandingKind(resident.id.toUpperCase(), 'starter-two');
        assert.equal(paintedNpcKind(kind), 'cinderhold-' + resident.id);
        for (const outfit of [resident, ...(resident.previousModels ?? [])]) {
            assert.equal(paintedNpcKind(kind, outfit), kind);
            assert.equal(paintedNpcKind('merchant', outfit), undefined);
            assert.equal(paintedNpcKind('starter-one', outfit), undefined);
            assert.equal(paintedNpcKind(kind, { ...outfit, version: '0'.repeat(64) }), undefined);
            assert.equal(paintedNpcKind(kind, { ...outfit, assetId: '0'.repeat(32) }), undefined);
        }
    }
});

test('both tiers share an idle and address eight distinct steps for every facing and gait', () => {
    for (const id of ['merchant', 'bell-wraith', 'ember-fox', 'raiju-storm-hound', 'hollow-hound', 'riftspawn'] as const) {
        const rest = id === 'merchant' ? 1 : 4;
        const query = id + '.webp?v=' + npcRevision(id);
        assert.equal(npcIdleBytes(id), 5 * rest * 144 * 144 * 4);
        assert.equal(npcIdleUrl(id), '/world-figures/painted/idle/' + query);
        for (const standard of [true, false]) {
            const { banks } = paintedNpcModel(id, false, standard);
            assert.equal(banks.length, 8);
            const motion = '/world-figures/painted/' + (standard ? 'motion-1x/' : 'motion/') + query;
            for (const [view, bank] of banks.entries()) {
                const index = [0, 1, 2, 3, 4, 3, 2, 1][view];
                const reflected = view > 4;
                assert.equal(bank.idle.url, npcIdleUrl(id));
                assert.equal(bank.idle.count, rest);
                if (rest === 4) {
                    const starts = bank.idle.times!;
                    assert.equal(starts.length, rest);
                    assert.equal(starts[0], 0);
                    assert.ok(starts.every((t, i) => (starts[i + 1] ?? bank.idle.period) > t));
                }
                assert.equal(npcCell(bank.idle.firstCell ?? 0, 0, rest, reflected), index * rest);
                for (const gait of ['walk', 'run'] as const) {
                    const clip = bank[gait];
                    assert.equal(clip.url, motion);
                    assert.equal(clip.count, 8);
                    assert.equal(clip.cols, 8);
                    assert.deepEqual(clip.cell, [144, 144]);
                    const start = index * 16 + (gait === 'run' ? 8 : 0);
                    const phases = reflected ? [4, 5, 6, 7, 0, 1, 2, 3] : [0, 1, 2, 3, 4, 5, 6, 7];
                    assert.deepEqual(clip.origins.map((_, phase) => npcCell(clip.firstCell ?? 0, phase, clip.count, reflected)),
                        phases.map(frame => start + frame));
                }
            }
        }
    }
});

test('the road clock changes speed without skipping a step and stops on the planted pose', () => {
    for (const player of [false, true]) {
        const { banks, mapWidth } = paintedNpcModel('cinderhold-sayo', player);
        const rates = player ? playerGaitTilesPerSecond : sectorGaitTilesPerSecond;
        const bank = banks[6];
        for (const gait of ['walk', 'run'] as const) {
            const step = bank[gait].period / 8;
            let state = { page: 'idle', time: 0 };
            for (let frame = 1; frame <= 8; frame++) {
                const next = advanceSectorStride(bank, state, gait, step);
                assert.equal(next.cell, frame % 8);
                assert.ok(Math.abs(next.travel - step * rates[gait] * mapWidth / 12) < 1e-6);
                state = next;
            }
        }
        const walking = advanceSectorStride(bank, { page: 'idle', time: 0 }, 'walk', bank.walk.period * .45);
        const running = advanceSectorStride(bank, walking, 'run', .001);
        assert.equal(running.page, 'run');
        assert.equal(running.cell, walking.cell);
        const stopped = advanceSectorStride(bank, running, null, .01, true);
        assert.equal(stopped.page, 'idle');
        assert.equal(stopped.cell, 0);
        assert.equal(stopped.travel, 0);
    }
});

test('townspeople stand at the height the First Pact map scales them by', async () => {
    const { default: sharp } = await import('sharp');
    for (const id of ['courier', 'mira-volt', 'house-kuroban', 'storm-caller-ryn', 'elder-sova'] as const) {
        const page = new URL('../../public/world-figures/painted/idle/' + id + '.webp', import.meta.url);
        const { data, info } = await sharp(fileURLToPath(page)).ensureAlpha()
            .extract({ left: 0, top: 0, width: 144, height: 144 }).raw().toBuffer({ resolveWithObject: true });
        const crown = Math.floor(data.findIndex((value, i) => i % 4 === 3 && value > 60) / 4 / info.width);
        const { mapWidth, banks } = paintedNpcModel(id, false, true);
        const height = (-banks[0]!.idle!.origins![0]![1] - crown) * 1080 / mapWidth;
        assert.ok(Math.abs(height / PAINTED_NPC_HEIGHT - 1) < .05, id + ' stands ' + height);
    }
});
