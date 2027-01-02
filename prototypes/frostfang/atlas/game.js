import catalog from 'virtual:village-walk-art'
import style from './game.css?inline'
import fontURL from '../cinzel-latin-700-normal.woff2?url'
import {places,outskirts} from './places.js'
import {navigation,stride,distance} from '../path.js'
import {renderer} from '../paint.js'
import {frameBudget} from './pace.js'
import {actorSheet} from './actor-sheet.js'
import {insideCast} from './inside/cast.js'
import {streetLife} from './rhythm.js'
import {castFor,greet,facePoint,startRounds} from './life.js'
import {neighborhood} from './neighbors.js'
import {streetCompany} from './pageantry.js'
import {playerGaitTilesPerSecond,sectorGaitTilesPerSecond} from '../../../shared/sector-gait-rates.ts'
import {villageRooms} from './game-room.js'

let font
function loadFont(){
  font??=new FontFace('Cinzel','url("'+fontURL+'")',{weight:'700'}).load()
    .then(face=>document.fonts.add(face)).catch(()=>{})
  return font
}

// Keep only the current player's presentation state. No inventory, character
// stats or transactions live here. A screen return resumes at the same door.
let traveler
function remember(name,key){
  if(traveler?.name!==name)traveler={name,stops:{}}
  return traveler.stops[key]??={visited:new Set(),wide:false}
}

