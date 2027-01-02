// Touch does not commit a walk until release. A second finger can take
// over for a pinch without accidentally walking into a door or the gate.
export function steering(canvas,scene,{pick,tap,stop,overview,magnify,enabled,signal}){
  const contacts=new Map()
  let start,span=0,zoom=1,ignore=false,wheelTimer
  const gap=()=>{
    const [a,b]=contacts.values()
    return Math.max(16,Math.hypot(a.x-b.x,a.y-b.y))
  }
  function finish(){
    if(scene.pinching)magnify(scene.options.zoom)
    scene.pinching=false
    scene.stick=null
    contacts.clear()
    start=null
    ignore=false
  }
  function down(e){
    if(e.button!==0||!enabled())return
    e.preventDefault()
    canvas.focus({preventScroll:true})
    if(e.pointerType==='mouse')return tap(e)
    contacts.set(e.pointerId,{x:e.clientX,y:e.clientY})
    try{canvas.setPointerCapture(e.pointerId)}catch{ /* An interrupted tap can still cancel. */ }
    if(contacts.size===1&&!ignore){
      // Resolve a short tap against the original camera, even when
      // stopping a run or leaving a framed lookout on touch-down.
      start={x:e.clientX,y:e.clientY,selection:pick(e)}
      stop()
      return
    }
    if(contacts.size===2){
      overview(false)
      scene.pinching=true
      ignore=true
      span=gap()
      zoom=scene.options.zoom
    }
  }
  function move(e){
    const p=contacts.get(e.pointerId)
    if(!p||!enabled())return
    e.preventDefault()
    p.x=e.clientX;p.y=e.clientY
    if(scene.pinching&&contacts.size===2){
      magnify(zoom*gap()/span,false)
      return
    }
    if(ignore||!start)return
    const x=p.x-start.x,y=p.y-start.y,d=Math.hypot(x,y)
    if(!scene.stick){
      if(d<=10)return
      overview(false)
      scene.budget.input()
      const rect=canvas.getBoundingClientRect()
      scene.stick={x:start.x-rect.left,y:start.y-rect.top}
    }
    const stick=scene.stick
    stick.dx=d<7?0:x
    stick.dy=d<7?0:y
    stick.run=d>49
  }
  function up(e){
    if(!contacts.delete(e.pointerId))return
    const target=!ignore&&!scene.stick&&enabled()&&start?.selection
    if(contacts.size===0){
      finish()
      if(target)tap(e,target)
    }
  }
  function cancel(e){if(contacts.has(e.pointerId))finish()}
  canvas.addEventListener('pointerdown',down,{signal})
  canvas.addEventListener('pointermove',move,{signal})
  canvas.addEventListener('pointerup',up,{signal})
  canvas.addEventListener('pointercancel',cancel,{signal})
  canvas.addEventListener('lostpointercapture',cancel,{signal})
  canvas.addEventListener('wheel',e=>{
    if(!enabled()||e.ctrlKey||e.metaKey||canvas.getRootNode().activeElement!==canvas)return
    e.preventDefault()
    if(scene.wide)overview(false)
    const delta=e.deltaY*(e.deltaMode===1?18:e.deltaMode===2?180:1)
    magnify(scene.options.zoom*Math.exp(-Math.max(-160,Math.min(160,delta))*.0015),false)
    clearTimeout(wheelTimer)
    wheelTimer=setTimeout(()=>{magnify(scene.options.zoom);wheelTimer=0},220)
  },{passive:false,signal})
  signal.addEventListener('abort',()=>{
    if(wheelTimer){clearTimeout(wheelTimer);magnify(scene.options.zoom)}
    finish()
  },{once:true})
  return {finish}
}
