// Shared by the game and the standalone walkthrough. The game uses its own
// sector and service screens, so only the walkthrough requests their paintings.
import {readFile,readdir} from 'node:fs/promises'
import {join,basename} from 'node:path'
import {deepStrictEqual} from 'node:assert'
import {places,outskirts} from './places.js'
import {castFor,rounds} from './life.js'
import {host,insideCast} from './inside/cast.js'
import {hasCounter} from './inside/room-depth.js'
import {neighbors} from './neighbors.js'

export function roomWorker(key,id){
  if(id==='village-home'||id==='crafter')return null
  if(id==='awakening-stone')return 'stone'
  return (hasCounter(id)?'desk-':'floor-')+host(key,id).kind
}

// Only the active residents of this street need their working poses.
export function streetWorkers(key,depth){
  const [sweeper,friends,sitter,shopper]=neighbors[key]
  const list=new Set(['market','sweep-'+sweeper[3],'seat-'+sweeper[3],'seat-'+sitter[3]])
  const response=kind=>list.add((kind==='moonshadow-defender'?'floor-':'talk-')+kind)
  for(const {kind,recipient} of rounds[key]){
    list.add('carry-'+kind)
    response(kind)
    response(recipient)
  }
  for(const kind of [friends[3],friends[5],shopper[3]])response(kind)
  if(key==='moonshadow'){list.add('lute');list.add('drum')}
  if(key==='stormveil')list.add('net')
  if(key==='central'){list.add('forge');list.add('procession')}
  if(depth){
    if(key==='ashen-leaf')list.add('forge')
    for(const id of ['drill-pilgrim','drill-patrol','welcome','salute'])list.add(id)
    if(key==='stormveil')list.add('drill-courier')
    else if(key!=='central')list.add('floor-'+key.replace('-','')+'-defender')
  }
  return list
}

