// Baked alongside the walk strips. A contact ellipse stops soles in the
// navigation grid. A separate upright contour cuts the actor only on the
// far side. Coordinates here stay in source pixels, including mirrored art.
import {crossings} from './moonshadow.js'
import {middle,spans} from './frost-bridges.js'

export function fitStreet(nav,{key,scale}){
  const covers=[],posts=[],uprights=[]
  function foot(x,y,rx,ry){
    const u=x*scale,v=y*scale,w=rx*scale+5,h=ry*scale+3.5
    nav.block(u-w,v-h,u+w,v+h,(a,b)=>((a-u)/w)**2+((b-v)/h)**2<=1)
  }
  // The sprite base and the obstacle share one position. Snow lanterns
  // have an offset foot and the lions occupy the depth of a broad plinth.
  // Width and depth radii, distance from the lower edge to the contact
  // center, and fraction of the width that overhangs the upright.
  const bases={
    frostfang:[8,4,5,.10],central:[36,23,25],moonshadow:[12,4,3],
    stormveil:[7,4,3],'ashen-leaf':[7,4,3],
    stoneLamp:[13,11,12]
  }
  function raise(x,y,w,h,side=1,kind='upright'){
    const [rx,ry,back,offset=0]=bases[kind==='upright'?key:kind]
    foot(x,y-back,rx,ry)
    uprights.push({key:kind,x:(x+side*offset*w)*scale,y:y*scale,w:w*scale,h:h*scale,
      flip:side<0,root:x*scale,radius:rx*scale})
  }
  function wall(x,y,u,v){
    nav.block(x*scale-4,y*scale-3,u*scale+4,v*scale+3)
  }
  function cover(front,...vertices){
    covers.push([front,...vertices.map(Math.round)])
  }
  function beam(front,x1,y1,x2,y2,r){
    const d=r/Math.hypot(y2-y1,x2-x1),dx=(y2-y1)*d,dy=(x1-x2)*d
    cover(front,x1-dx,y1-dy,x2-dx,y2-dy,x2+dx,y2+dy,x1+dx,y1+dy)
  }
  function post(x,y,h,r=3,base=r+1){
    foot(x,y-2,base,3)
    posts.push([x,y,base,h])
    cover(y,x-base,y,x-r,y-7,x-r,y-h+5,x,y-h,x+r,y-h+5,x+r,y-7,x+base,y)
  }
  function light(front,x,y,w,h){
    cover(front,x-w*.75,y-h*.5,x,y-h*.62,x+w*.75,y-h*.5,x+w*.51,y-h*.31,
      x+w*.49,y+h*.33,x+w*.28,y+h*.5,x-w*.28,y+h*.5,x-w*.49,y+h*.33,x-w*.51,y-h*.31)
  }
  function lamp(x,y,h=39,r=6){
    foot(x,y-3,r,4)
    posts.push([x,y,r,h])
    const top=y-h
    cover(y,x-r,y,x-r*.56,y-h*.32,x-r,y-h*.44,x-r,top+h*.27,
      x-r*1.42,top+h*.24,x-r*.4,top+h*.115,x,top,x+r*.4,top+h*.115,
      x+r*1.42,top+h*.24,x+r,top+h*.27,x+r,y-h*.44,x+r*.56,y-h*.32,x+r,y)
  }
  const draw={frostfang,central,'ashen-leaf':grove,stormveil,moonshadow,sunscar}[key]
  draw({foot,wall,cover,beam,post,light,lamp,raise})
  return {covers,posts,uprights}
}

// Each rail follows the arch, including the skew of the narrow bridges.
// Only its shoe and the timber fence occupy the road. An actor may pass
// behind a finial or a hanging lamp, with open air below the bracket.
function bridges({wall,foot,cover}){
  for(const span of spans)for(const sign of [-1,1]){
    const {rails}=span
    const x=(y,d)=>middle(span,y)+sign*d
    function panel(front,...pairs){
      cover(front,...pairs.map((v,i)=>i%2?v:x(pairs[i+1],v)))
    }
    for(let i=1;i<rails.length;i++){
      const [a,l,r]=rails[i-1],[b,m,n]=rails[i]
      panel(b,l,a,r,a,n,b,m,b)
      for(let y=a;y<b;y+=3){
        const end=Math.min(y+3,b),t=((y+end)/2-a)/(b-a)
        const inner=x(y,l+(m-l)*t),outer=x(y,r+(n-r)*t)
        wall(Math.min(inner,outer),y,Math.max(inner,outer),end)
      }
    }
    if(span.key==='cedarBridge'){
      foot(x(525,26),525,6,4)
      foot(x(659,30),659,7,5)
      panel(526,20,526,20,517,22,516,26,515,30,516,32,518,32,526)
      panel(664,23,664,23,649,26,646,32,646,36,649,37,664)
      continue
    }
    for(const [d,y,r] of [[52,502,10],[68,675,13]])foot(x(y,d),y,r,6)
    panel(508,41,508,41,497,44,493,44,474,45,465,48,459,52,456,58,460,
      60,465,60,479,58,485,59,496,62,501,62,508)
    panel(508,58,477,72,472,75,474,76,479,74,486,79,489,78,503,
      73,508,68,504,67,491,72,485,72,479,64,480,58,487)
    panel(682,55,682,55,663,58,658,58,611,59,597,63,592,68,588,
      75,593,76,606,78,610,78,657,81,664,80,682)
    panel(680,76,614,88,605,91,606,92,610,90,615,90,618,96,622,
      94,638,89,643,82,637,82,623,88,617,87,611,81,616,76,624)
  }
}

