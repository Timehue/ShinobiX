import {expect,type Page} from '@playwright/test';

export type Arrivals={
    /** Every step of the curtain, oldest first. `up` means it is gone. */
    curtain:{step:string;kind:string;at:number}[];
    /** Every hanging board, with whether a tap on it reaches what is behind. */
    signs:{name:string;region:string;through:boolean}[];
    /** Frames with neither the road, a fight nor a full cover. */
    bare:number;
    /** Where the curtain was when the road was taken away. */
    leftUnder:string[];
    /** What a key or a tap did while the ink was coming in. True for each one that was stopped. */
    stopped:boolean[];
    /** Whether the landed ink filled the view without a gap. */
    solid:boolean[];
};
declare global{ interface Window{ arrivals:Arrivals } }

/** Keeps a record of the curtain and the boards, which come and go too fast to catch from outside. Call it before goto. */
export async function watchArrivals(page:Page){
    await page.addInitScript(()=>{
        const seen:Arrivals=window.arrivals={curtain:[],signs:[],bare:0,leftUnder:[],stopped:[],solid:[]};
        let last='up',onRoad=false,sign:Element|null=null;
        const look=()=>{
            const cloth=document.querySelector<HTMLElement>('.journey-curtain'),step=cloth?.dataset.step??'up',kind=cloth?.dataset.kind??'';
            if(step!==last){
                last=step;
                seen.curtain.push({step,kind,at:performance.now()});
                if(kind==='ink'&&step==='covering'){
                    // Impatient presses: a key, a tap, and the controller's A button when one is fitted.
                    const target=document.activeElement??document.body;
                    for(const key of ['Enter','e','Escape'])
                        seen.stopped.push(!target.dispatchEvent(new KeyboardEvent('keydown',{key,code:key,bubbles:true,cancelable:true})));
                    seen.stopped.push(!target.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true})));
                    window.dispatchEvent(new CustomEvent('journey-test-button',{detail:0}));
                }
                if(kind==='ink'&&step==='covered'){
                    const box=cloth!.getBoundingClientRect(),style=getComputedStyle(cloth!);
                    seen.solid.push(box.left<=0&&box.top<=0&&box.right>=innerWidth&&box.bottom>=innerHeight
                        &&style.display!=='none'&&style.backgroundColor==='rgb(11, 11, 12)');
                }
            }
            const road=!!document.querySelector('.journey-field > canvas');
            if(onRoad&&!road)seen.leftUnder.push(step);
            onRoad=road;
            const board=document.querySelector('.pact-sign[data-board]');
            if(board&&board!==sign){
                const box=board.getBoundingClientRect(),under=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);
                seen.signs.push({name:board.querySelector('strong')?.textContent??'',region:board.querySelector('small')?.textContent??'',
                    through:!!under&&!board.contains(under)});
            }
            sign=board;
        };
        new MutationObserver(look).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['data-step','data-board']});
        let begun=false;
        const frame=()=>{
            const road=!!document.querySelector('.journey-field > canvas');
            begun||=road;
            const fight=!!document.querySelector('.showdown-takeover, .pact-wild-arrival, .wild-binding-intro');
            if(begun&&!road&&!fight&&document.querySelector<HTMLElement>('.journey-curtain')?.dataset.step!=='covered')seen.bare++;
            requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
    });
}
export const arrivals=(page:Page)=>page.evaluate(()=>window.arrivals);
export const curtainSteps=async(page:Page)=>(await arrivals(page)).curtain.map(row=>(row.kind+' '+row.step).replace(/^\w* up$/,'up'));

/** The painting is fetched with the first press on the road. Until it is there, the ink is a plain fade. */
export async function warmInk(page:Page){
    await page.keyboard.press('Control');
    await expect.poll(()=>page.locator('.journey-curtain img').evaluate((image:HTMLImageElement)=>image.complete&&image.naturalWidth>0)).toBe(true);
}
/** One step, by the pad on the screen or by the arrow keys. */
export async function takeStep(page:Page,direction:string,touch=false){
    const way=direction.toLowerCase();
    if(touch)await page.getByRole('button',{name:'Walk '+way,exact:true}).tap();
    else await page.locator('.journey-field > canvas').press('Arrow'+way[0].toUpperCase()+way.slice(1));
}
/** Draw the fight with painted sprites, which need no WebGL. Call it before goto. */
export const paintedFights=(page:Page)=>page.addInitScript(()=>localStorage.setItem('firstPact.sprites','on'));
export const PAD={up:12,down:13,left:14,right:15} as const;
