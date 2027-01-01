// The walking client requests a single town manifest. Shared actors and
// paintings are content addressed so moving through doors reuses the cache.
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {join,relative,resolve} from 'node:path'
import sharp from 'sharp'
import {streetArt} from '../../prototypes/frostfang/atlas/street-art.mjs'
import {streetPlans} from '../../prototypes/frostfang/atlas/routes.mjs'
import {places} from '../../prototypes/frostfang/atlas/places.js'
import {festival} from '../../prototypes/frostfang/atlas/sunscar-grounds.js'
import {navigation} from '../../prototypes/frostfang/path.js'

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

async function buildArt(publish,demo,here,pub){
  const cache=new Map()
  async function bitmap(path,width=0){
    // Use the same player and resident URLs as sector travel. Do not ship
    // another copy of either atlas or compete for the device image cache.
    const publicPath=relative(pub,path).replaceAll('\\','/')
    if(!width&&/^(world-figures|sector-starters)\//.test(publicPath))return '/'+publicPath
    const id=path+':'+width
    if(!cache.has(id)){
      const bytes=width?await sharp(path).resize({width,withoutEnlargement:true}).webp({quality:89}).toBuffer():
        path.endsWith('.avif')?await sharp(path).webp({quality:94}).toBuffer():await readFile(path)
      cache.set(id,publish(bytes))
    }
    return cache.get(id)
  }
  const selection=process.env.VILLAGE_IMMERSION?.trim().toLowerCase()||'1'
  const locations=new Set(selection.split(',').map(name=>name.trim()))
  const enabled=key=>selection==='1'||selection==='all'||locations.has(key)
  const {crests,towns,cast,banks,castLists}=await streetArt({demo,here,pub,bitmap,sharp,depth:enabled})
  cast.workshop=publish(Buffer.from(cast.workshop.split(',')[1],'base64'))
  const pets={frostfang:'standard-21',stormveil:'generic-ai-pet-guardhound','ashen-leaf':'standard-0',moonshadow:'standard-2',central:'standard-5'}
  const result={}
  for(const [key,layout] of Object.entries(places)){
    const images={...towns[key],player:cast.player,workshop:cast.workshop}
    for(const name of castLists[key])images[name]=cast[name]
    const rooms={}
    for(const {id} of layout.doors){
      // The residence goes straight to the existing idle screen.
      if(id!=='village-home')rooms[id]=await bitmap(join(here,'art/rooms',key,id+'.webp'))
    }
    const pack={maps:{[key]:rooms},art:{['pet-'+key]:await bitmap(join(pub,'pet-poses',pets[key]+'-idle.webp'),190)}}
    // A release can retain the original walk and collision strips for
    // every town with a single build switch. Menu routing is identical.
    const depth=enabled(key)
    const {town,floors}=streetPlans(key,layout,depth)
    if(depth){
      compactWalk(town)
      for(const floor of Object.values(floors))compactWalk(floor)
    }
    result[key]=publish(JSON.stringify({images,crest:crests[key],banks,pack,town,floors}),'json')
  }
  // The festival is an open-air stop with its own walking grid. It reuses
  // the sector actors, carved sign frames and player rig. No room art or
  // race models need to be fetched by the regular villages.
  const fair=join(here,'art/sunscar')
  const images={player:cast.player,terrain:await bitmap(join(fair,'grounds.webp')),
    plate:towns.central.plate,regal:towns.central.regal}
  for(const [name,,,,,path] of festival.locals){
    const folder=join(pub,'world-figures/painted')
    images[name]=await bitmap(join(folder,'idle',name+'.webp'))
    if(path)images[name+'-walk']=await bitmap(join(folder,'motion-1x',name+'.webp'))
  }
  for(const [id,name] of [['rare-24','rook'],['legendary-7','ribbon'],['standard-0','saffron']]){
    images[id]=await bitmap(join(fair,name+'.webp'))
  }
  const nav=navigation([],festival)
  nav.connect(festival.spawn)
  const town=nav.pack()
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
