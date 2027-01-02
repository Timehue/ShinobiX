import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {cwQueueAction,cwDeclareWar,cwChallengeAction,cwListWars,cwPollWars,sharedClanWarCache} from './clan-war-api.js';
import {onClanWarChange,onClanWarList} from './clan-war-read-api.js';
import {clanWarPetSideOf} from './clan-war-pet-api.js';
import {readPendingEconomyIntent} from './economy-request-intent.js';

function warRow(id:string, declaredBy:string) {
    return {id, declaredBy, clans:["Snow","Ember"], hp:{Snow:1000,Ember:1000}, villages:{},
        startedAt:1, updatedAt:10, pendingChallenges:[], completedChallenges:[]};
}

function installStorage(t:TestContext) {
    const rows=new Map<string,string>();
    const storage={getItem:(key:string)=>rows.get(key)??null,setItem:(key:string,value:string)=>rows.set(key,value),removeItem:(key:string)=>rows.delete(key)};
    for(const key of ['sessionStorage','localStorage','window']) {
        const original=Object.getOwnPropertyDescriptor(globalThis,key);
        Object.defineProperty(globalThis,key,{value:key==='window'?{setTimeout,clearTimeout}:storage,configurable:true});
        t.after(()=>{if(original)Object.defineProperty(globalThis,key,original);else Reflect.deleteProperty(globalThis,key);});
    }
    return storage;
}

test('accepted match wakes the host once, even if a queue reply leads the list and the next poll fails', async t => {
    const storage = installStorage(t);
    storage.setItem('shinobix:activePlayer','dawn');
    const war = { ...warRow('duel','dawn'), updatedAt: 12, pendingChallenges: [{ id: 'first', status: 'accepted' }] };
    let calls = 0, changes = 0;
    t.after(onClanWarChange(() => { changes++; }));
    t.mock.method(globalThis, 'fetch', async () => {
        if (++calls === 1) return Response.json({ war });
        if (calls === 2) return new Response('', { status: 503 });
        return Response.json({ wars: [war] });
    });
    assert.ok((await cwQueueAction({ warId: 'duel', action: 'ready', matchId: 'first' })).ok);
    assert.equal(changes, 1);
    assert.equal(await cwPollWars(), null);
    assert.equal(sharedClanWarCache.duel.pendingChallenges[0].id, 'first');
    assert.deepEqual(await cwListWars(), [war]);
    assert.equal(changes, 1);
});

test('the Scout Network follows the latest campaign even when the clan record loads last', async t => {
    const {watchWorldMapScouts} = await import('./use-world-map-scouts.js');
    const storage = installStorage(t);
    storage.setItem('shinobix:activePlayer', 'scout');
    let finishClan!: (value: Response) => void;
    const clan = new Promise<Response>(resolve => { finishClan = resolve; });
    const war = warRow('scouting','scout');
    let reply: () => Response = () => Response.json({ wars: [war] });
    t.mock.method(globalThis, 'fetch', (url: string) => url === '/api/save/clan-ember' ? clan : Promise.resolve(reply()));
    const updates: string[][] = [];
    const stop = watchWorldMapScouts('ember', info => {
        assert.equal(info.tier, 2);
        updates.push(info.enemyClans);
    });
    t.after(stop);
    await cwPollWars();
    reply = () => Response.json({ wars: [{ ...war, endedAt: 20, updatedAt: 20 }] });
    await cwPollWars();
    finishClan(Response.json({ name: 'Ember', members: [{ name: 'Scout' }], upgrades: { scoutNetwork: 15 } }));
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.deepEqual(updates, [[]]);

    const next = { ...war, id: 'second', clans: ['River', 'Ember'], updatedAt: 21 };
    reply = () => Response.json({ wars: [next, { ...war, id: 'other', clans: ['Mist', 'Rain'] }] });
    await cwPollWars();
    assert.deepEqual(updates.at(-1), ['River']);
    reply = () => new Response('', { status: 503 });
    assert.equal(await cwPollWars(), null);
    assert.deepEqual(updates, [[], ['River']]);
    reply = () => Response.json({ wars: [] });
    await cwPollWars();
    assert.deepEqual(updates, [[], ['River'], []]);
    stop();
    reply = () => Response.json({ wars: [next] });
    await cwPollWars();
    assert.equal(updates.length, 3);
});

test('pet side follows the campaign player key and keeps punctuation that distinguishes accounts', () => {
    const seats = { fromPlayer: 'dawnbird', acceptedPlayer: 'dawn-bird' };
    assert.equal(clanWarPetSideOf('Dawn Bird', seats), 'from');
    assert.equal(clanWarPetSideOf('Dawn-Bird', seats), 'to');
    assert.equal(clanWarPetSideOf('Dawn_Bird', seats), null);
    assert.equal(clanWarPetSideOf(' ', seats), null);
});

