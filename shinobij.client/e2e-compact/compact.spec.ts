import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type APIRequestContext, type Page, type TestInfo, type Locator } from '@playwright/test';
import { test, API_CONNECTION_RETRIES } from '../e2e-live/helpers/reconnecting-request';
import { ADMIN } from '../e2e-live/helpers/expedition-player';
import { dismissStartupNotices } from '../e2e-live/helpers/mission-hall-entry';
import { quietRoadCooldowns } from '../e2e-live/helpers/quiet-road';
import { uniqueNameStamp } from '../e2e-live/helpers/player-names';
import { LATEST_PATCH_NOTE } from '../src/data/patch-notes';
import { starterSavedBloodlines } from '../src/data/jutsu';
import { earnedForLevel, maxHpForLevel, maxChakraForLevel, maxStaminaForLevel, rankFromLevel } from '../../api/_xp-engine';
import { sectorPositionModel } from '../../api/_coast-walk-space';
import { PROGRESSION_EXAM_HOLDS } from '../../shared/progression-holds';
import { WORLD_GEO_VERSION } from '../../shared/sector-geo';
import {
    compactAnchors, compactCanInteract, compactFloor, compactPatrolAt, compactPursuit, compactWalkable, createCompactRun, emptyCompactCampaign, type CompactCampaign, type CompactRun, type CompactSite,
} from '../../shared/compact-case';
import { COMPACT_CHAPTERS } from '../../shared/compact-story';
import { COMPACT_CHECKPOINT_TILE } from '../../shared/compact-entry';
import { compactCutoff, compactCycleOf, compactWorldLeads, type CompactWorldCycle } from '../../shared/compact-world';
import type { CompactClan } from '../../shared/compact-hideouts';
import { COMPACT_HIDEOUTS } from '../../shared/compact-hideouts';

const api = '/api/story/compact';
// Local balance fixture only: never load or sign in to an existing character.
const endgame = JSON.parse(readFileSync('../scripts/fixtures/maxed-fighter-2026-12-08.json', 'utf8')) as {
    character: Json & { equippedJutsuIds: string[] }; savedBloodlines: { jutsus: { name: string; id: string }[] }[]; creatorItems: unknown[];
};
const mobile = (info: TestInfo) => info.project.name.includes('mobile');
const press = (target: Locator, info: TestInfo) => mobile(info) ? target.tap() : target.click();
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
// A disabled 'Open case' placeholder holds the space while the panel loads, and
// a remembered case then arrives already open. Read the label once it is live.
const ensureCaseOpen = async (page: Page, info: TestInfo) => {
    const toggle = button(page, /^(Open|Close) case$/);
    await expect(toggle).toBeEnabled({ timeout: 25_000 });
    if (await toggle.getAttribute('aria-expanded') === 'false') await press(toggle, info);
    await expect(button(page, 'Close case')).toBeEnabled();
};
type Json = Record<string, unknown>;
type Fight = {
    bossForms?: { seq: number }; round: number; ap: { player: number };
    sessionId: string; status: 'active' | 'done'; winner?: string; version: number;
    player: { pos: number }; enemy: { pos: number; hp: number }; environment: { blockedTiles: number[] };
};
type CaseReply = { case: CompactCampaign; session: Fight | null; _saveVersion: number; cycle: CompactWorldCycle };
const lastCase = (name: string, request: APIRequestContext, headers: Record<string, string>) =>
    request.get(api + '?playerName=' + name, { headers }).then(async r => { expect(r.status(), await r.text()).toBe(200); return r.json() as Promise<CaseReply>; });

// Skipping a village chapter closes it for this session only. It may open
// again after a reload, even after the journal's first paint. Wait for the
// actual dialog rather than sampling its visibility once during hydration.
async function handleAcademyIntro(page: Page, info: TestInfo) {
    const chronicle = page.getByRole('dialog', { name: 'Two Names visual novel scene' });
    let visits = 0;
    await page.addLocatorHandler(chronicle, async () => {
        await expect(page.locator('.compact-casebook')).toHaveCount(0);
        await expect(page.getByRole('dialog').filter({ visible: true })).toHaveCount(1);
        await press(chronicle.getByRole('button', { name: 'Skip' }), info);
        visits++;
    });
    return () => visits;
}

