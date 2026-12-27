import test from 'node:test';
import { existsSync } from 'node:fs';
import { COMPACT_CHAPTERS } from '../shared/compact-story.ts';
import assert from 'node:assert/strict';
import { auditScenes, sampleScenes, dashPunctuation, sourceProse, isDashException, DASH_EXCEPTIONS } from './narrative-audit.mts';
import { buildCorpus, supplementalSources, type Page, type Scene } from './narrative-corpus.mts';
import { auditCreatorExport, builtinNarrativeEvents } from './narrative-creator-content.mts';
import { buildCreatorExport } from './export-creator-content.mts';
import { defaultPetEncounterVn } from '../shinobij.client/src/data/default-vn-events.ts';
import { ECHOES_WITNESS_CONTENT } from '../shinobij.client/src/data/echoes-of-war-scenes.ts';
import { FIND_SCENES } from '../shinobij.client/src/lib/gathering-vn.ts';
import { LEGACY_DEFS } from '../api/_legacy-defs.ts';
import { CHRONICLE_LEGACY_SOURCES } from '../shared/legacy-card-sources.ts';
const page = (choices: Page['choices']): Page => ({ title: 'A door', scene: 'A locked room', speaker: 'Keeper', dialogue: ['Run!'], choices });
const scene = (pages: Page[]): Scene => ({ id: 'test', family: 'test', source: 'fixture', context: '', graph: true, pages });
const errors = (s: Scene) => auditScenes([s]).filter(f => f.severity === 'error').map(f => f.code);
test('Chronicle Legacy descriptions match the authoritative deed records', () => {
    for (const source of CHRONICLE_LEGACY_SOURCES) {
        assert.equal(source.flavor, LEGACY_DEFS.find(def => def.id === source.id)?.flavor, source.id);
    }
});
test('audit rejects dangling targets, closed loops, hidden choices and orphan pages', () => {
    assert.ok(errors(scene([page([{ text: 'Leave', nextPage: 2 }])])).includes('branch-reference'));
    assert.ok(errors(scene([page([{ text: 'Leave', nextPage: -1 }])])).includes('branch-reference'));
    assert.ok(errors(scene([page([{ text: 'Next', nextPage: 1 }]), page([{ text: 'Back', nextPage: 0 }])])).includes('closed-branch'));
    assert.ok(errors(scene([page([{ text: 'Leave', nextPage: 0, requireTrait: 'key' }])])).includes('gated-dead-end'));
    assert.ok(errors(scene([page([{ text: 'Leave', nextPage: 0 }]), page(undefined)])).includes('unreachable-page'));
});
test('audit accepts an explicitly declared external choice completion', () => {
    const external = scene([page([{ text: 'Choose materials', nextPage: -1 }])]);
    external.externalChoiceCompletion = true;
    assert.deepEqual(errors(external), []);
});
test('audit follows earned traits and allows a conversation hub with an exit', () => {
    assert.deepEqual(errors(scene([page([{ text: 'Take key', nextPage: 1, trait: 'key' }]), page([{ text: 'Leave', nextPage: 1, requireTrait: 'key' }])])), []);
    assert.deepEqual(errors(scene([page([{ text: 'Ask', nextPage: 1, requireTrait: 'memory' }, { text: 'Leave', nextPage: 0 }]), page([{ text: 'Back', nextPage: 0 }])])), []);
    // Each incoming key state has one visible choice; no false dead-end warning.
    assert.deepEqual(errors(scene([page([{ text: 'Open', nextPage: 0, requireTrait: 'key' }, { text: 'Knock', nextPage: 0, forbidTrait: 'key' }])])), []);
});
test('short dialogue stays advisory; unresolved variables and duplicate identities fail', () => {
    const s = scene([page(undefined)]);
    assert.deepEqual(errors(s), []);
    assert.ok(auditScenes([s]).some(f => f.code === 'short-line' && f.severity === 'warning'));
    s.pages[0].dialogue = ['Hello {nam}.'];
    assert.ok(errors(s).includes('unknown-variable'));
    assert.ok(auditScenes([s, s]).some(f => f.code === 'duplicate-scene'));
});
test('an asset path shown as a caption or line fails; review annotations do not', () => {
    const shown = (family: string, extra: Partial<Scene>, p: Partial<Page>) => auditScenes([{ ...scene([{ ...page(undefined), ...p }]), family, ...extra }]).filter(f => f.code === 'asset-path');
    // The live bug: the Sage VN printed its backdrop path as the scene caption.
    assert.equal(shown('legacy', { readerCaptions: true }, { scene: '/scenes/legacy-sage-offer.png' }).length, 1);
    assert.equal(shown('road', {}, { title: 'scenes/road.webp' }).length, 1);
    assert.equal(shown('tutorial', {}, { dialogue: ['Narrator: Look at https://example.com/art.png'] }).length, 1);
    // A catalog family's scene field is an inventory note, not reader text.
    assert.deepEqual(shown('hollow-gate', {}, { scene: '/scenes/hollow-gate-intro.png' }), []);
    const corpus = buildCorpus();
    assert.equal(corpus.find(s => s.id === 'legacy/legacy-sage-offer')?.readerCaptions, true, 'the Sage captions are reader text');
    // Tutorial kickers, caravan cards and First Pact name plates are shown too.
    for (const family of ['tutorial', 'caravan', 'first-pact']) {
        const scenes = corpus.filter(s => s.family === family && !s.catalog);
        assert.ok(scenes.length && scenes.every(s => s.readerCaptions), `${family} titles and captions are player text`);
    }
    assert.deepEqual(auditScenes(corpus).filter(f => f.code === 'asset-path'), []);
});
test('Compact chapters, alternate endings and hideout encounters use installed artwork', () => {
    const scenes = buildCorpus().filter(s => s.family === 'compact');
    assert.equal(new Set(scenes.map(s => s.id)).size, scenes.length);
    for (const chapter of COMPACT_CHAPTERS) {
        for (const kind of ['chapter', 'conclusion'])
            assert.ok(scenes.some(s => s.variantGroup === `compact/${chapter}/${kind}`), `${chapter} ${kind}`);
    }
    for (const ending of ['ally', 'enemy', 'truce'])
        assert.ok(scenes.some(s => s.id.startsWith(`compact/100/conclusion/${ending}/`)), ending);
    assert.equal(scenes.filter(s => s.variantGroup === 'compact/boss').length, 5);
    const shots = new Set<string>();
    const portraits = new Set<string>();
    for (const { id, pages } of scenes) {
        assert.ok(pages.length, id);
        for (const p of pages) {
            assert.ok(p.image, id);
            shots.add(p.image);
            if (p.rightImage) portraits.add(p.rightImage);
        }
    }
    assert.ok(shots.size >= 11 && portraits.size > 0);
    for (const art of [...shots, ...portraits]) {
        assert.match(art, /^\/(scenes|portraits)\//);
        assert.ok(existsSync(new URL(`../shinobij.client/public${art}`, import.meta.url)), art);
    }
});

test('witness choices keep their written records and every council reply has its speaker', () => {
    const corpus = buildCorpus();
    for (const [era, witness] of Object.entries(ECHOES_WITNESS_CONTENT)) {
        const scene = corpus.find(s => s.id === `echoes/witness/${era}`);
        assert.ok(scene, era);
        const record = scene.pages.find(p => p.title === 'Witness record');
        assert.deepEqual(record?.dialogue, witness.choices.flatMap(c => [c.label, c.record]));
        const replies = Object.values(witness.haldenAcknowledgements);
        const spoken = [witness.prompt, ...Object.values(witness.battleCallbacks), ...Object.values(witness.nextEraAcknowledgements)]
            .filter(page => page.speaker === 'Halden').flatMap(page => page.dialogue);
        assert.deepEqual(scene.pages.filter(p => p.speaker === 'Halden').flatMap(p => p.dialogue), [...spoken, ...replies]);
        assert.equal(scene.pages.some(p => p.speaker === 'Narrator' && p.dialogue.some(line => replies.includes(line))), false);
    }
});

test('whole corpus passes structural checks; sampling is repeatable and spans families and villages', () => {
    const corpus = buildCorpus();
    assert.deepEqual(auditScenes(corpus).filter(f => f.severity === 'error'), []);
    const gathering = corpus.filter(s => s.family === 'gathering');
    const expectedGatheringIds = Object.keys(FIND_SCENES).flatMap(biome =>
        [false, true].flatMap(rareTrace => [false, true].map(repeat =>
            `gathering/${biome}/${rareTrace ? 'trace' : 'common'}/${repeat ? 'repeat' : 'first'}`)));
    assert.deepEqual(gathering.map(s => s.id).sort(), expectedGatheringIds.sort());
    assert.deepEqual(auditScenes(gathering).filter(f => f.severity === 'error'), []);
    assert.deepEqual(auditScenes(gathering).filter(f => f.code === 'repeated-line'), [], 'runtime variants of the same gathering scene should not create duplicate-copy warnings');
    const sample = sampleScenes(corpus, 26, 20260919);
    assert.deepEqual(sample.map(s => s.id), sampleScenes(corpus, 26, 20260919).map(s => s.id));
    assert.equal(new Set(sample.map(s => s.family)).size, new Set(corpus.map(s => s.family)).size);
    assert.equal(new Set(sample.filter(s => s.family === 'campaign').map(s => s.village)).size, 4);
});
test('dash rule: pauses fail, word hyphens, math and code do not', () => {
    for (const pause of ['I thought I knew him—but I didn\'t.', 'Not fear – recognition.', 'Wait - listen.', 'He stopped -- then ran.', 'Stay here -and hide.', 'It was—', '"Wait-"', 'Lower the gate- now.', 'Rift \u2212 closed'])
        assert.ok(dashPunctuation(pause), pause);
    for (const legit of ['first-clear rewards', 'a level-gated door', 'a twenty-year-old record', 'first- and second-rank seals', 'Pet gear: +25% Attack, \u221212% Defense', 'Take -5 damage', 'fp-palette-${npc.palette}', 'drop-shadow(0 0 5px var(--purple-400))', '${a} - ${b}'.replace(' - ', '-')])
        assert.equal(dashPunctuation(legit), undefined, legit);
    assert.ok(dashPunctuation('${hunter} \u2014 ${bounty} ryo'), 'template code does not hide a pause between values');
    assert.ok(auditScenes([scene([page(undefined)])].map(s => ({ ...s, pages: [{ ...s.pages[0], dialogue: ['Keeper: Run\u2014now.'] }] }))).some(f => f.code === 'dash-punctuation' && f.severity === 'error'));
});
test('narrative source files outside the scene corpus carry no dash pauses', () => {
    const found = supplementalSources.flatMap(file => sourceProse(file).filter(({ text }) => dashPunctuation(text) && !isDashException(file, text)).map(({ line, text }) => `${file}:${line}: ${text}`));
    assert.deepEqual(found, []);
    for (const exception of DASH_EXCEPTIONS) assert.ok(exception.reason.trim(), `${exception.file} exception needs a reason`);
});
test('Creator export audit classifies stale built-in copies, custom scenes and id problems', () => {
    const builtins = builtinNarrativeEvents();
    const chapterId = 'story-frostfang-village-4-0';
    assert.ok(builtins.has(chapterId) && builtins.has('sys-pet-encounter') && builtins.has('pet-encounter'));
    const stale = { ...builtins.get(chapterId)!, vnPages: [{ title: 'The Pack Survives', scene: 'Snow', speaker: 'Elder Sova', dialogue: ['Elder Sova: It is my honor to meet someone chosen by the Frost Echo.'] }] };
    const custom = (overrides: Record<string, unknown> = {}) => ({ id: 'event-lanterns', name: 'Lantern Night', biome: 'forest', icon: 'L', eventKind: 'visualNovel', levelReq: 3, xpReward: 0, ryoReward: 0, staminaReward: 0, dialogue: [], vnPages: [{ title: 'Lanterns', scene: 'Dusk at the gate', speaker: 'Toma Reed', dialogue: ['Toma Reed: Hold the ladder steady. I\'ll hang the last one.'] }], ...overrides });
    const exported = {
        slots: {
            admin1: { creatorEvents: [custom({ vnPages: [{ title: 'Lanterns', scene: 'Dusk', speaker: 'Toma Reed', dialogue: ['Toma Reed: An older draft.'] }] })] },
            admin2: {
                creatorEvents: [stale, custom(), { id: 'bad id!', name: 'x' }, { id: 'story-not-a-real-chapter', name: 'Mislabelled', eventKind: 'visualNovel', dialogue: ['Narrator: Hi.'] },
                    { id: 'event-test', name: 'Ryo', eventKind: 'reward', ryoReward: 500000, levelReq: 1, xpReward: 0, staminaReward: 0, vnTitle: 'A Stranger', vnScene: 'Rain', vnSpeaker: 'Unknown Shinobi', dialogue: ['Admin Event: Test your strength, shinobi.'] },
                    { ...custom({ id: 'event-dup' }) }, { ...custom({ id: 'event-dup' }) }],
                petEncounterVn: { ...defaultPetEncounterVn },
            },
        },
        published: { creatorEvents: { field: 'creatorEvents', version: 2, value: [custom({ id: 'event-published', dialogue: [], vnPages: [{ title: 'Road', scene: 'A road', speaker: 'Narrator', dialogue: ['Narrator: A cart waits\u2014empty.'] }] })] } },
    };
    const { inventory, findings, summary } = auditCreatorExport(exported, 'fixture.json', builtins);
    const codes = (id: string) => findings.filter(f => f.scene.includes(id) || f.detail.includes(id)).map(f => f.code);
    assert.equal(inventory.find(row => row.id === chapterId)?.kind, 'stale-builtin-copy');
    assert.match(inventory.find(row => row.id === chapterId)?.note ?? '', /retired lore: Frost Echo/);
    assert.equal(inventory.find(row => row.id === 'sys-pet-encounter')?.kind, 'current-builtin-copy');
    assert.ok(codes('event-lanterns').includes('creator-shadowed-copy'), 'admin2 replacing a different admin1 copy is reported');
    assert.ok(codes('bad id!').includes('creator-invalid-id'));
    assert.ok(codes('story-not-a-real-chapter').includes('creator-reserved-id'));
    assert.ok(codes('event-test').includes('creator-placeholder'));
    assert.ok(codes('event-dup').includes('creator-duplicate-id'));
    assert.equal(inventory.find(row => row.id === 'event-test')?.visibility, 'admin-only');
    assert.equal(inventory.find(row => row.id === 'event-lanterns')?.visibility, 'player-visible');
    assert.equal(summary.sources.find(s => s.name === 'published')?.events, 1, 'content-store records are unwrapped');
    // Custom scenes join the scene audit, so the dash rule and structural checks apply to them too.
    const { scenes } = auditCreatorExport(exported, 'fixture.json', builtins);
    assert.ok(auditScenes(scenes).some(f => f.code === 'dash-punctuation' && f.scene.startsWith('creator/event-published')));
});
test('Creator export script keeps only narrative fields and never invents published content', () => {
    const exported = buildCreatorExport({ admin1: { creatorEvents: [{ id: 'event-a' }], ryo: 99, password: 'x' }, admin2: null }, 'fixture', new Date(0));
    assert.deepEqual(Object.keys(exported.slots.admin1).sort(), ['ancientChestVn', 'creatorEvents', 'creatorMissions', 'creatorRaids', 'hollowGateEventConfig', 'petEncounterVn']);
    assert.equal(JSON.stringify(exported).includes('password'), false);
    assert.deepEqual(exported.published, {});
    assert.equal(auditCreatorExport(exported, 'fixture').summary.custom, 1);
});
