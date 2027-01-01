import catalog from 'virtual:village-walk-art'
import style from './game.css?inline'
import fontURL from '../cinzel-latin-700-normal.woff2?url'
import {places,outskirts} from './places.js'
import {navigation,stride,distance} from '../path.js'
import {renderer} from '../paint.js'
import {frameBudget} from './pace.js'
import {poseCache} from './actor-sheet.js'
import {streetSource} from './street-cache.js'
import {immerse} from './immersion.js'
import {doorstep} from './architecture.js'
import {guidance} from './guidance.js'
import {residents,residentLine} from './routines.js'
import {preferences,streetSettings} from './preferences.js'
import {steering} from './steering.js'
import {soundscape} from './ambient.js'
import {insideCast} from './inside/cast.js'
import {streetLife} from './rhythm.js'
import {animals,castFor,greet,facePoint,startRounds} from './life.js'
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
      <canvas tabindex="0" aria-describedby="next-stop" aria-label="Village streets. Tap a building or use arrow keys to move. E enters, T talks, M changes view and F shows destinations."></canvas>
      <span class="sr-only" id="next-stop" role="status"></span>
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
      <label><input type="checkbox" name="assist"> Approach the host automatically</label>
      <div class="list"></div>
      <button class="exit" type="button"></button>
    </dialog>
  </div>`

const directions=['w','a','s','d','arrowup','arrowleft','arrowdown','arrowright']
export async function mountVillage(element,{place:key,player:name,figure,signal,open,nearGate,nearDoor,names,reduced:lowMotion,lite,
  profile=()=>({}),audio,onArrival,onError,entering=false}){
  const fair=key==='sunscar'?await import('./sunscar.js'):null
  const layout=fair?.festival??places[key],external=fair?{}:outskirts(key),{doors,gate}=layout
  if(fair)names={...names,watch:'Grandstand'}
  if(!catalog[key]||doors.some(d=>!names[d.id]))throw Error('Incomplete village directory')
  const {images,assets,keepForReturn}=await streetSource(catalog[key],signal,lite)
  signal.throwIfAborted()
  const fallbackPlayer=assets.images.player,fallbackBanks=assets.banks
  if(assets.town.depth)onArrival?.({
    terrain:assets.images.terrain,
    landmark:key==='central'?assets.images['celestial-tower']:assets.crest,
    subtitle:layout.subtitle
  })
  const streetArt=layout.scenery(),town=navigation(streetArt,layout,assets.town)
  const things=assets.town.uprights?.length?streetArt.concat(assets.town.uprights):streetArt
  const memory=remember(name,key),enhanced=town.depth
  const prefs=enhanced?preferences(memory,layout,name):null
  const loading=new Map()
  const rememberPoses=poseCache(signal,lite||(navigator.deviceMemory??6)<=4)
  const sources={...assets.images,wolf:assets.crest}
  async function loadPlayer(){
    const appearance=await figure
    signal.throwIfAborted()
    if(appearance){
      assets.banks=appearance.banks
      sources.player=appearance.sheet
      appearance.outfit?.then(image=>{
        if(image&&!signal.aborted){
          images.equipped=image
          rememberPoses('equipped',image)
        }
      }).catch(()=>{})
    }
    return loadSprite('player')
  }
  const textures=new Set(['terrain',...things.filter(s=>s.id||s.arch).map(s=>s.key)])
  function loadSprite(id){
    if(images[id]){
      rememberPoses(id,images[id])
      return Promise.resolve()
    }
    if(loading.has(id))return loading.get(id)
    const image=new Image()
    image.decoding='async'
    if(id==='terrain'||id==='player')image.fetchPriority='high'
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
      images[id]=image
      rememberPoses(id,image)
    }).catch(error=>{
      loading.delete(id)
      if(!signal.aborted&&id==='player'&&sources.player!==fallbackPlayer){
        sources.player=fallbackPlayer
        assets.banks=fallbackBanks
        return loadSprite(id)
      }
      throw error
    })
    loading.set(id,ready)
    return ready
  }
  signal.addEventListener('abort',()=>loading.clear(),{once:true})
  const streetKinds=new Set(fair?[]:castFor(layout,enhanced).map(([kind])=>kind))
  const interiorOnly=new Set(fair?[]:insideCast(key).filter(kind=>!streetKinds.has(kind)))
  const later=new Set(!fair&&enhanced&&!lowMotion?animals[key].map(kind=>kind+'-walk'):[])
  void loadFont()
  // The chosen travel model and the street decode in parallel. Interior
  // paintings stay out of this critical path until an approach begins.
  await Promise.all([loadSprite('terrain'),loadPlayer(),
    ...Object.keys(sources).filter(id=>id!=='player'&&!interiorOnly.has(id)&&
      !later.has(id)&&!(enhanced&&lowMotion&&id.endsWith('-walk'))).map(loadSprite)])
  signal.throwIfAborted()

  // Scope the map controls and styles to this one mounted scene.
  const root=element.shadowRoot??element.attachShadow({mode:'open'})
  root.innerHTML='<style>'+style+'</style>'+template
  const $=selector=>root.querySelector(selector)
  const shell=$('.scene'),field=$('.field'),canvas=$('.field canvas'),notice=$('.notice')
  const directory=$('dialog'),enter=$('.enter'),subtitle=$('.title small')
  shell.classList.add(key)
  shell.classList.toggle('immersive',enhanced)
  shell.classList.toggle('reduced',lowMotion)
  $('header img').src=assets.crest
  $('.title strong').textContent=layout.title
  const budget=frameBudget(memory.performance??={})
  budget.configure(lite||lowMotion?'light':'auto')
  const stepInside=enhanced&&entering&&!lowMotion
  const spawn=town.nearest(stepInside?{x:gate.x,y:gate.y-17}:entering?layout.arrival:memory.position??layout.spawn)
  const player={x:spawn.x,y:spawn.y,face:entering?4:memory.position?.face??0,phase:0,moving:false,run:false,vx:0,vy:0,speed:0}
  const people=layout.locals.map(([kind,x,y,face,flip,patrol],index)=>({
    kind,x,y,face,flip,index,breath:index*.38197,phase:0,patrol:patrol&&[...patrol,[x,y]],leg:0,wait:index*.25,moving:false
  }))
  let prepared
  const scene={layout,external,player,people,things,budget,lowMotion,profile,covers:assets.town.covers,posts:assets.town.posts,masks:assets.town.masks,banks:assets.banks,options:prefs?.options,labels:true,wide:memory.wide,
    get doorwayArt(){return prepared?.art},
    outside:false,path:[],marks:[],visited:new Set(),stands:[],book:{p:{},town:{}},
    viewport:{innerWidth:field.clientWidth,innerHeight:field.clientHeight}}
  const arrivals=new Map(doors.map(door=>{
    const target=fair?fair.approachBooth(door):enhanced?doorstep(key,door):{x:door.x,y:door.y+17}
    return [door.id,enhanced?town.nearest(target):target]
  }))
  const landing=door=>arrivals.get(door.id)
  const atSill=door=>enhanced?distance(player,landing(door))<30&&town.clear(player,landing(door)):distance(player,door)<42
  if(enhanced){
    scene.world=fair?fair.sunscarStreet(scene,images,{field,directory,overview,open,signal,town}):immerse(scene,images,signal)
    for(const door of doors)scene.world.doors.get(door.id).landing=landing(door)
  }
  let life,work,daily,parade
  if(!fair){
    life=streetLife(scene,town,assets.pack,{[key]:assets.crest})
    work=startRounds(layout,town,people,lowMotion,scene.stands)
    daily=neighborhood(layout,people,lowMotion,enhanced?town:null)
    parade=streetCompany(layout,people,lowMotion)
    for(const p of people){
      if(p.role==='shopper')p.activity={type:'shop',time:p.x}
      p.line=greet(layout,p,p.index)
    }
  }
  let settings,control
  if(enhanced){
    scene.sound=soundscape(scene,shell,audio,signal)
    settings=streetSettings(directory,scene,prefs,lite)
    if(!fair)scene.residents=residents(scene,town,images,sectorGaitTilesPerSecond.walk*34)
    scene.guidance=guidance(scene,town,memory,names,say,notice,$('#next-stop'))
  }
  const paint=renderer(canvas,scene,images,{ATLAS:key,FALLS:key==='frostfang',CIRCULAR:false,
    LAYOUTS:true,FACILITIES:names,BANKS:assets.banks})
  const keys=new Set()
  let goal,frame=0,last=0,hideAt=0,paused=false,visible=true,lastPaint=0,still=0
  let selected=null,warmId='',departed=false,atDoor=0
  const rooms=villageRooms({root,scene,assets,images,loadSprite,names,signal,open,
    visit(door){
      if(prefs)prefs.visit(door.id)
      else memory.visited.add(door.id)
      memory.position={x:player.x,y:player.y}
      memory.wide=false
      field.hidden=door.id!=='village-home'
      notice.hidden=enter.hidden=true
      scene.near=scene.neighbor=null
      selected=null
      scene.goal=null
      if(door.id==='village-home')player.face=0
    },
    leave(door){
      field.hidden=false
      if(enhanced&&!lowMotion)scene.entry={door,out:true,progress:1}
      scene.near=scene.neighbor=null
      player.face=0
      budget.pause()
      last=0
      canvas.focus({preventScroll:true})
    }
  })
  function stop(){
    keys.clear()
    scene.world?.stopWatching?.()
    scene.meeting=scene.lookout=scene.speaker=scene.greeter=scene.entry=null
    scene.stick=null
    scene.gateView=0
    scene.path=[]
    scene.goal=selected
    scene.entranceStart=null
    player.speed=player.vx=player.vy=still=0
    player.moving=false
    goal=null
    // Changing direction or lifting a finger by a sill should not throw
    // away the painting that just finished decoding for that doorway.
    if(prepared&&(!enhanced||signal.aborted||prepared.art.failed||distance(player,landing(prepared.door))>112)){
      prepared.art.release()
      prepared=null
    }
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
    // Repeated taps and direction changes are part of the same walk.
    // Restart the frame window only when changing the projection.
    if(scene.wide!==wide){
      budget.pause()
      lastPaint=0
    }
    scene.wide=memory.wide=wide
    notice.hidden=true
    setTool('map',wide?'Street view':'Overview')
    $('.map').setAttribute('aria-pressed',String(wide))
  }
  function warm(door){
    if(!door||warmId===door.id)return
    warmId=door.id
    nearDoor?.(warmId)
  }
  function prepare(door){
    if(fair||door.id==='village-home')return
    if(prepared?.door.id!==door.id||prepared?.art.failed){
      prepared?.art.release()
      prepared=rooms.prepare(door)
    }
  }
  function complete(door){
    const ready=prepared,started=scene.entranceStart
    prepared=null
    stop()
    scene.entranceStart=started
    player.face=4
    rooms.enter(door,ready,scene.options?.assist??memory.assist)
  }
  function visit(door,direct=false){
    if(rooms.active||scene.entry&&!scene.entry.out)return
    if(fair){
      stop()
      selected=scene.goal=null
      player.face=4
      player.run=false
      prefs.visit(door.id)
      memory.position={x:player.x,y:player.y,face:4}
      if(door.id==='watch')scene.world.watch()
      else open(door.id)
      return
    }
    warm(door)
    if(prepared?.door.id!==door.id||prepared?.art.failed){
      prepared?.art.release()
      prepared=null
    }
    const ready=prepared
    prepared=null
    stop()
    prepared=ready
    notice.hidden=enter.hidden=true
    selected=null
    scene.goal=door.id
    player.face=4
    player.run=false
    scene.entranceStart=performance.now()
    scene.preparedAtEntry=!!prepared?.art.decoded
    scene.sound?.door(true)
    if(!enhanced||lowMotion||direct||door.id==='village-home')return complete(door)
    prepare(door)
    scene.entry={door,progress:0,out:false}
  }
  function threshold(dt){
    const entry=scene.entry
    player.moving=true
    player.phase+=dt*1.61
    player.face=entry.out?0:4
    if(entry.out){
      entry.progress=Math.max(0,entry.progress-dt/.183)
      if(!entry.progress){scene.entry=null;player.moving=false}
    }else{
      entry.progress=Math.min(1,entry.progress+dt/.215)
      if(entry.progress===1)complete(entry.door)
    }
  }
  function cross(){
    if(departed)return
    departed=true
    selected=null
    stop()
    memory.wide=false
    const entry=town.nearest(layout.arrival)
    Object.assign(player,{x:entry.x,y:entry.y,face:4})
    memory.position={x:player.x,y:player.y,face:4}
    paint.reset()
    open('gate')
    // A guide or other existing travel restriction can keep the player here.
    if(!signal.aborted)departed=false
  }
  function route(target,door){
    const speed=player.speed
    selected=null
    overview(false)
    player.speed=speed
    goal=door
    if(door&&prepared&&prepared.door.id!==door.id){
      prepared.art.release()
      prepared=null
    }
    scene.goal=door?.id
    budget.input()
    scene.path=town.route(player,target)
    if(door){
      warm(door)
      if(distance(player,target)<6)visit(door)
      else if(scene.path.length)say('Heading to '+names[door.id],1380)
      else say('Move closer to the entrance.')
    }
  }
  function walkToGate(){
    if(nearGate){nearGate();nearGate=undefined}
    route({x:gate.x,y:gate.y+8})
    scene.goal='gate'
  }
  function approach(door){
    if(enhanced&&!scene.options.walk){
      selected=door.id
      overview(false)
      say(names[door.id]+' marked. Walk up to the entrance.')
      return
    }
    route(landing(door),door)
  }
  function talk(person){
    stop()
    scene.speaker=person
    person.moving=false
    if(!person.fixed)facePoint(person,player.x,player.y)
    player.face=(Math.round(Math.atan2(person.x-player.x,person.y-player.y)*4/Math.PI)+8)%8
    say(enhanced?residentLine(scene,person):person.line,4500)
  }
  function greetResident(person){
    if(person.booth)return approach(person.booth)
    const to=person.approach??person
    if(distance(player,person)<63&&town.clear(player,to))return talk(person)
    route({x:to.x,y:to.y})
    scene.meeting=person
    person.moving=false
    // Stop just short of the listener, even when the route is one clear leg.
    const path=scene.path
    while(path.length){
      const a=path.at(-2)??player,b=path.at(-1)
      if(distance(b,person)>34)break
      if(distance(a,person)<34){path.pop();continue}
      const d=distance(a,b)
      if(d>1){
        const remain=Math.min(1,(34-distance(b,person))/d)
        path[path.length-1]={x:b.x+(a.x-b.x)*remain,y:b.y+(a.y-b.y)*remain}
      }
      break
    }
  }
  function focus(view){
    scene.lookout=view
    player.face=view.face??0
    player.moving=false
    scene.visited.add(view)
    if(view.line)say(view.line)
  }
  function pick(event){
    const rect=canvas.getBoundingClientRect()
    const x=(event.clientX-rect.left)*scene.viewport.innerWidth/rect.width
    const y=(event.clientY-rect.top)*scene.viewport.innerHeight/rect.height
    return {p:paint.toWorld(x,y),sign:paint.hit(x,y)}
  }
  function tap(event,selection){
    if(paused||rooms.active||event.button!==0)return
    event.preventDefault()
    canvas.focus({preventScroll:true})
    const {p,sign}=selection??pick(event)
    if(scene.lookout?.race){overview(false);return}
    if(!sign&&fair&&fair.onCourse(p.x/layout.scale,p.y/layout.scale))return scene.world.watch()
    const inGate=Math.abs(p.x-gate.x)<(gate.halfWidth??107)&&p.y>gate.y-(gate.rise??133)&&p.y<gate.y+17
    if(sign==='gate'||!sign&&inGate){
      walkToGate()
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
    const door=sign||(enhanced?scene.world.hit(p):[...things].reverse().find(s=>s.id&&Math.abs(p.x-s.x)<s.w*.46&&p.y<s.y+5&&p.y>s.y-s.h*.89))
    if(door?.id)approach(door)
    else route(p)
  }
  if(enhanced){
    control=steering(canvas,scene,{pick,tap,stop,overview,magnify:settings.magnify,signal,
      enabled:()=>!paused&&!rooms.active&&!directory.open&&!signal.aborted})
  }else canvas.onpointerdown=tap
  function showDirectory(){
    control?.finish()
    stop()
    notice.hidden=true
    settings?.refresh()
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
      const pick=choice(names[door.id],()=>approach(door))
      if(enhanced&&scene.options.objective&&scene.objective===door.id){
        pick.classList.add('objective')
        pick.title='Next objective'
        pick.setAttribute('aria-description',pick.title)
      }
      row.append(pick)
      if(memory.visited.has(door.id)){
        const fast=choice('Visit',()=>{
          overview(false)
          Object.assign(player,town.nearest(landing(door)))
          paint.reset()
          life?.reset()
          visit(door,true)
        })
        fast.setAttribute('aria-label','Visit '+names[door.id])
        row.append(fast)
      }
      list.append(row)
    }
    if(!enhanced){
      const assist=$('input')
      assist.checked=!!memory.assist
      assist.onchange=()=>{memory.assist=assist.checked}
    }
    $('.exit').classList.toggle('objective',scene.objective==='gate')
    directory.showModal()
    suspend()
  }
  setTool('places','Destinations')
  setTool('world','World Map',fair?'Return to World Map':'Enter World Map')
  setTool('settings','Settings')
  $('.map').onclick=()=>overview(!scene.wide)
  $('.places').onclick=showDirectory
  $('.world').onclick=()=>open('world-map')
  $('.settings').onclick=()=>open('settings')
  $('.close').onclick=()=>directory.close()
  $('.exit').textContent=layout.exit+' · '+(layout.exitTarget??(external.public?'Plaza':'Outskirts'))
  $('.exit').onclick=()=>{directory.close();walkToGate()}
  directory.onclose=()=>{
    scene.guidance?.refresh()
    if(!rooms.active&&!signal.aborted)canvas.focus({preventScroll:true})
    schedule()
  }
  directory.onclick=e=>{if(e.target===directory)directory.close()}
  enter.onclick=()=>{
    if(scene.near)visit(scene.near)
    else if(scene.neighbor)talk(scene.neighbor)
  }
  window.addEventListener('keydown',event=>{
    if(paused||!visible||directory.open||event.altKey||event.metaKey||event.ctrlKey||event.defaultPrevented)return
    if(event.target!==element&&event.target!==document.body)return
    const key=event.key.toLowerCase(),moving=directions.includes(key)
    const zoom=enhanced&&!rooms.active&&['+','=','-','0'].includes(key)
    if(moving||zoom)event.preventDefault()
    if(event.repeat&&!zoom)return
    if(rooms.active)return rooms.keydown(key)
    if(zoom){
      if(scene.wide)overview(false)
      settings.magnify(key==='0'?1:scene.options.zoom*(key==='-'?.91:1.10))
      lastPaint=0
    }else if(moving){
      const held=[...keys]
      overview(false)
      budget.input()
      for(const k of held)keys.add(k)
      keys.add(key)
    }else if(key==='shift')keys.add(key)
    else if(key==='m')overview(!scene.wide)
    else if(key==='escape'){selected=null;control?.finish();overview(false)}
    else if(key==='f')showDirectory()
    else if(key==='e'&&scene.near)visit(scene.near)
    else if(key==='t'&&fair&&scene.near)visit(scene.near)
    else if(key==='t'&&!scene.wide){
      const person=nearby(86)
      if(person)talk(person)
      else say('Move closer to a resident to talk.')
    }
  },{signal})
  window.addEventListener('keyup',event=>{
    const key=event.key.toLowerCase()
    keys.delete(key)
    rooms.keyup(key)
  },{signal})
  window.addEventListener('blur',()=>{control?.finish();stop()},{signal})

  function nearby(radius){
    let best
    const stationary=radius<=45
    for(const p of people){
      if(p.hidden||p.animal||p.entry||!p.line||stationary&&p.moving)continue
      const d=distance(player,p)
      if(d<radius&&town.clear(player,p.approach??p)){best=p;radius=d}
    }
    return best
  }

  function move(dt,time){
    const held=(a,b)=>Number(keys.has(a)||keys.has(b))
    player.moving=false
    if(scene.entry)return threshold(dt)
    let remaining=dt
    const originX=player.x,originY=player.y
    const stick=scene.stick
    do{
      const target=scene.path[0]
      const dx=target?target.x-player.x:stick?.dx??(held('d','arrowright')-held('a','arrowleft'))
      const dy=target?target.y-player.y:stick?.dy??(held('s','arrowdown')-held('w','arrowup'))
      const length=Math.hypot(dx,dy)
      if(!target&&!length){player.speed=0;break}
      player.run=keys.has('shift')||!!stick?.run||!!target&&distance(player,scene.path.at(-1))>93
      const rate=playerGaitTilesPerSecond[player.run?'run':'walk']*34
      if(enhanced){
        const slowing=target&&scene.path.length===1?Math.min(1,.47+length/37):1
        player.speed=Math.max(rate*.44,player.speed+(rate*slowing-player.speed)*(1-Math.exp(-remaining*23)))
      }else player.speed=rate
      const travel=Math.min(player.speed*remaining,target?length:Infinity)
      const moved=stride(player,town,dx,dy,length,travel)
      if(moved>.001){
        player.moving=true
        player.phase+=moved/(player.run?68:45.33)
        if(goal&&!prepared&&distance(player,goal)<273)prepare(goal)
        if(enhanced)scene.world.step(player,moved)
        else{
          const lastMark=scene.marks.at(-1)
          if(!lowMotion&&(!lastMark||distance(player,lastMark)>10))scene.marks.push({x:player.x,y:player.y,time,face:player.face})
        }
      }
      if(nearGate&&dy>0&&distance(player,gate)<(enhanced?147:340)){nearGate();nearGate=undefined}
      if(player.y>=gate.y-5&&Math.abs(player.x-gate.x)<74)return cross()
      if(!target)break
      if(travel<length||distance(player,target)>=.5){
        if(travel>.1&&!moved&&length>.48){
          const end=scene.path.at(-1)
          scene.path=town.route(player,end)
          if(!scene.path.length||distance(scene.path[0],player)<.1)stop()
        }
        break
      }
      scene.path.shift()
      remaining-=travel/player.speed
      if(target.pause)focus(target.pause)
      if(!scene.path.length&&goal){
        if(atSill(goal))visit(goal)
        else{stop();say('Approach from the lane by the entrance.')}
        return
      }
      if(!scene.path.length)player.speed=0
    }while(remaining>0&&scene.path.length&&!scene.lookout)
    const blend=1-Math.exp(-dt*18)
    if(dt>0){
      player.vx+=((player.x-originX)/dt-player.vx)*blend
      player.vy+=((player.y-originY)/dt-player.vy)*blend
    }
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
    if(scene.gateView)scene.gateView=Math.max(0,scene.gateView-dt/1.54)
    if(!scene.wide)move(dt,time)
    if(rooms.active)return
    life?.refresh(time)
    scene.world?.update(dt,time)
    if(scene.meeting&&!scene.path.length){
      if(distance(scene.meeting,player)<64&&town.clear(player,scene.meeting.approach??scene.meeting))talk(scene.meeting)
      else stop()
    }
    if((!enhanced||fair)&&!lowMotion)patrol(dt)
    const listener=scene.speaker??scene.meeting??scene.greeter
    work?.(dt,listener,scene.sky,scene.world?.onScreen)
    daily?.(dt,listener,scene.sky)
    parade?.(dt,listener)
    scene.residents?.update(dt,listener)
    while(scene.marks.length&&time-scene.marks[0].time>=3900)scene.marks.shift()
    const label=scene.wide?layout.subtitle:scene.lookout?.name??layout.district(player)
    if(subtitle.textContent!==label)subtitle.textContent=label
    if(!notice.hidden&&time>hideAt){notice.hidden=true;scene.speaker=null}
    const ready=!scene.wide&&!scene.entry&&!scene.path.length&&!scene.lookout&&!scene.pinching
    const near=ready&&doors.find(d=>player.y>=d.y-1&&(enhanced?atSill(d):distance(player,d)<41))
    const neighbor=enhanced&&ready&&!near&&!scene.speaker&&!player.moving&&nearby(45)
    if(enhanced){
      // Wait for a foot to settle. Passing a whole row of storefronts
      // with a held direction must not queue a row of screen imports.
      if(!near||near!==scene.near||player.moving)atDoor=0
      else if(atDoor<.14&&(atDoor+=dt)>=.14){
        warm(near)
        prepare(near)
      }
    }
    if(near!==scene.near||neighbor!==scene.neighbor||enter.hidden===!!(near||neighbor)){
      scene.near=near
      scene.neighbor=neighbor
      enter.hidden=!(near||neighbor)
      if(near){
        enter.textContent=near.entryLabel??'Enter '+names[near.id]
      }else if(neighbor){
        const role=neighbor.line.includes(' · ')?neighbor.line.split(' · ')[0]:'resident'
        enter.textContent='Talk to '+role
      }
    }
    if(enhanced&&prepared&&!goal&&!scene.entry&&distance(player,landing(prepared.door))>112){
      prepared.art.release()
      prepared=null
    }
    scene.guidance?.update(dt)
    // Simulation follows input at the display cadence. Idle scenes can
    // rest the painter between frames, including the still-motion view.
    const resting=!player.moving&&!scene.path.length&&!scene.entry&&!keys.size&&!scene.pinching&&!scene.stick
    still=resting?still+dt:0
    const interval=still<.69?0:lowMotion&&!scene.lookout?.race?210:scene.wide?50:budget.light?32:15
    if(lastPaint&&time-lastPaint<interval)return
    const drawn=lastPaint?Math.min(.09,(time-lastPaint)/1000):dt
    lastPaint=time
    paint.draw(drawn,time)
    budget.paint(time,player.moving&&!scene.entry)
  }
  function schedule(){
    if(!frame&&!recovering&&!paused&&visible&&!document.hidden&&!directory.open&&!signal.aborted){
      scene.sound?.resume()
      frame=requestAnimationFrame(tick)
    }
  }
  function suspend(){
    cancelAnimationFrame(frame)
    frame=last=lastPaint=0
    budget.pause()
    keys.clear()
    control?.finish()
    scene.sound?.suspend()
    rooms.stop()
  }
  function tick(time){
    frame=0
    if(paused||!visible||document.hidden||directory.open||signal.aborted)return
    const elapsed=last?time-last:0,dt=Math.max(0,Math.min(.055,elapsed/1000))
    last=time
    budget.sample(elapsed)
    try{
      if(rooms.active){
        scene.world?.update(dt,time)
        rooms.tick(dt,time)
        lastPaint=0
      }else street(dt,time)
      scene.sound?.update(dt)
    }catch(error){
      if(scene.world?.gpu){
        scene.world.fallback()
        paint.reset()
        lastPaint=0
      }else{
        suspend()
        keepForReturn(null)
        if(onError){onError();return}
        throw error
      }
    }
    schedule()
  }
  // A mobile browser can reclaim either canvas under memory pressure.
  // The street can re-paint its CPU layers, even after losing WebGL.
  let grace,recovering=false
  canvas.addEventListener('contextlost',()=>{
    if(recovering)return
    recovering=true
    suspend()
    scene.world?.fallback?.()
    grace=setTimeout(()=>{if(!signal.aborted)onError?.()},1900)
  },{signal})
  canvas.addEventListener('contextrestored',()=>{
    recovering=false
    clearTimeout(grace)
    paint.reset()
    schedule()
  },{signal})
  const sizing=new ResizeObserver(()=>{
    if(!field.hidden){
      scene.viewport.innerWidth=field.clientWidth
      scene.viewport.innerHeight=field.clientHeight
    }
    lastPaint=0
    rooms.resize()
  })
  sizing.observe(element)
  sizing.observe(field)
  sizing.observe($('.floor-wrap'))
  const visibility=new IntersectionObserver(entries=>{
    visible=entries.at(-1).isIntersecting
    visible?schedule():suspend()
  })
  visibility.observe(element)
  document.addEventListener('visibilitychange',()=>document.hidden?suspend():schedule(),{signal})
  signal.addEventListener('abort',()=>{
    clearTimeout(grace)
    suspend()
    stop()
    if(!departed)memory.position={x:player.x,y:player.y,face:player.face}
    sizing.disconnect()
    visibility.disconnect()
    root.replaceChildren()
  },{once:true})
  overview(entering?false:memory.wide)
  if(stepInside){
    scene.path=town.route(player,layout.arrival)
    // Frame the spire, fountains and gate along the same avenue on the
    // first crossing. An input takes over immediately, even on frame one.
    const {innerWidth:w,innerHeight:h}=scene.viewport
    if(key==='central'&&!memory.sawTower&&w>0&&h>420&&w/h<1.34&&
        !budget.light&&scene.options.zoom===1){
      scene.gateView=1
      memory.sawTower=true
    }
  }
  street(0,performance.now())
  // Distant animals can rest until their own gait is available.
  for(const id of later)loadSprite(id).catch(()=>{})
  keepForReturn(budget)
  schedule()
  return {pause(value){
    if(paused===value)return
    paused=value
    shell.inert=value
    value?suspend():schedule()
  }}
}
