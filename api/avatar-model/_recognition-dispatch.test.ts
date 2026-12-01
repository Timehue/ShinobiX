import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import type { RecognitionReceipt } from './_recognition.js';

const prefix='avatar-model:';
async function fixture(suffix:string) {
    Object.assign(process.env,{NODE_ENV:'test',SHINOBIX_QA_MEMORY_KV:'1'});
    const {kv}=await import('../_storage.js');
    const id='recognition-'+suffix, slug='review-'+suffix;
    const {ensureModelOwner}=await import('./_owner.js');
    await kv.set('save:'+slug,{character:{name:slug}});
    const identity=await ensureModelOwner(slug);assert.ok(identity.ok);
    const recognition={model:'local-vision-fixture',poolSha256:'9'.repeat(64),nonce:'8'.repeat(64)};
    const delivery={assetId:createHash('sha256').update(suffix).digest('hex').slice(0,32),version:'2'.repeat(64),bytes:5432100,objects:317};
    const job={slug,accountId:identity.value.id,monthKey:'2026-11',state:'validate',attempt:1,assetId:delivery.assetId,revision:0,
        masterSha256:'3'.repeat(64),sourceSha256:'4'.repeat(64),finishedCall:'fc-finished',delivery,recognition,
        reserved:(['modal','openai'] as const).map(provider=>({provider,cycle:id,micros:300}))};
    await kv.set(prefix+'active:'+slug,id);
    await kv.set(prefix+'slot:'+slug+':2026-11',{jobId:id,reservedAt:42});
    for (const row of job.reserved) await kv.set(prefix+'budget:'+row.provider+':'+id,{spentMicros:0,reservedMicros:300});
    await kv.set(prefix+'dispatch',[id]); await kv.set(prefix+'publish',[]); await kv.set(prefix+'job:'+id,job);
    const receipt:RecognitionReceipt={version:1,challengeSha256:'5'.repeat(64),replySha256:'6'.repeat(64),
        target:{assetId:job.assetId,version:delivery.version,sourceSha256:job.sourceSha256},correct:8,rounds:8,passed:true,
        model:recognition.model,responseId:'resp_fixture',usage:{input_tokens:100,output_tokens:20,total_tokens:120},
        masterSha256:job.masterSha256,poolSha256:recognition.poolSha256,nonce:recognition.nonce};
    const policy={enabled:true,dailyLimit:5,providers:job.reserved.map(row=>({...row,limitMicros:300,perAttemptMicros:100}))};
    const read=async(kind:string)=>Buffer.from(kind==='portraits'?'source portrait':JSON.stringify({fit:{sourceSha256:job.sourceSha256}}));
    return {kv,id,slug,job,receipt,policy,read,key:prefix+'job:'+id};
}

test('a finished delivery remains private until its exact recognition receipt passes',async()=>{
    const f=await fixture('pass');
    const {advanceSpriteJob,publishSpriteJob}=await import('./_dispatch.js');
    let submitted=0;
    const run:NonNullable<Parameters<typeof advanceSpriteJob>[2]>=async request=>{
        assert.equal(request.stage,'recognize'); assert.equal(request.finishedCall,'fc-finished');
        assert.deepEqual(request.recognition,f.job.recognition); assert.deepEqual(request.model,f.job.delivery);
        if (!request.callId) { submitted++; assert.ok(request.portrait); return {status:'pending',callId:'fc-review'}; }
        return {status:'complete',callId:request.callId,recognitionReceipt:f.receipt};
    };
    await advanceSpriteJob(f.id,f.policy,run,f.read);
    assert.deepEqual(await f.kv.get(prefix+'publish'),[]);
    assert.equal(await f.kv.get(prefix+'asset:'+f.job.assetId),null);
    await advanceSpriteJob(f.id,f.policy,run,f.read);
    await advanceSpriteJob(f.id,f.policy,run,f.read);
    assert.equal(submitted,1); assert.deepEqual(await f.kv.get(prefix+'dispatch'),[]);
    assert.deepEqual(await f.kv.get(prefix+'publish'),[f.id]);
    let uploads=0;
    for(let n=0;n<2;n++) await publishSpriteJob(f.id,async request=>{
        uploads++; return {status:'complete',callId:request.callId,model:request.model};
    });
    assert.equal(uploads,1); assert.equal((await f.kv.get<{state:string}>(f.key))?.state,'ready');
});

