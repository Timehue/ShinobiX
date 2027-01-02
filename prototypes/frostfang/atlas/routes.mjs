// Build-time walkable strips and routes for the street and its own gate.
// Free movement and taps from new positions still use the local navigator.
import {navigation} from '../path.js'
import {fitStreet} from './street-fixtures.mjs'
import {groundAt} from './surface.js'
import {bridgeAt,courtWidth} from './frost-bridges.js'
import {plan} from './inside/floor.js'
import {outskirts} from './places.js'
import {deliveryRoute,rounds} from './life.js'
import {anvils,reach} from './poses.js'
import {doorstep} from './architecture.js'

// Fit a crate beside each porter and a table between the two sets of
// hands at the destination. Reserve their footings before baking paths.
function fitCounters(nav,map){
  const reserved=[map.spawn,map.arrival,{x:map.gate.x,y:map.gate.y+8},...map.doors.map(d=>doorstep(map.key,d))]
  // Keep one unobstructed route to every door, landing and gate. A
  // porter can stand to one side of a narrow span without blocking it.
  const aisles=[]
  for(const goal of reserved.slice(1)){
    let from=map.spawn
    for(const to of nav.route(from,goal)){
      const dx=to.x-from.x,dy=to.y-from.y
      aisles.push([from.x,from.y,dx,dy,Math.max(.01,dx*dx+dy*dy)])
      from=to
    }
  }
  const level={}
  function occupiesLane(x,y){
    // A stand must be on level, dry ground with enough room for its clerk.
    groundAt(map,{x,y},level)
    if(level.bridge||level.step||level.surface==='water')return true
    if(map.key==='central'&&y/map.scale>401&&y/map.scale<874&&Math.abs(x/map.scale-701)<44)return true
    for(const [a,b,dx,dy,len] of aisles){
      const u=Math.min(1,Math.max(0,((x-a)*dx+(y-b)*dy)/len))
      if((x-a-dx*u)**2+(y-b-dy*u)**2<13**2)return true
    }
    return false
  }
  function station([x,y],side,exchange){
    const start={x:x*map.scale,y:y*map.scale}
    let dir=side
    const position=nav.nearest(start,(u,v)=>{
      for(const s of [side,-side]){
        const center=u+s*reach
        if(!nav.clear({x:u,y:v},{x:u+s*reach*(exchange?2:1),y:v}))continue
        if(occupiesLane(center,v)||reserved.some(p=>Math.abs(p.x-center)<(exchange?23:19)&&Math.abs(p.y-v)<13))continue
        dir=s
        return true
      }
      return false
    })
    const cx=position.x+dir*reach,cy=position.y
    nav.block(cx-6.8,cy-4.6,cx+6.8,cy+3.4)
    reserved.push(position,{x:cx,y:cy})
    return [position.x,position.y,dir]
  }
  for(const job of rounds[map.key]){
    const path=job.route
    const pickup=station(path[0],Math.sign(path[0][0]-path[1][0])||1,false)
    const dx=path.at(-1)[0]-path.at(-2)[0]
    const end=station(path.at(-1),Math.abs(dx)>9?Math.sign(dx):job.side,true)
    nav.counters.push([...pickup,...end])
  }
}

export function streetPlans(key,map,depth=false){
  const grid=depth?{...map,depth}:map
  if(depth&&key==='frostfang'){
    // Use the whole deck between the curved rails, leaving space for a
    // boot. The original quay still bounds the walking area on each bank.
    grid.inside=(x,y)=>{
      const u=x/map.scale,v=y/map.scale
      if(v>530&&v<662)return !!bridgeAt(u,v,6)
      if(v>280&&v<329&&u>592&&u<930){
        // The top landing ends at the stone, leaving room to turn around.
        return v<290||Math.abs(u-760.5)>72||Math.abs(u-760.5)<courtWidth(v)-4
      }
      return map.inside(x,y)
    }
  }
  const nav=navigation(map.scenery(),grid)
  const fixtures=depth&&fitStreet(nav,map)
  if(depth){
    if(anvils[key]){
      const [x,y]=anvils[key].map(n=>n*map.scale)
      nav.block(x-13,y-6,x+13,y+6,(a,b)=>((a-x)/13)**2+((b-y)/6)**2<=1)
    }
    nav.connect(map.spawn)
    fitCounters(nav,map)
    nav.connect(map.spawn)
  }
  const town=nav.pack(record=>{
    rounds[key].forEach((job,i)=>deliveryRoute(job,record,map.scale,nav.counters[i]))
    if(!depth)map.circuit(map.spawn,record)
    else for(const [,x,y,,,patrol] of map.locals){
      if(!patrol)continue
      let previous=record.nearest({x,y})
      for(const [u,v] of [...patrol,[x,y]]){
        const to=record.nearest({x:u,y:v})
        record.route(previous,to)
        previous=to
      }
    }
    for(const door of map.doors)record.route(map.spawn,depth?doorstep(key,door):{x:door.x,y:door.y+17})
  })
  if(depth)Object.assign(town,fixtures)
  const outside=navigation([],outskirts(key)).pack()
  // A room can be requested in the middle of a stride. Build its collision
  // strips here so entering a door never samples the entire floor at runtime.
  const floors=Object.fromEntries(map.doors.map(({id})=>[id,plan(key,id,undefined,depth).nav.pack()]))
  return {town,outside,floors}
}

export function festivalPlan(map){
  const nav=navigation([],map)
  const fixtures=fitStreet(nav,map)
  nav.connect(map.spawn)
  return {...nav.pack(),...fixtures}
}
