import fairStyles from './sunscar.css?inline'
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

// The sheets were rendered from the Rally pets’ gallop and idle clips.
// Nine camera directions cover a half-turn. Mirror for the opposite bend.
// Align contact shadows to the paws, including the higher far-side feet.
function racer(c,brush,p,image,time,light){
  const right=cos(p.heading),down=sin(p.heading)
  const row=Math.round(Math.acos(max(-1,min(1,down)))*8/PI)
  const col=p.running?Math.floor(p.phase*8):8
  const cell=image.width/9
  const dim=p.i===1?59:51
  const feet=(p.i===1?70:74)+abs(row-4)*1.32
  const {x,y}=p
  if(p.running&&!light){
    for(let i=0;i<5;i++){
      const t=(time*3.2+i*.2+p.i*.21)%1
      const trail=12+31*t
      const side=5*sin(i*8.1+p.i)
      brush.pool(x-trail*right+side*down,y-trail*down*.64-9*t-side*right,4+11*t,3+6*t,
        'rgba(255,210,136,'+(.57*(1-t))+')')
    }
  }
  brush.pool(x-4,y,22,6.1,'#481e11ac')
  brush.oval(x,y,13,2.6,'#481d135a')
  c.save()
  c.translate(x,y)
  if(right<0)c.scale(-1,1)
  c.drawImage(image,col*cell,row*cell,cell,cell,-dim*.5,-feet*dim/84,dim,dim)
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
    racer(c,brush,p,images[p.id],time,light)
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
    racer(c,brush,p,images[p.id],time,light)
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

export function sunscarStreet(scene,images,{field,directory,open,overview}){
  const {people,things,lowMotion,player}=scene
  const doors=new Map(things.map(door=>[door.id,{x:door.x,y:door.y}]))
  const heat=exhibition()
  const controls=raceControls(field,scene,open,overview)
  directory.querySelector('label').hidden=true
  const canvas=field.querySelector('canvas')
  canvas.setAttribute('aria-label','Sunscar Festival. Tap a building to visit or the track to watch Pet Rally. Arrow keys move, E enters, M shows the grounds and F opens destinations.')
  for(const p of people){
    p.booth=things[p.index]
    p.line=greetings[p.index-things.length]
  }
  scene.weather={wind:.45,night:0,day:1}
  let c,brush,time=0,travel=0,left=false
  // Restore only the foreground silhouettes. A walker can pass behind
  // the piers, balcony rail and fountain without disappearing under the plaza.
  const cuts=[
    [543,804,145,174,'M544 977V905L571 874V837L601 816V808H618L644 837V873H685V977Z'],
    [781,807,136,175,'M782 978V872H819V835L849 809L888 836V884L907 902V978Z'],
    [740,531,74,67,'M748 598V568L769 550L775 534L783 540L787 551L806 568V598Z'],
    [608,279,121,59,'M610 322V301L621 281L628 304L672 316L726 318V337L647 331Z'],
    [813,281,126,58,'M815 318L886 314L915 304L919 283L933 300V321L863 333L815 336Z']
  ].map(([x,y,w,h,path])=>({x,y,w,h,path:new Path2D(path)}))
  const prints=[]
  function update(dt){
    if(!lowMotion||scene.lookout?.race){
      time+=dt
      heat.advance(dt)
    }
    if(scene.lookout?.race)controls.update(heat,time)
    while(prints.length&&time-prints[0].time>2.1)prints.shift()
  }
  function prepare(){
    c.save()
    c.scale(scale,scale)
    c.drawImage(images.terrain,0,0,1536,1024)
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
    // A crowd member gives the player's silhouette priority on a narrow lane.
    c.save()
    if(p!==player&&p.y>=player.y&&abs(p.x-player.x)<15&&p.y-player.y<27)c.globalAlpha=.42
    const size=.93+.15*clamp((p.y/scale-260)/575)
    c.translate(p.x,p.y)
    c.scale(size,size)
    c.translate(-p.x,-p.y)
    draw(p,stamp)
    c.restore()
  }
  function front(){
    c.save()
    c.scale(scale,scale)
    for(const {x,y,w,h,path} of cuts){
      if(!brush.visible(x+w/2,y+h/2,w))continue
      c.save()
      c.clip(path)
      c.drawImage(images.terrain,x,y,w,h,x,y,w,h)
      c.restore()
    }
    for(const [x,y] of lamps)if(brush.visible(x,y,40)){
      const power=lowMotion?1:1+.07*sin(time*5+x)+.06*cos(time*9+y)
      brush.pool(x,y,23*power,30*power,'#ff9a1055')
    }
    c.restore()
  }
  function light(door){
    const lit=scene.near?.id===door.id||scene.goal===door.id
    const glow=lowMotion?0:sin(time*3+door.x)*1.5
    brush.pool(door.x,door.y+4,lit?58:32,lit?18:8,lit?'#ffda75ab':'#ffd06f4a')
    for(const side of [-1,1])brush.pool(door.x+side*door.w*.19,door.y-door.h*.27,14+glow,20+glow,'#fff0a055')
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
