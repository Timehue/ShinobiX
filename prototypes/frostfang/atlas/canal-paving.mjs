import {pavement,smooth} from './pavement.mjs'
import {crossings} from './moonshadow.js'

// Fit the quay, paving, four recesses and lacquer deck as a single
// painting. The darker band of water continues beneath the same rails.
const inlets=[
  ['silkRun',407,82,499,276],
  ['moonMooring',513,435,516,285],
  ['dyeRun',659,663,520,280]
]

export async function canalPaving(here,path,layout,fixtures){
  const {material,area,pool,uv,webp}=await pavement(here,path,1.69)
  for(const [index,[key,left,top,w,h]] of inlets.entries()){
    const inlet=await material(key)
    area(left,top,left+w,top+h,(i,x,y)=>{
      const u=(x-left)/w,v=(y-top)/h
      const edge=smooth(Math.min(u,1-u)*6.5)
      let bank=smooth(Math.min(v,1-v)*6)
      // Blend in the water and bare stone only. Retain one outline for
      // the silk rack, the lantern by the lock, and the mooring rope.
      if(index===0){
        const weir=smooth((150-y)/16)*smooth((x-640)/19)*smooth((717-x)/18)
        const rack=smooth((x-781)/10)*smooth((y-227)/14)
        bank*=1-Math.max(weir,rack)
      }
      if(index===1)bank=Math.max(bank,smooth((y-639)/17)*smooth((718-y)/6))
      if(index===2)bank*=smooth((y-700)/25)
      uv(i,inlet,u,v,edge*bank,.94)
    })
    const {x,y,r,half}=crossings[index]
    for(const side of [-1,1])for(const bank of [-1,1]){
      const u=x+side*r,v=y+bank*half
      pool(u,v+3,21,7,[22,13,32],.47)
      pool(u+side*4,v-bank*11,15,18,[255,150,83],.19)
    }
  }
  for(const x of [382,534])pool(x,994,58,13,[14,11,28],.91)
  return webp(86,layout,fixtures)
}
