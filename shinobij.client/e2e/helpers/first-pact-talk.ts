import {expect,type Locator,type Page} from '@playwright/test';

export const talkBox=(page:Page)=>page.locator('dialog[open] .pact-say');
export const talkChoices=(page:Page)=>talkBox(page).getByRole('group',{name:'Your answer'}).getByRole('button');
/** The map's own button. A trainer watching from a lane has a different label. */
export const interactButton=(page:Page)=>page.getByRole('button',{name:/^(Face .+|(.+ )?Interact) E$/});

/** Presses are ignored until the page has settled, so wait for the marker or for answers that can be taken. */
export async function settledPage(page:Page):Promise<Locator>{
    const box=talkBox(page);
    await expect(box.locator('.pact-say-next, .pact-say-choices:not([data-held])').first()).toBeVisible();
    return box.locator('.pact-say-text');
}

/** Reads the open talk to its end and returns everything that was said.
 * It never presses the closing press, which can start a fight. */
export async function hearOut(page:Page):Promise<string>{
    const heard:string[]=[];
    for(let turn=0;turn<30;turn++){
        const text=await settledPage(page),words=text.locator('.pact-say-words');
        const said=await words.textContent()??'';
        heard.push(said);
        if(await text.getAttribute('data-last-page')==='true')return heard.join(' ').replace(/\s+/g,' ').trim();
        await text.press('Enter');
        await expect.poll(()=>words.textContent()).not.toBe(said);
    }
    throw Error('The talk never reached its last page: '+heard.at(-1));
}

/** Read an open talk with one key, its closing press included. For a talk that ends without a question. */
export async function keyThrough(page:Page,key:string){
    for(let turn=0;turn<30;turn++){
        const text=await settledPage(page),words=text.locator('.pact-say-words');
        const said=await words.textContent(),last=await text.getAttribute('data-last-page')==='true';
        if(last)await expect(talkChoices(page)).toHaveCount(0);
        await page.keyboard.press(key);
        if(last)return;
        await expect.poll(()=>words.textContent()).not.toBe(said);
    }
    throw Error('The talk never reached its last page');
}

/** Read to the answers with taps, keys or a controller. No press is made once they are there. */
export async function pressToAnswers(page:Page,press:()=>Promise<unknown>){
    for(let turn=0;turn<30;turn++){
        const text=await settledPage(page),words=text.locator('.pact-say-words');
        if(await talkChoices(page).count())return;
        const said=await words.textContent();
        await press();
        await expect.poll(async()=>await words.textContent()!==said||await talkChoices(page).count()>0).toBe(true);
    }
    throw Error('The talk never reached its answers');
}

/** Hear the talk out, then give this answer. Returns what was said. */
export async function answer(page:Page,label:string|RegExp):Promise<string>{
    const said=await hearOut(page);
    await talkChoices(page).filter({hasText:label}).click();
    return said;
}

/** Give an answer that is answered in the same box, and return the reply. */
export async function ask(page:Page,label:string|RegExp):Promise<string>{
    await answer(page,label);
    await expect(talkChoices(page).filter({hasText:label})).toHaveCount(0);
    return hearOut(page);
}

/** Hear a talk that ends without a question, and make its closing press. */
export async function finishTalk(page:Page):Promise<string>{
    const said=await hearOut(page);
    await expect(talkChoices(page)).toHaveCount(0);
    await talkBox(page).locator('.pact-say-text').press('Enter');
    return said;
}

/** The entrance card over a new fight. Returns the names and lines on it, then moves on to the orders. */
export async function giveOrders(page:Page,key='Enter'):Promise<string>{
    const card=page.getByRole('region',{name:'Opponent entrance'});
    // The card also leaves on its own. On a slow machine it can go before a second look or the press,
    // so its words are read in the same moment it is first seen.
    const said=await (await page.waitForFunction(()=>{
        const shown=document.querySelector<HTMLElement>('section[aria-label="Opponent entrance"]');
        return shown?.checkVisibility()&&shown.innerText.trim();
    },undefined,{timeout:60_000})).jsonValue() as string;
    await card.getByRole('button',{name:'Give orders'}).press(key,{timeout:5_000}).catch(async error=>{
        if(await card.count())throw error;
    });
    await expect(card).toHaveCount(0,{timeout:20_000});
    return said;
}

/** Interact, hear the trainer, and stop at the team sheet. Returns the opening line. */
export async function faceTrainer(page:Page):Promise<string>{
    await interactButton(page).click();
    const said=await finishTalk(page);
    await expect(page.getByRole('dialog',{name:'Formation',exact:true})).toBeVisible();
    return said;
}
