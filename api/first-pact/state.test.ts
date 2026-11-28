import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";

process.env.NODE_ENV = "test";
process.env.SHINOBIX_QA_MEMORY_KV = "1";
process.env.SESSION_SECRET = "first-pact-handler-authority-secret-32-bytes";

type Handler = (req: never, res: never) => Promise<unknown>;
type Out = { statusCode: number; body?: Record<string, unknown> };

const PLAYER = "firstpactauthority";
let handler: Handler;
let kv: typeof import("../_storage.js").kv;
let token = "";

function response() {
    const out: Out = { statusCode: 200 };
    const res = {
        setHeader: () => res,
        status: (statusCode: number) => { out.statusCode = statusCode; return res; },
        json: (body: Record<string, unknown>) => { out.body = body; return res; },
        end: () => res,
    };
    return { res: res as never, out };
}

async function post(body: Record<string, unknown>,name=PLAYER,sessionToken=token): Promise<Out> {
    const out = response();
    await handler({
        method: "POST",
        body: { playerName: name, ...body },
        headers: { "content-type": "application/json", "x-player-token": sessionToken },
        socket: { remoteAddress: "127.0.0.73" },
    } as never, out.res);
    return out.out;
}

before(async () => {
    ({ kv } = await import("../_storage.js"));
    token = (await import("../_auth.js")).issuePlayerToken(PLAYER)!;
    handler = (await import("./state.js")).default as unknown as Handler;
});

beforeEach(async () => {
    await kv.del(`first-pact:${PLAYER}`);
    await kv.set(`save:${PLAYER}`, { _saveVersion: 1, character: { name: PLAYER, level: 100, pets: [] } });
});

after(() => {
    delete process.env.SHINOBIX_QA_MEMORY_KV;
    delete process.env.SESSION_SECRET;
});

test('road traffic leaves the desk request allowance available',async()=>{
    const name='roadanddesk',ticket=(await import('../_auth.js')).issuePlayerToken(name)!;
    await kv.set('save:'+name,{character:{name,level:50,pets:[]},_saveVersion:1});
    for(let i=0;i<41;i++)assert.equal((await post({action:'journey-state'},name,ticket)).statusCode,200);
    assert.equal((await post({action:'state'},name,ticket)).statusCode,200);
});

test('the field party record uses the saved journey build and can be read between battles',async()=>{
    const {createFirstPactProgress}=await import('../../shared/first-pact-contract.js');
    const {newJourney,JOURNEY_LOANS,journeyEncounter}=await import('../../shared/first-pact-journey.js');
    const {createOwnedPet}=await import('../pet/_owned-pet.js');
    const {createJourneyShowdown}=await import('./_journey-battle.js');
    const {journeyTeam}=await import('./_journey-party.js');
    const {showdownStateView}=await import('../_pet-showdown/engine.js');
    const pet={...createOwnedPet('starter-water',{origin:'wild',instanceId:'river',secureInt:min=>min}),
        nickname:'River',evolutionStage:2,rarity:'legendary',level:62};
    const character={name:PLAYER,level:50,pets:[pet]};
    const party=['owned:river',...JOURNEY_LOANS.slice(1).map(id=>'loan:'+id)];
    const levels=[7,1,20,100],members=party.map((key,i)=>({key,level:levels[i],allocation:{guard:i===0?4:0}}));
    const journey={...newJourney(),scene:null,party,members};
    const saved={...createFirstPactProgress(),journey};
    const save={_saveVersion:3,character};
    await kv.set('save:'+PLAYER,save);
    await kv.set('first-pact:'+PLAYER,saved);
    const response=await post({action:'journey-companions',party:['owned:other'],level:100});
    assert.equal(response.statusCode,200);
    const rows=response.body!.companions as import('../../shared/first-pact-journey.js').JourneyCompanionRecord[];
    const actual=showdownStateView(createJourneyShowdown(journeyEncounter('floodbell-keeper')!,journeyTeam(journey,party,character),PLAYER,'test',7)).player;
    assert.deepEqual(rows.map(r=>r.key),party);
    for(const [i,row] of rows.entries()){
        const fighter=actual[i];
        assert.deepEqual([row.name,row.level,row.role,row.element,row.hp,row.attack,row.defense,row.speed],
            [fighter.name,fighter.level,fighter.role,fighter.element,fighter.maxHp,fighter.attack,fighter.defense,fighter.speed]);
        assert.deepEqual(row.arts.map(a=>a.name),fighter.moves.filter(m=>m.abilityId!=='universal:tackle'&&(m.unlockLevel??1)<=fighter.level).map(m=>m.name));
    }
    assert.equal(rows[0].name,'River');
    assert.equal(rows[0].next?.level,10);
    assert.equal(rows[1].next?.level,5);
    assert.equal(rows[3].next,undefined);
    assert.deepEqual(await kv.get('save:'+PLAYER),save);
    assert.deepEqual(await kv.get('first-pact:'+PLAYER),saved);
    await kv.set('save:'+PLAYER,{...save,character:{...character,pets:[]}});
    const away=await post({action:'journey-companions'});
    assert.deepEqual((away.body!.companions as typeof rows).map(r=>r.key),party.slice(1));
});

