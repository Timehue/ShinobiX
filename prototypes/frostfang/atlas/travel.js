import {alerts,signals} from './inside/dispatch.js'
import {host} from './inside/cast.js'
import {safe} from './inside/ui.js'

const star='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 3.15 6.5 7.1 1-5.1 5.1 1.2 7.1L12 18.3l-6.35 3.4 1.2-7.1-5.1-5.1 7.1-1z"/></svg>'
export function favoriteButton(el,book,id,name){
  const on=book.town.pins.includes(id)
  el.title=(on?'Remove from favorites':'Add to favorites')+' · '+name
  el.setAttribute('aria-pressed',String(on))
  el.setAttribute('aria-label',el.title)
  if(!el.firstElementChild)el.innerHTML=star
  el.onclick=()=>{
    book.pin(id)
    favoriteButton(el,book,id,name)
  }
}

export function travelPanel({layout,book,scene,names,crest,pack,stop,walk,visit,blocked}){
  const {key,doors}=layout
  const access=document.createElement('button')
  access.id='travel'
  access.innerHTML=star+'<span>Travel</span>'
  access.title='Favorites & quick travel (F)'
  access.setAttribute('aria-label',access.title)
  access.setAttribute('aria-haspopup','dialog')
  document.querySelector('#view').before(access)
  const box=document.createElement('dialog')
  box.id='travel-panel'
  box.setAttribute('aria-labelledby','travel-title')
  box.innerHTML='<div class="travel-head"><img alt=""><div><small>'+safe(layout.title)+'</small><h2 id="travel-title">Quick travel</h2></div>'+
    '<button aria-label="Return to street">×</button></div><p></p><div class="itinerary"></div>'
  box.querySelector('img').src=crest
  box.querySelector('button').onclick=()=>box.close()
  const list=box.querySelector('.itinerary')
  document.body.append(box)
  function render(focus){
    const {visited,pins}=book.town
    const notices=book.p.alerts?alerts(book,key):{}
    const rows=[]
    const index=new Map(doors.map(d=>[d.id,d]))
    const known=id=>visited.includes(id)&&index.has(id)
    const saved=pins.filter(known)
    const others=doors.map(d=>d.id).filter(id=>known(id)&&!saved.includes(id))
    const newPlaces=doors.map(d=>d.id).filter(id=>!known(id))
    box.querySelector('.travel-head button').setAttribute('aria-label',scene.classic?'Return to menu':'Return to street')
    box.querySelector('p').textContent=scene.classic?'Star a favorite after your first visit to keep it at the top.':visited.length?
      (visited.length+' of '+doors.length+' discovered · Star a favorite to keep it at the top.'):
      'Walk to a building and step inside to unlock instant visits.'
    for(const [title,ids] of [['Favorites',saved],['Discovered',others],[scene.classic?'Other destinations':'Explore on foot',newPlaces]]){
      if(!ids.length)continue
      rows.push('<h3>'+title+'</h3>')
      for(const id of ids){
        const info=signals[notices[id]],role=host(key,id)
        const pin=known(id)?'<button class="place-star" data-pin="'+id+'" aria-pressed="'+saved.includes(id)+
          '" aria-label="'+(saved.includes(id)?'Unstar ':'Star ')+safe(names[id])+'">'+star+'</button>':
          '<span class="unvisited"><img alt="" src="'+pack.art[role.icon]+'"></span>'
        const sub=info?'<small style="color:'+info.color+'"><svg viewBox="0 0 24 24"><path d="'+info.path+'"/></svg>'+info.name+'</small>':
          '<small>'+(id==='village-home'?'Idle practice':role.name)+'</small>'
        rows.push('<div class="travel-stop">'+pin+'<div><strong>'+safe(names[id])+'</strong>'+sub+'</div>'+
          (scene.classic?'<button class="fast" data-walk="'+id+'">Open</button>':
          '<button data-walk="'+id+'" aria-label="Walk to '+safe(names[id])+'">Walk</button>'+
          (known(id)?'<button class="fast" data-visit="'+id+'" aria-label="Visit '+safe(names[id])+'">Visit</button>':''))+'</div>')
      }
    }
    list.innerHTML=rows.join('')
    if(focus)list.querySelector('[data-pin="'+focus+'"]')?.focus()
    else list.scrollTop=0
  }
  box.onclick=e=>{
    if(e.target===box){box.close();return}
    const tap=e.target.closest('button')
    if(!tap||scene.outside)return
    const {pin,walk:walking,visit:fast}=tap.dataset
    if(pin){
      book.pin(pin)
      render(pin)
      return
    }
    const door=doors.find(d=>d.id===(walking||fast))
    if(!door||fast&&!book.town.visited.includes(fast))return
    box.close()
    if(fast)visit(door)
    else walk({x:door.x,y:door.y+17},door)
  }
  access.onclick=()=>{
    if(scene.outside||blocked())return
    stop();render();box.showModal()
  }
  return box
}

// Draw only current signals, with the icon and tint conveying the same
// information. Never replace the existing door, sign or touch target.
const symbols=new Map()
export function drawAlerts(c,scene,signs){
  if(!scene.signals)return
  for(const s of signs){
    const flag=scene.signals[s.target?.id]
    if(!flag)continue
    const r=scene.wide&&s.h<23?6.8:10.5
    const {path,color}=signals[flag]
    if(!symbols.has(flag))symbols.set(flag,new Path2D(path))
    let x=s.x,y=s.y-s.h*.48-r*.7
    // Compact phone maps can stack the next row directly over this roof.
    // Shift a seal to a free end of the plate instead of covering text.
    const free=(x,y)=>y>=r&&!signs.some(o=>o!==s&&Math.abs(x-o.x)<o.w*.47+r&&Math.abs(y-o.y)<o.h*.39+r)
    if(!free(x,y)){
      if(free(x+s.w*.36,y))x+=s.w*.36
      else if(free(x-s.w*.36,y))x-=s.w*.36
      else y=s.y+s.h*.45+r*.74
    }
    s.alert={x,y,r:r+4}
    c.save()
    c.translate(Math.round(x),Math.round(y))
    c.beginPath();c.arc(0,0,r,0,Math.PI*2)
    c.fillStyle='#13131c';c.fill()
    c.strokeStyle=color;c.lineWidth=1.35;c.stroke()
    c.scale(r/14.5,r/14.5);c.translate(-12,-12)
    c.lineJoin='round';c.lineCap='round';c.lineWidth=2.6
    c.stroke(symbols.get(flag))
    c.restore()
  }
}
