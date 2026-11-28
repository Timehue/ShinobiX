export const FIRST_PACT_DRILLS = {
    'floodbell-town': {name:'Kes', host:'drill', cue:'opening', species:'rare-24', school:'Taijutsu',
        offer:'This one’s a field drill. Bring your own companion if you want.',
        again:'You’ve seen how fast mine comes out. Want another go at that first turn?',
        win:'That was a good time to call yours in.', loss:'I’ll get Sella.'},
    'embervault-town': {name:'Dav', host:'witness', cue:'exchange', species:'rare-33', school:'Bukijutsu',
        board:'Quarry practice rail',closed:'Dav has hung his practice mitts on the rail. His stretcher is gone.',
        notice:'Two dents in the rail mark where to knock. Dav looks over from the market. “Give me a shout when you’re ready.”',
        offer:'First pass is just us. On the second I call my partner. See if you can still reach me.',
        again:'Same two passes? Good. I want to see who you bring for the second one.',
        win:'You left us a clear way out.', loss:'Stay there. I’ll bring the stretcher.'},
    'skyweir-town': {name:'Adra', host:'witness', cue:'answer', species:'rare-10', school:'Ninjutsu',
        board:'Scouts’ practice post',closed:'Only the cord is left on the post. Adra has the signal cloth up at the pass.',
        notice:'A strip of cloth hangs from the post. Adra has tied a note below it. “Wave this if you want a practice bout. I can see it from the road.”',
        offer:'Your call first. As soon as your companion steps out, I’ll call mine.',
        again:'Penn wants to watch us do that again. He missed your call last time.',
        win:'I lost track of yours behind the post.', loss:'Penn’s coming with the blankets.'},
    'tournament': {name:'Tournament registrar', host:'desk', cue:'wounded', species:'rare-35', school:'Genjutsu',
        board:'Courtyard practice board',notice:'One space is still open on the practice sheet. The registrar has left a pencil on the ledge.',
        offer:'One last practice match before I shut the gate?',
        again:'There you are. I left a space under your name in case you fancied another round.',
        win:'You’ve earned a seat by the rail.', loss:'I’ll send for the medic. Take your time.'},
} as const;

export function journeyDrill(area:string) {
    return Object.hasOwn(FIRST_PACT_DRILLS,area)?FIRST_PACT_DRILLS[area as keyof typeof FIRST_PACT_DRILLS]:undefined;
}
