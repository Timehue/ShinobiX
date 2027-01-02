import assert from 'node:assert/strict';
import test from 'node:test';
import postcss from 'postcss';
import { Features, transform } from 'lightningcss';
import { shareParents } from './shared-style-parents.mjs';

function check(css) {
    const root = postcss.parse(css);
    const original = new Map();
    root.walkRules(rule => original.set(rule, {
        selectors: rule.selectors.map(s => s.trim()),
        parent: rule.parent,
        children: [...rule.nodes],
    }));
    shareParents(root);

    const order = [...original.keys()];
    let found = 0;
    root.walkRules(rule => {
        if (!original.has(rule)) {
            assert.equal(rule.selectors.length, 1, 'selector lists can change specificity');
            assert.doesNotMatch(rule.selector, /::|:(?:before|after|first-line|first-letter)\b/);
            return;
        }
        assert.equal(rule, order[found++], 'retain cascade order');
        const { selectors, parent, children } = original.get(rule);
        for (const [index, child] of children.entries()) {
            assert.equal(rule.nodes[index], child, 'authored children keep their position and identity');
        }
        let flat = rule.selectors.map(s => s.trim());
        let depth = 0;
        for (let ancestor = rule.parent; ancestor !== parent; ancestor = ancestor.parent) {
            assert.equal(ancestor.type, 'rule', 'stay in the same conditional or layer');
            const leading = original.get(ancestor);
            if (leading) {
                assert.equal(leading.parent, parent, 'share only with a sibling');
                assert.equal(leading.selectors.length, 1, 'never adopt a selector list');
                assert.ok(leading.children.every(n => n.type === 'decl' || n.type === 'comment'),
                    'never add to authored nesting');
            }
            assert.ok(++depth <= 3, 'bound the nesting depth');
            flat = flat.map(s => {
                assert.ok(s.startsWith('&'));
                return ancestor.selector + s.slice(1);
            });
        }
        assert.deepEqual(flat, selectors);
    });
    assert.equal(found, original.size);
    return root.toString();
}

