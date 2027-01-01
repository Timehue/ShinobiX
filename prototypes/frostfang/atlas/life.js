import {neighborhoodCast} from './neighbors.js'
import {reach} from './poses.js'

// Deliveries are in painting coordinates. Porters, shopkeepers and the
// player share one navigation field. A route may deliberately visit a
// particular bridge, market lane or other stop along the way.
function delivery(kind,cargo,route,recipient,side,start,call,answer) {
  return {kind,cargo,route,recipient,side,start,call,answer}
}
export const rounds={
  central:[
    delivery('merchant','dyed-silk',[[571,861],[540,829],[392,835],[344,852]],'coast-sovereign-artificer',1,.56,
      'Silk merchant · Hold this blue up to the sun. See the silver thread?',
      'Weaver · Six lengths for the palace guard. Leave the end uncut.'),
    delivery('pilgrim','fruit',[[483,911],[437,876],[451,828],[597,817],[621,790]],'coast-banner-sentry',1,.24,
      'Fruit seller · A tangerine apiece for the gate watch.',
      'Sentry · The night watch gets the sweetest ones. They peel them by lantern light.'),
    delivery('courier','gift',[[1030,842],[933,822],[770,811],[753,684],[760,560],[783,554]],'chronicle-scribe',1,.42,
      'Courier · The seal on this box opens only in sunlight.',
      'Archivist · The gift came through three gates with the wax still whole.'),
    delivery('coast-banner-scout','hotbox',[[572,569],[693,568],[875,590],[962,607]],'tracker',1,.15,
      'Smith · A hot meal for the scouts. They arrived before the bells.',
      'Scout · The hall keeps our places even when we miss supper.'),
    delivery('merchant','gift',[[1009,881],[1079,899],[1223,866]],'coast-wild-tracker',1,.72,
      'Caravan merchant · Last parcel of the day. Then I can unhitch the cart.',
      'Tracker · I count the wheels at dawn and the crates at dusk.'),
  ],
  stormveil:[
    delivery('angler','fish-basket',[[278,471],[259,543],[310,639],[297,746],[441,770],[601,776]],'coast-nameless-scribe',1,.80,
      'Fisher · Two silverfish for the noodle cook. The red one goes to the winner.',
      'Cook · The crew comes in hungry when the tide turns.'),
    delivery('merchant','hotbox',[[657,758],[755,781],[843,711],[841,571],[729,556]],'stormveil-defender',-1,.28,
      'Porter · A fighter paid for the whole crew’s supper.',
      'Arena guard · My shift ends when that blue coil goes dark.'),
    delivery('coast-banner-scout','gift',[[236,391],[234,324],[354,305],[439,272],[487,227],[558,223]],'chronicle-scribe',1,.37,
      'Beacon runner · The keeper sends a sealed tide report every hour.',
      'Harbor clerk · The pier steps flood first. I warn the low houses.'),
    delivery('courier','dyed-silk',[[502,438],[485,476],[351,466],[277,468],[246,451]],'coast-sovereign-artificer',-1,.63,
      'Rigger · Dry silk for the signal flags. Keep it under your coat.',
      'Sailmaker · One torn corner and the boats read the wrong signal.'),
    delivery('merchant','log-bundle',[[1063,495],[1135,524],[1245,543],[1341,495]],'coast-sovereign-smith',-1,.52,
      'Quay merchant · Spare boards for the east stair.',
      'Carpenter · A wet stair sings under a loose nail. Listen for it.'),
  ],
  'ashen-leaf':[
    delivery('tracker','log-bundle',[[1115,617],[1221,621],[1290,575],[1254,519],[1228,494],[1196,455],[1272,482]],'coast-sovereign-artificer',-1,.76,
      'Joiner · This cedar grew straight enough for a mill paddle.',
      'Millwright · Fit it with the grain running from hub to tip.'),
    delivery('merchant','fruit',[[1283,352],[1251,375],[1269,416],[1182,448],[1155,482],[1087,489]],'pilgrim',-1,.64,
      'Orchard keeper · We pick the red apples before the fox wakes up.',
      'Grocer · Keep the bruised ones. They make the best cider.'),
    delivery('courier','hotbox',[[807,400],[741,462],[704,505],[683,553],[593,619],[582,681],[629,697]],'coast-wild-beastkeeper',1,.17,
      'Cook’s apprentice · Mushroom broth for the crew at the bridge.',
      'Bridge keeper · One bowl for me, one for whoever mends that rail.'),
    delivery('pilgrim','gift',[[166,764],[150,639],[150,517],[199,445],[223,410],[291,374],[372,367],[513,355],[628,350]],'chronicle-scribe',-1,.88,
      'Pilgrim · A cutting from my mother’s tree for the Register.',
      'Clerk · Wrap the roots in wet cloth. We plant at sundown.'),
    delivery('coast-wild-tracker','log-bundle',[[503,732],[652,746],[733,811],[886,826],[989,821]],'merchant',1,.48,
      'Woodcutter · A fallen branch keeps the tavern warm tonight.',
      'Innkeeper · I save the bark for the kiln and the heartwood for my stove.'),
  ],
  moonshadow:[
    delivery('merchant','dyed-silk',[[301,376],[230,382],[171,370],[170,494],[295,531],[388,527]],'coast-nameless-scribe',-1,.71,
      'Dyer · A dozen turns in the vat for this shade of violet.',
      'Cloth seller · Fold the selvage in. The buyer knows the pattern by touch.'),
    delivery('courier','fox-mask',[[504,521],[542,556],[644,585],[765,575],[888,584],[960,555]],'coast-veil-gambler',1,.25,
      'Mask runner · The customer paid in advance. No name on the ticket.',
      'Mask keeper · Leave the little red one. Someone is coming for it tonight.'),
    delivery('coast-banner-scout','votive',[[631,754],[770,809],[913,798],[1044,810],[1068,776]],'moonshadow-defender',1,.22,
      'Lamplighter · Make a wish before the flame touches the water.',
      'Canal watch · Count the lights at the last bridge. One always goes missing.'),
    delivery('pilgrim','dyed-silk',[[1183,386],[1117,334],[1098,282],[1095,264]],'chronicle-scribe',-1,.63,
      'Silk porter · There’s a message in the way the cord is tied.',
      'Clerk · I record the color. The knot is for someone else.'),
    delivery('merchant','hotbox',[[436,713],[355,730],[239,737],[171,731]],'gambler',1,.12,
      'Noodle cook · The late table likes the broth twice as dark.',
      'Night dealer · Set it here. I can count cards with one hand.'),
  ],
  frostfang:[
    delivery('merchant','hotbox',[[555,511],[686,518],[745,538],[744,654],[752,706],[796,794],[895,790]],'gambler',1,.58,
      'Noodle cook · I warm the box first. The broth stays hot across the river.',
      'Innkeeper · The last bowl is for the lantern keeper.'),
    delivery('angler','fish-basket',[[243,725],[293,666],[305,523],[360,509],[512,496]],'pilgrim',1,.41,
      'Ice fisher · The trout hide where the falling water breaks the ice.',
      'Kitchen hand · Bring the silver ones here. The watch likes them salted.'),
    delivery('tracker','log-bundle',[[669,839],[711,801],[748,761],[746,699],[796,684]],'coast-wild-tracker',1,.14,
      'Sled driver · I stack the dry wood on top for the first fire.',
      'Wood keeper · Leave two logs for the bridge lanterns.'),
    delivery('courier','gift',[[1002,501],[871,496],[779,473],[717,397],[740,321],[748,307]],'chronicle-scribe',-1,.52,
      'Courier · Maple sweets for the night watch up at Town Hall.',
      'Clerk · The wax is frozen. Warm it in your hands before you open it.'),
    delivery('pilgrim','fruit',[[1107,496],[1196,521],[1229,659],[1234,793],[1147,805]],'coast-nameless-scribe',-1,.68,
      'Spring keeper · We float these peels in the hot water after dark.',
      'Card dealer · Sweet fruit for the long game. Come inside before you freeze.'),
  ],
}

