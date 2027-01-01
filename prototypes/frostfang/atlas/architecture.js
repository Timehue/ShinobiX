import {foundation} from './foundations.js'
import {behind,elevation,opaque,project,walls} from './projection.js'

const clamp=x=>Math.min(1,Math.max(0,x))
const ease=n=>clamp(n)**2*(3-2*clamp(n))
const {sin}=Math
// Center offset, sill, clear width, height and type in the original cut.
// The open-air rings, stone and forge have no fabricated wooden door.
const entrances={
  'celestial-tower':[.006,.101,.174,.122,'arch'],
  'council-hall':[0,.214,.096,.096,'gold'],
  'hall-of-legends':[0,.153,.091,.115,'gold'],
  'ancient-archives':[0,.116,.142,.166,'gold'],
  'world-boss-clearing':[0,.188,.197,.183,'gold'],
  'shinobi-outpost':[.061,.177,.14,.085,'open'],
  'awakening-stone':[0,.183,.34,.18,'shrine'],
  'pet-colosseum':[0,.219,.088,.087,'gold'],
  'relic-dungeons':[0,.207,.152,.21,'vault'],
  'arena-district':[0,.137,.116,.095,'open'],
  'grand-marketplace':[.008,.06,.16,.187,'open'],
  crafter:[-.258,.038,.13,.165,'open'],
  'town-hall':[0,.132,.14,.16],
  'battle-arena':[0,.052,.157,.13,'open'],
  cafeteria:[0,.091,.234,.19,'open'],
  shop:[-.035,.086,.174,.18,'open'],
  tavern:[0,.09,.173,.188],
  'jutsu-training':[0,.147,.131,.129],
  'story-hall':[0,.09,.19,.14],
  'stat-training':[0,.058,.161,.18,'open'],
  hospital:[0,.096,.17,.166],bank:[0,.098,.148,.159,'vault'],
  home:[0,.059,.197,.187,'open'],'village-home':[0,.091,.147,.176,'open'],
  'card-hall':[0,.084,.167,.154],'clan-hall':[0,.1,.152,.15],
  'mission-hall':[0,.112,.148,.16]
}
const archway=[0,.02,.168,.31,'open']
const variations={
  'stormveil/battle-arena':[0,.126,.101,.078],
  'stormveil/town-hall':[0,.20,.097,.083],
  'stormveil/story-hall':[0,.204,.135,.117],
  'stormveil/clan-hall':[.01,.165,.098,.075],
  'stormveil/card-hall':[0,.145,.105,.095],
  'stormveil/mission-hall':[0,.16,.129,.105],
  'stormveil/hospital':[0,.143,.17,.153,'open'],
  'stormveil/tavern':[0,.108,.173,.145,'open'],
  'moonshadow/shop':[-.044,.16,.111,.16,'open'],
  'moonshadow/card-hall':[0,.13,.156,.11],
  'moonshadow/mission-hall':[0,.112,.148,.16,'open'],
  'moonshadow/hospital':[0,.127,.147,.11],
  'moonshadow/tavern':[0,.14,.17,.144],
  'ashen-leaf/town-hall':[0,.13,.097,.098],
  'ashen-leaf/story-hall':[0,.156,.16,.068],
  'ashen-leaf/jutsu-training':[0,.146,.12,.052],
  'ashen-leaf/clan-hall':[0,.124,.119,.064],
  'ashen-leaf/card-hall':[0,.131,.149,.097],
  'ashen-leaf/mission-hall':[0,.2,.148,.068],
  'ashen-leaf/hospital':[0,.132,.164,.125],
  'ashen-leaf/tavern':[0,.139,.163,.089],
  'frostfang/town-hall':[0,.12,.146,.131],
  'frostfang/mission-hall':[-.101,.102,.128,.158],
  'frostfang/card-hall':[0,.141,.15,.097],
  'frostfang/clan-hall':[0,.151,.126,.184],
  'frostfang/hospital':[0,.1,.14,.14],
  'frostfang/tavern':[0,.093,.166,.154],
  'frostfang/battle-arena':[0,.018,.16,.141,'open']
}

const cut=(place,item)=>item.arch?archway:variations[place+'/'+item.id]??entrances[item.id]??[0,.1,.15,.16]

