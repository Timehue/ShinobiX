import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

test('no First Pact style clears a border image with the shorthand', () => {
    // The build's minifier writes `border-image: none` out as an empty value, so the ink stroke stays.
    // It covered every spoken line in the talk box. `border-image-source: none` comes through intact.
    const folder = new URL('./', import.meta.url), sheets = readdirSync(folder).filter(name => name.endsWith('.css'));
    assert.ok(sheets.length > 5);
    for (const name of sheets) assert.doesNotMatch(readFileSync(new URL(name, folder), 'utf8'), /border-image:\s*none/, name);
});
