import {forgeStation} from '../trades.js'
import {dot,stroke} from '../tools.js'
import {drawCell} from '../actor-sheet.js'

export function desk(c,wood){
  dot(c,0,.4,9,1.6,'#160b0b62')
  for(const x of [-5,5]){
    c.drawImage(wood,80,0,75,55,x-1.1,-10.5,2.2,11)
    stroke(c,[[x-.75,-10],[x-.75,-.2]],.3,'#c8955b')
    dot(c,x,.2,1.35,.42,'#231713c9')
  }
  c.drawImage(wood,80,0,75,54,-6.5,-10.4,13,4.2)
  stroke(c,[[-6,-6.2],[6,-6.2]],.54,'#472719')
  stroke(c,[[-6,-6.6],[6,-6.6]],.25,'#c09259')
  c.drawImage(wood,0,0,76,54,-7.8,-13.3,15.6,3.4)
  stroke(c,[[-7.7,-10.25],[7.7,-10.25]],1,'#321b16')
  stroke(c,[[-7.7,-10.7],[7.7,-10.7]],.45,'#e4ac6c')
}

export function paper(c,card=false){
  c.fillStyle='#5f3824';c.fillRect(-4.9,-13.6,9.95,2.7)
  c.fillStyle='#e5bc7f';c.fillRect(-4.9,-13.95,9.7,2.62)
  for(let x=-4;x<4;x+=1.19)stroke(c,[[x,-13.44],[x+.17,-12]],.19,'#664326')
  if(card)for(let i=-2;i<3;i++){
    stroke(c,[[i*2.44,-14.04],[i*2.44,-11.82]],1.94,'#38223c')
    dot(c,i*2.44,-13,.47,.56,'#f1c767')
  }
}
export function bowl(c,x,y,w,broth){
  dot(c,x,y+.76,w*1.05,w*.28,'#251526a1')
  dot(c,x,y-.22,w,w*.65,'#382430')
  dot(c,x,y-.52,w*.92,w*.46,'#a45a38')
  dot(c,x,y-.86,w,w*.4,'#f5cf8a')
  dot(c,x,y-.86,w*.88,w*.31,broth?'#c56225':'#513123')
  if(broth)for(let n=0;n<6;n++){
    dot(c,x+Math.sin(n*4)*w*.6,y-.86+Math.sin(n)*w*.15,w*.18,w*.071,n%2?'#f9e4a0':'#8fa748')
  }
}
export function pile(c,x,y,w,color){
  stroke(c,[[x-w*.5,y],[x+w*.5,y]],1.2,'#34201d')
  stroke(c,[[x-w*.5,y-.38],[x+w*.5,y-.38]],1.08,color)
  stroke(c,[[x-w*.46,y-.73],[x+w*.32,y-.73]],.18,'#ffdfa3')
}

// Profiles of the real coin stacks, dishes and other objects already
// painted into these particular counters. Points are relative to the
// staff position at the lip. Clip the host behind the front rim.
const edges={
  'frostfang':{
    'shop':[22,6,24,-3,27,-5,35,-5,41,-2,50,-5],
    'cafeteria':[4,9,12,0,18,-4,25,-6,32,-6,36,-2],
    'tavern':[19,4,20,-10,22,-14,23,-18,29,-20,37,-20,46,-13],
    'bank':[-29,1,-18,0,-15,-3,-10,0,-6,4,4,6,4,-4,7,-6,12,-6,14,-5,14,-11,16,-13,22,-14,25,-12,25,-18,31,-20,35,-19,36,-26,42,-28]
  },
  'stormveil':{
    'town-hall':[-52,-54,-38,-29,-29,-7,-26,-2,-21,8,21,8,25,-11,32,-14,41,-14],
    'clan-hall':[-27,4,-24,-1,-23,-6,-18,-6,-17,2,-13,9,8,8,16,4,18,-3,11,-6,12,-9,21,-11,23,-16,30,-22,43,-24],
    'cafeteria':[-36,5,-31,0,-25,-2,-14,-3,-6,-1,-1,3,2,11,5,11,6,3,11,0,18,-3,28,-2,37,1,41,6],
    'tavern':[-42,-5,-32,-7,-27,-5,-26,3,-25,-5,-19,-7,-12,-7,-10,-5,-11,1,-7,5,20,5,22,-19,25,-20,30,-20,31,-1],
    'bank':[11,9,14,1,17,-1,25,-2,31,-1,37,7]
  },
  'ashen-leaf':{
    'clan-hall':[2,9,5,-1,10,-4,17,-5,25,-4,31,-1,33,8]
  },
  'central':{
    'grand-marketplace':[15,6,20,3,22,-13,23,-14,23,-4,28,-11,33,-12,33,-2,37,-2]
  }
}
function deskMask(key,id){
  const points=edges[key]?.[id]
  if(!points)return null
  const path=new Path2D()
  path.moveTo(-60,-146)
  path.lineTo(-60,-35)
  for(let j=0;j<points.length;j+=2)path.lineTo(points[j],points[j+1]-50)
  path.lineTo(60,-35)
  path.lineTo(60,-146)
  path.closePath()
  return path
}

