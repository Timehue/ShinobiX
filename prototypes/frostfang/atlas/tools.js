import {goods,trayTop} from './poses.js'

// Small objects are lit like the painted people. Dark edges, a narrow
// highlight and a shared perspective keep them legible in street view.
export function stroke(c,points,width,color) {
  c.beginPath()
  c.moveTo(...points[0])
  for(let k=1;k<points.length;k++)c.lineTo(...points[k])
  c.strokeStyle=color
  c.lineCap='round'
  c.lineJoin='round'
  c.lineWidth=width
  c.stroke()
}
export function dot(c,x,y,rx,ry,color,angle=0) {
  c.beginPath();c.ellipse(x,y,rx,ry,angle,0,Math.PI*2)
  c.fillStyle=color;c.fill()
}
// Place the bottom of the load just inside the lip. The same art and
// registration travel from the crate, through the turn, to the counter.
export function cargoArt(c,images,cargo,x,y,flip=false){
  const [w,h]=goods[cargo]
  c.save()
  c.translate(x,y)
  if(flip)c.scale(-1,1)
  if(cargo==='votive'){
    const glow=c.createRadialGradient(0,-2,.1,0,-2,6.4)
    glow.addColorStop(0,'#ffaf4699');glow.addColorStop(1,'#ff7c1800')
    c.fillStyle=glow;c.fillRect(-7,-9,14,14)
  }
  dot(c,0,.06,w*.46,.45,'#1d110e80')
  if(cargo==='log-bundle')c.drawImage(images.market,194,84,92,66,-w*.5,-h,w,h)
  else c.drawImage(images[cargo],-w*.5,-h,w,h)
  c.restore()
}

function paintCounter(c,images,stand) {
  const {cargo,stocked,cloth=0}=stand
  dot(c,.47,-.18,8.52,2.23,'#17122136')
  dot(c,.24,-.25,6.23,1.29,'#17122168')
  c.drawImage(images.market,cloth%4*96+2,cloth<4?2:84,92,78,-6.54,-11.72,13.08,11.78)
  if(stocked){
    dot(c,0,-9.7,4.85,.89,'#27161a66')
    c.drawImage(images.market,290,84,92,36,-4.12,trayTop-.57,8.24,2.05)
    cargoArt(c,images,cargo,0,trayTop)
  }
}

// Resting goods keep the carrier's paint density as they change hands.
// Each counter changes only twice per round, on pickup and on delivery.
const displays=new WeakMap()
export function counter(c,images,stand) {
  let display=displays.get(stand)
  if(!display){
    const canvas=document.createElement('canvas')
    canvas.width=100;canvas.height=100
    const brush=canvas.getContext('2d')
    brush.setTransform(4,0,0,4,50,88)
    brush.imageSmoothingQuality='high'
    display={canvas,brush,stocked:null}
    displays.set(stand,display)
  }
  if(display.stocked!==stand.stocked){
    display.brush.clearRect(-12.5,-22,25,25)
    paintCounter(display.brush,images,stand)
    display.stocked=stand.stocked
  }
  c.drawImage(display.canvas,stand.x-12.5,stand.y-22,25,25)
}
