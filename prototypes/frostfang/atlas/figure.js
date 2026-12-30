import {drawCell} from './actor-sheet.js'
import {gaitSole,idleSole} from './inside/footfall.js'
import {poseFor,sleeve} from './poses.js'
import {cargoArt,dot,satchel,strawBroom,stroke} from './tools.js'

// The original gait supplies the legs. Above the belt the five idle views
// give us a stable torso and the matching fabric for two articulated sleeves.
// These masks follow the outside seam and preserve the hat, coat and pack.
const jackets=[
  [[-5.7,-22],[-3.6,-19],[-3.25,-15],[-4.52,-10.7],[4.8,-10.7],[3.7,-15],[4,-19],[6.1,-22]],
  [[-6.1,-21],[-4.4,-18],[-3.8,-15],[-5.8,-10.7],[4.3,-10.7],[4.25,-16],[4.5,-20],[5.42,-22]],
  [[-8.1,-22],[-7.3,-13.6],[-4.45,-10.7],[4.4,-10.7],[4.6,-15],[6.5,-21]],
  [[-8,-22],[-7.4,-14],[-6,-10.7],[4.02,-10.7],[3.5,-15],[4,-19],[5.5,-22]],
  [[-5.8,-22],[-3.6,-19],[-3.37,-15],[-4.85,-10.7],[4.85,-10.7],[3.42,-15],[3.8,-19],[6,-22]]
]

function region(c,points){
  c.beginPath()
  c.moveTo(...points[0])
  for(let i=1;i<points.length;i++)c.lineTo(...points[i])
  c.closePath();c.clip()
}
function torso(c,img,face,pose){
  c.save()
  c.translate(pose.dx,-11.3+pose.dy)
  c.rotate(pose.tilt)
  c.translate(0,11.3)
  region(c,[[-17,-33],[-17,-22],...jackets[face],[17,-22],[17,-33]])
  c.drawImage(img,144*face,0,144,144,-17,-32.8,34,34)
  c.restore()
}

// The resting forearm in the side view covers a strip of the tunic.
// Reveal the garment beneath it using the matching back panel and belt.
function coat(c,img,face,pose){
  if(face===0||face===4)return
  c.save()
  c.translate(pose.dx,-11.3+pose.dy);c.rotate(pose.tilt);c.translate(0,11.3)
  const x=face===1?-2.45:face===3?2.45:.2
  c.translate(x,0)
  region(c,[[-1.38,-19.8],[1.23,-19.08],[1.9,-15.43],[1.9,-11.1],[.98,-10.28],[-1.87,-10.86],[-2.3,-15.6]])
  const u=144/34
  c.drawImage(img,4*144+13.88*u,14.96*u,3.7*u,6.9*u,-2.54,-20.1,4.83,10.4)
  const fold=c.createLinearGradient(-2.3,-14,1.9,-13)
  fold.addColorStop(0,'#281d2045');fold.addColorStop(.34,'#eed5b00c')
  fold.addColorStop(.77,'#271a1c65');fold.addColorStop(1,'#17142038')
  c.fillStyle=fold;c.fillRect(-2.6,-20,5,10)
  stroke(c,[[-2,-15.1],[.6,-15.27],[1.83,-15.48]],.84,'#35221b8c')
  stroke(c,[[-1.84,-15.38],[1.52,-15.66]],.24,'#c3955a73')
  c.restore()
}

