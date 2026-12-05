import { sectorFloorLayout } from './sector-floor-layout';
import { sectorBannerColor } from './sector-banner-state';
export { sectorBannerRevision,setSectorBannerOwners } from './sector-banner-state';
/** Hanging cloth bounds in the regional stronghold paintings, relative to the
 * upper-left corner of the solid footprint on a 1024px floor. */
const strongholdCloths: Readonly<Record<string, readonly (readonly number[])[]>> = {
    stormveil: [[81,104,14,28],[137,104,14,28]],
    ashenleaf: [[78,102,13,15],[100,102,13,15]],
    moonshadow: [[87,101,14,14],[114,101,14,14]],
    frostfang: [[57,103,11,22],[134,103,11,22]],
};
export function sectorBannerRegions(sector:number) {
    const layout=sectorFloorLayout(sector),site=layout?.sites.stronghold;
    if(!site)return [];
    const boxes=strongholdCloths[layout.region]??[];
    return boxes.map(([x,y,w,h])=>[Math.round(site.footprint[0]*1024/12)+x,Math.round(site.footprint[1]*1024/12)+y,w,h]);
}
/** Re-dye existing blue/plum cloth once when a cached painting is made.
 * Keep its luminance (folds, dirt, shadows) and low-chroma embroidered crest.
 * Reads are tiny authored cloth rectangles, never the whole floor or each frame. */
export function tintSectorBanners(context:CanvasRenderingContext2D,sector:number,size:number) {
    const color=sectorBannerColor(sector),rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16));
    const oliveCloth=sectorFloorLayout(sector)?.region==='ashenleaf';
    const luminance=(r:number,g:number,b:number)=>r*.2126+g*.7152+b*.0722,target=luminance(...rgb as [number,number,number]);
    for(const box of sectorBannerRegions(sector)) {
        const [x,y,w,h]=box.map(n=>Math.round(n*size/1024)),pixels=context.getImageData(x,y,w,h);
        for(let i=0;i<pixels.data.length;i+=4) {
            const [r,g,b]=pixels.data.subarray(i,i+3),chroma=Math.max(r,g,b)-Math.min(r,g,b);
            const light=luminance(r,g,b);
            const cloth=oliveCloth ? g>b*1.12&&r<g*1.23 : b>=g*1.02&&(r>=g*1.04||b>=r*1.15);
            if(light>(oliveCloth?110:95)||chroma<=8||!cloth)continue;
            const amount=Math.min(1,(chroma-8)/8),dyed=rgb.map(v=>light*(.35+.65*v/target));
            // A strongly saturated dye (Cinderhold's red) asks for more than 255 in
            // one channel on bright cloth. Pull such a pixel toward its own grey
            // just far enough to fit: the luminance stays exact, only chroma gives.
            // (No channel can go below 0: light >= 0 and every factor is positive.)
            let fit=1;
            for(const v of dyed)if(v>255)fit=Math.min(fit,(255-light)/(v-light));
            for(let c=0;c<3;c++)pixels.data[i+c]=pixels.data[i+c]*(1-amount)+(light+(dyed[c]-light)*fit)*amount;
        }
        context.putImageData(pixels,x,y);
    }
}
