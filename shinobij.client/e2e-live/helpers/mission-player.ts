import { execFileSync } from 'node:child_process';
import { expect, type APIRequestContext, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { uiAuditSave } from '../../e2e/helpers/ui-audit-runtime';
import { uniquePlayerName } from './player-names';
import { registerPlayer } from './register-player';
import { quietRoadCooldowns } from './quiet-road';
import { openWorld } from './world-actor';
import { LATEST_PATCH_NOTE } from '../../src/data/patch-notes';
import { sectorBiomeOf } from '../../../shared/sector-geo';

export const ADMIN = { 'x-admin-password': 'live-express-e2e-admin' };
type Json = Record<string, unknown>;

/** Write a save as the admin, waiting out the server's own limit on saves in a burst. */
async function seedSave(request: APIRequestContext, name: string, data: Json | (() => Promise<Json>)) {
    for (let attempt = 0; ; attempt += 1) {
        const reply = await request.post(`/api/save/${name}?signal=1`, { headers: ADMIN, data: typeof data === 'function' ? await data() : data });
        // The open page may have saved between the read and this write. Read again and write onto that.
        if (reply.status() === 409 && typeof data === 'function' && attempt < 5) continue;
        if (reply.status() !== 429 || attempt >= 5) { expect(reply.status(), await reply.text()).toBe(200); return; }
        const wait = Number((await reply.json().catch(() => ({}))).retryAfterMs) || 3_000;
        await new Promise((resolve) => setTimeout(resolve, Math.min(20_000, wait) + 200));
    }
}

const rillSaves: Record<number, Json> = {};
/** The owner's own character, scaled to a level (scripts/maxed-fighter-fixture.ts). It reads server code, so it runs apart. */
function rill(level: number): Json {
    return rillSaves[level] ??= JSON.parse(execFileSync(process.execPath, ['--import', 'tsx', '../scripts/print-rill-save.ts', String(level)], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })) as Json;
}
/** What belongs to a player's place in the world, not to how they fight: the test's own player keeps theirs. */
const NOT_COMBAT = /story|quest|village|clan|hospital|cooldown|claim|guide|trial|^name$|academy|mission|starter|wanderer|receipt|tutorial|onboard|profession|companion|expedition|^pets$|activePet|anbu|squad|kage|daily|weekly|event/i;

/**
 * For a journey about what a win pays, not about how hard the fight is: health
 * far past the level (10,000 is the most a player can have). A test that uses
 * it says nothing about the balance of the fight.
 */
export const STURDY: Json = { hp: 10_000, maxHp: 10_000 };

export type MissionPlayer = { name: string; slug: string; headers: Record<string, string>; ryo: number };

/** A prepared player: the test player's place in the world, with Rill's stats, gear, bloodline and jutsu. */
export async function missionPlayer(request: APIRequestContext, context: BrowserContext, input: { prefix: string; village: string; sector: number; tile?: number; level?: number; extra?: Json }): Promise<MissionPlayer> {
    const name = uniquePlayerName(stamp => `${input.prefix}${stamp}`);
    const registered = await registerPlayer(request, name, 'MissionEnding!1234');
    expect(registered.status(), await registered.text()).toBe(200);
    // Playwright waits for ever by default. A press that can't land says so within a minute, not at the end of the test.
    context.setDefaultTimeout(60_000);
    const token = String((await registered.json()).token), headers = { 'x-player-name': name, 'x-player-token': token };
    const save = uiAuditSave() as unknown as Json & { character: Json };
    const fighter = structuredClone(rill(input.level ?? 20)) as Json & { character: Json };
    for (const [key, value] of Object.entries(fighter)) if (key !== 'character' && /bloodline|jutsu|item/i.test(key)) save[key] = value;
    save.character = { ...save.character, ...Object.fromEntries(Object.entries(fighter.character).filter(([key]) => !NOT_COMBAT.test(key))),
        name, village: input.village, storyVillage: input.village, starterWorldModel: 'starter-one',
        wandererCooldowns: quietRoadCooldowns(Array.from({ length: 65 }, (_, i) => i + 1)), ...input.extra };
    save.triggeredEvents = (save.triggeredEvents as string[]).map(event => event.replace('stormveil-village', input.village.toLowerCase().replace(/\s+/g, '-')));
    save.worldGeoV = 2; save.currentSector = input.sector; save.currentTile = input.tile ?? 66; save.currentBiome = sectorBiomeOf(input.sector);
    await seedSave(request, name, save);
    await request.post(`/api/save/${name}?ack=1`, { headers });
    const canonical = await (await request.get(`/api/save/${name}`, { headers })).json();
    await context.addInitScript(({ name, token, canonical, patch }) => {
        localStorage.setItem('ninjav-admin-build-v1', JSON.stringify({ currentAccountName: name }));
        localStorage.setItem('ninjav-player-accounts-v1', JSON.stringify({ [name]: { token } }));
        localStorage.setItem('shinobix:activePlayerPersist', name); localStorage.setItem('shinobix:activeTokenPersist', token);
        if (!sessionStorage.getItem('mission-player-seeded')) localStorage.setItem(`ninjav-save-preview-v1:${name.toLowerCase()}`, JSON.stringify(canonical));
        sessionStorage.setItem('mission-player-seeded', '1');
        localStorage.setItem('shinobix:storage-notice-ack', '1'); localStorage.setItem('patchNotes.lastSeenVersion.v1', patch);
        localStorage.setItem('dailyBriefing.seen.v1', new Date().toISOString().slice(0, 10));
        localStorage.setItem('legacyRumors.seen.v1:' + name, JSON.stringify([10, 20, 30, 40, 45])); localStorage.setItem('liteFx.v1', '0');
    }, { name, token, canonical, patch: LATEST_PATCH_NOTE?.version ?? '' });
    return { name, slug: name.toLowerCase(), headers, ryo: Number(canonical.character?.ryo) || 0 };
}