test('cutover preserves the original grants and settles only proven outstanding parts under concurrent entry',async()=>{
    const {createFirstPactProgress,FIRST_PACT_DISTRICT_WRITS}=await import('../../shared/first-pact-contract.js');
    const {buildCurrencyLedgerRow,currencyLedgerKey}=await import('../_currency-ledger.js');
    const cases=[
        {label:'untouched',complete:false,partial:false,titles:[],stamp:undefined,expected:0,veteran:false},
        {label:'paid stamp with no progress',complete:false,partial:false,titles:[],stamp:{base:true,writs:false,stable:true},expected:0,veteran:false},
        {label:'partial',complete:false,partial:true,titles:['Former keeper'],stamp:undefined,expected:0,veteran:false},
        {label:'completed unpaid',complete:true,partial:false,titles:[],stamp:undefined,expected:25,veteran:true},
        {label:'all paid',complete:true,partial:false,titles:['Pactbound'],stamp:{base:true,writs:true,stable:true},expected:0,veteran:true},
        {label:'some paid',complete:true,partial:false,titles:['Pactbound'],stamp:{base:true,writs:true,stable:false},expected:5,veteran:true},
        {label:'historical title only',complete:false,partial:false,titles:['Pactbound'],stamp:undefined,expected:0,veteran:true},
    ];
    for(const [index,row] of cases.entries()){
        const name='returningpact'+index,key='first-pact:'+name,saveKey='save:'+name;
        const sessionToken=(await import('../_auth.js')).issuePlayerToken(name)!;
        if(row.complete||row.partial)await kv.set(key,{...createFirstPactProgress(),version:9,
            mainStep:row.complete?'complete':'challenge-court-menagerie',writs:FIRST_PACT_DISTRICT_WRITS.map(w=>w.id),
            stableQuest:{status:'complete',tournamentWins:3,battleProofs:[],completedAt:100}});
        const original = {_saveVersion:1,character:{name,level:50,pets:[],auraStones:30,serverTitles:row.titles,
            ...(row.stamp?{firstPactAuraPaid:row.stamp}:{})}};
        await kv.set(saveKey,original);
        const ledgerKey = currencyLedgerKey(name);
        const openingLedger = buildCurrencyLedgerRow(name,original);
        await kv.set(ledgerKey,openingLedger);
        const enter=()=>post({action:'journey-enter'},name,sessionToken);
        const replies=await Promise.all([enter(),enter()]);
        for(const reply of replies)assert.equal(reply.statusCode,200,row.label);
        const refreshed=await post({action:'journey-state'},name,sessionToken);
        assert.equal(refreshed.statusCode,200,row.label);
        const progress=refreshed.body?.progress as ReturnType<typeof createFirstPactProgress>;
        assert.equal(progress.journey?.position.area,'home',row.label);
        assert.equal(progress.journey?.veteran,row.veteran,row.label);
        assert.deepEqual(progress.journey?.cleared,[],row.label);
        const save=await kv.get<{character:{auraStones:number;serverTitles:string[];firstPactAuraPaid?:Record<string,boolean>}}>(saveKey);
        assert.ok(save,row.label);
        assert.equal(save.character.auraStones,30+row.expected,row.label);
        assert(row.titles.every(title=>save?.character.serverTitles.includes(title)),row.label);
        const ledger = await kv.get<typeof openingLedger>(ledgerKey);
        assert.ok(ledger,row.label);
        assert.equal(ledger.balances.auraStones,save.character.auraStones,row.label);
        assert.equal(ledger.seq,openingLedger.seq + (row.expected > 0 ? 1 : 0),row.label);
        if(row.label==='paid stamp with no progress')assert.deepEqual(save.character.firstPactAuraPaid,row.stamp);
        if(row.label==='historical title only')assert.deepEqual(save?.character.firstPactAuraPaid,{base:true,writs:false,stable:false,optionalHeld:true});
    }
});

