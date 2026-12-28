import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { kv, type KvCasOp } from '../_storage.js';
import { isModelWeapon, type ModelWeapon } from '../../shared/model-medallions.js';
import { spendMedallion } from '../_model-medallions.js';
import { mutatePlayerSave } from '../save/_mutate-player-save.js';
import { pushSaveVersion } from '../_realtime/notify.js';
import { withKvLock } from '../_lock.js';
import { withScheduledJobLease } from '../cron/_job-lease.js';
import { isPlayerModel, type PlayerModel } from '../../shared/player-model-ref.js';
import type { ModelRetryCause } from '../../shared/avatar-model-operations.js';
import { isBudgetedProvider, type AdmissionPolicy, type ProviderReservation } from './_admission.js';
import { readPrivateModelFile, storePaintedFit, validatePaintedFit } from './_private-files.js';
import { modelModalEnvironment, moderateModelPortrait, workerFailureDetail } from './_read-provider.js';
import { safeLogValue } from '../_safe-log.js';
import { endModelJob } from './_settlement.js';
import { fixedSettlementOps } from './_fixed-cost.js';
import { modelOwnerProof } from './_owner.js';
import { isRecognitionPolicy, RECOGNITION_ASKS, validRecognition, type RecognitionOperation, type RecognitionReceipt } from './_recognition.js';
import { tickPortraitChecks } from './_auto-start.js';

const styles = ['A','B','C'] as const;
type Style = typeof styles[number];
type Stage = Style | 'finish' | 'paint' | 'recognize';
type DispatchJob = {
    combatWeapon?:ModelWeapon; verifiedWeapon?:ModelWeapon;
    slug:string; monthKey:string; state:string; attempt:number; assetId:string; revision:number;
    accountId:string; privateRefKey:string;
    sourceSha256:string; masterSha256:string; movement?:string; callId?:string; unknownSince?:number;
    paintCostume?:true; originalMasterSha256?:string; checkedPainting?:string; kitVersion?:string; masterKey?:string;
    completed?:Partial<Record<Style,string>>; finishedCall?:string; delivery?:StageReply['model']; publishingAt?:number;
    /** ['A'] for a job created since 2026-12-08: one run style, the athletic A, whose render also paints whole figures
     *  from the portrait (owner). Absent on an older job, which renders all three styles as before. */
    runStyles?:Style[];
    /** Style renders started ahead of their turn so the three run side by side. The stage walk adopts each one. */
    running?:Partial<Record<Style,string>>;
    /** The attempt an early style start was submitted under, kept until its call ID is known. */
    startingAt?:Partial<Record<Style,number>>;
    providerCalls?: Record<string,string>;
    erasedAt?:number;
    retryCauses?: Partial<Record<ModelRetryCause, number>>;
    /** The assembly retry was used. Older three-style jobs also rebuild the styles. */
    rebuiltStyles?: true;
    recognition?:RecognitionOperation; recognitionReceipt?:RecognitionReceipt;
    /** The worker attempt of the current likeness ask (its reserved key is <asset>/<master>/recognize/<attempt>).
     *  Absent on a job that began its first ask before re-asks existed: that ask used `attempt`. */
    recognitionAttempt?:number;
    /** Earlier likeness asks that failed, crashed or came back unreadable. Each kept its own nonce, so each has its
     *  own private journal (erased with the job) and its own billed response. */
    priorRecognitions?:PriorRecognition[];
    reserved:Array<{provider:string; cycle:string; micros:number}>;
    settledCosts?:Record<string,unknown>;
};
type StageRequest = Pick<DispatchJob,'attempt'|'assetId'|'sourceSha256'|'masterSha256'|'movement'|'completed'|'callId'> &
    {stage:Stage|'publish'; descriptor?:string; sheet?:string; portrait?:string; model?:StageReply['model']; combatWeapon?:ModelWeapon;
        recognition?:RecognitionOperation; finishedCall?:string};
type StageReply = {status:'unknown'|'pending'|'failed'|'complete'|'lost-style'|'invalid-art'; callId?:string; movement?:string;
    combatWeapon?:ModelWeapon;
    model?:PlayerModel & {objects:number; bytes:number}; descriptor?:string; sheet?:string; lostStyle?:string;
    recognitionReceipt?:RecognitionReceipt;
    /** A failed step's last lines of error output, for the server log only (optional; older workers omit it). */
    detail?:string};
const prefix = 'avatar-model:';
const callIdPattern = /^fc-[A-Za-z0-9]{1,100}$/;
/** A job's highest attempt (the worker accepts the same, dispatch_stage.py MAX_ATTEMPT): one style retry plus a
 *  full rebuild of the three styles after a failed assembly must not use up a job (owner, 2026-11-20). */