// probeWeek: the weekly review is one world row shared by every spec on this
// server, so a count only means something against the count before the step
// under test. A player whose story is still open cannot read the review, so
// the probe first seeds this same account with a finished case, reads the
// week once, then seeds the real state. It costs no extra registration
// (the suite already runs close to the per-IP register budget).
async function player(request: APIRequestContext, page: Page, info: TestInfo, level: number, sector: number, state?: CompactCampaign, tile?: number, pendingEnding = false, probeWeek = false) {
    const origin = new URL(String(info.project.use.baseURL));
    expect(origin.hostname).toBe('127.0.0.1');
    // The production-sized preview compiles telemetry placeholders. Keep
    // these disposable actors and all browser requests local.
    await page.context().route('**/*', route =>
        new URL(route.request().url()).origin === origin.origin ? route.continue() : route.abort());
    const name = 'case' + uniqueNameStamp(stamp => ['case' + stamp], { head: mobile(info) ? 'm' : 'd' });
    const password = 'IsolatedPlaytest!356';
    const register = await request.post('/api/player-auth', { data: { action: 'register', name, password } });
    expect(register.status(), await register.text()).toBe(200);
    const token = String((await register.json()).token);
    const headers = { 'x-player-name': name, 'x-player-token': token };
    const gear = endgame.character;
    const rankFixture = level >= 15 && level < 100;
    const points = earnedForLevel(level);
    const starterLine = level === 50 ? starterSavedBloodlines.find(line => line.id === 'starter-bloodline-inferno-cataclysm')! : null;
    const kit = level < 15 ? [] : rankFixture ? ['starter-nin-fire-1', 'starter-nin-fire-2', 'starter-nin-fire-3',
        'starter-nin-fire-4', 'starter-nin-fire-5', 'starter-nin-fire-6', 'starter-universal-flicker',
        ...(starterLine?.jutsus.map(j => j.id) ?? [])]
        : [...gear.equippedJutsuIds.filter(id => id !== 'starter-tai-lightning-2' && !id.startsWith('admin-')),
        'starter-nin-fire-5'];
    // Ordinary catalog sets, not forged overrides. L50 uses the same
    // equipment tier the encounter gives Kat at the outpost.
    const trainingGear = level < 35
        ? { hand: 'rookie-chain-sickle', head: 'leather-headband', body: 'reinforced-vest',
            waist: 'leather-belt', legs: 'padded-leggings', feet: 'shinobi-boots' }
        : level < 50 ? { hand: 'mistfang-tanto', head: 'iron-kabuto', body: 'rare-chest-plate',
            waist: 'chain-obi', legs: 'rare-greaves', feet: 'rare-tabi' }
            : { hand: 'frostbite-cleaver', head: 'epic-war-helm', body: 'epic-war-cuirass',
                waist: 'epic-war-obi', legs: 'epic-war-greaves', feet: 'rare-tabi' };
    const shares = level === 50 ? 16 : 13;
    const portion = Math.floor(points / shares);
    const trained = (key: string, index: number) => {
        const weight = level === 50 ? (key === 'ninjutsuOffense' || key === 'taijutsuDefense' ? 3 : 1)
            : key === 'ninjutsuOffense' ? 2 : 1;
        return 10 + portion * weight + Number(index < points % shares);
    };
    const character = {
        name, village: 'Moonshadow Village', storyVillage: 'Moonshadow Village', specialty: 'Ninjutsu', bloodline: 'None', elements: level < 15 ? [] : rankFixture ? ['Fire'] : gear.elements,
        level, rankTitle: rankFromLevel(level), xp: 0, unspentStats: 0, storyProgress: level >= 15 ? 9 : 0,
        onboardingStep: 'done', academyChecklistClaimed: true, starterCardsClaimed: true,
        examsPassed: PROGRESSION_EXAM_HOLDS.filter(gate => level > gate.level).map(gate => gate.exam), profession: 'vanguard', professionChosenAt: 1,
        hp: 10000, maxHp: 10000, chakra: 10000, maxChakra: 10000, stamina: 10000, maxStamina: 10000,
        ...(rankFixture ? { equipment: trainingGear, hp: maxHpForLevel(level), maxHp: maxHpForLevel(level),
            chakra: maxChakraForLevel(level), maxChakra: maxChakraForLevel(level),
            stamina: maxStaminaForLevel(level), maxStamina: maxStaminaForLevel(level) } : {}),
        ...(starterLine ? { bloodline: starterLine.name, equippedBloodlineId: starterLine.id } : {}),
        ...(level === 100 ? { equipment: gear.equipment, auraSphereLevel: gear.auraSphereLevel, equippedBloodlineId: gear.equippedBloodlineId } : {}),
        stats: Object.fromEntries(['strength', 'speed', 'intelligence', 'willpower', 'bukijutsuOffense', 'bukijutsuDefense',
            'taijutsuOffense', 'taijutsuDefense', 'genjutsuOffense', 'genjutsuDefense', 'ninjutsuOffense', 'ninjutsuDefense']
            .map((key, index) => [key, rankFixture ? trained(key, index) : level < 15 ? 5 : 2500])),
        ryo: 1000, inventory: [], itemStacks: [], pets: [], tileCards: [], // Normal saves include unequipped forged techniques too. Without this
        // entry the first ordinary background save backfills it at rank one.
        jutsuMastery: [...kit.map(jutsuId => ({ jutsuId, level: rankFixture ? Math.min(level, 30) : 50, xp: 0 })),
            ...(level !== 100 ? [] : endgame.savedBloodlines[0].jutsus.filter(j => !kit.includes(j.id))
                .map(j => ({ jutsuId: j.id, level: 1, xp: 0 })))],
        equippedJutsuIds: kit, pendingCombatMissionClaims: [], seenHints: ['worldMap'], dailyTilesExplored: 0,
        // The save writer keeps a key a later write leaves out, so after the
        // week probe an open story must clear the probe's finished case.
        totalTilesExplored: 0, totalAiKills: 0, wandererCooldowns: quietRoadCooldowns([sector]), ...(state ? { compactCase: state } : probeWeek ? { compactCase: null } : {}),
        ...(pendingEnding ? { storyEpilogues: [{ version: 1, chapterEventId: 'story-moonshadow-village-100-8',
            lane: 'honorable', status: 'pending', presentationTraits: [] }] } : {}),
    };
    const save = '/api/save/' + name;
    let weekly: number | undefined;
    if (probeWeek) {
        const compactCase: CompactCampaign = { ...emptyCompactCampaign(), phase: 'complete', started: true, revision: 1,
            story: { chapter: 100, completed: [...COMPACT_CHAPTERS], ending: 'truce', dossier: [] } };
        const probe = await request.post(save + '?signal=1', { headers: { 'x-admin-password': ADMIN },
            data: { character: { ...character, compactCase }, worldGeoV: WORLD_GEO_VERSION, currentSector: sector } });
        expect(probe.status(), await probe.text()).toBe(200);
        weekly = (await lastCase(name, request, headers)).cycle!.qualifyingExtractions;
    }
    const seed = await request.post(save + '?signal=1', { headers: { 'x-admin-password': ADMIN },
        data: { character, ...(level === 100 ? { savedBloodlines: endgame.savedBloodlines, creatorItems: endgame.creatorItems } : {}),
            ...(starterLine ? { savedBloodlines: [starterLine] } : {}),
            ...(tile == null ? {} : { currentTile: tile, worldPosition: sectorPositionModel(sector).fallback(sector, tile) }),
            worldGeoV: WORLD_GEO_VERSION, currentSector: sector, acceptedMissionIds: [], missionProgress: {},
            triggeredEvents: ['builtin-awakening-lv2', 'builtin-aura-sphere-lv9', 'builtin-hidden-dungeon',
                ...[20, 30, 42, 58, 70, 80, 88, 92].map(l => 'story-interlude-moonshadow-village-' + l)] } });
    expect(seed.status(), await seed.text()).toBe(200);
    expect((await request.post(save + '?ack=1', { headers })).status()).toBe(200);
    const read = async (auth = headers) => {
        const reply = await request.get(save, { headers: auth });
        expect(reply.status(), await reply.text()).toBe(200);
        return await reply.json() as { character: Json; missionProgress?: Json; currentSector: number; _saveVersion: number };
    };
    const sync = async () => {
        const reply = await request.post('/api/achievements/sync', { headers, data: { playerName: name } });
        expect(reply.status(), await reply.text()).toBe(200);
    };
    await sync();
    const initial = await read();
    expect(initial.character.unlockedAchievements ?? []).not.toContain('pve-first');
    expect(initial.currentSector).toBe(sector);
    if (rankFixture) expect(initial.character).toMatchObject({ level, maxHp: maxHpForLevel(level), rankTitle: rankFromLevel(level) });
    if (state) expect(initial.character.compactCase).toMatchObject({ phase: state.phase });
    const heartbeat = await request.post('/api/player/heartbeat', { headers, data: { name, sector, character: initial.character } });
    expect(heartbeat.status(), await heartbeat.text()).toBe(200);
    // A closed optional card must not fetch its story or the tactical UI.
    // Resolve the actual hashed chunk rather than relying on source names in URL.
    const manifest = JSON.parse(readFileSync(resolve(process.env.STATIC_DIR ?? 'dist', '.vite/manifest.json'), 'utf8')) as Record<string, { file: string }>;
    const reader = '/' + manifest['src/features/compact/CompactCasebook.tsx'].file;
    const requests: string[] = [];
    page.on('request', request => {
        const path = new URL(request.url()).pathname;
        if (path === reader || path === api) requests.push(path);
    });
    const errors: string[] = [];
    page.on('response', response => {
        const path = new URL(response.url()).pathname;
        if (response.status() >= 400 && /^\/(underground|npc-portraits|portraits)\//.test(path)) errors.push(path);
    });
    await page.addInitScript(({ name, token, initial, version }) => {
        if (localStorage.getItem('compact-fixture') === name) return;
        localStorage.setItem('ninjav-admin-build-v1', JSON.stringify({ currentAccountName: name }));
        localStorage.setItem('ninjav-player-accounts-v1', JSON.stringify({ [name]: { token } }));
        localStorage.setItem('shinobix:activePlayerPersist', name);
        localStorage.setItem('shinobix:activeTokenPersist', token);
        localStorage.setItem('ninjav-save-preview-v1:' + name, JSON.stringify(initial));
        localStorage.setItem('shinobix:storage-notice-ack', '1');
        localStorage.setItem('patchNotes.lastSeenVersion.v1', version);
        localStorage.setItem('dailyBriefing.seen.v1', new Date().toISOString().slice(0, 10));
        localStorage.setItem('compact-fixture', name);
    }, { name, token, initial, version: LATEST_PATCH_NOTE?.version ?? '' });
    page.on('pageerror', err => errors.push(err.message));
    const introVisits = level < 15 ? await handleAcademyIntro(page, info) : () => 0;
    await page.goto('/#/logbook', { waitUntil: 'domcontentloaded' });
    const gate = button(page, 'Continue as ' + name);
    const journal = page.locator('.compact-casebook');
    await expect(gate.or(journal).filter({ visible: true }).first()).toBeVisible({ timeout: 45_000 });
    await dismissStartupNotices(page);
    if (await gate.isVisible()) await gate.click();
    await expect(journal).toBeVisible({ timeout: 45_000 });
    await dismissStartupNotices(page);
    await expect(button(page, 'Open case')).toBeEnabled();
    expect(requests).toEqual([]);
    await press(button(page, 'Open case'), info);
    await expect(button(page, 'Close case')).toBeEnabled();
    expect(requests.filter(path => path === api)).toHaveLength(1);
    expect(requests).toContain(reader);
    const relogin = async () => {
        const logged = await request.post('/api/player-auth', { data: { action: 'verify', name, password } });
        expect(logged.status(), await logged.text()).toBe(200);
        const fresh = String((await logged.json()).token);
        return read({ ...headers, 'x-player-token': fresh });
    };
    return { name, headers, read, sync, initial, relogin, errors, introVisits, weekly, status: () => lastCase(name, request, headers) };
}

const stepLabels = [
    ['Move up', 0, -1, 'ArrowUp'], ['Move left', -1, 0, 'ArrowLeft'],
    ['Move down', 0, 1, 'ArrowDown'], ['Move right', 1, 0, 'ArrowRight'],
] as const;
function path(run: CompactRun, target: CompactSite) {
    const queue = [{ pos: run.pos, path: [] as (typeof stepLabels[number])[] }];
    const seen = new Set([run.pos]);
    const width = compactFloor(run.clan).width;
    for (const current of queue) {
        const probe = { ...run, pos: current.pos };
        if (compactCanInteract(probe, target)) return current.path;
        for (const step of stepLabels) {
            const [, dx, dy] = step;
            const x = current.pos % width + dx;
            const pos = current.pos + dx + dy * width;
            if (x < 0 || x >= width || seen.has(pos) || !compactWalkable(probe, pos)) continue;
            queue.push({ pos, path: [...current.path, step] });
            seen.add(pos);
        }
    }
    throw new Error('No route to ' + target);
}
function responseFor(page: Page, command: string) {
    return page.waitForResponse(r => new URL(r.url()).pathname === api && r.request().method() === 'POST'
        && r.request().postDataJSON().command.type === command, { timeout: 35_000 });
}
async function walk(page: Page, info: TestInfo, run: CompactRun, target: CompactSite) {
    const board = page.locator('.compact-compound');
    if (!mobile(info)) await page.locator('.compact-viewport').focus();
    for (const [label, , , key] of path(run, target)) {
        const result = responseFor(page, 'step');
        if (mobile(info)) await button(page, label).tap();
        else await page.keyboard.press(key);
        const reply = await result;
        expect(reply.status(), await reply.text()).toBe(200);
        run = ((await reply.json()) as CaseReply).case.operation!;
        await expect(board).toHaveAttribute('data-pos', String(run.pos));
        await expect(button(page, 'Move up')).toBeEnabled();
    }
    return run;
}
async function readScene(page: Page, info: TestInfo, screenshot = 'compact-story') {
    const scene = page.getByRole('dialog', { name: /visual novel scene$/ });
    await expect(scene).toBeVisible();
    const title = await scene.getAttribute('aria-label');
    await expect(page.getByRole('dialog').filter({ visible: true })).toHaveCount(1);
    await scene.screenshot({ path: info.outputPath(screenshot + '.png'), animations: 'disabled' });
    for (let i = 0; i < 48 && await scene.isVisible(); i++) {
        const resume = scene.getByRole('button', { name: 'Resume battle' });
        if (await resume.isVisible()) { await press(resume, info); break; }
        // A final touch must not also activate an underlying replay or choice.
        if (await scene.getAttribute('aria-label') !== title) throw new Error('A second scene opened under the same gesture.');
        const area = await scene.boundingBox();
        if (!area) break;
        const x = area.x + area.width * .47, y = area.y + area.height * .42;
        if (mobile(info)) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
        // The standard VN protects the next page from an immediately repeated tap.
        await page.waitForTimeout(230);
    }
    await expect(scene).toBeHidden();
}

function neighbors(pos: number) {
    const x = pos % 12, y = Math.floor(pos / 12);
    const offsets = x % 2 ? [[1, 1], [1, 0], [0, -1], [-1, 0], [-1, 1], [0, 1]]
        : [[1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [0, 1]];
    return offsets.map(([dx, dy]) => [x + dx, y + dy]).filter(([x, y]) => x >= 0 && x < 12 && y >= 0 && y < 10)
        .map(([x, y]) => y * 12 + x);
}
function distance(a: number, b: number) {
    const q = a % 12 - b % 12;
    const r = Math.floor(a / 12) - Math.floor(a % 12 / 2) - Math.floor(b / 12) + Math.floor(b % 12 / 2);
    return Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
}
function nextCombatTile(session: Fight) {
    const queue = [{ pos: session.player.pos, path: [] as number[] }];
    const seen = new Set([session.player.pos, ...session.environment.blockedTiles]);
    for (const item of queue) {
        for (const tile of neighbors(item.pos)) {
            if (tile === session.enemy.pos) return item.path[0] ?? tile;
            if (!seen.has(tile)) { seen.add(tile); queue.push({ pos: tile, path: [...item.path, tile] }); }
        }
    }
    return null;
}
async function playFight(page: Page, info: TestInfo, initial: Fight, status?: () => Promise<CaseReply>,
    tactic: 'normal' | 'counter-frenzy' | 'hold' = 'normal') {
    const counterFrenzy = tactic === 'counter-frenzy';
    let session = initial;
    const arena = page.locator('.mission-arena-fight');
    await expect(arena).toBeVisible();
    const commands = arena.locator('.shinobi-command-bar');
    const wait = commands.getByRole('button', { name: /^Wait\b/ });
    for (let turn = 0; turn < 65 && session.status === 'active'; turn++) {
        await expect(wait).toBeEnabled({ timeout: 25_000 });
        if (tactic === 'hold') {
            const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/solo-pve/action'
                && r.request().postDataJSON()?.type === 'wait', { timeout: 25_000 });
            await press(wait, info);
            const result = await (await response).json();
            expect(result.applied).toBe(true);
            session = result.session;
            continue;
        }
        if ((session.bossForms?.seq ?? 0) > (initial.bossForms?.seq ?? 0)) {
            await readScene(page, info, 'boss-reveal');
            if (status) expect((await status()).session).toMatchObject({
                sessionId: session.sessionId, version: session.version, round: session.round, ap: session.ap,
            });
            initial = session;
        }
        const ready = arena.locator('button[id^="mission-jutsu-select-"]:enabled:not(.jutsu-on-cooldown)').filter({ visible: true }).and(arena.locator('button:not(#mission-jutsu-select-starter-universal-flicker)'));
        const flicker = arena.locator('#mission-jutsu-select-starter-universal-flicker:enabled:not(.jutsu-on-cooldown)');
        if (distance(session.player.pos, session.enemy.pos) > 4 && await flicker.isVisible()) {
            await press(flicker, info);
            const moves = arena.locator('button.hex-tile.dash-target-tile');
            await expect(moves.first()).toBeVisible();
            const cells = await moves.evaluateAll(tiles => tiles.map(tile => Number(tile.getAttribute('data-tile'))));
            const dest = cells.sort((a, b) => distance(a, session.enemy.pos) - distance(b, session.enemy.pos))[0];
            const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/solo-pve/action'
                && r.request().postDataJSON()?.type === 'jutsu', { timeout: 25_000 });
            await press(arena.locator('button.hex-tile[data-tile="' + dest + '"]'), info);
            const result = await (await response).json();
            expect(result.applied).toBe(true);
            session = result.session;
            continue;
        }
        // Kat opens with Magma Frenzy. Attack spam lets her keep the
        // overclock, lifesteal and both damage buffs for the whole burst.
        const clear = commands.getByRole('button', { name: /^Clear\b/ });
        if (counterFrenzy && session.round === 2 && await clear.isEnabled()) {
            const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/solo-pve/action'
                && r.request().postDataJSON()?.type === 'clear', { timeout: 25_000 });
            await press(clear, info);
            await press(arena.locator('button.hex-tile[data-tile="' + session.enemy.pos + '"]'), info);
            const result = await (await response).json();
            expect(result.applied).toBe(true);
            session = result.session;
            continue;
        }
        const options = await ready.evaluateAll(nodes => nodes.map(el => el.getAttribute('title')?.split(' |')[0]));
        const forged = endgame.savedBloodlines[0].jutsus;
        const priorities = counterFrenzy ? ['Molten Rainfall', 'Ash Cloud Breaker', 'Cinderfang Lance', 'Cinder Shot',
            'Emberdraw Bolt', 'Emberheart Kindling', 'Crater Lance', 'Obsidian Afterglow', 'Blazing Dragon Arc', 'Lava Burst Coffin']
            : [forged[3].name, forged[2].name, 'Stone Eye Mirage', forged[0].name, 'Obsidian Edge',
            'Cinder Shot', 'Ash Cloud Breaker', 'Cinderfang Lance',
            'Emberheart Kindling', forged[1].name, 'Flash Step Counter', 'Torrent Chain Slash',
            'Voltaic Surge Focus', 'Raikou Knee Strike', 'Stone Needle Volley', 'Meteor Axe Kick'];
        const ordered = options.map((name, idx) => ({ idx, rank: priorities.includes(name ?? '') ? priorities.indexOf(name ?? '') : 100 }))
            .sort((a, b) => a.rank - b.rank);
        const jutsu = ready.nth(ordered[0]?.idx ?? 0);
        const cast = distance(session.player.pos, session.enemy.pos) <= 4 && options.length > 0;
        const tile = cast ? session.enemy.pos : nextCombatTile(session);
        const attack = tile === session.enemy.pos;
        const move = cast ? jutsu : commands.getByRole('button', { name: attack ? /^Attack\b/ : /^Move\b/ });
        const enabled = tile != null && await move.isEnabled();
        const type = cast ? 'jutsu' : enabled ? attack ? 'basicAttack' : 'move' : 'wait';
        const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/solo-pve/action'
            && r.request().method() === 'POST' && r.request().postDataJSON()?.type === type, { timeout: 30_000 });
        if (enabled) {
            await press(move, info);
            await press(arena.locator('button.hex-tile[data-tile="' + tile + '"]'), info);
        } else await press(wait, info);
        const reply = await response;
        expect(reply.ok(), await reply.text()).toBeTruthy();
        const result = await reply.json();
        expect(result.applied).toBe(true);
        session = result.session;
    }
    expect(session.status).toBe('done');
    expect(session.winner).toBe(tactic === 'hold' ? 'enemy' : 'player');
    const complete = page.getByRole('dialog', { name: 'Compact encounter result' });
    await expect(complete).toBeVisible();
    await press(complete.getByRole('button', { name: 'Return to the case' }), info);
    await expect(arena).toBeHidden();
    return session;
}