export const savedCharacter = async (request: APIRequestContext, player: MissionPlayer) =>
    (await (await request.get(`/api/save/${player.name}`, { headers: player.headers })).json()) as { currentSector: number; character: { ryo?: number } };

/** Travel by the server's own route, then reload the page to stand where the server has the player. */
export async function travelTo(request: APIRequestContext, page: Page, player: MissionPlayer, sector: number) {
    if ((await savedCharacter(request, player)).currentSector !== sector) {
        const travel = await request.post('/api/player/travel', { headers: player.headers, data: { playerName: player.name, mode: 'map', destinationSector: sector } });
        expect(travel.status(), await travel.text()).toBe(200);
        await expect.poll(async () => (await savedCharacter(request, player)).currentSector, { timeout: 60_000, intervals: [1_500] }).toBe(sector);
    }
    await page.goto('/#/worldMap', { waitUntil: 'domcontentloaded' }); await page.reload({ waitUntil: 'domcontentloaded' });
    await openWorld(page);
}

/** Wounds are kept from fight to fight. Rest them off before the next travelTo, as a player heals up before going on. */
export async function rest(request: APIRequestContext, player: MissionPlayer) {
    await seedSave(request, player.name, async () => {
        const save = await savedCharacter(request, player) as unknown as Json & { character: Json };
        const { maxHp, maxChakra, maxStamina } = save.character;
        return { ...save, character: { ...save.character, hp: maxHp, chakra: maxChakra, stamina: maxStamina } };
    });
}

type FightState = { round?: number; player: { hp: number; maxHp: number }; enemy: { hp: number; maxHp: number } };
const axial = (pos: number) => { const x = pos % 12, y = Math.floor(pos / 12); return { q: x, r: y - (x - (x & 1)) / 2 }; };
const apart = (a: number, b: number) => { const p = axial(a), t = axial(b); return (Math.abs(p.q - t.q) + Math.abs(p.q + p.r - t.q - t.r) + Math.abs(p.r - t.r)) / 2; };

/**
 * Play the open fight to its end on the fight screen itself, pressing what a
 * player presses: a technique whose target lights up, else a strike, else a
 * step closer, else the end of the turn. A tool named by `tool` is used on the
 * first turn. Then leave by the result's own button.
 */
