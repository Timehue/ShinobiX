import {blossoms,flotilla,orchard,orchardStall} from './climate.js'
import {royalProp} from './court.js'
import {creek} from './ashen-leaf.js'
import {anchors} from './stormveil.js'
import {quays} from './moonshadow.js'
import {banks} from './layout.js'

const tau=Math.PI*2
const fractional=n=>n-Math.floor(n)
const wave=t=>Math.sin(t*tau)
const random=n=>fractional(Math.sin(n*38.92+1)*12354.5432)
const flecks=Array.from({length:192},(_,i)=>[random(i),random(i+190),random(i+434),random(i+66)])
const petals={
  'ashen-leaf':['#e69012','#d8d929','#9bbb22','#ffd347','#fff3ca'],
  moonshadow:['#fcdbff','#e88ae9','#cc9ce2','#ff91cd'],
  central:['#dc3f0a','#e47c11','#fac947','#b3220b']
}

function line(c,x,y,u,v,width,tint) {
  c.beginPath()
  c.moveTo(x,y)
  c.lineTo(u,v)
  c.lineWidth=width
  c.strokeStyle=tint
  c.stroke()
}
function sparkle(c,x,y,r,tint) {
  c.beginPath()
  c.moveTo(x-r,y)
  c.quadraticCurveTo(x,y,x,y-r*1.36)
  c.quadraticCurveTo(x,y,x+r,y)
  c.quadraticCurveTo(x,y,x,y+r*1.36)
  c.quadraticCurveTo(x,y,x-r,y)
  c.fillStyle=tint
  c.fill()
}
function glimmer(c,t,x,y,rx,ry,alpha,phase=0){
  const a=fractional(t+phase)
  c.globalAlpha=alpha*(1-a)
  c.strokeStyle='#dcfaff'
  c.lineWidth=.7
  c.beginPath()
  c.ellipse(x,y,rx*a,ry*a,0,phase*8,phase*8+4.6)
  c.stroke()
  c.globalAlpha=1
}

function palace(c,t,{pool,oval},bright) {
  const x=701,y=710
  c.save()
  c.translate(x,y)
  c.scale(1,.69)
  c.globalCompositeOperation='lighter'
  if(bright){
    pool(0,0,113,113,'#ff902d78')
    for(let i=0;i<8;i++) {
      const a=tau*i/8
      const r=(i%2?47:68)*(.89+.1*wave(t*.45))
      line(c,0,0,r*Math.cos(a),r*Math.sin(a),2,'#ffc855b0')
    }
  }
  const a=t*.84
  for(let i=0;i<3;i++){
    const angle=a+i*tau/3
    const r=i===1?84:94
    const xx=r*Math.cos(angle),yy=r*Math.sin(angle)
    c.lineWidth=bright?2:1
    c.strokeStyle='#ffeb848f'
    c.beginPath()
    c.arc(0,0,r,angle-.43,angle)
    c.stroke()
    pool(xx,yy,16,16,'#ffbc3999')
    sparkle(c,xx,yy,6,'#fffed0')
  }
  c.restore()
}
function tower(c,t,brush) {
  const {pool,oval}=brush
  // The astrolabe and the fieldstone have different pulse periods.
  c.globalCompositeOperation='lighter'
  for(const [x,y,r,col] of [[701,57,21,'#5de6ff88'],[1190,253,19,'#84edffc8'],[1166,522,16,'#47daff82']]) {
    if(!brush.visible(x,y,57))continue
    const glow=wave(t*.51+x)*.33+1
    pool(x,y,r*glow,r*glow,col)
    sparkle(c,x,y,6*glow,'#ffffec')
    for(let i=0;i<8;i++) {
      const f=fractional(i/8+t*.34+x*.3)
      oval(x+16*Math.sin(f*tau),y-20*f,1.22-f,1.1-f,'#ffe08ddd')
    }
  }
  const orbit=t*.85
  for(let i=0;i<3;i++) {
    const a=orbit+i*tau/3
    const x=701+Math.cos(a)*17,y=57+Math.sin(a)*8-Math.cos(a)*5
    sparkle(c,x,y,2,'#fffed2')
  }
  for(const [i,[x,y]] of [[213,243],[438,152],[638,228],[728,141],[573,968],[963,203],[891,928],[1072,742],[341,719],[260,508],[947,489]].entries()){
    if(!brush.visible(x,y,19))continue
    const f=wave(.39*t+random(i))
    if(f>0){
      pool(x,y,16*f,15*f,'#ffb932aa')
      sparkle(c,x,y,f*6,'#fff5cf')
    }
  }
}

