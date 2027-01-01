import {dot,stroke} from '../tools.js'
import {desk,paper,bowl,pile} from './work.js'

// A layer per piece of furniture, with the sort point between the legs.
// Wood, hardware and crockery share the workshop texture used by the host.
function cabinet(c,wood,kind){
  if(kind==='lamp'){
    dot(c,0,-4,15,5,'#2a1610')
    dot(c,0,-6,13,4,'#a36436')
    c.drawImage(wood,82,0,72,55,-6,-45,12,39)
    stroke(c,[[-5,-44],[-5,-7]],1,'#e2ae61')
    for(const y of [-42,-11,-7])stroke(c,[[-8,y],[8,y]],2,'#613624')
    c.fillStyle='#492411';c.fillRect(-12,-65,24,26)
    c.fillStyle='#fdc65f';c.fillRect(-10,-64,20,22)
    c.fillStyle='#ffe892';c.fillRect(-7,-62,14,17)
    for(const x of [-10,-4,4,10])stroke(c,[[x,-64],[x,-41]],1.4,'#683019')
    stroke(c,[[-15,-64],[0,-73],[15,-64],[-15,-64]],4,'#3d2321')
    stroke(c,[[-14,-66],[0,-74],[14,-66]],1,'#f4c06d')
    return
  }
  if(kind==='seat'){
    for(const x of [-11,11]){
      c.drawImage(wood,81,0,74,48,x-3,-32,6,31)
      stroke(c,[[x-3,-31],[x-3,-3]],1,'#e0a766')
    }
    stroke(c,[[-11,-14],[11,-14]],5,'#5d3423')
    stroke(c,[[-11,-16],[11,-16]],1,'#ecb068')
    dot(c,0,-28,18,8,'#321c16')
    dot(c,0,-31,18,8,'#c89454')
    dot(c,0,-32,16,7,'#601d21')
    dot(c,0,-34,16,6,'#af5641')
    stroke(c,[[-14,-32],[-9,-30],[5,-29],[13,-31]],1,'#ffc680')
    return
  }
  c.scale(5,4)
  desk(c,wood,false)
  if(kind==='goods'){
    for(let i=0;i<3;i++)pile(c,-3,-11.6-i*1.09,6,['#a44135','#db9d55','#324c66'][i])
    pile(c,3.6,-12,4.8,'#4e725b')
    pile(c,3.48,-13.09,4.9,'#a9845e')
  }else if(kind==='meal'||kind==='tea'){
    bowl(c,-1.79,-12.8,3.37,kind==='meal')
    bowl(c,4.33,-12.14,1.46,false)
    stroke(c,[[-5.6,-13.53],[1,-15.6]],.33,'#eab86b')
  }else paper(c,kind==='cards')
}

function texture(wood,kind){
  const sheet=document.createElement('canvas')
  sheet.width=200;sheet.height=184
  const ctx=sheet.getContext('2d')
  ctx.setTransform(2,0,0,2,100,164)
  cabinet(ctx,wood,kind)
  return sheet
}

