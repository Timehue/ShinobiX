import {banks,plan,vista} from './layout.js'

// Follow the outside of each fitted stone edge. The openings between
// the two rows of lights are part of the street, level with both quays.
export const quays=[
  [100,521,658],[135,519,677],[160,528,701],[188,555,740],[198,559,753],
  [252,559,753],[270,583,756],[289,605,774],[315,619,804],[343,634,858],
  [364,624,902],[395,602,928],[424,589,939],[448,585,939],[469,588,936],
  [491,596,925],[518,611,904],[542,634,885],[556,649,878],[608,649,878],
  [627,665,870],[645,677,870],[670,697,883],[695,732,929],[712,757,967],
  [728,773,984],[757,797,997],[775,805,1007],[837,805,1007],
  [862,812,1005],[891,806,999],[914,788,982],[930,764,974]
]
// Heights above each stone footing. The two lamp rows are painted at
// different depths. Each row gives the finial, roof edge and window sill.
export const crossings=[
  {x:656,y:225,r:97,half:27,rise:14,rail:15.5,base:10.5,lights:[[41,25,9],[36,22,7]]},
  {x:763.5,y:582,r:114.5,half:26,rise:13,rail:13,base:9,lights:[[33,21,10],[33,21,10]]},
  {x:906,y:806,r:101,half:31,rise:14,rail:18.5,base:12,lights:[[43,24,6],[41,22,5]]}
]

export function deckY(span,x){
  const d=(x-span.x)/(span.r-11)
  return span.y-span.rise*Math.max(0,1-d*d)
}
const whisper=vista('Whisper Market',517,521,[503,434],[479,392],[479,449,128,123],4,
  'One lamp burns at Nyx’s stall. A brass token waits beneath a fox mask.','mask')
const listening=vista('Listening House',992,508,[984,400],[972,455],[1029,413,131,143],4,
  'The copper pipe hums. Behind the curtain, you decide which name to give.','moon')

whisper.frame=[362,315]
listening.frame=[440,425]
const reflection={name:'Dye Canal',hit:(x,y)=>Math.hypot(x-749,y-413)<142,x:761,y:574,focus:[755,435],face:4,frame:[484,380],
  line:'A lantern drifts under the bridge. Its light splits the moon in two.'}

