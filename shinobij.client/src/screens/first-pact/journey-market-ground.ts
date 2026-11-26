import { type JourneyArea, type Tile } from '../../../../shared/first-pact-journey-world';
import { naturalPattern } from './journey-materials';

export function paintTownPaving(patch:HTMLCanvasElement, kit:HTMLImageElement, area:JourneyArea, ox:number, oy:number, px:number){
    const ctx=patch.getContext('2d')!;
    const right=ox+patch.width/px, bottom=oy+patch.height/px;
    const paving=naturalPattern(ctx,kit,0,2,178), gravel=naturalPattern(ctx,kit,3,2,111);
    ctx.save();
    ctx.setTransform(1,0,0,1,-ox*px,-oy*px);
    function outline(points:Tile[]){
        ctx.beginPath();ctx.moveTo(points[0][0]*px,points[0][1]*px);
        for(const [x,y] of points.slice(1))ctx.lineTo(x*px,y*px);
        ctx.closePath();
    }
    for(const b of area.buildings){
        // These shop steps are part of the masonry sprite and land directly on the court.
        if(b.art==='market'||b.art==='wickbridge-workshop')continue;
        const x=b.x+.5, toe=b.y+.88, half=b.width*.47;
        if(right<x-half-1||ox>x+half+1||bottom<toe-1.6||oy>toe+1.25)continue;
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