test('optional Academy dispatch persists and cannot grant duplicate intel', async ({ request, page }, info) => {
    const p = await player(request, page, info, 5, 59);
    await press(button(page, 'Read the dispatch'), info);
    const scenes = page.getByRole('dialog', { name: /visual novel scene/i });
    await expect(scenes).toBeVisible();
    await expect(scenes.getByText('Ritsu', { exact: true })).toHaveCount(0);
    await expect(scenes.getByRole('img', { name: /Ritsu/i })).toHaveCount(0);
    await readScene(page, info);
    await press(button(page, 'Remember the split seal'), info);
    await expect(page.getByText(/duplicate dispatch stays/i)).toBeVisible();
    const before = await p.status();
    expect(before.case.impression).toBe('seal');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByText(/duplicate dispatch stays/i)).toBeVisible({ timeout: 45_000 });
    expect(p.introVisits()).toBeGreaterThan(0);
    expect((await p.status()).case).toEqual(before.case);
    expect(p.errors).toEqual([]);
});

test('veteran skips cameo, meets Ritsu, restores pending choice and replays without changing it', async ({ request, page }, info) => {
    const p = await player(request, page, info, 100, 59);
    await press(button(page, 'Meet the courier'), info);
    await readScene(page, info);
    const requestStart = responseFor(page, 'start-fight');
    await press(button(page, 'Duel Ritsu'), info);
    const start = await (await requestStart).json() as CaseReply;
    expect(start.session).toBeTruthy();
    await playFight(page, info, start.session!);
    await expect(button(page, /^Question/)).toBeVisible();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await press(button(page, /^Turn ·/), info);
    await expect(button(page, 'Read the aftermath')).toBeVisible();
    const before = await p.status();
    expect(before.case.disposition).toBe('turn');
    await press(page.locator('.compact-history summary'), info);
    await press(button(page, /^Replay:/), info);
    await readScene(page, info);
    expect((await p.status()).case).toEqual(before.case);
    expect(p.errors).toEqual([]);
});

test('default entry without the enemy dispatch, real Kuroto reload, extraction reply loss, single credit and unchanged earnings after relogin', async ({ request, page }, info) => {
    const state: CompactCampaign = {
        ...emptyCompactCampaign(), phase: 'complete', started: true, revision: 25, disposition: 'question',
        story: { chapter: 100, completed: [...COMPACT_CHAPTERS], ending: 'enemy', dossier: [] },
        extracted: { runId: 'story', route: 'front', at: Date.now() },
        world: { cycle: compactCycleOf(Date.now()), ruler: 'caldera', clues: { who: 'caldera-orders', where: 'caldera-wagons' } },
    };
    const p = await player(request, page, info, 100, 58, state);
    const wallet = (character: Json) => Object.fromEntries([
        'ryo', 'fateShards', 'hollowShards', 'unspentStats', 'inventory', 'itemStacks', 'jutsuMastery', 'totalAiKills', 'aiKills',
        'defeatedAiIds', 'unlockedAchievements', 'rewardedAchievements', 'completedQuestIds', 'dailyMissionsCompleted',
        'pendingCombatMissionClaims', 'clanPoints', 'storyProgress', 'completedEvents',
    ].map(key => [key, character[key]]));
    await press(button(page, 'Observe the front gate'), info);
    await expect(button(page, /^Front gate/)).toBeEnabled();
    const before = await p.read(), initial = await p.status();
    const enter = responseFor(page, 'world-breach');
    await press(button(page, /^Front gate/), info);
    const started = await (await enter).json() as CaseReply;
    await expect(page.locator('.compact-player')).toBeVisible();
    await expect(button(page, 'Move up')).toBeEnabled();
    await page.locator('.compact-compound').screenshot({ path: info.outputPath('war-compound.png') });
    const atWatch = await walk(page, info, started.case.operation!, 'watch');
    expect(compactCanInteract(atWatch, 'watch')).toBe(true);
    const openGate = responseFor(page, 'act');
    await press(button(page, 'Inspect watch signal'), info);
    let run = ((await (await openGate).json()) as CaseReply).case.operation!;
    if (run.alert === 'lockdown') {
        await walk(page, info, run, 'bell');
        const cut = responseFor(page, 'act');
        await press(button(page, 'Disable alarm cord'), info);
        run = ((await (await cut).json()) as CaseReply).case.operation!;
    }
    await walk(page, info, run, 'commander');
    const face = responseFor(page, 'start-fight');
    await press(button(page, 'Confront Kuroto'), info);
    await readScene(page, info);
    const fight = (await (await face).json() as CaseReply).session!;
    await expect(page.locator('.mission-arena-fight')).toBeVisible();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('.mission-arena-fight')).toBeVisible({ timeout: 35_000 });
    const resumed = await p.status();
    expect(resumed.session?.sessionId).toBe(fight.sessionId);
    await playFight(page, info, resumed.session!, p.status);
    const defeated = await p.status();
    expect(defeated.case.phase).toBe('compound');
    expect(defeated.case.operation?.defeated).toBe(true);
    expect(defeated.case.world?.receipt).toBeUndefined();
    expect(defeated.cycle.qualifyingExtractions).toBe(initial.cycle.qualifyingExtractions);
    await walk(page, info, defeated.case.operation!, 'exit');
    const extraction = await p.status();
    let lost = false;
    await page.route('**/api/story/compact', async route => {
        if (!lost && route.request().method() === 'POST' && route.request().postDataJSON().command.type === 'world-extract') {
            const committed = await route.fetch({ maxRetries: API_CONNECTION_RETRIES });
            expect(committed.status()).toBe(200);
            lost = true;
            return route.abort('failed');
        }
        return route.fallback();
    });
    await press(button(page, 'Extract and back The Iron Seal'), info);
    await expect(button(page, 'Refresh case')).toBeVisible();
    expect(lost).toBe(true);
    const retry = await request.post(api, { headers: p.headers, data: { playerName: p.name, revision: extraction.case.revision,
        command: { type: 'world-extract', support: 'census' } } });
    expect(retry.status()).toBe(200);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Last operation extracted · counted: backed The Iron Seal. The review hasn’t settled yet.', { exact: true })).toBeVisible();
    const done = await p.status();
    expect(done.case.world?.receipt).toMatchObject({ operationId: run.id, counted: true, support: 'iron' });
    expect(done.case.world?.rivalTip).toBeUndefined();
    expect(done.cycle.qualifyingExtractions).toBe(initial.cycle.qualifyingExtractions + 1);
    await p.sync();
    const relogged = await p.relogin();
    expect(wallet(relogged.character)).toEqual(wallet(before.character));
    expect(relogged.missionProgress).toEqual(before.missionProgress);
    expect(relogged.character.unlockedAchievements).not.toContain('pve-first');
    expect(relogged.character.compactCase).toEqual(done.case);
    expect(p.errors).toEqual([]);
});

