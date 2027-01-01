import {plan,vista} from './layout.js'
import {anvils} from './poses.js'

const lions=vista('Lion Court',669,729,[701,667],[697,728],[698,718,223,142],6,
  'Four roads meet at the sun seal. Both lions guard the way to the tower.','sun')
const stairs=vista('Gold Steps',703,454,[701,260],[701,458],[704,449,220,87],4,
  'Above the council roofs, the astrolabe turns with the stars.','spire')

const bazaar=vista('Silk Row',390,856,[367,801],[325,840],[272,865,99,79],6,
  'A weaver measures blue silk for the guard. The fruit seller slips a tangerine into the folds.','sun')
bazaar.frame=[345,304]
lions.frame=[567,356]
stairs.frame=[368,625]
export const central=plan({
  gazetteer:{key:'central',title:'Central',subtitle:'The Thousand Gates',principal:'celestial-tower',
    summit:{x:701,y:385,focus:[701,234],frame:[232,515]},
    exit:'Capital Gate',outsideName:'North Gate Plaza',color:'#ffdb83'},
  size:[1402,1122],scale:1.39,start:[700,893],entrance:[702,906],gate:[701,1101,245,198],wall:994,
  walk:'Ascend the gold steps',caption:'Browse Silk Row, pass the lotus fountains and climb to Celestial Tower.',
  // The great staircase is the only route across the palace terrace wall.
  land(x,y) {
    if(y<211 || x<119 || x>1280)return false
    if(y>431 && y<474 && Math.abs(x-701)>148+(y-431)*.52)return false
    // The stone dais starts at the lions' paws. Their heads stand well
    // above the cross street, which stays open behind the statues.
    if(y>679 && y<797 && Math.abs(x-701)>130 && Math.abs(x-701)<(y<698?223:268))return false
    return true
  },
  area(x,y) {
    if(y>952)return 'Capital Gate'
    if(y>838 && x<526)return 'Silk Row'
    if(y<396)return x<570?'Council Terrace':x>840?'The Archives':'Celestial Tower'
    if(y<494 && Math.abs(x-701)<182)return 'Gold Steps'
    if(Math.abs(x-701)<147)return y<612?'Sun Avenue':y<800?'Lion Court':'The Thousand Gates'
    if(y<682)return x<701?'Arena District':'Trials & Expeditions'
    return x<701?'Grand Marketplace':'Legacy & Craft'
  },
  plots:{
    'hall-of-legends':[222,335,179,171,'Names of the leading shinobi, pets, clans and villages climb the gilt walls. A scribe has left space for the next record.'],
    'council-hall':[440,355,221,214,'A gilded relief map covers the council table. Colored markers show which villages and clans hold the field.'],
    'celestial-tower':[701,373,204,342,'The great doors open onto a winding stair. Each landing holds a new trial, and the bells overhead count the floors you have cleared.',.54],
    'ancient-archives':[962,348,197,194,'The archivist draws out a bloodline scroll. Each branch records its elements, techniques and the shinobi who carried it.'],
    'awakening-stone':[1190,341,170,165,'A faint pulse answers your hand. The stone can reveal an elemental nature or awaken a bloodline.'],
    'arena-district':[245,614,239,185,'The bronze gong sounds. A tournament bracket hangs by the ranked ladders, and spectators hurry upstairs.'],
    'pet-colosseum':[461,570,181,151,'Two stone guardians flank the sand. Inside, handlers choose a companion for the next Colosseum bout.'],
    'world-boss-clearing':[947,570,183,161,'Horns sound from the dragon hall. Scouts pin a fresh sighting of the weekly world boss to the rally board.'],
    'relic-dungeons':[1165,615,215,188,'Cold blue light spills from the dragon’s jaws. Far below, the dungeon wardens are counting keys for the next expedition.'],
    'grand-marketplace':[341,815,207,159,'A merchant spreads out gear schematics beneath the red awnings. Companion armor gleams in the next stall.'],
    'crafter':[1089,809,175,158,'The smith lays gathered ore and spoils from the frontier beside a half-forged blade. Sparks jump with every blow.'],
    'shinobi-outpost':[926,969,167,149,'Fresh hunting contracts cover the board. A hunter unloads fishing tackle and mining tools beside the gate.'],
  },
  decor:[
    ['tower',130,295,72,143],['tower',1282,289,73,148],
    ['maple',330,342,94,91],['maple',1077,345,98,98,true],
    ['standard',561,378,27,91,true],['standard',841,378,27,91],
    ['peonies',338,365,47,40],['peonies',1073,365,47,40,true],
    ['sun-lantern',590,429,38,63],['sun-lantern',812,429,38,63,true],
    ['tower',152,560,76,144],['maple',361,607,79,74],
    ['tower',1262,557,72,139],['maple',1048,591,67,77,true],
    ['house',187,806,116,133],['teahouse',1237,796,122,120],
    ['standard',179,656,23,76],['standard',1228,656,23,76,true],
    ['lotus',521,788,101,63],['lotus',881,788,101,63,true],
    ['standard',597,630,25,84,true],['standard',805,630,25,84],
    ['peonies',480,805,46,39],['peonies',922,805,46,39,true],
    ['silk',261,884,91,87],['citrus',492,896,83,74],
    ['sun-lantern',207,847,33,55],['sun-lantern',551,869,35,58,true],
    ['caravan',1206,887,96,70,true],['sun-lantern',1056,863,36,60],
    ['peonies',291,639,44,37],['peonies',1111,640,44,37,true],
    ['teahouse',207,955,108,95],['wagon',354,951,104,87,true],['arcade',423,976,105,104],
    ['maple',138,959,122,111],['maple',274,967,63,65],['falcon',1030,964,76,86],
    ['arcade',1104,992,112,118],['house',1227,994,92,106],['maple',1271,978,84,91],
    ['tower',563,1019,81,157],['tower',839,1019,81,157],['standard',606,940,27,90,true],['standard',796,940,27,90],
  ],
  views:[lions,stairs],pauses:[bazaar],
  tour:[[578,832],[466,829],'Silk Row',[421,849],[467,822],[626,817],'Lion Court',
    [735,651],[839,587],[688,569],[678,512],'Gold Steps','celestial-tower'],
  locals:[
    // Each pair faces inward on the processional route.
    ...[[625,889],[606,530],[650,405]].flatMap(([x,y])=>[
      ['royal-guard',x,y,1],['royal-guard',1402-x,y,1,true]
    ]),
    ['patrol',540,390,1],['patrol',859,390,1,true],
    ['merchant',201,873,2],['coast-sovereign-smith',...anvils.central,1,true],
    ['duel-broker-kesshi',317,626,2],['pet-mentor-tomoe',414,592,1,true],['hunter-shirakawa',966,987,0],
    ['chronicle-scribe',1006,366,1,true],['sage',788,379,1,true],['pilgrim',612,379,1],
    ['courier',421,823,2,false,[[661,830],[1024,833],[671,832]]],
    ['merchant',998,669,3,false,[[1116,666],[1217,661]]],
    ['pilgrim',713,801,4,false,[[713,525],[711,401],[713,518]]],
    ['patrol',306,392,2,false,[[541,392],[828,392],[1050,393],[813,394]]],
  ]
})
