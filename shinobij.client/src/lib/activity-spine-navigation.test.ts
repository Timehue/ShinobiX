import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { activityDestination, openActivityDestination, openAvatarBanners, openGoal, readActivitySection } from './activity-spine-navigation';
import { activitySourceKey } from './activity-spine-source';
import { activitySpineRequestPath } from './activity-spine-request';
import type { Character } from '../types/character';
import { ACTIVITY_SCREENS, type ActivitySpineItem } from '../../../shared/activity-spine';

test('every section hint selects the promised existing screen and rejects unknown destinations', () => {
    const data = new Map<string, string>();
    const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: (key: string) => data.get(key), setItem: (key: string, value: string) => data.set(key, value) } });
    try {
        for (const [screen, section, key, value] of [
            ['clan', 'clan-boss', 'clan.initialView', 'boss'], ['clan', 'clan-goals', 'clan.initialView', 'missions'],
            ['profile', 'legacy', 'profile.initialTab', 'legacy'],
            ['profile', 'stats', 'profile.initialTab', 'stats'], ['shinobiTiles', 'card-deck', 'cardHall.initialTab', 'deck'],
            ['shinobiTiles', 'card-play', 'cardHall.initialTab', 'play'], ['centralHub', 'crafter', 'centralHub.initialPanel', 'crafter'],
        ]) {
            const destinations: string[] = [];
            assert.equal(openActivityDestination({ screen, section } as ActivitySpineItem, s => destinations.push(s)), true);
            assert.deepEqual(destinations, [screen]);
            assert.equal(data.get(key), value);
            assert.equal(readActivitySection(key, [value, 'default'], 'default'), value);
            // Reading twice must survive StrictMode's double initializer.
            assert.equal(readActivitySection(key, [value, 'default'], 'default'), value);
        }
        assert.equal(activityDestination('not-a-screen'), null);
        for (const screen of ACTIVITY_SCREENS) assert.equal(activityDestination(screen), screen);
        assert.equal(activityDestination('petColiseum'), 'petColiseum');
        for (const activity of [{ screen: 'unknown' }, { screen: 'missions', section: 'legacy' },
            // A section only its own destination understands is refused rather
            // than navigating somewhere that cannot honour it.
            { screen: 'profile', section: 'clan-goals' }, { screen: 'clan', section: 'stats' }, { screen: 'clan', section: 'not-a-section' }]) {
            assert.equal(openActivityDestination(activity as ActivitySpineItem, () => assert.fail('invalid navigation')), false);
        }
        // A clan recommendation with no section keeps the Clan Hall's own entry view.
        const plainClan: string[] = [];
        assert.equal(openActivityDestination({ screen: 'clan' } as ActivitySpineItem, s => plainClan.push(s)), true);
        assert.deepEqual(plainClan, ['clan']);
        assert.equal(readActivitySection('clan.initialView', ['boss', 'missions', 'exchange'], 'exchange'), 'missions',
            'the last explicit hint is what a fresh Clan Hall reads');
    } finally {
        if (original) Object.defineProperty(globalThis, 'sessionStorage', original);
        else Reflect.deleteProperty(globalThis, 'sessionStorage');
    }
});

