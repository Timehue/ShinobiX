import assert from 'node:assert/strict';
import test from 'node:test';
import { COMPACT_DISPOSITIONS, emptyCompactCampaign, type CompactCampaign } from '../../../../shared/compact-case';
import { COMPACT_CHAPTERS, compactEnding, type CompactStoryLedger } from '../../../../shared/compact-story';
import { compactScene, type Scene } from './compact-scenes';

function read(scene: Scene, state: CompactCampaign) {
    const event = compactScene(scene, state, 'Mitsuki');
    const lines = event.vnPages!.flatMap(page => page.lines!);
    assert.deepEqual(lines.map(line => line.text), event.dialogue);
    return lines;
}

test('missing the Academy and skipping the previous aftermath still leaves the essentials before each decision', () => {
    const state = emptyCompactCampaign();
    assert.doesNotMatch(JSON.stringify(compactScene({ kind: 'cameo' }, state, 'Mitsuki')), /Ritsu/);
    const first = read({ kind: 'opening' }, state).map(line => line.text).join(' ');
    assert.match(first, /two dispatches/);
    assert.doesNotMatch(first, /remember|you asked/i);
    for (const cover of ['cover', 'expose'] as const) {
        const story: CompactStoryLedger = { chapter: 75, completed: [15, 25, 35, 50, 65], dossier: [], cover };
        const mill = read({ kind: 'chapter', chapter: 75 }, { ...state, story, phase: 'chapter-intro' });
        assert.match(mill.map(line => line.text).join(' '), /carter.*guide.*promised.*signed pass.*address/i);
        assert.ok(mill.some(line => line.speaker === 'Player' && /promised/.test(line.text)));
    }
});

test('the mill decision follows the player into the final ledger and journal, independently of the relationship', () => {
    const signs = new Set<string>();
    const outcomes = new Set<string>();
    for (const disposition of COMPACT_DISPOSITIONS) for (const exchange of ['hear-out', 'rematch'] as const)
        for (const cover of ['cover', 'expose'] as const) for (const promise of ['keep-evidence', 'protect-families'] as const)
            for (const intent of ['trust', 'prepare-alone', undefined] as const) {
                const story: CompactStoryLedger = { chapter: 100, completed: [...COMPACT_CHAPTERS], dossier: [], exchange, cover, promise, intent };
                story.ending = compactEnding(story, disposition);
                const state: CompactCampaign = { ...emptyCompactCampaign(), disposition, story, phase: 'chapter-end' };
                const ending = read({ kind: 'conclusion', chapter: 100 }, state);
                const journal = read({ kind: 'replay', chapter: 100 }, {
                    ...state, phase: 'complete', world: { ruler: 'census', cycle: 5, clues: {} },
                });
                assert.deepEqual(journal.slice(-ending.length), ending);
                assert.equal(ending.length, intent ? 6 : 5);
                const page = ending[intent ? 1 : 0]!;
                assert.equal(page.speaker, 'Narrator');
                assert.match(page.text, promise === 'keep-evidence' ? /signed pass.*carter/ : /witnesses.*carter/);
                assert.doesNotMatch(page.text, promise === 'keep-evidence' ? /witnesses/ : /signed pass/);
                signs.add(ending.at(-2)!.text);
                outcomes.add(story.ending + ':' + promise);
            }
    assert.equal(signs.size, 5);
    assert.ok(outcomes.has('truce:keep-evidence') && outcomes.has('truce:protect-families'));
});
