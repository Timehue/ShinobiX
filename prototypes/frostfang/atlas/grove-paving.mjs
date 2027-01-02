import {pavement,repeat,smooth} from './pavement.mjs'
import {banks} from './layout.js'
import {timberRuns,creek} from './ashen-leaf.js'

const approaches=[
  {name:'appleRun',width:199,top:.378,bottom:.648,light:1.01,
    north:[[198,429],[198,398],[193,375],[176,358],[144,347]],
    south:[[198,473],[198,510],[203,531],[214,546],[235,559],[253,575],[253,595]]},
  {name:'rootRun',width:238,top:.339,bottom:.683,light:.95,
    north:[[710,481],[710,418],[670,384],[605,364],[531,348]],
    south:[[710,544],[710,570],[697,578],[612,599],[580,643],[605,683],[704,716],[768,780],[759,837],[747,901],[757,954],[758,1039]]},
  {name:'millRun',width:216,top:.378,bottom:.648,light:.98,
    north:[[1234,487],[1234,462],[1220,438],[1192,434],[1137,414]],
    south:[[1234,533],[1234,580],[1237,606],[1257,619],[1291,640]]}
]
const shadow=[35,26,15]

// Subdivide the approach corners. Use distance traced around the bend for
// the edging bricks, leaving the paving itself in fixed ground coordinates.
function curve(points){
  for(let i=0;i<2;i++){
    const bent=[points[0]]
    for(let n=1;n<points.length;n++){
      const [x,y]=points[n-1],[u,v]=points[n]
      bent.push([.75*x+.25*u,.75*y+.25*v],[.25*x+.75*u,.25*y+.75*v])
    }
    bent.push(points.at(-1))
    points=bent
  }
  return points
}

