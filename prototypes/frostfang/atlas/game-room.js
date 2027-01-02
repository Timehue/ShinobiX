import {host,visitorFor} from './inside/cast.js'
import {directions,plan,traveler} from './inside/floor.js'
import {roomArt,roomView} from './inside/view.js'
import {emblem} from './inside/furnishings.js'

const furnishings={
  'detail-book':'The pages curl at the corners. Someone has marked a passage with a red thread.',
  'detail-meal':'A bowl has just been set down. The cook is keeping the next one warm for you.',
  'detail-tea':'Steam coils around the empty cup. There’s still a seat by the counter.',
  'detail-seat':'The wood is worn smooth from years of visitors.',
  'detail-goods':'Every bundle has a handwritten label. The keeper can help you pick one out.',
  'detail-lamp':'The wick has been trimmed and the lamp freshly filled.'
}

// Presentation only. The counter and every marked workstation hand off to
// the same screen or panel as the corresponding button in the main game.
export function villageRooms({root,scene,assets,images,loadSprite,names,open,leave,visit,signal}){
  const {book,budget,lowMotion,layout:{key}}=scene
  const {pack,banks,crest,floors}=assets
  const $=selector=>root.querySelector(selector)
  const stage=$('.floor'),panel=$('.inside'),line=$('.greeting'),talk=$('.talk')
  const plate=$('#inn-host'),glint=$('#inn-glint')
  let current=null,cached=null,firstDraw=0
  function prepare(door){
    if(door.id==='village-home')return null
    const {id}=door
    if(cached?.door.id===id){
      const room=cached
      cached=null
      return room
    }
    const person=host(key,id),floor=plan(key,id,floors[id])
    return {door,person,floor,art:roomArt({pack,key,loadSprite,person,book,floor,id,service:true})}
  }
  function depart(){
    if(!current)return
    const {view,art,door,person,floor}=current
    clearTimeout(current.fallback)
    current=null
    if(view&&scene.world&&!budget.light&&!art.failed&&scene.indoor){
      cached?.art.release()
      cached={door,person,floor,art}
      view.destroy(true)
    }else if(view)view.destroy()
    else art.release()
    scene.sound?.door(false)
    scene.indoor=null
    panel.hidden=true
    leave(door)
  }
  function approach(kind){
    if(current?.unavailable||current?.pendingAccess){
      if(kind==='talk'){const {id}=current.door;depart();open(id)}
      return
    }
    if(!current?.ready)return
    current.walker.walk(kind)
  }
  function enter(door,prepared,assist){
    if(current||signal.aborted)return
    visit(door)
    if(door.id==='village-home'){open(door.id);return}
    const room=current=prepared??prepare(door)
    const {id}=door,{floor,person,art}=room
    scene.indoor=id
    const started=scene.entranceStart??performance.now()
    firstDraw=0
    function arrive(kind){
      if(current!==room)return
      if(kind==='leave')return depart()
      if(furnishings[kind]){line.textContent=furnishings[kind];return}
      if(kind==='look'){line.textContent=door.story;return}
      if(kind==='chat'){
        const guest=visitorFor(id)
        line.textContent=guest?guest[0]+' · '+guest[1]:person.line
        return
      }
      // Close the floor before opening a Central modal, so closing that
      // modal returns directly to the street and never replays the action.
      scene.sound?.service(id)
      depart()
      open(id)
    }
    panel.hidden=false
    panel.classList.add('loading')
    $('.room-name').textContent=names[id]
    $('.keeper').textContent=person.role+' · '+person.name
    line.textContent=person.line
    talk.textContent='Talk to '+person.name
    talk.disabled=true
    plate.textContent=person.name
    plate.setAttribute('aria-label',person.action+' with '+person.name)
    glint.title=person.look
    glint.setAttribute('aria-label','Examine '+person.look)
    stage.querySelectorAll('.fitting').forEach(el=>el.remove())
    for(const point of Object.values(floor.points)){
      const button=document.createElement('button')
      button.type='button'
      button.className='fitting'
      button.dataset.point=point.token
      button.title=point.name
      button.setAttribute('aria-description','Opens '+names[id])
      button.setAttribute('aria-label',point.name)
      button.innerHTML=emblem(point.glyph)
      button.onclick=()=>approach(point.token)
      stage.append(button)
    }
    const walker=room.walker=traveler(floor,arrive,(material,run,left)=>{
      scene.sound?.step(material,run,left)
      room.view?.step(material,left)
    })
    function ready(){
      if(signal.aborted||room!==current)return
      clearTimeout(room.fallback)
      if(room.pendingAccess){
        room.pendingAccess=false
        line.textContent=person.line
      }
      room.view=roomView({stage,budget,crests:{[key]:crest},pack,key,images,art,person,book,
        floor,walker,door,lowMotion,banks,scene})
      room.ready=true
      panel.classList.remove('loading')
      talk.disabled=false
      room.view.draw(performance.now(),false)
      budget.entered?.(performance.now()-started,scene.preparedAtEntry)
      scene.entranceStart=null
      talk.focus({preventScroll:true})
      if(assist)approach('talk')
    }
    function unavailable(){
      if(signal.aborted||room!==current)return
      // A missing painting must never block a service.
      if(!room.unavailable)budget.roomIssue?.(true)
      line.textContent='The room artwork is unavailable. You can still open '+names[id]+'.'
      clearTimeout(room.fallback)
      room.ready=false
      art.failed=true
      scene.entranceStart=null
      talk.disabled=false
      room.unavailable=true
      panel.classList.add('loading')
      talk.focus({preventScroll:true})
    }
    room.unavailableView=unavailable
    if(art.decoded){try{ready()}catch{unavailable()}}
    else{
      // The menu remains available on a slow connection, even if the room
      // texture has not finished decoding. Never open it without consent.
      room.fallback=setTimeout(()=>{
        if(signal.aborted||room!==current||room.ready)return
        room.pendingAccess=true
        budget.roomIssue?.(false)
        talk.disabled=false
        line.textContent='The room is still loading. You can talk to '+person.name+' now.'
      },2600)
      art.ready.then(ready).catch(unavailable)
    }
  }
  $('.room-leave').onclick=depart
  plate.onclick=talk.onclick=()=>approach('talk')
  glint.onclick=()=>approach('look')
  const canvas=stage.querySelector('canvas')
  // On a phone, a short tap selects the host or furniture. A drag takes
  // control of the walk without also firing that selection on release.
  canvas.onpointerdown=e=>{
    if(e.button!==0||!e.isPrimary||!current?.ready)return
    e.preventDefault()
    canvas.focus({preventScroll:true})
    if(!scene.world||e.pointerType==='mouse')return current.view.pointer(e)
    current.walker.stop()
    current.gesture={id:e.pointerId,x:e.clientX,y:e.clientY,steering:false}
    try{canvas.setPointerCapture(e.pointerId)}catch{current.gesture=null}
  }
  canvas.onpointermove=e=>{
    const g=current?.gesture
    if(!g||e.pointerId!==g.id)return
    const dx=e.clientX-g.x,dy=e.clientY-g.y
    const d=Math.hypot(dx,dy)
    if(!g.steering&&d<9)return
    g.steering=true
    current.walker.direct({dx:d<6?0:dx,dy:d<6?0:dy,run:d>46})
  }
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
    const g=current?.gesture
    if(!g||e.pointerId!==g.id)return
    current.gesture=null
    if(g.steering)current.walker.stop()
    else if(e.type==='pointerup'&&current.ready)current.view.pointer(e)
  }
  canvas.addEventListener('contextlost',()=>current?.unavailableView?.(),{signal})
  signal.addEventListener('abort',()=>{
    cached?.art.release()
    cached=null
    if(!current)return
    clearTimeout(current.fallback)
    if(current.view)current.view.destroy()
    else current.art.release()
    current=null
  },{once:true})
  return {
    get active(){return !!current},prepare,enter,
    resize(){current?.view?.resize()},
    stop(){
      if(current)current.gesture=null
      current?.walker?.stop()
    },
    keyup(key){current?.walker?.keys.delete(key)},
    keydown(key){
      if(key==='escape')return depart()
      if(!current?.ready){
        if(key==='e'||key==='t')approach('talk')
        return
      }
      if(directions.includes(key)||key==='shift')current.walker.steer(key)
      if(key==='e')current.walker.interact()
      if(key==='t')approach('talk')
    },
    tick(dt,time){
      if(!current?.ready)return
      const {walker,view}=current
      walker.update(dt)
      if(!current)return
      if(!walker.hero.moving&&!walker.path.length&&time-firstDraw<(lowMotion?220:budget.light?54:31))return
      firstDraw=time
      try{view.draw(time,false)}catch{current.unavailableView()}
    }
  }
}
