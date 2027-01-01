const optionsKey='village.street.display.1'
const clamp=n=>Math.min(1.85,Math.max(.75,n))
function read(key){
  try{return JSON.parse(localStorage.getItem(key))}catch{return null}
}
function write(key,value){
  try{localStorage.setItem(key,JSON.stringify(value))}catch{ /* A private session can keep its in-memory choices. */ }
}

let session
export function preferences(memory,layout,player){
  const value=session??read(optionsKey)??{}
  const options=session={
    zoom:Number.isFinite(value.zoom)?clamp(value.zoom):1,
    quality:['light','rich'].includes(value.quality)?value.quality:'auto',
    plates:['near','off'].includes(value.plates)?value.plates:'all',
    sound:value.sound!==false,
    objective:value.objective!==false,
    walk:value.walk!==false,
    assist:value.assist===true
  }
  const key='village.visits.1.'+encodeURIComponent(player)+'.'+layout.key
  const previous=read(key)
  if(Array.isArray(previous)){
    for(const door of layout.doors)if(previous.includes(door.id))memory.visited.add(door.id)
  }
  function visit(id){
    if(memory.visited.has(id))return
    memory.visited.add(id)
    write(key,Array.from(memory.visited))
  }
  return {options,visit,save:()=>write(optionsKey,options)}
}

const controls=`
  <details class="street-options">
    <summary>Street settings</summary>
    <div class="scales">
      <label for="camera-size">Zoom <output></output></label>
      <input id="camera-size" type="range" min="75" max="185" step="1">
      <button class="reset-camera" type="button">Reset</button>
    </div>
    <label>Building names
      <select name="plates"><option value="all">All</option><option value="near">Nearby</option><option value="off">Off</option></select>
    </label>
    <label>Effects
      <select name="quality"><option value="auto">Automatic</option><option value="rich">Detailed</option><option value="light">Light</option></select>
    </label>
    <label><input type="checkbox" name="sound"> Environment and footstep sounds</label>
    <label><input type="checkbox" name="objective"> Mark my next objective</label>
    <label><input type="checkbox" name="walk"> Walk to selected buildings</label>
    <p class="directions-help">Tap to walk or drag to steer. Pinch to zoom. Use arrows or WASD to move, Shift to run, E to enter and T to talk. M shows the overview, F opens destinations, + and − zoom, and Esc stops.</p>
    <p class="performance"></p>
  </details>`

export function streetSettings(directory,scene,prefs,lite){
  const {options:o,save}=prefs
  const $=selector=>directory.querySelector(selector)
  $('.list').insertAdjacentHTML('beforebegin',controls)
  const zoom=$('#camera-size'),readout=$('output'),status=$('.performance')
  const hint=$('p')
  function showZoom(){
    const n=Math.round(o.zoom*100)
    zoom.value=n
    readout.value=n+'%'
    zoom.setAttribute('aria-valuetext',readout.value)
  }
  function magnify(value,final=true){
    o.zoom=clamp(value)
    showZoom()
    if(final)save()
  }
  let applied
  function apply(){
    scene.labels=o.plates!=='off'
    if(applied!==o.quality){
      applied=o.quality
      scene.budget.configure(scene.lowMotion||o.quality==='auto'&&lite?'light':o.quality)
    }
    if(scene.layout.openAir)$('input[name="objective"]').closest('label').hidden=true
    hint.textContent=scene.layout.openAir?
      (o.walk?'Choose a destination to walk there.':'Choose a destination to mark it on the grounds.')+' Tap the track to watch an exhibition race.':
      (o.walk?'Choose a building to walk there.':'Choose a building to mark it on the street.')+
      ' Once you’ve been inside, you can visit it directly.'
    scene.sound?.sync()
  }
  zoom.oninput=()=>magnify(+zoom.value/100,false)
  zoom.onchange=save
  $('.reset-camera').onclick=()=>magnify(1)
  for(const el of directory.querySelectorAll('input[type=checkbox],select')){
    const choice=el.tagName==='SELECT'
    if(choice)el.value=o[el.name]
    else el.checked=o[el.name]
    el.onchange=()=>{
      o[el.name]=choice?el.value:el.checked
      save()
      apply()
    }
  }
  function refresh(){
    showZoom()
    status.textContent=scene.budget.describe(scene.world.gpu,scene.lowMotion)
  }
  apply()
  return {magnify,refresh}
}
