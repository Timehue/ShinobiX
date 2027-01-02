import {north,south,plaza,highCourt,walks} from './snow-banks.mjs'
import {spans,middle} from './frost-bridges.js'
import {pavement,repeat,smooth} from './pavement.mjs'

// Keep the cold blue shade of the snow even at the warmest cobbles.
const shadow=[26,19,41]
const fire=[251,151,57]
const ice=[166,175,204]

function bankAt(points,x){
  for(let i=1;i<points.length;i++){
    const [a,b]=points[i-1],[c,d]=points[i]
    if(x<=c)return b+(d-b)*Math.max(0,(x-a)/(c-a))
  }
  return points.at(-1)[1]
}

export async function winterPaving(here,path,layout,fixtures){
  // Match the harbor and capital. The 2x snow layer alone held 24 MiB
  // in a frame, forcing a mid-stride flush when both banks were visible.
  const {area,material,mix,pool,ribbon,sample,sprite,webp}=await pavement(here,path,1.75)
  const stone=await material('snowStone')

  // Run paving out past both abutments, with a broad, flush cross street
  // before the rails. Narrow raised verges stop short of those openings.
  function pave(i,x,y,amount){
    if(amount<=0)return
    const u=repeat(x*3.45+1.37*Math.sin(y*.09)+3*Math.sin(x*.08),526.5)
    const v=repeat(y*3.73+Math.sin(x*.078)*1.7+.64*Math.sin(y*.53),253)
    const tint=.81+.053*Math.sin(x*.046+y*.035)+.023*Math.cos(x*.108-y*.062)
    sample(i,stone,43+u,366+v,amount,tint)
    mix(i,61,78,131,.12*amount)
  }
  for(const [r,line] of walks){
    ribbon(line,r+6,(i,x,y,t,v,length)=>{
      const d=Math.abs(v)
      const edge=r+1.2*Math.sin(t*.28)+.9*Math.cos(v+t*.33)
      const fade=smooth((edge+5-d)/9)*smooth(Math.min(t,length-t)/18)
      pave(i,x,y,.79*fade)
      // The edge is worn flush, with drifted snow in its joints.
      if(d>r-4)mix(i,...ice,.3*fade)
    })
  }
  for(const span of spans){
    const main=span.key==='lanternBridge'
    for(const [y,r,reach] of main?[[501,126,55],[684,114,43]]:[[523,56,34],[661,55,34]]){
      const center=middle(span,y)
      area(center-r,y-reach,center+r,y+reach,(i,x,v)=>{
        const d=Math.abs(x-center)/r,dy=Math.abs(v-y)/reach
        const edge=main&&y===501?1:1-.17*dy
        if(!main&&((v>528&&v<650)&&d>.55))return
        if(main&&v>521&&v<664&&d>.56)return
        pave(i,x,v,smooth((edge-d)*3.6)*smooth((1-dy)*3))
      })
    }
  }
  // Continue the main cross streets under the foot of the stairs and
  // through the crossroads by the gate. Let drifted snow break the edges.
  for(const [v,r,height] of [[333,186,16],[813,167,19]]){
    area(760-r,v-height,760+r,v+height,(i,x,y)=>{
      const a=smooth((r-Math.abs(x-760))/56)*smooth((height-Math.abs(y-v))/9)
      pave(i,x,y,a*.76)
    })
  }
  area(620,320,900,490,(i,x,y)=>{
    const r=y>435?135-(y-435)*2:y>368?120+(y-368)*.25:120
    const a=smooth((r-Math.abs(x-761))/11)*smooth((y-320)/33)*smooth((490-y)/29)
    pave(i,x,y,a*.61)
  })
  area(685,681,838,1024,(i,x,y)=>{
    const d=Math.abs(x-761)
    const r=y<706?78-(y-681):Math.min(82,52+Math.max(0,42-Math.abs(y-813)))
    pave(i,x,y,.74*smooth((r-d)/12)*smooth((1024-y)/52))
  })

  // Lay one narrow apron at each actual doorway, blending the corner
  // stones into packed snow. No steps or crossbars in the walking lane.
  function apron(x,y,w,street,goal=x){
    const run=street-y
    if(run>26){
      const end=[goal,street]
      ribbon([[x,y],[x+.19*(goal-x),y+run*.35],end],23,(i,u,v,t,d,length)=>{
        const r=16+Math.cos(t*.17)*2+Math.sin(u+v)
        const weight=smooth((r+4-Math.abs(d))/12)
        pave(i,u,v,weight*.75)
        mix(i,...ice,weight*.22*smooth((length-t)/17))
      })
    }
    area(x-w,y-8,x+w,y+26,(i,u,v)=>{
      const t=(v-y+8)/34,edge=1-Math.abs(u-x)/w
      const fade=smooth((edge-.23*t+.06*Math.sin(u*.3+v*.45))/.34)*smooth((1-t)*1.8)*smooth(t*6)
      pave(i,u,v,.82*fade)
      mix(i,...ice,.26*fade)
    })
    pool(x,y+1,w*1.14,9,shadow,.66)
  }
  for(const args of [[399,269,54,323],[566,254,42,329,552],[759,270,69,294],[945,265,47,324,969],
    [1090,277,42,323],[1327,228,44,329,1150],[387,465,48,521,376],[550,475,53,513,560],
    [952,471,59,515,973],[1107,466,44,527,1093],[174,789,45,820,240],[370,780,58,836],
    [554,769,51,805],[932,764,55,804],[1130,777,51,831]])apron(...args)

  function wall(line,depth,shade){
    const projected=h=>line.map(([x,y])=>[x,y+h])
    ribbon(projected(3),18,(i,x,y,t,d)=>{
      mix(i,...shadow,.65*smooth((18-Math.abs(d))/17))
    },1.5)
    // Draw exposed courses from the footing upwards. A side wall seen
    // end-on exposes only a cap. Stone spacing follows the arc length.
    for(let h=depth;h>0;h-=.8){
      ribbon(projected(h),6.6,(i,x,y,t,d)=>{
        sample(i,stone,69+repeat(3.56*t+line[0][0],478),270+41*h/depth,
          smooth((6.6-Math.abs(d))*1.4),shade*(1-.16*h/depth))
      },1.52)
    }
    ribbon(line,6.65,(i,x,y,t,d)=>{
      sample(i,stone,69+repeat(3.56*t+line[0][0],478),242+(d+6.65)*2.1,
        smooth((6.65-Math.abs(d))*1.3),shade)
    },1.52)
  }

  // Both ends of each light's masonry follow the slope of its own quay.
  // The metal stays plumb. No part of a mounting stone sits on the road.
  function socket(line,x,y,kind){
    pool(x,y-4,34,20,fire,.42)
    pool(x,y+9,24,9,shadow,.71)
    area(x-38,y-39,x+38,y+24,(i,u,v)=>{
      const dx=u-x
      const d=bankAt(line,u)-y
      const dy=v-y-d*smooth((Math.abs(dx)-8)/18)
      const fade=smooth((38-Math.abs(dx))/12)
      const ty=117+dy*3.85
      if(ty>178||ty<27)return
      sample(i,stone,(kind===1?157:470)+dx*3.75,ty,fade,.93)
    })
    pool(x,y-7,21,17,fire,.19)
  }

  for(const line of plaza)wall(line,7,.98)
  for(const line of highCourt)wall(line,20,.97)
  for(const bank of [north,south])for(const line of bank){
    wall(line,bank===north?13:8,.92)
    for(const [x,y,kind] of line)if(kind)socket(line,x,y,kind)
  }
  pool(760,331,105,14,shadow,.71)
  for(const x of [704,817])pool(x,313,37,36,fire,.38)
  await sprite('snowStair',760.5,272,151,64,0,.89)
  // High and low threshold stones carry the wall into the gate piers.
  for(const x of [610,706,814,910]){
    pool(x,1001,64,13,shadow,.82)
    pool(x,1006,55,15,ice,.32)
  }

  for(const span of spans){
    const {key,x,y,w,h,dx,from,to}=span
    const main=key==='lanternBridge'
    for(const side of [-1,1]){
      const start=middle(span,from)+side*(main?52:26),end=middle(span,to)+side*(main?68:30)
      pool(start,from-3,main?23:14,12,shadow,.83)
      pool(end,to+(main?11:0),main?28:14,13,shadow,.82)
      if(main){
        pool(start+side*9,from-1,37,22,fire,.34)
        pool(end+side*11,to+11,42,28,fire,.37)
      }
    }
    // One shallow course extends from beneath the near sill into the road.
    const v=main?682:663
    const r=main?64:28,u=middle(span,v)
    pool(u,v+5,r*1.28,8,shadow,.8)
    area(u-r,v-4,u+r,v+5,(i,a,b)=>{
      const edge=smooth((r-Math.abs(u-a))*.64)
      sample(i,stone,281+(a-u)*3.5,242+(b-v+4)*4,edge,.8)
    })
    await sprite(key,x,y,w,h,dx,.93)
  }
  for(const [x,y,w] of [[547,1003,39],[972,1006,46],[577,332,28],[944,332,26],
    [616,440,26],[903,441,25],[696,777,19],[822,754,20]]){
    const h=w*.65
    pool(x,y,w*.65,6,shadow,.48)
    await sprite('winterGrass',x,y-h,w,h,0,.95)
  }
  return webp(89,layout,fixtures)
}
