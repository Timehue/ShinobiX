import assert from 'node:assert/strict';
import test from 'node:test';
import { FEN_FIRST, JOURNEY_ENCOUNTERS } from '../../../../shared/first-pact-journey';
import { journeyAreas } from '../../../../shared/first-pact-journey-world';
import { FRONTIER_REQUESTS } from '../../../../shared/first-pact-frontier';
import type { FrontierTouch } from '../../../../shared/first-pact-requests';
import scenes from '../../../../shared/first-pact-scenes.json';
import { DRILL_WARNING, pageAt, talkFace, talkPages, talkPlan, topicPlan, type TalkInput } from './journey-talk';

const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();
const upTo = (limit: number) => (part: string) => part.length <= limit;
const request = [...FRONTIER_REQUESTS.values()][0];
const offer: FrontierTouch = { kind: 'offer', request, text: 'Could you help?', action: 'Take this on' };
const step = (blocked?: string): FrontierTouch =>
    ({ kind: 'step', request, step: request.steps[0], last: true, text: 'Here it is.', action: 'Hand it over', ...(blocked && { blocked }) });
const labels = (input: TalkInput) => talkPlan(input).choices.map(choice => choice.label);

/** Every sentence the road can say: signs, people, requests and trainers. */
const shipped = [
    ...[...journeyAreas()].flatMap(area => area.sites).flatMap(site => Object.values(site).filter(value => typeof value === 'string')),
    ...[...FRONTIER_REQUESTS.values()].flatMap(each => [each.offer, ...each.steps.map(one => one.text)]),
    ...[...JOURNEY_ENCOUNTERS, FEN_FIRST].flatMap(e => [e.intro, e.win, e.loss]),
].filter((text): text is string => typeof text === 'string' && text.includes(' '));

test('pages never lose a word, never run over and are never empty', () => {
    assert.ok(shipped.length > 300, String(shipped.length));
    for (const text of shipped) for (const limit of [60, 160, 300]) {
        const pages = talkPages(text, upTo(limit));
        assert.equal(pages.join(' '), collapse(text));
        assert.ok(pages.length && pages.every(page => page && page.length <= limit), text);
    }
});

test('pages turn at the end of a sentence, and only a long sentence is cut at a word', () => {
    assert.deepEqual(talkPages('One is here. Two is there! Three?', upTo(26)), ['One is here. Two is there!', 'Three?']);
    assert.deepEqual(talkPages('“Wait… who?” He left.', upTo(13)), ['“Wait… who?”', 'He left.']);
    assert.deepEqual(talkPages('a bb ccc dddd', upTo(6)), ['a bb', 'ccc', 'dddd']);
    assert.deepEqual(talkPages('no abcdefghij yes', upTo(5)), ['no', 'abcdefghij', 'yes'], 'one word wider than the box');
    assert.deepEqual(talkPages('It cost 3.5 ryo.', upTo(99)), ['It cost 3.5 ryo.']);
    assert.deepEqual(talkPages('  \n ', upTo(9)), []);
});

test('the reader keeps their place when the pages are cut again', () => {
    const text = 'One is here. Two is there. Three is late. Four is gone.';
    const wide = talkPages(text, upTo(30)), narrow = talkPages(text, upTo(14));
    assert.ok(narrow.length > wide.length);
    for (let offset = 0; offset < text.length; offset++) {
        const page = narrow[pageAt(narrow, offset)], start = narrow.slice(0, pageAt(narrow, offset)).join(' ').length;
        assert.ok(offset <= start + page.length + 1 && offset >= start, String(offset));
    }
    assert.equal(pageAt(wide, 999), wide.length - 1);
    assert.equal(pageAt([], 0), 0);
});