const MAX_ATTEMPTS = 5;
/** A crashed costume painting is painted once more (dispatch_stage.py accepts paint attempts 1 and 2). */
const PAINT_ATTEMPTS = 2;
export type PriorRecognition = {attempt:number; nonce:string; callId?:string; receipt?:RecognitionReceipt};

/** The worker attempt the current likeness ask is reserved under. */
const recognitionAttemptOf = (job:DispatchJob) => job.recognitionAttempt ?? job.attempt;

/** The job set up for its next likeness ask, or undefined once every ask is used. The finished model, its delivery
 *  and the pinned model and pool stay; only the nonce and the reserved worker attempt are new. */
function nextRecognitionAsk(job:DispatchJob, callId:string|undefined, receipt:RecognitionReceipt|undefined):DispatchJob|undefined {
    const current=recognitionAttemptOf(job);
    const prior=[...(job.priorRecognitions??[]),
        {attempt:current, nonce:job.recognition!.nonce, ...(callId ? {callId} : {}), ...(receipt ? {receipt} : {})}];
    if (prior.length>=RECOGNITION_ASKS) return undefined;
    // The worker accepts attempts 1..MAX_ATTEMPTS; each ask needs a key no earlier ask reserved.
    const used=new Set([...prior.map(ask=>ask.attempt),
        ...Object.keys(job.providerCalls??{}).filter(op=>op.startsWith('recognize/')).map(op=>Number(op.slice(10)))]);
    const attempt=Array.from({length:MAX_ATTEMPTS},(_,i)=>i+1).find(n=>!used.has(n));
    if (attempt===undefined) return undefined;
    const next:DispatchJob={...job, priorRecognitions:prior, recognitionAttempt:attempt,
        recognition:{...job.recognition!, nonce:randomBytes(32).toString('hex')}};
    delete next.callId;
    delete next.recognitionReceipt;
    delete next.unknownSince;
    return next;
}
// Allow the longest style invocation to finish and its started call to become discoverable.
const unknownSubmissionGraceMs = 6 * 60 * 60_000;

const isStyle = (stage:string): stage is Style => (styles as readonly string[]).includes(stage);
/** True for a job created since 2026-12-08, which renders style A alone (DispatchJob.runStyles). */
const oneStyle = (job:DispatchJob) => job.runStyles?.length===1 && job.runStyles[0]==='A';
/** The styles this job renders, in stage order. */
const jobStyles = (job:DispatchJob):readonly Style[] => oneStyle(job) ? ['A'] : styles;

/** A cancellation can win while a call starts. Keep its outcome and attach the late billing ID. */
async function keepLateCall(key:string, job:DispatchJob, operation:string, callId:string) {
    const ended=await kv.get<DispatchJob>(key);
    if (ended?.assetId===job.assetId && ended.erasedAt===undefined &&
        ['cancelled','failed'].includes(ended.state) && !ended.providerCalls?.[operation]) {
        if (!await kv.compareSetMany?.([{op:'cas',key,expected:ended,value:{...ended,
            providerCalls:{...ended.providerCalls,[operation]:callId}}}]))
            throw new Error('Late provider receipt could not be recorded');
    }
}

function retryJob(job: DispatchJob, cause: ModelRetryCause): DispatchJob {
    const next = { ...job, attempt: job.attempt + 1,
        retryCauses: { ...job.retryCauses, [cause]: (job.retryCauses?.[cause] ?? 0) + 1 } };
    delete next.callId;
    return next;
}

async function modalStage(request:StageRequest):Promise<StageReply> {
    const python = process.env.AVATAR_MODEL_MODAL_PYTHON;
    if (!python) throw new Error('Modal interpreter unavailable');
    return new Promise((accept,reject) => {
        const child = spawn(python,[resolve('workers/avatar-model/dispatch_stage.py')],{
            stdio:['pipe','pipe','ignore'], windowsHide:true, timeout:request.stage==='publish' ? 12*60_000 : 120_000,
            env: modelModalEnvironment(),
        });
        const limit=request.stage==='paint' ? 23*1024**2 : 4096;
        let output='';
        child.on('error',reject);
        child.stdin.on('error',reject);
        child.stdout.setEncoding('utf8').on('data',(chunk:string) => {
            output+=chunk;
            if (output.length>limit) child.kill();
        });
        child.on('close',code => {
            if (code!==0 || output.length>limit) return reject(new Error('Worker status unavailable'));
            try { accept(JSON.parse(output)); } catch { reject(new Error('Invalid worker response')); }
        });
        child.stdin.end(JSON.stringify(request));
    });
}

