// Bake the shallow impressions into transparent ground details at the tile renderer's resolution.
// Run from the repository root after changing a cartRoute in the site plans.
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';

const plans=JSON.parse(await readFile('shared/first-pact-site-tiles.json','utf8'));
const pixels=32;
function hash(x,y){
    const n=Math.imul(x+13,2654435761)^Math.imul(y+19,1597334677);
    return ((Math.imul(n^(n>>>16),2246822519)>>>0)/4294967296);
}
function grain(x,y){
    const i=Math.floor(x),j=Math.floor(y);
    let u=x-i,v=y-j;u=u*u*(3-2*u);v=v*v*(3-2*v);
    return (hash(i,j)*(1-u)+hash(i+1,j)*u)*(1-v)+(hash(i,j+1)*(1-u)+hash(i+1,j+1)*u)*v;
}
function sampleRoute(path){
    const tokens=path.match(/[MLQ]|-?[\d.]+/g),points=[];
    for(let i=0;i<tokens.length;){
        const cmd=tokens[i++],cx=Number(tokens[i++]),cy=Number(tokens[i++]);
        if(cmd==='M'||cmd==='L'){points.push([cx,cy]);continue;}
        const [ax,ay]=points.at(-1),bx=Number(tokens[i++]),by=Number(tokens[i++]);
        for(let step=1;step<=24;step++){
            const t=step/24,s=1-t;
            points.push([s*s*ax+2*s*t*cx+t*t*bx,s*s*ay+2*s*t*cy+t*t*by]);
        }
    }
    return points;
}
for(const [id,plan] of Object.entries(plans)){
    if(!plan.cartRoute)continue;
    if(process.argv[2]&&process.argv[2]!==id)continue;
    const hillside=id==='shepherd-steps';
    const reach=hillside?1.36:.66;
    const width=plan.rows[0].length*pixels,height=plan.rows.length*pixels;
    const nearest=new Float32Array(width*height).fill(Infinity);
    const offset=new Float32Array(nearest.length),station=new Float32Array(nearest.length);
    const points=sampleRoute(plan.cartRoute);
    let length=0;
    for(let i=1;i<points.length;i++){
        const [ax,ay]=points[i-1],[bx,by]=points[i],dx=bx-ax,dy=by-ay,span=Math.hypot(dx,dy);
        for(let y=Math.max(0,Math.floor((Math.min(ay,by)-reach)*pixels));y<Math.min(height,(Math.max(ay,by)+reach)*pixels);y++){
            for(let x=Math.max(0,Math.floor((Math.min(ax,bx)-reach)*pixels));x<Math.min(width,(Math.max(ax,bx)+reach)*pixels);x++){
                const xx=(x+.5)/pixels-ax,yy=(y+.5)/pixels-ay;
                const t=Math.max(0,Math.min(1,(xx*dx+yy*dy)/(span*span)));
                const d=Math.hypot(xx-dx*t,yy-dy*t),k=y*width+x;
                if(d>=nearest[k])continue;
                nearest[k]=d;offset[k]=(dx*yy-dy*xx)/span;station[k]=length+span*t;
            }
        }
        length+=span;
    }
    const rgba=Buffer.alloc(nearest.length*4);
    if(hillside){
        // A pack train breaks up the clay across the whole bed. The direction of fall
        // stays downslope as the trail doubles back; gravel gathers there in pockets.
        const svg=[];
        for(let i=1;i<points.length;i++){
            const [x,y]=points[i],[ax,ay]=points[i-1],dx=x-ax,dy=y-ay,span=Math.hypot(dx,dy);
            if(!span)continue;
            const downstream=dx<0?-1:1,nx=-dy/span*downstream,ny=dx/span*downstream;
            for(let j=0;j<Math.ceil(span*10);j++){
                const t=hash(i,j),u=ax+dx*t,v=ay+dy*t;
                const verge=.73+hash(j,i+19)*.49;
                const px=(u+nx*verge)*pixels,py=(v+ny*verge)*pixels;
                if(grain(u*.75,v*.8)>.39){
                    const w=1+hash(i+17,j)*3.2,h=w*.52;
                    svg.push('<path fill="#463c32" opacity=".72" d="M'+(px-w)+' '+py+'l'+w+' '+(-h)+' '+w+' '+h+' '+(-w*.6)+' '+h+'z"/><ellipse cx="'+px+'" cy="'+(py-h*.4)+'" rx="'+(w*.65)+'" ry="'+(h*.45)+'" fill="#a29477"/>');
                }
                if(j===0&&grain(u*1.3,v)>.60){
                    const cx=(u+(hash(i,57)-.5)*.31)*pixels,cy=(v+(hash(89,i)-.5)*.24)*pixels;
                    for(let b=0;b<4;b++)svg.push('<path stroke="#737447" stroke-width=".95" d="M'+cx+' '+cy+'l'+(hash(i,b)*5-2.5)+' '+(-1-hash(b,i)*4)+'"/>');
                }
            }
        }
        for(let k=0;k<nearest.length;k++){
            if(nearest[k]>1.1)continue;
            const x=k%width,y=Math.floor(k/width),s=station[k],v=offset[k];
            const patch=grain(x*.052,y*.052),dust=hash(x,y),end=Math.min(1,s*2,(length-s)*2);
            const bed=Math.max(0,Math.min(1,(1.12-nearest[k])*2.4));
            const step=Math.floor(s*1.8),stagger=step%2?-.24:.23;
            const dx=(s*1.8%1-.52)*.555,dy=v-stagger-(hash(step,21)-.5)*.24;
            const hoof=Math.max(0,1-(dx/.085)**2-(dy/.072)**2)*hash(step,94);
            const grass=Math.max(0,.84-Math.abs(v)*2.8)*Math.max(0,(patch-.48)*2.4);
            const alpha=bed*end*(.07+.48*patch+.22*hoof+.12*grass);
            const rgb=[92+19*dust-45*hoof,72+20*dust-39*hoof+21*grass,51+19*dust-27*hoof];
            for(let c=0;c<3;c++)rgba[k*4+c]=rgb[c];
            rgba[k*4+3]=Math.round(alpha*255);
        }
        const pebbles=Buffer.from('<svg width="'+width+'" height="'+height+'">'+svg.join('')+'</svg>');
        await sharp(rgba,{raw:{width,height,channels:4}}).composite([{input:pebbles}]).webp({quality:88,alphaQuality:93}).toFile('shinobij.client/src/assets/first-pact/journey/'+id+'-tracks.webp');
        continue;
    }
    for(let k=0;k<nearest.length;k++){
        if(nearest[k]>.62)continue;
        const x=k%width,y=Math.floor(k/width),s=station[k],side=Math.sign(offset[k]);
        const loose=grain(x*.07,y*.07),fleck=hash(x,y);
        const depth=.06+.70*grain(s*1.2,side+17)+.24*fleck;
        const end=Math.min(1,s*2,(length-s)*3);
        const rut=Math.abs(offset[k])-.36+(loose-.5)*.10+(fleck-.5)*.038;
        const halfWidth=.065+.09*depth,cut=Math.exp(-((rut/halfWidth)**2));
        const lip=Math.exp(-(((rut-halfWidth)/.057)**2));
        const shadow=cut*depth*(.49+.27*fleck),light=lip*depth*(.30+.28*fleck),alpha=(shadow+light)*end;
        if(alpha<.024)continue;
        // Broken blue-grey snow along the lip, with grit exposed in the deeper patches.
        const mix=light/(shadow+light),dirt=loose>.55;
        const base=dirt?[94,82,69]:[82,91,96],snow=[234,238,236];
        for(let ch=0;ch<3;ch++)rgba[k*4+ch]=Math.round(base[ch]+mix*(snow[ch]-base[ch]));
        rgba[k*4+3]=Math.round(Math.min(1,alpha)*255);
    }
    const dest='shinobij.client/src/assets/first-pact/journey/'+id+'-tracks.webp';
    const result=await sharp(rgba,{raw:{width,height,channels:4}}).webp({lossless:true,effort:6}).toFile(dest);
    console.log(id,result.size);
}
