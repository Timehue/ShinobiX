import assert from 'node:assert/strict';
import { before, beforeEach, afterEach, test } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.ADMIN_PASSWORD = 'clan-recovery-memory-only';
delete process.env.SESSION_SECRET;
type Handler = (req: never, res: never) => Promise<unknown>;
let kv: typeof import('../_storage.js').kv;
let mission: Handler;
let exchange: Handler;
let originalSet: typeof kv.set;
let originalCas: typeof kv.compareSet;
const realNow = Date.now;
const clanKey = 'save:clan-recoveryclan';
const playerKey = 'save:recoverymember';
const clanName = 'Recovery Clan';
const playerName = 'recoverymember';
let time = new Date('2026-09-14T12:00:00Z').getTime();
const requestId = (suffix = 'a') => `cex-${time}-${suffix.repeat(32)}`;

before(async () => {
 ({kv} = await import('../_storage.js'));
 mission = (await import('./mission/claim.js')).default as unknown as Handler;
 exchange = (await import('./exchange/purchase.js')).default as unknown as Handler;
 originalSet = kv.set.bind(kv);
 originalCas = kv.compareSet.bind(kv);
});
beforeEach(async () => {
 kv.set = originalSet; kv.compareSet = originalCas;
 time = new Date('2026-09-14T12:00:00Z').getTime();
 Date.now = () => time;
 for (const key of await kv.keys('*')) await kv.del(key);
 await kv.set(clanKey, {name: clanName, level: 25, xp: 0, treasury: {ryo: 1000, warSupply: 10}, members: [{name: playerName, battleContrib: 20, month: '2026-09'}]});
 await kv.set(playerKey, {_saveVersion: 1, character: {name: playerName, clan: clanName, clanPoints: 4000}});
});
afterEach(() => {kv.set = originalSet; kv.compareSet = originalCas; Date.now = realNow;});

async function post(handler: Handler, body: Record<string, unknown>) {
 const output = {status: 200, body: {} as Record<string, any>};
 const res = {setHeader() {return res;}, status(n: number) {output.status=n; return res;}, json(body: Record<string, any>) {output.body=body; return res;}, end() {return res;}};
 await handler({method:'POST', body:{playerName, clan:clanName, ...body}, query:{}, headers:{'x-admin-password':process.env.ADMIN_PASSWORD}, socket:{remoteAddress:'127.0.0.89'}} as never, res as never);
 return output;
}
async function state() {
 return {clan: await kv.get<Record<string, any>>(clanKey), player: await kv.get<Record<string, any>>(playerKey)};
}
function interruptWrite(keyToFail: string, boundary: 'before' | 'after') {
 let hit=false;
 kv.set = async (key, value, options) => {
  if (key !== keyToFail || hit) return originalSet(key,value,options);
  hit=true;
  if (boundary === 'after') await originalSet(key,value,options);
  throw new Error(`injected ${boundary} write`);
 };
 kv.compareSet = async (key, expected, value, options) => {
  if (key !== keyToFail || hit) return originalCas(key,expected,value,options);
  hit=true;
  if (boundary === 'after') await originalCas(key,expected,value,options);
  throw new Error(`injected ${boundary} CAS acknowledgement`);
 };
 return () => {assert(hit, 'fault must reach the intended boundary'); kv.set=originalSet; kv.compareSet=originalCas;};
}

test('mission resumes a new-protocol interruption before shared credit, once', async () => {
 const restore=interruptWrite(clanKey,'before');
 const first=await post(mission,{missionKey:'battle'}); restore();
 assert(first.status >= 500);
 assert.equal((await state()).player!.character.clanPoints,4000, 'no personal credit before shared proof');
 time += 61_000;
 const retry=await post(mission,{missionKey:'battle'});
 assert.equal(retry.status,200);
 const paid=await state();
 assert.equal(paid.clan!.treasury.ryo,3500);
 assert(paid.clan!.xp > 0);
 assert.equal(paid.player!.character.clanPoints,4065);
 await post(mission,{missionKey:'battle'});
 assert.deepEqual(await state(),paid);
});

test('mission lost shared-write acknowledgement never credits the clan twice', async () => {
 const restore=interruptWrite(clanKey,'after');
 await post(mission,{missionKey:'battle'}); restore();
 time += 61_000;
 assert.equal((await post(mission,{missionKey:'battle'})).status,200);
 assert.equal((await state()).clan!.treasury.ryo,3500);
 assert.equal((await state()).player!.character.clanPoints,4065);
});

test('historical pending mission receipts cannot authorize another shared or personal grant', async () => {
 const {clanPointWeekKey}=await import('../_clan-points.js');
 const week=clanPointWeekKey(new Date(time));
 await kv.set(`clan:mission-claimed:recoveryclan:${week}:battle`, {version:4, state:'pending', ownerId:'old-owner', fingerprint:`clan-mission:recoveryclan:${week}:battle`, createdAt:time-120_000, leaseExpiresAt:time-60_000});
 const before=await state();
 const out=await post(mission,{missionKey:'battle'});
 assert(out.status >= 400, 'ambiguous old pending must not claim success');
 assert.deepEqual(await state(),before);
});