// Use the same cast for the offline pack and the street. Only a walking
// role needs a motion strip. Idle frames include all five facings.
export function castFor(map,depth=false) {
  const cast=map.locals.map(([name,,,,,path])=>[name,Boolean(path)])
  for(const {kind,recipient} of rounds[map.key])cast.push([kind,true],[recipient,false])
  if(depth){
    cast.push(['patrol',true],['courier',true],['pilgrim',true],['merchant',true])
    if(map.key==='ashen-leaf'||map.key==='central')cast.push(['coast-sovereign-smith',false])
    for(const animal of animals[map.key])cast.push([animal,true])
  }
  return cast.concat(neighborhoodCast(map.key))
}

export const animals={
  frostfang:['ember-fox'],stormveil:['raiju-storm-hound'],
  'ashen-leaf':['ember-fox'],moonshadow:['hollow-hound'],central:['raiju-storm-hound','ember-fox']
}
const rumors={
  central:[
    'The lions face the road so the first sight of the capital is a pair of golden eyes.',
    'Turn left at the first fountain. You can smell the tangerines from there.',
    'Watch the very tip of Celestial Tower. It keeps the time of the stars.'
  ],
  stormveil:[
    'Take the low rope bridge in a gale. The high one catches every gust.',
    'Three levels, seven anchors. Check the blue lights before you climb.',
    'Look for the beacon above the pier. That’s how my boat finds home.'
  ],
  'ashen-leaf':[
    'The oldest tree keeps the kiln warm even in the wet season.',
    'There are eleven black flowers by the fence. We leave every one where it grows.',
    'Follow a leaf from the wheel and you’ll see all three bridges.'
  ],
  moonshadow:[
    'They’ll ask for your name at the Listening House. Pick one you can give away.',
    'The first light on the water comes from the dyers. The last one is mine.',
    'Ask Nyx about the fox mask. Take a brass token with you.'
  ],
  frostfang:[
    'Keep to the lanterns when the river fog rolls in.',
    'Follow the water east. That red maple grows right out of the warm spring.',
    'The ice breaks loudest at the west bridge. The trout are just below it.'
  ]
}
const talk={
  'mira-volt':'Mira · Put a hand on this post. You can feel the storm before you hear it.',
  'elder-vanta':'Vanta · See that blue line on the chart? That’s where we send the first boats.',
  'toma-reed':'Toma · Give the sluice another finger’s width. The bottom field is thirsty.',
  'elder-mori':'Mori · Leave a little room beside the old names. There’s always another branch.',
  'nyx':'Nyx · Take the mask if you like. The name costs extra.',
  'shade-master-iro':'Iro · Across the canal they sell secrets. Here we keep them.',
  'lantern-warden-mei':'Mei · Don’t lift an unlit lamp out of the water. It’s still carrying a wish.',
  'ember-fox':'A warm nose nudges your palm. The fox is looking for an apple.'
}
export function greet(map,person,index) {
  if(person.line)return person.line
  if(person.kind==='royal-guard'){
    const y=person.y/map.scale
    const line=y>700 ? ['Beyond this gate is North Gate Plaza. Anyone may return.','The blue awning marks the weaver. Head west past the left fountain.'] :
      y>480 ? ['Keep the middle of the steps clear for returning scouts.','Listen for water. Both fountains draw from the same spring.'] :
        ['The tower doors open one floor at a time.','The sun on my helmet faces the tower at noon.']
    return 'Royal guard · '+line[person.flip?1:0]
  }
  if(talk[person.kind] && !(map.key==='frostfang'&&person.kind==='elder-mori'))return talk[person.kind]
  const role=person.kind.includes('defender')?'Gate watch':person.kind==='medic'?'Healer':
    person.kind==='merchant'?'Merchant':map.key==='central'?'Local':'Villager'
  const choices=rumors[map.key]
  return role+' · '+choices[index%choices.length]
}

