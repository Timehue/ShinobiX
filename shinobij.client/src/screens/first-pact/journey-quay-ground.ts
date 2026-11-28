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