const clamp=n=>Math.min(1,Math.max(0,n))
export function roomPainting(c,room,images,hero,contact,glow,cold,lowMotion){
  let index=0
  const traces=Array.from({length:12},()=>({at:-9}))
  function step(type,left,sec){
    if(lowMotion||type!=='sand')return
    const mark=traces[index++%traces.length],angle=hero.face*Math.PI/4
    const d=left?7:-7
    mark.x=hero.x+Math.cos(angle)*d
    mark.y=hero.y-Math.sin(angle)*d
    mark.angle=-angle
    mark.at=sec
  }
  function tracks(sec){
    for(const m of traces){
      const age=sec-m.at
      if(age<0||age>3.1)continue
      c.save();c.translate(m.x,m.y);c.rotate(m.angle)
      c.globalAlpha=.38*(1-age/3.1)
      dot(c,0,0,4,8,'#835329')
      dot(c,.5,1,3.75,7.5,'#d3a466')
      if(age<.33){
        const f=age/.33
        c.globalAlpha=.65*(1-f)
        glow(-3-f*11,-f*12,8+f*15,'238,199,136',.57)
        glow(3+f*7,-f*16,8+f*11,'247,225,183',.61)
      }
      c.restore()
    }
  }
  const light=cold?'225,144,251':'255,165,66'
  // Blend the two sides of a hearth as the traveler crosses the rug.
  // Shadows meet at the sole even when the brightest lamp is behind us.
  const sources=[...room.torches.map(([x,y])=>[x,y,.66]),
    ...room.fires.map(([x,y])=>[x,y,1.28]),
    ...room.objects.filter(o=>o.kind==='lamp').map(o=>[o.x,o.y-52,.47])]
  function cast(x,y,size=1){
    let dx=0,dy=0,energy=0
    for(const [u,v,power] of sources){
      const a=x-u,b=(y-v)*.68
      const f=power/(1+(a*a+b*b)/27000)
      dx+=a*f;dy+=b*f;energy+=f
    }
    if(!energy)return
    const length=size*Math.min(41,17+Math.hypot(dx,dy)*.084)
    c.save()
    c.translate(x,y)
    c.scale(1,.61)
    c.rotate(Math.atan2(dy,dx))
    contact.cast(length*.6,0,length,15*size,Math.min(.53,energy*.68))
    c.restore()
  }
  function fixtures(seconds,night){
    c.save()
    if(night>.004){
      c.globalCompositeOperation='source-over'
      c.globalAlpha=night*.09
      c.fillStyle=cold?'#261546':'#131c39'
      c.fillRect(0,0,600,600)
    }
    c.globalAlpha=1
    c.globalCompositeOperation='screen'
    for(const [x,y] of room.torches){
      const flame=.8+.11*Math.sin(seconds*5+x)+.09*Math.cos(seconds*9+y)
      glow(x,y,93,light,(.17+.12*night)*flame)
      glow(x,y,21,'255,231,145',flame*.28)
      glow(x,y+65,78,light,.08*flame)
    }
    for(const [x,y] of room.fires){
      const f=.5+.24*Math.sin(8*seconds+x)+.12*Math.sin(seconds*15)
      glow(x,y,132,'255,102,25',.27+.16*f)
      glow(x,y,39,'255,178,56',.4+.25*f)
      if(lowMotion)continue
      for(let i=0;i<8;i++){
        const p=(seconds*(.77+.06*i)+i*.38+x*.25)%1
        const dx=11*Math.cos(i*17)+4*Math.sin(7*p+i)
        c.globalAlpha=.64*(1-p)
        dot(c,x+dx,y+4-p*(22+i*4),i%2?2.1:.93,i%2?6.1:1.51,'#ffce70',.3*Math.sin(p*5))
      }
      c.globalAlpha=1
    }
    c.restore()
  }
  const objects=room.objects.map(o=>{
    const sheet=texture(images.workshop,o.kind)
    const {x,y,kind}=o
    const line=y-o.depth*.48
    let opacity=1
    function draw(sec){
      const behind=hero.y<line&&hero.y>y-o.h-6
      const target=behind?1-.57*clamp((o.w*.5+30-Math.abs(hero.x-x))/25):1
      opacity=lowMotion?target:opacity+(target-opacity)*.25
      cast(x,y,.87)
      contact.cast(x,y-4,o.w*.74,12,.83)
      c.save()
      c.globalAlpha=opacity
      c.drawImage(sheet,x-50,y-82,100,92)
      if(kind==='lamp'){
        c.globalCompositeOperation='screen'
        glow(x,y-52,83,light,.36+.04*Math.sin(sec*6))
        glow(x,y-52,19,'255,235,151',.45)
      }else if((kind==='meal'||kind==='tea')&&!lowMotion){
        for(let i=0;i<3;i++){
          const t=(sec*.5+i*.33)%1
          glow(x-8+Math.sin(t*7+i)*6,y-56-t*26,6+6*t,'255,243,207',.29*Math.sin(t*Math.PI))
        }
      }
      c.restore()
    }
    return {y:line,draw}
  })
  return {objects,fixtures,step,tracks,cast}
}
