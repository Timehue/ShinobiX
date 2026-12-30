// Painting coordinates and the reachable floor in front of each object
// are separate. A scroll can sit on a shelf the traveler can't stand on.
const fittings={
  'town-hall':[
    ['map','War table','war',315,198,309,340],
    ['book','Treasury ledger','treasury',413,200,387,315]
  ],
  'mission-hall':[
    ['scroll','Request board','Requests',317,122,303,340],
    ['trail','Patrol maps','Patrols',418,184,391,297]
  ],
  'clan-hall':[['book','Clan register','Roster',337,178,325,331]],
  'card-hall':[['cards','Deal cards','',323,176,326,335]],
  'battle-arena':[['swords','Challenge ring','Challenges',300,363,301,450]],
  'stat-training':[['swords','Practice targets','',381,152,365,292]],
  'jutsu-training':[['seal','Practice seals','',311,357,312,438]],
  'story-hall':[['book','Read chronicle','',327,169,323,333]],
  shop:[['box','Inspect wares','Buy',495,200,423,292]],
  bank:[
    ['coins','Deposit box','Deposit',199,215,215,332],
    ['book','Withdraw funds','Withdraw',405,215,374,333]
  ],
  cafeteria:[['bowl','Sit & order','Order food',348,225,348,289]],
  tavern:[['cup','Tea counter','',387,188,374,309]],
  hospital:[['aid','Treatment bed','',387,173,364,322]],
  home:[['paw','Pet basket','Companion',306,158,322,313]],
  'council-hall':[
    ['map','Command table','Village front',304,191,307,339],
    ['book','Civic projects','Projects',420,196,383,321]
  ],
  'grand-marketplace':[['box','Inspect wares','Buy',103,216,161,310]],
  'arena-district':[['swords','Challenge ring','Challenges',304,379,304,460]],
  'pet-colosseum':[['paw','Companion ring','Challenges',300,358,300,441]],
  'ancient-archives':[['book','Lineage scrolls','',326,136,324,330]],
  'awakening-stone':[['seal','Touch the stone','',314,127,322,263]],
  'hall-of-legends':[['crown','Leaderboards','Shinobi',306,166,309,318]],
  'relic-dungeons':[['key','Choose a vault','Challenges',312,182,309,292]],
  'world-boss-clearing':[['trail','Scout reports','Challenges',323,157,323,344]],
  'celestial-tower':[['seal','Star dial','Challenges',310,151,319,288]],
  crafter:[['forge','Use the anvil','',317,211,321,323]],
  'shinobi-outpost':[
    ['trail','Gather supplies','Gather',319,143,312,341],
    ['box','Field tools','Tools',502,201,407,301]
  ]
}

// The seats are painted into the background. Align the hips to the center
// of the actual stool instead of stacking an additional chair on the scene.
const stools={
  frostfang:[350,221],stormveil:[367,232],'ashen-leaf':[343,230],moonshadow:[373,224]
}

export function furnishings(key,id,front){
  const points={}
  for(const [glyph,name,section,x,y,tx,ty] of fittings[id]??[]){
    const seat=id==='cafeteria'
    const [ax,ay]=seat?stools[key]:[x,y]
    const approach={x:seat?ax:tx,y:seat?front+10:Math.max(front+9,ty)}
    const token='use-'+glyph
    points[token]={token,glyph,name,section,seat,x:ax,y:ay,approach}
  }
  return points
}

// Small cut-brass emblems are readable without covering the setting
// with another row of permanent nameplates.
const symbols={
  map:'M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3zM9 2v17m6-14v17',
  book:'M12 7Q9 3 2 5v14q7-2 10 2 3-4 10-2V5q-7-2-10 2v14',
  scroll:'M4 8V5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v11H8v3a2 2 0 1 1-4 0V8Zm2-5a2 2 0 0 1 2 2v11m-2 5h13a2 2 0 0 0 2-2v-3M12 7h5m-5 5h4',
  trail:'M3 20 10 7l3 5 3-4 6 12H3ZM15 8V2l6 2-6 2',
  cards:'M7 3h14v16H7zM3 7v15h13m-2-15 3 4-3 4-3-4z',
  swords:'M4 21l5-5m-5 0 5 5M7 18 21 4l-1 5-4 4M3 4l1 5 4 4m-5-9 17 17m-5 0 5-5',
  seal:'M12 2q0 6 4 9l2-4q7 11-6 15Q0 20 6 9l2 3Z M12 13q-6 7 0 9 6-2 0-9Z',
  box:'M3 8h18v13H3zM3 8l3-5h12l3 5M3 13h7m4 0h7m-11-2h4v5h-4z',
  coins:'M4 8a8 4 0 1 1 16 0A8 4 0 1 1 4 8zm0 0v9c0 5 16 5 16 0V8M4 12c0 5 16 5 16 0',
  bowl:'M2 11h20q-2 9-10 9T2 11ZM8 21h8m-9-14q-2-1 1-4m4 4q-2-1 1-4m4 4q-2-1 1-4',
  cup:'M3 8h14v6a7 6 0 0 1-14 0zM17 10h2a3 3 0 1 1-2 6M7 5l1-3m4 3 1-3M4 21h14',
  aid:'M9 3h6v6h6v6h-6v6H9v-6H3V9h6z',
  paw:'M6 15q6-9 12 0 4 8-6 5-10 3-6-5ZM4 7q4 6 0 6-4-1 0-6Zm5-5q4 6 0 6-4-1 0-6Zm6 0q4 6 0 6-4-1 0-6Zm5 5q4 6 0 6-4-1 0-6Z',
  crown:'M5 17 2 6l6 4 4-7 4 7 6-4-3 11ZM5 21h14',
  key:'M14 13a6 6 0 1 1-3-3l-9 9 3 3 3-3 2 1 2-2-1-2zM17 7h.5',
  forge:'M3 7h7V4h11q0 8-7 9v4l4 3H6l4-3v-4Q4 13 3 7Z'
}
export const emblem=glyph=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+symbols[glyph]+'"/></svg>'
