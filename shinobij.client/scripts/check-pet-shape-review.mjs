import { readFile } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

export const PET_REVIEW_CLIPS = ['idle','idle_2','walk','gallop','gallop_jump','attack','idle_hitreact1','death','entrance','cast','guard','rest','victory'];
export const PET_REVIEW_RENDER_FILES = ['shinobij.client/src/components/PetModel3D.tsx',
    'shinobij.client/src/lib/pet-arena-expression.ts','shinobij.client/src/lib/arena-direction.ts',
    'shinobij.client/src/lib/pet-arena-style.ts','shinobij.client/src/lib/pet-showdown-choreography.ts',
    'shinobij.client/src/lib/pet-combat-rig-motion.ts','shinobij.client/src/lib/pet-animation-lifecycle.ts',
    'shinobij.client/src/lib/pet-attack-stride.ts','shinobij.client/src/lib/pet-turn-steps.ts',
    'shinobij.client/src/lib/pet-attack-stance.ts','shinobij.client/src/lib/pet-attack-motion.ts',
    'shinobij.client/src/lib/pet-support-motion.ts', 'shinobij.client/src/generated/pet-landing-range.ts',
    'shinobij.client/src/lib/pet-baked-support.ts','shinobij.client/src/lib/pet-model-bounds.ts',
    'shinobij.client/src/lib/pet-model-ground-contact.ts','shinobij.client/src/lib/pet-fin-contact.ts',
    'shinobij.client/src/lib/pet-foot-pads.ts','shinobij.client/src/lib/pet-warfront-footing.ts',
    'shinobij.client/src/lib/pet-duel-model-presentation.ts',
    'shinobij.client/src/lib/companion-animation.ts', 'shinobij.client/src/lib/pet-painted-surface.ts',
    'shinobij.client/src/lib/pet-secondary-motion.ts','shinobij.client/src/lib/pet-tail-clearance.ts',
    'shinobij.client/src/lib/pet-mouth-anchor.ts', 'shinobij.client/src/lib/pet-cast-sockets.ts',
    'shinobij.client/src/generated/pet-cast-sockets.ts', 'shinobij.client/src/generated/pet-pose-cast.ts',
    'shinobij.client/src/generated/pet-warfront-cast.ts',
    'shinobij.client/src/lib/pet-combat-performance.ts', 'shinobij.client/src/lib/pet-atlas-material.ts',
    'shinobij.client/src/lib/pet-glb-atlas.ts', 'shinobij.client/src/lib/field-pet-motion.ts',
    'shinobij.client/src/generated/pet-travel.ts', 'shinobij.client/public/pet-pigment-v1.webp'];
