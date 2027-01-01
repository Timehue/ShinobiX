// The road and all entrances stay at street level. The eave and ridge
// are separate planes, projected from their height above the same stone
// base. Portal posts, timber and flagpoles must stay straight.
const limit=n=>Math.max(-1,Math.min(1,n))
export function elevation(item,base){
  if(item.arch)return 1.082
  if(base.hall){
    if(item.id==='celestial-tower')return 1.056
    if(base.ring||item.id==='awakening-stone')return 1.075
    return item.id?1.128:1.098
  }
  if(base.tree)return 1.073
  if(['standard','sun-lantern','banner','lamp','pylon'].includes(item.key))return 1.061
  return 1
}

export function project(item,eyeX,eyeY,breeze){
  const {x,y,base,altitude}=item
  const side=limit((x-eyeX)/398)
  const far=limit((eyeY-y)/333)
  const tall=base.hall||base.tree||item.arch
  const lift=tall?.039:.016
  item.h=altitude*(1+far*lift)
  const dx=side*Math.min(17,altitude*(tall?.068:item.root!=null ? .016 : .032))
  item.ridge=dx+(base.tree?breeze*Math.min(3.1,altitude*.026):0)
  item.wall=base.hall&&!item.arch?dx*Math.min(.65,base.eave*1.24):
    base.tree?item.ridge*.18:dx*base.eave
  if(item.portal){
    const door=item.portal
    door.y=y-door.sill*item.h
    door.x=door.center+shift(item,door.sill)
    door.h=item.h*door.height
  }
}
function shift(item,f){
  const eave=item.base.eave
  if(f<=eave)return item.wall*f/eave
  return item.wall+(item.ridge-item.wall)*(f-eave)/(1-eave)
}

export function opaque(item,x,y){
  const f=(item.y-y)/item.h
  if(f<0||f>=1)return false
  const u=.5+(x-item.x-shift(item,f))*(item.flip?-1:1)/item.w
  if(u<0||u>=1)return false
  if(!item.mask)return true
  const col=Math.floor(32*u),row=31-Math.floor(32*f)
  return !!(item.mask.charCodeAt(row*4+(col>>3))&1<<(col&7))
}

export function behind(item,actor){
  if(actor.y>=item.y||actor.y<item.y-item.h-4||
    Math.abs(actor.x-item.x)>item.w*.53+22)return 0
  let covered=0
  const x=actor.x+(actor.yieldX??0),y=actor.y+(actor.yieldY??0)
  // A brief brush with a leaf or the edge of a post should leave the
  // player alone. Sample at two heights before tracing the figure.
  for(const dx of [-5,0,5]){
    if(opaque(item,x+dx,y-12))covered++
    if(opaque(item,x+dx,y-23))covered++
  }
  return Math.max(0,(covered-2)*.25)
}

// Project a wall and its roof about their shared eave. The bottom edge
// never slides even as the lens comes around the side of a building.
function paint(c,item,img,resolution,texture){
  const {x,y,w,h,base,ridge,wall,flip}=item
  const a=flip?-1:1
  const [sx,sy,sw,sh]=texture??item.crop??[0,0,img.width,img.height]
  function band(lo,hi,bottom,top){
    const at=y-hi*h,len=(hi-lo)*h,slope=a*(bottom-top)/len
    const seam=lo?Math.min(.4/resolution,h*.005):0
    c.save()
    c.transform(1,0,slope,1,top*a-slope*at,0)
    c.drawImage(img,sx,sy+sh*(1-hi),sw,sh*(hi-lo+seam/h),x-w/2,at,w,len+seam)
    c.restore()
  }
  if(Math.abs(ridge)<.09)c.drawImage(img,sx,sy,sw,sh,x-w/2,y-h,w,h)
  else if(Math.abs(ridge*base.eave-wall)<.23)band(0,1,0,ridge)
  else{
    band(0,base.eave,0,wall)
    band(base.eave,1,wall,ridge)
  }
}