type AskedJob={state:string;errorCode?:string;attempt:number;recognitionAttempt?:number;callId?:string;
    recognition:{nonce:string};recognitionReceipt?:RecognitionReceipt;providerCalls?:Record<string,string>;
    priorRecognitions?:Array<{attempt:number;nonce:string;callId?:string;receipt?:RecognitionReceipt}>};

test('a sprite that misses every one of its three asks refunds the slot, settles its fixed cost and keeps every verdict',async()=>{
    const {advanceSpriteJob,publishSpriteJob}=await import('./_dispatch.js');
    const {RECOGNITION_ASKS}=await import('./_recognition.js');
    assert.equal(RECOGNITION_ASKS,3);
    for(const correct of [0,6,8]) {
        const f=await fixture('reject-'+correct);
        const asked:Array<{attempt:number;nonce:string}>=[];
        // Each ask is answered for its own nonce, as the worker's receipt is.
        const run:NonNullable<Parameters<typeof advanceSpriteJob>[2]>=async request=>{
            asked.push({attempt:request.attempt,nonce:request.recognition!.nonce});
            return {status:'complete',callId:'fc-review'+request.attempt,recognitionReceipt:{...f.receipt,correct,passed:false,
                nonce:request.recognition!.nonce,responseId:'resp_ask'+request.attempt}};
        };
        for(let n=0;n<5;n++) await advanceSpriteJob(f.id,f.policy,run,f.read);
        assert.deepEqual(asked.map(a=>a.attempt),[1,2,3]);
        assert.equal(new Set(asked.map(a=>a.nonce)).size,3);
        assert.equal(asked[0].nonce,f.job.recognition.nonce);
        let published=false;
        await publishSpriteJob(f.id,async()=>{published=true;throw Error('rejected art cannot publish');});
        const job=await f.kv.get<AskedJob>(f.key);
        assert.equal(job?.state,'failed'); assert.equal(job.errorCode,'output-validation');
        assert.equal(job.recognitionReceipt?.nonce,asked[2].nonce); assert.equal(job.recognitionReceipt?.correct,correct);
        assert.deepEqual(job.priorRecognitions?.map(ask=>[ask.attempt,ask.nonce,ask.callId,ask.receipt?.responseId]),
            [[1,asked[0].nonce,'fc-review1','resp_ask1'],[2,asked[1].nonce,'fc-review2','resp_ask2']]);
        assert.deepEqual(job.providerCalls,{'recognize/1':'fc-review1','recognize/2':'fc-review2','recognize/3':'fc-review3'});
        assert.equal(job.attempt,1); assert.equal(published,false);
        assert.equal(await f.kv.get(prefix+'slot:'+f.slug+':2026-11'),null);
        assert.equal(await f.kv.get(prefix+'active:'+f.slug),null);
        assert.deepEqual(await f.kv.get(prefix+'dispatch'),[]);
        // The 300-micro test holds are below the default fixed cost, so each settles in full.
        for(const p of f.job.reserved) assert.deepEqual(await f.kv.get(prefix+'budget:'+p.provider+':'+f.id),{spentMicros:300,reservedMicros:0});
    }
});

test('publication independently rejects missing, stale, swapped and malformed recognition receipts',async()=>{
    const {publishSpriteJob}=await import('./_dispatch.js');
    const mutations=[()=>undefined,(r:RecognitionReceipt)=>({...r,nonce:'0'.repeat(64)}),
        (r:RecognitionReceipt)=>({...r,target:{...r.target,version:'0'.repeat(64)}}),
        (r:RecognitionReceipt)=>({...r,masterSha256:'0'.repeat(64)}),
        (r:RecognitionReceipt)=>({...r,model:'wrong-fixture'}),
        (r:RecognitionReceipt)=>({...r,poolSha256:'0'.repeat(64)}),
        (r:RecognitionReceipt)=>({...r,correct:6}),
        (r:RecognitionReceipt)=>({...r,usage:{...r.usage,total_tokens:1}})];
    for(const [n,mutate] of mutations.entries()) {
        const f=await fixture('tamper-'+n);
        await f.kv.set(f.key,{...f.job,recognitionReceipt:mutate(f.receipt)});
        await f.kv.set(prefix+'publish',[f.id]);
        await publishSpriteJob(f.id,async()=>{throw Error('invalid recognition reached publication');});
        assert.equal((await f.kv.get<{state:string}>(f.key))?.state,'failed');
        assert.equal(await f.kv.get(prefix+'slot:'+f.slug+':2026-11'),null);
    }
});