// Waves are local to the exposed rocks and the open sea under each span.
// Each record gives a landing point, incoming normal, half-width and run-up.
const reefs=[
  [40,171,.93,.36,41,83],[58,256,.99,-.1,33,96],[182,67,.86,.52,63,110],
  [341,240,.77,-.63,18,36],[28,533,.99,-.15,68,83],[114,620,.32,-.95,65,58],
  [379,578,.66,-.75,39,55],[400,417,.94,-.34,26,65],[65,773,.87,-.48,40,71],
  [108,864,.42,-.91,59,84],[374,951,.42,-.91,93,103],[551,988,.34,-.94,112,91],
  [1123,961,-.16,-.99,90,107],[1298,959,-.53,-.85,78,128],[1502,808,-.79,-.61,47,76]
]
function surf(c,t,{pool,oval},visible) {
  for(const [i,[x,y,nx,ny,r,run]] of reefs.entries()){
    if(!visible(x,y,r+run))continue
    const f=fractional(t*(.26+random(i)*.11)+random(i+11))
    const u=Math.min(f/.63,1),s=Math.max(0,(f-.57)/.43)
    c.save()
    c.transform(-ny,nx,-nx,-ny,x,y)
    const swell=run*(1-u*u*.34-.66*u)+s*14
    const rise=3+3*Math.sin(Math.PI*u)+14*Math.sin(Math.PI*s)
    // The green face darkens before the white lip rolls over.
    c.globalAlpha=Math.min(1,f*5,1-s)
    const crest=dx=>swell+7*dx*dx+3*Math.sin(dx*6+t*1.9)+1.9*Math.cos(dx*11-t*2.7)+1.3*Math.sin(dx*23+t*6)
    c.beginPath()
    for(let j=-19;j<=19;j++)c.lineTo(r*j/19,crest(j/19))
    const band=c.createLinearGradient(-r,0,r,0)
    for(const [offset,color] of [[0,'#168eb900'],[.3,'#67d7ff49'],[.63,'#7edbff59'],[1,'#25abfe00']])
      band.addColorStop(offset,color)
    c.strokeStyle=band;c.lineWidth=rise*1.75;c.stroke()
    const lip=c.createLinearGradient(-r,0,r,0)
    for(const [offset,color] of [[0,'#fff0'],[.3,'#dcffff88'],[.56,'#efffffdc'],[1,'#fff0']])lip.addColorStop(offset,color)
    c.strokeStyle=lip;c.lineWidth=1+rise*.22;c.stroke()
    for(let j=0;j<41;j++) {
      const [a,b,d,h]=flecks[(j+i*5)%flecks.length]
      const along=a*1.9-.95
      const dx=along*r,dy=crest(along)+9*(h-.4)
      c.globalAlpha=Math.max(0,1-along*along)*Math.min(1,f*5,1-s)
      oval(dx,dy,.6+2.6*d+rise*.11,.51+1.4*b,'#f1ffffbd')
      if(s<=0)continue
      const p=Math.min(1,s*1.25)
      const lift=(10+39*d)*(1-along*along)*4*p*(1-p)
      const px=dx+(b-.5)*p*38-nx*lift
      const py=dy+(h-.86)*p*43+ny*lift
      c.globalAlpha*=1-p
      line(c,px,py,px+(b-.5)*3,py+(p-.49)*8,(1+d*2)*(1-p),'#efffff')
      if(j%7===0)pool(px,py,14+8*p,12+6*p,'#d0f7ffd9')
    }
    c.restore()
  }
}
function harbor(c,t,brush,visible,repaired) {
  surf(c,t,brush,visible)
  // The beam swings out over the reef. Only a distant vessel answers it.
  const {pool,oval}=brush
  c.save()
  c.globalCompositeOperation='lighter'
  c.globalAlpha=repaired?1:.38
  c.translate(87,120)
  c.rotate(t*.83)
  const light=c.createLinearGradient(0,0,189,0)
  light.addColorStop(0,'#ffea9d62')
  light.addColorStop(1,'#ffe8ac00')
  c.fillStyle=light
  c.beginPath();c.moveTo(0,0);c.lineTo(189,-36);c.lineTo(189,36);c.fill()
  c.restore()
  const reply=Math.pow(Math.max(0,Math.cos(t*.83-.7)),15)*Math.max(0,wave(t*1.9))
  pool(186,184,7+22*reply,5+16*reply,'#ffbe52b5')
  // Smaller eddies glide with the tide under the ropes.
  if(visible(350,404,224))for(let i=0;i<24;i++){
    const [a,b,d,g]=flecks[i]
    const x=316+68*a
    const y=(i%2?337:490)+87*fractional(b-t*.21)
    glimmer(c,t*(.55+d),x,y,6+10*g,2+4*d,.64,a)
  }
  for(let i=0;i<64;i++) {
    const [a,b,d,g]=flecks[i]
    const x=359+a*1020, y=126+682*b
    if(!visible(x,y,20))continue
    const f=fractional(t*1.3+a)
    if(f<.22)oval(x,y,1.25-f*4,.87-f*3,'#dff4ffad')
    glimmer(c,t*(.56+.82*d),x,y,5+11*g,2+3*d,.45,a)
  }
}

