// Split embellished signs into fixed tips and centre ornament with
// stretchable rails. A short Shop sign keeps the same inlays as a long hall.
const style={
  central:[.126,.211,.39,'#ffedbd'],
  sunscar:[.126,.211,.39,'#ffedbd'],
  stormveil:[.146,.184,.411,'#ebf9ff'],
  'ashen-leaf':[.126,.177,.378,'#fff3cd'],
  moonshadow:[.142,.188,.457,'#fbebff'],
}
const clamp=(a,l,h)=>Math.max(l,Math.min(h,a))
function inlay(c,art,x,y,w,h,end,portion,regal) {
  const tip=Math.round(portion*art.width)
  const cx=art.width/2
  const gem=regal?Math.round(art.width*.09):0
  const jewel=regal?Math.min(Math.round(h*.52),Math.ceil((w-2*end)*.27)):0
  const from=[0,tip,cx-gem,cx+gem,art.width-tip,art.width]
  const to=[0,end,w/2-jewel,w/2+jewel,w-end,w]
  for(let i=0;i<5;i++) {
    if(to[i+1]<=to[i])continue
    c.drawImage(art,from[i],0,from[i+1]-from[i],art.height,x+to[i],y,
      to[i+1]-to[i]+(i<4?.45:0),h)
  }
}

export function plate(c,scene,images,signs,viewport,target,name,x,y) {
  const {near,wide,layout}=scene
  const {span,z,width,ox,oy}=viewport
  const compact=wide && span<750
  const entry=target==='gate'
  const terrace=layout.openAir&&!wide&&target.id==='watch'
  // Leave the balcony clear as the player steps up to the rail.
  if(terrace&&scene.player.y<target.y+target.h*.81)return
  const active=near===target||!!target.id&&near?.id===target.id
  const special=entry || !!target.focus || target.id===layout.principal || active
  const [plain,fancy,baseline,ink]=style[layout.key]
  const art=special?images.regal:images.plate
  const size=wide?(compact?clamp(span/41,8.2,11.4):clamp(span/90,11.5,17)):clamp(z*10.9,14.5,18)
  c.font='700 '+size+'px Cinzel,serif'
  // Along Sunscar’s pair of market streets, the opposite doors are more
  // than one phone width apart. Leave a sign pointing along each lane.
  const guide=layout.openAir&&!wide&&target.id&&target.id!=='watch'
  const half=guide?c.measureText(name).width*.5+size*2.35:0
  if(guide&&(x<half||x>width-half)){
    name=x<half?'‹ '+name:name+' ›'
    x=clamp(x,half+3,width-half-3)
  }
  const text=c.measureText(name)
  const h=Math.round(size*(compact?(special?2.18:1.79):(special?2.65:1.98)))
  const cap=Math.round(h*(compact?.43:terrace&&z<1.2?.37:special?.72:.68))
  const slot=terrace?Math.max(96,186*z*layout.scale):guide?Math.min(width*.47,half*2-1):wide&&!entry?(layout.openAir?span*.29:compact?span*.232:span*(layout.key==='central'?.169:.122)):width-4
  const w=Math.ceil(Math.min(text.width+cap*2+size*(compact?.33:.54),slot))
  const mid=special?baseline:.50
  const gap=compact?1:3
  if(wide){
    x=clamp(x,ox+w/2+1,ox+span-w/2-1)
    const top=oy+h*mid+1,bottom=oy+layout.height*z-h*(1-mid)-1
    y=clamp(y,top,bottom)
    const available=(u,v)=>v>=top && v<=bottom && signs.every(r=>Math.abs(r.x-u)>=(w+r.w)/2+gap||Math.abs(r.y-v)>=(h+r.h)*.46+gap)
    // Stagger plates when several rooftops share a level, especially on phones.
    if(!available(x,y)) {
      outer:for(const d of [.28,.57,.84,1.12,1.41,1.71,2.05,2.38,2.75]) {
        for(const dir of [-1,1]) {
          const next=y+dir*h*d
          if(available(x,next)) {y=next;break outer}
        }
      }
    }
  } else {
    const edge=!layout.openAir&&(x<305||x>width-285)
    if(guide)x=clamp(x,w/2+5,width-w/2-5)
    if(x<w/2+1 || x>width-w/2-1 || y<h/2 || y<72 && edge)return
    if(signs.some(r=>Math.abs(r.x-x)<(w+r.w)/2-1 && Math.abs(r.y-y)<(h+r.h)*.42))y-=h
    if(y<69&&edge)return
  }
  const left=Math.round(x-w/2),top=Math.round(y-h*mid)
  inlay(c,art,left,top,w,h,cap,special?fancy:plain,special)
  c.save()
  c.textAlign='center'
  c.textBaseline='alphabetic'
  c.fillStyle=active?'#ffdb79':special?layout.color:ink
  const base=y+(text.actualBoundingBoxAscent-text.actualBoundingBoxDescent)/2
  c.fillText(name,left+w/2,Math.round(base),w-2*cap-size*.19)
  c.restore()
  signs.push({x:left+w/2,y,w,h:h*(special?.8:.94),target})
}
