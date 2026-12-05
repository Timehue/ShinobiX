import { test } from 'node:test';
import { assertDungeonTierBalanced } from './dungeon-boss-balance-gate.js';

// One tier of the Relic Dungeon boss gate; the bands and why are in dungeon-boss-balance-gate.ts.
test('the tier 100 elemental bosses stay near the Warden they replace', () => assertDungeonTierBalanced(100));
