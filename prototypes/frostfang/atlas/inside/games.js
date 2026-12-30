import {customs} from './cast.js'
import {statNames} from './ledger.js'
import {bar,body,icon,label,pin,sub,tile,wallet} from './ui.js'

// A short, readable fight for each venue. The enemy reveals its next move
// before the player chooses. Stats, techniques, pets and gear carry over.
const quantity=(n,noun)=>n+' '+noun+(n===1?'':'s')
const bouts={
  'battle-arena':[['Open spar','Courtyard rival',26],['Veteran bout','Ring champion',44]],
  'arena-district':[['Challenge hall','Gate captain',35],['Tournament','Gold finalist',57]],
  'world-boss-clearing':[['Weekly hunt','Ashen drake',58],['Roaming hunt','Hollow Beast',66]],
  'relic-dungeons':['Embers','Rain','Wind','Stone','Lightning'].map((s,i)=>['Vault of '+s,s+' warden',39+i*2]),
  'pet-colosseum':[['Companion bout','Bronze jackal',29],['Pack challenge','Storm pack',45]],
  'celestial-tower':[['Solo climb','Bell sentinel',29],['Squad Spire','Twin sentinels',48],['Story floor','Keeper of echoes',45]]
}
export const arenas=Object.keys(bouts)
export function duel(ctx){
  const {key,id,button,book,respond,state,render,tabs}=ctx,{p}=book
  const f=state.fight,pet=id==='pet-colosseum',vault=id==='relic-dungeons',tower=id==='celestial-tower'
  const companion=p.activePet||key
  const who=pet?customs[companion].name:'You'
  if(!f){
    const header=tabs(['Challenges','Records'])
    if(state.tab==='Records'){
      return header+tile('crown','Victories here',quantity(p.wins[id]||0,'bout')+' won')+
        tile('reward','All victories',quantity(Object.values(p.wins).reduce((a,b)=>a+b,0),'win')+' · '+quantity(p.points,'point'))+
        (tower?tile('gate','Tower progress',quantity(p.towers,'floor')+' cleared'):'')+
        sub(p.wins[id]?'The referee has recorded your last win.':'Win a match to put your name on this board.')
    }
    return header+label(tower?'Floor '+(p.towers+1):vault?'Keys · '+book.count('key'):pet?who+' · Bond '+(p.bond[companion]||0):'Choose your opponent',wallet(p))+
      bouts[id].map(([name,foe,hp],i)=>{
        const max=hp+(tower?Math.min(24,p.towers*2):0)
        return tile(pet?'pet-'+companion:vault?'key':tower?'crown':'arena',name,foe+' · '+max+' HP',button('bout-'+i,vault?'Use key':'Enter',()=>{
          if(vault){if(!book.count('key'))return;book.add('key',-1)}
          p.stamina-=5
          book.save()
          state.fight={foe,max,life:max,hp:36,focus:1,round:0,info:'Read the stance and choose your move.',outcome:''}
          render()
        },'brass',p.stamina<5||(vault&&!book.count('key'))))
      }).join('')+sub((vault?'Each entry uses one Dungeon Key. ':'')+
        'Entry costs 5 stamina. You have '+p.stamina+'. '+(p.stamina<5?'Rest or use a ration from your pack.':'Leaving the match forfeits it.'))
  }
  const intent=[['Heavy blow',15],['Winding up',0],['Quick strike',7],['Winding up',0]][f.round%4]
  function play(move){
    const {stats,equipment,techniques}=p
    const talent=pet?Math.floor((p.bond[companion]||0)/2):Math.floor((stats[0]+stats[1]-13)/2)
    const gear=pet?equipment.pet:equipment.hand
    const extra=Math.min(6,talent+(gear?2:0))
    const magic=Math.min(6,Object.values(techniques).reduce((a,b)=>a+b,0)+(p.awakened?2:0)+Math.floor((stats[2]-5)/2))
    const damage=move==='guard'?2:move==='strike'?8+extra:17+magic+extra
    f.focus=move==='seal'?0:Math.min(2,f.focus+1)
    f.life=Math.max(0,f.life-damage)
    const taken=!f.life||move==='guard'?0:Math.max(0,intent[1]-(equipment.body?2:0)-Math.floor((stats[3]-6)/2))
    f.hp=Math.max(0,f.hp-taken)
    f.info=(move==='guard'?'Guarded. Countered for ':'Dealt ')+damage+' damage. Took '+taken+'.'
    f.round++
    if(!f.life||!f.hp){
      if(f.life){
        f.outcome='Defeat'
        book.note('Lost a bout against '+f.foe+'.')
      }else{
        const reward=200+f.max*5
        f.outcome='Victory  ·  +'+reward+' ryo'
        p.wins[id]=(p.wins[id]||0)+1
        p.wallet+=reward
        p.points+=f.max
        if(tower)p.towers++
        if(pet)p.bond[companion]=(p.bond[companion]||0)+1
        if(vault||id==='world-boss-clearing'){
          book.add('hunt-ember-scale',3)
          f.outcome+='  ·  3 Ember Scales'
        }
        if(pet)book.town.reports[id]=who+' · Bond +1'
        if(f.defense&&book.town.raid===f.foe){
          book.town.raid=''
          f.outcome+=' · Gate secured'
        }
        book.note(f.foe+' · '+f.outcome)
      }
    }
    respond('',!f.life?'chapter-seal':move==='guard'?'duel-ward':'duel-strike')
  }
  return label(f.foe,'Round '+(f.round+(f.outcome?0:1)))+bar(f.foe,f.life,f.max,'hp')+bar(who,f.hp,36,'stamina')+
    body(f.info)+(f.outcome?label(f.outcome)+button('rematch','Back to challenges',()=>{state.fight=null;render()},'wide brass'):
    label(intent[0]+' · '+intent[1]+' damage',pin('Focus',f.focus+'/2'))+
    '<div class="actions moves">'+['strike','guard','seal'].map((m,i)=>button(m,icon(['attack','guard','scroll'][i])+
      (pet?['Pounce','Brace','Howl']:['Strike','Guard','Jutsu'])[i],()=>play(m),'',i===2&&f.focus<2)).join('')+'</div>'+
    sub('Guard blocks all damage. Strike or guard builds focus. Spend two focus on a special attack.'))
}

