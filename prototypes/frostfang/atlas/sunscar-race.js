import {RALLY_RIVALS} from '../../../shared/sunscar/rally-rivals.ts'
import {racePoint} from './sunscar-grounds.js'

const {PI,sin,cos,min,max,floor}=Math
const clamp=n=>min(1,max(0,n))
const heatLength=26
export const finish=1.955
export const startLine=racePoint(finish,.5).x

// Size, forward offset to the grounded pivot and stride in sheet units.
// Rook and Saffron plant each paw for .22 of a stride. Ribbon propels
// herself with a travelling wave through the length of her spine.
const gait=[[60,.0838,1.0432],[68,.1082,.82],[58,.1304,.89415]]
const ready=.5625

function runner(id,i){
  const {petName,petId}=RALLY_RIVALS.find(rival=>rival.id===id)
  const lane=.115+i*.385,grid=(i-1)*.021
  const start=racePoint(grid,lane)
  const course=racePoint(grid+2,lane).travel-start.travel
  const [size,pivot,reach]=gait[i]
  // A whole number of strides brings the grounded rear foot back under
  // the hip at the stop, ready for the transition back to standing.
  const stride=course/Math.round(course/(size*reach))
  return {...start,name:petName,id:petId,i,lane,grid,size,pivot,stride,origin:start.travel,
    cycle:ready,phase:ready,progress:0,kicks:Array.from({length:4},()=>({age:1}))}
}

function strideTo(p,progress,dt){
  const prev=p.cycle,x=p.x,y=p.y
  racePoint(progress,p.lane,p)
  p.cycle=ready+(p.travel-p.origin)/p.stride
  p.phase=p.cycle-floor(p.cycle)
  // A scuff stays on the sand where the foot pushed off. Interpolate the
  // contact within this update so a slow frame does not carry it forward.
  for(const mark of p.kicks)mark.age+=dt
  const beat=floor((p.cycle-.22)*2)
  const at=beat*.5+.22
  if(at<=prev)return
  const part=(at-prev)/(p.cycle-prev)
  const mark=p.kicks[beat%p.kicks.length]
  const side=p.i===1?(beat%2?10:-10):2.8
  const back=p.i===1?17:beat%2?p.stride*.246:0
  mark.dx=cos(p.heading)
  mark.dy=sin(p.heading)
  mark.x=x+part*(p.x-x)-back*mark.dx+side*mark.dy
  mark.y=y+part*(p.y-y)-.36*(back*mark.dy+side*mark.dx)
  mark.age=dt*(1-part)
  mark.power=p.i===1?.52:beat%2?1:.56
}

// These are local exhibition heats. No entry, result, reward or race input
// ever goes through the Grand Prix service. Roster names come from the Rally.
export function exhibition(){
  const pack=['rokan','veil','orin'].map(runner)
  const order=[...pack],depth=[...pack]
  let elapsed=0,heat=0
  function advance(dt){
    elapsed+=dt
    if(elapsed>=heatLength){
      heat+=floor(elapsed/heatLength)
      elapsed%=heatLength
      for(const p of pack){
        p.progress=p.finished=0
        p.cycle=ready
        for(const mark of p.kicks)mark.age=1
      }
    }
    for(const p of pack){
      const i=p.i
      const t=elapsed-.55-i*.062
      const duration=22.52+.36*sin(heat*3.7+i*2.07+.9)
      const drive=t<.26?max(0,t)**2/.52:t-.13
      const u=clamp(drive/(duration-.13))
      const surge=.027*sin(PI*u)*(sin(4.3*PI*u+2.18*i+heat*1.31)+.4*cos(PI*u*2+i))
      const distance=finish*u+surge
      // Brake across the actual distance left in this lane. Reapplying
      // the starting offset separately can pull the inside runner back.
      const braking=1.06*(2+p.grid-finish)/(2-finish)
      const coast=clamp((t-duration)/braking)
      const roll=1-(1-coast)**2
      const progress=distance+(2-finish)*roll
      p.running=t>=0&&coast<1
      p.windup=clamp(1+(t<0?t:duration+braking-t)/.27)
      p.progress=progress
      if(progress>=finish)p.finished=duration+i*.062
      // Reach the same staggered grid at both ends of a heat. The stagger
      // is gone before the first turn and never affects finish order.
      const stagger=p.grid*((1-clamp(u*8))**2+roll)
      strideTo(p,progress+stagger,dt)
    }
    order.sort((a,b)=>a.finished&&b.finished?a.finished-b.finished:b.progress-a.progress)
    depth.sort((a,b)=>a.y-b.y)
  }
  advance(0)
  return {advance,pack,order,depth,get heat(){return heat+1}}
}
