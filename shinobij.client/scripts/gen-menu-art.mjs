// Rebuild small delivery copies from the original paintings with
// node scripts/gen-menu-art.mjs in shinobij.client. Bump the versioned
// directory in the consuming styles/components when the paintings change.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const client = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const original = path.join(client, 'public');
export const output = path.join(original, 'ui', 'menu-v1');
export const copies = [];

export const emblems = path.join(client, 'src/assets/facilities/tiles');
export const menuDetails = path.join(client, 'src/assets/menu');

function copy(name, source, width, quality = 82, folder = output) {
    copies.push({
        source: path.join(original, source + '.webp'),
        destination: path.join(folder, name + '.webp'),
        width,
        quality,
    });
}

// These only sit behind the signed-in shell, dimmed to 16%. Keep the
// full First Pact illustration where it is also displayed in the foreground.
for (const [name, painting] of Object.entries({
    archive: 'studio/archive-armory',
    civic: 'studio/civic-district',
    combat: 'studio/combat-citadel',
    companion: 'studio/companion-sanctuary',
    frontier: 'studio/frontier-outpost',
    pact: 'first-pact/sunken-court-key-art',
})) copy('backdrop-' + name, '../src/assets/' + painting, 960, 74);

// These paintings are only seen through the low-opacity game backdrop.
// Full size illustrations stay available to the scenes and their editors.
for (const room of [
    'battle-arena', 'card-hall', 'jutsu-training', 'mission-hall', 'pet-yard',
    'village-home', 'home', 'stat-training', 'story-hall', 'world-map',
]) copy('room-' + room, '../src/assets/facilities/' + room, 960, 74);
copy('room-clan-hall', '../src/assets/clan-exchange/clan-vault-hero', 960, 74);
copy('town-hall', '../src/assets/town-hall/town-hall-command-center', 960, 84);
for (const id of ['warmonger', 'merchant', 'scholars', 'medics']) {
    copy('clan-doctrine-' + id, '../src/assets/clan-doctrines/clan-doctrine-' + id, 96, 87);
}

copy('paper', 'creator/jutsu-tag', 300, 87);
copy('duel', '../src/assets/coliseum/pet-duel-hero', 600);
copy('circuit-cards', '../src/assets/card-clash/loc/hidden-dojo', 448);
copy('council', '../src/assets/council-hall-command-v2', 960);
copy('market', '../src/assets/festival/sunscar-broker-market-v3', 896);
for (const room of ['tavern', 'hospital', 'cafeteria', 'bank', 'shop']) {
    copy(room, '../src/assets/facilities/' + room, 864);
}
for (const village of ['stormveil', 'ashenleaf', 'frostfang', 'moonshadow']) {
    copy(village, `creator/${village}/bg`, 960);
    copy('return-' + village, 'ui/villages/' + (village === 'ashenleaf' ? 'ashen-leaf' : village), 112, 85);
}
copy('return-central', 'ui/central', 112, 85);
copy('return-village', 'ui/village-return', 112, 85);

for (const id of ['fieldManual', 'game', 'combat', 'companion', 'world', 'missionHall', 'forge', 'townHall', 'chronicle', 'professions', 'towers']) {
    const source = id === 'fieldManual' ? 'landing/guides-ink'
        : id === 'game' ? 'landing/login-gate-ink'
        : 'landing/guides/' + id;
    for (const width of [512, 896]) copy(`${id}-${width}`, source, width);
}

// The village buttons top out at 90 CSS pixels. Vite fingerprints only
// these smaller copies, leaving the full-resolution ink masters in source.
for (const [village, artwork] of Object.entries({
    'ashen-leaf': 'house1', stormveil: 'sectors/stormveil-village',
    frostfang: 'castle', moonshadow: 'moonshadow',
})) {
    copy('village-map-' + village, '../src/assets/' + artwork, 1120, 82);
    const court = village === 'ashen-leaf' ? 'court' : village;
    copy('residence-' + court + '-512', 'residence/' + court, 512, 82);
    copy('residence-' + court, 'residence/' + court, 992, 80);
    const originals = '../src/assets/facilities/thumbs/' + village;
    for (const file of fs.readdirSync(path.join(original, originals)).sort()) {
        if (!file.endsWith('.webp')) continue;
        const name = path.basename(file, '.webp');
        copy(village + '/' + name, originals + '/' + name, 224, 86, emblems);
    }
}

// The crisis cards are at most 132px high. At 3x density these keep
// their full detail, including portrait crops in the collection lineup.
copy('warfront-rite-card', '../src/assets/warfront-rite/warfront-rite-card', 144, 88, menuDetails);
copy('arena-mode-colosseum', '../src/assets/coliseum/arena-mode-colosseum', 144, 88, menuDetails);
copy('arena-mode-gauntlet', '../src/assets/coliseum/arena-mode-gauntlet', 144, 88, menuDetails);

copy('capital-gate', '../src/assets/central-command-v2', 1152, 84, menuDetails);

// At desktop size the three Celestial Tower paintings share an 860px dialog.
// The tower already has a compact file. Deliver the two story scenes at 2x.
copy('campaign-court', '../src/assets/first-pact/sunken-court-key-art', 544, 84, menuDetails);
copy('campaign-echoes', 'scenes/story/echoes-tower-hero', 544, 84, menuDetails);

copy('brush-gold', 'landing/button-gold', 657, 88);
copy('brush-ink', 'landing/button-ink', 537, 88);

copy('exchange', '../src/assets/festival/sunscar-exchange-v1', 896, 85);
copy('certificate', '../src/assets/festival/broker-certificate-v1', 144, 85);

export async function generate(batch = copies) {
    const { default: sharp } = await import('sharp');
    sharp.concurrency(1);
    for (const { source, destination, width, quality } of batch) {
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        const result = await sharp(source)
            .resize({ width, withoutEnlargement: true, kernel: 'lanczos3' })
            .webp({ quality, alphaQuality: 92, effort: 6, smartSubsample: true })
            .toBuffer();
        fs.writeFileSync(destination, result);
        console.log(path.basename(destination), fs.statSync(source).size, '->', result.length);
    }
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) await generate();
