import {roomPainting} from './room-paint.js'
import {drawPlayer} from '../actor-sheet.js'
import {workbench,seated} from './work.js'
import {footfall} from './footfall.js'
import {banner} from '../keepsakes.js'
import {traditions} from './belonging.js'
import {crew} from './cast.js'
import {arenas} from './games.js'
import {practices} from './ledger.js'

const tau=Math.PI*2
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v))
function image(src){
  const pic=new Image()
  pic.decoding='async'
  pic.src=src
  return pic
}
function place(el,x,y){
  // Moving the two labels must not lay out the whole dialogue on each step.
  const position=Math.round(x)+'px '+Math.round(y)+'px'
  if(el.style.translate!==position)el.style.translate=position
}
// Start decoding the selected room during the last few steps of the
// approach. This does not open a service or change the player's ledger.
export function roomArt({pack,key,loadSprite,person,book,floor,id,illustration,service=false}){
  const home=id==='village-home',{neighbor}=floor
  const backdrop=image(home?pack.yards[key]:pack.maps[key][id])
  const practice=home?image(pack.art.practice):null
  const pet=neighbor?.pet?image(pack.art['pet-'+(book.p.activePet||key)]):null
  const foe=key==='central'?
    (id==='relic-dungeons'?'hollow-warden':id==='world-boss-clearing'?'hollow-hound':
      id==='pet-colosseum'?'raiju-storm-hound':'coast-banner-sentry'):'coast-banner-scout'
  const strip=pack.work?.[id]
  const sheet=strip&&!floor.tableFront?image(strip):null
  const residents=[person.kind,'workshop']
  if(neighbor&&!neighbor.pet)residents.push(crew[neighbor.index])
  if(!service&&arenas.includes(id))residents.push(foe)
  // These are separate images in the dialogue. They need not block the
  // walkable room. Keep the decoded references only for this visit.
  const details=home||service?[]:[pack.art[person.icon],pack.art.ryo]
  if(!home&&!service&&matchMedia('(min-width:761px) and (min-height:601px) and (min-aspect-ratio:1/1)').matches)
    details.push(illustration)
  const icons=details.filter(Boolean).map(image)
  for(const img of icons)img.decode().catch(()=>{})
  // Some canvases decode the compressed painting again on first draw.
  // Keep a drawable bitmap for this approach only. A changed destination
  // may release it while decoding is still in flight.
  let released=false
  const art={id,backdrop,practice,pet,foe,icons,sheet,failed:false,decoded:false,
    release(){
      released=true
      art.texture?.close()
      art.texture=null
    }}
  async function floorTexture(){
    await backdrop.decode()
    if(released||typeof createImageBitmap!=='function')return
    try{
      const bitmap=await createImageBitmap(backdrop)
      if(released)bitmap.close()
      else art.texture=bitmap
    }catch{ /* The decoded image is usable even when bitmaps are unavailable. */ }
  }
  const ready=art.ready=Promise.all([
    floorTexture(),
    sheet?.decode().catch(()=>{art.sheet=null}),
    ...[practice,pet].filter(Boolean).map(img=>img.decode()),
    ...residents.map(loadSprite)
  ])
  // Steering can cancel the visit before anything waits for this promise.
  ready.then(()=>{art.decoded=true},()=>{art.failed=true})
  return art
}
export function roomView({stage,budget,crests,pack,key,images,art,person,book,floor,walker,door,lowMotion,banks,scene}){
  const canvas=stage.querySelector('canvas'),c=canvas.getContext('2d',{alpha:false})
  const contact=footfall(c)
  const plate=stage.querySelector('#inn-host'),glint=stage.querySelector('#inn-glint')
  const {staff,counter,lip,neighbor,relic}=floor
  const buttons=Array.from(stage.querySelectorAll('.fitting'),el=>[el,floor.points[el.dataset.point]])
  const {hero}=walker
  const id=door.id,home=id==='village-home'
  const {backdrop,practice,pet,foe,ready}=art
  const work=workbench({c,key,images,contact,person,id,staff,counter,hero,lowMotion,budget,sound:scene?.sound,sheet:art.sheet})
  const crest=home?new Image():null
  let owner=''
  let scale=1,left=0,top=0,sec=0,flash=null,last=0
  // CSS sizes the floor from the viewport and the open activity. Read it
  // after the new mode is applied, never halfway through a dialog change.
  // The first frame back from a menu should already have the right crop.
  let size,measuredOpen,plateWidth,plateHeight,windowWidth,windowHeight
  function invalidate(){size=null}
  window.addEventListener('resize',invalidate)
  window.visualViewport?.addEventListener('resize',invalidate)
  function pool(x,y,rx,ry,fill){
    c.fillStyle=fill;c.beginPath();c.ellipse(x,y,rx,ry,0,0,tau);c.fill()
  }
  const gradients=new Map()
  function glow(x,y,r,rgb,amount){
    if(amount<=0)return
    let g=gradients.get(rgb)
    if(!g){
      g=c.createRadialGradient(0,0,0,0,0,1)
      g.addColorStop(0,'rgb('+rgb+')')
      g.addColorStop(1,'rgba('+rgb+',0)')
      gradients.set(rgb,g)
    }
    c.save()
    c.translate(x,y);c.scale(r,r)
    c.globalAlpha*=Math.min(1,amount)
    c.fillStyle=g;c.fillRect(-1,-1,2,2)
    c.restore()
  }
  const decor=floor.room&&roomPainting(c,floor.room,images,hero,contact,glow,key==='moonshadow',lowMotion)
  function base(x,y,me=false){
    contact.cast(x+2,y-1,46,12,.6)
    contact.cast(x,y,24,6,.87)
    if(me){
      c.strokeStyle='#402c1b';c.lineWidth=4.5;c.beginPath();c.ellipse(x,y,37,12,0,0,tau);c.stroke()
      c.strokeStyle='#ffe490';c.lineWidth=2.2;c.stroke()
    }
  }
  function player(x,y,size=108){
    base(x,y,true)
    c.save()
    c.translate(x,y)
    drawPlayer(c,images,banks,hero,size,sec,lowMotion)
    c.restore()
  }
  function resident(kind,x,y,face=0,flip=false,size=120){
    c.save()
    c.translate(x,y)
    if(flip)c.scale(-1,1)
    const baseline=contact.boots(face,size)
    const height=size+(lowMotion?0:.72*Math.sin(sec*2.3+x))
    c.drawImage(images[kind],face*144,0,144,144,-size*.5,-height*baseline/144,size,height)
    c.restore()
  }
  function friend(){
    const {x,y,index}=neighbor
    if(pet){
      if(!pet.naturalWidth)return
      base(x,y)
      const rise=lowMotion?0:Math.sin(sec*3.7)*1.15
      c.save();c.translate(x,y);c.scale(-1,1)
      c.drawImage(pet,-43,-77-rise,86,84+rise)
      c.restore()
    }else{
      // Face the person being addressed. Randomly toggling between diagonal
      // poses shifts the supporting leg even when the character is still.
      const towards=Math.hypot(hero.x-x,hero.y-y)<122?hero:staff
      const side=towards.x<x
      const face=towards.y<y-48?3:towards.y>y+32?1:2
      resident(crew[index],x,y,face,side,111)
    }
  }
  function atmosphere(){
    const cold=key==='moonshadow'
    const warm=cold?'244,142,243':'255,155,57'
    c.save()
    c.globalCompositeOperation='screen'
    if(decor)decor.fixtures(sec,scene?.weather?.night??0)
    else for(const x of [78,522]){
      glow(x,105,109,warm,.19+.035*Math.sin(sec*6+x))
    }
    const oven=id==='cafeteria'||id==='crafter'||id==='tavern'
    if(oven&&!lowMotion){
      const x=id==='crafter'?298:232,y=lip||184
      for(let i=0;i<17*budget.density;i++){
        const t=(sec*.47+i*.23)%1,px=x+20*Math.cos(i+4*t),py=y-8-99*t
        if(id==='crafter'){pool(px,py,1.6,2.8,'rgba(255,167,45,'+(1-t)+')');continue}
        glow(px,py,10+t*16,'237,233,222',.14*Math.sin(t*Math.PI))
      }
    }
    for(let i=0;i<29*budget.density;i++){
      const x=(i*101+Math.sin(i+sec*.5)*24)%600,y=560-(i*47+sec*(5+i%6))%501
      const a=.6*Math.max(0,Math.sin(i*19+sec*.77))
      pool(x,y,1.25,1.25,'rgba(255,231,149,'+a+')')
    }
    c.restore()
  }
  function path(){
    if(!walker.path.length)return
    const end=walker.path.at(-1)
    c.beginPath();c.moveTo(hero.x,hero.y)
    for(const p of walker.path)c.lineTo(p.x,p.y)
    c.setLineDash([3,10]);c.strokeStyle='#ffefab9c';c.lineWidth=2.4;c.stroke();c.setLineDash([])
    c.beginPath();c.ellipse(end.x,end.y,18+2*Math.sin(sec*8),7,0,0,tau);c.stroke()
  }
  function effect(){
    if(!flash||lowMotion)return
    const t=(last-flash.start)/670
    if(t>1){flash=null;return}
    const h=hero.y-57,w=hero.x
    const color=flash.color==='duel-strike'?'255,127,62':flash.color==='duel-ward'?'75,208,255':'255,221,111'
    c.save();c.globalCompositeOperation='screen'
    glow(w,h,95,color,.57*Math.sin(t*Math.PI))
    c.strokeStyle='rgba('+color+','+(1-t)+')'
    c.lineWidth=(1-t)*6;c.beginPath()
    c.arc(w,h,28+t*47,-1+t*5,4+t*5);c.stroke()
    for(let i=0;i<19;i++){
      const a=i*5.47,r=9+t*(44+i*1.55)
      pool(w+Math.cos(a)*r,h+Math.sin(a)*r,2.5-t*2,3.5-t*2,'rgba('+color+','+(1-t)+')')
    }
    c.restore()
  }
  function yard(){
    c.drawImage(art.texture??backdrop,0,0,900,600)
    if(owner!==book.p.decor){
      owner=book.p.decor
      if(owner&&Object.hasOwn(crests,owner))crest.src=crests[owner]
    }
    if(owner&&crest.complete&&crest.naturalWidth){
      for(const x of [304,596])banner(c,crest,x,79,48,traditions[owner].shade,sec)
    }
    if(book.active){
      const [,,px,py]=practices[book.active],x=px*9,y=py*6
      const col=lowMotion?0:Math.floor(sec*4)%4,row=Object.keys(practices).indexOf(book.active)
      const n=practice.width/4
      pool(x,y,43,10,'#080b164c')
      glow(x,y-45,91,'255,228,134',.32)
      c.drawImage(practice,n*col,row*n,n,n,x-76,y-139,152,152)
    }else player(451,338,119)
    for(let i=0;i<30*budget.density;i++){
      const x=(i*137+sec*6)%904,y=(i*73+sec*16)%600
      pool(x,y,1.5,1.5,key==='frostfang'?'#f0fafaff':'#ffdc997e')
    }
  }
  // The referee watches from behind the two fighters. Resolve each turn
  // with a short advance, impact and recovery using the walk sheet.
  function faceoff(match){
    const since=lowMotion||!flash?1:clamp((last-flash.start)/670,0,1)
    const attack=flash?.color!=='duel-ward'
    const push=Math.sin(Math.min(1,since*2.1)*Math.PI)
    const reply=Math.sin(Math.max(0,(since-.50)*2)*Math.PI)
    const left=190+(attack?push*99:0),right=410-(match.life?reply*79:0)
    const level=counter?Math.max(375,lip+156):369
    if(counter)work.draw(sec)
    else{
      resident(person.kind,300,level-103,0,false,106)
    }
    if(pet){
      base(left,level,true)
      c.drawImage(pet,left-55,level-106-7*push,110,111)
    }else{
      const original={...hero}
      hero.face=2;hero.moving=push>.01&&attack;hero.phase=since*1.75
      player(left,level)
      Object.assign(hero,original)
    }
    c.save()
    if(!match.life)c.globalAlpha=.45
    resident(foe,right,level,2,true,120)
    c.restore()
    if(since<1){
      const strike=since<.5
      const x=strike?364:239,y=level-56,t=strike?push:reply
      if(strike?attack:match.life){
        glow(x,y,85,attack?'255,190,71':'82,199,255',t*.9)
        c.save()
        c.strokeStyle=attack?'#ffedbb':'#80eaff'
        c.globalAlpha=t;c.lineWidth=4
        c.beginPath();c.arc(x,y,31+t*18,1.7+since*6,4.6+since*6);c.stroke()
        c.restore()
      }
    }
    for(const [x,n,max,color] of [[190,match.hp,36,'#a7da89'],[410,match.life,match.max,'#f19177']]){
      c.fillStyle='#190d0dcc';c.fillRect(x-47,level+26,94,9)
      c.fillStyle=color;c.fillRect(x-45,level+28,90*n/max,5)
    }
  }
  const guest={y:hero.y,draw:()=>isSeated?seated(c,images.player,banks,floor.points['use-bowl']):player(hero.x,hero.y)}
  const actors=[{y:staff.y,draw:work.draw},guest,...(decor?.objects??[])]
  if(neighbor)actors.push({y:neighbor.y,draw:friend})
  let isSeated=false,standingNear=false,focus=0
  const byFeet=(a,b)=>a.y-b.y
  function draw(time,open,match=null,sitting=false){
    if(!backdrop.naturalWidth)return
    if(!size||measuredOpen!==open||windowWidth!==innerWidth||windowHeight!==innerHeight){
      windowWidth=innerWidth;windowHeight=innerHeight
      size=scene?.world?{width:stage.clientWidth,height:stage.clientHeight}:stage.getBoundingClientRect()
      if(!open){
        plateWidth=plate.offsetWidth
        plateHeight=plate.offsetHeight
      }
      measuredOpen=open
    }
    if(!size.width||!size.height){invalidate();return}
    const w=size.width,h=size.height,d=budget.scale(w,h,devicePixelRatio||1,true)
    // A settled counter or courtyard needs only a gentle idle cadence.
    // Never throttle input, foot travel, resizing or combat feedback.
    if(open&&!flash&&!match&&canvas.width===Math.round(w*d)&&canvas.height===Math.round(h*d)
      &&time-last<(budget.light?78:32))return
    const dt=last?clamp((time-last)/1000,0,.08):0
    last=time;sec=lowMotion?0:time/1000
    const wide=home?900:600
    if(canvas.width!==Math.round(w*d)||canvas.height!==Math.round(h*d)){
      canvas.width=Math.round(w*d);canvas.height=Math.round(h*d)
    }
    const talking=decor&&walker.near('talk')
    if(decor&&!lowMotion){
      const target=talking||walker.goal==='talk'&&Math.abs(hero.y-staff.y)<205?1:0
      focus+=(target-focus)*(1-Math.exp(-dt*7))
    }
    scale=Math.max(w/wide,h/600)*(1+.047*focus)
    const cx=home?450:300+(hero.x-300)*.61
    const cy=home?300:match?275:open?(staff.y+hero.y)*.5-51:hero.y*.56+105
    left=clamp(w/2-(cx+focus*(staff.x-cx)*.25)*scale,w-wide*scale,0)
    top=clamp(h/2-(cy-31*focus)*scale,h-600*scale,0)
    c.setTransform(d*scale,0,0,d*scale,d*left,d*top)
    c.imageSmoothingEnabled=true
    c.imageSmoothingQuality=budget.light?'low':'medium'
    if(flash&&time-flash.start>670)flash=null
    if(home){yard();return}
    c.drawImage(art.texture??backdrop,0,0,600,600)
    atmosphere()
    if(match){faceoff(match);return}
    if(decor){
      decor.tracks(sec)
      decor.cast(hero.x,hero.y)
      if(!counter)decor.cast(staff.x,staff.y)
      if(neighbor)decor.cast(neighbor.x,neighbor.y,neighbor.pet?.69:1)
    }
    if(!open)path()
    guest.y=hero.y
    isSeated=sitting
    for(const a of actors.sort(byFeet))a.draw(sec)
    if(decor&&standingNear!==talking){
      standingNear=talking
      plate.classList.toggle('within',standingNear)
    }
    effect()
    if(!open){
      // Reserve the entire tap area, including the invisible padding.
      // On small screens move the name toward the free side of the desk
      // before shifting a marker away from its painted object.
      const half=plateWidth*.5
      let hx=clamp(left+staff.x*scale,half+3,w-half-3)
      let hy=Math.max(plateHeight+3,top+(staff.y-(id==='crafter'?137:128))*scale)
      const gx=clamp(left+relic.x*scale,24,w-24)
      let gy=clamp(top+relic.y*scale,24,h-25),lastX=-100
      for(const [el,point] of buttons){
        if(decor)el.classList.toggle('within',walker.near(point.token)||walker.goal===point.token)
        let px=clamp(left+point.x*scale,lastX+48,w-23)
        const py=clamp(top+point.y*scale,23,h-73)
        if(Math.abs(hx-px)<half+25&&py>hy-plateHeight-25&&py<hy+33){
          if(staff.x<270){
            hx=Math.max(half+3,px-half-26)
            px=Math.max(px,hx+half+25)
          }else hy=Math.max(plateHeight+3,py-34)
        }
        if(Math.abs(gx-px)<49&&Math.abs(gy-py)<49)gy=py+50
        lastX=px
        place(el,px,py)
      }
      if(Math.abs(gx-hx)<half+25&&gy>hy-plateHeight-24&&gy<hy+33)gy=hy+36
      place(plate,hx,hy)
      place(glint,gx,gy)
    }
  }
  function pointer(event){
    const r=canvas.getBoundingClientRect()
    if(!r.width||!r.height)return
    const x=(event.clientX-r.left)*(size?.width??r.width)/r.width
    const y=(event.clientY-r.top)*(size?.height??r.height)/r.height
    walker.hit((x-left)/scale,(y-top)/scale)
  }
  return {draw,ready,pointer,step:(type,left)=>decor?.step(type,left,sec),work:work.serve,flash:color=>{flash={start:last,color}},
    companion:()=>{if(pet)pet.src=pack.art['pet-'+(book.p.activePet||key)]},
    resize:invalidate,
    destroy:(keepArt=false)=>{
      if(!keepArt)art.release()
      plate.classList.remove('within')
      window.removeEventListener('resize',invalidate)
      window.visualViewport?.removeEventListener('resize',invalidate)
    }}
}