function rigging(c,t,{pool,oval},lit) {
  for(let i=1;i<anchors.length;i++) {
    const [x1,y1]=anchors[i-1], [x2,y2]=anchors[i]
    const at=u=>[x1+(x2-x1)*u,y1+(y2-y1)*u-60+(31+wave(t*.6+i)*1.7)*u*(1-u)*4]
    const [x,y]=at(.5)
    c.lineWidth=1.55
    c.strokeStyle='#1a1e33d9'
    c.beginPath()
    c.moveTo(x1,y1-60)
    c.quadraticCurveTo(x,2*y-(y1+y2)*.5+60,x2,y2-60)
    c.stroke()
    c.lineWidth=.71
    c.strokeStyle=lit?'#93e4ffc7':'#92b3d8a5'
    c.stroke()
    const charge=fractional(t*.28-i/6)
    if(charge<.29)for(let j=0;j<15;j++){
      const p=charge/.29-j*.012
      if(p<0)continue
      const [ax,ay]=at(p)
      oval(ax,ay,1.18-j*.04,.96,'#e1feff')
      if(j===0)pool(ax,ay,9,6,'#34c9ffcf')
    }
  }
  c.globalCompositeOperation='lighter'
  for(const [x,y] of anchors) {
    const radius=12+3*wave(t*.73+x)
    pool(x,y-60,radius,radius,lit?'#1cc0ffab':'#1999f97b')
  }
  // Localized light around the Storm Engine and training coils only.
  for(const [x,y,r] of [[830,441,23],[766,438,9],[893,438,9],[1371,147,7]]) {
    pool(x,y,r+8+4*wave(t*.8),r+7,'#209cfac4')
    for(let i=0;i<10;i++){
      const angle=t*2.14+i*tau/10
      oval(x+Math.cos(angle)*r*.8,y+Math.sin(angle)*r*.64,.84,1,'#bffaffbd')
    }
  }
  pool(87,120,45,36,'#ff992b67')
  pool(87,120,9+wave(t)*2,19,'#ffe2a2ad')
}