/** A running job is paid for by the Modal hold admission took for it. The monthly limit is enforced at admission
 *  alone: a month that later books over it (a real Modal bill above the fixed settle, a lowered limit, or a changed
 *  hold) stops new jobs from starting, never a job already running (owner, 2026-12-09: "make sure the models dont
 *  fail because of cost"). The kill switch (policy.enabled) still pauses every job. */
function covered(job:DispatchJob, providers:ProviderReservation[]) {
    if (!providers.some(p => p.provider==='modal') || !job.reserved?.length) return false;
    return job.reserved.some(p=>p.provider==='modal' && isBudgetedProvider(p.provider) &&
        Number.isSafeInteger(p.micros) && p.micros>0);
}

/** Advance one durable stage. A timeout keeps the same asset, attempt and provider operation key. */
export async function advanceSpriteJob(id:string, policy:AdmissionPolicy, run=modalStage, read=readPrivateModelFile,
    painting={moderate:moderateModelPortrait,store:storePaintedFit}) {
    const key=prefix+'job:'+id;
    const initial=await kv.get<DispatchJob>(key);
    if (!initial || initial.recognitionReceipt?.passed || !['queued','render','validate'].includes(initial.state)) return;
    const ownerGuards=await modelOwnerProof(initial.slug,initial.accountId);
    if(!ownerGuards) return;
    let job:DispatchJob=initial;
    const active={op:'assert' as const,key:prefix+'active:'+job.slug,expected:id};
    const revKey=prefix+'revision:'+job.slug;
    const revision=await kv.get<number>(revKey);
    if ((revision??0)!==job.revision || await kv.get(active.key)!==id) return;
    const guard={op:'assert' as const,key:revKey,expected:revision};
    // The kill switch (or creation turned off) PAUSES the queue. The job keeps its slot, reservations
    // and provider call ID, and the next tick after the switch is cleared resumes it where it stopped.
    if (!policy.enabled) return;
    if (!covered(job,policy.providers)) {
        await endModelJob(id,job.slug,'generation-disabled',job);
        return;
    }
    if (job.state==='queued') {
        const claimed={...job,state:'render',attempt:1};
        if (!await kv.compareSetMany?.([...ownerGuards,active,guard,{op:'cas',key,expected:job,value:claimed}])) return;
        job=claimed;
    }
    const needsPaint=job.paintCostume && !job.originalMasterSha256;
    if (needsPaint && (!job.kitVersion || !/^[a-f0-9]{64}$/.test(job.kitVersion))) {
        await endModelJob(id,job.slug,'generation-disabled',job);
        return;
    }
    const stage=job.finishedCall ? 'recognize' : needsPaint ? 'paint' : jobStyles(job).find(style=>!job.completed?.[style])??'finish';
    if (job.combatWeapon !== undefined && (!oneStyle(job) || !isModelWeapon(job.combatWeapon))) {
        await endModelJob(id,job.slug,'output-validation',job); return;
    }
    if (stage==='recognize' && (!job.delivery || !isRecognitionPolicy(job.recognition) ||
        !/^[a-f0-9]{64}$/.test(job.recognition.nonce))) {
        await endModelJob(id,job.slug,'generation-disabled',job); return;
    }
    let artwork:{descriptor:Buffer; master:{fit:{sheetSha256:string}}}|undefined;
    const loadArtwork=async()=>{
        if (artwork) return artwork;
        const descriptor=await read('masters',job.masterSha256);
        const master=JSON.parse(descriptor.toString('utf8'));
        if (master.fit?.sourceSha256!==job.sourceSha256) throw new Error('Invalid job artwork');
        return artwork={descriptor,master};
    };
    if (isStyle(stage)) {
        /** Start (or recover) one style's render ahead of its turn and record its call. */
        const startEarly=async(style:Style):Promise<'recorded'|'unknown'|'stop'>=>{
            // A start whose reply was lost keeps its attempt, so a later retry cannot orphan the call.
            const attempt=job.startingAt?.[style] ?? job.attempt;
            const art=await loadArtwork();
            const reply=await run({stage:style, assetId:job.assetId, sourceSha256:job.sourceSha256,
                masterSha256:job.masterSha256, attempt, movement:job.movement, completed:job.completed,
                descriptor:art.descriptor.toString('base64'),
                sheet:(await read('sheets',art.master.fit.sheetSha256)).toString('base64')});
            if (reply.status==='unknown' || !reply.callId || !callIdPattern.test(reply.callId)) {
                if (job.startingAt?.[style]===attempt) return 'unknown';
                const pinned={...job,startingAt:{...job.startingAt,[style]:attempt}};
                if (!await kv.compareSetMany?.([...ownerGuards,active,guard,{op:'cas',key,expected:job,value:pinned}])) return 'stop';
                job=pinned;
                return 'unknown';
            }
            const operation=style+'/'+attempt;
            const recorded=job.providerCalls?.[operation];
            if (recorded && recorded!==reply.callId) throw new Error('Conflicting provider operation');
            const startingAt={...job.startingAt};
            delete startingAt[style];
            const updated={...job,running:{...job.running,[style]:reply.callId},
                providerCalls:{...job.providerCalls,[operation]:reply.callId},startingAt};
            if (!await kv.compareSetMany?.([...ownerGuards,active,guard,{op:'cas',key,expected:job,value:updated}])) {
                await keepLateCall(key,job,operation,reply.callId);
                return 'stop';
            }
            job=updated;
            return 'recorded';
        };
        // This stage's own early start lost its reply: resolve it before starting anything new for it.
        if (!job.callId && !job.running?.[stage] && job.startingAt?.[stage]!==undefined) {
            const outcome=await startEarly(stage);
            if (outcome==='stop') return;
            if (outcome==='unknown') {
                if (job.unknownSince===undefined) {
                    await kv.compareSetMany?.([...ownerGuards,active,guard,{op:'cas',key,expected:job,value:{...job,unknownSince:Date.now()}}]);
                } else if (Date.now()-job.unknownSince>=unknownSubmissionGraceMs) {
                    await endModelJob(id,job.slug,'provider-outage',job);
                }
                return;
            }
        }
        // A style started ahead of its turn becomes this stage's call, exactly as if the walk had started it.
        const waiting=job.running?.[stage];
        if (waiting && !job.callId) {
            const running={...job.running};
            delete running[stage];
            const adopted={...job,callId:waiting,running};
            delete adopted.unknownSince;
            if (!await kv.compareSetMany?.([...ownerGuards,active,guard,{op:'cas',key,expected:job,value:adopted}])) return;
            job=adopted;
        }
        // Once this stage's call is known, start the job's other styles so they all render at once.
        // An early start that errors is skipped, so it can never hold up the stage being polled.
        if (job.callId) for (const style of jobStyles(job)) {
            if (style===stage || job.completed?.[style] || job.running?.[style]) continue;
            try { if (await startEarly(style)==='stop') return; }
            catch (error) { console.warn('[avatar-model] Unable to start a style early for job',id,style,safeLogValue(error)); }
        }
    }
    // A likeness ask has its own attempt numbers, so a re-ask never reuses a reserved key.
    const stageAttempt=stage==='recognize' ? recognitionAttemptOf(job) : job.attempt;
    const request:StageRequest = {stage, assetId:job.assetId, sourceSha256:job.sourceSha256,
        // A style started ahead of its turn did not know the movement revision; the result is checked below.
        masterSha256:job.masterSha256, attempt:stageAttempt, movement:isStyle(stage) && job.callId ? undefined : job.movement,
        completed:job.completed, callId:job.callId,
        ...((stage==='A' || stage==='finish') && job.combatWeapon ? {combatWeapon:job.combatWeapon} : {}),
        ...(stage==='recognize' ? {recognition:job.recognition,finishedCall:job.finishedCall,model:job.delivery} : {})};
    if (!job.callId) {
        const {descriptor,master}=await loadArtwork();
        request.descriptor=descriptor.toString('base64');
        if (stage==='paint' || stage==='recognize') request.portrait=(await read('portraits',job.sourceSha256)).toString('base64');
        else if (stage!=='finish') {
            request.sheet=(await read('sheets',master.fit.sheetSha256)).toString('base64');
            // A one-style job's A render paints whole figures from the portrait (workers/avatar-model/whole_figures.py).
            if (stage==='A' && oneStyle(job)) request.portrait=(await read('portraits',job.sourceSha256)).toString('base64');
        }
    }
    const result=await run(request);
    if (stage==='recognize' && result.callId && callIdPattern.test(result.callId) &&
        (!job.callId || result.callId===job.callId) && validRecognition(result.recognitionReceipt,job,false)) {
        const ended=await kv.get<DispatchJob>(key);
        if (ended?.assetId===job.assetId && ['cancelled','failed'].includes(ended.state)) {
            if (ended.erasedAt!==undefined) return; // Erased account records cannot regain portrait evidence.
            // A cancellation can win while the paid review is running. Retain both billing identities.
            if (!await kv.compareSetMany?.([{op:'cas',key,expected:ended,value:{...ended,
                providerCalls:{...ended.providerCalls,['recognize/'+stageAttempt]:result.callId},
                recognitionReceipt:result.recognitionReceipt}}])) throw new Error('Late recognition receipt could not be recorded');
            return;
        }
    }
    if (result.status==='unknown') {
        if (job.callId) throw new Error('Lost acknowledged call identity');
        if (job.unknownSince===undefined) {
            await kv.compareSetMany?.([...ownerGuards,active,guard,{op:'cas',key,expected:job,value:{...job,unknownSince:Date.now()}}]);
        } else if (Date.now()-job.unknownSince>=unknownSubmissionGraceMs) {
            await endModelJob(id,job.slug,'provider-outage',job);
        }
        return;
    }
    const missing = result.lostStyle ?? result.callId;
    const lost = result.status==='lost-style' ? styles.filter(style=>job.completed?.[style]===missing) : [];
    if (result.status==='lost-style') {
        const trustedCall=result.lostStyle ? (!job.callId || result.callId===job.callId) && result.callId!==missing : !job.callId;
        if (stage!=='finish' || !trustedCall || !result.callId || !callIdPattern.test(result.callId)
            || !missing || !callIdPattern.test(missing) || lost.length!==1)
            throw new Error('Invalid missing style receipt');
    }
    // Old workers could report a lost style before starting the assembly call.
    const reportedExistingStyle = result.status==='lost-style' && !result.lostStyle;
    if (!reportedExistingStyle) {
        if (!result.callId || !callIdPattern.test(result.callId) || (job.callId && job.callId!==result.callId))
            throw new Error('Invalid provider call receipt');
        const operation = stage+'/'+stageAttempt;
        const recorded = job.providerCalls?.[operation];
        if (recorded && recorded!==result.callId) throw new Error('Conflicting provider operation');
        // A style started ahead of its turn is already recorded under the attempt it started in.
        const startedEarlier=Object.entries(job.providerCalls??{})
            .some(([op,call])=>call===result.callId && op.startsWith(stage+'/'));
        if (!recorded && !startedEarlier) {
            const updated={...job,providerCalls:{...job.providerCalls,[operation]:result.callId}};
            if (!await kv.compareSetMany?.([{op:'cas',key,expected:job,value:updated}])) {
                await keepLateCall(key,job,operation,result.callId);
                return;
            }
            job=updated;
        }
    }
    if (result.status==='lost-style') {
        if (job.attempt>=MAX_ATTEMPTS) { await endModelJob(id,job.slug,'provider-outage',job); return; }
        const completed={...job.completed};
        delete completed[lost[0]];
        const retry={...retryJob(job,'expired-style'),completed};
        delete retry.unknownSince;
        await kv.compareSetMany?.([...ownerGuards,active,guard,{op:'cas',key,expected:job,value:retry}]);
        return;
    }
    // A refused sheet is a terminal art decision. Never pay to render the entire set again.
    if ((result.status==='invalid-art' && (stage==='paint' || stage==='finish' || (stage==='A' && oneStyle(job)))) ||
        (result.status==='complete' && (stage==='A' || stage==='finish') && result.combatWeapon!==job.combatWeapon) ||
        (stage==='paint' && result.status==='complete' && (!result.descriptor || !result.sheet))) {
        await endModelJob(id,job.slug,'output-validation',job);
        return;
    }
    let next:DispatchJob={...job,callId:result.callId};
    if (result.status==='pending' && result.callId===job.callId) return;
    // Styles started side by side cannot be told the first one's movement revision. One that
    // disagrees (a worker redeploy mid-job) is rendered again, bound to the job's revision.
    const staleStyle=result.status==='complete' && isStyle(stage) && !!job.movement && result.movement!==job.movement &&
        !!result.movement && /^[a-f0-9]{64}$/.test(result.movement);
    if (staleStyle) {
        if (job.attempt>=MAX_ATTEMPTS) { await endModelJob(id,job.slug,'provider-outage',job); return; }
        next=retryJob(job,'worker-failure');
    } else if (result.status==='complete') {
        if (stage==='paint') {
            const sheet=Buffer.from(result.sheet!,'base64'), descriptor=Buffer.from(result.descriptor!,'base64');
            try { validatePaintedFit(job.sourceSha256,job.kitVersion!,descriptor,sheet); }
            catch (error) {
                console.error('[avatar-model] Painted fit rejected for job',id,safeLogValue(error));
                await endModelJob(id,job.slug,'output-validation',job); return;
            }
            const digest=createHash('sha256').update(descriptor).digest('hex');
            if (job.checkedPainting && job.checkedPainting!==digest) {
                await endModelJob(id,job.slug,'output-validation',job); return;
            }
            if (!job.checkedPainting) {
                if (!await painting.moderate(sheet)) { await endModelJob(id,job.slug,'output-validation',job); return; }
                const checked={...job,checkedPainting:digest,callId:result.callId};
                delete checked.unknownSince;
                if (!await kv.compareSetMany?.([...ownerGuards,active,guard,{op:'cas',key,expected:job,value:checked}])) return;
                job=checked;
            }
            const master=await painting.store(descriptor,sheet,{owner:job.slug,accountId:job.accountId,
                jobId:id,referenceKey:job.privateRefKey,revision:job.revision});
            next={...job,originalMasterSha256:job.masterSha256,masterSha256:master,
                masterKey:'avatar-model/private/masters/'+master};
        } else if (stage==='recognize') {
            if (!validRecognition(result.recognitionReceipt,job,false)) {
                await endModelJob(id,job.slug,'output-validation',job); return;
            }
            next={...job,recognitionReceipt:result.recognitionReceipt};
            if (!result.recognitionReceipt.passed) {
                // A missed ask is asked again with a fresh column order, up to RECOGNITION_ASKS asks in all.
                const again=nextRecognitionAsk(job,result.callId,result.recognitionReceipt);
                if (again) {
                    console.warn('[avatar-model] Likeness ask for job',id,'did not pass ('+result.recognitionReceipt.correct+'/8);',
                        'asking again with a fresh lineup');
                    await kv.compareSetMany?.([...ownerGuards,active,guard,{op:'cas',key,expected:job,value:again}]);
                    return;
                }
                // Every ask missed. Keep the exact rejected verdict and its provider usage when returning the monthly slot.
                if (await kv.compareSetMany?.([...ownerGuards,active,guard,{op:'cas',key,expected:job,value:next}]))
                    await endModelJob(id,job.slug,'output-validation',next);
                return;
            }
        } else if (stage==='finish') {
            if (!isPlayerModel(result.model) || result.model.assetId!==job.assetId ||
                // No total size cap for a player model (owner, 2026-11-20); the worker limits each file.
                !Number.isSafeInteger(result.model.bytes) || result.model.bytes<=0 ||
                !Number.isSafeInteger(result.model.objects) || result.model.objects<=0) throw new Error('Invalid finished sprite receipt');
            next={...next,state:'validate',finishedCall:result.callId,delivery:result.model,
                ...(result.combatWeapon ? {verifiedWeapon:result.combatWeapon} : {})};
        } else {
            if (!result.movement || !/^[a-f0-9]{64}$/.test(result.movement) ||
                (job.movement && job.movement!==result.movement)) throw new Error('Invalid movement revision');
            next={...job,movement:result.movement,completed:{...job.completed,[stage]:result.callId}};
        }
        delete next.callId;
    } else if (result.status==='failed') {
        console.warn('[avatar-model] Worker step failed for job',id,stage+'/'+stageAttempt,workerFailureDetail(result));
        // A crashed painting is retried once (owner, 2026-11-25: a worker fault, not the portrait, must not cost a
        // player their model). A refused one comes back as invalid-art and ends above; the worker takes attempt 2 only.
        if (stage==='recognize') {
            // A crashed or refused likeness ask uses one of the job's asks; the model itself is finished.
            const again=nextRecognitionAsk(job,result.callId,undefined);
            if (!again) { await endModelJob(id,job.slug,'provider-outage',job); return; }
            next=again;
        } else if ((stage==='paint' && job.attempt>=PAINT_ATTEMPTS) || job.attempt>=MAX_ATTEMPTS) {
            await endModelJob(id,job.slug,'provider-outage',job); return;
        } else if (stage==='finish') {
            // Independent renders in a legacy three-style job can disagree on shared poses. Rebuild them
            // together once. A single painted style has no such conflict. Keep its paid artwork through
            // a failed encode and only replace it if the worker explicitly reports a lost style above.
            if (job.rebuiltStyles) { await endModelJob(id,job.slug,'provider-outage',job); return; }
            next={...retryJob(job,'worker-failure'),completed:oneStyle(job) ? job.completed : {},rebuiltStyles:true};
            delete next.running;
            delete next.startingAt;
        } else next=retryJob(job,'worker-failure');
    } else if (result.status!=='pending') throw new Error('Unknown worker state');
    delete next.unknownSince;
    if (validRecognition(next.recognitionReceipt,next)) {
        const dispatchKey=prefix+'dispatch', publishKey=prefix+'publish';
        const [dispatch,publish]=await Promise.all([kv.get<string[]>(dispatchKey),kv.get<string[]>(publishKey)]);
        if (!dispatch?.includes(id)) return;
        await kv.compareSetMany?.([...ownerGuards,active,guard,{op:'cas',key,expected:job,value:next},
            {op:'cas',key:dispatchKey,expected:dispatch,value:dispatch.filter(item=>item!==id)},
            {op:'cas',key:publishKey,expected:publish,value:[...(publish??[]),id]}]);
    } else {
        await kv.compareSetMany?.([...ownerGuards,active,guard,{op:'cas',key,expected:job,value:next}]);
    }
}

