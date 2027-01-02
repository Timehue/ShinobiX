import {test} from 'node:test'
import assert from 'node:assert/strict'
import {navigation,distance,stride} from '../prototypes/frostfang/path.js'
import {buildStreet,doorstep} from '../prototypes/frostfang/atlas/architecture.js'
import {residents} from '../prototypes/frostfang/atlas/routines.js'
import {drawCell,drawPlayer,poseCache} from '../prototypes/frostfang/atlas/actor-sheet.js'
import {foundation} from '../prototypes/frostfang/atlas/foundations.js'
import {contains} from '../prototypes/frostfang/atlas/foreground.js'
import {behind,opaque,project} from '../prototypes/frostfang/atlas/projection.js'
import {crossings,deckY,quays} from '../prototypes/frostfang/atlas/moonshadow.js'
import {groundAt} from '../prototypes/frostfang/atlas/surface.js'
import {clearance,middle,spans} from '../prototypes/frostfang/atlas/frost-bridges.js'
import {north,south,plaza,highCourt} from '../prototypes/frostfang/atlas/snow-banks.mjs'
import {anvils,reach} from '../prototypes/frostfang/atlas/poses.js'
import {places} from '../prototypes/frostfang/atlas/places.js'
import {festivalPlan,streetPlans} from '../prototypes/frostfang/atlas/routes.mjs'
import {plan,traveler} from '../prototypes/frostfang/atlas/inside/floor.js'
import {festival,approachBooth,onCourse,stairTread} from '../prototypes/frostfang/atlas/sunscar-grounds.js'
import {exhibition,finish} from '../prototypes/frostfang/atlas/sunscar-race.js'
import {fileURLToPath} from 'node:url'
import sharp from 'sharp'
import {startRounds} from '../prototypes/frostfang/atlas/life.js'
import {roomWorker,streetWorkers} from '../prototypes/frostfang/atlas/street-art.mjs'
import {forgeStation} from '../prototypes/frostfang/atlas/trades.js'

function walk(nav,from,to,label) {
  const actor={...from}
  for(const target of nav.route(from,to)){
    // Exercise the same small collision steps as a real street approach.
    for(let n=0;distance(actor,target)>.5;n++){
      assert.ok(n<500,label+' stalled')
      const dx=target.x-actor.x,dy=target.y-actor.y,len=Math.hypot(dx,dy)
      stride(actor,nav,dx,dy,len,Math.min(4.8,len))
      assert.ok(nav.open(actor.x,actor.y),label+' entered a solid')
    }
  }
  assert.ok(distance(actor,to)<1,label+' unreachable')
}

// These are landmarks someone can actually walk up to. Check the emitted
// mask after packing as well as the approach on either side of the object.
const fixtures={
  frostfang:[[604,538],[375,534],[696,682],[280,538],[937,538],[1283,536],[696,310],[825,310],
    [641,356],[625,429],[671,454],[687,457],[835,457],[862,450],[713,747],[815,860]],
  central:[[528,466],[528,706],[875,459],[940,735],[461,732],[590,405],[812,405],[526,772],[877,768]],
  'ashen-leaf':[[174,426],[222,478],[672,485],[748,544],[1208,483],[1260,538]],
  stormveil:[[213,521],[260,514],[290,331],[465,261],[320,730],[183,444],[256,428],[745,698],[839,107],[599,266]],
  moonshadow:[[559,198],[753,198],[649,556],[878,556],[805,775],[1007,775],[560,247],[859,603],[1009,829],[965,707],[800,309],[903,366]],
  sunscar:[[251,855],[1141,824],[684,714],[902,710],[1064,629],[777,603],[943,919],
    [1055,524],[1331,517],[1100,819],[1308,831],[440,820]]
}
const behindFixtures={
  frostfang:[[581,503,615,503],[270,503,346,503],[694,490,829,490],[1265,508,1300,510]],
  central:[[480,660,561,660],[841,659,918,659],[647,482,754,413]],
  'ashen-leaf':[[198,394,198,494],[710,458,710,565],[1234,467,1234,551]],
  stormveil:[[277,464,439,464],[306,311,443,270],[845,727,843,563]],
  moonshadow:[[495,225,798,225],[606,584,917,584],[745,810,1061,810]],
  sunscar:[[726,715,824,696],[763,459,769,305],[734,797,734,942]]
}