function brook(c,t,brush,active,visible) {
  const {pool,oval}=brush
  const rate=active?52:34
  // Let ripples and fallen leaves turn with the millrace. Occlude them
  // at the three arches, including the planks behind the side rails.
  for(let i=0;i<118*brush.density;i++){
    const [a,b,d,g]=flecks[i]
    const x=1419-fractional((t*rate*(.71+.61*d))/1311+a)*1311
    if(x>163 && x<239 || x>648 && x<778 || x>1182 && x<1283)continue
    const [y]=banks(creek,x)
    if(!visible(x,y,21))continue
    const next=banks(creek,x+6)[0]
    const drift=y+2*wave(t*.31+d)+(b-.5)*12
    c.save()
    c.translate(x,drift)
    c.rotate(Math.atan((next-y)/6))
    c.globalAlpha=.31+.29*wave(t*.64+g)
    line(c,-1,0,3+7*g,0,.45+d,'#d2ffff')
    if(i%6===0) {
      c.rotate(.9*Math.sin(t*1.26+i))
      c.globalAlpha=.91
      oval(0,0,3.9+d,1.65,i%2?'#fdd23a':'#e5851e')
      line(c,0,0,5,0,.42,'#783e09')
    } else if(i%4===1)sparkle(c,0,0,1+2*g,'#fffceb')
    c.restore()
  }
  for(const [x,y] of [[280,478],[403,525],[585,508],[823,550],[1012,555],[1307,529],[1413,540]]) {
    glimmer(c,t*.81,x,y,10,3,.58,x)
  }
  pool(1415,539,19,13,'#e5ffff99')
  for(let i=0;i<30;i++){
    const [a,b,d]=flecks[i]
    const f=fractional(a+t*(1.05+b))
    oval(1426-(16+20*d)*f,539-4*f*(1-f)*(7+b*12)+6*d,1.4-f,1.2-f,'#e3ffffbf')
  }
}
function mill(c,t,{pool,oval},flowing) {
  const x=1438,y=496
  // The mill is viewed nearly edge on. Fasten dark slats between two
  // projected rims so the water runs between successive lifting paddles.
  c.save()
  c.translate(x,y)
  c.rotate(-.058)
  for(let i=0;i<8;i++){
    const theta=-t*(flowing?.82:.43)+i*tau/8
    const dx=Math.cos(theta)*13.6,dy=Math.sin(theta)*48
    line(c,-8,0,-8+dx,dy,3.72,'#502a12')
    line(c,-8,0,-8+dx,dy-.58,1.32,'#e5a555')
  }
  oval(-8,0,4.3,7.3,'#be873e')
  oval(-9,-1,2.8,5.2,'#694527')
  for(let i=0;i<12;i++) {
    const a=-t*(flowing?.82:.43)+i*tau/12
    if(Math.cos(a)<0)continue
    const h=Math.sin(a)*54
    const u=Math.cos(a)*16
    line(c,u-5,h+1,u+9,h-1,4,'#503014')
    line(c,u-5,h-1,u+8,h-3,1.27,'#e4a654')
  }
  c.beginPath()
  c.ellipse(-3,0,14,52,0,0,tau)
  c.strokeStyle='#c28f45a8'
  c.lineWidth=1.75
  c.stroke()
  c.restore()
  for(const [cx,cy,w,h] of [[1424,173,10,61],[1454,274,9,52],[1434,375,11,60],[1438,604,9,44],[1456,722,8,41]]) {
    for(let i=0;i<23;i++) {
      const [a,b,d]=flecks[i]
      const f=fractional(a+t*(1.12+b*.74)+cx)
      const px=cx+(d-.5)*w*1.43+wave(f*.5)*1.45
      const py=cy+h*(.49*f+.51*f*f)
      c.globalAlpha=Math.sin(f*Math.PI)*.62
      line(c,px,py,px,py+3+7*f,.53+d,'#c4ffff')
      c.globalAlpha=1
      oval(cx+(a-.5)*w*(1+f),cy+h-(b*8+4)*Math.sin(f*Math.PI),1.07-f,.8,'#f2ffffb5')
    }
    pool(cx,cy+h,w+4,12,'#b0fdff77')
  }
}
function rootfire(c,t,{pool,oval},active) {
  c.globalCompositeOperation='lighter'
  for(const [x,y] of [[502,280],[554,416]]) {
    const r=22+wave(t*.61+x)*2+wave(t*1.7)*2.3
    pool(x,y,r,r,'#ff7f1f94')
    pool(x,y,r*.46,r*.59,'#ffcb40a7')
  }
  for(let i=0;i<64;i++) {
    const [a,b,d,e]=flecks[i]
    const f=fractional(t*(.14+d*.12)+a)
    const x=554+(b-.5)*39+Math.sin(f*8+i*5)*f*22-f*f*72
    const y=419-f*(103+95*e)
    c.globalAlpha=Math.min(1,f*14,3-3*f)
    oval(x,y,.74+.59*d,1.4+1.45*e,f>.54?'#eee2b5':'#ff801a')
  }
  c.globalAlpha=1
  if(active) {
    const u=wave(t*.45)
    pool(693,260,17,14,'#ff9228bf')
    sparkle(c,693,260,5+2*u,'#ffe17e')
  }
  for(const [x,y,l] of [[339,174,93],[412,166,115],[570,155,105],[627,182,86]]){
    pool(x,y,13+wave(t*.3+x),10,'#f7a6336d')
    const a=x+Math.sin(t*.3)*33
    const light=c.createLinearGradient(a,y,a+l,y+l)
    light.addColorStop(0,'#fff3a50c')
    light.addColorStop(.48,'#fbf7c317')
    light.addColorStop(1,'#fdffd400')
    c.fillStyle=light
    c.beginPath()
    c.moveTo(a,y)
    c.lineTo(a+12,y)
    c.lineTo(a+l+21,y+l*1.8)
    c.lineTo(a+l-22,y+l*1.8)
    c.fill()
  }
}