test('goal buttons that name a panel open that panel, even from the screen already on show', () => {
    const data = new Map<string, string>();
    const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: (key: string) => data.get(key), setItem: (key: string, value: string) => data.set(key, value), removeItem: (key: string) => data.delete(key) } });
    try {
        for (const [intent, screen, key, value] of [
            ['openAwakening', 'centralHub', 'centralHub.initialPanel', 'awakening'],
            ['openJutsuLoadout', 'profile', 'profile.initialTab', 'jutsu'],
        ] as const) {
            const destinations: string[] = [];
            openGoal((s) => destinations.push(s), screen, intent);
            assert.deepEqual(destinations, [screen]);
            // The hint is what makes the click do something when the screen does not remount.
            assert.equal(data.get(key), value);
        }
        const destinations: string[] = [];
        openAvatarBanners(screen => destinations.push(screen), 'hunt');
        assert.equal(data.get('profile.initialTab'), 'banners/hunt');
        openAvatarBanners(screen => destinations.push(screen));
        assert.equal(data.get('profile.initialTab'), 'banners');
        assert.deepEqual(destinations, ['profile', 'profile']);
        openAvatarBanners(() => false, 'pact');
        assert.equal(data.has('profile.initialTab'), false);

        // A refused move (a fight, the hospital) leaves no request to pop the panel open later.
        for (const intent of ['openAwakening', 'openJutsuLoadout'] as const) {
            data.clear();
            openGoal(() => false, 'profile', intent);
            assert.equal(data.size, 0, `${intent} left a stale request after a refused move`);
        }
        data.clear();
        const plain: string[] = [];
        openGoal((s) => plain.push(s), 'training');
        assert.deepEqual(plain, ['training']);
        assert.equal(data.size, 0, 'a plain goal leaves no panel request behind');
    } finally {
        if (original) Object.defineProperty(globalThis, 'sessionStorage', original);
        else Reflect.deleteProperty(globalThis, 'sessionStorage');
    }
});

test('every goal intent a Logbook requirement uses is one the screens accept', () => {
    // The hub and Profile read these sections from their allowlists; a section
    // missing there would make the button navigate and open nothing.
    const hub = readFileSync(join(process.cwd(), 'shinobij.client', 'src', 'screens', 'CentralHub.tsx'), 'utf8');
    assert.match(hub, /useActivitySection\("centralHub\.initialPanel", \["crafter", "awakening"\]/);
    const profile = readFileSync(join(process.cwd(), 'shinobij.client', 'src', 'screens', 'Profile.tsx'), 'utf8');
    assert.match(profile, /\("profile\.initialTab", \['stats', 'jutsu', 'legacy', 'achievements'\]/);
    for (const file of ['components/NextGoalPin.tsx', 'screens/Logbook.tsx', 'components/FirstContractHost.tsx']) {
        const source = readFileSync(join(process.cwd(), 'shinobij.client', 'src', file), 'utf8');
        assert.match(source, /openGoal\(/, `${file} must honour a goal's intent, not navigate bare`);
    }
});

test('source invalidation tracks meaningful readiness and training boundaries, not regenerating vitals', () => {
    const character = { name: 'guide', level: 55, hp: 10, stamina: 10, chakra: 10, pets: [], storyProgress: 4 } as unknown as Character;
    const key = activitySourceKey(character);
    assert.equal(activitySourceKey({ ...character, hp: 11, stamina: 11, chakra: 11 }), key);
    for (const change of [{ storyProgress: 5 }, { statPoints: 1 }, { hospitalized: true }, { cardClashDeck: ['tc-01'] },
        { inventory: ['hunt-shadow-pelt'] }, { profession: 'healer' }, { clan: 'new' }, { name: 'other' }, { masteryFocus: 'companions' },
        { patreon: { expiresAt: 100 } }, { village: 'Stormveil Village' }, { pets: [{ id: 'a', training: { endsAt: 100 } }] }]) {
        assert.notEqual(activitySourceKey({ ...character, ...change } as Character), key);
    }
    assert.notEqual(activitySourceKey(character, 'training-ready'), key);
});

test('the Activity Spine request preserves saved server focus unless an explicit override is requested', () => {
    const saved = new URL(activitySpineRequestPath('Guide Player'), 'https://shinobix.test');
    assert.equal(saved.searchParams.get('player'), 'Guide Player');
    assert.equal(saved.searchParams.has('focus'), false);

    const automatic = new URL(activitySpineRequestPath('Guide Player', 'auto'), 'https://shinobix.test');
    assert.equal(automatic.searchParams.get('focus'), 'auto');
});
