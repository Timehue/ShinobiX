import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import sharp from 'sharp';
import { modelCreationFixture } from './_creation-config.fixture.js';
import { MODEL_MEDALLIONS, type ModelWeapon } from '../../shared/model-medallions.js';
import { heldUnits } from '../../shared/stacked-materials.js';

Object.assign(process.env, modelCreationFixture, {
    NODE_ENV: 'test', SHINOBIX_QA_MEMORY_KV: '1', SESSION_SECRET: 'local-model-medallion-test-secret',
    ENABLE_SECTOR_MODEL_DISPLAY: '1',
});

const hash = (value: Buffer) => createHash('sha256').update(value).digest('hex');
const prefix = 'avatar-model:';
type Backpack = { inventory?: string[]; itemStacks?: { itemId: string; count: number }[] };

async function publicRequest(owner: string, route: 'status' | 'models' | 'equip', id: string,
    body?: Record<string, unknown>, expected = 200) {
    const { issuePlayerToken } = await import('../_auth.js');
    const api = route === 'models' ? await import('./models.js') :
        route === 'equip' ? await import('./equip.js') : await import('./jobs/[id].js');
    const handler = api.default as unknown as (req: never, res: never) => Promise<unknown>;
    let status = 0;
    let received: Record<string, unknown> = {};
    const res = { setHeader() {}, status(code: number) { status = code; return res; },
        json(data: Record<string, unknown>) { received = data; } };
    const query = route === 'models' ? {recent:id} : route === 'equip' ? {snapshot:'1'} : {id};
    await handler({method:route === 'equip' ? 'POST' : 'GET',query,body,
        headers:{'x-player-token':issuePlayerToken(owner)}} as never,res as never);
    assert.equal(status,expected);
    return received;
}

const publicStatus = (owner: string, id: string) => publicRequest(owner,'status',id);

async function portrait(owner: string, weapon: ModelWeapon, backpack: Backpack, supportsWeapons = true) {
    const { kv } = await import('../_storage.js');
    const { perImageKey } = await import('../images.js');
    const { checkPlayerPortrait } = await import('./read.js');
    const { admitModelJob, issueModelRead, modelCreationPolicy } = await import('./_admission.js');
    const source = await sharp({ create: {width:32,height:32,channels:3,background:'#889'} }).png().toBuffer();
    const sheet = Buffer.from('movement-layout');
    const descriptor = Buffer.from(JSON.stringify({templateSha256:'d'.repeat(64),
        fit:{style:'hooded-jacket',sourceSha256:hash(source),sheetSha256:hash(sheet)}}));
    const policy = modelCreationPolicy();
    const saveKey = 'save:' + owner;
    const saved = async () => (await kv.get<{character:Backpack; _saveVersion:number}>(saveKey))!;
    await kv.set(saveKey,{character:{name:owner,patreon:{active:true,source:'promo',tier:'supporter'},...backpack}});
    await kv.set(perImageKey('avatar:'+owner),'data:image/png;base64,' + source.toString('base64'));
    let reads = 0;
    const ports = {
        moderate: async () => hash(source),
        read: async () => ++reads === 1 ? {status:'pending' as const} : {
            status:'accepted' as const, ...(supportsWeapons ? {combatWeapons:true as const} : {}), pipelineVersion:'e'.repeat(64),
            descriptor:descriptor.toString('base64'), sheet:sheet.toString('base64'),
            receipt:{declined:null,sourceSha256:hash(source),style:'hooded-jacket',
                fittedMasterSha256:hash(descriptor),sheetSha256:hash(sheet)},
        },
        seal: issueModelRead,
    };
    const check = () => checkPlayerPortrait(owner,ports,{combatWeapon:weapon});
    const admit = async () => {
        assert.deepEqual(await check(),{state:'pending'});
        assert.deepEqual(await checkPlayerPortrait(owner,ports),{error:'choice-locked'});
        const approved = await checkPlayerPortrait(owner,ports,{resumeOnly:true});
        assert.ok(approved.readToken);
        const start = () => admitModelJob(owner,approved.readToken!,approved.readToken!,policy);
        return start;
    };
    return {kv,saveKey,saved,check,admit,policy,descriptor,source,sheet,reads:()=>reads,
        unarmed:()=>checkPlayerPortrait(owner,ports), resume:()=>checkPlayerPortrait(owner,ports,{resumeOnly:true})};
}