function customers(layout,nav){
  const scene={layout,things:layout.scenery(),people:[],player:{...layout.spawn},seconds:0,sky:{},weather:{}}
  const doors=buildStreet(scene)
  for(const door of layout.doors)doors.get(door.id).landing=nav.nearest(doorstep(layout.key,door))
  scene.world={doors,onScreen:()=>true,step(){}}
  const locals=residents(scene,nav,{},24)
  const visitors=scene.people.filter(p=>p.order)
  assert.equal(visitors.length,2)
  const ordered=new Set(),entered=new Set(),returned=new Set()
  for(let n=0;n<3400&&returned.size<visitors.length;n++){
    scene.seconds+=.05
    locals.update(.05)
    for(const p of visitors){
      assert.ok(nav.open(p.x,p.y),p.order.id+' customer crossed an obstacle')
      if(!p.entry&&p.leg===1&&p.wait>0&&!p.moving&&!p.hidden){
        const stall=doors.get(p.order.id)
        assert.ok(!stall.panels&&distance(p,stall.landing)<31,p.order.id+' must keep its open counter')
        ordered.add(p)
      }
      if(!p.entry)continue
      const door=doors.get(p.entry.door.id)
      assert.ok(ordered.has(p)&&door.panels&&distance(p,door.landing)<12,'customer needs a doorway')
      if(!p.entry.out)entered.add(p)
      else if(entered.has(p))returned.add(p)
    }
  }
  assert.equal(returned.size,visitors.length,layout.key+' customer stalled')
}

function checkBorder(nav,scale,points){
  for(let i=1;i<points.length;i++){
    const [x,y]=points[i-1],[u,v]=points[i]
    const n=Math.ceil(Math.hypot(x-u,y-v)*scale)
    for(let j=0;j<=n;j++){
      const a=x+(u-x)*j/n,b=y+(v-y)*j/n
      assert.ok(!nav.open(a*scale,b*scale),'gap in raised edge at '+[a,b])
    }
  }
}

// Routes are measured on the finished paving. A successful detour through
// the rest of town does not prove that this particular landing is open.
function checkLane(nav,key,scale,points){
  const lane=points.map(([x,y])=>({x:x*scale,y:y*scale}))
  for(let i=1;i<lane.length;i++){
    const a=lane[i-1],b=lane[i]
    const label=key+' landing '+points[i-1]+' to '+points[i]
    assert.ok(nav.clear(a,b)&&nav.clear(b,a),label)
    walk(nav,a,b,label)
    walk(nav,b,a,label)
  }
}

// A free route can still run under an unrelated foreground contour.
// Sample the visible body on the center of each open flight and deck.
function checkView(map,town,points){
  const {key,scale}=map
  for(let i=1;i<points.length;i++){
    const [x,y]=points[i-1],[u,v]=points[i]
    const n=Math.ceil(Math.hypot(x-u,y-v)*scale)
    for(const [front,...p] of town.covers){
      if(front<=Math.min(y,v))continue
      const xs=p.filter((_,j)=>!(j%2))
      if(Math.min(...xs)>Math.max(x,u)+4/scale||Math.max(...xs)<Math.min(x,u)-4/scale)continue
      for(let j=0;j<=n;j++){
        const a=x+(u-x)*j/n,b=y+(v-y)*j/n
        if(b>=front)continue
        for(const dx of [-3,0,3])for(let h=4;h<=30;h+=2){
          if(contains(p,a+dx/scale,b-h/scale))assert.fail(key+' body clipped at '+[a,b]+' by '+p)
        }
      }
    }
  }
}

