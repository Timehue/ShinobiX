import sharp from 'sharp';
import {copyFile} from 'node:fs/promises';
import {join} from 'node:path';
import {saltPanCoast} from '../shared/first-pact-salt-shore';
import {journeyArea} from '../shared/first-pact-journey-world';
import {fieldMasks,clamp} from './paint-journey-field-masks.mts';
import {readPlate,color,sample} from './project-journey-room.mts';

const [beds,fittings,shore,out,masters]=process.argv.slice(2),a=journeyArea('salt-pans')!;
await copyFile(join(out,'saltwake-road-soil.webp'),join(out,a.id+'-soil.webp'));
const sheet=await sharp(fittings).metadata(),half=Math.floor(sheet.width!/2);
for(const [i,name] of ['salt-loading-shed','salt-weaving-stool'].entries()){
    const piece=await sharp(fittings).extract({left:i*half,top:0,width:half,height:sheet.height!}).png().toBuffer();
    await sharp(piece).trim({threshold:18}).resize(i?235:640).webp({quality:80,alphaQuality:92}).toFile(join(out,name+'.webp'));
}
// Tide moves around the built headland. The channels inside are brine, with their own beds.
for(const won of [false,true])await fieldMasks(a,out,[[125,125,80],[156,137,96],[139,137,114],[50,106,109],[90,78,59]],(x,y,wear)=>{
    const wave=.26*Math.sin(x*1.15+y*.65)+.12*Math.cos(y*2.7-x*1.5);
    const south=y-24.9+.48*Math.sin(x*.59),west=Math.min(10-x+.42*Math.cos(y*.5),y-18+.62*Math.sin(x*.55));
    const east=Math.min(x-saltPanCoast(y),y-7.9+.6*Math.cos(x*.42));
    const dist=Math.max(south,west,east)+wave*.37;
    const sea=clamp(.46+dist*1.8),narrow=clamp(1-Math.abs(dist+.25)*.79);
    const track=clamp(.71-wear+wave*.54);
    return [track*(1-sea),narrow*(1-sea),sea,clamp(1-Math.abs(dist+.12)*3.0)*.52*(1-sea)];
},won,()=>.17,8);

// Register every bank toe and both ends of the center causeway to surveyed world coordinates.
const plate=await readPlate(beds),shingle=await readPlate(shore),width=38*96,height=Math.round(19*96*.77),pixels=Buffer.alloc(width*height*4);
const cols=[[9,0],[11.5,.028],[13,.078],[20.9,.453],[22.5,.497],[24,.546],[32.9,.927],[34.5,.972],[36,1]];
const rows=[[6,0],[8.5,.041],[10,.105],[21.9,.916],[23.5,.978],[25,1]];
for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const x=9+(i+.5)/96,y=6+(j+.5)*19/height;
    const u=sample(cols,x),v=sample(rows,y);
    const rough=.10*Math.sin(x*2.2+y);
    const edge=clamp(Math.min(x-9,47-x,y-6,25-y)/1.4+rough);
    const blend=clamp((x-34.6)/1.6);
    const tideV=(y-6)/19,waterline=sample([[0,.43],[.09,.64],[.18,.84],[.25,.68],[.30,.33],[.47,.22],[.62,.37],[.73,.53],[.84,.32],[.93,.55],[1,.87]],tideV);
    const tideU=sample([[34.6,0],[saltPanCoast(y),waterline],[47,1]],x);
    const k=4*(j*width+i);
    for(let c=0;c<3;c++){
        const pan=color(plate,u,v,c);
        pixels[k+c]=pan+(color(shingle,tideU,tideV,c)-pan)*blend;
    }
    pixels[k+3]=Math.round(255*edge);
}
await sharp(pixels,{raw:{width,height,channels:4}}).webp({quality:82,alphaQuality:90,effort:6}).toFile(join(masters,'salt-evaporation-beds.webp'));
