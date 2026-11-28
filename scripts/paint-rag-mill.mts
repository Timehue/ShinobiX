import sharp from 'sharp';
import {join} from 'node:path';
import {readPlate,color,sample} from './project-journey-room.mts';

const [study,out]=process.argv.slice(2),art=await readPlate(study);
const width=1792,height=1070,pixels=Buffer.alloc(width*height*3);
for(let j=0;j<height;j++){
    const y=-6+22*(j+.5)/height,v=sample([[-6,0],[2.4,.31],[6.9,.527],[9,.591],[11,.674],[16,1]],y);
    const columns=[[-1,0],[1.5,.047],[6.5,.24],[11.5,.44],
        [16,sample([[0,.628],[.39,.66],[.60,.681],[1,.713]],v)],
        [21,sample([[0,.773],[.39,.757],[.60,.802],[1,.905]],v)],[24,.94],[27,1]];
    for(let i=0;i<width;i++){
        const u=sample(columns,-1+28*(i+.5)/width),k=3*(j*width+i);
        for(let c=0;c<3;c++)pixels[k+c]=color(art,u,v,c);
    }
}
await sharp(pixels,{raw:{width,height,channels:3}}).webp({quality:79,effort:6}).toFile(join(out,'rag-mill-vat-house.webp'));
