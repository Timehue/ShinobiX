// Size the backing store independently of the CSS playfield and the walking
// clock. Slow frames cost particles first. A size change never moves the camera.
const density=[1,.78,.55,.32]
// A handful of late callbacks should not force the browser to discard a
// full-screen surface. The first tier changes only particle density.
const phone=[1.375,1.375,1.125,1]
const desktop=[1.75,1.75,1.25,1]
const budgets=[1900000,1900000,810000,590000]

export function frameBudget(){
  let mode='auto',level=0,frames=0,slow=0,clean=0,hold=0,ceiling=0
  const failedUpgrade=[false,false,false]
  let trial=0
  function pause(){
    frames=slow=clean=0
    hold=4
  }
  function configure(value){
    mode=value==='rich'||value==='light'?value:'auto'
    level=mode==='light'?3:0
    ceiling=trial=0
    failedUpgrade.fill(false)
    pause()
  }
  function sample(ms){
    if(mode!=='auto'||ms<1)return
    if(hold>0){hold--;return}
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
    if(mode==='rich')return Math.min(ratio,inside?2.5:2)
    const area=Math.max(1,width*height)
    const compact=Math.min(width,height)<=560
    const cap=(compact?phone:desktop)[level]
    let pixels=budgets[level]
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
  return {sample,pause,configure,scale,get density(){return density[level]},get light(){return level>=2}}
}