export function facePoint(person,x,y) {
  const dx=x-person.x,dy=y-person.y
  person.face=Math.abs(dx)>Math.abs(dy)*2?2:Math.abs(dy)>Math.abs(dx)*2?(dy>0?0:4):(dy>0?1:3)
  person.flip=dx<0
}

// Parameterize each round by distance so the walk stays at a steady speed
// through corners and no one cuts through a wall on the return journey.
export function deliveryRoute(job,nav,scale,fixture) {
  const point=([x,y])=>({x:x*scale,y:y*scale})
  const path=[{...(fixture?{x:fixture[0],y:fixture[1]}:point(job.route[0])),at:0}]
  for(const waypoint of job.route.slice(1)){
    const target=fixture&&waypoint===job.route.at(-1)?{x:fixture[3],y:fixture[4]}:point(waypoint)
    for(const p of nav.route(path.at(-1),target)) {
      const last=path.at(-1)
      const d=Math.hypot(p.x-last.x,p.y-last.y)
      if(d>.01)path.push({...p,at:last.at+d})
    }
  }
  const end=path.at(-1)
  // Put the clerk beyond the stop so the last pace stays clear.
  if(fixture)return {path,receiver:{x:end.x+fixture[5]*reach*2,y:end.y}}
  const incoming=end.x-(path.at(-2)?.x??end.x)
  const side=Math.abs(incoming)>9?Math.sign(incoming):job.side
  const receiver={x:end.x+side*reach*2,y:end.y}
  if(!nav.clear(end,receiver))receiver.x=end.x-side*reach*2
  return {path,receiver}
}