async function openCaseMap(page: Page, info: TestInfo) {
    await press(button(page, 'Close case'), info);
    const map = button(page, 'World Map');
    if (!await map.isVisible()) await press(button(page, /Open menu|Show menu/).first(), info);
    await press(map.first(), info);
    const shell = page.locator('.app-shell[data-screen="worldMap"]');
    const enter = button(page, 'Enter World Map');
    await expect(shell.or(enter).first()).toBeVisible({ timeout: 35_000 });
    if (await enter.isVisible()) await press(enter, info);
    const back = button(page, /Return to Sector 59\b/);
    await expect.poll(async () => await back.isVisible() || await page.locator('.continuous-world-map').isVisible()).toBe(true);
    if (await back.isVisible()) await press(back, info);
}

test('lost opening acknowledgement: refresh projects Ritsu onto the same map without a reload', async ({ request, page }, info) => {
    const p = await player(request, page, info, 100, 59);
    let commits = 0;
    await page.route('**/api/story/compact', async route => {
        if (route.request().method() !== 'POST' || route.request().postDataJSON().command.type !== 'begin') return route.fallback();
        const committed = await route.fetch({ maxRetries: API_CONNECTION_RETRIES });
        expect(committed.status()).toBe(200);
        commits++;
        return route.abort('failed');
    });
    await press(button(page, 'Meet the courier'), info);
    await readScene(page, info);
    await expect(button(page, 'Refresh case')).toBeVisible();
    const stored = await p.status();
    expect(stored.case.phase).toBe('rival');
    await press(button(page, 'Refresh case'), info);
    await expect(button(page, 'Duel Ritsu')).toBeEnabled();
    await openCaseMap(page, info);
    const marker = button(page, 'The Compact: Ritsu');
    await expect(marker).toBeVisible({ timeout: 25_000 });
    await expect(marker.locator('img.world-standing-figure')).toHaveAttribute('src', /\/world-figures\/v1\/ritsu\.webp/);
    await marker.scrollIntoViewIfNeeded();
    await page.waitForTimeout(1500);
    const spot = await marker.boundingBox();
    if (spot) await page.screenshot({ path: info.outputPath('ritsu-on-road.png'),
        clip: { x: Math.max(0, spot.x - 150), y: Math.max(0, spot.y - 120), width: 340, height: 240 } });
    await press(marker, info);
    await expect(page.getByRole('dialog', { name: 'Ritsu' }).getByRole('button', { name: 'Duel Ritsu' })).toBeEnabled();
    expect((await p.status()).case).toEqual(stored.case);
    expect(commits).toBe(1);
    expect(p.errors).toEqual([]);
});

test('two tabs: reopening a stale case updates its map contact without an extra write or reload', async ({ request, page }, info) => {
    const p = await player(request, page, info, 100, 59);
    const other = await page.context().newPage();
    other.on('pageerror', error => p.errors.push(error.message));
    await other.goto('/#/logbook', { waitUntil: 'domcontentloaded' });
    const gate = button(other, 'Continue as ' + p.name);
    const open = button(other, 'Open case');
    await expect(gate.or(open).filter({ visible: true }).first()).toBeVisible({ timeout: 45_000 });
    await dismissStartupNotices(other);
    if (await gate.isVisible()) await press(gate, info);
    await expect(open).toBeVisible({ timeout: 45_000 });
    await dismissStartupNotices(other);
    await press(open, info);
    await expect(button(other, 'Meet the courier')).toBeEnabled();
    await page.bringToFront();
    await press(button(page, 'Meet the courier'), info);
    await readScene(page, info);
    await expect(button(page, 'Duel Ritsu')).toBeEnabled();
    const current = await p.status();
    await other.bringToFront();
    await press(button(other, 'Close case'), info);
    await press(open, info);
    await expect(button(other, 'Duel Ritsu')).toBeEnabled();
    await openCaseMap(other, info);
    await press(button(other, 'The Compact: Ritsu'), info);
    await expect(other.getByRole('dialog', { name: 'Ritsu' }).getByRole('button', { name: 'Duel Ritsu' })).toBeEnabled();
    expect((await p.status()).case).toEqual(current.case);
    expect(p.errors).toEqual([]);
});

test('expired operative decision stays in the dossier and promises no current operation benefits', async ({ request, page }, info) => {
    const state: CompactCampaign = {
        ...emptyCompactCampaign(), phase: 'complete', started: true, revision: 33,
        story: { chapter: 100, completed: [...COMPACT_CHAPTERS], ending: 'truce', dossier: [] },
        extracted: { runId: 'finale', route: 'front', at: Date.now() - 10 * 86400_000 },
        world: { cycle: compactCycleOf(Date.now()) - 1, ruler: 'caldera', clues: {}, contact: 'pending' },
    };
    const p = await player(request, page, info, 100, 58, state);
    const credited = (await p.status()).cycle!.qualifyingExtractions;
    await expect(page.getByText(/for your dossier only/)).toBeVisible();
    await expect(page.getByText(/Divert the next patrol|One service favor|Confirm the commander/)).toHaveCount(0);
    // The successor line is this week's shared review, so it reflects what
    // earlier specs on this server extracted, not this player's dossier.
    await expect(page.getByText('Likely successor:')).toHaveCount(credited ? 1 : 0);
    await expect(button(page, 'Release')).toBeEnabled();
    await expect(button(page, 'Question')).toBeEnabled();
    await press(button(page, 'Turn'), info);
    await expect(button(page, 'Open current operation brief')).toBeEnabled();
    await press(button(page, 'Open current operation brief'), info);
    await expect.poll(async () => (await p.status()).case.world?.cycle).toBe(compactCycleOf(Date.now()));
    const current = await p.status();
    expect(current.case.world?.contact).toBeUndefined();
    expect(current.case.world?.clues).toEqual({});
    expect(current.case.story?.dossier.some(entry => entry.endsWith('-turn'))).toBe(true);
    expect(current.cycle.qualifyingExtractions).toBe(credited);
    expect(p.errors).toEqual([]);
});

test('world contact finds the convoy clues, returns to the Logbook, and reads the classic aftermath', async ({ page, request }, info) => {
    const state: CompactCampaign = {
        ...emptyCompactCampaign(), phase: 'investigation', started: true, revision: 7, disposition: 'release',
        story: { chapter: 25, completed: [15], dossier: [] },
    };
    await page.addInitScript(() => localStorage.setItem('vnReaderMode.v1', 'classic'));
    // The evidence marker stands at the checkpoint post. Start the player
    // there: a phone's camera, centred on the default spawn, does not reach it.
    const p = await player(request, page, info, 100, 59, state, COMPACT_CHECKPOINT_TILE);
    await openCaseMap(page, info);
    const marker = button(page, 'The Compact: Compact evidence');
    await expect(marker).toBeVisible({ timeout: 25_000 });
    await expect(page.locator('.continuous-world-map')).toHaveAttribute('aria-busy', 'false');
    await expect(marker).toBeInViewport();
    await page.screenshot({ path: info.outputPath('field-contact.png') });
    await press(marker, info);
    const modal = page.getByRole('dialog', { name: 'Compact evidence' });
    await expect(modal).toBeVisible();
    await press(modal.getByRole('button', { name: 'Check the wheel marks' }), info);
    await expect(modal.getByRole('button', { name: 'Check the wheel marks' })).toHaveCount(0);
    expect((await p.status()).case.clues.where).toBe('convoy-wheel-scar');
    await press(modal.getByRole('button', { name: 'Compare the duplicate tally' }), info);
    await expect(button(page, 'Read the aftermath')).toBeVisible();
    await press(button(page, 'Read the aftermath'), info);
    const scene = page.getByRole('dialog', { name: 'Compact story' });
    await expect(scene).toBeVisible();
    await expect(scene.getByText(/Claim reward|Begin battle/)).toHaveCount(0);
    await scene.screenshot({ path: info.outputPath('classic-story.png') });
    for (let step = 0; step < 30 && await scene.isVisible(); step++) {
        await press(scene.locator('.vn-controls button').last(), info);
        await page.waitForTimeout(225);
    }
    await expect(scene).toBeHidden();
    await expect.poll(async () => (await p.status()).case.story?.completed).toContain(25);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(button(page, 'Close case')).toBeVisible();
    expect((await p.status()).case.story?.completed).toEqual([15, 25]);
    expect(p.errors).toEqual([]);
});

