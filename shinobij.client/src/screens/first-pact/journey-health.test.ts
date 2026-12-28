import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { journeyEncounter, newJourney, type JourneyChoice, type JourneyProgress } from '../../../../shared/first-pact-journey';
import { showdownCritChance } from '../../lib/showdown-hud';
import { boutHealth, firstHurt, healthNote, hurtPercent, mealNews, wildLead } from './journey-health';

registerHooks({
    resolve(specifier, context, next) {
        return /\.css$/.test(specifier) ? { url: 'data:text/javascript,', shortCircuit: true } : next(specifier, context);
    },
});
// The runner compiles JSX to the classic form.
Object.assign(globalThis, { React });

const KIT = 'owned:kit', MOSS = 'owned:moss';
const whole: JourneyProgress = { ...newJourney(), scene: null, cleared: ['floodbell-handler'], party: [KIT, MOSS],
    members: [KIT, MOSS].map(key => ({ key, level: 5 })) };
const hurt: JourneyProgress = { ...whole, health: { [KIT]: 650 } };

test('only a hurt companion has a percentage, and it never reads as full or empty', () => {
    assert.equal(hurtPercent(whole, KIT), undefined);
    assert.equal(hurtPercent(hurt, MOSS), undefined);
    assert.equal(hurtPercent(hurt, KIT), 65);
    assert.equal(hurtPercent({ health: { [KIT]: 999 } }, KIT), 99);
    assert.equal(hurtPercent({ health: { [KIT]: 1 } }, KIT), 1);
    assert.equal(healthNote(65), ' · 65% health');
    assert.equal(healthNote(undefined), '');
});

test('the team sheet shows health where it counts and says when the party is restored first', () => {
    const road = journeyEncounter('floodbell-handler')!, keeper = journeyEncounter('floodbell-keeper')!, fen = journeyEncounter('fen-first')!;
    assert.deepEqual(boutHealth(whole, keeper, whole.party), { shown: false });
    assert.deepEqual(boutHealth(hurt, road, hurt.party), { shown: true });
    assert.deepEqual(boutHealth(hurt, keeper, hurt.party), { shown: false, line: 'The shrine keepers see to your companions before the bout.' });
    const friendly = boutHealth(hurt, fen, hurt.party);
    assert.equal(friendly.shown, false);
    assert.match(friendly.line!, /friendly bout at full health/);
    // Before Tovin is beaten every fight starts at full health.
    assert.equal(boutHealth({ ...hurt, cleared: [] }, road, hurt.party).shown, false);
});

test('half health is explained only when a whole party comes back hurt', () => {
    assert.equal(firstHurt(whole, hurt), true);
    assert.equal(firstHurt(hurt, hurt), false);
    assert.equal(firstHurt(whole, whole), false);
    assert.equal(firstHurt(undefined, hurt), false);
});

test('a healthy companion stands in for a hurt lead, within reach of its level', () => {
    const kit = { id: 'kit', level: 20, health: 40 }, low = { id: 'low', level: 14 }, moss = { id: 'moss', level: 15 };
    const away = { id: 'away', level: 20, disabled: 'Away' };
    const meets = (...team: Parameters<typeof wildLead>[0][number][]) => {
        const row = wildLead(team);
        return row && [row.sent.id, row.choice];
    };
    assert.deepEqual(meets({ ...kit, health: 80 }, moss), ['kit', undefined]);
    assert.deepEqual(meets(kit, away, low, moss), ['moss', 'replaced']);
    assert.deepEqual(meets(kit, { ...moss, health: 60 }), ['moss', 'replaced']);
    // Nobody is clearly better, so the player's own lead goes and nothing stops the road.
    for (const health of [40, 42, 59]) assert.deepEqual(meets(kit, { ...moss, health }), ['kit', undefined]);
    assert.deepEqual(meets(kit), ['kit', undefined]);
    // The lead or the marked one goes hurt, but a healthier companion is there to choose.
    assert.deepEqual(meets(kit, low), ['kit', 'hurt']);
    assert.deepEqual(meets(moss, { ...kit, preferred: true }), ['kit', 'hurt']);
    assert.deepEqual(meets({ ...kit, preferred: true }, { ...moss, health: 50 }), ['kit', undefined]);
    assert.equal(meets(away), undefined);
});

