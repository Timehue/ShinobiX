import index from './journey-plate-index.json';

type TileSet = [version:string,lowWidth:number,lowHeight:number,highWidth:number,highHeight:number];
const sets=index as unknown as Record<string,TileSet|undefined>;
const cache=new Map<string,{image:HTMLImageElement;retry:number}>();
let loading=0;

function visibleTile(url:string){
    let entry=cache.get(url);
    if(entry&&entry.retry&&performance.now()>entry.retry){cache.delete(url);entry=undefined;}
    if(!entry&&loading<4){
        const image=new Image(),next={image,retry:0};
        loading++;cache.set(url,next);entry=next;
        image.onload=()=>{loading--;};image.onerror=()=>{loading--;next.retry=performance.now()+15000;};
        image.src=url;
    }
    if(!entry)return;
    if(entry.image.complete&&entry.image.naturalWidth){
        cache.delete(url);cache.set(url,entry);
        return entry.image;
    }
}

// Each crop draws either its preview or its delivered tile so feathered edges composite once.
export function drawJourneyPlate(c:CanvasRenderingContext2D,art:(key:string)=>HTMLImageElement|null,key:string,x:number,y:number,w:number,h:number){
    const cw=c.canvas.clientWidth,ch=c.canvas.clientHeight;
    if(x+w<=0||y+h<=0||x>=cw||y>=ch)return;
    const preview=art(key),set=sets[key];
    if(!set){if(preview)c.drawImage(preview,x,y,w,h);return;}
    const tier=w*c.getTransform().a>set[1]+.01?1:0;
    const width=set[1+2*tier] as number,height=set[2+2*tier] as number;
    const cols=Math.ceil(width/1024),rows=Math.ceil(height/1024);
    const visible:{col:number;row:number;distance:number}[]=[];
    for(let row=Math.max(0,Math.floor(-y/h*rows));row<Math.min(rows,Math.ceil((ch-y)/h*rows));row++){
        for(let col=Math.max(0,Math.floor(-x/w*cols));col<Math.min(cols,Math.ceil((cw-x)/w*cols));col++){
            visible.push({col,row,distance:Math.hypot(x+(col+.5)*w/cols-cw/2,y+(row+.5)*h/rows-ch/2)});
        }
    }
    visible.sort((a,b)=>a.distance-b.distance);
    for(const {col,row} of visible){
        const u=Math.floor(col*width/cols)/width,v=Math.floor(row*height/rows)/height;
        const du=Math.floor((col+1)*width/cols)/width-u,dv=Math.floor((row+1)*height/rows)/height-v;
        const dx=x+u*w,dy=y+v*h,dw=du*w,dh=dv*h;
        const tile=visibleTile('/scenes/first-pact/plates/'+key+'/'+set[0]+'/'+tier+'-'+col+'-'+row+'.webp');
        if(tile)c.drawImage(tile,dx,dy,dw,dh);
        else if(preview)c.drawImage(preview,u*preview.width,v*preview.height,du*preview.width,dv*preview.height,dx,dy,dw,dh);
    }
    // Outstanding requests may finish after walking on. Evict the oldest decoded tiles first.
    if(cache.size>18)for(const [url,item] of cache){
        if(cache.size<=18)break;
        if(item.image.complete)cache.delete(url);
    }
}
