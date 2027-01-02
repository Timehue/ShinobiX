import assert from 'node:assert/strict';
import test from 'node:test';
import { transformWithOxc } from 'vite';
import { compactJsxProps, intrinsicBindings } from './compact-jsx-props.mjs';
import * as runtime from '../src/lib/jsx-runtime.ts';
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

test('every production props helper preserves key order, ARIA values and child identity', () => {
    const value = {}, before = Object.freeze([value, false]);
    for (const [name, helper] of Object.entries(runtime)) {
        if (!name.endsWith('Props')) continue;
        const binding = '__sj' + name[0].toUpperCase() + name.slice(1);
        const args = Array.from({ length: helper.length }, (_, i) => i === 0 ? undefined : i === helper.length - 1 ? before : value);
        const fields = Object.keys(helper(...args));
        const props = fields.map((key, i) => JSON.stringify(key) + ': read(' + i + ')').join(', ');
        const call = header + 'const result = many(type, {' + props + '}, key);';
        const lowered = compact(call);
        assert.ok(lowered?.includes(name + ' as ' + binding), name);
        assert.equal(compact(lowered), null);
        const run = code => {
            const log = [];
            const render = new Function('many', 'type', 'key', 'read', binding,
                code.replace(/^import .*;$/gm, '') + '\nreturn result;');
            const result = render((type, props, key) => ({ type, props, key }), 'div', 'unique',
                i => { log.push(i); return args[i]; }, helper);
            return { ...result, log };
        };
        const result = run(lowered);
        assert.deepEqual(result, run(call));
        assert.deepEqual(Object.keys(result.props), fields);
        assert.equal(result.props.children, args.at(-1));
        assert.notEqual(result.props, run(lowered).props);
    }
    for (const props of ['{"className,role": a, children: b}', '{ "aria-hidden": a, ...attrs, children: b }',
        '{ className: a, ["aria-label"]: b, children: c }', '{ className: a, "aria-label": b, ref: c, children: d }']) {
        assert.equal(compact(header + 'h(tag, ' + props + ');'), null, props);
    }
});

test('common JSX shapes keep property order, event identity, fresh objects and omitted keys', async () => {
    const runtime = await import('../src/lib/jsx-runtime.ts');
    const values = { type: 'button', className: undefined, role: 'status', style: Object.freeze({ color: 'gold' }),
        value: 0, disabled: false, onClick: () => 42, children: Object.freeze(['One', 'Two']) };
    for (const keys of [
        'style', 'className,style', 'value', 'role', 'className,role', 'onClick', 'className,onClick',
        'type,onClick', 'disabled,onClick', 'type,disabled,onClick', 'type,className,onClick',
        'className,disabled,onClick', 'type,className,disabled,onClick',
    ]) {
        const fields = [...keys.split(','), 'children'];
        const args = fields.map(k => k + ': read("' + k + '")').join(', ');
        const code = compact(header + 'return h("button", {' + args + '}, "key");');
        assert.ok(code, keys);
        const [, exported, local] = code.match(/import \{ (\w+) as (__sj\w+) \}/);
        const calls = [];
        const render = new Function('h', local, 'read', code.replace(/^import .*;$/gm, ''));
        const run = () => render((tag, props, key) => ({ tag, props, key }), runtime[exported], k => {
            calls.push(k);
            return values[k];
        });
        const { tag, props, key } = run();
        assert.equal(tag, 'button');
        assert.equal(key, 'key');
        assert.deepEqual(calls, fields);
        assert.deepEqual(Object.keys(props), fields);
        for (const k of fields) assert.equal(props[k], values[k]);
        assert.notEqual(run().props, props);
    }
});

test('intrinsic calls preserve factory, key, order, nested children and trailing commas', () => {
    const panel = 'many("div",{className:read("class"),children:[' +
        'h("strong",{children:read("text"),},read("key")),' +
        'h("button",{type:"button",disabled:false,onClick:read("handler"),children:"Enter"})' +
        '],},read("outer"))';
    const code = header.trimEnd() + '[' + [panel, panel, panel].join(',') + ']';
    const optimized = compactJsxProps(code, 'Panel.tsx', true);
    assert.match(optimized, /__sjJsx_div_classChildProps\(/);
    assert.match(optimized, /__sjJsx_button_typeDisabledClickChildProps\(/);
    const run = input => {
        const calls = [];
        const read = name => { calls.push(name); return name; };
        const factory = (tag, props, key) => ({ tag, props, key });
        const body = input.replace(/import \{([^}]+)\} from [^;]+;/g, (_, names) => {
            return 'const ' + names.trim().split(',').map(pair => pair.trim().split(' as ').reverse().join('=')).join(',') + ';';
        });
        const end = body.lastIndexOf(';') + 1;
        const program = intrinsicBindings().replaceAll('export function', 'function') +
            '\n' + body.slice(0, end) + 'return ' + body.slice(end);
        const render = new Function('jsx', 'jsxs', 'read', program);
        return { node: render(factory, factory, read), calls };
    };
    assert.deepEqual(run(optimized), run(code));
    assert.equal(compactJsxProps(optimized, 'Panel.tsx', true), null);
});

test('intrinsic specialization skips components, extra attributes, spreads and name conflicts', () => {
    for (const tag of ['C', 'next()', 'view.tag', '"custom-tag"']) {
        const source = header + 'h(' + tag + ',{children: value})';
        assert.equal(compactJsxProps(source, 'Panel.tsx', true), compact(source));
    }
    for (const props of ['{...data,children:x}', '{"aria-live":"polite",children:x}', '{ref:f,children:x}']) {
        assert.equal(compactJsxProps(header + 'h("p",' + props + ')', 'Panel.tsx', true), null);
    }
    assert.equal(compactJsxProps(header + 'const __sjJsx_p_childProps=1; h("p",{children:x})', 'Panel.tsx', true), null);
});
