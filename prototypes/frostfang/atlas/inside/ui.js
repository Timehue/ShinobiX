import {bars} from './ledger.js'

export const fmt=n=>n.toLocaleString('en-US')
export const safe=text=>String(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
export const icon=(id,cls='')=>'<img alt="" draggable="false" class="relic-icon '+cls+'" data-icon="'+safe(id)+'">'
export const sub=text=>'<p class="smallprint">'+text+'</p>'
export const body=text=>'<p class="prose">'+text+'</p>'
export const label=(text,extra='')=>'<div class="caption"><span>'+text+'</span>'+extra+'</div>'
export const wallet=p=>'<span class="coins">'+icon('ryo')+fmt(p.wallet)+' ryo</span>'
export const pin=(name,n)=>'<span class="badge">'+name+' <b>'+n+'</b></span>'
export const tile=(id,name,line,control='',cls='')=>'<div class="ware '+cls+'">'+(id?icon(id,'item'):'')+
  '<div><strong>'+name+'</strong>'+(line?'<small>'+line+'</small>':'')+'</div>'+control+'</div>'
export const bar=(title,n,max,k='')=>'<div class="gauge '+k+'"><span>'+title+' <b>'+n+'/'+max+
  '</b></span><i><em style="width:'+Math.max(0,Math.min(n/max*100,100))+'%"></em></i></div>'
export const vitals=p=>'<div class="gauges">'+Object.entries(bars).map(([id,max],i)=>bar(['HP','Chakra','Stamina'][i],p[id],max,id)).join('')+'</div>'
export const duration=ms=>{
  const s=Math.max(0,Math.ceil(ms/1000))
  const pad=n=>String(n).padStart(2,'0')
  return (s>=3600?Math.floor(s/3600)+':':'')+pad(Math.floor(s/60)%60)+':'+pad(s%60)
}
export function controls(actions,state,render){
  function button(id,label,perform,cls='',disabled=false){
    if(actions.has(id))throw Error('Repeated room control '+id)
    actions.set(id,perform)
    return '<button type="button" data-do="'+id+'" class="'+cls+'"'+(disabled?' disabled':'')+'>'+label+'</button>'
  }
  function tabs(options,onChange){
    state.tab??=options[0]
    return '<div class="segments">'+options.map((name,i)=>
      button('tab-'+i,name,()=>{
        state.tab=name;state.item='';state.qty=1
        onChange?.(name)
        render()
      },state.tab===name?'chosen':'').replace('type="button"','aria-pressed="'+(state.tab===name)+'" type="button"')
    ).join('')+'</div>'
  }
  return {button,tabs}
}
