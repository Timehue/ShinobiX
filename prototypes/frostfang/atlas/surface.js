import {harborStairs,ropeBridge} from './stormveil.js'
import {creek,orchardBridge} from './ashen-leaf.js'
import {crossings} from './moonshadow.js'
import {banks} from './layout.js'
import {bridgeAt} from './frost-bridges.js'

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
    const stairs=x>711&&x<809&&y>=278&&y<336
    if(crossing&&y>crossing.from&&y<crossing.to){
      bridge=rise(2*(y-crossing.from)/(crossing.to-crossing.from)-1)
      surface='wood'
      height=bridge*(crossing.key==='cedarBridge'?5:8)
    }else if(stairs){
      step=(336-y)/8.3
      height=smooth(step/7)*14
    }else{
      height=14*smooth((339-y)/62)
      const square=y>318&&y<490&&Math.abs(x-760)<(131-(y-318)*.2)
      if(Math.abs(x-760)>(y>690?45:48)&&!square&&Math.abs(y-518)>9&&Math.abs(y-681)>10&&
        Math.abs(y-345)>10&&Math.abs(y-821)>13)surface='snow'
      if(within(x,y,1349,516,40,5))surface='water'
    }
  }else if(map.key==='stormveil'){
    const stairs=harborStairs(x,y)
    if(stairs===2){
      step=(369-y)/9
      height=23+32*smooth((369-y)/141)
    }else if(stairs===1){
      step=(x<470?649-y:724-y)/10
      height=23*smooth(step/(x<470?17:16))
    }else{
      height=y<278?55:y<597?23:0
      if(ropeBridge(x,y)){
        bridge=rise((x-357)/104)
        height=(y<400?23+32*smooth((x-247)/228):23)-bridge*3
        surface='wood'
      }else if(within(x,y,1100,471,70,32))surface='sand'
      else if(x<304||y>700||y>620&&x<405)surface='wood'
      else for(const [u,v,w,h] of puddles)if(within(x,y,u,v,w,h)){surface='water';break}
    }
  }else if(map.key==='ashen-leaf'){
    const [stream,r]=banks(creek,x)
    const dy=y-stream
    if(orchardBridge(x,y)&&Math.abs(dy)<r+12){
      bridge=rise(dy/(r+12))
      height=6*bridge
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
    for(const [u,v,r] of crossings)if(Math.abs(x-u)<r+78&&Math.abs(y-v)<21){
      bridge=rise((x-u)/r)
      height=9*bridge;surface='wood'
      break
    }
    if(y<289)height+=6*smooth((290-y)/68)
    if(y>741&&y<814&&x<344)surface='grass'
  }else{
    height=34*smooth((493-y)/84)
    if(y>=404&&y<492&&Math.abs(x-701)<166)step=(492-y)/8
    else if(y>=596&&y<614&&Math.abs(x-701)<129)step=(614-y)/6
    height+=6*smooth((614-y)/18)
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
