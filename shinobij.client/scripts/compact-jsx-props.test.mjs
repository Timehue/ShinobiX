import assert from 'node:assert/strict';
import test from 'node:test';
import { transformWithOxc } from 'vite';
import { compactJsxProps, intrinsicBindings } from './compact-jsx-props.mjs';
import * as runtime from '../src/lib/jsx-runtime.ts';

const { childProps, classChildProps, styleChildProps, classStyleChildProps, valueChildProps, disabledClickChildProps } = runtime;
const helperNames = Object.keys(runtime).filter(key => key.endsWith('Props'));
const localName = name => '__sj' + name[0].toUpperCase() + name.slice(1);
const aliases = helperNames.map(localName);
const allNames = [...helperNames, ...Object.keys(runtime).filter(key => key.endsWith('Tag'))];
const allAliases = allNames.map(localName);
const bindings = allNames.map(name => runtime[name]);

const header = 'import {jsx as h, jsxs as many} from "react/jsx-runtime";\n';
const compact = code => compactJsxProps(code, 'src/Panel.tsx');

test('JSX compaction preserves computed values, their evaluation order, nested children and keys', async () => {
    const source = `export function panel(next, C) {
        return <C className={next('name')} key={next('key')}>
            <section className={next('title')} style={next('frame')}><i style={next('icon')}>{next('ink')}</i></section>
            <span>{(next('first'), next('second'))}</span>
            <button onClick={next('choose')}>{next('choice')}</button>
            <button type={next('kind')} onClick={next('accept')}>{next('item')}</button>
            <button className={next('itemClass')} disabled={next('full')} onClick={next('equip')}>{next('slot')}</button>
            <button disabled={next('disabled')} onClick={next('click')}>{next('label')}</button>
            <button className={next('style')} onClick={next('handler')}>{next('buy')}</button>
            <p className={next('text')} role={next('role')}>{next('message')}</p>
            <button type={next('type')} disabled={next('blocked')} onClick={next('done')}>{next('finish')}</button>
            <button type="button" className={next('tone')} onClick={next('tap')}>{next('act')}</button>
            <button type="button" className={next('style')} disabled={next('locked')} onClick={next('start')}>{next('play')}</button>
            <p role={next('hintRole')}>{next('hint')}</p>
            <C fallback={next('fallback')}>{next('page')}</C>
            <button onClick={next('buyItem')} disabled={next('sold')}>{next('cost')}</button>
            <div className={next('note')} title={next('detail')}>{next('stat')}</div>
            <option value={next('value')}>{next('option')}</option>
            <select value={next('slot')} onChange={next('change')}>{next('options')}</select>
            <label htmlFor={next('field')}>{next('caption')}</label>
            <aside id={next('region')}>{next('hint')}</aside>
            <button className={next('item')} onClick={next('open')} disabled={next('busy')}>{next('view')}</button>
            <button onClick={next('take')} disabled={next('claimed')} style={next('tone')}>{next('amount')}</button>
            <img className={next('portrait')} src={next('src')} alt={next('alt')} />
            <span className={next('decoration')} aria-hidden={next('hide')}>{next('glyph')}</span>
            <aside className={next('group')} aria-label={next('name')}>{next('parts')}</aside>
            <div className={next('meter')} role={next('role')} aria-label={next('label')}>{next('level')}</div>
            <select aria-label={next('title')} value={next('key')} onChange={next('handle')}>{next('choices')}</select>
            <section className={next('panel')} aria-labelledby={next('heading')}>{next('content')}</section>
            <i aria-hidden={next('decorative')}>{next('icon')}</i>
            <i className={next('mark')} aria-hidden={next('hidden')} />
            <C kind={next('glyph')} size={next('diameter')} />
            <C name={next('asset')} size={next('scale')} />
            <img src={next('image')} alt={next('caption')} />
            <button type="button" className={next('style')} onClick={next('press')} aria-label={next('purpose')}>{next('symbol')}</button>
            <input aria-label={next('purpose')} type={next('type')} value={next('input')} onChange={next('change')} />
            <planeGeometry args={next('dimensions')} />
            {next('node')}
        </C>;
    }`;
    const { code } = await transformWithOxc(source, 'src/Panel.tsx', { jsx: { runtime: 'automatic' } });
    const result = compact(code);
    for (const alias of aliases) assert.ok(result.includes(alias + '('), alias);
    const run = text => {
        const log = [];
        const mark = label => { log.push(label); return label; };
        const factory = kind => (type, props, key) => ({ kind, type, props, key });
        // Both inputs are compiled from the fixed fixture above.
        const render = new Function('_jsx', '_jsxs', ...allAliases,
            text.replace(/^import .*;$/gm, '').replace('export function', 'function') + '\nreturn panel;');
        const create = render(factory('jsx'), factory('jsxs'), ...bindings);
        return { element: create(mark, 'view'), log };
    };
    assert.deepEqual(run(result), run(code));
    assert.equal(compact(result), null);
});

