import {traditions} from './inside/belonging.js'
import {festivals} from './rhythm.js'

const turn=2*Math.PI
const ink='#301e26'
const brass='#edc178'
function thread(c,x1,y1,x2,y2,stroke,width){
  c.strokeStyle=stroke;c.lineWidth=width
  c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);c.stroke()
}
function edge(c,fill,color=ink,w=.9){
  c.fillStyle=fill
  c.fill()
  c.strokeStyle=color
  c.lineWidth=w
  c.stroke()
}
function colorBand(c,x,w,a,b,d){
  const fill=c.createLinearGradient(x,0,x+w,0)
  fill.addColorStop(0,a)
  fill.addColorStop(.45,b)
  fill.addColorStop(1,d)
  return fill
}

export function banner(c,crest,x,y,w,color,t){
  const h=w*1.6
  c.save()
  c.translate(x,y)
  c.rotate(.023*Math.sin(t*2.2+x))
  c.beginPath()
  c.moveTo(-w/2,0);c.lineTo(w/2,0)
  c.lineTo(w/2,h*.87);c.lineTo(0,h);c.lineTo(-w/2,h*.87);c.closePath()
  edge(c,colorBand(c,-w/2,w,'#14202d','#374250','#121823'),brass,w*.049)
  c.globalAlpha=.35;c.fillStyle=color;c.fill();c.globalAlpha=1
  thread(c,-w*.41,2,-w*.41,h*.85,brass,w*.024)
  thread(c,w*.41,2,w*.41,h*.85,brass,w*.024)
  for(const dy of [.73,.8]){
    thread(c,-w*.35,h*dy,0,h*(dy+.09),color,w*.037)
    thread(c,w*.35,h*dy,0,h*(dy+.09),color,w*.037)
  }
  if(crest?.naturalWidth)c.drawImage(crest,-w*.425,h*.126,w*.85,w*.85)
  thread(c,-w*.68,0,w*.68,0,ink,w*.148)
  thread(c,-w*.68,-.45,w*.68,-.45,brass,w*.068)
  for(const side of [-1,1]){
    c.beginPath();c.arc(side*w*.67,-.4,w*.09,0,turn);edge(c,brass)
  }
  c.restore()
}

function lantern(c,brush,x,y,color,t,size=1,post=false){
  c.save();c.translate(x,y);c.scale(size,size)
  const {pool,oval}=brush
  if(post){
    oval(-7,8,10,3,'#170e2565')
    thread(c,-7,8,-7,-19,ink,4)
    thread(c,-7.6,6,-7.6,-18,'#a37753',1.45)
    thread(c,-11,-15,5,-17,ink,4.8)
    thread(c,-11,-16.5,5,-18.5,'#ffe1af',1.15)
    thread(c,-7,-8,0,-16,'#57392b',2)
    thread(c,0,-17,0,-8,ink,1.4)
    oval(-7,7,4.4,1.9,'#64534a')
    oval(-7,6,3.8,1,'#d1e0ed')
  }
  const flicker=.96+.05*Math.sin(t*4+x)
  c.rotate(Math.sin(t*1.7+x)*.045)
  pool(0,0,27*flicker,31*flicker,color+'8c')
  c.beginPath();c.roundRect(-5.2,-7,10.4,13,3.8)
  edge(c,colorBand(c,-5,10,color,'#fffee3',color),ink,1.3)
  for(const dy of [-6.4,6]){
    thread(c,-4.6,dy,4.6,dy,ink,2.6)
    thread(c,-4,dy-.6,4,dy-.6,brass,1)
  }
  for(const dx of [-3.7,3.7])thread(c,dx,-5.4,dx,4.8,'#68433e93',.57)
  thread(c,0,7,.55*Math.sin(x+t),12,brass,1.5)
  oval(0,8,1.6,1.25,'#c84523')
  pool(0,0,13,13,color+'72')
  oval(-.4,-.5,2,3,'#fffedd')
  c.restore()
}