function frostfang({wall,foot,cover,post,raise}){
  // Lantern posts along the two winding quays. The beam projects over
  // the path. Only the upright, never the hanging glass, stops movement.
  for(const args of [
    [179,527,29,58,1],[366,522,31,62,-1],[599,531,29,58,1],[943,532,30,60,-1],
    [1153,524,30,60,1],[1279,527,29,58,1],[97,696,32,64,1],[249,663,28,56,-1],
    [348,665,30,60,1],[504,684,31,62,1],[1008,684,32,64,-1],[1179,661,29,58,-1],
    [1286,661,28,56,1],[1451,696,32,64,-1]
  ])raise(...args)
  // Use short sections following the coping. Do not seal the landings.
  function edge(points,north){
    for(let i=1;i<points.length;i++){
      const [x,y]=points[i-1],[u,v]=points[i]
      navEdge(x,u,y,v,north)
    }
  }
  function navEdge(x,u,y,v,north){
    // Stair-step the curved bank at the same pitch as the walk grid.
    for(let a=x;a<u;a+=4){
      const b=Math.min(a+4,u),rim=y+(v-y)*((a+b)/2-x)/(u-x)
      if(north&&rim<531)wall(a,rim,b,531)
      if(!north&&rim>661)wall(a,661,b,rim)
    }
  }
  edge([[169,527],[245,512],[267,513]],true)
  edge([[351,513],[424,529],[532,507],[655,530],[694,526]],true)
  edge([[839,526],[912,529],[1008,513],[1115,526],[1166,512]],true)
  edge([[1250,527],[1291,526],[1345,530],[1396,532]],true)
  edge([[75,696],[98,688],[174,659],[246,660]],false)
  edge([[344,668],[419,658],[568,688],[661,667],[687,670]],false)
  edge([[843,672],[936,688],[1111,656],[1181,656]],false)
  edge([[1277,654],[1335,663],[1432,686]],false)
  bridges({foot,wall,cover})
  for(const x of [696,825])raise(x,322,31,79,1,'stoneLamp')
  for(const x of [676,838])raise(x,978,32,82,1,'stoneLamp')
  cover(324,590,322,605,299,653,291,684,279,684,322)
  cover(324,837,279,866,291,914,298,934,322,837,322)
  post(114,936,122)
  cover(932,119,831,138,837,143,896,129,888)
  post(1398,947,111)
  cover(942,1396,850,1372,861,1348,910,1363,911,1385,894)
}

function central({foot,cover,beam,post,lamp,raise}){
  for(const mirror of [false,true]){
    const x=u=>mirror?1402-u:u
    const side=(front,...points)=>cover(front,...points.map((v,i)=>i%2?v:x(v)))
    // The stair divides the parapet. Caps and poles stand forward of it.
    side(469,119,437,526,437,526,470,119,470)
    for(const u of [134,194,294,395,494,547])lamp(x(u),u===547?456:468,50,7)
    post(x(528),470,112,3,7)
    beam(470,x(504),382,x(552),389,2.5)
    side(470,514,386,538,389,538,454,524,450,514,454)
    post(x(93),443,155,4,6)
    side(442,98,320,124,320,124,395,111,390,98,395)
    raise(x(527),729,94,131,mirror?-1:1)
    side(745,450,745,455,706,451,700,452,683,444,681,458,671,461,661,465,672,
      478,681,469,683,469,700,466,706,472,745)
    foot(x(461),735,10,9)
  }
}

