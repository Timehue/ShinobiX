import { randomInt } from 'node:crypto';
import { waitingMarks } from '../../shared/first-pact-records.js';
import { campCipher, campStock, earnedHonors } from '../../shared/first-pact-camp.js';
import { earnedJourneyLevel, JOURNEY_ROADS, type JourneyProgress } from '../../shared/first-pact-journey.js';
import { applyJourneyExperience, earnJourneyExperience, journeyNextXp, journeyTrainingLimit } from '../../shared/first-pact-experience.js';
import { healCompanion, journeyHealthShare, JOURNEY_HEALTH_FULL } from '../../shared/first-pact-health.js';
import { scoreKunaiFishing, KUNAI_LIMIT_MS } from '../../shared/kunai-fishing.js';
import { buildJourneyMember, JourneyError, journeyOptions, roadEquipment } from './_journey-party.js';
import { sealShowdownPet, showdownPetView } from '../_pet-showdown/engine.js';

export function campAction(j:JourneyProgress,character:Record<string,unknown>,body:Record<string,unknown>,now:number):JourneyProgress {
    const {task,key}=body, area=j.position.area;
    if(!j.party.length || j.lastResult || j.lobbyReturn)throw new JourneyError('Return to the road with a companion.');
    const camp={...j.camp}, stock=campStock(camp);
    const cipher=campCipher(area);
    const road=JOURNEY_ROADS.find(r=>r.id+'-road'===area);
    const ready=journeyOptions(character,j).filter(o=>!o.disabled);
    const member=j.members.find(m=>m.key===key);
    const choice=ready.find(o=>o.key===key);
    if(task==='kit'){
        if(!member||!choice?.owned||!j.party.includes(member.key))throw new JourneyError('Choose an owned traveling companion.');
        const {gear,talent}=roadEquipment(choice,character);
        if(typeof body.useGear!=='boolean'||typeof body.useTrait!=='boolean'||(body.useGear&&!gear)||(body.useTrait&&!talent))
            throw new JourneyError('Check this companion’s equipment at the Pet Yard.');
        const {useGear,useTrait}=body;
        return {...j,members:j.members.map(m=>m===member?{...member,useGear,useTrait}:m)};
    }
    if(task==='favorite'){
        if(typeof key!=='string'||!journeyOptions(character,j).some(o=>o.key===key))throw new JourneyError('Choose one of your companions.');
        const kept=camp.favorites??[];
        return {...j,camp:{...camp,favorites:kept.includes(key)?kept.filter(id=>id!==key):[...kept,key]}};
    }
    if(task==='mark'){
        const mark=waitingMarks(j)[0];
        if(!mark)throw new JourneyError('Bind more species to reach the next field mark.');
        const {gifts}=camp;
        return {...j,camp:{...camp,marks:[...camp.marks??[],mark.count],
            gifts:{meals:(gifts?.meals??0)+mark.meals,charms:(gifts?.charms??0)+mark.charms}}};
    }
    if(task==='arts'){
        if(!member||!choice||!j.party.includes(member.key))throw new JourneyError('Choose a traveling companion.');
        const pet=buildJourneyMember(choice,member,character);
        const moves=showdownPetView(sealShowdownPet(pet,'progression-v3')).moves;
        const known=new Set(moves.filter(m=>!m.signature && m.abilityId!=='universal:tackle' &&
            m.unlockLevel!==undefined && m.unlockLevel<=member.level).map(m=>m.name));
        const order=body.order;
        if(!Array.isArray(order)||order.length>known.size||new Set(order).size!==order.length||order.some(name=>!known.has(name)))
            throw new JourneyError('Only learned techniques can be arranged.');
        return {...j,artOrder:{...j.artOrder,[member.key]:order}};
    }
    if(task==='display'){
        if(area!=='home')throw new JourneyError('Return to the slipway house.');
        if(typeof body.title!=='string'||!earnedHonors(j).includes(body.title))throw new JourneyError('Choose an earned honor.');
        camp.display=body.title;
        if(body.title==='Keeper of the Six Roads'&&!j.scenes.includes('last-knot'))
            return {...j,camp,scene:{id:'last-knot',page:0}};
    }else if(task==='rub'){
        if(!road||!cipher||!j.notes.includes(road.id)||camp.rubbings?.includes(area))
            throw new JourneyError('Read an unfinished road note first.');
        const answer=body.answer;
        if(!Array.isArray(answer)||answer.length!==cipher.order.length||cipher.order.some((e,i)=>answer[i]!==e))
            throw new JourneyError('The lines do not meet. Check the order of the five arts.');
        camp.rubbings=[...camp.rubbings??[],area];
    }else if(task==='cast'||task==='haul'){
        if(!road||camp.fish?.[area])throw new JourneyError('Find a road you have not fished yet.');
        if(task==='cast')camp.catch={area,started:now,seed:randomInt(100000)};
        else {
            const attempt=camp.catch;
            if(!attempt||attempt.area!==area||body.seed!==attempt.seed||now-attempt.started>KUNAI_LIMIT_MS+12000)
                throw new JourneyError('That shoal has moved on. Cast again.');
            const result=scoreKunaiFishing(attempt.seed,body.shots,now-attempt.started,false,10);
            if(!result||result.failed||!result.catchInfo)throw new JourneyError('No catch. Try another cast.');
            camp.fish={...camp.fish,[area]:result.catchInfo.name};
            delete camp.catch;
        }
    }else if(task==='cook' && stock.fish>0)camp.meals=(camp.meals??0)+1;
    else if(task==='fold' && stock.paper>0)camp.charms=(camp.charms??0)+1;
    else if(task==='feed'||task==='teach'){
        const teach=task==='teach';
        if(!member||!choice||j.party.includes(member.key)===teach)throw new JourneyError('Choose an available companion.');
        if((teach?stock.charms:stock.meals)<1)throw new JourneyError('Prepare the recipe first.');
        const cap=journeyTrainingLimit(earnedJourneyLevel(j),!!j.finalists);
        const gain=earnJourneyExperience(member,cap,journeyNextXp(member.level)/(teach?1:2),0);
        // A meal also restores the one who eats it, so a hurt companion can eat at the limit.
        const hurt=!teach && journeyHealthShare(j,member.key)<JOURNEY_HEALTH_FULL;
        if(!gain&&!hurt)throw new JourneyError('At the training limit. Your supplies are safe.');
        if(teach)camp.taught=(camp.taught??0)+1;
        else camp.fed=(camp.fed??0)+1;
        return {...(hurt?healCompanion(j,member.key):j),camp,members:applyJourneyExperience(j.members,gain?[gain]:[])};
    }else throw new JourneyError('Check your camp supplies.');
    return {...j,camp};
}
