import type { JourneyArea } from '../shared/first-pact-journey-world';
import { landscape } from '../shinobij.client/src/screens/first-pact/journey-landscape';
import { noise } from '../shinobij.client/src/screens/first-pact/journey-shore-ground';

function mooringLine(c:CanvasRenderingContext2D,x:number,y:number,cx:number,cy:number,endX:number,endY:number){
    c.lineCap='round';
    c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(cx,cy,endX,endY);
    for(const [color,width] of [['#413a2a',.09],['#c1a47a',.046]] as const){
        c.strokeStyle=color;c.lineWidth=width;c.stroke();
    }
}

export function paintCoastalLandings(patch:HTMLCanvasElement, wood:HTMLImageElement,
    area:JourneyArea,restored:boolean,ox:number,oy:number,px:number){
    const right=ox+patch.width/px,bottom=oy+patch.height/px;
    // Each landing has a shoreward walk and a crosswise head. Their timber
    // courses turn at the joint even where an eight-tile cache patch cuts it.
    const [west,east,topDeck,lastDeck,head]=area.id==='ropewalk'?[44,48,17,19,20]:area.id==='salt-pans'?[26,44,19,24,22]:ox<48?[21,37,65,71,69]:ox<128?[96,120,66,79,77]:[137,156,66,74,72];
    if(right<west-1||ox>east+2||bottom<topDeck-1||oy>lastDeck+2)return;
    const c=patch.getContext('2d')!,ground=landscape(area,restored).material;
    const deck=(x:number,y:number)=>x>=west&&x<=east&&y>=topDeck&&y<=lastDeck&&ground[y*area.width+x]==='deck';
    const water=(x:number,y:number)=>ground[y*area.width+x]==='water';
    c.save();c.setTransform(1,0,0,1,-ox*px,-oy*px);
    // Use strips from individual boards in the timber atlas. Butt joints,
    // nails and grain stay anchored to a course as it crosses a cache seam.
    const cell=wood.naturalWidth/4;
    for(const finger of [false,true]){
        c.save();c.beginPath();
        for(let y=oy;y<bottom;y++)for(let x=ox;x<right;x++){
            if(deck(x,y)&&(y<head)===finger)c.rect(x*px,y*px,px,px);
        }
        c.clip();
        if(!finger)c.transform(0,1,-1,0,0,0);
        const u0=finger?ox:oy,u1=finger?right:bottom,v0=finger?oy:-right,v1=finger?bottom:-ox;
        const breadth=.41,length=3.65;
        for(let row=Math.floor(v0/breadth);row*breadth<v1;row++){
            const shift=(row%3)*length/3;
            for(let i=Math.floor((u0-shift)/length);i*length+shift<u1;i++){
                const u=(i*length+shift)*px,v=row*breadth*px,w=length*px,h=breadth*px;
                const n=noise(i*1.91,row*2.17);
                c.drawImage(wood,(3.02+n*.20)*cell,(.12+Math.floor(n*12)*.059)*cell,.74*cell,.029*cell,u,v,w,h);
                c.fillStyle=finger?'rgba(35,51,48,.34)':'rgba(60,54,42,.17)';c.fillRect(u,v,w,h);
                c.fillStyle='#302e27aa';c.fillRect(u,v,w,.025*px);c.fillRect(u,v,.026*px,h);
                c.fillStyle='#b3a58a75';c.fillRect(u+.035*px,v+.035*px,w-.07*px,.018*px);
                c.fillStyle='#38352cbf';c.fillRect(u+.105*px,v+.095*px,.046*px,.047*px);
                c.fillRect(u+w-.15*px,v+h-.14*px,.046*px,.047*px);
            }
        }
        c.restore();
    }
    // The exposed beam and fenders stand proud of the planks. Paint from
    // neighboring cells too, so the wet foot survives a patch boundary.
    c.scale(px,px);
    for(let y=Math.max(topDeck,oy-1);y<Math.min(lastDeck+1,bottom+1);y++)for(let x=Math.max(west,ox-1);x<Math.min(east+1,right+1);x++){
        if(!deck(x,y))continue;
        if(water(x+1,y)){
            c.fillStyle='#1936335c';c.fillRect(x+1,y+.18,.21,1);
            c.fillStyle='#594b36';c.fillRect(x+1,y,.095,1);
        }
        if(!water(x,y+1))continue;
        const lip=y+1;
        const shade=c.createLinearGradient(0,lip,0,lip+.65);
        shade.addColorStop(0,'#183431ba');shade.addColorStop(1,'#18343100');
        c.fillStyle=shade;c.fillRect(x+.08,lip,1,.65);
        c.drawImage(wood,3.05*cell,(.2+x%3*.1)*cell,.75*cell,.03*cell,x,lip,1,.22);
        c.fillStyle='#302a228c';c.fillRect(x,lip,1,.22);
        if(x%3!==1)continue;
        const post=x+.5;
        c.fillStyle='#abc1ac66';c.beginPath();c.ellipse(post,lip+.53,.26,.045,0,0,Math.PI*2);c.fill();
        c.fillStyle='#534c3f';c.fillRect(post-.12,lip-.13,.24,.65);
        c.fillStyle='#9b8c72';c.fillRect(post-.09,lip-.1,.05,.48);
        c.fillStyle='#38413b';c.fillRect(post-.12,lip+.37,.24,.16);
        c.fillStyle='#b1a084';c.beginPath();c.ellipse(post,lip-.13,.12,.055,0,0,Math.PI*2);c.fill();
    }
    if(west===21)mooringLine(c,25.5,72.12,27,72.68,28.5,72.12);
    c.restore();
}
