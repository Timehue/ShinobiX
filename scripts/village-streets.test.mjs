import {test} from 'node:test'
import assert from 'node:assert/strict'
import {navigation,distance,stride} from '../prototypes/frostfang/path.js'
import {doorstep} from '../prototypes/frostfang/atlas/architecture.js'
import {places} from '../prototypes/frostfang/atlas/places.js'
import {streetPlans} from '../prototypes/frostfang/atlas/routes.mjs'
import {plan,traveler} from '../prototypes/frostfang/atlas/inside/floor.js'
import {festival,approachBooth,onCourse} from '../prototypes/frostfang/atlas/sunscar-grounds.js'
import {exhibition,finish} from '../prototypes/frostfang/atlas/sunscar-race.js'
import {bodyPose,poseArms} from '../prototypes/frostfang/atlas/poses.js'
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

for(const [key,layout] of Object.entries(places)){
  test(key+' connects every door, service point and room exit to the gate',()=>{
    const {town,floors}=streetPlans(key,layout,true)
    const nav=navigation(layout.scenery(),layout,town)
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

test('the Central smith keeps the hammer and tongs in hand through a full strike and a greeting',()=>{
  // Record the tool transforms from the drawing pass, independently of the arm solver.
  const tools=[]
  const canvas={
    save(){},restore(){},scale(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},ellipse(){},fill(){},fillRect(){},
    translate(x,y){this.origin=[x,y]},
    rotate(angle){tools.push([...this.origin,angle])}
  }
  let hits=0
  const forge=forgeStation(canvas,{budget:{density:0},sound:{forge(){hits++}}})
  const length=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
  for(let step=0;step<240;step++){
    const {face,dy,tilt,left,right,held}=forge(step/120,step>=120?1:0)
    const body=bodyPose('coast-sovereign-smith',face,0,dy,tilt,false)
    const {near,far}=poseArms(body,left,right)
    tools.length=0
    held()
    assert.equal(tools.length,2)
    for(const [arm,tool] of [[near,tools[1]],[far,tools[0]]]){
      assert.ok(length(arm.shoulder,arm.elbow)<5.17,'upper sleeve')
      assert.ok(length(arm.elbow,arm.hand)<5.17,'forearm')
      assert.equal(length(arm.hand,tool),0,'grip follows the hand')
      assert.equal(arm.angle,tool[2],'wrist turns with tool')
    }
  }
  assert.equal(hits,2,'one impact per swing')
})

test('the Sunscar terrace is reserved for the race and cannot cut off any visitor route',()=>{
  const grid=navigation([],festival)
  grid.connect(festival.spawn)
  const nav=navigation([],festival,grid.pack())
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
