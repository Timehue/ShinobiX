import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { DUNGEON_ELEMENTS } from '../../shared/elemental-dungeons.js';
import { ELEMENTAL_BOSS_PLANS, elementalBossProfile } from './_elemental-bosses.js';

// Every painting the Elemental Relic Dungeons point at ships in public/
// (scripts/gen-elemental-dungeon-art.mjs). A missing one would draw a hole in
// the floor or a blank boss.
const PUBLIC = path.resolve(process.cwd(), 'shinobij.client/public');
const shipped = (url: string) => existsSync(path.join(PUBLIC, url));

test('every element ships its rooms, sealed copies, passage and key', () => {
    for (const element of DUNGEON_ELEMENTS) {
        const slug = element.toLowerCase();
        for (const room of ['gate', 'card', 'beast', 'side', 'sanctum']) {
            assert.ok(shipped(`underground/relic-${slug}-${room}-v1.webp`), `${slug} ${room}`);
            assert.ok(shipped(`underground/relic-${slug}-${room}-v1-sealed.webp`), `${slug} ${room} sealed`);
        }
        assert.ok(shipped(`underground/relic-${slug}-passage-v1.webp`), `${slug} passage`);
        assert.ok(shipped(`items/dungeon-key-${slug}-v1.webp`), `${slug} key`);
        // DungeonMap.tsx markerPainting and vn-storywide-direction.ts's intro scenes.
        for (const marker of ['card', 'beast', 'ward', 'sanctum']) assert.ok(shipped(`underground/relic-${slug}-marker-${marker}-v1.webp`), `${slug} ${marker} marker`);
        assert.ok(shipped(`scenes/story/cinematic/side-stories/relic-${slug}-intro-v1.webp`), `${slug} intro`);
    }
});

test('every boss and each of its forms has a portrait and a battle sprite', () => {
    for (const element of DUNGEON_ELEMENTS) {
        const profile = elementalBossProfile({}, element, 50) as { avatarImage?: string };
        assert.ok(profile.avatarImage && shipped(profile.avatarImage), `${element} portrait`);
        assert.ok(shipped(`combat-actors/relic/${element.toLowerCase()}-warden-idle.webp`), `${element} sprite`);
        for (const phase of ELEMENTAL_BOSS_PLANS[element].phases) {
            assert.ok(phase.portrait && shipped(phase.portrait), `${phase.id} portrait`);
            assert.ok(phase.sprite && shipped(phase.sprite), `${phase.id} sprite`);
        }
    }
});