function grove({foot,cover,beam,raise,light}){
  for(const [x,y] of [[189,429],[268,453],[684,483],[626,547],[1156,492]])raise(x,y,26,45)
  // Handrails wind over the arched decks. Gaps between rungs stay open.
  for(const [x,y,u,v,m,n] of [
    [168,469,210,433,182,427],[210,478,247,441,226,438],
    [654,539,710,491,678,490],[721,557,773,501,741,499],
    [1185,501,1237,537,1221,480],[1224,490,1281,530,1263,473]
  ]){
    for(const [a,b] of [[x,y],[u,v]]){
      foot(a,b-1,3,2.5)
      cover(b,a-4,b,a-3,b-25,a-5,b-29,a,b-34,a+5,b-29,a+3,b-25,a+4,b)
    }
    let a=x,b=y-19
    for(let i=1;i<=6;i++){
      const t=i/6,j=1-t
      const px=x*j*j+2*m*j*t+u*t*t,py=(y-19)*j*j+2*n*j*t+(v-19)*t*t
      const front=Math.max(y,v)
      beam(front,a,b,px,py,2.4)
      beam(front,a,b+13,px,py+13,2.3)
      if(i%2)beam(front,px,py,px,py+13,1.6)
      a=px;b=py
    }
  }
  // The outer boughs extend beyond the shrine's stone ring.
  cover(236,248,151,255,123,316,108,381,105,422,142,390,154,364,174,342,166,307,171)
  cover(248,550,126,683,97,751,136,752,157,716,148,698,190,659,170,633,171,599,151,563,158)
  for(const [x,y] of [[338,177],[376,185],[607,158],[641,191]])light(240,x,y,10,19)
}

function moonshadow({foot,cover,post,beam,light,lamp,raise}){
  for(const [x,y] of [[560,249],[747,246],[664,605],[859,605],[807,831],[1009,831]])
    raise(x,y,44,86)
  for(const [x,y,r] of crossings){
    const trim=[]
    for(let i=-8;i<=8;i++)trim.push(x+r*i/8,y+3+12*(i/8)**2)
    for(let i=8;i>=-8;i--)trim.push(x+r*i/8,y+13+12*(i/8)**2)
    cover(y+23,...trim)
  }
  for(const [x,y] of [[779,288],[929,409],[624,317],[601,524],[699,677],[789,763],[808,896],[1001,897]])
    lamp(x,y,33,5)
  for(const [x,y] of [[525,165],[604,395],[587,468],[924,490],[883,671],[774,731]])post(x,y,18,4)
  post(800,311,73,3)
  post(903,369,84,3)
  beam(366,792,241,911,294,3)
  for(const [x,y,h] of [[809,251,66],[834,262,69],[861,274,68],[876,281,68]])
    cover(y+h+16,x,y,x+14,y+6,x+14,y+h+7,x,y+h)
  post(965,710,87,3.4,7)
  beam(701,931,627,974,636,2.5)
  beam(701,941,630,941,647,1)
  light(701,941,659,16,31)
}

function stormveil({foot,wall,cover,post,beam,lamp,raise}){
  // Rope-bound timber lamps stand on the docks. The stone stair and
  // barrel lanterns remain on their original masonry and casks.
  for(const args of [
    [402,225,17,39],[443,243,13,30],[599,267,17,37],[989,278,18,41],
    [1487,240,18,36],[302,347,18,57],[298,445,18,54],[414,460,20,54],
    [440,372,18,50],[591,590,18,41],[732,605,19,49],[968,600,18,47],
    [1183,598,19,49],[1381,551,18,39],[241,523,18,35],[267,599,18,40]
  ])raise(...args)
  for(const [x,y] of [
    [692,250],[806,250],[1221,252],[1334,257],[425,516],[662,351],
    [752,354],[1196,351],[1291,359],[746,700],[959,700],[481,874],
    [710,850],[971,852],[1186,868]
  ])lamp(x,y,y>=800?56:40,y>=800?10:7)
  for(const [x,y] of [[234,293],[264,294],[283,315],[289,397],[322,373],[258,508],[282,497],
    [525,270],[675,253],[823,257],[909,269],[1092,272],[1174,264],[1351,267],[1429,262],
    [463,531],[517,561],[665,593],[992,601],[1087,593],[1254,583],[1315,564],[1426,525]])
    post(x,y,24,4,5)
  for(const [x,y] of [[460,106],[839,109],[1429,126],[230,781],[1427,716]]){
    post(x,y,y<200?119:184,4,8)
    const h=y<200?116:179
    cover(y,x+4,y-h+7,x+65,y-h-10,x+38,y-h+47,x+3,y-h+75)
  }
  // Rigging on Beacon Pier: the working deck passes below the boom.
  wall(167,426,209,459)
  cover(459,167,456,176,405,188,400,193,425,208,424,210,459)
  cover(455,171,404,246,353,259,355,263,364,253,371,194,423,180,423)
  beam(455,254,365,244,420,1.25)
  beam(455,254,365,267,421,1.25)
  beam(455,254,371,254,419,1)
  foot(256,429,13,5)
  cover(434,241,430,244,413,256,408,270,415,268,431,258,435)
  foot(216,457,12,6)
  cover(461,202,458,202,446,216,440,229,445,229,459,216,463)
  // Lashing and rail of each rope bridge. The rope is above the deck.
  cover(483,297,470,357,471,411,469,411,475,356,477,299,476)
  cover(330,302,317,352,310,405,294,436,277,437,283,406,300,354,316,303,323)
  for(const x of [327,356,384])beam(459,x,440,x,456,1.3)
  beam(459,298,438,413,438,1.2)
  post(320,731,72,3,6)
  lamp(317,698,36,6)
  foot(290,745,12,8)
  cover(753,275,747,277,728,289,724,301,728,301,749,289,754)
  wall(330,692,391,714)
  beam(712,329,654,396,665,2.3)
  for(const x of [329,355,388])beam(712,x,657,x+4,710,2.1)
  cover(709,337,660,386,668,382,700,368,693,346,701)
  wall(1354,685,1414,705)
  cover(708,1354,701,1354,682,1377,676,1389,692,1402,685,1416,703,1392,710)
}