function garland(c,brush,x,y,r,drop,t,color,count){
  c.save()
  c.beginPath();c.moveTo(x-r,y);c.quadraticCurveTo(x,y+drop*2,x+r,y)
  c.strokeStyle='#271514';c.lineWidth=2;c.stroke()
  c.strokeStyle='#ffe093';c.lineWidth=.67;c.stroke()
  for(let i=0;i<count;i++){
    const u=(i+1)/(count+1)
    lantern(c,brush,x+r*(u*2-1),y+drop*4*u*(1-u)+5,color,t,.6)
  }
  c.restore()
}

// Paper wishes sit in the gaps between the gate lamps. They can be hung
// independently of a funded project and change with the local season.
function wishPapers(c,x,y,r,color,t){
  for(const side of [-1,1]){
    for(let i=0;i<3;i++){
      const f=(i+.5)/4
      c.save()
      c.translate(x+side*f*r,y+17*(1-f*f))
      c.rotate(.045*side+Math.sin(t*2+side+i)*.12)
      const len=15+(i%2)*6
      thread(c,0,0,0,5,ink,.95)
      c.beginPath()
      c.moveTo(-3,4);c.lineTo(3,4);c.lineTo(3,len)
      c.lineTo(0,len-2);c.lineTo(-3,len);c.closePath()
      edge(c,i===1?'#fcf1cc':color,'#57313d',.72)
      for(const h of [6.8,9.2,11.6])thread(c,-1,h,1,h,i===1?'#ad333a':'#71343d',1)
      c.restore()
    }
  }
}

// Glass votives travel on the channels between the bridges. Light each
// group in turn on completion. Saved crossings stay lit on later visits.
const channels=[[119,237,582],[378,656,585],[877,1139,593],[1302,1516,583]]
function riverLights(c,brush,scene,ms,t,cool){
  if(!scene.gifts?.naturalWidth)return
  const color=cool?'#93f1ff':'#ffd076'
  const since=scene.lowMotion||scene.restoredAt==null?99:(ms-scene.restoredAt)/1000
  const n=scene.budget?.light?2:4
  for(const [left,right,y] of channels){
    if(!brush.visible((left+right)/2,y,(right-left)/2+36))continue
    for(let i=0;i<n;i++){
      const u=(t*.028+i/n+left*.012)%1
      const x=left+(right-left)*u
      const a=Math.min(1,u*9,(1-u)*9,Math.max(0,(since-x/330)*1.85))
      if(a<.02)continue
      const line=y+Math.sin(u*5+i*6.1+left)*10+Math.sin(t*2+i)
      c.save()
      c.globalAlpha=a
      brush.pool(x,line+1,15,9,color+'63')
      brush.oval(x,line+3,7.1,1.7,'#20131da3')
      brush.oval(x,line+2,6.8,1.55,'#71462b')
      brush.oval(x,line+1.45,6.3,1.28,'#cca666')
      // A reed float carries only the lamp housing, without its stone base.
      if(cool)c.drawImage(scene.gifts,226,17,119,112,x-6.5,line-10.3,13,12.2)
      else c.drawImage(scene.gifts,99,43,51,69,x-4.3,line-9.5,8.6,11.6)
      brush.pool(x,line-2.2,7.9,8.4,color+'a8')
      for(let j=0;j<5;j++){
        const wave=Math.sin(t*3+j*1.7+x*.1)
        brush.oval(x+wave*2.2,line+5+j*1.65,3.3+wave*1.5,.47,j<3?color+'7a':color+'42')
      }
      c.restore()
    }
  }
}

