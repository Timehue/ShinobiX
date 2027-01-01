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
const high=[[95,491,1377],[132,386,1430],[182,395,1472],[230,467,1465],[244,506,1424]]
const middle=[[347,541,1366],[371,462,1449],[418,446,1481],[471,428,1471],
  [505,460,1401],[530,506,1354],[554,576,1253],[572,696,1092],[583,781,932]]
const quay=[[626,299,337],[646,277,398],[674,275,581],[700,261,925],
  [743,255,1199],[787,188,1312],[813,168,1297],[850,187,1285]]
const east=[[642,1280,1308],[658,1212,1352],[678,1111,1377],[699,956,1400],
  [710,878,1412],[742,816,1413],[767,784,1408],[797,781,1312],[819,792,1216],[842,794,985]]
const pier=[[298,232,279],[332,207,295],[371,165,288],[399,121,279],[450,121,289],
  [479,160,290],[505,184,217],[521,184,196]]
const westSteps=[[223,745,34],[257,739,31],[332,709,32],[369,698,37]]
const eastSteps=[[221,1277,33],[258,1273,30],[341,1242,34],[371,1236,34]]
const lowerSteps=[[560,848,61],[596,850,66],[674,851,78],[724,851,88]]
const pierSteps=[[470,252,21],[506,244,14],[559,264,14],[587,282,17],[649,317,21]]
const upperSpan=[[247,315,17],[298,312,10],[354,305,9],[405,289,9],[441,270,10],[475,219,14]]
const lowerSpan=[[271,463,13],[304,465,10],[363,466,9],[418,464,9],[461,462,15]]
export function harborStairs(x,y){
  if(channel(y,x,westSteps)||channel(y,x,eastSteps))return 2
  if(channel(y,x,lowerSteps)||channel(y,x,pierSteps))return 1
  return 0
}
export const ropeBridge=(x,y)=>channel(x,y,upperSpan)||channel(x,y,lowerSpan)
function deck(edge,x,y) {
  if(y<edge[0][0] || y>edge.at(-1)[0])return false
  const [left,right]=banks(edge,y)
  return left<=x && x<=right
}
export const anchors=[[327,749],[425,491],[639,565],[770,587],[1099,576],[1377,520],[1424,745]]
export const stormveil=plan({
  gazetteer:{key:'stormveil',title:'Stormveil Village',subtitle:'First Thunder',principal:'battle-arena',
    exit:'Harbor Gate',outsideName:'Harbor Gates',color:'#9deaff'},
  size:[1536,1024],scale:1.19,start:[839,769],entrance:[840,799],gate:[840,969,221,173],wall:834,
  walk:'Walk the storm line',caption:'Climb the west pier steps and take the high rope bridge to the arena.',
  land(x,y) {
    if(x<110 || x>1483 || y<94)return false
    if(channel(y,x,westSteps)||channel(y,x,eastSteps)||channel(y,x,lowerSteps))return true
    if(x<480 && (channel(x,y,upperSpan)||channel(x,y,lowerSpan)||channel(y,x,pierSteps)))return true
    if(x<311 && y<541) {
      if(x>164 && x<219 && y>417 && y<462)return false
      if(x>247 && x<267 && y>418 && y<434)return false
      return deck(pier,x,y)
    }
    if(y>616) {
      if(y>=696 && y<=809 && x>670 && x<1050)return true
      if(x<833) {
        if(x<280 && y<779 || x<398 && y<717 && x>313 && y>653)return false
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
    ...anchors.map(([x,y])=>['pylon',x,y,32,72])
  ],
  views:[harbor,board],pauses:[rig],
  tour:[[655,787],[411,764],[296,746],[301,627],[237,484],[231,404],'Beacon Pier',
    [309,311],[441,270],[489,225],[748,225],[704,347],'Challenge Board',[829,570],'battle-arena'],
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
