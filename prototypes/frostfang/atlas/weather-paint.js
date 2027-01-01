// Deterministic fields keep their trajectories when the adaptive budget
// changes, even if a frame drops or the player rotates their phone.
export const wrap=n=>n-Math.floor(n)
export const clamp=n=>Math.min(1,Math.max(0,n))
const {sin,cos,PI}=Math
const noise=n=>wrap(sin(15.86*n+97.12)*14538.44)
export const seeds=Array.from({length:260},(_,i)=>[noise(i),noise(390+i),noise(730+i),noise(i+1173)])
export function line(c,x,y,u,v,width,color){
  c.strokeStyle=color;c.lineWidth=width
  c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.stroke()
}
export function leaf(c,x,y,r,f,color){
  const u=r*cos(f),v=r*sin(f)
  const k=.26+.28*sin(f*1.47)
  c.beginPath();c.moveTo(x-u,y-v)
  c.quadraticCurveTo(x-u*.14-v*k,y-v*.14+u*k,x+u,y+v)
  c.quadraticCurveTo(x+v*k*1.67,y-u*k*1.67,x-u,y-v)
  c.fillStyle=color;c.fill()
}

// Soft-edged ellipses combine into a bank without requiring a full-screen
// blur or any intermediate render of the gameplay canvas.
export function mist(c,brush,x,y,width,height,seed,t,alpha,color){
  if(!brush.visible(x,y,width))return
  c.save()
  for(let k=0;k<6;k++){
    const phase=k*3.887+seed
    const u=(k-2.5)/3
    c.globalAlpha=alpha*(.65+.22*cos(phase+t))*(1-.34*Math.abs(u))
    brush.pool(x+width*(u+.08*sin(t+phase)),y+height*.28*cos(t+phase),
      width*(.47+.21*cos(phase)),height*(1+.25*sin(phase)),color)
  }
  c.restore()
}

const palette={
  'ashen-leaf':['#f5b939','#e56c1e','#ffb42c','#ad4521','#e79a28','#ffe49b'],
  moonshadow:['#ffdcf7','#ddaaf7','#ae8af4','#e89fda','#c1b8ff'],
  central:['#ffe693','#f7c456','#d85622','#eef1c3','#fff2c0']
}
export function airborne(c,scene,brush,view){
  if(scene.wide||scene.lowMotion)return
  const {weather:weather,layout:{key},seconds:t}=scene
  const {width:w,height:h,ox,oy,z}=view
  const storm=key==='stormveil',frost=key==='frostfang'
  const amount=(storm?179*weather.rain:frost?147+72*weather.cloud:key==='ashen-leaf'?47:key==='moonshadow'?22:19)
  const density=clamp(Math.max(.32,w*h/910000))*brush.density
  const num=Math.ceil(amount*density)
  const breeze=weather.drift
  c.save()
  c.lineCap='round'
  for(let i=0;i<num;i++){
    const [a,b,r,v]=seeds[i]
    const depth=i%7===0?1.24:i%3===0?.95:.6
    const speed=depth*(.48+r)
    const span=w+104,rise=h+74
    const side=storm?187:frost?38:49
    const gravity=storm?618:frost?46:39
    const gust=sin(t*(.76+v*.5)+b*8)*depth*(storm?5:18)
    const x=wrap(a+(breeze*speed*side+ox/z*depth)/span)*span+gust-52
    const y=wrap(b+(t*gravity*speed+oy/z*depth)/rise)*rise-37
    if(storm){
      c.globalAlpha=(.23+.34*v)*depth
      const length=8+12*speed
      line(c,x,y,x+length*weather.wind*.31,y+length,.36+depth*.59,'#d0ebff')
    }else if(frost){
      const radius=(.58+v*1.16)*depth
      c.globalAlpha=(.46+.44*v)*depth*.85
      if(depth>1&&v>.62)brush.pool(x,y,5,5,'#f0fcff99')
      brush.oval(x,y,radius,radius*1.17,'#f6fcff')
    }else{
      const colors=palette[key]
      const angle=(r+.51)*t*2+v*16
      c.globalAlpha=.47+.52*v
      leaf(c,x,y+sin(angle)*4,depth*(1.7+v*3),angle,colors[i%colors.length])
    }
  }
  c.restore()
}

// Isolated snaps of light around a crest or wet metal. All callers first
// determine visibility and choose an intensity from the local light.
export function glint(c,brush,x,y,r,color='#ffe7a7'){
  if(r<.14)return
  brush.pool(x,y,2.8*r,1.9*r,color+'80')
  c.fillStyle='#fffde1'
  c.beginPath();c.moveTo(x-r,y);c.quadraticCurveTo(x,y,x,y-r*1.64)
  c.quadraticCurveTo(x,y,x+r,y);c.quadraticCurveTo(x,y,x,y+r*1.64)
  c.quadraticCurveTo(x,y,x-r,y);c.fill()
}

export function flicker(c,brush,x,y,t,r=1,col='#ffa03a'){
  c.save()
  c.translate(x,y);c.scale(r,r)
  const f=sin(7.62*t+x)*.56+sin(t*4.37+y)*.44
  brush.pool(0,-6,26+f*3,26+f*4,col+'86')
  brush.pool(0,-4,10,19,'#ffae3cb3')
  for(let j=-1;j<=1;j++){
    const w=j?1.8:3.3,h=(j?6:9)+f*1.7
    const u=j*2.5
    c.fillStyle=j?'#ffb127b3':'#fff4b8e8'
    c.beginPath();c.moveTo(u-w,0);c.quadraticCurveTo(u-w*1.46,-h*.62,u+f*3,-h)
    c.quadraticCurveTo(u+w*.52,-h*.45,u+w,0);c.fill()
  }
  c.restore()
}
export function sparks(c,brush,x,y,phase,amount,wind){
  if(phase<0||phase>1)return
  c.save()
  for(let i=0;i<amount*brush.density;i++){
    const [dx,dy,r,delay]=seeds[i]
    const u=(phase-delay*.24)*1.36
    if(u<0||u>=1)continue
    const vx=(dx-.5)*45+wind*6
    const vy=dy*33+13
    const ex=x+vx*u,ey=y-vy*u+u*u*29
    c.globalAlpha=sin((1-u)*PI*.62)
    line(c,ex,ey,ex+vx*.056,ey+(-vy+58*u)*.056,.47+r*.92,i%4?'#ffb135':'#ffffdc')
  }
  c.restore()
}