function checkGround(map,nav,town){
  const {key,scale}=map
  for(const [x,y] of fixtures[key]){
    const u=x*scale,v=y*scale
    assert.ok(!nav.open(u,v),key+' walkable post base '+[x,y])
    // Simulate a long key press into this base, including a late frame.
    const start=nav.nearest({x:u,y:v})
    const actor={...start}
    const d=Math.hypot(u-start.x,v-start.y)
    stride(actor,nav,u-start.x,v-start.y,d,d+24)
    const beyond=(actor.x-u)*(u-start.x)+(actor.y-v)*(v-start.y)
    assert.ok(beyond<=0&&nav.open(actor.x,actor.y),key+' crossed fixture '+[x,y])
  }
  for(const [x,y,u,v] of behindFixtures[key]){
    const a={x:x*scale,y:y*scale},b={x:u*scale,y:v*scale}
    const from=nav.nearest(a),to=nav.nearest(b)
    assert.ok(distance(from,a)<9&&distance(to,b)<9,key+' blocked approach '+[x,y])
    let at=from,cost=0
    for(const dest of nav.route(from,to)){
      cost+=distance(at,dest)
      at=dest
    }
    assert.ok(cost<distance(from,to)*1.3,key+' detour '+[x,y])
    walk(nav,from,to,key+' crossing')
  }
  for(const [x,y] of town.posts)
    assert.ok(!nav.open(x*scale,y*scale),key+' open lamp or pole '+[x,y])
  if(key==='frostfang'){
    for(const x of [704,817])assert.ok(!nav.open(x*scale,294*scale),'open stair lamp')
    assert.equal([...north,...south].flat().filter(([, ,socket])=>socket).length,14)
    for(const line of [...north,...south,...plaza,...highCourt])checkBorder(nav,scale,line)
  }
  if(key==='central'){
    checkView(map,town,[[701,519],[701,395]])
    for(const lane of [
      [[701,956],[701,388]],[[627,507],[627,390]],[[775,507],[775,390]],
      [[452,660],[939,660]],[[448,818],[947,818]],[[490,391],[911,391]]
    ])checkLane(nav,key,scale,lane)
    for(const sign of [-1,1]){
      const x=d=>701+sign*d
      for(const line of [
        [[559,457],[175,457],[163,453],[131,431],[106,414]],
        [[174,693],[174,778]],[[210,739],[237,739]]
      ])checkBorder(nav,scale,line.map(([d,y])=>[x(d),y]))
    }
    const surface=y=>groundAt(map,{x:701*scale,y:y*scale}).surface
    assert.equal(surface(608),'stone')
    assert.equal(surface(449),'stairs')
  }
  if(key==='stormveil'){
    checkView(map,town,[[407,466],[250,466],[236,500],[237,518],[252,553],[291,607],[321,654]])
    assert.ok(nav.open(317*scale,691*scale),'suspended lamp blocks the quay')
    // Keep the blue cloth itself in front of the quay.
    assert.ok(town.covers.some(([front,...p])=>front>681&&contains(p,254,641)))
    for(const line of [
      [[269,305],[313,303],[352,294],[381,285],[405,274],[433,257],[446,242],[462,216]],
      [[279,465],[372,467],[445,465]],
      [[234,478],[237,518],[252,553],[291,607],[321,654],[306,672],[296,676],[301,718]],
      [[748,231],[745,254],[705,352],[706,366]],
      [[1274,241],[1273,256],[1241,354],[1239,374]],
      [[850,575],[850,709]]
    ])checkLane(nav,key,scale,line)
    for(const edge of [
      [[285,290],[320,286],[356,278],[383,268],[405,257],[415,247]],
      [[290,321],[330,314],[368,305],[402,293],[433,278],[457,267]],
      [[299,454],[434,452]],[[287,480],[435,480]],
      [[213,521],[225,552],[243,579],[265,610],[292,657]],
      [[260,514],[280,552],[306,593],[331,628],[350,651]],
      [[699,250],[664,349]],[[784,250],[750,350]],[[1234,253],[1197,350]],
      [[1316,258],[1291,354]],[[770,592],[744,697]],[[930,592],[960,697]]
    ])checkBorder(nav,scale,edge)
  }
  if(key==='ashen-leaf'){
    for(const [x,t,b,r] of [[198,426,475,24],[710,480,545,38],[1234,484,535,26]]){
      checkView(map,town,[[x,t-8],[x,b+10]])
      for(const side of [-1,1]){
        checkBorder(nav,scale,[[x+side*r,t],[x+side*r,b]])
        const inner=x+side*(r-13)
        checkLane(nav,key,scale,[[inner,t-9],[inner,b+11]])
      }
    }
    checkLane(nav,key,scale,[[510,338],[510,304]])
    checkLane(nav,key,scale,[[758,887],[758,990]])
  }
  if(key==='moonshadow'){
    for(const line of [
      [[502,223],[559,225],[601,216],[656,211],[698,214],[753,225],[791,225]],
      [[576,583],[649,582],[710,573],[763,569],[818,573],[878,582],[926,584]],
      [[736,809],[805,806],[856,796],[906,792],[956,796],[1007,806],[1073,805]],
      [[458,864],[458,997]]
    ])checkLane(nav,key,scale,line)
    for(const span of crossings){
      // A boot may disappear behind the finial, never the air above it.
      for(const side of [-1,1]){
        const edge=span.y+side*span.half
        const [height,roof,sill]=span.lights[side<0?0:1]
        for(const x of [span.x-span.r,span.x+span.r]){
          const covered=y=>town.covers.some(([front,...p])=>front>=edge&&contains(p,x,y))
          assert.ok(covered(edge-(roof+sill)/2))
          assert.ok(!covered(edge-height-2))
        }
      }
      const center=Array.from({length:17},(_,i)=>{
        const x=span.x+(i-8)*(span.r-17)/8
        return [x,deckY(span,x)]
      })
      checkView(map,town,center)
      for(const side of [-1,1]){
        const rail=[],lane=[]
        for(let n=-8;n<=8;n++){
          const x=span.x+(span.r-11)*n/8
          const y=deckY(span,x)
          rail.push([x,y+span.half*side])
          lane.push([x,y+9*side])
        }
        checkBorder(nav,scale,rail)
        checkLane(nav,key,scale,lane)
      }
    }
    for(const side of [1,2]){
      for(let i=1;i<quays.length;i++){
        const a=quays[i-1],b=quays[i]
        if(![198,556,775].includes(a[0]))checkBorder(nav,scale,[[a[side],a[0]],[b[side],b[0]]])
      }
    }
  }
  for(const item of town.uprights){
    const {center}=foundation(item)
    assert.equal(center,item.root,key+' shifted upright')
    const back=key==='central'?25:2
    assert.ok(!nav.open(center,item.y-back*scale),key+' open post or plinth '+[item.root,item.y])
  }
  if(anvils[key]){
    const [x,y]=anvils[key].map(n=>n*scale)
    assert.ok(!nav.open(x,y)&&nav.open(x,y+12),key+' forge')
    walk(nav,map.spawn,{x,y:y+12},key+' smith')
  }
  for(const [front,...vertices] of town.covers){
    assert.ok(Number.isFinite(front)&&vertices.length>=6&&vertices.length%2===0&&vertices.every(Number.isFinite))
  }
  for(const station of town.counters)for(const i of [0,3]){
    const x=station[i]+station[i+2]*reach,y=station[i+1]
    const ground=groundAt(map,{x,y})
    assert.ok(!nav.open(x,y)&&!ground.bridge&&!ground.step&&ground.surface!=='water',key+' counter '+[x,y])
  }
  if(key==='sunscar'){
    checkView(map,town,[[769,301],[769,478]])
    for(const lane of [
      [[769,301],[769,531]],[[745,465],[748,340]],[[790,343],[790,471]],
      [[688,568],[688,606]],[[699,568],[699,606]],
      [[654,302],[888,302]],[[301,853],[301,810]],[[736,736],[736,952]],
      [[490,540],[582,567],[657,606],[711,646],[730,668],[765,668]],
      [[780,669],[820,669],[873,621],[951,590],[1134,551],[1221,543]],
      [[771,522],[713,545],[695,574],[689,599],[695,640],[736,660],[780,669]],
      [[778,521],[830,539],[857,559],[884,599],[852,650],[816,669],[780,669]],
      [[458,851],[684,851]],[[787,852],[1198,852]]
    ])checkLane(nav,key,scale,lane)
    for(const edge of [
      [[620,317],[650,326],[698,330],[729,333],[731,387],[727,411],[706,453]],
      [[920,317],[890,326],[842,330],[811,333],[809,387],[813,411],[834,453]],
      [[710,588],[732,579],[732,564],[778,558],[829,565],[826,580],[848,589],[848,601],
        [830,612],[833,631],[802,630],[778,646],[754,629],[722,629],[728,610],[710,599],[710,588]],
      [[693,487],[701,518],[683,546],[668,567]],[[851,482],[844,510],[867,545],[902,574]]
    ])checkBorder(nav,scale,edge)
    assert.equal(stairTread(770,308),0)
    assert.ok(stairTread(770,370)>stairTread(770,418))
    assert.ok(stairTread(302,826)>0)
    assert.equal(stairTread(744,789),0)
    return
  }
  for(const item of map.scenery()){
    const {center}=foundation(item)
    if(item.arch)continue
    assert.ok(!nav.open(center,item.y),key+' open footing '+item.key)
  }
  for(const view of map.views)assert.ok(nav.open(view.x*scale,view.y*scale),view.name+' lookout closed')
}