test('a crashed review uses one ask: three crashes end the job without touching the render attempt',async()=>{
    const f=await fixture('provider-failure'); const {advanceSpriteJob}=await import('./_dispatch.js');
    const attempts:number[]=[];
    for(let n=0;n<6;n++) await advanceSpriteJob(f.id,f.policy,async request=>{
        attempts.push(request.attempt);return {status:'failed',callId:'fc-review'+request.attempt};
    },f.read);
    assert.deepEqual(attempts,[1,2,3]);
    const ended=await f.kv.get<AskedJob>(f.key);
    assert.equal(ended?.state,'failed'); assert.equal(ended.errorCode,'provider-outage'); assert.equal(ended.attempt,1);
    assert.deepEqual(ended.providerCalls,{'recognize/1':'fc-review1','recognize/2':'fc-review2','recognize/3':'fc-review3'});
    assert.deepEqual(ended.priorRecognitions?.map(ask=>[ask.attempt,ask.callId,'receipt' in ask]),[[1,'fc-review1',false],[2,'fc-review2',false]]);
});

test('a missed first ask is asked again with a fresh lineup and publishes on the pass',async()=>{
    const f=await fixture('second-ask'); const {advanceSpriteJob,publishSpriteJob}=await import('./_dispatch.js');
    const asked:Array<{attempt:number;nonce:string;callId?:string}>=[];
    const run:NonNullable<Parameters<typeof advanceSpriteJob>[2]>=async request=>{
        asked.push({attempt:request.attempt,nonce:request.recognition!.nonce,callId:request.callId});
        if (!request.callId) { assert.ok(request.portrait); return {status:'pending',callId:'fc-review'+request.attempt}; }
        // The first ask comes back degenerate (one column for every row); the second reads the lineup.
        const first=request.attempt===1;
        return {status:'complete',callId:request.callId,recognitionReceipt:{...f.receipt,nonce:request.recognition!.nonce,
            correct:first?4:8,passed:!first,responseId:'resp_ask'+request.attempt}};
    };
    for(let n=0;n<4;n++) await advanceSpriteJob(f.id,f.policy,run,f.read);
    assert.deepEqual(asked.map(a=>[a.attempt,a.callId]),[[1,undefined],[1,'fc-review1'],[2,undefined],[2,'fc-review2']]);
    assert.notEqual(asked[2].nonce,asked[0].nonce);
    const job=await f.kv.get<AskedJob>(f.key);
    assert.equal(job?.state,'validate'); assert.equal(job.recognitionReceipt?.passed,true);
    assert.equal(job.recognition.nonce,asked[2].nonce); assert.equal(job.recognitionAttempt,2);
    assert.deepEqual(job.priorRecognitions?.map(ask=>[ask.attempt,ask.nonce,ask.receipt?.correct]),[[1,asked[0].nonce,4]]);
    assert.deepEqual(await f.kv.get(prefix+'publish'),[f.id]);
    await publishSpriteJob(f.id,async request=>({status:'complete',callId:request.callId,model:request.model}));
    assert.equal((await f.kv.get<{state:string}>(f.key))?.state,'ready');
});