test("all six regional notes settle the writ payment once, including on an old save with extra entries", async () => {
    const {createFirstPactProgress}=await import('../../shared/first-pact-contract.js');
    const {newJourney,JOURNEY_ROADS}=await import('../../shared/first-pact-journey.js');
    for(const paid of [false,true]){
        const name=paid?'paidfieldnotes':'newfieldnotes', key='first-pact:'+name;
        const auth=(await import('../_auth.js')).issuePlayerToken(name)!;
        await kv.set('save:'+name,{_saveVersion:1,character:{name,level:50,pets:[],auraStones:15,
            firstPactAuraPaid:{base:false,writs:paid,stable:false}}});
        const journey={...newJourney(),scene:null,notes:['chalk',...JOURNEY_ROADS.slice(0,5).map(r=>r.id)]};
        await kv.set(key,{...createFirstPactProgress(),journey});
        const read=()=>post({action:'journey-state'},name,auth);
        assert.equal((await read()).body?.grantedAuraStones,undefined);
        journey.notes.push(JOURNEY_ROADS[5].id);
        await kv.set(key,{...createFirstPactProgress(),journey});
        for(const result of await Promise.all([read(),read()]))assert.equal(result.statusCode,200);
        assert.equal((await read()).body?.grantedAuraStones,undefined);
        const save=await kv.get<{character:{auraStones:number;firstPactAuraPaid:{writs:boolean}}}>('save:'+name);
        assert.equal(save?.character.auraStones,paid?15:20);
        assert.equal(save?.character.firstPactAuraPaid.writs,true);
    }
});

test("the Celestial crossing enforces level 50 from the stored save", async () => {
    await kv.set(`save:${PLAYER}`, { _saveVersion: 1, character: { name: PLAYER, level: 49, pets: [] } });
    const denied = await post({ action: "enter" });
    assert.equal(denied.statusCode, 403);
    assert.equal(denied.body?.requiredLevel, 50);
    assert.equal(await kv.get(`first-pact:${PLAYER}`), null);
});

test("a clean seven-round keeper run repairs both Hard Unbroken titles without changing the veteran's balance", async () => {
    const {createFirstPactProgress, FIRST_PACT_STANDING_COURT_ROUNDS, FIRST_PACT_EXHIBITION_LENGTH,
        settleFirstPactStandingCourtRound, settleFirstPactExhibitionSummary} = await import("../../shared/first-pact-contract.js");
    const {newJourney, recordJourneyResult, JOURNEY_REPLAYS, JOURNEY_LOANS} = await import("../../shared/first-pact-journey.js");
    const name = "keeperunbroken";
    const token = (await import("../_auth.js")).issuePlayerToken(name)!;
    const progress = createFirstPactProgress();
    progress.courtStanding = 430;
    progress.journey = {...newJourney(), veteran: true};
    const party = JOURNEY_LOANS.map(id => "loan:" + id);
    for (const encounter of JOURNEY_REPLAYS) {
        const sessionId = "clear-" + encounter;
        progress.journey = recordJourneyResult({...progress.journey, fight: {sessionId, encounter, replay:"unbroken", party}},sessionId,true);
    }
    assert.equal(progress.journey.unbrokenClears,1);
    const finalSitting = FIRST_PACT_STANDING_COURT_ROUNDS.at(-1)!;
    progress.standingCourt.round = finalSitting.round;
    const court = settleFirstPactStandingCourtRound(progress,finalSitting.id,"win","sitting-clear").progress;
    const exhibition = settleFirstPactExhibitionSummary(court,"win",FIRST_PACT_EXHIBITION_LENGTH,"exhibition-clear");
    assert.equal(court.courtStanding,430);
    assert.equal(exhibition.standingPaid,0);
    assert.equal(exhibition.progress.courtStanding,430);
    await kv.set(`first-pact:${name}`,exhibition.progress);
    await kv.set(`save:${name}`,{_saveVersion:1,character:{name,level:100,pets:[],auraStones:20,serverTitles:["Pactbound"],
        firstPactAuraPaid:{base:true,writs:true,stable:false}}});
    const read = () => post({action:"journey-state"},name,token);
    const claim = await read();
    assert.equal(claim.statusCode,200);
    assert.deepEqual((claim.body?.grantedTitles as string[]).sort(),["Court Overruled","Iron Docket","Stable Champion","Unbent"].sort());
    assert.equal((claim.body?.character as {auraStones:number}).auraStones,20);
    assert.equal((await read()).body?.grantedTitles,undefined);
});

