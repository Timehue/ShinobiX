import {groundAt,puddles} from './surface.js'
import {streetBatch} from './street-batch.js'
import {gatePiers} from './foundations.js'
import {bridgeTiles,gutter} from './frost-bridges.js'

// Small silhouettes share one page. The very same cuts are projected away
// from the sun or inverted into wet stone. No pixel reads are required.
function groundSheet(things,images){
  const page=document.createElement('canvas')
  const unique=new Set(things.map(item=>item.key+'-'+(item.slot??'')))
  page.width=1024
  const top=Math.ceil((15+unique.size*2)/16)*64
  page.height=top+(images.lanternBridge?images.lanternBridge.height+2*gutter:0)
  const c=page.getContext('2d'),tiles=new Map()
  function tile(name,paint){
    if(tiles.has(name))return tiles.get(name)
    const i=tiles.size,x=i%16*64+2,y=Math.floor(i/16)*64+2
    c.save()
    c.translate(x,y)
    c.beginPath();c.rect(0,0,60,60);c.clip()
    paint()
    c.restore()
    const bounds=[x/page.width,y/page.height,60/page.width,60/page.height]
    tiles.set(name,bounds)
    return bounds
  }
  const swatches={}
  const light={shade:'#15132a',blue:'#385273',sun:'#ffe4a5',ember:'#ff9a37',
    silk:'#dbafff',aqua:'#8ce5ff',white:'#fffaff',silt:'#6f5336'}
  for(const [name,color] of Object.entries(light))swatches[name]=tile(name,()=>{
    const g=c.createRadialGradient(30,30,0,30,30,30)
    g.addColorStop(0,color)
    g.addColorStop(.44,color+'83')
    g.addColorStop(1,color+'00')
    c.fillStyle=g;c.fillRect(0,0,60,60)
  })
  for(const [name,color] of [['snow','#7182a6'],['mud','#472d22'],['sand','#91602e']]){
    swatches[name]=tile(name,()=>{
      c.fillStyle=color
      c.beginPath()
      c.roundRect(11,3,38,34,13);c.roundRect(14,40,32,17,6)
      c.fill()
      c.strokeStyle=name==='snow'?'#f6ffff':'#ca9f62'
      c.lineWidth=4
      c.beginPath();c.moveTo(46,9);c.quadraticCurveTo(52,26,45,35);c.stroke()
    })
  }
  swatches.wave=tile('wave',()=>{
    c.strokeStyle='#ddfaff';c.lineWidth=2.4
    c.beginPath();c.arc(30,30,26,.25,3.77);c.stroke()
    c.beginPath();c.arc(30,30,24,3.99,6.13);c.stroke()
  })
  for(const [name,color] of [['leaf','#c95319'],['herb','#779644'],['petal','#ffd073']]){
    swatches[name]=tile(name,()=>{
      c.beginPath();c.moveTo(3,50);c.quadraticCurveTo(8,8,55,4)
      c.quadraticCurveTo(50,49,3,50);c.fillStyle=color;c.fill()
      c.beginPath();c.moveTo(4,49);c.lineTo(50,9);c.lineWidth=3;c.strokeStyle='#ffe2a7';c.stroke()
    })
  }
  for(const item of things){
    const source=images[item.key],name=item.key+'-'+(item.slot??'')
    const paint=()=>{
      if(item.crop)c.drawImage(source,...item.crop,0,0,60,60)
      else c.drawImage(source,0,0,60,60)
    }
    item.base.shadow=tile('shade-'+name,()=>{
      paint()
      c.globalCompositeOperation='source-in'
      c.fillStyle='#19142b';c.fillRect(0,0,60,60)
    })
    item.base.mirror=tile('reflect-'+name,()=>{
      paint()
      c.globalCompositeOperation='destination-in'
      const tint=c.createLinearGradient(0,60,0,7)
      tint.addColorStop(0,'#fff');tint.addColorStop(1,'#fff0')
      c.fillStyle=tint;c.fillRect(0,0,60,60)
    })
  }
  return {page,swatches,bridges:images.lanternBridge?bridgeTiles(c,images,top):null}
}

// The contact between timber and stone does not move with the weather.
// Draw it once at terrain resolution. Keep sun casts, passing shadows,
// wet reflections and tracks live on top of this plate.
function bed(scene,terrain,atlas,shade){
  const page=document.createElement('canvas')
  page.width=terrain.width;page.height=terrain.height
  const c=page.getContext('2d',{alpha:false})
  c.drawImage(terrain,0,0)
  const {width,height,scale,key}=scene.layout
  c.scale(page.width/width,page.height/height)
  const u=shade[0]*atlas.width,v=shade[1]*atlas.height
  function contact(x,y,w,h,alpha){
    c.globalAlpha=alpha
    c.drawImage(atlas,u,v,60,60,x-w,y-h,w*2,h*2)
  }
  for(const item of scene.things){
    const {y,base}=item
    if(key==='frostfang'&&item.key==='upright'){
      // The bottom of the irregular snow and the foot of the metal shoe
      // sit above the transparent edge of the sprite.
      contact(base.center,y-item.h*.072,item.w*.42,item.h*.086,.68)
    }else if(item.arch){
      for(const [left,right] of gatePiers(item,key))
        contact((left+right)/2,y-4,(right-left)*.82,item.h*.085,.91)
    }else{
      contact(base.center,y-base.back*.24,base.right*1.33,base.back*.61+3,.63)
      contact(base.center,y-1.42,base.right*1.15,6,.8)
    }
  }
  for(const [x,y,r] of scene.posts??[])contact(x*scale,y*scale,(r*1.6+2)*scale,(3+r*.3)*scale,.53)
  return page
}

