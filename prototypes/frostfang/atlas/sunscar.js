import fairStyles from './sunscar.css?inline'
import {foreground} from './foreground.js'
import {separate} from './routines.js'
import {exhibition,finish,startLine} from './sunscar-race.js'
import {festival,greetings,racePoint} from './sunscar-grounds.js'
export {festival,approachBooth,onCourse} from './sunscar-grounds.js'

const {cos,sin,PI,min,max,abs}=Math
const {scale}=festival
const clamp=n=>min(1,max(0,n))

function raceControls(field,scene,open,overview){
  const style=document.createElement('style')
  style.textContent=fairStyles
  field.append(style)
  const dock=document.createElement('div')
  dock.className='race-dock'
  dock.innerHTML=`
    <button type="button" class="watch-heat">Watch race</button>
    <div class="race-board" hidden>
      <div class="race-title"><b>Pet Rally</b><span>Exhibition</span></div>
      <div class="race-standing" role="status"></div>
      <ol aria-label="Race order"><li></li><li></li><li></li></ol>
      <progress aria-label="Race progress" max="1"></progress>
    </div>
    <div class="race-actions" hidden>
      <button type="button" class="race-back">Back to street</button>
      <button type="button" class="race-play">Enter Pet Rally</button>
    </div>`
  field.append(dock)
  const $=selector=>dock.querySelector(selector)
  const button=$('.watch-heat'),board=$('.race-board'),action=$('.race-actions')
  const rank=[...dock.querySelectorAll('li')]
  const title=$('.race-standing'),progress=$('progress')
  const view={name:'Sun Terrace',race:true,focus:[770,178]}
  function watch(){
    overview(false)
    scene.lookout=view
    board.hidden=action.hidden=false
    button.hidden=true
    $('.race-back').focus({preventScroll:true})
  }
  function stopWatching(){
    if(board.hidden)return
    button.hidden=false
    board.hidden=action.hidden=true
    field.querySelector('canvas').focus({preventScroll:true})
  }
  button.onclick=watch
  $('.race-back').onclick=()=>overview(false)
  $('.race-play').onclick=()=>open('rally')
  let last=-1
  function update(heat,time){
    const {order}=heat,leader=order[0]
    // Look a short distance down the lane so a turn arrives in frame
    // before the pack. The camera eases independently from the simulation.
    const target=racePoint(leader.progress+(leader.running?.011:0),.5,view)
    view.focus[0]=target.x
    if(time-last<.095)return
    last=time
    const state=leader.finished?leader.name+' wins!':!leader.progress?'On your marks':leader.progress<1?'Lap 1 of 2':'Final lap'
    if(title.textContent!==state)title.textContent=state
    order.forEach((p,i)=>{
      if(rank[i].textContent!==p.name){
        rank[i].textContent=p.name
        rank[i].dataset.racer=String(p.i)
      }
    })
    progress.value=clamp(leader.progress/finish)
  }
  return {watch,stopWatching,update}
}

function spray(c,brush,p){
  c.save()
  for(const mark of p.kicks){
    const t=mark.age/.37
    if(t>=1)continue
    const {x,y,dx,dy,power}=mark
    const fade=(1-t)*power
    c.globalAlpha=fade
    brush.oval(x,y,2.4,1,'#78360c8a')
    // A low puff drifts away from the fixed impression. Grains fall
    // back to the sand along shorter arcs.
    brush.pool(x-8*t*dx,y-3*t*dy-8*t,5+9*t,3+6*t,'#ffdda1dc')
    for(let i=0;i<3;i++){
      const d=t*(10+i*6),side=t*(i-1)*6
      const lift=t*(1-t)*(20+i*5)*power
      brush.oval(x-d*dx+side*dy,y-.36*(d*dy+side*dx)-lift,1.15,.82,i===1?'#aa591e':'#ffecb9')
    }
  }
  c.restore()
}

