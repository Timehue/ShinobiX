// Coordinates are in pixels of the terrain painting. A building is anchored at its doorstep.
// The two sprite sheets have uneven gutters. Keep the snow and steps with each building.
const cuts = [
  [12,0,401,416], [421,57,411,359], [913,0,282,418],
  [0,455,419,334], [422,457,410,336], [836,441,418,342],
  [3,826,412,417], [417,858,419,371], [836,846,418,384],
  [23,40,381,371], [421,38,410,369], [835,26,396,383],
  [10,425,402,369], [426,426,396,374], [831,426,407,368],
  [37,816,356,412], [416,855,407,357], [835,821,411,395],
]
export const gate = {x:736,y:961}
export const outsideGate = {x:763,y:923}
export const width=1536, height=1024
export const spawn={x:753,y:342}
export const arrival={x:736,y:779}
export function inside(x,y){
  return x>=84 && x<=1400 && y>=235 && y<=gate.y+11 &&
    (y<=847 || Math.abs(x-gate.x)<66) && (y<=910 || Math.abs(x-gate.x)<=20)
}
export function district(player){
  return player.y>822?'South Gate':player.y>595?'Hearth Lane':player.y>408?'Market Row':
    player.x<495?'Training Grounds':player.x>1040?'East Terrace':'Town Square'
}
export const doors = [
  // id, atlas slot, horizontal center, ground line, width, description
  ['battle-arena',1,199,273,226,'The ring has been swept clear of snow. A sparring partner waits inside the ropes.'],
  ['stat-training',5,407,275,171,'The straw targets are freshly bound. The trainer is setting up the next round of drills.'],
  ['clan-hall',3,566,278,155,'Clan banners hang over the long table. A seat by the fire is still open.'],
  ['town-hall',0,765,255,239,'The village council meets above the square. Patrol reports are stacked by the door.'],
  ['story-hall',2,976,265,128,'The keeper of the chronicles opens a book to the last chapter of your journey.'],
  ['jutsu-training',6,1152,264,171,'Two blue flames burn without heat. Inside, the instructor demonstrates a new hand seal.'],
  ['mission-hall',4,165,509,190,'A runner has just pinned fresh requests to the mission board.'],
  ['hospital',7,373,493,168,'The ward smells of pine and dried herbs. A medic waves you in from the cold.'],
  ['cafeteria',9,591,506,147,'Broth simmers at the counter. The cook sets out a bowl and a pair of chopsticks.'],
  ['shop',10,867,496,177,'The morning caravan has brought supplies over the pass. The merchant unpacks the last crate.'],
  ['bank',8,1121,505,161,'Snow melts on the vault steps. The clerk opens the village ledger.'],
  ['home',12,191,738,160,'Paws patter across the floor as you lift the latch. The bedding is warm and dry.'],
  ['village-home',13,455,739,161,'Your boots have a place by the stove. Beyond the window, the road winds up to Town Hall.'],
  ['tavern',11,886,739,178,'A few travelers are trading news of the pass over cups of hot tea.'],
  ['card-hall',14,1145,746,164,'A player shuffles the deck and gestures to the empty cushion across the table.'],
].map(([id,slot,x,y,w,story]) => ({id,slot,x,y,w,story}))

export function house({slot,x,y,w,...details}) {
  const crop = cuts[slot]
  return {key:slot<9?'halls':'homes',x,y,w,h:w*crop[3]/crop[2],crop,slot,...details}
}

export function scenery() {
  const things = []
  function put(key,x,y,w,h,extra={}) {
    things.push({key,x,y,w,h,...extra})
  }
  things.push(...doors.map(house))
  // Homes lining the back lanes, between the workshops and beside the southern wall.
  for (const [x,y,w,slot] of [
    [112,191,90,17],[295,171,93,15],[365,159,93,17],[496,153,106,16],[579,146,88,15],
    [662,132,95,17],[876,150,114,17],[1062,160,84,15],[1208,149,98,16],[1288,204,83,15],
    [1370,265,106,17],[1304,273,77,16],
    [103,415,87,17],[332,403,83,15],[430,421,85,16],[952,465,97,15],
    [1319,469,111,17],[1376,507,89,16],[1248,513,87,15],
    [121,682,87,15],[370,702,107,16],[518,691,89,17],[954,679,96,15],
    [1265,681,102,17],[1348,748,103,15],[1273,758,76,16],
    [239,903,116,17],[352,904,99,15],[450,931,110,16],[546,917,113,17],
    [933,925,116,15],[1035,932,109,17],[1146,904,120,16],[1256,897,111,17]
  ]) things.push(house({slot,x,y,w}))
  for(const [x,y,w] of [[300,278,64],[1250,269,66],[645,488,54],[805,721,65],[600,930,80],[883,932,80],[1020,511,67]])
    put('sled-shed',x,y,w,w*.746)
  for(const [x,y] of [[63,276],[1430,274],[589,914],[893,910]])
    put('signal-tower',x,y,96,143)
  const pines = ['ledge-pine','shelter-fir','lower-pine','shelf-firs','snow-larch']
  const heights = [1.09,1.55,1.24,1.2,.79]
  const trees = [[66,213],[252,166],[319,221],[462,198],[608,171],[865,156],[914,235],[1037,240],[1227,182],[1405,218],
    [72,488],[256,462],[298,421],[472,482],[523,441],[652,421],[792,436],[967,507],[1072,431],[1211,429],[1398,503],
    [106,733],[248,649],[320,724],[488,671],[557,733],[664,675],[777,700],[1012,715],[1161,682],[1399,711],
    [132,928],[287,948],[446,896],[517,983],[955,974],[1144,953],[1246,965],[1362,957]]
  trees.forEach(([x,y],i)=>{
    const t=i%pines.length, w=53+(i*19)%38
    put(pines[t],x,y,w,w*heights[t],{tree:true})
    if(i%3===0) put('shelf-firs',x+25,y+5,40,48,{tree:true})
  })
  for(const [x,y] of [[282,472],[519,458],[993,485],[66,700],[584,891],[1090,892],[1353,471],[1317,704]])
    put('rime-outcrop',x,y,53,29)
  for(const [x,y] of [[678,275],[852,275],[299,289],[96,533],[519,521],[786,519],[1207,520],[603,766],[841,770],[668,908],[805,908]])
    put('court-brazier',x,y,21,18,{fire:true})
  // The center of the arch is slightly to the right of the image center.
  put('frostfang-gate',gate.x-10,gate.y,245,169,{arch:true})
  return things.sort((a,b)=>a.y-b.y)
}

export const locals = [
  ['frostfang-defender',706,276,1],['frostfang-defender',823,276,1,true],
  ['frostfang-defender',687,916,1],['frostfang-defender',783,916,1,true],
  ['medic',326,508,1],['elder-mori',946,284,1],['chronicle-scribe',188,529,0],
  ['merchant',848,516,2,false,[[894,519],[921,542],[879,540]]],
  ['courier',465,310,2,false,[[584,320],[752,307],[953,308],[760,323]]],
  ['pilgrim',693,513,3,false,[[740,410],[762,338],[707,455],[715,528]]],
  ['angler',466,775,2,false,[[658,795],[856,785],[748,784]]],
  ['courier',1183,537,2,true,[[894,537],[789,553],[1085,558]]],
  ['pilgrim',192,321,2,false,[[366,316],[424,297],[292,330]]]
]
