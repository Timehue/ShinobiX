import {expect,test} from '@playwright/test';
import {createFirstPactProgress} from '../../shared/first-pact-contract';
import {JOURNEY_ROADS,newJourney} from '../../shared/first-pact-journey';
import {GROVE_AREA} from '../../shared/first-pact-grove';
import {answer,hearOut,talkChoices} from './helpers/first-pact-talk';
import {installUiAuditRuntime,uiAuditSave} from './helpers/ui-audit-runtime';

test('the keeper admits the winner and the daily visitor can be approached from the clearing',async({page,isMobile},info)=>{
    const save=uiAuditSave();
    save.character={...save.character,level:50};
    await installUiAuditRuntime(page,save);
    await page.addInitScript(()=>localStorage.setItem('lastScreen.v1','firstPact'));
    const progress=createFirstPactProgress();
    const j=progress.journey=newJourney();
    j.scene=null;
    j.position={area:'tournament',x:111,y:48};
    j.party=['owned:test-fox'];
    j.cleared=JOURNEY_ROADS.map(road=>`${road.id}-keeper`);
    await page.route('**/api/first-pact/state',async r=>{
        const body=r.request().postDataJSON();
        if(body.action==='journey-interact'&&j.finalists&&body.site==='to-'+GROVE_AREA){
            j.position={area:GROVE_AREA,x:19,y:11};
            j.groveVisitor={day:'2026-11-27',template:'mythic-3'};
        }
        await r.fulfill({json:{progress,journeyChoices:[]}});
    });
    const interact=()=>isMobile?page.getByRole('button',{name:/Interact/}).tap():page.locator('.journey-field > canvas').press('e');
    await page.goto('/');
    await expect(page.getByRole('heading',{name:'Tournament City',exact:true})).toBeVisible();
    await interact();
    expect(await hearOut(page)).toContain('beaten the Avatar');
    await expect(talkChoices(page).filter({hasText:'Enter Cedar House'})).toHaveCount(0);
    j.finalists=[...j.party];
    await page.reload();
    await expect(page.getByRole('heading',{name:'Tournament City',exact:true})).toBeVisible();
    await interact();
    await answer(page,'Enter Cedar House');
    await expect(page.getByRole('heading',{name:'Cedar House',exact:true})).toBeVisible();
    await expect.poll(()=>page.evaluate(()=>performance.getEntriesByType('resource').some(e=>e.name.includes('/wild-mythic-3.webp')))).toBe(true);
    await page.screenshot({path:info.outputPath('cedar-house.png')});
    await interact();
    expect(await hearOut(page)).toContain('The Solar Stag is resting in the moss');
    await expect(talkChoices(page).first()).toHaveText('Approach Solar Stag');
    j.groveVisitor.token='spent';
    await page.reload();
    await expect(page.getByRole('heading',{name:'Cedar House',exact:true})).toBeVisible();
    await interact();
    expect(await hearOut(page)).toContain('Another pet comes to this clearing at midnight UTC.');
    await expect(talkChoices(page).filter({hasText:'Approach'})).toHaveCount(0);
});
