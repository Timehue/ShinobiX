import { expect, type APIRequestContext, type Page, type Response, type TestInfo } from '@playwright/test';
import { LATEST_PATCH_NOTE } from '../../src/data/patch-notes';
import { WORLD_GEO_VERSION } from '../../../shared/sector-geo';
import { uniqueNameStamp } from './player-names';

type Json = Record<string, unknown>;
export type SavedCharacter = {
    ryo: number;
    xp: number;
    hp: number;
    maxHp: number;
    hospitalized?: boolean;
    auraDust?: number;
    honorSeals?: number;
    boneCharms?: number;
    fateShards?: number;
    hollowShards?: number;
    itemStacks?: Array<{ itemId: string; count: number }>;
    activeDungeonRun?: { token?: string; entry?: string; element?: string; spentKeyId?: string; floorVersion?: number } | null;
    hollowGateRun?: { runToken?: string; tiles?: unknown[]; activeCombat?: unknown } | null;
};

export const ADMIN = 'live-express-e2e-admin';
const VILLAGE = 'Moonshadow Village';
export const HOLLOW_GATE_KEY = 'hollow-gate-key';
const DAY_MS = 24 * 60 * 60 * 1000;
/** Hollow Ward costs 25 (api/hollow-gate/use-consumable.ts); enough for four. */
const HOLLOW_SHARDS = 100;
export const API_TIMEOUT = 60_000;

function pet(id: string, templateId: string, name: string, element: string, move: string) {
    return {
        id, templateId, name, element, rarity: 'rare', level: 60, xp: 0, maxLevel: 100,
        hp: 420, attack: 72, defense: 58, speed: 64,
        jutsus: [{ name: move, power: 71, cooldown: 2, currentCooldown: 0, kind: 'damage' }],
        // The game clears a pet for PvE at level 50 (api/pet/_progress.ts).
        unlockedForPve: true,
        trait: 'Loyal', happiness: 88, origin: 'wild', generation: 0, breedingUsesMax: 8, breedingUsesRemaining: 8,
    };
}

function roster(tag: string) {
    // Three ready carried pets, so the server may draw any of 1v1, 2v2 or 3v3.
    return [
        pet(`hg-lead-${tag}`, 'rare-26', 'Ember Ocelot', 'Fire', 'Ember Ocelot Strike'),
        pet(`hg-mate-${tag}`, 'rare-1', 'Tideback Otter', 'Water', 'Tideback Otter Strike'),
        pet(`hg-wing-${tag}`, 'rare-16', 'Gale Heron', 'Wind', 'Gale Heron Strike'),
    ];
}

export const RELIC_KEY = 'dungeon-key-water';
type Entrance = 'prison' | 'legacy' | 'relic';