test('an older worker cannot spend a medallion or silently substitute an unarmed model', async () => {
    const fixture = await portrait('olderworker','sword',{inventory:['sword-medallion']},false);
    assert.deepEqual(await fixture.check(),{state:'pending'});
    assert.deepEqual(await fixture.resume(),{error:'weapon-unavailable'});
    assert.deepEqual(await fixture.resume(),{error:'expired'});
    assert.equal(fixture.reads(),2);
    assert.equal((await fixture.kv.keys(prefix+'slot:olderworker:*')).length,0);
    const retry = await fixture.unarmed();
    assert.ok(retry.readToken);
    assert.equal(heldUnits((await fixture.saved()).character,'sword-medallion'),1);
});

test('the server rejects an unowned weapon before sending the portrait and rechecks before admission', async () => {
    const fixture = await portrait('medallioncheck','spear',{inventory:['sword-medallion']});
    const {kv,saveKey,saved} = fixture;
    assert.deepEqual(await fixture.check(),{error:'medallion'});
    assert.equal(fixture.reads(),0);
    const original = await saved();
    await kv.set(saveKey,{...original,character:{...original.character,inventory:['spear-medallion']}});
    const start = await fixture.admit();
    await kv.set(saveKey,original);
    assert.deepEqual(await start(),{error:'medallion'});
    assert.equal((await kv.keys(prefix+'slot:medallioncheck:*')).length,0);
});

