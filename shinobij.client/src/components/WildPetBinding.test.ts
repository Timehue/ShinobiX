import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { before, test } from 'node:test';
import React, { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { WildPetBinding as Screen } from './WildPetBinding';

// Only the first page is drawn here. The arena and stylesheets are the bundler's business.
registerHooks({
    resolve(specifier, context, next) {
        return /\.css$|\/PetShowdownBattle$|\/CapturedPetActor$/.test(specifier)
            ? { url: 'data:text/javascript,export const PetShowdownBattle=()=>null,CapturedPetActor=()=>null', shortCircuit: true }
            : next(specifier, context);
    },
});

// The runner compiles JSX to the classic form.
Object.assign(globalThis, { React });

type Props =ComponentProps<typeof Screen>;
type Journey = NonNullable<Props['journey']>;
let WildPetBinding: typeof Screen;
before(async () => { ({ WildPetBinding } = await import('./WildPetBinding')); });

const pet = { id: 'standard-1-1', templateId: 'standard-1', name: 'Frost Hare', rarity: 'standard', level: 3 } as Props['pet'];
const character = { name: 'Tester', level: 1, pets: [], itemStacks: [] } as unknown as Props['character'];
const rider = (disabled?: string): Journey['team'][number] => ({
    id: 'kit', name: 'Kit', level: 4, disabled, forecast: { level: 3, xp: 20, levelUp: false, above: 0 },
});
const draw = (journey?: Partial<Journey>) => renderToStaticMarkup(createElement(WildPetBinding, {
    character, token: 'token', pet, sharedImages: {}, onVersionedCharacter: () => true, onResolved: () => {},
    journey: journey && { team: [], sealCount: 0, shop: () => {}, renderTraining: () => null, ...journey },
}));
const source = readFileSync(new URL('./WildPetBinding.tsx', import.meta.url), 'utf8').replaceAll('\r\n', '\n');

test('a road encounter opens on the waiting view, with nothing to press first', () => {
    const html = draw({ team: [rider()], place: 'Heron Bank' });
    assert.match(html, /role="status"/);
    assert.match(html, /Frost Hare/);
    assert.match(html, /Heron Bank · Preparing the encounter…/);
    assert.doesNotMatch(html, /<button|<select/);
});

test('a hurt lead gives way in plain sight, and the player can still choose', () => {
    const team = [{ ...rider(), health: 40 }, { ...rider(), id: 'moss', name: 'Moss' }];
    const html = draw({ team });
    assert.match(html, /<option value="kit">Kit · Lv 4 · 40% health/);
    assert.match(html, /<option value="moss" selected="">Moss · Lv 4</);
    assert.match(html, /Kit is hurt, so Moss goes first\. You can choose someone else\./);
    assert.match(html, />Face the wild pet</);
    // A companion marked for this trail keeps its place, and the page says it is hurt.
    const marked = draw({ team: [{ ...team[0], preferred: true }, team[1]] });
    assert.match(marked, /<option value="kit" selected="">/);
    assert.match(marked, /Kit is hurt\. You can choose someone else\./);
    // So does a lead whose only healthy friend is far below its level.
    assert.match(draw({ team: [{ ...team[0], level: 20 }, team[1]] }), /<option value="kit" selected="">[\s\S]*Kit is hurt\. You can choose someone else\./);
});

test('with no better choice a hurt companion goes straight in, and the waiting view shows its health', () => {
    const html = draw({ team: [{ ...rider(), health: 50 }, { ...rider(), id: 'moss', name: 'Moss', health: 52 }] });
    assert.match(html, /Preparing the encounter…[\s\S]*Kit · 50% health/);
    assert.doesNotMatch(html, /<button|<select/);
    assert.doesNotMatch(draw({ team: [rider()] }), /% health/);
});

test('a reload on the choice page asks whether the fight had begun before it starts one', async (t) => {
    const team = [{ ...rider(), health: 40 }, { ...rider(), id: 'moss', name: 'Moss' }];
    assert.match(draw({ team, fresh: false }), /Preparing the encounter…/);
    const begin = source.slice(source.indexOf('async function begin('), source.indexOf('const onShown'));
    assert.match(begin, /if \(starting && choice && !await wildBattleOpen\(character\.name, token\)\) \{[^}]*return setStarting\(false\);\s*\}\s*const response = await startWildBattle\(/);
    const { wildBattleOpen } = await import('../lib/wild-binding-api');
    const sent: unknown[] = [];
    let open = false;
    t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
        sent.push(JSON.parse(String(options.body)).action);
        return open ? Response.json({ ok: true, state: {}, wild: {} }) : Response.json({ error: 'No wild battle found.' }, { status: 404 });
    });
    assert.equal(await wildBattleOpen('Tester', 'token'), false);
    open = true;
    assert.equal(await wildBattleOpen('Tester', 'token'), true);
    assert.deepEqual(sent, ['state', 'state'], 'asking never starts a fight');
});

