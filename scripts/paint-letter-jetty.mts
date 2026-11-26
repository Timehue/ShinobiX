import sharp from 'sharp';
import {join} from 'node:path';
import {sample} from './project-journey-room.mts';

const [source,out]=process.argv.slice(2),density=90,width=Math.round(14.6*density),height=Math.round(5.9*density);
const {data:original,info}=await sharp(source).modulate({brightness:.91,saturation:.84}).ensureAlpha().raw().toBuffer({resolveWithObject:true});
const object=Buffer.alloc(width*height*4),shade=Buffer.alloc(object.length);
for(let j=0;j<height;j++){
    // The table marks back bollard, deck plane, front beam and low-water line.
    const v=sample([[0,.04],[.09,.13],[.81,.213],[3.79,.566],[4.16,.641],[5.15,.891],[5.9,1]],j/density);
    const y=Math.min(info.height-1,Math.round(v*(info.height-1)));
    for(let i=0;i<width;i++){
        const u=(i/density-.42)/13.66;
        if(u<0||u>1)continue;
        const from=(y*info.width+Math.round(u*(info.width-1)))*4,k=(j*width+i)*4;
        original.copy(object,k,from,from+4);
        const dx=i+Math.round(.34*density),dy=j+Math.round(.48*density);
        if(dx>=width||dy>=height)continue;
        const s=(dy*width+dx)*4;
        shade[s]=20;shade[s+1]=42;shade[s+2]=42;
        shade[s+3]=Math.round(original[from+3]*Math.min(.43,Math.max(0,u-.03)));
    }
}
const raw={width,height,channels:4 as const};
const shadow=await sharp(shade,{raw}).blur(7).png().toBuffer();
const ripples=[3.52,5.86,8.48,10.90,13.5].map((x,i)=>{
    const y=5.12+Math.sin(i)*.035;
    return '<path d="M'+(x-.32)+' '+y+'q.27 .095 .69 .008m-.46 .10q.21 .055 .36 0" />';
}).join('');
const water=Buffer.from('<svg width="'+width+'" height="'+height+'" viewBox="0 0 14.6 5.9"><g fill="none" stroke="#b8cec0" stroke-opacity=".68" stroke-width=".032">'+ripples+'</g></svg>');
await sharp(shadow).composite([{input:water},{input:await sharp(object,{raw}).png().toBuffer()}])
    .webp({quality:82,alphaQuality:94,effort:6}).toFile(join(out,'letter-mail-jetty.webp'));
