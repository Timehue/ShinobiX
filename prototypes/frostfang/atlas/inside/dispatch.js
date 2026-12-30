import {tales} from './stories.js'
import {safe,tile} from './ui.js'

// Only the offline character's own progress creates signals. Rebuilding
// them at a doorway (or day change) keeps the street paint loop passive.
const raiders={
  frostfang:'Ice pass raider',stormveil:'Reef smuggler','ashen-leaf':'Mill poacher',
  moonshadow:'Canal prowler',central:'Court infiltrator'
}
export const watchPost=key=>key==='central'?'arena-district':'battle-arena'
export const parcelPost=key=>key==='central'?'council-hall':'clan-hall'
export const signals={
  parcel:{name:'Daily gift available',short:'Daily gift',color:'#ebbcff',path:'M3 9h18v4H3ZM5 13v8h14v-8M12 9v12M12 9C1 8 6-2 12 9 18-2 23 8 12 9Z'},
  delivery:{name:'Mission reward ready',short:'Turn in',color:'#ffda66',path:'M5 3h14v18l-7-4-7 4ZM8 10l3 3 5-6'},
  report:{name:'Training complete',short:'Training log',color:'#8cebb7',path:'M3 12l6 6L21 5'},
  raid:{name:'Under attack',short:'Defend',color:'#ff8b75',path:'M12 2l9 4v5q0 6-9 11-9-5-9-11V6zM12 7v5m0 3v.6'}
}
export function alerts(book,key){
  const {town}=book
  const result={}
  if(town.parcel!==book.today().date)result[parcelPost(key)]='parcel'
  if(town.stage===2)result[tales[key].stops[2]]='delivery'
  for(const id of Object.keys(town.reports))result[id]='report'
  if(town.raid)result[watchPost(key)]='raid'
  return result
}
export function scout(book,key){
  const {town}=book,day=book.today().date
  if(town.raid||town.watchDay===day)return ''
  town.raid=raiders[key];town.watchDay=day
  return ' · '+town.raid+' spotted. Defend at the arena.'
}
export function claimParcel(book,key,id){
  const {town}=book,day=book.today().date
  if(id!==parcelPost(key)||town.parcel===day)return ''
  town.parcel=day
  book.add('ration-pack')
  return book.note('Daily supplies · +1 ration pack')
}

// The attack is a solo encounter discovered on a patrol. It cannot change
// the real Town Hall war state or take anything from an absent player.
export function dispatch({book,key,id,button,state,respond,render}){
  if(state.fight||state.row)return ''
  const {town}=book
  const flag=alerts(book,key)[id]
  if(flag==='parcel')return tile('reward','Daily supplies','One ration pack · Renews at 00:00 UTC',
    button('claim-gift','Collect',()=>{
      const message=claimParcel(book,key,id)
      if(message)respond(message,'chapter-seal',true)
    },'brass'),'dispatch')
  if(flag==='report')return tile('scroll','Training complete',safe(town.reports[id]),
    button('read-report','Read',()=>{
      const line=town.reports[id]
      delete town.reports[id]
      respond(book.note('Filed · '+line),'paper')
    }),'dispatch')
  if(flag==='raid')return tile('guard','Under attack · Solo',safe(town.raid)+' · Defend the gate for free',
    button('defend','Defend',()=>{
      if(!town.raid)return
      state.fight={foe:town.raid,max:28,life:28,hp:36,focus:1,round:0,defense:true,
        info:'Protect the gate. A win sends the raider back to the outskirts.',outcome:''}
      render()
    },'brass'),'dispatch danger')
  return ''
}