// Only one or two villagers carry goods at once. Everyone walks back
// empty-handed. The two stands stay in the world when the porter leaves.
const smoother=t=>t<=0?0:t>=1?1:t*t*(3-2*t)
const pickup=2.3,exchange=4.8
const cloth={central:[3,'#8f3730'],stormveil:[4,'#305573'],'ashen-leaf':[5,'#50603b'],
  moonshadow:[2,'#684574'],frostfang:[4,'#386372']}
const order={
  central:[1,2,4,0,3],stormveil:[0,2,1,4,3],'ashen-leaf':[4,1,0,3,2],
  moonshadow:[4,1,2,3,0],frostfang:[0,1,3,2,4]
}

function travelAlong(worker,path,at,returning,slow){
  const i=path.findIndex((q,j)=>j>0 && q.at>=at-.0001)
  const a=path[i-1],b=path[i]
  const u=(at-a.at)/(b.at-a.at),sign=returning?-1:1
  worker.x=a.x+u*(b.x-a.x)
  worker.y=a.y+u*(b.y-a.y)
  worker.moving=!slow
  worker.fixed=false
  worker.phase=(returning?2*path.at(-1).at-at:at)/24.4
  const dx=sign*(b.x-a.x),dy=sign*(b.y-a.y)
  const flip=worker.flip
  facePoint(worker,worker.x+dx,worker.y+dy)
  if(worker.face===0||worker.face===4)worker.flip=flip
}

