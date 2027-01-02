import {pavement,repeat,smooth} from './pavement.mjs'

// The central seal and both approaches use the same axis. Sample from the
// centre out so the inlay meets at the foot of each step and each pier.
export async function royalPaving(here,file,layout,fixtures){
  // Leave room for the full tower and both rows of halls in a wide
  // street view. The gold facades keep their own full-size textures.
  const {area,material,uv,pool,webp,ribbon,mix}=await pavement(here,file,1.6)
  const [rise,seal,wall]=await Promise.all(['sunStair','sunSeal','sunWall'].map(k=>material(k)))
  const shade=[62,30,30]
  const light=[249,185,95]
  // Lay out the terrace from the central landing. Beyond the last bay
  // repeat a complete panel between two finials, never half a pillar.
  area(114,328,1288,550,(i,x,y)=>{
    const d=Math.abs(x-701)
    let u=1057-d*2.61
    if(u<103)u=103+repeat(u-103,259)
    const top=d<204?329:d<227?391:394
    const lower=d<188?550:503
    const a=smooth((y-top)/17)*smooth((lower-y)/18)*smooth((587-d)/22)
    uv(i,rise,u/2054,(y-279)/286,a)
  })
  // Replace the old painted statues and water. The raised lions, the
  // stationary lantern sockets and the animated bowls have separate bases.
  area(364,515,1038,850,(i,x,y)=>{
    const d=Math.abs(x-701)
    const a=smooth((337-d)/47)*smooth((y-515)/16)*smooth((834-y)/22)
    uv(i,seal,(875+(x-701)*2.53)/1764,(y-508)/353,a)
  })
  // Turrets rise out of the same blocks as the wall. Leave the avenue
  // clear between them for the separately projected phoenix gate.
  area(296,972,1106,1122,(i,x,y)=>{
    const d=Math.abs(x-701)
    const a=smooth((405-d)/54)*smooth((y-972)/9)
    // Above the wall, extend the marble under each watchtower. Its
    // projecting tier and the stone sill move together in the street.
    const empty=y<1021&&d>105&&d<206
    const u=empty?230+d:978+(x-701)*2.408
    uv(i,wall,u/1955,(y-788)/334,a)
  })
  for(const sign of [-1,1]){
    const x=d=>701+sign*d
    // A continuous ochre and gilt course joins the square foot of the
    // guardian, lantern socket and bronze lip of the round lotus pool.
    const coping=[[127,696],[217,696],[217,716],[243,716],[250,723],[250,752],
      [266,760],[266,785],[258,791],[212,791],[199,796],[158,796],[142,790],
      [130,779],[126,764],[127,696]]
    ribbon(coping.map(([d,y])=>[x(d),y]),8,(i,u,v,t,side)=>{
      const d=side*sign
      mix(i,83,48,33,.22*smooth((8-Math.abs(d+2))/5))
      mix(i,157,95,57,.83*smooth((3.4-Math.abs(d))/1.2))
      mix(i,247,186,74,.89*smooth((2.5-Math.abs(d-.1))/1.2))
      mix(i,255,233,168,.91*smooth(1.3-Math.abs(d+1)))
    },1.32)
    pool(x(174),730,75,20,shade,.67)
    pool(x(176),782,92,31,shade,.53)
    pool(x(176),789,62,9,shade,.54)
    pool(x(176),762,78,31,light,.19)
    pool(x(237),735,17,6,shade,.71)
    pool(x(237),731,23,12,light,.23)
    pool(x(111),406,18,7,shade,.58)
    pool(x(73),1094,84,42,shade,.61)
    pool(x(117),987,59,35,shade,.43)
    pool(x(150),1007,68,39,shade,.31)
  }
  pool(701,1078,121,64,shade,.56)
  return webp(88,layout,fixtures)
}
