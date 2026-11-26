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
