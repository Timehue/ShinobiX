import {test} from 'node:test'
import assert from 'node:assert/strict'
import {navigation,distance,stride} from '../prototypes/frostfang/path.js'
import {buildStreet,doorstep} from '../prototypes/frostfang/atlas/architecture.js'
import {residents} from '../prototypes/frostfang/atlas/routines.js'
import {drawCell,drawPlayer,poseCache} from '../prototypes/frostfang/atlas/actor-sheet.js'
import {foundation} from '../prototypes/frostfang/atlas/foundations.js'
import {behind,opaque,project} from '../prototypes/frostfang/atlas/projection.js'
import {groundAt} from '../prototypes/frostfang/atlas/surface.js'
import {clearance,middle,spans} from '../prototypes/frostfang/atlas/frost-bridges.js'
import {anvils,reach} from '../prototypes/frostfang/atlas/poses.js'
import {places} from '../prototypes/frostfang/atlas/places.js'
import {festivalPlan,streetPlans} from '../prototypes/frostfang/atlas/routes.mjs'
import {plan,traveler} from '../prototypes/frostfang/atlas/inside/floor.js'
import {festival,approachBooth,onCourse} from '../prototypes/frostfang/atlas/sunscar-grounds.js'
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
  frostfang:[[599,525],[366,517],[696,682],[280,538],[943,529],[1279,522],[696,310],[825,310]],
  central:[[528,466],[528,706],[875,459],[940,735],[461,732]],
  'ashen-leaf':[[189,427],[268,452],[654,537],[721,556],[626,546],[1156,491]],
  stormveil:[[320,730],[183,444],[256,428],[745,698],[839,107],[599,266]],
  moonshadow:[[560,247],[859,603],[1009,829],[965,707],[800,309],[903,366]],
  sunscar:[[251,855],[1141,824],[684,714],[902,710],[1064,629],[777,603],[943,919],
    [1055,524],[1331,517],[1100,819],[1308,831],[440,820]]
}
const behindFixtures={
  frostfang:[[581,503,615,503],[270,503,346,503],[694,490,829,490],[1265,508,1300,510]],
  central:[[480,660,561,660],[841,659,918,659],[647,482,754,413]],
  'ashen-leaf':[[219,414,163,491],[753,459,672,560],[1200,471,1276,555]],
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
    for(const [name,n] of Object.entries({upright:14,stoneLamp:4}))
      assert.equal(town.uprights.filter(item=>item.key===name).length,n,name)
  }
  for(const item of town.uprights){
    const {center}=foundation(item)
    assert.equal(center,item.root,key+' shifted upright')
    const back=key==='central'?25:item.key==='stoneLamp'?12:key==='frostfang'?5:2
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
  if(key==='sunscar')return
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
    assert.equal(tiles.size,0)
    for(let i=0;i<2;i++)drawCell(c,walker,96,192,96,96,-17,-12,34,12,64)
    assert.equal(tiles.size,1)
    assert.equal(frames[0][0],frames[1][0])
    assert.equal(frames[0][0].sheet,walker)
    assert.deepEqual(frames[0].slice(1),[0,64,96,32,-17,-12,34,12])
    drawCell(c,alternate,1440,864,96,96,-12,-22,26,26)
    assert.equal(frames.at(-1)[0].sheet,alternate)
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
