import sharp from 'sharp';
import {join} from 'node:path';
import {readPlate,color,sample} from './project-journey-room.mts';
import {clamp} from './paint-journey-field-masks.mts';
import plans from '../shared/first-pact-site-tiles.json' with {type:'json'};

const [study,out]=process.argv.slice(2),rows=plans['gull-rock'].rows;
const plate=await readPlate(study),width=1632,height=960,pixels=Buffer.alloc(width*height*4);
// Survey the top of the cliff, the trail, the lookout apron and the foot of
// the visible cliff separately. The west gangway remains a live timber layer.
const columns=[[2.7,.018],[7,.125],[12,.27],[18.2,.43],[20.5,.482],[26.5,.80],[30,.914],[31.9,.983]];
const north=[[3,8.7],[5,6.25],[8.4,4.45],[12,3.5],[18,3.25],[23,3.2],[28.9,3.55],[30,6.1],[32,9.0]];
const south=[[3,11.3],[6.5,14.5],[10.5,16.35],[15,17.6],[20.2,17.5],[23.5,16.5],[27,15.3],[30,13.5],[32,10.95]];
const upper=[[0,.48],[.07,.38],[.16,.28],[.28,.21],[.42,.164],[.55,.155],[.72,.151],[.82,.146],[.92,.18],[1,.27]];
const lower=[[0,.57],[.08,.66],[.18,.705],[.32,.716],[.42,.78],[.49,.78],[.62,.725],[.75,.66],[.88,.559],[.96,.50],[1,.39]];
const sourceTrail=[[0,.56],[.15,.54],[.29,.506],[.43,.45],[.56,.419],[.71,.334],[.8,.28],[.96,.29],[1,.32]];
for(let i=0;i<width;i++){
    const x=(i+.5)/width*34,u=sample(columns,x);
    const top=sample(north,x),bottom=sample(south,x);
    const trail=sample([[3,10.3],[8,10.4],[15,9.05],[20.5,8.1],[26.5,6.5],[30,8],[32,9.75]],x);
    const v0=sample(upper,u),v1=sample(lower,u);
    const knots=[[top-2,Math.max(0,v0-.13)],[top,v0],[trail,sample(sourceTrail,u)],[bottom-.65,v1-.04],[bottom+.40,v1],[bottom+2.1,Math.min(1,v1+.15)]];
    for(let j=0;j<height;j++){
        const y=(j+.5)/height*20,k=(j*width+i)*4;
        const dist=Math.min(x-2,32.7-x,y-top+1.75,bottom+2-y);
        const edge=clamp(dist/1.35+.09*Math.sin(x*1.71+y));
        if(!edge||rows[Math.floor(y)]?.[Math.floor(x)]==='b')continue;
        const v=sample(knots,y);
        for(let n=0;n<3;n++)pixels[k+n]=color(plate,u,v,n);
        pixels[k+3]=Math.round(255*edge*edge*(3-2*edge));
    }
}
await sharp(pixels,{raw:{width,height,channels:4}}).webp({quality:78,alphaQuality:92,effort:6}).toFile(join(out,'gull-rock-shelf.webp'));
