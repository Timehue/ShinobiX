import {festivals,sky} from '../rhythm.js'
import {customs,host} from './cast.js'
import {tales} from './stories.js'
import {body,icon,label,safe,sub,tile} from './ui.js'

// City projects use the existing supplies ledger. The other contributors
// are local residents, so a lone traveler can finish every project.
export const traditions={
  frostfang:{project:'Lantern watch',craft:'Iceglass',shade:'#90efff',vista:0,
    detail:'Hang blue glass lamps at the gate to guide the night patrol home.',
    tales:['The keeper sent both bowls back clean. Even the new sentry ate the trout.','They passed the broth down the line. Every bridge lamp is burning again.']},
  stormveil:{project:'Signalmakers',craft:'Storm silk',shade:'#6ee1f6',vista:0,
    detail:'Raise a pair of signal pennants for the fishing crews coming ashore.',
    tales:['The crew saw three flashes through the fog. Your rope held.','A little girl from the fishing boat wears your blue cord in her hair.']},
  'ashen-leaf':{project:'Millers’ welcome',craft:'Cedar leaf',shade:'#ace88c',vista:1,
    detail:'Put up cedar lanterns for the mill hands on the road to the gate.',
    tales:['You should see the kits asleep under their new cedar roof.','The old den is dry. The saplings are drinking from your channel.']},
  moonshadow:{project:'Singers’ walk',craft:'Violet silk',shade:'#ebaaff',vista:1,
    detail:'Tie violet lanterns over the road for the singers walking home.',
    tales:['That window across the canal? The singer opens it for you now.','The token is gone. A silk ribbon in the window is all the thanks you’ll get.']},
  central:{project:'Golden procession',craft:'Sunstone',shade:'#ffd771',vista:1,
    detail:'Raise the gold standards of the tower guard at the capital gate.',
    tales:['Even the gate captains stop to hear your brass bell ring.','That climber owes you a walk down the silver stair. We heard every echo.']}
}

export function standing(key,town){
  const craft=traditions[key].craft
  const visits=Math.min(3,town.visited.length)
  const story=town.stage
  const supply=Math.min(2,town.duty)
  const score=visits+story+supply
  const title=score>=8?craft+' Keeper':score>=5?'Trusted neighbor':score>=2?'Familiar face':'New arrival'
  return {score,title,visits,story,supply}
}

export function greeting({key,id,person,book,pack}){
  const {town,p}=book,q=tales[key]
  const regular=town.visits[id]>1,hero=town.stage===3
  if(id==='cafeteria'&&town.lastMeal){
    const dish=pack.meals.find(m=>m.id===town.lastMeal)
    if(dish)return 'I saved you a seat. '+dish.name+' again, or something different?'
  }
  if((id==='shop'||id==='grand-marketplace')&&town.lastTrade){
    const trade=town.lastTrade,item=pack.stock[trade.id]
    if(item)return trade.sell&&p.buyback[trade.id]?'Changed your mind about the '+item.name+'? I kept it for you.':
      'Welcome back. How did the '+item.name+' work out on the road?'
  }
  if(hero&&q.stops.includes(id))return traditions[key].tales[town.choice]
  if(town.stage>0&&q.stops[town.stage]===id)return town.stage===2?
    'There you are. I heard you had something for me.':'I got word from '+host(key,q.stops[0]).name+'. Let’s get you ready.'
  if(id==='home'&&p.activePet)return customs[p.activePet].name+' heard your footsteps before I did.'
  if(p.wins[id])return 'The crowd remembers you. Ready to defend your last win?'
  if(id==='hospital'&&regular&&p.hp===200)return 'Good color in your cheeks today. Keep a bowl of broth in you.'
  if(regular&&town.pledged&&id==='clan-hall')return 'Welcome back to House '+customs[key].house+'. Your seat is free.'
  if(regular&&standing(key,town).score>=8)return 'The '+traditions[key].craft+' Keeper! We’ve kept a place for you.'
  if(regular&&town.duty>=2)return 'I saw the lights at the gate on my way here. You helped put them up.'
  if(regular&&town.stage&&town.stage<3)return 'Still on the road? '+host(key,q.stops[town.stage]).name+' has been asking for you.'
  return regular?'Good to see you again. '+person.line:person.line
}