// Trim rectangles in the original alpha atlas. Keep each cell's painted
// proportions at every zoom level and keep the bells pinned to their loops.
const cells=[[30,1,132,175],[205,3,156,171],[388,24,184,143],[21,180,152,196],[223,179,126,195],[416,179,126,196]]
function gift(c,sprites,id,x,baseline,h,flip=false){
  if(!sprites?.naturalWidth)return
  const [sx,sy,sw,sh]=cells[id],w=h*sw/sh
  c.save()
  c.translate(x,baseline)
  if(flip)c.scale(-1,1)
  c.drawImage(sprites,sx,sy,sw,sh,-w/2,-h,w,h)
  c.restore()
}
function bell(c,brush,t,silver,sprites){
  const metal=silver?'#a6eaff':'#ffb446'
  c.save();c.translate(701,246)
  const phase=t%6
  const swing=Math.sin(phase*7)*Math.exp(-phase*1.08)
  brush.pool(0,0,54,52,metal+'97')
  for(let i=0;i<3;i++){
    const f=(phase-i*.43)/3
    if(f<0||f>1)continue
    c.globalAlpha=.74*Math.sin(f*Math.PI)
    c.beginPath();c.ellipse(0,5,21+f*118,7+f*35,0,0,turn)
    c.strokeStyle=metal;c.lineWidth=2.4-1.9*f;c.stroke()
  }
  c.globalAlpha=1
  c.translate(0,-16);c.rotate(swing*.31)
  thread(c,0,-6,0,4,ink,3.7)
  gift(c,sprites,silver?5:4,0,45,46)
  c.restore()
}

function beacon(c,brush,t,blue){
  const color=blue?'#8feaff':'#ffd288'
  c.save()
  c.globalCompositeOperation='lighter'
  const reply=Math.max(0,Math.cos(t*5))**6*(t%6<3.48?1:.05)
  brush.pool(87,120,66,63,color+'74')
  for(const [i,x] of [165,188,212].entries()){
    const f=Math.max(0,1-Math.abs(t%6-1-i*.9)*1.6)
    brush.pool(x,182,7+f*34,9+f*39,color+'ce')
    brush.oval(x,182,1.8+f*1.7,3.5,'#fffadc')
  }
  brush.pool(87,120,22+reply*42,14+reply*35,'#fff8c392')
  c.restore()
  c.save();c.translate(214,96)
  const wave=4*Math.sin(4*t)
  c.beginPath();c.moveTo(0,-2);c.quadraticCurveTo(11,wave,38,wave-4);c.lineTo(24,6+wave)
  c.lineTo(35,12+wave);c.quadraticCurveTo(15,7+wave,0,14);c.closePath()
  edge(c,blue?'#1769b8':'#b73b28',color,1)
  thread(c,3,5,18,5+wave/2,'#fff8c7',1.75);c.restore()
}

function millGarden(c,brush,scene,t,channel){
  const fox=scene.kit
  if(!fox?.naturalWidth)return
  const x=channel?1266:1274,y=377
  if(channel)gift(c,scene.gifts,3,x-28,y-2,54)
  else gift(c,scene.gifts,2,x-14,y-1,39)
  for(let j=0;j<3;j++){
    const listening=.047*Math.sin(t*1.84+2.4*j)
    c.save();c.translate(x+j*22-21,y+[9,-2,11][j])
    brush.oval(0,1,10,2.7,'#2f1d128a')
    const h=19+2*j
    c.transform(1,0,listening,1+listening*.4,0,0)
    c.drawImage(fox,-h*.5,-h*.89,h,h)
    c.restore()
  }
}

function windowLights(c,brush,t,silk){
  const color=silk?'#eda1ff':'#ffb55a'
  for(const [x,y] of [[845,160],[964,204],[1000,204],[1022,446]]){
    brush.pool(x,y,41,39,color+'91')
    brush.pool(x,y,18,17,'#ffdf7371')
  }
  garland(c,brush,845,126,37,8,t,color,4)
  for(let i=0;i<6;i++){
    const k=(t*.078+i*.172)%1
    const x=914-68*k+Math.sin(k*16+i)*8
    const y=471-82*k
    c.save();c.globalAlpha=.96*Math.sin(Math.PI*k)
    brush.pool(x,y,15,10,color+'9d')
    brush.oval(x,y,4.7,1.72,color)
    brush.oval(x,y-2,1.3,2.4,'#fffee4')
    if(silk)thread(c,x,y+1,x+5,y+4,'#e9b5ff',1.1)
    c.restore()
  }
}

