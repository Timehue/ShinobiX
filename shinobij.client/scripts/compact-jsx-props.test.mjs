import assert from 'node:assert/strict';
import test from 'node:test';
import { transformWithOxc } from 'vite';
import { compactJsxProps } from './compact-jsx-props.mjs';
import { childProps, classChildProps } from '../src/lib/jsx-runtime.ts';

const header = 'import {jsx as h, jsxs as many} from "react/jsx-runtime";\n';
const compact = code => compactJsxProps(code, 'src/Panel.tsx');

test('JSX compaction preserves computed values, their evaluation order, nested children and keys', async () => {
    const source = `export function panel(next, C) {
        return <C className={next('name')} key={next('key')}>
            <span>{(next('first'), next('second'))}</span>
            {next('node')}
        </C>;
    }`;
    const { code } = await transformWithOxc(source, 'src/Panel.tsx', { jsx: { runtime: 'automatic' } });
    const result = compact(code);
    assert.match(result, /__sjChildProps\(/);
    assert.match(result, /__sjClassChildProps\(/);
    const run = text => {
        const log = [];
        const mark = label => { log.push(label); return label; };
        const factory = kind => (type, props, key) => ({ kind, type, props, key });
        // Both inputs are compiled from the fixed fixture above.
        const render = new Function('_jsx', '_jsxs', '__sjChildProps', '__sjClassChildProps',
            text.replace(/^import .*;$/gm, '').replace('export function', 'function') + '\nreturn panel;');
        const create = render(factory('jsx'), factory('jsxs'), childProps, classChildProps);
        return { element: create(mark, 'view'), log };
    };
    assert.deepEqual(run(result), run(code));
    assert.equal(compact(result), null);
});

test('props stay fresh, keep both keys even for undefined, and never copy or mutate children', () => {
    const value = Object.freeze([0, null, false]);
    const first = classChildProps(undefined, value);
    assert.deepEqual(Object.keys(first), ['className', 'children']);
    assert.equal(first.children, value);
    assert.notEqual(first, classChildProps(undefined, value));
    assert.deepEqual(childProps(undefined), { children: undefined });
    assert.notEqual(childProps(value), childProps(value));
});

test('only exact literals passed to the imported React factories are candidates', () => {
    for (const props of [
        '{ children: a, className: b }', '{ children: a, onClick: f }',
        '{ ...data, children: a }', '{ className: a, ...data, children: b }',
        '{ [name]: a, children: b }', '{ children: a, children: b }',
        '{ get className() { return a }, children: b }',
        '{ className, children: b }', '{ key: a, children: b }', '{ ref: f, children: b }',
    ]) assert.equal(compact(header + 'h(tag, ' + props + ');'), null, props);
    const call = 'h(type, {children: a});';
    assert.equal(compact(call), null);
    assert.equal(compact('import {h} from "other"; ' + call), null);
    assert.equal(compact(header + 'render(t, {children: a});'), null);
    assert.equal(compact(header + 'const __sjChildProps = 1; ' + call), null);
    assert.equal(compact(header + 'const __sjClassChildProps = 1; ' + call), null);
    assert.equal(compact(header + 'h(t, {children: });'), null);
});

test('only required helpers are imported, leaving unrelated code and pure annotations intact', () => {
    const result = compact(header + 'const item = h(tag, {children: /* @__PURE__ */ f()}, key);\nconst copy = {children: item};');
    assert.match(result, /childProps as __sjChildProps/);
    assert.doesNotMatch(result, /classChildProps/);
    assert.match(result, /__sjChildProps\( \/\* @__PURE__ \*\/ f\(\)\), key\)/);
    assert.ok(result.endsWith('const copy = {children: item};'));
});