test('FrostFang keeps all three bridge decks clear from threshold to threshold',async()=>{
  const map=places.frostfang,k=map.scale
  const {town}=streetPlans(map.key,map,true)
  const nav=navigation(map.scenery(),map,town)
  const world=(x,y)=>({x:x*k,y:y*k})
  const tile=new Map()
  for(const key of ['cedarBridge','lanternBridge']){
    const image=new URL('../prototypes/frostfang/atlas/art/fixtures/'+key+'.webp',import.meta.url)
    tile.set(key,await sharp(fileURLToPath(image)).extractChannel('alpha').raw().toBuffer({resolveWithObject:true}))
  }
  assert.equal(spans.length,3)
  for(const span of spans){
    const {key,y:top,h,w,from,to,rails}=span
    const {data,info}=tile.get(key)
    const south=rails.at(-1)[0],north=rails[0][0]
    const a=world(middle(span,north),north-13),b=world(middle(span,south),south+13)
    assert.ok(nav.clear(a,b),key+' center lane')
    checkView(map,town,[[middle(span,north),north],[middle(span,south),south]])
    walk(nav,a,b,key+' south')
    walk(nav,b,a,key+' north')
    for(let y=north;y<=south;y++){
      const center=middle(span,y),p=world(center,y)
      const r=clearance(span,y)
      assert.ok(nav.open(p.x,p.y))
      const level=groundAt(map,p)
      assert.equal(level.surface==='wood',y>from&&y<to)
      for(const sign of [-1,1]){
        // Anchor both edges in the visible timber, including the angled
        // outer spans. A boot must stop before it reaches that edge.
        const x=center+(r+3)*sign
        const pixel=Math.floor((y-top)/h*info.height)*info.width+Math.floor((.5+(x-center)/w)*info.width)
        assert.ok(data[pixel]>200,key+' rail misses artwork '+[x,y])
        assert.ok(!nav.open(x*k,y*k),key+' open rail '+[x,y])
        assert.ok(nav.open((center+sign*(key==='cedarBridge'?9:29))*k,y*k),key+' pinched deck '+[center,y])
        if(y>=534&&y<=659){
          const actor={...p}
          stride(actor,nav,sign,0,1,128)
          const gap=r-Math.abs(actor.x/k-center)
          assert.ok(gap>1&&gap<10,key+' boot stopped '+gap+' from rail at '+y)
        }
      }
    }
    for(const row of town.counters)for(const i of [0,3]){
      const x=(row[i]+row[i+2]*reach)/k,y=row[i+1]/k
      assert.ok(y<north-9||y>south+9||Math.abs(x-middle(span,y))>clearance(span,Math.min(south,Math.max(y,north)))+6,
        key+' cargo in entrance')
    }
  }
})

