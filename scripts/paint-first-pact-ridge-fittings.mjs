// Bake the cut steps from the walk grid. The rope bridge itself is a separate prop.
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';

const plans=JSON.parse(await readFile('shared/first-pact-site-tiles.json','utf8'));
const directory='shinobij.client/src/assets/first-pact/journey/';
const defs=`<defs><filter id="soft" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.4"/></filter>
    <radialGradient id="lamplight"><stop stop-color="#ffac48" stop-opacity=".36"/><stop offset="1" stop-color="#ffad53" stop-opacity="0"/></radialGradient>
    </defs>`;

async function climbs(rows,snow){
    const pieces=[];
    // Keep the rock shoulders and upper landing with the flight. Feather the
    // outer rock into the enclosing wall and let dust cover the lowest tread.
    const {data,info}=await sharp(directory+'west-shaft.webp').extract({left:0,top:497,width:290,height:220}).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    for(let y=0;y<info.height;y++)for(let x=0;x<info.width;x++){
        const u=x/info.width,v=y/info.height;
        const side=Math.min(u,1-u)+.025*Math.sin(y*.07);
        const end=Math.min(v,1-v)+.017*Math.sin(x*.08);
        data[4*(y*info.width+x)+3]=Math.round(255*smooth(0,.21,side)*smooth(.012,.23,end));
    }
    const stair=await sharp(data,{raw:info}).png().toBuffer();
    for(const [y,row] of rows.entries())for(const match of row.matchAll(/:+/g)){
        const x=match.index;
        if(rows[y-1]?.[x]===':')continue;
        let end=y+1;
        while(rows[end]?.[x]===':')end++;
        const left=x*32,top=y*32,w=match[0].length*32,h=(end-y)*32;
        if(!snow){
            pieces.push(`<image x="${left-w*.84}" y="${top-h*.65}" width="${w*3.1}" height="${h*1.83}" preserveAspectRatio="none" href="data:image/png;base64,${stair.toString('base64')}"/>`);
            continue;
        }
        // A pair of boot tracks leads out of the snowbank and turns uphill.
        const cx=left+w/2;
        pieces.push(`<path d="M${cx+19} ${top-12} Q${cx-8} ${top+32} ${cx-2} ${top+h/2} T${cx-15} ${top+h+11}" fill="none" stroke="#969490" opacity=".36" stroke-width="27" stroke-linecap="round" filter="url(#soft)"/>`);
        for(let dy=-8,foot=0;dy<h+12;dy+=13,foot++){
            const px=cx+10-24*(dy/h)+5*Math.cos(dy*.038)+(foot%2?4:-4);
            pieces.push(`<g transform="translate(${px} ${top+dy}) rotate(${foot%2?11:-7})"><path d="M-2 -5q4 -1 4 3l-1 5 -3 -1Z" fill="#67686a" opacity=".59"/><path d="m-2 2 3 1" stroke="#eef2f2" stroke-width="1.3"/></g>`);
        }
    }
    return pieces.join('');
}

const clamp=(value,low=0,high=1)=>Math.max(low,Math.min(high,value));
const mix=(a,b,t)=>a+(b-a)*t;
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t);};

// Distances at tile centres keep the visible lip tied to movement, including
// both banks of the bridge. A small undulation breaks the straight tile edges.
function shelfDistance(rows){
    const w=rows[0].length,h=rows.length;
    const ground=rows.map(row=>Array.from(row,t=>!'*#b'.includes(t)));
    const border=[];
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        if(x+1<w && ground[y][x]!==ground[y][x+1])border.push([x+1,y,x+1,y+1]);
        if(y+1<h && ground[y][x]!==ground[y+1][x])border.push([x,y+1,x+1,y+1]);
    }
    const distance=ground.map((row,y)=>row.map((inside,x)=>{
        const d=Math.min(...border.map(([left,top,right,bottom])=>
            Math.hypot(x+.5-clamp(x+.5,left,right),y+.5-clamp(y+.5,top,bottom))));
        return d*32*(inside?1:-1);
    }));
    return (px,py)=>{
        const x=clamp(px/32-.5,0,w-1),y=clamp(py/32-.5,0,h-1);
        const ix=Math.floor(x),iy=Math.floor(y),jx=Math.min(w-1,ix+1),jy=Math.min(h-1,iy+1);
        return mix(mix(distance[iy][ix],distance[iy][jx],x-ix),mix(distance[jy][ix],distance[jy][jx],x-ix),y-iy);
    };
}

