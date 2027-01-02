// The standalone walkthrough prepares every pose before play. The game
// below uses the same cell coordinates with a bounded cache on first use.
function* cells(image,key){
  if(typeof OffscreenCanvas!=='function'||!OffscreenCanvas.prototype.transferToImageBitmap)return image
  const player=key==='player'
  if(!player&&!key.endsWith('-walk'))return image
  const columns=player?16:8
  const cell=player?image.naturalWidth/columns:96
  if(cell!==144&&cell!==96)return image
  const stride=player?1:2
  if(image.naturalWidth!==cell*columns||image.naturalHeight!==10*cell)return image
  const frames=[]
  let complete=false
  try{
    // Draw from the already decoded image. Asking the browser to crop a
    // large compressed file separately for every cell can repeat the decode.
    // Transferring the small surface leaves a fresh transparent backing
    // store for the next cell. Keep only the five even rows for walkers.
    const surface=new OffscreenCanvas(cell,cell)
    const c=surface.getContext('2d',{willReadFrequently:true})
    if(!c)return image
    for(let row=0;row<10;row+=stride)for(let col=0;col<columns;col++){
      c.drawImage(image,col*cell,row*cell,cell,cell,0,0,cell,cell)
      frames[row*columns+col]=surface.transferToImageBitmap()
      yield
    }
    complete=true
    return {frames,columns}
  }catch{
    return image
  }finally{
    if(!complete)for(const frame of frames)frame?.close()
  }
}

export function actorSheet(image,key){
  const task=cells(image,key)
  let result
  do{result=task.next()}while(!result.done)
  return result.value
}

// A command that draws one pose can pin the entire sheet in the browser's
// drawing buffer. Cut only visible poses. Each street owns its cells and
// releases them when it unmounts, even when the source art is kept for a
// return trip. The standalone walkthrough can still supply complete sheets.
const crops=new WeakMap()

export function poseCache(signal,lite=false){
  if(typeof OffscreenCanvas!=='function'||!OffscreenCanvas.prototype.transferToImageBitmap)return ()=>{}
  const sheets=new Map(),surfaces=new Map(),frames=new Map()
  const limit=(lite?1:2)*1024*1024 // RGBA pixels, 4 or 8 MiB
  let offset=0,pixels=0,closed=false
  function clear(){
    closed=true
    for(const [sheet,entry] of sheets)if(crops.get(sheet)===entry)crops.delete(sheet)
    for(const frame of frames.values())frame.close()
    frames.clear()
    surfaces.clear()
    sheets.clear()
  }
  signal.addEventListener('abort',clear,{once:true})
  function tile(sheet,id,x,y,w,h){
    const hit=frames.get(id)
    if(hit)return hit
    try{
      const size=w+'x'+h
      let surface=surfaces.get(size)
      if(!surface){
        const canvas=new OffscreenCanvas(w,h)
        const c=canvas.getContext('2d',{willReadFrequently:true})
        if(!c){clear();return}
        surface={canvas,c}
        surfaces.set(size,surface)
      }
      surface.c.drawImage(sheet,x,y,w,h,0,0,w,h)
      const frame=surface.canvas.transferToImageBitmap()
      frames.set(id,frame)
      pixels+=w*h
      while(pixels>limit){
        const oldest=frames.keys().next().value,expired=frames.get(oldest)
        pixels-=expired.width*expired.height
        frames.delete(oldest)
        expired.close()
      }
      return frame
    }catch{
      // A browser can lose its offscreen context independently of the
      // street. Draw this very pose directly from the original instead.
      clear()
    }
  }
  return (key,sheet)=>{
    if(closed||signal.aborted||sheet.frames||sheets.has(sheet))return
    const forge=key==='forge'
    let columns=16,rows=10
    if(forge){
      // The forge includes the anvil and both tools in every pose.
      columns=5
      rows=2
    }else if(key.endsWith('-walk'))columns=8
    else if(key!=='player'){
      // A standing resident uses one of five facings. Resting animals
      // have four animation cells for each facing, arranged in rows.
      columns=sheet.naturalWidth/144
      rows=sheet.naturalHeight/144
      if(!(columns===5&&rows===1||columns===4&&rows===5))return
    }
    const w=sheet.naturalWidth/columns,h=forge?264:w
    if(!Number.isInteger(w)||w<32||w>256||sheet.naturalHeight!==h*rows)return
    const base=offset
    offset+=columns*rows
    const entry={w,h,get(x,y){
      if(x<0||y<0||x%w||y%h||x>=w*columns||y>=h*rows)return
      return tile(sheet,base+y/h*columns+x/w,x,y,w,h)
    }}
    sheets.set(sheet,entry)
    crops.set(sheet,entry)
  }
}

export function drawCell(c,sheet,x,y,w,h,dx,dy,dw,dh,cut=0){
  let tile
  if(sheet.frames)tile=sheet.frames[(y/h)*sheet.columns+x/w]
  else{
    const source=crops.get(sheet)
    if(source&&source.w===w&&source.h===h)tile=source.get(x,y)
  }
  if(tile)c.drawImage(tile,0,cut,w,h-cut,dx,dy,dw,dh)
  else c.drawImage(sheet,x,y+cut,w,h-cut,dx,dy,dw,dh)
}

// The anchor is always the player's feet. A lower resolution starter sheet
// uses smaller source cells but covers the same space on the street or floor.
export function drawPlayer(c,images,banks,hero,size,seconds,lowMotion){
  const {face,moving,phase}=hero
  const outfit=images.equipped
  const clip=(outfit?.banks??banks)[face][moving?(hero.run?'run':'walk'):'idle']
  const frame=moving?Math.floor(phase*clip.count)%clip.count:
    lowMotion||!clip.times?0:Math.max(0,clip.times.findLastIndex(t=>t<=seconds%clip.period))
  const [cw,ch]=clip.cell,[ax,ay]=clip.origins[frame]
  if(outfit){
    const {image}=clip,w=image.width/clip.count,unit=size*(clip.poseSize??1)/outfit.height
    c.drawImage(image,frame*w,0,w,image.height,ax*unit,ay*unit,cw*unit,ch*unit)
    return
  }
  const index=(clip.firstCell??0)+frame,unit=size*144/(135*ch)
  drawCell(c,images.player,(index%clip.cols)*cw,Math.floor(index/clip.cols)*ch,cw,ch,
    ax*unit,ay*unit,cw*unit,ch*unit)
}
