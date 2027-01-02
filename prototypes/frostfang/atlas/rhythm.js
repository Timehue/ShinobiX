// Lighting takes its cue from local time. The market changes once per UTC
// day, independently of the player's lighting preview and system motion setting.
export function sky(now,preference){
  const date=new Date(now),h=date.getHours()+date.getMinutes()/60
  const hour=({day:12,dusk:18.5,night:23})[preference]??h
  const distance=Math.abs(12-hour)
  const night=Math.min(1,Math.max(0,(distance-5.8)/2))
  const amber=Math.max(0,1-Math.abs(distance-6.5)/1.5)
  const season=Math.floor((date.getMonth()+1)%12/3)
  return {hour,night,amber,season,late:night>.62}
}

export const festivals=[
  ['First snow','#bdeaff','Tie a wish for a safe winter crossing.'],
  ['Blossom tide','#ffb8d4','Tie a wish for new beginnings.'],
  ['Firefly night','#f8df69','Tie a wish to light a traveler’s way.'],
  ['Harvest moon','#ff9859','Tie a wish for a full storehouse.']
]

// Follow the footprints, including turns around corners. A direct chase can
// cut across a canal or clip a wall. A bounded trail also handles a U-turn.
export function following(nav){
  let chain=[],length=0
  const pet={companion:true,phase:0,flip:false,x:0,y:0}
  function reset(hero){
    chain=[]
    length=0
    const near=[[-21,13],[21,13],[-18,-13],[17,-12],[0,24],[0,-23]]
      .map(([dx,dy])=>({x:hero.x+dx,y:hero.y+dy}))
      .find(p=>nav.clear(hero,p))
    if(near)chain.push(near)
    chain.push({x:hero.x,y:hero.y})
    length=near?Math.hypot(near.x-hero.x,near.y-hero.y):0
    Object.assign(pet,chain[0],{moving:false})
  }
  function follow(hero){
    const last=chain.at(-1)
    if(!last){reset(hero);return pet}
    const moved=Math.hypot(hero.x-last.x,hero.y-last.y)
    if(moved>32){reset(hero);return pet}
    if(moved<.08){pet.moving=false;return pet}
    chain.push({x:hero.x,y:hero.y})
    length+=moved
    let toWalk=Math.max(0,length-26)
    const before=pet.x
    pet.moving=toWalk>.03
    pet.phase+=toWalk/19
    while(toWalk>0&&chain.length>1){
      const a=chain[0],b=chain[1],d=Math.hypot(b.x-a.x,b.y-a.y)
      if(toWalk<d){
        a.x+=(b.x-a.x)*toWalk/d
        a.y+=(b.y-a.y)*toWalk/d
        length-=toWalk
        break
      }
      chain.shift()
      length-=d
      toWalk-=d
    }
    Object.assign(pet,chain[0])
    if(Math.abs(pet.x-before)>.04)pet.flip=pet.x<before
    return pet
  }
  return {reset,follow}
}

// Companion bitmaps and the optional insignia are decoded only after use.
export function streetLife(scene,nav,pack,crests){
  const {book,layout,player}=scene,{p}=book
  const trail=following(nav)
  let restored=book.town.stage===3
  let lastCheck=-Infinity,lighting,selected='',badge='',wasOutside=false
  const partner=new Image(),crest=new Image(),kit=new Image(),sprites=new Image()
  function refresh(ms){
    if(ms-lastCheck>=15000||lighting!==p.lighting){
      lighting=p.lighting
      scene.sky=sky(Date.now(),lighting)
      lastCheck=ms
    }
    if(badge!==p.badge){
      badge=p.badge
      if(badge&&Object.hasOwn(crests,badge))crest.src=crests[badge]
    }
    scene.badge=badge&&crest.complete&&crest.naturalWidth?crest:null
    const next=p.follow&&!scene.outside?p.activePet:''
    if(selected!==next||scene.outside!==wasOutside){
      selected=next
      wasOutside=scene.outside
      if(selected&&Object.hasOwn(crests,selected)){
        partner.src=pack.art['pet-'+selected]
        trail.reset(player)
      }
    }
    scene.partner=selected?trail.follow(player):null
    if(scene.partner){
      scene.partner.img=partner
      scene.partner.reverse=selected==='central'||selected==='moonshadow'
    }
    if(!restored&&book.town.stage===3){
      restored=true
      scene.restoredAt=ms
    }
    if(book.town.stage===3&&!scene.gifts&&['ashen-leaf','central','frostfang'].includes(layout.key)){
      sprites.src=pack.art.homecoming
      scene.gifts=sprites
    }
    if(layout.key==='ashen-leaf'&&book.town.stage===3&&!scene.kit){
      kit.src=pack.art['pet-ashen-leaf']
      scene.kit=kit
    }
  }
  return {refresh,reset:()=>{trail.reset(player);lastCheck=-Infinity}}
}
