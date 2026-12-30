// Separate save for the offline walk. All prices and inventory changes here
// are local to Five Gates. Nothing calls account, shop or reward endpoints.
const saveKey='five-gates:open-doors:v1'
export const bars={hp:200,chakra:120,stamina:120}
export const statNames=['Strength','Speed','Intelligence','Willpower']
export const practices={
  fishing:['Fishing','fishing',25,69],mining:['Mining','mining',73,51],
  harvesting:['Harvesting','harvesting',65,70],vanguard:['Vanguard','vanguard',22,48],
  healer:['Healer','healer',62,42],jutsu:['Jutsu Training','scroll',47,34],
  hunter:['Hunter','roleTracker',47,34],pet:['Pet Training','petHome',75,40],
  petTamer:['Pet Tamer','petTamer',75,40]
}
const day=now=>new Date(now).toISOString().slice(0,10)
const blankDay=now=>({date:day(now),elapsed:0,earned:0,credit:{},cooked:0})
export const blankTown=()=>({stage:0,choice:0,read:0,pledged:false,donated:0,rumor:0,visited:[],duty:0})
export function initial(now=Date.now()){
  return {wallet:32000,vault:5000,hp:92,chakra:47,stamina:65,
    bag:{'thrown-shuriken':3,'pet-treat':3,'item-defense-pill':1,'gather-river-fish':16,
      'gather-river-fish-fine':8,'gather-river-fish-superior':8,'gather-river-fish-pristine':8,
      'gather-field-herb':10,'gather-heartwood-bark':6,'gather-ember-ore':5,'hunt-beast-meat':6,'gather-timber':2,
      'ration-pack':3,key:3},daily:blankDay(now),skills:{},stats:[6,7,5,6],techniques:{},bond:{},activePet:'',
    equipment:{},chapters:{},awakened:'',towers:0,wins:{},points:0,stamps:[],sound:false,log:[],cards:0}
}

