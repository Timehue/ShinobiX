import {poseCell} from './figure.js'
import {drawCell} from './actor-sheet.js'
import {footfall} from './inside/footfall.js'
import {sparks} from './weather-paint.js'

// Each cell contains Goro, both tools, the steel and the anvil. The boot
// soles share a baseline at row 246. Only the sparks go over the painting.
const impact=.55
export function forgeStation(c,{budget={density:1},sound},sheet,contact,smith){
  let previous
  return cycles=>{
    const phase=cycles%1
    const hit=phase>=impact&&phase<.625
    // The wrist slows at the top. The downstroke picks up speed until the
    // first contact cell, then the smith takes the weight of the rebound.
    const frame=cycles===0?0:phase<.073?1:phase<.143?2:phase<.208?3:phase<.273?4:phase<.338?5:
      phase<.404?6:phase<.444?5:phase<.476?4:phase<.504?3:phase<.528?7:phase<impact?8:
      hit?9:phase<.69?8:phase<.769?7:1
    if(hit&&previous<Math.floor(cycles)+impact&&cycles-previous<.14)sound?.forge?.(smith)
    previous=cycles
    contact.cast(.2,-.35,12.5,3.25,.74)
    contact.cast(-7.28,-.33,3.42,.92,1)
    contact.cast(7.23,-.52,3.53,.94,1)
    contact.cast(.26,.94,5.72,1.32,.99)
    c.drawImage(sheet,frame%5*192,frame<5?0:264,192,264,-13.2,-33.825,26.4,36.3)
    if(phase>=impact&&phase<.784){
      c.save()
      c.translate(.89,-10.56);c.scale(.48,.48)
      sparks(c,budget,0,0,(phase-impact)/.234,13,.07)
      c.restore()
    }
  }
}
function student(c,images,p,t,contact){
  // A punch meets the opposite guard, then both students reset. The
  // guard comes up first and stays braced through the end of the strike.
  const u=(t*.38+.02+(p.partner?.5:0))%1
  const frame=u<.09?0:u<.176?1:u<.26?2:u<.31?1:u<.615?0:u<.812?3:0
  contact.cast(0,-.47,16,3,.58)
  contact.cast(-9.33,-.16,4.66,1.1,.94)
  contact.cast(8.78,-1.05,5.12,1.17,.92)
  poseCell(c,images['drill-'+p.kind],frame,31)
}
function greet(c,sheet,p,contact){
  const t=p.saluting,runner=p.kind==='courier'
  const frame=runner?(t<.08?0:t<.23?2:t<.39?3:t<.56?2:t<.7?3:t<.8?2:t<.89?0:1):
    t<.11?0:t<.22?1:t<.46?2:t<.68?3:t<.77?2:t<.91?1:0
  contact.boots(0,34)
  poseCell(c,sheet,frame)
}
function animal(c,images,p,t){
  const size=p.kind==='ember-fox'?31:26
  if(p.moving&&images[p.kind+'-walk']){
    const n=Math.floor(p.phase*8)%8
    drawCell(c,images[p.kind+'-walk'],n*96,p.face*192,96,96,-size*.5,-size*93/96,size,size)
    return
  }
  const phase=(t+p.seed*9)%5.9
  const n=phase<.09?2:phase<.3?1:phase>4.6?3:0
  const sheet=images[p.kind]
  const strip=sheet.height<720
  drawCell(c,sheet,(strip?p.face:n)*144,strip?0:p.face*144,144,144,-size*.5,-size*140/144,size,size)
}
export function tradeArt(scene,images){
  let contact,forge
  return (c,p,time)=>{
    if(!p.craft&&!p.animal&&!p.saluting)return false
    const greeting=p.saluting&&(p.kind==='courier'?images.welcome:p.kind==='patrol'?images.salute:
      images['floor-'+p.kind]??images['talk-'+p.kind])
    if(p.saluting&&!greeting)return false
    contact??=footfall(c)
    const t=scene.lowMotion?1.02:time
    c.save()
    c.translate(p.x,p.y)
    if(p.flip)c.scale(-1,1)
    if(p.animal){
      contact.cast(.12,-.26,10.76,2.36,.71)
      contact.cast(0,-.29,6.48,1.16,.88)
      animal(c,images,p,t)
    }else if(p.saluting){
      greet(c,greeting,p,contact)
    }else{
      if(p.craft==='smith'){
        forge??=forgeStation(c,scene,images.forge,contact,p)
        forge(scene.lowMotion?0:t*.54+p.seed)
      }else{
        student(c,images,p,t+p.pair,contact)
      }
    }
    c.restore()
    return true
  }
}
