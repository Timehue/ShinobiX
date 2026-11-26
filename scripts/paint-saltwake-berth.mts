import sharp from 'sharp';
import { color, readPlate, registerGallery, sample } from './project-journey-room.mts';

const [source,arrival,out]=process.argv.slice(2);
const columns=[[-3,0],[3,.183],[8.5,.458],[13.85,.724],[15.5,.805],[17,.883],[21,1]];
const rows=[[-4,0],[2.4,.330],[4.6,.358],[6.8,.397],[8.92,.451],[10.16,.522],[11.92,.596],[13.13,.666],[16.9,.802],[18,.854],[21,1]];
// Outside the raised decks the sea and the breakwater keep their own perspective.
function coast(x:number,y:number,v:number){
    const t=Math.min(1,Math.max(0,(x-13.6)/3.6,(3.1-x)/3.4));
    const blend=t*t*(3-2*t),shore=(y+4)/25;
    return v+(shore-v)*blend;
}
await registerGallery(source,out+'/saltwake-pilot-station.webp',columns,rows,79,coast,120);

const skiff=await readPlate(arrival),width=9*120,height=Math.round(16*120*.76),rgba=Buffer.alloc(width*height*4);
const landing=[[-4,-.4],[1,.18],[3.5,.31],[5.85,.455],[6.85,.527],[7.85,.584],[9,.715],[12,1]];
for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const wx=12+(x+.5)*9/width,wy=-4+(y+.5)*16/height;
    const u=(sample(columns,wx)*1402-932)/470;
    const original=(coast(wx,wy,sample(rows,wy))*1122-145)/540;
    // Keep the two distant chain posts registered while the skiff fits the near berth.
    const v=sample(landing,wy);
    const mouth=Math.min((u-.34)*20,(1.04-u)*22,(original-.065)*30,(.267-original)*27);
    const port=v<.49?.205:.205+Math.min(.048,(v-.49)*.4);
    const boat=Math.min((u-port)*62,(.80-u)*20,(v-.273)*30,(.754-v)*27);
    const plank=Math.min((u-.09)*33,(.32-u)*35,(v-.504)*72,(.55-v)*65);
    const hull=Math.max(boat,plank);
    const alpha=Math.max(0,Math.min(1,Math.max(mouth,hull)));
    if(!alpha)continue;
    const i=(y*width+x)*4;
    for(let k=0;k<3;k++)rgba[i+k]=Math.round(color(skiff,u,mouth>hull?original:v,k));
    rgba[i+3]=Math.round(255*alpha);
}
await sharp(rgba,{raw:{width,height,channels:4}}).webp({quality:76,alphaQuality:96,effort:6}).toFile(out+'/saltwake-rescue-berth.webp');