async function seedDiver(request: APIRequestContext, info: TestInfo, entry: Entrance) {
    const firstVisit = entry === 'prison';
    const prefix = entry === 'relic' ? 'relic' : 'hgpet';
    const tag = uniqueNameStamp((stamp) => [prefix + stamp], { head: info.project.name.includes('mobile') ? 'm' : 'd' });
    const name = prefix + tag;
    const registered = await request.post('/api/player-auth', {
        data: { action: 'register', name, password: 'HollowGatePetDuel!1234' },
    });
    expect(registered.status(), await registered.text()).toBe(200);
    const token = String((await registered.json()).token ?? '');
    expect(token.length, 'the server must mint a session token').toBeGreaterThan(10);
    const headers = { 'x-player-name': name, 'x-player-token': token };
    const pets = roster(tag);
    const character = {
        name, village: VILLAGE, storyVillage: VILLAGE, specialty: 'Ninjutsu', bloodline: 'None',
        level: 60, rankTitle: 'Jonin', xp: 0, unspentStats: 0, storyProgress: 99,
        onboardingStep: 'done', academyChecklistClaimed: true, starterCardsClaimed: true,
        examsPassed: ['genin', 'chunin', 'jonin'], profession: 'vanguard', professionRank: 1,
        professionXp: 0, professionChosenAt: 1,
        hp: 900, maxHp: 900, chakra: 900, maxChakra: 900, stamina: 900, maxStamina: 900,
        stats: Object.fromEntries(['strength', 'speed', 'intelligence', 'willpower', 'bukijutsuOffense',
            'bukijutsuDefense', 'taijutsuOffense', 'taijutsuDefense', 'genjutsuOffense',
            'genjutsuDefense', 'ninjutsuOffense', 'ninjutsuDefense'].map((key) => [key, 120])),
        ryo: 1000,
        // A long walk on the crypt board spends some on a Hollow Ward.
        hollowShards: HOLLOW_SHARDS,
        // Exactly one key per player. Reload and retry have no spare key to spend.
        inventory: [], itemStacks: [{ itemId: entry === 'relic' ? RELIC_KEY : HOLLOW_GATE_KEY, count: 1 }],
        equipment: {}, pets, activePetId: pets[0].id,
        tileCards: [], jutsuMastery: [], equippedJutsuIds: [], pendingCombatMissionClaims: [],
        seenHints: ['worldMap'], dailyTilesExplored: 0, totalTilesExplored: 0,
        hollowGateIntroSeen: !firstVisit,
    };
    const seedSave = () => request.post(`/api/save/${name}?signal=1`, {
        headers: { 'x-admin-password': ADMIN },
        data: { character, worldGeoV: WORLD_GEO_VERSION, currentSector: 0, acceptedMissionIds: [], missionProgress: {},
            // A level-60 diver has already read the road interludes open to
            // its level (src/data/story-interludes.ts: 20, 30, 42 and 58).
            triggeredEvents: ['builtin-awakening-lv2', 'builtin-aura-sphere-lv9', 'builtin-hidden-dungeon',
                ...[20, 30, 42, 58].map((level) => `story-interlude-moonshadow-village-${level}`)] },
    });
    let seeded = await seedSave();
    if (seeded.status() === 429) {
        // Neighbouring live cases share the loopback save-burst bucket. Honour
        // the server's own retry hint rather than disabling the guard.
        const limited = await seeded.json().catch(() => ({})) as Json;
        const hinted = Number(limited.retryAfterMs);
        await new Promise((resolve) => setTimeout(resolve, (Number.isFinite(hinted) ? Math.min(5_000, Math.max(0, hinted)) : 3_100) + 100));
        seeded = await seedSave();
    }
    expect(seeded.status(), await seeded.text()).toBe(200);
    expect((await request.post(`/api/save/${name}?ack=1`, { headers })).status()).toBe(200);

    if (entry !== 'relic') {
        // A seated Kage buys this 30-day unlock for the whole village with its
        // seals (api/village/hollow-gate-unlock.ts). The fixture has no Kage, so
        // the admin writes the same field the purchase writes.
        const unlocked = await request.post('/api/game-state', {
            headers: { 'x-admin-password': ADMIN },
            data: { kind: 'villageState', village: VILLAGE, state: { hollowGateUnlockedUntil: Date.now() + 30 * DAY_MS } },
        });
        expect(unlocked.status(), await unlocked.text()).toBe(200);
    }

    const canonicalResponse = await request.get(`/api/save/${name}`, { headers });
    expect(canonicalResponse.status(), await canonicalResponse.text()).toBe(200);
    const canonical = await canonicalResponse.json() as Json & { character: SavedCharacter & { pets: Array<{ id: string }> } };
    expect(canonical.character.pets.map((owned) => owned.id), 'all three pets survive the seed').toEqual(pets.map((owned) => owned.id));
    const heartbeat = await request.post('/api/player/heartbeat', {
        headers, data: { name, sector: 0, character: canonical.character },
    });
    expect(heartbeat.status(), await heartbeat.text()).toBe(200);
    expect((await heartbeat.json()).forceReload, 'the acknowledged seed must not force a reload').not.toBe(true);

    const readCharacter = async (): Promise<SavedCharacter> => {
        const saved = await request.get(`/api/save/${name}`, { headers });
        expect(saved.status(), await saved.text()).toBe(200);
        return (await saved.json() as { character: SavedCharacter }).character;
    };
    return { name, token, pets, lead: pets[0], canonical, readCharacter, firstVisit };
}