export function walls(scene,c,images,trace){
  // A whole settlement in FrostFang shares two large sheets. Isolate each
  // source cut once so a cottage never resamples another building's pixels.
  const cuts=new Map()
  for(const item of scene.things){
    if(!item.crop)continue
    const old=cuts.get(item.slot)
    if(!old||item.w>old.w)cuts.set(item.slot,item)
  }
  for(const [slot,item] of cuts){
    const [,,w,h]=item.crop
    const k=Math.min(1,Math.max(2.4*item.w/w,2.4*item.h/h))
    const tile=document.createElement('canvas')
    tile.width=Math.round(w*k);tile.height=Math.round(h*k)
    const ctx=tile.getContext('2d')
    ctx.imageSmoothingQuality='high'
    ctx.drawImage(images[item.key],...item.crop,0,0,tile.width,tile.height)
    cuts.set(slot,{img:tile,bounds:[0,0,tile.width,tile.height]})
  }
  // One reusable alpha layer for roofs directly over the hero or the
  // current speaker. An idle street needs no offscreen compositing.
  const sheet=document.createElement('canvas')
  sheet.width=640;sheet.height=736
  const layer=sheet.getContext('2d')
  const edge=layer.createRadialGradient(0,0,0,0,0,1)
  edge.addColorStop(0,'#fff')
  edge.addColorStop(.35,'#fffffff0')
  edge.addColorStop(.71,'#ffffff6a')
  edge.addColorStop(1,'#ffffff00')
  // Roof tiles and balconies keep their surface. The colour of the
  // equipped silhouette can only land on opaque parts of the facade.
  const shade=layer.createRadialGradient(0,0,0,0,0,1)
  shade.addColorStop(0,'#17122193')
  shade.addColorStop(.53,'#23142550')
  shade.addColorStop(1,'#18142000')
  function reveal(s,who,amount,stamp){
    const x=who.x+(who.yieldX??0),y=who.y+(who.yieldY??0)
    layer.save()
    layer.translate(s.flip?s.x*2-x:x,y-22)
    layer.scale(38,36)
    layer.globalAlpha=amount
    layer.globalCompositeOperation='source-atop'
    layer.fillStyle=shade
    layer.fillRect(-1,-1,2,2)
    layer.globalCompositeOperation='destination-out'
    layer.globalAlpha=amount*(who===scene.player?.14:.94)
    layer.fillStyle=edge
    layer.fillRect(-1,-1,2,2)
    layer.restore()
    if(who===scene.player){
      layer.save()
      if(s.flip){layer.translate(s.x*2,0);layer.scale(-1,1)}
      layer.globalCompositeOperation='source-atop'
      layer.globalAlpha=Math.min(1,amount*1.5)
      trace(layer,x,y-(who.level?.lift??0),stamp,who.level?.scale??1)
      layer.restore()
    }
  }
  return (s,view,stamp)=>{
    const tile=s.crop?cuts.get(s.slot):null
    const img=tile?.img??images[s.key]
    if(!img||s.key==='flowers')return
    let z=view.z*view.dpr
    if(!s.hiddenBy||scene.wide)return paint(c,s,img,z,tile?.bounds)
    const pad=2+Math.abs(s.ridge)
    const x=s.x-s.w*.5-pad,y=s.y-s.h-2,w=s.w+pad*2,h=s.h+4
    z=Math.min(z,(sheet.width-1)/w,(sheet.height-1)/h)
    layer.setTransform(z,0,0,z,-x*z,-y*z)
    layer.clearRect(x-1,y-1,w+2,h+2)
    paint(layer,s,img,z,tile?.bounds)
    if(s.hero)reveal(s,scene.player,s.hero,stamp)
    if(s.listener&&scene.speaker)reveal(s,scene.speaker,s.listener)
    c.drawImage(sheet,0,0,w*z,h*z,x,y,w,h)
  }
}