export function cards(ctx){
  const {state,button,book,render,respond}=ctx
  if(!state.deck){
    state.deck=['elementWater','elementFire','elementEarth','elementWind']
    state.deck.push(...state.deck)
    for(let i=7;i>0;i--){
      const j=Math.floor(Math.random()*(i+1))
      ;[state.deck[i],state.deck[j]]=[state.deck[j],state.deck[i]]
    }
    state.found=[];state.hand=[];state.turns=0
  }
  const {found,hand}=state,done=found.length===8
  function turn(i){
    if(hand.length===2)hand.length=0
    hand.push(i)
    if(hand.length===2){
      state.turns++
      if(state.deck[hand[0]]===state.deck[i]){
        found.push(...hand)
        hand.length=0
      }
    }
    if(found.length===8){
      book.p.cards++;book.p.wallet+=350
      respond(book.note('Matched every seal · +350 ryo'),'chapter-seal')
    }else respond('','card-place')
  }
  return label('Match the seals',pin('Pairs',found.length/2+'/4'))+
    '<div class="tiles">'+state.deck.map((v,i)=>{
      const seen=found.includes(i),face=seen||hand.includes(i)
      const title=face?v.slice(7):'Turn tile '+(i+1)
      return button('tile-'+i,icon(face?v:'cardHall')+'<span class="spoken">'+title+'</span>',()=>turn(i),
        seen?'found':face?'chosen':'',seen||(hand.length===1&&face))
    }).join('')+'</div>'+
    sub(quantity(state.turns,'attempt')+' · '+quantity(book.p.cards,'table')+' cleared')+(done?
      button('again','Deal again',()=>{state.deck=null;render()},'wide brass'):
      body('Find four pairs to win 350 ryo. A miss stays visible until you turn another tile.'))
}

export function drills(ctx){
  const {key,id,book,button,state,respond,render}=ctx,{p}=book
  const physical=id==='stat-training',town=customs[key]
  const skills=physical?statNames:[town.sign+' veil',town.sign+' step',town.sign+' burst']
  const marks=physical?['Brace','Step','Strike']:['Ox','Boar','Hare']
  const glyphs=physical?['guard','speed','attack']:['elementWater','elementFire','elementEarth']
  function start(i){
    state.drill=i
    const n=physical?3:4+i
    state.row=Array.from({length:n},()=>Math.floor(Math.random()*3))
    state.pos=0
    render()
  }
  if(!state.row){
    return label(physical?'Choose a drill':town.element+' techniques',pin('Stamina',p.stamina))+
      skills.map((name,i)=>tile(physical?['attack','speed','scroll','guard'][i]:'element'+town.element,name,
        (physical?'Stat '+p.stats[i]:'Mastery '+(p.techniques[name]||0))+' · 5 stamina',
        button('train-'+i,physical?'Train':'Learn',()=>start(i),'brass',p.stamina<5))).join('')+
      sub('Complete the sequence to gain a point. A miss costs no stamina.')
  }
  const chosen=skills[state.drill]
  function strike(i){
    if(i!==state.row[state.pos]){
      state.pos=0
      respond('Try the sequence again.','impact-light')
      return
    }
    if(++state.pos===state.row.length){
      p.stamina-=5
      if(physical)p.stats[state.drill]++
      else p.techniques[chosen]=(p.techniques[chosen]||0)+1
      state.row=null
      book.town.reports[id]=chosen+' +1'
      respond(book.note(chosen+' +1 · Drill complete'),'chapter-seal')
    }else respond('',physical?'impact-light':'duel-ward')
  }
  return label(chosen)+body(physical?'Follow the trainer’s footwork.':'Form the hand seals from left to right.')+
    '<div class="sequence">'+state.row.map((n,i)=>'<span class="'+(i<state.pos?'matched':i===state.pos?'next':'')+'">'+marks[n]+'</span>').join('')+'</div>'+
    '<div class="actions moves">'+marks.map((m,i)=>button('move-'+i,icon(glyphs[i])+m,()=>strike(i))).join('')+'</div>'+
    button('cancel-drill','Change drill',()=>{state.row=null;render()},'wide quiet')
}
