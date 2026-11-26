import type { JourneyArea } from '../../../../shared/first-pact-journey-world';
import { landscape } from './journey-landscape';
import { naturalPattern, terrainCanvas } from './journey-materials';
import { noise } from './journey-shore-ground';

// The upper edge rests on the bank. Only the loading platform and the fingers
// below it are on piles. Keep the water visible through the intervening slips.
export function onHarborQuay(x:number,y:number,east:number){
    return x>=15&&x<=east&&y>=52&&y<=64;
}

// At high water the links sag just above the surface between the channel piles.
// Once lowered, only the wet ends hang from the iron collars.
export function drawHarborChain(c:CanvasRenderingContext2D,x:number,y:number,size:number,lowered:boolean){
    c.save();c.translate(x,y);c.scale(size,size);
    const span=12;
    for(let n=0;n<=48;n++){
        if(lowered&&n>2&&n<46)continue;
        const t=n/48,drop=lowered?Math.min(n,48-n)*.24:.53*Math.sin(t*Math.PI);
        c.beginPath();c.ellipse(span*t,drop,.157,n%2?.033:.075,lowered?(t<.5?.67:-.67):.14*Math.cos(t*Math.PI),0,2*Math.PI);
        c.strokeStyle='#343732';c.lineWidth=.065;c.stroke();
        c.strokeStyle='#a2977b';c.lineWidth=.023;c.stroke();
    }
    for(const dx of [0,span]){
        c.fillStyle='#25444080';c.beginPath();c.ellipse(dx+.09,.75,.32,.12,-.18,0,2*Math.PI);c.fill();
        c.fillStyle='#584b38';c.fillRect(dx-.13,-.26,.26,.99);
        c.fillStyle='#8f7757';c.fillRect(dx-.11,-.26,.065,.93);
        c.fillStyle='#484742';c.fillRect(dx-.15,-.09,.30,.14);
        c.fillStyle='#aca186';c.beginPath();c.ellipse(dx,-.26,.13,.065,0,0,2*Math.PI);c.fill();
    }
    c.restore();
}

// Three boards with four cleats, seen from shore or from the deck.
export function drawBoardingPlank(c:CanvasRenderingContext2D,wood:HTMLImageElement|null){
    c.fillStyle='#28342e70';c.fillRect(.06,-.22,1.92,.7);
    for(let board=0;board<3;board++){
        const v=-.36+board*.24;
        c.fillStyle='#665940';c.fillRect(0,v,1.95,.234);
        if(wood){
            const cell=wood.naturalWidth/4;
            c.drawImage(wood,3.1*cell,(.2+board*.12)*cell,.72*cell,.03*cell,0,v,1.95,.227);
        }
    }
    for(const u of [.14,.67,1.2,1.73]){
        c.fillStyle='#463a2f';c.fillRect(u+.02,-.35,.08,.71);
        c.fillStyle='#aa9672';c.fillRect(u,-.36,.07,.7);
    }
}

function mooringLine(c:CanvasRenderingContext2D,x:number,y:number,cx:number,cy:number,endX:number,endY:number){
    c.lineCap='round';
    c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(cx,cy,endX,endY);
    for(const [color,width] of [['#413a2a',.09],['#c1a47a',.046]] as const){
        c.strokeStyle=color;c.lineWidth=width;c.stroke();
    }
}

// Local coordinates follow the hull's painted stern and the outside of the jetty.
export function drawFerryLines(c:CanvasRenderingContext2D,x:number,y:number,size:number,wood:HTMLImageElement|null,cleatY=-.55){
    c.save();c.translate(x,y);c.scale(size,size);
    c.save();c.translate(-2.88,-1.82);c.rotate(.15);
    drawBoardingPlank(c,wood);
    c.restore();
    mooringLine(c,-2.66,cleatY,-2.04,(cleatY-.21)/2,-1.55,-.84);
    c.fillStyle='#695b43';c.beginPath();c.ellipse(-2.66,cleatY-.02,.105,.079,0,0,Math.PI*2);c.fill();
    c.restore();
}

export function paintHarborQuay(patch:HTMLCanvasElement, wood:HTMLImageElement, shore:HTMLImageElement,
    area:JourneyArea,restored:boolean,ox:number,oy:number,px:number){
    const right=ox+patch.width/px,bottom=oy+patch.height/px;
    const coast=area.id==='saltwake-road';
    // Each landing has a shoreward walk and a crosswise head. Their timber
    // courses turn at the joint even where an eight-tile cache patch cuts it.
    const [west,east,topDeck,lastDeck,head]=!coast?[15,area.district===4?95:82,54,64,57]:
        ox<48?[21,37,65,71,69]:ox<128?[96,120,66,79,77]:[137,156,66,74,72];
    if(right<west-1||ox>east+2||bottom<(coast?topDeck-1:46)||oy>lastDeck+2)return;
    const c=patch.getContext('2d')!,ground=landscape(area,restored).material;
    const deck=(x:number,y:number)=>x>=west&&x<=east&&y>=topDeck&&y<=lastDeck&&ground[y*area.width+x]==='deck';
    const water=(x:number,y:number)=>ground[y*area.width+x]==='water';
    c.save();c.setTransform(1,0,0,1,-ox*px,-oy*px);
    if(!coast&&oy<55){
        // Where handcarts turn between the two counters, the packed shore
        // widens into a gravel yard. Its northern edge wears back into grass.
        const apron=terrainCanvas(patch.width,patch.height),ink=apron.getContext('2d')!;
        ink.translate(-ox*px,-oy*px);
        ink.fillStyle=naturalPattern(ink,shore,1,2,166);
        ink.fillRect(ox*px,oy*px,patch.width,patch.height);
        const samples=8,mask=terrainCanvas((right-ox)*samples,(bottom-oy)*samples);
        const brush=mask.getContext('2d')!,coverage=brush.createImageData(mask.width,mask.height);
        for(let y=0;y<mask.height;y++)for(let x=0;x<mask.width;x++){
            const wx=ox+(x+.5)/samples,wy=oy+(y+.5)/samples;
            const yard=Math.max(0,Math.min(1,(wx-41)/4,(70-wx)/4));
            const edge=52.7-yard*3.55+(noise(wx*.71,wy*.67)-.5)*1.5;
            const depth=Math.min(wy-edge,wx-15,east+1-wx,54.6-wy);
            coverage.data[(y*mask.width+x)*4+3]=(depth+.3)*244;
        }
        brush.putImageData(coverage,0,0);ink.resetTransform();
        ink.globalCompositeOperation='destination-in';ink.drawImage(mask,0,0,apron.width,apron.height);
        c.drawImage(apron,ox*px,oy*px);
    }
    // Use strips from individual boards in the timber atlas. Butt joints,
    // nails and grain stay anchored to a course as it crosses a cache seam.
    const cell=wood.naturalWidth/4;
    for(const finger of [false,true]){
        c.save();c.beginPath();
        for(let y=oy;y<bottom;y++)for(let x=ox;x<right;x++){
            if(deck(x,y)&&(coast?y<head:y>=head)===finger)c.rect(x*px,y*px,px,px);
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
    if(coast&&west===21)mooringLine(c,25.5,72.12,27,72.68,28.5,72.12);
    c.restore();
}