const icons={
  map:'M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3ZM9 2v17M15 5v17',
  places:'M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1',
  world:'M12 2a10 10 0 1 0 .1 0M2 12h20M12 2c7 7 7 13 0 20-7-7-7-13 0-20Z',
  settings:'M10 2l-.5 2.5-2.2 1.3L5 5 3 8.5l2 1.8v3.4l-2 1.8L5 19l2.3-.8 2.2 1.3.5 2.5h4l.5-2.5 2.2-1.3 2.3.8 2-3.5-2-1.8v-3.4l2-1.8L19 5l-2.3.8-2.2-1.3L14 2ZM12 8.5a3.5 3.5 0 1 0 .1 0'
}
const toolbar=Object.entries(icons).map(([name,path])=>
  '<button class="'+name+'" type="button"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+path+'"/></svg><span></span></button>').join('')
const template=`
  <div class="scene" tabindex="-1">
    <header><img alt=""><div class="title"><strong></strong><small></small></div>${toolbar}</header>
    <div class="field">
      <canvas tabindex="0" aria-label="Village streets. Tap a building or use arrow keys to move. E enters, T talks and M changes the view."></canvas>
      <div class="notice" role="status" hidden></div>
      <button type="button" class="enter" hidden></button>
    </div>
    <div class="inside" hidden>
      <div class="floor-wrap">
        <div class="floor">
          <canvas tabindex="0" aria-label="Walk inside the building or select the host"></canvas>
          <button id="inn-host" type="button"></button>
          <button id="inn-glint" type="button">✦</button>
        </div>
      </div>
      <div class="dialogue">
        <strong class="room-name"></strong>
        <small class="keeper"></small>
        <div class="greeting" role="status"></div>
        <div class="actions"><button class="talk" type="button"></button><button class="room-leave" type="button">Leave</button></div>
      </div>
    </div>
    <dialog aria-labelledby="directions">
      <div class="directory-title"><strong id="directions">Destinations</strong><button type="button" class="close" aria-label="Close">×</button></div>
      <p>Choose a building to walk there. Once you’ve been inside, you can visit it directly.</p>
      <label><input type="checkbox"> Approach the host automatically</label>
      <div class="list"></div>
      <button class="exit" type="button"></button>
    </dialog>
  </div>`

const directions=['w','a','s','d','arrowup','arrowleft','arrowdown','arrowright']
export async function mountVillage(element,{place:key,player:name,figure,signal,open,nearGate,names,reduced:lowMotion,lite}){
  const layout=places[key],external=outskirts(key),{doors,gate}=layout
  if(!catalog[key]||doors.some(d=>!names[d.id]))throw Error('Incomplete village directory')
  const response=await fetch(catalog[key],{signal})
  if(!response.ok)throw Error('Missing village art')
  const [assets,appearance]=await Promise.all([response.json(),figure])
  if(appearance){
    assets.banks=appearance.banks
    assets.images.player=appearance.sheet
  }
  signal.throwIfAborted()
  const things=layout.scenery(),town=navigation(things,layout,assets.town)
  const memory=remember(name,key)
  const images={},loading=new Map()
  appearance?.outfit?.then(image=>{
    if(image&&!signal.aborted)images.equipped=image
  })
  const sources={...assets.images,wolf:assets.crest}
  const textures=new Set(['terrain',...things.filter(s=>s.id||s.arch).map(s=>s.key)])
  function loadSprite(id){
    if(loading.has(id))return loading.get(id)
    const image=new Image()
    image.src=sources[id]
    const ready=image.decode().then(async()=>{
      if(signal.aborted)return
      if(textures.has(id)&&typeof createImageBitmap==='function'){
        try{
          const bitmap=await createImageBitmap(image)
          if(signal.aborted)bitmap.close()
          else images[id]=bitmap
          return
        }catch{ /* Fall back to the original image on low-memory devices. */ }
      }
      images[id]=actorSheet(image,id)
    }).catch(error=>{loading.delete(id);throw error})
    loading.set(id,ready)
    return ready
  }
  signal.addEventListener('abort',()=>{
    for(const image of Object.values(images)){
      image.close?.()
      for(const cell of image.frames??[])cell?.close()
    }
    loading.clear()
  },{once:true})
  const streetKinds=new Set(castFor(layout).map(([kind])=>kind))
  const interiorOnly=new Set(insideCast(key).filter(kind=>!streetKinds.has(kind)))
  await Promise.all([loadFont(),...Object.keys(sources).filter(id=>!interiorOnly.has(id)).map(loadSprite)])
  signal.throwIfAborted()

  // Scope the map controls and styles to this one mounted scene.
  const root=element.shadowRoot??element.attachShadow({mode:'open'})
  root.innerHTML='<style>'+style+'</style>'+template
  const $=selector=>root.querySelector(selector)
  const shell=$('.scene'),field=$('.field'),canvas=$('.field canvas'),notice=$('.notice')
  const directory=$('dialog'),enter=$('.enter'),subtitle=$('.title small')
  shell.classList.add(key)
  $('header img').src=assets.crest
  $('.title strong').textContent=layout.title
  const budget=frameBudget()
  budget.configure(lite||lowMotion?'light':'auto')
  const player={...layout.spawn,...memory.position,face:0,phase:0,moving:false,run:false}
  const people=layout.locals.map(([kind,x,y,face,flip,patrol],index)=>({
    kind,x,y,face,flip,index,breath:index*.38197,phase:0,patrol:patrol&&[...patrol,[x,y]],leg:0,wait:index*.25,moving:false
  }))
  const scene={layout,external,player,people,things,budget,lowMotion,labels:true,wide:memory.wide,
    outside:false,path:[],marks:[],visited:new Set(),stands:[],book:{p:{},town:{}},
    viewport:{innerWidth:field.clientWidth,innerHeight:field.clientHeight}}
  const life=streetLife(scene,town,assets.pack,{[key]:assets.crest})
  const work=startRounds(layout,town,people,lowMotion,scene.stands)
  const daily=neighborhood(layout,people,lowMotion),parade=streetCompany(layout,people,lowMotion)
  for(const p of people){
    if(p.role==='shopper')p.activity={type:'shop',time:p.index*.2}
    p.line=greet(layout,p,p.index)
  }
  const paint=renderer(canvas,scene,images,{ATLAS:key,FALLS:key==='frostfang',CIRCULAR:false,
    LAYOUTS:true,FACILITIES:names,BANKS:assets.banks})
  const keys=new Set()
  let goal,prepared,frame=0,last=0,hideAt=0,paused=false,visible=true
  const rooms=villageRooms({root,scene,assets,images,loadSprite,names,signal,open,
    visit(door){
      memory.visited.add(door.id)
      memory.position={x:player.x,y:player.y}
      memory.wide=false
      field.hidden=door.id!=='village-home'
      enter.hidden=true
    },
    leave(){
      field.hidden=false
      player.face=0
      budget.pause()
      last=0
      canvas.focus({preventScroll:true})
    }
  })
  function stop(){
    keys.clear()
    scene.meeting=scene.lookout=scene.speaker=null
    scene.path=[]
    player.moving=false
    goal=null
    prepared?.art.release()
    prepared=null
    rooms.stop()
  }
  function say(line,ms=3300){
    notice.textContent=line
    notice.hidden=!line
    hideAt=performance.now()+ms
  }
  function setTool(id,label,action=label){
    const button=$('.'+id)
    button.title=action
    button.setAttribute('aria-label',action)
    button.lastElementChild.textContent=label
  }
  function overview(wide){
    stop()
    scene.wide=memory.wide=wide
    budget.pause()
    notice.hidden=true
    setTool('map',wide?'Street view':'Overview')
    $('.map').setAttribute('aria-pressed',String(wide))
  }
  function visit(door){
    let ready=prepared
    if(ready?.art.failed){ready.art.release();ready=null}
    prepared=null
    stop()
    player.face=4
    rooms.enter(door,ready,memory.assist)
  }
  function cross(){
    stop()
    memory.position=undefined
    memory.wide=false
    Object.assign(player,{...layout.arrival,face:4})
    open('gate')
  }
  function route(target,door){
    overview(false)
    goal=door
    scene.path=town.route(player,target)
    if(door&&distance(player,target)<6)visit(door)
    else if(door&&scene.path.length)say('Heading to '+names[door.id],1500)
  }
  function approach(door){
    route({x:door.x,y:door.y+17},door)
  }
  function talk(person){
    stop()
    scene.speaker=person
    person.moving=false
    if(!person.fixed)facePoint(person,player.x,player.y)
    player.face=(Math.round(Math.atan2(person.x-player.x,person.y-player.y)*4/Math.PI)+8)%8
    say(person.line,4500)
  }
  function greetResident(person){
    if(distance(player,person)<63&&town.clear(player,person))return talk(person)
    route(person)
    scene.meeting=person
    person.moving=false
    while(scene.path.length&&distance(scene.path.at(-1),person)<27)scene.path.pop()
  }
  function focus(view){
    scene.lookout=view
    player.face=view.face??0
    player.moving=false
    scene.visited.add(view)
    if(view.line)say(view.line)
  }
  canvas.onpointerdown=event=>{
    if(paused||event.button!==0)return
    event.preventDefault()
    canvas.focus({preventScroll:true})
    const rect=canvas.getBoundingClientRect()
    const x=(event.clientX-rect.left)*scene.viewport.innerWidth/rect.width
    const y=(event.clientY-rect.top)*scene.viewport.innerHeight/rect.height
    const p=paint.toWorld(x,y),sign=paint.hit(x,y)
    if(sign==='gate'||(!sign&&Math.abs(p.x-gate.x)<107&&p.y>gate.y-133&&p.y<gate.y+17)){
      route({x:gate.x,y:gate.y+8})
      return
    }
    if(!sign&&!scene.wide){
      const person=paint.resident(p)
      if(person)return greetResident(person)
    }
    const view=(layout.pauses??layout.views).find(v=>v===sign||!sign&&v.hit?.(p.x/layout.scale,p.y/layout.scale))
    if(view){
      route({x:view.x*layout.scale,y:view.y*layout.scale})
      if(scene.path.length)scene.path.at(-1).pause=view
      else focus(view)
      return
    }
    const door=sign||[...things].reverse().find(s=>s.id&&Math.abs(p.x-s.x)<s.w*.46&&p.y<s.y+5&&p.y>s.y-s.h*.89)
    if(door?.id)approach(door)
    else route(p)
  }
  function showDirectory(){
    stop()
    const list=$('.list')
    list.replaceChildren()
    const choice=(label,act)=>{
      const el=document.createElement('button')
      el.textContent=label
      el.type='button'
      el.onclick=()=>{directory.close();act();schedule()}
      return el
    }
    for(const door of doors){
      const row=document.createElement('div')
      row.append(choice(names[door.id],()=>approach(door)))
      if(memory.visited.has(door.id)){
        const fast=choice('Visit',()=>{
          overview(false)
          Object.assign(player,{x:door.x,y:door.y+17})
          paint.reset()
          life.reset()
          visit(door)
        })
        fast.setAttribute('aria-label','Visit '+names[door.id])
        row.append(fast)
      }
      list.append(row)
    }
    const assist=$('input')
    assist.checked=!!memory.assist
    assist.onchange=()=>{memory.assist=assist.checked}
    directory.showModal()
    suspend()
  }
  setTool('places','Destinations')
  setTool('world','World Map','Enter World Map')
  setTool('settings','Settings')
  $('.map').onclick=()=>overview(!scene.wide)
  $('.places').onclick=showDirectory
  $('.world').onclick=()=>open('world-map')
  $('.settings').onclick=()=>open('settings')
  $('.close').onclick=()=>directory.close()
  $('.exit').textContent=layout.exit+' · '+(external.public?'Plaza':'Outskirts')
  $('.exit').onclick=()=>{directory.close();route({x:gate.x,y:gate.y+8})}
  directory.onclose=schedule
  directory.onclick=e=>{if(e.target===directory)directory.close()}
  enter.onclick=()=>{if(scene.near)visit(scene.near)}
  window.addEventListener('keydown',event=>{
    if(paused||!visible||directory.open||event.altKey||event.metaKey||event.ctrlKey||event.defaultPrevented)return
    if(event.target!==element&&event.target!==document.body)return
    const key=event.key.toLowerCase(),moving=directions.includes(key)
    if(moving)event.preventDefault()
    if(event.repeat)return
    if(rooms.active)return rooms.keydown(key)
    if(moving){
      const held=[...keys]
      overview(false)
      for(const k of held)keys.add(k)
      keys.add(key)
    }else if(key==='shift')keys.add(key)
    else if(key==='m')overview(!scene.wide)
    else if(key==='escape')overview(false)
    else if(key==='f')showDirectory()
    else if(key==='e'&&scene.near)visit(scene.near)
    else if(key==='t'&&!scene.wide){
      const person=people.filter(p=>distance(player,p)<86&&town.clear(player,p)).sort((a,b)=>distance(player,a)-distance(player,b))[0]
      if(person)talk(person)
      else say('Move closer to a resident to talk.')
    }
  },{signal})
  window.addEventListener('keyup',event=>{
    const key=event.key.toLowerCase()
    keys.delete(key)
    rooms.keyup(key)
  },{signal})
  window.addEventListener('blur',stop,{signal})

  function move(dt,time){
    const held=(a,b)=>Number(keys.has(a)||keys.has(b))
    player.moving=false
    do{
      const target=scene.path[0]
      const dx=target?target.x-player.x:held('d','arrowright')-held('a','arrowleft')
      const dy=target?target.y-player.y:held('s','arrowdown')-held('w','arrowup')
      const length=Math.hypot(dx,dy)
      if(!target&&!length)return
      player.run=keys.has('shift')||!!target&&distance(player,scene.path.at(-1))>100
      const pace=playerGaitTilesPerSecond[player.run?'run':'walk']*34
      const travel=Math.min(pace*dt,length)
      if(stride(player,town,dx,dy,length,travel)>.001){
        player.moving=true
        player.phase+=travel/(player.run?68:45.33)
        if(goal&&goal.id!=='village-home'&&!prepared&&distance(player,goal)<240)prepared=rooms.prepare(goal)
        const lastMark=scene.marks.at(-1)
        if(!lowMotion&&(!lastMark||distance(player,lastMark)>10))scene.marks.push({x:player.x,y:player.y,time,face:player.face})
      }
      if(nearGate&&distance(player,gate)<340){nearGate();nearGate=undefined}
      if(player.y>=gate.y-5)return cross()
      if(!target||travel<length||distance(player,target)>=.5)return
      scene.path.shift()
      dt-=travel/pace
      if(target.pause)focus(target.pause)
      if(!scene.path.length&&goal){
        if(distance(player,goal)<40)visit(goal)
        else{stop();say('Try the entrance on the street.')}
        return
      }
    }while(dt>0&&scene.path.length&&!scene.lookout)
  }
  function patrol(dt) {
    for(const p of people) {
      if(!p.patrol || p===scene.speaker || p===scene.meeting)continue
      p.moving=false
      p.wait-=dt
      if(p.wait>0) continue
      const [x,y]=p.patrol[p.leg]
      const dx=x-p.x,dy=y-p.y,d=Math.hypot(dx,dy)
      if(d<.6){p.leg=(p.leg+1)%p.patrol.length;p.wait=1.9;continue}
      const step=Math.min(d,sectorGaitTilesPerSecond.walk*34*dt)
      facePoint(p,x,y)
      p.x+=dx/d*step
      p.y+=dy/d*step
      p.moving=true
      p.phase+=step/20
    }
  }
  function street(dt,time){
    if(!scene.wide)move(dt,time)
    if(rooms.active)return
    life.refresh(time)
    if(scene.meeting&&!scene.path.length){
      if(distance(scene.meeting,player)<64)talk(scene.meeting)
      else stop()
    }
    if(!lowMotion)patrol(dt)
    const listener=scene.speaker??scene.meeting
    work?.(dt,listener,scene.sky)
    daily?.(dt,listener,scene.sky)
    parade?.(dt,listener)
    while(scene.marks.length&&time-scene.marks[0].time>=3900)scene.marks.shift()
    const label=scene.wide?layout.subtitle:scene.lookout?.name??layout.district(player)
    if(subtitle.textContent!==label)subtitle.textContent=label
    const near=!scene.wide&&!scene.path.length&&doors.find(d=>player.y>=d.y&&distance(player,d)<41)
    if(near!==scene.near||enter.hidden===!!near){
      scene.near=near
      enter.hidden=!near
      if(near)enter.textContent='Enter '+names[near.id]
    }
    if(!notice.hidden&&time>hideAt){notice.hidden=true;scene.speaker=null}
    paint.draw(dt,time)
  }
  function schedule(){
    if(!frame&&!paused&&visible&&!document.hidden&&!directory.open&&!signal.aborted)frame=requestAnimationFrame(tick)
  }
  function suspend(){
    cancelAnimationFrame(frame)
    frame=last=0
    budget.pause()
    keys.clear()
    rooms.stop()
  }
  function tick(time){
    frame=0
    const elapsed=last?time-last:0,dt=Math.max(0,Math.min(.055,elapsed/1000))
    last=time
    budget.sample(elapsed)
    if(rooms.active)rooms.tick(dt,time)
    else street(dt,time)
    schedule()
  }
  const sizing=new ResizeObserver(()=>{
    if(!field.hidden){
      scene.viewport.innerWidth=field.clientWidth
      scene.viewport.innerHeight=field.clientHeight
    }
    rooms.resize()
  })
  sizing.observe(element)
  sizing.observe(field)
  const visibility=new IntersectionObserver(entries=>{
    visible=entries.at(-1).isIntersecting
    visible?schedule():suspend()
  })
  visibility.observe(element)
  document.addEventListener('visibilitychange',()=>document.hidden?suspend():schedule(),{signal})
  signal.addEventListener('abort',()=>{
    suspend()
    stop()
    memory.position={x:player.x,y:player.y}
    sizing.disconnect()
    visibility.disconnect()
    root.replaceChildren()
  },{once:true})
  overview(memory.wide)
  street(0,performance.now())
  schedule()
  return {pause(value){
    if(paused===value)return
    paused=value
    shell.inert=value
    value?suspend():schedule()
  }}
}
