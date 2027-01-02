import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';

/*
 * Clan objective credit sites added after the first build
 * (docs/clan-objectives-plan.md, "One helper, many call sites"): clan and
 * village-war missions, named forging, pet duel wins, credits on a settle's
 * replay, and the NPC-duel pay gate on PvP credits. Each is pinned here so a
 * refactor cannot drop one silently. The replay credits rely on the event-id
 * dedupe in creditClanObjective, which the first test proves.
 */
type Json = Record<string, any>;
let kv: typeof import('./_storage.js').kv;
let credit: typeof import('./clan/_objective-credit.js');
let store: typeof import('./clan/_objective-store.js');

before(async () => {
    ({ kv } = await import('./_storage.js'));
    credit = await import('./clan/_objective-credit.js');
    store = await import('./clan/_objective-store.js');
});
beforeEach(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
    store.evictClanObjectiveCache();
});

const NOW = Date.UTC(2026, 11, 2, 12);
const src = (file: string) => readFileSync(resolve(file), 'utf8');

test('a settle and its replay credit once: creditClanObjective dedupes by event id', async () => {
    await kv.set('save:clan-azure', { name: 'Azure', founderName: 'kaze', members: [{ name: 'kaze' }], level: 15, hallTier: 1 });
    await kv.set('save:kaze', { _saveVersion: 1, _saveAt: NOW, character: { name: 'kaze', clan: 'Azure', level: 40 } });
    const run = (await store.pickClanObjective('kaze', 'claim-new-ground', NOW)).run!;
    const first = await credit.creditClanObjective({ player: 'kaze', activity: 'mission', eventId: 'mission:abc', now: NOW });
    const replay = await credit.creditClanObjective({ player: 'kaze', activity: 'mission', eventId: 'mission:abc', now: NOW });
    const [a, b] = await Promise.all([
        credit.creditClanObjective({ player: 'kaze', activity: 'mission', eventId: 'mission:par', now: NOW }),
        credit.creditClanObjective({ player: 'kaze', activity: 'mission', eventId: 'mission:par', now: NOW }),
    ]);
    assert.ok(first, 'the settle credits');
    assert.equal(replay, null, 'the replay adds nothing');
    assert.equal([a, b].filter(Boolean).length, 1, 'two racing calls with one event id pay once');
    const row = await kv.get<Json>(store.clanObjectivePointsKey(run.runId, 'kaze'));
    assert.equal(row?.bars?.[1], 10, 'two missions of 5 points, not four');
});

