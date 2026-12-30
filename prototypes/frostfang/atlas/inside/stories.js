// Each errand belongs to its town. The ordinary service stays available
// before acceptance, during either branch and after hand-in.
export const tales={
  frostfang:{
    title:'The last lantern',seal:'Iceglass lantern',item:'A covered bowl',
    story:'The last lamp above Icefall has gone dark. The keeper won’t leave his post to eat. Will you take a hot bowl up to the night patrol?',
    ask:'Jun wraps a bowl in cloth. “He’ll share with the new sentry. What should I put in the second bowl?”',
    choices:['Extra trout','Double broth'],
    endings:['Two sets of chopsticks are tucked into the empty cloth. The light over Icefall holds steady.','The new sentry saved a cup for the bridge watch. One by one the lamps answer from the river.'],
    stops:['mission-hall','cafeteria','town-hall'],tasks:['Take the night patrol request','Ask Jun to pack supper','Give Sova the covered bowl'],
    entries:['The old crossing','When the river froze hard enough to walk on, a girl set one lamp on the bank for her brother. The next night there were three. By thaw, they lit the whole bridge.'],
    hint:'The keeper trims his wick before dusk. If the last lamp is dark, ask Kinu about the night patrol.'
  },
  stormveil:{
    title:'A light between waves',seal:'Beacon pin',item:'A coil of new rigging',
    story:'The wind tore the beacon line loose. A fishing crew is still beyond the breakwater. Can you get a replacement to Vanta?',
    ask:'Isao lays two coils on the floor. “One bends in a gale. The other catches the eye even through a sheet of rain.”',
    choices:['Braided rope','Blue signal cord'],
    endings:['The new line gives just enough in each gust. Three answering flashes come back from the boat.','A child on the returning boat spots the blue cord before anyone sees the light. Vanta saves a piece for her.'],
    stops:['mission-hall','shop','town-hall'],tasks:['Take the beacon repair','Choose rigging with Isao','Bring the coil to Vanta'],
    entries:['The silent harbor','The morning after the storm, the bell rope hung in the sea. A boatwright struck a length of hull with her mallet until every house in the harbor answered.'],
    hint:'The beacon tender buys spare cord at the quay. Yura put the repair notice up herself.'
  },
  'ashen-leaf':{
    title:'Eleven missing rails',seal:'Cedar blossom',item:'A muddy paw print',
    story:'Water has broken through the mill sluice. Eleven repair rails went missing overnight. The dogs tracked them to the grove, then came home soaked.',
    ask:'Pip has found a family of kits living under the rails. Yae presses a muddy paw to the edge of the work order. “How shall we move them?”',
    choices:['Build a second den','Divert the sluice'],
    endings:['Mori sends two joiners. By morning the kits have a cedar roof of their own, and the mill turns again.','The old channel takes the flow. The crew saves the den and a thirsty row of saplings.'],
    stops:['mission-hall','home','town-hall'],tasks:['Read Toma’s repair request','Follow the tracks to Yae','Show Mori the paw print'],
    entries:['A place on the wall','The first entry in the Register is a charcoal drawing of a pair of hands. No one knew the carpenter’s name, but all eleven families knew his work.'],
    hint:'A paw mark can go on the Register too. Ask Toma who was at the sluice when it broke.'
  },
  moonshadow:{
    title:'The name under seal',seal:'Violet half-mask',item:'A sealed reply',
    story:'A visitor left a brass token at the Listening House. The name on it is for daylight. Find out how the owner wants to be remembered.',
    ask:'Behind the curtain a voice whispers, “I’ll let you carry my reply, if you promise the name inside stays mine.”',
    choices:['Seal it with wax','Tie it in silk'],
    endings:['Iro presses the seal into a blank margin. Across the canal a single window opens, and a singer begins.','Iro knots the silk around an empty column. No ink touches the page. The token is claimed before dawn.'],
    stops:['mission-hall','story-hall','town-hall'],tasks:['Ask Sayo for a sealed request','Meet Mei behind the curtain','Return the sealed reply to Iro'],
    entries:['The first listener','A scribe once put down her brush to listen to a visitor who could not bear to see his name in ink. Ever since, the keeper asks before opening the book.'],
    hint:'The empty seat between two visitors belongs to a listener. Sayo knows when the booth is free.'
  },
  central:{
    title:'The thirteenth bell',seal:'Golden chime',item:'A new bell tongue',
    story:'A patrol found the tongue of a tower bell in the street. The stair is silent above the twelfth floor. Can you have a new one struck?',
    ask:'Goro offers two pieces of metal. “Brass will carry to the edge of the city. Silver will find the climbers inside the walls.”',
    choices:['Hammer the brass','Temper the silver'],
    endings:['Hana rings the bell once. Every gate captain looks up at the same moment.','The stair answers in a dozen faint echoes. A lost climber calls down from the landing above.'],
    stops:['shinobi-outpost','crafter','celestial-tower'],tasks:['Pick up the bell contract','Ask Goro to forge a replacement','Deliver the bell tongue to Hana'],
    entries:['The golden stair','Each tower bell was cast from a gift sent through a different gate. Listen closely after the last note and you can hear a smith’s hammer.'],
    hint:'The outpost has a contract for someone who knows a good smith.'
  }
}

export function advance(book,key,id,choice=0){
  const story=tales[key],{town,p}=book
  if(story.stops[town.stage]!==id || (town.stage===1&&![0,1].includes(choice)))return ''
  if(town.stage===1)town.choice=choice
  town.stage++
  if(town.stage===3){
    p.stamps.push(key)
    p.wallet+=850
    book.add('key')
    return book.note(story.seal+'  ·  +850 ryo and a Dungeon Key')
  }
  return book.note(town.stage===1?'Accepted · '+story.title:'Received · '+story.item)
}
