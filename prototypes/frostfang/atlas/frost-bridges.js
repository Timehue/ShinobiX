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

// The five treads flare out at the plaza. Keep the open width in step
// with the masonry cheek walls rather than the old narrow path.
export const courtWidth=y=>46+Math.max(0,Math.min(19,(y-300)*.58))