/** The validated revision is the publication decision. Replays complete the same asset. */
export async function publishSpriteJob(id:string, run=modalStage) {
    const key=prefix+'job:'+id;
    const initial=await kv.get<DispatchJob>(key);
    if (initial?.state!=='validate' || !initial.finishedCall || !initial.delivery) return;
    if (!validRecognition(initial.recognitionReceipt,initial) || initial.combatWeapon!==initial.verifiedWeapon ||
        (initial.combatWeapon!==undefined && !isModelWeapon(initial.combatWeapon))) {
        await endModelJob(id,initial.slug,'output-validation',initial); return;
    }
    // No provider billing occurs here. The worker can recover a completed upload from R2 alone.
    const ownerGuards=await modelOwnerProof(initial.slug,initial.accountId);
    if(!ownerGuards) return;
    let job=initial;
    const activeKey=prefix+'active:'+job.slug, slotKey=prefix+'slot:'+job.slug+':'+job.monthKey;
    const revisionKey=prefix+'revision:'+job.slug, assetKey=prefix+'asset:'+job.assetId;
    const [slot,revision]=await Promise.all([kv.get<{jobId:string;reservedAt:number}>(slotKey),kv.get<number>(revisionKey)]);
    if (slot?.jobId!==id || (revision??0)!==job.revision || await kv.get(activeKey)!==id) return;
    const guard={op:'assert' as const,key:revisionKey,expected:revision};
    if (!job.publishingAt) {
        // Paused, not ended: the paid output stays in validate and publishes once the switch is cleared.
        if (process.env.AVATAR_MODEL_KILL_SWITCH==='1') return;
        const decision={...job,publishingAt:Date.now()};
        if (!await kv.compareSetMany?.([...ownerGuards,guard,{op:'assert',key:activeKey,expected:id},{op:'assert',key:slotKey,expected:slot},
            {op:'assert',key:assetKey,expected:null},{op:'cas',key,expected:job,value:decision}])) return;
        job=decision;
    }
    const model=initial.delivery;
    const reply=await run({stage:'publish',attempt:job.attempt,assetId:job.assetId,masterSha256:job.masterSha256,
        sourceSha256:job.sourceSha256,callId:initial.finishedCall,model});
    if (reply.callId!==initial.finishedCall) throw new Error('Invalid publication call');
    if (reply.status==='failed') {
        console.warn('[avatar-model] Worker step failed for job',id,'publish/'+job.attempt,workerFailureDetail(reply));
        await endModelJob(id,job.slug,'provider-outage',job); return;
    }
    if (reply.status!=='complete' || !reply.model || reply.model.version!==model.version ||
        reply.model.assetId!==job.assetId || reply.model.bytes!==model.bytes || reply.model.objects!==model.objects)
        throw new Error('Unverified sprite publication');
    const missingItem = await withKvLock(prefix+'admit:'+job.slug,()=>withKvLock(prefix+'admit:budgets',async()=>{
        const queueKey=prefix+'publish', queue=await kv.get<string[]>(queueKey);
        if (!queue?.includes(id)) return;
        const now=Date.now();
        // The finished job settles its fixed cost in the same transaction, so its worst-case
        // reservation is free for the next player at once. A budget that cannot be settled keeps
        // the reservation on the job (for scripts/reconcile-avatar-cost.ts) and publishes anyway.
        let settled: Awaited<ReturnType<typeof fixedSettlementOps>> | undefined;
        try { settled=await fixedSettlementOps(job); }
        catch (error) { console.warn('[avatar-model] Fixed cost not settled for job',id,error instanceof Error ? error.message : ''); }
        const ended={...job,state:'ready',endedAt:now,
            ...(settled ? {reserved:[],settledCosts:settled.settledCosts} : {})};
        const slotCommit = {key:slotKey,expected:slot,value:{...slot,usedAt:now}};
        const ops: KvCasOp[] = [guard,...(settled?.ops??[]),{op:'delete',key:activeKey,expected:id},
            {op:'cas',key:assetKey,expected:null,value:{...model,owner:job.slug,jobId:id,status:'ready',
                ...(job.combatWeapon ? {combatWeapon:job.combatWeapon} : {}),
                accountId:job.accountId,privateRefKey:job.privateRefKey,
                sourceSha256:job.sourceSha256,masterSha256:job.masterSha256,readyAt:now}},
            {op:'cas',key,expected:job,value:ended},
            {op:'cas',key:queueKey,expected:queue,value:queue.filter(item=>item!==id)}];
        const weapon = job.combatWeapon;
        if (!weapon) {
            await kv.compareSetMany?.([...ownerGuards,{op:'cas',...slotCommit},...ops]);
            return;
        }
        // The save write, ownership, ready asset and monthly slot all commit
        // together. No debit on a failed render, cancelled job or lost race.
        const result = await mutatePlayerSave(job.slug, ({character,saveKey}) => {
            if (character.playerModelOwnerId!==job.accountId)
                return {ok:false,status:409,error:'owner-changed'};
            const next = spendMedallion(character,weapon);
            if (!next) return {ok:false,status:409,error:'missing-medallion'};
            return {ok:true,character:next,value:true,atomicProof:{...slotCommit,
                additionalOps:[...ownerGuards.filter(op=>op.key!==saveKey),...ops]},
                afterCommit:({_saveVersion})=>pushSaveVersion(job.slug,_saveVersion)};
        });
        return !result.ok && result.error==='missing-medallion';
    },{failClosed:true}),{failClosed:true});
    // The terminal handler takes the same locks. Release them before it runs.
    if (missingItem) await endModelJob(id,job.slug,'output-validation',job);
}

