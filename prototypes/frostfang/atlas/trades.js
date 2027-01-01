import {artisan,drawPose} from './figure.js'
import {drawCell} from './actor-sheet.js'
import {footfall} from './inside/footfall.js'
import {sparks} from './weather-paint.js'
import {dot,stroke} from './tools.js'

const {sin,cos,PI}=Math
const pulse=n=>Math.max(0,sin(PI*Math.min(1,Math.max(0,n))))**2

// The forge inside Central and the street anvils use the same work height.
// All coordinates here are in the smith's planted, three-quarter stance.
const strikeX=1.32,steelY=-14.04,haft=5.36,head=1.68
export function paintAnvil(c,onDesk=false){
  if(!onDesk){
    dot(c,2.4,-.1,6.4,1.08,'#21121a73')
    c.fillStyle='#543021';c.fillRect(-.86,-11.2,6.73,11.2)
    stroke(c,[[-.24,-.8],[-.24,-10.8]],.58,'#ac7040')
    stroke(c,[[4.74,-.7],[4.74,-10.6]],.86,'#352126')
    for(const y of [-1.37,-9.69])stroke(c,[[-.81,y],[5.91,y]],.87,'#34313c')
  }
  stroke(c,[[-1.05,-11.32],[5.99,-11.32]],.84,'#26212b')
  c.beginPath();c.moveTo(-4.93,-13.62);c.lineTo(7.56,-13.62)
  c.lineTo(7.56,-12.53);c.lineTo(4.83,-11.32);c.lineTo(.1,-11.32)
  c.lineTo(-.77,-12.24);c.closePath();c.fillStyle='#42414d';c.fill()
  stroke(c,[[-4.77,-13.58],[7.37,-13.58]],.46,'#b6b8bd')
  stroke(c,[[-1.54,steelY],[4.18,steelY]],.88,'#963e22')
  stroke(c,[[-1.28,steelY],[3.62,steelY]],.78,'#ff892a')
  stroke(c,[[.1,steelY-.19],[2.39,steelY-.19]],.31,'#ffeda0')
}

function hammer(c,[x,y,,rotation]){
  c.save();c.translate(x,y);c.rotate(rotation)
  stroke(c,[[-1.94,0],[haft,0]],1.23,'#352422')
  stroke(c,[[-1.9,-.06],[haft,-.06]],.81,'#ae6632')
  stroke(c,[[-1.86,-.29],[haft,-.29]],.23,'#ffc276')
  c.translate(haft,0)
  c.fillStyle='#282938';c.fillRect(-1.14,-1.78,2.28,head+1.78)
  c.fillStyle='#656476';c.fillRect(-.95,-1.52,1.87,2.72)
  c.fillStyle='#393747';c.fillRect(.37,-1.52,.56,2.72)
  c.fillStyle='#d3c5aa';c.fillRect(-.95,-1.55,.41,2.73)
  c.fillStyle='#878793';c.fillRect(-1.23,head-.51,2.46,.51)
  c.restore()
}

// The jaws stay on the cool end of the billet. The handles cross at the
// rivet, then pass through the closed off hand, clear of the hammer face.
function tongs(c,[x,y,,rotation]){
  c.save();c.translate(x,y);c.rotate(rotation)
  for(const sign of [-1,1]){
    const edge=[[1.52,sign*.61],[-2.07,0],[-3.53,-sign*.56],[-4.12,-sign*.38]]
    stroke(c,edge,.67,'#262435')
    stroke(c,edge,.28,'#ae9e86')
  }
  dot(c,-2.07,0,.45,.45,'#ecbd77')
  c.restore()
}

// Only a new strike can ring. Repaint, reduced motion and restoring a
// background tab must not replay an impact that is already over.
export function forgeStation(c,{budget={density:1},sound},smith,table){
  let previous=1
  return (cycles,greeting=0)=>{
    const phase=cycles%1
    if(previous<.5&&phase>=.5&&phase<.6)sound?.forge?.(smith)
    previous=phase
    return forgePose(c,phase,budget,greeting,table)
  }
}

function forgePose(c,phase,brush,greeting,table){
  // Wind up, accelerate into contact, rebound once, then let the head
  // settle. Give the actual contact a short dwell, even at low frame rates.
  const ease=(a,b)=>{
    const t=Math.min(1,Math.max(0,(phase-a)/(b-a)))
    return t*t*(3-2*t)
  }
  const lift=phase<.36?.07+.93*ease(.04,.34):
    phase<.5?1-((phase-.36)/.14)**2:.21*ease(.526,.59)-.14*ease(.59,.76)
  // Cock the wrist at the top. The head travels outside the face while
  // the elbow stays to the outside of the hammer hand.
  const rotation=-1.91*sin(lift*PI*.5)
  const left=[strikeX-haft-1.78*lift*(2-lift),steelY-.39-head-6.32*lift,'grip',rotation]
  const angle=-.54
  const right=[3.92+4.12*cos(angle),steelY+4.12*sin(angle),'grip',angle]
  return {face:1,left,right,tilt:.055-.13*lift+.032*greeting,dy:.37-.59*lift+.4*greeting,
    draw:table??(()=>paintAnvil(c)),
    held(){
      tongs(c,right)
      hammer(c,left)
      if(phase>=.5&&phase<.76){
        c.save();c.translate(strikeX,steelY-.39);c.scale(.43,.43)
        sparks(c,brush,0,0,(phase-.5)/.26,9,.08)
        c.restore()
      }
    }
  }
}
function student(c,images,p,t){
  // Paired practice alternates strike and block. Both trailing boots stay
  // planted while the weight transfers to the forward shoulder.
  const u=(t*.38+.02+(p.partner?.5:0))%1
  const extend=pulse((u-.07)/.33)
  const block=pulse((u-.56)/.3)
  const focus=pulse((u-.81)/.176)
  const left=[.18+extend*4.1,-15.4-extend*3.36-block*4.34,'palm']
  const right=[4.73+extend*6.45-block*1.62,-16.82-extend*2.88-block*5.22,'palm']
  artisan(c,images,p.kind,{
    face:1,tilt:.138*extend-.081*block,dy:.55*extend+.21*block,left,right,
    draw(){
      if(extend>.41||focus>.11){
        const u=extend>.41?right[0]:1.3,v=extend>.41?right[1]:-16.7
        dot(c,u,v,1.55+focus,1.3+focus,'#85e8ff78')
        dot(c,u,v,.51+focus,.66+focus,'#ecffffba')
      }
    }
  })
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
      contact.boots(p.face,34)
      drawPose(c,images,p)
    }else{
      contact.boots(1,34)
      if(p.craft==='smith'){
        forge??=forgeStation(c,scene,p)
        artisan(c,images,p.kind,forge(scene.lowMotion?0:t*.54+p.seed))
      }else student(c,images,p,t+p.pair)
    }
    c.restore()
    return true
  }
}
