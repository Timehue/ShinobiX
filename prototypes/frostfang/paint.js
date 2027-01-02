import {winter} from './atlas/climate.js'
import {performancePose} from './atlas/pageantry.js'
import {drawAlerts} from './atlas/travel.js'
import {drawCell,drawPlayer} from './atlas/actor-sheet.js'
import {footfall} from './atlas/inside/footfall.js'
import {villageLight,compass} from './atlas/keepsakes.js'
import {traditions} from './atlas/inside/belonging.js'
import {drawPose} from './atlas/figure.js'
import {counter} from './atlas/tools.js'
import {townEffects} from './atlas/effects.js'
import {plate} from './atlas/plates.js'
import {icefall} from './icefall.js'
import {outsideGate} from './village.js'

// Standalone builds supply constants at bundle time. In the game each scene
// receives its own catalog, camera size and player bank.
function standaloneSettings(){return {ATLAS,FALLS,CIRCULAR,LAYOUTS,FACILITIES,BANKS}}
export function renderer(canvas,scene,images,settings=standaloneSettings()) {
  const {ATLAS,FALLS,CIRCULAR,LAYOUTS,FACILITIES,BANKS}=settings
  const worldLayer=scene.world
  const c=canvas.getContext('2d',{alpha:!!worldLayer})
  if(!c)throw Error('Street canvas unavailable')
  const contact=footfall(c)
  const camera={x:0,y:0}
  let width=0,height=0,dpr=1,z=1,ox=0,oy=0,snap=true,signs=[]
  const limit=(v,lo,hi)=>Math.max(lo,Math.min(hi,v))
  const player=scene.player
  const {external,layout}=scene
  const atlas=ATLAS && !FALLS
  const {width:mapWidth,height:mapHeight,gate}=scene.layout
  const wash=document.createElement('canvas')
  wash.width=72
  wash.height=Math.round(72*mapHeight/mapWidth)
  wash.getContext('2d').drawImage(images.terrain,0,0,72,wash.height)
  const flakes=Array.from({length:215},()=>[Math.random(),Math.random(),Math.random()])
  const world=(x,y)=>({x:(x-ox)/z,y:(y-oy)/z})
  function viewport(dt) {
    const {innerWidth,innerHeight}=scene.viewport??window
    const ratio=scene.budget?.scale(innerWidth,innerHeight,devicePixelRatio)??Math.min(2,devicePixelRatio)
    if(width!==innerWidth || height!==innerHeight || dpr!==ratio) {
      if(width!==innerWidth || height!==innerHeight)snap=true
      width=innerWidth;height=innerHeight;dpr=ratio
      canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr)
    }
    const {wide,outside}=scene
    if(wide) {
      z=Math.min(width/mapWidth,(height-(scene.viewport?12:CIRCULAR || LAYOUTS?143:118))/mapHeight)
      ox=(width-mapWidth*z)/2
      oy=(height-mapHeight*z)/2+(scene.viewport?0:CIRCULAR || LAYOUTS?5:9+17*z)
      snap=true
    } else {
      const zoom=(atlas || scene.layout.stops) && !outside ? limit(Math.max(height/590,width/1000),1,3.3) :
        CIRCULAR && !outside ? limit(Math.max(height/638,width/1010),1,3.3) :
        limit(Math.max(height/536,width/930),1.12,3.3)
      const [left,top,right,bottom]=outside?(external?.frame??[226,230,1320,1290]):[0,0,mapWidth,mapHeight]
      z=outside?Math.max(zoom,width/790,height/590,width/(right-left),height/(bottom-top)):Math.max(zoom,width/mapWidth,height/mapHeight)
      const minZoom=Math.max(width/(right-left),height/(bottom-top))
      if(worldLayer){
        const compact=width<560
        const base=layout.openAir?Math.max(limit(height/578,.8,.93),minZoom):
          compact?limit(Math.max(1.31,height/469),1.31,1.86):Math.max(z*1.09,1.38)
        const landing=scene.entry?.progress??0
        const close=scene.lowMotion?1:1+.075*landing+(scene.speaker?.kind ? .038 : 0)
        z=Math.max(minZoom,base*scene.options.zoom*close)
        if(scene.gateView){
          const u=scene.gateView
          z+=(minZoom-z)*u*u*(3-2*u)
        }
      }
      const high=layout.summit
      const underSpire=high && !outside && (!worldLayer||!scene.lowMotion&&scene.options.zoom===1&&!scene.pinching) && Math.hypot(player.x/layout.scale-high.x,player.y/layout.scale-high.y)<79
      const {focus,frame}=scene.lookout??(underSpire?high:{})
      // Widen for a landmark without scaling the player independently of the street.
      // In a race view the distant straight needs room below the standings.
      // Follow the leaders along the terrace without panning up on each bend.
      if(scene.lookout?.race)z=Math.max(minZoom,1.84,Math.min(3.35,height*.47/(178*layout.scale)))
      const street=z
      const framed=frame?Math.max(width/mapWidth,height/mapHeight,
        Math.min(z,width/(frame[0]*layout.scale),height/(frame[1]*layout.scale))):z
      const blend=snap||scene.lowMotion||scene.pinching?1:1-Math.exp(-dt*(worldLayer&&!focus?9:3))
      camera.zoom=(camera.zoom??framed)+blend*(framed-(camera.zoom??framed))
      z=Math.max(minZoom,camera.zoom)
      const sway=snap||scene.lowMotion?1:1-Math.exp(-dt*(focus || z<street*.98?3:worldLayer?13:10))
      const ahead=worldLayer&&!scene.lowMotion&&!scene.entry?.door
      const gain=ahead ? .105 : 0
      const tx=player.x+(player.vx??0)*gain
      // Keep the far straight above the fountain in view on a short phone.
      // Move the framing up only as far as the controls leave room for feet.
      const lift=layout.openAir?limit(420-height*.64/z,0,height*.13/z):0
      const ty=player.y+(player.vy??0)*gain-(player.level?.height??0)*.13-(scene.entry?.progress??0)*18-lift
      camera.x+=((focus?focus[0]*scene.layout.scale:tx)-camera.x)*sway
      camera.y+=((focus?focus[1]*scene.layout.scale+height*.14/z:ty)-camera.y)*sway
      const x=limit(camera.x,left+width/(2*z),right-width/(2*z))
      const y=limit(camera.y-height*.14/z,top+height/(2*z),bottom-height/(2*z))
      ox=width/2-x*z;oy=height/2-y*z
      snap=false
    }
    c.setTransform(dpr,0,0,dpr,0,0)
    if(wide) {
      const dw=Math.max(width,height*mapWidth/mapHeight),dh=dw*mapHeight/mapWidth
      const portrait=LAYOUTS && height>=width*1.5
      c.drawImage(portrait?images.terrain:wash,(width-dw)/2,(height-dh)/2,dw,dh)
      c.fillStyle=portrait?'#0b101bd4':'#12141cd9'
      c.fillRect(0,0,width,height)
      c.strokeStyle=layout.color??'#b69059'
      c.strokeRect(ox-1,oy-1,z*mapWidth+2,z*mapHeight+2)
    }
    c.translate(ox,oy);c.scale(z,z)
    c.imageSmoothingQuality=scene.budget?.light?'low':'medium'
  }
  // Share unit gradients across roofs, lamps and shadows. A flickering
  // alpha belongs to this draw only and never grows the paint cache.
  const glows=new Map(),soft=new Map()
  // Fog, embers and lit glass share a small premultiplied falloff per
  // color. Stretching that tile avoids rebuilding hundreds of gradients.
  function glow(color){
    let stamp=soft.get(color)
    if(!stamp){
      if(soft.size>=96)return
      stamp=document.createElement('canvas')
      stamp.width=stamp.height=64
      const ink=stamp.getContext('2d')
      const gradient=ink.createRadialGradient(32,32,0,32,32,32)
      gradient.addColorStop(0,color);gradient.addColorStop(1,'transparent')
      ink.fillStyle=gradient
      ink.fillRect(0,0,64,64)
      soft.set(color,stamp)
    }
    return stamp
  }
  function pool(x,y,rx,ry,color) {
    if(rx<=0||ry<=0)return
    const alpha=c.globalAlpha
    if(color.startsWith('rgba(')){
      const end=color.lastIndexOf(',')
      c.globalAlpha*=limit(Number(color.slice(end+1,-1)),0,1)
      color='rgb('+color.slice(5,end)+')'
    }
    if(worldLayer&&rx<185&&ry<185){
      const stamp=glow(color)
      if(stamp){
        if(c.globalAlpha>.006)c.drawImage(stamp,x-rx,y-ry,rx*2,ry*2)
        c.globalAlpha=alpha
        return
      }
    }
    c.save()
    c.translate(x,y);c.scale(rx,ry)
    let fill=glows.get(color)
    if(!fill){
      fill=c.createRadialGradient(0,0,0,0,0,1)
      fill.addColorStop(0,color);fill.addColorStop(1,'transparent')
      if(glows.size<128)glows.set(color,fill)
    }
    c.fillStyle=fill
    c.fillRect(-1,-1,2,2)
    c.restore()
    c.globalAlpha=alpha
  }
  function oval(x,y,rx,ry,color) {
    c.beginPath();c.ellipse(x,y,rx,ry,0,0,Math.PI*2)
    c.fillStyle=color;c.fill()
  }
  const inFrame=(x,y,r)=>{
    const m=layout.scale*z
    return (x+r)*m+ox>0 && (x-r)*m+ox<width && (y+r)*m+oy>0 && (y-r)*m+oy<height
  }
  const brush={pool,oval,images,visible:inFrame,get density(){return scene.budget?.density??1}}
  const effects=atlas&&!layout.openAir?townEffects(scene,brush):null
  worldLayer?.attach(c,brush)
  function riverBanks(t){
    if(scene.lowMotion)return
    if(276*z*scene.layout.scale+ox>=0){
      icefall(c,t,scene.budget?.density,inFrame,scene.weather)
    }
    if(1190*z*scene.layout.scale+ox<width){
      for(let i=0;i<28*(scene.budget?.density??1);i++){
        const a=(t*.22+i*.41)%1
        const x=1259+i*41%136+Math.sin(a*4+i)*9+10*a
        pool(x,455+Math.sin(i)*10-a*78,15+a*16,12+a*23,'rgba(241,255,255,'+(.35*(1-a))+')')
      }
      for(let i=0;i<17;i++){
        const a=(t*.151+i/17)%1
        const x=1356+i*53%158-a*82+Math.sin(i+a*11)*12
        const y=314+a*166
        c.save()
        c.translate(x,y);c.rotate(a*8+i)
        c.globalAlpha=Math.min(1,7*a,7*(1-a))
        oval(0,0,2.7,1+.5*Math.sin(a*21+i),i%2?'#c94227':'#ea6831')
        c.restore()
      }
    }
  }
  function landmarks(time){
    const {stops,scale}=scene.layout
    if(!stops)return
    const t=scene.lowMotion?0:time/1000
    c.save()
    c.scale(scale,scale)
    if(FALLS){
      riverBanks(t)
      if(ATLAS)winter(c,t,brush,scene.lowMotion,scene.weather,worldLayer)
    }
    if(stops[0].posts) {
      c.globalCompositeOperation='lighter'
      // The raised crossings cast their light from the mounted glass.
      if(!worldLayer)for(const stop of stops) {
        if(ATLAS&&!inFrame(stop.x,stop.y,130))continue
        const lit=scene.visited.has(stop)||scene.book?.town.stage===3
        for(const [x,y] of stop.posts) {
          const beat=Math.sin(t*5+x)*2
          if(lit) {
            pool(x,y+16,48,31,'#f4772755')
            pool(x,y-6,28+beat,33,'#fc6726bb')
            pool(x,y-4,8,13+beat,'#ffde67ed')
            for(let i=0;i<6;i++){
              const a=(t*.7+i/6+x)%1
              oval(x+Math.sin(a*6+x+i)*9*a,y-a*42,1.4-a,2-a,'#ffd06f')
            }
          } else pool(x,y,12+beat,15,'#ffaf5e77')
          for(let i=0;i<6;i++){
            const wave=Math.sin(t*2.8+i*2+x)
            const reflectionX=x+Math.sign(x-stop.x)*26
            oval(reflectionX+wave*2,(y<550?565:633)+(y<550?1:-1)*i*6,6+wave*4,1.1,lit?'#ff994755':'#ffc27022')
          }
        }
      }
      if(scene.book?.town.stage===3||stops.every(stop=>scene.visited.has(stop))){
        for(const x of [679,837])pool(x,907,52,60,'#ff872587')
      }
    } else {
      for(let i=0;i<26;i++){
        const f=(t*.24+i*.39)%1
        const x=1154+(i*43)%193+Math.sin(f*3+i)*16
        pool(x,552+Math.sin(i)*27-f*84,20+f*18,14+f*21,'rgba(230,255,255,'+(.36*(1-f))+')')
      }
      for(let i=0;i<15;i++){
        const f=(t*.18+i/15)%1
        const x=1287+(i*51)%220-f*116+Math.sin(i+f*12)*12
        oval(x,419+f*161,2+Math.sin(i+f*22),1.4,'#b73524d6')
      }
    }
    c.restore()
  }
  function shadow(s) {
    const {x,y,w,h,arch,tree}=s
    if(s.key==='banner') {
      pool(x+w*(s.flip?.26:-.26),y-h*.02,w*.36,h*.1,'#281626bc')
      return
    }
    if(arch) {
      for(const d of [-.19,.26]) pool(x+w*d,y-7,49,16,'#1d1a26da')
      return
    }
    pool(x+w*.085,y-h*.061,w*.62,h*.147,'#192440ab')
    pool(x,y-4,w*(tree?.2:.54),8,'#151626db')
    if(s.id) pool(x,y-3,32,13,'#f9b25780')
  }
  // A sloping roof should not blink out when the player grazes a corner.
  function occlusion(s) {
    const behind=player.y-s.y+s.h
    const inset=s.w*.49-Math.abs(player.x-s.x)
    if(behind<=0 || player.y>=s.y || inset<=0)return 0
    if(!atlas)return 1
    const amount=limit(Math.min((behind-s.h*.09)/34,inset/20),0,1)
    return amount*amount*(3-2*amount)
  }
  function object(s,t) {
    const {x,y,w,h,key,crop,tree,arch,fire}=s
    const overlap=player.y<y && player.y>y-h && Math.abs(player.x-x)<w*.53
    c.save()
    if(!worldLayer&&!scene.wide && overlap && !fire && !arch) c.globalAlpha=1-occlusion(s)*(tree?.65:.74)
    const img=images[key]
    if(s.flip){c.translate(2*x,0);c.scale(-1,1)}
    if(key==='flowers') {
      // Repeat two sections of the fence for the eleven flowers on Ash-House Row.
      const unit=w/(img.width+95)
      c.drawImage(img,0,0,224,img.height,x-w/2,y-h,224*unit,h)
      c.drawImage(img,129,0,img.width-129,img.height,x-w/2+224*unit,y-h,(img.width-129)*unit,h)
    } else if(worldLayer)worldLayer.object?.(s,t)
    else if(crop) c.drawImage(img,...crop,x-w/2,y-h,w,h)
    else if(arch && overlap && !scene.wide){
      // Keep both stone gateposts solid. Only fade the roof above the walkway.
      const opacity=limit(1-(player.y-y+h)/38,.20,1)
      c.globalAlpha=opacity
      c.drawImage(img,0,0,img.width,img.height*.608,x-w/2,y-h,w,h*.608)
      c.globalAlpha=1
      c.drawImage(img,0,img.height*.608,img.width,img.height*.392,x-w/2,y-h*.392,w,h*.392)
    } else c.drawImage(img,x-w/2,y-h,w,h)
    if(effects){
      c.save()
      if(worldLayer){
        c.globalAlpha*=1-s.hiddenBy*.78
        const k=(s.flip?-1:1)*s.ridge/s.h
        if(k)c.transform(1,0,-k,1,k*s.y,0)
      }
      effects.prop(c,s,t)
      c.restore()
    }
    worldLayer?.light(s)
    if(ATLAS && FALLS && key==='kettle'){
      const ms=scene.lowMotion?0:t
      pool(x,y-h*.36,23,18,'#fc872394')
      for(let i=0;i<8;i++){
        const f=(ms/2050+i/8)%1
        pool(x+2+f*10+f*4*Math.sin(i+f*8),y-h*.64-f*43,6+10*f,8+13*f,'rgba(245,253,255,'+(.56*(1-f))+')')
      }
    }
    if(fire) {
      c.globalCompositeOperation='lighter'
      const flicker=scene.lowMotion?0:Math.sin(t*.008+x)*2
      pool(x,y-12,21+flicker,19,'#fc7a204f')
      pool(x,y-12,7,6+flicker,'#ff9e3e90')
    }
    if(!scene.lowMotion && (s.slot===15 || s.slot===17 || s.slot===9)) {
      const side=s.slot===15?.23:s.slot===17?.17:-.18
      for(let n=0;n<5;n++){
        const f=(t/3100+n/5+x)%1
        pool(x+side*w+f*(scene.weather?scene.weather.wind*24:20)+Math.sin(f*6+x)*3,y-h*(s.slot===9?.32:.92)-f*49,6+f*9,9+f*8,'rgba(255,248,233,'+(.35-f*.35)+')')
      }
    }
    c.restore()
  }
  function companion(p){
    if(!p.img.complete||!p.img.naturalWidth)return
    const hop=p.moving&&!scene.lowMotion?Math.abs(Math.sin(p.phase*Math.PI*2))*2.75:0
    c.save();c.translate(p.x,p.y)
    if(p.flip!==p.reverse)c.scale(-1,1)
    oval(0,0,8,2,'#1610286e')
    c.drawImage(p.img,-11,-20-hop,22,22)
    c.restore()
  }
  function actor(p,time) {
    if(p.companion){companion(p);return}
    const me=p===player, {x,y,face,phase,moving}=p
    const musician=p.role==='lute'||p.role==='drum'
    const court=p.role==='escort'||p.role==='herald'
    const planted=ATLAS&&!me&&p.kind!=='royal-guard'&&p.activity?.type!=='rest'&&!musician
    if(!planted){
      contact.cast(x+1,y,14,4,.79)
      contact.cast(x,y,7.6,1.95,.85)
    }
    if(me) {
      c.save()
      const covered=scene.underRoof??0
      c.globalAlpha*=scene.behindPost?.06:1-.93*covered
      c.beginPath();c.ellipse(x,y,14,5.5,0,0,Math.PI*2)
      c.strokeStyle='#283544';c.lineWidth=1.9;c.stroke()
      c.strokeStyle=scene.badge?traditions[scene.book.p.badge].shade:'#ffdf89';c.lineWidth=scene.badge?1.7:1;c.stroke()
      c.restore()
    }
    c.save()
    c.translate(x,y)
    if(me) {
      drawPlayer(c,images,BANKS,p,34,time/1000,scene.lowMotion)
    } else {
      if(p.flip)c.scale(-1,1)
      const img=images[p.kind+(moving?'-walk':'')]
      const dim=moving?96:144
      const col=moving?Math.floor(phase*8)%8:face
      const sole=planted?(moving?contact.step(face,col,34):contact.boots(face,34)):dim*32.8/34
      const row=moving?face*2:0
      const t=scene.lowMotion?0:time*.001
      if(musician||p.role==='net')performancePose(c,images,p,t)
      else if(p.kind==='royal-guard'){
        c.drawImage(img,-12.25,-38.5,24.5,38.5)
        if(!scene.lowMotion)pool(8,-35,3,4,'rgba(255,231,157,'+Math.max(0,Math.sin(time*.002+p.x))*.91+')')
      }else{
        if(p.role==='shopper')p.activity.time=t+p.x
        const working=ATLAS&&(court||p.load||p.relay||p.activity||p.vendor)
        if(!working||!drawPose(c,images,p))drawCell(c,img,col*dim,row*dim,dim,dim,-17,-34*sole/dim,34,34)
      }
      if(ATLAS && (p===scene.speaker || p===scene.meeting)){
        const pulse=scene.lowMotion?0:Math.sin(time*.004)
        pool(0,-39,12,10,'#ffd571a6')
        c.fillStyle='#fff4c6'
        c.strokeStyle='#4e3018'
        c.lineWidth=.76
        c.beginPath()
        c.roundRect(-8,-45+pulse,16,10,3)
        c.fill();c.stroke()
        for(const dx of [-4,0,4])oval(dx,-40+pulse,1,1,'#3e281f')
      }
    }
    c.restore()
    if(ATLAS && FALLS && !scene.lowMotion && !scene.wide && !scene.outside) {
      // A short breath forms at the mouth and disperses in the wind.
      const a=(time*.00036+(p.breath??0))%1
      const side=me?Math.sign(Math.sin(face*Math.PI/4)):p.flip?-1:1
      const wind=scene.weather?scene.weather.wind*9:5
      if(a<.43 && (me?face<=2||face>=6:face<3)){
        const f=a/.43
        for(let i=0;i<3;i++)pool(x+side*(5+8*f)+wind*f+i,y-24-f*(7+i),3+f*6,2.2+f*5,
          'rgba(224,242,255,'+(.39*Math.sin(f*Math.PI))+')')
      }
    }
    if(me) {
      c.save();c.translate(x,y-41)
      const r=scene.wide?Math.max(5,6/z):4
      if(scene.badge&&!scene.wide){
        pool(0,-3,13,14,'#ffdf809a')
        c.drawImage(scene.badge,-8,-13,16,16)
        c.restore()
        return
      }
      c.beginPath();c.moveTo(-r,-r);c.lineTo(0,-r*.6);c.lineTo(r,-r);c.lineTo(0,r*.4);c.closePath()
      c.fillStyle='#ffda7d';c.fill();c.strokeStyle='#45270e';c.lineWidth=1;c.stroke()
      c.restore()
    }
  }

  function tracks() {
    for(const [i,m] of scene.marks.entries()) {
      c.save();c.translate(m.x,m.y);c.rotate(-m.face*Math.PI/4)
      oval(i%2?2.6:-2.6,0,1.2,2.4,'#43405252')
      c.restore()
    }
    if(scene.lookout)return
    const pause=scene.path.findIndex(p=>p.pause)
    const route=scene.tour ? scene.path.slice(0,pause>=0?Math.min(pause+1,5):8) : scene.path
    if(!route.length)return
    c.save()
    c.beginPath();c.moveTo(player.x,player.y)
    for(const p of route)c.lineTo(p.x,p.y)
    c.lineCap='round';c.setLineDash([.3,7])
    c.lineWidth=2.6;c.strokeStyle='#59432ebb';c.stroke()
    c.lineWidth=1.6;c.strokeStyle='#ffe0a9';c.stroke()
    c.setLineDash([])
    const {x,y}=route.at(-1)
    c.beginPath();c.ellipse(x,y,10,4,0,0,Math.PI*2)
    c.strokeStyle='#fff3c6';c.stroke()
    c.restore()
  }
  // Only stretch the centre of long signs. Keep the carved ends and the
  // twin icicles intact for short names and for the wider gate marker.
  function frostSign(target,name,x,y,compact) {
    const {wide,near}=scene
    const active=near===target||!!target.id&&near?.id===target.id
    const special=target.focus || target==='gate' || target.id==='town-hall' || active
    const art=special?images.crystal:images.iron
    const span=mapWidth*z
    const size=wide?(compact?limit(span/36,8.5,12.5):limit(span/98,11,17)):limit(z*10.4,14,18)
    c.font='700 '+size+'px Cinzel,serif'
    const text=c.measureText(name)
    const h=Math.round(size*(compact?2.04:2.37))
    const cap=Math.round(h*(compact?.39:special?.68:.51))
    const max=wide && target!=='gate' ?
      (compact?Math.min(span*.265,140):span*(target.id==='stat-training'?.099:.106)) : width-4
    const space=Math.min(Math.ceil(text.width+size*(compact?.42:.67)),max-2*cap)
    const w=Math.round(space+2*cap)
    const edge=Math.round(art.width*(special?.138:.102))
    if(wide)x=limit(x,ox+w/2+1,ox+span-w/2-1)
    else if(x<w/2+2 || x>width-w/2-2 || y<h/2 || y<74 && (x<295 || x>width-185))return
    const left=Math.round(x-w/2),top=Math.round(y-h*(special?.482:.437))
    // A tiny overlap between slices avoids hairlines at fractional screen densities.
    c.drawImage(art,edge,0,art.width-2*edge,art.height,left+cap-1,top,w-2*cap+2,h)
    c.drawImage(art,0,0,edge,art.height,left,top,cap,h)
    c.drawImage(art,art.width-edge,0,edge,art.height,left+w-cap,top,cap,h)
    c.save()
    c.textAlign='center';c.textBaseline='alphabetic'
    c.fillStyle=active?'#ffe7a0':special?'#bcf6ff':'#f4fbff'
    if(!compact){c.shadowColor='#77d4ff77';c.shadowBlur=3}
    const baseline=Math.round(y+(text.actualBoundingBoxAscent-text.actualBoundingBoxDescent)/2)
    c.fillText(name,left+w/2,baseline,space-size*.21)
    c.restore()
    signs.push({x:left+w/2,y,w,h:h*.73,target})
  }
  function sign(target,name,wx,wy) {
    let x=wx*z+ox
    const {wide}=scene
    const compact=wide && (FALLS?mapWidth*z<1000:CIRCULAR || LAYOUTS ? mapWidth*z<680 : width<700)
    let y=wy*z+oy
    if(atlas) {
      if(layout.openAir&&!wide&&target==='gate'&&y>height-76)return
      if((layout.openAir||x>=-60&&x<=width+60)&&y>=0&&y<height-3)
        plate(c,scene,images,signs,{span:mapWidth*z,z,width,ox,oy},target,name,x,y)
      return
    }
    const landmark=!!target.focus
    if(landmark) {
      if(compact && target===scene.layout.views[1]) y-=19
      if(compact && target===scene.layout.views[0]) y+=12
    } else if(compact && CIRCULAR && target!=='gate') {
      const offset={'battle-arena':-18,'mission-hall':-30,'stat-training':-20,
        'story-hall':-5,'town-hall':3,'card-hall':-17,cafeteria:12,shop:10}
      y+=(offset[target.id]??0)*z
    } else if(compact && scene.layout.stops && target!=='gate') {
      const row=FALLS?
        [['battle-arena','stat-training','town-hall','clan-hall','story-hall','jutsu-training'],
         ['mission-hall','cafeteria','shop','bank'],['home','village-home','tavern','card-hall','hospital']]:
        scene.layout.stops.length===3?
        [['battle-arena','stat-training','town-hall','clan-hall','story-hall','jutsu-training'],
         ['hospital','mission-hall','cafeteria','shop','bank'],['home','village-home','tavern','card-hall']]:
        [['battle-arena','stat-training','town-hall','story-hall','jutsu-training'],
         ['hospital','mission-hall','clan-hall','bank'],['home','cafeteria','shop'],['village-home','tavern','card-hall']]
      const group=row.findIndex(ids=>ids.includes(target.id))
      const i=row[group].indexOf(target.id)
      const dy=row.length===3?[185,406,739]:[139,326,529,758]
      y=oy+dy[group]*scene.layout.scale*z+(i%2?11:-11)
      if(FALLS && target.id==='hospital')y+=22
      if(group===3 && i===1) { x-=8; y-=17 }
      if(group===0)x+=((i-(row[0].length-1)/2)*.037)*mapWidth*z
      if(FALLS && group===0 && mapWidth*z<590)x=ox+mapWidth*z*[.146,.291,.469,.609,.76,.864][i]
      if(FALLS && group===1 && mapWidth*z<590)x=ox+mapWidth*z*[.254,.364,.61,.697][i]
      if(group===1 && target.id==='mission-hall')x-=5
    } else if(compact && target!=='gate'){
      const stagger=['stat-training','town-hall','jutsu-training','hospital','shop','village-home','card-hall'].includes(target.id)
      y=(target.y-64)*z+oy+(stagger?14:-14)
    }
    if(x<-60 || x>width+60 || y<0 || y>height-6)return
    if(FALLS && wide && !compact && target!=='gate'){
      if(target.id==='mission-hall') x-=6
      if(target.id==='cafeteria') x+=5
    }
    if(FALLS)return frostSign(target,name,x,y,compact)
    const size=wide && compact && LAYOUTS ? limit(mapWidth*z/35,8,11) :
      wide ? CIRCULAR ? limit(mapWidth*z/51,Math.min(width/36,10.8),15) :
      limit(z*17,compact?Math.min(11,width/35):10,16) : limit(z*8.8,13,17)
    c.font='600 '+size+'px Georgia,serif'
    const pad=wide?size*.6:12
    const w=c.measureText(name).width+2*pad, h=size*(wide?1.55:1.84)
    if(compact && LAYOUTS)x=limit(x,w/2+3,width-w/2-3)
    if(!wide && (x<w/2+3 || x>width-w/2-3 || y<h/2+4 || y<71 && (x<285 || x>width-190)))return
    const active=scene.near===target
    c.save()
    c.translate(Math.round(x),Math.round(y))
    c.beginPath()
    const b=h/2,l=w/2
    c.moveTo(-l+4,-b);c.lineTo(l-4,-b);c.lineTo(l,-b+4);c.lineTo(l,b-4);c.lineTo(l-4,b)
    c.lineTo(-l+4,b);c.lineTo(-l,b-4);c.lineTo(-l,-b+4);c.closePath()
    c.shadowColor='#060810cb';c.shadowBlur=6;c.shadowOffsetY=2
    c.fillStyle=landmark?'#102c38ef':active?'#5c3822':'#171921eb';c.fill()
    c.shadowBlur=0;c.shadowOffsetY=0
    c.strokeStyle=landmark?'#a4dce6':active?'#ffdd86':'#c4a36a';c.lineWidth=1;c.stroke()
    c.fillStyle=landmark?'#c2f3ff':active?'#ffe8ae':'#fff2d6'
    c.textAlign='center';c.textBaseline='middle'
    c.fillText(name,0,.5)
    c.fillStyle=landmark?'#a4dce6':'#f2ce8b'
    c.beginPath();c.moveTo(-4,b);c.lineTo(0,b+4);c.lineTo(4,b);c.fill()
    c.restore()
    signs.push({x,y,w,h,target})
  }
  const visible=[],actors=[],sorted=[],view={}
  const byFeet=(a,b)=>(a.sortY??a.y)-(b.sortY??b.y)
  function draw(dt,time) {
    if(scene.viewport&&!(scene.viewport.innerWidth>0&&scene.viewport.innerHeight>0))return
    viewport(dt)
    const {outside,wide}=scene
    visible.length=actors.length=sorted.length=0
    if(!outside){
      for(const s of scene.things)if((s.x+s.w*.7)*z+ox>0 && (s.x-s.w*.7)*z+ox<width &&
        (s.y+(worldLayer?s.h*.32:0))*z+oy>-50 && (s.y-s.h-50)*z+oy<height)visible.push(s)
      for(const p of scene.people)if(!p.hidden&&(!ATLAS||inFrame(p.x/layout.scale,p.y/layout.scale,56)))actors.push(p)
    }
    actors.push(player)
    if(scene.partner&&!outside)actors.push(scene.partner)
    if(worldLayer){
      Object.assign(view,{width,height,dpr,z,ox,oy})
      worldLayer.prepare(dt,visible,actors,view)
    }
    if(outside) {
      c.fillStyle='#15212b'
      c.fillRect(0,0,external?.width??1560,external?.height??1560)
      c.drawImage(images.ground,0,0,external?.width??1560,external?.height??1560)
    }
    else {
      if(!worldLayer)c.drawImage(images.terrain,0,0,mapWidth,mapHeight)
      if(atlas)effects?.world(c,time,false)
      else landmarks(time)
    }
    if(!worldLayer)visible.forEach(shadow)
    else worldLayer.walkway?.()
    tracks()
    if(ATLAS&&!outside)for(const s of scene.stands)if(inFrame(s.x/layout.scale,s.y/layout.scale,26))sorted.push(s)
    sorted.push(...actors,...visible)
    sorted.sort(byFeet)
    for(const item of sorted) {
      if(ATLAS && item.cargo){
        c.save()
        worldLayer?.clip?.(c,item.x,item.y)
        counter(c,images,item)
        c.restore()
      }
      else if(item.key)object(item,time)
      else if(worldLayer)worldLayer.sprite(c,item,time,actor)
      else actor(item,time)
    }
    effects?.world(c,time,true)
    if(worldLayer)worldLayer.front(visible)
    else if(ATLAS&&!outside)villageLight(c,scene,brush,images,time)
    c.setTransform(dpr,0,0,dpr,0,0)
    if(worldLayer)worldLayer.sky?.()
    else if(atlas)effects.air(c,time,width,height)
    if(!worldLayer&&!atlas && !scene.lowMotion && !wide) {
      const total=ATLAS?Math.round(Math.min(215,width*height/5000)*scene.budget.density):flakes.length
      for(let i=0;i<total;i++) {
        const [x,y,s]=flakes[i]
        const sy=(y*height+time*.028*(.55+s))%height
        const sx=(x*width+time*.012+Math.sin(y*20+time*.001)*18+width)%width
        oval(sx,sy,.6+s*.95,.75+s,'#ffffffe0')
      }
    }
    signs.length=0
    if(atlas && scene.labels && wide) {
      for(const v of layout.views)sign(v,v.name,v.label[0]*layout.scale,v.label[1]*layout.scale)
    }
    if(FALLS && scene.labels && wide){
      const {views,scale}=scene.layout
      sign(views[0],views[0].name,124*scale,401*scale)
      sign(views[1],views[1].name,1353*scale,417*scale)
    }
    if(!scene.gateView&&!scene.lookout?.race&&(scene.labels || (wide && !CIRCULAR && !LAYOUTS))) {
      for(const s of visible) {
        if(!s.id || !wide && (worldLayer?s.hiddenBy:occlusion(s))>.15)continue
        if(worldLayer&&!wide&&scene.options.plates==='near'&&scene.goal!==s.id&&
          scene.objective!==s.id&&Math.hypot(player.x-s.x,player.y-s.y)>203)continue
        const labelHeight=atlas?(s.sign??(wide?.79:.84)):wide && (!CIRCULAR || mapWidth*z<680) ? .49 : .72
        sign(s,FACILITIES[s.id],s.x,s.y-s.h*labelHeight)
      }
    }
    const entry=outside?(external?.gate??outsideGate):gate
    if(outside || !scene.lookout?.race&&!scene.gateView&&(!worldLayer||scene.labels) && (wide ? !CIRCULAR && !LAYOUTS || scene.labels : player.y<gate.y-166 || player.y>gate.y-55))
      sign('gate',outside?(layout.title??'Frostfang Village'):atlas?layout.exit+'  ·  '+(layout.exitTarget??(external.public?'Plaza':'Outskirts')):'South Gate  ·  Outskirts',
        entry.x,entry.y-(outside?112:scene.lookout?.project?213*layout.scale:atlas?(wide?75:110)*layout.scale:wide && scene.layout.stops?67:113))
    if(worldLayer){
      if(!scene.gateView)scene.guidance?.draw(c,view,signs)
    }
    else if(ATLAS&&!outside){
      if(!scene.signals?.[scene.marker])compass(c,scene,signs)
      drawAlerts(c,scene,signs)
    }
    if(wide||scene.gateView) {
      const px=player.x*z+ox,py=(player.y-14)*z+oy
      c.save()
      if(!wide)c.globalAlpha=limit((scene.gateView-.44)*3,0,1)
      c.beginPath();c.arc(px,py,9,0,Math.PI*2)
      c.strokeStyle='#17141e';c.lineWidth=4;c.stroke()
      c.strokeStyle='#ffdb85';c.lineWidth=2;c.stroke()
      c.restore()
    }
  }
  function resident(point) {
    const radius=Math.max(13,17/z)
    const cost=p=>Math.hypot(point.x-p.x-(p.yieldX??0),point.y-(p.y-15)-(p.yieldY??0))
    return scene.people.filter(p=>!p.hidden&&!p.animal&&!p.entry&&cost(p)<radius+2 &&
      !scene.things.some(s=>s.y>p.y && (worldLayer?.blocks?worldLayer.blocks(s,point):
        point.y>s.y-s.h*.8 && point.y<s.y && Math.abs(point.x-s.x)<s.w*.39 && !s.arch)))
      .sort((a,b)=>cost(a)-cost(b))[0]
  }
  function hit(x,y){
    const plate=signs.find(s=>Math.abs(s.x-x)<s.w/2+2&&Math.abs(s.y-y)<s.h/2+4)
    return plate?.target??signs.find(s=>s.alert&&Math.hypot(x-s.alert.x,y-s.alert.y)<s.alert.r)?.target
  }
  return {draw,resident,reset:()=>{snap=true},toWorld:world,hit}
}