test('players face their actual direction in every gait, including a slide along a wall',()=>{
  const headings=[[0,1],[1,1],[1,0],[1,-1],[0,-1],[-1,-1],[-1,0],[-1,1]]
  const banks=headings.map((_,face)=>Object.fromEntries(['idle','walk','run'].map((gait,i)=>{
    const image={face,gait,width:90,height:60}
    return [gait,{image,cell:[45,90],firstCell:face*9+i*3,cols:9,count:3,
      origins:[[-20,-74],[-21,-77],[-22,-79]],times:[0,.3,.6],period:1}]
  })))
  const player={},equipped={banks,height:80}
  const draws=[],pen={drawImage(...args){draws.push(args)}}
  const road={open:()=>true},wall={open:x=>x===0}
  for(const [face,[dx,dy]] of headings.entries()){
    const hero={x:0,y:0,phase:.42}
    stride(hero,road,dx,dy,Math.hypot(dx,dy),8)
    assert.equal(hero.face,face)
    for(const [i,gait] of ['idle','walk','run'].entries()){
      hero.moving=i!==0
      hero.run=i===2
      for(const size of [34,108]){
        drawPlayer(pen,{player,equipped},banks,hero,size,.39,false)
        const [sheet,x,y,w,h,ax,ay,cw,ch]=draws.pop()
        assert.equal(sheet,banks[face][gait].image)
        assert.deepEqual([x,y,w,h],[30,0,30,60])
        assert.ok(Math.abs(ax+21*size/80)<1e-6&&Math.abs(ay+77*size/80)<1e-6)
        assert.equal(cw/ch,.5)
        drawPlayer(pen,{player},banks,hero,size,.39,false)
        const [fallback,sx,sy]=draws.pop()
        assert.equal(fallback,player)
        assert.deepEqual([sx,sy],[(i*3+1)*45,face*90])
      }
    }
  }
  const hero={x:0,y:0}
  stride(hero,wall,1,-1,Math.SQRT2,6)
  assert.ok(hero.y<0&&hero.x===0)
  assert.equal(hero.face,4)
  stride(hero,wall,1,0,1,6)
  assert.equal(hero.face,2)
})