// The foreground shadows and tint are below the labels and quest markers.
export function villageLight(c,scene,brush,images,ms){
  const {layout,sky,book}=scene,{key,scale,gate}=layout
  const t=scene.lowMotion?0:ms/1000
  const {visible,pool}=brush
  const {town}=book
  c.save()
  c.scale(scale,scale)
  if(sky.amber>.01||sky.night>.01){
    c.fillStyle=sky.amber>.42?'rgba(255,115,43,'+sky.amber*.115+')':'rgba(17,20,63,'+sky.night*.31+')'
    c.fillRect(0,0,layout.width/scale,layout.height/scale)
    for(const d of layout.doors){
      const x=d.x/scale,y=(d.y-d.h*.2)/scale
      if(!visible(x,y,64))continue
      pool(x,y,45,37,'rgba(255,167,61,'+(.12+sky.night*.24)+')')
    }
  }
  const gx=gate.x/scale,gy=gate.y/scale
  if(visible(gx,gy-90,175)){
    const [festival,shade]=festivals[sky.season]
    const width=key==='central'?91:77
    const fabric=traditions[key].shade
    const complete=town.duty>=2
    const wished=town.festival===festival
    if(complete||wished)garland(c,brush,gx,gy-106,width,17,t,wished?shade:fabric,7)
    if(wished)wishPapers(c,gx,gy-106,width,shade,t)
    if(town.duty>0){
      for(const sign of [-1,1]){
        if(sign===1&&!complete)continue
        banner(c,images.wolf,gx+sign*width,gy-105,24,fabric,t)
        lantern(c,brush,gx+sign*(width-20),gy-39,fabric,t,1.21,true)
      }
    }
  }
  if(town.stage===3){
    const fork=town.choice===1
    if(key==='frostfang')riverLights(c,brush,scene,ms,t,fork)
    if(key==='frostfang'&&visible(146,350,335)){
      // Bases sit on the crest of each bank, clear of the vertical ice.
      for(const [x,y,size] of [[74,166,32],[228,184,28],[65,272,24],[219,319,32],[64,397,31]]){
        if(!visible(x,y,49))continue
        const h=fork?size:size*.85
        const right=x>150
        brush.oval(x-h*.06,y-h*.04,h*(fork?.44:.5),h*.071,'#34233e4f')
        brush.oval(x,y-h*.04,h*.34,h*.043,'#44384677')
        gift(c,scene.gifts,fork?0:1,x,y,h,right)
        const r=h*(.8+Math.sin(t*3+y)*.05)
        pool(x+(fork?h*.17*(right?-1:1):0),y-h*.55,r,r,fork?'#ffac355b':'#84f3ff79')
      }
    }
    if(key==='central'&&visible(701,246,147))bell(c,brush,t,fork,scene.gifts)
    if(key==='stormveil'&&visible(132,140,200))beacon(c,brush,t,fork)
    if(key==='ashen-leaf'&&visible(1276,378,95))millGarden(c,brush,scene,t,fork)
    if(key==='moonshadow'&&visible(900,307,237))windowLights(c,brush,t,fork)
  }
  c.restore()
}

export function compass(c,scene,signs){
  if(!scene.marker)return
  const plate=signs.find(s=>s.target?.id===scene.marker)
  if(!plate)return
  const size=scene.wide&&plate.h<24?6:9
  c.save()
  c.translate(plate.x,plate.y-plate.h*.49-size*.75)
  c.rotate(Math.PI*.25)
  c.beginPath();c.rect(-size*.72,-size*.72,size*1.44,size*1.44)
  edge(c,'#ffe383','#60310e',1.5)
  c.rotate(-Math.PI*.25)
  thread(c,0,-size*.53,0,size*.06,'#3c2518',2)
  thread(c,0,size*.28,0,size*.51,'#3c2518',2)
  c.restore()
}
