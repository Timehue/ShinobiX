// The walking client requests a single town manifest. Shared actors and
// paintings are content addressed so moving through doors reuses the cache.
import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {join,relative,resolve} from 'node:path'
import sharp from 'sharp'
import {streetArt} from '../../prototypes/frostfang/atlas/street-art.mjs'
import {streetPlans} from '../../prototypes/frostfang/atlas/routes.mjs'
import {places} from '../../prototypes/frostfang/atlas/places.js'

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
  const {crests,towns,cast,banks,castLists}=await streetArt({demo,here,pub,bitmap,sharp})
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
    const {town,floors}=streetPlans(key,layout)
    result[key]=publish(JSON.stringify({images,crest:crests[key],banks,pack,town,floors}),'json')
  }
  return result
}
