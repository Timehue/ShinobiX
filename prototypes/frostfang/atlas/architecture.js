import {foundation} from './foundations.js'

const clamp=x=>Math.min(1,Math.max(0,x))
const ease=n=>clamp(n)**2*(3-2*clamp(n))
const {sin,abs}=Math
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
  cafeteria:[0,.091,.234,.19,'curtain'],
  shop:[-.035,.086,.174,.18,'curtain'],
  tavern:[0,.09,.173,.188],
  'jutsu-training':[0,.147,.131,.129],
  'story-hall':[0,.09,.19,.14],
  'stat-training':[0,.058,.161,.18,'open'],
  hospital:[0,.096,.17,.166],bank:[0,.098,.148,.159],
  home:[0,.059,.197,.187],'village-home':[0,.091,.147,.176],
  'card-hall':[0,.084,.167,.154],'clan-hall':[0,.1,.152,.15],
  'mission-hall':[0,.112,.148,.16]
}
const archway=[0,.02,.168,.31,'open']
const variations={
  'stormveil/battle-arena':[0,.126,.101,.078],
  'moonshadow/shop':[-.044,.16,.111,.16,'open'],
  'ashen-leaf/town-hall':[0,.13,.097,.098],
  'frostfang/town-hall':[0,.12,.146,.131],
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
  return {id:item.id,x:x+offset*w,y:y-sill*h,w:w*width,h:h*height,type,
    amount:0,passing:0,halo:0,base:y}
}

export function buildStreet(scene){
  const doors=new Map()
  // Some layouts reuse a frozen catalog across mounts. Fade and hinge state
  // always belong to this street alone.
  scene.things=scene.things.map(source=>{
    const item={...source,base:foundation(source),hiddenBy:0}
    if(source.id||source.arch){
      item.portal=threshold(scene.layout.key,item)
      doors.set(source.id??'gate',item.portal)
    }
    return item
  })
  return doors
}