test('a portrait stride changes scale about the planted foot on the street and indoors',()=>{
  const image={width:96,height:122}
  const run={image,count:1,cell:[96,122],origins:[[-43,-119]],poseSize:1.1}
  const equipped={banks:[{run}],height:135}
  for(const size of [34,108]){
    const pen={drawImage(source,sx,sy,sw,sh,x,y,w,h){
      assert.equal(source,image)
      assert.deepEqual([sx,sy,sw,sh],[0,0,96,122])
      assert.ok(Math.abs(h-size*122*1.1/135)<1e-6)
      assert.ok(Math.abs(x+43*w/96)<1e-6)
      assert.ok(Math.abs(y+119*h/122)<1e-6)
    }}
    drawPlayer(pen,{equipped},[],{face:0,moving:true,run:true,phase:0},size,0,false)
  }
})

test('only visible poses are cropped, bounded and released with their street',()=>{
  const previous=globalThis.OffscreenCanvas
  const life=new AbortController(),tiles=new Set(),frames=[]
  const c={drawImage(...args){frames.push(args)}}
  const hero={naturalWidth:2304,naturalHeight:1440}
  const walker={naturalWidth:768,naturalHeight:960}
  const alternate={naturalWidth:1536,naturalHeight:960}
  let lost=false
  try{
    globalThis.OffscreenCanvas=class {
      getContext(){
        return {drawImage:(sheet,x,y,width,height)=>{
          this.crop={sheet,x,y,width,height,close(){assert.ok(tiles.delete(this))}}
        }}
      }
      transferToImageBitmap(){
        if(lost)throw Error('Offscreen context lost')
        tiles.add(this.crop)
        return this.crop
      }
    }
    const register=poseCache(life.signal,true)
    register('player',hero)
    register('patrol-walk',walker)
    register('player',alternate)
    const resident={naturalWidth:720,naturalHeight:144}
    const fox={naturalWidth:576,naturalHeight:720}
    register('courier',resident)
    register('ember-fox',fox)
    assert.equal(tiles.size,0)
    for(let i=0;i<2;i++)drawCell(c,walker,96,192,96,96,-17,-12,34,12,64)
    assert.equal(tiles.size,1)
    assert.equal(frames[0][0],frames[1][0])
    assert.equal(frames[0][0].sheet,walker)
    assert.deepEqual(frames[0].slice(1),[0,64,96,32,-17,-12,34,12])
    drawCell(c,alternate,1440,864,96,96,-12,-22,26,26)
    assert.equal(frames.at(-1)[0].sheet,alternate)
    for(const [sheet,x,y] of [[resident,576,0],[fox,432,576],[fox,0,0]]){
      drawCell(c,sheet,x,y,144,144,-17,-34,34,34)
      const cell=frames.at(-1)[0]
      assert.deepEqual([cell.sheet,cell.x,cell.y],[sheet,x,y])
      drawCell(c,sheet,x,y,144,144,-17,-34,34,34)
      assert.equal(frames.at(-1)[0],cell)
    }
    assert.equal(tiles.size,5)
    const forge={naturalWidth:960,naturalHeight:528}
    register('forge',forge)
    drawCell(c,forge,768,264,192,264,-13.2,-33.825,26.4,36.3)
    const strike=frames.at(-1)[0]
    assert.equal(strike.sheet,forge)
    assert.deepEqual([strike.x,strike.y,strike.width,strike.height],[768,264,192,264])
    assert.deepEqual(frames.at(-1).slice(1),[0,0,192,264,-13.2,-33.825,26.4,36.3])
    // An invalid source cell cannot alias the next sheet in the cache.
    drawCell(c,resident,720,0,144,144,-17,-34,34,34)
    assert.equal(frames.at(-1)[0],resident)
    for(let i=0;i<160;i++){
      const x=i%16*144,y=Math.floor(i/16)*144
      drawCell(c,hero,x,y,144,144,-17,-34,34,34)
      const tile=frames.at(-1)[0]
      assert.equal(tile.sheet,hero)
      assert.equal(tile.x,x)
      assert.equal(tile.y,y)
      assert.ok(tiles.size<=52)
    }
    assert.equal(tiles.size,Math.floor(1024*1024/(144*144)))
    life.abort()
    assert.equal(tiles.size,0)
    const next=new AbortController()
    const again=poseCache(next.signal)
    again('player',hero)
    drawCell(c,hero,0,0,144,144,0,0,34,34)
    assert.equal(tiles.size,1)
    lost=true
    drawCell(c,hero,144,0,144,144,0,0,34,34)
    assert.equal(tiles.size,0)
    assert.deepEqual(frames.at(-1),[hero,144,0,144,144,0,0,34,34])
    next.abort()
  }finally{
    life.abort()
    if(previous===undefined)delete globalThis.OffscreenCanvas
    else globalThis.OffscreenCanvas=previous
  }
})

