import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { readableBattle } from './solo-pve-battle-shape';
import { readableBattle as fromClient, type SoloPveSession } from './solo-pve-api';

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');

// hollow-gate-combat-api loads at startup. When it imported the reply check from
// solo-pve-api, the whole solo fight client became a startup file for every visitor.
test('the startup Hollow Gate start call takes the reply check without the fight client', () => {
    const gate = read('./hollow-gate-combat-api.ts');
    assert.match(gate, /^import \{ readableBattle \} from '\.\/solo-pve-battle-shape';$/m);
    assert.doesNotMatch(gate, /^import (?!type\b)[^;]*from '\.\/solo-pve-api';$/m,
        'a runtime import of solo-pve-api puts the fight client back on startup');
});

test('the reply check imports nothing but the name helper at runtime', () => {
    const runtime = read('./solo-pve-battle-shape.ts').split(/\r?\n/)
        .filter(line => line.startsWith('import ') && !line.startsWith('import type '));
    assert.deepEqual(runtime, ["import { playerSlug } from './utils';"]);
});

test('the fight client still exports the same check', () => {
    assert.equal(fromClient, readableBattle);
});

test('a fight is readable only for its own player and battle', () => {
    const fighter = { name: 'Rill', character: {}, hp: 10, maxHp: 10, pos: 0, statuses: [] };
    const session = {
        runtime: 'solo-pve', schemaVersion: 1, sessionId: 'run-1', ownerSlug: 'darkwolf', version: 1, status: 'active',
        encounter: { kind: 'raid' }, player: fighter, enemy: fighter, activeSide: 'player', ap: { player: 3, enemy: 3 },
        cooldowns: { player: {}, enemy: {} }, environment: { blockedTiles: [] }, groundEffects: [], log: [], events: [],
    } as unknown as SoloPveSession;
    assert.equal(readableBattle(session, 'run-1', 'Dark Wolf', false), true);
    assert.equal(readableBattle(session, 'run-2', 'Dark Wolf', false), false);
    assert.equal(readableBattle(session, 'run-1', 'Someone Else', false), false);
    assert.equal(readableBattle(undefined, 'run-1', 'Dark Wolf', false), false);
});
