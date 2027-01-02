import {pavement,smooth} from './pavement.mjs'
import {startLine} from './sunscar-grounds.js'

// Anchor the chalk to the same line that decides the exhibition. Grain
// and scuffs are painted into the sand once, below every paw and shadow.
function finishMark({area,mix}){
  area(startLine-13,179,startLine+13,249,(i,x,y)=>{
    const grit=Math.sin(x*90.64+y*48.72)*2039
    const n=grit-Math.floor(grit)
    const t=(y-180)/67
    const v=10*t+(n-.5)*.063
    const u=(x-startLine)*1.5/(8.65+t)+1.5+.058*(n-.5)
    const edge=Math.min(v,10-v,u*1.4,(3-u)*1.4)
    const wear=.73+.19*n+.079*Math.sin(x*.61+y*5.6)
    const ink=(Math.floor(v)+Math.floor(u))%2
    if(edge>=0){
      const a=wear*smooth(edge*3.5)*smooth((1-t)*32)
      if(ink)mix(i,99,48,21,a*.86)
      else mix(i,255,236,190,a)
    }else if(edge>-.34&&v>0&&v<10)mix(i,255,235,177,wear*smooth((.34+edge)*5))
  })
}

export async function festivalPaving(here,file,map,town){
  const paint=await pavement(here,file,1.5)
  const {area,material,pool,uv,webp}=paint
  const [terrace,water]=await Promise.all([material('raceBalcony'),material('sunwell')])
  // Keep the outer wall on the existing straight and the two braziers
  // either side of the gap. The perimeter palms hide the ends of the arc.
  area(584,222,956,494,(i,x,y)=>{
    const d=Math.abs(x-770)
    const margin=y<390?183:179-57*smooth((y-390)/55)
    const a=smooth((margin-d)/22)*smooth((y-224)/12)*smooth((485-y)/24)
    uv(i,terrace,(x-584)/372,(y-222)/272,a,.957)
  })
  // Put the bowl and the reflected light on the same cobblestones as the
  // flanking lamp piers. The narrow side lanes stay clear of the points.
  area(658,489,897,666,(i,x,y)=>{
    const d=Math.abs(x-778)
    const margin=74+24*smooth((y-541)/35)-17*smooth((y-603)/41)
    const a=smooth((margin-d)/14)*smooth((y-489)/27)*smooth((666-y)/17)
    uv(i,water,((x-778)/.875+161)/321,(y-442)/259,a,.969)
  })
  finishMark(paint)
  // Ground the stalls in the paving. Roof tiles are projected separately.
  for(const [x,y,w,d] of [[482,521,74,21],[1215,511,120,24],[309,819,82,14],
    [1233,818,105,18],[769,457,76,13],[734,947,93,47]]){
    pool(x,y-3,w,d,[255,157,53],.18)
    for(const sign of [-1,1])pool(x+w*.92*sign,y,w*.41,d*.92,[40,9,16],.44)
  }
  for(const [x,y,r,h] of town.posts){
    pool(x,y,r*2.3+4,7,[38,10,22],.59)
    pool(x-h*.11,y+3,h*.22,r*.8+3,[61,17,23],.38)
  }
  return webp(86)
}