const duration={snow:7.4,mud:9,sand:5.1,grass:1.39,wood:.5,water:1.3,stone:.56,stairs:.46}
const {sin,cos}=Math
const clamp=n=>Math.max(0,Math.min(1,n))
export function underfoot(scene,images,c,signal){
  const {layout,player,weather:wind}=scene
  const {page,swatches,bridges}=groundSheet(scene.things,images)
  const surface=bed(scene,images.terrain,page,swatches.shade)
  const batch=streetBatch(scene,c,surface,page,signal)
  const {stamp}=batch
  const marks=Array.from({length:80},()=>({age:Infinity,life:0}))
  let write=0
  const ghost={x:0,y:0}
  const dot=(id,x,y,w,h,alpha)=>stamp(swatches[id],x-w,y-h,w*2,0,0,h*2,alpha)
  function turn(id,x,y,w,h,angle,a){
    const u=cos(angle),v=sin(angle)
    stamp(swatches[id],x-w*u+h*v,y-w*v-h*u,2*w*u,2*w*v,-2*h*v,2*h*u,a)
  }
  function feet(p){
    const level=p.level??={}
    if(level.x!==p.x||level.y!==p.y){
      level.x=p.x;level.y=p.y
      groundAt(layout,p,level)
    }
    return level
  }
  // Emit at actual sole contacts, independently of callback frequency.
  function step(p,travel){
    if(!(travel>0)||scene.wide)return
    const me=p===player
    const data=feet(p)
    p.nextFoot=(p.nextFoot??0)-travel
    if(p.nextFoot>0)return
    p.left=!p.left
    p.nextFoot+=me?(p.run?34:22.665):p.animal?8:11
    if(me)scene.sound?.step(data.surface,p.run,p.left)
    if(scene.lowMotion||!me&&(scene.budget.light||!['water','snow','mud','grass','sand'].includes(data.surface)))return
    const a=p.face*Math.PI/4
    const side=p.left?1:-1
    const dx=sin(a)*(!me&&p.flip?-1:1),dy=cos(a)
    const mark=marks[write++%marks.length]
    mark.a=Math.atan2(dx,-dy)
    mark.x=p.x+(p.yieldX??0)+dy*side*2.55
    mark.y=p.y+(p.yieldY??0)-dx*side*1.97-data.lift
    mark.side=side;mark.me=me
    mark.amount=me?p.run?1.23:1:.65
    mark.age=0;mark.type=data.surface;mark.life=duration[data.surface]
    if(me&&data.bridge&&!bridges)scene.bridgeBeat={x:p.x,y:p.y,t:scene.seconds}
  }
  function print(m,age){
    const {x,y,type,a,side,amount}=m
    const f=age/m.life
    if(type==='snow'||type==='mud'||type==='sand'){
      const snow=type==='snow'
      const fade=clamp((1-f)*1.72)*amount
      dot(snow?'blue':'silt',x,y,4,4,fade*.23)
      turn(type,x,y,1.77,3.04,a,fade*(snow?.58:.52))
      if(age<.36&&(snow||type==='sand')){
        const u=age/.36
        for(let j=-1;j<=1;j++)
          dot(snow?'white':'sun',x+u*(side*4+j*3),y+5*u-4*u*(1-u)*(7+j),2+u*4,2+u*2,(1-u)*(snow?.68:.37)*amount)
      }
    }else if(type==='water'){
      dot('wave',x,y,2+17*f,1+6*f,.89*(1-f))
      if(f<.38)for(let j=-1;j<=1;j+=2)
        dot('aqua',x+21*j*f,y-125*f*(.38-f),1.36,2.4,(1-f*2.5)*.89)
    }else if(type==='grass'){
      for(let j=-1;j<=1;j++){
        const dy=sin(f*Math.PI)
        const u=x+(side*(5+j*3)+wind.wind*4)*dy
        turn('herb',u,y-3,1.35,5+dy,a+dy*(j+.64),.82*(1-f))
        turn(j?'leaf':'petal',x+f*(16*j+side*9),y+6*f-dy*(8+3*j),
          2.32,2.7,a+f*8,(1-f)*amount)
      }
    }else if(type==='wood'){
      turn('sun',x,y+f,6+f*5,.8,a*.08,(1-f)*.34)
    }else{
      dot('silt',x+side*f*3,y-3*f,4+f*7,1.42+f*4,.17*(1-f)*amount)
      dot('sun',x+side*f*6,y-6*f,1.8+f*3,1.48+f*3,.25*(1-f)*amount)
    }
  }
  function floor(dt,visible,actors,view,near){
    const capital=layout.key==='central',storm=layout.key==='stormveil'
    const {night,sun,lamps,day,cloud,drift,flash}=wind
    const scale=layout.scale
    const cast=(.29-.1*cloud)*day+.108*night
    const lean=sun*.52-.11
    batch.begin()
    // The bridge receives the same casts, footprints and sunlight as the
    // road, both on hardware and when drawing the street through Canvas.
    if(bridges)for(const b of bridges){
      if(!scene.wide&&((b.x+b.w+Math.max(0,b.dx))*scale*view.z+view.ox<0||
        (b.x+Math.min(0,b.dx))*scale*view.z+view.ox>view.width||
        b.y*scale*view.z+view.oy>view.height||(b.y+b.h)*scale*view.z+view.oy<0))continue
      stamp(b.tile,b.x*scale,b.y*scale,b.w*scale,0,b.dx*scale,b.h*scale)
    }
    if(storm)for(const [x,y,w,h] of puddles){
      dot('blue',x*scale,y*scale,w*scale,h*scale,.49)
      dot('aqua',x*scale,y*scale,w*scale*.89,h*scale*.67,.26+flash*.34)
      dot('white',(x+sin(drift+x)*4)*scale,(y-2)*scale,w*.7,.92,.34)
      if(!scene.lowMotion){
        const f=(x+scene.seconds*.9)%1
        dot('wave',x*scale+cos(y)*w*.41,y*scale,10*f,3*f,(1-f)*.53)
      }
    }
    if(capital){
      for(const side of [-1,1]){
        const x=(701+side*96)*scale
        dot('sun',x,725*scale,45,248,.13+.12*day)
        dot('sun',x+side*19,532*scale,20,91,.22)
      }
    }
    if(!scene.wide&&!scene.budget.light)for(const [u,v,r,h] of scene.posts??[]){
      const x=u*scale,y=v*scale
      if(!near({x,y},60))continue
      const dx=h*scale*lean*.65,dy=h*scale*.116
      turn('shade',x+dx*.5,y+dy*.5,(r+.4)*scale,Math.hypot(dx,dy)*.68,-Math.atan2(dx,dy),cast)
    }
    for(const item of visible){
      const {x,y,w,h,base,flip}=item
      const span=flip?-w:w
      const shadowX=h*(lean+(base.tree?.027*sin(drift+x):0))
      const length=h*(.109+.127*Math.abs(sun))
      if(!scene.wide&&(!scene.budget.light||base.hall||base.tree)){
        stamp(base.shadow,x-span/2+shadowX,y+length,span,0,-shadowX,-length,cast)
        if(capital||storm){
          const shine=capital?.17+lamps*.08:.11+wind.rain*.1
          stamp(base.mirror,x-span/2,y+h*.235,span,0,0,-h*.254,shine)
        }
      }
      if(bridges&&item.key==='upright'){
        dot('ember',x+span*.22,y-h*.095,w*.87,h*.21,.22+lamps*.34)
      }
      if(item.id||item.fire||item.key==='lamp'||item.key==='sun-lantern'){
        const color=layout.key==='moonshadow'?'silk':'ember'
        const strength=item.fire?.7:.17+lamps*.45
        dot(color,x,y+1,item.id?39:24,item.id?14:11,strength)
        if(capital||storm)dot(color,x,y+14,7,22,strength*.75)
      }
    }
    if(!scene.wide){
      for(const actor of actors){
        const {height,lift}=feet(actor)
        const passage=actor===player?scene.entry:actor.entry
        const t=passage?.progress??0
        const portal=passage&&scene.world.doors.get(passage.door.id)
        const fade=(actor.alpha??1)*(1-t)
        if(fade<.02)continue
        const x=actor.x+(actor.yieldX??0)+(portal?(portal.x-actor.x)*t:0)
        const y=actor.y+(actor.yieldY??0)-lift+(portal?(portal.y-actor.y-1)*t:0)
        const width=actor.animal?8:5
        if(!scene.budget.light){
          const dx=lean*32
          turn('shade',x+dx*.47,y+3,width,7+Math.abs(dx)*.57,-Math.atan2(dx,7),cast*.98*fade)
          if(capital||actor.level.surface==='water')dot('blue',x,y+6,width+2,11,.31*fade)
        }
        dot('shade',x,y,11-height*.021,3.45,.63*fade)
        if(actor===player)dot('sun',x,y,26,10,.16)
      }
    }
    for(const m of marks){
      if(m.age>=m.life)continue
      m.age+=dt
      if(!scene.wide&&m.age<m.life&&near(m,31))print(m,m.age)
    }
    batch.flush(view)
  }
  function disturbed(x,y){
    ghost.x=x;ghost.y=y
    let cut=clamp(1-Math.hypot(player.x-x,(player.y-y)*1.85)/111)
    for(const m of marks){
      if(!m.me||m.age>Math.min(1.26,m.life))continue
      cut=Math.max(cut,(1-m.age/1.26)*clamp(1-Math.hypot(ghost.x-m.x,(ghost.y-m.y)*1.6)/89))
    }
    return cut
  }
  return {floor,feet,step,disturbed,batch}
}