test("a stale Chronicle tab cannot change the record after its owner enters the Six Shrines", async () => {
    const name = "stalechronicle";
    const sessionToken = (await import("../_auth.js")).issuePlayerToken(name)!;
    await kv.set(`save:${name}`, { _saveVersion: 1, character: { name, level: 100, pets: [] } });
    const send = (body: Record<string, unknown>) => post(body, name, sessionToken);
    assert.equal((await send({ action: "enter" })).statusCode, 200);
    const migrated = await send({ action: "journey-enter" });
    assert.equal(migrated.statusCode, 200);
    const frozen = await kv.get(`first-pact:${name}`);
    for (const body of [
        { action: "enter" },
        { action: "accept-stable-quest" },
        { action: "checkpoint", position: { x: 2, y: 3 } },
        { action: "advance-main", beat: "complete-crossing" },
    ]) {
        const stale = await send(body);
        assert.equal(stale.statusCode, 409);
        assert.match(String(stale.body?.error), /Chronicle has closed/);
    }
    assert.deepEqual(await kv.get(`first-pact:${name}`), frozen);
});

test("side quests and checkpoints remain sealed until entry, and checkpoint districts are derived", async () => {
    const prematureQuest = await post({ action: "accept-stable-quest" });
    assert.equal(prematureQuest.statusCode, 409);
    const prematureCheckpoint = await post({ action: "checkpoint", position: { x: 68, y: 46, district: "arrival-court" } });
    assert.equal(prematureCheckpoint.statusCode, 409);

    assert.equal((await post({ action: "enter" })).statusCode, 200);
    const checkpoint = await post({ action: "checkpoint", position: { x: 68, y: 46, district: "arrival-court" } });
    assert.equal(checkpoint.statusCode, 200);
    assert.deepEqual((checkpoint.body?.progress as { lastPosition?: unknown }).lastPosition, {
        x: 68,
        y: 46,
        district: "gateworks",
    });
});

test("the handler rejects skipped chapters and keeps the stable tournament independent", async () => {
    const entered = await post({ action: "enter" });
    assert.equal(entered.statusCode, 200);
    assert.equal((entered.body?.progress as Record<string, unknown>)?.mainStep, "meet-scribe-vey");

    const skipped = await post({ action: "advance-main", beat: "report-omens" });
    assert.equal(skipped.statusCode, 409);

    assert.equal((await post({ action: "advance-main", beat: "meet-scribe" })).statusCode, 200);
    assert.equal((await post({ action: "accept-stable-quest" })).statusCode, 200);
    for (const beat of ["omen-gardens", "omen-aqueduct", "omen-bell"] as const) {
        assert.equal((await post({ action: "advance-main", beat })).statusCode, 200);
    }
    const state = await post({ action: "state" });
    const progress = state.body?.progress as {
        mainStep?: string;
        stableQuest?: { status?: string };
        mainQuest?: { omens?: string[] };
    };
    assert.equal(progress.mainStep, "return-to-vey");
    assert.equal(progress.stableQuest?.status, "accepted");
    assert.deepEqual(progress.mainQuest?.omens, ["gardens", "aqueduct", "bell"]);
});

test("the server records one pact promise and rejects a second answer", async () => {
    const { createFirstPactProgress } = await import("../../shared/first-pact-contract.js");
    const ready = {
        ...createFirstPactProgress(100),
        chapter: 3 as const,
        mainStep: "make-first-pact" as const,
        flags: ["crossed-celestial-threshold"],
    };
    await kv.set(`first-pact:${PLAYER}`, ready);

    const retiredNonChoice = await post({ action: "advance-main", beat: "forge-first-pact" });
    assert.equal(retiredNonChoice.statusCode, 400);

    const chosen = await post({ action: "advance-main", beat: "forge-first-pact-kept-future" });
    assert.equal(chosen.statusCode, 200);
    const chosenProgress = chosen.body?.progress as { mainStep?: string; mainQuest?: { pactVow?: string }; flags?: string[] };
    assert.equal(chosenProgress.mainStep, "challenge-court-echo");
    assert.equal(chosenProgress.mainQuest?.pactVow, "kept-future");
    assert.deepEqual(chosenProgress.flags?.filter((flag) => flag.startsWith("pact-vow-")), ["pact-vow-kept-future"]);

    const second = await post({ action: "advance-main", beat: "forge-first-pact-open-road" });
    assert.equal(second.statusCode, 409);
    assert.equal(((second.body?.progress as { mainQuest?: { pactVow?: string } })?.mainQuest?.pactVow), "kept-future");
});

