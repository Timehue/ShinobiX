// The first two coordinates put the feet on the painting. Facing is the
// direction of the sweep, the conversation or the walk along the counter.
export const neighbors={
  frostfang:[
    [642,494,1,'pilgrim','Sweeper · I clear the steps before the snow gets packed down.'],
    [425,530,-1,'courier','Runner · The lantern keeper still owes me a bowl of noodles.',
      'merchant','Neighbor · Come at dusk. He lights this bridge first.'],
    [1268,530,-1,'pilgrim','Bather · The steam thaws my fingers before it reaches my face.'],
    [273,724,1,'merchant','Customer · The silver trout go straight into the broth.']
  ],
  stormveil:[
    [356,731,1,'merchant','Dockhand · A gust off the pier leaves salt in every seam.'],
    [644,243,1,'coast-banner-scout','Lookout · Two short flashes from the boat below the cliff.',
      'angler','Fisher · She made it home before the squall.'],
    [230,416,-1,'courier','Runner · I count the bells between the waves.'],
    [553,759,1,'pilgrim','Customer · Feel the knots on that net. The cord is still damp.']
  ],
  'ashen-leaf':[
    [1151,612,-1,'tracker','Joiner · All these shavings came off one mill paddle.'],
    [947,515,1,'merchant','Orchard keeper · You left half the apples under the tree.',
      'coast-wild-tracker','Woodcutter · The little fox gets a share too.'],
    [712,473,-1,'pilgrim','Traveler · I can hear the creek under the roots from here.'],
    [643,468,1,'courier','Apprentice · I saved up all winter for that little plane.']
  ],
  moonshadow:[
    [330,747,1,'coast-banner-scout','Sweeper · A festival leaves silk threads in every crack.'],
    [991,598,1,'courier','Runner · Who ordered the mask with the violet cord?',
      'merchant','Mask seller · You know better than to ask.'],
    [1082,516,-1,'pilgrim','Traveler · The third lantern always drifts under the bridge alone.'],
    [504,409,1,'angler','Customer · A fox for me and a little owl for my sister.']
  ],
  central:[
    [583,742,1,'merchant','Groundskeeper · It takes two of us to clear the petals before court.'],
    [632,584,1,'coast-banner-scout','Scout · Which stair leads to the Archives?',
      'courier','Runner · Take the right fork just past the lions.'],
    [1023,634,-1,'pilgrim','Traveler · I rest here so I can see both fountains.'],
    [503,901,1,'courier','Customer · The stallholder always puts the sweetest ones at the back.']
  ]
}
export function neighborhoodCast(key){
  return neighbors[key].flatMap(([,,,kind,,second],i)=>second?[[kind,false],[second,false]]:[[kind,i===3]])
}

// Day workers finish up before the night watch. A break changes the
// pose as well as the conversation, without moving a speaker mid-line.
const evening={
  frostfang:'The steps are clear. I’ll sit here until the next snowfall.',
  stormveil:'The tide’s coming in. I can hear my brother on the last boat.',
  'ashen-leaf':'That’s the last of the shavings. They’ll start the kitchen fire tomorrow.',
  moonshadow:'Hear that singing? I put my broom down for this verse.',
  central:'The paving stones are clean enough to count the stars in.'
}
export function neighborhood(map,people,slow,nav) {
  const [sweep,chat,rest,shop]=neighbors[map.key]
  function resident([x,y,dir,kind,line],type,time){
    const p={x:x*map.scale,y:y*map.scale,kind,line,flip:dir<0,face:2,phase:0,
      fixed:true,moving:false,activity:{type,time}}
    if(nav){
      const lateral=type==='shop'?26*map.scale*dir:type==='chat'&&time===1.6?19*dir:0
      const anchored=nav.nearest(p,(u,v)=>{
        if(people.some(a=>Math.abs(a.y-v)<9&&Math.abs(a.x-u)<15))return false
        if(map.doors.some(d=>Math.abs(d.y+17-v)<12&&Math.abs(d.x-u)<15))return false
        return !lateral||nav.clear({x:u,y:v},{x:u+lateral,y:v})
      })
      p.x=anchored.x;p.y=anchored.y
    }
    people.push(p)
    return p
  }
  const sweepWorker=resident(sweep,'sweep',.84)
  const sitter=resident(rest,'rest',1.21)
  const friend=resident(chat,'chat',1.6)
  const reply=resident([(friend.x+chat[2]*19)/map.scale,friend.y/map.scale,-chat[2],chat[5],chat[6]],'chat',5.1)
  const shopper=resident(shop,'shop',1.4)
  const origin=shopper.x,dir=shop[2],length=26*map.scale
  let moment=1.4
  return (dt,listener,sky)=>{
    const resting=Boolean(sky?.late)
    if(sweepWorker!==listener){
      const type=resting?'rest':'sweep'
      if(sweepWorker.activity.type!==type){
        sweepWorker.activity={type,time:0}
        sweepWorker.line=resting?sweep[4].split(' · ')[0]+' · '+evening[map.key]:sweep[4]
      }
    }
    if(slow)return
    if(sweepWorker!==listener)sweepWorker.activity.time+=dt
    if(sitter!==listener)sitter.activity.time+=dt
    if(listener!==friend && listener!==reply){
      for(const person of [friend,reply]){
        const t=(person.activity.time+=dt)%7
        person.nod=t>4.4&&t<5.5 ? .6*Math.sin(Math.PI*(t-4.4)/1.1)**2 : 0
      }
    }
    if(listener===shopper){shopper.moving=false;return}
    // Let customers reach the counter before they settle in for the night.
    if(resting&&!shopper.moving&&shopper.activity){
      shopper.activity.type='chat'
      shopper.activity.time+=dt
      return
    }
    // Browse one end of the stall, take a few steps and inspect the
    // other end. Keep the gait phase proportional to distance travelled.
    const span=length/16,half=6+span
    moment=(moment+dt)%(2*half)
    const t=moment%half,back=moment>=half
    const progress=Math.max(0,(t-6)/span)
    shopper.x=origin+dir*length*(back?1-progress:progress)
    shopper.moving=t>=6
    shopper.phase=progress*length/22
    shopper.flip=(back?-dir:dir)<0
    shopper.face=shopper.moving?2:3
    shopper.activity=shopper.moving?null:{type:'shop',time:t}
    shopper.nod=t<3.5?.55*Math.sin(t*Math.PI/3.5)**2:0
  }
}
