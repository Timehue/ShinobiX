// The walking client requests a single town manifest. Shared actors and
// paintings are content addressed so moving through doors reuses the cache.
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {join,relative,resolve} from 'node:path'
import sharp from 'sharp'
import {roomWorker,streetArt} from '../../prototypes/frostfang/atlas/street-art.mjs'
import {festivalPlan,streetPlans} from '../../prototypes/frostfang/atlas/routes.mjs'
import {places} from '../../prototypes/frostfang/atlas/places.js'
import {pavement} from '../../prototypes/frostfang/atlas/pavement.mjs'
import {festivalPaving} from '../../prototypes/frostfang/atlas/festival-paving.mjs'
import {royalPaving} from '../../prototypes/frostfang/atlas/royal-paving.mjs'
import {canalPaving} from '../../prototypes/frostfang/atlas/canal-paving.mjs'
import {grovePaving} from '../../prototypes/frostfang/atlas/grove-paving.mjs'
import {harborPaving} from '../../prototypes/frostfang/atlas/harbor-paving.mjs'
import {winterPaving} from '../../prototypes/frostfang/atlas/winter-paving.mjs'
import {festival} from '../../prototypes/frostfang/atlas/sunscar-grounds.js'
import {versionPetArtUrl} from '../src/lib/pet-art-revision.ts'

const id='virtual:village-walk-art'
const dir='village-walk/'
export function villageWalkArt(root){
  const demo=resolve(root,'../prototypes/frostfang')
  const here=join(demo,'atlas'),pub=join(root,'public')
  const development=new Map()
  let serving=false,pending
  return {
    name:'village-walk-art',
    configureServer(server){
      serving=true
      server.middlewares.use('/'+dir.slice(0,-1),(req,res,next)=>{
        const name=req.url.split('?')[0].slice(1)
        const bytes=development.get(name)
        if(!bytes)return next()
        res.setHeader('Content-Type',name.endsWith('.json')?'application/json':'image/webp')
        res.end(bytes)
      })
    },
    resolveId(source){if(source===id)return '\0'+id},
    async load(source){
      if(source!=='\0'+id)return
      function publish(bytes,ext='webp'){
        const file=createHash('sha256').update(bytes).digest('hex').slice(0,20)+'.'+ext
        if(serving)development.set(file,bytes)
        else this.emitFile({type:'asset',fileName:dir+file,source:bytes})
        return '/'+dir+file
      }
      if(!pending&&!serving){
        this.emitFile({type:'asset',fileName:dir+'Cinzel-OFL.txt',source:await readFile(join(demo,'Cinzel-OFL.txt'))})
      }
      pending??=buildArt(publish.bind(this),demo,here,pub)
      return 'export default '+JSON.stringify(await pending)
    }
  }
}

// Each sprite has a small 1-bit alpha map for taps and line of sight.
// Keep the gate opening, the gaps under branches and empty roof corners.
// Use the original crop so repeated houses share just one mask per town.
async function silhouettes(items,images,sources){
  const masks={}
  for(const {key,crop,slot} of items){
    const id=slot??key
    if(masks[id])continue
    const art=sharp(sources.get(images[key]))
    if(crop){
      const [left,top,width,height]=crop
      art.extract({left,top,width,height})
    }
    const alpha=await art.resize(32,32,{fit:'fill'}).ensureAlpha().extractChannel('alpha').raw().toBuffer()
    const bytes=Buffer.alloc(128)
    for(let i=0;i<1024;i++)if(alpha[i]>=82)bytes[i>>3]|=1<<(i&7)
    masks[id]=bytes.toString('base64')
  }
  return masks
}

