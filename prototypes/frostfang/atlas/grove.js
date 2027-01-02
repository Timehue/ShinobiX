import {clamp,flicker,glint,leaf,seeds,wrap} from './weather-paint.js'
import {sparrow} from './climate.js'
import {shift} from './projection.js'
const {cos,sin,PI}=Math
const shades=['#f6c535','#d96021','#f19c23','#a6381a','#f3b735','#e59621','#ffd167']
// Roof silhouette a quarter of the way in from each end of the ridge.
const perches={shop:[.861,.865],'story-hall':[.759,.802],tavern:[.742,.744],'mission-hall':[.831,.825]}
const lanterns=[[338,175],[377,184],[607,160],[642,191],
  [672,477,14],[748,477,14],[672,540,14],[748,540,14],[675,889],[842,889]]

export function grove(c,scene,brush){
  const {weather:w,player,layout}=scene
  const {pool,oval,visible}=brush
  let next=0,start=-8
  const canopy=document.createElement('canvas')
  canopy.width=512;canopy.height=212
  // Use a single cached cut of autumn boughs for dappled shadows, retaining
  // holes for sunlight all the way out to the curled ends of the leaves.
  const pen=canopy.getContext('2d')
  pen.lineCap='round'
  for(let i=0;i<13;i++){
    const [u,v]=seeds[i]
    const x=256+(u-.5)*408,y=50+v*105
    pen.beginPath();pen.moveTo(256,-51);pen.quadraticCurveTo(x,50,x,y)
    pen.strokeStyle='#291e29ac';pen.lineWidth=2.5+6*u;pen.stroke()
    for(let j=0;j<32;j++){
      const [a,b,d,r]=seeds[(i*14+j)%seeds.length]
      leaf(pen,x+(a-.5)*98,y+(b-.5)*85,9+15*r,d*6,'#25201eb0')
    }
  }
  function back(){
    const t=scene.seconds
    const x=player.x/layout.scale,y=player.y/layout.scale
    const under=Math.hypot((x-511)*.73,y-272)<185
    if(under&&t>=next&&!scene.lowMotion){start=t;next=t+27}
    const near=visible(514,248,477)
    if(near){
      c.save()
      c.globalAlpha=(.13+w.day*.17)*(1-w.cloud*.45)
      c.drawImage(canopy,240+41*w.sun+sin(t*1.91)*w.wind*5,141,661,253)
      c.restore()
      // Richer rust tones on the far foliage leave the light yellow
      // register tags readable against the original green crown.
      const count=scene.budget.light?61:167
      for(let i=0;i<count;i++){
        const [a,b,d,r]=seeds[i]
        const u=555+(a-.5)*527+w.wind*1.83*sin(t*.96+r*24)
        const v=25+b*109+sin(u*.021)*14
        if(!visible(u,v,32))continue
        c.save()
        c.globalAlpha=.24+.45*r
        leaf(c,u,v,4.4+d*7.5,d*6+w.wind*.31*sin(t+i),shades[i%shades.length])
        c.restore()
      }
    }
    for(const [u,v,r=26] of lanterns)if(visible(u,v,44)){
      pool(u,v,r,r,'rgba(255,171,43,'+(.18+w.lamps*.61)+')')
    }
    if(w.day>.13&&near){
      c.save()
      c.globalAlpha=w.day*(1-w.cloud*.78)
      c.globalCompositeOperation='screen'
      for(let i=0;i<8;i++){
        const x=270+i*70+sin(t*.6+i)*11
        const y=81+sin(x)*19
        const end=x+w.sun*117+79
        c.beginPath();c.moveTo(x,y);c.lineTo(x+5,y);c.lineTo(end+49,y+253);c.lineTo(end-26,y+253)
        const ray=c.createLinearGradient(x,y,end,y+253)
        ray.addColorStop(0,'#ffdf9e00');ray.addColorStop(.42,'#ffca5631');ray.addColorStop(1,'#ffea8900')
        c.fillStyle=ray;c.fill()
        pool(end-22,y+239,48,23,'#ffda6c36')
      }
      c.restore()
    }
  }
  function prop(s){
    const {x,y,w:span,h,base}=s
    const t=scene.seconds
    if(base.tree){
      c.save()
      c.globalAlpha=.154*w.day
      c.drawImage(canopy,x-span*.66+w.sun*21,y-h*.18,span*1.48,h*.37)
      c.restore()
      for(let i=0;i<13*brush.density;i++){
        const [a,b,r]=seeds[(i+Math.floor(x))%239]
        const u=x+(a-.5)*span*.74+sin(t+r*9)*w.wind
        const v=y-h*(.48+b*.36)-cos(a*6)*3
        leaf(c,u,v,1.72+r*4.23,r*6+t*.02+sin(t+i)*.28,shades[i%7])
      }
    }
    if(s.key==='joiner'&&!scene.lowMotion){
      // Track sunlight along the saw blade as the wall turns. The only
      // flying sparks here come from the smith striking the steel outside.
      const f=wrap(t*.13+.42)*8
      if(f<1){
        const height=.364+.052*f
        glint(c,brush,x+span*(.115*f-.024)+shift(s,height),y-h*height,
          sin(f*PI)*1.5*w.day,'#ffeebb')
      }
    }
    if(s.id==='town-hall'||s.id==='clan-hall'){
      for(const side of [-1,1]){
        const u=x+side*span*.156,v=y-h*.116
        pool(u,v,21,26,'rgba(255,141,39,'+(.18+w.lamps*.54)+')')
        if(w.lamps>.15)flicker(c,brush,u,v,w.time,.67)
      }
    }
    const perch=perches[s.id]
    if(scene.lowMotion||!perch)return
    const phase=wrap(t/15+x*.16)
    const flight=clamp((phase-.59)*6.5),land=clamp((phase-.8)*5)
    const lift=sin(PI*flight)+sin(PI*land)
    const f=.5*(cos(PI*land)-cos(PI*flight)),height=perch[1]+f*(perch[0]-perch[1])
    c.save()
    c.translate(x+span*(.25-.5*f)+shift(s,height),y-h*(height+.31*lift)-2.3)
    if(phase>=.59&&phase<.8)c.scale(-1,1)
    sparrow(c,t*22,lift>.025)
    c.restore()
  }
  function front(){
    if(scene.lowMotion)return
    const t=scene.seconds
    const sweep=t-start
    if(sweep<7.5&&visible(529,280,458)){
      const strength=scene.budget.light?63:235
      for(let i=0;i<strength*brush.density;i++){
        const [a,b,d,r]=seeds[i]
        const f=clamp((sweep-b*1.48)/(4+r*1.74))
        if(f<=0||f>=1)continue
        const x=216+540*a+f*(126+90*d)+25*sin(f*11+i)+w.gust*15*f
        const y=76+b*77+f*(242+r*112)+12*cos(f*12+r*23)
        if(!visible(x,y,11))continue
        c.save();c.globalAlpha=clamp(6*f)*clamp((1-f)*3.4)
        leaf(c,x,y,2+3*d,r*34+f*(13+7*d),shades[i%7])
        c.restore()
      }
    }
    for(const [x,y] of [[507,282],[550,426],[1134,572]]){
      if(!visible(x,y,131))continue
      for(let j=0;j<17*brush.density;j++){
        const [a,b,r]=seeds[j]
        const f=wrap(t*(.19+a*.11)+b),u=x+(r-.5)*31+sin(f*13+j)*7+f*39*w.wind,v=y-f*112
        c.save()
        c.globalAlpha=sin(PI*f)*.78
        pool(u,v,4,5,'#f04d12ab');oval(u,v,.96,1.21,'#ffcc62')
        c.restore()
      }
    }
  }
  return {back,prop,front}
}
