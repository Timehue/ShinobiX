import {furnishings} from './furnishings.js'
import {roomData} from './room-depth.js'
import {navigation,distance,stride} from '../../path.js'

// On the 600 × 600 painting an attendant stands behind the rear edge of the
// bar. The second coordinate clears the front panels, benches and stools.
const desks={
  cafeteria:[[144,282],[161,289],[146,285],[155,289]],
  shop:[[167,286],[151,276],[142,250],[184,298]],
  bank:[[201,326],[175,279],[194,300],[192,304]],
  tavern:[[138,265],[145,260],[151,270],[156,262]],
  'grand-marketplace':[[162,270]]
}
// Keep open desks visible. The host stands on the floor to the player's
// left. Artwork and the walkable side of the desk vary between villages.
const tables={
  'town-hall':[298,291,296,281], 'clan-hall':[276,277,281,274],
  'mission-hall':[255,276,278,271], 'card-hall':[288,286,286,275],
  'council-hall':[296], 'world-boss-clearing':[288], 'shinobi-outpost':[292]
}
const residents={
  hospital:[230,330],home:[225,343],'jutsu-training':[234,283],'stat-training':[238,301],
  'battle-arena':[229,286],'story-hall':[222,350],'arena-district':[224,285],
  'pet-colosseum':[227,313],'celestial-tower':[235,308],'hall-of-legends':[236,326],
  'ancient-archives':[229,344],'awakening-stone':[234,313],crafter:[220,348],'relic-dungeons':[224,293]
}
const roomsWithGuests={
  cafeteria:[153,391,1],shop:[443,379,0],bank:[437,379,1],tavern:[149,395,4],
  hospital:[465,329,3],'mission-hall':[444,367,2],'town-hall':[447,381,5],
  'clan-hall':[438,376,3],'card-hall':[439,363,4],'grand-marketplace':[432,356,0],
  'world-boss-clearing':[466,336,6],'council-hall':[437,365,6],
  'hall-of-legends':[458,330,1],'shinobi-outpost':[456,366,5]
}
export const exitPoint={x:300,y:568}
export function plan(key,id,baked,depth=!!baked?.depth){
  const table=desks[id],index=['frostfang','stormveil','ashen-leaf','moonshadow'].indexOf(key)
  const room=depth?roomData(key,id,index):null
  const [lip,limit,cx=300]=room?.counter??table?.[Math.max(0,index)]??[0,0]
  const tableFront=room?.counter?null:tables[id]?.[Math.max(0,index)]
  const [x,y]=lip?[cx,lip+50]:tableFront?[214,tableFront+49]:residents[id]??[222,317]
  const staff={x,y},counter=Boolean(lip)
  const talk=counter?{x:cx+3,y:limit+59}:{x:x+89,y:y+55}
  const guest=roomsWithGuests[id]
  const pet=['home','pet-colosseum'].includes(id)
  const neighbor=guest?{x:guest[0],y:guest[1],index:guest[2]}:pet?{x:413,y:333,pet}:null
  const side=neighbor?.x<300?1:-1
  const relic={x:300+side*218,y:id==='grand-marketplace'?342:260}
  const inspect={x:300+side*141,y:Math.max(limit+9,tableFront??0,316)}
  const chat=neighbor?{x:neighbor.x+(neighbor.x<300?85:-85),y:neighbor.y+55}:null
  const front=room?.front??(counter?limit:(tableFront??Math.max(187,y-66)))
  const inside=(a,b)=>{
    if(b>548)return b<=577&&Math.abs(a-300)<48
    if(room?room.blocked(a,b):b<front || a<68 || a>532 || (b<407 && (a<105||a>495)))return false
    if(!counter&&Math.hypot((a-x)*.84,b-y)<45)return false
    if(neighbor&&Math.hypot((a-neighbor.x)*.82,b-neighbor.y)<43)return false
    if((id==='battle-arena'||id==='arena-district')&&b>490&&Math.abs(a-300)>164)return false
    return true
  }
  const points=furnishings(key,id,front)
  const nav=navigation([],{width:600,height:600,inside,depth},baked)
  if(room){
    if(!baked)nav.connect({x:300,y:539})
    for(const o of room.objects){
      o.token='detail-'+o.kind
      o.approach=nav.nearest({x:o.x,y:o.y+43})
    }
    for(const point of Object.values(points)){
      point.approach=nav.nearest(point.approach)
      // Keep the hit area off the keeper's face and out of the counter.
      if(counter&&Math.abs(point.x-cx)<51&&point.y<lip+36)point.x=cx+61
    }
    for(const point of [talk,inspect,chat])if(point)Object.assign(point,nav.nearest(point))
  }
  return {staff,lip,counter,tableFront,talk,chat,neighbor,inspect,relic,points,nav,inside,room}
}