test('an account switch during action-code loading sends no queue, declaration or challenge request',async t=>{
    const storage=installStorage(t);
    let requests=0;
    t.mock.method(globalThis,'fetch',async()=>{requests++;throw new Error('No request should reach the server.');});
    for(const action of [
        ()=>cwQueueAction({warId:'rivalry',action:'join',mode:'pvp1v1'}),
        ()=>cwDeclareWar('Ember','alice'),
        ()=>cwChallengeAction({warId:'rivalry',action:'accept',challengeId:'match'}),
    ]) {
        storage.setItem('shinobix:activePlayer','alice');
        const result=action();
        storage.setItem('shinobix:activePlayer','bob');
        const response=await result;
        assert.equal(response.ok,false);
        assert.match(response.error??'',/signed-in player changed/);
    }
    assert.equal(requests,0);
});

test('a lazily loaded pool declaration retains its paid request id until a final response',async t=>{
    const storage=installStorage(t);
    storage.setItem('shinobix:activePlayer','alice');
    const bodies:Array<{requestId:string;funding:string;toClan:string}>=[];
    t.mock.method(globalThis,'fetch',async(_url:unknown,init:RequestInit)=>{
        bodies.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify(bodies.length===1?{error:'pending'}:{war:warRow('rivalry','alice'),character:{name:'Alice'},_saveVersion:2}),{
            status:bodies.length===1?503:200,headers:{'Content-Type':'application/json'},
        });
    });
    assert.equal((await cwDeclareWar('Ember','alice','pool')).ok,false);
    assert.ok(readPendingEconomyIntent('clan-war-declare',['alice','ember','pool']));
    assert.equal((await cwDeclareWar('Ember','alice','pool')).ok,true);
    assert.equal(bodies.length,2);
    assert.equal(bodies[0].requestId,bodies[1].requestId);
    assert.equal(bodies[0].funding,'pool');
    assert.equal(readPendingEconomyIntent('clan-war-declare',['alice','ember','pool']),null);
});

test('war-list polls coalesce per viewer and a late former-account reply cannot replace the current cache',{timeout:5000},async t=>{
    const storage=installStorage(t);
    storage.setItem('shinobix:activePlayer','alice');
    let finishFirst!:(value:Response)=>void,finishSecond!:(value:Response)=>void;
    let startFirst!:()=>void,startSecond!:()=>void;
    const firstAnswer=new Promise<Response>(resolve=>finishFirst=resolve),secondAnswer=new Promise<Response>(resolve=>finishSecond=resolve);
    const firstStarted=new Promise<void>(resolve=>startFirst=resolve),secondStarted=new Promise<void>(resolve=>startSecond=resolve);
    let requests=0;
    t.mock.method(globalThis,'fetch',async()=>{
        requests++;
        if(requests===1){startFirst();return firstAnswer;}
        startSecond();return secondAnswer;
    });
    const delivered:string[][]=[];
    t.after(onClanWarList(wars=>{delivered.push(wars.map(war=>war.id));}));
    const first=cwListWars(),duplicate=cwListWars();
    await firstStarted;
    await new Promise<void>(resolve=>setImmediate(resolve));
    assert.equal(requests,1);
    storage.setItem('shinobix:activePlayer','bob');
    const next=cwListWars();
    await secondStarted;
    finishSecond(new Response(JSON.stringify({wars:[warRow('bob-war','bob')]})));
    assert.deepEqual((await next).map(war=>war.id),['bob-war']);
    finishFirst(new Response(JSON.stringify({wars:[{...warRow('alice-war','alice'),updatedAt:20}]})));
    assert.deepEqual(await first,[]);
    assert.deepEqual(await duplicate,[]);
    assert.deepEqual(Object.keys(sharedClanWarCache),['bob-war']);
    assert.deepEqual(delivered,[['bob-war']]);
    assert.equal(requests,2);
});