test('a roof can move in perspective without moving the sill or filling the gate opening',()=>{
  const base={hall:true,eave:.4}
  const item={x:180,y:310,w:160,altitude:156,base,mask:String.fromCharCode(...Array(128).fill(255))}
  for(const x of [0,450]){
    project(item,x,250,0)
    assert.equal(item.y,310)
    assert.equal(Math.sign(item.ridge),Math.sign(180-x))
    assert.equal(behind(item,{x:180,y:311}),0)
    assert.equal(behind(item,{x:180,y:246}),1)
  }
  item.mask='\0'.repeat(128)
  assert.equal(opaque(item,180,205),false)
  assert.equal(behind(item,{x:180,y:262}),0)
})

for(const [key,layout] of Object.entries(places)){
  test(key+' connects every door, service point and room exit to the gate',()=>{
    const {town,floors}=streetPlans(key,layout,true)
    const nav=navigation(layout.scenery(),layout,town)
    checkGround(layout,nav,town)
    customers(layout,nav)
    const gate=nav.nearest(layout.gate)
    assert.ok(distance(gate,layout.gate)<6)
    for(const door of layout.doors){
      const id=door.id
      const entrance=doorstep(key,door)
      const landing=nav.nearest(entrance)
      assert.ok(distance(landing,entrance)<30,id+' blocked doorstep')
      walk(nav,nav.nearest(layout.spawn),landing,id)
      walk(nav,landing,gate,id+' to gate')
      if(id==='village-home')continue
      const room=plan(key,id,floors[id])
      for(const point of ['talk',...Object.keys(room.points)]){
        const hits=[]
        const npc=traveler(room,kind=>hits.push(kind))
        for(const target of [point,'leave']){
          npc.walk(target)
          for(let n=0;n<400&&npc.goal;n++)npc.update(1/60)
        }
        assert.deepEqual(hits,[point,'leave'],id+' '+point)
      }
    }
  })
}

const strip=name=>sharp(fileURLToPath(new URL('../prototypes/frostfang/atlas/art/work/'+name+'.webp',import.meta.url)))

test('the smith, tools and anvil stay registered to the same strike and floor',async()=>{
  const {data,info}=await strip('forge').ensureAlpha().raw().toBuffer({resolveWithObject:true})
  assert.deepEqual([info.width,info.height],[960,528])
  const frameSet=new Set(),sheet={},hits=[]
  const canvas={
    save(){},restore(){},translate(){},scale(){},
    drawImage(source,x,y,w,h,dx,dy,dw,dh){
      assert.equal(source,sheet)
      assert.deepEqual([w,h],[192,264])
      assert.ok(Math.abs(dx+dw/2)<.001&&Math.abs(dy+246*dh/h)<.001,'boot anchor')
      frameSet.add(x/w+y/h*5)
      // Both boots, stump and workpiece remain opaque across the swing.
      for(const [u,v] of [[34,241],[145,241],[96,247],[107,168]])
        assert.ok(data[((y+v)*info.width+x+u)*4+3]>180)
    }
  }
  let phase=0
  const forge=forgeStation(canvas,{budget:{density:0},sound:{forge(){hits.push(phase)}}},sheet,{cast(){}})
  for(let step=0;step<240;step++){
    phase=step/120
    forge(phase)
    forge(phase)
  }
  assert.equal(frameSet.size,10)
  assert.deepEqual(hits,[.55,1.55])
  forge(6.56)
  assert.equal(hits.length,2,'resuming after a pause must not replay an old impact')
})

test('every working pose ships with its street or room',async()=>{
  const ids=new Set()
  for(const [key,layout] of Object.entries(places)){
    const street=streetWorkers(key,true)
    for(const id of street)ids.add(id)
    for(const door of layout.doors){
      if(door.id==='village-home')continue
      const id=roomWorker(key,door.id)??'forge'
      if(id==='forge')assert.ok(street.has(id))
      ids.add(id)
    }
    const people=[],stands=[]
    const {town}=streetPlans(key,layout,true)
    const advance=startRounds(layout,navigation(layout.scenery(),layout,town),people,false,stands)
    const porters=people.filter(p=>p.porter)
    for(const p of people){
      assert.ok(street.has('talk-'+p.kind)||street.has('floor-'+p.kind),p.kind)
      if(p.porter)assert.ok(street.has('carry-'+p.kind))
    }
    // No empty beat or duplicate parcel on either side of the transaction.
    const placed=new Set()
    for(let step=0;step<2400;step++){
      advance(.05)
      for(const [i,p] of porters.entries()){
        const count=Number(stands[i*2].stocked)+Number(!!p.load)+Number(stands[i*2+1].stocked)
        assert.equal(count,1,key+' '+p.kind)
        if(p.load?.frame===6&&p.y===stands[i*2+1].y&&Math.abs(p.x-stands[i*2+1].x)===9)placed.add(i)
      }
    }
    assert.equal(placed.size,porters.length)
  }
  for(const id of ids){
    const {width,height,hasAlpha}=await strip(id).metadata()
    assert.ok(hasAlpha&&height>=98&&width%4===0,id)
    if(id.startsWith('carry-'))assert.deepEqual([width,height],[432,172])
    if(id.startsWith('desk-'))assert.deepEqual([width,height],[512,128])
  }
})