function footing(c,brush,p,right,down){
  const {x,y,phase,stride}=p
  if(p.i===1){
    brush.pool(x,y,14,4.8,'#451c11b5')
    if(!p.running)return
    // Follow the hips and three bends in Ribbon’s travelling ground wave.
    for(let i=0;i<4;i++){
      const side=-sin(2*PI*(phase-i*.136))*(i===0?3:i===1?12:i===2?18:13)
      const tail=5+i*8
      brush.pool(x-tail*right+side*down,y-.36*(tail*down+side*right),9-i,3.2-i*.28,'#4315129e')
    }
    return
  }
  const air=p.running?max(0,-cos(4*PI*(phase-.07))):0
  c.save()
  c.globalAlpha*=1-.35*air
  brush.pool(x-2,y,14+9*abs(right)+air*2,5+3*abs(down),'#41170bc9')
  brush.oval(x,y,9+4*abs(right),2.8+1.2*abs(down),'#4d200d54')
  if(p.running)for(let i=0;i<4;i++){
    const near=i%2,front=i<2
    const u=(phase+(front?0:.5)+(near?(p.i===0?.089:.071):0))%1
    if(u>.22)continue
    const forward=stride*((front?.11:-.14)+.11-u)
    const side=(near?-1:1)*(right<0?-1:1)*stride*.046
    brush.oval(x+forward*right+side*down,y+.36*(forward*down-side*right),3,1.17,'#491809af')
  }
  c.restore()
}

// High detail on the straight, 15-degree views around each turn. The
// origin stays at ground level, even during both airborne parts of a stride.
function racer(c,brush,p,image,light){
  const right=cos(p.heading),down=sin(p.heading)
  const row=Math.round(Math.acos(max(-1,min(1,down)))*12/PI)
  const {x,y,size}=p
  if(!light)spray(c,brush,p)
  footing(c,brush,p,right,down)
  const large=image.width/16
  let cell=large,col,sy
  // The mirrored serpent needs the opposite half of its lateral wave
  // so the tail stays on the same side when the camera crosses the axis.
  const phase=p.phase+(right<0&&p.i===1?.5:0)
  if(row===6){
    const index=p.running?Math.round(phase*24)%24:24+min(7,Math.floor(8*p.windup))
    col=index%16
    sy=index<16?0:large
  }else{
    const angle=row>6?row-1:row
    cell=image.width/24
    col=angle%2*12+Math.round(phase*12)%12
    sy=large*2+Math.floor(angle/2)*cell
  }
  c.save()
  c.translate(x,y)
  if(right<0)c.scale(-1,1)
  const anchor=.5+p.pivot*sin(row*PI/12)
  c.drawImage(image,col*cell,sy,cell,cell,-size*anchor,-size*.72,size,size)
  c.restore()
}

const stands=[
  [350,86],[371,87],[392,87],[423,84],[482,78],[539,94],[565,95],[589,96],
  [605,74],[621,94],[698,79],[728,79],[790,96],[813,96],[855,81],[940,92],
  [964,92],[1001,75],[1071,93],[1094,95],[1158,86],[1184,87]
]
const fire=[390,520,650,773,899,1026,1156]
const lamps=[[436,493],[565,507],[669,566],[901,562],[1143,439],[1298,440],[231,725],[359,727],
  [1153,726],[1320,735],[615,941],[850,939],[610,302],[923,301],[705,429],[842,430]]
// Separate the four raised roofs from the market floor. The clip meets
// the masonry along the eave, so a change of view cannot move a doorway.
const roofs=[
  [365,350,278,62,98,'M368 370L429 361 542 354 549 352Q553 375 576 386L527 397 462 403 402 406Z'],
  [1044,296,284,117,113,'M1049 361Q1105 355 1146 315L1148 299 1151 316Q1203 343 1269 320L1271 314 1274 322Q1286 360 1319 386L1318 406 1274 402 1219 390 1169 402 1115 406 1067 392Z'],
  [154,469,122,74,122,'M159 528Q169 506 208 495L213 478 219 496Q253 504 268 528L264 532Q216 545 159 531Z'],
  [1228,542,102,78,136,'M1237 605Q1240 594 1266 587L1274 579 1271 568 1280 546 1289 568 1285 579 1293 588Q1318 595 1321 607Q1289 619 1237 605Z']
]
function pavilions(terrain){
  const sx=terrain.width/1536,sy=terrain.height/1024
  const tiles=roofs.map(([x,y,w,h,lift,outline])=>{
    const tile=document.createElement('canvas')
    tile.width=Math.ceil(w*sx);tile.height=Math.ceil(h*sy)
    const ink=tile.getContext('2d')
    ink.setTransform(tile.width/w,0,0,tile.height/h,-x*tile.width/w,-y*tile.height/h)
    ink.clip(new Path2D(outline))
    ink.drawImage(terrain,x*sx,y*sy,w*sx,h*sy,x,y,w,h)
    return {tile,x:x+w*.5,y:y+h,w,h,lift:lift*.001}
  })
  return (c,brush,view,still)=>{
    const eyeX=(view.width*.5-view.ox)/view.z/scale
    const eyeY=(view.height*.5-view.oy)/view.z/scale
    for(const {tile,x,y,w,h,lift} of tiles){
      if(!brush.visible(x,y,w*.6+16))continue
      const lean=still?0:max(-1,min(1,(x-eyeX)/315))*.047
      const rise=still?0:max(-1,min(1,(eyeY-y)/366))*.034
      c.save()
      c.translate(x,y)
      c.transform(1.024,0,-lean,1+lift+rise,0,0)
      c.drawImage(tile,-w*.5,-h,w,h)
      c.restore()
    }
  }
}