// Use small pieces of our regional rock art as materials. Only the walk grid
// determines where the face, its crown, the floor and the drop are drawn.
async function rockChip(id,box){
    const [left,top,width,height]=box;
    const original=sharp(directory+id+'.webp');
    const scale=(await original.metadata()).width/768;
    const values=[left,top,width,height].map(n=>Math.round(n*scale));
    const raw=await original.extract({left:values[0],top:values[1],width:values[2],height:values[3]}).resize(224,170).removeAlpha().raw().toBuffer();
    // Crossfade opposite borders. Mirroring large cracks makes matching pairs.
    const chip=Buffer.alloc(200*146*3);
    for(let y=0;y<146;y++)for(let x=0;x<200;x++)for(let c=0;c<3;c++){
        const at=(u,v)=>raw[3*(v*224+u)+c];
        const tx=smooth(0,24,x),ty=smooth(0,24,y);
        const sample=v=>tx===1?at(x,v):mix(at(x+200,v),at(x,v),tx);
        chip[3*(y*200+x)+c]=ty===1?sample(y):mix(sample(y+146),sample(y),ty);
    }
    return chip;
}
const wrapped=(p,size)=>Math.floor(p)%size;
async function rockyBanks(id,rows,width,height){
    const mine=id==='west-shaft';
    const [first,second]=await Promise.all((mine?[[580,311,151,109],[251,2,147,91]]:[[431,225,74,58],[190,360,104,65]]).map(box=>rockChip(id,box)));
    const distance=shelfDistance(rows),data=Buffer.alloc(width*height*4);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        const warp=4*Math.sin(x*.059+y*.037)+2.5*Math.sin(y*.12-x*.09)+1.3*Math.sin(x*.26+y*.21);
        const d=distance(x,y)+warp;
        if(d>16)continue;
        const i=4*(y*width+x);
        const v=15*Math.sin(y*.022+x*.008),u=12*Math.sin(x*.024-y*.011);
        const a=3*(wrapped(10000+x*.98+v,200)+200*wrapped(10000+y*.93+u,146));
        const b=3*(wrapped(10000+x*.83-y*.15-u,200)+200*wrapped(10000+y*.97+v,146));
        const blend=.5+.38*Math.sin(x*.022+y*.013);
        // A front-facing wall catches light on its crown and loses it at its foot.
        const face=clamp((distance(x,y+13)-distance(x,y-13))/24,-1,1);
        const crown=Math.exp(-Math.pow((d+3)/5,2));
        const toe=Math.exp(-Math.pow((d+20)/20,2));
        let light=(mine?.83:.82)+crown*(mine?.23:.43)+face*toe*.26;
        let blue=0;
        if(!mine){
            const cleftX=558+33*Math.sin((y-390)*.012)+11*Math.sin(y*.043);
            const chasm=(1-smooth(20,102,Math.abs(x-cleftX)))*(1-smooth(-35,6,d));
            light-=.46*chasm;
            blue=chasm*10;
        }
        for(let c=0;c<3;c++){
            const value=mix(first[a+c],second[b+c],blend);
            const gray=mix(first[a+1],second[b+1],blend);
            const color=mine?value:mix(gray,value,.56);
            data[i+c]=clamp(color*light+(mine?[8,5,1][c]:[4,9,15+blue][c]),0,255);
        }
        data[i+3]=Math.round(255*(1-smooth(-1,9,d)));
    }
    return sharp(data,{raw:{width,height,channels:4}}).png().toBuffer();
}

async function pipeAlcove(){
    // Cut out the bolted iron, its mounting rock and the light it casts together.
    const source=await sharp(directory+'west-shaft.webp').resize(768).toBuffer();
    const patch=await sharp(source).extract({left:172,top:66,width:268,height:129}).png().toBuffer();
    return `<defs><clipPath id="alcove"><path d="M4 11 Q22 0 33 12L53 30 90 23 136 30 172 17 192 24 220 21 239 30 266 38 261 75 269 101 246 119 201 116 173 122 128 117 98 124 60 114 28 120 12 107 0 78Z"/></clipPath><mask id="erode"><g filter="url(#soft)"><path d="M7 15Q22 3 31 13L53 34 90 26 136 34 172 21 192 28 220 25 239 34 261 41 257 75 264 100 245 115 201 112 173 118 128 113 98 120 60 110 28 116 16 104 4 78Z" fill="white"/></g></mask></defs>
    <path d="M219 122 Q244 127 271 122L306 126 328 118" fill="none" stroke="#3b2e23" stroke-width="9" opacity=".62" filter="url(#soft)"/><ellipse cx="81" cy="125" rx="47" ry="23" fill="url(#lamplight)"/><ellipse cx="610" cy="195" rx="62" ry="25" fill="url(#lamplight)"/><g transform="translate(407 66) scale(1.03)" clip-path="url(#alcove)" mask="url(#erode)"><image href="data:image/png;base64,${patch.toString('base64')}" width="268" height="129"/></g>`;
}

