import {plan,vista,channel,banks} from './layout.js'

const root=vista('Rootfire',554,468,[510,299],[557,381],[554,402,119,118],4,
  'Ash rises from the kiln toward the branches. A new name glows on the Register.','leaf')
const register=vista('The Register',704,312,[599,210],[749,242],[581,207,446,204],4,
  'Every tablet bears a name. The clerk leaves room for a new branch beside yours.','leaf')
const sluice=vista('Millrace',1341,475,[1393,459],[1417,487],[1441,502,125,282],2,
  'The joiner lifts a cedar stop. Cold water runs into the lowest field again.','wheel')

register.frame=[525,398]
root.frame=[472,491]
sluice.frame=[347,502]

// Centerline, bank clearance. Running water follows this same course
// beneath the orchard, the tree shrine and the mill.
export const creek=[[105,444,23],[152,453,25],[242,453,25],[277,475,23],[334,508,24],
  [364,519,24],[401,521,25],[477,529,23],[530,522,24],[597,503,26],[633,509,24],
  [657,515,27],[765,515,27],[820,545,27],[890,566,27],[929,573,27],[978,568,25],
  [1031,546,26],[1075,526,25],[1119,515,24],[1174,511,26],[1286,511,26],
  [1333,534,26],[1380,545,25],[1425,539,23]]

