import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import * as bindings from '../src/lib/react-bindings.mjs';

test('production React bindings preserve the renderer, hooks and other public exports', () => {
    assert.equal(bindings.default, React);
    for (const [name, value] of Object.entries(React)) {
        if (name.startsWith('_')) continue;
        assert.equal(bindings[name], value, name);
    }
});

test('direct hook bindings share the active React dispatcher', async () => {
    const { renderToStaticMarkup } = await import('react-dom/server');
    function Panel() {
        const [label] = bindings.useState('Village');
        const title = bindings.useMemo(() => label.toUpperCase(), [label]);
        return bindings.createElement('h2', null, title);
    }
    assert.equal(renderToStaticMarkup(React.createElement(Panel)), '<h2>VILLAGE</h2>');
});