test('repeated intrinsic names keep the exact React types, props, factories and keys', () => {
    const tags = ['div', 'span', 'button', 'strong', 'p', 'small', 'section', 'option',
        'label', 'path', 'input', 'img', 'select', 'h3', 'details', 'summary',
        'meshBasicMaterial', 'meshStandardMaterial', 'planeGeometry', 'mesh', 'group'];
    const elements = tags.flatMap(tag => [
        `h("${tag}", {children: child()}, 1)`,
        `h('${tag}', { ...data }, 2)`,
        `many("${tag}", {children: [child(), child()]}, 3)`,
    ]);
    elements.push('h(Component, data)', 'h(obj.div, data)', 'h(pick(), data)',
        'h("custom-tag", data)', 'h("aside", {title: "div"})', 'h("aside", data)');
    const source = header + 'function tree(child, data, Component, obj, pick) {return [' + elements.join(',') + ']}';
    const result = compact(source);
    for (const tag of tags) {
        const name = tag + 'Tag';
        assert.equal(runtime[name], tag);
        assert.ok(result.includes(name + ' as ' + localName(name)));
    }
    const run = text => {
        const factory = kind => (type, props, key) => ({ type, kind, props, key });
        const render = new Function('h', 'many', ...allAliases, text.replace(/^import .*;$/gm, '') + '\nreturn tree;');
        let i = 0;
        return render(factory('jsx'), factory('jsxs'), ...bindings)(
            () => ++i, { ref: 'x' }, 'dynamic', { div: 'custom' }, () => 'chosen',
        );
    };
    assert.deepEqual(run(result), run(source));
    assert.equal(compact(result), null);
    assert.equal(compact(header + 'h("div", {title: "x"}); h("div", {key: 0, children: 5});'), null);
    assert.equal(compact(header + 'const __sjDivTag = 1;' + source.slice(header.length)), null);
});