test('combat paths share one compound ancestor without losing selector or declaration order', () => {
    const base = 'html[data-vp] body>.arena-fullscreen.shinobi-combat-shell';
    const css = [
        base + ' .left, ' + base + ' .right {color: tan}',
        '/* Layout */',
        base + ' {padding: 4px}',
        base + '::before {content: " "}',
        base + ':focus-visible {color: white}',
        base + '[aria-busy=true] .left {opacity: .8}',
    ].join('\n');
    const result = check(css);
    assert.equal(result.split(base).length, 2);
    assert.match(result, /&\s*\{padding:/);
    const compact = source => transform({
        filename: 'encounter.css', code: Buffer.from(source), minify: true,
        targets: { chrome: 120 << 16, firefox: 120 << 16, safari: 17 << 16 },
        exclude: Features.Nesting,
    }).code;
    assert.ok(compact(result).length < compact(css).length);
});

test('layer, supports, media and container contexts stay separate even across similar runs', () => {
    const block = '.village .entry>a {opacity: .8} .village .entry>b {opacity: .7}';
    const css = '@layer screens { @media (min-width: 30em) { ' + block +
        ' } @supports (color: red) { ' + block + ' } } @container pane (width > 100px) { ' + block + ' }';
    assert.equal((check(css).match(/\.village \.entry/g) ?? []).length, 3);
});

test('existing nesting, keyframes, escapes and mixed selectors never become a shared parent', () => {
    const css = [
        '.post .left, #alternative .right {display: block}',
        '.post .elf:hover, .post .elfish:hover {display: block}',
        '.post .left { & > .child {color: tan} }',
        '.post .tab\\:one, .post .tab\\:two {color: red}',
        '.post .entry:not(.a, .b), .post .entry:is(.a, .b) {margin: 1px}',
        '.post .entry + .entry {margin: 3px}',
        '@keyframes fade {from {opacity: 0} to {opacity: 1}}',
    ].join('\n');
    const result = check(css);
    assert.ok(result.includes('.post .left, #alternative .right'));
    assert.ok(result.includes('.post .tab\\:one, .post .tab\\:two'));
    assert.ok(result.includes('@keyframes fade {from {opacity: 0} to {opacity: 1}}'));
    assert.ok(!result.includes('&ish'));
});

test('nested runs preserve selector lists, mixed specificity and exact parent matches', () => {
    const shell = '.screen-profile:where(.expanded, .restored)';
    const header = shell + ' .hero-panel:is(.portrait, #active)';
    const footer = shell + ' .footer-panel:has(> .button)';
    const css = [
        header + ' .title, ' + header + ' .level {color: gold}',
        header + ' > .avatar {border: none}',
        header + ' {color: white}',
        shell + ' .body {color: teal}',
        footer + ' .links {opacity: .9}',
        footer + ' .hint {opacity: .8}',
        footer + ' .actions {display: flex}',
    ].join('\n');
    const result = check(css);
    assert.equal(result.split(shell).length, 2);
    assert.equal(result.split('.hero-panel').length, 2);
    assert.equal(result.split('.footer-panel').length, 2);
    assert.match(result, /&\s*\{color: white/);
});

test('pseudo-elements are terminal, including in legacy single-colon syntax', () => {
    const css = [
        '.chat-title:before {content: "✦"}',
        '.chat-title:before {opacity: .5}',
        '.chat-title::after {content: ""}',
        '.chat-title::after {pointer-events: none}',
        '.chat-title:first-letter {color: red}',
        '.chat-title:first-letter {font-weight: bold}',
        '.chat-title:first-line {font-style: italic}',
        '.chat-title:first-line {font-weight: normal}',
        '.chat-title:hover .shape {opacity: .75}',
        '.chat-title:hover .name {text-decoration: underline}',
    ].join('\n');
    const result = check(css);
    assert.equal(result.split('.chat-title').length, 2);
    assert.match(result, /&::after/);
    assert.match(result, /&:before/);
});

test('comments with licensing metadata and original nested rules delimit runs', () => {
    const css = [
        '.field-menu .hint {color: green}',
        '/*! published art */',
        '.field-menu .hint {color: gold}',
        '.field-menu .hint {&:focus {color: teal}}',
        '.field-menu .hint {color: black}',
    ].join('\n');
    assert.equal(check(css), css);
});

test('a leading parent keeps its declarations in place and a later match stays nested', () => {
    const css = [
        '.court-panel {display: grid; color: white}',
        '.court-panel .team-row {display: flex}',
        '.court-panel .team-row .slot {color: teal}',
        '.court-panel:hover {color: red}',
        '.court-panel {color: gold}',
    ].join('\n');
    const result = check(css);
    assert.match(result, /\.court-panel\s*\{\s*display: grid; color: white;/);
    assert.match(result, /& \.team-row\s*\{\s*display: flex;/);
    assert.match(result, /&\s*\{color: gold/);
    const built = transform({
        filename: 'court.css', code: Buffer.from(result), minify: true,
        targets: { chrome: 120 << 16, firefox: 120 << 16, safari: 17 << 16 },
        exclude: Features.Nesting,
    }).code.toString();
    assert.doesNotMatch(built, /\{&\{/);
    assert.match(built, /&:hover\{color:red\}&\{color:gold\}/);
});

test('leading menu declarations stay ahead of child rules and later overrides', () => {
    const css = [
        '.tower-lobby-nav {display: flex; gap: 4px}',
        '.tower-lobby-nav button {min-height: 44px}',
        '.tower-lobby-nav .back-btn {flex: 1.4}',
        '.tower-lobby-nav {gap: 8px}',
    ].join('\n');
    const root = postcss.parse(css);
    shareParents(root);
    assert.equal(root.nodes.length, 1);
    assert.equal(root.first.selector, '.tower-lobby-nav');
    assert.deepEqual(root.first.nodes.map(node => node.prop ?? node.selector),
        ['display', 'gap', '& button', '& .back-btn', '&']);
    assert.equal(root.first.last.first.value, '8px');

    const flatten = source => transform({
        filename: 'menu.css', code: Buffer.from(source), minify: true,
        include: Features.Nesting,
    }).code;
    assert.deepEqual(flatten(root.toString()), flatten(css));
});

test('neighboring direct matches and matching properties remain available to the minifier', () => {
    const adjacent = '.village-home {color: tan} .village-home {color: gold} .village-home > button {padding: 10px}';
    const matching = '.deck-status {display: none} .deck-status nav {display: none}';
    assert.match(check(adjacent), /&\s*\{color: tan\}\s*&\s*\{color: gold\}/);
    assert.match(check(matching), /&\s*\{display: none\}/);
});

test('an element at the end of a shared path stops at a complete tag name', () => {
    const result = check([
        '.travel-menu button:hover {color: gold}',
        '.travel-menu button > .label {font-weight: 700}',
        '.travel-menu button+button {margin-left: 8px}',
        '.travel-menu button-mark {display: block}',
    ].join('\n'));
    const menu = postcss.parse(result).first;
    assert.equal(menu.selector, '.travel-menu');
    assert.deepEqual(menu.nodes.map(rule => rule.selector), ['& button', '& button-mark']);
    assert.deepEqual(menu.first.nodes.map(rule => rule.selector), ['&:hover', '& > .label', '&+button']);
});

test('a long nested selector leaves the rest of the menu in the shared parent', () => {
    const result = check([
        '.roster .companion-loadout-slot .title {color: white}',
        '.roster .companion-loadout-slot .cost {font-weight: 600}',
        '.roster .return {padding: 1rem}',
    ].join('\n'));
    const root = postcss.parse(result);
    assert.equal(root.nodes.length, 1);
    assert.equal(root.first.selector, '.roster');
    assert.deepEqual(root.first.nodes.map(rule => rule.selector), ['& .companion-loadout-slot', '& .return']);
});
