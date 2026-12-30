// Facility IDs come from the door catalog. "home" is the companion house.
// The player's residence, "village-home", goes straight into idle practice.
const villages=['frostfang','stormveil','ashen-leaf','moonshadow']
export const customs={
  frostfang:{food:'smoked trout',animal:'Snow fox',name:'Yuki',coat:'frostfang-defender',art:'frostfang',
    element:'Water',house:'White Pine',drink:'Maple tea',sign:'Frost',region:'Icefall'},
  stormveil:{food:'ginger and seaweed',animal:'Storm hound',name:'Gale',coat:'stormveil-defender',art:'stormveil',
    element:'Lightning',house:'Beacon',drink:'Salt plum tea',sign:'Spark',region:'Beacon Pier'},
  'ashen-leaf':{food:'roasted mushrooms',animal:'Grove fox',name:'Pip',coat:'ashenleaf-defender',art:'court',
    element:'Earth',house:'Rootfire',drink:'Honey cider',sign:'Leaf',region:'Millrace'},
  moonshadow:{food:'black garlic',animal:'Dusk kitten',name:'Mica',coat:'moonshadow-defender',art:'moonshadow',
    element:'Wind',house:'Stillwater',drink:'Violet tea',sign:'Moon',region:'Dye Canal'},
  central:{food:'citrus',animal:'Sun hound',name:'Koa',coat:'coast-banner-sentry',art:'court',
    element:'Fire',house:'Golden Court',drink:'Sun tea',sign:'Sun',region:'Lion Court'}
}

// Artisan, role, focus, introduction and landmark. The person and the
// furnishing share a service, so tapping either walks to the right spot.
const jobs={
  shop:['merchant','Shopkeeper','Browse the shop','Show me what you need. I also buy clean gear from the road.','Supply crates','shop'],
  cafeteria:['cinderhold-jiro','Cook','Order at the counter','Today’s broth has FOOD. Shall I serve you here or pack something for the road?','Serving table','rations'],
  bank:['coast-nameless-scribe','Teller','Open your account','Count it twice. I can hold your coin here or put it back in your hand.','Strongbox','bank'],
  hospital:['medic','Medic','Ask for treatment','Sit by the window and let me check your pulse.','Medicine chest','healer'],
  home:['pet-mentor-tomoe','Keeper','Visit companions','PET heard you at the door. I think that means you owe someone a treat.','Sleeping basket','petHome'],
  'village-home':['pilgrim','Home','Choose a practice','Your courtyard is quiet.','Travel chest','biomeSnow'],
  'mission-hall':['courier','Dispatcher','Read the board','The ink is still wet on the first request. Can you make the trip?','Dispatch rack','mission'],
  'town-hall':['chronicle-scribe','Steward','See village affairs','I keep the patrol reports here. The map is yours to study.','Council records','townHall'],
  'clan-hall':['coast-banner-sentry','Clan steward','Visit the clan desk','A seat at the HOUSE table carries a duty. Come meet the others.','Clan banners','clanHall'],
  'story-hall':['elder-sova','Story keeper','Read the chronicles','Some of these pages are older than the roofs above us.','Book of names','storyHall'],
  'battle-arena':['duel-broker-kesshi','Ring judge','Choose a match','The first rule in this ring is to watch your opponent’s feet.','Arena gong','arena'],
  'stat-training':['iron-pilgrim-daigo','Trainer','Choose a drill','Plant both feet. Strength begins at the heel.','Training tools','training'],
  'jutsu-training':['sage','Instructor','Learn a technique','Before I teach you the form, show me how you hold a seal.','Practice scroll','scroll'],
  tavern:['pilgrim','Innkeeper','Pull up a stool','There’s a fresh pot of DRINK. The table by the window has all the good stories.','Tea table','tavern'],
  'card-hall':['gambler','Dealer','Join a table','Keep an eye on the seals. You’ll need to remember where they land.','Card cabinet','cardHall'],
  'grand-marketplace':['merchant','Master trader','Browse the market','I keep the good schematics inside. Bring your materials to the smith.','Silk stall','shop'],
  'council-hall':['captain-yura','Marshal','Review the war table','The flags on this table belong to the people who defend those roads.','Campaign map','townHall'],
  'arena-district':['duel-broker-kesshi','Tournament judge','Choose a contest','Take a place on the bracket or study the bouts from the stands.','Bronze gong','arena'],
  'shinobi-outpost':['hunter-shirakawa','Hunt master','Choose fieldwork','Pick up a contract before you leave. Every track has a second story.','Field pack','roleTracker'],
  'hall-of-legends':['chronicle-scribe','Record keeper','Read the rankings','Who should I look up for you? The list changes with every victory.','Gilt inscription','crown'],
  'ancient-archives':['elder-sova','Archivist','Open a bloodline scroll','The branches tell us which techniques a family passed down.','Archive shelf','scroll'],
  'awakening-stone':['lantern-warden-mei','Stone keeper','Touch the stone','Rest your palm against the stone. Wait for it to answer.','Prayer bell','auraStone'],
  crafter:['coast-sovereign-smith','Smith','Work at the forge','I’ll keep the metal hot. Choose the pattern and bring me the materials.','Forging tools','blacksmith'],
  'pet-colosseum':['pet-mentor-tomoe','Handler','Enter your companion','Let your companion choose the first move. I’ll have water ready afterward.','Training toys','petTamer'],
  'relic-dungeons':['hollow-warden','Vault warden','Choose a vault','One key opens one vault. The color of the flame tells you what waits below.','Key rack','key'],
  'world-boss-clearing':['coast-banner-scout','Scout captain','Read the sightings','The scouts just came in. Pick a trail and I’ll sound the horn.','Signal horns','clanBoss'],
  'celestial-tower':['blade-keeper-hana','Tower keeper','Challenge a floor','The bells above us count each landing you clear. Listen for the high one.','Star dial','crown']
}
const names={
  cafeteria:['Jun','Mako','Nori','Rin'],shop:['Taro','Isao','Yori','Kiri'],
  bank:['Aya','Rei','Tomoe','Kasa'],hospital:['Mina','Aoi','Haru','Suzu'],
  'mission-hall':['Kinu','Yura','Toma','Sayo'],'town-hall':['Sova','Vanta','Mori','Iro'],
  'story-hall':['Nao','Gen','Fuyu','Mei'],'clan-hall':['Henji','Kai','Sana','Nyx'],
  'battle-arena':['Kesshi','Mira','Roku','Kai'],'jutsu-training':['Sora','Rai','Ren','Miyo'],
  'stat-training':['Daigo','Ken','Rio','Hiro'],home:['Tomoe','Tomo','Yae','Min'],
  tavern:['Yuka','Tetsu','Chiyo','Matsu'],'card-hall':['Ko','Ichi','Ryo','Nao']
}
const exceptions={
  'town-hall':['elder-sova','elder-vanta','elder-mori','shade-master-iro'],
  'mission-hall':['courier','captain-yura','toma-reed','courier'],
  'story-hall':['chronicle-scribe','mapless-ojii','elder-sova','lantern-warden-mei'],
  'battle-arena':['frostfang-defender','mira-volt','ashenleaf-defender','moonshadow-defender'],
  'card-hall':['gambler','gambler','gambler','coast-veil-gambler'],
  'clan-hall':['coast-banner-sentry','coast-banner-scout','coast-wild-tracker','nyx']
}
const capitalNames=['Daichi','Yura','Kesshi','Shirakawa','Natsu','Sova','Mei','Goro','Tomoe','Ren','Michi','Hana']
export function host(key,id){
  let [kind,role,action,line,look,icon]=jobs[id]
  const town=customs[key],i=villages.indexOf(key)
  const name=names[id]?.[i]??capitalNames[Object.keys(jobs).indexOf(id)-15]??'Home'
  kind=exceptions[id]?.[i]??kind
  line=line.replace('FOOD',town.food).replace('PET',town.name).replace('DRINK',town.drink.toLowerCase()).replace('HOUSE',town.house)
  return {name,kind,role,action,line,look,icon}
}
export const roomIds=Object.keys(jobs)
export const crew=['merchant','courier','angler','pilgrim','gambler','tracker','coast-banner-scout']
export const insideCast=key=>[...new Set([...roomIds.filter(id=>(roomIds.indexOf(id)>=15)===(key==='central')).map(id=>host(key,id).kind),...crew,customs[key].coat,
  ...(key==='central'?['raiju-storm-hound','hollow-hound']:[])])]
