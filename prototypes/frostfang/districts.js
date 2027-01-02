import {doors as facilities, house} from './village.js'

// Place the districts in painting coordinates. Scale the scenery together so
// the same sector character fits the narrowest bridge and the market doors.
const scale=1.12
const pos=(x,y)=>({x:x*scale,y:y*scale})
function district(spec) {
  const doors=facilities.map(({id,slot,story})=>{
    const [x,y,w]=spec.plots[id]
    return {id,slot,story,...pos(x,y),w:w*scale}
  })
  const gate=pos(...spec.gate)
  function scenery(){
    const things=doors.map(house)
    const place=(key,x,y,w,h,extra)=>things.push({key,...pos(x,y),w:w*scale,h:h*scale,...extra})
    for(const [x,y,w,slot] of spec.homes) things.push(house({slot,...pos(x,y),w:w*scale}))
    const pines=[['shelter-fir',1.55],['lower-pine',1.24],['snow-larch',.79],['shelf-firs',1.2],['ledge-pine',1.09]]
    spec.trees.forEach(([x,y],i)=>{
      const [key,h]=pines[i%pines.length],w=45+(i*13)%34
      place(key,x,y,w,w*h,{tree:true})
    })
    for(const [x,y,w] of spec.sheds) place('sled-shed',x,y,w,w*.746)
    for(const [x,y] of spec.fires) place('court-brazier',x,y,19,17,{fire:true})
    for(const x of spec.towers) place('signal-tower',x,spec.gate[1]-57,77,115)
    things.push({key:'frostfang-gate',x:gate.x-10,y:gate.y,w:245,h:169,arch:true})
    return things.sort((a,b)=>a.y-b.y)
  }
  const locals=spec.locals.map(([kind,x,y,face,flip,path])=>
    [kind,x*scale,y*scale,face,flip,path?.map(([a,b])=>[a*scale,b*scale])])
  function inside(x,y){
    const dx=Math.abs(x-gate.x)
    return y>spec.wall*scale ? y<=gate.y+12 && dx<(y>gate.y-47?20:48) : spec.land(x/scale,y/scale)
  }
  function circuit(player,nav) {
    const path=[]
    for(const [x,y,pause] of spec.tour) {
      const segment=nav.route(path.at(-1)??player,pos(x,y))
      if(pause && segment.length) segment.at(-1).pause=pause
      path.push(...segment)
    }
    return path
  }
  return {doors,scenery,locals,inside,circuit,gate,scale,width:1536*scale,height:1024*scale,
    spawn:pos(...spec.start),arrival:pos(...spec.arrival),district:p=>spec.area(p.x/scale,p.y/scale),
    walk:spec.walk,stops:spec.stops,caption:spec.caption,views:spec.views}
}

