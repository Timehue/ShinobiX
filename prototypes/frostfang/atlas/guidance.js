import {distance} from '../path.js'
import {facePoint} from './life.js'
import {residentLine} from './routines.js'

const {min,max,abs,hypot,sin,atan2,PI}=Math
function aim(c,x,y,dx,dy){
  const d=max(1,hypot(dx,dy))
  const r=min(1,27/d)
  c.save();c.translate(x,y)
  c.fillStyle='#0a15265c';c.lineWidth=1.85;c.strokeStyle='#ffe7b07d'
  c.beginPath();c.arc(0,0,33,0,PI*2);c.fill();c.stroke()
  c.fillStyle='#fff2c7cc'
  c.beginPath();c.arc(dx*r,dy*r,13,0,PI*2);c.fill()
  c.restore()
}

export function guidance(scene,nav,memory,names,say,notice,description){
  const {layout,player,options}=scene
  const {doors,gate}=layout
  const places=new Map(doors.map(d=>[d.id,d]))
  const name=id=>id==='gate'?layout.exit:names[id]
  let time=0,refresh=0,announced='',welcomeEnd=0
  const canGreet=p=>!p.hidden&&!p.animal&&!p.activity&&!p.entry&&!p.relay&&!p.role&&!p.craft&&!p.load&&p.line
  function greet(){
    let best=Infinity,person
    for(const p of scene.people){
      if(!canGreet(p))continue
      const dx=abs(p.x-player.x),dy=p.y-player.y
      const d=distance(p,player)
      if(d>182||dx>scene.viewport.innerWidth*.206||dy>96||dy<-143||!nav.clear(player,p))continue
      const score=d+(p.welcomes?-65:p.guard?0:24)+(p.moving?18:0)
      if(score<best){best=score;person=p}
    }
    if(!person)return
    memory.greeted=true
    scene.greeter=person
    person.moving=false
    if(!person.fixed)facePoint(person,player.x,player.y)
    if((person.welcomes||person.guard&&person.kind!=='royal-guard')&&!scene.lowMotion)person.saluting=.012
    welcomeEnd=time+3.76
    say(residentLine(scene,person,true),3700)
  }
  function update(dt){
    time+=dt
    if(scene.greeter&&(time>=welcomeEnd||distance(scene.greeter,player)>192||scene.wide||scene.entry)){
      scene.greeter=null
      notice.hidden=true
    }
    if(time>=refresh){
      refresh=time+.67
      const id=options.objective?scene.profile().objective:null
      scene.objective=id==='gate'||places.has(id)?id:null
      if(!memory.greeted&&time>=4.8&&time<15&&notice.hidden&&!scene.goal&&!scene.meeting&&!scene.entry&&
         !scene.wide&&!scene.lookout&&!player.moving)greet()
      if(time>=15)memory.greeted=true
    }
    const target=scene.goal??scene.objective
    if(announced!==target){
      announced=target
      description.textContent=target?(scene.goal?'Destination · ':'Next objective · ')+name(target):''
    }
  }

  function draw(c,{width,height,z,ox,oy},signs){
    const {stick}=scene
    if(stick)aim(c,stick.x,stick.y,stick.dx,stick.dy)
    const id=scene.goal??scene.objective
    if(!id||scene.entry||scene.lookout||scene.speaker||scene.near?.id===id)return
    const target=id==='gate'?gate:places.get(id)
    if(!target)return
    const goal=id==='gate'?'gate':target
    const px=(scene.world.doors.get(id)?.x??target.x)*z+ox,py=(target.y+8)*z+oy
    const sign=signs.find(s=>s.target===goal||s.target.id===id)
    const inside=px>=18&&px<=width-18&&py>=25&&py<=height-18
    const bob=scene.lowMotion?0:sin(time*3.15)*2
    let x=px,y=py-9+bob
    c.save()
    c.lineJoin='round'
    if(inside||scene.wide){
      if(sign&&scene.wide){
        x=sign.x-sign.w*.5+4
        y=sign.y-sign.h*.41
      }
      c.translate(x,y)
      const r=scene.wide?6:9
      c.lineWidth=2.5;c.strokeStyle='#3c2415';c.fillStyle='#ffdc77'
      c.beginPath();c.moveTo(0,-r*1.38);c.lineTo(r*.87,-1);c.lineTo(0,r*1.23);c.lineTo(-r*.87,-1);c.closePath()
      c.stroke();c.fill()
      c.fillStyle='#723b20';c.beginPath();c.arc(0,-.8,r*.34,0,PI*2);c.fill()
      if(!scene.wide)signs.unshift({x,y,w:31,h:31,target:goal})
    }else{
      // Follow the edge of the actual canvas. Reserve room for speech,
      // the nearby action and the thumb control.
      const label=name(id)
      c.font='700 12px Cinzel, Georgia, serif'
      const span=min(width-16,c.measureText(label).width+41)
      const top=notice.hidden?27:min(116,height*.37)
      const bottom=max(top+1,height-(scene.near||scene.neighbor?81:27))
      const cx=width*.5,cy=(top+bottom)*.5,dx=px-cx,dy=py-cy
      const k=min((cx-span*.5-6)/max(.01,abs(dx)),(bottom-top)*.5/max(.01,abs(dy)))
      x=cx+dx*k;y=cy+dy*k
      c.translate(x,y)
      c.fillStyle='#111320ed';c.strokeStyle='#f1c475';c.lineWidth=1.3
      c.beginPath();c.roundRect(-span*.5,-15,span,30,15);c.fill();c.stroke()
      c.fillStyle='#fff0bf';c.textAlign='center';c.textBaseline='middle'
      c.fillText(label,dx<0?10:-10,1,max(10,span-34))
      c.translate((dx<0?-1:1)*(span/2-15),0);c.rotate(atan2(dy,dx))
      c.fillStyle='#ffd266'
      c.beginPath();c.moveTo(7,0);c.lineTo(-6,-6);c.lineTo(-3,0);c.lineTo(-6,6);c.closePath();c.fill()
      signs.unshift({x,y,w:span,h:39,target:goal})
    }
    c.restore()
  }
  return {draw,update,refresh(){refresh=0}}
}
