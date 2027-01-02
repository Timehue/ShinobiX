import {artisan} from '../figure.js'
import {dot,stroke} from '../tools.js'
import {drawCell} from '../actor-sheet.js'

const tasks={
  'town-hall':'stamp','clan-hall':'stamp','council-hall':'stamp','mission-hall':'stamp',
  'shinobi-outpost':'stamp','card-hall':'deal','hall-of-legends':'read','ancient-archives':'read',
  'story-hall':'read','world-boss-clearing':'read','celestial-tower':'read','relic-dungeons':'read',
  'stat-training':'drill','jutsu-training':'seal','awakening-stone':'seal','arena-district':'drill',
  'battle-arena':'drill','pet-colosseum':'pat','home':'pat',hospital:'read',cafeteria:'ladle',
  tavern:'tea',bank:'coins',shop:'fold','grand-marketplace':'fold',crafter:'smith'
}

function desk(c,wood,forge){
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
  if(forge){
    stroke(c,[[-5.2,-12.8],[5.5,-12.8]],2.1,'#292225')
    stroke(c,[[-5.2,-13.6],[5.5,-13.6]],.42,'#87919a')
    stroke(c,[[-3,-13.6],[3,-13.6]],.85,'#ec7528')
  }
}

function paper(c,card=false){
  c.fillStyle='#5f3824';c.fillRect(-4.9,-13.6,9.95,2.7)
  c.fillStyle='#e5bc7f';c.fillRect(-4.9,-13.95,9.7,2.62)
  for(let x=-4;x<4;x+=1.19)stroke(c,[[x,-13.44],[x+.17,-12]],.19,'#664326')
  if(card)for(let i=-2;i<3;i++){
    stroke(c,[[i*2.44,-14.04],[i*2.44,-11.82]],1.94,'#38223c')
    dot(c,i*2.44,-13,.47,.56,'#f1c767')
  }
}
function bowl(c,x,y,w,broth){
  dot(c,x,y+.76,w*1.05,w*.28,'#251526a1')
  dot(c,x,y-.22,w,w*.65,'#382430')
  dot(c,x,y-.52,w*.92,w*.46,'#a45a38')
  dot(c,x,y-.86,w,w*.4,'#f5cf8a')
  dot(c,x,y-.86,w*.88,w*.31,broth?'#c56225':'#513123')
  if(broth)for(let n=0;n<6;n++){
    dot(c,x+Math.sin(n*4)*w*.6,y-.86+Math.sin(n)*w*.15,w*.18,w*.071,n%2?'#f9e4a0':'#8fa748')
  }
}
function pile(c,x,y,w,color){
  stroke(c,[[x-w*.5,y],[x+w*.5,y]],1.2,'#34201d')
  stroke(c,[[x-w*.5,y-.38],[x+w*.5,y-.38]],1.08,color)
  stroke(c,[[x-w*.46,y-.73],[x+w*.32,y-.73]],.18,'#ffdfa3')
}

