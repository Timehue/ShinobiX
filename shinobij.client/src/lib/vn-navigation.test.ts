import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveVnNavigation } from './vn-navigation';

const pages = [{ dialogue: ['Arrival', 'Welcome'] }, { dialogue: ['One', 'Two', 'Choose'] }];
const at = (pageIndex: number, lineIndex: number) => ({ pageIndex, lineIndex });

test('an old line restarts the current page without opening a decision or changing valid positions', () => {
    const history = [at(0, 0), at(0, 1)];
    for (const line of [-1, 0.5, 3, 999, Number.NaN, Infinity]) {
        assert.deepEqual(resolveVnNavigation(pages, ['Fallback'], at(1, line), history), { ...at(1, 0), history });
    }
    for (const line of [0, 1, 2]) {
        assert.deepEqual(resolveVnNavigation(pages, [], at(1, line), history), { ...at(1, line), history });
    }
});

test('a missing page starts at the beginning without jumping forward to a conclusion', () => {
    for (const page of [-1, 0.25, 2, 999, NaN, Infinity]) {
        assert.deepEqual(resolveVnNavigation(pages, [], at(page, 1), [at(0, 0)]), { ...at(0, 0), history: [] });
    }
});

test('Back skips obsolete, repeated and current positions but allows a return to a hub', () => {
    const history = Object.freeze([at(1, 0), at(5, 0), at(0, 1), at(0, 1), at(1, 6), at(1, 0), at(0, 0.5)]);
    const current = resolveVnNavigation(pages, [], at(1, 0), history);
    assert.deepEqual(current.history, [at(1, 0), at(0, 1)]);
    assert.equal(history.length, 7);
    const long = Array.from({ length: 320 }, (_, i) => at(0, i % 2));
    assert.deepEqual(resolveVnNavigation(pages, [], at(1, 0), long).history, long.slice(-256));
});

test('an unpaged story can use event dialogue or a single caption', () => {
    const empty = [{ dialogue: [] }];
    assert.deepEqual(resolveVnNavigation(empty, ['One', 'Two'], at(0, 1), [at(0, 0)]),
        { ...at(0, 1), history: [at(0, 0)] });
    assert.deepEqual(resolveVnNavigation(empty, [], at(0, 1), [at(0, 0)]), { ...at(0, 0), history: [] });
});