test('new mission receipt keeps personal credit once even after the display history is full', async () => {
 assert.equal((await post(mission,{missionKey:'battle'})).status,200);
 const saved=(await state()).player!;
 saved.character.clanPointHistory=Array.from({length:30},(_,i)=>({id:`later-${i}`,ts:time,amount:1}));
 await kv.set(playerKey,saved);
 const before=await state();
 assert.equal((await post(mission,{missionKey:'battle'})).status,200);
 assert.deepEqual(await state(),before);
});

for (const boundary of ['before','after'] as const) {
 test(`Exchange recovers ${boundary} clan credit without refunding an uncertain debit`, async () => {
  const id=requestId();
  const restore=interruptWrite(clanKey,boundary);
  await post(exchange,{itemId:'greaterWarSupplyGrant',requestId:id}); restore();
  assert.equal((await state()).player!.character.clanPoints,2250, 'a thrown acknowledgement is not refund proof');
  const retry=await post(exchange,{itemId:'greaterWarSupplyGrant',requestId:id});
  assert.equal(retry.status,200);
  const paid=await state();
  assert.equal(paid.clan!.treasury.warSupply,1510);
  assert.equal(paid.player!.character.clanPoints,2250);
  assert.equal(retry.body._saveVersion,paid.player!._saveVersion);
  const again=await post(exchange,{itemId:'greaterWarSupplyGrant',requestId:id});
  assert.equal(again.status,200);
  assert.deepEqual(await state(),paid);
 });
}

test('Exchange exact retry and two genuine purchases retain their distinct identity', async () => {
 const id=requestId();
 assert.equal((await post(exchange,{itemId:'warSupplyGrant',requestId:id})).status,200);
 assert.equal((await post(exchange,{itemId:'warSupplyGrant',requestId:id})).status,200);
 assert.equal((await state()).clan!.treasury.warSupply,510);
 assert.equal((await post(exchange,{itemId:'warSupplyGrant',requestId:requestId('b')})).status,200);
 assert.equal((await state()).clan!.treasury.warSupply,1010);
 assert.equal((await state()).player!.character.clanPoints,2500);
});

test('Exchange rejects reusing an intent for another item or clan', async () => {
 const id=requestId();
 assert.equal((await post(exchange,{itemId:'warSupplyGrant',requestId:id})).status,200);
 const before=await state();
 assert.equal((await post(exchange,{itemId:'greaterWarSupplyGrant',requestId:id})).status,409);
 assert((await post(exchange,{itemId:'warSupplyGrant',requestId:id,clan:'Other Clan'})).status >= 400);
 assert.deepEqual(await state(),before);
});

test('Exchange still serves legacy callers without a request ID', async () => {
 assert.equal((await post(exchange,{itemId:'warSupplyGrant'})).status,200);
 assert.equal((await post(exchange,{itemId:'warSupplyGrant'})).status,200);
 assert.equal((await state()).clan!.treasury.warSupply,1010);
});

for (const boundary of ['before','after'] as const) test(`Exchange resumes ${boundary} its player debit`,async()=>{
 const id=requestId();
 const restore=interruptWrite(playerKey,boundary);
 await post(exchange,{itemId:'greaterWarSupplyGrant',requestId:id}); restore();
 assert.equal((await post(exchange,{itemId:'greaterWarSupplyGrant',requestId:id})).status,200);
 assert.equal((await state()).player!.character.clanPoints,2250);
 assert.equal((await state()).clan!.treasury.warSupply,1510);
});

test('simultaneous Exchange retries settle once',async()=>{
 const body={itemId:'warSupplyGrant',requestId:requestId()};
 const results=await Promise.all([post(exchange,body),post(exchange,body),post(exchange,body)]);
 assert(results.every(result=>result.status===200));
 assert.equal((await state()).player!.character.clanPoints,3250);
 assert.equal((await state()).clan!.treasury.warSupply,510);
});

test('a suspended Exchange writer cannot overwrite a successor after its lock expires',{timeout:10000},async()=>{
 const body={itemId:'warSupplyGrant',requestId:requestId()};
 let release!:()=>void;
 let announce!:()=>void;
 const resumed=new Promise<void>(resolve=>{release=resolve;});
 const paused=new Promise<void>(resolve=>{announce=resolve;});
 let hit=false;
 kv.compareSet=async(key,expected,value,options)=>{
  if(key===playerKey&&!hit){hit=true;announce();await resumed;}
  return originalCas(key,expected,value,options);
 };
 const first=post(exchange,body);
 await paused;
 time+=6000;
 let second;
 try {second=await post(exchange,body);} finally {release();}
 assert.equal(second.status,200);
 assert.equal((await first).status,200);
 assert.equal((await state()).player!.character.clanPoints,3250);
 assert.equal((await state()).clan!.treasury.warSupply,510);
});