export function architecture(scene,c,brush,images){
  const {player,layout,weather:sky}=scene
  const {pool,oval}=brush
  const moon=layout.key==='moonshadow',storm=layout.key==='stormveil'
  const candidate=(s,p)=>{
    const dx=Math.abs(p.x-s.x),dy=s.y-p.y
    if(dy<=0||dy>s.h+5||dx>s.w*.53+10)return 0
    const taper=s.base.tree?.43:s.base.ring?.24:.32
    const r=s.w*(.49-taper*ease((dy/s.h-.62)*2.55))
    return ease((r+9-dx)/18)*ease((s.h+5-dy)/21)*ease((dy+2)/10)
  }
  function update(item,dt){
    const door=item.portal
    if(door){
      const distance=Math.hypot(player.x-door.x,player.y-item.y)
      const near=player.y>=item.y-4?ease((97-distance)/53):0
      const open=scene.entry&&scene.entry.door.id===item.id?1:Math.max(door.passing,near*ease((58-distance)/35))
      const target=scene.wide?0:open
      door.amount+=(target-door.amount)*(scene.lowMotion?1:1-Math.exp(-dt*17))
      door.halo=scene.wide?0:Math.max(near,door.amount)
      door.passing=0
    }
    const cover=scene.wide||item.fire?0:Math.max(candidate(item,player),
      scene.speaker?candidate(item,scene.speaker)*.86:0)
    item.hiddenBy+=(cover-item.hiddenBy)*(scene.lowMotion||scene.wide||!dt?1:1-Math.exp(-dt*(cover>0?24:10)))
    if(!cover&&item.hiddenBy<.002)item.hiddenBy=0
  }
  function parts(s,img,view){
    const {x,y,w,h,base}=s
    const [sx,sy,sw,sh]=s.crop??[0,0,img.width,img.height]
    const motion=scene.lowMotion||scene.wide?0:1
    const center=(view.width*.5-view.ox)/view.z
    const lean=motion*Math.min(3.8,Math.max(-3.8,(x-center)*.0062))
    const crown=motion*sky.wind*(.54+.46*sin(sky.time*1.94+x*.4))*Math.min(h*.026,3.1)
    const top=base.tree?crown+lean:base.hall||s.arch?lean:0
    const wall=base.tree?top*.21:top*.32
    const fade=scene.wide?0:s.hiddenBy
    // Shear about each joint, keeping the bottom of the wall on its own
    // footing. Adjacent strips meet at the same point at every zoom.
    function band(lo,hi,bottom,above,opacity){
      const from=y-hi*h,len=(hi-lo)*h,bend=(bottom-above)/len
      const seam=lo===0?0:Math.min(h*.01,.51/(view.z*view.dpr))
      c.save()
      c.transform(1,0,bend,1,above-bend*from,0)
      c.globalAlpha*=opacity
      c.drawImage(img,sx,sy+sh*(1-hi),sw,sh*(hi-lo+seam/h),x-w/2,from,w,len+seam)
      c.restore()
    }
    if(!fade&&Math.abs(top)<.08){
      c.drawImage(img,sx,sy,sw,sh,x-w/2,y-h,w,h)
      return
    }
    const lip=base.foot,ridge=base.eave
    band(0,lip,0,0,1-fade*(s.arch?0:.12))
    band(lip,ridge,0,wall,1-fade*(s.arch?0:base.tree?.56:.69))
    band(ridge,1,wall,top,1-fade*(base.tree?.78:.84))
  }
  function paint(s,view){
    if(s.key==='flowers')return false
    const img=images[s.key]
    if(!img)return false
    parts(s,img,view)
    return true
  }
  function entrance(s,door){
    const {x,y,w,h,type,amount,halo}=door
    const cool=moon||type==='vault'
    const tint=cool?'#bfe4ff':storm?'#ffd995':'#ffba53'
    if(halo<.01||s.arch)return
    const open=ease(amount)
    c.save()
    c.globalAlpha*=halo
    pool(x,y-h*.34,w*1.6,h*1.62,tint+'88')
    if(open>.02&&type!=='shrine'){
      c.save()
      c.translate(x,y)
      c.beginPath()
      c.roundRect(-w*.49,-h,w*.98,h,[type==='arch'?w*.44:1.45,type==='arch'?w*.44:1.45,0,0])
      c.clip()
      c.globalAlpha*=open
      if(!door.inner){
        const g=door.inner=c.createLinearGradient(0,-h,0,0)
        g.addColorStop(0,cool?'#071637':'#32160f')
        g.addColorStop(.65,cool?'#196cad':'#ae5424')
        g.addColorStop(1,cool?'#dfffff':'#ffe1a0')
      }
      c.fillStyle=door.inner;c.fillRect(-w/2,-h,w,h)
      for(const side of [-1,1]){
        oval(side*w*.26,-h*.58,1,1.83,cool?'#dfffff':'#ffefbf')
        pool(side*w*.26,-h*.58,4,6,tint+'99')
      }
      if(type!=='open'&&type!=='vault'){
        const art=images[s.key]
        const [sx,sy,sw,sh]=s.crop??[0,0,art.width,art.height]
        const u=sx+sw*(.5+(x-s.x)/s.w)
        const v=sy+sh*(1+(y-h-s.y)/s.h)
        const width=sw*w*.5/s.w
        for(const dir of [-1,1]){
          c.save()
          const inset=.5*w*(1-.86*open)
          c.translate(dir*w*.5,0)
          if(type==='curtain')c.transform(1,0,-dir*.11*open,1,0,0)
          c.drawImage(art,dir===1?u:u-width,v,width,sh*h/s.h,dir===1?-inset:0,-h,inset,h)
          c.fillStyle=tint+'98'
          c.fillRect(-dir*inset,-h,.66,h)
          c.restore()
        }
      }
      c.restore()
    }
    c.globalAlpha*=.68
    const end=s.y+10+halo*24
    const spill=c.createLinearGradient(x,y,x,end)
    spill.addColorStop(0,tint+'c4');spill.addColorStop(1,tint+'00')
    c.beginPath();c.moveTo(x-w*.43,y);c.lineTo(x+w*.43,y)
    c.lineTo(x+w*1.21,end);c.lineTo(x-w*1.21,end);c.closePath()
    c.fillStyle=spill;c.fill()
    pool(x,s.y+5,w*1.7,11,tint+'bb')
    c.restore()
  }
  function lamps(item){
    if(scene.wide||item.hiddenBy>.92)return
    const {x,y,w,h,id,key,base}=item
    if(!base.hall&&!item.arch)return
    c.save()
    const lit=sky.lamps
    const flicker=scene.lowMotion?0:sin(sky.time*3.51+x)*.047
    c.globalAlpha*=(1-item.hiddenBy)*(.17+lit*.83+flicker)
    const color=moon?'#f2b5ff':storm?'#ffc478':'#ffae41'
    if(!base.ring&&id!=='awakening-stone'&&id!=='relic-dungeons'&&id!=='crafter'){
      const side=id==='celestial-tower'?.173:item.arch?.23:.272
      for(const sign of [-1,1]){
        const u=x+sign*w*side,v=y-h*(item.arch?.36:id==='council-hall'?.27:.22)
        pool(u,v,w*.124,h*.133,color+'96')
        pool(u,v,w*.051,h*.062,'#ffedba85')
      }
    }
    if(id||key==='house')pool(x,y-h*.14,w*.2,h*.16,moon?'#bc9ef78f':'#ff8b4179')
    c.restore()
  }
  // Tap the visible wall or roof. When it has parted over the hero, a
  // tap through the clear area reaches the lane or a person behind it.
  function hit(p){
    for(let i=scene.things.length-1;i>=0;i--){
      const s=scene.things[i]
      if(!s.id)continue
      const f=(s.y-p.y)/s.h
      if(f<-.035||f>.948||s.hiddenBy>.48&&f>s.base.foot)continue
      if(abs(p.x-s.x)<s.w*(.459-.22*ease((f-.64)*3.14)))return s
    }
  }
  return {update,paint,entrance,lamps,hit}
}
