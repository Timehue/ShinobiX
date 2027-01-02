import {plan,vista,banks,channel} from './layout.js'

const harbor=vista('Beacon Pier',236,342,[202,210],[161,257],[166,186,295,219],3,
  'The lantern swings out to sea. A fishing boat answers with two short flashes.','wave')
const rig=vista('Low Terraces',981,799,[921,664],[913,685],[951,681,86,78],4,
  'Mira’s crew runs a single cable across the roofs. Seven anchors hold the terraces together.','bolt')
const board=vista('Challenge Board',611,530,[736,416],[597,447],[606,484,93,87],4,
  'Chalk dust blows across the slate. Every challenge here needs a reason and a witness.','bolt')
harbor.frame=[422,394]
rig.frame=[510,374]
board.frame=[575,404]

// Each of the three terraces has its own shoreline. The crane, braziers
// and mooring posts sit outside the deck used by feet.
const high=[[95,491,1377],[132,386,1430],[182,395,1472],[224,426,1465],[230,450,1465],[244,506,1424]]
const middle=[[347,541,1366],[371,462,1449],[418,446,1481],[471,428,1471],
  [505,460,1401],[530,506,1354],[554,576,1253],[572,696,1092],[583,781,932]]
const quay=[[626,299,337],[646,277,398],[674,275,581],[700,261,925],
  [743,255,1199],[787,188,1312],[813,168,1297],[850,187,1285]]
const east=[[642,1280,1308],[658,1212,1352],[678,1111,1377],[699,956,1400],
  [710,878,1412],[742,816,1413],[767,784,1408],[797,781,1312],[819,792,1216],[842,794,985]]
const pier=[[298,232,279],[332,207,295],[371,165,288],[399,121,279],[450,121,289],
  [479,160,290],[505,182,250],[521,179,212]]
