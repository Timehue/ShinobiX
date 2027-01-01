import {line,mist,seeds,wrap} from './weather-paint.js'
const {cos,sin,PI}=Math
const cables=[
  [441,230,526,252,14],[526,252,599,257,17],[599,257,689,239,17],[814,239,898,254,14],
  [898,254,990,259,18],[990,259,1070,263,14],[1070,263,1145,261,11],[1145,261,1229,242,12],
  [484,551,519,557,7],[519,557,590,567,19],[590,567,655,577,14],[655,577,732,580,16],
  [965,580,1018,573,12],[1018,573,1106,575,17],[1106,575,1182,562,13],
  [306,294,430,252,9],[300,441,415,447,9]
]
const lanterns=[[440,349],[663,316],[754,312],[1199,318],[1291,317],[591,561],[734,570],[965,573],[1184,556],
  [1383,522],[742,673],[958,666],[694,939],[988,940],[295,412],[115,451],[258,239],[403,205]]
function pennant(c,x,y,flip,t,wind,scale){
  c.save();c.translate(x,y);c.scale(scale*(flip?-1:1),scale)
  const dy=sin(t*3.5+x)*wind*2
  c.beginPath();c.moveTo(0,0);c.quadraticCurveTo(8,1+dy*.67,18,-2+dy)
  c.lineTo(14,3+dy);c.lineTo(18,7+dy);c.quadraticCurveTo(9,10+dy,0,9);c.closePath()
  c.fillStyle='#294977';c.fill();c.strokeStyle='#97b8da';c.lineWidth=.45;c.stroke()
  c.beginPath();c.moveTo(9,.67);c.lineTo(4,5);c.lineTo(7,5);c.lineTo(6,8)
  c.lineTo(12,3);c.lineTo(9,3);c.fillStyle='#dcfaff';c.fill()
  c.restore()
}
export function tempest(c,scene,brush){
  const {weather:w}=scene,{visible,pool,oval}=brush
  function back(){
    const t=w.time
    for(const [x,y,u,v,sag] of cables){
      if(!visible(x,y,151))continue
      const wave=1.3*sin(t*2.1+x)+w.gust*2.6
      c.beginPath();c.moveTo(x,y)
      c.quadraticCurveTo((x+u)/2+wave,(y+v)/2+2*sag+wave,u,v)
      c.strokeStyle='#241a1cbd';c.lineWidth=2;c.stroke()
      c.strokeStyle='#edb46dbe';c.lineWidth=.68;c.stroke()
    }
    for(const [x,y] of lanterns){
      if(!visible(x,y,47))continue
      pool(x,y,18,24,'#ffad498e')
      pool(x+2,y+31,9,20,'#ffa54440')
    }
    if(!scene.lowMotion){
      for(const [u,v] of [[744,278],[1275,310],[361,329],[1146,582],[615,576],[449,676]]){
        const x=u+61*sin(u+t*.29)
        mist(c,brush,x,v,99,17,u,t*.56,.23*w.fog,'#c6e7ff')
      }
      for(const [x,y,side] of [[464,33,1],[841,54,1],[1441,33,1],[1430,654,-1],[236,664,-1]]){
        if(visible(x,y,86))pennant(c,x,y,side<0,t,w.wind,1.19)
      }
    }
    if(w.flash>.01){
      c.save()
      let x=w.bolt,y=-5
      c.globalCompositeOperation='screen';c.globalAlpha=w.flash*.84
      pool(x,14,299,169,'#cbddffba')
      for(let i=0;i<11;i++){
        const dx=x+(seeds[i][0]-.53)*45,dy=y+9+seeds[i][1]*12
        line(c,x,y,dx,dy,6-i*.41,'#75aaff73')
        line(c,x,y,dx,dy,2.31-i*.155,'#e7f6ff')
        if(i===2||i===7){
          line(c,dx,dy,dx+29,dy+17,1.1,'#b0ddff')
          line(c,dx+29,dy+17,dx+24,dy+25,.75,'#b0ddff')
        }
        x=dx;y=dy
      }
      c.restore()
    }
  }
  function prop(item){
    if(scene.lowMotion)return
    const {x,y,w:span,h,base,id}=item
    const t=scene.seconds
    if(id==='battle-arena'){
      for(const [u,v] of [[-.33,.94],[-.19,.972],[.146,.952],[.333,.93]]){
        pennant(c,x+span*u,y-v*h,true,t,w.wind,span/427)
      }
      pool(x,y-h*.348,span*.096,h*.128,'rgba(48,221,255,'+(.29+.17*cos(t*2.53))+')')
      return
    }
    if(!base.hall||item.hiddenBy>.28)return
    for(const dir of [-1,1]){
      const u=x+span*.392*dir
      const left=y-h*.468
      for(let i=0;i<4*brush.density;i++){
        const k=wrap(t*(1.08+.06*i)+i*.295+x)
        const dx=u+sin(i+x)*6+k*w.wind*6
        const dy=left+h*.445*k*k
        c.save();c.globalAlpha=w.rain*sin(k*PI)*.8
        line(c,dx,dy,dx+w.wind*1.15,dy+2.5+7*k,.88,'#ccf5ff')
        c.restore()
        if(k>.82){
          const v=(k-.82)/.18
          oval(dx+v*3,y-1-10*v*(1-v),.87,.91,'#c9f1ffa7')
          oval(dx-v*5,y-1-15*v*(1-v),.9,1.38,'#72c0e2a6')
        }
      }
    }
    if(!id||!(id==='shop'||id==='tavern'||id==='mission-hall'))return
    // The brass pivot stays pinned while the two cords swing as one.
    c.save()
    c.translate(x-span*.345,y-h*.415)
    c.rotate(.11*w.wind+.036*sin(t*4.3+x))
    for(const dx of [-6,6])line(c,dx,0,dx,11,1.15,'#352515')
    c.fillStyle='#142b43';c.fillRect(-10,10,20,10)
    c.strokeStyle='#d6b36d';c.lineWidth=1;c.strokeRect(-10,10,20,10)
    line(c,-4,17,2,12,1.5,'#ccedff');line(c,2,12,0,16,1.22,'#ccedff')
    line(c,0,16,5,13,1.15,'#ccedff')
    c.restore()
  }
  function front(){
    if(scene.lowMotion)return
    for(let i=0;i<7;i++){
      const x=wrap(i*.23+w.drift*.024)*1950-210
      mist(c,brush,x,28+cos(i*8)*21,235,54,i,w.time*.2,.29*w.rain,'#122549')
    }
  }
  return {back,prop,front}
}
