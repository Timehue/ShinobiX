// World units relative to the character's planted foot. All five facings
// use the idle sheet's shoulders. Mirroring the entire pose supplies the
// remaining three directions, including the grip and its load.
const turn=[0,.72,1,.74,0]
const near=[-4.1,-3.3,-.6,2.6,4.1]
const far=[4.2,3.6,1.5,-1.6,-4.1]
const mix=(a,b,t)=>a+(b-a)*t
const between=(a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t)]
export const reach=9
export const goods={
  'hotbox':     {w:6.9,h:4.7,table:9.7},
  'gift':       {w:6.3,h:5.4,table:9.5},
  'fox-mask':   {w:5.2,h:5.8,table:9.3},
  'votive':     {w:6.4,h:4.3,table:9.8},
  'dyed-silk':  {w:7.6,h:4.7,table:9.4},
  'log-bundle': {w:12.7,h:4.3,table:9.1},
  'fruit':      {w:7.8,h:5.5,table:6.9,handle:4.8},
  'fish-basket':{w:7.5,h:6.9,table:6.1,handle:5.5},
}

// The crate and the hands share the exact same resting point.
export function stock(cargo,x=0) {
  const {w,h,table,handle}=goods[cargo]
  return {cargo,x,y:-table-h/2,w,h,angle:0,handle}
}

export function contact(prop,u,v) {
  const {x,y,angle}=prop
  return [x+u*Math.cos(angle)-v*Math.sin(angle),y+u*Math.sin(angle)+v*Math.cos(angle)]
}

// Solve the two sleeve segments from shoulder and grip, with the elbow
// bending down and away from the body. Foreshorten the projected arm
// when it points towards the viewer.
export function sleeve(shoulder,hand,bend,extension,grip) {
  const dx=hand[0]-shoulder[0],dy=hand[1]-shoulder[1]
  const d=Math.max(.01,Math.hypot(dx,dy))
  const rise=Math.sqrt(Math.max(0,extension**2-d*d*.25))*bend
  const elbow=[shoulder[0]+dx*.5-rise*dy/d,shoulder[1]+dy*.5+rise*dx/d]
  return {shoulder,elbow,hand,grip}
}

