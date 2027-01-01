import {drawCell} from './actor-sheet.js'
import {clamp,glint,leaf,line,mist,seeds,wrap} from './weather-paint.js'
const {sin,cos,PI}=Math
const lamps=[[562,204],[747,198],[664,558],[858,562],[808,782],[1008,782],
  [928,395],[779,272],[665,113],[578,422],[939,665],[222,58],[887,53],[1194,57]]
const fog=[[218,556],[528,577],[810,575],[1086,544],[1287,550],[1228,785],[910,812],
  [687,818],[423,800],[175,783],[402,406],[1054,309],[1400,352],[486,259],[756,228]]
const reeds=[[106,651],[327,362],[552,419],[733,847],[1005,609],[1181,483],[1398,736]]
const roofs=[[85,38,211,38],[764,16,938,16],[1198,21,1332,21]]
function silhouette(source){
  if(!source)return
  const strip=document.createElement('canvas')
  strip.width=8*34;strip.height=34
  const b=strip.getContext('2d')
  for(let i=0;i<8;i++)drawCell(b,source,i*96,384,96,96,i*34,0,34,34)
  b.globalCompositeOperation='source-in'
  b.fillStyle='#0b0720';b.fillRect(0,0,strip.width,34)
  return strip
}
export function dyeCanal(c,scene,brush,ground,images){
  const {weather:w,layout}=scene,{visible,pool,oval}=brush
  const shadow=scene.lowMotion?null:silhouette(images['patrol-walk'])
  function back(){
    const t=scene.seconds
    for(const [x,y] of lamps){
      if(!visible(x,y,67))continue
      pool(x,y,36,38,'rgba(226,141,255,'+(.23+.29*w.lamps)+')')
      pool(x,y,14,19,'#fff7fd61')
    }
    for(const [x,y] of reeds){
      if(!visible(x,y,85))continue
      c.save()
      c.translate(x,y)
      for(let i=0;i<5;i++){
        const vx=sin(i*13)*22+w.wind*3*cos(t*1.51+x+i)
        const h=46+i*6.7
        line(c,0,0,vx,-h,1.41,'#222c40')
        for(let j=2;j<6;j++){
          const u=vx*j/6,v=-h*j/6
          line(c,u-1,v,u+1,v,.93,'#b6b48f')
          const f=sin(i*5+j)+w.wind*.39
          leaf(c,u+f*6,v-4,8,f*.6-.3,'#345568')
          leaf(c,u-4,v-7,6,-1.64+f*.4,'#53818b')
        }
      }
      c.restore()
    }
    if(visible(750,422,218)){
      pool(749,390,108,105,'rgba(181,208,255,'+(.15+w.night*.27)+')')
      for(let i=0;i<49*brush.density;i++){
        const f=wrap(i/49+t*.091)
        const x=748+sin(f*29+t*1.57)*14+sin(f*71)*8
        const y=362+122*f
        c.save();c.globalAlpha=(.84-.7*f)*(.42+w.night*.54)
        oval(x,y,1.1+8*sin(f*39+i)**2,.62,'#ddf7ff')
        c.restore()
      }
      glint(c,brush,750,394,1+sin(t*.93)*.83,'#c2fcff')
    }
    if(shadow&&!scene.wide){
      const leg=Math.floor(t/18),phase=t%18
      const [x,y,u,v]=roofs[leg%roofs.length]
      if(phase<5.3&&visible(x,y,191)){
        const f=phase/5.3
        c.save()
        c.globalAlpha=clamp(f*6)*clamp((1-f)*8)*.86
        c.drawImage(shadow,(Math.floor(t*9)%8)*34,0,34,34,x+(u-x)*f-9,y+(v-y)*f-17.5,18,18)
        c.restore()
      }
    }
    for(const [x,y] of fog){
      if(!visible(x,y,218))continue
      const dx=38*sin(.33*t+x)
      const cut=ground.disturbed((x+dx)*layout.scale,y*layout.scale)
      const level=(.21+w.fog*.35)*(1-.72*cut)
      mist(c,brush,x+dx,y,150,23,x,t*.42,level,'#bbadf5')
      if(!scene.budget.light)mist(c,brush,x-dx,y+17,91,13,y,t*.54,level*.72,'#9ed8ee')
    }
  }
  function prop(s){
    const {x,y,w:width,h,key,id}=s,t=scene.seconds
    if(key==='wisteria'||key==='lamp'){
      pool(x,y-h*.54,width*.43,h*.37,key==='lamp'?'#d5b1f57d':'#a267fa4d')
      if(key==='wisteria'&&!scene.budget.light){
        c.save()
        c.globalAlpha=.61
        pool(x-width*.2,y-4,width*.52,11,'#15122d')
        pool(x+width*.2,y-4,width*.39,9,'#0d0623')
        c.restore()
      }
    }
    if(!id)return
    if(id==='town-hall'||id==='story-hall'||id==='jutsu-training'||id==='clan-hall'){
      c.save()
      const r=width*.045,px=x,py=y-h*.44
      c.globalAlpha=(.59+.17*sin(t*1.87+x))*(.77+.23*w.lamps)
      c.globalCompositeOperation='screen'
      pool(px,py,r*2.81,r*2.55,'#ce76ffaf')
      c.strokeStyle='#ddedff';c.lineWidth=.96
      c.beginPath();c.arc(px,py,r,.71,5.57)
      c.arc(px+r*.32,py,r*.74,5.41,.87,true);c.stroke()
      glint(c,brush,px+r*.52,py,1.69,'#c671ff')
      c.restore()
    }
    if(id==='tavern'||id==='card-hall'||id==='shop'){
      for(const sign of [-1,1]){
        c.save()
        c.translate(x+sign*width*.323,y-h*.457)
        c.rotate(w.wind*.14+.047*sin(t*2+x+sign))
        line(c,0,0,0,16,.84,'#d9b9a3')
        oval(0,11,3.7,4.82,'#b67dd6')
        pool(0,11,12,14,'#eaadffbd');oval(0,11,1.38,3,'#f1edff')
        line(c,0,16,0,22,1.34,'#9e62c7')
        c.restore()
      }
    }
  }
  function front(){
    if(scene.wide)return
    const t=scene.seconds
    for(let j=0;j<78*brush.density;j++){
      const [a,b,r,v]=seeds[j]
      const x=400+790*a+33*cos(t*.57+r*25),y=270+579*b+16*sin(t*.81+v*13)
      if(!visible(x,y,13))continue
      c.save()
      c.globalAlpha=(.54+.44*sin(t*1.79+a*62))*(.63+.36*w.night)
      pool(x,y,6+r*5,7+r*5,v>.56?'#8bfff4c4':'#f3acffd5')
      oval(x,y,1.22,1.27,'#fffdd9')
      c.restore()
    }
    for(const [x,y] of fog){
      if(!visible(x,y,185))continue
      const move=43*sin(.19*t+y)
      const cut=ground.disturbed((x+move)*layout.scale,y*layout.scale)
      mist(c,brush,x+move,y+16,94,11,y,t*.39,(.12+w.fog*.12)*(1-cut),'#cdddfb')
    }
  }
  return {back,prop,front}
}