test('the Sunscar terrace is reserved for the race and cannot cut off any visitor route',()=>{
  const town=festivalPlan(festival)
  const nav=navigation([],festival,town)
  checkGround(festival,nav,town)
  const stops=[festival.gate,festival.spawn,...festival.doors.map(approachBooth)]
  for(const from of stops)for(const to of stops)walk(nav,from,to,'Sunscar')
  for(const [kind,x,y,,,patrol] of festival.locals){
    assert.ok(nav.open(x,y),kind+' footing')
    let previous={x,y}
    for(const [u,v] of [...patrol??[],[x,y]]){
      assert.ok(nav.clear(previous,{x:u,y:v}),kind+' patrol')
      previous={x:u,y:v}
    }
  }
  const race=exhibition(),winners=new Set()
  for(let i=0;i<4*26*30;i++){
    race.advance(1/30)
    const first=race.order[0]
    for(const pet of race.pack){
      assert.ok(onCourse(pet.x,pet.y),pet.name+' left the circuit')
      assert.equal(nav.open(pet.x*festival.scale,pet.y*festival.scale),false)
      if(pet.progress>=finish)assert.ok(first.finished<=pet.finished)
    }
    if(first.finished)winners.add(first.id)
  }
  assert.ok(winners.size>1)
})

test('Sunscar footfalls follow lane distance through turns and stay in place on the sand',async()=>{
  const slow=exhibition(),fast=exhibition()
  const grid=slow.pack.map(p=>[p.x,p.phase])
  for(const p of slow.pack){
    const file=new URL('../prototypes/frostfang/atlas/art/sunscar/'+p.name.toLowerCase()+'.webp',import.meta.url)
    const {width,height,hasAlpha}=await sharp(fileURLToPath(file)).metadata()
    assert.ok(hasAlpha&&width%48===0&&height===width*3/8,p.name+' frame layout')
  }
  let marks=0
  for(let i=0;i<25*30;i++){
    const before=slow.pack.map(p=>({x:p.x,y:p.y,cycle:p.cycle,heading:p.heading,
      kicks:p.kicks.map(({x,y,age})=>({x,y,age}))}))
    slow.advance(1/30)
    for(let n=0;n<4;n++)fast.advance(1/120)
    for(const p of slow.pack){
      const old=before[p.i],other=fast.pack[p.i]
      assert.ok(Math.abs(p.cycle-other.cycle)<1e-8,p.name+' frame-rate drift')
      assert.ok(Math.abs(p.x-other.x)<1e-7&&Math.abs(p.y-other.y)<1e-7)
      const step=(p.cycle-old.cycle)*p.stride
      if(p.heading===old.heading&&p.y===old.y){
        assert.ok(Math.abs(step-Math.abs(p.x-old.x))<1e-7,p.name+' sliding on a straight')
      }else{
        // Undo perspective to measure the chord travelled on this bend.
        const ratio=(24+120*p.lane)/(11.5+52*p.lane)
        const chord=Math.hypot(p.x-old.x,(p.y-old.y)*ratio)
        assert.ok(Math.abs(step-chord)<.012,p.name+' sliding in a bend')
      }
      for(const [k,mark] of p.kicks.entries()){
        if(mark.age>=.37||mark.age<old.kicks[k].age)continue
        assert.equal(mark.x,old.kicks[k].x)
        assert.equal(mark.y,old.kicks[k].y)
        marks++
      }
    }
  }
  assert.ok(marks>100)
  for(const p of slow.pack){
    assert.ok(!p.running&&!p.windup&&p.finished)
    assert.ok(Math.abs(p.x-grid[p.i][0])<1e-6&&Math.abs(p.phase-grid[p.i][1])<1e-6)
  }
  assert.deepEqual(slow.order.map(p=>p.id),fast.order.map(p=>p.id))
})