function legs(c,images,p,pose) {
  const {face,phase,kind,moving}=p
  if(pose.seated){
    // Three-quarter view, relaxed knees and both boots on the ground.
    dot(c,0,-.08,8.5,1.49,'#22161a40')
    const wood=images.workshop
    for(const x of [-3.18,2.1]) {
      stroke(c,[[x,-7],[x,-.6]],1.38,'#4b3329')
      c.drawImage(wood,80,0,80,56,x-.69,-6.94,1.38,6.66)
      dot(c,x,-.45,1.02,.39,'#37251d')
    }
    stroke(c,[[-4.12,-6.3],[3.45,-6.3]],2.05,'#4a2e20')
    c.drawImage(wood,80,0,80,56,-4.29,-7.5,8.52,2.09)
    stroke(c,[[-4,-6.87],[3.5,-6.87]],.41,'#be8655')
    for(const i of [1,0]){
      const knee=[4.63+i*2.7,-7.05-.87*i],boot=[4.37+i*3.22,-1.16-i*.74]
      stroke(c,[[0,-8.12],knee,boot],3.82,'#251e20')
      stroke(c,[[0,-8.3],knee,boot],3.03,i?'#4c3730':'#604c40')
      stroke(c,[[-.92,-8.63],[knee[0],knee[1]-.92]],.86,'#8c7558')
      c.drawImage(images[kind],349,113,32,30,boot[0]-1.87,boot[1]-5.43,6.54,6.95)
    }
    return
  }
  c.save()
  const front=face===0||face===4
  const limit=front?3.84:5.1
  const step=moving?Math.floor(phase*8)%8:0
  const knee=moving&&(face===2||face===3)&&(step===0||step===3||step===4||step===7)
  // Keep the raised knee but exclude the swinging fingers of the underlying strip.
  if(front)region(c,[[-12,2],[-12,-7.8],[-5.81,-8],[-3.74,-12.5],[-3.6,-16.1],
    [3.6,-16.1],[3.74,-12.5],[6.15,-8],[12,-7.8],[12,2]])
  if(face===3&&moving&&step>=3&&step<=5)
    region(c,[[-8,2],[-8,-8.1],[-4.5,-10.3],[-3.8,-15],[4.29,-15],[4.47,-10.5],[8.17,-8.47],[10,2]])
  region(c,[[-16,2],[-16,-8.8],[-8.6,-10.4],[-limit,-11.83],[-3.6,-14.67],[3.88,-14.67],
    [limit,knee?-13.25:-11.67],[7.3,knee?-11.6:-10],[8.6,-9.8],[16,-8],[16,2]])
  const size=moving?96:144
  const col=moving?Math.floor(phase*8)%8:face
  const sole=moving?gaitSole(face,col):idleSole(face)
  drawCell(c,images[kind+(moving?'-walk':'')],col*size,(moving?face*2:0)*size,size,size,-17,-34*sole/size,34,34)
  c.restore()
}

// Sample two strips from the figure's own front sleeve. Each segment is
// rotated around its joint before the matching cuff and knuckles are drawn.
function segment(c,img,a,b,upper,far){
  const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy)
  if(length<.24)return
  const w=upper?3.02:2.58
  c.save()
  c.translate(...a);c.rotate(Math.atan2(-dx,dy))
  stroke(c,[[0,.32],[0,length-.08]],w+.12,'#281e1ba6')
  c.beginPath();c.roundRect(-w/2,-.95,w,length+1.88,w*.41);c.clip()
  c.fillStyle='#554032';c.fillRect(-w/2,-.98,w,length+2)
  const u=144/34
  c.drawImage(img,(upper?20.1:20.83)*u,(upper?11.65:16.24)*u,w*u,4.34*u,
    -w/2,-.96,w,length+2.12)
  const wrap=c.createLinearGradient(-w/2,0,w/2,0)
  wrap.addColorStop(0,'#251721a0');wrap.addColorStop(.32,'#f8ce901a')
  wrap.addColorStop(.61,'#c6b38508');wrap.addColorStop(1,'#1a172079')
  c.fillStyle=wrap;c.fillRect(-w/2,-1,w,length+2)
  if(!upper){
    stroke(c,[[-1.2,length-1.35],[0,length-1.12],[1.29,length-1.36]],.58,'#443126')
    stroke(c,[[-.92,length-1.5],[0,length-1.34],[.92,length-1.51]],.27,'#c19b6a')
  }
  if(far){c.fillStyle='#18112438';c.fillRect(-w/2,-1,w,length+2)}
  c.restore()
}

