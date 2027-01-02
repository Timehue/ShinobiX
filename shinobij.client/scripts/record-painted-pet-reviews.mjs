// After inspecting the two motion sheets, face turns, contacts, actions and
// small-format art, run with node --import tsx. Captures remain local.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, relative } from "node:path";
import { hasPetJaw } from "../src/lib/pet-cast-sockets.ts";
import { runtimePetModels } from "./lib/pet-runtime-audit.mjs";
import { client, digest } from "./painted-companions/manifest.mjs";
import { checkPetStrips } from "./painted-companions/review-strip.mjs";
import { companionProof } from "./painted-companions/receipt.mjs";
import {
    petReviewEvidenceFailures, petReviewRendererSha256, petShapeReviewFailures, PET_REVIEW_CLIPS,
} from "./check-pet-shape-review.mjs";

const repo = resolve(client, "..");
const read = path => JSON.parse(readFileSync(resolve(repo, path), "utf8"));
const file = "docs/audits/pet-animation-shape-reviews.json";
const prior = read(file).pets;
const inspections = read(".ci-evidence/pet-pilot/inspections.json");
const sheets = read(".ci-evidence/pet-pilot/auxiliary-inspections.json");
const cards = read(".ci-evidence/pet-pilot/card-notes.json");
const illustrations = new Map(read("shinobij.client/art-source/pet-portrait-refresh/production.json").entries.map(entry => [entry.id, entry]));
const rendererSha256 = await petReviewRendererSha256(repo);
// Each numbered row holds close and distance views of up to two
// calibrated arm rigs. All five releases have to be observed on both.
const armReviews = [
    ["standard-20", "rare-20"], ["legendary-27", "mythic-2"], ["legendary-29", "mythic-9"],
    ["legendary-28", "mythic-8"], ["legendary-20"],
];
const armClips = ["attack", "slam", "swipe", "blast", "cast"];
const pets = {};
const models = [];