test('with nobody ready the page explains it and still lets the player leave', () => {
    const html = draw({ team: [rider('Kit needs rest.')] });
    assert.match(html, /Kit needs rest\./);
    assert.match(html, /disabled=""[^>]*>Face the wild pet/);
    assert.match(html, />Buy seals</);
    assert.match(html, /<button type="button">Leave the trail/);
});

test('the main world keeps its own page and never offers the road shop', () => {
    const html = draw();
    assert.match(html, /WILD COMPANION ENCOUNTER/);
    assert.match(html, />Face the wild pet</);
    assert.doesNotMatch(html, /Buy seals|Preparing the encounter/);
});

test('one contact sends one start request, even when effects run twice', () => {
    assert.match(source, /if \(!starting \|\| begun\.current\) return;\n\s*begun\.current = true;\n[^\n]*\n\s*void begin\(/);
});

test('seals are sold only before the first order, and hidden while a companion is being chosen', () => {
    assert.match(source, /const beforeOrders = onRoad && latest\.round === 0/);
    assert.match(source, /\{beforeOrders && <div className="pact-encounter-pack">/);
    assert.match(source, /const sealsShown = !onRoad \|\| \(ordersOpened && !latest\?\.awaitingReserve\)/);
    assert.match(source, /!battleEnded && sealsShown && createPortal\(/);
});

test('counting new seals only reads the battle, so it can never open another', async (t) => {
    assert.match(source, /if \(!bought \|\| !battle \|\| battleEnded\) return;[\s\S]{0,300}?void readWildBattle\(character\.name, token\)\.then/);
    // The one start request belongs to choosing a companion.
    assert.equal(source.match(/startWildBattle\(/g)?.length, 1);
    const sent: unknown[] = [];
    t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
        sent.push(JSON.parse(String(options.body)));
        return Response.json({ error: 'No wild battle found.' }, { status: 404 });
    });
    const { readWildBattle } = await import('../lib/wild-binding-api');
    assert.deepEqual(await readWildBattle('Tester', 'token'), { error: 'No wild battle found.', uncertain: false });
    assert.deepEqual(sent, [{ playerName: 'Tester', token: 'token', action: 'state' }]);
});

test('a refused Run is explained once, in the prompt that asked for it', () => {
    const forfeit = source.slice(source.indexOf('async function forfeit()'), source.indexOf('function finish('));
    assert.match(forfeit, /setRunning\(\{ pending: false, error: 'error' in response \? response\.error : null \}\)/);
    assert.match(forfeit, /if \(!onRoad\) setError\(response\.error\);/);
    assert.equal(forfeit.match(/setError\(/g)?.length, 1);
});

test('the seal cinematic reads the latest state, not the opening one', () => {
    assert.match(source, /playerId: latest \? fielded\(latest\.player\)/);
    assert.match(source, /!fighter\.benched && !fighter\.ko/);
    // Start, turn and capture each answer with the state the arena is moving to.
    assert.equal(source.match(/setLatest\((?:response\.)?state\)/g)?.length, 3);
});