// Six tiny sprites cover every grip and both sides of the body. The wrist
// remains attached to its animated elbow, even during a hand-off. The
// sheet is immutable, so sampling it never asks another canvas to repaint.
let hands
function handSheet(){
  const sheet=document.createElement('canvas')
  sheet.width=192;sheet.height=128
  const brush=sheet.getContext('2d')
  for(let side=0;side<2;side++)for(let grip=0;grip<3;grip++){
    brush.setTransform(16,0,0,16,32+64*grip,32+64*side)
    hand(brush,grip===1,grip===2,side===1)
  }
  return sheet
}
function fingers(c,arm,far) {
  const [x,y]=arm.hand,cupped=arm.grip==='palm',closed=arm.grip==='grip'
  const rot=cupped?-.16:closed?.23:Math.atan2(y-arm.elbow[1],x-arm.elbow[0])
  hands??=handSheet()
  c.save();c.translate(x,y);c.rotate(rot)
  c.drawImage(hands,cupped?64:closed?128:0,far?64:0,64,64,-2,-2,4,4)
  c.restore()
}
function hand(c,cupped,closed,far){
  // The thumb folds over the handle. An open palm has its fingers
  // stretched under the load, with light falling on the top knuckles.
  const width=cupped?1.37:closed?1.04:1.2,height=closed?1.03:cupped?.77:.8
  const skin=c.createRadialGradient(-.35,-.52,.12,0,0,width*1.04)
  skin.addColorStop(0,far?'#bd8f66':'#eac394')
  skin.addColorStop(.44,far?'#9f704f':'#bb875e')
  skin.addColorStop(.81,far?'#67412f':'#885439')
  skin.addColorStop(1,'#493126')
  dot(c,0,.06,width+.1,height+.11,'#34241fc2')
  dot(c,.02,0,width,height,skin)
  for(let i=0;i<3;i++){
    const u=(i-.7)*width*.4
    const v=height*(.86-.09*i)
    stroke(c,[[u+.09,v*.41],[u+.16,v]],.14,'#482a2099')
    dot(c,u+.26,v*.33,.13,.22,far?'#d2a87862':'#edd1a06b')
  }
  const tx=cupped?-.59:-.35,ty=cupped?-.57:-.68
  dot(c,tx,ty+.12,.64,.35,'#5b3428c4',-.29)
  dot(c,tx,ty,.53,.26,far?'#b7835d':'#d9a271',-.29)
}

function arm(c,img,limb,far=false) {
  segment(c,img,limb.shoulder,limb.elbow,true,far)
  segment(c,img,limb.elbow,limb.hand,false,far)
  fingers(c,limb,far)
}

// Residents at work and performers use the same shoulders and cuffs as the
// porters. The hands are pinned to the tool, even during a turn or a bow.
export function artisan(c,images,kind,{face=0,tilt=0,dy=0,counter=false,seated=false,left,right,draw,tool}){
  const img=images[kind],pose={dx:0,dy,tilt,seated}
  const limb=(x,point,bend)=>sleeve([
    x+9.4*Math.sin(tilt),-20.7+dy+9.4*(1-Math.cos(tilt))+x*Math.sin(tilt)
  ],point,bend,4.95,point[2]??'grip')
  if(!counter)legs(c,images,{kind,face,moving:false},pose)
  if(counter){c.save();c.beginPath();c.rect(-18,-35,36,21.8);c.clip()}
  torso(c,img,face,pose)
  coat(c,img,face,pose)
  if(counter)c.restore()
  draw?.()
  const grips=tool?.()
  arm(c,img,limb(face?3.6:4.2,grips?.right??right,-.61),true)
  arm(c,img,limb(face?-3.3:-4.1,grips?.left??left,.66))
}

// Keep all layers of a working resident in the street's own draw list.
// Copying a freshly painted secondary canvas here forces a synchronous
// flush per resident. Hands, boots and cargo still share one exact pose.
export function drawPose(c,images,p){
  const pose=poseFor(p)
  const {item,broom,near,far}=pose
  const img=images[p.kind]
  const wrapped=item?.cargo==='log-bundle'
  const behind=p.face>=3 && item && !wrapped && !item.handle && !pose.strap
  // Draw fingers last on the near edge. The far forearm disappears behind
  // the load, or behind the torso when the porter walks away from us.
  arm(c,img,far,true)
  if(behind)cargoArt(c,images,item,p.flip)
  legs(c,images,p,pose)
  torso(c,img,p.face,pose)
  coat(c,img,p.face,pose)
  if(pose.strap)satchel(c,pose)
  if(broom) {
    strawBroom(c,broom)
    fingers(c,far,true)
  }
  if(item&&!behind)cargoArt(c,images,item,p.flip)
  if(p.face===0 && item && !item.handle&&!wrapped)fingers(c,far,true)
  if(behind){
    const elbow=[p.face===4?5.38:4.45,-16.3+pose.dy]
    segment(c,img,near.shoulder,elbow,true,false)
    if(p.face===3){
      segment(c,img,elbow,[5.5,elbow[1]-.18],false,false)
      fingers(c,near,false)
    }
  }else arm(c,img,near)
}
