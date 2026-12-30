import {central} from './central.js'
import {stormveil} from './stormveil.js'
import {moonshadow} from './moonshadow.js'
import {ashenLeaf} from './ashen-leaf.js'
import {crossing} from '../districts.js'

// Lantern Crossing also ships as a separate preview. Its original terrain,
// footprint and menu tiles are shared with this edition.
const waterfront=[
  ['fish-cart',217,716,60,62],
  ['kettle',641,485,32,44],
  ['kettle',1037,799,28,39],
  ['sled',869,697,68,55],
  ['sled',634,871,69,56,true]
]
export const places={central,stormveil,'ashen-leaf':ashenLeaf,moonshadow,
  frostfang:{...crossing,
    scenery(){
      const {scale:s}=crossing
      const stalls=waterfront.map(([key,x,y,w,h,flip])=>({key,x:x*s,y:y*s,w:w*s,h:h*s,flip}))
      return [...crossing.scenery(),...stalls].sort((a,b)=>a.y-b.y)
    },
    key:'frostfang',title:'FrostFang Village',subtitle:'Lantern Crossing',
    principal:'town-hall',exit:'South Gate',outsideName:'Frostfang Gates',color:'#bcf1ff',sights:[]}
}

// Outside scenes use local crops of the actual sector paintings. These
// coordinates refer to pixels in the source AVIF, before scaling for walking.
const borders={
  central:[46,'north-gate-plaza',[1008,1008],[486,739],[480,831],[103,275,912,940],1.34,
    (x,y)=>y<790 ? Math.abs(x-486)<53 && y>697 : y<890 && x>240 && x<676],
  stormveil:[1,'harbor-gates',[1008,1008],[527,610],[527,648],[124,198,901,838],1.62,
    (x,y)=>y>579 && y<669 && (Math.abs(x-527)<18 || y>626 && x>466 && x<591 || y>602 && x>=591 && x<673)],
  'ashen-leaf':[9,'ashen-leaf-gates',[1210,1100],[647,611],[656,645],[193,170,1000,788],1.56,
    (x,y)=>y>589 && y<697 && (Math.abs(x-654)<15 || y>632 && x>538 && x<754 && (x<605 || x>661 || y>685))],
  moonshadow:[17,'moonshadow-gates',[1008,1008],[536,630],[536,702],[144,211,890,836],1.51,
    (x,y)=>y>593 && y<727 && (Math.abs(x-533)<22 || y>683 && x>441 && x<567)],
  frostfang:[26,'frostfang-gates',[1560,1560],[763,923],[763,985],[226,230,1320,1290],1,
    (x,y)=>x>=380 && x<=1120 && y>=737 && y<=1148 &&
       (x<551 || x>984 || y>=952 || y>=903 && Math.abs(x-763)<=14)],
}

export function outskirts(key) {
  const [sector,district,[w,h],[x,y],[a,b],frame,s,land]=borders[key]
  const place=places[key]
  return {
    file:district+'/'+(sector===9?'gate-ground':'ground')+'.avif',
    label:'Sector '+sector+' · '+place.outsideName,
    arrival:{x:a*s,y:b*s,face:0},gate:{x:x*s,y:y*s},
    frame:frame.map(v=>v*s),inside:(u,v)=>land(u/s,v/s),
    width:w*s,height:h*s,public:key==='central',
    title:key==='central'?place.outsideName:place.title.replace(' Village',' Outskirts')
  }
}