// The center of the illustrated door can be well to one side of the
// building. Bake and approach the same spot so the last step goes forward.
export function doorstep(place,item){
  return {x:item.x+cut(place,item)[0]*item.w,y:item.y+17}
}
function threshold(place,item){
  const [offset,sill,width,height,type='wood']=cut(place,item)
  const {x,y,w,h}=item
  return {id:item.id,center:x+offset*w,sill,height,x:x+offset*w,y:y-sill*h,w:w*width,h:h*height,type,
    panels:type==='wood'||type==='gold'||type==='arch',amount:0,passing:0,halo:0,base:y}
}

export function buildStreet(scene){
  const doors=new Map()
  const masks=Object.fromEntries(Object.entries(scene.masks??{}).map(([name,data])=>[name,atob(data)]))
  // Some layouts reuse a frozen catalog across mounts. Fade and hinge state
  // always belong to this street alone.
  scene.things=scene.things.map(source=>{
    const base=foundation(source)
    const h=source.h*elevation(source,base)
    const item={...source,base,h,altitude:h,mask:masks[source.slot??source.key],
      hiddenBy:0,hero:0,listener:0,wall:0,ridge:0}
    if(source.id||source.arch){
      item.portal=threshold(scene.layout.key,item)
      doors.set(source.id??'gate',item.portal)
    }
    return item
  })
  return doors
}