export type Diver = Awaited<ReturnType<typeof seedDiver>>;

async function installSession(page: Page, diver: Diver) {
    await page.addInitScript(({ name, token, canonical, patchVersion }) => {
        // Once per browser context, so the reload below keeps what the game wrote.
        if (localStorage.getItem('live-hg-pet-installed') === name) return;
        localStorage.setItem('ninjav-admin-build-v1', JSON.stringify({ currentAccountName: name }));
        localStorage.setItem('ninjav-player-accounts-v1', JSON.stringify({ [name]: { token } }));
        localStorage.setItem('shinobix:activePlayerPersist', name);
        localStorage.setItem('shinobix:activeTokenPersist', token);
        localStorage.setItem(`ninjav-save-preview-v1:${name.toLowerCase()}`, JSON.stringify(canonical));
        localStorage.setItem('shinobix:storage-notice-ack', '1');
        localStorage.setItem('villageView.v1', 'menu');
        localStorage.setItem('patchNotes.lastSeenVersion.v1', patchVersion);
        localStorage.setItem('dailyBriefing.seen.v1', new Date().toISOString().slice(0, 10));
        localStorage.setItem('live-hg-pet-installed', name);
    }, { name: diver.name, token: diver.token, canonical: diver.canonical, patchVersion: LATEST_PATCH_NOTE?.version ?? '' });
}

/** The next POST to `path` whose JSON body satisfies `match`. */
export function apiReply(page: Page, path: string, match: (body: Json) => boolean = () => true, timeout = API_TIMEOUT): Promise<Response> {
    return page.waitForResponse((response) => {
        if (response.request().method() !== 'POST' || new URL(response.url()).pathname !== path) return false;
        try {
            return match((response.request().postDataJSON() ?? {}) as Json);
        } catch {
            return false;
        }
    }, { timeout });
}

export async function jsonOf<T>(response: Response, label: string): Promise<T> {
    const text = await response.text();
    expect(response.status(), `${label}: ${text}`).toBe(200);
    return JSON.parse(text) as T;
}

/** Dismiss the ordinary notices a fresh session can raise over the map. */
export async function clearNotices(page: Page) {
    for (let i = 0; i < 6; i++) {
        const closer = page.getByRole('button', { name: /^Got it|Close briefing|Skip visual novel scene|^Skip$/i }).last();
        if (!(await closer.isVisible().catch(() => false))) return;
        await closer.click();
    }
}

/** Only account and inventory setup use the local admin fixture. Entry is through the game. */
export async function prepareExplorer(page: Page, request: APIRequestContext, info: TestInfo, entry: Entrance) {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    const diver = await seedDiver(request, info, entry);
    await installSession(page, diver);
    await page.addLocatorHandler(page.getByRole('dialog', { name: /visual novel scene/i }), async (scene) => {
        await scene.getByRole('button', { name: 'Skip', exact: true }).click();
    });
    return { diver, pageErrors };
}

export async function inviteExplorer(page: Page, name: string) {
    const relay = page.locator('.seal-relay').filter({ hasText: 'Co-op seal relay' });
    await relay.getByLabel('Invite a player').fill(name);
    await relay.getByRole('button', { name: 'Send invite' }).click();
    await expect(relay.getByRole('button', { name: /Cancel invitation for/i })).toBeVisible();
}

export async function hostRelay(page: Page, name: string) {
    const relay = page.locator('.seal-relay').filter({ hasText: 'Co-op seal relay' });
    await relay.locator('summary').click();
    await relay.getByRole('button', { name: 'Create relay' }).click();
    await inviteExplorer(page, name);
}