// Both sill stones on a bank share a level. Keep the path straight
// through the deck and make the turn on dry land after the last post.
export const timberRuns=[
  {x:198,rail:24,from:426,to:475},
  {x:710,rail:38,from:480,to:545},
  {x:1234,rail:26,from:484,to:535}
]
export function orchardBridge(x,y,landing=0){
  for(const run of timberRuns)if(y>=run.from-landing&&y<=run.to+landing&&Math.abs(x-run.x)<=run.rail)return run
}
export const ashenLeaf=plan({
  gazetteer:{key:'ashen-leaf',title:'Ashen Leaf Village',subtitle:'The Rootfire Grove',principal:'town-hall',
    exit:'Cedar Gate',outsideName:'Ashen Leaf Gates',color:'#ffe29b'},
  size:[1536,1024],scale:1.19,start:[751,781],entrance:[756,790],gate:[758,993,231,187],wall:892,
  walk:'Follow the water',caption:'Cross the mill bridge and follow the stream to the ancestral kiln.',
  land(x,y) {
    if(x<129 || x>1360 || y<154)return false
    if(y<337&&((x-499)/187)**2+((y-210)/119)**2<1&&!(y>300&&Math.abs(x-510)<23))return false
    if(y<254 && x<169)return false
    if(y>406&&y<604&&channel(x,y,creek))return !!orchardBridge(x,y,9)
    return true
  },
  area(x,y) {
    if(y>874 && Math.abs(x-757)<104)return 'Cedar Gate'
    if(y<315)return x<694?'The Register':'The High Grove'
    if(x>1258 && y>375 && y<616)return 'Millrace'
    if(y>789)return 'Ash-House Row'
    const [water]=banks(creek,x)
    if(Math.abs(y-water)<28)return x<500?'Orchard Bridge':x<980?'Cedar Bridge':'Mill Bridge'
    if(y>water)return x<605?'Training Green':'Joiners’ Walk'
    return x<746?'Rootfire':'Green Market'
  },
  plots:{
    'village-home':[209,225,148,140,'Morning light falls across the floorboards. Someone left honey bread by the door and a cutting in a cup of water.'],
    'town-hall':[839,212,200,190,'Cedar smoke hangs in the Register Hall. A clerk checks a name, a drawing and a letter before making a place for them on the wall.'],
    'mission-hall':[1041,241,162,157,'The grove squad needs joiners for a broken sluice. Fresh shavings cling to the request where Toma pressed it flat.'],
    'jutsu-training':[1253,182,156,161,'The instructor asks you to turn over a single leaf with chakra. The branch above it must stay still.'],
    'story-hall':[237,344,157,147,'The archive keeps a copy of each entry on the Register. A flower is pressed between the pages of the open volume.'],
    'clan-hall':[406,458,163,158,'Grafts from the oldest trees shade the clan benches. A young branch has taken in a fork of the oldest trunk.'],
    cafeteria:[839,378,149,144,'Steam from a pot of mushroom broth curls through the vines. The cook sets a bowl aside for the crew at the mill.'],
    shop:[1062,459,155,163,'Fresh apples sit beside rolled maps and new tools. A handwritten order calls for eleven lengths of fence rail.'],
    bank:[1290,318,146,137,'Ironwood and brass keep the village savings dry. The teller counts out the wages for a week on the terraces.'],
    'battle-arena':[291,748,212,173,'A ring of interlaced branches holds the benches above the sand. Every spring the carpenters widen the gaps to let the trees grow.'],
    'stat-training':[484,699,148,132,'The first drill is a balance test on a cedar beam. The second is carrying it back to the yard.'],
    hospital:[849,681,137,140,'Herbs hang in the eaves of the clinic. The healer cuts one sprig and leaves the growing tip untouched.'],
    tavern:[1040,798,151,152,'Old chisels hang above the bar. At the long table, a terrace crew passes around a jug and sketches tomorrow’s repairs.'],
    'card-hall':[1232,729,160,164,'The dealer sets out a new deck, each card backed with a different leaf from the grove.'],
    home:[537,847,137,107,'The fox found the only sunny patch in the den. A keeper refills a wooden drinking bowl from the sluice.'],
  },
  decor:[
    ['register',775,281,96,70],['sight',554,447,115,111],
    ['greenery',126,238,98,100],['cedars',302,211,118,121,true],['cedars',971,212,120,123],
    ['greenery',1125,264,89,98],['apple',1341,225,110,111],['greenery',804,219,62,58,true],
    ['apple',142,367,112,113],['greenery',320,365,100,104],['cedars',300,445,91,94],
    ['bench',262,430,58,53],['greenery',486,471,73,72,true],['bench',641,457,63,57],
    ['cedars',956,362,122,126,true],['greenery',764,388,71,79],
    ['apple',1151,465,96,97],['greenery',996,480,95,100],['cedars',1346,371,114,117],
    ['woodland',1296,464,91,81],['bench',1380,444,58,50],
    ['greenery',154,584,86,80],['house',358,586,95,85],['apple',416,599,90,91,true],
    ['cedars',189,730,119,122],['greenery',412,712,88,88],['bench',572,729,65,60],
    ['cedars',762,655,114,117],['greenery',937,690,87,84,true],
    ['joiner',1144,602,91,77],['greenery',1034,607,72,73,true],['woodland',1353,653,95,84],
    ['cedars',1315,763,109,112,true],['greenery',1136,774,82,83],
    ['house',204,877,114,103],['woodland',315,883,106,96],['cedars',431,885,126,130,true],
    ['gables',632,874,88,101],['greenery',888,879,108,104,true],['flowers',1005,898,140,57],
    ['bench',1124,880,57,50],['gables',1203,874,102,123],['woodland',1316,878,124,110],['apple',1373,874,89,90],
  ],
  views:[root,sluice],pauses:[register],
  sights:[{x:974,y:840,line:'Black flowers line the fence on Ash-House Row. Eleven in all.'}],
  tour:[[737,781],[799,755],[882,726],[1014,702],[1052,647],[1124,620],[1242,617],[1271,576],
    [1234,545],[1234,471],[1201,458],[1241,422],'Millrace',[1204,463],[972,501],[914,459],
    [775,462],[658,470],'Rootfire',[628,358],[703,341],'The Register',[740,262],[813,245],'town-hall'],
  locals:[
    ['ashenleaf-defender',652,808,1],['ashenleaf-defender',851,808,1,true],
    ['toma-reed',1324,490,1,true],['elder-mori',666,327,1,true],['chronicle-scribe',272,369,1,true],
    ['ember-fox',514,466,2],['merchant',1102,473,1,true],['medic',886,697,0],
    ['pilgrim',388,351,2,false,[[524,350],[633,355],[486,357]]],
    ['courier',341,781,2,false,[[586,762],[718,764],[899,773],[565,776]]],
    ['merchant',1011,276,2,true,[[803,274],[939,265],[1151,287]]],
    ['patrol',727,561,2,false,[[657,603],[598,631],[675,601]]],
    ['ember-fox',923,814,1],
  ]
})
