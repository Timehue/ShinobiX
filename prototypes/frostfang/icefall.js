// The ledges are traced in the 1536 × 1024 Lantern Crossing painting.
// Each cross-section gives the stream's centre, elevation and half-width.
const runs = [
  [[80,55,7],[123,69,15],[143,89,13],[160,104,14],[165,114,17],[167,144,17],[165,187,15],[163,221,13]],
  [[165,225,11],[149,234,14],[132,243,17],[123,255,16],[120,268,14]],
  [[119,274,16],[136,285,16],[145,301,19],[148,315,22],[151,348,19],[152,385,15]],
  [[108,329,9],[119,335,13],[125,344,15],[128,364,16],[128,402,13],[117,441,15]],
  [[164,398,5],[153,411,8],[142,431,9],[125,443,13]],
  [[126,445,12],[117,455,19],[111,468,17],[111,485,16],[117,503,14],[115,522,14],[119,555,20]],
  [[79,486,5],[89,493,8],[95,504,11],[99,525,10],[109,553,13]],
]
const impacts = [[163,220,19,1],[120,268,26,.5],[154,385,18,.86],[115,442,18,.9],[118,557,32,1.2]]
const tau = Math.PI*2
const cycle = t => t-Math.floor(t)
const rand = n => cycle(Math.sin(n*57.97+3.4)*3283.13)

function channel(points) {
  const ends = [0]
  for(let i=1;i<points.length;i++) {
    const [x,y]=points[i-1]
    ends.push(ends[i-1]+Math.hypot(points[i][0]-x,points[i][1]-y))
  }
  const length=ends.at(-1)
  // Streaks get longer as the water accelerates over the lip.
  const lines = Array.from({length:Math.ceil(length*.44)},(_,i)=>({
    side:rand(i+length)*1.88-.94, phase:rand(i+33), speed:(105+rand(i+11)*44)/length,
    weight:.52+rand(i+23)*1.64, size:(6+12*rand(i+7))/length
  }))
  function along(c,f,l,start) {
    const s=length*f*(.44+.56*f)
    let j=1
    while(j<ends.length-1 && s>ends[j]) j++
    const p=points[j-1],q=points[j],v=(s-ends[j-1])/(ends[j]-ends[j-1])
    const x=p[0]+(q[0]-p[0])*v, y=p[1]+(q[1]-p[1])*v
    const u=l.side*(p[2]+(q[2]-p[2])*v)+Math.sin(f*14+l.phase*71)*.87
    const k=(q[0]-p[0])/(ends[j]-ends[j-1])
    const px=x+u, py=y-u*k*.38
    if(start)c.moveTo(px,py)
    else c.lineTo(px,py)
  }
  return (c,t,density)=>{
    const count=Math.min(lines.length,Math.ceil(lines.length*(.35+.65*density)))
    for(let i=0;i<count;i++){
      const l=lines[i]
      const f=cycle(l.phase+t*l.speed)
      const end=Math.min(1,f+l.size*.5), start=Math.max(0,f-l.size*.5)
      c.beginPath()
      along(c,start,l,true)
      along(c,(start+f)/2,l)
      along(c,f,l)
      along(c,(f+end)/2,l)
      along(c,end,l)
      c.globalAlpha=Math.min(.38,2*f,2*(1-f))*(.8+.2*Math.cos(f*27+l.phase*5))
      c.lineWidth=l.weight*(.6+f*.42)
      c.strokeStyle=l.phase>.26?'#deffff':'#4abfe0'
      c.stroke()
    }
  }
}
const currents = runs.map(channel)
const spray = Array.from({length:55},(_,i)=>({
  x:2*rand(i+4)-1, y:6*rand(i+12)-3, dx:(rand(i+29)-.50)*41,
  dy:6+rand(i+46)**2*29, start:rand(i+71), radius:.36+rand(i+50)*.75
}))