// One row for each kind of site.
const topics = [{ id: 'a', label: 'Ask about the fox', say: 'By the kiln.' }];
const rows: [string, TalkInput, string[]][] = [
    ['a person with nothing to offer', { person: true, text: 'Hi.' }, []],
    ['a person with one topic', { person: true, text: 'Hi.', topics }, ['Ask about the fox', 'Goodbye']],
    ['a person with two topics', { person: true, text: 'Hi.', topics: [...topics, { id: 'b', label: 'B' }] }, ['Ask something else', 'Goodbye']],
    ['a request', { person: true, touch: offer }, ['Take this on', 'Not right now']],
    ['a request with a topic', { person: true, touch: offer, topics }, ['Take this on', 'Ask about the fox', 'Not right now']],
    ['a request that can be finished', { person: true, touch: step() }, ['Hand it over', 'Not right now']],
    ['a blocked request', { person: true, touch: step('Bring a companion.') }, []],
    ['a find', { person: false, touch: { kind: 'find', gives: 'meal', text: 'A bundle.', action: 'Take it' } }, ['Take it', 'Not right now']],
    ['a sign', { person: false, text: 'North.' }, []],
    ['a way that can be cleared', { person: false, text: 'Rocks.', way: { element: 'Earth', art: 'Shoulder', ready: true } }, ['Use Shoulder', 'Not right now']],
    ['a way that cannot', { person: false, text: 'Rocks.', way: { element: 'Earth', art: 'Shoulder', ready: false } }, []],
    ['a door', { person: false, door: 'Go in' }, ['Go in', 'Not right now']],
    ['a locked place', { person: false, text: 'Hi.', lock: 'The door is shut.', door: 'Go in' }, []],
    ['a refuge', { person: true, text: 'Rest.', refuge: { more: true } }, ['Rest here', 'Change party', 'Something else']],
    ['a refuge with nothing else', { person: true, text: 'Rest.', refuge: { more: false } }, ['Rest here', 'Change party', 'Not right now']],
    ['a supply shop', { person: true, text: 'Hi.', supplies: true }, ['Browse supplies', 'Not right now']],
    ['a seal shop', { person: true, text: 'Hi.', seals: 'Fresh paper.' }, ['Browse Beast Seals', 'Not right now']],
    ['an errand', { person: true, text: 'Hi.', errand: 'Carry the rope' }, ['Carry the rope', 'Not right now']],
    ['a field note', { person: false, text: 'Tracks.', fieldNote: { action: 'Record field note', searches: true } }, ['Record field note', 'Look closer', 'Not right now']],
    ['a recorded field note', { person: false, text: 'Tracks.', fieldNote: {} }, []],
    ['a recorded field note with a search', { person: false, text: 'Tracks.', fieldNote: { searches: true } }, ['Look closer', 'Leave it']],
    ['a window', { person: false, text: 'Light.', window: 'Look inside' }, ['Look inside', 'Not right now']],
    ['an unseen animal', { person: false, text: 'It eats.', animal: { seen: false, watcher: 'Kit', others: true } }, ['Watch with Kit', 'Bring another companion', 'Not right now']],
    ['an unseen animal and nobody ready', { person: false, text: 'It eats.', animal: { seen: false }, reason: 'Bring a ready companion from the bowls.' }, []],
    ['a seen animal', { person: false, text: 'It eats.', animal: { seen: true }, bout: { label: 'Try a friendly bout' } }, ['Try a friendly bout', 'Not right now']],
    ['the grove clearing', { person: false, text: 'Quiet.', approach: 'Frost Hare' }, ['Approach Frost Hare', 'Not right now']],
    ['a passage helper', { person: true, text: 'Hi.', helper: true }, ['Ask a companion to help', 'Not right now']],
    ['a passage helper at a shut gate', { person: true, lock: 'The gate is shut.', helper: true }, ['Ask a companion to help', 'Not right now']],
    ['a drill host', { person: true, text: 'Hi.', drill: { offer: 'Spar with me.' } }, ['Begin field drill', 'Not right now']],
    ['a practice post', { person: false, drill: { repeat: true } }, ['Repeat field drill', 'Not right now']],
    ['a trainer', { person: true, text: '“Ready?”' }, []],
    ['Fen on Home Bank', { person: true, text: '“Ready?”', bout: { label: 'Have a bout with Fen' } }, ['Have a bout with Fen', 'Not right now']],
];
for (const [name, input, expected] of rows) test('choices for ' + name, () => assert.deepEqual(labels(input), expected));

test('what is said, and in which order', () => {
    const lines = (input: TalkInput) => talkPlan(input).lines;
    assert.deepEqual(lines({ person: true, touch: step('Bring a companion.') }), ['Here it is.', 'Bring a companion.']);
    assert.deepEqual(lines({ person: false, text: 'Hi.', lock: 'The door is shut.' }), ['The door is shut.']);
    assert.deepEqual(lines({ person: false, text: 'Rocks.', way: { element: 'Earth', art: 'Shoulder', ready: false } }),
        ['Rocks.', 'An Earth companion could clear this with Shoulder.']);
    assert.match(lines({ person: false, way: { element: 'Wind', art: 'Gust', ready: false } })[0], /^A Wind /);
    assert.deepEqual(lines({ person: true, text: '“Go on.”', reason: 'Beat Tovin first.' }), ['“Go on.”', 'Beat Tovin first.']);
    assert.deepEqual(lines({ person: true, text: 'Hi.', drill: { offer: 'Spar with me.' } }), ['Hi.', 'Spar with me.', DRILL_WARNING]);
    assert.deepEqual(lines({ person: false, door: 'Go in' }), ['The road continues here.']);
    assert.deepEqual(lines({ person: true, text: 'Hi.', seals: 'Fresh paper.' }), ['Hi.', 'Fresh paper.']);
});

