import sharp from 'sharp';

export function sample(knots:number[][],at:number){
    const i=knots.findIndex(([world])=>world>=at);
    if(i<1)return knots[i===0?0:knots.length-1][1];
    const [a,u]=knots[i-1],[b,v]=knots[i];
    return u+(v-u)*(at-a)/(b-a);
}
export const readPlate=(file:string)=>sharp(file).removeAlpha().raw().toBuffer({resolveWithObject:true});
export function color(plate:Awaited<ReturnType<typeof readPlate>>,u:number,v:number,k:number){
    const {data,info}=plate,x=Math.max(0,Math.min(1,u))*(info.width-1),y=Math.max(0,Math.min(1,v))*(info.height-1);
    const ix=Math.min(info.width-2,Math.floor(x)),iy=Math.min(info.height-2,Math.floor(y)),fx=x-ix,fy=y-iy;
    const n=(iy*info.width+ix)*3+k,row=3*info.width;
    return (data[n]*(1-fx)+data[n+3]*fx)*(1-fy)+(data[n+row]*(1-fx)+data[n+row+3]*fx)*fy;
}