let cloud
function mistTexture() {
  const veil=document.createElement('canvas')
  veil.width=veil.height=96
  const ctx=veil.getContext('2d')
  const tint=ctx.createRadialGradient(48,48,0,48,48,48)
  tint.addColorStop(0,'#f4ffff')
  tint.addColorStop(.46,'#dcfbff99')
  tint.addColorStop(1,'#caf5ff00')
  ctx.fillStyle=tint
  ctx.fillRect(0,0,96,96)
  return veil
}
function sprayPool(c,t,x,y,w,power,density,wind) {
  c.fillStyle='#efffff'
  // Independent trajectories avoid a visible line where the spray is born.
  for(let i=0;i<spray.length*density;i++) {
    const d=spray[i]
    const f=cycle(t*5/Math.sqrt(d.dy)+d.start+x*.04)
    const sx=x+d.x*w*.71+f*d.dx*power
    const sy=y+d.y+(1.09*f-1)*4*d.dy*f*power+f*2
    c.globalAlpha=Math.min(1,f*6,(1-f)*3)*.88
    c.beginPath()
    c.ellipse(sx,sy,d.radius*(1-.43*f),d.radius*(1+Math.abs(f-.5)),0,0,tau)
    c.fill()
  }
  for(let j=0;j<13*density;j++) {
    const d=spray[j]
    const f=cycle(t*(.71+d.radius*.28)+d.start+y)
    const sx=x+d.x*w*.88+Math.sin(f*4+d.dx)*5+(9+wind*16)*f
    const sy=y+d.y-f*(8+d.dy)*power
    const r=6+17*f+d.radius*6
    c.globalAlpha=.34*Math.sin(f*Math.PI)
    c.drawImage(cloud,sx-r,sy-r*.8,r*2,r*1.6)
  }
}
function foam(c,t,density) {
  // Narrow runs of bubbles drift out past the quay. Only partial arcs survive
  // the journey from the plunge pool to the smoother water under the bridge.
  for(let i=0;i<76*density;i++) {
    const d=spray[i%spray.length]
    const f=cycle(d.start+i*.21+t*(.32+.18*d.radius))
    const a=rand(48+i)*2.42+.04
    const r=17+f*(67+8*d.radius)
    const dx=r*Math.cos(a), dy=r*Math.sin(a)*.65
    const x=121+dx+15*f, y=557+dy+8*f
    if(y<568 && x>156 || x<70 && y<595)continue
    c.lineWidth=(1.47-.74*f)*d.radius
    c.globalAlpha=.83*Math.sin(Math.PI*f)*(1-.62*f)
    c.beginPath()
    c.moveTo(x-d.radius*4,y+.6)
    c.quadraticCurveTo(x,y+1.5*Math.sin(f*18+i),x+d.radius*5,y-.66*Math.cos(i))
    c.stroke()
  }
}
export function icefall(c,t,density=1,visible=()=>true,weather) {
  cloud??=mistTexture()
  c.save()
  c.lineCap=c.lineJoin='round'
  for(let i=0;i<currents.length;i++){
    const start=runs[i][0],end=runs[i].at(-1)
    if(visible(start[0],(start[1]+end[1])/2,Math.max(100,(end[1]-start[1])/2+40)))currents[i](c,t,density)
  }
  const wind=weather?.wind??0
  for(const [x,y,width,power] of impacts)if(visible(x,y,92)){
    if(weather){
      // A bright turbulent core, then the thinner curling end of the
      // same wave. Both expand from the ledge where the stream lands.
      const beat=.9+.1*Math.sin(4.73*t+y)
      c.globalAlpha=.66
      c.drawImage(cloud,x-width*1.31,y-9*power,width*2.62,18*power)
      for(let k=0;k<3;k++){
        const u=cycle(t*.93+y*.17+k/3)
        c.globalAlpha=(1-u)*.71
        c.strokeStyle='#f5ffff'
        c.lineWidth=1.68-u
        c.beginPath()
        c.ellipse(x+wind*u*3,y+2*u,width*beat*(.44+u),2+u*6,.018,.33,2.91)
        c.stroke()
      }
    }
    sprayPool(c,t,x,y,width,power,density,wind)
  }
  c.strokeStyle='#e4ffff'
  if(visible(120,560,114))foam(c,t,density)
  c.restore()
}