for (const truce of [false, true]) test(truce ? 'Turn and truce: spend one favor, then keep the signed page' : 'whole campaign: all eight chapters, actual encounters and an irreversible ending before the world brief', async ({ page, request }, info) => {
    test.setTimeout(480_000);
    // No Academy memory, no progress injected. Run both the allied service route
    // (desktop) and the least-helpful choices with only the front gate (touch).
    const allied = !truce && !mobile(info);
    let favorSpent = false;
    const p = await player(request, page, info, 100, 59, undefined, undefined, false, true);
    const credited = p.weekly!;
    // Use normal map travel and its server-settled location. Changing only the
    // save's sector never grants authority to meet a contact in another sector.
    const arrive = async (sector: number) => {
        const before = await p.status();
        expect(before.case.encounter).toBeUndefined();
        expect(before.case.operation).toBeUndefined();
        const trip = await request.post('/api/player/travel', { headers: p.headers, data: { destinationSector: sector, mode: 'map' } });
        expect(trip.status(), await trip.text()).toBe(200);
        await expect.poll(async () => (await (await request.get('/api/player/world-move', { headers: p.headers })).json()).sector,
            { timeout: 15_000 }).toBe(sector);
        expect((await p.read()).character.compactCase).toEqual(before.case);
        await page.reload({ waitUntil: 'domcontentloaded' });
        const gate = button(page, 'Continue as ' + p.name);
        const journal = page.locator('.compact-casebook');
        await expect(gate.or(journal).filter({ visible: true }).first()).toBeVisible({ timeout: 35_000 });
        await dismissStartupNotices(page);
        if (await gate.isVisible()) await press(gate, info);
        await expect(journal).toBeVisible();
        await ensureCaseOpen(page, info);
    };
    const choose = async (label: string | RegExp, type: string): Promise<CaseReply> => {
        const response = responseFor(page, type);
        await press(button(page, label), info);
        const reply = await response;
        expect(reply.status(), await reply.text()).toBe(200);
        return reply.json();
    };
    const breach = async () => {
        const service = allied || (truce && !favorSpent);
        if (!service) await expect(button(page, /^Service stair/)).toHaveCount(0);
        const start = await choose(service ? /^Service stair/ : /^Front gate/, 'breach');
        const run = start.case.operation!;
        expect(run.route).toBe(service ? 'service' : 'front');
        if (truce && service) {
            expect(start.case.story?.favorSpent).toBe(true);
            favorSpent = true;
        }
        await expect(page.locator('.compact-player')).toBeVisible();
        await walk(page, info, run, 'bell');
        const cut = await choose('Disable alarm cord', 'act');
        expect(cut.case.operation?.bellCut).toBe(true);
        await walk(page, info, cut.case.operation!, 'commander');
        return cut.case.operation!;
    };
    const leave = async (run: CompactRun) => {
        await walk(page, info, run, compactPursuit(run) ? 'bell' : 'exit');
        const outside = await choose('Extract', 'extract');
        expect(outside.case.extracted?.runId).toBe(run.id);
        expect(outside.case.phase).toBe('chapter-end');
        expect(outside.cycle).toBeUndefined();
        return outside;
    };
    const chapter = async (label: string) => {
        await press(button(page, 'Read the chapter'), info);
        await readScene(page, info, label);
    };
    const aftermath = async (label: string) => {
        await press(button(page, 'Read the aftermath'), info);
        await readScene(page, info, label + '-after');
        await expect(button(page, 'Read the chapter')).toBeVisible();
    };
    await press(button(page, 'Meet the courier'), info);
    await readScene(page, info, 'meeting');
    const duel = await choose('Duel Ritsu', 'start-fight');
    await playFight(page, info, duel.session!);
    await choose(truce ? /^Turn ·/ : allied ? /^Release ·/ : /^Question ·/, 'choose');
    await aftermath('meeting');
    await chapter('convoy');
    await choose('Check the wheel marks', 'inspect');
    await choose('Compare the duplicate tally', 'inspect');
    await aftermath('convoy');
    await arrive(60);
    await chapter('rematch');
    if (allied) await choose('Hear Ritsu out at the wagon', 'story-decision');
    else {
        await choose('Take the rematch', 'story-decision');
        const next = await choose('Rematch Ritsu', 'start-fight');
        await playFight(page, info, next.session!);
    }
    await aftermath('rematch');
    await chapter('outpost');
    if (allied || truce) await choose('Question the waiting carter', 'inspect');
    await arrive(58);
    await choose('Watch the change of guard', 'inspect');
    const small = await breach();
    expect(small.purpose).toBe('outpost');
    const outpostFight = responseFor(page, 'start-fight');
    await press(button(page, 'Confront Kat'), info);
    await readScene(page, info, 'outpost-gate');
    await playFight(page, info, (await (await outpostFight).json() as CaseReply).session!);
    const gate = (await p.status()).case.operation!;
    await walk(page, info, gate, compactPursuit(gate) ? 'bell' : 'exit');
    const report = await choose('Extract', 'extract');
    expect(report.case.phase).toBe('decision');
    await choose(allied || truce ? 'Keep Ritsu’s name out of the report' : 'Name Ritsu in the report', 'story-decision');
    await aftermath('outpost');
    await chapter('terms');
    await choose('Read Kuroto’s seal', 'inspect');
    await arrive(61);
    await choose('Read the corridor manifest', 'inspect');
    await arrive(57);
    await choose('Read the rejected Census slate', 'inspect');
    await aftermath('terms');
    await chapter('promise');
    await choose(allied ? 'Destroy the pass to protect the families' : 'Keep the pass to defend the carter', 'story-decision');
    await aftermath('promise');
    await arrive(58);
    await chapter('scout');
    await press(button(page, /^Speak to Ritsu about the exit/), info);
    await readScene(page, info, 'intent');
    await choose(allied ? 'Ask Ritsu to watch the stair' : 'Tell Ritsu you’ll go alone', 'story-decision');
    await choose('Sight the archive vent', 'inspect');
    await choose('Mark the lower stair', 'inspect');
    await breach();
    const plans = await choose('Copy the plans', 'survey');
    expect(plans.case.story?.completed).not.toContain(85);
    expect(plans.case.story?.intent).toBe(allied ? 'trust' : 'prepare-alone');
    await leave(plans.case.operation!);
    await press(button(page, 'Read the aftermath'), info);
    await readScene(page, info, 'scout-aftermath');
    await press(button(page, 'Read the chapter'), info);
    await readScene(page, info, 'finale');
    const finale = await breach();
    expect(finale.purpose).toBe('finale');
    const entrance = responseFor(page, 'start-fight');
    await press(button(page, 'Confront Kuroto'), info);
    await readScene(page, info, 'confrontation');
    const fight = (await (await entrance).json() as CaseReply).session!;
    await playFight(page, info, fight, p.status);
    const win = await p.status();
    expect(win.case.story?.ending).toBeUndefined();
    expect(win.case.story?.completed).not.toContain(100);
    expect(win.cycle).toBeUndefined();
    const outside = await leave(win.case.operation!);
    expect(outside.case.story?.ending).toBe(truce ? 'truce' : allied ? 'ally' : 'enemy');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(button(page, 'Speak to Ritsu')).toBeVisible();
    await expect(button(page, 'Open current operation brief')).toHaveCount(0);
    await press(button(page, 'Speak to Ritsu'), info);
    await readScene(page, info, 'ending');
    await expect(button(page, 'Open current operation brief')).toBeVisible();
    const finished = await p.status();
    expect(finished.case.phase).toBe('complete');
    expect(finished.case.story?.completed).toEqual(COMPACT_CHAPTERS);
    expect(finished.cycle.qualifyingExtractions).toBe(credited);
    await expect(page.getByText('Likely successor:')).toHaveCount(credited ? 1 : 0);
    await press(page.locator('.compact-history summary'), info);
    await press(button(page, /^Replay: The seat goes empty/), info);
    await readScene(page, info, 'replayed-ending');
    expect((await p.status()).case).toEqual(finished.case);
    const brief = await choose('Open current operation brief', 'world-brief');
    expect(brief.case.world?.ruler).toBe('caldera');
    expect(brief.case.story).toEqual(finished.case.story);
    expect(p.errors).toEqual([]);
});

test('older expedition retains its commander, patrol and exit without voting in a new review', async ({ request, page }, info) => {
    // Simulate a sign-in after rollover, not a clock/authority change while playing.
    const clan = mobile(info) ? 'census' : 'iron';
    const hold = COMPACT_HIDEOUTS[clan];
    const cycle = compactCycleOf(Date.now()) - 1;
    const run: CompactRun = { ...createCompactRun('earlier-' + clan, clan, 'front'), guarded: true,
        purpose: 'world', cycle, cutoff: compactCutoff(cycle), siteRules: undefined };
    const original: CompactCampaign = {
        ...emptyCompactCampaign(), phase: 'compound', started: true, revision: 31, operation: run,
        story: { chapter: 100, completed: [...COMPACT_CHAPTERS], ending: 'truce', dossier: [] },
        extracted: { runId: 'story', route: 'front', at: run.cutoff! - 1 },
        world: { cycle, ruler: clan, clues: { who: 'contact', where: 'orders', access: clan + '-front' } },
    };
    const p = await player(request, page, info, 100, hold.sector, original);
    const credited = (await p.status()).cycle!.qualifyingExtractions;
    const map = page.locator('.compact-compound');
    await expect(map.getByText(hold.title, { exact: true })).toBeVisible();
    await expect(map.getByText(/Old review/)).toBeVisible();
    await expect(button(page, 'Move up')).toBeEnabled();
    await map.screenshot({ path: info.outputPath(clan + '-compound.png') });
    const use = async (label: string) => {
        const action = responseFor(page, 'act');
        await press(button(page, label), info);
        const reply = await action;
        expect(reply.status(), await reply.text()).toBe(200);
        return ((await reply.json()) as CaseReply).case.operation!;
    };
    let current = run;
    if (clan === 'census') {
        await walk(page, info, current, 'bell');
        current = await use('Inspect ' + hold.bellName.toLowerCase());
        expect(current).toMatchObject({ ambushTriggered: true, alert: 'lockdown', signalled: false });
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(button(page, 'Move up')).toBeEnabled();
        expect((await p.status()).case.operation).toEqual(current);
    }
    await walk(page, info, current, 'watch');
    current = await use('Inspect ' + hold.watchName.toLowerCase());
    expect(current.signalled).toBe(true);
    await walk(page, info, current, 'commander');
    const start = responseFor(page, 'start-fight');
    await press(button(page, 'Confront ' + hold.commander), info);
    await readScene(page, info, clan + '-confrontation');
    const response = await start;
    expect(response.status(), await response.text()).toBe(200);
    const battle = (await response.json()) as CaseReply;
    expect(battle.case.operation?.commander).toBe(hold.commanderId);
    await playFight(page, info, battle.session!, p.status);
    const won = (await p.status()).case.operation!;
    expect(won.defeated).toBe(true);
    await walk(page, info, won, compactPursuit(won) ? 'bell' : 'exit');
    await expect(button(page, /^Extract and back/)).toHaveCount(0);
    const finish = responseFor(page, 'world-extract');
    await press(button(page, 'Extract'), info);
    const extracted = await finish;
    expect(extracted.status(), await extracted.text()).toBe(200);
    const result = await p.status();
    expect(result.case.operation).toBeUndefined();
    expect(result.case.world?.receipt).toMatchObject({ operationId: run.id, reason: 'after-cutoff', counted: false });
    expect(result.case.story).toEqual(original.story);
    expect(result.cycle.qualifyingExtractions).toBe(credited);
    expect(p.errors).toEqual([]);
});

