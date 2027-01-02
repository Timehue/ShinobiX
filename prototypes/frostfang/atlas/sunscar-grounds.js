// The street, the viewing balcony and the elevated course are separate.
// All positions below are in the 1536 x 1024 painting until scaled once.
const scale=.64
const at=(x,y)=>({x:x*scale,y:y*scale})
const stalls=[
  // Door, canopy width and height, host at the side of the threshold.
  ['rally',482,515,339,212,'coast-wild-beastkeeper',548,523],
  ['caravan',1216,514,424,212,'caravan-guard',1153,524],
  ['exchange',301,801,363,266,'merchant',365,809],
  ['broker',1231,804,370,232,'coast-veil-gambler',1173,831],
  ['watch',770,297,279,83,'chronicle-scribe',660,301]
]
const prompts={
  watch:'Watch race',broker:'Talk to the Broker',exchange:'Open the Exchange',
  rally:'Visit Pet Rally',caravan:'Visit Caravan Run'
}
const doors=stalls.map(([id,x,y,w,h])=>({
  id,key:'pavilion',entryLabel:prompts[id],...at(x,y),w:w*scale,h:h*scale,sign:id==='watch'?.36:.64,hiddenBy:0
}))

// Rounded ends follow the wall. The distant straight is foreshortened,
// so the first lane stays clear of the row of braziers on both sides.
const left=357,right=1182,straight=right-left
const bend=Math.PI*92
const lap=2*(bend+straight)
export function racePoint(progress,lane,out={}){
  const raw=progress*lap+straight*.5
  const turns=Math.floor(raw/lap)
  const distance=raw-turns*lap
  let angle=turns*2*Math.PI
  const top=163-48*lane,bottom=186+56*lane
  const cy=(bottom+top)*.5,ry=(bottom-top)*.5
  const rx=24+120*lane
  if(distance<straight){
    out.x=left+distance;out.y=bottom;out.heading=0
  }else if(distance<straight+bend){
    const a=(distance-straight)/92
    out.x=right+rx*Math.sin(a)
    out.y=cy+ry*Math.cos(a)
    out.heading=-a
    angle+=a
  }else if(distance<straight*2+bend){
    out.x=right-(distance-straight-bend);out.y=top;out.heading=-Math.PI
    angle+=Math.PI
  }else{
    const a=(distance-straight*2-bend)/92
    out.x=left-rx*Math.sin(a)
    out.y=cy-ry*Math.cos(a)
    out.heading=Math.PI-a
    angle+=Math.PI+a
  }
  // Progress times every lane against the same finish line. Actual paw
  // travel on a bend is its own radius times the swept angle, before
  // perspective flattens the track. This stays continuous across laps.
  out.travel=progress*lap+(rx-92)*angle
  return out
}

export const finish=1.955
export const startLine=racePoint(finish,.5).x

// The terrace is level. Only the flights up to the spectators and the
// Exchange change the contact height of a stride.
export function stairTread(x,y){
  if(y>=335&&y<456&&Math.abs(x-770)<66)return (456-y)*21/121
  if(x>252&&x<418){
    const d=858-(x-252)*.14-y
    if(d>0&&d<36)return d*5/36
  }
  return 0
}

export function onCourse(x,y){
  const dx=x<left?left-x:x>right?x-right:0
  return (dx/152)**2+((y-177)/74)**2<=1
}

// Explicit strips keep the staircase, fountain, lanes between the shops
// and narrow arch walkable, without letting a tap cut across a counter.
function inside(u,v){
  const x=u/scale,y=v/scale
  if(y<292||y>973)return false
  if(y<333)return Math.abs(x-770)<128
  if(y<456)return Math.abs(x-770)<36+27*((y-333)/123)**2
  if(y<502)return Math.abs(x-773)<89-(y-456)*.35
  if(y<=635){
    if(x>705-65*Math.max(0,(y-502)/133)&&x<839+89*Math.max(0,(y-502)/133))return true
    const west=511+Math.abs(x-480)*.4
    if(x>=417&&x<704&&y>Math.min(598,west-17)&&y<568+(x-459)*.32)return true
    const east=509+Math.abs(x-1210)*.22
    if(x>836&&x<1385&&y>Math.min(600,east-8)&&y<575+(1185-x)*.21)return true
    return false
  }
  if(y<795)return x>Math.min(714,632+(y-635)*.88)-Math.max(0,y-722)*.85&&
    x>577&&x<Math.max(819,922-(y-635)*1.05)+Math.max(0,y-720)*.68
  if(y<868){
    const lane=x>620&&x<842
    const west=x>230&&x<646&&y>=(x<396?796:x<561?838:817)
    const east=x>818&&x<1311&&y>=(x<1050?841:811)
    return lane||west||east
  }
  return x>694&&x<775
}

const bystanders=[
  ['courier',728,804,3,false,[[728,711],[738,778]]],
  ['gambler',642,616,3],['messenger-guard',684,823,1],
  ['angler',967,600,3,true],['messenger-courier',1113,541,1,false,[[995,567],[1080,554]]],
  ['medic',1036,851,3,true],['coast-banner-scout',881,301,4],
  ['elder-mori',507,850,3],['coast-veil-smuggler',621,598,2]
]
export const greetings=[
  'Courier · The convoy leaves from the ivory pavilion, past the fountain.',
  'Spectator · Rook goes hard into the first bend. Watch the last straight.',
  'Gate guard · Welcome to Sunscar. Take the stairs to watch the pets race.',
  'Water keeper · The cliffs feed this fountain. The palms drink what spills over.',
  'Runner · I carry the bids between the Exchange and the Broker.',
  'Medic · Shade and water first. The next heat can wait.',
  'Scout · I can see the whole circuit from up here.',
  'Elder · Once, every stall in Sunscar fit beneath a single palm.',
  'Trader · Kael keeps the practice course open, even after the Grand Prix.'
]

export const festival={
  key:'sunscar',title:'Sunscar Festival',subtitle:'Cactus Flats',exit:'South Gate',
  exitTarget:'World Map',color:'#ffe493',principal:'rally',openAir:true,depth:true,
  scale,width:1536*scale,height:1024*scale,
  gate:{...at(734,950),halfWidth:42,rise:49},arrival:at(739,791),spawn:at(773,707),
  doors,views:[],inside,scenery:()=>doors,
  locals:[...stalls.map(([,,,,,kind,x,y])=>[kind,x,y,0]),...bystanders].map(
    ([kind,x,y,face,flip=false,path])=>[kind,x*scale,y*scale,face,flip,path?.map(([x,y])=>[x*scale,y*scale])]),
  district(player){
    const x=player.x/scale,y=player.y/scale
    return y<454?'The Sun Terrace':y>865?'Cactus Flats':y>750?'Lantern Market':
      x<644?'Kael’s race grounds':x>956?'Caravan Yard':'Sunwell Square'
  }
}
export const approachBooth=door=>({x:door.x,y:door.y+19*scale})
