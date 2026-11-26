import { expect, test } from '@playwright/test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { journeyArea } from '../../shared/first-pact-journey-world';
import type { drawFieldGround } from '../src/screens/first-pact/journey-terrain';

test('adjoining ground patches cover every pixel as the camera pans', async ({page}) => {
    const bundle = await build({
        entryPoints: [fileURLToPath(new URL('../src/screens/first-pact/journey-terrain.ts', import.meta.url))],
        bundle: true, write: false, format: 'iife', globalName: 'terrainCheck',
    });
    await page.addScriptTag({content: bundle.outputFiles[0].text});
    const atlasSource = async (name:string) => 'data:image/webp;base64,' + await readFile(
        new URL('../src/assets/first-pact/journey/'+name+'.webp',import.meta.url),'base64');
    const gaps = await page.evaluate(async ({atlasSrc,quaySrc,road,town}) => {
        const { drawFieldGround: draw } = (window as unknown as {terrainCheck:{drawFieldGround:typeof drawFieldGround}}).terrainCheck;
        const atlas=new Image(),quay=new Image();
        atlas.src=atlasSrc;quay.src=quaySrc;
        await Promise.all([atlas.decode(),quay.decode()]);
        const patches = new Map<string,HTMLCanvasElement>();
        const canvas = document.createElement('canvas'), failures = [];
        for(const dpr of [1,1.25,2]){
            canvas.width = canvas.height = 128*dpr;
            const c=canvas.getContext('2d',{willReadFrequently:true})!;
            c.setTransform(dpr,0,0,dpr,0,0);
            // Each view straddles four patches. Alpha isolates coverage even on dark stone or water.
            for(const area of [road,town])for(const phase of [0,.17,.5,.83]){
                c.clearRect(0,0,128,128);
                const harbor=area.id===town.id;
                draw(patches,c,atlas,area,true,(harbor?70:62)+phase,(harbor?54.75:30.75)-phase,
                    23,128,128,harbor?quay:undefined);
                const pixels=c.getImageData(0,0,canvas.width,canvas.height).data;
                let opacity=255;
                for(let k=3;k<pixels.length;k+=4)opacity=Math.min(opacity,pixels[k]);
                if(opacity<254)failures.push({area:area.id,dpr,phase,opacity});
            }
        }
        return failures;
    },{atlasSrc:await atlasSource('field-ground'),quaySrc:await atlasSource('hatchery-ground'),
        road:journeyArea('floodbell-road')!,town:journeyArea('floodbell-town')!});
    expect(gaps).toEqual([]);
});
