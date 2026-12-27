import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { KeyboardEvent } from 'react';
import { handleJourneySheetKey } from './journey-controls';

/** A press on the sheet itself, outside the talk box, which keeps its own arrow keys. */
function press(key: string, start?: { focus: () => void }) {
    let handled = false, stopped = false;
    const talk = { querySelector: (selector: string) => {
        assert.equal(selector, '[data-pact-start]:enabled');
        return start ?? null;
    } };
    const target = { closest: () => null, matches: () => false };
    handleJourneySheetKey({ key, target, defaultPrevented: false, repeat: false,
        currentTarget: { querySelector: (selector: string) => selector === '.pact-say' ? talk : null },
        preventDefault() { handled = true; }, stopPropagation() { stopped = true; },
    } as unknown as KeyboardEvent<HTMLElement>);
    return handled && stopped;
}

test('while someone is talking, an arrow outside the box returns to the words or the first answer and nowhere else', () => {
    for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'w', 'a', 's', 'd']) {
        let focused = 0;
        assert.equal(press(key, { focus: () => { focused++; } }), true, key);
        assert.equal(focused, 1, key);
        // With every answer held while a request is out, the press is still taken.
        assert.equal(press(key), true, key);
    }
});
