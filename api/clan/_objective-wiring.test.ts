import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/*
 * Every activity that fills a clan objective bar credits it where it settles
 * (docs/clan-objectives-plan.md). A refactor that drops one of these calls
 * would silently stop that activity counting, so each site is pinned here.
 */
const SITES: Array<[file: string, activity: string]> = [
    ['api/missions/claim-mission.ts', 'hunt'],
    ['api/missions/claim-mission.ts', 'mission'],
    ['api/pvp/claim-rewards.ts', 'pvpWin'],
    ['api/festival/caravan.ts', 'caravan'],
    ['api/towers/settle.ts', 'towerFloor'],
    ['api/missions/_raid-progression.ts', 'raidWin'],
    ['api/village/hush-infiltration.ts', 'vaultRaid'],
    ['api/world/explore.ts', 'explore'],
    ['api/world/resource.ts', 'gather'],
    ['api/world/claim-gather.ts', 'gather'],
    // Coast of Exiles: a patrol driven off is a hunt, a land-contest garrison win a raid win.
    ['api/missions/report-ai-fight.ts', 'hunt'],
    ['api/missions/report-ai-fight.ts', 'raidWin'],
];

test('each settle site credits its clan objective activity', () => {
    for (const [file, activity] of SITES) {
        const source = readFileSync(resolve(file), 'utf8');
        assert.ok(/import \{ creditClanObjective[^}]*\} from '\.\.\/clan\/_objective-credit\.js';/.test(source), `${file} imports the credit helper`);
        assert.ok(source.includes('clanObjectiveCredit'), `${file} returns the credit for the reward line`);
        assert.ok(source.includes(`activity: '${activity}'`) || source.includes(`'${activity}'`), `${file} credits '${activity}'`);
    }
});

test('credits are keyed by the settlement, never by a client value', () => {
    for (const [file] of SITES) {
        const source = readFileSync(resolve(file), 'utf8');
        for (const call of source.match(/creditClanObjective\(\{[^;]*\}\)/g) ?? []) {
            assert.doesNotMatch(call, /points:\s*body\.|points:\s*req\./, `${file}: points never come from the request`);
            assert.match(call, /eventId:/, `${file}: every credit carries an event id`);
        }
    }
});
