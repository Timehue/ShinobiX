import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import test from 'node:test';
import { FEN_FIRST, JOURNEY_ENCOUNTERS } from '../../../../shared/first-pact-journey';
import { journeyAreas } from '../../../../shared/first-pact-journey-world';
import { entranceCalls, entranceLine, entranceMs, journeyEntrance } from './journey-entrance';

const pet = (name: string, extra: { benched?: boolean; ko?: boolean } = {}) => ({ name, benched: false, ko: false, ...extra });
const state = (enemy: ReturnType<typeof pet>[], player = [pet('Kit')]) => ({ enemy, player });
const sites = [...journeyAreas()].flatMap(area => area.sites);
const siteNamed = (name: string) => sites.find(site => site.name === name)!;

test('a trainer calls out the leads and leaves the bench and the fallen out', () => {
    assert.deepEqual(entranceCalls(state([pet('Ironback Turtle')]), 'Tovin'), ['Tovin sends out Ironback Turtle.', 'Go, Kit!']);
    assert.deepEqual(entranceCalls(state(
        [pet('Direwolf'), pet('Ocelot'), pet('Cormorant', { benched: true })],
        [pet('Rook', { ko: true }), pet('Kit'), pet('Moss')],
    ), 'Eda'), ['Eda sends out Direwolf and Ocelot.', 'Go, Kit and Moss!']);
});

test('two people send out together, and three leads read as a list', () => {
    assert.equal(entranceCalls(state([pet('A'), pet('B'), pet('C')]), 'Siv and Penn')[0], 'Siv and Penn send out A, B and C.');
});

test('a habitat host steps up, and a wild animal appears under its title', () => {
    assert.equal(entranceCalls(state([pet('Kiln Fox')]), 'Kiln Fox', 'habitat')[0], 'Kiln Fox steps up for the bout.');
    for (const [name, call] of [
        ['Frost Hare', 'A wild Frost Hare appears!'],
        ['Ember Ocelot', 'A wild Ember Ocelot appears!'],
        ['Elder Frost Hare', 'An Elder Frost Hare appears!'],
        ['Chromatic Elder Frost Hare', 'A Chromatic Elder Frost Hare appears!'],
    ]) assert.equal(entranceCalls(state([pet(name)]), name, 'wild')[0], call);
});

test('a side with nobody standing is not announced', () => {
    assert.deepEqual(entranceCalls(state([pet('A', { ko: true })], []), 'Tovin'), []);
});

test('every shipped opening and closing line has exactly one pair of quotes', () => {
    assert.equal(entranceLine('Ready?'), '“Ready?”');
    assert.equal(entranceLine(' “Ready?” '), '“Ready?”');
    assert.equal(entranceLine('“Ready?” He waits. “Go.”'), '““Ready?” He waits. “Go.””');
    for (const e of [...JOURNEY_ENCOUNTERS, FEN_FIRST]) for (const text of [e.intro, e.win, e.loss]) {
        const line = entranceLine(text);
        assert.match(line, /^“[^“”][^]*[^“”]”$/, e.id);
        assert.equal(entranceLine(line), line, e.id);
    }
});

test('the card stays between 3.2 and 7 seconds', () => {
    assert.equal(entranceMs(), 3200);
    assert.equal(entranceMs('x'.repeat(60)), 4100);
    assert.equal(entranceMs('x'.repeat(120)), 6800);
    assert.equal(entranceMs('x'.repeat(400)), 7000);
});

test('the card uses the story portrait, then the world figure, then no face', () => {
    const events = [{ vnPages: [{ speaker: 'Eda', rightImage: '/eda-hollow.webp' }, { speaker: 'Eda', rightImage: '/eda.webp' }, { speaker: 'Fen', rightImage: '/fen.webp' }] }];
    const card = (name: string, extra = {}) => journeyEntrance({ state: state([pet('A')]), name, events, ...extra });
    assert.equal(card('Eda').portrait, '/eda-hollow.webp');
    assert.equal(card('Eda', { restored: true }).portrait, '/eda.webp');
    assert.equal(card('Fen and the ferry crew').portrait, '/fen.webp');
    const tovin = card('Tovin', { site: siteNamed('Tovin') });
    assert.equal(tovin.portrait, undefined);
    assert.match(tovin.figure!, /^\/world-figures\/v1\/toma-reed\.webp\?v=/);
    const turtle = card('Ironback Turtle', { kind: 'wild', site: siteNamed('Tovin') });
    assert.deepEqual([turtle.portrait, turtle.figure], [undefined, undefined]);
});

test('a line the talk box has just spoken is not said twice, and the closing line stays', () => {
    const input = { state: state([pet('A')]), name: 'Tovin', line: 'Who’s first?', result: { win: 'Well fought.', loss: '“Again?”' } };
    assert.equal(journeyEntrance(input).line, '“Who’s first?”');
    const spoken = journeyEntrance({ ...input, spoken: true });
    assert.equal('line' in spoken, false);
    assert.deepEqual(spoken.result, { win: '“Well fought.”', loss: '“Again?”' });
    assert.equal(journeyEntrance({ ...input, kind: 'habitat', line: 'The fox stretches.' }).line, 'The fox stretches.');
});

test('every trainer on the road has a figure that exists', () => {
    // The turtle and the rail in the Court are not people.
    const trainers = sites.filter(site => site.kind === 'battle' && site.style !== 'turtle' && site.name !== 'Tournament rail');
    assert.ok(trainers.length > 40);
    for (const site of trainers) {
        const { figure } = journeyEntrance({ state: state([pet('A')]), name: site.name, site });
        assert.ok(figure, site.id);
        assert.ok(existsSync(new URL('../../../public' + figure.split('?')[0], import.meta.url)), figure);
    }
});