function sunscar({foot,wall,cover,beam,post,light,lamp}){
  // Inner portal, lamp-lit shop thresholds and market arch.
  cover(984,544,977,544,905,571,874,571,837,601,816,606,807,615,807,644,837,644,872,685,872,685,977)
  cover(984,781,978,781,872,818,872,818,835,848,809,856,809,888,836,888,884,907,902,907,978)
  wall(563,862,641,970)
  wall(820,863,895,970)
  for(const [x,y,h] of [[251,858,65],[416,837,52],[602,799,50],[880,802,49],[694,529,63],
    [668,581,51],[904,583,58],[686,557,62],[876,550,61],[709,454,51],[834,454,51],
    [432,539,63],[857,508,36],[661,701,50],[892,796,39]])lamp(x,y,h,8)
  // Parcel stacks, the caravan wheels, palms and the stepped sides of
  // both counters have depth even where the street widens into a lane.
  wall(1010,479,1077,527)
  wall(1291,465,1336,521)
  wall(1334,460,1380,513)
  foot(1122,518,13,7)
  foot(454,509,12,9)
  foot(558,508,16,10)
  foot(223,811,19,15)
  foot(441,822,19,14)
  wall(261,771,276,809)
  wall(381,765,396,807)
  wall(1050,790,1114,824)
  wall(1303,805,1337,839)
  post(1141,826,188,3,14)
  beam(816,1141,661,1173,644,2)
  beam(816,1153,654,1153,713,1.7)
  light(816,1153,723,18,25)
  for(const [x,y] of [[404,542],[581,518]]){
    post(x,y,147,3,11)
    cover(y,x-12,y-106,x-6,y-118,x+7,y-118,x+12,y-106,x+9,y-56,x,y-17,x-10,y-57)
  }
  // Overhead cables run above the walkable lanes. A market visitor can
  // still pass under any pennant, right up to the base of its mast.
  for(const [x,y,h] of [[525,612,62],[632,658,56],[684,716,64],[902,712,68],[936,685,67],
    [1064,630,82],[1135,590,41],[1155,590,42],[549,909,62],[942,922,82],[1020,883,68],
    [888,525,76],[919,538,71],[954,435,68]])post(x,y,h,2.7)
  for(const [front,x,y,u,v] of [[658,525,557,569,581],[658,569,581,632,608],[715,632,609,684,661],
    [712,902,650,936,624],[684,936,625,1010,586],[630,1010,586,1064,555],[630,1064,555,1103,574],
    [620,1103,574,1155,554],[890,942,848,1009,880],[888,1020,838,1088,866],[894,464,889,549,857]])
    beam(front,x,y,u,v,1.45)
  for(const [x,y] of [[538,587],[556,593],[676,673],[879,676],[914,666],[1034,596],[1053,586],[1074,582]])
    light(y+51,x,y,10,16)
  // Star-shaped basin and raised two-tier spout.
  cover(647,700,589,726,580,726,562,753,565,754,553,769,548,777,534,786,548,797,553,801,565,831,562,
    830,580,858,590,858,602,837,610,841,632,805,631,777,647,749,630,713,629,719,610,700,601)
  // Grandstand posts have open space between them for the race view.
  for(const [x,y] of [[619,318],[650,326],[699,333],[728,335],[812,335],[842,332],[891,327],[920,317]]){
    foot(x,y,5,3)
    cover(y,x-6,y,x-5,y-25,x-6,y-32,x,y-43,x+5,y-32,x+4,y-21,x+6,y)
  }
  for(const [x,y,u,v] of [[615,300,651,309],[651,309,699,313],[699,313,728,314],
    [812,314,842,313],[842,313,891,309],[891,309,922,299]]){
    beam(337,x,y,u,v,2)
    beam(337,x,y+15,u,v+15,2.3)
    for(let a=x+6;a<u-2;a+=6){
      const b=y+(v-y)*(a-x)/(u-x)
      beam(336,a,b,a,b+15,1.1)
    }
  }
}