function canal(c,t,brush,lit) {
  const {pool,oval}=brush
  for(let i=0;i<116*brush.density;i++) {
    const [a,b,d,q]=flecks[i]
    const y=88+808*b
    if(y<250&&y>182||y<611&&y>527||y<836&&y>745||y>640&&y<729&&a>.73)continue
    const [l,r]=banks(quays,y)
    const x=l+55+(r-l-110)*a+Math.sin(t*1.32+i)*4
    if(!brush.visible(x,y,12))continue
    c.globalAlpha=(.6+.4*wave(t*.38+i))*(.13+q*.45)
    oval(x,y,1.4+d*6,.4+d*.47,i%3?'#f6c5ff':'#86aff7')
  }
  c.globalAlpha=1
  for(const [x,y] of [[634,442],[652,431],[871,469],[848,503]]) {
    glimmer(c,t*.54,x,y,17,6,.75,x*.3)
    pool(x,y-4,17+wave(t*.46+y)*3,15,'#fc81487d')
  }
  // A family releases a paper light upstream. The boats drift in the
  // channel, disappear below each arched bridge and emerge downstream.
  const boat=brush.images.votive
  for(let i=0;i<8;i++) {
    const y=104+fractional(t*.025+i/8+random(i)*.049)*814
    if(y>165 && y<253 || y>524 && y<609 || y>741 && y<839)continue
    const [l,r]=banks(quays,y)
    const x=l+(r-l)*(.37+.17*wave(i*.71+t*.062))+wave(t*.32+i)*2.3
    if(!brush.visible(x,y,35))continue
    const radius=i%2?9:10.4
    const flicker=.9+wave(t*1.4+i)*.12
    c.save()
    c.translate(x,y+wave(t*.55+i)*1.1)
    c.globalAlpha=Math.min(1,(y-104)*.035,(918-y)*.052)
    for(let j=0;j<4;j++)oval(wave(t*.65+j+.18*i)*1.5,2+j*2.3,(5-j)*flicker,.75,'#ffaf6580')
    pool(0,-4,24,16,'#ff963a70')
    c.rotate(.053*wave(t*.47+i))
    c.drawImage(boat,-radius,-radius*1.44,radius*2,radius*1.44)
    pool(0,-8,11*flicker,12,'#ff8222a9')
    c.restore()
  }
  // Silver shimmer is confined to the reflection in the open basin.
  c.globalCompositeOperation='lighter'
  pool(752,390,57,56,'#c3dfff56')
  for(let i=0;i<32;i++){
    const [a,b,d]=flecks[i]
    const y=366+a*110
    const x=752+(b-.5)*74+wave(t*.18+d)*10
    c.globalAlpha=.42+.38*wave(t*.44+d)
    oval(x,y,3+b*11,1,'#8eb9efbc')
  }
  c.globalAlpha=1
  for(const [x,y] of [[560,204],[750,207],[665,557],[858,556],[805,785],[1007,786]]) {
    pool(x,y,25+wave(t*.63+x)*3,26,'#ff821859')
  }
  if(lit) {
    const u=fractional(t/6)
    const x=715+Math.sin(t*.33)*14, y=399+127*u
    c.globalAlpha=Math.sin(Math.PI*u)
    pool(x,y,23,20,'#ff7f48ad')
    oval(x,y,5,2.5,'#f26b40')
    oval(x,y-3,1.3,4,'#ffd586')
    c.globalAlpha=1
  }
}
function lanterns(c,t,brush,layout) {
  const {pool}=brush
  c.globalCompositeOperation='lighter'
  for(const [key,x,y,w,h] of layout) {
    if(!brush.visible(x,y-h*.5,Math.max(w,h)))continue
    if(key==='lamp') {
      for(const s of [-.328,.328])pool(x+w*s,y-.52*h,w*.55+wave(.3*t+x)*3,h*.37,'#e36cff69')
    }
    if(key==='wisteria'){
      pool(x+.215*w,y-.51*h,w*.14,h*.16,'#dd89ff7c')
      blossoms(c,t,brush,x,y,w,h)
    }
  }
  pool(529,459,24+3*wave(t*.36),32,'#e5443c81')
  pool(992,189,17,13,'#be72e655')
  pool(1210,162,16,14,'#b875e666')
}


