import {expect,type APIRequestContext,type BrowserContext,type Page} from '@playwright/test';
import {createOwnedPet} from '../../../api/pet/_owned-pet';
import {gainServerPetXp} from '../../../api/pet/_progress';
import {uiAuditSave} from '../../e2e/helpers/ui-audit-runtime';
import {LATEST_PATCH_NOTE} from '../../src/data/patch-notes';
import {uniquePlayerName} from './player-names';

export async function prepareAtTower(page:Page,request:APIRequestContext,context:BrowserContext,{veteran=false,starter='starter-one',owned=0}:{veteran?:boolean;starter?:'starter-one'|'starter-two';owned?:0|1|2|3|4}={}){
    const name=uniquePlayerName(stamp=>'pact'+stamp);
    const registered=await request.post('/api/player-auth',{data:{action:'register',name,password:'CrossingTest!123456'}});
    expect(registered.status(),await registered.text()).toBe(200);
    const token=String((await registered.json()).token),headers={'x-player-token':token,'x-player-name':name};
    const save=uiAuditSave();
    const pets=Array.from({length:owned},(_,i)=>{
        const pet=createOwnedPet(['rare-24','rare-10','rare-33','rare-35'][i],{origin:'wild',instanceId:name+'-pet-'+i});
        const level=(i+1)*12;
        return gainServerPetXp(pet,50*level*(level-1));
    });
    // The live fight resolves equipped techniques against the server catalog.
    const jutsuId='ashen-eyes-blood-gaze';
    save.character={...save.character,name,level:50,pets,starterWorldModel:starter,
        equippedJutsuIds:[jutsuId],jutsuMastery:[{jutsuId,level:10,xp:0}],
        ...(veteran?{serverTitles:['Pactbound']}: {})};
    const seeded=await request.post('/api/save/'+name+'?signal=1',{headers:{'x-admin-password':'live-express-e2e-admin'},data:save});
    expect(seeded.status(),await seeded.text()).toBe(200);
    await request.post('/api/save/'+name+'?ack=1',{headers});
    const canonical=await (await request.get('/api/save/'+name,{headers})).json();
    await context.addInitScript(({name,token,canonical,patch})=>{
        localStorage.setItem('ninjav-admin-build-v1',JSON.stringify({currentAccountName:name}));
        localStorage.setItem('ninjav-player-accounts-v1',JSON.stringify({[name]:{token}}));
        localStorage.setItem('shinobix:activePlayerPersist',name);localStorage.setItem('shinobix:activeTokenPersist',token);
        localStorage.setItem('ninjav-save-preview-v1:'+name.toLowerCase(),JSON.stringify(canonical));
        localStorage.setItem('shinobix:storage-notice-ack','1');localStorage.setItem('patchNotes.lastSeenVersion.v1',patch);
        localStorage.setItem('dailyBriefing.seen.v1',new Date().toISOString().slice(0,10));
        if(!sessionStorage.getItem('pact-qa-entry')){localStorage.setItem('lastScreen.v1','centralHub');sessionStorage.setItem('pact-qa-entry','1');}
    },{name,token,canonical,patch:LATEST_PATCH_NOTE?.version??''});
    const state=async()=>(await (await request.post('/api/first-pact/state',{headers,data:{action:'journey-state',playerName:name}})).json()).progress.journey;
    await page.goto('/#/centralHub',{waitUntil:'domcontentloaded'});
    await page.locator('.central-card').filter({hasText:'Celestial Tower'}).click({timeout:45_000});
    await expect(page.getByRole('button',{name:/The First Pact/})).toBeVisible();
    return {state,name,headers};
}
