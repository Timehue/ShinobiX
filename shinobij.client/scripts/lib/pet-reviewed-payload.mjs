// Old authoring receipts pin a binary prefix. A later reviewed repair compacts
// that prefix, so its replacement invariant is the complete approved asset hash.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve,relative} from 'node:path';
import {runtimePetModels} from './pet-runtime-audit.mjs';
import {PET_REVIEW_CLIPS} from '../check-pet-shape-review.mjs';
const client=resolve(import.meta.dirname,'../..'),modelRoot=resolve(client,'public/pet-models');
const receipts=JSON.parse(await readFile(resolve(client,'../docs/audits/pet-animation-shape-reviews.json'))).pets;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export function assertPayloadPreservedOrReviewed(path,bytes,json,bin,proof){
    if(json.extras?.pebbleFullRemake){assertReviewedFullRemakePebblePayload(path,bytes,json);return;}
    if(json.extras?.pebbleDistinctRebuild){assertReviewedDistinctPebblePayload(path,bytes,json);return;}
    const prefix=sha(bin.subarray(0,proof.preservedPayloadBytes));
    if(prefix===proof.preservedPayloadSha256)return;
    // reviewedMoveTakeRebuild: a skin-weight repair or battle-LOD rebuild made
    // during the move-take review (docs/audits/pet-move-takes-review-2026-12-11.json);
    // like the others, it only passes while the bytes match the full receipt below.
    assert.ok(json.extras?.reviewedSkullRepair||json.extras?.skullBindingRepair||json.extras?.reviewedRigScaleRepair||json.extras?.reviewedDetachedFragmentCleanup||json.extras?.reviewedMoveTakeRebuild,`${path}: unreviewed payload change`);
    const row=runtimePetModels.find(row=>resolve(path)===resolve(row.path)||resolve(path)===resolve(modelRoot,'warfront-lod',relative(modelRoot,row.path)));
    assert.ok(row,`${path}: changed payload is not a reviewed runtime asset`);
    const receipt=receipts[row.pet.id];assert.ok(receipt,`${path}: missing full review receipt`);
    const stage=resolve(path)===resolve(row.path)?'sha256':'lodSha256';
    assert.equal(sha(bytes),receipt[stage],`${path}: repaired payload changed after complete visual review`);
    assert.ok(receipt.reviewer&&receipt.reviewedAt&&receipt.fullBodyReviewed&&receipt.skullShapeReviewed&&receipt.transitionsReviewed,`${path}: incomplete review`);
    assert.deepEqual(receipt.clips,PET_REVIEW_CLIPS);
    // The Viper remake requires its complete six-view review; older repairs
    // retain their original two-view contract.
    assert.deepEqual(receipt.views,row.pet.id==='rare-6'
        ? ['front','side','other-side','back','top','rear-quarter']
        : ['front','side']);
}

// Battle LODs are rebuilt when move takes are appended, so stripping the takes
// cannot reproduce an older pinned LOD byte for byte. The review chain does:
// the move-take receipt names the pinned LOD as its prior, and the shipping
// LOD is the one that review receipted.
export function assertReviewedBattleChain(id,shippingSha256,pinnedLodSha256){
    const receipt=receipts[id];assert.ok(receipt?.moveTakeReview,`${id}: missing move-take review receipt`);
    assert.equal(receipt.moveTakeReview.prior.lodSha256,pinnedLodSha256,`${id}: move-take review did not start from the pinned battle LOD`);
    assert.equal(shippingSha256,receipt.lodSha256,`${id}: battle LOD changed after the move-take review`);
}

// The impostor atlas is re-rendered from that rebuilt LOD, so an older pinned
// atlas follows the same chain: unchanged, or the move-take review started from
// it and the shipping atlas is the one that review receipted.
export function assertReviewedAtlasChain(id,shippingSha256,pinnedAtlasSha256){
    if(shippingSha256===pinnedAtlasSha256)return;
    const receipt=receipts[id];assert.ok(receipt?.moveTakeReview,`${id}: atlas changed without a move-take review receipt`);
    assert.equal(receipt.moveTakeReview.prior.atlasSha256,pinnedAtlasSha256,`${id}: move-take review did not start from the pinned atlas`);
    assert.equal(shippingSha256,receipt.atlasSha256,`${id}: atlas changed after the move-take review`);
}

// The earlier detached-scalp attempt was explicitly rejected by the user.
export function assertReviewedDistinctPebblePayload(path,bytes,json){
    assert.fail(`${path}: rejected Pebble scalp replacement requires the complete new sculpt`);
}

// Complete sculpt replacement has a new topology and UV atlas. Its independent
// checks replace obsolete binary-prefix and bone-origin contact receipts.
export function assertReviewedFullRemakePebblePayload(path,bytes,json){
    const row=runtimePetModels.find(row=>row.pet.id==='starter-earth'&&(resolve(path)===resolve(row.path)||resolve(path)===resolve(modelRoot,'warfront-lod',relative(modelRoot,row.path))));
    assert.ok(row,'Full remake is only approved for Pebble runtime assets');
    const recipe=json.extras?.pebbleFullRemake;
    assert.equal(recipe?.revision,'20261019-full-sculpt-reviewed-v9');
    assert.equal(recipe?.privateCandidateOnly,false);
    assert.equal(recipe?.geometryEntirelyNew,true);assert.equal(recipe?.uvAtlasEntirelyNew,true);
    const stage=resolve(path)===resolve(row.path)?'sha256':'lodSha256',receipt=receipts['starter-earth'];
    assert.equal(sha(bytes),stage==='sha256'?'006bb99173f0c93e61262d68464fda504e32615f9345858c860cdd58514a599f':'b7e8fde80d6a4eda21666b2ecbfb30775d7e9a10d2952f5e841017ff109dddcf','Reviewed full remake Pebble payload is stale');
    assert.equal(sha(bytes),receipt?.[stage]);
    assert.notEqual(receipt.acceptance,'rejected-by-user');
    assert.ok(receipt.reviewer&&receipt.reviewedAt&&receipt.fullBodyReviewed&&receipt.skullShapeReviewed&&receipt.transitionsReviewed&&receipt.independentFullFaceReviewed);
    assert.equal(receipt.companionIdleFramesReviewed,24);assert.equal(receipt.equippedTechniqueFramesReviewed,216);
    assert.equal(receipt.fullRemakeReview?.faceRegions,13);assert.equal(receipt.fullRemakeReview?.exclusionMasks,false);
    assert.equal(receipt.fullRemakeReview?.rawVisualPasses,2);assert.equal(receipt.fullRemakeReview?.techniqueVisualPasses,2);
    assert.equal(receipt.fullRemakeReview?.completeSkinComponents,1);
    assert.deepEqual(receipt.clips,PET_REVIEW_CLIPS);assert.deepEqual(receipt.views,['front','side']);
}
