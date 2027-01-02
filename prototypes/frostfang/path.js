// Only feet collide. Roofs can hide someone on the far side of a wall.
import {outsideGate} from './village.js'
import {layFoundations} from './atlas/foundations.js'
import {roadSearch} from './atlas/grid-search.js'

const step = 4
export const distance = (a,b) => Math.hypot(a.x-b.x, a.y-b.y)

// Collision steps stay shorter than half a cell, even on a slow frame.
// Return the true length travelled so a slide against a wall animates correctly.
export function stride(actor,nav,dx,dy,length,travel) {
  if(!length || !travel)return 0
  const n=Math.ceil(travel/1.8)
  const sx=dx/length*travel/n,sy=dy/length*travel/n
  const startX=actor.x,startY=actor.y
  for(let i=0;i<n;i++){
    const x=actor.x+sx,y=actor.y+sy
    // Do not slip diagonally between two touching corners. Preserve motion
    // along a wall when only one axis is clear.
    const alongX=nav.open(x,actor.y),alongY=nav.open(actor.x,y)
    if(nav.open(x,y)&&(!nav.depth||alongX&&alongY||nav.clear(actor,{x,y}))){actor.x=x;actor.y=y}
    else if(alongX&&sx)actor.x=x
    else if(alongY&&sy)actor.y=y
  }
  // A diagonal input can resolve to a straight slide along a wall. Face
  // the actual step, or turn toward the control when completely blocked.
  const mx=actor.x-startX,my=actor.y-startY
  const angle=mx||my?Math.atan2(mx,my):Math.atan2(dx,dy)
  actor.face=(Math.round(angle*4/Math.PI)+8)%8
  return Math.hypot(mx,my)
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
  const depth=!!(baked?.depth||layout?.depth)
  const rows=size/cols
  const counters=baked?.counters??[]
  function block(left,top,right,bottom,solid){
    for(let y=Math.max(0,Math.ceil(top/step));y<=Math.min(rows-1,bottom/step);y++)
      for(let x=Math.max(0,Math.ceil(left/step));x<=Math.min(cols-1,right/step);x++)
        if(!solid||solid(x*step,y*step))mask[y*cols+x]=0
  }
  if(baked){
    if(size!==baked.size||cols!==baked.cols)throw Error('Rebuild the walking map')
    let cursor=0
    if(typeof baked.runs==='string'){
      const pairs=atob(baked.runs)
      let j=0
      const read=()=>{
        let n=0,shift=0,b
        do{
          b=pairs.charCodeAt(j++)
          n|=(b&127)<<shift
          shift+=7
        }while(b&128)
        return n
      }
      while(j<pairs.length){
        const start=cursor+read()
        cursor=start+read()
        mask.fill(1,start,cursor)
      }
    }else for(let j=0;j<baked.runs.length;j+=2){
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
    if(depth)layFoundations(things,block,layout.key)
    else if(!outside) for(const s of things) {
      if(s.arch) continue
      const r = s.tree ? 8 : s.w*.435+4
      const depth = s.tree ? 7 : Math.min(s.h*.47,84)
      for(let y=Math.floor((s.y-depth)/step);y<=(s.y+4)/step;y++)
        for(let x=Math.ceil((s.x-r)/step);x<=(s.x+r)/step;x++) mask[y*cols+x]=0
    }
  }
  function open(x,y) {
    return x>=0&&y>=0&&x<(cols-.5)*step&&y<(rows-.5)*step&&!!mask[index(x,y)]
  }
  function nearest(p,accept){
    if(open(p.x,p.y)&&(!accept||accept(p.x,p.y)))return p
    const u=Math.max(0,Math.min(cols-1,Math.round(p.x/step)))
    const v=Math.max(0,Math.min(rows-1,Math.round(p.y/step)))
    let best=-1,dist=Infinity
    function consider(x,y){
      if(x<0||x>=cols||y<0||y>=rows||!mask[y*cols+x])return
      const d=(x*step-p.x)**2+(y*step-p.y)**2
      if(d<dist&&(!accept||accept(x*step,y*step))){best=y*cols+x;dist=d}
    }
    for(let r=0;r<Math.max(cols,rows);r++){
      for(let i=-r;i<=r;i++){
        consider(u+i,v-r);consider(u+i,v+r)
        if(i!==r&&i!==-r){consider(u-r,v+i);consider(u+r,v+i)}
      }
      if(best!==-1&&(r+.5)**2*step**2>=dist)break
    }
    return best===-1?p:point(best)
  }
  // Visit every grid cell touched by the segment. Sampling every few
  // pixels can miss a rail where a diagonal just grazes its corner.
  function clear(a,b){
    if(!open(b.x,b.y))return false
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

  // At bake time discard unreachable pockets between buildings. Subsequent
  // taps, counter placements and residents all use the same reachable land.
  function connect(point){
    if(!depth||baked)return
    const origin=nearest(point)
    const root=index(origin.x,origin.y)
    if(!mask[root])return
    const queue=new Int32Array(size)
    queue[0]=root
    mask[root]=2
    let end=1
    for(let i=0;i<end;i++){
      const cell=queue[i]
      for(let j=0;j<4;j++){
        const next=cell+vec[j]
        if(mask[next]!==1||Math.abs(next%cols-cell%cols)>1)continue
        mask[next]=2
        queue[end++]=next
      }
    }
    for(let i=0;i<size;i++)mask[i]=Number(mask[i]===2)
  }

  // Flood the walkable cells from the player. Even a tap on a blocked footstep
  // resolves to the closest reachable spot. String pulling removes grid stair steps.
  // The map and grid never change during a walk. Reuse the queue and clear
  // just the cells touched on the previous search, including early exits.
  let via,work,search,used=0
  function route(from,to) {
    if(clear(from,to)) return [to]
    const known=baked?.routes?.[endpoints(from,to)]
    // Tours attach their own landmark to the last point of a leg.
    if(known)return known.map(([x,y])=>({x,y}))
    if(depth){
      search??=roadSearch(mask,cols,step,point,index,clear)
      const entry=nearest(from),goal=nearest(to)
      const route=clear(entry,goal)?[{x:goal.x,y:goal.y}]:search(entry,goal)
      if(entry!==from)route.unshift(entry)
      return route
    }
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
    prepare?.({open,clear,nearest,counters,depth,route(from,to){
      const path=route(from,to)
      if(!clear(from,to))routes[endpoints(from,to)]=path.map(({x,y})=>[x,y])
      return path
    }})
    return depth?{size,cols,runs,routes,depth:1,counters}:{size,cols,runs,routes}
  }
  return {route,open,clear,pack,nearest,block,counters,depth,connect}
}