test('props stay fresh, keep both keys even for undefined, and never copy or mutate children', () => {
    const value = Object.freeze([0, null, false]);
    const first = classChildProps(undefined, value);
    assert.deepEqual(Object.keys(first), ['className', 'children']);
    assert.equal(first.children, value);
    assert.notEqual(first, classChildProps(undefined, value));
    assert.deepEqual(childProps(undefined), { children: undefined });
    assert.notEqual(childProps(value), childProps(value));
    const onClick = () => 1;
    const option = valueChildProps(value, undefined);
    assert.equal(option.value, value);
    assert.deepEqual(option, { value, children: undefined });
    assert.deepEqual(runtime.clickChildProps(onClick, value), { onClick, children: value });
    assert.deepEqual(runtime.typeClickChildProps('submit', onClick, null), { type: 'submit', onClick, children: null });
    const styled = runtime.classDisabledClickChildProps(undefined, false, onClick, value);
    assert.deepEqual(styled, { className: undefined, disabled: false, onClick, children: value });
    assert.deepEqual(Object.keys(styled), ['className', 'disabled', 'onClick', 'children']);
    const start = runtime.typeClassDisabledClickChildProps('button', undefined, false, onClick, value);
    assert.deepEqual(start, { type: 'button', className: undefined, disabled: false, onClick, children: value });
    assert.deepEqual(Object.keys(start), ['type', 'className', 'disabled', 'onClick', 'children']);
    assert.deepEqual(runtime.roleChildProps('alert', 0), { role: 'alert', children: 0 });
    assert.deepEqual(runtime.fallbackChildProps(null, value), { fallback: null, children: value });
    assert.deepEqual(runtime.clickDisabledChildProps(onClick, false, value), { onClick, disabled: false, children: value });
    assert.deepEqual(runtime.classTitleChildProps('', undefined, value), { className: '', title: undefined, children: value });
    const button = disabledClickChildProps(false, onClick, value);
    assert.deepEqual(Object.keys(button), ['disabled', 'onClick', 'children']);
    assert.equal(button.onClick, onClick);
    assert.equal(button.disabled, false);
    assert.equal(button.children, value);
    assert.notEqual(button, disabledClickChildProps(false, onClick, value));
    const style = Object.freeze({ display: 'grid' });
    assert.deepEqual(runtime.valueChangeChildProps(0, onClick, value), { value: 0, onChange: onClick, children: value });
    assert.deepEqual(runtime.forChildProps('level', null), { htmlFor: 'level', children: null });
    assert.deepEqual(runtime.idChildProps(undefined, value), { id: undefined, children: value });
    assert.deepEqual(runtime.classClickDisabledChildProps('', onClick, true, value), { className: '', onClick, disabled: true, children: value });
    assert.deepEqual(runtime.clickDisabledStyleChildProps(onClick, false, style, null), { onClick, disabled: false, style, children: null });
    assert.deepEqual(runtime.classSourceAltProps('portrait', 'a.webp', ''), { className: 'portrait', src: 'a.webp', alt: '' });
    const row = classStyleChildProps(undefined, style, value);
    assert.deepEqual(Object.keys(row), ['className', 'style', 'children']);
    assert.equal(row.style, style);
    assert.equal(row.children, value);
    assert.notEqual(row, classStyleChildProps(undefined, style, value));
    assert.equal(styleChildProps(style, null).style, style);
    assert.deepEqual(styleChildProps(undefined, 0), { style: undefined, children: 0 });
});

test('only exact literals passed to the imported React factories are candidates', () => {
    for (const props of [
        '{ type: t, ...attrs, onClick: f, children: a }', '{ type: t, className: b, ref: f, children: a }',
        '{ type: t, onClick: f, disabled: d, children: a }',
        '{ children: a, className: b }', '{ children: a, onClick: f }',
        '{ ...data, children: a }', '{ className: a, ...data, children: b }',
        '{ "className,aria-label": a, children: b }', '{ "aria-hidden,children": a }',
        '{ ["aria-hidden"]: a, children: b }', '{ "aria-hidden": a, "aria-hidden": b, children: c }',
        '{ className: a, "aria-live": b, children: c }',
        '{ [name]: a, children: b }', '{ children: a, children: b }',
        '{ get className() { return a }, children: b }',
        '{ style: a, className: b, children: c }', '{ style: a, style: b, children: c }',
        '{ style, children: b }', '{ style: a, ...x, children: b }', '{ style: a, key: x, children: b }',
        '{ className, children: b }', '{ key: a, children: b }', '{ ref: f, children: b }',
    ]) assert.equal(compact(header + 'h(tag, ' + props + ');'), null, props);
    const call = 'h(type, {children: a});';
    for (const alias of aliases) assert.equal(compact(header + 'const ' + alias + ' = 1; ' + call), null);
    assert.equal(compact(call), null);
    assert.equal(compact('import {h} from "other"; ' + call), null);
    assert.equal(compact(header + 'render(t, {children: a});'), null);
    assert.equal(compact(header + 'h(t, {children: });'), null);
});

test('only required helpers are imported, leaving unrelated code and pure annotations intact', () => {
    const result = compact(header + 'const item = h(tag, {children: /* @__PURE__ */ f()}, key);\nconst copy = {children: item};');
    assert.match(result, /childProps as __sjChildProps/);
    assert.doesNotMatch(result, /classChildProps/);
    assert.match(result, /__sjChildProps\( \/\* @__PURE__ \*\/ f\(\)\), key\)/);
    assert.ok(result.endsWith('const copy = {children: item};'));
});

