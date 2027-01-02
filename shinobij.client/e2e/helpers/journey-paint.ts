import {expect,type Page} from '@playwright/test';
import {fieldScenery,type Tile} from '../../../shared/first-pact-journey-world';
import {frontierPlates,paintedRooms,roadPlates} from '../../src/screens/first-pact/journey-room-paint';
import plateIndex from '../../src/screens/first-pact/journey-plate-index.json';

type Bounds = {x:number;y:number;width:number;height:number};
declare global {
    interface Window {
        journeyPaint: {bounds:Record<string,Bounds>; frames:Set<string>};
    }
}

async function previewManifest(page:Page){
    // The runner serves an immutable build. A later build in the same checkout
    // may already use different filenames while this browser is still walking.
    const response=await page.request.get('/.vite/manifest.json');
    expect(response.ok()).toBe(true);
    return await response.json() as Record<string,{file:string}>;
}

export async function journeySceneryPath(page:Page,name:string){
    const manifest=await previewManifest(page), source='src/assets/first-pact/journey/'+name+'.webp';
    expect(manifest[source],source+' is present in the preview manifest').toBeDefined();
    return '/'+manifest[source].file;
}

/** Observe draws into the visible field. A request or decoded asset alone does not count. */
export async function observeJourneyPaint(page:Page){
    const manifest=await previewManifest(page);
    const names=Object.fromEntries(Object.entries(manifest).filter(([src])=>src.startsWith('src/assets/first-pact/journey/'))
        .map(([src,v])=>['/'+v.file,src.split('/').pop()!.replace(/\.webp$/,'')]));
    await page.addInitScript(({names,sets})=>{
        const blobs=new WeakMap<Blob,string>(), bitmaps=new WeakMap<ImageBitmap,string>();
        const blob=Response.prototype.blob;
        Response.prototype.blob=async function(){
            const b=await blob.call(this);blobs.set(b,this.url);return b;
        };
        if(window.createImageBitmap)window.createImageBitmap=new Proxy(window.createImageBitmap,{
            async apply(fn,receiver,args){
                const image=await Reflect.apply(fn,receiver,args);
                if(blobs.has(args[0]))bitmaps.set(image,blobs.get(args[0])!);
                return image;
            },
        });
        const observed=window.journeyPaint={bounds:{} as Record<string,Bounds>,frames:new Set<string>()};
        const draw=CanvasRenderingContext2D.prototype.drawImage;
        CanvasRenderingContext2D.prototype.drawImage=new Proxy(draw,{apply(fn,c,args){
            const result=Reflect.apply(fn,c,args);
            const canvas=c.canvas as HTMLCanvasElement;
            if(!canvas.matches('.journey-field > canvas'))return result;
            const source=args[0],url=source instanceof HTMLImageElement?source.currentSrc:bitmaps.get(source);
            if(!url)return result;
            const pathname=new URL(url,location.href).pathname;
            const tile=/\/plates\/([^/]+)\/[^/]+\/(\d+)-(\d+)-(\d+)\.webp$/.exec(pathname);
            // A place painted whole reports under its own id at either size.
            const whole=/\/first-pact-plates\/([a-z0-9-]+?)(?:-s)?\.avif(?:\.webp)?$/.exec(pathname);
            const key=tile?.[1]??whole?.[1]??names[pathname];
            if(!key)return result;
            if(key==='pear-gate-shut'||key==='pear-gate-open')canvas.dataset.pearGate=key.slice('pear-gate-'.length);
            let [x,y,width,height]=args.slice(-4) as number[];
            if(tile){
                const [,name,tier,col,row]=tile;
                const set=sets[name];
                const w=Number(set[1+2*Number(tier)]),h=Number(set[2+2*Number(tier)]);
                const u=Math.floor(Number(col)*w/Math.ceil(w/1024)),v=Math.floor(Number(row)*h/Math.ceil(h/1024));
                const sx=width/source.width,sy=height/source.height;
                x-=u*sx;y-=v*sy;width=w*sx;height=h*sy;
            }else if(args.length===9){
                const [u,v,sw,sh]=args.slice(1,5) as number[];
                observed.frames.add(key+'-'+(u/sw+4*v/sh));
                x-=u*width/sw;y-=v*height/sh;width*=source.naturalWidth/sw;height*=source.naturalHeight/sh;
            }
            observed.bounds[key]={x,y,width,height};
            return result;
        }});
    },{names,sets:plateIndex as Record<string,(string|number)[]>});
}

export function groundRegistration(id:string):[string,number,number,number,number]{
    const plate=roadPlates[id]??frontierPlates[id];
    if(plate)return [id,plate.left,plate.top,plate.width,plate.height];
    const room=paintedRooms[id];
    if(room)return [room.art,room.left??-1.5,room.top,room.width??15,room.height];
    const inset=fieldScenery[id]?.groundInset;
    if(!inset)throw Error('Missing ground registration for '+id);
    return inset;
}

/** Derive the click from the painted surface, independently of the game's hit-test code. */
export async function screenTile(page:Page,id:string,[tx,ty]:Tile,offsetY=.5){
    const [art,x,y,w,h]=groundRegistration(id);
    await expect.poll(()=>page.evaluate(key=>!!window.journeyPaint.bounds[key],art)).toBe(true);
    const b=await page.evaluate(key=>window.journeyPaint.bounds[key],art);
    return {x:b.x+(tx+.5-x)*b.width/w,y:b.y+(ty+offsetY-y)*b.height/h};
}