test('a drill beside something else opens the sheet instead of starting', () => {
    const plan = talkPlan({ person: true, text: 'Hi.', errand: 'Carry the rope', drill: { offer: 'Spar with me.' } });
    assert.deepEqual(plan.choices.map(choice => choice.id), ['errand', 'more', 'decline']);
    assert.ok(!plan.lines.includes(DRILL_WARNING));
});

test('notes: what a request pays, and what is already in the journal', () => {
    const asked = talkPlan({ person: true, touch: offer });
    assert.ok(asked.note!.startsWith('Request · ' + request.name + ' · '));
    assert.equal(asked.recorded, undefined);
    for (const [input, note] of [
        [{ person: false, text: 'x', fieldNote: {} }, 'Recorded in your field journal'],
        [{ person: false, text: 'x', animal: { seen: true } }, 'Recorded in your wildlife journal'],
    ] as [TalkInput, string][]) assert.deepEqual([talkPlan(input).note, talkPlan(input).recorded], [note, true]);
});

test('no mix of offers gives more than three choices, a repeated one, or a way out first', () => {
    const parts: Partial<TalkInput>[][] = [
        [{}, { touch: offer }, { touch: step() }, { touch: step('No.') }, { touch: { kind: 'line', text: 'Hello.' } }],
        [{}, { way: { element: 'Fire', art: 'Kindle', ready: true } }, { way: { element: 'Fire', art: 'Kindle', ready: false } }],
        [{}, { lock: 'Shut.' }], [{}, { door: 'Go in' }, { errand: 'Carry', window: 'Look' }],
        [{}, { fieldNote: { action: 'Record field note', searches: true } }, { fieldNote: { searches: true } }],
        [{}, { animal: { seen: false, watcher: 'Kit', others: true } }, { animal: { seen: true } }],
        [{}, { approach: 'Hare' }, { seals: 'Paper.' }, { supplies: true, seals: 'Paper.' }], [{}, { bout: { label: 'Spar again', invite: 'It waits.' } }], [{}, { helper: true }],
        [{}, { drill: { offer: 'Spar.' } }],
        [{}, { refuge: { more: true } }, { refuge: { more: false } }], [{}, { topics }, { topics: [...topics, { id: 'b', label: 'B' }] }],
    ];
    let seen = 0;
    const walk = (at: number, input: TalkInput) => {
        if (at < parts.length) { for (const part of parts[at]) walk(at + 1, { ...input, ...part }); return; }
        const { lines, choices } = talkPlan(input);
        seen++;
        if (choices.length > 3 || choices.length === 1 || choices[0]?.id === 'decline' || !lines.length || lines.some(line => !line)
            || new Set(choices.map(choice => choice.id + choice.topic)).size !== choices.length
            || choices.some(choice => choice.id === 'drill') && lines.at(-1) !== DRILL_WARNING)
            assert.fail(JSON.stringify({ input, lines, choices }));
    };
    walk(0, { person: true, text: 'Hi.' });
    walk(0, { person: false });
    assert.ok(seen > 100_000, String(seen));
});

test('a topic is answered in the box, with its follow-up when it has one', () => {
    assert.deepEqual(topicPlan({ id: 'fox', label: 'Ask', say: ' By the  kiln. ' }), { lines: ['By the kiln.'], choices: [] });
    assert.deepEqual(topicPlan({ id: 'fox', label: 'Ask', say: 'By the kiln.', follow: 'Mark the kiln' }).choices,
        [{ id: 'topic', label: 'Mark the kiln', topic: 'fox' }, { id: 'decline', label: 'Not right now' }]);
});

test('faces come from the story book, hollow until the shrine is restored', () => {
    const book = Object.values(scenes as unknown as Record<string, { vnPages?: { speaker?: string; rightImage?: string }[] }>);
    for (const keeper of ['Eda', 'Leth', 'Renn', 'Valeh']) {
        assert.match(talkFace(keeper, book, false) ?? '', /-hollow/, keeper);
        const restored = talkFace(keeper, book, true);
        assert.ok(restored && !restored.includes('-hollow'), keeper);
    }
    assert.ok(talkFace('Fen', book, false));
    assert.equal(talkFace('Nobody', book, false), undefined);
    assert.equal(talkFace('X', [{ vnPages: [{ speaker: 'X' }] }, {}], false), undefined);
    assert.equal(talkFace('X', [{ vnPages: [{ speaker: 'X', rightImage: '/x-hollow.webp' }] }], true), '/x-hollow.webp');
});
