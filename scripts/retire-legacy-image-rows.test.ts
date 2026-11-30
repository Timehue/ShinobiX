import assert from 'node:assert/strict';
import { before, beforeEach, describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
delete process.env.IMAGE_LEGACY_HASH_WRITE;

import {
    CATEGORIES, DROP_INTERVAL_MS, categoriesToCopy, copyCategoryOf, dropOrder, existingRows, exportedChars, reportText, summarize,
    type PlanFile, type RowPlan,
} from './retire-legacy-image-rows.mts';

type Images = Pick<typeof import('../api/images.js'), 'KNOWN_PREFIXES' | 'categoryFromId'>;
type Retire = typeof import('../api/_image-retire.js');
let images: Images;
let retire: Retire;
let kv: typeof import('../api/_storage.js').kv;

before(async () => {
    images = await import('../api/images.js');
    retire = await import('../api/_image-retire.js');
    ({ kv } = await import('../api/_storage.js'));
});

beforeEach(async () => {
    const keys = await kv.keys('*');
    if (keys.length) await kv.del(...keys);
});

const png = (tag: string) => `data:image/png;base64,${Buffer.from(`image-${tag}`).toString('base64')}`;

function row(key: string, chars: number, over: Partial<RowPlan> & { counts?: Partial<RowPlan['counts']> } = {}): RowPlan {
    return {
        key, kind: key === 'shared:images' ? 'monolith' : 'hash', category: null, exists: true, chars, uncovered: [], differing: [], strays: [], token: `t-${key}`, droppable: true,
        ...over,
        counts: { ids: 1, tombstones: 0, served: 1, uncovered: 0, differing: 0, unserved: 0, strays: 0, ...over.counts },
    };
}

describe('retire-legacy-image-rows: what the script decides', () => {
    it('plans exactly the categories the server has', () => {
        const server = [...new Set([...Object.values(images.KNOWN_PREFIXES), 'misc'])].sort();
        assert.deepEqual([...CATEGORIES], server);
    });

    it('files an id under the category the server copies it in', () => {
        for (const id of ['avatar:a', 'vn:page', 'petbody:wolf', 'petcard:x', 'leader:kage', 'sector-base:n', 'misc:x', 'constructor:x']) {
            assert.equal(copyCategoryOf(id), images.categoryFromId(id), id);
        }
    });

    it('drops the smallest row first, each row once, and skips rows that are gone', () => {
        const rows = [row('shared:imgfields:pet', 900), row('shared:images:avatar', 10), row('shared:imgfields:ai', 50),
            row('shared:images:misc', 0, { exists: false, droppable: false }), row('shared:imgfields:ai', 50)];
        assert.deepEqual(dropOrder(rows).map((r) => r.key), ['shared:images:avatar', 'shared:imgfields:ai', 'shared:imgfields:pet']);
        assert.equal(existingRows(rows).length, 3);
    });

    it('names the categories that still need a copy from the uncovered ids', () => {
        const rows = [
            row('shared:imgfields:misc', 5, { droppable: false, uncovered: ['leader:kage'], counts: { uncovered: 1 } }),
            row('shared:images:pet', 5, { droppable: false, uncovered: ['petbody:wolf', 'pet:cub'], counts: { uncovered: 2 } }),
            row('shared:imgfields:ai', 5),
        ];
        assert.deepEqual(categoriesToCopy(rows, copyCategoryOf), ['leader', 'pet']);
    });

    it('totals the plan, flags blocked and unplanned rows, and budgets WAL at twice the data', () => {
        const rows = [
            row('shared:imgfields:pet', 16_000_000, { differing: ['pet:wolf', 'pet:cub'], counts: { differing: 2 } }),
            row('shared:imgfields:misc', 500_000, { strays: ['petbody:deploy-probe'], counts: { strays: 1 } }),
            row('shared:images:avatar', 40_000, { droppable: false, uncovered: ['avatar:c'], counts: { uncovered: 1 } }),
        ];
        const plan = { rows, remaining: [...rows.map((r) => r.key), 'shared:images'] };
        const s = summarize(plan);
        assert.equal(s.rows, 3);
        assert.equal(s.chars, 16_540_000);
        assert.deepEqual([s.uncovered, s.differing, s.strays], [1, 2, 1]);
        assert.deepEqual(s.blocked, ['shared:images:avatar']);
        assert.deepEqual(s.unplanned, ['shared:images']);
        assert.equal(s.walBudgetBytes, 33_080_000);
        assert.equal(s.walBudgetLargestStepBytes, 32_000_000);
        assert.equal(s.minutes, Math.ceil((2 * DROP_INTERVAL_MS) / 60_000));

        const text = reportText({ format: 'legacy-image-retire-plan-v1', baseUrl: 'https://example.test', createdAt: '2026-11-30T00:00:00.000Z', ...plan } as PlanFile);
        assert.match(text, /Rows to delete: 3, holding 16\.54 MB/);
        assert.match(text, /shared:imgfields:misc: petbody:deploy-probe/);
        assert.match(text, /shared:imgfields:pet: pet:wolf, pet:cub/, 'differing ids are named per row');
        assert.match(text, /signing off this report approves that/);
        assert.match(text, /NOT PLANNED .*shared:images/);
        assert.match(text, /Not ready: shared:images:avatar/);
    });

    it('counts a downloaded row the way the server plan does, so a backup is checked against the plan', async () => {
        await kv.set('shared:imgfields:avatar', { 'avatar:a': png('a'), 'avatar:t': '', 'avatar:odd': { nested: png('ignored') } });
        await kv.set('shared:images', { avatar: { 'avatar:a': png('ancient') }, 'item:old': png('old') });
        for (const key of ['shared:imgfields:avatar', 'shared:images']) {
            const plan = await retire.planLegacyRow(key, kv);
            assert.equal(exportedChars(await retire.exportLegacyRow(key, { store: kv }), plan.kind), plan.chars, key);
            assert.ok(plan.chars > 0);
        }
        assert.equal(exportedChars(null, 'hash'), 0);
    });
});
