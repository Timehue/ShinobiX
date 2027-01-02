import {drawCell,drawPlayer} from './actor-sheet.js'
import {architecture,buildStreet} from './architecture.js'
import {underfoot} from './underfoot.js'
import {weather} from './weather.js'
import {landscape} from './landscape.js'
import {groundAt} from './surface.js'
import {foreground} from './foreground.js'

const {abs,sin}=Math

// This module owns the local presentation only. Coordinates in the walking
// grid never change when a cap, camera, grade or atmospheric effect changes.
export function immerse(scene,images,signal){
  const {layout,player}=scene
  const doors=buildStreet(scene)
  const {clip,trace}=foreground(scene,images)
  const cycle=weather(scene)
  scene.weather=cycle.state
  scene.seconds=0
  cycle.update(0,performance.now())
  const view={x:player.x,y:player.y,w:520,h:380}
  const onScreen=(p,r=48)=>scene.wide||
    abs(p.x-view.x)<view.w+r&&abs(p.y-view.y)<view.h+r
  let art,ground,air,windowView
  function attach(c,brush){
    art=architecture(scene,c,brush,images,trace)
    ground=underfoot(scene,images,c,signal)
    air=landscape(c,scene,brush,ground,images)
  }
  function prepare(dt,visible,actors,viewport){
    const {z,ox,oy,width,height}=windowView=viewport
    view.x=(width*.5-ox)/z
    view.y=(height*.5-oy)/z
    view.w=width/(2*z);view.h=height/(2*z)
    scene.underRoof=0
    for(const item of visible){
      art.update(item,dt,view)
      scene.underRoof=Math.max(scene.underRoof,item.hero)
    }
    ground.floor(dt,visible,actors,viewport,onScreen)
    air.back(viewport)
  }
  // On polished marble and in shallow puddles the mirror starts on the
  // same sole as the actor. Render only the cropped lower reflection so
  // it cannot duplicate a nameplate, salute or a floating status symbol.
  function reflection(c,p,time,level){
    if(scene.wide||scene.budget.light||p.animal||p.fixed||p.activity||p.load||p.relay||p.entry)return
    const wet=level.surface==='water'
    if(!wet&&(layout.key!=='central'||level.step))return
    c.save()
    c.translate(p.x,p.y)
    c.beginPath();c.ellipse(0,4,12.5,wet?6:9,0,0,Math.PI*2);c.clip()
    c.transform(1,0,wet?.064*sin(scene.seconds*4+p.x):.02,wet?-.39:-.49,0,-.1)
    c.globalAlpha*=wet?.21:.097+.041*scene.weather.lamps
    if(p===player)drawPlayer(c,images,scene.banks,p,34,time*.001,scene.lowMotion)
    else if(p.kind==='royal-guard'){
      if(p.flip)c.scale(-1,1)
      c.drawImage(images[p.kind],-12.25,-38.5,24.5,38.5)
    }else{
      const cell=p.moving?96:144
      const x=(p.moving?Math.floor(p.phase*8)%8:p.face)*cell
      const y=p.moving?p.face*cell*2:0
      if(p.flip)c.scale(-1,1)
      drawCell(c,images[p.kind+(p.moving?'-walk':'')],x,y,cell,cell,-17,-32.8,34,34)
    }
    c.restore()
  }
  function sprite(c,p,time,draw){
    if(p.hidden||p.alpha<=.005)return
    const level=ground.feet(p)
    const scale=level.scale*(p.scale??1)
    const passing=p===player?scene.entry:p.entry
    const progress=passing?.progress??0
    const portal=passing&&doors.get(passing.door.id)
    let dx=0,dy=0
    if(portal){
      dx=(portal.x-p.x)*progress
      dy=(portal.y-p.y-1)*progress
    }
    const sway=!scene.lowMotion&&!scene.wide?scene.weather.wind*(.7+.3*sin(p.x+time*.003)):0
    c.save()
    c.globalAlpha*=(p.alpha??1)*Math.min(1,(1-progress)*3.85)
    if(portal&&progress>.48){
      c.beginPath()
      c.rect(p.x-88,portal.y-portal.h-2,176,154)
      c.clip()
    }
    const x=p.x+dx+(p.yieldX??0),y=p.y+dy+(p.yieldY??0)
    const veiled=clip(c,x,y,p===player&&!scene.wide?time:null,scale,level.lift)
    if(p===player)scene.behindPost=veiled
    c.translate(x,y-level.lift)
    if(!p.fixed&&!p.load&&!p.relay&&!p.animal)c.transform(1,0,-sway*.014,1,0,0)
    c.scale(scale,scale)
    c.translate(-p.x,-p.y)
    if(!passing&&!p.companion)reflection(c,p,time,level)
    if(!scene.residents?.draw(c,p,scene.seconds))draw(p,time)
    c.restore()
    if(!scene.wide&&!passing)scene.residents?.mark(c,p,time*.001)
  }
  function object(s,time){return art.paint(s,windowView,time)}
  function light(s){
    art.lamps(s)
    if(s.portal)art.entrance(s,s.portal)
    if(!scene.wide&&s.hiddenBy<.62)air.prop(s)
  }
  function update(dt,time){
    if(!scene.lowMotion)scene.seconds+=dt
    cycle.update(dt,time)
    if(scene.sky){
      scene.sky.night=cycle.state.night
      scene.sky.amber=cycle.state.gold
      scene.sky.late=cycle.state.night>.62
    }
    groundAt(layout,player,player.level??={})
    player.level.x=player.x;player.level.y=player.y
  }
  return {attach,doors,update,prepare,sprite,object,light,onScreen,clip,
    walkway:()=>air.walkway(),front:visible=>air.front(visible,windowView),
    sky:()=>air.sky(windowView),step:(p,d)=>ground.step(p,d),hit:p=>art.hit(p),blocks:(s,p)=>art.blocks(s,p),
    fallback:()=>ground.batch.fallback(),get gpu(){return ground?.batch.accelerated}}
}
