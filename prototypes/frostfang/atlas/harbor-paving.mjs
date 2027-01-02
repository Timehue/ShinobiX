import {pavement,smooth} from './pavement.mjs'
import {banks} from './layout.js'
import {flights,anchors} from './stormveil.js'

const shade=[16,12,26]
const light=[255,162,59]

// The stone piers and their lamps are already built into the sea wall.
// Renew the treads between them and leave the original fittings intact.
export async function harborPaving(here,path,layout,fixtures){
  const {area,material,mix,pool,uv,webp}=await pavement(here,path,1.75)
  const stone=await material('harborStair')
  // Both jetties, the descending dock stair, the gap through the top
  // parapet and the decks were painted as one continuous inlet. Feather
  // into the original water, slate and planks away from the structures.
  const cove=await material('harborCove')
  area(157,123,529,721,(i,x,y)=>{
    const weight=smooth(Math.min((x-157)/29,(529-x)/35,(y-123)/54,(721-y)/26))
    uv(i,cove,(x-157)/372,(y-123)/598,weight,.96)
  })
  for(const {lane,top,bottom,pier,high} of flights){
    if(pier)continue
    const [sx]=banks(lane,top),[ex]=banks(lane,bottom)
    const width=high?50:102
    pool(ex,bottom+2,1.4*width,8,shade,.54)
    // Open the top course gradually into the paving. Keep the lower
    // lanterns in front of the steps with their original mason's joints.
    const lamps=!high?[[745,700],[958,700]]:ex<900?[[662,351],[752,354]]:[[1196,351],[1291,359]]
    area(ex-width,top-1,sx+width,bottom+2,(i,x,y)=>{
      const [center,r]=banks(lane,y)
      const t=(y-top)/(bottom-top)
      const d=(x-center)/(r+6)
      let weight=smooth((1.04-Math.abs(d))/.08)*smooth(t*6)*smooth((1-t)*17)
      if(!weight)return
      for(const [u,v] of lamps){
        const dist=Math.hypot((x-u)/9,(y-v+25)/16)
        weight*=smooth((dist-.9)*3.4)
      }
      uv(i,stone,.5+d*(.2+.135*t),.175+t*.81,weight*.94,.99)
      mix(i,32,52,76,weight*.06)
    })
  }
  for(const [x,y] of anchors){
    pool(x,y-1,21,6,shade,.79)
    pool(x-2,y+3,22,11,[53,110,163],.2)
  }
  // Seal the sill to the two long runners on the sea-facing causeway.
  for(const x of [749,931]){
    pool(x,963,64,15,shade,.88)
    pool(x,979,28,26,light,.24)
  }
  return webp(86,layout,fixtures)
}
