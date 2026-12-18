import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { COMPACT_CLANS, COMPACT_HIDEOUTS } from '../../../../shared/compact-hideouts';
import { COMPACT_DISPATCH, COMPACT_STORY } from '../../../../shared/compact-story';
import { compactScene } from './compact-scenes';
import type { CompactCampaign } from '../../../../shared/compact-case';

const PUBLIC = fileURLToPath(new URL('../../../public', import.meta.url));
const served = (url: string) => existsSync(PUBLIC + url) && statSync(PUBLIC + url).size > 0;

test('every Compact art path the story, hideouts and fights use is a shipped file', () => {
    const urls = new Set<string>();
    for (const clan of COMPACT_CLANS) {
        const hold = COMPACT_HIDEOUTS[clan];
        urls.add(hold.portrait).add(hold.floorArt.room).add(hold.floorArt.passage);
    }
    for (const beat of Object.values(COMPACT_STORY)) for (const line of [...beat.intro, ...beat.close]) if (line.portrait) urls.add(line.portrait);
    for (const line of COMPACT_DISPATCH) if ('portrait' in line && line.portrait) urls.add(line.portrait);
    const state = { story: { chapter: 15 } } as unknown as CompactCampaign;
    for (const chapter of Object.keys(COMPACT_STORY).map(Number) as (keyof typeof COMPACT_STORY)[]) {
        for (const page of compactScene({ kind: 'replay', chapter }, state, 'You').vnPages ?? []) urls.add(page.image!);
    }
    for (const clan of COMPACT_CLANS) {
        const boss = compactScene({ kind: 'boss' }, { ...state, operation: { clan, purpose: 'world' } } as unknown as CompactCampaign, 'You');
        urls.add(boss.vnPages![0]!.image!).add(boss.vnPages![0]!.rightImage!);
        assert.match(boss.vnPages![0]!.rightImage!, /^\/portraits\/cinematic\/compact\//, `${clan} commander speaks with a square avatar`);
    }
    urls.add(compactScene({ kind: 'cameo' }, state, 'You').vnPages![0]!.image!);
    urls.add('/npc-portraits/ritsu.avif').add('/combat-actors/named/ritsu-idle.webp');
    const missing = [...urls].filter(url => !served(url));
    assert.deepEqual(missing, []);
    assert.ok(urls.size >= 20, `only ${urls.size} art paths were checked`);
});

test('every Compact speaker with a face speaks with a full visual-novel portrait, not a square avatar', () => {
    const lines = [...Object.values(COMPACT_STORY).flatMap(beat => [...beat.intro, ...beat.close]), ...COMPACT_DISPATCH];
    const square = lines.filter(line => 'portrait' in line && line.portrait && !line.portrait.startsWith('/portraits/cinematic/compact/'))
        .map(line => line.speaker);
    assert.deepEqual([...new Set(square)], []);
});

test('Ritsu no longer borrows the Hollow Rift courier portrait anywhere in the Compact', () => {
    for (const file of ['../../../../shared/compact-lines.ts', '../../../../shared/compact-script.ts', './CompactCasebook.tsx',
        './CompactFieldContact.tsx', '../../../../api/story/_compact-combat.ts']) {
        assert.doesNotMatch(readFileSync(new URL(file, import.meta.url), 'utf8'), /wanderer-courier/, file);
    }
});