test('Exchange retry across weekly rollover uses the original debit and permits a genuinely new weekly purchase',async()=>{
 const id=requestId();
 const restore=interruptWrite(clanKey,'before');
 await post(exchange,{itemId:'greaterWarSupplyGrant',requestId:id}); restore();
 time+=8*86_400_000;
 assert.equal((await post(exchange,{itemId:'greaterWarSupplyGrant',requestId:id})).status,200);
 assert.equal((await state()).player!.character.clanPoints,2250);
 assert.equal((await post(exchange,{itemId:'greaterWarSupplyGrant',requestId:requestId('b')})).status,200);
 assert.equal((await state()).clan!.treasury.warSupply,3010);
 assert.equal((await state()).player!.character.clanPoints,500);
});

test('expired and future Exchange request identities cannot authorize value',async()=>{
 const before=await state();
 for(const stamp of [time-91*86_400_000,time+120_000]){
  const out=await post(exchange,{itemId:'warSupplyGrant',requestId:`cex-${stamp}-${'d'.repeat(32)}`});
  assert(out.status>=400);
 }
 assert.deepEqual(await state(),before);
});

test('Exchange ignores forged price and reward fields and rejects a wrong actor before debit',async()=>{
 assert.equal((await post(exchange,{itemId:'warSupplyGrant',requestId:requestId(),cost:0,amount:999999,reward:{kind:'treasury',amount:999999}})).status,200);
 assert.equal((await state()).player!.character.clanPoints,3250);
 assert.equal((await state()).clan!.treasury.warSupply,510);
 assert.equal((await post(exchange,{playerName:'missingplayer',itemId:'warSupplyGrant',requestId:requestId('b')})).status,404);
});

test('a legacy Exchange caller resumes an interrupted debit without a new charge',async()=>{
 const restore=interruptWrite(clanKey,'before');
 await post(exchange,{itemId:'greaterWarSupplyGrant'}); restore();
 assert.equal((await post(exchange,{itemId:'greaterWarSupplyGrant'})).status,200);
 assert.equal((await state()).player!.character.clanPoints,2250);
 assert.equal((await state()).clan!.treasury.warSupply,1510);
});

test('mission point interruption retries the sealed contributor set even after contributions change',async()=>{
 const restore=interruptWrite(playerKey,'before');
 assert((await post(mission,{missionKey:'battle'})).status>=500); restore();
 const clan=(await state()).clan!;
 clan.members[0].battleContrib=0;
 await kv.set(clanKey,clan);
 assert.equal((await post(mission,{missionKey:'battle'})).status,200);
 assert.equal((await state()).player!.character.clanPoints,4065);
 assert.equal((await state()).clan!.treasury.ryo,3500);
});

test('new weekly mission claims remain distinct from prior-week receipts, and each week needs new progress',async()=>{
 assert.equal((await post(mission,{missionKey:'battle'})).status,200);
 time+=7*86_400_000;
 // Weekly by design (owner ruling 2026-11-29): the month's 20 battles already paid.
 assert.equal((await post(mission,{missionKey:'battle'})).status,409);
 assert.equal((await state()).clan!.treasury.ryo,3500);
 // A fresh target of battles this week pays the second claim, under its own receipt.
 const clan=(await state()).clan!;
 clan.members[0].battleContrib=40;
 await kv.set(clanKey,clan);
 assert.equal((await post(mission,{missionKey:'battle'})).status,200);
 assert.equal((await state()).player!.character.clanPoints,4130);
 assert.equal((await state()).clan!.treasury.ryo,6000);
});

test('the claimed list keeps a paid mission until new progress makes it payable again',async()=>{
 const listed=async()=>{
  const output={status:200,body:{} as Record<string,any>};
  const res={setHeader(){return res;},status(n:number){output.status=n;return res;},json(body:Record<string,any>){output.body=body;return res;},end(){return res;}};
  await mission({method:'GET',query:{clan:clanName},headers:{},socket:{remoteAddress:'127.0.0.89'}} as never,res as never);
  return output.body.claimed as string[];
 };
 assert.equal((await post(mission,{missionKey:'battle'})).status,200);
 time+=7*86_400_000;
 assert.ok((await listed()).includes('battle'),'no new battles yet: still claimed, so no Claim button');
 const clan=(await state()).clan!;
 clan.members[0].battleContrib=40;
 await kv.set(clanKey,clan);
 assert.ok(!(await listed()).includes('battle'),'twenty new battles: claimable again');
});