export async function petReviewRendererSha256(repo) {
    const hash = createHash('sha256');
    for (const path of PET_REVIEW_RENDER_FILES) {
        const bytes = await readFile(resolve(repo, path));
        hash.update(path+'\0').update(path.endsWith('.webp') ? bytes : bytes.toString('utf8').replaceAll('\r\n','\n')).update('\0');
    }
    return hash.digest('hex');
}
export async function petReviewEvidenceFailures(repo,receipt) {
    const failures=[];
    for(const path of receipt.evidence??[]) {
        const target=resolve(repo,path),local=relative(repo,target);
        if(local.startsWith('..')||local.includes(':')){failures.push(`evidence path leaves repository: ${path}`);continue;}
        const expected=receipt.evidenceSha256?.[path];
        if(!/^[a-f0-9]{64}$/.test(expected??'')){failures.push(`evidence fingerprint missing: ${path}`);continue;}
        try { if(createHash('sha256').update(await readFile(target)).digest('hex')!==expected)failures.push(`evidence changed after inspection: ${path}`); }
        catch { failures.push(`review evidence missing: ${path}`); }
    }
    return failures;
}
export function petShapeReviewFailures(models, receipts) {
    const failures = [];
    for (const model of models) {
        const receipt = receipts[model.id];
        if (!receipt) { failures.push(`${model.id}: no animation shape review`); continue; }
        if (receipt.acceptance === 'rejected-by-user') failures.push(`${model.id}: visual result rejected by user; rebuild and fresh review required`);
        if (receipt.sha256 !== model.sha256) failures.push(`${model.id}: asset changed after review`);
        if (model.lodSha256 && receipt.lodSha256 !== model.lodSha256) failures.push(`${model.id}: battle model changed after review`);
        if (model.atlasSha256 && receipt.atlasSha256 !== model.atlasSha256) failures.push(`${model.id}: animated impostor changed after review`);
        if (model.rendererSha256 && receipt.rendererSha256 !== model.rendererSha256) failures.push(`${model.id}: production animation renderer changed after review`);
        if (model.painted) {
            if (!isDeepStrictEqual(receipt.painted, model.painted)) failures.push(`${model.id}: painted delivery, move bank or art changed after review`);
            if (!isDeepStrictEqual(receipt.travelReview?.angles, [0,45,90,135,180,225,270,315])
                || !isDeepStrictEqual(receipt.travelReview?.stages, ['source','battle'])
                || receipt.travelReview?.walkFrames !== 64 || receipt.travelReview?.runFrames !== 64
                || !receipt.travelReview?.limbs || !receipt.travelReview?.head || !receipt.travelReview?.greeting) {
                failures.push(`${model.id}: incomplete directional motion review`);
            }
        }
        if (!receipt.reviewer || !receipt.reviewedAt || !receipt.evidence?.length) failures.push(`${model.id}: review provenance missing`);
        if (new Set(receipt.clips ?? []).size !== PET_REVIEW_CLIPS.length || PET_REVIEW_CLIPS.some(c => !receipt.clips?.includes(c))) failures.push(`${model.id}: incomplete animation review`);
        if (['front','side'].some(v => !receipt.views?.includes(v))) failures.push(`${model.id}: missing camera view`);
        if (!receipt.fullBodyReviewed || !receipt.skullShapeReviewed || !receipt.transitionsReviewed) failures.push(`${model.id}: incomplete body, skull, or transition review`);
    }
    return failures;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
    const { runtimePetModels } = await import('./lib/pet-runtime-audit.mjs');
    const { companionProof } = await import('./painted-companions/receipt.mjs');
    const repo = resolve(import.meta.dirname, '../..');
    const base = process.argv.find(a => a.startsWith('--changed-from='))?.slice(15);
    // The receipt checks above (asset, LOD, atlas and renderer hashes, clips, views) need no
    // screenshots. Captures are not kept in git, so re-hashing them is opt-in for a reviewer
    // who still has them on disk.
    const verifyEvidence = process.argv.includes('--verify-evidence');
    const receiptPath = process.argv.find(a => a.startsWith('--receipts='))?.slice(11) ?? resolve(repo, 'docs/audits/pet-animation-shape-reviews.json');
    const receipts = JSON.parse(await readFile(receiptPath, 'utf8'));
    let selected = runtimePetModels;
    if (base) {
        // Pass the ref as a literal argument. A missing/shallow base fails closed.
        execFileSync('git',['rev-parse','--verify',`${base}^{commit}`],{cwd:repo,stdio:'pipe'});
        const names = execFileSync('git',['diff','--name-only',base,'--'],{cwd:repo,encoding:'utf8'}).trim().split(/\r?\n/);
        const changed = new Set(names);
        const configChanged = names.some(name => /^shinobij\.client\/src\/(?:lib\/pet-3d-(?:models|roster)|data\/pet-evolutions)\.ts$/.test(name));
        const paintChanged = configChanged || names.some(name => /^shinobij\.client\/(?:scripts\/painted-companions|art-source\/(?:painted-companions|pet-portrait-refresh)|src\/assets\/first-pact\/journey|public\/(?:academy-companions|pet-capture|pet-evos|pet-portraits|pet-poses|pet-rally|combat-actors\/pets))\//.test(name));
        selected = selected.filter(row => paintChanged || PET_REVIEW_RENDER_FILES.some(path => changed.has(path))
            || changed.has(relative(repo,row.path).replaceAll('\\','/'))
            || changed.has(`shinobij.client/public/pet-models/warfront-lod/${relative(resolve(repo,'shinobij.client/public/pet-models'),row.path).replaceAll('\\','/')}`)
            || changed.has(`shinobij.client/public/pet-models/warfront-impostors/${relative(resolve(repo,'shinobij.client/public/pet-models'),row.path).replaceAll('\\','/').replace(/\.glb$/,'.webp')}`));
    }
    const models = [];
    const rendererSha256 = await petReviewRendererSha256(repo);
    for (const row of selected) {
        models.push({ ...await companionProof(row), rendererSha256 });
    }
    const failures = petShapeReviewFailures(models,receipts.pets);
    if(verifyEvidence)for(const model of models)if(receipts.pets[model.id])failures.push(...(await petReviewEvidenceFailures(repo,receipts.pets[model.id])).map(f=>`${model.id}: ${f}`));
    console.log(JSON.stringify({ reviewedModels:models.length, scope:base ? 'changed-models' : 'entire-roster', evidence:verifyEvidence ? 'verified' : 'skipped', failures },null,2));
    if (failures.length) process.exitCode=1;
}
