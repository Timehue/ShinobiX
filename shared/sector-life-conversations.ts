import type { LIFE_TRAVELERS, LifeEventKind } from './sector-life-content.js';
import type { LifeEventView } from './sector-life.js';
import type { SectorScar } from './sector-scars.js';
import {DOCK_SHIPMENT_SCENARIO,DOCK_SHIPMENT_LINES} from './sector-dock-shipment.js';

export const LIFE_TRAVELER_CONTEXT = {
    tetsu:{weather:"I'm keeping the letters covered until this passes.",night:"Every letter in this bag is marked urgent. They can be urgent while I catch my breath."},
    nao:{weather:"I've walked the shrine round in weather like this before. My boots still haven't forgiven me.",night:"I'm done talking to shrines for tonight. They never say so, but I think they like the quiet."},
    gen:{weather:"I won't cook in this. I've only got the one good pot, and I like to know what's in it.",night:"The cooking's done for tonight. I ate last, so I got the burnt bit."},
    sumi:{weather:"I'm keeping my notes covered in this. Nobody thanks a scribe for a smudge where their name should be.",night:"No more accounts tonight. People get a lot braver in their own stories after dark."},
} as const;
export const LIFE_EVENT_NEWS:Record<LifeEventKind,string>={
    shrine:'The shrine lamps have been tended.',
    supplies:'The delivery worker has the route report.',lanterns:'Both crossings have been checked.',
    tracks:'The tracker has finished the trail round.',courier:'The missing courier made it back to the road.',
    signal:'The watch approaches have been checked.',tea:'The paths beside the tea stop have been checked.',
};

/** The event is current shared state, and the duel is a server-recorded result.
 * Sumi reports the record rather than pretending to have witnessed the fight. */
export function travelerConversation(traveler:typeof LIFE_TRAVELERS[number],weather:string,night:boolean,event?:LifeEventView,scar?:SectorScar) {
    const current=LIFE_TRAVELER_CONTEXT[traveler.id];
    const context=['rain','thunderstorm','tornado','ashfall'].includes(weather)?current.weather:night?current.night
        :traveler.id==='sumi'&&scar&&scar.fallen?`The local duel record names ${scar.victor} as the winner against ${scar.fallen}. I'm checking the details.`
        :event?.phase==='aftermath'?event.scenario===DOCK_SHIPMENT_SCENARIO?DOCK_SHIPMENT_LINES.news:LIFE_EVENT_NEWS[event.kind]:undefined;
    return context?{line:context,returnGreeting:`Good to see you again. ${context}`}:{line:traveler.greeting,returnGreeting:traveler.again};
}