async function buildArt(publish,demo,here,pub){
  const cache=new Map(),sources=new Map()
  async function bitmap(path,width=0,street){
    // Use the same player and resident URLs as sector travel. Do not ship
    // another copy of either atlas or compete for the device image cache.
    const publicPath=relative(pub,path).replaceAll('\\','/')
    if(!width&&/^(world-figures|sector-starters)\//.test(publicPath))return '/'+publicPath
    const id=path+':'+width+':'+(street??'')
    if(!cache.has(id)){
      let bytes
      if(street){
        const map=places[street],{town}=plans[street]
        const paint={frostfang:winterPaving,stormveil:harborPaving,'ashen-leaf':grovePaving,moonshadow:canalPaving,central:royalPaving}[street]
        if(paint)bytes=await paint(here,path,map,town)
        else bytes=await (await pavement(here,path,1.5)).webp(86,map,town)
      }else if(width)bytes=await sharp(path).resize({width,withoutEnlargement:true}).webp({quality:89}).toBuffer()
      else if(path.endsWith('.avif'))bytes=await sharp(path).webp({quality:94}).toBuffer()
      else if(path.startsWith(join(here,'art/rooms'))){
        // Keep the original dimensions and the full-resolution masters.
        bytes=await sharp(path).webp({quality:91,effort:5,smartSubsample:true}).toBuffer()
      }else bytes=await readFile(path)
      const url=publish(bytes)
      cache.set(id,url)
      sources.set(url,path)
    }
    return cache.get(id)
  }
  const selection=process.env.VILLAGE_IMMERSION?.trim().toLowerCase()||'1'
  const locations=new Set(selection.split(',').map(name=>name.trim()))
  const enabled=key=>selection==='1'||selection==='all'||locations.has(key)
  const plans=Object.fromEntries(Object.entries(places).map(([key,layout])=>[key,streetPlans(key,layout,enabled(key))]))
  const {crests,towns,cast,banks,castLists}=await streetArt({demo,here,pub,bitmap,sharp,depth:enabled})
  cast.workshop=publish(Buffer.from(cast.workshop.split(',')[1],'base64'))
  const pets={frostfang:'standard-21',stormveil:'generic-ai-pet-guardhound','ashen-leaf':'standard-0',moonshadow:'standard-2',central:'standard-5'}
  const result={}
  for(const [key,layout] of Object.entries(places)){
    const images={...towns[key],player:cast.player,workshop:cast.workshop}
    for(const name of castLists[key])images[name]=cast[name]
    const rooms={},work={}
    for(const {id} of layout.doors){
      // The residence goes straight to the existing idle screen.
      if(id==='village-home')continue
      rooms[id]=await bitmap(join(here,'art/rooms',key,id+'.webp'))
      // Only the selected worker decodes on approach. The street smith
      // uses the same forge as the workshop, already in the street pack.
      const strip=roomWorker(key,id)
      if(strip)work[id]=await bitmap(join(here,'art/work',strip+'.webp'))
    }
    // The pack and the Arena already ship this pose. Share their versioned
    // URL so a visit can reuse the same image at its original resolution.
    const pose=versionPetArtUrl('/pet-poses/'+pets[key]+'-idle.webp')
    const pack={maps:{[key]:rooms},work,art:{['pet-'+key]:pose}}
    // A release can retain the original walk and collision strips for
    // every town with a single build switch. Menu routing is identical.
    const depth=enabled(key)
    const {town,floors}=plans[key]
    if(depth){
      town.masks=await silhouettes([...layout.scenery(),...town.uprights],images,sources)
      compactWalk(town)
      for(const floor of Object.values(floors))compactWalk(floor)
    }
    result[key]=publish(JSON.stringify({images,crest:crests[key],banks,pack,town,floors}),'json')
  }
  // The festival is an open-air stop with its own walking grid. It reuses
  // the sector actors, carved sign frames and player rig. No room art or
  // race models need to be fetched by the regular villages.
  const fair=join(here,'art/sunscar')
  const town=festivalPlan(festival)
  const terrain=publish(await festivalPaving(here,join(fair,'grounds.webp'),festival,town))
  const images={player:cast.player,terrain,
    plate:towns.central.plate,regal:towns.central.regal}
  for(const [name,,,,,path] of festival.locals){
    const folder=join(pub,'world-figures/painted')
    images[name]=await bitmap(join(folder,'idle',name+'.webp'))
    if(path)images[name+'-walk']=await bitmap(join(folder,'motion-1x',name+'.webp'))
  }
  for(const [id,name] of [['rare-24','rook'],['legendary-7','ribbon'],['standard-0','saffron']]){
    images[id]=await bitmap(join(fair,name+'.webp'))
  }
  compactWalk(town)
  const crest=await bitmap(join(pub,'../src/assets/festival/sunscar-festival-marker-v1.webp'))
  result.sunscar=publish(JSON.stringify({images,crest,banks,town}),'json')
  return result
}

// Run gaps and widths are mostly one-byte quantities. Packing these keeps
// every room in the one town manifest, even with curved collision edges.
function compactWalk(grid){
  const bytes=[]
  for(let n of grid.runs){
    while(n>=128){bytes.push(128|(n&127));n>>>=7}
    bytes.push(n)
  }
  grid.runs=Buffer.from(bytes).toString('base64')
}
