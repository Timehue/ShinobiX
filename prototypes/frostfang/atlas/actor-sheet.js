// A draw of one small region can keep the entire source texture alive for
// the current canvas frame. Prepare the native-sized cells once, before
// walking starts. Keep the original drawable on browsers without bitmap
// cropping. The room and street use the same player cells.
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

// The whole sheet works from frame one. Crop its cells opportunistically
// in short slices, then swap the entire sheet between draws. Never hold a
// partially built atlas after unmounting or use a half-filled row.
export function scheduleSheets(images,scene,signal){
  if(scene.lowMotion||scene.budget.light||typeof OffscreenCanvas!=='function')return
  const ids=['player',...Object.keys(images).filter(id=>id.endsWith('-walk')&&!images[id].frames)]
  let task,cancel,index=0
  function queue(){
    if(signal.aborted||index>=ids.length)return
    if(typeof requestIdleCallback==='function'){
      const id=requestIdleCallback(slice)
      cancel=()=>cancelIdleCallback(id)
    }else{
      const id=setTimeout(()=>slice(null),65)
      cancel=()=>clearTimeout(id)
    }
  }
  function slice(deadline){
    cancel=null
    if(signal.aborted)return
    if(scene.budget.light){task?.return();return}
    if(document.hidden){
      document.addEventListener('visibilitychange',queue,{once:true,signal})
      return
    }
    if(scene.indoor||scene.entry||scene.player.moving){
      const id=setTimeout(queue,320)
      cancel=()=>clearTimeout(id)
      return
    }
    const stop=performance.now()+Math.min(2.25,deadline?deadline.timeRemaining()-.92:1.47)
    while(index<ids.length&&performance.now()<stop){
      const key=ids[index]
      task??=cells(images[key],key)
      const next=task.next()
      if(next.done){
        images[key]=next.value
        task=null
        index++
      }
    }
    queue()
  }
  signal.addEventListener('abort',()=>{cancel?.();task?.return()},{once:true})
  queue()
}

export function drawCell(c,sheet,x,y,w,h,dx,dy,dw,dh){
  if(sheet.frames){
    const tile=sheet.frames[(y/h)*sheet.columns+x/w]
    c.drawImage(tile,0,0,w,h,dx,dy,dw,dh)
  }else c.drawImage(sheet,x,y,w,h,dx,dy,dw,dh)
}

// The anchor is always the player's feet. A lower resolution starter sheet
// uses smaller source cells but covers the same space on the street or floor.
export function drawPlayer(c,images,banks,hero,size,seconds,lowMotion){
  const {face,moving,phase}=hero
  if(images.equipped){
    // Home travel sheet: four idle and walking poses per heading, then
    // two full rows for the front and back views of a run.
    const rear=face>=3&&face<=5,run=moving&&hero.run
    const row=run?2+Number(rear):Number(moving)
    const col=moving?Math.floor(phase*(run?8:4))%(run?8:4):
      lowMotion?0:[0,1,2,3,2,1][Math.floor(seconds*5)%6]
    const cell=images.equipped.naturalWidth/8,span=size*1.08
    c.save()
    if(face>0&&face<4)c.scale(-1,1)
    c.drawImage(images.equipped,(col+(rear&&!run?4:0))*cell,row*cell,cell,cell,
      -span/2,-span*.96,span,span)
    c.restore()
    return
  }
  const clip=banks[face][moving?(hero.run?'run':'walk'):'idle']
  const frame=moving?Math.floor(phase*clip.count)%clip.count:
    lowMotion||!clip.times?0:Math.max(0,clip.times.findLastIndex(t=>t<=seconds%clip.period))
  const index=clip.firstCell+frame,[cw,ch]=clip.cell,[ax,ay]=clip.origins[frame]
  const unit=size*144/(135*ch)
  drawCell(c,images.player,(index%clip.cols)*cw,Math.floor(index/clip.cols)*ch,cw,ch,
    ax*unit,ay*unit,cw*unit,ch*unit)
}
