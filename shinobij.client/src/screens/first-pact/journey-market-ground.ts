import { inMillrace, type JourneyArea, type Tile } from '../../../../shared/first-pact-journey-world';
import { naturalPattern, terrainCanvas } from './journey-materials';
import { noise } from './journey-shore-ground';

// Corners of the built court, measured on the same grid as the shop thresholds.
// The north recess holds the wick trimmer's garden. The south side opens to the street.
const court: Tile[] = [
    [43.25,28.8],[48.9,28.6],[50.3,27.4],[50.45,24.8],[59.25,24.8],
    [59.6,27.5],[67.3,27.7],[67.1,29.6],[64.6,30.8],[61,31.7],
    [56.2,30.9],[51.5,31.2],[47.2,32.25],[43.2,31.1],
];

// The bridge ends interrupt the paving. The west landing turns down to the
// wheel and the drying frames. On the east bank only the shop fronts are paved.
const eastLanding:Tile[]=[[44.4,51.6],[46,50.7],[46.3,48.5],[52.5,48.7],[54,49.6],
    [57.3,48.5],[64.4,47.6],[64.7,49.7],[57,51.4],[53.6,51.7],[49,51.1],[45.3,54.2],[44.4,54]];
const millYard:Tile[]=[[29.7,49.3],[32.7,48.5],[34,50.3],[33.2,51.3],[36.4,51.9],
    [38.7,51.8],[38.7,54],[34.6,54.5],[32.5,58.5],[38.7,58.7],[38.7,64.4],
    [32.4,64.5],[31.5,61.7],[29.2,60.8],[29.4,55.4],[31.2,52.5]];

function distanceInsideCourt(points:Tile[],x:number,y:number){
    let inside=false,nearest=Infinity;
    for(let i=0,j=points.length-1;i<points.length;j=i++){
        const [ax,ay]=points[j],[bx,by]=points[i],dx=bx-ax,dy=by-ay;
        if((ay>y)!==(by>y) && x<ax+(y-ay)*dx/dy)inside=!inside;
        const t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy)));
        nearest=Math.min(nearest,(x-ax-t*dx)**2+(y-ay-t*dy)**2);
    }
    return Math.sqrt(nearest)*(inside?1:-1);
}

