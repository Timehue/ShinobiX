// Baked alongside the walk strips. A contact ellipse stops soles in the
// navigation grid. A separate upright contour cuts the actor only on the
// far side. Coordinates here stay in source pixels, including mirrored art.
import {banks} from './layout.js'
import {timberRuns,creek} from './ashen-leaf.js'
import {crossings,quays,deckY} from './moonshadow.js'
import {middle,spans} from './frost-bridges.js'
import {north,south,plaza,highCourt} from './snow-banks.mjs'

export function fitStreet(nav,{key,scale}){
  const covers=[],posts=[],uprights=[]
  function foot(x,y,rx,ry){
    const u=x*scale,v=y*scale,w=rx*scale+5,h=ry*scale+3.5
    nav.block(u-w,v-h,u+w,v+h,(a,b)=>((a-u)/w)**2+((b-v)/h)**2<=1)
  }
  // Width and depth radii, then the distance from the lower edge to the
  // contact centre. The lions occupy the depth of their whole plinth.
  const bases={
    central:[36,23,25],
  }
  function raise(x,y,w,h,side=1){
    const [rx,ry,back]=bases[key]
    foot(x,y-back,rx,ry)
    uprights.push({key:'upright',x:x*scale,y:y*scale,w:w*scale,h:h*scale,
      flip:side<0,root:x*scale,radius:rx*scale})
  }
  function wall(x,y,u,v){
    nav.block(x*scale-4,y*scale-3,u*scale+4,v*scale+3)
  }
  // Sweep a boot-sized ellipse along the actual edge, including the ends
  // of oblique walls. Project only the visible height into the foreground.
  function barrier(points,rise=0,radius=4){
    const w=radius+4.6/scale,h=radius*.68+3.8/scale
    for(let i=1;i<points.length;i++){
      const [x,y]=points[i-1],[u,v]=points[i]
      const dx=u-x,dy=v-y
      const len=(dx/w)**2+(dy/h)**2
      nav.block((Math.min(x,u)-w)*scale,(Math.min(y,v)-h)*scale,
        (Math.max(x,u)+w)*scale,(Math.max(y,v)+h)*scale,(a,b)=>{
          const q=a/scale-x,t=b/scale-y
          const f=Math.max(0,Math.min(1,(q*dx/(w*w)+t*dy/(h*h))/len))
          return ((q-dx*f)/w)**2+((t-dy*f)/h)**2<=1
        })
      if(rise){
        const front=Math.max(y,v)+radius*.5
        const edge=radius*dy/Math.hypot(dx,dy)*(dx<0?-1:1)
        cover(front,x-edge,y+2,u-edge,v+2,u+edge,v-rise,x+edge,y-rise)
      }
    }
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
  draw({foot,wall,cover,beam,post,light,lamp,raise,barrier})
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

function frostfang({wall,foot,cover,post,barrier}){
  // The painter specifies the top course. The foot line is below it.
  const course=(points,fall)=>points.map(([x,y])=>[x,y+fall])
  for(const line of plaza)barrier(course(line,4),8,6.5)
  for(const line of highCourt){
    barrier(course(line,3),7,7)
    barrier(course(line,15),20,9)
  }
  for(const bank of [north,south])for(const line of bank){
    barrier(course(line,bank===south?4:0),bank===south?9:5,6)
    for(const [x,y,lantern] of line){
      if(!lantern)continue
      foot(x,y,10,6)
      cover(y+6,x-11,y+6,x-10,y-9,x-13,y-13,x-4,y-21,x,y-25,
        x+4,y-21,x+13,y-13,x+10,y-9,x+11,y+6)
    }
    // Bound the water all the way to the navigation strip between banks.
    for(let i=1;i<line.length;i++){
      const [x,y]=line[i-1],[u,v]=line[i]
      for(let a=x;a<u;a+=4){
        const b=Math.min(a+4,u),rim=y+(v-y)*((a+b)/2-x)/(u-x)
        if(bank===north&&rim<531)wall(a,rim,b,531)
        if(bank===south&&rim>661)wall(a,661,b,rim)
      }
    }
  }
  bridges({foot,wall,cover})
  for(const sign of [-1,1]){
    const x=760.5+56*sign
    foot(x,294,9,7)
    cover(302,x-8,302,x-9,283,x,274,x+9,283,x+8,302)
    barrier([[x,298],[760.5+60*sign,313],[760.5+69*sign,333]],7,6)
  }
  post(114,936,122)
  cover(932,119,831,138,837,143,896,129,888)
  post(1398,947,111)
  cover(942,1396,850,1372,861,1348,910,1363,911,1385,894)
}

function central({foot,wall,cover,beam,post,lamp,raise,barrier}){
  for(const mirror of [false,true]){
    const x=u=>mirror?1402-u:u
    const side=(front,...points)=>cover(front,...points.map((v,i)=>i%2?v:x(v)))
    // Keep the lane behind the standards. Stone cheeks narrow towards
    // the upper landing and meet the outside of each lamp plinth.
    side(476,119,436,533,436,533,475,119,475)
    for(const u of [196,295,396,495])lamp(x(u),473,61,8)
    side(476,510,437,537,437,537,475,510,475)
    side(476,514,388,539,390,539,451,526,446,514,451)
    post(x(527),475,119,3,8)
    beam(475,x(505),380,x(550),386,2.5)
    side(476,536,436,563,421,597,411,594,421,570,434,537,468)
    barrier([[x(531),469],[x(547),451],[x(571),430],[x(593),415],[x(597),409]],0,8)
    lamp(x(548),435,38,5)
    post(x(93),443,155,4,6)
    side(442,98,320,124,320,124,395,111,390,98,395)
    // The broad foot of the guardian touches the rear rim of the bowl.
    // There is still an east-west public lane behind both guardians.
    raise(x(527),729,94,131,mirror?-1:1)
    wall(x(mirror?569:485),685,x(mirror?485:569),729)
    foot(x(525),758,50,31)
    foot(x(464),731,12,9)
    wall(x(mirror?493:452),719,x(mirror?452:493),780)
  }
}

function grove({foot,cover,barrier,light}){
  for(const run of timberRuns){
    const {x,from,to,rail}=run
    const broad=rail>30
    for(const sign of [-1,1]){
      const u=x+rail*sign
      const back=from+(broad?5:-1),front=to+(broad?-1:3)
      barrier([[u,back],[u,front]],0,3.25)
      cover(front+2,u-3,back-4,u+3,back-4,u+3,front+2,u-3,front+2)
      for(const y of [back,front]){
        foot(u,y,6,4.5)
        const top=y-(broad?15:14)
        cover(y+4,u-6,y+4,u-6,y-4,u-4,y-5,u-4,top+1,u,top,
          u+4,top+1,u+4,y-5,u+6,y-4,u+6,y+4)
      }
    }
  }
  // The stone beds continue along the creek, right up to the footings.
  for(const [l,r] of [[126,174],[222,672],[748,1208],[1260,1360]]){
    const xs=[l,...creek.map(p=>p[0]).filter(x=>x>l&&x<r),r]
    for(const sign of [-1,1])barrier(xs.map(x=>{
      const [v,half]=banks(creek,x)
      return [x,v+sign*(half-3)]
    }),5,3.6)
  }
  // A narrow flagstone landing enters the shrine between the roots.
  barrier([[323,239],[354,282],[418,309],[473,318]],9,7)
  barrier([[549,318],[596,311],[633,297],[676,263]],9,7)
  // The outer boughs extend beyond the shrine's stone ring.
  cover(236,248,151,255,123,316,108,381,105,422,142,390,154,364,174,342,166,307,171)
  cover(248,550,126,683,97,751,136,752,157,716,148,698,190,659,170,633,171,599,151,563,158)
  for(const [x,y] of [[338,177],[376,185],[607,158],[641,191]])light(240,x,y,10,19)
}

function moonshadow({foot,cover,post,beam,light,lamp,barrier}){
  // End the swept wall at each lamp court. In particular do not run a
  // collider down a complete quay and then try to punch holes through it.
  for(const side of [1,2])for(let i=1;i<quays.length;i++){
    const a=quays[i-1],b=quays[i]
    if(crossings.some(span=>a[0]===span.y-span.half))continue
    barrier([[a[side],a[0]],[b[side],b[0]]],8,4.5)
  }
  for(const span of crossings){
    const {x,y,r,half,rail,base:w,lights}=span
    const d=r-11
    const points=[]
    for(let i=-12;i<=12;i++){
      const u=x+d*i/12
      points.push([u,deckY(span,u)])
    }
    for(const side of [-1,1]){
      barrier(points.map(([u,v])=>[u,v+half*side]),0,5.25)
      for(const end of [-1,1]){
        const u=x+end*r,v=y+side*half
        // Follow the plinth, the narrower window and the flared roof.
        const [cap,eave,sill]=lights[side<0?0:1]
        const roof=v-eave,step=v-sill
        foot(u,v-3,w,6)
        cover(v+3,u-w,v+3,u-w,step+2,u-w*.7,step,u-w*.7,roof,
          u-w*1.1,roof,u-w*1.1,roof-2,u-3,roof-6,u-2,v-cap+1,u,v-cap,
          u+2,v-cap+1,u+3,roof-6,u+w*1.1,roof-2,u+w*1.1,roof,
          u+w*.7,roof,u+w*.7,step,u+w,step+2,u+w,v+3)
      }
    }
    // A thin handrail and sill, with gaps between the uprights. Cover
    // only the parts that actually obscure a boot, sleeve or hem.
    for(let i=1;i<points.length;i++){
      const [a,l]=points[i-1],[b,n]=points[i]
      const front=Math.max(l,n)+half+3
      const low=l+half,high=n+half
      beam(front,a,low-2,b,high-2,3.1)
      beam(front,a,low-rail,b,high-rail,1.7)
      if(i%4===0)beam(front,b,high-2,b,high-rail,1.7)
    }
    light(y+half,x,y+half-span.rise-rail*.6,10,10)
  }
  for(const [x,y] of [[667,129],[775,292],[929,409],[619,317],[699,677],[808,903],[1001,903]])
    lamp(x,y,33,6)
  for(const [x,y] of [[527,162],[604,395],[587,468],[924,490],[883,671],[774,731]])post(x,y,18,4)
  post(800,312,74,3.5)
  post(903,369,84,3)
  beam(369,792,241,911,294,3)
  for(const [x,y,h] of [[809,251,66],[834,262,69],[861,274,68],[876,281,68]])
    cover(y+h+16,x,y,x+14,y+6,x+14,y+h+7,x,y+h)
  post(965,710,87,3.4,7)
  beam(701,931,627,974,636,2.5)
  beam(701,941,630,941,647,1)
  light(701,941,659,16,31)
}

function stormveil({foot,wall,cover,post,beam,lamp,barrier}){
  // Solid coping flanks each flight up the basalt terraces.
  for(const run of [
    [[699,250],[664,349]],[[784,250],[750,350]],
    [[1234,253],[1197,350]],[[1316,258],[1291,354]],
    [[770,592],[744,697]],[[930,592],[960,697]]
  ])barrier(run,11,6)
  // Rope runs are traced at shoe level. For the side facing us, the
  // third value is the top of the rope, leaving air below each loop.
  function rigging(run,near=true){
    barrier(run,0,2.2)
    if(!near)return
    for(let i=1;i<run.length;i++){
      const [x,y,t]=run[i-1],[u,v,b]=run[i]
      const front=Math.max(y,v)+2
      const mx=(x+u)/2,my=(t+b)/2+1.1
      beam(front,x,t,mx,my,.9)
      beam(front,mx,my,u,b,.9)
      beam(front,x,y,u,v,1.65)
      beam(y+2,x,y+2,x,t-1,1.8)
      if(i===run.length-1)beam(v+2,u,v+2,u,b-1,1.8)
    }
  }
  rigging([[285,290],[320,286],[356,278],[383,268],[405,257],[415,247]],false)
  rigging([[290,321,307],[330,314,304],[368,305,292],[402,293,282],[433,278,267],[457,267,252]])
  rigging([[299,454],[344,453],[388,453],[434,452]],false)
  rigging([[287,480,472],[343,481,474],[388,481,474],[435,480,472]])
  // The landing remains open to the crane deck between these posts.
  rigging([[213,521,505],[225,552,529],[243,579,552],[265,610,584],[292,657,616]])
  rigging([[260,514,499],[280,552,529],[306,593,568],[331,628,603],[350,651,626]])
  post(213,523,32,4,5)
  post(260,515,35,4,5)
  cover(549,208,546,208,496,214,491,219,495,219,544,214,548)
  post(275,296,64,4,6)
  post(415,247,27,4,6)
  post(457,267,29,4,6)
  post(292,657,45,4,5)
  post(350,651,30,4,5)
  // These lanterns and rails are built into the masonry of the coastal
  // painting. No second wooden mast is laid over a sandstone socket.
  for(const [x,y,h] of [[403,233,48],[465,265,65],[290,332,49],[262,292,51],[599,267,34],[989,278,38],[1487,240,36],
    [298,450,54],[434,451,39],[440,372,42],[591,590,35],[732,598,41],
    [968,599,41],[1183,594,42],[1381,551,38],[195,552,33],[202,639,33],
    [116,472,29],[110,727,43],[1492,745,37],[695,972,57],[989,971,57]])
    lamp(x,y,h,6)
  for(const rim of [
    [[465,261],[521,266],[600,269],[665,262],[695,252]],
    [[805,252],[905,269],[996,278],[1101,270],[1176,266],[1221,253]],
    [[1334,256],[1427,265],[1487,240]],
    [[436,372],[456,354],[499,339],[550,319]],
    [[429,517],[463,534],[518,559],[590,583],[660,593],[768,594]],
    [[931,594],[997,598],[1087,592],[1184,586],[1253,579],[1315,561],[1381,547],[1428,526]],
    [[290,331],[322,355],[290,392],[298,450]],
    [[287,480],[260,514]],[[213,522],[213,546],[174,562]],
    [[135,771],[186,801],[296,841],[480,875],[670,860],[705,853]],
    [[972,855],[1034,867],[1185,869],[1293,835],[1372,823],[1455,782]],
    [[703,845],[695,951],[681,993]],[[977,845],[986,951],[1001,990]]
  ])barrier(rim,11,4.5)
  for(const [x,y] of [
    [692,250],[806,250],[1221,252],[1334,257],[425,516],[662,351],
    [752,354],[1196,351],[1291,359],[746,700],[959,700],[481,874],
    [710,850],[971,852],[1186,868]
  ])lamp(x,y,y>=800?56:40,y>=800?10:7)
  post(287,480,14,4,5)
  for(const [x,y] of [[234,293],[290,392],[322,369],
    [525,270],[675,253],[823,257],[909,269],[1092,272],[1174,264],[1351,267],[1429,262],
    [463,531],[517,561],[665,593],[992,601],[1087,593],[1254,583],[1315,564],[1426,525]])
    post(x,y,24,4,5)
  // Each pennant hangs at a different angle. The low western cloth
  // sags below the stair. Its raised corner meets the last rail post.
  post(460,106,119,4,8)
  cover(106,464,0,530,0,518,17,501,40,480,58,464,67)
  post(839,109,119,4,8)
  cover(109,843,11,856,13,872,11,891,3,885,24,876,43,866,58,855,71,843,79)
  post(1429,126,116,4,8)
  cover(126,1433,26,1445,28,1455,26,1470,20,1482,16,1474,40,1462,64,1451,81,1433,96)
  post(230,781,181,4,8)
  cover(781,234,618,244,620,259,620,279,617,288,615,294,616,288,622,
    285,637,278,654,267,671,251,687,234,700)
  post(1427,716,145,4,8)
  cover(716,1431,590,1443,591,1458,588,1469,582,1477,576,1474,599,
    1470,618,1460,636,1446,651,1431,663)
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
  // One mast carries the glass above the path to the fish stall. Only
  // the shoe on the quay stops feet. The lantern has no second base.
  post(320,731,66,3,6)
  cover(731,314,684,311,681,311,665,308,665,314,661,317,656,
    321,661,326,665,323,665,323,681,320,684)
  foot(290,745,12,8)
  cover(753,275,747,277,728,289,724,301,728,301,749,289,754)
  wall(326,699,398,714)
  beam(712,329,654,396,665,2.3)
  for(const x of [329,355,388])beam(712,x,657,x+4,710,2.1)
  cover(709,337,660,386,668,382,700,368,693,346,701)
  wall(1354,685,1414,705)
  cover(708,1354,701,1354,682,1377,676,1389,692,1402,685,1416,703,1392,710)
}

function sunscar({foot,wall,cover,beam,post,light,lamp,barrier}){
  // Inner portal, lamp-lit shop thresholds and market arch.
  cover(984,544,977,544,905,571,874,571,837,601,816,606,807,615,807,644,837,644,872,685,872,685,977)
  cover(984,781,978,781,872,818,872,818,835,848,809,856,809,888,836,888,884,907,902,907,978)
  wall(563,862,641,970)
  wall(820,863,895,970)
  for(const [x,y,h] of [[251,858,65],[416,837,52],[602,799,50],[880,802,49],[688,546,59],
    [668,581,51],[904,583,58],[693,491,28],[876,546,58],[707,454,48],[837,454,48],
    [432,539,63],[857,508,36],[661,701,50],[892,796,39]])lamp(x,y,h,8)
  // Landing curbs touch the lantern plinths. The route up the Exchange
  // staircase is inset from both walls, including the flared bottoms.
  barrier([[251,853],[248,824],[242,814]],0,3)
  barrier([[412,830],[397,810],[390,796]],0,4)
  barrier([[699,455],[691,487],[701,518],[683,546],[668,567]],0,3)
  barrier([[842,455],[851,482],[844,510],[867,545],[902,574]],0,3)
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
  // Close the actual rim, including the recesses between the sandstone
  // points. The island inside this loop is removed by nav.connect.
  const rim=[[710,587],[733,578],[732,564],[758,565],[778,558],[800,565],[829,565],
    [826,580],[848,589],[848,601],[830,612],[833,631],[802,630],[778,646],
    [754,629],[722,629],[728,610],[710,599],[710,587]]
  // The points above follow the outside face. Boot clearance is added by barrier.
  barrier(rim,0,2.5)
  cover(647,...rim.slice(0,4).flat(),765,555,769,550,774,548,778,534,
    782,548,790,551,795,563,...rim.slice(6,-1).flat())
  // Solid balustrade shoes, open ironwork and the two curved stair walls
  // follow the same elevated terrace. Leave the middle threshold open.
  const left=[[618,317],[650,326],[698,330],[729,333]]
  const cheek=[[729,333],[731,362],[731,387],[727,411],[718,436],[706,453]]
  for(const line of [left,cheek]){
    barrier(line,0,3)
    barrier(line.map(([x,y])=>[1540-x,y]),0,3)
  }
  for(const sign of [-1,1]){
    const side=(...points)=>cover(456,...points.map((v,i)=>i%2?v:770+sign*v))
    side(32,336,37,336,36,385,41,407,47,425,61,445,67,451,63,430,51,411,44,386,41,348)
  }
  for(const [x,y] of [...left,...left.map(([x,y])=>[1540-x,y])]){
    foot(x,y,5,3)
    cover(y,x-6,y,x-5,y-25,x-6,y-32,x,y-43,x+5,y-32,x+4,y-21,x+6,y)
  }
  for(const [x,y,u,v] of [[619,300,650,309],[650,309,698,312],[698,312,729,313],
    [811,313,842,312],[842,312,890,309],[890,309,921,300]]){
    beam(337,x,y,u,v,2)
    beam(337,x,y+15,u,v+15,2.3)
    for(let a=x+6;a<u-2;a+=6){
      const b=y+(v-y)*(a-x)/(u-x)
      beam(336,a,b,a,b+15,1.1)
    }
  }
}