test("a paid declaration needs the player save and a war with the selected rival", async t => {
    const storage = installStorage(t);
    storage.setItem("shinobix:activePlayer", "fern");
    const war = warRow("fern-vs-ember", "fern");
    const receipt = {war, character:{name:"Fern", clan:"Snow", honorSeals:0}, _saveVersion:4};
    const replies = [
        {war}, {...receipt, _saveVersion:-1}, {...receipt, character:{name:"other"}},
        {...receipt, war:{...war, clans:["Other", "Snow"]}}, {...receipt, war:{...war, declaredBy:"rival"}},
        {...receipt, war:{...war, pendingChallenges:undefined}}, receipt,
    ];
    const sent:string[] = [];
    t.mock.method(globalThis,"fetch",async (_url:unknown, init:RequestInit) => {
        sent.push(JSON.parse(String(init.body)).requestId);
        return Response.json(replies.shift());
    });
    while (replies.length > 1) {
        assert.equal((await cwDeclareWar("Ember","Fern")).ok, false);
        assert.equal(readPendingEconomyIntent("clan-war-declare",["fern","ember"])?.requestId, sent[0]);
    }
    const result = await cwDeclareWar("Ember","Fern");
    assert.equal(result.ok,true);
    assert.deepEqual(result, {ok:true,...receipt});
    assert.equal(new Set(sent).size,1);
    assert.equal(readPendingEconomyIntent("clan-war-declare",["fern","ember"]),null);
});

test("a declaration from a previous login cannot change the current player's balance or war", async t => {
    const storage = installStorage(t);
    storage.setItem("shinobix:activePlayer","dove");
    t.mock.method(globalThis,"fetch",async () => {
        storage.setItem("shinobix:activePlayer","rook");
        return Response.json({war:warRow("past","dove"),character:{name:"Dove"},_saveVersion:12});
    });
    assert.equal((await cwDeclareWar("Ember","Dove")).ok, false);
    assert.equal(sharedClanWarCache.past,undefined);
});

test("a malformed council list never partially updates a working campaign", async t => {
    const storage = installStorage(t);
    storage.setItem("shinobix:activePlayer","snow");
    const war = warRow("current","snow");
    let reply:unknown = {wars:[war]};
    t.mock.method(globalThis,"fetch",async () => Response.json(reply));
    const notices:number[]=[];
    t.after(onClanWarList(list=>notices.push(list.length)));
    assert.deepEqual(await cwPollWars(),[war]);
    for (const damaged of [{}, {ok:false,wars:[]}, {wars:[{...war,updatedAt:80},{id:"partial"}]},
        {wars:[{...war,updatedAt:90,campaignView:{}}]}, {wars:[{...war, pendingChallenges:[null]}]}]) {
        reply=damaged;
        assert.equal(await cwPollWars(),null);
        assert.deepEqual(sharedClanWarCache.current,war);
    }
    assert.deepEqual(notices,[1]);
});

test("queue and challenge responses must identify the requested war and challenge", async t => {
    const storage=installStorage(t);
    storage.setItem("shinobix:activePlayer","sky");
    const war=warRow("battle","sky");
    const challenge={id:"pair",status:"accepted"};
    let reply:unknown={};
    t.mock.method(globalThis,"fetch",async()=>Response.json(reply));
    const accept=()=>cwChallengeAction({warId:"battle",action:"accept",challengeId:"pair"});
    const join=()=>cwQueueAction({warId:"battle",action:"join",mode:"pvp1v1"});
    for (const damaged of [{}, {ok:false,war,challenge}, {war:{...war,id:"wrong"},challenge}, {war:{id:"battle"},challenge}]) {
        reply=damaged;
        assert.equal((await join()).ok,false);
        assert.equal((await accept()).ok,false);
    }
    assert.equal(sharedClanWarCache.wrong,undefined);
    reply={war,challenge:{id:"other"}};
    assert.equal((await accept()).ok,false);
    reply={war,challenge};
    assert.equal((await accept()).ok,true);
    reply={war};
    assert.equal((await join()).ok,true);
});

test("a successful declaration supersedes an older in-flight empty council list",async t=>{
    const storage=installStorage(t);
    storage.setItem("shinobix:activePlayer","lark");
    const war=warRow("lark-vs-ember","lark");
    const receipt={war,character:{name:"Lark",clan:"Snow",honorSeals:15},_saveVersion:3};
    let start!:()=>void,finish!:()=>void,reads=0;
    const started=new Promise<void>(resolve=>start=resolve);
    const pending=new Promise<void>(resolve=>finish=resolve);
    t.mock.method(globalThis,"fetch",async (url:string)=>{
        if(url.endsWith("/declare"))return Response.json(receipt);
        if(++reads===1){start();await pending;return Response.json({wars:[]});}
        return Response.json({wars:[war]});
    });
    const arrived:string[][]=[];
    t.after(onClanWarList(list=>arrived.push(list.map(w=>w.id))));
    const older=cwPollWars();
    await started;
    assert.equal((await cwDeclareWar("Ember","Lark")).ok,true);
    const newer=cwPollWars();
    await new Promise<void>(resolve=>setImmediate(resolve));
    finish();
    assert.deepEqual(await newer,[war]);
    assert.deepEqual(await older,[war]);
    assert.equal(arrived.some(ids=>ids.length===0),false);
});
