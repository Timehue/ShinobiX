import { hollowTile, hollowWalkable } from '../../../../shared/wick-hollow';
import type { JourneyArea } from '../../../../shared/first-pact-journey-world';

// Frame, lid and treads share the floor materials used inside the picking shed.
export function drawCellarHatch(c:CanvasRenderingContext2D, tiles:HTMLImageElement, x:number,y:number,size:number,open:boolean){
    const cell=tiles.naturalWidth/2;
    c.save();c.translate(x,y);c.scale(size,size);
    c.fillStyle='#362f26';c.fillRect(-.79,-.78,1.58,.78);
    c.drawImage(tiles,0,cell,cell,cell,-.75,-.75,1.5,.72);
    c.fillStyle='#171716';c.fillRect(-.61,-.65,1.22,.53);
    if(open){
        for(let i=0;i<3;i++){
            c.fillStyle=['#4f473b','#746955','#9b8f75'][i];
            c.fillRect(-.60,-.45+i*.13,1.20,.09);
        }
    }
    const top=open?-1.22:-.65;
    c.drawImage(tiles,0,0,cell,cell,-.62,top,1.24,.54);
    c.fillStyle='#514637';
    for(const left of [-.47,.40])c.fillRect(left,top+.02,.07,.5);
    c.strokeStyle='#28251e';c.lineWidth=.04;c.beginPath();
    c.ellipse(0,top+.40,.075,.045,0,0,Math.PI*2);c.stroke();c.restore();
}

// Build the stationary terrain layer once. Actors, combat triggers and camera
// movement stay in tile coordinates, as they do on the roads outside.
let terrain:HTMLCanvasElement | undefined;
export function hollowTerrain(area:JourneyArea, atlas:HTMLImageElement) {
    if(terrain)return terrain;
    const tileSize=32, quarter=atlas.naturalWidth/2, patch=quarter/4;
    const layer=document.createElement('canvas');
    layer.width=area.width*tileSize;layer.height=area.height*tileSize;
    const c=layer.getContext('2d')!;
    function material(index:number,x:number,y:number){
        const flipX=(x&4)!==0,flipY=index!==3 && (y&4)!==0;
        const u=(index%2)*quarter+(flipX?3-x%4:x%4)*patch;
        const v=Math.floor(index/2)*quarter+(flipY?3-y%4:y%4)*patch;
        c.save();c.translate((x+Number(flipX))*tileSize,(y+Number(flipY))*tileSize);
        c.scale(flipX?-1:1,flipY?-1:1);c.drawImage(atlas,u,v,patch,patch,0,0,tileSize,tileSize);c.restore();
    }
    for(let y=0;y<area.height;y++)for(let x=0;x<area.width;x++){
        const tile=hollowTile(x,y),north=hollowTile(x,y-1),south=hollowTile(x,y+1);
        const px=x*tileSize,py=y*tileSize;
        if(tile===' '){
            let rim=false;
            for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if(hollowTile(x+dx,y+dy)!==' ')rim=true;
            if(!rim && hollowTile(x,y+2)===' ')continue;
            material(south!==' '?3:1,x,y);
            c.fillStyle=south!==' '?'#100e1844':'#0e101666';c.fillRect(px,py,32,32);
            if(south!==' '){c.fillStyle='#a99b7c80';c.fillRect(px,py,32,2);c.fillStyle='#16171aca';c.fillRect(px,py+28,32,4);}
            continue;
        }
        const water=tile==='~'||tile==='o';
        material(water?2:0,x,y);
        if(water && hollowWalkable(north) && north!=='o'){
            c.fillStyle='#152229b5';c.fillRect(px,py,32,5);c.fillStyle='#77b3b380';c.fillRect(px,py+5,32,1);
        }
        if(tile==='o'){
            const offset=Math.sin(x*2.4)*3;
            c.save();c.beginPath();c.moveTo(px+2,py+10+offset);
            c.quadraticCurveTo(px+12,py+5+offset,px+25,py+6-offset);
            c.lineTo(px+31,py+15);c.lineTo(px+27,py+23-offset);
            c.quadraticCurveTo(px+16,py+30-offset,px+3,py+24+offset);
            c.lineTo(px,py+18);c.closePath();
            c.fillStyle='#263035';c.fill();c.clip();material(0,x,y);
            c.strokeStyle='#c0b69c';c.lineWidth=2;c.stroke();c.restore();
        }
        if(tile===':'){
            for(let i=0;i<4;i++){c.fillStyle='#272728ab';c.fillRect(px,py+i*8+5,32,3);c.fillStyle='#c0b497a8';c.fillRect(px,py+i*8,32,2);}
        }
        if(north===' '){
            const shade=c.createLinearGradient(0,py,0,py+15);
            shade.addColorStop(0,'#090d17aa');shade.addColorStop(1,'transparent');
            c.fillStyle=shade;c.fillRect(px,py,32,15);
        }
    }
    terrain=layer;
    return layer;
}