export async function winFight(page: Page, shot?: (label: string) => Promise<unknown>, tool?: RegExp) {
    const fight = page.locator('.mission-arena-fight');
    // A fight inside the Hollow Gate has a result card of its own.
    const result = page.getByRole('dialog', { name: /^(Fight (won|lost|ended|drawn)|Hollow Gate combat result)$/ });
    await expect(fight).toBeVisible({ timeout: 60_000 });
    const command = (name: RegExp) => fight.locator('.shinobi-command-bar').getByRole('button', { name });
    const wait = command(/^Wait\b/);
    const enemy = fight.locator('button.hex-tile.hex-enemy').first();
    const lit = async () => /jutsu-target-tile/.test(await enemy.getAttribute('class', { timeout: 2_000 }).catch(() => '') ?? '');
    const press = async (target: Locator) => {
        const answer = page.waitForResponse((response) => response.url().includes('/api/solo-pve/action') && response.request().method() === 'POST', { timeout: 30_000 });
        answer.catch(() => undefined);
        await target.click({ timeout: 5_000 });
        const body = await (await answer).json() as { applied?: boolean; session?: FightState };
        if (body.session?.player) state = body.session;
        return body.applied !== false;
    };
    let shown = false, state: FightState | undefined;
    for (let step = 0; step < 220; step += 1) {
        await expect.poll(async () => await result.isVisible() || await wait.isEnabled({ timeout: 500 }).catch(() => false), { timeout: 60_000 }).toBe(true);
        if (await result.isVisible()) break;
        if (step > 0 && step % 50 === 0) console.log(`[fight] ${step} presses and still fighting`);
        if (!shown) { shown = true; await shot?.('fight'); }
        let done = false;
        if (tool) {
            const item = fight.locator('.combat-consumable-card button.combat-item-button').filter({ hasText: tool }).first();
            await expect(item).toBeEnabled({ timeout: 15_000 });
            await item.click();
            expect(await press(fight.locator('button.hex-tile.hex-player')), 'the tool was used').toBe(true);
            tool = undefined;
            await shot?.('tool-used');
            continue;
        }
        const ids = await fight.locator('.combat-jutsu-button[id^="mission-jutsu-select-"]:enabled').evaluateAll((nodes) => nodes.map((node) => node.id));
        for (const id of ids) {
            const button = page.locator(`[id="${id}"]`);
            if (!await button.isEnabled({ timeout: 500 }).catch(() => false)) continue;
            await button.click({ timeout: 5_000 }).catch(() => undefined);
            if (await lit()) { done = await press(enemy).catch(() => false); break; }
            await page.keyboard.press('Escape');
        }
        if (done) continue;
        for (const kind of ['attack', 'move'] as const) {
            const button = command(kind === 'attack' ? /^Attack\b/ : /^Move\b/);
            if (!await button.isEnabled({ timeout: 500 }).catch(() => false)) continue;
            await button.click({ timeout: 5_000 }).catch(() => undefined);
            if (kind === 'attack') {
                if (await lit()) { done = await press(enemy).catch(() => false); break; }
            } else {
                const at = Number(await enemy.getAttribute('data-tile')), here = Number(await fight.locator('button.hex-tile.hex-player').getAttribute('data-tile'));
                const open = (await fight.locator('button.hex-tile.dash-target-tile').evaluateAll((nodes) => nodes.map((node) => Number((node as HTMLElement).dataset.tile))))
                    .filter((tile) => apart(tile, at) < apart(here, at)).sort((a, b) => apart(a, at) - apart(b, at));
                if (open.length) { done = await press(fight.locator(`button.hex-tile[data-tile="${open[0]}"]`)).catch(() => false); break; }
            }
            await page.keyboard.press('Escape');
        }
        if (!done && !await result.isVisible() && await wait.isEnabled({ timeout: 500 }).catch(() => false)) await press(wait).catch(() => false);
    }
    if (state) console.log(`[fight] round ${state.round}: the player has ${state.player.hp} of ${state.player.maxHp} HP, the foe ${state.enemy.hp} of ${state.enemy.maxHp}`);
    if (!await result.isVisible()) throw new Error('220 presses did not end the fight.');
    if (await result.getAttribute('aria-label') === 'Hollow Gate combat result') await expect(result.getByRole('heading', { level: 2 })).toHaveText('Victory', { timeout: 60_000 });
    else await expect(result).toHaveAttribute('aria-label', 'Fight won', { timeout: 60_000 });
    const leave = result.getByRole('button', { name: 'Continue', exact: true });
    await expect(leave).toBeEnabled({ timeout: 60_000 });
    await shot?.('fight-won');
    await leave.click();
    await expect(fight).toHaveCount(0, { timeout: 60_000 });
}

/** winFight, but false when the fight was fairly lost or drawn. Anything else that goes wrong is still an error. */
export async function wonFight(page: Page, shot?: (label: string) => Promise<unknown>): Promise<boolean> {
    try { await winFight(page, shot); return true; } catch (error) {
        if (await page.getByRole('dialog', { name: /^Fight (lost|drawn)$/ }).isVisible()) return false;
        if (await page.getByRole('dialog', { name: 'Hollow Gate combat result' }).getByRole('heading', { name: 'Run ended' }).isVisible()) return false;
        throw error;
    }
}
