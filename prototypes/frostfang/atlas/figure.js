import {drawCell} from './actor-sheet.js'
import {gaitSole,idleSole} from './inside/footfall.js'
import {trayCenters} from './poses.js'
import {cargoArt,dot} from './tools.js'

// The body and everything it grips share one exposure. These strips all
// have four frames. The final three rows of pixels pad the ground contact.
export function poseCell(c,sheet,frame,height=32,sole=sheet.height-3){
  const w=sheet.width/4,h=sheet.height,scale=height/h
  c.drawImage(sheet,w*frame,0,w,h,-w*.5*scale,-sole*scale,w*scale,height)
}

function neighbor(c,images,p){
  const {type,time}=p.activity
  if(type==='sweep'){
    const beat=time%6.8
    const t=beat%1.6
    const frame=beat>4.8||t<.32?0:t<.58?1:t<.96?2:t<1.21?3:0
    const bristles=frame===2?16:frame===1?10.4:frame===3?8:5.24
    dot(c,bristles,.88,4.6,.83,'#24180e57')
    poseCell(c,images['sweep-'+p.kind],frame,32,114)
  }else{
    const t=time%8.2
    const frame=t<2.16?0:t<2.49?1:t<3.61?2:t<4.29?3:t<4.67?1:0
    dot(c,-3.8,-.21,4.6,1.16,'#22161750')
    poseCell(c,images['seat-'+p.kind],frame,24)
  }
}

// Only the trousers and boots of the native gait extend past the coat.
// The advancing knee comes forward on a different beat in each heading.
// Register the three oblique views in the 96px walk cell, above the
// knee but below the loose cuffs that swing out to either side.
const strideWindow=new Map()
function gaitWindow(face,col){
  const lead=face===2?col===0||col===3||col===4||col===7:
    face===3&&(col===0||col===1||col===7)
  const key=face*2+Number(lead)
  if(!strideWindow.has(key)){
    const front=face===1?'H56 Q61 59 65 67 L81 80':
      lead?'H51 Q67 58 70 64 Q74 70 72 76 L90 79':'H55 Q63 61 66 69 L80 80'
    strideWindow.set(key,new Path2D('M36 58 '+front+' V96 H8 V76 L28 69 Q33 66 36 58Z'))
  }
  return strideWindow.get(key)
}
function carrying(c,images,p,parade){
  const {kind,face,moving,phase,load}=p
  const col=moving?Math.floor(phase*8)%8:face
  const n=moving?96:144
  const row=moving?face*2:0
  const sole=moving?gaitSole(face,col):idleSole(face)
  const boots=images[kind+(moving?'-walk':'')]
  if(moving&&face>0&&face<4){
    c.save()
    c.scale(34/n,34/n)
    c.translate(-48,-sole)
    c.clip(gaitWindow(face,col))
    drawCell(c,boots,col*n,row*n,n,n,0,0,n,n)
    c.restore()
  }else{
    const cut=moving?64:95
    const y=(cut-sole)*34/n,h=(n-cut)*34/n
    if(boots.frames)c.drawImage(boots.frames[row*boots.columns+col],0,cut,n,n-cut,-17,y,34,h)
    else c.drawImage(boots,col*n,row*n+cut,n,n-cut,-17,y,34,h)
  }
  const lift=moving?.52*Math.sin(phase*2*Math.PI)**2:0
  if(parade){
    const column=(p.role==='herald'?2:0)+(face===4?1:0)
    c.drawImage(images.procession,column*116,0,116,138,-58/3,-52-lift,116/3,46)
    return
  }
  const frame=load?(load.frame??face):7
  const tray=trayCenters[frame]
  if(tray&&frame===3) cargoArt(c,images,load.cargo,tray[0],tray[1]-lift,p.flip)
  c.drawImage(images['carry-'+kind],frame%4*108,frame<4?0:86,108,86,-18,-100/3-lift,36,86/3)
  if(tray&&frame!==3)cargoArt(c,images,load.cargo,tray[0],tray[1]-lift,p.flip)
}

function response(p){
  if(p.relay)return p.relay.frame
  if(p.nod>.31)return 3
  if(!p.activity)return 0
  const {type,time}=p.activity
  if(type==='chat'){
    const t=time%7
    return t<.68?1:t<2.02?2:t<2.33?1:t>4&&t<5.88?1:0
  }
  const t=time%6
  return t<1.37?0:t<2.92?1:t<3.98?2:t<4.67?1:0
}

// Walkers without a job keep their usual sector animation. A failed
// decode falls through to that same complete character.
export function drawPose(c,images,p){
  const type=p.activity?.type
  if(type==='sweep'||type==='rest'){
    if(!images[(type==='sweep'?'sweep-':'seat-')+p.kind])return false
    neighbor(c,images,p)
  }else if(p.role==='herald'||p.role==='escort'){
    if(!images.procession)return false
    carrying(c,images,p,true)
  }else if(p.porter&&(p.load||p.relay?.frame===7)){
    if(!images['carry-'+p.kind])return false
    carrying(c,images,p)
  }else{
    const sheet=images['talk-'+p.kind]??images['floor-'+p.kind]
    if(!sheet)return false
    const n=response(p)
    // The masked watch bows with crossed wrists before pointing the way.
    poseCell(c,sheet,p.kind==='moonshadow-defender'&&n>=2?5-n:n)
  }
  return true
}
