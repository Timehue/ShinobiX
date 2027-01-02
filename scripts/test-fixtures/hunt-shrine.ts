/** Deterministic offline fixtures. These are illustrative builds, not player-save replicas. */
import { builtinAiProfile } from '../../api/_ai-profile-catalog.js';
import { relevelAiProfile, type RelevelableProfile } from '../../api/_ai-level-curves.js';
import { STAT_KEYS, maxHpForLevel, maxChakraForLevel, maxStaminaForLevel } from '../../api/_xp-engine.js';
import { jutsuLevelCapForLevel } from '../../api/combat-core/formulas.js';
import { hexDistance, hexNeighbors } from '../../api/combat-core/grid.js';
import { hasCombatStatus, isCombatStatusActive } from '../../api/combat-core/statuses.js';
import { elementalSealBlocks } from '../../api/combat-core/resolve-jutsu-action.js';
import { adjustedApCost } from '../../api/combat-core/resources.js';
import { buildHollowGateSoloPveEncounter } from '../../api/hollow-gate/_encounter.js';
import { createHollowGateCombatBinding, type HollowGateCombatKind } from '../../api/hollow-gate/_combat-session.js';
import type { HollowGateRunToken } from '../../api/hollow-gate/_run-token.js';
import { huntMissionById } from '../../api/missions/_mission-catalog.js';
import { buildSoloPveAiEncounter } from '../../api/solo-pve/_ai-encounter.js';
import { attachHuntCombat } from '../../api/solo-pve/_hunt-combat.js';
import { applySoloPveAction } from '../../api/solo-pve/_engine.js';
import type { SoloPveAction, SoloPveJutsu, SoloPveSession } from '../../api/solo-pve/_session.js';
import type { HuntFormation } from '../../shared/hunt-combat.js';

export function balanceSave(level: number, sustain: boolean, noSustain=false) {
    const ids = noSustain ? ['starter-gen-lightning-2','starter-gen-water-2','starter-nin-lightning-2',
        'starter-nin-fire-2','starter-nin-water-2','starter-nin-earth-2','starter-tai-earth-1','starter-universal-flicker']
        : ['starter-gen-wind-2','starter-gen-lightning-2','starter-gen-water-2','starter-gen-earth-2',
        ...(sustain ? ['starter-gen-wind-3','starter-nin-fire-1','starter-tai-water-3'] : ['starter-gen-fire-2','starter-nin-fire-2','starter-tai-earth-1']),
        'starter-universal-flicker'];
    const stat = level === 17 ? 400 : Math.min(2500,Math.max(35,Math.round(2500*level/100)));
    const stats = Object.fromEntries(STAT_KEYS.map(key=>[key,stat]));
    if(level===17) {stats.intelligence=640;stats.genjutsuOffense=570;}
    const equipment=level>=40?{head:'bulwark-crown',body:'bulwark-chest',hand:'bulwark-gloves',legs:'bulwark-legs',feet:'bulwark-feet',waist:'bulwark-waist'}:{body:'cloth-robe'};
    return {character:{name:'Fixture',level,specialty:'Genjutsu',stats,
        hp:maxHpForLevel(level),maxHp:maxHpForLevel(level),chakra:maxChakraForLevel(level),maxChakra:maxChakraForLevel(level),
        stamina:maxStaminaForLevel(level),maxStamina:maxStaminaForLevel(level),
        equipment,inventory:Object.values(equipment),
        equippedJutsuIds:ids,jutsuMastery:ids.map(jutsuId=>({jutsuId,level:jutsuLevelCapForLevel(level)}))}};
}

export function huntFixture(level:number, missionId:string, sustain=false, legacy=false, formation:HuntFormation={version:1,kind:'single',count:1}, noSustain=false) {
    const mission=huntMissionById(missionId)!;
    const base=builtinAiProfile(mission.aiProfileId!)!;
    const profile=relevelAiProfile(base as unknown as RelevelableProfile,level,0);
    const s=buildSoloPveAiEncounter({sessionId:'balance-hunt',playerName:'fixture',save:balanceSave(level,sustain,noSustain),
        profile:profile as unknown as {id:string},now:1000,admin:null,difficultyMode:'AI_FIGHT',
        encounter:{kind:'world-ai',id:missionId},environment:{biome:'forest'}});
    attachHuntCombat(s,{kind:formation.kind==='single'?'hunt-target':'hunt-pack',sourceId:missionId,missionId,huntRunId:'balance-run',sector:mission.targetSector,
        stage:0,displayName:s.enemy.name,huntFormation:formation});
    if(legacy) for(const a of [...s.huntCombat!.battle.actors,...(s.huntCombat!.battle.pendingEnemyWaves??[]).flatMap(w=>w.actors)]) delete a.character.huntAiPolicy;
    return s;
}