const banks={
  walk:'Light the three bridges',
  caption:'In a whiteout, the rescue crews light all three bridges to guide travelers home.',
  start:[760,746],arrival:[760,797],gate:[760,968],wall:899,towers:[618,902],
  plots:{
    'battle-arena':[399,270,191], 'stat-training':[566,254,138],
    'town-hall':[759,270,198], 'clan-hall':[945,265,149],
    'story-hall':[1090,277,103], 'jutsu-training':[1324,266,155],
    hospital:[178,465,151], 'mission-hall':[401,465,143], cafeteria:[550,475,131],
    shop:[982,473,154],bank:[1326,475,146],
    home:[370,780,139], 'village-home':[554,769,144],tavern:[932,764,150],'card-hall':[1110,777,146]
  },
  homes:[
    [179,188,80,16],[338,142,77,17],[448,130,84,15],[538,159,82,16],[614,154,76,17],
    [875,141,84,15],[966,142,91,17],[1114,151,90,16],[1300,143,79,17],[1391,192,93,15],
    [140,371,86,17],[218,368,73,16],[465,388,70,15],[1083,421,85,16],[1122,474,71,17],
    [1299,362,85,17],[1389,369,90,15],[1414,470,71,16],
    [135,794,76,15],[466,763,70,17],[638,777,68,16],[856,755,63,16],[1015,744,72,15],
    [1195,781,72,17],[1371,778,94,15],[1440,800,73,16],
    [222,916,95,17],[314,928,98,16],[401,916,89,15],[494,914,98,17],[554,922,75,16],
    [960,910,94,17],[1040,922,84,15],[1131,919,97,16],[1237,911,97,17],[1317,907,78,15]
  ],
  trees:[[120,253],[345,168],[478,148],[609,189],[893,182],[1052,184],[1271,179],[1418,275],
    [119,437],[243,459],[467,408],[589,368],[916,458],[1049,423],[1257,460],[1404,417],
    [97,811],[258,781],[451,744],[617,752],[846,737],[1031,754],[1214,774],[1411,809],
    [165,917],[341,941],[480,926],[578,934],[941,922],[1080,939],[1246,934],[1366,912]],
  sheds:[[192,273,61],[623,269,51],[876,262,56],[1136,268,55],[641,769,51],[853,777,54]],
  fires:[[670,279],[842,279],[492,480],[910,482],[675,766],[849,787],[683,909],[836,909]],
  locals:[
    ['frostfang-defender',718,276,1],['frostfang-defender',804,276,1,true],
    ['frostfang-defender',719,884,1],['frostfang-defender',804,884,1,true],
    ['medic',213,480,1,true],['elder-mori',1121,291,1,true],['chronicle-scribe',436,485,0],
    ['merchant',956,489,2,false,[[1040,493],[1014,509],[925,508]]],
    ['pilgrim',774,727,4,false,[[772,447],[731,389],[747,463],[754,693]]],
    ['courier',380,328,2,false,[[697,337],[915,337],[1129,325],[762,351]]],
    ['angler',278,677,2,false,[[384,672],[593,688],[402,666]]],
    ['angler',1244,676,0],['courier',440,816,2,false,[[664,808],[910,805],[1096,831],[764,822]]]
  ],
  land(x,y){
    if(y<154 || x<106 || x>1427)return false
    if(y>530 && y<662){
      return Math.abs(x-761)<43 || Math.abs(x-(308-(y-521)*.09))<19 || Math.abs(x-(1206+(y-520)*.19))<18
    }
    if(y>280 && y<329 && x>592 && x<930)return Math.abs(x-760)<37
    return y<474 || y>704 || x>169 && x<1396
  },
  area(x,y){
    if(y>852 && Math.abs(x-760)<81)return 'South Gate'
    if(y>=528 && y<=662) return x<590?'Mill Bridge':x>919?'East Bridge':'Lantern Bridge'
    if(y>662)return 'Hearth Lane'
    if(y>315)return Math.abs(x-760)<143?'Lantern Square':'Quayside Market'
    return x<610?'Training Grounds':'High Court'
  },
  // Each post is a separate signal. The last crossing lights the road to the south gate.
  stops:[
    {name:'Mill Bridge',x:301,y:591,posts:[[281,510],[334,511],[267,627],[327,627]]},
    {name:'Lantern Bridge',x:761,y:591,posts:[[708,469],[819,467],[695,603],[829,604]]},
    {name:'East Bridge',x:1219,y:591,posts:[[1182,511],[1236,510],[1203,622],[1260,622]]}
  ],
  tour:[[761,513],[712,517],[559,511],[429,521],[305,513],[296,667],[516,682],
    [749,674],[998,681],[1231,669],[1205,511],[967,515],[761,498],[761,339],[759,285]]
}
export const canal=district(banks)

// The two lookouts are on the paved quay. Tapping the water itself also
// approaches the corresponding lookout, without walking across the water.
const views=[
  {name:'Icefall',x:207,y:511,face:6,focus:[138,351],hit:(x,y)=>x>=0 && x<260 && y>=0 && y<597},
  {name:'Maple Spring',x:1348,y:519,face:4,focus:[1353,439],hit:(x,y)=>x>1236 && x<1536 && y>268 && y<552},
]
export const crossing=district({
  ...banks,views,
  walk:'Walk the riverside',
  caption:'Follow the lanterns from the frozen falls to the warmth of Maple Spring.',
  plots:{...banks.plots,hospital:[133,789,145],shop:[957,471,144],bank:[1107,466,134],
    'jutsu-training':[1327,228,147]},
  homes:banks.homes.filter(([x,y])=> y<282 ? x>=260 && x<1370 :
    y<530 ? x>300 && x<1040 : y>840 || x>230),
  trees:[...banks.trees.filter(([x,y])=> y<530 ? x>281 && (x<1025 || y<230) : x>160),
    [666,127],[708,113],[784,114],[815,123],[853,156]],
  sheds:banks.sheds.filter(([x])=>x>270),
  locals:[
    ...banks.locals.filter(([kind])=>kind!=='medic'),
    ['medic',168,805,1,true],['pilgrim',1305,514,4,true],['angler',257,507,3,true]
  ],
  stops:banks.stops.map((s,i)=>i===0?{...s,name:'Icefall Bridge'}:s),
  land(x,y){
    if(y>=680)return x>=75 && x<=1432
    if(!banks.land(x,y))return false
    if(y>=530)return true
    if(x<285 && y<497)return x>222+Math.max(0,y-245)*.21
    if(x>1200 && y>263 && y<503)return x<1209+Math.max(0,y-475)*1.65
    return true
  },
  area(x,y){
    if(x<266 && y<530)return 'Icefall'
    if(x>1240 && y>=450 && y<=530)return 'Maple Spring'
    if(x<590 && y>=530 && y<=662)return 'Icefall Bridge'
    return banks.area(x,y)
  },
  tour:[
    [761,513],[711,519],[559,511],[429,521],[309,511],[views[0].x,views[0].y,views[0]],
    [309,511],[295,665],[516,682],[749,674],[998,681],[1230,669],[1206,511],
    [views[1].x,views[1].y,views[1]],[1211,511],[979,515],[761,498],[761,339],[759,285]
  ]
})