test('clan and village-war missions credit the mission activity after their commit', () => {
    const clanMission = src('api/clan/mission/claim.ts');
    assert.match(clanMission, /import \{ creditClanObjective \} from '\.\.\/_objective-credit\.js';/);
    assert.match(clanMission, /creditClanObjective\(\{\s*player: claimant, activity: 'mission', eventId: `clan-mission:\$\{slug\}:\$\{weekKey\}:\$\{missionKey\}`/);
    assert.match(clanMission, /outcome\.alreadyPaid \|\| !claimant \? null : await creditClanObjective/);
    const warMission = src('api/village/war-mission.ts');
    assert.match(warMission, /activity: 'mission',\s*eventId: `village-war-mission:/);
    // After the commit: the credit follows the refusal check of the save write.
    assert.ok(warMission.indexOf("activity: 'mission'") > warMission.indexOf('if (!result.ok) return res.status(result.status)'));
});

test('named forging credits craft on both actions, keyed by the request or token', () => {
    const named = src('api/craft/named.ts');
    assert.match(named, /activity: 'craft', eventId: `named-craft:\$\{requestId\}`/);
    assert.match(named, /activity: 'craft', eventId: `named-craft:\$\{token\}`/);
});

test('pet duel wins credit the winner next to the Legacy petDuelWins bump', () => {
    const helper = src('api/pet/_pet-duel-objective.ts');
    assert.match(helper, /'petDuelWin'/);
    const battle = src('api/pet/battle-result.ts');
    assert.match(battle, /creditPetDuelWin\(playerName, `pet-casual:\$\{battleToken\}`\)/);
    assert.match(battle, /creditPetDuelWin\(winnerName, `pet-ranked:\$\{matchToken\}`\)/);
    assert.match(battle, /creditPetDuelWin\(settlementReceipt\.winnerName, `pet-ranked:\$\{matchToken\}`\)/);
    assert.match(battle, /creditPetDuelWin\(structured\.winnerName, `pet-ranked:\$\{matchToken\}`\)/);
    assert.match(src('api/pet/showdown.ts'), /creditPetDuelWin\(playerName, `pet-showdown:\$\{session\.sessionId\}`\)/);
});

test('a replayed settle credits too, relying on the event-id dedupe', () => {
    assert.doesNotMatch(src('api/craft/forge.ts'), /!result\.value\.replayed && moved\s*\n?\s*\? await creditClanObjective/);
    assert.match(src('api/craft/forge.ts'), /result\.value\.replayed \|\| moved/);
    assert.doesNotMatch(src('api/world/explore.ts'), /result\.value\.replayed \? null\s*\n\s*: await creditClanObjective/);
    assert.doesNotMatch(src('api/world/claim-gather.ts'), /result\.value\.replayed \? null\s*\n\s*: await creditClanObjective/);
    assert.doesNotMatch(src('api/world/resource.ts'), /value\.replayed !== true && \(value\.receipt/);
    const mission = src('api/missions/claim-mission.ts');
    const creditAt = mission.indexOf("activity: 'mission', eventId: objectiveEvent");
    const notReplayedAt = mission.indexOf('if (outcome.applied && !outcome.replayed) {');
    assert.ok(creditAt > 0 && notReplayedAt > creditAt, 'the mission credit sits outside the not-replayed block');
    assert.match(mission, /outcome\.combatRunId\s*\n?\s*\? `mission-combat:\$\{outcome\.combatRunId\}`/);
    assert.match(src('api/village/hush-infiltration.ts'), /const replayCredit = run\.settlement\.response\?\.won === true/);
});

test('co-op and solo fights credit the battle bars where they settle', () => {
    const sites: Array<[string, RegExp]> = [
        ['api/clan-boss/assault-settle.ts', /activity: 'clanBossAssault', eventId: `clanboss:\$\{runId\}`/],
        ['api/world-boss-event/_settle-match.ts', /activity: 'worldBossFight', eventId: `world-boss:\$\{eventId\}:\$\{matchId\}`/],
        ['api/hollow-gate/settle.ts', /legacyQualifyingClear\s*\n?\s*\? await creditClanObjective\(\{ player: playerName, activity: 'hollowGateDive', eventId: `hollow-gate:\$\{token\}`/],
        ['api/dungeon/run.ts', /activity: 'dungeonClear', eventId: `dungeon:\$\{String\(result\.value\.token\)\}`/],
        ['api/endless/run.ts', /action === 'cashout' && runToken[\s\S]{0,200}activity: 'endlessRun', eventId: `endless:\$\{runToken\}`/],
        ['api/card-clash/ai-move.ts', /activity: "cardClashWin", eventId: `card-ai:\$\{session\.matchId\}`/],
        ['api/card-clash/match.ts', /activity: 'cardClashWin', eventId: `card-pvp:\$\{session\.matchId\}`/],
        ['api/missions/report-pet-event.ts', /activity: 'petExpedition', eventId: `pet-expedition:\$\{expeditionReceipt\}`/],
        // Each fighter of a won Catacombs boss, keyed on the boss (a floor holds two).
        ['api/catacombs/_boss-fight.ts', /if \(!won\) continue;\s+const credit = await creditClanObjective\(\{ player: name, activity: 'catacombsBoss', eventId: `catacombs:\$\{run\.id\}:boss:\$\{key\}`/],
    ];
    for (const [file, pattern] of sites) assert.match(src(file), pattern, file);
    // The expedition replay heals a lost credit as well as the first report.
    assert.equal(src('api/missions/report-pet-event.ts').match(/activity: 'petExpedition'/g)?.length, 2);
    // Both AI card branches (fresh settle and settled replay) return the credit.
    assert.equal(src('api/card-clash/ai-move.ts').match(/\.\.\.\(await creditCardWin\(session\)\)/g)?.length, 2);
});

test('the new fights fill only the battle bars, inside their daily caps', async () => {
    const { CLAN_OBJECTIVES, CLAN_OBJECTIVE_DAILY_CAPS, CLAN_OBJECTIVE_POINTS } = await import('../shared/clan-objectives.js');
    const fights = ['clanBossAssault', 'worldBossFight', 'hollowGateDive', 'dungeonClear', 'endlessRun', 'cardClashWin', 'petExpedition', 'catacombsBoss'] as const;
    for (const id of ['festival', 'training-grounds', 'seal-beast', 'summoning-contract'] as const) {
        const battle = CLAN_OBJECTIVES[id].bars.find((bar) => bar.activities.includes('mission'))!;
        for (const fight of fights) assert.ok(battle.activities.includes(fight), `${id} ${fight}`);
    }
    // A cap is in points, so it must hold at least one whole fight.
    for (const fight of fights) {
        const cap = CLAN_OBJECTIVE_DAILY_CAPS[fight];
        if (cap !== undefined) assert.ok(cap >= CLAN_OBJECTIVE_POINTS[fight], fight);
    }

    await kv.set('save:clan-azure', { name: 'Azure', founderName: 'kaze', members: [{ name: 'kaze' }], level: 15, hallTier: 1 });
    await kv.set('save:kaze', { _saveVersion: 1, _saveAt: NOW, character: { name: 'kaze', clan: 'Azure', level: 40 } });
    const run = (await store.pickClanObjective('kaze', 'festival', NOW)).run!;
    const first = await credit.creditClanObjective({ player: 'kaze', activity: 'clanBossAssault', eventId: 'clanboss:r1', now: NOW });
    assert.deepEqual(first?.bars.map((bar) => [bar.key, bar.added]), [['peace', 12]]);
    for (let i = 2; i <= 8; i++) await credit.creditClanObjective({ player: 'kaze', activity: 'clanBossAssault', eventId: `clanboss:r${i}`, now: NOW });
    const row = await kv.get<Json>(store.clanObjectivePointsKey(run.runId, 'kaze'));
    // Six assaults a day (72 points), but no member adds more than their share of a bar.
    assert.equal(row?.bars?.[2], Math.min(72, run.memberCap));
});

test('a PvP fight against a clanmate fills no bar; one against another clan does', async () => {
    await kv.set('save:clan-azure', { name: 'Azure', founderName: 'kaze', members: [{ name: 'kaze' }, { name: 'ryu' }], level: 15, hallTier: 1 });
    await kv.set('save:kaze', { _saveVersion: 1, _saveAt: NOW, character: { name: 'kaze', clan: 'Azure', level: 40 } });
    await store.pickClanObjective('kaze', 'festival', NOW);
    for (const activity of ['pvpWin', 'pvpLoss'] as const) {
        assert.equal(await credit.creditClanObjective({ player: 'kaze', activity, eventId: `pvp:mate-${activity}`, opponentClan: 'azure', now: NOW }), null, activity);
    }
    const stranger = await credit.creditClanObjective({ player: 'kaze', activity: 'pvpWin', eventId: 'pvp:other', opponentClan: 'Gale', now: NOW });
    assert.deepEqual(stranger?.bars.map((bar) => bar.key), ['peace']);
});

test('a Card Clash PvP win shows its +N line to the winner, once', () => {
    const match = src('api/card-clash/match.ts');
    // Held on the session (the loser's request can end the match) ...
    assert.match(match, /if \(credit\) \{\s*session\.objectiveCredit = credit;\s*await saveSession\(session\);/);
    // ... and handed to the winner's next reply, then cleared.
    assert.match(match, /if \(credit && safeName\(viewer\) === safeName\(session\.legacyCredit\?\.winnerName \?\? ''\)\) \{\s*body = \{ \.\.\.body, clanObjectiveCredit: credit \};\s*delete session\.objectiveCredit;/);
});

test('a PvP credit against an NPC requires the duel to pay', () => {
    const claim = src('api/pvp/claim-rewards.ts');
    assert.match(claim, /if\(\(outcome==='win'\|\|outcome==='loss'\)&&progressionAuthorized&&npcDuelPays\(session\)\)\{/);
});
