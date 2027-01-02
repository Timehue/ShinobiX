import { ivoryMouthInk, plateLayout, swatch } from "./plates.mjs";

// A triangle may fall entirely inside either paint region at a split,
// but interpolation across regions would drag unrelated paint over the
// intervening surface. Check the finished topology after seam duplication,
// including both end caps and both levels of detail.
export function checkPanels({pet,geometry}) {
    const {side,front,mask,charts,id}=pet;
    const layout=plateLayout(side,front,mask,charts,id);
    const {width,height,panels,inlays,top,columns}=layout;
    const boxes=[
        ...Object.values(panels),
        ...Object.values(inlays).map(({left,top,size=swatch})=>({x:left,y:top,w:size,h:size})),
    ];
    if (pet.design?.polar) {
        // The bear's separate enamel, guard hairs, star and muzzle occupy
        // four equal panels alongside nine small equipment swatches.
        for (const source of [layout.side,layout.front]) {
            for (const y of [1140,1652]) {
                const [u,v]=source(source===layout.front?512:0,y);
                boxes.push({x:u*width,y:v*height,w:512,h:512});
            }
        }
        for(let i=0;i<9;i++)boxes.push({
            x:(i%columns)*swatch,y:top+Math.floor(i/columns)*swatch,w:swatch,h:swatch,
        });
    }
    const {index,uv,jawPaint}=geometry;
    const sections=jawPaint ? [...geometry.sections,jawPaint] : geometry.sections;
    const owner=new Uint16Array(uv.length/2);
    // Fur and energy overlays are appended after the authored sections.
    // Their shaders resample underlying colors and do not span face charts.
    for (const {first,count,name} of sections) for(let i=first;i<first+count;i++){
        const x=uv[2*i]*width,y=uv[2*i+1]*height;
        let panel=0;
        for (const box of boxes) {
            panel++;
            if (x>=box.x && x<box.x+box.w && y>=box.y && y<box.y+box.h) {
                owner[i]=panel;
                break;
            }
        }
        // A constant mouth lining is a separate island. Classify only
        // its exact sample, so even a single face crossing onto the lip fails.
        if (id === "mythic-15" && name === "jaw"
            && uv[2*i] === Math.fround(ivoryMouthInk[0]) && uv[2*i+1] === Math.fround(ivoryMouthInk[1])) {
            owner[i] = boxes.length + 1;
        }
        if(!owner[i])throw Error(id+" has unpainted "+name+" vertex "+i);
    }
    for (let i=0;i<index.length;i+=3) {
        const a=owner[index[i]];
        if (a!==owner[index[i+1]] || a!==owner[index[i+2]]) {
            const part=sections.find(p=>index[i]>=p.first && index[i]<p.first+p.count);
            throw Error(id+" crosses paint regions on "+part?.name+" triangle "+i/3);
        }
    }
}