test("the accepted vow seals server pet names once and ignores forged client labels", async () => {
    const { createFirstPactProgress } = await import("../../shared/first-pact-contract.js");
    const ids = ["pet-a", "pet-b", "pet-c", "pet-d"];
    await kv.set(`first-pact:${PLAYER}`, {
        ...createFirstPactProgress(100),
        chapter: 3,
        mainStep: "make-first-pact",
        flags: ["crossed-celestial-threshold", "defeated-lattice-guardian"],
        mainQuest: { omens: [], battleProofs: ["lattice-proof"], latticeCompanionIds: ids },
    });
    await kv.set(`save:${PLAYER}`, {
        _saveVersion: 2,
        character: {
            name: PLAYER,
            level: 100,
            pets: [
                { id: "pet-a", name: "Kumo", nickname: "Cloud" },
                { id: "pet-b", name: "Tora" },
                { id: "pet-c", name: "Mori" },
                { id: "pet-d", name: "Suzu" },
            ],
        },
    });

    const chosen = await post({
        action: "advance-main",
        beat: "forge-first-pact-kept-future",
        pactCompanionNames: ["Forged One", "Forged Two", "Forged Three", "Forged Four"],
    });
    assert.equal(chosen.statusCode, 200);
    assert.deepEqual((chosen.body?.progress as { mainQuest: { pactCompanionNames?: unknown } }).mainQuest.pactCompanionNames,
        ["Cloud", "Tora", "Mori", "Suzu"]);

    await kv.set(`save:${PLAYER}`, {
        _saveVersion: 3,
        character: {
            name: PLAYER,
            level: 100,
            pets: [
                { id: "pet-a", name: "Kumo", nickname: "Cirrus" },
                { id: "pet-b", name: "Tora" },
                { id: "pet-c", name: "Mori" },
            ],
        },
    });
    const staleRetry = await post({ action: "advance-main", beat: "forge-first-pact-kept-future" });
    assert.equal(staleRetry.statusCode, 409);
    assert.deepEqual((staleRetry.body?.progress as { mainQuest: { pactCompanionNames?: unknown } }).mainQuest.pactCompanionNames,
        ["Cloud", "Tora", "Mori", "Suzu"], "rename and removal after the vow cannot rewrite its record");
});

test("return visits are unlocked by stored findings, remain optional, and are idempotent", async () => {
    const { createFirstPactProgress } = await import("../../shared/first-pact-contract.js");
    await kv.set(`first-pact:${PLAYER}`, {
        ...createFirstPactProgress(100),
        chapter: 4,
        mainStep: "return-to-threshold",
        flags: ["crossed-celestial-threshold"],
        writs: ["writ-audit"],
        findings: ["writ-audit"],
        stableQuest: { status: "complete", tournamentWins: 3, battleProofs: ["a", "b", "c"] },
    });

    assert.equal((await post({ action: "visit-aftermath", aftermathId: "writ-pruning" })).statusCode, 409);
    const visited = await post({ action: "visit-aftermath", aftermathId: "writ-audit" });
    assert.equal(visited.statusCode, 200);
    assert.equal(visited.body?.replayed, false);
    assert.deepEqual((visited.body?.progress as { aftermathVisits?: string[] }).aftermathVisits, ["writ-audit"]);
    const replayed = await post({ action: "visit-aftermath", aftermathId: "writ-audit" });
    assert.equal(replayed.statusCode, 200);
    assert.equal(replayed.body?.replayed, true);
    assert.deepEqual((replayed.body?.progress as { aftermathVisits?: string[] }).aftermathVisits, ["writ-audit"]);
    assert.equal((await post({ action: "advance-main", beat: "complete-crossing" })).statusCode, 200,
        "an unvisited stable aftermath must not block crossing completion");
});