function round(map,nav,people,stands,job,index,offset,slow) {
  const {cargo}=job
  const fixture=nav.counters?.[index]
  const {path,receiver}=deliveryRoute(job,nav,map.scale,fixture)
  const first=path[0],last=path.at(-1)
  const side=Math.sign(receiver.x-last.x)
  const homeSide=fixture?.[2]??(Math.sign(first.x-path[1].x)||1)
  const worker={kind:job.kind,bag:cargo==='dyed-silk',line:job.call,phase:0,face:2,x:first.x,y:first.y}
  const clerk={kind:job.recipient,line:job.answer,phase:0,face:2,...receiver}
  const supply={x:first.x+reach*homeSide,y:first.y,cargo}
  const counter={x:last.x+reach*side,y:last.y,cargo,cloth:cloth[map.key]}
  stands.push(supply,counter)
  people.push(worker,clerk)
  worker.porter=true
  clerk.vendor=true
  const speed=24+index%3*2.5
  const travel=last.at/speed
  const arrive=pickup+travel,leave=arrive+exchange,home=leave+travel
  let time=offset===0?pickup+travel*job.start:
    offset===2||offset===3?leave+travel*(offset===2?.66:.24):home+6
  let idle=index*2.18
  const wait={type:'shop',time:idle}
  const attend={type:'shop',time:idle+4.4}
  function draw(){
    for(const person of [worker,clerk]) {
      person.moving=false;person.fixed=true
      person.load=person.relay=person.activity=null
      person.nod=0
    }
    clerk.face=2;clerk.flip=side>0
    worker.face=2
    const elapsed=time-arrive
    supply.stocked=time<.75||time>=home-1.6
    counter.stocked=time>=arrive+3.32 && time<home-1.6
    if(time<pickup || time>=home){
      worker.x=first.x;worker.y=first.y;worker.flip=homeSide<0
      if(time>=home){
        worker.activity=wait
      }else if(time<.75){
        worker.relay={cargo,offer:1,lower:smoother(time/.75),hold:smoother(time/.7)}
      }else{
        // Rise with the parcel before turning away from the stand.
        worker.load={cargo,offer:1-smoother((time-1.24)/.61),lower:1-smoother((time-.75)/.5)}
        // Turn through the other views instead of snapping straight
        // from the display to its mirror with the parcel in hand.
        if(time>1.85){
          const t=(time-1.85)/(pickup-1.85)
          const turn=1-Math.abs(2*t-1)
          worker.flip=t<.5?homeSide<0:homeSide>0
          worker.face=2+(cargo==='log-bundle'?1:-1)*Math.round(2*turn)
          worker.load.turning=turn
        }
      }
    }else if(time<arrive || time>=leave){
      const returning=time>=leave
      const d=returning?last.at-(time-leave)*speed:(time-pickup)*speed
      travelAlong(worker,path,Math.max(0,Math.min(last.at,d)),returning,slow)
      if(!returning)worker.load={cargo}
    }else{
      worker.x=last.x;worker.y=last.y;worker.flip=side<0
      // Both parties hold the same object for a beat at the midpoint.
      // Only one owns the image. Receiving fingers close before release.
      if(elapsed<1.84){
        worker.load={cargo,offer:smoother((elapsed-.34)/1.19)}
        clerk.relay={cargo,offer:1,hold:smoother((elapsed-.82)/.71),receiving:true}
      }else{
        const hold=1-smoother((elapsed-2.05)/.73)
        worker.relay={cargo,offer:1,hold}
        worker.nod=Math.sin(Math.PI*smoother((elapsed-3.27)/.98))
        if(elapsed<3.32){
          clerk.load={cargo,offer:1,lower:smoother((elapsed-2.24)/1.08),receiving:true}
        }else{
          const release=1-smoother((elapsed-3.44)/.81)
          clerk.relay={cargo,offer:1,lower:release,hold:release,receiving:true}
          clerk.nod=Math.sin(Math.PI*smoother((elapsed-4.12)/.65))
        }
      }
    }
    if(!clerk.load&&!clerk.relay){
      if(counter.stocked)clerk.activity=attend
      else if(time<arrive-2 && idle%9>3 || time>leave && idle%9>4)clerk.face=1
    }
  }
  draw()
  let banked=0
  return {
    get busy(){return time<leave},
    get ready(){return time>=home+3.8},
    begin(){time=0;draw()},
    advance(dt,listener,visible) {
      if(listener===worker||listener===clerk) {
        worker.moving=false
        return
      }
      banked+=dt
      if(visible&&banked<.22&&!visible(worker,115)&&!visible(clerk,95))return
      time+=banked
      idle+=banked
      banked=0
      wait.time=idle
      attend.time=idle+4.4
      draw()
    },
    talking(person){return person===worker||person===clerk}
  }
}

export function startRounds(map,nav,people,slow,stands=[]) {
  const roster=order[map.key]
  const cycles=rounds[map.key].map((job,i)=>round(map,nav,people,stands,job,i,roster.indexOf(i),slow))
  let next=1,delay=5.4
  return (dt,listener,sky,visible)=>{
    if(slow)return
    let active=0
    for(const cycle of cycles) {
      cycle.advance(dt,listener,visible)
      if(cycle.busy)active++
    }
    delay-=dt
    const waiting=cycles[roster[next]]
    // Night porters finish their handoffs before the route slows down.
    if(active<(sky?.late?1:2) && delay<=0 && waiting.ready && !waiting.talking(listener)){
      waiting.begin()
      delay=(sky?.late?26:13.4)+(next%3)*1.8
      next=(next+1)%roster.length
    }
  }
}
