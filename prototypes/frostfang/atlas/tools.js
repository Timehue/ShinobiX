import {goods,stock} from './poses.js'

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
function rect(c,x,y,w,h,r,color){
  c.beginPath();c.roundRect(x,y,w,h,r)
  c.fillStyle=color;c.fill()
}

function wood(c,w) {
  const end=w*.5-.93
  for(const [x,y,len,tint] of [[-.05,-1.24,.29,'#825039'],[-.27,.74,.32,'#69432f'],[.17,-.22,0,'#956643'],[.48,1.13,.42,'#624132']]){
    const a=-end+x+len,b=end+x
    stroke(c,[[a,y],[b,y]],2.13,'#33231f')
    stroke(c,[[a,y],[b,y]],1.73,tint)
    stroke(c,[[a,y-.55],[b,y-.55]],.33,'#d1a367')
    dot(c,b,y,.91,.98,'#40291f')
    dot(c,b-.04,y-.03,.66,.76,'#d1a268')
    dot(c,b+.02,y,.29,.34,'#875334')
  }
  for(const x of [-w*.26,w*.2]){
    const rope=[[x+.32,-2.09],[x-.17,-.58],[x+.08,1.72],[x+.48,2.08]]
    stroke(c,rope,1.05,'#3a271e')
    stroke(c,rope,.68,'#b58956')
    stroke(c,rope.slice(0,2),.24,'#efd6a6')
  }
}

export function cargoArt(c,images,prop,flip=false) {
  const {x,y,w,h,cargo,angle,handle}=prop
  c.save();c.translate(x,y);c.rotate(angle)
  if(handle){
    c.beginPath()
    c.moveTo(-.44*w,.24)
    c.bezierCurveTo(-.42*w,-handle*1.33,.42*w,-handle*1.33,.44*w,.24)
    for(const [weight,tint] of [[1.08,'#3e2a20'],[.58,'#c19458'],[.18,'#f5d9a5']]){
      c.lineWidth=weight;c.strokeStyle=tint;c.stroke()
    }
  }
  if(cargo==='log-bundle'){
    if(flip)c.scale(-1,1)
    wood(c,w)
  }else{
    if(cargo==='votive') {
      const glow=c.createRadialGradient(0,-2,.1,0,-2,6.4)
      glow.addColorStop(0,'#ffaf4699');glow.addColorStop(1,'#ff7c1800')
      c.fillStyle=glow;c.fillRect(-7,-9,14,14)
    }
    if(flip)c.scale(-1,1)
    c.drawImage(images[cargo],-w*.5,-h*.5,w,h)
    if(handle)for(const edge of [-1,1]){
      const u=edge*w*.42
      stroke(c,[[u,-.9],[u,.45]],.63,'#483324')
      dot(c,u,-.13,.24,.23,'#d9af6c')
    }
  }
  c.restore()
}

export function satchel(c,pose){
  const {near,far}=pose
  const [x,y]=near.shoulder
  const center=[x+.18,y+7.3]
  const diagonal=[[far.shoulder[0]-.28,far.shoulder[1]-.38],center]
  stroke(c,diagonal,1.33,'#33211d')
  stroke(c,diagonal,.91,'#845338')
  stroke(c,diagonal,.24,'#bb8a55')
  c.save()
  c.translate(...center);c.rotate(.095)
  rect(c,-2.96,-2.3,6.18,4.97,.8,'#351f18')
  rect(c,-2.59,-2.04,5.4,4.33,.5,'#734832')
  rect(c,-2.72,-2.21,5.78,2.59,.73,'#4f3125')
  stroke(c,[[-2.35,-.38],[0,.12],[2.5,-.38]],.28,'#ae7a4a')
  rect(c,-.34,-.51,.81,1.45,.16,'#c99e5d')
  dot(c,.06,-.08,.23,.24,'#fff2bb')
  c.restore()
}

export function strawBroom(c,{toe,top,brushing,stroke:arc}){
  const [x,y]=toe
  dot(c,x,y+.38,3.9,.8,'#22171b50')
  if(brushing){
    for(let i=1;i<=4;i++){
      const u=(arc+1)*.5
      dot(c,x+i*1.35*u,y-.55-(i%3)*Math.sin(u*Math.PI),.47,.24,'rgba(221,185,126,'+(.58*(1-u))+')',i)
    }
  }
  const neck=[x+(top[0]-x)*.19,y+(top[1]-y)*.19]
  stroke(c,[top,neck],1.1,'#312018')
  stroke(c,[top,neck],.71,'#945d38')
  stroke(c,[[top[0]-.14,top[1]],[neck[0]-.14,neck[1]]],.21,'#edbb78')
  for(let i=-6;i<=6;i++){
    const tip=[x+i*.51,y-.024*i*i]
    stroke(c,[[neck[0]+i*.124,neck[1]-.04],[x+i*.32,y-2.36],tip],.8,'#563622')
    stroke(c,[[neck[0]+i*.111,neck[1]],[x+i*.34,y-2.25],tip],.39,
      ['#cc9252','#a47848','#e3ae60','#926138'][(i+6)%4])
  }
  stroke(c,[[neck[0]-1,neck[1]+.86],[neck[0]+1.38,neck[1]+.28]],1.09,'#5b2720')
  stroke(c,[[neck[0]-.95,neck[1]+.68],[neck[0]+1.19,neck[1]+.21]],.28,'#d19c5b')
}

// The receiving counters use silk runners. At the other end the porter
// picks up from a shipping crate. The tabletop is the grip's final height.
function paintCounter(c,images,stand) {
  const {cargo,stocked,cloth}=stand
  const h=goods[cargo].table,w=cargo==='log-bundle'?13.6:11.7,r=w*.5
  const tile=(id,a,b,d,e)=>c.drawImage(images.workshop,id*80,0,80,56,a,b,d,e)
  c.save()
  dot(c,.44,.1,w*.8,2.12,'#17122136')
  dot(c,.24,-.19,w*.57,1.34,'#17122168')
  if(!cloth){
    tile(0,-r,-h+.21,w,h)
  }else{
    for(const side of [-1,1]){
      const u=side*(r-1.36)
      tile(1,u-.96,-h+1,1.95,h-.74)
      stroke(c,[[u-.78,-h+1.5],[u-.78,-.31]],.32,'#c5935d')
      stroke(c,[[u+.95,-h+1.35],[u+.95,-.28]],.39,'#271913')
      dot(c,u,-.47,1.15,.45,'#39251c')
    }
    tile(1,-r+1,-h+2.04,w-2,Math.max(2.1,h*.38))
  }
  rect(c,-r-.17,-h-1.2,w+.34,2.36,.46,'#39241e')
  tile(1,-r,-h-1,w,1.95)
  stroke(c,[[-r+.44,-h+.78],[r-.43,-h+.78]],.21,'#d2a16b')
  if(cloth){
    const [id,tint]=cloth
    const drop=h*.65
    rect(c,-r*.71,-h-.94,r*1.44,drop+.16,.31,'#301d22')
    tile(id,-r*.66,-h-1,r*1.33,drop)
    c.globalAlpha=.68
    rect(c,-r*.67,-h-.87,r*1.36,drop,.21,tint)
    c.globalAlpha=1
    stroke(c,[[-r*.62,-h-.17],[r*.62,-h-.17]],.27,'#e4bd85')
    stroke(c,[[-r*.62,-h+drop-1.6],[r*.62,-h+drop-1.6]],.25,'#d4b684')
  }
  if(stocked) {
    dot(c,0,-h+.16,r*.89,.83,'#27161a66')
    cargoArt(c,images,stock(cargo))
  }
  c.restore()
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
