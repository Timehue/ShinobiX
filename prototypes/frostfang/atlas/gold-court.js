import {clamp,flicker,glint,leaf,line,seeds,wrap} from './weather-paint.js'
import {shift} from './projection.js'
const {sin,cos,PI}=Math
const tau=PI*2

// Each motif is anchored to the corresponding object in the painting.
// A glint travels along a flared eave rather than across the entire image.
function cornice(c,brush,x,y,width,t){
  const u=wrap(t*.143+y*.019)
  const f=sin(PI*u)**2
  glint(c,brush,x+width*(u-.5),y-(u-.5)**2*width*.16,3.74*f)
  if(f>.44)line(c,x+width*(u-.5)-3,y-1,x+width*(u-.5)+3,y-1,.82,'#fff0bca4')
}
function procession(c,brush,x,y,span,t){
  for(let i=0;i<5;i++){
    const u=wrap(t*.11+i*.2)
    glint(c,brush,x+span*(u-.5),y+sin(PI*u)*4,1.84*sin(u*PI))
  }
}
function tournament(c,brush,s,time){
  const {x,y,w,h}=s
  for(let i=0;i<26*brush.density;i++){
    const f=seeds[i][0]*PI
    const g=seeds[i][2]
    const u=x+cos(f)*(.34+.08*g)*w
    const v=y-h*(.605+sin(f)*(.123+.065*g))
    const lift=Math.max(0,sin(time*2.94+g*2))**3
    brush.oval(u,v,1.87,2.36,'#4a211a')
    brush.oval(u,v-1.83-lift,1.46,1.38,i%3?'#673424':'#cfaa71')
    if(i%4===0)line(c,u,v,u+2.6,v-1-4.3*lift,.87,'#eab669')
  }
}
function market(c,brush,s,t,wind){
  const {x,y,w,h}=s
  c.save()
  for(const side of [-1,1]){
    const cx=x+w*.327*side
    for(let i=0;i<6;i++){
      const dx=(i-2.5)*w*.052,u=cx+dx
      const v=y-h*.299
      const flutter=sin(t*3.51+side+i)*1.74*wind
      c.beginPath();c.moveTo(u-6,v-5);c.lineTo(u+6,v-5)
      c.quadraticCurveTo(u+flutter*2,v+3.6+flutter,u-6,v-5)
      c.fillStyle=i%2?'#a01e21db':'#ffe2a4cf';c.fill()
      const a=sin(t*1.43+i*2.17)
      brush.oval(u,y-h*.119-2.1*a,2.5,1.53,side>0?'#ffcf63':'#ac422d')
      if(i===3)glint(c,brush,u,y-h*.124-3,Math.max(0,a)*2.7)
    }
  }
  c.restore()
}
function sentinel(c,brush,s,t,wind){
  const {x,y,w,h}=s
  const flap=sin(t*3.1+x)*wind*1.8
  for(let i=0;i<6;i++){
    const dx=[-.087,.061,.182,-.08,.061,.19][i]
    const cx=x+dx*w,cy=y-h*(i<3?.51:.414)
    const n=flap*sin(i+2*t)
    line(c,cx-4,cy,cx+4,cy+n,1.84,'#fff0bfad')
    if(i===2)glint(c,brush,cx-1,cy,1.7+sin(t*2))
  }
  brush.pool(x+w*.065,y-h*.228,19,15,'#ffd96881')
}
function vault(c,brush,s,t){
  const {x,y,w,h}=s
  c.save()
  c.translate(x,y-h*.54)
  c.rotate(.13*t)
  c.strokeStyle='#7defff85';c.lineWidth=1.16
  const r=w*.102
  for(let i=0;i<8;i++){
    const ang=i*PI/4
    c.beginPath();c.arc(0,0,r,ang+.08,ang+.52);c.stroke()
    line(c,cos(ang)*r,sin(ang)*r,cos(ang)*(r+5),sin(ang)*(r+5),.87,'#adfff8')
  }
  brush.pool(0,0,r*1.63,r*2.4,'#15e2ff48')
  c.restore()
  for(const side of [-1,1]){
    const u=x+w*.215*side,v=y-h*.241
    brush.pool(u,v,19,22,'#46d5ffd6')
    for(let k=0;k<9;k++){
      const f=wrap(t*.86+k/9)
      brush.oval(u+sin(f*7+k)*5,v-f*28,1.18-f,2.2-2*f,'#c0f8ff')
    }
  }
}

