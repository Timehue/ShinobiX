// Build-time walkable strips and routes for the street and its own gate.
// Free movement and taps from new positions still use the local navigator.
import {navigation} from '../path.js'
import {plan} from './inside/floor.js'
import {outskirts} from './places.js'
import {deliveryRoute,rounds} from './life.js'

export function streetPlans(key,map){
  const nav=navigation(map.scenery(),map)
  const town=nav.pack(record=>{
    for(const job of rounds[key])deliveryRoute(job,record,map.scale)
    map.circuit(map.spawn,record)
    for(const door of map.doors)record.route(map.spawn,{x:door.x,y:door.y+17})
  })
  const outside=navigation([],outskirts(key)).pack()
  // A room can be requested in the middle of a stride. Build its collision
  // strips here so entering a door never samples the entire floor at runtime.
  const floors=Object.fromEntries(map.doors.map(({id})=>[id,plan(key,id).nav.pack()]))
  return {town,outside,floors}
}