test("an exact completion replay repairs a lost response without duplicating its reward", async () => {
    const { createFirstPactProgress } = await import("../../shared/first-pact-contract.js");
    await kv.set(`first-pact:${PLAYER}`, {
        ...createFirstPactProgress(100),
        chapter: 4,
        mainStep: "return-to-threshold",
        flags: ["crossed-celestial-threshold"],
        mainQuest: { omens: [], battleProofs: [], pactVow: "open-road" },
    });
    await kv.set(`save:${PLAYER}`, {
        _saveVersion: 4,
        character: { name: PLAYER, level: 100, pets: [], auraStones: 7, serverTitles: [] },
    });

    const first = await post({ action: "advance-main", beat: "complete-crossing" });
    assert.equal(first.statusCode, 200);
    assert.equal(first.body?.replayed, false);
    assert.equal(first.body?.grantedAuraStones, 15);
    assert.deepEqual(first.body?.grantedTitles, ["Pactbound", "Road Unclosed"]);
    assert.equal((first.body?.character as { auraStones?: number }).auraStones, 22);
    assert.equal(Number(first.body?._saveVersion), 5);

    // Model a lost first response by issuing the same action again. The exact
    // replay closes cleanly, while the save-locked grant writes nothing twice.
    const replay = await post({ action: "advance-main", beat: "complete-crossing" });
    assert.equal(replay.statusCode, 200);
    assert.equal(replay.body?.replayed, true);
    assert.equal(replay.body?.grantedAuraStones, undefined);
    assert.equal(replay.body?.grantedTitles, undefined);
    assert.equal((replay.body?.character as { auraStones?: number }).auraStones, 22,
        "a replay still returns the authoritative character for atomic client adoption");
    assert.equal(Number(replay.body?._saveVersion), 5);
    const stored = await kv.get<Record<string, unknown>>(`save:${PLAYER}`);
    const character = stored?.character as { auraStones?: number; serverTitles?: string[] };
    assert.equal(character.auraStones, 22);
    assert.deepEqual(character.serverTitles, ["Pactbound", "Road Unclosed"]);

    const unrelated = await post({ action: "advance-main", beat: "report-omens" });
    assert.equal(unrelated.statusCode, 409, "completion replay must not make other stale beats valid");
});

test("a failed completion grant is reported and the sealed completion repairs on retry", async () => {
    const { createFirstPactProgress } = await import("../../shared/first-pact-contract.js");
    await kv.set(`first-pact:${PLAYER}`, {
        ...createFirstPactProgress(100),
        chapter: 4,
        mainStep: "return-to-threshold",
        flags: ["crossed-celestial-threshold"],
    });
    await kv.set(`save:${PLAYER}`, {
        _saveVersion: 9,
        character: { name: PLAYER, level: 100, pets: [], auraStones: 3, serverTitles: [] },
    });

    const mutableKv = kv as typeof kv & { compareSet: typeof kv.compareSet };
    const compareSet = mutableKv.compareSet;
    mutableKv.compareSet = async (...args: Parameters<typeof kv.compareSet>) => {
        if (args[0] === `save:${PLAYER}`) throw new Error("injected-save-write-failure");
        return compareSet(...args);
    };
    let failed: Out;
    try {
        failed = await post({ action: "advance-main", beat: "complete-crossing" });
    } finally {
        mutableKv.compareSet = compareSet;
    }
    assert.equal(failed.statusCode, 503);
    assert.equal((failed.body?.progress as { mainStep?: string }).mainStep, "complete",
        "the earned story completion remains sealed while its grant is retryable");
    const beforeRepair = await kv.get<Record<string, unknown>>(`save:${PLAYER}`);
    assert.equal((beforeRepair?.character as { auraStones?: number }).auraStones, 3);

    // Reload begins with a state read, so repair cannot depend on the old
    // epilogue button surviving in browser memory.
    const repaired = await post({ action: "state" });
    assert.equal(repaired.statusCode, 200);
    assert.equal(repaired.body?.grantedAuraStones, 15);
    assert.equal((repaired.body?.character as { auraStones?: number }).auraStones, 18);
    assert.equal(Number(repaired.body?._saveVersion), 10);
    const afterRepair = await kv.get<Record<string, unknown>>(`save:${PLAYER}`);
    assert.equal((afterRepair?.character as { auraStones?: number }).auraStones, 18);
});

