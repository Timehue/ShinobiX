import type { Bounds } from './journey-label-layout';

const cache = new WeakMap<HTMLImageElement, Bounds[]>();
const cell = 48;
const full = {left:0, top:0, right:1, bottom:1};

/** Union the four poses in a row. The tag stays steady through breathing and strides.
 * The source sheets are local: one still, four rows of four poses, or 24 rows of eight. */
export function spriteRows(pixels: Uint8ClampedArray, size: number, count: number, height = count) {
    const rows: Bounds[] = [];
    for (let row=0;row<height;row++) {
        let left=size, top=size, right=0, bottom=0;
        for (let y=0;y<size;y++) for (let x=0;x<size*count;x++) {
            if (pixels[((row*size+y)*size*count+x)*4+3]<80) continue;
            left=Math.min(left,x%size); right=Math.max(right,x%size+1);
            top=Math.min(top,y); bottom=Math.max(bottom,y+1);
        }
        rows.push(right ? {left:left/size,right:right/size,top:top/size,bottom:bottom/size} : full);
    }
    return rows;
}

function artworkRows(image: HTMLImageElement, count: number, height = count) {
    const known=cache.get(image);
    if (known) return known;
    let rows:Bounds[]=[];
    if (image.ownerDocument && image.naturalWidth) {
        const canvas=image.ownerDocument.createElement('canvas');
        canvas.width=cell*count;canvas.height=cell*height;
        const c=canvas.getContext('2d',{willReadFrequently:true});
        if (c) {
            try {
                c.drawImage(image,0,0,canvas.width,canvas.height);
                rows=spriteRows(c.getImageData(0,0,canvas.width,canvas.height).data,cell,count,height);
            } catch {
                // Restricted images still receive a label at the edge of the full frame.
            }
        }
    }
    cache.set(image,rows);
    return rows;
}

/** Keep touch geometry independent of transparent margins in the artwork. */
export function spriteInk(image: HTMLImageElement, x: number, feet: number, width: number, height: number,
    frame?: {row:number; mirror:boolean; grid?:[columns:number,rows:number]}): Bounds {
    const r=artworkRows(image,...(frame?.grid??[frame?4:1]) as [number,number?])[frame?.row??0]??full;
    return {
        left:x+((frame?.mirror?1-r.right:r.left)-.5)*width,
        right:x+((frame?.mirror?1-r.left:r.right)-.5)*width,
        top:feet-height*(1-r.top),bottom:feet-height*(1-r.bottom),
    };
}