test('assistive labels and decoration flags keep their own keys, values and handlers', () => {
    const child = Object.freeze({ value: 'Beacon' });
    const change = () => undefined;
    assert.deepEqual(runtime.classHiddenChildProps('art', false, child), { className: 'art', 'aria-hidden': false, children: child });
    assert.deepEqual(runtime.classLabelChildProps('row', '', child), { className: 'row', 'aria-label': '', children: child });
    assert.deepEqual(runtime.classRoleLabelChildProps('bar', 'group', 'Team', child),
        { className: 'bar', role: 'group', 'aria-label': 'Team', children: child });
    assert.deepEqual(runtime.labelValueChangeChildProps('Unit', 0, change, child),
        { 'aria-label': 'Unit', value: 0, onChange: change, children: child });
    assert.deepEqual(runtime.classLabelledByChildProps('tab', 'title note', child),
        { className: 'tab', 'aria-labelledby': 'title note', children: child });
    assert.deepEqual(runtime.hiddenChildProps('true', undefined), { 'aria-hidden': 'true', children: undefined });
    assert.deepEqual(runtime.classHiddenProps(undefined, true), { className: undefined, 'aria-hidden': true });
    assert.notEqual(runtime.classHiddenProps('a', true), runtime.classHiddenProps('a', true));
});

test('icon, texture, geometry and labelled control props keep their keys and identity', () => {
    const args = Object.freeze([12, 30]);
    const press = () => undefined;
    assert.deepEqual(runtime.kindSizeProps('key', 0), { kind: 'key', size: 0 });
    assert.deepEqual(runtime.nameSizeProps('clan', undefined), { name: 'clan', size: undefined });
    assert.deepEqual(runtime.sourceAltProps('frame.webp', ''), { src: 'frame.webp', alt: '' });
    assert.equal(runtime.argsProps(args).args, args);
    assert.notEqual(runtime.argsProps(args), runtime.argsProps(args));
    assert.deepEqual(runtime.typeClassClickLabelChildProps('button', 'menu', press, 'Read', 0),
        { type: 'button', className: 'menu', onClick: press, 'aria-label': 'Read', children: 0 });
    assert.deepEqual(runtime.labelTypeValueChangeProps('Count', 'number', 0, press),
        { 'aria-label': 'Count', type: 'number', value: 0, onChange: press });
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

test('direct element calls and shared tag names never claim the same intrinsic call', () => {
    // Three direct <div> calls, plus three <div> calls whose shapes have no direct
    // form, and two <span> calls: too few for a direct call or a shared name.
    const calls = [
        'h("div",{children:read("a")},read("k1"))', 'h("div",{children:read("b")})', 'many("div",{children:[read("c")],})',
        'h("div",{...data},read("k2"))', 'h("div",{className:read("d"),title:read("e"),children:read("f")})',
        'h("div",{id:read("g"),children:read("h")},read("k3"))',
        'h("span",{children:read("i")})', 'h("span",{className:read("j"),"aria-hidden":true})',
    ];
    const code = header.trimEnd() + '[' + calls.join(',') + ']';
    const optimized = compactJsxProps(code, 'Panel.tsx', true);
    assert.equal(optimized.match(/__sjJsx_div_childProps\(/g).length, 3);
    assert.equal(optimized.match(/\(__sjDivTag,/g).length, 3);
    assert.doesNotMatch(optimized, /"div"/);
    assert.equal(optimized.match(/"span"/g).length, 2);
    assert.doesNotMatch(optimized, /spanTag|jsx_span/);
    const run = input => {
        const seen = [];
        const read = name => { seen.push(name); return name; };
        const factory = (tag, props, key) => ({ tag, props, key });
        const body = input.replace(/import \{([^}]+)\} from [^;]+;/g, (_, names) => {
            return 'const ' + names.trim().split(',').map(pair => pair.trim().split(' as ').reverse().join('=')).join(',') + ';';
        });
        const end = body.lastIndexOf(';') + 1;
        const program = intrinsicBindings().replaceAll('export function', 'function') +
            '\n' + body.slice(0, end) + 'return ' + body.slice(end);
        const render = new Function('jsx', 'jsxs', 'read', 'data', ...allNames, program);
        return { node: render(factory, factory, read, { ref: 'x' }, ...bindings), seen };
    };
    assert.deepEqual(run(optimized), run(code));
    assert.equal(compactJsxProps(optimized, 'Panel.tsx', true), null);
    // Every direct binding wraps a props helper that the runtime exports.
    for (const [, helper] of intrinsicBindings().matchAll(/function jsx_[a-z0-9]+_(\w+)\(/g)) {
        assert.equal(typeof runtime[helper], 'function', helper);
    }
});
