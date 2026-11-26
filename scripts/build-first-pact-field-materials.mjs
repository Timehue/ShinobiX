// Rebuild the walking-field atlas from the game's terrain and hatchery swatches.
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';

const directory = new URL('../shinobij.client/src/assets/first-pact/journey/', import.meta.url);
async function swatches(name, columns) {
    const {data, info} = await sharp(fileURLToPath(new URL(name, directory))).removeAlpha().raw().toBuffer({resolveWithObject:true});
    const side = info.width / columns;
    return Array.from({length:columns*columns}, (_, i) => ({
        data, stride:info.width, side:side-6,
        offset:(Math.floor(i/columns)*side+3)*info.width+i%columns*side+3,
    }));
}
const [field, river] = await Promise.all([swatches('terrain.webp',4),swatches('hatchery-ground.avif',2)]);
const tiles = [...field,...river];
// Each cell has a main material and occasional inclusions. The riverbed,
// compact snow, chalk and duff each retain a different texture underfoot.
const recipes = [
    [16,0], [17,6], [19,19], [3,3],
    [17,4], [5,4], [13,11], [19,19],
    [16,8], [9,18], [6,10], [11,12],
    [12,6], [13,14], [13,11], [6,9],
];
const side=400, stride=side*4, result=Buffer.alloc(stride*stride*3);
function hash(x,y,z) {
    let h=Math.imul(x+61,374761393)+Math.imul(y+37,668265263)+Math.imul(z+13,1274126177);
    h=Math.imul(h^(h>>>13),1274126177);
    return (h^(h>>>16))>>>0;
}
function fade(t){return t*t*(3-2*t);}
const mix=(a,b,t)=>a+(b-a)*t;
for(const [frame,[main,inclusion]] of recipes.entries()){
    // Five overlapping patches wrap on both axes, including their random
    // offsets. Long boards and water retain a common bearing across patches.
    const spacing=side/5, directional=[2,3,7].includes(frame);
    const patches=Array.from({length:25},(_,n)=>{
        const seed=hash(n%5,Math.floor(n/5),frame);
        const angle=directional?0:(seed%360)*Math.PI/180;
        return {dx:(seed>>>4)%181,dy:(seed>>>16)%181,cos:Math.cos(angle),sin:Math.sin(angle),
            inclusionWeight:(frame===14?.48:.16)+(seed%91)/500};
    });
    for(let y=0;y<side;y++)for(let x=0;x<side;x++){
        const gx=Math.floor(x/spacing),gy=Math.floor(y/spacing),u=fade(x/spacing-gx),v=fade(y/spacing-gy);
        const pixel=((Math.floor(frame/4)*side+y)*stride+frame%4*side+x)*3;
        const rgb=[0,0,0];
        for(let j=0;j<=1;j++)for(let i=0;i<=1;i++){
            const p=patches[((gy+j)%5)*5+(gx+i)%5];
            const dx=x-(gx+i)*spacing,dy=y-(gy+j)*spacing;
            for(const [source,proportion] of [[tiles[main],1-p.inclusionWeight],[tiles[inclusion],p.inclusionWeight]]){
                const sx=Math.floor(dx*p.cos-dy*p.sin+p.dx+source.side*2)%source.side;
                const sy=Math.floor(dx*p.sin+dy*p.cos+p.dy+source.side*2)%source.side;
                const pos=3*(source.offset+sy*source.stride+sx),weight=(i?u:1-u)*(j?v:1-v)*proportion;
                for(let k=0;k<3;k++)rgb[k]+=source.data[pos+k]*weight;
            }
        }
        // Keep straight, continuous saw cuts across all dock cells.
        if(frame===3){
            const wood=tiles[3],pos=3*(wood.offset+Math.floor(y*wood.side*4/side)%wood.side*wood.stride+Math.floor(x*wood.side/side));
            for(let k=0;k<3;k++)rgb[k]=wood.data[pos+k];
        }
        const luma=rgb[0]*.3+rgb[1]*.59+rgb[2]*.11;
        for(let k=0;k<3;k++){
            let value=mix(luma,rgb[k],frame===10||frame===15?.64:.92);
            if(frame===6)value=mix(value,[146,136,123][k],.35);
            if(frame===14)value=mix(value,[106,114,119][k],.28);
            result[pixel+k]=Math.round(value);
        }
    }
}
// Keep the broad meadow intact. Mixing quarter-turns would break the small clover patches into noise.
const meadow=fileURLToPath(new URL('material-sources/slipway-meadow.png',directory));
await sharp(result,{raw:{width:stride,height:stride,channels:3}})
    .composite([{input:meadow,left:0,top:0}]).webp({quality:65,effort:6,smartSubsample:true})
    .toFile(fileURLToPath(new URL('field-ground.webp',directory)));
// Keep one shipping format for the playable maps on desktop and phone.
for(const name of ['site-tiles','wick-tiles','hatchery-ground','atlas']){
    await sharp(fileURLToPath(new URL(name+'.avif',directory))).webp({quality:76,effort:6,smartSubsample:true})
        .toFile(fileURLToPath(new URL(name+'.webp',directory)));
}