export function goldCourt(c,scene,brush){
  const {pool,oval,visible}=brush
  const {weather:w}=scene
  function back(){
    const t=scene.seconds
    for(const x of [116,192,391,488,596,697,816,896,1115,1328]){
      if(!visible(x,71,96))continue
      const pulse=clamp(sin(t*.86+x))**8
      glint(c,brush,x,50+22*sin(x),pulse*4.25)
      pool(x,56,51,41,'rgba(255,181,54,'+(.11+w.lamps*.34)+')')
    }
    if(visible(701,698,531)){
      c.save()
      c.globalAlpha=.17+w.gold*.17
      for(let i=0;i<6;i++){
        const cx=571+48*i+sin(t*.28+i)*24
        const u=cx+w.sun*125+93
        c.beginPath();c.moveTo(cx,396);c.lineTo(cx+6,396)
        c.lineTo(u+51,913);c.lineTo(u-37,913);c.closePath()
        const light=c.createLinearGradient(cx,396,u,913)
        light.addColorStop(0,'#ffe48e00');light.addColorStop(.52,'#ffde82')
        light.addColorStop(1,'#fff8d800')
        c.fillStyle=light;c.fill()
      }
      c.restore()
      for(const side of [-1,1]){
        const x=701+side*181
        pool(x,654,39,47,'#ffbf3380')
        glint(c,brush,x,637,3*clamp(sin(.97*t+side)))
        for(const y of [459,490,648,844]){
          const u=701+side*(58+cos(t*.52+y)*68)
          glint(c,brush,u,y,clamp(sin(y+t*.87))*2.2)
        }
      }
    }
  }
  function prop(s){
    const {x,y,w:span,h,key,id}=s,t=scene.seconds
    if(key==='gate'||key==='tower'||key==='turret'||key==='arcade'||key==='teahouse'){
      cornice(c,brush,x,y-h*.565,span*.82,t)
      if(key==='gate'){
        for(const side of [-1,1]){
          pool(x+side*span*.21,y-h*.28,24,36,'#ffaf306e')
          glint(c,brush,x+side*span*.242,y-h*.358,2.1+sin(t*1.32))
        }
      }
    }
    if(!id)return
    if(id==='celestial-tower'){
      for(let i=0;i<5;i++){
        const cx=x+span*.008
        cornice(c,brush,cx,y-h*(.275+i*.129),span*(.94-.101*i),t-i)
        pool(cx,y-h*(.354+i*.104),span*.145,h*.048,'#ffbf5173')
      }
      for(let i=0;i<48*brush.density;i++){
        const [a,b,r,d]=seeds[i]
        const f=wrap(t*(.074+.052*r)+a)
        const u=x+span*(.512-.38*f)*sin(f*9.5+d*2.34+PI*(i%2))
        const v=y-h*(.18+.744*f)
        c.save();c.globalAlpha=sin(PI*f)
        const tint=b>.4?'#ffe687':'#66deff'
        glint(c,brush,u,v,1.28+1.48*d,tint)
        line(c,u,v,u-1,v+4+6*r,.84,tint+'ba')
        c.restore()
      }
    }else if(id==='grand-marketplace'){
      market(c,brush,s,t,w.wind)
    }else if(id==='council-hall'){
      cornice(c,brush,x,y-h*.5,span*.79,t)
      for(const side of [-1,1]){
        const u=x+span*.086*side
        flicker(c,brush,u,y-h*.248,t,.73)
        pool(u,y-h*.263,35,30,'#ffb2478c')
      }
      procession(c,brush,x,y-h*.211,span*.21,t)
    }else if(id==='ancient-archives'){
      pool(x,y-h*.45,span*.264,h*.107,'#ffc95892')
      cornice(c,brush,x,y-h*.483,span*.4,t)
      for(let i=0;i<27*brush.density;i++){
        const [a,b,r]=seeds[i],f=wrap(a+t*.096)
        const u=x+(b-.5)*span*.71+sin(f*9+i)*6
        oval(u,y-h*(.21+f*.41),.58+r*.59,.84,'rgba(255,238,170,'+sin(f*PI)+')')
      }
    }else if(id==='awakening-stone'){
      const v=y-h*.655,beat=.5+.5*sin(t*2.45)
      pool(x,v,47+22*beat,51+22*beat,'#ffce3766')
      for(let i=0;i<6;i++){
        const a=i*tau/6-PI*.5
        const tint=['#ff6951','#64ccff','#ae95ff','#ff8851','#b7ff47','#a6caff'][i]
        glint(c,brush,x+cos(a)*span*.177,v+sin(a)*h*.18,2+(1+sin(t*2+i))*1.63,tint)
      }
      glint(c,brush,x,v,3+6*beat)
    }else if(id==='arena-district'){
      tournament(c,brush,s,t)
      glint(c,brush,x-6,y-h*.302,clamp(sin(t*1.16))*3.66)
    }else if(id==='crafter'){
      // The fire and its stone arch are in the facade. Light the brick
      // around the coals and leave the painted steel and flames visible.
      const u=x-span*.012+shift(s,.24),v=y-h*.24
      const heat=scene.lowMotion?1:1+.08*sin(t*6.5)+.05*sin(t*11)
      c.globalCompositeOperation='lighter'
      pool(u,v,span*.22,h*.19,'#ff5b121f')
      pool(u,v,span*.104*heat,h*.109*heat,'#ff923453')
    }else if(id==='hall-of-legends'){
      pool(x,y-h*.73,span*.364,h*.358,'#ffbc4c70')
      cornice(c,brush,x,y-h*.542,span*.65,t)
      glint(c,brush,x+span*.113,y-h*.77,2.7*clamp(sin(t)))
    }else if(id==='pet-colosseum'){
      for(const side of [-1,1]){
        pool(x+side*span*.29,y-h*.369,21,28,'#ffcf4a68')
        glint(c,brush,x+side*span*.29,y-h*.413,1.86+sin(t*1.83),'#54ffe3')
      }
    }else if(id==='relic-dungeons'){
      vault(c,brush,s,t)
    }else if(id==='shinobi-outpost'){
      sentinel(c,brush,s,t,w.wind)
    }else if(id==='world-boss-clearing'){
      const alarm=.36+.63*(.5+.5*cos(t*2.24))**3
      for(const side of [-1,1]){
        pool(x+side*span*.066,y-h*.726,24,18,'rgba(255,62,8,'+alarm+')')
        const u=x+side*span*.288
        pool(u,y-h*.282,28,29,'rgba(255,117,28,'+alarm*.46+')')
        flicker(c,brush,u,y-h*.097,t,.77)
      }
    }
  }
  function front(){
    if(scene.wide||scene.lowMotion||!visible(701,454,237))return
    for(let i=0;i<19*brush.density;i++){
      const [a,b,d]=seeds[i]
      const u=wrap(scene.seconds*(.18+.03*b)+a)
      const x=598+212*d+sin(6*u+i)*18
      c.save();c.globalAlpha=sin(PI*u)*.84
      leaf(c,x,400+103*u,2.2+1.4*b,i+u*6,'#ffc44d')
      c.restore()
    }
  }
  return {back,prop,front}
}
