// Only feet collide. Roofs can hide someone on the far side of a wall.
import {outsideGate} from './village.js'

const step = 4
export const distance = (a,b) => Math.hypot(a.x-b.x, a.y-b.y)

// Collision steps stay shorter than half a cell, even on a slow frame.
// Return the true length travelled so a slide against a wall animates correctly.
export function stride(actor,nav,dx,dy,length,travel) {
  if(!length || !travel)return 0
  const n=Math.ceil(travel/1.8)
  const sx=dx/length*travel/n,sy=dy/length*travel/n
  const startX=actor.x,startY=actor.y
  actor.face=(Math.round(Math.atan2(dx,dy)*4/Math.PI)+8)%8
  for(let i=0;i<n;i++){
    const x=actor.x+sx,y=actor.y+sy
    if(nav.open(x,y)){actor.x=x;actor.y=y}
    else if(nav.open(x,actor.y)) actor.x=x
    else if(nav.open(actor.x,y)) actor.y=y
  }
  return Math.hypot(actor.x-startX,actor.y-startY)
}

const endpoints=(a,b)=>[a.x,a.y,b.x,b.y].join(',')

export function navigation(things, layout, baked) {
  const outside=!layout
  const cols = Math.ceil((layout?.width ?? 1560)/step)
  const size = cols * Math.ceil((layout?.height ?? 1560)/step)
  const vec = [-1, 1, -cols, cols, -cols-1, -cols+1, cols-1, cols+1]
  const index = (x,y) => Math.round(y/step)*cols + Math.round(x/step)
  const point = i => ({x:i%cols*step, y:Math.floor(i/cols)*step})
  const mask = new Uint8Array(size)
  if(baked){
    if(size!==baked.size||cols!==baked.cols)throw Error('Rebuild the walking map')
    let cursor=0
    for(let j=0;j<baked.runs.length;j+=2){
      const start=cursor+baked.runs[j]
      cursor=start+baked.runs[j+1]
      mask.fill(1,start,cursor)
    }
  }else{
    for(let i=0;i<size;i++){
      const {x,y} = point(i)
      if(outside) {
        mask[i] = x>=380 && x<=1120 && y>=737 && y<=1148 &&
          (x<551 || x>984 || y>=952 || (y>=903 && Math.abs(x-outsideGate.x)<=14))
      } else {
        mask[i] = layout.inside(x,y)
      }
    }
    if(!outside) for(const s of things) {
      if(s.arch) continue
      const r = s.tree ? 8 : s.w*.435+4
      const depth = s.tree ? 7 : Math.min(s.h*.47,84)
      for(let y=Math.floor((s.y-depth)/step);y<=(s.y+4)/step;y++)
        for(let x=Math.ceil((s.x-r)/step);x<=(s.x+r)/step;x++) mask[y*cols+x]=0
    }
  }
  function open(x,y) {
    return !!mask[index(x,y)]
  }
  // Visit every grid cell touched by the segment. Sampling every few
  // pixels can miss a rail where a diagonal just grazes its corner.
  function clear(a,b){
    let x=Math.round(a.x/step),y=Math.round(a.y/step)
    const tx=Math.round(b.x/step),ty=Math.round(b.y/step)
    const dx=b.x-a.x,dy=b.y-a.y
    const sx=Math.sign(dx),sy=Math.sign(dy)
    const jumpX=dx===0?Infinity:step/Math.abs(dx)
    const jumpY=dy===0?Infinity:step/Math.abs(dy)
    let nextX=dx===0?Infinity:((x+sx*.5)*step-a.x)/dx
    let nextY=dy===0?Infinity:((y+sy*.5)*step-a.y)/dy
    while(x!==tx || y!==ty) {
      if(y===ty || x!==tx && nextX<nextY-1e-10) {
        x+=sx
        nextX+=jumpX
      } else if(x===tx || nextY<nextX-1e-10) {
        y+=sy
        nextY+=jumpY
      } else {
        if(!mask[y*cols+x+sx] || !mask[(y+sy)*cols+x])return false
        x+=sx;y+=sy
        nextX+=jumpX;nextY+=jumpY
      }
      if(!mask[y*cols+x])return false
    }
    return !!mask[y*cols+x]
  }

  // Flood the walkable cells from the player. Even a tap on a blocked footstep
  // resolves to the closest reachable spot. String pulling removes grid stair steps.
  // The map and grid never change during a walk. Reuse the queue and clear
  // just the cells touched on the previous search, including early exits.
  let via,work,used=0
  function route(from,to) {
    if(clear(from,to)) return [to]
    const known=baked?.routes?.[endpoints(from,to)]
    // Tours attach their own landmark to the last point of a leg.
    if(known)return known.map(([x,y])=>({x,y}))
    const start=index(from.x,from.y)
    via??=new Int32Array(size)
    work??=new Int32Array(size)
    for(let j=0;j<used;j++)via[work[j]]=0
    via[start]=-1
    work[0]=start
    let best=start, bestD=Infinity, end=1
    for(let n=0;n<end;n++) {
      const i=work[n]
      const dx=i%cols*step-to.x,dy=Math.floor(i/cols)*step-to.y
      const d=dx*dx+dy*dy
      if(d<bestD) { best=i; bestD=d }
      if(bestD<=step*step/2) break
      for(let j=0;j<vec.length;j++) {
        const offset=vec[j],next=i+offset
        if(!mask[next] || via[next]) continue
        if(j>=4) {
          const side=offset-Math.sign(offset)*cols
          if(!mask[i+side] || !mask[next-side]) continue
        }
        work[end++]=next
        via[next]=i
      }
    }
    used=end
    const reversed=[]
    for(let i=best;i!==start;i=via[i]) reversed.push(point(i))
    const path=[]
    let a=from
    for(let i=reversed.length-1;i>=0;) {
      let j=0
      while(j<i && !clear(a,reversed[j])) j++
      a=reversed[j]
      path.push(a)
      i=j-1
    }
    return path
  }
  // Record the static walks during the build. Gaps and lengths of open
  // strips save the browser from retesting each pixel against the scenery.
  function pack(prepare){
    const routes={},runs=[]
    let cursor=0
    while(cursor<mask.length){
      const start=mask.indexOf(1,cursor)
      if(start<0)break
      let end=mask.indexOf(0,start)
      if(end<0)end=mask.length
      runs.push(start-cursor,end-start)
      cursor=end
    }
    prepare?.({open,clear,route(from,to){
      const path=route(from,to)
      if(!clear(from,to))routes[endpoints(from,to)]=path.map(({x,y})=>[x,y])
      return path
    }})
    return {size,cols,runs,routes}
  }
  return {route,open,clear,pack}
}