export function streetGreeting(key,book,person){
  const {town,p}=book
  if(!person.line?.includes(' · ')||person.guest)return person.line
  const label=person.line.split(' · ')[0]+' · '
  const turns=town.friends[person.index]=(town.friends[person.index]||0)+1
  book.save()
  // Keep the handoff lines and the resident's own local hint in rotation.
  if(person.load||person.relay||turns%3===0)return person.line
  const rank=standing(key,town)
  if(rank.score===8&&turns%3===2)return label+'The '+rank.title+' walks with us. We’ll keep a light for you.'
  if(town.stage===3){
    if(turns%3===1&&(person.index%3===0||turns>1))return label+traditions[key].tales[town.choice]
    if(turns%3===2&&town.duty>=2)return label+'The gate watch lit a lamp for you. You earned it.'
  }
  if(town.stage&&turns%3===1)return label+host(key,tales[key].stops[town.stage]).name+' is waiting for you.'+(p.markers?' Look for the gold mark.':'')
  if(turns>1){
    if(p.activePet&&p.follow)return label+'Hello again. And look who’s here! Is '+customs[p.activePet].name+' still fond of treats?'
    if(town.duty===1)return label+'Thanks for the rations. We’re working on the gate together.'
    if(p.wins['battle-arena'])return label+'I saw you win in the ring. Show me that guard sometime.'
    return label+'Back again? '+person.line.slice(label.length)
  }
  return person.line
}

export function donate(ctx){
  const {book,key,respond}=ctx,{town}=book
  if(town.duty>=2||book.count('ration-pack')<1)return
  const error=book.donateSupply('ration-pack')
  if(error)return respond(error,'paper',true)
  const message=town.duty===2?traditions[key].project+' complete · +10 points':
    'The gate watch matched your ration · +10 points'
  respond(book.note(message),town.duty===2?'chapter-seal':'paper',true)
}

export function commons(ctx){
  const {key,book,button,respond}=ctx,{town,p}=book
  const {title,score,visits,story,supply}=standing(key,town)
  const {project,detail,craft}=traditions[key]
  const guest=book.visitor(),market=key==='central'?'grand-marketplace':'shop'
  const seal=p.badge===key,home=p.decor===key
  const [event,,wish]=festivals[sky(Date.now()).season]
  function change(what,remove){
    p[what]=remove?'':key
    respond(book.note(remove?'Stowed the '+craft+' crest.':what==='decor'?'Hung the '+craft+' crest at Home.':'Wearing the '+craft+' crest.'),'paper',true)
  }
  return '<div class="standing">'+icon('crest-'+key,'item')+'<div>'+label(title,score+' / 8')+
    '<div class="renown" aria-hidden="true">'+Array.from({length:8},(_,i)=>'<i class="'+(i<score?'filled':'')+'"></i>').join('')+'</div></div></div>'+
    sub('Places '+visits+'/3 · Request '+story+'/3 · Contributions '+supply+'/2')+
    label(project,supply===2?'Complete':supply*2+' / 4 rations')+
    (supply===2?body('The new lights are up at the gate. The watch remembers your help.'):
      body(detail)+sub('The watch matches each of your first two rations.'))+
    tile('rations','Village stores',town.duty+' donated · '+book.count('ration-pack')+' in your pack',
      button('donate',supply===2?'Funded':'Give 1',()=>donate(ctx),'brass',supply===2||book.count('ration-pack')<1))+
    (guest&&ctx.id!==market?tile('shop',guest.name+' from '+guest.from,'Visiting the '+ctx.names[market],
      button('find-guest','Visit',()=>ctx.route(market))):'')+
    label(event,'Seasonal gathering')+
    (town.festival===event?sub('Your wish hangs among the lanterns at the gate.'):
      button('tie-wish',wish,()=>{
        town.festival=event
        respond(book.note(event+' · The watch hung your wish at the gate.'),'paper',true)
      },'wide'))+
    label(craft+' keepsakes')+
    (story===3?button('decor',home?'Take down the home crest':'Hang the crest at Home',()=>change('decor',home),'wide'):
      sub('Finish “'+safe(tales[key].title)+'” to unlock a crest for your courtyard.'))+
    (score===8?button('badge',seal?'Remove the '+craft+' insignia':'Wear the '+craft+' insignia',()=>change('badge',seal),'brass wide'):
      sub('Earn all eight marks to wear the local insignia on your travels.'))
}