// A different exposure for the open pass. Snow collects in the rough masonry
// and along the edges. Foot traffic keeps the middle boards exposed.
async function notchSpan(){
    const {data,info}=await sharp(directory+'hatchery-bridge.webp').ensureAlpha().raw().toBuffer({resolveWithObject:true});
    for(let y=0;y<info.height;y++)for(let x=0;x<info.width;x++){
        const i=4*(y*info.width+x);
        if(!data[i+3])continue;
        const u=x/info.width,v=y/info.height,gray=.30*data[i]+.55*data[i+1]+.15*data[i+2];
        const end=1-smooth(.055,.145,Math.min(u,1-u));
        const edge=Math.exp(-Math.pow((v-.38)/.08,2))+.5*Math.exp(-Math.pow((v-.77)/.045,2));
        const drift=clamp(.58*end+.54*edge)*smooth(70,195,gray);
        for(let c=0;c<3;c++)data[i+c]=mix(mix(data[i+c],gray,.35)*.9+[1,4,9][c],[215,222,225][c],drift);
    }
    return sharp(data,{raw:info}).png().toBuffer();
}

async function shaftSconce(){
    const source=await sharp(directory+'west-shaft.webp').resize(768).toBuffer();
    const rock=await sharp(source).extract({left:338,top:126,width:61,height:56}).png().toBuffer();
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="92" height="84">${defs}<mask id="stone"><path d="M14 18L35 4 57 10 72 6 85 22 84 69 65 77 26 76 10 63 6 42Z" fill="white" filter="url(#soft)"/></mask><image href="data:image/png;base64,${rock.toString('base64')}" width="92" height="84" mask="url(#stone)"/></svg>`;
    return sharp(Buffer.from(svg)).png().toBuffer();
}

async function winchBed(plan){
    const [,x,y]=plan.props.find(([art])=>art==='hoist');
    const stone=await sharp(directory+'west-shaft.webp').extract({left:292,top:372,width:242,height:102}).png().toBuffer();
    const originX=(x+.5)*32,originY=(y+.9)*32;
    return `<g transform="translate(${originX} ${originY})">
       <defs><clipPath id="plinth"><path d="M-56 -3l11 -11 18 -2 20 3 23 -4 27 5 11 9 -7 10 -20 2 -16 4 -27 -3 -20 1 -16 -4Z"/></clipPath></defs>
       <path d="M-63 6q36 3 65 4t57 -4l-5 9q-43 10 -106 1Z" fill="#4b3930" opacity=".55" filter="url(#soft)"/>
       <g clip-path="url(#plinth)"><image x="-60" y="-18" width="121" height="39" preserveAspectRatio="none" href="data:image/png;base64,${stone.toString('base64')}"/>
       <path d="M-54 -1q20 4 34 2l28 2 26 -3 17 -2" fill="none" stroke="#30251e" stroke-width="3.3"/></g>
       <g stroke-linejoin="round" fill="#514434" stroke="#302920"><path d="M-42 -8l10 -1 5 16 -11 1Z"/><path d="M28 -9l9 -1 8 14 -11 2Z"/></g>
       <g fill="#b6a793"><circle cx="-33" cy="5" r="1.5"/><circle cx="38" cy="4" r="1.5"/></g>
       <path d="M-54 -69L-62 -74l2 -9 9 -4 9 8 -1 7Z" fill="#494239" stroke="#796e58" stroke-width="2"/><circle cx="-54" cy="-78" r="4" fill="#302c25" stroke="#9a8e72"/>
       <path d="M-53 -76Q-35 -54 -7 -29" fill="none" stroke="#302a22" stroke-width="3"/><path d="M-53 -77Q-35 -55 -7 -30" fill="none" stroke="#a28d6b" stroke-width="1.2"/>
     </g>`;
}

async function fixedFixture(plan,mine){
    const [,x,y,w,h]=plan.props.find(([art])=>art===(mine?'shaft-lamp':'hatchery-bridge'));
    const image=mine?await shaftSconce():await notchSpan();
    const centre=x+(mine?.5:1),foot=y+(mine?.9:1.55);
    return `<image x="${(centre-w/2)*32}" y="${(foot-h)*32}" width="${w*32}" height="${h*32}" preserveAspectRatio="none" href="data:image/png;base64,${image.toString('base64')}"/>`;
}

for(const [id,plan] of Object.entries(plans)){
    if(!plan.ridgeDetail)continue;
    const width=plan.rows[0].length*32,height=plan.rows.length*32;
    const mine=id==='west-shaft';
    const banks=await rockyBanks(id,plan.rows,width,height);
    const fixture=mine?(await winchBed(plan))+(await pipeAlcove()):'<path d="M453 431 Q550 446 675 430 L672 477 Q553 492 451 470Z" fill="#18232a" opacity=".46" filter="url(#soft)"/>';
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${defs}${await climbs(plan.rows,!mine)}${fixture}${await fixedFixture(plan,mine)}</svg>`;
    const output=await sharp(banks).composite([{input:Buffer.from(svg)}]).webp({quality:76,alphaQuality:90,effort:6,smartSubsample:true}).toFile(directory+plan.ridgeDetail+'.webp');
    console.log(id,output.size);
}

