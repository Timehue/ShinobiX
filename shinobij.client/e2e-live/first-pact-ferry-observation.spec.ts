import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {expect} from '@playwright/test';
import {test} from './helpers/reconnecting-request';
import {prepareAtTower} from './helpers/first-pact-traveler';
import {observeFerryWalk} from './helpers/ferry-observation';

const roster=process.env.FIRST_PACT_FERRY_ROSTER;
test.use({contextOptions:{reducedMotion:process.env.FIRST_PACT_FERRY_MOTION==='full'?'no-preference':'reduce'}});

test('a first-time player takes the ferry without directions',async({page,request,context,headless},info)=>{
    test.skip(!roster,'Moderator-operated ferry playtest');
    if(roster!=='loans'&&roster!=='mixed'&&roster!=='owned')throw new Error('Choose loans, mixed or owned.');
    if(headless)throw new Error('A participant needs the visible game window. Launch with --headed.');
    test.setTimeout(90*60_000);
    const owned=roster==='loans'?0:roster==='mixed'?2:4;
    await prepareAtTower(page,request,context,{owned});
    const root=path.resolve(__dirname,'../../.ci-evidence/first-pact-ferry-observations');
    await mkdir(root,{recursive:true});
    const directory=await mkdtemp(path.join(root,'ferry-'));
    const timeline=path.join(directory,'route.jsonl');
    await writeFile(path.join(directory,'observation.md'),[
        '# Floodbell observation','',`Roster offered: ${roster}. Browser profile: ${info.project.name}.`,
        `Reduced motion: ${await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches)}.`,'',
        'Device, browser, sound, motion and input used:',
        'First hesitation or wrong turn (time, tile, what the player was looking at):',
        'Time from regaining control after restoration to finding the ferry:',
        'Help requested or given:',
        'Why did Eda keep ringing? Record the player’s words:',
        'What did you change, or choose to keep, in the fight? Record their words:',
        'Observer’s first change to test, if needed:','',
    ].join('\n'));
    const stop=observeFerryWalk(page,timeline);
    console.log('Moderator records this session in '+directory);
    let crossed=false;
    try{
        // Wait for the real crossing and the last page of the ferry scene. A refresh can also
        // supply the settled state if a successful page response never reached this browser.
        await page.waitForResponse(async response=>{
            if(new URL(response.url()).pathname!=='/api/first-pact/state'||!response.ok())return false;
            const action=response.request().postDataJSON()?.action;
            if(!['journey-page','journey-state'].includes(action))return false;
            const body=await response.json().catch(()=>null);
            const journey=body?.progress?.journey;
            return journey?.position?.area==='lanternwood-road'&&!journey.scene&&journey.cleared.includes('floodbell-keeper');
        },{timeout:0});
        await expect(page.getByRole('heading',{name:'Lamp Walk',exact:true})).toBeVisible();
        crossed=true;
    }finally{await stop(crossed);}
});
