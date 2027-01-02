import {harborStairs,ropeBridge} from './stormveil.js'
import {creek,orchardBridge} from './ashen-leaf.js'
import {crossings,deckY} from './moonshadow.js'
import {banks} from './layout.js'
import {paved} from './snow-banks.mjs'
import {bridgeAt,courtWidth} from './frost-bridges.js'

export const puddles=[
  [742,782,40,12],[893,737,28,9],[542,778,31,10],[833,552,43,9],
  [992,490,35,12],[1205,534,29,8],[1220,392,34,13],[652,389,24,8],
  [211,370,29,10],[629,222,35,8],[1057,237,36,9],[787,682,38,8]
]
const smooth=x=>x<0?0:x>1?1:x*x*(3-2*x)
const rise=x=>Math.max(0,1-x*x)
const within=(x,y,u,v,rx,ry)=>((x-u)/rx)**2+((y-v)/ry)**2<=1

// The terrain painting already supplies most of the perspective rise.
// Height drives perspective, cast length, gait and camera. Only the small
// change between treads is added to the projection of both boot and shadow.
export function groundAt(map,p,out={}){
  const x=p.x/map.scale,y=p.y/map.scale
  let height=0,surface='stone',lift=0,step=0,bridge=0
  if(map.key==='frostfang'){
    const crossing=bridgeAt(x,y)
    const stairs=y>=290&&y<335&&Math.abs(x-760.5)<courtWidth(y)
    if(crossing&&y>crossing.from&&y<crossing.to){
      bridge=rise(2*(y-crossing.from)/(crossing.to-crossing.from)-1)
      surface='wood'
      height=bridge*(crossing.key==='cedarBridge'?5:8)
    }else if(stairs){
      step=(335-y)/9
      height=smooth(step/5)*14
    }else{
      height=14*smooth((335-y)/45)
      if(!paved(x,y)&&!crossing)surface='snow'
      if(within(x,y,1349,516,40,5))surface='water'
    }
  }else if(map.key==='stormveil'){
    const stairs=harborStairs(x,y)
    if(stairs){
      const {bottom,top,count,high}=stairs
      step=count*(bottom-y)/(bottom-top)
      height=(high?23:0)+(high?32:23)*smooth(step/count)
    }else{
      height=y<278?55:y<597?23:0
      const span=ropeBridge(x,y)
      if(span){
        const f=(x-span.left)/(span.right-span.left)
        bridge=rise(2*f-1)
        height=23+(y<400?32*smooth(f):0)-bridge*3
        surface='wood'
      }else if(within(x,y,1100,471,70,32))surface='sand'
      else if(x<304||y>700||y>620&&x<405)surface='wood'
      else for(const [u,v,w,h] of puddles)if(within(x,y,u,v,w,h)){surface='water';break}
    }
  }else if(map.key==='ashen-leaf'){
    const [stream,r]=banks(creek,x)
    const dy=y-stream
    const crossing=orchardBridge(x,y)
    if(crossing){
      bridge=rise(2*(y-crossing.from)/(crossing.to-crossing.from)-1)
      height=2*bridge
      surface='wood'
    }else if(Math.abs(dy)<r+10)surface='mud'
    else{
      const road=y>755?742+20*Math.sin((y-806)*.018):y>490?
        677+63*Math.cos((y-498)*.025):604+156*Math.cos((y-422)*.016)
      const lane=Math.abs(x-road)<(y>540?34:31)||Math.abs(y-(637+23*Math.cos(x*.012)))<18||
        Math.abs(y-(328+29*Math.sin(x*.015)))<17||Math.abs(x-(1230+69*Math.sin(y*.019)))<19
      if(!lane)surface='grass'
    }
    height+=9*smooth((390-y)/96)
  }else if(map.key==='moonshadow'){
    for(const span of crossings)if(Math.abs(x-span.x)<span.r&&Math.abs(y-deckY(span,x))<span.half){
      bridge=rise((x-span.x)/span.r)
      height=9*bridge;surface='wood'
      break
    }
    if(y<289)height+=6*smooth((290-y)/68)
    if(y>741&&y<814&&x<344)surface='grass'
  }else{
    // Treads follow concentric arcs. The gold inlay in Lion Court is level.
    const dx=Math.min(166,Math.abs(x-701))
    const progress=(492-.00069*dx*dx-y)/(72+.00012*dx*dx)
    height=34*smooth(progress)
    if(progress>0&&progress<1&&dx<166)step=10*progress
  }
  if(step){
    surface='stairs'
    const f=step-Math.floor(step)
    lift=(smooth((f-.25)*2)-f)*3
  }
  out.height=height
  out.lift=lift+bridge*1.15
  out.bridge=bridge
  out.surface=surface
  out.scale=1+height*.00095
  out.step=step
  return out
}
