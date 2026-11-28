import {appendFileSync} from 'node:fs';
import type {Page,Request,Response} from '@playwright/test';
import type {JourneyProgress} from '../../../shared/first-pact-journey';

const actions=new Set(['journey-enter','journey-walk','journey-interact','journey-page','journey-party',
    'journey-growth','journey-ack-result','first-pact','turn','forfeit']);

/** Record the player's route and orders in an observer's local file, including across page reloads. */
export function observeFerryWalk(page:Page,file:string){
    const start=performance.now();
    let previousInput=0;
    let position:JourneyProgress['position']|null=null;
    let revision=-1;
    let recordingError:unknown;
    const pending=new Set<Promise<void>>();
    const origin=new URL(page.url()).origin;
    function write(data:Record<string,unknown>){
        appendFileSync(file,JSON.stringify({ms:Math.round(performance.now()-start),...data})+'\n');
    }
    function journeyRequest(request:Request){
        const url=new URL(request.url());
        if(request.method()!=='POST'||url.origin!==origin||!['/api/first-pact/state','/api/pet/showdown'].includes(url.pathname))return;
        return request.postDataJSON();
    }
    function onRequest(request:Request){
        const body=journeyRequest(request);
        if(!body||!actions.has(body.action))return;
        const now=performance.now()-start;
        if(now-previousInput>=10_000)write({event:'input gap',durationMs:Math.round(now-previousInput),position});
        previousInput=now;
        const {action:input,site,scene,page:scenePage,tiles,party,petIds,encounterId,expectedRound,commands}=body;
        write({event:'input',input,position,site,scene,scenePage,tiles,party,petIds,encounterId,expectedRound,commands});
    }
    async function recordReply(response:Response){
        const input=journeyRequest(response.request())?.action;
        if(!actions.has(input)&&input!=='journey-state')return;
        const reply=await response.json().catch(()=>null);
        const journey:JourneyProgress|undefined=reply?.progress?.journey;
        if(journey&&journey.revision>=revision){
            position=journey.position;
            revision=journey.revision;
        }
        write({event:'reply',input,status:response.status(),position:journey?.position??position,revision:journey?.revision,scene:journey?.scene,
            cleared:journey?.cleared,round:reply?.state?.round,outcome:reply?.state?.outcome});
    }
    function onResponse(response:Response){
        const task=recordReply(response).catch(error=>{recordingError=error;});
        pending.add(task);
        void task.finally(()=>pending.delete(task));
    }
    write({event:'Tower ready',viewport:page.viewportSize()});
    page.on('request',onRequest);
    page.on('response',onResponse);
    return async (crossed:boolean)=>{
        page.off('request',onRequest);
        page.off('response',onResponse);
        await Promise.all(pending);
        write({event:crossed?'ferry crossed':'observation stopped',position});
        if(recordingError)throw recordingError;
    };
}
