import {north,south} from './snow-banks.mjs'
import {clamp,flicker,glint,line,mist,seeds,wrap} from './weather-paint.js'

const {sin,cos,PI}=Math
const channels=[[66,251],[352,674],[852,1164],[1280,1512]]
const lanterns=[[690,496],[836,496],[674,631],[852,631]]
const lights=[...north,...south].flat().filter(p=>p[2])
const windows=[[57,19],[238,42],[294,30],[451,35],[684,29],[948,37],[1026,29],[1148,35],[1328,26],[1454,40]]
const drops=[.4,.6,.28,.13,.49,.37,.32,.19,.45,.27,.32,.25,.38,.29,.32,.36,.39,.23]

export function winterStreet(c,scene,brush){
  const {visible,pool,oval}=brush
  const {weather:w,layout,player}=scene
  let accumulation=.13
  function shimmer(x,y,t,amount){
    c.globalAlpha=amount
    pool(x,y,16,33,'#f68b355e')
    const offset=x%211
    for(let i=0;i<(scene.budget.light?7:15);i++){
      const [u,v,m,a]=seeds[offset+i]
      const wave=t*(1.1+a)+v*24
      const f=sin(wave)
      const px=x+(v-.5)*14+2.4*f
      const py=y+(u-.5)*40+1.2*cos(wave)
      c.globalAlpha=amount*(.34+.26*f+.35*m)*sin(PI*u)
      pool(px,py,1.8+6*a+f,1+1.3*m,i%3?'#ffc36b':'#ffedab')
    }
  }
  function river(){
    const t=scene.lowMotion?0:scene.seconds
    // The falls feed separate ribbons through the channels. The bare deck
    // and the bridge's lantern posts stay in front of this mist.
    for(const [l,r] of channels){
      if(!visible((l+r)*.5,596,(r-l)*.6))continue
      c.save()
      c.beginPath();c.rect(l-4,542,r-l+8,107);c.clip()
      const banks=scene.budget.light?2:4
      for(let j=0;j<banks;j++){
        const u=wrap(.024*t+j/banks+l*.021+w.drift*.023)
        const a=sin(PI*u)*(.15+w.fog*.21)
        mist(c,brush,l+u*(r-l),583+18*cos(j+l)+9*sin(t*.41+j),84+18*j,21+4*j,
          l+j,t*.33,a,'#d2edff')
      }
      for(let j=0;j<18*brush.density;j++){
        const [a,b,v,d]=seeds[j+22]
        const u=wrap(a+t*(.047+d*.033)),x=l+u*(r-l),y=582+b*54+2*sin(t*1.6+j)
        c.globalAlpha=sin(PI*u)*.61
        pool(x,y,2+v*6,.68,'#b4e8fc')
      }
      c.restore()
    }
    if(visible(763,582,151)){
      const lit=scene.visited?.has(layout.stops[1])||scene.book?.town.stage===3
      c.save()
      // The glass lights the rail end below it. Its broken reflection
      // follows the open channel outside the arch, never the walkway.
      for(const [x,y] of lanterns){
        const side=x<763?-1:1,near=y>550
        const f=sin(t*3.2+x)*.05
        c.globalAlpha=(lit?.91:.56)+w.lamps*.08+f
        pool(x,y,23,26,'#ff9025b0')
        pool(x-side*23,y+(near?41:11),34,14,'#ff9f3975')
        shimmer(763+side*(near?99:91),near?623:580,t,.53+.41*w.lamps)
      }
      c.restore()
    }
    c.save()
    for(const [x,y] of lights)if(visible(x,y,66)){
      c.globalAlpha=.73+.2*w.lamps+.06*sin(t*2.7+x)
      pool(x,y-4,17,18,'#ff982194')
      if(y<570)shimmer(x,y+52,t,.44+.5*w.lamps)
    }
    c.globalAlpha=.56+.36*w.lamps
    for(const x of [704,817])if(visible(x,287,32))pool(x,287,19,22,'#ff9c35a8')
    c.restore()
    if(visible(1327,462,127)){
      pool(1333,463,88,37,'#53ffff38')
      for(let i=0;i<3;i++){
        const u=wrap(t*.13+i/3)
        mist(c,brush,1313+25*cos(i*7)+27*w.wind*u,464-59*u,43+29*u,15+9*u,i*2,t*.74,
          sin(u*PI)*.32,'#d8ffff')
      }
    }
    if(visible(688,600,146)){
      const near=clamp(1-Math.hypot(player.x/layout.scale-760,player.y/layout.scale-599)/153)
      if(near>0){
        mist(c,brush,664,604,38,11,4,t*.53,near*.17,'#effbff')
        mist(c,brush,865,576,42,15,12,t*.49,near*.21,'#c5f0ff')
      }
    }
    for(const [x,y] of windows)if(visible(x,y,45))pool(x,y,37,28,'rgba(255,153,70,'+(.14+.5*w.lamps)+')')
  }
  function aurora(){
    if(w.night<.32||!visible(760,34,839)||scene.wide)return
    const strength=clamp((sin(w.time*.052)+.32)*1.39)*w.night
    if(strength<.04)return
    c.save()
    c.globalCompositeOperation='screen'
    const t=w.time*.52
    const grad=c.createLinearGradient(0,0,0,114)
    grad.addColorStop(0,'#9179ff60');grad.addColorStop(.37,'#73c4ff92')
    grad.addColorStop(.72,'#86ffd792');grad.addColorStop(1,'#42efd500')
    c.fillStyle=grad
    for(let i=0;i<2;i++){
      c.globalAlpha=strength*(i?.38:.53)
      c.beginPath();c.moveTo(0,-5)
      for(let x=0;x<=1552;x+=16){
        const wave=sin(x*.011+t+i*3)+.37*cos(x*.027-t*.68)
        c.lineTo(x,57+26*wave+i*17)
      }
      c.lineTo(1552,-5);c.fill()
    }
    for(let j=0;j<51*brush.density;j++){
      const [u,v]=seeds[j]
      const x=u*1530
      c.globalAlpha=.13*strength
      line(c,x,1,x+11,42+31*v+12*sin(x*.011+t),1+v*4,'#85ffeb')
    }
    c.restore()
  }
  function prop(s){
    const {x,y,w:width,h,slot,base}=s
    if(s.fire){flicker(c,brush,x,y-h*.735,w.time,.92);return}
    if(slot==null&&!base.tree)return
    const t=scene.seconds
    const u=wrap(t/(24+(x%9))+.017*x)
    const eave=base.tree?.53:drops[slot]??.38
    const side=sin(x)>.1?1:-1
    const ax=x+width*side*(base.tree?.21:.32),ay=y-h*eave
    if(!base.tree&&slot!==1){
      accumulation=clamp(.18+u*.82)
      c.save()
      c.globalAlpha=.44*accumulation
      oval(ax,ay,Math.min(15,width*.107),1.19+accumulation,'#ffffff')
      c.restore()
      if(w.night<.37)glint(c,brush,ax,ay,Math.max(0,sin(.83*t+x))**32*2.15,'#b9edff')
    }
    if(scene.lowMotion||u>.067)return
    c.save()
    for(let k=0;k<16*brush.density;k++){
      const [a,b,v]=seeds[k+18]
      const f=(u*15-b*.22)*1.28
      if(f<=0||f>=1)continue
      const nx=ax+(a-.5)*23+f*(w.wind*19+(a-.5)*15)
      const ny=ay+f*f*h*eave
      c.globalAlpha=sin(PI*f)*.87
      oval(nx,ny,.7+v*1.24,.76+v*1.27,'#f6fcff')
      if(k%3===0)pool(nx,ny,4+f*7,4+f*6,'#f3ffff83')
    }
    c.restore()
  }
  return {back:aurora,walkway:river,prop}
}