// Keep scenery effects in painting coordinates, and the fine foreground
// rain and petals in screen space so they drift at a different depth.
export function townEffects(scene,brush) {
  const {layout}=scene
  const {key,scale}=layout
  const tools={...brush,flecks,glimmer,line,fractional}
  const prop=(c,item,ms)=>{
    const t=scene.lowMotion?0:ms*.001
    if(key==='central')royalProp(c,t,item,tools)
    if(key==='ashen-leaf'&&item.key==='bench'&&[572,641].includes(Math.round(item.x/scale)))orchardStall(c,brush.images,item,t)
  }
  const trees=scene.things.filter(s=>s.key==='lamp'||s.key==='wisteria').map(
    s=>[s.key,s.x/scale,s.y/scale,s.w/scale,s.h/scale])
  function world(c,time,above) {
    if(scene.outside)return
    const t=scene.lowMotion?0:time*.001
    const x=scene.player.x/scale,y=scene.player.y/scale
    const lit=(i)=>scene.visited.has(layout.views[i])||scene.book?.town.stage===3
    c.save()
    c.scale(scale,scale)
    c.lineCap='round'
    switch(key) {
      case 'central':
        if(above)tower(c,t,brush)
        else if(brush.visible(701,710,133))palace(c,t,brush,lit(0)||Math.hypot(x-701,y-712)<85)
        break
      case 'stormveil':
        if(above)rigging(c,t,brush,lit(0)||lit(1))
        else {
          harbor(c,t,brush,brush.visible,scene.book?.town.stage===3)
          flotilla(c,t,brush,scene.lowMotion)
        }
        break
      case 'ashen-leaf':
        if(above){if(brush.visible(540,345,215))rootfire(c,t,brush,lit(0))}
        else {
          if(brush.visible(1436,493,360))mill(c,t,brush,scene.book?.town.stage===3)
          brook(c,t,brush,lit(1),brush.visible)
          orchard(c,t,brush)
        }
        break
      case 'moonshadow':
        if(above)lanterns(c,t,brush,trees)
        else canal(c,t,brush,lit(0))
        break
    }
    if(above) {
      const kitchen=layout.doors.find(s=>s.id==='cafeteria'||s.id==='crafter')
      const burn=key==='central'
      if(brush.visible(kitchen.x/scale,(kitchen.y-kitchen.h*.72)/scale,122))for(let i=0;i<9;i++){
        const f=fractional(t*.48+i/9)
        const x=(kitchen.x-kitchen.w*.054)/scale+Math.sin(i*67+f*7)*6+f*15
        const y=(kitchen.y-kitchen.h*(burn?.83:.38))/scale-f*(burn?64:53)
        c.globalAlpha=Math.sin(Math.PI*f)*.41
        brush.pool(x,y,f*9+7,f*15+9,burn?'#d4bbaa92':'#fff6ddbc')
      }
    }
    c.restore()
  }
  function air(c,time,w,h) {
    if(scene.wide||scene.lowMotion)return
    c.save()
    const t=time/1000
    const count=Math.max(.5,Math.min(1.4,w*h/1000000))*(scene.budget?.density??1)
    if(key==='stormveil') {
      const wind=231+29*Math.cos(t*1.1)
      for(let i=0;i<110*count;i++) {
        const [a,b,d,e]=flecks[i]
        const x=fractional(a+t*202*(.45+d)/(w+70))*(w+70)-36+13*Math.sin(t*1.3+d)
        const y=fractional(b+t*490*(.45+d)/(h+30))*(h+30)-15
        line(c,x,y,x+wind*(.017+.024*d),y+(9+11*d),.42+.56*e,'#ccf1ff6b')
      }
    } else {
      const colors=petals[key]
      const n=key==='central'?29:46
      for(let i=0;i<n*count;i++){
        const [a,b,d,g]=flecks[i]
        const x=fractional(a+t*(.013+d*.01))*(w+110)-62+40*Math.sin(t*1.3+b*8)
        const y=fractional(b+t*(.056*g+.041))*(h+68)-33
        const r=1.37+d*3.5
        c.save()
        c.translate(x,y)
        c.rotate(t*(.94+d*3)+i)
        c.globalAlpha=.44+d*.51
        c.fillStyle=colors[i%colors.length]
        c.beginPath()
        c.moveTo(-r,0)
        const l=r*(.3+.69*Math.sin(t*2.1+i))
        c.quadraticCurveTo(-r*.4,l*1.52,r,0)
        c.quadraticCurveTo(r*.4,-l*1.13,-r,0)
        c.fill()
        c.restore()
      }
      if(key!=='central') {
        for(let i=0;i<22*count;i++){
          const [a,b,d]=flecks[i+45]
          const x=a*w+25*wave(t*.12+b)
          const y=b*h+16*wave(t*.15+a)
          c.globalAlpha=(1+wave(t*.35+d))*.37
          brush.pool(x,y,8,8,key==='moonshadow'?'#d894ff':'#fff85c')
          brush.oval(x,y,1.25,1.25,'#fffedb')
        }
      }
    }
    c.restore()
  }
  return {world,air,prop}
}