// Hold the readable poses. Move through the transition cells quickly and
// let a player approaching the counter prompt the next acknowledgement.
// The menu and service clock never depend on the timing of this drawing.
function gesture(id,kind,t){
  if(id==='stat-training')return t<.18?0:t<.37?1:t<.53?2:t<.85?3:t<.98?2:t<1.58?1:0
  if(id==='arena-district'||id==='battle-arena')
    return t<.16?0:t<.33?1:t<.79?2:t<.91?1:t<1.96?3:0
  if(id==='hospital')return t<.17?0:t<.75?1:t<1.25?2:t<1.38?1:t<1.54?0:t<2.45?3:0
  if(id==='jutsu-training')return t<.23?0:t<.39?1:t<.69?2:t<2.86?3:t<3.1?2:t<3.36?1:0
  if(kind==='elder-sova')return t<.18?0:t<.34?1:t<.55?2:t<2.22?3:0
  if(kind==='elder-mori')return t<.15?0:t<.38?1:t<.72?2:t<.87?1:t<1.18?2:t<2.5?3:0
  if(kind==='cinderhold-jiro'||kind==='pilgrim')
    return t<.19?0:t<.36?1:t<.61?2:t<1.67?3:t<1.86?2:t<2.05?1:0
  return t<.16?0:t<.32?1:t<.52?2:t<1.94?3:t<2.1?2:t<2.24?1:0
}

export function workbench({c,key,images,contact,person,id,staff,counter,hero,lowMotion,budget,sound,sheet}){
  const {x,y}=staff
  const forge=id==='crafter'&&images.forge?forgeStation(c,{budget,sound},images.forge,contact):null
  const kind=person.kind
  const mask=counter?deskMask(key,id):null
  let start,request=false,close=false,action,next
  function draw(sec){
    if(start===undefined){
      start=sec
      action=sec-6
      next=sec+.62
    }
    const near=Math.hypot(hero.x-x,hero.y-y)<(counter?193:155)
    if((near&&!close)||request)next=Math.min(next,Math.max(action+2.6,sec))
    close=near
    request=false
    if(sec>=next){
      action=sec
      next=sec+(near?4.3:5.8)+.4*Math.sin(sec+x)
    }
    const age=sec-action
    const frame=lowMotion?0:gesture(id,kind,age)
    c.save()
    c.translate(x,y)
    if(forge){
      c.scale(122/34,122/34)
      forge(lowMotion?0:(sec-start)/1.72)
    }else if(counter&&sheet){
      if(mask)c.clip(mask)
      contact.cast(0,-49,39,6,.73)
      // The straight seam at row 125 is the back edge of the painted
      // counter. Both hands and any utensils are above it in every cell.
      c.drawImage(sheet,frame*128,0,128,125,-36,-119,72,70)
    }else if(sheet){
      // Each complete stance is registered at the midpoint of the boots.
      // Row 188 is the contact row for all four poses, including a bow.
      const wide=kind==='iron-pilgrim-daigo'
      const half=wide?14:11
      contact.cast(0,-.7,42,9,.64)
      contact.cast(-half,-.6,wide?13:11,3.1,.98)
      contact.cast(half-1,-1,wide?16:13,3.2,.97)
      const w=sheet.width/4
      c.drawImage(sheet,frame*w,0,w,192,-w*.305,-189*.61,w*.61,192*.61)
    }else{
      // A failed sheet decode still leaves the original resident on duty.
      const face=counter?0:1
      if(counter){
        contact.cast(0,-49,35,5,.6)
        c.beginPath();c.rect(-66,-130,132,81);c.clip()
      }
      const sole=counter?139:contact.boots(face,122)
      c.drawImage(images[kind],face*144,0,144,144,-61,-122*sole/144,122,122)
    }
    c.restore()
  }
  return {draw,serve:()=>{request=true}}
}

// The back of the coat overlaps the seat. The boots hang on either side
// of the stool instead of leaving a standing shadow beneath the counter.
export function seated(c,player,banks,seat){
  const clip=banks[4].idle
  const i=clip.firstCell,[w,h]=clip.cell
  c.save();c.translate(seat.x,seat.y)
  dot(c,1,27,31,7,'#170f165c')
  const part=(x,y,width,height,dx,dy,scale)=>{
    c.save();c.translate(dx,dy);c.scale(.76,scale);c.beginPath();c.rect(x,y,width,height);c.clip()
    drawCell(c,player,(i%clip.cols)*w,Math.floor(i/clip.cols)*h,w,h,0,0,w,h)
    c.restore()
  }
  part(40,89,32,55,-63,-43,.5)
  part(72,89,33,55,-47,-43,.5)
  part(0,0,144,104,-54.7,-74,.76)
  c.restore()
}