export const directions=['a','d','s','w','arrowleft','arrowup','arrowdown','arrowright']
export function traveler(floor,onReach,onStep){
  const hero={x:300,y:539,phase:0,face:4,moving:false,run:false}
  const keys=new Set()
  let route=[{x:300,y:478}],goal='',nextStep=0,foot=false,stick=null
  const furnishing=kind=>floor.points[kind]??floor.room?.objects.find(o=>o.token===kind)
  const target=kind=>kind==='leave'?exitPoint:kind==='talk'?floor.talk:kind==='chat'?floor.chat:furnishing(kind)?.approach??floor.inspect
  const near=kind=>!!target(kind)&&distance(target(kind),hero)<(furnishing(kind)?12:kind==='leave'?43:kind==='talk'?72:63)
  function interact(){
    if(hero.y>550)return walk('leave')
    for(const p of Object.values(floor.points))if(near(p.token))return walk(p.token)
    if(floor.neighbor&&!floor.neighbor.pet&&distance(hero,floor.neighbor)<71&&!near('talk'))return walk('chat')
    walk('talk')
  }
  function stop(){keys.clear();route=[];goal='';hero.moving=false;stick=null}
  function direct(input){
    stop()
    stick=input
  }
  function reach(kind){
    stop()
    const point=furnishing(kind)
    if(point)hero.face=Math.abs(point.x-hero.x)<50?4:point.x<hero.x?5:3
    else hero.face=kind==='chat'?(floor.neighbor.x<300?5:3):kind==='look'?(floor.relic.x<300?5:3):floor.counter?4:5
    onReach(kind)
  }
  function walk(kind,pos){
    stop()
    if(kind&&kind!=='leave'&&near(kind)){reach(kind);return}
    goal=kind
    route=floor.nav.route(hero,pos??target(kind))
    if(kind&&!route.length&&near(kind))reach(kind)
  }
  function hit(x,y){
    const {staff,lip,neighbor,relic}=floor
    if(y>519&&Math.abs(x-300)<85)return walk('leave')
    const item=floor.room?.objects.find(o=>Math.abs(x-o.x)<o.w*.5&&y>o.y-o.h&&y<o.y+3)
    if(item)return walk(item.token)
    for(const p of Object.values(floor.points)){
      if(Math.hypot(x-p.x,y-p.y)<42)return walk(p.token)
    }
    if(Math.hypot(x-relic.x,y-relic.y)<60)return walk('look')
    if((lip&&Math.abs(x-staff.x)<177&&y>lip-146&&y<=lip+112)||
       (floor.tableFront&&Math.abs(x-300)<173&&y<=floor.tableFront)||
       (Math.abs(x-staff.x)<74&&y>=staff.y-197&&y<=staff.y+20))return walk('talk')
    if(neighbor&&Math.abs(x-neighbor.x)<49&&y>=neighbor.y-103&&y<=neighbor.y+14)return walk(neighbor.pet?'talk':'chat')
    walk('',{x:Math.max(4,Math.min(x,592)),y:Math.max(10,Math.min(y,543))})
  }
  function steer(k){
    if(k!=='shift'){route=[];goal='';stick=null}
    keys.add(k)
  }
  function update(dt){
    const held=(a,b)=>Number(keys.has(a)||keys.has(b))
    hero.run=keys.has('shift')||!!stick?.run
    const pace=hero.run?305:181
    hero.moving=false
    do {
      const aim=route[0],dx=aim?aim.x-hero.x:stick?.dx??(held('d','arrowright')-held('a','arrowleft'))
      const dy=aim?aim.y-hero.y:stick?.dy??(held('s','arrowdown')-held('w','arrowup'))
      const len=Math.hypot(dx,dy)
      const travel=Math.min(pace*dt,aim?len:Infinity)
      const moved=stride(hero,floor.nav,dx,dy,len,travel)
      if(moved>.001){
        hero.moving=true
        nextStep-=moved
        if(nextStep<=0){
          nextStep+=hero.run?91.5:70
          foot=!foot
          onStep?.(floor.room?.surface(hero.x,hero.y)??'wood',hero.run,foot)
        }
      }
      hero.phase+=moved/(hero.run?183:140)
      if(!aim){
        if(hero.y>=557)reach('leave')
        return
      }
      if(travel<len || distance(hero,aim)>=.5)return
      route.shift()
      if(!route.length){
        hero.moving=false
        if(goal&&near(goal))reach(goal)
        else goal=''
        return
      }
      dt-=travel/pace
    } while(dt>0)
  }
  return {hero,keys,steer,direct,hit,walk,stop,update,near,interact,get goal(){return goal},get path(){return route}}
}
