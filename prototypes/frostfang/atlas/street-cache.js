// A service can briefly replace the village screen. Hand a single street's
// public drawings to its next mount, without keeping the renderer, a room,
// an equipped model, a controller or any character state alive.
let pending
function release(image){
  image.close?.()
  for(const frame of image.frames??[])frame?.close()
}
function pixels(image){
  if(!image.frames)return (image.naturalWidth||image.width)*(image.naturalHeight||image.height)
  let n=0
  for(const frame of image.frames)if(frame)n+=frame.width*frame.height
  return n
}
function discard(){
  if(!pending)return
  clearTimeout(pending.timeout)
  document.removeEventListener('visibilitychange',discard)
  window.removeEventListener('pagehide',discard)
  for(const image of Object.values(pending.images))release(image)
  pending=undefined
}
function take(url){
  if(!pending)return
  const hit=url===pending.url?pending:null
  // Ownership passes to exactly one scene. Never close an adopted bitmap.
  const images=hit?.images
  if(hit)hit.images={}
  discard()
  if(hit)return {images,base:hit.base}
}
function store(url,base,images){
  discard()
  const saved={}
  // Estimate decoded RGBA bytes, prioritizing the terrain and cut-outs.
  // A menu visit must not leave multiple full-resolution villages in RAM.
  let remaining=32*1024*1024
  const ids=Object.keys(images).sort((a,b)=>priority(b)-priority(a))
  function priority(id){return id==='terrain'?3:images[id].close?2:images[id].frames?1:0}
  for(const id of ids){
    const image=images[id]
    const bytes=4*pixels(image)
    if(bytes>0&&bytes<=remaining){
      saved[id]=image
      remaining-=bytes
    }else release(image)
  }
  pending={url,base,images:saved,timeout:setTimeout(discard,20000)}
  document.addEventListener('visibilitychange',discard)
  window.addEventListener('pagehide',discard)
}

export async function streetSource(url,signal,lite){
  signal.throwIfAborted()
  const previous=take(url)
  let base=previous?.base
  if(!base){
    const response=await fetch(url,{signal})
    if(!response.ok)throw Error('Missing village art')
    base=await response.json()
    signal.throwIfAborted()
  }
  let budget
  const images=previous?.images??{}
  signal.addEventListener('abort',()=>{
    if(images.player)release(images.player)
    delete images.player
    delete images.equipped
    if(budget&&!budget.light&&base.town.depth&&!lite&&!document.hidden&&(navigator.deviceMemory??6)>4)
      store(url,base,images)
    else for(const image of Object.values(images))release(image)
  },{once:true})
  // The model supplied by the app can replace the banks on this copy.
  return {assets:{...base},images,keepForReturn(value){budget=value}}
}