function course(c,brush,images,heat,time,light,still){
  // The higher seats and fire bowls are behind the runners on the near
  // straight. Keep their silhouettes separate from the contact shadows.
  for(const [i,[x,y]] of stands.entries()){
    if(!brush.visible(x,y,48))continue
    const facing=abs(heat.order[0].x-x)<140?0:1
    const h=32+i%3*2
    c.save()
    c.translate(x,y)
    if(heat.order[0].x<x)c.scale(-1,1)
    brush.oval(0,0,9,2,'#220d13b5')
    c.drawImage(images[festival.locals[(i*5+3)%festival.locals.length][0]],facing*144,0,144,144,-h/2,-h*.965,h,h)
    c.restore()
  }
  c.save()
  c.globalAlpha=.72
  for(let i=0;i<3;i++)for(let j=0;j<10;j++){
    c.fillStyle=(i+j)%2?'#5e3325':'#fff1b6'
    c.fillRect(startLine-9+i*6,183+j*6,6,6)
  }
  c.restore()
  for(const p of heat.depth)if(p.y<174&&brush.visible(p.x,p.y,64)){
    racer(c,brush,p,images[p.id],light||still)
  }
  for(const x of fire)if(brush.visible(x,160,40)){
    c.save()
    c.beginPath()
    c.moveTo(x-7,180)
    c.lineTo(x-6,164)
    c.lineTo(x-10,157)
    c.lineTo(x+10,157)
    c.lineTo(x+6,164)
    c.lineTo(x+7,180)
    c.closePath()
    c.clip()
    c.drawImage(images.terrain,x-11,157,22,23,x-11,157,22,23)
    c.restore()
    const f=still?0:sin(time*7+x)+.48*cos(time*17+x)
    brush.pool(x,157,16+f,18+f*2,'#ff79058a')
    brush.oval(x,155-f,2.4,3+f,'#fff4bada')
  }
  for(const p of heat.depth)if(p.y>=174&&brush.visible(p.x,p.y,64)){
    racer(c,brush,p,images[p.id],light||still)
  }
}

function water(c,brush,t,light){
  if(brush.visible(777,587,100)){
    for(let i=0;i<9;i++){
      const phase=(t*1.32+i*.343)%1
      const side=(i%2===0?-1:1)
      const x=777+side*(i<4?14:22)
      const y=i<4?557:577
      const d=i<4?13:22
      brush.oval(x+side*phase*2,y+phase*d,1,4,'#d3fff4b0')
      brush.oval(x+side*2,y+d+1,3.5+phase*5,1,'#ddfff785')
    }
    brush.pool(779,593,58,24,'#42e3ef38')
  }
  if(brush.visible(1421,139,108)){
    for(let i=0;i<(light?21:66);i++){
      const phase=(t*(.9+i%4*.13)+i*.378)%1
      const y=44+phase*138
      const x=1438+i*13%42-42*phase
      brush.oval(x,y,1.2,3+phase*7,'#c1fbff75')
      if(i%4===0)brush.pool(1410+sin(i*12)*33,180+10*sin(t*2+i),15,10,'#95f4ff30')
    }
  }
}

