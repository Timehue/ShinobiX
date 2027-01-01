import {artisan} from './figure.js'
import {contact} from './poses.js'
import {dot,stroke} from './tools.js'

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

const gold='#ffda88'
const ink='#2e1a27'
function thread(c,x,y,u,v,w,color){stroke(c,[[x,y],[u,v]],w,color)}

function canopy(c,t){
  const a=Math.sin(t*1.58)*.028
  c.save()
  c.translate(0,-42)
  c.rotate(a)
  dot(c,0,2,22.7,7,ink)
  for(let j=-4;j<=4;j++){
    const x=j*5.31,h=3.6-Math.abs(j)*.81
    const r=Math.sin(j*1.41+t*3)*1.24
    thread(c,x,h,x+r,h+5.4,.76,'#bc8848')
    dot(c,x+r,h+5.21,.86,1.61,gold)
    if(j%2===0)thread(c,x+r,h+6,x+r*1.55,h+10.96,1.54,'#a6211a')
  }
  for(let j=0;j<14;j++){
    const k=Math.PI*j/7,l=Math.PI*(j+1)/7
    const x=23*Math.cos(k),y=6.7*Math.sin(k)
    const u=23*Math.cos(l),v=6.7*Math.sin(l)
    c.beginPath();c.moveTo(0,-11);c.lineTo(x,y);c.quadraticCurveTo((x+u)/2,(y+v)/2+2,u,v);c.closePath()
    c.fillStyle=['#bb3426','#85211e','#c6442c','#b22c22'][j%4];c.fill()
    c.strokeStyle='#703322';c.lineWidth=.68;c.stroke()
    thread(c,0,-11,x,y,.62,'#eab269')
    thread(c,x,y,u,v,1.43,gold)
    dot(c,(x+u)*.34,(y+v)*.34-3.3,.88,1,'#ffda86')
  }
  thread(c,0,-11,0,-16,1.35,gold)
  dot(c,0,-15,1.7,2.2,'#d89332');dot(c,-.5,-15.5,.75,.9,'#fff7bd')
  c.restore()
}

// A ceremonial standard is buckled over the shoulder and anchored to the
// belt. The cloth moves around the mast instead of swinging with a hand.
export function regalia(c,p,t,behind){
  const step=p.moving?Math.sin(Math.PI*4*p.phase)*.52:0
  const herald=p.role==='herald'
  if(behind){
    thread(c,5,-11,5,-42+step,1.6,'#412424')
    thread(c,4.69,-12,4.69,-42+step,.68,'#ecbd6d')
    if(!herald){
      const drift=Math.sin(t*2+p.x)*1.2
      for(let i=0;i<12;i++){
        const bend=drift*i*.11+Math.sin(t*3+i*.31)*.55
        const y=-41+step+i
        thread(c,5+bend,y,15+bend,y,1.32,i===0||i===11?'#ffcf6d':'#8c1b26')
      }
      dot(c,10,-35+step,2.45,2.45,'#efbd59')
      dot(c,10,-35+step,1.22,1.2,'#fff0b7')
      dot(c,5,-43+step,1.29,2,'#fab84d')
    }
  }else{
    thread(c,-4,-20,4.7,-13.4,1.96,'#95242a')
    thread(c,-4,-20.75,4.7,-14,.59,'#ffcf72')
    dot(c,.6,-17,1.27,1.23,gold)
    if(herald){
      c.save();c.translate(3,step);canopy(c,t);c.restore()
    }
  }
}

function lute(c,t){
  // A pear-shaped body rests against the lap. The neck and the left
  // fingertips use the same endpoints at every change of fingering.
  const instrument={x:-2,y:-10.7,angle:-.67}
  c.save();c.translate(instrument.x,instrument.y);c.rotate(instrument.angle)
  thread(c,.2,0,14,0,1.91,ink);thread(c,1,-.27,14,-.27,.9,'#d3a166')
  for(let n=0;n<3;n++){
    thread(c,11+.94*n,-1.41,11+.94*n,1.34,.5,gold)
  }
  dot(c,0,0,5.4,4.18,ink)
  dot(c,.16,-.31,5.03,3.72,'#9e4a29')
  dot(c,.36,-.37,4.4,3.29,'#e0b473')
  dot(c,.87,-.29,1.31,1.51,ink)
  for(let n=-1;n<=1;n++)thread(c,-2.94,n*.41,13,n*.29,.18,'#fff2b2')
  thread(c,-2.93,-1.2,-2.93,1.2,.6,'#644025')
  c.restore()
  const fret=8.97+1.08*Math.sin(t*2.31)
  return {
    left:[...contact(instrument,-.83,.83*Math.sin(t*8.2)),'palm',instrument.angle],
    right:[...contact(instrument,fret,0),'grip',instrument.angle]
  }
}
function drum(c,t){
  const swing=Math.sin(t*4.3)
  function stick(side){
    const lift=Math.max(0,-side*swing)
    return [side*(4.45+.37*lift),-12.56-2.24*lift,'grip',side*(.8+.74*lift)]
  }
  const left=stick(-1),right=stick(1)
  for(const n of [-1,1])thread(c,3*n,-7,4.93*n,0,1,'#633321')
  c.fillStyle='#862928';c.fillRect(-5.1,-9.22,10.2,6)
  dot(c,0,-3.31,5.03,1.4,ink)
  dot(c,0,-9.45,5.26,2.18,'#492b24')
  dot(c,0,-9.7,5.01,1.96,'#ffdf9e')
  for(let n=-4;n<5;n+=2)dot(c,n,-6.84-.04*n*n,.37,.36,gold)
  return {left,right,held(){
    for(const [x,y,,angle] of [left,right]){
      const dx=-Math.sin(angle),dy=Math.cos(angle)
      const tipX=x+4*dx,tipY=y+4*dy
      thread(c,x-1.53*dx,y-1.53*dy,tipX,tipY,.68,'#fbd58d')
      dot(c,tipX,tipY,.58,.61,'#d8ac78')
    }
  }}
}
function net(c,t){
  const left=[-4.15,-14.5+.74*Math.sin(3*t)]
  const right=[4.89,-14.8+.67*Math.cos(3*t)]
  for(let k=0;k<6;k++){
    const x=left[0]+(right[0]-left[0])*k/5,y=left[1]+(right[1]-left[1])*k/5
    dot(c,x,y,.48,.51,gold)
    thread(c,x,y,x+2.1,-2.53,.24,'#dcc5a2')
    thread(c,x,y,x-1.58,-2.78,.28,'#a89475')
    thread(c,left[0],left[1]+2.21*k,right[0],right[1]+2.21*k,.32,'#dec89d')
  }
  return {left,right}
}

export function performancePose(c,images,p,t){
  const seated=p.role!=='net'
  const draw=p.role==='lute'?lute:p.role==='drum'?drum:net
  const config={face:1,dy:seated?3.7:0,tilt:.07+.045*Math.sin(3.5*t),seated}
  // Set the grips once before drawing the arms over the strings or mesh.
  artisan(c,images,p.kind,{...config,tool:()=>draw(c,t)})
}
