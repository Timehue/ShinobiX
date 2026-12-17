import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

// Village Home practice lives in the `home-visit:<name>` row between XP ticks
// (api/village/_home-visit.ts), so a save's own `residence` can look idle
// while a pet or jutsu is practicing right now. Every handler that asks "is
// this busy?" must ask about the LIVE character. This fails when a new call
// site passes a stored character straight in.

const API = join(process.cwd(), 'api');
const CHECKS = ['homeTrainingBusy', 'petBusyReason', 'petBreedingEligibility', 'unavailableReason'];

// Call sites that are not a handler's busy decision.
const ALLOWED = new Set([
    // The helpers themselves, chaining into each other.
    'pet/_pet-busy.ts:petBusyReason(character',
    'pet/_pet-busy.ts:homeTrainingBusy(character',
    'festival/_exchange-assets.ts:petBusyReason(c',
    // removeAsset re-checks the character it is handed; the escrow leg feeds
    // it only after its own live check (festival/_exchange.ts).
    'festival/_exchange-assets.ts:unavailableReason(c, sealed);',
    // Inventory display only; listing re-checks live at escrow.
    'festival/_exchange-assets.ts:unavailableReason(c, sealed) }',
]);

function sources(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sources(path);
        return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') && !entry.name.endsWith('.d.ts') ? [path] : [];
    });
}

test('every Home-aware busy check reads the live character', () => {
    const offenders: string[] = [];
    for (const file of sources(API)) {
        const rel = relative(API, file).replaceAll('\\', '/');
        const text = readFileSync(file, 'utf8');
        for (const name of CHECKS) {
            const call = new RegExp(`(?<![\\w.])${name}\\(([^\\n]*)`, 'g');
            for (const match of text.matchAll(call)) {
                const before = text.slice(Math.max(0, match.index - 40), match.index);
                if (/function\s+$/.test(before)) continue; // the declaration
                const args = match[1];
                if (/^\s*await liveHomeCharacter\(/.test(args) || /^\s*liveCharacter\b/.test(args)) continue;
                const site = `${rel}:${name}(${args}`;
                if ([...ALLOWED].some((allowed) => site.startsWith(allowed))) continue;
                offenders.push(site.slice(0, 140));
            }
        }
    }
    assert.deepEqual(offenders, [], 'pass `await liveHomeCharacter(playerName, character)` to these checks');
});
