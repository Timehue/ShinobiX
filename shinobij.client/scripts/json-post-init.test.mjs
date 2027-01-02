import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import { compactJsonPostInit, JSON_POST_INIT_MODULE, JSON_POST_INIT_NAME } from './json-post-init.mjs';

const HEADER = `import { jsonPostInit as ${JSON_POST_INIT_NAME} } from "${JSON_POST_INIT_MODULE}";\n`;
const compact = (source, id = '/src/lib/example.ts') => compactJsonPostInit(source, id);

test('rewrites the exact JSON POST literal and nothing around it', () => {
    const source = 'export const save = (name: string, value: number) =>\n'
        + '    fetch("/api/save", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, value }) });\n';
    const out = compact(source);
    assert.equal(out.count, 1);
    assert.equal(out.code, HEADER + 'export const save = (name: string, value: number) =>\n'
        + `    fetch("/api/save", ${JSON_POST_INIT_NAME}({ name, value }));\n`);
});

test('accepts any property order, quote style and layout', () => {
    const out = compact([
        'const a = { body: JSON.stringify(payload), method: `POST`, headers: { \'Content-Type\': \'application/json\' } };',
        'const b = {',
        '    method: "POST",',
        '    headers: {',
        '        "Content-Type": "application/json",',
        '    },',
        '    body: JSON.stringify(',
        '        other,',
        '    ),',
        '};',
    ].join('\n'));
    assert.equal(out.count, 2);
    assert.match(out.code, new RegExp(`const a = ${JSON_POST_INIT_NAME}\\(payload\\);`));
    assert.match(out.code, new RegExp(`const b = ${JSON_POST_INIT_NAME}\\(other\\);`));
});

test('leaves every request that is not exactly that literal', () => {
    const untouched = [
        '{ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(x), signal }',
        '{ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(x), keepalive: true }',
        '{ method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(x) }',
        '{ method: "POST", headers: { "Content-Type": "application/json", "x-admin-password": p }, body: JSON.stringify(x) }',
        '{ method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(x) }',
        '{ method: "POST", headers: jsonHeaders, body: JSON.stringify(x) }',
        '{ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(x, null, 2) }',
        '{ method: "POST", headers: { "Content-Type": "application/json" }, body: text }',
        '{ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(...parts) }',
        '{ method: "POST", headers: { "Content-Type": "application/json" }, body: codec.stringify(x) }',
        '{ method: "POST", headers: { "Content-Type": "application/json" }, ...rest }',
        '{ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(x) }',
        '{ method: "POST", headers: { ["Content-Type"]: "application/json" }, body: JSON.stringify(x) }',
    ];
    for (const literal of untouched) {
        assert.equal(compact(`const init = ${literal}; // application/json JSON.stringify`), null, literal);
    }
    assert.equal(compact('export const nothing = 1;'), null);
});

test('rewrites a literal nested inside another one\'s body', () => {
    const out = compact('const outer = { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ inner: { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(1) } }) };');
    assert.equal(out.count, 1);
    assert.match(out.code, new RegExp(`const outer = ${JSON_POST_INIT_NAME}\\(\\{ inner: ${JSON_POST_INIT_NAME}\\(1\\) \\}\\);`));
});

test('handles TSX and keeps the result parseable', () => {
    const source = 'export function Save({ id }: { id: string }) {\n'
        + '    return <button onClick={() => { void fetch(`/api/x`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }); }}>Save</button>;\n'
        + '}\n';
    const out = compact(source, '/src/components/Save.tsx');
    assert.equal(out.count, 1);
    const parsed = ts.transpileModule(out.code, { reportDiagnostics: true, compilerOptions: { jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ESNext } });
    assert.deepEqual(parsed.diagnostics, []);
    assert.match(out.code, new RegExp(`fetch\\(\`/api/x\`, ${JSON_POST_INIT_NAME}\\(\\{ id \\}\\)\\)`));
});

test('the runtime helper returns exactly the literal the build replaces', async () => {
    const helper = readFileSync(new URL('../src/lib/json-post-init.ts', import.meta.url), 'utf8');
    assert.doesNotMatch(helper, /^\s*import\s/m, 'the helper must stay dependency-free so it adds no startup chunk');
    const compiled = ts.transpileModule(helper, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext } }).outputText;
    const { jsonPostInit, timedJsonPostInit } = await import(`data:text/javascript,${encodeURIComponent(compiled)}`);
    const body = { name: 'Rin', nested: [1, { two: 2 }] };
    assert.deepEqual(jsonPostInit(body), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.notEqual(jsonPostInit(body), jsonPostInit(body), 'each call builds a fresh object, as the literal did');
    assert.notEqual(jsonPostInit(body).headers, jsonPostInit(body).headers);
    const { signal, ...options } = timedJsonPostInit(body);
    assert.deepEqual(options, jsonPostInit(body));
    assert.ok(signal instanceof AbortSignal);
    assert.notEqual(signal, timedJsonPostInit(body).signal);
    // The helper's own literal must not be rewritten into a call to itself.
    assert.equal(compact(helper.replace('jsonPostInit', JSON_POST_INIT_NAME), JSON_POST_INIT_MODULE), null);
});

test('the build wires the transform and keeps the helper in an existing startup chunk', () => {
    const config = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8');
    assert.match(config, /compactJsonPostInit\(source, file\)/);
    assert.match(config, /file\.endsWith\(JSON_POST_INIT_MODULE\)/, 'the helper module itself is skipped');
    assert.match(config, /'\/src\/lib\/json-post-init\.ts',/, 'the helper is pinned to the world-authority chunk');
});
