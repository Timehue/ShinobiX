import {poseCell} from './figure.js'
import {dot} from './tools.js'

// A processional lane, a pair of canal performers and a net mender use
// existing, walkable streets. All are local, addressable residents.
export function streetCompany(map,people,slow){
  const s=map.scale
  function join(kind,x,y,line,role='',flip=false){
    const p={kind,x:x*s,y:y*s,face:1,flip,phase:0,moving:false,line,role,fixed:!!role}
    people.push(p)
    return p
  }
  if(map.key==='moonshadow'){
    join('gambler',948,535,'Lute player · The note rings twice. Once here and once on the far bank.','lute',true)
    join('chronicle-scribe',496,545,'Drummer · I watch the bridge for her hand to rise. That’s when we begin.','drum')
  }
  if(map.key==='stormveil'){
    const hand=people.find(p=>p.kind==='angler'&&!p.patrol)
    if(hand)Object.assign(hand,{fixed:true,role:'net',face:1,flip:false,
      line:'Net mender · Three loops and a knot. The shoals come in before the storm.'})
  }
  if(map.key==='ashen-leaf'){
    join('pilgrim',594,745,'Orchard hand · A basket of windfalls makes enough cider for the whole gate crew.','shopper',true)
  }
  if(map.key!=='central')return
  join('merchant',291,893,'Silk buyer · The gold thread goes to the palace. The blue is for my wedding.','shopper',true)
  join('courier',480,914,'Kitchen runner · I carry a list for the entire court. They always ask for more oranges.','shopper')
  // The escorts keep their corners. The rear pair becomes the front pair
  // at each halt, so nobody crosses the parasol bearer or slides sideways.
  const court=[]
  let center=731,heading=-1,hold=.55,distance=0
  for(const dx of [-32,32])for(const dy of [-31,31]){
    const escort=join('patrol',701+dx,center+dy,'Honor guard · We count the steps from the gold stair to the gate.','escort',dx>0)
    court.push({p:escort,dy})
  }
  const bearer=join('pilgrim',701,center,'Court herald · When the sun reaches the water, the court walks among the people.','herald')
  court.push({p:bearer,dy:0})
  function march(dt,listener){
    const waiting=court.some(({p})=>p===listener)
    const move=!slow&&!waiting&&hold<=0
    if(!waiting)hold=Math.max(0,hold-dt)
    if(move){
      const bound=heading<0?444:837
      const stride=Math.min(21*dt,Math.abs(center-bound))
      center+=stride*heading
      distance+=stride*s
      if(Math.abs(center-bound)<.001){hold=2.1;heading*=-1}
    }
    for(const {p,dy} of court){
      p.y=(center+dy)*s
      p.face=heading>0?0:4
      p.moving=move
      p.phase=distance/38
    }
  }
  march(0)
  return march
}


export function performancePose(c,images,p,t){
  let frame
  if(p.role==='net'){
    const pull=t%5.4
    frame=pull<1.37?0:pull<1.96?1:pull<3.13?2:pull<3.49?1:pull<4.49?3:0
  }else{
    // Both canal performers follow one beat, even when the player has
    // walked far enough that only one performer is in the viewport.
    const beat=Math.floor(t*6)%16
    frame=p.role==='drum'?beat%4:strum[beat]
    dot(c,-5.3,-.31,4.4,1.12,'#1a11184d')
  }
  poseCell(c,images[p.role],frame,p.role==='net'?32:25)
}
const strum=[0,1,2,1,0,1,2,1,0,1,2,1,0,3,3,0]