/** A job whose every pass has thrown for this long ends with a refund instead of retrying forever (owner, 2026-11-20).
 *  Six hours outlasts any provider blip; a slow but healthy job never throws, so it is never ended by this. */
export const STALL_MS = 6 * 60 * 60_000;
const stallKey = (id:string) => prefix+'stall:'+id;

/** A clean pass forgets any run of errors. Best effort, so silent: a row left behind is only re-read on the
 *  next error, and it expires on its own (7 days). */
export async function clearStall(id:string) {
    const since = await kv.get<number>(stallKey(id)).catch(() => null);
    if (since !== null) await kv.compareSetMany?.([{op:'delete',key:stallKey(id),expected:since}]).catch(() => false);
}

/** Record the start of a run of errors, and end the job once that run has lasted STALL_MS. */
export async function noteStall(id:string, now=Date.now(), end=endModelJob) {
    try {
        const since = await kv.get<number>(stallKey(id));
        if (since === null || !Number.isSafeInteger(since)) {
            await kv.compareSetMany?.([{op:'cas',key:stallKey(id),expected:since,value:now,ex:7*86400}]);
            return;
        }
        if (now - since < STALL_MS) return;
        const job = await kv.get<DispatchJob>(prefix+'job:'+id);
        if (job?.slug && await end(id, job.slug, 'provider-outage') !== 'conflict') await clearStall(id);
    } catch (error) { console.warn('[avatar-model] Unable to record a stalled job', id, safeLogValue(error)); }
}

