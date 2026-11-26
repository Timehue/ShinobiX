import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import sharp from 'sharp';
import {chromium} from '../shinobij.client/node_modules/playwright/index.mjs';
import scenery from '../shared/first-pact-scenery.json' with {type:'json'};

const out='shinobij.client/src/assets/first-pact/journey';
const timber=(await readFile(join(out,'field-ground.webp'))).toString('base64');
const areaName=process.argv[2]??'saltwake-road';
if(!['saltwake-road','salt-pans','ropewalk'].includes(areaName))throw Error('Choose a mapped coastal landing.');
const result=await build({stdin:{contents:`
import {paintCoastalLandings} from './scripts/chain-coast-decks';
import {journeyArea} from './shared/first-pact-journey-world';
globalThis.drawLanding=async([woodURL,x,y,width,height,areaName])=>{
    const wood=new Image();wood.src=woodURL;await wood.decode();
    const canvas=document.createElement('canvas');
    canvas.width=width*64;canvas.height=height*64;
    paintCoastalLandings(canvas,wood,journeyArea(areaName),false,x,y,64);
    return canvas.toDataURL('image/png').split(',')[1];
};`,resolveDir:process.cwd()},bundle:true,write:false,platform:'browser',format:'iife'});
const browser=await chromium.launch();
try{
    const page=await browser.newPage();await page.addScriptTag({content:result.outputFiles[0].text});
    for(const piece of scenery[areaName].groundPieces){
        const [name,x,y,width,height]=piece as [string,number,number,number,number];
        const png=await page.evaluate('drawLanding('+JSON.stringify(['data:image/webp;base64,'+timber,x,y,width,height,areaName])+')');
        await sharp(Buffer.from(png,'base64')).resize(width*64,Math.round(height*64*.77),{fit:'fill'}).webp({quality:79,alphaQuality:94}).toFile(join(out,name+'.webp'));
    }
}finally{await browser.close();}