export function architecture(scene,c,brush,images,trace){
  const {player,layout,weather:sky}=scene
  const {pool}=brush
  const moon=layout.key==='moonshadow',storm=layout.key==='stormveil'
  const paint=walls(scene,c,images,trace)
  function smooth(from,to,dt){
    if(from===to||!dt)return to
    const v=to+(from-to)*Math.exp(-dt*(to>from?24:10))
    return v<.002?0:v
  }
  function roomBehind(door){
    if(!door.panels)return
    const art=scene.doorwayArt
    if(art&&art.id===door.id&&art.decoded&&!art.failed)return art.texture??art.backdrop
  }
  function update(item,dt,view){
    const staticView=scene.wide||scene.lowMotion
    const wind=staticView||!item.base.tree?0:sky.wind*(.54+.46*sin(sky.time*1.94+item.x*.4))
    project(item,staticView?item.x:view.x,staticView?item.y:view.y,wind)
    const door=item.portal
    if(door){
      const distance=Math.hypot(player.x-door.x,player.y-item.y)
      const near=player.y>=item.y-4?ease((97-distance)/53):0
      const passing=scene.entry&&scene.entry.door.id===item.id?1:door.passing
      // A resident can crack a door without fetching the room. Reveal
      // the full interior only when the player has a decoded approach.
      let target=0
      if(!scene.wide&&door.panels){
        const walkingUp=near*ease((58-distance)/35)
        target=roomBehind(door)?Math.max(passing,walkingUp):passing*.48
      }
      door.amount+=(target-door.amount)*(scene.lowMotion?1:1-Math.exp(-dt*17))
      door.halo=scene.wide?0:Math.max(near,door.amount)
      door.passing=0
    }
    if(scene.wide||item.fire||item.h<21){
      item.hiddenBy=item.hero=item.listener=0
      return
    }
    const delta=staticView?0:dt
    item.hero=smooth(item.hero,behind(item,player),delta)
    item.listener=scene.speaker?smooth(item.listener,behind(item,scene.speaker)*.84,delta):0
    item.hiddenBy=Math.max(item.hero,item.listener)
  }
  // Reuse the decoded room for the duration of this approach. Opening
  // a door never requests a second texture or retains a departed room.
  function throughDoor(s,door,inside){
    const {x,y,w,h,amount,type}=door
    const reveal=ease(amount)
    c.save()
    c.translate(x,y)
    c.beginPath()
    const arch=type==='arch'?w*.45:0
    c.roundRect(-w*.5,-h,w,h,[arch,arch,0,0])
    c.clip()
    if(inside){
      const iw=inside.width,ih=inside.height
      const sw=Math.min(iw*.55,ih*.68*w/h),sh=sw*h/w
      const glance=clamp(.5+(player.x-x)/184)
      const left=(iw-sw)*(.56-.12*glance)
      c.drawImage(inside,left,ih*.11,sw,sh,-w*.5,-h,w,h)
    }else{
      c.fillStyle=moon?'#171029':'#251711'
      c.fillRect(-w*.5,-h,w,h)
    }
    // Cool shadow just inside the lintel, with a line of lamplight on
    // the sill. The two original panels turn inward on their own jambs.
    if(!door.inner){
      const g=door.inner=c.createLinearGradient(0,-h,0,0)
      g.addColorStop(0,'#100b1ad4')
      g.addColorStop(.23,'#160e224b')
      g.addColorStop(.78,'#1a102533')
      g.addColorStop(1,moon?'#e5b6ff59':'#ffc5726b')
    }
    c.fillStyle=door.inner
    c.fillRect(-w*.5,-h,w,h)
    const exterior=images[s.key]
    const [sx,sy,swall,stall]=s.crop??[0,0,exterior.width,exterior.height]
    const u=sx+swall*(.5+(door.center-s.x)/s.w)
    const v=sy+stall*(1-door.sill-door.height)
    const half=swall*w*.5/s.w
    const panel=w*.5*(1-.85*reveal)
    for(const sign of [-1,1]){
      const edge=sign*w*.5
      const start=sign<0?edge:edge-panel
      c.drawImage(exterior,sign<0?u-half:u,v,half,stall*door.height,start,-h,panel,h)
      c.fillStyle='rgba(18,9,16,'+.46*reveal+')'
      c.fillRect(start,-h,panel,h)
      c.fillStyle=moon?'#f0cbff94':'#ffcf83ad'
      c.fillRect(edge-sign*panel,-h,sign*.5,h)
    }
    c.restore()
  }
  function entrance(s,door){
    const {x,y,w,h,type,amount,halo}=door
    if(halo<.01||s.arch)return
    const tint=moon||type==='vault'?'#d9c7ff':storm?'#ffd995':'#ffba53'
    c.save()
    c.globalAlpha*=halo
    // The noodle counter, market goods, shrines and open courts keep
    // their painted fronts. Only hinged entrances reveal an interior.
    if(amount>.005&&door.panels)throughDoor(s,door,roomBehind(door))
    pool(x,y-h*.36,w*1.22,h*1.05,tint+'47')
    pool(x,y,w*.84,h*.46,tint+'4c')
    pool(x,s.y+3,w*1.4,12,tint+'63')
    c.restore()
  }
  function lamps(item){
    if(scene.wide)return
    const {x,y,w,h,id,key,base}=item
    if(item.root!=null){
      if(layout.key==='central'||key==='bollard'||item.hiddenBy>.8)return
      const snow=layout.key==='frostfang'&&key==='upright',pier=key==='lanternPier'
      const f=key==='stoneLamp'?.69:snow?.47:.535
      const dx=snow?.19:pier?.267:0
      const swing=scene.lowMotion?1:1+.05*sin(sky.time*5.6+x)
      const radius=w*(snow?.49:pier?.36:.72)*swing
      pool(x+w*dx+(item.flip?-1:1)*item.ridge*f,y-h*f,radius,radius*1.15,
        'rgba(255,148,41,'+(.19+sky.lamps*.3)*(1-item.hiddenBy)+')')
      return
    }
    if(!base.hall&&!item.arch)return
    c.save()
    const lit=sky.lamps
    if(scene.budget.light&&lit<.25&&!id&&!item.arch){c.restore();return}
    const flicker=scene.lowMotion?0:sin(sky.time*3.51+x)*.047
    c.globalAlpha*=(1-item.hiddenBy*.27)*(.17+lit*.83+flicker)
    const color=moon?'#f2b5ff':storm?'#ffc478':'#ffae41'
    if(!base.ring&&id!=='awakening-stone'&&id!=='relic-dungeons'&&id!=='crafter'){
      const side=id==='celestial-tower'?.173:item.arch?.23:.272
      for(const sign of [-1,1]){
        const u=x+sign*w*side,v=y-h*(item.arch?.36:id==='council-hall'?.27:.22)
        pool(u,v,w*.124,h*.133,color+'96')
        if(!scene.budget.light)pool(u,v,w*.051,h*.062,'#ffedba85')
      }
    }
    if(id||key==='house')pool(x,y-h*.14,w*.2,h*.16,moon?'#bc9ef78f':'#ff8b4179')
    c.restore()
  }
  // Only the local cutaway admits taps through a wall. The rest of a
  // shop remains clickable even when someone stands behind its chimney.
  function blocks(s,p){
    if(!opaque(s,p.x,p.y))return false
    const revealed=actor=>((p.x-actor.x)/22)**2+((p.y-actor.y+17)/26)**2<1
    if(s.hero>.4&&revealed(player))return false
    if(s.listener>.4&&scene.speaker&&revealed(scene.speaker))return false
    return true
  }
  function hit(p){
    for(let i=scene.things.length-1;i>=0;i--){
      const s=scene.things[i]
      if(s.id&&blocks(s,p))return s
    }
  }
  return {update,paint,entrance,lamps,hit,blocks}
}