const outpostClues = { who: 'foreman-copy', where: 'convoy-verified-wagon', access: 'watch-change' };

for (const ending of ['ally', 'truce', 'enemy'] as const) test('weekly dispatch: ' + ending + ' changes play without granting rewards', async ({ page, request }, info) => {
    const week = compactCycleOf(Date.now());
    const state: CompactCampaign = {
        ...emptyCompactCampaign(), phase: 'complete', started: true, revision: 12,
        extracted: { runId: 'finale', route: 'front', at: 1 },
        story: { chapter: 100, completed: [...COMPACT_CHAPTERS], ending, dossier: [] },
        world: { cycle: week, ruler: 'caldera', clues: { who: 'caldera-orders', ...(ending === 'ally' ? {} : { access: 'caldera-front' }),
            ...(ending === 'enemy' ? {} : { where: 'caldera-wagons' }) } },
    };
    const p = await player(request, page, info, 100, 59, state, 61);
    const before = await p.read();
    const credited = (await p.status()).cycle!.qualifyingExtractions;
    await openCaseMap(page, info);
    const checkpoint = button(page, 'The Compact: Oath watch');
    await expect(checkpoint).toHaveAttribute('data-watch', 'caldera', { timeout: 25_000 });
    await expect(page.getByRole('dialog', { name: 'Oath watch' })).toHaveCount(0);
    await press(checkpoint, info);
    const note = page.getByRole('dialog', { name: 'Oath watch' });
    await expect(note).toContainText('red-sealed orders');
    const read = responseFor(page, 'world-rival');
    await press(note.getByRole('button', { name: 'Read Ritsu’s dispatch' }), info);
    expect((await read).status()).toBe(200);
    if (ending === 'enemy') {
        await expect(note).toContainText('lime road');
        expect((await p.status()).case.world?.clues.where).toBeUndefined();
        const check = responseFor(page, 'world-rival');
        await press(note.getByRole('button', { name: 'Compare the duty register' }), info);
        expect((await check).status()).toBe(200);
        await expect(note).toContainText('washed out');
    }
    const verified = await p.status();
    expect(verified.case.world?.rivalTip).toBe(ending === 'enemy' ? 'checked' : ending);
    if (ending === 'ally') expect(verified.case.world?.clues.access).toBe('caldera-ritsu-access');
    expect(verified.cycle.qualifyingExtractions).toBe(credited);
    await press(note.getByRole('button', { name: 'Open the case' }), info);
    const trip = await request.post('/api/player/travel', { headers: p.headers, data: { destinationSector: 58, mode: 'map' } });
    expect(trip.status(), await trip.text()).toBe(200);
    await expect.poll(async () => (await (await request.get('/api/player/world-move', { headers: p.headers })).json()).sector,
        { timeout: 15_000 }).toBe(58);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(button(page, 'Close case')).toBeEnabled({ timeout: 45_000 });
    await expect(button(page, /^Front gate/)).toBeEnabled();
    const enter = responseFor(page, 'world-breach');
    await press(button(page, ending === 'ally' ? /^Service stair/ : ending === 'truce' ? 'Enter during the patrol handover' : /^Front gate/), info);
    const started = await enter;
    expect(started.status(), await started.text()).toBe(200);
    const current = (await started.json() as CaseReply).case.operation!;
    expect(current).toMatchObject({ cycle: week, clan: 'caldera', route: ending === 'ally' ? 'service' : 'front' });
    if (ending === 'truce') {
        await expect(page.getByText('Outer patrol away · 14 moves left')).toBeVisible();
        await walk(page, info, current, 'watch');
        const after = (await p.status()).case.operation!;
        expect(after.alert).toBe('quiet');
        expect(after.patrolStep).toBeGreaterThan(8);
        expect(after.patrolStep).toBeLessThan(14);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(page.getByText(/Outer patrol away/)).toBeVisible({ timeout: 45_000 });
        expect((await p.status()).case.operation).toEqual(after);
    }
    const after = await p.read();
    expect(after.character).toMatchObject({ ryo: before.character.ryo, unspentStats: before.character.unspentStats,
        inventory: before.character.inventory, totalAiKills: before.character.totalAiKills });
    expect(p.errors).toEqual([]);
});

// Work points and residents load just after a sector opens and re-aim a phone's camera. It
// once jumped the map 30 to 80 px in one frame, so a tap on Kat landed on the ground and
// walked the player away. Adds a work point while Kat is pressed, then taps where Kat was
// as soon as the view has glided off that spot.
async function tapThroughGlide(page: Page) {
    await page.evaluate(() => {
        type Glide = { underPress: number; total: number; frame: number };
        (window as typeof window & { glide?: Promise<Glide> }).glide = new Promise((done, fail) => {
            const opened = performance.now();
            let live = 0, pressedAt = 0, lifted = false, start = { x: 0, y: 0 }, last = start, underPress = 0, frame = 0;
            const step = (now: number) => {
                const canvas = document.querySelector<HTMLElement>('.continuous-world-map[aria-busy=false] > canvas');
                const kat = document.querySelector<HTMLElement>('.compact-road-marker'), self = document.querySelector('.continuous-world-self');
                if (now - opened > 45_000) return fail(new Error(canvas ? 'the view never glided off Kat' : 'the sector map never went live'));
                requestAnimationFrame(step);
                if (!canvas || !kat || !self) return;
                const box = kat.getBoundingClientRect(), at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
                const touch = (type: string, on: HTMLElement) => on.dispatchEvent(new PointerEvent(type,
                    { bubbles: true, pointerId: 77, pointerType: 'touch', isPrimary: true, clientX: start.x, clientY: start.y }));
                // The first live frames place the map.
                if (++live < 3) return;
                if (live === 3) {
                    start = last = at;
                    pressedAt = now;
                    touch('pointerdown', kat);
                    const chunk = kat.closest<HTMLElement>('.continuous-world-chunk')!, ground = chunk.getBoundingClientRect(), me = self.getBoundingClientRect();
                    const work = document.createElement('div');
                    work.className = 'sector-life-point';
                    // From beside the player to three tiles off, on the side with room.
                    const side = me.x + me.width / 2 > innerWidth / 2 ? 0 : -3 * ground.width / 12;
                    work.style.cssText = 'position:absolute;transform:none;pointer-events:none;visibility:hidden;margin:0;width:25%;height:4%;'
                        + 'left:' + (me.x + me.width / 2 + side - ground.x) + 'px;top:' + (me.bottom - ground.y - ground.height * .04) + 'px';
                    chunk.append(work);
                    return;
                }
                const moved = Math.hypot(at.x - start.x, at.y - start.y);
                frame = Math.max(frame, Math.hypot(at.x - last.x, at.y - last.y));
                last = at;
                if (!lifted) {
                    underPress = Math.max(underPress, moved);
                    if (now - pressedAt > 350) { lifted = true; touch('pointerup', kat); }
                    return;
                }
                // Off Kat's 44 px marker: the same spot is bare ground now.
                if (Math.abs(at.x - start.x) < 26 && Math.abs(at.y - start.y) < 26) return;
                canvas.setPointerCapture = () => undefined; // a scripted pointer cannot be captured
                touch('pointerdown', canvas); touch('pointerup', canvas);
                canvas.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: start.x, clientY: start.y }));
                live = -Infinity;
                done({ underPress, total: moved, frame });
            };
            requestAnimationFrame(step);
        });
    });
    return () => page.evaluate(() => (window as typeof window & { glide?: Promise<{ underPress: number; total: number; frame: number }> }).glide!);
}

test('an active Kat contact shares one control with the separate Northroad duty post', async ({ page, request }, info) => {
    const week = compactCycleOf(Date.now());
    const state: CompactCampaign = {
        ...emptyCompactCampaign(), phase: 'complete', started: true, revision: 12,
        extracted: { runId: 'finale', route: 'front', at: 1 },
        story: { chapter: 100, completed: [...COMPACT_CHAPTERS], ending: 'ally', dossier: [] },
        world: { cycle: week, ruler: 'caldera', clues: {} },
    };
    await player(request, page, info, 100, 59, state);
    // A desktop view shows the whole sector, so its camera has nothing to aim at.
    const glide = mobile(info) ? await tapThroughGlide(page) : null;
    await openCaseMap(page, info);
    const moved = await glide?.();
    if (moved) {
        expect(moved.underPress, 'the map holds still under a press').toBeLessThan(1);
        expect(moved.frame, 'then it glides, never jumps').toBeLessThan(moved.total * .75);
    }
    const sign = page.locator('.compact-duty-post');
    await expect(sign).toHaveAttribute('data-watch', 'caldera');
    await expect(sign).toHaveCSS('pointer-events', 'none');
    await expect(page.locator('.compact-road-marker')).toHaveCount(1);
    // On a phone the tap aimed before the view moved has already opened Kat.
    if (!glide) await press(button(page, 'The Compact: Kat'), info);
    const contact = page.getByRole('dialog', { name: 'Kat' });
    await expect(contact.getByRole('button', { name: 'Confront Kat' })).toBeEnabled();
    await expect(contact).toContainText('red-sealed orders');
});

test('outpost defeat keeps the evidence and one-use help spent, including after a reload', async ({ page, request }, info) => {
    const state: CompactCampaign = {
        ...emptyCompactCampaign(), phase: 'compound', started: true, revision: 12, disposition: 'release',
        clues: outpostClues,
        operation: { ...createCompactRun('kat-defeat', 'caldera', 'front'), purpose: 'outpost',
            commander: 'kat', pos: compactAnchors('caldera').commander, bellCut: true, guarded: true },
        story: { chapter: 50, completed: COMPACT_CHAPTERS.filter(c => c < 50),
            dossier: ['foreman-copy', 'watch-change'], exchange: 'rematch', releaseHelp: true },
    };
    const p = await player(request, page, info, 50, 58, state);
    const reply = responseFor(page, 'start-fight');
    await press(button(page, 'Confront Kat'), info);
    await readScene(page, info);
    const battle = (await (await reply).json()) as CaseReply;
    await playFight(page, info, battle.session!, p.status, 'hold');
    const lost = (await p.status()).case;
    expect(lost).toMatchObject({ phase: 'investigation', disposition: 'release', clues: outpostClues, story: state.story });
    expect(lost.encounter).toBeUndefined();
    expect(lost.operation).toBeUndefined();
    expect(lost.extracted).toBeUndefined();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(button(page, /^Front gate/)).toBeEnabled({ timeout: 45_000 });
    expect((await p.status()).case).toEqual(lost);
    expect(p.errors).toEqual([]);
});