// Most motions have a quiet portion. The room continues to accept input
// throughout a gesture. Receipts change a gesture, never the game clock.
export function workbench({c,images,contact,person,id,staff,counter,hero,lowMotion}){
  const task=tasks[id],img=images.workshop
  const {x,y}=staff
  const line=counter?128:122
  let started,seen=false,hello=-9,busy=-9,pending=false
  function draw(sec){
    started??=sec
    const dx=hero.x-x,dy=hero.y-y
    const near=Math.hypot(dx,dy)<(counter?197:166)
    if(!seen&&(near||sec-started>.36)){seen=true;hello=sec}
    if(pending){busy=sec;pending=false}
    const greeting=lowMotion?0:Math.sin(Math.min(1,(sec-hello)/.84)*Math.PI)**2
    const serving=sec-busy
    const working=serving<2.6
    const t=lowMotion?.12:(working?serving+1:sec-started)
    const phase=t%4.6
    const beat=phase<2.72?Math.sin(phase*Math.PI/2.72)**2:0
    const lean=.098*greeting+.046*beat
    const turn=counter?Math.abs(dx)>76:near||greeting>.1
    const face=turn?1:0
    const mirror=turn&&dx<0
    const pause=lowMotion?0:Math.sin(t*2.26)
    const params={face,tilt:lean,dy:.64*greeting+.08*pause,counter,
      left:[-4.38,-12.28,'palm'],right:[4.66,-12.28,'palm']}
    c.save()
    c.translate(x,y)
    if(mirror)c.scale(-1,1)
    if(!counter)contact.boots(face,line)
    else contact.cast(0,-50,40,5,.57)
    c.scale(line/34,line/34)
    if(task==='stamp'||task==='deal'||task==='smith'){
      const hammer=task==='smith',cards=task==='deal'
      const strike=Math.sin(Math.PI*Math.min(1,Math.max(0,(phase-.64)/1.28)))**2
      const grip=[-2.68+1.09*strike,(hammer?-19:-17.9)+strike*(hammer?4.6:4.16)]
      params.left=cards?[3.7-7.42*beat,-12.46-.81*beat,'palm']:grip
      params.right=[4.54,-13.14,'palm']
      params.draw=()=>{
        desk(c,img,hammer)
        if(!hammer)paper(c,cards)
        if(cards){
          const [sx,sy]=params.left
          stroke(c,[[sx-.6,sy-.94],[sx+.2,sy+.32]],1.76,'#863935')
        }else if(hammer){
          stroke(c,[[grip[0]-1.9,grip[1]-.92],[1.21,grip[1]+.53]],.72,'#af7337')
          stroke(c,[[1.25,grip[1]-.71],[1.1,grip[1]+.61]],1.91,'#666469')
          if(strike>.9)for(let n=0;n<5;n++)dot(c,2+n*.77,-14.9-Math.abs(Math.sin(n+phase*4))*2,.19,.31,'#ffd776')
        }else{
          if(phase>1.26)dot(c,-1.59,-12.26,.95,.56,'#b53228')
          stroke(c,[[grip[0],grip[1]-1.45],[grip[0],grip[1]+1.25]],1.19,'#8f3121')
          stroke(c,[[grip[0]-1,grip[1]+1.21],[grip[0]+1,grip[1]+1.21]],.8,'#502621')
          dot(c,grip[0],grip[1]-1.52,.76,.53,'#dfaa58')
        }
      }
    }else if(task==='ladle'||task==='tea'){
      const spoon=t*(working?6.2:2.74)
      const end=[-2+1.36*Math.cos(spoon),-13.83+.42*Math.sin(spoon)]
      const grip=[end[0]-1.62,-17.89+.5*Math.cos(spoon)]
      params.left=grip
      params.right=[2.27,-13.75,'palm']
      params.draw=()=>{
        bowl(c,-1.55,-12.95,4.24,task==='ladle')
        stroke(c,[[grip[0]-.27,grip[1]-1.25],end],.72,'#5d2e1a')
        stroke(c,[[grip[0]-.15,grip[1]-1.18],end],.26,'#e3b479')
        dot(c,...end,1,.29,'#725236')
        if(!lowMotion)for(let i=0;i<4;i++){
          const r=(t*.65+i*.25)%1
          dot(c,-1.34+Math.sin(i*2+r*4)*1.4,-15-5*r,.31+r*.27,.78,'rgba(255,244,215,'+(.38*(1-r))+')')
        }
      }
    }else if(task==='fold'||task==='coins'){
      const coin=task==='coins'
      const mx=-3.8+6.2*beat,my=-13.52-2*Math.sin(beat*Math.PI)
      params.left=[mx-1.92,my-.42,'palm']
      params.right=[mx+2,my-.44,'palm']
      params.draw=()=>{
        if(coin){
          for(const a of [-3.5,3.5])for(let n=0;n<3;n++)dot(c,a,-11.4-n*.56,1.59,.44,n===2?'#fbd881':'#ba7d28')
          dot(c,mx,my,1.66,.53,'#f4bd4c')
        }else{
          pile(c,-3.14,-11.42,5.3,'#ac5353')
          pile(c,3.17,-11.36,5.5,'#34596b')
          pile(c,mx,my,4.78,'#a87640')
        }
      }
    }else if(task==='read'){
      const page=Math.sin(t*1.86)
      params.left=[-4.6,-15.17,'palm'];params.right=[4.6,-15.21,'palm']
      params.draw=()=>{
        c.save();c.translate(0,-16);c.rotate(.046*page)
        c.fillStyle='#f0ce91';c.fillRect(-4.55,-2,9.1,3.68)
        for(const a of [-4.6,4.6])stroke(c,[[a,-2.52],[a,1.74]],1.01,'#bf884b')
        for(let j=-3;j<4;j++)stroke(c,[[j,-1.5],[j,.78]],.24,'#744e32')
        c.restore()
      }
    }else if(task==='seal'||task==='drill'){
      const seal=task==='seal'
      params.left=[seal?-1.28:-3.84+beat*3,-16.26-beat*3]
      params.right=[seal?1.28:4.76-beat,-16.45+beat*(seal?-3:2.57)]
      if(seal)params.draw=()=>dot(c,0,-17.18-beat*3,1.65,2.05,'rgba(136,233,255,'+(.23+.5*beat)+')')
    }else if(task==='pat'){
      params.right=[5.5+2*beat,-13.1-3.18*beat,'palm']
    }
    artisan(c,images,person.kind,params)
    c.restore()
    if(task==='ladle'&&serving<5.6&&!lowMotion&&serving>1.17){
      const step=Math.min(1,(serving-1.17)*2.1)
      const slide=step*step*(3-2*step)
      c.save()
      c.translate(x+5+30*slide,y-43+13*slide);c.scale(3.57,3.57)
      c.globalAlpha=Math.min(1,step*3,5.6-serving)
      bowl(c,0,0,3.85,true)
      c.restore()
    }
  }
  return {draw,serve:()=>{pending=true}}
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