export async function streetArt({here,demo,pub,bitmap,sharp,catalog,names,depth=false}){
  const enabled=key=>typeof depth==='function'?depth(key):depth
  const starter=join(pub,'sector-starters/one')
  const sheets=(await readdir(starter)).filter(f=>f.endsWith('.json'))
  const models=await Promise.all(sheets.map(async file=>JSON.parse(await readFile(join(starter,file)))))
  const {banks}=models.find(m=>m.mapWidth===1620)
  const cast={player:await bitmap(join(starter,basename(banks[0].idle.url)))}
  // Reuse the pier's timber and Silk Row's patterned fabrics at the
  // delivery stops. Pack the material swatches once for all five places.
  const swatches=[]
  for(const [name,left,top,width,height] of [
    ['crates',123,243,131,89],['crates',54,345,109,35],
    ['silk',208,335,83,47],['silk',54,233,71,51],
    ['silk',350,417,74,40],['silk',76,341,85,46]
  ]){
    const input=await sharp(join(here,'art/props',name+'.webp')).extract({left,top,width,height})
      .resize(80,56,{fit:'fill'}).png().toBuffer()
    swatches.push({input,left:swatches.length*80,top:0})
  }
  const wood=await sharp({create:{width:480,height:56,channels:4,background:'#56382c'}})
    .composite(swatches).webp({quality:92}).toBuffer()
  cast.workshop='data:image/webp;base64,'+wood.toString('base64')
  const crests={},towns={}
  const north={
    halls:'halls',homes:'homes',iron:'iron',crystal:'crystal',terrain:'falls',
  }
  const snow={
    'frostfang-gates':['frostfang-gate','court-brazier','signal-tower','sled-shed'],
    'icefall-cliffs':['lower-pine','ledge-pine'], 'glacier-terraces':['snow-larch','rime-outcrop'],
    'far-glacier-shelf':['shelter-fir','shelf-firs']
  }
  for(const [key,map] of Object.entries(places)) {
    const group=key==='central'?'central':'villages'
    if(catalog)deepStrictEqual(map.doors.map(d=>d.id).sort(),Object.keys(names[group]).sort(),key+' entrances differ from current menu')
    const images=towns[key]={}
    const fixtures=join(here,'art/fixtures')
    if(enabled(key)){
      images.upright=await bitmap(join(fixtures,key+'.webp'))
      const extras={frostfang:['lanternBridge','cedarBridge','landing','stoneLamp'],stormveil:['coaster']}
      for(const name of extras[key]??[])images[name]=await bitmap(join(fixtures,name+'.webp'))
    }
    for(const id of streetWorkers(key,enabled(key)))
      images[id]=await bitmap(join(here,'art/work',id+'.webp'))
    if(catalog)images.ground=await bitmap(join(pub,'sector-map',outskirts(key).file))
    // A room is tied to the same stable ID as its door. The original snow
    // village keeps the existing room illustrations from the facility catalog.
    for(const [id,,hero] of catalog?.[group]??[]) {
      const file=key==='frostfang' ? hero : join(here,'art',key,'room-'+id+'.webp')
      images['room-'+id]=await bitmap(file,key==='frostfang'?920:0)
    }
    for(const [person,moves] of [...castFor(map,enabled(key)),...insideCast(key).map(k=>[k,false])]) {
      if(person==='royal-guard'){
        cast[person]??=await bitmap(join(here,'art/props/royal-guard.webp'),110)
        continue
      }
      const folder=join(pub,'world-figures/painted')
      cast[person]??=await bitmap(join(folder,'idle',person+'.webp'))
      if(moves) cast[person+'-walk']??=await bitmap(join(folder,'motion-1x',person+'.webp'))
    }
    for(const {cargo} of rounds[key]) {
      if(cargo==='log-bundle'||images[cargo])continue
      // The painted props share the softer contrast of the walk sheets.
      const bytes=await sharp(join(here,'art/props',cargo+'.webp'))
        .resize({width:42}).modulate({saturation:.68,brightness:.88}).blur(.54)
        .webp({quality:92}).toBuffer()
      images[cargo]='data:image/webp;base64,'+bytes.toString('base64')
    }
    if(key==='frostfang') {
      crests[key]=await bitmap(join(demo,'wolf.webp'),180)
      for(const prop of ['fish-cart','kettle','sled'])images[prop]=await bitmap(join(here,'art/props',prop+'.webp'),166)
      for(const [member,file] of Object.entries(north)){
        const source=member==='terrain'&&enabled(key)?join(fixtures,'quay.webp'):join(demo,file+'.webp')
        images[member]=await bitmap(source)
      }
      for(const [district,props] of Object.entries(snow))for(const prop of props) {
        images[prop]=await bitmap(join(pub,'sector-map',district,prop+'.avif'))
      }
    } else {
      const root=join(here,'art',key)
      crests[key]=await bitmap(join(root,'crest.webp'),180)
      const present=new Set(await readdir(root))
      const sizes={terrain:0,plate:600,regal:680,gate:520}
      for(const item of map.scenery()) {
        if(!Object.hasOwn(sizes,item.key))sizes[item.key]=0
        sizes[item.key]=Math.max(sizes[item.key],Math.round(item.w*2.1))
      }
      for(const [id,size] of Object.entries(sizes)) {
        const folder=present.has(id+'.webp')?root:join(here,'art/props')
        images[id]=await bitmap(join(folder,id+'.webp'),size)
      }
    }
    if(catalog)console.log(key,Object.keys(images).length,'images,',map.doors.length,'doors')
  }
  const castLists=Object.fromEntries(Object.entries(places).map(([id,map])=>[id,Array.from(new Set(castFor(map,enabled(id)).flatMap(
    ([name,moves])=>moves?[name,name+'-walk']:[name]
  )))]))
  for(const [key,list] of Object.entries(castLists)){
    for(const kind of insideCast(key))if(!list.includes(kind))list.push(kind)
  }
  return {crests,cast,towns,banks,castLists}
}