// These are progression fixtures, not a level-up simulation. Split exactly
// the earned points, six trained fire starters and Flicker, and no pet.
// L15/35 learn Ninjutsu first. L50 uses a Ninjutsu/Taijutsu-defense build
// and the character-creation Inferno bloodline against Kat's Magma Fang.
for (const level of [15, 35, 50] as const) test('rank fixture L' + level + ' plays the actual story encounter', async ({ page, request }, info) => {
    const outpost = level === 50;
    const run = { ...createCompactRun('kat-outpost', 'caldera', 'front'), purpose: 'outpost' as const,
        commander: 'kat', pos: compactAnchors('caldera').commander, bellCut: true };
    const state: CompactCampaign | undefined = level === 15 ? undefined : {
        ...emptyCompactCampaign(), phase: outpost ? 'compound' : 'rival', started: true, revision: 12, disposition: 'release',
        ...(outpost ? { operation: run, clues: outpostClues } : {}),
        story: { chapter: level, completed: COMPACT_CHAPTERS.filter(c => c < level), dossier: [], exchange: 'rematch' },
    };
    const p = await player(request, page, info, level, outpost ? 58 : level === 35 ? 60 : 59, state);
    if (level === 15) {
        await press(button(page, 'Meet the courier'), info);
        await readScene(page, info);
    }
    const response = responseFor(page, 'start-fight');
    await press(button(page, outpost ? 'Confront Kat' : level === 35 ? 'Rematch Ritsu' : 'Duel Ritsu'), info);
    if (outpost) await readScene(page, info);
    const fight = ((await (await response).json()) as CaseReply).session!;
    const ended = await playFight(page, info, fight, p.status, outpost ? 'counter-frenzy' : 'normal');
    const stored = await p.status();
    expect(stored.case.encounter).toBeUndefined();
    if (outpost) expect(stored.case.operation?.defeated).toBe(true);
    else expect(stored.case.phase).toBe(level === 15 ? 'choice' : 'chapter-end');
    expect(p.errors).toEqual([]);
    console.log('Rank encounter', { level, winner: ended.winner, round: ended.round, hp: (ended.player as { hp?: number }).hp });
});

for (const reason of ['counted', 'already-counted', 'after-cutoff'] as const) {
    test('world exit and saved receipt: ' + reason, async ({ request, page }, info) => {
        const counted = reason === 'counted', practice = reason === 'already-counted';
        const cycle = compactCycleOf(Date.now()) - Number(reason === 'after-cutoff');
        const run: CompactRun = { ...createCompactRun('exit-' + reason, 'caldera', 'front'), clan: 'caldera',
            purpose: 'world', cycle, cutoff: compactCutoff(cycle), guarded: true, signalled: true,
            defeated: true, pos: compactAnchors('caldera').exit };
        const state: CompactCampaign = {
            ...emptyCompactCampaign(), phase: 'compound', started: true, revision: 31, operation: run,
            story: { chapter: 100, completed: [...COMPACT_CHAPTERS], ending: 'ally', dossier: [] },
            extracted: { runId: 'story', route: 'front', at: 1 },
            world: { cycle, ruler: 'caldera', clues: { who: 'caldera-orders', where: 'caldera-wagons', access: 'caldera-front' },
                ...(practice ? { influencedCycle: cycle } : {}) },
        };
        const p = await player(request, page, info, 100, 58, state);
        const before = await p.status();
        await expect(button(page, /^Extract and back /)).toHaveCount(counted ? 2 : 0);
        await expect(button(page, /^Extract and undermine /)).toHaveCount(counted ? 1 : 0);
        await expect(button(page, /without backing/)).toHaveCount(0);
        const label = counted ? 'Extract and undermine Caldera Oath' : practice ? 'Extract · Practice only' : 'Extract';
        const finish = responseFor(page, 'world-extract');
        await press(button(page, label), info);
        const response = await finish;
        expect(response.status(), await response.text()).toBe(200);
        const receipt = 'Last operation extracted · ' + (counted ? 'counted: undermined Caldera Oath. The review hasn’t settled yet.'
            : practice ? 'not counted (practice only, already contributed).' : 'not counted (after review cutoff).');
        await expect(page.getByText(receipt, { exact: true })).toBeVisible();
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(page.getByText(receipt, { exact: true })).toBeVisible();
        const done = await p.status();
        expect(done.case.world?.receipt).toMatchObject({ operationId: run.id, support: 'undermine', reason, counted });
        expect(done.cycle.qualifyingExtractions).toBe(before.cycle.qualifyingExtractions + Number(counted));
        expect(done.cycle.support).toEqual(before.cycle.support);
        expect(p.errors).toEqual([]);
    });
}

// Hold only the actual village content download. The normal story host sees
// a pending receipt, and the local Express case still owns every decision.
async function delayedVillageScene(request: APIRequestContext, page: Page, info: TestInfo, cancel: boolean) {
    const classic = !mobile(info);
    if (classic) await page.addInitScript(() => localStorage.setItem('vnReaderMode.v1', 'classic'));
    const download = '**/assets/epilogues-moonshadow-*.json';
    const gate = Promise.withResolvers<void>();
    let attempts = 0;
    await page.route(download, async route => {
        attempts++;
        await gate.promise;
        await route.continue();
    });
    const state: CompactCampaign = {
        ...emptyCompactCampaign(), phase: 'chapter-intro', revision: 10, started: true,
        story: { chapter: 75, completed: [15, 25, 35, 50, 65], dossier: [], cover: 'cover' },
    };
    try {
        const p = await player(request, page, info, 100, 59, state, undefined, true);
        await expect.poll(() => attempts).toBe(1);
        await press(button(page, 'Read the chapter'), info);
        const scene = page.getByRole('dialog', { name: classic ? 'Compact story' : /The broken promise visual novel scene/i });
        await expect(scene).toBeVisible();
        const loaded = page.waitForResponse(download);
        gate.resolve();
        await (await loaded).finished();
        await expect(page.getByRole('dialog').filter({ visible: true })).toHaveCount(1);
        await expect(page.locator('.compact-casebook')).toHaveCount(1);
        await expect.poll(() => scene.evaluate(el => el.contains(document.activeElement))).toBe(true);
        if (cancel) {
            await press(scene.getByRole('button', { name: classic ? 'Skip visual novel scene' : 'Skip', exact: true }), info);
        } else {
            if (classic) {
                for (let step = 0; step < 12 && await scene.isVisible(); step++) {
                    await press(scene.locator('.vn-controls button').last(), info);
                    await page.waitForTimeout(225);
                }
            } else await readScene(page, info, 'delayed-village');
            const choose = button(page, 'Keep the pass to defend the carter');
            await expect(choose).toBeEnabled();
            await expect.poll(async () => (await p.status()).case.phase).toBe('decision');
            await expect(page.getByRole('dialog').filter({ visible: true })).toHaveCount(0);
            await press(choose, info);
        }
        const ending = classic ? page.locator('.visual-novel.admin-vn-play .act-label').filter({ hasText: /epilogue/i })
            : page.locator('.cvn-root');
        await expect(ending).toBeVisible();
        await expect(page.locator('.compact-casebook')).toHaveCount(0);
        const saved = (await p.status()).case;
        if (cancel) {
            expect(saved.phase).toBe('chapter-intro');
            expect(saved.story?.promise).toBeUndefined();
        } else expect(saved.story?.promise).toBe('keep-evidence');
        expect(attempts).toBe(1);
        expect(p.errors).toEqual([]);
    } finally { gate.resolve(); }
}

test('a late village ending waits through the Compact reader and its decision, then opens once', async ({ request, page }, info) => {
    await delayedVillageScene(request, page, info, false);
});

test('closing the Compact chapter releases the queued ending without making a decision', async ({ request, page }, info) => {
    await delayedVillageScene(request, page, info, true);
});

test('a late rift receipt waits for the duel, result and disposition before reaching the reader', async ({ request, page }, info) => {
    const state: CompactCampaign = {
        ...emptyCompactCampaign(), phase: 'rival', revision: 11, started: true,
        story: { chapter: 15, completed: [], dossier: [] },
    };
    const p = await player(request, page, info, 100, 59, state);
    // Add a pending delivery to this isolated account, not the client. The
    // server's real start-fight response is the first time the player sees it.
    const save = '/api/save/' + p.name;
    const current = await p.read();
    const seeded = await request.post(save + '?signal=1', { headers: { 'x-admin-password': ADMIN },
        data: { ...current, character: { ...current.character, riftFirstClears: { 'rift-legacy-echo': { at: 1 } } } } });
    expect(seeded.status(), await seeded.text()).toBe(200);
    expect((await request.post(save + '?ack=1', { headers: p.headers })).status()).toBe(200);
    const start = responseFor(page, 'start-fight');
    await press(button(page, 'Duel Ritsu'), info);
    const reply = await (await start).json();
    expect(reply.character.riftFirstClears).toHaveProperty('rift-legacy-echo');
    await expect(page.locator('.mission-arena-fight')).toBeVisible();
    await expect(page.locator('.cvn-root')).toHaveCount(0);
    await playFight(page, info, reply.session, p.status);
    const disposition = button(page, /^Turn ·/);
    await expect(disposition).toBeEnabled();
    await expect(page.locator('.cvn-root')).toHaveCount(0);
    await press(disposition, info);
    await expect(page.locator('.cvn-root')).toContainText('Senna Graveward');
    await expect(page.locator('.mission-arena-fight, .compact-casebook')).toHaveCount(0);
    expect((await p.status()).case.disposition).toBe('turn');
    expect(p.errors).toEqual([]);
});

const approaches = [
    { name: 'Iron freight', clan: 'iron', path: 'freight' },
    { name: 'Iron chain', clan: 'iron', path: 'chain' },
    { name: 'Sanctuary decoy then steady light', clan: 'census', path: 'decoy' },
    { name: 'War Compound watch cord', clan: 'caldera', path: 'signal' },
] as const satisfies readonly { name: string; clan: CompactClan; path: string }[];