export function sunscarStreet(scene,images,{field,directory,open,overview,town}){
  const {people,things,lowMotion,player}=scene
  const doors=new Map(things.map(door=>[door.id,{x:door.x,y:door.y}]))
  const heat=exhibition()
  const controls=raceControls(field,scene,open,overview)
  directory.querySelector('label').hidden=true
  const canvas=field.querySelector('canvas')
  canvas.setAttribute('aria-label','Sunscar Festival. Tap a building to visit or the track to watch Pet Rally. Arrow keys move, E enters, M shows the grounds and F opens destinations.')
  for(const p of people){
    p.seed=(p.index*.618034+.37)%1
    p.booth=things[p.index]
    p.line=greetings[p.index-things.length]
  }
  scene.weather={wind:.45,night:0,day:1}
  let c,brush,time=0,travel=0,left=false
  const {clip}=foreground(scene,images)
  const roofline=pavilions(images.terrain)
  const prints=[],active=[]
  function update(dt){
    if(!lowMotion||scene.lookout?.race){
      time+=dt
      heat.advance(dt)
    }
    if(scene.lookout?.race)controls.update(heat,time)
    else if(!lowMotion){
      active.length=0
      active.push(player)
      for(const p of people){
        separate(p,dt,active,scene,town)
        p.sortY=p.y+(p.yieldY??0)
        active.push(p)
      }
    }
    while(prints.length&&time-prints[0].time>2.1)prints.shift()
  }
  function prepare(dt,visible,actors,view){
    c.save()
    c.scale(scale,scale)
    c.drawImage(images.terrain,0,0,1536,1024)
    if(!scene.wide)roofline(c,brush,view,lowMotion)
    for(const [x,y,r,h] of scene.posts??[]){
      if(!brush.visible(x,y,54))continue
      brush.pool(x,y,2*r+4,6,'#39152580')
      if(!scene.budget.light){
        c.save()
        c.translate(x,y);c.rotate(-.23)
        brush.pool(-h*.134,0,h*.17,r*.81,'#49192754')
        c.restore()
      }
    }
    if(brush.visible(765,148,620))course(c,brush,images,heat,time,scene.budget.light,lowMotion)
    if(!lowMotion)water(c,brush,time,scene.budget.light)
    c.restore()
    for(const mark of prints){
      c.save()
      c.translate(mark.x,mark.y)
      c.rotate(-mark.face*PI/4)
      c.globalAlpha=.3*(1-(time-mark.time)/2.1)
      brush.oval(mark.left?-2.5:2.5,1,1.6,3.3,'#75351f')
      c.restore()
    }
  }
  function step(p,d){
    travel+=d
    if(travel<(p.run?23:16))return
    travel=0
    left=!left
    scene.sound?.step(p.y/scale<460?'stairs':'stone',p.run,left)
    if(!lowMotion)prints.push({x:p.x,y:p.y,face:p.face,left,time})
  }
  function sprite(c,p,stamp,draw){
    c.save()
    const x=p.x+(p.yieldX??0),y=p.y+(p.yieldY??0)
    const size=.93+.15*clamp((p.y/scale-260)/575)
    const veiled=clip(c,x,y,p===player&&!scene.wide?stamp:null,size)
    if(p===player)scene.behindPost=veiled
    const rise=(454-p.y/scale)/8
    const tread=rise-Math.floor(rise)
    const lift=rise>0&&rise<15?(tread*tread*(3-2*tread)-tread)*3.6:0
    c.translate(x,y-lift)
    c.scale(size,size)
    c.translate(-p.x,-p.y)
    draw(p,stamp)
    c.restore()
  }
  function front(){
    c.save()
    c.scale(scale,scale)
    for(const [x,y] of lamps)if(brush.visible(x,y,40)){
      const power=lowMotion?1:1+.07*sin(time*5+x)+.06*cos(time*9+y)
      brush.pool(x,y,23*power,30*power,'#ff9a1055')
    }
    c.restore()
  }
  function light(door){
    const lit=scene.near?.id===door.id||scene.goal===door.id
    if(door.id==='watch')return
    const pulse=lowMotion?0:sin(time*3+door.x)*1.5
    brush.pool(door.x,door.y+4,lit?58:32,lit?18:8,lit?'#ffcf69ae':'#ffd06f4a')
    if(lit)brush.pool(door.x,door.y-14,26+pulse,35+pulse,'#ffbd466d')
  }
  function hit(p){
    return things.find(d=>abs(p.x-d.x)<d.w*.5&&p.y>d.y-d.h&&p.y<d.y+12)
  }
  return {
    doors,hit,update,prepare,step,sprite,light,watch:controls.watch,stopWatching:controls.stopWatching,
    attach(ctx,tools){c=ctx;brush=tools},
    // The canvas and booths are part of the same ground pass.
    front
  }
}
