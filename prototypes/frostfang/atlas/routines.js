import {distance,stride} from '../path.js'
import {animals,facePoint} from './life.js'
import {tradeArt} from './trades.js'
import {anvils} from './poses.js'

const {abs,sin,PI}=Math
const clamp=x=>Math.min(1,Math.max(0,x))
const rounds={
  // Exercise yard, evening watch route and animal trail. Moving residents
  // turn at real walkable waypoints, including the narrow harbor stairs.
  frostfang:[[553,295],[[720,825],[763,690],[808,815]],[[415,811],[528,807],[643,815]]],
  stormveil:[[1087,472],[[722,789],[855,729],[928,798]],[[1250,788],[1334,793],[1329,777]]],
  'ashen-leaf':[[488,717],[[653,834],[728,760],[824,844]],[[502,460],[585,452],[645,489]]],
  moonshadow:[[1363,270],[[412,824],[494,784],[556,846]],[[1214,857],[1190,767],[1296,771]]],
  central:[[237,648],[[401,381],[496,388],[447,379]],[[370,603],[442,617],[482,592]]]
}
const regulars={
  frostfang:['That first bowl tastes twice as good after the climb.','I promised the night watch a pair of dry gloves.'],
  stormveil:['The sparring yard will have to wait. The broth is hot.','I need a coil of rope before the next squall.'],
  'ashen-leaf':['They put wild mushrooms in the broth this time of year.','I’m taking grafting tape up to the Register.'],
  moonshadow:['The cook knows who I am, even with this mask.','I traded my last bolt of silk for a name.'],
  central:['The weaver left the last piece of blue silk for me.','A hunter just brought in a bundle of beacons.']
}
const welcome={
  frostfang:'The lanterns are lit. You made it across the pass.',
  stormveil:'Watch the signal flags. The high bridge catches the wind.',
  'ashen-leaf':'A new branch for the Register. Welcome to the grove.',
  moonshadow:'Keep your name close. The lanterns will show you the way.',
  central:'Welcome to the capital. Follow the sun seals up to the tower.'
}
const veteran={
  frostfang:'We kept your lantern burning through the whiteout.',
  stormveil:'The crew heard the news. There’s a place for you on the pier.',
  'ashen-leaf':'The clerk has added a line under your name on the Register.',
  moonshadow:'The Listening House knows your story. Our doors are still closed to strangers.',
  central:'Word of your journey reached the Archives ahead of you.'
}

export function residentLine(scene,p,wave=false){
  if(scene.layout.openAir)return p.line
  const profile=scene.profile(),key=scene.layout.key
  const greeting=p.guard||p.kind==='royal-guard'||p.kind==='patrol'
  const injured=profile.hurt&&key!=='central'
  if(injured&&(p.kind==='medic'||greeting||wave)&&(!profile.academy||profile.objective==='hospital'))
    return 'You look hurt. The healer is in the Hospital.'
  if(profile.leader&&(greeting||wave))return key==='central'?'Welcome to Central, Kage. The council is in session.':'Welcome back, Kage. The watch is at your service.'
  if(profile.academy&&(wave||p.craft==='drill'||greeting))
    return wave?welcome[key]:'Every shinobi starts with a single drill. Take your time. I’ll keep watch.'
  if(profile.story&&(p.kind==='chronicle-scribe'||p.welcomes))return veteran[key]
  if(greeting&&profile.rank&&!profile.academy&&profile.level>=15)
    return 'Good to see you, '+profile.rank+'. '+(p.line.split(' · ').at(-1))
  if(wave)return profile.story?veteran[key]:welcome[key]
  return p.line
}