export const cliff=district({
  walk:'Climb to Town Hall',
  caption:'The west steps climb beside the falls. The east steps wind past Maple Spring.',
  start:[583,819],arrival:[714,867],gate:[719,960],wall:894,towers:[525,952],
  plots:{
    'battle-arena':[501,204,172], 'stat-training':[658,211,135],
    'town-hall':[829,224,194], 'story-hall':[976,215,93], 'jutsu-training':[1113,206,139],
    hospital:[261,446,134], 'mission-hall':[509,384,147], 'clan-hall':[741,423,154],bank:[982,401,138],
    home:[350,571,139], cafeteria:[827,591,138],shop:[993,589,148],
    'village-home':[268,844,148], tavern:[865,842,158], 'card-hall':[1102,842,154]
  },
  homes:[
    [343,203,78,17],[400,166,72,15],[597,128,67,16],[695,118,74,17],[1032,125,75,15],[1176,139,74,16],
    [1237,187,85,17],[1314,206,85,15],
    [573,374,72,17],[624,383,73,16],[876,393,81,15],[1084,389,77,17],[1151,365,68,16],
    [260,555,80,15],[449,541,82,17],[507,549,75,16],[713,602,84,17],[896,582,72,16],
    [171,819,97,17],[366,871,85,15],[450,885,87,16],
    [590,765,86,16],[680,792,91,17],[754,787,76,15],[951,783,82,15],[1001,842,77,16],
    [1192,846,76,17],[1290,817,101,15],[1382,814,93,16]
  ],
  trees:[[303,205],[412,188],[600,144],[711,183],[951,163],[1035,202],[1204,170],[1339,230],
    [204,430],[444,375],[599,352],[693,371],[852,391],[1100,350],[1169,363],
    [300,578],[428,542],[525,504],[681,612],[895,549],[1057,595],
    [164,860],[340,836],[448,903],[540,896],[593,751],[771,814],[941,798],[1026,773],[1238,853],[1353,848]],
  sheds:[[389,202,51],[1189,201,57],[558,509,58],[1072,383,55],[737,614,54],[1320,872,77]],
  fires:[[738,230],[924,230],[466,397],[660,437],[916,605],[752,603],[791,849],[1035,856],[650,892],[789,896]],
  locals:[
    ['frostfang-defender',791,238,1],['frostfang-defender',866,238,1,true],
    ['frostfang-defender',678,902,1],['frostfang-defender',760,902,1,true],
    ['medic',287,461,1,true],['elder-mori',1012,232,1,true],['chronicle-scribe',537,397,0],
    ['merchant',965,606,2,false,[[1038,612],[985,618],[937,616]]],
    ['courier',432,769,2,false,[[545,811],[693,859],[587,819]]],
    ['pilgrim',493,604,3,false,[[670,539],[681,500],[587,451],[663,505],[586,567]]],
    ['angler',1150,595,2],['pilgrim',652,233,2,false,[[836,252],[1003,236],[806,250]]],
    ['courier',1050,424,2,false,[[876,449],[689,488],[873,449]]]
  ],
  land(x,y){
    if(x<139 || x>1400 || y<137)return false
    if(y<355){
      if(x<279 || x>1333)return false
      const edge=221+39*Math.sin((x-300)/1033*Math.PI)
      if(y>edge && y<348) return Math.abs(x-(400-(y-238)*.34))<32 || Math.abs(x-(1221+(y-241)*.32))<31
    }
    if(y>347 && y<620){
      if(x<207 || x>1280 && y<422 || x>1155 && y>420 && y<474)return false
      if(((x-1272)/185)**2+((y-532)/78)**2<1 || x>1320)return false
    }
    if(y>608 && y<750){
      const left=Math.abs(x-(486-(y-609)*.398))<42
      const right=y<703 && Math.abs(x-(1240-(y-620)*.31))<21
      const shelf=y<612+30*Math.max(0,1-((x-815)/333)**2)
      return left || right || shelf || y>702 && (x<363 || x>540)
    }
    return true
  },
  area(x,y){
    if(y<251)return 'High Court'
    if(y<345)return x<720?'Icefall Steps':'East Steps'
    if(y<618)return x>1070 && y>452?'Maple Spring':y>467?'Warm Hearth Market':'Clan Terrace'
    if(y<751 && x<540 && x>355)return 'Icefall Steps'
    return y>868?'South Gate':'Hearth Lane'
  },
  stops:[{name:'Maple Spring',x:1203,y:610}],
  tour:[[579,816],[464,779],[432,746],[488,609],[575,573],[672,536],[685,497],[597,452],
    [555,423],[425,393],[363,351],[401,234],[651,242],[831,241]]
})
