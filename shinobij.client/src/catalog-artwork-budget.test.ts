import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { starterItems } from './data/starter-items';
import { builtInJutsuIds } from './data/jutsu';
import { LEGACY_JUTSU_BY_ID } from './data/legacy-jutsu';
import { CLAN_JUTSU_ID } from '../../shared/clan-jutsu';
import { jutsuArtSrc } from './lib/jutsu-art';
import { getAllItems, resolveItemArtwork } from './lib/items';
import { ACHIEVEMENTS } from './constants/achievements';

/** WebP dimensions straight from the header — no image dependency in the unit suite. */
function sizeOfWebp(file: string): { width: number; height: number } | null {
    const b = readFileSync(file);
    if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WEBP') return null;
    const kind = b.toString('ascii', 12, 16);
    // VP8X (extended, what these cutouts use): 24-bit canvas size minus one.
    if (kind === 'VP8X') return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
    if (kind === 'VP8L') {
        const bits = b.readUInt32LE(21);
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    return null;
}

/*
 * The item catalog carries ~10 MB of 512px artwork for thumbnails that render at
 * 64px. The shop paints every item of every slot group in one pass — no
 * pagination, no virtualization — and the backpack grid is unbounded, so an
 * eagerly-loaded catalog turns opening either screen into a multi-megabyte
 * fetch on a phone. These guard the two things that keep that in check.
 */

const clientRoot = join(process.cwd(), 'shinobij.client');
const read = (...parts: string[]) => readFileSync(join(clientRoot, ...parts), 'utf8');

/** The whole `<img ... />` element containing `needle`, comments and all. */
function imgTagContaining(source: string, needle: string, label: string): string {
    const at = source.indexOf(needle);
    assert.ok(at > 0, `${label}: "${needle}" is gone; re-anchor this assertion`);
    const open = source.lastIndexOf('<img', at);
    const close = source.indexOf('/>', at);
    assert.ok(open >= 0 && close > open, `${label}: could not bracket the <img> element`);
    return source.slice(open, close);
}

test('each built-in, legacy and clan jutsu resolves its own painting in sealed fights and returning saves', () => {
    const ids = new Set([...builtInJutsuIds, ...LEGACY_JUTSU_BY_ID.keys(), CLAN_JUTSU_ID]);
    const art = new Set<string>();
    for (const id of ids) {
        const url = jutsuArtSrc(id);
        assert.equal(jutsuArtSrc(id, '/api/img?id=jutsu:' + id), url, id);
        const file = url.split('?')[0];
        assert.ok(file.startsWith('/jutsu/') && file.endsWith('/' + id + '.avif'), id);
        assert.ok(statSync(join(clientRoot, 'public', file)).size > 0, file);
        art.add(file);
    }
    for (const folder of ['ink', 'global']) {
        for (const file of readdirSync(join(clientRoot, 'public', 'jutsu', folder))) {
            if (file.endsWith('.avif')) assert.ok(art.has('/jutsu/' + folder + '/' + file), 'Unmapped technique art: ' + file);
        }
    }
    assert.equal(jutsuArtSrc('custom-move', '/api/img?id=jutsu:custom-move'), '/api/img?id=jutsu:custom-move');
});

test('published Blitz and Ambush show their paintings on new IDs without changing renamed records', () => {
    for (const name of ['Blitz', 'Ambush']) {
        const art = jutsuArtSrc('current-id', '/api/img?id=jutsu:current-id', ' ' + name.toUpperCase() + ' ');
        assert.equal(art, '/jutsu/published/' + name.toLowerCase() + '-v1.webp');
        assert.deepEqual(sizeOfWebp(join(clientRoot, 'public', art)), { width: 640, height: 640 });
    }
    assert.equal(jutsuArtSrc('starter-universal-blitz', '/original.avif', 'Overload'), '/original.avif');
    assert.equal(jutsuArtSrc('custom', '/original.avif', 'Blitz of Rain'), '/original.avif');
});

test('both shops keep bundled paintings when returning saves hydrate older item art', () => {
    const painted = starterItems.filter(item => item.image?.startsWith('/items/'));
    const stale = painted.map(item => ({ ...item, image: '/api/img?id=item:' + item.id }));
    const custom = { ...stale[0], id: 'custom-shelf-piece', image: '/api/img?id=item:custom-shelf-piece' };
    const catalog = new Map(getAllItems([...stale, custom]).map(item => [item.id, item.image]));
    for (const id of ['cloth-hood', 'legendary-crown']) assert.ok(catalog.get(id)?.startsWith('/items/'));
    for (const item of painted) assert.equal(catalog.get(item.id), item.image, item.id);
    assert.equal(catalog.get(custom.id), custom.image);
});

test('sealed items and craft previews prefer shipped art without dropping creator uploads', () => {
    const upload = '/api/img?id=item:my-craft';
    for (const item of starterItems) {
        if (item.image?.startsWith('/items/')) {
            assert.equal(resolveItemArtwork('/api/img?id=item:' + item.id, item.image), item.image, item.id);
        }
    }
    assert.equal(resolveItemArtwork(upload, '/api/img?id=old'), upload);
    assert.equal(resolveItemArtwork(undefined, upload), upload);
    assert.equal(resolveItemArtwork(undefined), '');
});

test('the shop item thumbnail defers its catalog artwork', () => {
    const tag = imgTagContaining(read('src', 'components', 'Shop.tsx'), 'className="shop-item-thumb"', 'shop');
    assert.ok(/loading="lazy"/.test(tag), 'the shop thumbnail must carry loading="lazy"');
    assert.ok(/decoding="async"/.test(tag), 'the shop thumbnail must carry decoding="async"');
});

test('the backpack grid defers its catalog artwork', () => {
    const inventory = read('src', 'screens', 'Inventory.tsx');
    assert.ok(inventory.includes('className="backpack-item-art"'), 'the backpack art wrapper moved; re-anchor this assertion');
    const tag = imgTagContaining(inventory, 'src={item.image}', 'backpack');
    assert.ok(/loading="lazy"/.test(tag), 'the backpack thumbnail must carry loading="lazy"');
    assert.ok(/decoding="async"/.test(tag), 'the backpack thumbnail must carry decoding="async"');
});

test('catalog artwork stays within its rendered size budget', () => {
    // Rendered at 64px in the shop/backpack grids and 132px in the detail popup,
    // so 320px covers the largest surface even at 2x DPR. The catalog shipped at
    // 512px, which put ~11 MB behind two screens; scripts/downscale-item-artwork.mjs
    // brought it to ~4 MB. This is the ratchet — a 512px drop-in fails here rather
    // than quietly restoring the payload.
    const dir = join(clientRoot, 'public', 'items');
    const files = readdirSync(dir).filter((f) => f.endsWith('.webp'));
    assert.ok(files.length > 100, 'the item artwork directory looks wrong');

    const oversized = files
        .map((f) => ({ f, size: sizeOfWebp(join(dir, f)) }))
        .filter((x) => x.size && (x.size.width > 320 || x.size.height > 320))
        .map((x) => `${x.f} ${x.size!.width}x${x.size!.height}`);
    assert.deepEqual(oversized, [], 'these item images exceed the 320px render budget');

    const totalBytes = files.reduce((sum, f) => sum + statSync(join(dir, f)).size, 0);
    // 2026-11-20: 6 MB became 6.5 MB for the Unmapped Coast's 29 quest and reward
    // icons (697 KB in all, each 320px and under 30 KB, the same as every other
    // icon). The owner asked for the coast's art allowances to be decided for the
    // game and its players; twenty quests cannot show a material with no picture.
    // The 320px check above is the real guard and is unchanged.
    // 2026-12-24: 6.5 MB became 6.75 MB for woodcutting. The owner asked for one
    // painted icon per wood (Pine, Cedar, Ironwood, Elderwood) and two felling
    // axes: six 320px icons, 117 KB in all, which left the total 50 KB over.
    // 2026-12-24: 6.75 MB became 7.1 MB for gear schematics. The owner asked for
    // painted art for the schematics, the Stat Seal and the three armor pieces
    // that had none: twelve 320px icons, 311 KB in all.
    const budget = 7.1 * 1024 * 1024;
    assert.ok(
        totalBytes <= budget,
        `item artwork totals ${(totalBytes / 1048576).toFixed(2)} MB, over the ${budget / 1048576} MB budget`,
    );
});

test('badge art ships as WebP, never PNG', () => {
    // The set shipped as 165 uncompressed 256px PNGs averaging 121 KB — 19.6 MB,
    // 1.16 MB of it pulled just to open Profile, where achievements render as a
    // grid. Re-encoding to WebP at the SAME resolution cut that by 90% with no
    // quality change. scripts/slice-badges.mjs emits .webp now; this fails if a
    // regenerated sheet reintroduces PNGs, which would 404 every render site.
    const dir = join(clientRoot, 'public', 'badges');
    const stray = readdirSync(dir).filter((f) => /\.png$/i.test(f));
    assert.deepEqual(stray, [], 'badge art must be WebP — .png files here are 404s waiting to happen');

    const webp = readdirSync(dir).filter((f) => f.endsWith('.webp'));
    assert.ok(webp.length >= 165, `expected the full badge set, found ${webp.length}`);

    const totalBytes = webp.reduce((sum, f) => sum + statSync(join(dir, f)).size, 0);
    // 2026-11-21: the folder stood 2,118 B under 4 MiB, which is why the twenty coast
    // Rounds badges had to ship at 96 px. The owner raised the limit for eight more,
    // one for each coast quest achievement ("raise the badge limit and give codex the
    // handoff for achievements/art"): the eight delivered WebPs total 208,432 bytes.
    const COAST_QUEST_BADGE_BYTES = 208_432;
    // 2026-12-08 (owner: "now that you have the artwork needed can you finish to build"):
    // the three Warlord trial badges and the Throne's, as delivered, 100,948 bytes
    // (shinobij.client/art-source/coast-character-art.json).
    const COAST_TRIAL_BADGE_BYTES = 100_948;
    const budget = 4 * 1024 * 1024 + COAST_QUEST_BADGE_BYTES + COAST_TRIAL_BADGE_BYTES;
    assert.ok(
        totalBytes <= budget,
        `badge art totals ${(totalBytes / 1048576).toFixed(2)} MB, over the ${(budget / 1048576).toFixed(2)} MB budget`,
    );
});

test('every achievement resolves to badge art that ships', () => {
    const dir = join(clientRoot, 'public', 'badges');
    const missing = ACHIEVEMENTS
        .filter((achievement) => {
            try { return statSync(join(dir, `${achievement.id}.webp`)).size === 0; } catch { return true; }
        })
        .map((achievement) => achievement.id);
    assert.deepEqual(missing, [], 'these achievements have no badge art');
});

test('every purchasable item resolves to artwork that ships', () => {
    const purchasable = starterItems.filter((item) => Number(item.cost) > 0);
    const missing = purchasable.filter((item) => !item.image).map((item) => item.id);
    assert.deepEqual(missing, [], 'these purchasable items have no artwork');

    const broken = purchasable
        .filter((item) => item.image?.startsWith('/items/'))
        .filter((item) => {
            try {
                // Cache versions identify the HTTP response, not a file on disk.
                const pathname = new URL(item.image as string, 'https://artwork.invalid').pathname;
                return statSync(join(clientRoot, 'public', pathname)).size === 0;
            } catch {
                return true;
            }
        })
        .map((item) => `${item.id} -> ${item.image}`);
    assert.deepEqual(broken, [], 'these item artwork paths do not resolve to a shipped file');
});

test('the complete Ranked Format kit ships production-sized artwork', () => {
    const ids = [
        'ranked-format-kunai',
        'ranked-format-crown',
        'ranked-format-mantle',
        'ranked-format-obi',
        'ranked-format-greaves',
        'ranked-format-sabatons',
        'black-lotus-dagger',
        'elderbranch-katana',
        'tempest-fang-blade',
        'frostfang-oathblade',
    ];
    for (const id of ids) {
        const item = starterItems.find((candidate) => candidate.id === id);
        assert.ok(item?.image?.startsWith('/items/'), `${id} has no canonical item artwork`);
        const file = join(clientRoot, 'public', item.image);
        assert.ok(statSync(file).size > 0, `${id} artwork does not ship`);
        assert.deepEqual(sizeOfWebp(file), { width: 320, height: 320 }, `${id} artwork must fit the 320px catalog budget`);
    }
});