export function separate(p,dt,active,scene,nav){
  // Paired hand-offs have a single shared anchor. A passer-by yields
  // instead. Keep feet on a clear patch of the same collision field.
  if(p.entry||p.fixed||p.relay||p.role||p.vendor||p===scene.speaker||p===scene.meeting){
    p.yieldX=p.yieldY=0
    return
  }
  let offset=0,side=0
  for(const other of active){
    const dx=p.x-other.x,dy=p.y-other.y
    if(abs(dx)>17||abs(dy)>14)continue
    const dist=Math.hypot(dx,dy*1.22)
    if(dist>16)continue
    const force=16-dist
    if(abs(dx)>=abs(dy)*.73)offset+=Math.sign(dx||p.seed-.5)*force
    else side+=Math.sign(dy||1)*force*.74
  }
  const f=1-Math.exp(-dt*12)
  const a=p.yieldX??0,b=p.yieldY??0
  const u=a+(Math.max(-16,Math.min(16,offset))-a)*f
  const v=b+(Math.max(-12,Math.min(12,side))-b)*f
  if(abs(u)+abs(v)<.12){p.yieldX=p.yieldY=0;return}
  const pos={x:p.x+u,y:p.y+v}
  if(nav.clear(p,pos)){p.yieldX=u;p.yieldY=v}
  else if(nav.clear(p,{x:p.x-u,y:p.y-v})){p.yieldX=-u;p.yieldY=-v}
  else p.yieldX=p.yieldY=0
}