test('a job whose first ask began before re-asks keeps that ask and re-asks under an unused attempt',async()=>{
    const f=await fixture('legacy-ask'); const {advanceSpriteJob}=await import('./_dispatch.js');
    // Rendered on attempt 3 (two style retries); its first ask was reserved as recognize/3 and is already running.
    await f.kv.set(f.key,{...f.job,attempt:3,callId:'fc-legacy',providerCalls:{'A/1':'fc-a1','recognize/3':'fc-legacy'}});
    const asked:Array<[number,string|undefined]>=[];
    for(let n=0;n<3;n++) await advanceSpriteJob(f.id,f.policy,async request=>{
        asked.push([request.attempt,request.callId]);
        if (!request.callId) return {status:'pending',callId:'fc-review'+request.attempt};
        return {status:'complete',callId:request.callId,recognitionReceipt:{...f.receipt,nonce:request.recognition!.nonce,
            correct:request.attempt===3?2:8,passed:request.attempt!==3}};
    },f.read);
    assert.deepEqual(asked,[[3,'fc-legacy'],[1,undefined],[1,'fc-review1']]);
    const job=await f.kv.get<AskedJob>(f.key);
    assert.equal(job?.recognitionReceipt?.passed,true); assert.equal(job.attempt,3);
    assert.deepEqual(job.providerCalls,{'A/1':'fc-a1','recognize/3':'fc-legacy','recognize/1':'fc-review1'});
});

test('cancel during a completed review keeps the cancellation and both provider billing identities',async()=>{
    const f=await fixture('cancel'); const {advanceSpriteJob,publishSpriteJob}=await import('./_dispatch.js');
    const {endModelJob}=await import('./_settlement.js');
    await advanceSpriteJob(f.id,f.policy,async()=>{
        assert.equal(await endModelJob(f.id,f.slug,'player-cancelled'),'cancelled');
        return {status:'complete',callId:'fc-review',recognitionReceipt:f.receipt};
    },f.read);
    const ended=await f.kv.get<{state:string;recognitionReceipt:unknown;providerCalls:unknown}>(f.key);
    assert.equal(ended?.state,'cancelled'); assert.deepEqual(ended.recognitionReceipt,f.receipt);
    assert.deepEqual(ended.providerCalls,{'recognize/1':'fc-review'});
    await publishSpriteJob(f.id,async()=>{throw Error('cancelled art cannot publish');});
    assert.ok((await f.kv.get<{usedAt:number}>(prefix+'slot:'+f.slug+':2026-11'))?.usedAt);
});

test('revocation and the kill switch still win before recognition publication',async()=>{
    const {publishSpriteJob}=await import('./_dispatch.js');
    for(const reason of ['revision','kill']) {
        const f=await fixture(reason); await f.kv.set(f.key,{...f.job,recognitionReceipt:f.receipt});
        await f.kv.set(prefix+'publish',[f.id]);
        if(reason==='revision') await f.kv.set(prefix+'revision:'+f.slug,1);
        else process.env.AVATAR_MODEL_KILL_SWITCH='1';
        try { await publishSpriteJob(f.id,async()=>{throw Error('revoked output cannot publish');}); }
        finally { delete process.env.AVATAR_MODEL_KILL_SWITCH; }
        assert.equal(await f.kv.get(prefix+'asset:'+f.job.assetId),null);
        // The kill switch pauses: the job stays in validate with its slot unreleased.
        assert.equal((await f.kv.get<{state:string}>(f.key))?.state,'validate');
        assert.equal((await f.kv.get<{jobId:string}>(prefix+'slot:'+f.slug+':2026-11'))?.jobId,f.id);
    }
});

test('the kill switch pauses an in-flight job and the next tick resumes it',async()=>{
    const {advanceSpriteJob}=await import('./_dispatch.js');
    const f=await fixture('pause');
    const before=await f.kv.get(f.key);
    await advanceSpriteJob(f.id,{enabled:false,dailyLimit:5,providers:[]},async()=>{throw Error('paused job must not dispatch');},f.read);
    assert.deepEqual(await f.kv.get(f.key),before);
    assert.equal(await f.kv.get(prefix+'active:'+f.slug),f.id);
    assert.equal((await f.kv.get<{jobId:string}>(prefix+'slot:'+f.slug+':2026-11'))?.jobId,f.id);
    let resumed=0;
    await advanceSpriteJob(f.id,f.policy,async request=>{resumed++;return {status:'pending',callId:'fc-resumed',stage:request.stage} as never;},f.read);
    assert.equal(resumed,1);
    assert.equal((await f.kv.get<{callId?:string}>(f.key))?.callId,'fc-resumed');
});