test('a meal below the training limit reports the training as well as the health', () => {
    assert.equal(mealNews('Kit', true, false), 'Kit is back to full health and finished training.');
    assert.equal(mealNews('Kit', true, true), 'Kit is back to full health.');
    assert.equal(mealNews('Kit', false, false), 'Kit finished training.');
});

test('camp feeds a hurt companion at the training limit and names the hurt when the meals are gone', async () => {
    const { JourneyCampBook } = await import('./JourneyCampBook');
    const choices = [KIT, MOSS].map(key => ({ key, name: key === KIT ? 'Kit' : 'Moss' }) as JourneyChoice);
    const draw = (journey: JourneyProgress) => renderToStaticMarkup(createElement(JourneyCampBook,
        { journey, choices, busy: false, mark: () => {}, close: () => {}, run: async () => null }));
    const members = hurt.members.map(row => ({ ...row, level: 99 }));
    const area = 'floodbell-road';
    const fed = draw({ ...hurt, members, camp: { fish: { [area]: 'Carp' }, meals: 1 } as JourneyProgress['camp'] });
    assert.match(fed, /<button>Feed Kit<small>[^<]*65% health/);
    assert.match(fed, /<button disabled="">Feed Moss/);
    assert.match(draw(hurt), /Hurt travelers: Kit 65% health\./);
    assert.doesNotMatch(draw(whole), /Hurt travelers/);
});

test('the companion picker shows health and says it once to a screen reader', async () => {
    const { JourneyCompanions } = await import('./JourneyCompanions');
    const choices = [KIT, MOSS].map(key => ({ key, name: key === KIT ? 'Kit' : 'Moss' }) as JourneyChoice);
    const html = renderToStaticMarkup(createElement(JourneyCompanions, { journey: hurt, choices, portrait: () => undefined, load: async () => [],
        busy: false, swap: async () => true, recruit: async () => true, train: () => {} }));
    assert.match(html, /aria-label="Kit · 65% health" aria-description="Lead 1 · Lv 5"[^>]*><span>Kit<small>Lead 1 · Lv 5 · 65%\u00a0health/);
    assert.match(html, /aria-label="Moss" aria-description="Lead 2 · Lv 5"[^>]*><span>Moss<small>Lead 2 · Lv 5</);
});

test('the training bench says what a critical hit does and where there are none', async () => {
    const { JourneyTrainingBench } = await import('./JourneyTrainingBench');
    const members = [{ key: KIT, level: 20, allocation: { vitality: 0, power: 0, guard: 0, agility: 20 } }];
    const html = renderToStaticMarkup(createElement(JourneyTrainingBench, { journey: { ...whole, party: [KIT], members },
        choices: [{ key: KIT, name: 'Kit' } as JourneyChoice], portrait: () => undefined, busy: false, save: async () => true }));
    assert.match(html, /% of base speed\. 20% chance of a critical hit\.</);
    assert.match(html, /A critical hit does double damage\. Keeper replays, weekly sittings and friendly spars have none\./);
});

test('only a move that strikes shows a critical chance', () => {
    const chance = (kind: string, power = 40, signature = false) => showdownCritChance({ kind, power, signature }, .2);
    for (const kind of ['damage', 'burn', 'stun', 'mark', 'debuff', 'slow', 'movelock', 'confuse', 'lifesteal']) assert.equal(chance(kind), .2, kind);
    for (const kind of ['heal', 'cleanse', 'protect', 'weather', 'buff', 'haste', 'move', 'shield', 'barrier', 'absorb', 'taunt']) assert.equal(chance(kind), 0, kind);
    assert.equal(chance('damage', 40, true), 0);
    assert.equal(chance('damage', 0), 0);
    assert.equal(showdownCritChance({ kind: 'damage', power: 40, signature: false }), 0);
});
