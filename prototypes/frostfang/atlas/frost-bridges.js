// The centerline, timber surface and two rail edges are in the quay's
// coordinates. A skew carries both side spans across to their own landings.
// Each profile is [station, inner rail, outer rail] measured from the center.
const cedar=[[520,20,32],[533,22,35],[561,23,39],[604,24,40],[642,23,38],[664,23,37]]
const red=[[500,41,62],[513,44,70],[537,48,75],[564,52,81],[600,55,81],[639,56,82],[682,55,80]]
export const spans=[
  {key:'cedarBridge',x:309.5,y:510,w:90,h:159,dx:-15,from:526,to:655,rails:cedar},
  {key:'lanternBridge',x:763,y:455,w:198,h:232.5,dx:0,from:508,to:667,rails:red},
  {key:'cedarBridge',x:1206,y:510,w:90,h:159,dx:26,from:526,to:655,rails:cedar}
]

export const middle=(span,y)=>span.x+span.dx*(y-span.y)/span.h

export function clearance(span,y){
  const {rails}=span
  for(let i=1;i<rails.length;i++){
    const [a,r]=rails[i-1],[b,s]=rails[i]
    if(y<=b)return r+(s-r)*(y-a)/(b-a)
  }
  return 0
}

export function bridgeAt(x,y,inset=0){
  if(y<500||y>682)return
  for(const span of spans){
    if(y<span.rails[0][0]||y>span.rails.at(-1)[0])continue
    const d=Math.abs(x-middle(span,y))
    if(d<span.w*.5&&d<clearance(span,y)-inset)return span
  }
}

// Pack both complete spans beside the other street textures. Pad their
// contact shadows at full detail once. Keeping each railing, post and deck
// on the same quad prevents their joints drifting when the camera moves.
export const gutter=47
export function bridgeTiles(c,images,top){
  const {width,height}=c.canvas
  const tiles={}
  let left=0
  for(const span of spans){
    const {key}=span
    if(tiles[key])continue
    const image=images[key]
    const w=image.width+2*gutter,h=image.height+2*gutter
    c.save()
    c.beginPath()
    c.rect(left,top,w,h)
    c.clip()
    c.translate(left+gutter,top+gutter)
    c.scale(image.width/span.w,image.height/span.h)
    c.translate(span.w/2,-span.y)
    const main=key==='lanternBridge'
    // The first and last few courses of dressed stone are let into
    // the path. Soften the joint into the more distant road texture.
    for(const [v,r] of main?[[501,72],[681,91]]:[[522,44],[663,48]]){
      c.save()
      c.beginPath()
      c.rect(-r,v-r/3,2*r,2*r/3)
      c.clip()
      c.globalAlpha=.95
      c.drawImage(images.landing,-r,v-r/3,2*r,2*r/3)
      c.globalCompositeOperation='destination-in'
      const fade=c.createLinearGradient(0,v-r/6,0,v+r/6)
      fade.addColorStop(0,'#fff0')
      fade.addColorStop(.42,'#fff')
      fade.addColorStop(.61,'#fff')
      fade.addColorStop(1,'#fff0')
      c.fillStyle=fade
      c.fillRect(-r,v-r/3,2*r,2*r/3)
      c.restore()
    }
    c.shadowColor='#141227a8'
    c.shadowBlur=6
    c.shadowOffsetY=1
    c.drawImage(image,-span.w/2,span.y,span.w,span.h)
    c.restore()
    tiles[key]=[(left+1)/width,(top+1)/height,(w-2)/width,(h-2)/height]
    left+=w
  }
  return spans.map(span=>{
    const {x,y,w,h,dx,key}=span
    const u=(gutter-1)/images[key].width,v=(gutter-1)/images[key].height
    return {tile:tiles[key],x:x-w*(.5+u)-dx*v,y:y-h*v,w:w*(1+2*u),h:h*(1+2*v),dx:dx*(1+2*v)}
  })
}
