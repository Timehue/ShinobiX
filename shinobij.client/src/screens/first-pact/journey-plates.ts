import {journeyDisplayProfile} from './journey-display-profile';
import index from './journey-plate-index.json';

type TileSet = [version:string,lowWidth:number,lowHeight:number,highWidth:number,highHeight:number];
const sets=index as unknown as Record<string,TileSet|undefined>;
type Entry={pending:boolean;retry:number;abort:AbortController;image?:HTMLImageElement;bitmap?:ImageBitmap};
const cache=new Map<string,Entry>();

function release(url:string,entry:Entry){
    cache.delete(url);
    entry.abort.abort();
    entry.bitmap?.close();
    if(entry.image){
        entry.image.onload=entry.image.onerror=null;
        entry.image.removeAttribute?.('src');
    }
}

export function clearJourneyPlates(){
    for(const [url,entry] of cache)release(url,entry);
}

function requestTile(url:string,entry:Entry){
    const current=()=>cache.get(url)===entry;
    function imageFallback(){
        if(!current())return;
        const img=new Image();
        entry.image=img;
        img.onload=()=>{entry.pending=false;};
        img.onerror=()=>{entry.pending=false;entry.retry=performance.now()+15000;};
        img.src=url;
    }
    if(typeof createImageBitmap!=='function'){imageFallback();return;}
    // The fetch decoder gives the renderer an explicitly disposable backing store.
    void (async()=>{
        try{
            const response=await fetch(url,{signal:entry.abort.signal});
            if(!response.ok)throw Error('Tile request failed');
            const bitmap=await createImageBitmap(await response.blob());
            if(!current()){bitmap.close();return;}
            entry.bitmap=bitmap;entry.pending=false;
        }catch{imageFallback();}
    })();
}

function visibleTile(url:string,visible:Set<string>,limit:number){
    let entry=cache.get(url);
    if(entry?.retry&&performance.now()>entry.retry){release(url,entry);entry=undefined;}
    if(!entry){
        if([...cache.values()].filter(item=>item.pending).length>=4)return;
        if(cache.size>=limit){
            const unused=[...cache].find(([key])=>!visible.has(key));
            if(!unused)return;
            release(...unused);
        }
        entry={pending:true,retry:0,abort:new AbortController()};cache.set(url,entry);
        requestTile(url,entry);
    }
    if(!entry.pending&&!entry.retry){
        cache.delete(url);cache.set(url,entry);
        return entry.bitmap??entry.image;
    }
}

// Each crop draws either its preview or its delivered tile so feathered edges composite once.
export function drawJourneyPlate(c:CanvasRenderingContext2D,art:(key:string)=>HTMLImageElement|null,key:string,x:number,y:number,w:number,h:number){
    const cw=c.canvas.clientWidth,ch=c.canvas.clientHeight;
    if(x+w<=0||y+h<=0||x>=cw||y>=ch)return;
    const preview=art(key),set=sets[key];
    if(!set){if(preview)c.drawImage(preview,x,y,w,h);return;}
    const profile=journeyDisplayProfile(cw,c.getTransform().a);
    const tier=!profile.lowTierOnly&&w*c.getTransform().a>set[1]+.01?1:0;
    const width=set[1+2*tier] as number,height=set[2+2*tier] as number;
    const cols=Math.ceil(width/1024),rows=Math.ceil(height/1024);
    const visible:{col:number;row:number;distance:number}[]=[];
    for(let row=Math.max(0,Math.floor(-y/h*rows));row<Math.min(rows,Math.ceil((ch-y)/h*rows));row++){
        for(let col=Math.max(0,Math.floor(-x/w*cols));col<Math.min(cols,Math.ceil((cw-x)/w*cols));col++){
            visible.push({col,row,distance:Math.hypot(x+(col+.5)*w/cols-cw/2,y+(row+.5)*h/rows-ch/2)});
        }
    }
    visible.sort((a,b)=>a.distance-b.distance);
    const tileUrl=(col:number,row:number)=>'/scenes/first-pact/plates/'+key+'/'+set[0]+'/'+tier+'-'+col+'-'+row+'.webp';
    const nearest=new Set(visible.slice(0,profile.tileLimit).map(({col,row})=>tileUrl(col,row)));
    for(const [url,entry] of cache){
        if(cache.size<=profile.tileLimit)break;
        if(!nearest.has(url))release(url,entry);
    }
    for(const {col,row} of visible){
        const u=Math.floor(col*width/cols)/width,v=Math.floor(row*height/rows)/height;
        const du=Math.floor((col+1)*width/cols)/width-u,dv=Math.floor((row+1)*height/rows)/height-v;
        const dx=x+u*w,dy=y+v*h,dw=du*w,dh=dv*h;
        const url=tileUrl(col,row);
        const tile=nearest.has(url)?visibleTile(url,nearest,profile.tileLimit):undefined;
        if(tile)c.drawImage(tile,dx,dy,dw,dh);
        else if(preview)c.drawImage(preview,u*preview.width,v*preview.height,du*preview.width,dv*preview.height,dx,dy,dw,dh);
    }
}