test('a replayed claim in the same week keeps the baseline, so later work still counts',async()=>{
 assert.equal((await post(mission,{missionKey:'battle'})).status,200);
 const clan=(await state()).clan!;
 clan.members[0].battleContrib=30; // ten more battles after the claim
 await kv.set(clanKey,clan);
 assert.equal((await post(mission,{missionKey:'battle'})).status,200, 'the same-week replay answers as before');
 time+=7*86_400_000;
 const later=(await state()).clan!;
 later.members[0].battleContrib=40; // ten more again: twenty new since the claim
 await kv.set(clanKey,later);
 assert.equal((await post(mission,{missionKey:'battle'})).status,200, 'the replay did not reset the baseline to 30');
});

test('a clan mission proof pre-seeded before the new field was protected cannot mint personal points',async()=>{
 const clan=(await state()).clan!;
 clan.clanMissionSettlements=[{key:'clan:mission-claimed:recoveryclan:2026-W38:battle',fingerprint:'clan-mission:recoveryclan:2026-W38:battle',weekKey:'2026-W38',missionKey:'battle',createdAt:time,clanXp:450,treasury:{ryo:2500},pointAmount:40,pointMembers:[playerName]}];
 await kv.set(clanKey,clan);
 const before=await state();
 assert((await post(mission,{missionKey:'battle'})).status>=400);
 assert.deepEqual(await state(),before);
});

test('a pre-seeded Exchange debit field without a server-minted journal cannot authorize treasury credit',async()=>{
 const {settlementFingerprint,settlementTransactionId}=await import('../_durable-settlement.js');
 const {CLAN_EXCHANGE_ITEMS}=await import('./_exchange.js');
 const id=requestId();
 const player=(await state()).player!;
 player.character.clanExchangeSettlements=[{requestId:id,transactionId:settlementTransactionId('clan-exchange',`${playerName}:${id}`),fingerprint:settlementFingerprint({playerName,clanSlug:'recoveryclan',itemId:'greaterWarSupplyGrant'}),clanSlug:'recoveryclan',createdAt:time,item:CLAN_EXCHANGE_ITEMS.find(item=>item.id==='greaterWarSupplyGrant'),purchaseCount:1,remaining:0}];
 await kv.set(playerKey,player);
 const before=await state();
 assert((await post(exchange,{itemId:'greaterWarSupplyGrant',requestId:id})).status>=400);
 assert.deepEqual(await state(),before);
});

test('an interrupted Exchange reservation revalidates the actual debit week without stranding future purchases',async()=>{
 const oldId=requestId();
 const restore=interruptWrite(playerKey,'before');
 assert((await post(exchange,{itemId:'greaterWarSupplyGrant',requestId:oldId})).status>=500); restore();
 assert.equal((await post(exchange,{itemId:'greaterWarSupplyGrant',requestId:requestId('b')})).status,200);
 assert.equal((await post(exchange,{itemId:'greaterWarSupplyGrant',requestId:oldId})).status,409);
 time+=7*86_400_000;
 assert.equal((await post(exchange,{itemId:'greaterWarSupplyGrant',requestId:oldId})).status,200);
 assert.equal((await state()).player!.character.clanPoints,500);
 assert.equal((await state()).clan!.treasury.warSupply,3010);
});

for(const tamper of ['token','reward'] as const) test(`Exchange refuses a ${tamper} mismatch against its private reservation`,async()=>{
 const id=requestId();
 const restore=interruptWrite(clanKey,'before');
 await post(exchange,{itemId:'warSupplyGrant',requestId:id}); restore();
 const player=(await state()).player!;
 const proof=player.character.clanExchangeSettlements[0];
 if(tamper==='token') proof.proofToken='invented-token';
 else proof.item.reward.amount=999999;
 await kv.set(playerKey,player);
 const before=await state();
 assert((await post(exchange,{itemId:'warSupplyGrant',requestId:id})).status>=400);
 assert.deepEqual(await state(),before);
});

for(const boundary of ['before','after'] as const) test(`Exchange recovers ${boundary} its final journal write without another debit or credit`,async()=>{
 const {durableSettlementKey,settlementTransactionId}=await import('../_durable-settlement.js');
 const id=requestId();
 const key=durableSettlementKey(settlementTransactionId('clan-exchange',`${playerName}:${id}`));
 let hit=false;
 kv.set=async(k,value,opts)=>{
  if(k!==key||(value as {state?:string})?.state!=='completed'||hit)return originalSet(k,value,opts);
  hit=true;
  if(boundary==='after')await originalSet(k,value,opts);
  throw new Error('injected final journal acknowledgement');
 };
 assert((await post(exchange,{itemId:'warSupplyGrant',requestId:id})).status>=500);
 assert(hit);kv.set=originalSet;
 const paid=await state();
 assert.equal((await post(exchange,{itemId:'warSupplyGrant',requestId:id})).status,200);
 assert.deepEqual(await state(),paid);
});

