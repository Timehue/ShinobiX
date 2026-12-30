import {host,visitorFor} from './inside/cast.js'
import {directions,plan,traveler} from './inside/floor.js'
import {roomArt,roomView} from './inside/view.js'
import {emblem} from './inside/furnishings.js'

// Presentation only. The counter and every marked workstation hand off to
// the same screen or panel as the corresponding button in the main game.
export function villageRooms({root,scene,assets,images,loadSprite,names,open,leave,visit,signal}){
  const {book,budget,lowMotion,layout:{key}}=scene
  const {pack,banks,crest,floors}=assets
  const $=selector=>root.querySelector(selector)
  const stage=$('.floor'),panel=$('.inside'),line=$('.greeting'),talk=$('.talk')
  const plate=$('#inn-host'),glint=$('#inn-glint')
  let current=null
  function prepare(door){
    if(door.id==='village-home')return null
    const {id}=door,person=host(key,id),floor=plan(key,id,floors[id])
    return {door,person,floor,art:roomArt({pack,key,loadSprite,person,book,floor,id})}
  }
  function depart(){
    if(!current)return
    const {view,art}=current
    current=null
    if(view)view.destroy()
    else art.release()
    panel.hidden=true
    leave()
  }
  function approach(kind){
    if(!current?.ready)return
    current.walker.walk(kind)
  }
  function enter(door,prepared,assist){
    if(current||signal.aborted)return
    visit(door)
    if(door.id==='village-home'){open(door.id);return}
    const room=current=prepared??prepare(door)
    const {id}=door,{floor,person,art}=room
    function arrive(kind){
      if(current!==room)return
      if(kind==='leave')return depart()
      if(kind==='look'){line.textContent=door.story;return}
      if(kind==='chat'){
        const guest=visitorFor(id)
        line.textContent=guest?guest[0]+' · '+guest[1]:person.line
        return
      }
      // Close the floor before opening a Central modal, so closing that
      // modal returns directly to the street and never replays the action.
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
    glint.title=person.look
    glint.setAttribute('aria-label','Examine '+person.look)
    stage.querySelectorAll('.fitting').forEach(el=>el.remove())
    for(const point of Object.values(floor.points)){
      const button=document.createElement('button')
      button.type='button'
      button.className='fitting'
      button.dataset.point=point.token
      button.title=point.name
      button.setAttribute('aria-label',point.name)
      button.innerHTML=emblem(point.glyph)
      button.onclick=()=>approach(point.token)
      stage.append(button)
    }
    const walker=room.walker=traveler(floor,arrive)
    function ready(){
      if(signal.aborted||room!==current)return
      room.view=roomView({stage,budget,crests:{[key]:crest},pack,key,images,art,person,book,
        floor,walker,door,lowMotion,banks})
      room.ready=true
      panel.classList.remove('loading')
      talk.disabled=false
      room.view.draw(performance.now(),false)
      talk.focus({preventScroll:true})
      if(assist)approach('talk')
    }
    function unavailable(){
      if(signal.aborted||room!==current)return
      // A missing painting must never block a service.
      line.textContent='The room artwork is unavailable. You can still open '+names[id]+'.'
      talk.disabled=false
      room.unavailable=true
    }
    if(art.decoded)ready()
    else art.ready.then(ready).catch(unavailable)
  }
  $('.room-leave').onclick=depart
  plate.onclick=talk.onclick=()=>{
    if(current?.unavailable){const {id}=current.door;depart();open(id)}
    else approach('talk')
  }
  glint.onclick=()=>approach('look')
  stage.querySelector('canvas').onpointerdown=e=>{
    if(e.button!==0||!current?.ready)return
    e.preventDefault()
    current.view.pointer(e)
  }
  signal.addEventListener('abort',()=>{
    if(!current)return
    if(current.view)current.view.destroy()
    else current.art.release()
    current=null
  },{once:true})
  return {
    get active(){return !!current},prepare,enter,
    resize(){current?.view?.resize()},
    stop(){current?.walker?.stop()},
    keyup(key){current?.walker?.keys.delete(key)},
    keydown(key){
      if(key==='escape')return depart()
      if(!current?.ready)return
      if(directions.includes(key)||key==='shift')current.walker.steer(key)
      if(key==='e'||key==='t')approach(key==='e'&&current.walker.near('leave')?'leave':'talk')
    },
    tick(dt,time){
      if(!current?.ready)return
      const {walker,view}=current
      walker.update(dt)
      if(current)view.draw(time,false)
    }
  }
}
