import sharp from 'sharp';
import {join} from 'node:path';
import {journeyArea,fieldScenery} from '../shared/first-pact-journey-world';
import {quiltJourneyStudies} from './quilt-journey-studies.mts';
import {clamp,fieldMasks} from './paint-journey-field-masks.mts';
import {roadWear} from './journey-road-paint.mts';
import {sample,readPlate,color} from './project-journey-room.mts';

const [studies,figures,more,ground,out,masters]=process.argv.slice(2),a=journeyArea('moth-orchard')!;
await quiltJourneyStudies(studies,join(out,a.id+'-soil.webp'));
const {data,info}=await sharp(figures).ensureAlpha().raw().toBuffer({resolveWithObject:true});
const divide=[[0,.37],[.30,.36],[.40,.365],[.51,.37],[.61,.385],[.78,.371],[1,.373]];
for(const [index,name] of ['orchard-old-pear','orchard-propped-pear','orchard-hampers'].entries()){
    const pixels=Buffer.from(data);
    for(let y=0;y<info.height;y++)for(let x=0;x<info.width;x++){
        const u=x/info.width,group=u<sample(divide,y/info.height)?0:u<.736?1:2;
        if(index!==group)pixels[(y*info.width+x)*4+3]=0;
    }
    const isolated=await sharp(pixels,{raw:info}).png().toBuffer();
    await sharp(isolated).trim({threshold:22}).resize(index===2?200:360).webp({quality:80,alphaQuality:92}).toFile(join(out,name+'.webp'));
}
const trees=fieldScenery[a.id]!.props.filter(([name])=>name.includes('pear')||name==='orchard-lean-return');
for(const won of [false,true])await fieldMasks(a,out,[[114,129,68],[157,126,84],[99,92,58],[177,152,96],[69,70,49]],(x,y,wear)=>{
    const grain=.17*Math.cos(x*2.6-y*1.76)+.12*Math.cos(y*4.3+x*.9);
    const soil=Math.min(...trees.map(([,cx,cy])=>Math.hypot((x-cx-.44)/2.24,(y-cy-.5)/1.22)));
    const shade=Math.min(...trees.map(([,cx,cy])=>Math.hypot((x-cx-.91)/1.72,(y-cy-.69)/.77)));
    const gate=Math.hypot((x-3.5)/1.05,(y-22.7)/2.3);
    const path=Math.max(clamp(.68-wear+grain),clamp(1.3-gate));
    const straw=clamp(1.4-Math.hypot((x-28)/3.8,(y-26)/2.1)+grain);
    return [path,clamp(2-soil+grain)*(1-path),straw*(1-path*.8),clamp(1.2-shade+grain)*.60];
},won,()=>.47,8);

const sheet=await sharp(more).metadata(),split=Math.round(sheet.width!*.657);
for(const [name,left,w,size,mirror] of [
    ['orchard-lean-pear',0,split,420,false],['orchard-lean-return',0,split,390,true],
    ['orchard-picking-ladder',split,sheet.width!-split,186,false],
] as const){
    const raw=await sharp(more).extract({left,top:0,width:w,height:sheet.height!}).png().toBuffer();
    const cut=sharp(raw).trim({threshold:19}).resize(size);
    if(mirror)cut.flop();
    await cut.webp({quality:80,alphaQuality:91}).toFile(join(out,name+'.webp'));
}
await sharp(join(out,'orchard-propped-pear.webp')).flop().resize(290).modulate({brightness:.93,saturation:.82})
    .webp({quality:80,alphaQuality:91}).toFile(join(out,'orchard-young-pear.webp'));

// Preserve every footpath through the terraces. At the forks the pickers wear down
// a full turning bay; between rows some flattened grass remains among the wheel marks.
const density=8,dist=roadWear(a,false,density,()=>.47),stride=a.width*density;
const bank=await readPlate(ground),width=a.width*96,height=Math.round(a.height*96*.77);
// The study is a close view of the fruit. Reduce windfalls to picking-basket scale
// before projecting the full orchard. Keep the local leaf litter around each pear.
const original={...bank,data:Buffer.from(bank.data)};
for(const [cx,cy,rx,ry] of [[.090,.300,.025,.036],[.336,.450,.033,.036],[.411,.195,.018,.027],[.600,.429,.019,.029],[.739,.409,.034,.042],[.785,.787,.034,.047],[.563,.923,.036,.043],[.200,.918,.027,.039]]){
    for(let sy=Math.floor((cy-ry)*bank.info.height);sy<(cy+ry)*bank.info.height;sy++){
        for(let sx=Math.floor((cx-rx)*bank.info.width);sx<(cx+rx)*bank.info.width;sx++){
            const u=sx/bank.info.width,v=sy/bank.info.height,r=Math.hypot((u-cx)/rx,(v-cy)/ry);
            if(r>=1)continue;
            const edge=clamp((1-r)*5.5),fruit=clamp((.32-r)*16);
            for(let c=0;c<3;c++){
                const offset=(sy*bank.info.width+sx)*3+c;
                const litter=color(original,u+rx*1.74,v-.009,c);
                const value=litter+(color(original,cx+(u-cx)/.29,cy+(v-cy)/.29,c)-litter)*fruit;
                bank.data[offset]+=(value-bank.data[offset])*edge;
            }
        }
    }
}
const pixels=Buffer.alloc(width*height*4);
for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const u=(i+.5)/width,v=(j+.5)/height,x=u*a.width,y=v*a.height;
    const fx=clamp((x*density-.5)-Math.floor(x*density-.5)),fy=clamp(y*density-.5-Math.floor(y*density-.5));
    const k=Math.max(0,Math.min(a.height*density-2,Math.floor(y*density-.5)))*stride+Math.max(0,Math.min(stride-2,Math.floor(x*density-.5)));
    const d=(dist[k]*(1-fx)+dist[k+1]*fx)*(1-fy)+(dist[k+stride]*(1-fx)+dist[k+stride+1]*fx)*fy;
    const bend=Math.min(Math.hypot(x-9,y-23.7),Math.hypot(x-28.6,y-9.5),Math.hypot(x-19.2,y-6.8));
    const broad=clamp(1.26-bend*.28)*.56,fray=.18*Math.sin(x*2.3+y*3.6)+.12*Math.cos(y*2.7-x*1.9);
    const grown=clamp((d+.48-broad+fray)*.98);
    const verge=clamp(Math.min(x,a.width-x,y,a.height-y)/2.1);
    const shade=clamp((.48-Math.sin(x*.34+y*.27)*.31-Math.cos(x*.22-y*.51)*.29));
    const n=4*(j*width+i);
    for(let c=0;c<3;c++)pixels[n+c]=color(bank,u,v,c)*(.92+.11*shade);
    pixels[n+3]=Math.round(255*verge*(.16+.84*grown));
}
await sharp(pixels,{raw:{width,height,channels:4}}).webp({quality:81,alphaQuality:91,effort:6}).toFile(join(masters,'orchard-picking-banks.webp'));