test('mission refuses a mismatched server owner before personal credit',async()=>{
 const restore=interruptWrite(playerKey,'before');
 await post(mission,{missionKey:'battle'});restore();
 const clan=(await state()).clan!;
 clan.clanMissionSettlements[0].ownerId='invented-owner';
 await kv.set(clanKey,clan);
 const before=await state();
 assert((await post(mission,{missionKey:'battle'})).status>=400);
 assert.deepEqual(await state(),before);
});

for(const boundary of ['before','after'] as const) test(`mission recovers ${boundary} its private reservation write`,async()=>{
 const key='clan:mission-claimed:recoveryclan:2026-W38:battle';
 const restore=interruptWrite(key,boundary);
 await post(mission,{missionKey:'battle'});restore();
 time+=61_000;
 assert.equal((await post(mission,{missionKey:'battle'})).status,200);
 assert.equal((await state()).clan!.treasury.ryo,3500);
 assert.equal((await state()).player!.character.clanPoints,4065);
});

for(const boundary of ['before','after'] as const) test(`mission recovers ${boundary} its final receipt commit`,async()=>{
 const key='clan:mission-claimed:recoveryclan:2026-W38:battle';
 let hit=false;
 kv.set=async(k,value,opts)=>{
  if(k!==key||(value as {state?:string})?.state!=='committed'||hit)return originalSet(k,value,opts);
  hit=true;
  if(boundary==='after')await originalSet(k,value,opts);
  throw new Error('injected final mission acknowledgement');
 };
 await post(mission,{missionKey:'battle'});
 assert(hit);kv.set=originalSet;
 const paid=await state();
 assert.equal((await post(mission,{missionKey:'battle'})).status,200);
 assert.deepEqual(await state(),paid);
});

test('simultaneous mission retries do not duplicate shared or personal value',async()=>{
 const results=await Promise.all([post(mission,{missionKey:'battle'}),post(mission,{missionKey:'battle'}),post(mission,{missionKey:'battle'})]);
 assert(results.every(result=>result.status===200));
 assert.equal((await state()).clan!.treasury.ryo,3500);
 assert.equal((await state()).player!.character.clanPoints,4065);
});

test('mission CAS fences a suspended shared writer after both lock and active receipt lease expire',{timeout:10000},async()=>{
 let release!:()=>void;
 let announce!:()=>void;
 const resumed=new Promise<void>(resolve=>{release=resolve;});
 const paused=new Promise<void>(resolve=>{announce=resolve;});
 let hit=false;
 kv.compareSet=async(key,expected,value,options)=>{
  if(key===clanKey&&!hit){hit=true;announce();await resumed;}
  return originalCas(key,expected,value,options);
 };
 const first=post(mission,{missionKey:'battle'});
 await paused;
 time+=61_000;
 let second;
 try {second=await post(mission,{missionKey:'battle'});} finally {release();}
 assert.equal(second.status,200);
 assert.equal((await first).status,200);
 assert.equal((await state()).clan!.treasury.ryo,3500);
 assert.equal((await state()).player!.character.clanPoints,4065);
});

async function readMissionBoard() {
 const output={status:200,body:{} as Record<string,any>};
 const res={setHeader(){return res;},status(n:number){output.status=n;return res;},json(body:Record<string,any>){output.body=body;return res;},end(){return res;}};
 await mission({method:'GET',query:{clan:clanName},headers:{},socket:{remoteAddress:'127.0.0.89'}} as never,res as never);
 assert.equal(output.status,200);
 return output.body;
}

test('a prior reward displays new progress separately and another goal cannot mark it paid',async()=>{
 const paid=await post(mission,{missionKey:'battle'});
 assert.equal(paid.status,200);
 assert.deepEqual((await readMissionBoard()).paidThisWeek,['battle']);
 time+=7*86_400_000;
 const clan=(await state()).clan!;
 clan.members[0].battleContrib=27;
 clan.members[0].missionContrib=50;
 await kv.set(clanKey,clan);
 const board=await readMissionBoard();
 assert.ok(board.claimed.includes('battle'),'older clients still hide a premature claim');
 assert.deepEqual(board.paidThisWeek,[]);
 assert.equal(board.progressSinceClaim.battle,7);
 const next=await post(mission,{missionKey:'mission',weekKey:board.weekKey});
 assert.equal(next.status,200);
 assert.deepEqual(next.body.paidThisWeek,['mission']);
 const saved=(await state()).clan!;
 saved.members[0].battleContrib=40;
 await kv.set(clanKey,saved);
 const ready=await readMissionBoard();
 assert.equal(ready.progressSinceClaim.battle,20);
 assert.equal(ready.claimed.includes('battle'),false);
 assert.equal(ready.paidThisWeek.includes('battle'),false);
 assert.equal((await post(mission,{missionKey:'battle',weekKey:board.weekKey})).status,200);
 assert.equal((await state()).clan!.treasury.ryo,9500);
});

