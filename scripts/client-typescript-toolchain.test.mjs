/**
 * The client installs two TypeScripts on purpose, in the side-by-side layout the
 * TypeScript 7 announcement and typescript-eslint both document:
 *
 *   - `@typescript/native` is TypeScript 7. It provides the `tsc` that
 *     `npm run build` type-checks with.
 *   - `typescript` is TypeScript 6 (`@typescript/typescript6`). typescript-eslint
 *     and the Vite source plugins in shinobij.client/scripts import the JS
 *     compiler API, and TypeScript 7 does not ship that API.
 *
 * TypeScript 6 also carries a `tsc` of its own, so a dependency change could put
 * the old compiler back behind the build without any error. That is what this
 * file catches. Once typescript-eslint supports TypeScript 7 alone AND those
 * plugins stop using the old API, drop the alias and this test.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const client = join(dirname(fileURLToPath(import.meta.url)), '..', 'shinobij.client');
const requireFromClient = createRequire(join(client, 'package.json'));

test('the client build type-checks with TypeScript 7', () => {
    const native = JSON.parse(readFileSync(join(client, 'node_modules', '@typescript', 'native', 'package.json'), 'utf8'));
    assert.match(native.version, /^7\./);

    const windows = process.platform === 'win32';
    const tsc = join(client, 'node_modules', '.bin', windows ? 'tsc.cmd' : 'tsc');
    const reported = execFileSync(windows ? `"${tsc}"` : tsc, ['--version'], { encoding: 'utf8', shell: windows });
    assert.equal(reported.trim(), `Version ${native.version}`);
});

test('tools that import "typescript" in the client still get the TypeScript 6 API', () => {
    const ts = requireFromClient('typescript');
    assert.match(ts.version, /^6\./);
    assert.equal(typeof ts.transpileModule, 'function');
    assert.equal(typeof ts.createSourceFile, 'function');
});
