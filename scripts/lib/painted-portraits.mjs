import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { client, digest, manifest } from '../../shinobij.client/scripts/painted-companions/manifest.mjs';

const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const legacyCards = {
    'starter-earth': 'pebble-tortoise-chibi-v2',
    'standard-1': 'standard-1-card-v2',
    'standard-17': 'standard-17-card-v2',
};
export function legacyCard(id) {
    const card = /^mythic-1[0-5]$/.test(id) ? 'breeding-mythics/' + id : legacyCards[id];
    return card ? 'pet-portraits/' + card + '.webp' : undefined;
}

export function paintedModels() {
    return new Map(read(manifest).entries.map(entry => [entry.id, entry.source.sha256]));
}

// The ink portrait and the combat rig are separately authored. Bind the exact
// pair inspected together so a new mesh or a changed drawing triggers review.
export function illustrationProof(entry, modelSha256, notes, reviewedAt, quality) {
    const { id, name, element, rarity, scene, prompt, sourceSha256, outputSha256 } = entry;
    const identitySha256 = digest(JSON.stringify([
        id, name, element, rarity, scene, prompt, sourceSha256, outputSha256, modelSha256, notes, reviewedAt, quality,
    ]));
    return { style: 'ink-and-gold', modelSha256, notes, reviewedAt, quality, identitySha256 };
}

export function checkIllustration(entry, models) {
    const { id, illustration, sourceSha256, outputSha256 } = entry;
    assert(illustration && !entry.painting && models.has(id), 'Missing independent illustration for ' + id);
    const { notes, reviewedAt, quality } = illustration;
    assert(Number.isInteger(quality) && quality >= 50 && quality <= 100, 'Invalid delivery encoding for ' + id);
    assert(notes?.trim().length >= 40 && Number.isFinite(Date.parse(reviewedAt)), 'Missing identity review for ' + id);
    assert.deepEqual(illustration, illustrationProof(entry, models.get(id), notes, reviewedAt, quality), 'Stale art or model review for ' + id);
    assert.equal(entry.master, 'masters/' + id + '.png');
    assert.equal(entry.output, 'pet-portraits/shinobi-v1/' + id + '.webp');
    for (const review of [entry.qualityReview, entry.symbolReview]) {
        assert(review?.passed && review.notes?.trim().length >= 40 && Number.isFinite(Date.parse(review.reviewedAt)), id);
        assert.equal(review.sourceSha256, sourceSha256, id);
        assert.equal(review.outputSha256, outputSha256, id);
    }
}

// Stage the illustrated masters, delivery files and reviewed manifest under
// .ci-evidence/pet-export/illustrations. Check the complete set before writing.
// A model export cannot publish to the portrait collection.
export async function prepareIllustrations(current, roster) {
    // Only the authoring step encodes images. Release verification runs without node_modules.
    const { default: sharp } = await import('sharp');
    const preview = join(client, '../.ci-evidence/pet-export/illustrations');
    const book = read(join(preview, 'production.json'));
    const reviews = read(join(client, '../.ci-evidence/pet-pilot/card-notes.json'));
    const models = paintedModels();
    const pets = new Map(roster.map(pet => [pet.id, pet]));
    const prior = new Map(current.entries.map(entry => [entry.id, entry]));
    assert.equal(book.version, 3);
    assert.equal(book.symbolPolicy.required, true);
    assert.equal(book.entries.length, pets.size);
    for (const ids of [book.entries.map(e => e.id), Object.keys(reviews), [...prior.keys()], [...models.keys()]]) {
        assert.deepEqual(new Set(ids), new Set(pets.keys()));
    }
    const staged = new Map();
    const outputs = new Set();
    for (const entry of book.entries) {
        const { id, sourceSha256, outputSha256 } = entry;
        assert.equal(entry.status, 'reviewed', id);
        checkIllustration(entry, models);
        const previous = prior.get(id);
        for (const key of ['name', 'element', 'rarity']) assert.equal(entry[key], pets.get(id)[key], id);
        for (const key of ['references', 'referenceSha256', 'referenceArchives']) {
            assert.deepEqual(entry[key], previous[key], id);
        }
        entry.references.forEach((file, i) => {
            const archive = entry.referenceArchives?.[file];
            assert(archive, 'Archive the earlier identity first ' + file);
            assert.equal(digest(readFileSync(join(client, archive))), entry.referenceSha256[i]);
        });
        const notes = reviews[id];
        assert.equal(notes.sourceSha256, sourceSha256, id);
        assert.equal(notes.outputSha256, outputSha256, id);
        assert.equal(notes.quality, entry.qualityReview.notes, id);
        assert.equal(notes.symbols, entry.symbolReview.notes, id);
        assert.equal(notes.identity, entry.illustration.identitySha256, id);
        assert(!outputs.has(outputSha256), 'Duplicate ' + id);
        outputs.add(outputSha256);

        const source = readFileSync(join(preview, entry.master));
        const image = readFileSync(join(preview, entry.output));
        assert.equal(digest(source), sourceSha256, id);
        assert.equal(digest(image), outputSha256, id);
        assert.equal(image.length, entry.bytes, id);
        const master = await sharp(source).metadata();
        assert(master.width === master.height && master.width >= 640 && master.format === 'png', id);
        const encoded = await sharp(source).resize(640, 640, { fit: 'cover' })
            .webp({ quality: entry.illustration.quality, effort: 6 }).toBuffer();
        assert(encoded.equals(image), 'Encoding differs from the reviewed master ' + id);
        const meta = await sharp(image).metadata();
        assert(meta.width === 640 && meta.height === 640 && !meta.hasAlpha && meta.format === 'webp', id);
        const png = join(client, 'art-source/pet-portrait-refresh', entry.master);
        const webp = join(client, 'public', entry.output);
        const files = [[png, source, previous.sourceSha256], [webp, image, previous.outputSha256]];
        const legacy = legacyCard(id);
        if (legacy) files.push([join(client, 'public', legacy), image, previous.outputSha256]);
        for (const [path, bytes, before] of files) {
            const existing = digest(readFileSync(path));
            if (existing === digest(bytes)) continue;
            assert.equal(existing, before, 'Unexpected local artwork ' + id);
            staged.set(path, bytes);
        }
    }
    return { book, staged };
}