export function residents(scene,nav,images,pace){
  const {layout,people,player,world}=scene
  const {key,scale,doors}=layout
  const [yard,watch,trail]=rounds[key]
  const pos=([x,y])=>({x:x*scale,y:y*scale})
  const local=(kind,location,line,extra={})=>{
    const person={kind,...nav.nearest(pos(location)),face:1,phase:0,flip:false,moving:false,line,...extra}
    people.push(person)
    return person
  }
  const route=points=>points.map(point=>point.map(n=>n*scale))
  const watchman=local('patrol',watch[0],key==='central'?
    'Council guard · Keep the center clear for the procession.':'Watch · I take the long way round at dusk to check the lights.',
    {patrol:route([...watch.slice(1),watch[0]]),guard:true,speed:17})
  if(key==='central'){
    local('royal-guard',[402,365],'Council guard · The council doors stand open to all four villages.',{guard:true})
    local('royal-guard',[478,365],'Council guard · Follow the gold steps down to the parade.',{guard:true,flip:true})
    local('courier',[890,981],'Scout · I’m taking the next dispatch up to the rally board.',{
      speed:29,patrol:route([[835,901],[814,791],[827,612],[919,592],[818,612],[825,850],[890,981]])})
    local('patrol',[990,586],'Scout · We keep a horn and a fresh banner by the rally board.',{guard:true})
  }
  const tutor=key==='central'?'Arena student':'Student'
  for(const sign of [-1,1]){
    local(sign===1?'patrol':'pilgrim',[yard[0]+sign*13.5/scale,yard[1]],
      tutor+' · '+(sign===1?'Let your partner take the first step.':'The guard comes up as the forward foot lands.'),
      {craft:'drill',partner:sign===1,pair:yard[0]*.018,face:1,flip:sign>0,fixed:true})
  }
  if(key==='stormveil'){
    for(const side of [-1,1])local(side===1?'courier':'pilgrim',[1117+side*13.5/scale,512],
      'Challenger · In this wind I have to keep my weight low.',
      {craft:'drill',partner:side===1,pair:1.3,face:1,flip:side>0,fixed:true})
  }
  if(key==='ashen-leaf')local('coast-sovereign-smith',anvils[key],
    'Mill smith · The wheel needs new iron tires before the rains.',{craft:'smith',fixed:true})
  if(key==='central'){
    const smith=people.find(p=>p.kind==='coast-sovereign-smith')
    if(smith)Object.assign(smith,{craft:'smith',fixed:true,face:1,
      line:'Goro · Watch the colour of the steel. Bring your materials inside and I’ll show you the patterns.'})
  }
  // A gate runner starts in earshot of the arrival point, then rejoins
  // the neighborhood. Returning from a service never moves the hero.
  const start=layout.spawn
  const post=nav.nearest({x:start.x+(key==='central'?47:-43),y:start.y-26},
    (u,v)=>nav.clear(start,{x:u,y:v})&&Math.hypot(u-start.x,v-start.y)>30)
  const runner=local('courier',[post.x/scale,post.y/scale],'Runner · '+welcome[key],
    {welcomes:true,wait:10.6,speed:23,face:1,flip:post.x>start.x})
  runner.patrol=[...route(watch),[post.x,post.y]]
  if(key==='central')runner.patrol=route([[806,906],[882,977],[817,898],[733,874]])
  const routes=[]
  for(const [i,kind] of animals[key].entries()){
    const path=i?[[485,607],[539,591],[492,627]]:trail
    const p=people.find(person=>person.kind===kind&&!person.animal)??
      local(kind,path[0],kind==='ember-fox'?'A fox sniffs your boots.':'A hound pricks up its ears.')
    p.animal=true;p.speed=i?25:21
    p.patrol=route([...path.slice(1),path[0]])
  }
  for(const [i,id] of (key==='central'?['grand-marketplace','shinobi-outpost']:['cafeteria','shop']).entries()){
    const door=doors.find(d=>d.id===id)
    const dir=i?-1:1
    const stop=world.doors.get(id).landing
    const home=nav.nearest({x:stop.x+dir*72,y:door.y+40})
    // Leave space for the player at the counter. A customer stops to
    // order here, then walks to an actual door before going indoors.
    const counter=nav.nearest({x:stop.x+dir*18,y:stop.y-3},(x,y)=>nav.clear(stop,{x,y}))
    const next=key==='central'?(i?'ancient-archives':'hall-of-legends'):(i?'card-hall':'story-hall')
    const entrance=world.doors.get(next).landing
    const p=local(i?'merchant':'pilgrim',[home.x/scale,home.y/scale],
      'Customer · '+regulars[key][i],{speed:i?20:15})
    p.patrol=[[counter.x,counter.y],[entrance.x,entrance.y]]
    p.order=door
    p.visit=doors.find(d=>d.id===next)
    p.wait=i?7.1:1.26
  }
  const occupied=[]
  for(const [i,p] of people.entries()){
    p.seed=(i*.618034+key.length*.185)%1
    p.breath=p.seed
    p.guard||=p.kind.includes('defender')||p.kind==='royal-guard'
    if(p.kind==='ember-fox')p.animal=true
    if(p.craft==='smith'){
      // The anvil and smith occupy one fixed pose. Speak from the public
      // side of the block without moving the smith out from behind it.
      Object.assign(p,pos(anvils[key]))
      p.approach=nav.nearest({x:p.x,y:p.y+12})
    }else if(!p.porter&&!p.vendor&&p.role!=='escort'&&p.role!=='herald'&&(!p.activity||p.role==='shopper')){
      // Settle a static cast member before arming patrols, with room for
      // two boots at the nearest counter and clearance at each doorway.
      const q=nav.nearest(p,(x,y)=>!occupied.some(other=>abs(other.y-y)<8&&abs(other.x-x)<14)&&
        !doors.some(d=>abs(world.doors.get(d.id).landing.x-x)<13&&abs(d.y+16-y)<10))
      p.x=q.x;p.y=q.y
    }
    occupied.push(p)
    p.initialFace=p.face;p.initialFlip=p.flip
    if(!p.patrol)continue
    p.wait??=p.seed*3
    p.wait+=p.seed*.64
    p.speed??=pace*(.89+p.seed*.4)
    p.leg=0;p.debt=0;p.path=null
    routes.push(p)
  }
  watchman.wait=0

  function threshold(p,dt){
    const door=world.doors.get(p.entry.door.id)
    door.passing=1
    const change=p.entry.out?-dt:dt
    p.entry.progress=clamp(p.entry.progress+change/.54)
    p.face=p.entry.out?0:4
    p.moving=true
    p.phase+=dt*1.45
    if(p.entry.progress>=1){
      p.hidden=true
      p.moving=false
      p.entry=null
      p.wait=(scene.weather.sky==='night'?21:8)+12*p.seed
    }else if(p.entry.progress<=0)p.entry=null
  }
  function patrol(p,dt){
    p.debt+=dt
    if(!p.entry&&p.debt<.24&&!world.onScreen(p,107))return
    dt=p.debt;p.debt=0
    p.moving=false
    if(p.entry)return threshold(p,dt)
    if((p.wait-=dt)>0)return
    if(p.hidden){
      p.hidden=false
      p.entry={door:p.visit,out:true,progress:1}
      return
    }
    if(p.animal&&!images[p.kind+'-walk'])return
    if(!p.path){
      const to=p.patrol[p.leg]
      const target=nav.nearest({x:to[0],y:to[1]})
      p.path=nav.route(p,target)
      p.target=target
    }
    const aim=p.path[0]
    if(aim){
      const dx=aim.x-p.x,dy=aim.y-p.y,d=Math.hypot(dx,dy)
      const speed=p.speed*(scene.sky.late?(p.guard?1.21:.85):1)
      const moved=stride(p,nav,dx,dy,d,Math.min(d,speed*dt))
      facePoint(p,p.x+dx,p.y+dy)
      p.phase+=moved/(p.animal?16:22)
      p.moving=moved>.002
      if(distance(aim,p)<.44)p.path.shift()
      else if(!p.moving&&dt>.001){p.path=null;p.wait=.13;return}
      if(p.path.length)return
    }
    if(p.order&&p.leg===0){
      const shop=world.doors.get(p.order.id)
      facePoint(p,shop.x,shop.y)
      p.wait=3.4+p.seed*2.2
    }else if(p.visit&&distance(p,world.doors.get(p.visit.id).landing)<12){
      p.entry={door:p.visit,progress:0}
    }else{
      p.wait=.91+p.seed*2.54+.71*sin(p.seed+scene.seconds)**2
      if(p.animal)p.wait+=2.7
    }
    p.path=null
    p.leg=(p.leg+1)%p.patrol.length
  }
  const active=[]
  function update(dt,listener){
    if(!scene.lowMotion)for(const p of routes)if(p!==listener)patrol(p,dt)
    active.length=0
    active.push(player)
    for(const p of people){
      if(p.hidden||!world.onScreen(p,110))continue
      if(p.prevX!=null&&p.moving){
        const d=Math.hypot(p.x-p.prevX,p.y-p.prevY)
        if(d<13)world.step(p,d)
      }
      p.prevX=p.x;p.prevY=p.y
      if(!scene.lowMotion)separate(p,dt,active,scene,nav)
      active.push(p)
      p.sortY=p.y+(p.yieldY??0)
      if(p.saluting){
        p.saluting+=dt/1.56
        if(p.saluting>=1||p.moving||p.entry)p.saluting=0
      }
      if(p.entry||p.animal||p.fixed||p.moving||p.activity||p.load||p.relay||p.role||p===listener)continue
      const near=distance(p,player)
      if(near<58&&nav.clear(p,player)){
        if(!p.noticed&&(p.guard||p.welcomes)&&p.kind!=='royal-guard'&&!scene.lowMotion)p.saluting=.015
        p.noticed=true
        facePoint(p,player.x,player.y)
      }else if(near>86&&p.noticed){
        p.noticed=false
        p.face=p.initialFace;p.flip=p.initialFlip
      }
    }
  }
  return {update,draw:tradeArt(scene,images),
    mark(c,p,time){
      if(p!==scene.greeter||p.hidden||p.entry)return
      const x=p.x+(p.yieldX??0),y=p.y-44+(scene.lowMotion?0:sin(time*3)*1.28)
      c.save()
      c.fillStyle='#fff4cf';c.strokeStyle='#362017';c.lineWidth=1.1
      c.beginPath();c.roundRect(x-8,y-5,16,10,4);c.fill();c.stroke()
      c.fillStyle='#593516'
      for(let i=-1;i<=1;i++){
        c.beginPath();c.arc(x+i*3.5,y,1,0,2*PI);c.fill()
      }
      c.restore()
    }}
}