export function poseFor(p) {
  const facing=p.face, profile=turn[facing]
  const job=p.load??p.relay
  const task=p.activity, type=task?.type
  const t=task?.time??0
  const walk=p.moving?p.phase*Math.PI*2:0
  const stride=p.moving?Math.cos(walk):0
  const pulse=p.moving?Math.sin(2*walk-1.3):0
  const lean=job?.lower??0
  const seated=type==='rest'
  const sweep=type==='sweep'
  const brushing=sweep && t%6.8<4.8
  const stroke=brushing?Math.sin(Math.PI*(t%6.8)*1.25-Math.PI/2):-1
  const speaking=type==='chat' && t%7<3.15
  const choosing=type==='shop' && t%8<4
  const gesturing=speaking||choosing
  const emphasis=gesturing?Math.sin(Math.PI*(t%(speaking?7:8))/(speaking?3.15:4))**2:0
  const bend=sweep?.15+.062*stroke:seated?.13+.018*Math.sin(t*1.2):.06*emphasis
  const tilt=bend+lean*.38+(p.nod??0)*.135+profile*(job?.cargo==='log-bundle'?.06:.017)*(p.moving?1:0)
  const dx=(p.moving?.32*Math.sin(walk):0)*(1-profile*.65)
  const dy=seated?3.7+.13*Math.sin(t*1.85):.39*pulse+1.2*lean+(p.nod??0)*.3
  const shoulder=x=>[x+dx+9.4*Math.sin(tilt),-20.7+dy+9.4*(1-Math.cos(tilt))+x*Math.sin(tilt)]
  const a=shoulder(near[facing]),b=shoulder(far[facing])
  const loose=(s,sign)=>[s[0]+sign*(.7+profile*stride*2.45),s[1]+9-Math.abs(stride)*.48]
  const out=facing>=3?1:-1
  let front=loose(a,out),back=loose(b,-out)
  let grip='loose',other='loose',item,broom,strap=p.bag

  if(job){
    const {cargo,offer=0,lower=0,hold=1,turning=0}=job
    const {w,h,handle}=goods[cargo]
    const log=cargo==='log-bundle'
    const shelf=stock(cargo,reach)
    const balance=.6*pulse+dy
    let x=profile*6.45+dx,y=-17.4+balance*.48,angle=0
    let width=w*(.87+profile*.13)
    if(handle){
      x=[-6.7,-2.5,2.7,5.25,6.7][facing]+dx+stride*.74
      if(turning)x=2.7*(1-turning)
      y=-14.4+handle+balance*.61
      angle=-.105*stride
    }else if(log){
      // The rope rests over the near shoulder. Turn the cut ends
      // towards the camera instead of crossing the face on front views.
      x=[-5.5,-3.65,-.85,3.3,5.5][facing]+dx
      y=-21.95+balance*.57
      if(turning)x=-.85*(1-turning)
      width=turning?w:w*(.42+.58*profile)
      angle=-profile*(.15+.024*stride)
    }else if(cargo==='dyed-silk'){
      x=[-3.6,-1,2.2,4.1,3.3][facing]+dx
      y=-15.65+balance*.53
      angle=.1*stride
      strap=!job.receiving
    }
    // Blend to the same level, centered pose for both participants.
    // Lowering only begins after the receiving fingers have closed.
    const level=handle?-16.65+handle:-17.15
    const prop={cargo,x:mix(x,reach,offer),y:mix(mix(y,level,offer),shelf.y,lower),
      w:mix(width,w,offer),h,angle:angle*(1-offer),handle}
    const pull=profile<.9 && facing<3 ? 1-profile : 0
    let hand,second,dual=true
    if(handle){
      // Rotate around the point held, keeping the bail upright under gravity.
      prop.x-=handle*Math.sin(prop.angle)
      prop.y-=handle*(1-Math.cos(prop.angle))
      hand=contact(prop,-offer*.53,-handle)
      second=contact(prop,-prop.w*.395,-.85)
      dual=false
      grip='grip'
    }else if(log){
      hand=contact(prop,mix(3.16*profile,-prop.w*.23,offer),mix(1.15,1.68,offer))
      second=contact(prop,-.84,prop.h*.45)
      dual=false
      grip=offer<.55?'grip':'palm'
    }else{
      const silk=cargo==='dyed-silk'
      hand=contact(prop,mix(silk?-.4:-prop.w*(.28+.13*pull),-prop.w*.34,offer),silk?mix(.84,1.66,offer):prop.h*.36)
      second=contact(prop,mix(prop.w*(.31+.09*pull),-.48,offer),prop.h*.41)
      grip='palm'
      dual=!silk
    }
    front=between(front,hand,hold)
    back=between(back,second,hold*(dual?1:offer))
    if(dual||offer>.3)other='palm'
    if(p.load)item=prop
  }else if(sweep){
    // Both palms and the straw head use one shaft. The head follows
    // the paving while the top pivots between the shoulders.
    const toe=[12.1+4*stroke,brushing?-.3-.34*Math.max(0,Math.cos(t*3.927)):-.2]
    const top=[5.28-.5*stroke,-24.08+stroke*.84]
    broom={toe,top,stroke,brushing}
    front=between(top,toe,.378)
    back=between(top,toe,.212)
    grip=other='grip'
  }else if(seated){
    front=[4.45,-8.82+dy-3.7];back=[6.9,-9.25]
  }else if(gesturing){
    front=between(front,[6.45+Math.sin(t*4.48),-17.5+.62*Math.sin(t*5)],emphasis)
    grip='palm'
  }

  const sideBend=profile*.79+(1-profile)*.37
  const right=front[0]<a[0]-1.9 && facing>=3
  return {dx,dy,tilt,seated,strap,item,broom,
    near:sleeve(a,front,right?-sideBend:sideBend,4.95,grip),
    far:sleeve(b,back,facing===0?-.4:profile*.68,4.87,other)}
}