for (const [weapon,outcome] of [
    ['sword','success'], ['axe','worker-refusal'], ['spear','publish-failure'],
    ['axe','wrong-weapon'], ['spear','cancelled'], ['spear','success'], ['axe','success'], ['sword','missing-item'],
    ['staff','success'], ['daggers','success'], ['fan','success'],
] as const) test(`${weapon} medallion and new model settle together on ${outcome}`, async () => {
    const owner = 'arm' + weapon + outcome.replace('-','');
    const itemId = MODEL_MEDALLIONS[weapon].id;
    const amount = weapon === 'axe' ? 1 : 2;
    const fixture = await portrait(owner,weapon,weapon === 'sword'
        ? {inventory:[itemId,'dungeon-key',itemId]} : {itemStacks:[{itemId,count:amount}],inventory:['dungeon-key']});
    const {kv,saved,policy,descriptor,source,sheet} = fixture;
    const {advanceSpriteJob,publishSpriteJob} = await import('./_dispatch.js');
    const {endModelJob} = await import('./_settlement.js');
    const admit = await fixture.admit();
    const job = await admit();
    assert.ok('jobId' in job);
    const id = job.jobId;
    assert.equal((await publicStatus(owner,id)).combatWeapon,weapon);
    const pending = await publicRequest(owner,'models',id);
    assert.equal((pending.pending as {combatWeapon:string}).combatWeapon,weapon);
    assert.equal(pending.recentAssetId,undefined);
    assert.deepEqual(pending.models,[]);
    const initial = await saved();
    assert.equal(heldUnits(initial.character,itemId),amount);
    const details = async () => (await kv.get<{assetId:string;combatWeapon:string;state:string}>(prefix+'job:'+id))!;
    assert.equal((await details()).combatWeapon,weapon);
    if (outcome==='cancelled') {
        assert.equal(await endModelJob(id,owner,'player-cancelled'),'cancelled');
        assert.equal((await publicStatus(owner,id)).combatWeapon,weapon);
        assert.deepEqual(await saved(),initial);
        assert.deepEqual(await fixture.resume(),{error:'quota'}); // Existing monthly cancellation rule.
        return;
    }
    const version = 'a'.repeat(64);
    for (let i=0;i<8;i++) await advanceSpriteJob(id,policy,async request=>{
        const {stage,assetId,recognition} = request;
        const callId='fc-'+stage;
        assert.equal(request.combatWeapon,stage==='recognize'?undefined:weapon);
        if (!request.callId) return {status:'pending',callId};
        if (outcome==='worker-refusal') return {status:'invalid-art',callId};
        if (stage==='recognize') return {status:'complete',callId,recognitionReceipt:{
            version:1,challengeSha256:'1'.repeat(64),replySha256:'2'.repeat(64),correct:8,rounds:8,passed:true,
            target:{assetId,version,sourceSha256:hash(source)},model:recognition!.model,
            responseId:'resp_local_fixture',usage:{input_tokens:100,output_tokens:10,total_tokens:110},
            masterSha256:hash(descriptor),poolSha256:recognition!.poolSha256,nonce:recognition!.nonce}};
        if (stage==='finish') return {status:'complete',callId,model:{assetId,version,bytes:5000,objects:20},
            combatWeapon:outcome==='wrong-weapon'?'sword':weapon};
        return {status:'complete',callId,movement:'b'.repeat(64),combatWeapon:weapon};
    },async kind=>kind==='masters'?descriptor:kind==='portraits'?source:sheet);
    assert.deepEqual(await saved(),initial);
    const assetKey=prefix+'asset:'+(await details()).assetId;
    if (outcome==='missing-item') {
        const changed = {...initial,character:{...initial.character,inventory:['axe-medallion']}};
        await kv.set(fixture.saveKey,changed);
        await publishSpriteJob(id,async request=>({status:'complete',callId:request.callId!,model:request.model}));
        assert.equal((await details()).state,'failed');
        assert.equal(await kv.get(assetKey),null);
        assert.deepEqual(await saved(),changed);
        return;
    }
    if (outcome==='success') {
        await assert.rejects(publishSpriteJob(id,async()=>{ throw new Error('interrupted'); }),/interrupted/);
        assert.deepEqual(await saved(),initial);
        if (weapon==='sword') {
            // A retry completes while the previous response is still on its way back.
            await publishSpriteJob(id,async first=>{
                await publishSpriteJob(id,async retry=>{
                    assert.equal(retry.callId,first.callId);
                    return {status:'complete',callId:retry.callId!,model:retry.model};
                });
                return {status:'complete',callId:first.callId!,model:first.model};
            });
        }
    }
    for (let i=0;i<2;i++) await publishSpriteJob(id,async request=>({
        status:outcome==='publish-failure'?'failed':'complete',callId:request.callId!,model:request.model,
    }));
    const result = await saved();
    const status = await publicStatus(owner,id);
    assert.equal(status.combatWeapon,weapon);
    assert.equal('privateRefKey' in status,false);
    if (outcome!=='success') {
        assert.equal((await details()).state,'failed');
        assert.equal(await kv.get(assetKey),null);
        assert.deepEqual(result,initial);
        if (outcome==='publish-failure') {
            assert.deepEqual(await fixture.resume(),{error:'expired'});
            assert.ok((await fixture.unarmed()).readToken);
        }
        return;
    }
    assert.equal((await details()).state,'ready');
    assert.deepEqual(status.model,{assetId:(await details()).assetId,version});
    assert.equal((await kv.get<{combatWeapon:ModelWeapon}>(assetKey))?.combatWeapon,weapon);
    assert.equal(heldUnits(result.character,itemId),amount-1);
    assert.equal(heldUnits(result.character,'dungeon-key'),1);
    assert.equal(result._saveVersion,initial._saveVersion+1);
    assert.deepEqual(await admit(),job);
    assert.deepEqual(await saved(),result);
    const assetId = (await details()).assetId;
    const library = await publicRequest(owner,'models',id);
    assert.equal(library.recentAssetId,assetId);
    assert.deepEqual(library.models,[{assetId,version,month:status.month,combatWeapon:weapon}]);
    assert.equal(library.creationAvailable,undefined);
    const other = weapon === 'spear' ? 'sword' : 'spear';
    await publicRequest(owner,'equip',id,{assetId,combatWeapon:other},400);
    assert.deepEqual(await saved(),result);
    const equipped = await publicRequest(owner,'equip',id,{assetId});
    assert.deepEqual(equipped.playerModel,status.model);
    assert.equal(heldUnits(equipped.character as Backpack,itemId),amount-1);
    const reloaded = await saved();
    assert.deepEqual(reloaded.character,equipped.character);
    await publicRequest(owner,'equip',id,{assetId});
    assert.deepEqual(await saved(),reloaded);
    assert.deepEqual((await publicRequest(owner,'models',id)).models,library.models);
    assert.equal((await publicRequest(owner,'models','other-request')).recentAssetId,undefined);
});