// The bystander can explain an advantage of the room. These conversations
// leave the main counter free and never commit the player to an activity.
const visitors={
  cafeteria:['Dockhand','The packed fish keeps for a long walk. Get herbs before you go.'],
  shop:['Trader','Tap a piece of gear to inspect it. You can equip it from your pack after you buy it.'],
  tavern:['Traveler','The innkeeper hears everything worth knowing. Ask for a story.'],
  bank:['Courier','I pay in before leaving and collect at the next town. The ledgers travel faster than I do.'],
  hospital:['Patient','I can walk again. Now for a hot bowl to get my strength back.'],
  'mission-hall':['Scout','Look for the gold mark above the person who needs you next. I go by the journal when I lose my way.'],
  'town-hall':['Runner','The steward knows everyone on duty and can show you which door to knock on.'],
  'clan-hall':['Recruit','We signed our names on the same banner. I’ve taken first watch.'],
  'card-hall':['Onlooker','Start with the corners. A missed pair stays face up until you turn another tile.'],
  'grand-marketplace':['Apprentice','Take a schematic to the forge. The smith can turn one piece of ore into a blade with an epic pattern.'],
  'world-boss-clearing':['Scout','The strongest opening is a guard. Let the beast tire itself out.'],
  'council-hall':['Sentry','We move rations across the map before every exercise. Even one pack helps.'],
  'hall-of-legends':['Chronicler','The names on the wall change each time a challenger earns points.'],
  'shinobi-outpost':['Tracker','You can buy a tool here. A good one will double the catch you take back.']
}
export const visitorFor=id=>visitors[id]