for (const route of approaches) test('new hideout: ' + route.name, async ({ page, request }, info) => {
    const control = process.env.COMPACT_CHECKPOINT_CONTROL;
    test.skip(!control || process.env.COMPACT_FIXTURE_RULER !== route.clan, 'test-only local review fixture required');
    test.setTimeout(240_000);
    const hold = COMPACT_HIDEOUTS[route.clan];
    const touch = mobile(info);
    if (touch && route.path === 'freight') await page.setViewportSize({ width: 320, height: 740 });
    const firstSector = route.clan === 'caldera' ? 59 : hold.sector;
    const story: CompactCampaign['story'] = { chapter: 100, completed: [...COMPACT_CHAPTERS], dossier: [], ending: 'ally' };
    const p = await player(request, page, info, 100, firstSector, {
        ...emptyCompactCampaign(), phase: 'complete', story, started: true,
    });
    const choose = async (label: string, type: string) => {
        const response = responseFor(page, type);
        await press(button(page, label), info);
        const answer = await response;
        expect(answer.status(), await answer.text()).toBe(200);
        return (await answer.json() as CaseReply).case;
    };
    const reopen = async () => {
        await page.reload({ waitUntil: 'domcontentloaded' });
        const open = button(page, 'Open case'), close = button(page, 'Close case');
        const tomorrow = page.getByRole('dialog', { name: 'Daily Briefing' });
        await expect(open.or(close).or(tomorrow).filter({ visible: true }).first()).toBeVisible();
        await dismissStartupNotices(page);
        await ensureCaseOpen(page, info);
    };
    const dossier = await choose('Open current operation brief', 'world-brief');
    expect(dossier.world?.ruler).toBe(route.clan);
    for (const role of ['who', 'where', 'access'] as const) {
        const lead = compactWorldLeads(route.clan).find(lead => lead.role === role && lead.sector === (role === 'access' ? hold.sector : firstSector))!;
        if (role === 'access' && firstSector !== hold.sector) {
            const trip = await request.post('/api/player/travel', {
                headers: p.headers, data: { destinationSector: hold.sector, mode: 'map' },
            });
            expect(trip.status(), await trip.text()).toBe(200);
            await expect.poll(async () => (await (await request.get('/api/player/world-move', { headers: p.headers })).json()).sector,
                { timeout: 15_000 }).toBe(hold.sector);
            await reopen();
        }
        await choose(lead.action, 'world-inspect');
    }
    let run = (await choose(hold.frontName + ' · Watched', 'world-breach')).operation!;
    expect(run).toMatchObject({ clan: route.clan, siteRules: 2, route: 'front', alert: 'quiet' });
    const map = page.getByRole('region', { name: hold.title + ' map' });
    const compound = page.locator('.compact-compound');
    await expect(map).toBeVisible();
    const step = async (name: 'up' | 'down' | 'left' | 'right') => {
        const sent = responseFor(page, 'step');
        if (touch) await press(button(page, 'Move ' + name), info);
        else await page.keyboard.press('Arrow' + name[0]!.toUpperCase() + name.slice(1));
        const response = await sent;
        expect(response.status(), await response.text()).toBe(200);
        run = (await response.json() as CaseReply).case.operation!;
        await expect(compound).toHaveAttribute('data-pos', String(run.pos));
        await expect(button(page, 'Move up')).toBeEnabled();
    };
    async function seeProp(label: string) {
        const prop = map.getByRole('img', { name: label });
        await expect(prop).toBeVisible();
        expect(await prop.locator('img').evaluate(img => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0)).toBe(true);
        const [frame, mark] = await Promise.all([map.boundingBox(), prop.boundingBox()]);
        expect(frame && mark).toBeTruthy();
        expect(mark!.x + mark!.width / 2).toBeGreaterThan(frame!.x);
        expect(mark!.x + mark!.width / 2).toBeLessThan(frame!.x + frame!.width);
        expect(mark!.y + mark!.height / 2).toBeGreaterThan(frame!.y);
        expect(mark!.y + mark!.height / 2).toBeLessThan(frame!.y + frame!.height);
        return prop;
    }
    if (route.path === 'freight') {
        // Take the west aisle from the entrance. Forward moves already needed
        // to reach the door are the ones that keep the cart in sight.
        const w = compactFloor('iron').width;
        const anchor = compactAnchors('iron').watch;
        const beforeManifest = path(run, 'watch');
        await walk(page, info, run, 'watch');
        run = (await p.status()).case.operation!;
        expect(run.patrolStep).toBe(beforeManifest.length);
        expect(run.pos).toBe(anchor + w);
        await seeProp('Freight cart with two iron bands');
        run = (await choose('Read the shift manifest', 'act')).operation!;
        expect(run.freight).toEqual({});
        // On desktop this key also proves that removing Read did not lose focus.
        await step('up');
        await step('up');
        expect(run.pos).toBe(anchor - w);
        const cart = await seeProp('Cleared freight cart with two iron bands');
        await expect(cart).toHaveAttribute('data-cart', 'moving');
        const firstCartCell = await cart.getAttribute('data-cell');
        await page.screenshot({ path: info.outputPath('freight-at-first-crossing.png'), animations: 'disabled' });
        const pinned = run;
        if (!touch) {
            writeFileSync(control!, 'review-census', { flag: 'wx', mode: 0o600 });
            await expect.poll(async () => (await p.status()).cycle.ruler).toBe('census');
        }
        await reopen();
        expect((await p.status()).case.operation).toEqual(pinned);
        await expect(cart).toHaveAttribute('data-cell', String(firstCartCell));
        const layout = () => compound.evaluate(root => {
            const outer = root.closest('.compact-casebook')!.getBoundingClientRect();
            const box = (selector: string) => root.querySelector(selector)!.getBoundingClientRect();
            return {
                withdraw: Math.round(box('.compact-operation-heading button').top - outer.top),
                map: Math.round(box('.compact-viewport').top - outer.top),
                directions: Math.round(box('.compact-operations-actions').top - outer.top),
                width: Math.round(box('.compact-viewport').width),
            };
        });
        const initialLayout = await layout();
        await step('up');
        await expect(cart).not.toHaveAttribute('data-cell', String(firstCartCell));
        await step('up');
        await step('up');
        await expect(compound.getByRole('status')).toContainText('Inspection beam raised');
        await expect(map.getByText('Manifest checked', { exact: true })).toHaveCount(0);
        if (touch) expect(await layout()).toEqual(initialLayout);
        await page.screenshot({ path: info.outputPath('freight-inspection-beam.png'), animations: 'disabled' });
        await step('up');
        expect(run).toMatchObject({ signalled: true, alert: 'quiet', freight: { crossed: true } });
        expect(run.chainPulledAt).toBeUndefined();
        if (touch) {
            expect(await layout()).toEqual(initialLayout);
            expect(p.errors).toEqual([]);
            return; // Narrow viewport geometry is checked separately from the boss run.
        }
    } else if (route.path === 'chain') {
        await walk(page, info, run, 'bell');
        run = (await p.status()).case.operation!;
        const oldWatch = compactPatrolAt(run);
        run = (await choose('Drop the chain · Loud', 'act')).operation!;
        expect(run).toMatchObject({ signalled: true, bellCut: true, alert: 'suspicious' });
        expect(compactPatrolAt(run)).not.toBe(oldWatch);
        await expect(compound.getByText('The chain hits the stone. The gate rises. The watch is heading for this hall.')).toBeVisible();
        await expect(map.getByRole('img', { name: hold.patrol + ', patrol' })).toBeVisible();
        await page.screenshot({ path: info.outputPath('chain-watch.png'), animations: 'disabled' });
    } else if (route.path === 'decoy') {
        await walk(page, info, run, 'bell');
        const wrong = await seeProp('Swaying lantern with no shadow');
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await expect(wrong).toHaveAttribute('data-lantern', 'swaying');
        await expect(wrong.locator('.compact-lantern-lamp')).toHaveCSS('animation-name', 'none');
        await expect(wrong.locator('.compact-lantern-shadow')).toHaveCount(0);
        await page.screenshot({ path: info.outputPath('sanctuary-decoy-reduced-motion.png'), animations: 'disabled' });
        run = (await choose('Inspect swaying lantern', 'act')).operation!;
        expect(run).toMatchObject({ alert: 'lockdown', ambushTriggered: true, signalled: false });
        await expect(button(page, 'Inspect swaying lantern')).toHaveCount(0);
        await walk(page, info, run, 'watch');
        const steady = await seeProp('Steady lantern with a shadow');
        const shadow = steady.locator('.compact-lantern-shadow');
        await expect(shadow).toBeVisible();
        const [shade, sign] = await Promise.all([shadow.boundingBox(), map.getByText('Steady lantern', { exact: true }).boundingBox()]);
        expect(shade && sign).toBeTruthy();
        expect(shade!.y + shade!.height).toBeLessThanOrEqual(sign!.y + 2);
        run = (await choose('Inspect steady lantern', 'act')).operation!;
        expect(run).toMatchObject({ alert: 'lockdown', signalled: true });
        await page.screenshot({ path: info.outputPath('sanctuary-steady.png'), animations: 'disabled' });
    } else {
        await walk(page, info, run, 'watch');
        await expect(map.locator('.compact-scenery--watch-cord i')).toHaveCount(2);
        run = (await choose('Inspect watch signal', 'act')).operation!;
        await expect(map.getByText('Watch diverted')).toBeVisible();
        expect(run.signalled).toBe(true);
    }
    await walk(page, info, run, 'commander');
    const start = responseFor(page, 'start-fight');
    await press(button(page, 'Confront ' + hold.commander), info);
    await readScene(page, info, route.clan + '-confrontation');
    const launched = await start;
    expect(launched.status(), await launched.text()).toBe(200);
    const battle = await launched.json() as CaseReply;
    expect(battle.case.operation?.commander).toBe(hold.commanderId);
    await playFight(page, info, battle.session!, p.status);
    const won = (await p.status()).case.operation!;
    expect(won.defeated).toBe(true);
    if (route.path === 'decoy') expect(compactPursuit(won)).toBe(true);
    await walk(page, info, won, compactPursuit(won) ? 'bell' : 'exit');
    await choose(route.path === 'freight' ? 'Extract' : 'Extract and undermine ' + hold.faction, 'world-extract');
    const settled = await p.status();
    expect(settled.case.story).toMatchObject({ chapter: story.chapter, ending: story.ending, completed: story.completed });
    expect(settled.case.world?.receipt?.reason).toBe(route.path === 'freight' ? 'after-cutoff' : 'counted');
    expect(settled.case.operation).toBeUndefined();
    expect(p.errors).toEqual([]);
});