for (const row of runtimePetModels) {
    const model = { ...await companionProof(row), rendererSha256 };
    const { id, sha256, lodSha256, atlasSha256, painted } = model;
    const { source, battle, art } = painted;
    await checkPetStrips(id, relative(resolve(client, "public"), row.path).replaceAll("\\", "/"));
    const old = prior[id], review = inspections[id], extra = sheets[id];
    assert.equal(sha256, old.sha256, id + ": source rig changed");
    assert.equal(lodSha256, old.lodSha256, id + ": distance rig changed");
    assert.deepEqual(review.delivery, [source.sha256, battle.sha256], id + ": stale body review");
    assert(review.notes?.length > 75 && review.distance, id + ": missing inspection notes");
    assert.equal(cards[id].outputSha256, art.portrait, id + ": stale scenic card");
    const card = illustrations.get(id);
    assert.equal(cards[id].sourceSha256, card.sourceSha256, id + ": stale portrait master");
    assert.equal(cards[id].identity, card.illustration.identitySha256, id + ": stale illustration review");
    assert.equal(cards[id].quality, card.qualityReview.notes, id + ": stale quality review");
    assert.equal(cards[id].symbols, card.symbolReview.notes, id + ": stale symbol review");
    assert.equal(extra.atlas, atlasSha256, id + ": stale Warfront review");
    for (const name of ["capture", "rally", "idle", "guard", "field"]) {
        assert.equal(extra[name], art[name], id + ": stale " + name + " review");
    }
    assert.equal(extra.rendererSha256, rendererSha256, id + ": render code changed");
    assert(extra.notes?.length >= 40 && Number.isFinite(Date.parse(extra.reviewedAt)), id);
    const dir = ".ci-evidence/companions/" + id + "/";
    const evidenceSha256 = {};
    for (const [name, hash] of Object.entries(review.hashes)) {
        assert(/^[a-z0-9.-]+$/.test(name));
        evidenceSha256[dir + name] = hash;
    }
    for (const name of ["face-check.png", "motion.webp", "battle-motion.webp", "contacts.webp", "battle-contacts.webp",
        "source-actions.png", "battle-actions.png", "moves.webp", "source-views.png", "battle-views.png"]) {
        assert(evidenceSha256[dir + name], id + ": missing " + name);
    }
    // Keep the sampled action on the delivered skeleton alongside the
    // directional field sheets. Both bodies use the same renderer revision.
    const attack = read(dir + "attack-test.json");
    assert.equal(attack.id, id);
    assert.equal(attack.rendererSha256, rendererSha256);
    assert.deepEqual(attack.bodies.map(body => body.sha), review.delivery);
    assert.equal(attack.presentation.delivered, source.sha256);
    assert.equal(attack.presentation.meta.length, 17);
    assert.equal(attack.presentation.image, evidenceSha256[dir + "attack-poses.png"]);
    assert(evidenceSha256[dir + "attack-test.json"]);
    for (const body of attack.bodies) {
        assert.equal(body.id, id);
        for (const key of ["blast", "cast", "roar", "attack", "bite", "swipe", "slam", "rise"]) {
            const sample = body.samples[key];
            assert(sample && Number.isFinite(sample.slip) && sample.slip < .002, id + " " + key + " supporting paw slipped");
        }
        for (const key of ["attack", "bite", "swipe", "slam"]) {
            const sample = body.travel[key];
            assert(sample && Number.isFinite(sample.slip) && sample.slip < .002, id + " " + key + " unstable contact");
            assert(Number.isFinite(sample.landing) && sample.landing > -.002, id + " " + key + " stepped through the floor");
        }
    }
    // Sample both delivered rigs from the last standing frame through the
    // knockout and its hold. Check the actual skinned surface, including
    // tails, horns and wings that have no foot pad.
    const landing = read(dir + "landing.json");
    assert(evidenceSha256[dir + "landing.json"]);
    assert.equal(landing.id, id);
    assert.equal(landing.rendererSha256, rendererSha256);
    assert.deepEqual(landing.rigs.map(rig => rig.model), review.delivery);
    assert.deepEqual(landing.core.map(rig => rig.coreSha256), [source.coreSha256, battle.coreSha256]);
    assert.deepEqual(landing.core.map(rig => rig.sourceSha256), [sha256, lodSha256]);
    for (const [index, rig] of landing.rigs.entries()) {
        const stage = index ? "battle" : "source";
        assert.equal(rig.stage, stage);
        assert.equal(rig.image, evidenceSha256[dir + stage + "-landing.jpg"]);
        assert.equal(rig.track, evidenceSha256[dir + stage + "-landing.json"]);
        const track = read(dir + stage + "-landing.json");
        assert.equal(track.hash, rig.image);
        assert.equal(track.id, id);
        assert.equal(track.low, !!index);
        assert.equal(track.renderer, rendererSha256);
        assert(track.shots.length >= 8 && track.samples.length >= 52);
        assert(track.samples.every((s, i) => s.i === i - 1 && s.skip === 1 && s.minY > -.012 &&
            (i === 0 || s.owner && !s.terminal)), id + ": incomplete landing or floor penetration");
        assert(rig.step < .006 && rig.drift < .014, id + ": moved a grounded limb");
        assert(rig.movement > .05 && rig.settled < .01, id + ": missing fall or unsettled finishing pose");
    }
    if (id.startsWith("starter-")) {
        const ink = read(dir + "surface-ink.json");
        assert(evidenceSha256[dir + "surface-ink.json"] && evidenceSha256[dir + "surface-ink.png"]);
        assert.equal(ink.id, id);
        assert.equal(ink.delivered, source.sha256);
        assert.equal(ink.image, evidenceSha256[dir + "surface-ink.png"]);
        assert.deepEqual(ink.views.map(([angle]) => angle), [0, 40, 84]);
        assert.equal(ink.quality, "medium");
        assert.equal(ink.meta[1].hulls, 0, id + ": a second silhouette covers the paint");
        for (const [key, value] of Object.entries(painted.presentation)) {
            assert.equal(ink.now[key], value, id + ": stale presentation review for " + key);
        }
    }
    for (const [name, hash] of Object.entries(extra.pages)) {
        assert(/^(?:(?:micro|aux|grasp|grip|aerial|bill|jaw|coils|fist|brake-(?:attack|slam|swipe))-\d+|viper-turn)\.webp$/.test(name));
        evidenceSha256[".ci-evidence/pet-pilot/" + name] = hash;
    }
    // Cast samples exercise both shipped bodies, including the driven
    // ankle pose and the detached release through changing world transforms.
    const castFile = dir + "casting.json";
    const cast = read(castFile);
    assert.equal(cast.id, id);
    assert.equal(cast.rendererSha256, rendererSha256, id + ": stale casting test");
    assert.deepEqual(cast.bodies.map(body => body.sha256), [source.sha256, battle.sha256]);
    // Two skins, six distinct techniques plus cast, attack and idle.
    // Sample six contact points across thirteen moments per take.
    assert.equal(cast.samples, 2 * 9 * 6 * 13);
    for (const body of cast.bodies) {
        assert.equal(body.id, id);
        if (hasPetJaw(id)) {
            assert(body.sockets[7] >= 0, id + ": missing lower lip");
            assert.equal(body.jaw.length, 13);
            const [angle, gap] = body.jaw[4];
            assert(angle > .4 && gap > .025, id + ": closed roar");
            for (const sample of [body.jaw[0], body.jaw[12]]) {
                assert(Math.abs(sample[0]) < .001 && sample[1] < .001, id + ": lips do not close");
            }
            assert(Object.keys(extra.pages).some(name => name.startsWith("jaw-")));
        } else if (body.sockets[7] >= 0) {
            assert.equal(body.bill.length, 13);
            assert(body.bill[6][0] > .2 && body.bill[6][1] > body.bill[0][1], id + ": closed bill");
            assert(Object.keys(extra.pages).some(name => name.startsWith("bill-")));
        }
        const plate = armReviews.findIndex(group => group.includes(id));
        if (plate !== -1) {
            for (const [slot, name] of armClips.entries()) {
                const page = "fist-" + (plate * armClips.length + slot + 1) + ".webp";
                assert(extra.pages[page], id + ": " + page);
                const poses = body.fists.filter(frame => frame.name === name);
                assert.equal(poses.length, 13);
                for (const j of [5, 6, 7]) {
                    const frame = poses[j];
                    assert.equal(frame.j, j);
                    assert(frame.point[2] > frame.snout[2], id + ": contact behind face in " + name);
                }
            }
        }
        if (body.floorSamples.length) {
            assert.equal(body.floorSamples.length, 9 * 13);
            assert(body.floorSamples.every(([, , , low]) => Math.abs(low) < .02));
            assert(Object.keys(extra.pages).some(name => name.startsWith("coils-")));
        }
    }
    assert.equal(cast.projection.errors.length, 16);
    assert(cast.projection.gap < 1 && cast.projection.errors.every(error => error < 1));
    if (cast.bodies.some(body => body.talons.length)) {
        assert(cast.bodies.every(body => body.talons.length === 13 && body.talonCasts.length === 13));
        assert(Object.keys(extra.pages).some(name => name.startsWith("grasp-")));
        assert(Object.keys(extra.pages).some(name => name.startsWith("aerial-")));
        assert(Object.keys(extra.pages).some(name => name.startsWith("grip-")));
        for (const clip of ["attack", "slam", "swipe"]) {
            assert(Object.keys(extra.pages).some(name => name.startsWith("brake-" + clip + "-")), id + ": " + clip);
        }
        // The beak and leading toe are real surface vertices. Check both
        // skins during the approach and at full extension, even on rigs
        // whose original forward axis differs from their battle facing.
        assert.equal(cast.footLead.length, 2);
        for (const [index, skin] of cast.footLead.entries()) {
            assert.equal(skin.low, cast.bodies[index].low);
            for (const clip of ["attack", "gallop_jump", "swipe", "slam", "bite", "blast"]) {
                const frames = skin.takes[clip];
                assert.equal(frames.length, 13);
                for (const [approach, contact] of frames.slice(5, 8)) {
                    assert(Number.isFinite(approach) && approach > 0, id + ": late approach " + clip);
                    assert(Number.isFinite(contact) && contact > 0, id + ": beak led " + clip);
                }
            }
        }
    }
    assert(cast.maxError < 1e-6);
    assert(/^origins-\d+\.png$/.test(cast.sheet));
    evidenceSha256[castFile] = extra.casting;
    evidenceSha256[".ci-evidence/pet-pilot/" + cast.sheet] = cast.sheetSha256;
    assert(Object.keys(extra.pages).some(k => k.startsWith("micro-")));
    assert(Object.keys(extra.pages).some(k => k.startsWith("aux-")));
    if (id === "rare-6") assert(extra.pages["viper-turn.webp"]);
    const angles = [0,45,90,135,180,225,270,315];
    for (const prefix of ["", "battle-"]) {
        const { cells } = read(dir + prefix + "coverage.json");
        assert.equal(cells.length, 192);
        const actual = new Set(cells.map(c => [c.angular, c.action, c.col].join("/")));
        for (const a of angles) for (const action of ["idle","walk","run"]) for (let col = 0; col < 8; col++) {
            assert(actual.has([a, action, col].join("/")), id + ": incomplete motion deck");
        }
        const metadata = read(dir + (prefix ? "battle" : "source") + ".json");
        assert.equal(metadata.deliverySha256, prefix ? battle.sha256 : source.sha256);
        for (const name of [...PET_REVIEW_CLIPS, "greeting"]) assert(metadata.clips[name] > 0, id + ": missing " + name);
    }
    // Preserve the original attestations as rig provenance. Their dates and
    // findings apply only to that source, never to the newly assembled body.
    const { evidence, evidenceSha256: historical, moveTakeReview, ...rig } = old;
    const authoringReview = old.authoringReview ?? { ...rig, evidenceIndexSha256: digest(JSON.stringify(historical)) };
    pets[id] = {
        sha256, lodSha256, atlasSha256, rendererSha256, painted, authoringReview, moveTakeReview,
        reviewer: "Codex visual inspection", reviewedAt: extra.reviewedAt, acceptance: "local-review-only",
        clips: PET_REVIEW_CLIPS, views: authoringReview.views,
        fullBodyReviewed: true, skullShapeReviewed: true, transitionsReviewed: true,
        travelReview: { angles, stages: ["source","battle"], walkFrames: 64, runFrames: 64, limbs: true,
            head: true, greeting: true, fullAt: review.observedAt, battleAt: review.distanceAt },
        atlasFramesReviewed: 16,
        evidence: Object.keys(evidenceSha256), evidenceSha256,
    };
    // The tortoise's original rig has an independent raw payload contract.
    if (id === "starter-earth") {
        for (const key of ["independentFullFaceReviewed", "companionIdleFramesReviewed", "equippedTechniqueFramesReviewed", "fullRemakeReview"]) {
            pets[id][key] = authoringReview[key];
        }
    }
    assert.deepEqual(await petReviewEvidenceFailures(repo, pets[id]), [], id);
    models.push(model);
}
assert.deepEqual(new Set(Object.keys(pets)), new Set(Object.keys(prior)));
assert.deepEqual(petShapeReviewFailures(models, pets), []);
const output = JSON.stringify({ schema: 3, pets }, null, 2) + "\n";
if (process.argv.includes("--write")) writeFileSync(resolve(repo, file), output);
else assert.equal(readFileSync(resolve(repo, file), "utf8").replaceAll("\r\n", "\n"), output, "Stale shape review");
console.log("Verified", models.length, "companion receipts");