test("writs answered after the crossing closes pay their Aura Stones once", async () => {
    // Writs stay open after the crossing, but the stones used to be keyed on
    // the first closing only, so a writ finished afterwards paid nothing.
    const { FIRST_PACT_DISTRICT_WRITS, advanceFirstPactMainBeat, createFirstPactProgress } = await import("../../shared/first-pact-contract.js");
    const ready = { ...createFirstPactProgress(100), chapter: 4 as const, mainStep: "return-to-threshold" as const };
    const complete = advanceFirstPactMainBeat(ready, "complete-crossing", 101).progress;
    await kv.set(`first-pact:${PLAYER}`, complete);
    await kv.set(`save:${PLAYER}`, {
        _saveVersion: 2,
        character: { name: PLAYER, level: 100, pets: [], auraStones: 0, serverTitles: [] },
    });
    const closed = await post({ action: "state" });
    assert.equal(closed.body?.grantedAuraStones, 15);

    await kv.set(`first-pact:${PLAYER}`, { ...complete, writs: FIRST_PACT_DISTRICT_WRITS.map((writ) => writ.id) });
    const late = await post({ action: "state" });
    assert.equal(late.statusCode, 200);
    assert.equal(late.body?.grantedAuraStones, 5);
    const again = await post({ action: "state" });
    assert.equal(again.body?.grantedAuraStones, undefined, "a repeat read pays nothing");
    const stored = await kv.get<Record<string, unknown>>(`save:${PLAYER}`);
    const character = stored?.character as { auraStones?: number; firstPactAuraPaid?: unknown };
    assert.equal(character.auraStones, 20);
    assert.deepEqual(character.firstPactAuraPaid, { base: true, writs: true, stable: false });
});

test("a crossing closed before the paid stamp existed is not backfilled", async () => {
    const { FIRST_PACT_DISTRICT_WRITS, advanceFirstPactMainBeat, createFirstPactProgress } = await import("../../shared/first-pact-contract.js");
    const ready = { ...createFirstPactProgress(100), chapter: 4 as const, mainStep: "return-to-threshold" as const };
    const complete = {
        ...advanceFirstPactMainBeat(ready, "complete-crossing", 101).progress,
        writs: FIRST_PACT_DISTRICT_WRITS.map((writ) => writ.id),
    };
    await kv.set(`first-pact:${PLAYER}`, complete);
    await kv.set(`save:${PLAYER}`, {
        _saveVersion: 2,
        character: { name: PLAYER, level: 100, pets: [], auraStones: 15, serverTitles: ["Pactbound"] },
    });
    const first = await post({ action: "state" });
    assert.equal(first.statusCode, 200);
    assert.equal(first.body?.grantedAuraStones, undefined, "what was earned before the stamp is treated as paid");
    const stamped = await kv.get<Record<string, unknown>>(`save:${PLAYER}`);
    assert.deepEqual((stamped?.character as { firstPactAuraPaid?: unknown }).firstPactAuraPaid, { base: true, writs: true, stable: false });

    // Anything earned after the stamp still pays.
    await kv.set(`first-pact:${PLAYER}`, { ...complete, stableQuest: { status: "complete", tournamentWins: 3, battleProofs: [], completedAt: 200 } });
    const stable = await post({ action: "state" });
    assert.equal(stable.body?.grantedAuraStones, 5);
    const stored = await kv.get<Record<string, unknown>>(`save:${PLAYER}`);
    assert.equal((stored?.character as { auraStones?: number }).auraStones, 20);
});

test("a won Standing Court challenge credits its own title and no currency", async () => {
    const { advanceFirstPactMainBeat, createFirstPactProgress } = await import("../../shared/first-pact-contract.js");
    const ready = { ...createFirstPactProgress(100), chapter: 4 as const, mainStep: "return-to-threshold" as const };
    const complete = advanceFirstPactMainBeat(ready, "complete-crossing", 101).progress;
    await kv.set(`first-pact:${PLAYER}`, complete);
    await kv.set(`save:${PLAYER}`, {
        _saveVersion: 2,
        character: { name: PLAYER, level: 100, pets: [], auraStones: 0, serverTitles: [] },
    });
    assert.equal((await post({ action: "state" })).body?.grantedAuraStones, 15);
    await kv.set(`first-pact:${PLAYER}`, { ...complete, standingCourt: { round: 0, best: 5, clears: 1, battleProofs: [] } });
    const cleared = await post({ action: "state" });
    assert.deepEqual(cleared.body?.grantedTitles, ["Court Overruled"]);
    assert.equal(cleared.body?.grantedAuraStones, undefined);
});