test('a partial clan mission payment remains finishable on the board after reloading',async()=>{
 const restore=interruptWrite(playerKey,'before');
 const attempt=await post(mission,{missionKey:'battle'});
 restore();
 assert.ok(attempt.status>=500);
 const pending=await readMissionBoard();
 assert.deepEqual(pending.pending,['battle']);
 assert.equal(pending.paidThisWeek.includes('battle'),false);
 assert.equal(pending.claimed.includes('battle'),false);
 const recovered=await post(mission,{missionKey:'battle',weekKey:pending.weekKey});
 assert.equal(recovered.status,200);
 const paid=await readMissionBoard();
 assert.deepEqual(paid.pending,[]);
 assert.deepEqual(paid.paidThisWeek,['battle']);
 assert.equal((await state()).clan!.treasury.ryo,3500);
 assert.equal((await state()).player!.character.clanPoints,4065);
});

test('a button held across the weekly reset cannot redeem a different week',async()=>{
 const board=await readMissionBoard();
 time+=7*86_400_000;
 const before=await state();
 const reply=await post(mission,{missionKey:'battle',weekKey:board.weekKey});
 assert.equal(reply.status,409);
 assert.deepEqual(await state(),before);
 assert.equal((await post(mission,{missionKey:'battle',weekKey:(await readMissionBoard()).weekKey})).status,200);
});

test('only a named catalog mission can be redeemed',async()=>{
 const before=await state();
 for(const missionKey of ['unassigned','toString','constructor']){
  assert.equal((await post(mission,{missionKey})).status,400);
 }
 assert.deepEqual(await state(),before);
});

test('mission progress reads only this membership and month, caps goals, and reports no individual counters', async()=>{
 const clan=(await state()).clan!;
 clan.members=[
  {name:playerName, level:15, month:'2026-09', battleContrib:6, missionContrib:2, eventContrib:30},
  {name:'oldermember', level:80, month:'2026-08', battleContrib:100, missionContrib:100, eventContrib:50},
 ];
 await kv.set(clanKey,clan);
 const player=(await state()).player!;
 player.character.clanContribMonth='2026-09';
 player.character.clanBattleContrib=125;
 await kv.set(playerKey,player);
 const board=await readMissionBoard();
 assert.deepEqual(board.progressSinceClaim,{battle:6,mission:2,hush:1,guard:1,donation:25000,training:57,raid:5});
 assert.doesNotMatch(JSON.stringify(board),/oldermember|recoverymember|battleContrib|memberContribBase/);
 assert.equal((await post(mission,{missionKey:'battle',weekKey:board.weekKey})).status,409);
});

test('an interrupted mission progress write cannot separate the treasury grant from the battles it spent',async()=>{
 const key='clan:mission-baseline:recoveryclan:2026-09:battle';
 const restore=interruptWrite(key,'before');
 const attempt=await post(mission,{missionKey:'battle'});
 restore();
 assert.ok(attempt.status>=500);
 assert.equal((await state()).clan!.treasury.ryo,1000);
 assert.equal((await state()).player!.character.clanPoints,4000);
 assert.equal(await kv.get(key),null);
 assert.equal((await post(mission,{missionKey:'battle'})).status,503,'the original reservation is still live');
 time+=61_000;
 assert.equal((await post(mission,{missionKey:'battle'})).status,200);
 time+=7*86_400_000;
 assert.equal((await post(mission,{missionKey:'battle'})).status,409);
 assert.equal((await state()).clan!.treasury.ryo,3500);
 assert.equal((await state()).player!.character.clanPoints,4065);
});

test('losing the acknowledgement for progress keeps the matching treasury grant and the original count',async()=>{
 const key='clan:mission-baseline:recoveryclan:2026-09:battle';
 const restore=interruptWrite(key,'after');
 const attempt=await post(mission,{missionKey:'battle'});
 restore();
 assert.equal(attempt.status,200);
 assert.equal((await kv.get<{totals:{battle:number}}>(key))?.totals.battle,20);
 assert.equal((await post(mission,{missionKey:'battle'})).status,200);
 assert.equal((await state()).clan!.treasury.ryo,3500);
 assert.equal((await state()).player!.character.clanPoints,4065);
});

test('a clan claim waiting for the hall to unlock cannot settle last week against this week’s progress',async()=>{
 time=Date.parse('2026-09-20T23:59:59.999Z');
 const board=await readMissionBoard();
 const before=await state();
 const originalKeys=kv.keys;
 // The territory read runs between the request check and the locked clan read.
 kv.keys=async pattern=>{
  const keys=await originalKeys(pattern);
  time=Date.parse('2026-09-21T00:00:00.000Z');
  return keys;
 };
 try {
  const attempt=await post(mission,{missionKey:'battle',weekKey:board.weekKey});
  assert.equal(attempt.status,409);
 } finally {kv.keys=originalKeys;}
 assert.notEqual((await readMissionBoard()).weekKey,board.weekKey);
 assert.deepEqual(await state(),before);
 assert.equal((await post(mission,{missionKey:'battle',weekKey:(await readMissionBoard()).weekKey})).status,200);
});

