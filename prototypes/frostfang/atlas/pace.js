// Size the backing store independently of the CSS playfield and the walking
// clock. Slow frames cost particles first. A size change never moves the camera.
const density=[1,.78,.55,.32]
// A handful of late callbacks should not force the browser to discard a
// full-screen surface. The first tier changes only particle density.
const phone=[1.375,1.375,1.125,1]
const desktop=[1.75,1.75,1.25,1]
const budgets=[1900000,1900000,810000,590000]

export function frameBudget(session={}){
  let mode='auto',level=0,frames=0,slow=0,clean=0,hold=0,ceiling=0
  const failedUpgrade=[false,false,false]
  let trial=0,recovered=false
  // Each mount has an independent frame window. Keep only a few counters
  // and the last door time on the visitor's in-memory stop so normal menu
  // returns don't erase the timing of the very door they just used.
  const history=new Float32Array(180)
  let cursor=0,samples=0,duration=0,hitches=0
  let lastActive=0,response=0,pending=0
  function input(){if(!pending)pending=performance.now()}
  function paint(time,moving){
    if(pending){
      response=Math.max(0,performance.now()-pending)
      pending=0
    }
    if(!moving){lastActive=0;return}
    if(lastActive&&time>lastActive)record(time-lastActive)
    lastActive=time
  }
  function fault(){
    if(!recovered)session.recoveries=(session.recoveries??0)+1
    recovered=true
    level=3
    mode='light'
    pause()
  }
  function describe(gpu,reduced){
    const renderer=gpu?'GPU terrain':'Canvas'
    const quality=reduced?'Reduced motion':recovered?'Recovery mode':level===3?'Light':level?'Adaptive':'Detailed'
    const interval=samples>15?' · Walking '+Math.round(1000*samples/duration)+' FPS · '+hitches+' frames over 50 ms':''
    const input=response?' · Input '+Math.round(response)+' ms':''
    const room=session.roomTime==null?'':' · Last room '+Math.round(session.roomTime)+' ms'+
      (session.prepared?' (art ready)':'')
    const graphics=session.recoveries?' · Graphics recoveries '+session.recoveries:''
    const rooms=session.delays?' · Slow rooms '+session.delays:''
    const faults=session.missing?' · Room fallbacks '+session.missing:''
    return renderer+' · '+quality+interval+input+room+graphics+rooms+faults
  }
  function entered(ms,prepared){
    session.roomTime=Math.max(0,ms)
    session.prepared=prepared
  }
  function roomIssue(missing){
    const field=missing?'missing':'delays'
    session[field]=(session[field]??0)+1
  }
  function pause(){
    frames=slow=clean=0
    lastActive=pending=0
    hold=4
  }
  function configure(value){
    mode=recovered?'light':value==='rich'||value==='light'?value:'auto'
    level=mode==='light'?3:0
    ceiling=trial=0
    failedUpgrade.fill(false)
    pause()
  }
  function record(ms){
    const replaced=history[cursor]
    history[cursor]=ms
    duration+=history[cursor]-replaced
    hitches+=Number(history[cursor]>50)-Number(replaced>50)
    cursor=(cursor+1)%history.length
    samples=Math.min(samples+1,history.length)
  }
  function sample(ms){
    if(ms<1)return
    if(hold>0){hold--;return}
    if(mode==='light')return
    if(mode==='rich'){
      if(samples>=24&&hitches>=12){mode='auto';level=2;pause()}
      return
    }
    if(trial)trial--
    if(ms>23)slow++
    frames++
    // Long gaps only count once. Several in a row need a quick response,
    // even on a busy machine that rarely completes 42 frames in one second.
    if(level<3&&(slow>=6||(frames===42&&slow>=4))){
      // Reallocating a canvas to test the same unsustainable size every
      // few seconds causes a visible drop in the middle of a walk.
      if(trial)failedUpgrade[level]=true
      trial=0
      ceiling=Math.max(ceiling,level)
      level=Math.min(3,level+(frames<=12?2:1))
      pause()
      return
    }
    if(frames<42)return
    if(slow===0&&level>0){
      // Retry a previously overloaded level only after sustained headroom.
      const wait=failedUpgrade[level-1]?60:level<=ceiling?30:9
      if(++clean>=wait){
        level--
        failedUpgrade[level]=false
        trial=210
        pause()
      }
    }else clean=0
    frames=slow=0
  }
  function scale(width,height,ratio,inside=false){
    const area=Math.max(1,width*height)
    if(mode==='rich')return Math.min(ratio,inside?2.5:2,Math.sqrt(3200000/area))
    const compact=Math.min(width,height)<=560
    const cap=(compact?phone:desktop)[level]
    // A wide software-rendered street can miss every third refresh even
    // after the particle reduction. Limit only the final desktop tier.
    // Phones, interiors and an explicit Detailed choice keep their caps.
    let pixels=!inside&&!compact&&level===3&&mode==='auto'?426000:budgets[level]
    if(!inside&&level<2){
      // Most of the cost of a moving street is raster work after the
      // callback. Keep headroom on dense displays from the first step.
      // Small phones keep their full cap. Larger ones retain at least
      // 1.25 pixels per CSS pixel before sustained pressure steps in.
      const street=compact?Math.max(480000,area*1.25**2):1300000
      pixels=Math.min(pixels,street)
    }
    const fit=Math.sqrt(pixels/area)
    return Math.min(ratio,Math.max(.75,Math.min(fit,cap+(inside ? .25 : 0))))
  }
  return {sample,pause,configure,scale,paint,input,entered,roomIssue,describe,fault,get density(){return density[level]},get light(){return level>=2}}
}
