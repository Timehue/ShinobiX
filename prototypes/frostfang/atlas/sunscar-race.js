import {RALLY_RIVALS} from '../../../shared/sunscar/rally-rivals.ts'
import {racePoint} from './sunscar-grounds.js'

const {PI,sin,cos,min,max}=Math
const clamp=n=>min(1,max(0,n))
const heatLength=26
export const finish=1.955
export const startLine=racePoint(finish,.5).x

// These are local exhibition heats. No entry, result, reward or race input
// ever goes through the Grand Prix service. Roster names come from the Rally.
export function exhibition(){
  const pack=['rokan','veil','orin'].map((id,i)=>{
    const {petName,petId}=RALLY_RIVALS.find(rival=>rival.id===id)
    return {name:petName,id:petId,i,lane:.115+i*.385,phase:i*.26,progress:0}
  })
  const order=[...pack],depth=[...pack]
  let elapsed=0,heat=0
  function advance(dt){
    elapsed+=dt
    if(elapsed>=heatLength){
      elapsed-=heatLength
      heat++
      for(const p of pack){p.progress=0;p.finished=0}
    }
    for(const p of pack){
      // Stagger the break and give each runner a different burst. Speed
      // eases into the stride, then coasts to a stop past the finish line.
      const i=p.i
      const t=max(0,elapsed-.55-i*.062)
      const duration=22.52+.36*sin(heat*3.7+i*2.07+.9)
      const u=clamp(t/duration)
      const surge=.027*sin(PI*u)*(sin(4.3*PI*u+2.18*i+heat*1.31)+.4*cos(PI*u*2+i))
      const distance=finish*u+surge
      const coast=clamp((t-duration)/1.06)
      const progress=distance+(2-finish)*(1-(1-coast)**2)
      p.running=progress>p.progress
      p.phase=(p.phase+max(0,progress-p.progress)*(37+i*3))%1
      p.progress=progress
      if(progress>=finish)p.finished=duration+i*.062
      // Reach the same staggered grid at both ends of a heat. The stagger
      // is gone before the first turn and never affects finish order.
      const grid=(i-1)*.021
      const stagger=grid*((1-clamp(u*8))**2+coast*coast*(3-2*coast))
      racePoint(progress+stagger,p.lane,p)
    }
    order.sort((a,b)=>a.finished&&b.finished?a.finished-b.finished:b.progress-a.progress)
    depth.sort((a,b)=>a.y-b.y)
  }
  advance(0)
  return {advance,pack,order,depth,get heat(){return heat+1}}
}