test('a same-week replay after a month change cannot spend the next month’s work',async()=>{
 time=Date.parse('2026-09-30T23:58:00Z');
 const {weekKey}=await readMissionBoard();
 assert.equal((await post(mission,{missionKey:'battle',weekKey})).status,200);
 time=Date.parse('2026-10-02T12:00:00Z');
 const clan=(await state()).clan!;
 clan.members[0]={...clan.members[0],month:'2026-10',battleContrib:20};
 await kv.set(clanKey,clan);
 assert.equal((await readMissionBoard()).weekKey,weekKey);
 assert.equal((await post(mission,{missionKey:'battle',weekKey})).status,200);
 time=Date.parse('2026-10-05T12:00:00Z');
 const board=await readMissionBoard();
 assert.equal(board.progressSinceClaim.battle,20);
 assert.equal((await post(mission,{missionKey:'battle',weekKey:board.weekKey})).status,200);
 assert.equal((await state()).clan!.treasury.ryo,6000);
 assert.equal((await state()).player!.character.clanPoints,4130);
});

test('a store without multi-key writes keeps a failed counter update pending until retry',async()=>{
 const combine=kv.compareSetMany;
 assert.ok(combine);
 const key='clan:mission-baseline:recoveryclan:2026-09:battle';
 try {
  delete kv.compareSetMany;
  const restore=interruptWrite(key,'before');
  const attempt=await post(mission,{missionKey:'battle'});
  restore();
  assert.ok(attempt.status>=500);
  assert.equal((await state()).clan!.treasury.ryo,3500);
  assert.equal((await state()).player!.character.clanPoints,4000);
  const board=await readMissionBoard();
  assert.deepEqual(board.pending,['battle']);
  assert.equal((await post(mission,{missionKey:'battle',weekKey:board.weekKey})).status,200);
  assert.equal((await kv.get<{totals:{battle:number}}>(key))?.totals.battle,20);
  assert.equal((await state()).clan!.treasury.ryo,3500);
  assert.equal((await state()).player!.character.clanPoints,4065);
  time+=7*86_400_000;
  assert.equal((await post(mission,{missionKey:'battle'})).status,409);
 } finally {kv.compareSetMany=combine;}
});

for(const action of ['replaying','finishing','finishing an older receipt for'] as const) test(`a second member ${action} a mission cannot take another claim bonus or objective credit`,async()=>{
 const interrupted=action!=='replaying';
 const {issuePlayerToken}=await import('../_auth.js');
 const objectives=await import('./_objective-store.js');
 objectives.evictClanObjectiveCache();
 process.env.SESSION_SECRET='two-member-local-test-secret-for-missions';
 const relief='harborfriend';
 const reliefKey='save:'+relief;
 try {
  const initial=await state();
  await kv.set(clanKey,{...initial.clan,founderName:playerName,hallTier:1,members:[
   initial.clan!.members[0],{name:relief,month:'2026-09',battleContrib:5},
  ]});
  await kv.set(playerKey,{...initial.player,_saveAt:time,character:{...initial.player!.character,level:40}});
  await kv.set(reliefKey,{_saveVersion:1,_saveAt:time,character:{name:relief,clan:clanName,level:40,clanPoints:100}});
  const run={runId:'cobj-harbor',objectiveId:'claim-new-ground',clan:clanName,startedAt:time,pickedBy:playerName,
    countedMembers:2,barSize:100,memberCap:50,status:'filling'} as const;
  await objectives.writeClanObjectiveRun(run,time);
  const {weekKey}=await readMissionBoard();
  const submit=async(name:string)=>{
   const output={status:200,body:{} as Record<string,any>};
   const res={setHeader(){return res;},status(n:number){output.status=n;return res;},json(body:Record<string,any>){output.body=body;return res;},end(){return res;}};
   await mission({method:'POST',body:{playerName:name,clan:clanName,missionKey:'battle',weekKey},query:{},headers:{
    'x-player-name':name,'x-player-token':issuePlayerToken(name),
   },socket:{remoteAddress:'127.0.0.61'}} as never,res as never);
   return output;
  };
  const restore=interrupted?interruptWrite(playerKey,'before'):null;
  const first=await submit(playerName);
  restore?.();
  if(interrupted)assert.ok(first.status>=500);
  else assert.equal(first.status,200);
  if(action==='finishing an older receipt for'){
   const key=`clan:mission-claimed:recoveryclan:${weekKey}:battle`;
   const receipt=await kv.get<Record<string,any>>(key);
   assert.equal(receipt?.state,'pending');
   assert.equal(receipt?.metadata.claimant,playerName);
   delete receipt!.metadata.claimant;
   await kv.set(key,receipt);
  }
  const follow=await submit(relief);
  assert.equal(follow.status,200);
  assert.equal(follow.body.character?.name,relief,'the reply can only carry the caller’s save');
  assert.equal(follow.body.character.clanPoints,140,'the contributing teammate keeps only the contribution');
  assert.equal(follow.body.clanObjectiveCredit,undefined,'no second objective line');
  assert.equal((await state()).player!.character.clanPoints,4065);
  const points=await objectives.loadRunPoints(run,[playerName,relief]);
  assert.equal(points.find(row=>row.name===playerName)?.bars[1],5);
  assert.equal(points.find(row=>row.name===relief)?.bars[1]??0,0);
  assert.equal((await state()).clan!.treasury.ryo,3500);
  assert.equal((await submit(playerName)).body.character?.clanPoints,4065);
  assert.equal((await submit(relief)).body.character?.clanPoints,140);
  const spectator='quietcove';
  const spectatorSave={_saveVersion:1,character:{name:spectator,level:50,clan:clanName,clanPoints:80}};
  const updated=(await state()).clan!;
  updated.members.push({name:spectator,month:'2026-09',battleContrib:0});
  await kv.set(clanKey,updated);
  await kv.set('save:'+spectator,spectatorSave);
  const replay=await submit(spectator);
  assert.equal(replay.status,200);
  assert.equal(replay.body.character,undefined);
  assert.equal(replay.body._saveVersion,undefined);
  assert.equal(replay.body.clanObjectiveCredit,undefined);
  assert.deepEqual(await kv.get('save:'+spectator),spectatorSave);
 } finally {
  delete process.env.SESSION_SECRET;
  objectives.evictClanObjectiveCache();
 }
});