export async function tickSpriteDispatch() {
    if (process.env.AVATAR_MODEL_DISPATCH_ENABLED!=='1' || !process.env.AVATAR_MODEL_MODAL_PYTHON ||
        !process.env.AVATAR_MODEL_MODAL_ENVIRONMENT) return;
    await withScheduledJobLease('avatar-model-dispatch', async () => {
        // Finish the portrait checks of players who closed the window first, so a model they start
        // joins this pass's queue.
        await tickPortraitChecks().catch(error => console.warn('[avatar-model] Portrait checks unavailable', safeLogValue(error)));
        const jobs=await kv.get<string[]>(prefix+'dispatch');
        const config=JSON.parse(process.env.AVATAR_MODEL_RESERVATIONS_JSON??'{}') as AdmissionPolicy;
        const policy={...config,enabled:process.env.AVATAR_MODEL_CREATION_ENABLED==='1' &&
            process.env.AVATAR_MODEL_KILL_SWITCH!=='1'};
        for (const id of jobs??[]) {
            // A render-stage tick can make three worker calls (two early starts and the poll), each up to 120 s.
            try { if ((await withScheduledJobLease('avatar-model-job:'+id,()=>advanceSpriteJob(id,policy),{ttlSec:420})).acquired) await clearStall(id); }
            catch (error) { console.warn('[avatar-model] Unable to advance private job',id,safeLogValue(error)); await noteStall(id); }
        }
        for (const id of await kv.get<string[]>(prefix+'publish')??[]) {
            try { if ((await withScheduledJobLease('avatar-model-publish:'+id,()=>publishSpriteJob(id),{ttlSec:900})).acquired) await clearStall(id); }
            catch (error) { console.warn('[avatar-model] Unable to verify sprite publication',id,safeLogValue(error)); await noteStall(id); }
        }
        // Every write inside also proves this outer lease is live, so it must outlast the inner ones
        // (420 s per job, 900 s per publication). The lease is released as soon as the tick ends.
    },{ttlSec:900});
}