test("concurrent completion replays serialize the title receipt and currency", async () => {
    const { advanceFirstPactMainBeat, createFirstPactProgress } = await import("../../shared/first-pact-contract.js");
    const ready = { ...createFirstPactProgress(100), chapter: 4 as const, mainStep: "return-to-threshold" as const };
    const complete = advanceFirstPactMainBeat(ready, "complete-crossing", 101).progress;
    await kv.set(`first-pact:${PLAYER}`, complete);
    await kv.set(`save:${PLAYER}`, {
        _saveVersion: 2,
        character: { name: PLAYER, level: 100, pets: [], auraStones: 1, serverTitles: [] },
    });

    const [left, right] = await Promise.all([
        post({ action: "advance-main", beat: "complete-crossing" }),
        post({ action: "advance-main", beat: "complete-crossing" }),
    ]);
    assert.equal(left.statusCode, 200);
    assert.equal(right.statusCode, 200);
    assert.equal(Number(left.body?.grantedAuraStones ?? 0) + Number(right.body?.grantedAuraStones ?? 0), 15);
    const stored = await kv.get<Record<string, unknown>>(`save:${PLAYER}`);
    const character = stored?.character as { auraStones?: number; serverTitles?: string[] };
    assert.equal(character.auraStones, 16);
    assert.deepEqual(character.serverTitles, ["Pactbound"]);
});
test('homecoming settles the sealed finalists once across refresh and a real Sanctuary withdrawal',async()=>{
    const {createFirstPactProgress}=await import('../../shared/first-pact-contract.js');
    const {newJourney}=await import('../../shared/first-pact-journey.js');
    const {createOwnedPet}=await import('../pet/_owned-pet.js');
    const {gainServerPetXp}=await import('../pet/_progress.js');
    const {storePetInSanctuary}=await import('../pet/_sanctuary.js');
    const transfer=(await import('../pet/sanctuary-transfer.js')).default as unknown as Handler;
    const name='pactgraduation',auth=(await import('../_auth.js')).issuePlayerToken(name)!;
    function member(template:string,id:string,level:number){
        const base=createOwnedPet(template,{origin:'wild',instanceId:id,secureInt:min=>min});
        return gainServerPetXp(base,50*level*(level-1)+21);
    }
    const lead=member('standard-0','lead',23),capped=member('standard-1','capped',98);
    const absent=member('standard-2','away',30),outside=member('standard-3','outside',25);
    const finalists=['owned:lead','loan:rare-10','owned:capped','owned:away'];
    const journey={...newJourney(),finalists,finalProof:'sealed-final',scene:{id:'tower-return',page:0}};
    await kv.set('first-pact:'+name,{...createFirstPactProgress(),journey});
    await kv.set('save:'+name,{_saveVersion:1,character:{name,level:50,pets:[lead,capped,outside]}});
    await storePetInSanctuary(name,absent,'roster');
    const closed=await post({action:'journey-page',revision:journey.revision,scene:'tower-return',page:0,skip:true,
        finalists:['owned:outside']},name,auth);
    assert.equal(closed.statusCode,200,JSON.stringify(closed.body));
    type State={pets:Record<string,unknown>[];firstPactJourneyTraining:import('../../shared/first-pact-journey.js').JourneyTrainingGrant};
    const returned=closed.body!.character as State;
    assert.deepEqual(returned.pets.map(p=>p.level),[33,100,25]);
    const grant=returned.firstPactJourneyTraining;
    assert.equal(grant.proof,'sealed-final');
    assert.deepEqual(grant.owed,['away']);
    assert.deepEqual(grant.receipts.map(r=>[r.petId,r.from,r.to,r.points]),[['lead',23,33,30],['capped',98,100,6]]);
    for(const stat of ['hp','attack','defense','speed'] as const){
        assert.equal(grant.receipts[0].statGains?.[stat],Number(returned.pets[0][stat])-Number(lead[stat]));
    }
    const reload=()=>post({action:'journey-state'},name,auth);
    const readers=await Promise.all([reload(),reload()]);
    assert.ok(readers.every(r=>r.statusCode===200&&!r.body?.grantedAuraStones));
    const withdraw=async()=>{
        const {res,out}=response();
        await transfer({method:'POST',body:{action:'to-roster',playerName:name,petId:'away'},
            headers:{'x-player-token':auth},socket:{remoteAddress:'127.0.0.73'}} as never,res);
        assert.equal(out.statusCode,200,JSON.stringify(out.body));
        return out.body!;
    };
    const first=await withdraw(),again=await withdraw();
    assert.equal(first.replayed,false);
    assert.equal(again.replayed,true);
    assert.equal((again.pet as {level:number}).level,40);
    const saved=await kv.get<{character:State}>('save:'+name);
    assert.deepEqual(saved!.character.pets.map(p=>p.level),[33,100,25,40]);
    assert.deepEqual(saved!.character.firstPactJourneyTraining.owed,[]);
    assert.deepEqual(saved!.character.firstPactJourneyTraining.receipts.map(r=>r.petId),['lead','capped','away']);
});