for(const dies of ['after','before'] as const) test(`a claim that dies ${dies} its final receipt write fills the claimant’s objective bar once`,async()=>{
 const {issuePlayerToken}=await import('../_auth.js');
 const objectives=await import('./_objective-store.js');
 objectives.evictClanObjectiveCache();
 process.env.SESSION_SECRET='lost-receipt-reply-local-test-secret-for-missions';
 try {
  const initial=await state();
  await kv.set(clanKey,{...initial.clan,founderName:playerName,hallTier:1});
  await kv.set(playerKey,{...initial.player,_saveAt:time,character:{...initial.player!.character,level:40}});
  const run={runId:'cobj-lostreply',objectiveId:'claim-new-ground',clan:clanName,startedAt:time,pickedBy:playerName,
    countedMembers:1,barSize:100,memberCap:50,status:'filling'} as const;
  await objectives.writeClanObjectiveRun(run,time);
  const {weekKey}=await readMissionBoard();
  const submit=async()=>{
   const output={status:200,body:{} as Record<string,any>};
   const res={setHeader(){return res;},status(n:number){output.status=n;return res;},json(body:Record<string,any>){output.body=body;return res;},end(){return res;}};
   await mission({method:'POST',body:{playerName,clan:clanName,missionKey:'battle',weekKey},query:{},headers:{
    'x-player-name':playerName,'x-player-token':issuePlayerToken(playerName),
   },socket:{remoteAddress:'127.0.0.62'}} as never,res as never);
   return output;
  };
  const bar=async()=>(await objectives.loadRunPoints(run,[playerName])).find(row=>row.name===playerName)?.bars[1]??0;
  // "after": the request dies at its first step past the receipt's final
  // write, the weekly listing. "before": that final write itself is lost.
  // Thrown rather than rejected, so nothing in the handler absorbs it, as
  // nothing absorbs a dead process.
  const key=`clan:mission-claimed:recoveryclan:${weekKey}:battle`;
  const listing=`clan:missions-claimed:recoveryclan:${weekKey}`;
  let hit=false;
  kv.set=((k,value,opts)=>{
   const target=dies==='after'?k===listing:k===key&&(value as {state?:string})?.state==='committed';
   if(!target||hit)return originalSet(k,value,opts);
   hit=true;
   throw new Error(`injected stop ${dies} the final mission receipt`);
  }) as typeof kv.set;
  const first=await submit();
  assert(hit);kv.set=originalSet;
  assert.ok(first.status>=500);
  // After: the claim is finished, so the retry is only a replay. Before: the retry finishes it.
  assert.equal((await kv.get<{state?:string}>(key))?.state,dies==='after'?'committed':'pending');
  const retry=await submit();
  assert.equal(retry.status,200);
  assert.equal(await bar(),5,'the retry reports success, so the mission must be on the bar, and only once');
  assert.equal((await submit()).status,200);
  assert.equal(await bar(),5,'a replay never adds it again');
  assert.equal((await state()).player!.character.clanPoints,4065);
  assert.equal((await state()).clan!.treasury.ryo,3500);
 } finally {
  delete process.env.SESSION_SECRET;
  objectives.evictClanObjectiveCache();
 }
});