export async function grovePaving(here,path,layout,fixtures){
  const scale=1.66
  const {area,uv,pool,material,webp,ribbon,mix}=await pavement(here,path,scale)
  const stone=await material('orchardPath')

  function lawn(i,x,y,a){
    const u=.219-Math.abs(repeat(x*.0062+y*.0009,.39)-.195)
    const v=repeat(y+x*.21,162)/162
    uv(i,stone,u,v,a,.93)
    mix(i,111,110,48,a*.19)
  }
  function shoulder(points,r){
    ribbon(points,r+12,(i,x,y,t,d,length)=>{
      const weight=smooth((r+12-Math.abs(d))/13)*smooth(Math.min(t,length-t)/15)
      lawn(i,x,y,weight)
    })
  }
  // Where lanes meet, keep whichever stone is furthest from an edge.
  // This allows the edging to turn the corner without an extra line
  // across the junction. The temporary buffer never ships with the map.
  const inset=new Uint8Array(Math.ceil(layout.width/layout.scale*scale)*Math.ceil(layout.height/layout.scale*scale))
  function road(points,width,finish=width,fade=24,avenue=false){
    const radius=Math.max(width,finish)
    ribbon(curve(points),radius+9,(i,x,y,t,v,length)=>{
      let r=width+(finish-width)*smooth(t/length)
      if(avenue){
        r=30+10*smooth((y-567)/88)+19*smooth((y-706)/75)
        if(y>841)r=Math.min(r,59-17*smooth((y-841)/55))
      }
      const d=Math.abs(v)
      const weight=smooth((length-t)/fade)*smooth(t/15)
      if(!weight||d>r+9)return
      const n=i/3
      const depth=(r+10-d)*weight
      if(depth<inset[n])return
      inset[n]=depth
      const a=weight*smooth((r+7-d)/9)
      const tint=1.02+.057*Math.cos(x*.073+y*.054)+.019*Math.cos(t*.184)
      if(d<r-3.8){
        const u=.285+repeat(x+1.4*Math.sin(y*.17)+3.8*Math.cos(y*.039)+3*Math.sin(x*.024),64)/151
        uv(i,stone,u,repeat(y+Math.sin(x*.036)*2.1,171)/171,a,tint)
      }else{
        uv(i,stone,.25+(r-d)/113,repeat(t,134)/134,a,tint)
      }
    })
  }

  // The new runs take a few more paces to turn, through former turf.
  // Rejoin the old stonework beyond the four beds, at the next junction.
  shoulder([[140,347],[212,377],[221,413],[202,444]],22)
  shoulder([[184,463],[145,504],[155,539],[231,559]],24)
  shoulder([[633,371],[741,417],[754,465],[732,495]],46)
  shoulder([[704,535],[675,565],[588,585],[554,647],[592,675],[681,707]],54)
  shoulder([[1172,423],[1198,456],[1196,501]],25)
  shoulder([[1251,522],[1298,558],[1306,587],[1257,617]],26)

  shoulder([[576,663],[638,695],[714,746],[760,805],[756,853],[745,893]],66)
  shoulder([[1177,452],[1134,427],[1070,396],[1026,388],[934,395],[847,413],[792,462],[734,477]],15)
  shoulder([[787,776],[843,739],[925,717],[1021,703],[1042,657],[1105,626],[1195,619],[1269,631]],13)
  shoulder([[1248,617],[1303,653],[1363,685],[1336,737],[1350,750]],13)
  shoulder([[310,311],[363,340],[341,364],[258,390],[222,413]],15)
  shoulder([[179,627],[246,596],[340,606],[466,639],[545,631]],15)

  // Side lanes meet the unbroken road across the square, with the same
  // stones running down to the market, clinic, tavern and gate.
  road([[182,413],[235,403],[277,381],[337,369],[373,344],[380,330]],12,9)
  road([[122,678],[163,631],[222,601],[256,596],[332,604],[451,638],[496,642],[584,633],[622,638]],13,12)
  road([[696,456],[764,457],[787,451],[837,414],[906,398],[991,392],[1068,392],[1123,423],[1212,438],[1233,466]],15,13)
  road([[1188,444],[1227,435],[1273,421],[1282,402],[1228,365],[1274,345],[1335,342]],12,9)
  road([[884,401],[930,396],[902,353],[937,334],[981,316],[987,274]],12,9)
  road([[1233,586],[1255,639],[1353,661],[1366,692],[1337,731],[1356,760]],14,10)
  road([[1270,621],[1190,615],[1117,620],[1047,641],[1047,694],[1001,714],[865,727],[782,778],[751,780]],12,16)
  road([[257,268],[303,309],[397,344],[459,348],[532,350],[601,361],[648,372],[701,405]],12,20)
  road([[509,300],[508,335],[505,351]],13,19,8)
  road([[602,362],[651,341],[709,308],[716,279],[693,236],[645,213]],14,11)
  for(const [i,{north,south}] of approaches.entries()){
    const r=[21,30,23][i]
    road(north,r,[10,23,14][i],16)
    road(south,r,[14,59,15][i],16,i===1)
  }
  for(const [index,{x,rail,from,to}] of timberRuns.entries()){
    const {name,width,top,bottom,light}=approaches[index]
    const height=(to-from)/(bottom-top)
    const origin=from-top*height
    const [water]=banks(creek,x)
    const plate=await material(name)
    area(x-width/2,from-45,x+width/2,to+46,(i,u,v)=>{
      const [bank]=banks(creek,u)
      const offset=.58*smooth((Math.abs(u-x)-rail-8)/46)
      const depth=v-(bank-water)*offset
      const d=.497+(u-x)/width
      const t=(depth-origin)/height
      const lip=smooth((Math.abs(u-x)-rail-3)/23)
      const weight=smooth(Math.min(depth-from+23+lip*20,to+21+lip*20-depth)/12)
      const edge=smooth(Math.min(d,1-d)*5.65)
      uv(i,plate,d,t,weight*edge,light)
    })
    for(const dir of [-1,1]){
      pool(x+rail*dir,from+3,13,5,shadow,.38)
      pool(x+rail*dir,to+4,14,5,shadow,.51)
    }
  }
  // Follow the final paving up to the entrance, keeping the two timber
  // retaining posts in front of the stone sill.
  for(const [x,y] of [[662,910],[841,907],[722,976],[795,977]])pool(x,y,33,21,shadow,.24)
  // Seat the timber gate against the existing boundary fence.
  for(const x of [697,819]){
    pool(x,987,61,18,shadow,.92)
    pool(x,997,37,9,shadow,.53)
  }
  return webp(85,layout,fixtures)
}
