// The quarry crew serves lunch through the right-hand bay. Both shutter states
// share the same posts, sill and footprint, so the hatch stays put when it opens.
export function drawLunchShed(c:CanvasRenderingContext2D, roof:HTMLImageElement, kitchen:HTMLImageElement,
    shutters:HTMLImageElement, served:boolean, x:number, y:number, width:number, height:number){
    c.save();
    c.translate(x-width/2,y-height);
    c.scale(width/354,height/241);
    c.drawImage(roof,0,0,354,241);
    // Inset the cookfire and stone wall behind the original timber lintel.
    c.drawImage(kitchen,15,138,229,63,36,146,281,82);
    const cell=shutters.naturalWidth/4;
    const row=served?3:1;
    c.drawImage(shutters,3*cell+cell*.09,(row+.20)*cell,cell*.82,cell*.71,198,106,101,99);
    c.restore();
}

// The staircase is set into the same broken shelf as the one on Echo Cut. Use
// the stair flight from the west shaft at its foot, where the two maps join.
export function drawQuarrySteps(c:CanvasRenderingContext2D, shelf:HTMLImageElement, shaft:HTMLImageElement, mouth:HTMLImageElement,
    open:boolean,x:number,y:number,width:number,height:number){
    c.save();c.translate(x-width/2,y-height);c.scale(width/250,height/118);
    c.drawImage(shelf,0,14,250,97);
    // Keep the lamp and the dark passage. Its upper lip sits behind the cut
    // rock and its floor meets the highest tread, visible from the lunch lane.
    c.save();
    c.beginPath();c.moveTo(48,94);c.lineTo(52,61);c.lineTo(63,37);c.lineTo(82,23);
    c.lineTo(109,19);c.lineTo(133,34);c.lineTo(144,72);c.lineTo(137,96);
    c.closePath();c.clip();c.drawImage(mouth,49,20,150,136,42,13,109,90);c.restore();
    c.beginPath();c.moveTo(52,108);c.lineTo(69,92);c.lineTo(76,82);c.lineTo(91,79);
    c.lineTo(119,79);c.lineTo(131,86);c.lineTo(143,103);c.lineTo(148,114);
    c.lineTo(130,118);c.lineTo(65,118);c.closePath();c.clip();
    c.drawImage(shaft,18,419,148,110,51,76,101,42);
    if(!open){
        c.beginPath();c.moveTo(80,85);c.quadraticCurveTo(99,95,128,83);
        c.lineWidth=2.5;c.strokeStyle='#423525';c.stroke();
        c.lineWidth=1;c.strokeStyle='#ba9664';c.stroke();
    }
    c.restore();
}