// A flight contains both landings. Only the actual treads change height.
// The edge of a walkway is measured from the visible centre of its deck.
export const flights=[
  {top:255,bottom:352,count:12,high:true,lane:[[227,747,35],[253,745,31],[331,713,32],[352,707,33],[370,707,37]]},
  {top:256,bottom:354,count:12,high:true,lane:[[227,1277,35],[256,1273,31],[342,1244,31],[372,1240,35]]},
  {top:596,bottom:698,count:12,lane:[[561,846,61],[596,850,66],[674,851,82],[698,851,87],[720,851,90]]},
  {top:518,bottom:654,count:16,pier:true,lane:[[474,243,20],[505,236,16],[521,237,16],
    [546,249,15],[570,266,16],[616,297,17],[650,321,21],[671,324,21]]}
]
export const spans=[
  {left:276,right:440,lane:[[247,306,15],[280,306,10],[317,303,10],[355,294,10],
    [381,285,10],[404,273,11],[430,259,13],[441,249,15],[458,226,17]]},
  {left:294,right:432,lane:[[274,465,15],[299,466,10],[370,467,10],[425,465,10],[451,464,16]]}
]
export function harborStairs(x,y){
  for(const run of flights)if(y>=run.top&&y<run.bottom&&channel(y,x,run.lane))return run
}
export function ropeBridge(x,y){
  for(const span of spans)if(x>span.left&&x<span.right&&channel(x,y,span.lane))return span
}
function deck(edge,x,y) {
  if(y<edge[0][0] || y>edge.at(-1)[0])return false
  const [left,right]=banks(edge,y)
  return left<=x && x<=right
}
export const anchors=[[334,752],[459,497],[636,556],[706,564],[1080,556],[1370,515],[1388,742]]
export const stormveil=plan({
  gazetteer:{key:'stormveil',title:'Stormveil Village',subtitle:'First Thunder',principal:'battle-arena',
    exit:'Harbor Gate',outsideName:'Harbor Gates',color:'#9deaff'},
  size:[1536,1024],scale:1.19,start:[839,769],entrance:[840,799],gate:[840,970,268,194],wall:970,
  walk:'Walk the storm line',caption:'Climb the west pier steps and take the high rope bridge to the arena.',
  land(x,y) {
    if(x<110 || x>1483 || y<94)return false
    if(y>834)return Math.abs(x-840)<106+(y-834)*.14
    for(const run of flights)if(channel(y,x,run.lane))return true
    if(x<490)for(const span of spans)if(channel(x,y,span.lane))return true
    if(x<311 && y<541) {
      if(x>164 && x<219 && y>417 && y<462)return false
      if(x>247 && x<267 && y>418 && y<434)return false
      return deck(pier,x,y)
    }
    if(y>616) {
      if(y>=696 && y<=809 && x>670 && x<1050)return true
      if(x<833) {
        if(x<280 && y<779 || x<398 && y<717 && x>313 && y>696)return false
        return deck(quay,x,y) && y<=843-Math.max(0,490-x)*.14
      }
      return deck(east,x,y) && !(x>1247 && y<699)
    }
    return deck(high,x,y)||deck(middle,x,y)
  },
  area(x,y) {
    if(y>842)return 'Harbor Gate'
    if(x<300 && y<574)return 'Beacon Pier'
    if(x<434 && y<506)return y<339?'High Rope Bridge':'The Net Walk'
    if(y<337)return 'The High Houses'
    if(x<707 && x>554 && y<590)return 'Challenge Board'
    if(y>590)return x<727?'Supper Quay':'Low Terraces'
    return x<565?'Quayside':x>998?'Training Yards':'Arena Rim'
  },
  plots:{
    'mission-hall':[543,211,154,150,'The harbor master has put a beacon repair at the top of the board. The crew needs a steady pair of hands before dusk.'],
    'clan-hall':[747,182,169,159,'Each challenge house hangs a banner from the beams. A clerk notes who has agreed to stand witness at the next bout.'],
    'town-hall':[966,206,200,198,'Elder Vanta’s tide charts lie under brass weights. A blue line marks the homes the crews must reach first.'],
    'story-hall':[1190,176,147,156,'Boards from an old hull line the walls. The keeper unrolls a record of the day the harbor went quiet.'],
    'jutsu-training':[1372,210,152,164,'A fine arc runs from one coil to the next. The instructor waits for you to match its rhythm with a hand seal.'],
    tavern:[530,418,155,153,'Wet jackets drip under the stairs. Across the room, two rivals are retelling the same fight, each a little louder than the other.'],
    cafeteria:[633,754,146,150,'The cook keeps one pot of broth going until the last fighter comes off the sand. Two empty stools face the ring.'],
    'battle-arena':[830,534,353,266,'Beneath the cheers, the Storm Engine hums. A judge sets fresh chalk by the ropes and calls the next two names.',.62],
    'stat-training':[1098,440,160,127,'The drills start with a coil of wet rope. Pull it up the wall, loop it neatly, then do it again against the wind.'],
    hospital:[1380,430,152,149,'Sailcloth partitions keep the ward dry. The medic has warm towels ready for the next boat in.'],
    shop:[451,731,174,130,'The quay merchant tests the weight of a hook in one hand. Nets, blades and blue rigging cloth crowd the shelves.'],
    bank:[1030,760,151,144,'Two brass wheels hold the strongroom shut. Arena winnings and a boat crew’s winter pay rest on the same shelf.'],
    'card-hall':[1240,510,140,139,'Cards stay put under little brass weights. At the back table a dealer is taking bets on the next harbor bell.'],
    'village-home':[1198,717,143,146,'The shutters latch from the inside. You can hear the singing wire that holds this roof to the next one.'],
    home:[1328,765,106,86,'A hound sleeps through the racket of the terraces. The keeper has lined its bed with a piece of sail.'],
  },
  decor:[
    ['sight',607,511,88,81],['crates',144,440,37,33],['nets',261,383,48,43],
    ['saltworker',430,173,90,58],['house',648,178,80,104],['rigger',1088,171,93,100],
    ['pine',627,204,89,75],['pine',853,185,99,83,true],['pine',1271,189,92,76],
    ['house',1455,186,70,91],['rigger',624,403,71,76],['crates',477,457,47,44],
    ['rigs',1031,486,59,51],['pine',1308,434,75,65],['saltworker',1452,465,72,46,true],
    ['crates',1162,495,35,33],['rigs',1383,488,63,55],
    ['nets',322,792,65,59],['rigs',552,744,58,51],['house',1118,717,81,104],
    ['saltworker',1272,692,85,54],['crates',1382,750,48,45],
    ['crates',693,812,53,49],['nets',973,837,55,51,true],
    ...anchors.map(([x,y])=>[y>700?'dockCoil':'stormCoil',x,y,24,79])
  ],
  views:[harbor,board],pauses:[rig],
  tour:[[655,787],[411,764],[296,746],[321,656],[264,568],[237,484],[231,404],'Beacon Pier',
    [310,304],[433,257],[489,225],[748,225],[704,347],'Challenge Board',[829,570],'battle-arena'],
  sights:[{x:855,y:621,line:'The Storm Engine stirs below the ring.'}],
  locals:[
    ['stormveil-defender',758,815,1],['stormveil-defender',926,815,1,true],
    ['mira-volt',642,528,1,true],['duel-broker-kesshi',886,550,1,true],['elder-vanta',1019,220,1,true],
    ['medic',1402,458,0],['merchant',477,747,1],['coast-banner-sentry',473,482,2,true],
    ['angler',167,402,2,true],['coast-banner-scout',272,334,1,true],
    ['courier',563,227,2,false,[[717,228],[1004,227],[1206,227],[802,229]]],
    ['pilgrim',881,751,4,false,[[881,559],[881,788]]],
    ['patrol',1070,536,2,false,[[1198,536],[1310,531],[1157,536]]],
    ['gambler',917,557,2,true,[[704,551],[842,554],[1010,556]]],
  ]
})
