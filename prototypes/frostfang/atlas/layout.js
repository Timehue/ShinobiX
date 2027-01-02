// Locations in the city plans are measured on the background paintings.
// All collision, movement and sprite positions use sector-sized world units.
export function plan(spec) {
  const {scale,plots,decor,views,entrance,locals,gate:opening}=spec
  const pos=(x,y)=>({x:x*scale,y:y*scale})
  const gate=pos(...opening)
  const doors=Object.entries(plots).map(([id,[x,y,w,h,story,sign]])=>({
    key:id,id,...pos(x,y),w:w*scale,h:h*scale,story,sign,
  }))
  const ornaments=decor.map(([key,x,y,w,h,flip=false])=>({
    key,...pos(x,y),w:w*scale,h:h*scale,flip,
    tree:['greenery','maple','pine','wisteria','lamp','banner','stormCoil','dockCoil','apple','cedars','standard','sun-lantern','royal-guard'].includes(key)
  }))
  const arch={key:'gate',...gate,w:opening[2]*scale,h:opening[3]*scale,arch:true}
  const scenery=()=>[...doors,...ornaments,arch].sort((a,b)=>a.y-b.y)
  const inside=(u,v)=>{
    const x=u/scale, y=v/scale
    if(y>spec.wall)return y<=opening[1]+12 && Math.abs(x-opening[0])<(y>opening[1]-54?21:37)
    return spec.land(x,y)
  }
  const pauses=[...views,...(spec.pauses??[])]
  const people=locals.map(([kind,x,y,face,flip,patrol])=>
    [kind,x*scale,y*scale,face,flip,patrol?.map(([a,b])=>[a*scale,b*scale])])

  // Each route uses the same collision field as direct taps. Extra points
  // choose a scenic street or a particular bridge when there is a shortcut.
  function circuit(player,nav) {
    const path=[]
    for(const step of spec.tour) {
      const stop=typeof step==='string' ? pauses.find(v=>v.name===step) : null
      const door=typeof step==='string' && !stop ? doors.find(s=>s.id===step) : null
      const to=door ? {x:door.x,y:door.y+17} : stop ? pos(stop.x,stop.y) : pos(...step)
      const leg=nav.route(path.at(-1)??player,to)
      if(stop && leg.length)leg.at(-1).pause=stop
      path.push(...leg)
    }
    return path
  }
  return {
    ...spec.gazetteer,scale,gate,doors,views,scenery,inside,circuit,locals:people,
    width:spec.size[0]*scale,height:spec.size[1]*scale,
    spawn:pos(...spec.start),arrival:pos(...entrance),
    district:p=>spec.area(p.x/scale,p.y/scale),
    sights:spec.sights??[],pauses,caption:spec.caption,walk:spec.walk,
  }
}

// Interpolate the two quays to avoid invisible corners on winding banks.
export function banks(sections,y) {
  let i=1
  while(i<sections.length-1 && y>sections[i][0])i++
  const [y0,l0,r0]=sections[i-1], [y1,l1,r1]=sections[i]
  const t=Math.max(0,Math.min((y-y0)/(y1-y0),1))
  return [l0+t*(l1-l0),r0+t*(r1-r0)]
}

export function vista(name,x,y,focus,label,hit,face,line,icon) {
  const [cx,cy,w,h]=hit
  return {name,x,y,focus,label,face,line,icon,
    hit:(u,v)=>Math.abs(u-cx)<w/2 && Math.abs(v-cy)<h/2}
}
// In painting coordinates a channel can be a river, footbridge or stair.
// Its ends keep their own width, even where the road turns a corner.
export function channel(x,y,points) {
  if(x<points[0][0] || x>points.at(-1)[0])return false
  const [center,half]=banks(points,x)
  return Math.abs(y-center)<=half
}