export function paintTownPaving(patch:HTMLCanvasElement, kit:HTMLImageElement, area:JourneyArea, ox:number, oy:number, px:number,restored:boolean){
    const ctx=patch.getContext('2d')!;
    const right=ox+patch.width/px, bottom=oy+patch.height/px;
    const mill=area.id==='reedglass-town';
    const paving=naturalPattern(ctx,kit,0,2,mill?280:178), gravel=naturalPattern(ctx,kit,3,2,111);
    ctx.save();
    ctx.setTransform(1,0,0,1,-ox*px,-oy*px);
    function outline(points:Tile[]){
        ctx.beginPath();ctx.moveTo(points[0][0]*px,points[0][1]*px);
        for(const [x,y] of points.slice(1))ctx.lineTo(x*px,y*px);
        ctx.closePath();
    }
    if(area.kind==='town' && (mill ? right>27 && ox<68 && bottom>46 && oy<67 : right>40 && ox<71 && bottom>22 && oy<37)){
        // Cart traffic has pulled stones loose along the south edge, while the
        // stonework at the shops stays close-set. Masks meet in world space.
        const samples=10,mask=terrainCanvas((right-ox)*samples,(bottom-oy)*samples);
        const brush=mask.getContext('2d')!,stone=brush.createImageData(mask.width,mask.height);
        const grit=brush.createImageData(mask.width,mask.height);
        for(let y=0;y<mask.height;y++)for(let x=0;x<mask.width;x++){
            const wx=ox+(x+.5)/samples,wy=oy+(y+.5)/samples;
            if(mill&&inMillrace(Math.floor(wx),Math.floor(wy)))continue;
            const wear=mill?.78:Math.max(0,Math.min(1,(wy-27.7)/3.4));
            const mottling=noise(wx*.76,wy*.9)-.5;
            const chips=noise(wx*3.2,wy*4.1)-.5;
            const points=mill?(wx<41?millYard:eastLanding):court;
            const depth=distanceInsideCourt(points,wx,wy)+mottling*(.65+wear*2.8)+chips*(.50+wear);
            const alpha=(y*mask.width+x)*4+3;
            grit.data[alpha]=(depth+1.4)*133;
            stone.data[alpha]=(depth+.40)/(.55+wear*1.35)*255;
            if(depth>0 && wear>.18)stone.data[alpha]-=Math.max(0,mottling+.15)*wear*108;
        }
        const layer=terrainCanvas(patch.width,patch.height),ink=layer.getContext('2d')!;
        function apply(fill:CanvasPattern,alpha:ImageData,opacity:number){
            brush.putImageData(alpha,0,0);
            ink.setTransform(1,0,0,1,-ox*px,-oy*px);
            ink.globalCompositeOperation='source-over';ink.fillStyle=fill;
            ink.fillRect(ox*px,oy*px,layer.width,layer.height);
            ink.resetTransform();ink.globalCompositeOperation='destination-in';
            ink.drawImage(mask,0,0,layer.width,layer.height);
            ctx.globalAlpha=opacity;ctx.drawImage(layer,ox*px,oy*px);ctx.globalAlpha=1;
        }
        apply(gravel,grit,mill?.68:.41);apply(paving,stone,mill?.7:.77);
    }
    // A damp ring and the spill by the bucket make the restored well readable
    // from across the bridge, including with sound or movement disabled.
    if(mill&&restored&&ox<35&&right>30&&oy<51&&bottom>49){
        ctx.save();ctx.translate(32.52*px,49.94*px);ctx.scale(1,.29);
        const wet=ctx.createRadialGradient(0,0,.3*px,0,0,1.8*px);
        wet.addColorStop(0,'#31484399');wet.addColorStop(.72,'#40544b60');wet.addColorStop(1,'#47534900');
        ctx.fillStyle=wet;ctx.fillRect(-2*px,-2*px,4*px,4*px);ctx.restore();
    }
    for(const b of area.buildings){
        // These shop steps are part of the masonry sprite and land directly on the court.
        if(!mill&&(b.art==='market'||b.art==='wickbridge-workshop'))continue;
        const x=b.x+.5, toe=b.y+.88, half=b.width*.47;
        if(right<x-half-1||ox>x+half+1||bottom<toe-1.6||oy>toe+1.25)continue;
        if(mill){
            // Each facade already has a painted sill. Keep its shadow on the
            // earth, including where the waterwheel overhangs the channel.
            const end=b.art==='mill'?38.8:x+half;
            const middle=(x-half+end)/2, radius=(end-x+half)/2;
            ctx.save();ctx.translate(middle*px,(toe-.12)*px);ctx.scale(radius*px,.57*px);
            const contact=ctx.createRadialGradient(0,0,0,0,0,1);
            contact.addColorStop(0,'rgba(49,38,26,.45)');
            contact.addColorStop(.66,'rgba(62,49,34,.27)');
            contact.addColorStop(1,'rgba(62,49,34,0)');
            ctx.fillStyle=contact;ctx.fillRect(-1,-1,2,2);ctx.restore();
            continue;
        }
        // Outside the court, gravel catches water from the eaves and a few flags lead to the door.
        const end=x+half+.1;
        outline([[x-half-.15,toe-1.3],[end,toe-1.2],[end,toe+.39],
            [end-.5,toe+.49],[x-half+.36,toe+.43],[x-half-.13,toe+.26]]);
        ctx.globalAlpha=.48;ctx.fillStyle=gravel;ctx.fill();ctx.globalAlpha=1;
        const door=x+(b.art==='siv-house'||b.art==='home'?-b.width*.16:0);
        const span=1.05;
        outline([[door-span,toe-.3],[door+span,toe-.3],[door+span+.12,toe+.79],
            [door+span-.16,toe+.88],[door-span-.09,toe+.81]]);
        ctx.fillStyle=paving;ctx.fill();
    }
    ctx.restore();
}