export function ledger(pack,key,clock=Date.now,storage){
  let persistent=true,p
  try{
    storage??=window.localStorage
    const raw=storage.getItem(saveKey)
    if(raw)p=JSON.parse(raw)
  }catch{persistent=false}
  if(!p?.daily?.date||!p?.bag||!p?.chapters||!Array.isArray(p?.log))p=initial(clock())
  const town=p.chapters[key]??=blankTown()
  // Keep existing preview saves. Every receipt and local friendship belongs
  // to the same character as the inventory it describes.
  town.visits??=Object.fromEntries(town.visited.map(id=>[id,1]))
  town.friends??={}
  town.reports??={}
  town.pins??=[]
  p.alerts??=true
  p.favorites??=[]
  p.buyback??={}
  // A single preference covers every gate. Older saves open on the street.
  if(p.villageView!=='menu')p.villageView='walk'
  p.effects??='auto'
  p.lighting??='local'
  p.assist??=true
  p.markers??=true
  p.follow??=true
  const count=id=>p.bag[id]??0
  const add=(id,n=1)=>p.bag[id]=count(id)+n
  const sum=ids=>ids.reduce((n,id)=>n+count(id),0)
  function save(){
    if(persistent)try{storage.setItem(saveKey,JSON.stringify(p))}catch{persistent=false}
  }
  function note(message){
    p.log.unshift(message)
    p.log.length=Math.min(40,p.log.length)
    save()
    return message
  }
  function today(at=clock()){
    if(day(at)!==p.daily.date)p.daily=blankDay(at)
    return p.daily
  }
  // The project at the counter and donations in Town Hall take supplies
  // from the same pack. Count a donated ration towards the gate only once.
  function donateSupply(id){
    const day=today()
    const {materials,supplies,materialsCap,supplyCap}=pack.stores
    const amount=Object.hasOwn(supplies,id)?supplies[id]:0
    const points=Object.hasOwn(materials,id)?materials[id]:0
    if(!count(id)||(!amount&&!points))return 'Choose a supply you have in your pack.'
    if((day.rationsGiven??0)+amount>supplyCap||(day.materialsGiven??0)+points>materialsCap)
      return 'That donation would exceed today’s limit.'
    const treasury=town.treasury??={ryo:0,provisions:0,materialPoints:0}
    add(id,-1)
    treasury.provisions+=amount
    treasury.materialPoints+=points
    day.rationsGiven=(day.rationsGiven??0)+amount
    day.materialsGiven=(day.materialsGiven??0)+points
    town.contribution=(town.contribution??0)+5
    if(id==='ration-pack'&&town.duty<2){
      town.duty++
      p.points+=10
    }
    return ''
  }
  function spend(ids,qty){
    for(const id of ids){
      const use=Math.min(qty,count(id))
      add(id,-use)
      if((qty-=use)===0)break
    }
  }
  function visit(id){
    if(!town.visited.includes(id))town.visited.push(id)
    town.visits[id]=Math.min(9999,(town.visits[id]??0)+1)
    save()
  }
  function pin(id){
    if(!town.visited.includes(id))return false
    const pinned=town.pins.includes(id)
    if(pinned)town.pins=town.pins.filter(k=>k!==id)
    else town.pins.unshift(id)
    save()
    return !pinned
  }
  function favorite(id){
    if(!Object.hasOwn(pack.stock,id))return ''
    const was=p.favorites.includes(id)
    if(was)p.favorites=p.favorites.filter(k=>k!==id)
    else p.favorites.push(id)
    return note(pack.stock[id].name+(was?' can be sold again.':' protected from sale.'))
  }
  function buyBack(id,qty){
    const receipt=p.buyback[id]
    if(!Object.hasOwn(pack.stock,id)||!receipt||!Number.isSafeInteger(qty)||qty<1||qty>99||qty>receipt.qty)
      return 'Select a previous sale.'
    const amount=receipt.price*qty
    if(!Number.isSafeInteger(amount)||amount<1||amount>p.wallet)return 'Check your balance.'
    p.wallet-=amount
    receipt.qty-=qty
    if(!receipt.qty)delete p.buyback[id]
    add(id,qty)
    return note('Reclaimed '+qty+' × '+pack.stock[id].name+'  ·  −'+amount.toLocaleString('en-US')+' ryo')
  }
  function visitor(){
    // The traveling stall brings one out-of-town item at catalog price.
    // Its goods remain available at their regular shops on other days.
    const today=Math.floor(clock()/86400000),capital=key==='central'
    const stops=['frostfang','stormveil','ashen-leaf','moonshadow']
    const stop=today%stops.length
    if(!capital&&key!==stops[stop])return null
    const wares=capital?['item-smoke-bomb','potion-rejuvenation','shinobi-vest','tool-basic-fishing-pole']:
      ['pve-loyal-companion-bell','schematic-rare-armor','pve-hunters-bond-harness','schematic-rare-weapon']
    return {id:wares[(capital?today:Math.floor(today/4))%wares.length],
      name:capital?['Aki','Kaya','Nao','Rin'][stop]:'Suzu',from:capital?['FrostFang','Stormveil','Ashen Leaf','Moonshadow'][stop]:'Central'}
  }
  function trade(id,qty,sell=false,guest=false){
    const item=pack.stock[id]
    const shelf=pack.shelves[key==='central'?'central':'village']
    if(!Object.hasOwn(pack.stock,id)||!item||!Number.isSafeInteger(qty)||qty<1||qty>99||(!sell&&(guest?visitor()?.id!==id:!shelf.includes(id))))return 'Choose an item on the shelf.'
    const amount=(sell?item.sell:item.cost)*qty
    if(sell&&p.favorites.includes(id))return 'This favorite is protected from sale.'
    if(sell&&(!amount||count(id)<qty))return 'Only gear in your pack can be sold.'
    if(!sell&&p.wallet<amount)return 'You need more ryo for this order.'
    if(sell){
      // Keep one line per item until it is reclaimed, including after travel.
      const receipt=p.buyback[id]??={price:item.sell,qty:0}
      if(receipt.price!==item.sell)return 'Reclaim the previous sale first.'
      receipt.qty+=qty
    }
    if(!guest)town.lastTrade={id,sell}
    p.wallet+=sell?amount:-amount
    add(id,sell?-qty:qty)
    return note((sell?'Sold ':'Bought ')+qty+' × '+item.name+'  ·  '+(sell?'+':'−')+amount.toLocaleString('en-US')+' ryo')
  }
  function transfer(amount,withdraw){
    const from=withdraw?'vault':'wallet',to=withdraw?'wallet':'vault'
    if(!Number.isSafeInteger(amount)||amount<1||amount>p[from])return 'Choose an amount within your balance.'
    p[from]-=amount
    p[to]+=amount
    return note((withdraw?'Withdrew ':'Deposited ')+amount.toLocaleString('en-US')+' ryo')
  }
  function recovery(meal){
    return Object.fromEntries(Object.entries(bars).map(([id,cap])=>
      [id,Math.min(cap-p[id],Math.max(meal[id],Math.floor(cap*meal[id+'Pct']/100)))]))
  }
  function order(id){
    const meal=pack.meals.find(m=>m.id===id)
    if(!meal||p.wallet<meal.cost)return 'There isn’t enough ryo for that meal.'
    const gain=recovery(meal)
    if(!Object.values(gain).some(Boolean))return 'You’re already full. Try packing rations for the road.'
    town.lastMeal=id
    p.wallet-=meal.cost
    for(const stat of Object.keys(bars))p[stat]+=gain[stat]
    return note(meal.name+'  ·  +'+gain.hp+' HP, +'+gain.chakra+' chakra, +'+gain.stamina+' stamina')
  }
  function ingredients(recipe){
    const herb=['gather-field-herb']
    return [[recipe.materials,recipe.materialCount??1],[herb,recipe.herbs],[pack.fuels,recipe.fuel]]
  }
  function cookingBlock(recipe){
    if(today().cooked+recipe.rations>pack.limit)return 'Daily limit'
    if(p.wallet<recipe.ryo)return 'Low ryo'
    if(ingredients(recipe).some(([ids,n])=>sum(ids)<n))return 'Missing supplies'
    return ''
  }
  function cook(id){
    const recipe=pack.recipes.find(r=>r.id===id)
    if(!recipe||cookingBlock(recipe))return 'Check the ingredients and today’s ration limit.'
    for(const [ids,n] of ingredients(recipe))spend(ids,n)
    p.daily.cooked+=recipe.rations
    p.wallet-=recipe.ryo
    add('ration-pack',recipe.rations)
    return note(recipe.name+'  ·  +'+recipe.rations+' rations packed')
  }

  // Settle only time actually spent at Home. Keep each skill's fractional
  // credit across switches, without carrying yesterday's allowance forward.
  let active='',startedAt=0,cursor=clock(),hidden=false,lastSaved=cursor
  const {minutes,xpPerHour,xpLimit,backgroundPercent}=pack.base
  const rate=()=>xpPerHour*(hidden?backgroundPercent:100)
  const unit=3600000*100
  const left=()=>Math.max(0,minutes*60000-p.daily.elapsed)
  function tick(at=clock()){
    if(!active){today(at);return}
    if(at<=cursor)return
    const d=today(at)
    if(day(cursor)!==d.date)cursor=Date.parse(d.date+'T00:00:00Z')
    const elapsed=Math.min(at-cursor,left())
    const value=(d.credit[active]??0)+elapsed*rate()
    const xp=Math.min(xpLimit-d.earned,Math.floor(value/unit))
    d.credit[active]=value%unit
    d.earned+=xp
    d.elapsed+=elapsed
    d.time??={};d.xp??={}
    d.time[active]=(d.time[active]??0)+elapsed
    d.xp[active]=(d.xp[active]??0)+xp
    p.skills[active]=(p.skills[active]??0)+xp
    cursor=at
    if(d.earned===xpLimit||left()===0){
      p.lastSession={skill:active,xp:(p.skills[active]??0)-startedAt}
      active=''
      note('Home practice finished for today.')
    }else if(xp||at-lastSaved>5000){lastSaved=at;save()}
  }
  function practice(skill='',isHidden=false){
    tick()
    if(skill&&(!pack.skills.includes(skill)||!left()||p.daily.earned>=xpLimit))return 'No practice time left today.'
    const before=active
    if(before&&before!==skill)p.lastSession={skill:before,xp:(p.skills[before]??0)-startedAt}
    if(skill&&skill!==before){
      p.lastPractice=skill
      startedAt=p.skills[skill]??0
    }
    active=skill
    hidden=isHidden
    cursor=clock()
    if(!before&&!active)return ''
    return note(active?practices[active][0]+' practice started.':practices[before][0]+' practice stopped.')
  }
  function visibility(value){tick();hidden=value;save()}
  return {p,town,sum,count,add,donateSupply,note,save,today,visit,pin,visitor,trade,favorite,buyBack,transfer,recovery,order,ingredients,cook,cookingBlock,
    get persistent(){return persistent},practice,tick,visibility,left,get active(){return active},
    get nextXp(){return active?Math.ceil((unit-(p.daily.credit[active]??0))/rate()):0},
    get rate(){return rate()/100}}
}
