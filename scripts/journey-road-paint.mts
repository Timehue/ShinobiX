import type {JourneyArea} from '../shared/first-pact-journey-world';

export function roadWear(area:JourneyArea,won:boolean,pixels:number,lock:(x:number,y:number)=>number=()=>1){
    const width=area.width*pixels,height=area.height*pixels;
    // Round bends before rasterizing. Limit the setback so the painted track
    // always passes through a turn in the existing walking corridor.
    const distance=new Float32Array(width*height).fill(99);
    for(const trail of area.trails){
        if(trail.seal!==undefined&&!won)continue;
        let points=trail.tiles.map(([x,y])=>[x+.5,y+.5]);
        for(let pass=0;pass<2;pass++){
            const next=[points[0]];
            for(let k=0;k<points.length-1;k++){
                const a=points[k],b=points[k+1],dx=b[0]-a[0],dy=b[1]-a[1],cut=Math.min(.25,2.5/(Math.hypot(dx,dy)||1));
                next.push([a[0]+dx*cut,a[1]+dy*cut],[b[0]-dx*cut,b[1]-dy*cut]);
            }
            next.push(points.at(-1)!);points=next;
        }
        for(let i=1;i<points.length;i++){
            const a=points[i-1],b=points[i],dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
            for(let k=0;k<=Math.ceil(length*pixels);k++){
                const t=k/(Math.ceil(length*pixels)||1),u=a[0]+dx*t,v=a[1]+dy*t;
                const bend=lock(u,v)*Math.min(1.41,trail.radius*.69)*(Math.sin(u*.24+v*.23)+.25*Math.cos(u*.87-v*.57));
                const cx=(u-dy/(length||1)*bend)*pixels,cy=(v+dx/(length||1)*bend)*pixels;
                const radius=(trail.radius>=2?1.30:.86)+.33*Math.cos(u*.32+v*.19)+.12*Math.sin(u*.62-v*.21);
                for(let y=Math.max(0,Math.floor(cy-17));y<Math.min(height,cy+18);y++)for(let x=Math.max(0,Math.floor(cx-17));x<Math.min(width,cx+18);x++){
                    const j=y*width+x;distance[j]=Math.min(distance[j],Math.hypot(x-cx,y-cy)/pixels-radius);
                }
            }
        }
    }
    return distance;
}