export const moonshadow=plan({
  gazetteer:{key:'moonshadow',title:'Moonshadow Village',subtitle:'The Dye Canal',principal:'town-hall',
    exit:'Moon Gate',outsideName:'Moonshadow Gates',color:'#efd2ff'},
  size:[1536,1024],scale:1.15,start:[457,769],entrance:[459,781],gate:[458,998,237,206],wall:887,
  walk:'Cross the dye canal',caption:'Follow the lanterns from Nyx’s market to the Listening House across the water.',
  land(x,y) {
    if(x<98 || x>1438 || y<134)return false
    for(const span of crossings){
      if(Math.abs(x-span.x)<=span.r+13&&Math.abs(y-deckY(span,x))<span.half-4)return true
    }
    const [l,r]=banks(quays,y)
    return x<l-3 || x>r+3
  },
  area(x,y) {
    if(y>850 && x<707)return 'Moon Gate'
    if(y<277)return x<525?'The Registry':x<772?'Silk Bridge':'Mirror Court'
    const [l,r]=banks(quays,y)
    if(x>l-45 && x<r+42)return 'The Dye Canal'
    if(y>595)return x<l?'Lantern Row':'The Night Houses'
    return x<l?'Whisper Market':'Listening House'
  },
  plots:{
    'mission-hall':[188,254,164,156,'A clerk pins a sealed request to the board. It carries a public name for the walk there and a second name for the reply.'],
    'clan-hall':[391,257,157,159,'Two witnesses knot a silk cord. The trust houses record who holds each secret and the terms of its return.'],
    'town-hall':[992,239,198,200,'The mirror chamber overlooks the canal. A register lies open below, with a column for the name used by day and another kept under seal.'],
    'jutsu-training':[1210,232,149,160,'The instructor asks for a reflection on the water, then a second one that moves independently of the first.'],
    'stat-training':[1375,226,131,124,'Count the targets by their shadows. A screen slides shut and the instructor asks you to strike the same order in the dark.'],
    shop:[193,471,150,142,'Purple dye still drips from the awning. Behind the masks and bolts of silk, the seller keeps a drawer of unclaimed brass tokens.'],
    bank:[357,469,128,125,'The keeper weighs a token, checks the seal on the ledger and slides the drawer open just wide enough for one hand.'],
    'story-hall':[1065,474,164,160,'Copper pipes lead into the Listening House. A velvet curtain closes around the booth and the keeper waits for permission to write.'],
    'battle-arena':[1316,507,209,180,'The water hides the noise of the crowd. A masked challenger waits in the ring beneath a row of violet lamps.'],
    tavern:[203,708,161,166,'Silver cups sit in pairs. The bar staff know when to leave an empty seat between two people who arrived together.'],
    cafeteria:[417,693,136,139,'A narrow bowl of broth arrives beneath the red curtain. The cook can tell a regular by the knot they tie in their napkin.'],
    'card-hall':[598,715,139,138,'Every player wears a mask. The dealer can still tell who is bluffing by the way they reach for the deck.'],
    hospital:[1146,707,147,147,'The night shift works by the light of blue glass lamps. The healer asks which name belongs on the medicine packet.'],
    'village-home':[1350,703,154,151,'A private stair leads to your room above the dyers. The shutters are closed, but a thin line of moonlight marks the floor.'],
    home:[1264,866,141,113,'A black cat slips through the doorway. A moment later, the little bell on its collar lands in your hand.'],
  },
  decor:[
    ['dyer',407,343,72,67],['dyer',1166,364,78,72,true],['sight',485,496,118,105],['booth',483,307,58,79],['booth',984,479,50,75],
    ['wisteria',286,247,88,88],['wisteria',783,176,84,93],['merchant-home',840,192,99,106],
    ['lamp',508,257,30,52],['lamp',911,253,30,53],['wisteria',1102,250,102,101],
    ['wisteria',103,500,101,102],['merchant-home',192,361,87,91],['inkshop',309,364,119,84],
    ['wisteria',424,376,110,109,true],['lamp',275,476,30,50],['masks',516,390,75,82],
    ['merchant-home',1379,373,89,94],['wisteria',1173,480,94,96],['lamp',1421,522,32,55],
    ['wisteria',111,714,94,86],['masks',314,711,71,72],['lamp',513,702,33,58],
    ['inkshop',193,877,121,89],['merchant-home',299,878,103,111],['wisteria',146,886,115,107,true],
    ['house',604,877,86,106],['inkshop',704,889,105,74],['wisteria',655,880,84,78],
    ['lamp',1046,707,35,62],['inkshop',1318,381,113,79],['wisteria',1250,697,90,91],['merchant-home',1126,858,101,108],
    ['wisteria',1391,873,109,100],['lamp',1338,891,33,57],
  ],
  views:[whisper,listening],
  pauses:[reflection],
  tour:[[464,778],[310,729],[315,554],'Whisper Market',[588,582],'Dye Canal',[932,581],'Listening House',[1165,531],[1175,289],'town-hall'],
  locals:[
    ['moonshadow-defender',393,837,1],['moonshadow-defender',533,837,1,true],
    ['nyx',441,517,1],['shade-master-iro',1060,256,1,true],['lantern-warden-mei',937,576,2,true],
    ['chronicle-scribe',979,514,2],['medic',1210,731,1,true],['gambler',664,730,2,true],
    ['courier',221,567,2,false,[[487,568],[203,565]]],
    ['pilgrim',1309,564,2,true,[[1090,570],[963,576],[1210,565]]],
    ['merchant',578,783,2,false,[[739,810],[650,793],[369,781]]],
    ['patrol',1187,288,2,true,[[866,280],[1101,281],[1338,291]]],
  ]
})