export function shrineFixture(level:number, kind:HollowGateCombatKind, sustain=false, legacy=false, role?:'bandit'|'night-ninja'|'patrol', floor=1, noSustain=false) {
    const nodeId=`floor:${floor}:tile:8`;
    const run:HollowGateRunToken={playerName:'fixture',mintedAt:1,floorDepth:5,currentFloor:floor,seed:'balance',entryCurrencies:{},
        offeredAugmentIds:[],chosenAugmentId:null,dailyRunOrdinal:1,
        ...(role?{wanderers:{[String(floor)]:[{role,nodeId,origin:8,tile:8}]}}:{})};
    const binding=createHollowGateCombatBinding({playerName:'fixture',token:'offline',floor,nodeId,kind,runId:'balance-shrine',now:1000});
    const s=buildHollowGateSoloPveEncounter({binding,run,save:balanceSave(level,sustain,noSustain),now:1000,admin:null});
    if(legacy) {delete s.enemy.character.aiTurnPolicy;delete s.shrineAi;}
    return s;
}

export type BalanceResult={outcome:string|null;rounds:number;endHp:number;minHp:number;enemyHeals:number;enemyCasts:number;enemyMaxHp:number;playerMaxHp:number;actions:number;playerCounters?:{heal:number;clear:number;cleanse:number}};
export function simulateBalance(source:SoloPveSession,sustain:boolean,choices:{openingDebuff?:boolean;reverseDamage?:boolean;useCounters?:boolean;observe?:(session:Readonly<SoloPveSession>)=>void}={}):BalanceResult {
    let s=structuredClone(source),minHp=s.player.hp,enemyHeals=0,enemyCasts=0,actions=0;
    const playerCounters={heal:0,clear:0,cleanse:0};
    while(s.status==='active' && actions++<240) {
        choices.observe?.(s);
        const b=s.huntCombat?.battle;
        if(b && !b.actors.some(a=>a.side==='enemy' && a.hp>0)) {
            const next=applySoloPveAction(s,{type:'huntAction',action:{type:'wait'}});
            if(!next.applied) throw new Error(`Fixture wave transition refused: ${next.reason}`);
            s=next.session;
            minHp=Math.min(minHp,s.player.hp);
            continue;
        }
        const player=b?.actors.find(a=>a.id==='player') ?? s.player;
        const width=b?.map.width ?? 12;
        const foe=b?.actors.filter(a=>a.side==='enemy' && a.hp>0)
            .sort((a,c)=>hexDistance(player.pos,a.pos,width)-hexDistance(player.pos,c.pos,width) || a.id.localeCompare(c.id))[0] ?? s.enemy;
        const cds=b ? ('cooldowns' in player ? player.cooldowns as Record<string,number> : {}) : s.cooldowns.player;
        const ap=b?.activeAp ?? s.ap.player;
        const round=b?.round ?? s.round;
        const cost=(base:number)=>adjustedApCost(base, {
            lagged:hasCombatStatus(player.statuses,'Lag',round),
            overclocked:hasCombatStatus(player.statuses,'Overclock',round),
        });
        const kit=(player.character.jutsu as SoloPveJutsu[]).filter(j=>!elementalSealBlocks(j.element,player.statuses,round));
        if(b&&choices.useCounters) {
            const active=(t:Parameters<typeof isCombatStatusActive>[0])=>isCombatStatusActive(t,b.round);
            // Finish an obviously wounded opponent before spending a turn on
            // recovery. The same resolver decides whether the hit is lethal.
            if(foe.hp<=foe.maxHp*.4) {
                const finishers:SoloPveAction[]=[{type:'huntAction',action:{type:'attack',targetId:'id' in foe?String(foe.id):''}},
                    ...kit.filter(j=>Number(j.effectPower)>1&&cost(Number(j.ap))<=ap
                        &&hexDistance(player.pos,foe.pos,width)<=Number(j.range??1)).map(j=>({type:'huntAction' as const,
                        action:{type:'jutsu' as const,jutsuId:j.id,targetId:'id' in foe?String(foe.id):''}}))];
                let finish:ReturnType<typeof applySoloPveAction>|undefined;
                for(const action of finishers) {
                    const result=applySoloPveAction(s,action);
                    if(result.applied&&result.session.outcome==='win'){finish=result;break;}
                    const next=result.session.huntCombat?.battle;
                    // A paid 40+60 (or 40+40) kill can be safer than recovery.
                    // Look only within this human turn, never through an AI turn.
                    if(!result.applied||!next||next.round!==b.round||next.turnQueue[next.activeIndex]!==('id' in player?String(player.id):'')) continue;
                    for(const followup of finishers) {
                        if(followup.type!=='huntAction')continue;
                        if(followup.action.type==='attack'&&next.activeAp<cost(40))continue;
                        if(followup.action.type==='jutsu') {
                            const jutsuId=followup.action.jutsuId;
                            const move=(player.character.jutsu as SoloPveJutsu[]).find(j=>j.id===jutsuId);
                            if(!move||cost(Number(move.ap))>next.activeAp)continue;
                        }
                        const final=applySoloPveAction(result.session,followup);
                        if(final.applied&&final.session.outcome==='win'){finish=result;break;}
                    }
                    if(finish)break;
                }
                if(finish) {s=finish.session;minHp=Math.min(minHp,s.player.hp);continue;}
            }
            const negative=player.statuses.filter(t=>t.kind==='negative'&&t.rounds>0);
            const counters:SoloPveAction[]=[];
            if(player.hp<player.maxHp*.45) counters.push({type:'huntAction',action:{type:'heal'}});
            if(!player.statuses.some(t=>t.name==='Cleanse Prevent'&&active(t))&&negative.some(t=>['Poison','Ignition','Elemental Seal','Bloodline Seal'].includes(t.name)
                || t.name==='Wound'&&player.hp<player.maxHp*.45)) counters.push({type:'huntAction',action:{type:'cleanse'}});
            if(!foe.statuses.some(t=>t.name==='Clear Prevent'&&active(t))&&(foe.shield>=foe.maxHp*.1 || foe.statuses.some(t=>t.name==='Decrease Damage Taken'&&active(t)&&t.source!=='item-defense-pill')))
                counters.push({type:'huntAction',action:{type:'clear',targetId:'id' in foe?String(foe.id):''}});
            // Real legality is authoritative, including range, AP and cooldowns.
            let accepted:{action:SoloPveAction;result:ReturnType<typeof applySoloPveAction>}|undefined;
            for(const action of counters) {
                const result=applySoloPveAction(s,action);
                if(result.applied){accepted={action,result};break;}
            }
            if(accepted) {
                const action=accepted.action;
                if(action.type==='huntAction'&&['heal','clear','cleanse'].includes(action.action.type)) playerCounters[action.action.type as keyof typeof playerCounters]++;
                s=accepted.result.session;minHp=Math.min(minHp,s.player.hp);continue;
            }
        }
        const casts=kit.filter(j=>(cds[j.id] ?? 0)<=0 && cost(Number(j.ap ?? 40))<=ap
            && player.chakra>=Number(j.chakraCost ?? 0) && player.stamina>=Number(j.staminaCost ?? 0)
            && hexDistance(player.pos,foe.pos,width)<=Number(j.range ?? 1));
        const attacks=casts.filter(j=>Number(j.effectPower)>0 && Number(j.ap)>=60);
        const attack=choices.reverseDamage ? attacks.at(-1) : attacks[0];
        const debuff=choices.openingDebuff ? casts.find(j=>j.target==='OPPONENT' && !Number(j.effectPower)
            && (!attack||cost(Number(j.ap??40))+cost(Number(attack.ap??60))<=ap)
            && j.tags?.some(t=>['Increase Damage Taken','Ignition','Poison','Decrease Damage Given'].includes(t.name)
                && !foe.statuses.some(s=>s.name===t.name && s.rounds>0))) : undefined;
        const support=sustain
            ? casts.find(j=>j.tags?.some(t=>['Lifesteal','Absorb','Reflect'].includes(t.name)
                && !player.statuses.some(s=>s.name===t.name && s.rounds>0))):undefined;
        const jutsu=support ?? debuff ?? attack;
        let action:SoloPveAction;
        if(jutsu) action=b ? {type:'huntAction',action:{type:'jutsu',jutsuId:jutsu.id,targetId:foe===s.enemy?'':('id' in foe?String(foe.id):'')}}
            : {type:'jutsu',jutsuId:jutsu.id};
        else if(hexDistance(player.pos,foe.pos,width)<=1 && ap>=cost(40)) action=b?{type:'huntAction',action:{type:'attack',targetId:'id' in foe?String(foe.id):''}}:{type:'basicAttack'};
        else {
            // Use the learned, affordable mobility before spending an entire
            // opening on basic steps. Keep enough AP for the ranged follow-up.
            const flicker=kit.find(j=>j.id==='starter-universal-flicker'&&(cds[j.id]??0)<=0
                && player.chakra>=Number(j.chakraCost??0)&&player.stamina>=Number(j.staminaCost??0));
            const attacksInKit=kit.filter(j=>Number(j.effectPower)>0&&Number(j.ap)>=60);
            const desiredRange=Math.max(1,...attacksInKit.map(j=>Number(j.range??1)));
            const landing=flicker&&ap>=cost(Number(flicker.ap??20))+Math.min(...attacksInKit.map(j=>cost(Number(j.ap))))
                ? Array.from({length:width*(b?.map.height??10)},(_,tile)=>tile)
                    .filter(tile=>tile!==player.pos&&tile!==foe.pos&&!(b?.map.blockedTiles??s.environment.blockedTiles).includes(tile)
                        &&!b?.actors.some(a=>a.hp>0&&a.pos===tile)
                        &&hexDistance(player.pos,tile,width)<=Number(flicker.range??5)&&hexDistance(tile,foe.pos,width)<=desiredRange)
                    .sort((a,c)=>hexDistance(c,foe.pos,width)-hexDistance(a,foe.pos,width)||hexDistance(player.pos,a,width)-hexDistance(player.pos,c,width)||a-c)[0]
                :undefined;
            if(landing!==undefined) {
                const moved=applySoloPveAction(s,b?{type:'huntAction',action:{type:'jutsu',jutsuId:flicker!.id,tile:landing}}:{type:'jutsu',jutsuId:flicker!.id,tile:landing});
                if(moved.applied) {s=moved.session;minHp=Math.min(minHp,s.player.hp);continue;}
            }
            const tile=hexNeighbors(player.pos,width,b?.map.height ?? 10).filter(t=>t!==foe.pos && !(b?.map.blockedTiles ?? s.environment.blockedTiles).includes(t)
                && !b?.actors.some(a=>a.hp>0 && a.pos===t))
                .sort((a,c)=>hexDistance(a,foe.pos,width)-hexDistance(c,foe.pos,width) || a-c)[0];
            if(ap>=cost(30) && tile!==undefined && hexDistance(tile,foe.pos,width)<hexDistance(player.pos,foe.pos,width))
                action=b?{type:'huntAction',action:{type:'move',tile}}:{type:'move',tile};
            else action=b?{type:'huntAction',action:{type:'wait'}}:{type:'wait'};
        }
        const seq=s.eventSeq;
        const next=applySoloPveAction(s,action);
        if(!next.applied) throw new Error(`Fixture refused ${JSON.stringify(action)}: ${next.reason}`);
        s=next.session;
        minHp=Math.min(minHp,s.player.hp);
        if(!b) for(const e of s.events.filter(e=>e.seq>seq && e.actor==='enemy')) {
            if(e.action==='basicHeal') enemyHeals++;
            if(e.action==='jutsu') enemyCasts++;
            minHp=Math.min(minHp,e.after.player.hp);
            if(e.after.ap.enemy<0 || e.after.enemy.chakra<0 || e.after.enemy.stamina<0) throw new Error('Illegal resource budget');
        }
    }
    if(s.huntCombat) {
        const names=s.huntCombat.battle.actors.filter(a=>a.side==='enemy').map(a=>a.name);
        enemyCasts=s.log.filter(line=>names.some(name=>line.startsWith(name+' uses '))).length;
    }
    return {outcome:s.outcome,rounds:s.round,endHp:s.player.hp,minHp,enemyHeals,enemyCasts,
        enemyMaxHp:s.enemy.maxHp,playerMaxHp:s.player.maxHp,actions,...(choices.useCounters?{playerCounters}:{})};
}
