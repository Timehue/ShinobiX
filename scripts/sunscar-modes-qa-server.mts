// Isolated local QA: production handlers against disposable memory saves.
process.env.NODE_ENV = 'test';
process.env.SHINOBIX_QA_MEMORY_KV = '1';
process.env.SESSION_SECRET = 'sunscar-modes-local-browser-only';
delete process.env.ADMIN_PASSWORD;
const { fileURLToPath } = await import('node:url');
const { kv } = await import('../api/_storage.js');
const { issuePlayerToken } = await import('../api/_auth.js');
const { createOwnedPet } = await import('../api/pet/_owned-pet.js');
const { default: express } = await import('express');
const app = express();
app.use(express.json());
const name = 'sunscar-qa';
async function reset(rippleSeal = false, expiredReady = false) {
    for (const key of await kv.keys('*')) await kv.del(key);
    const pets = [rippleSeal ? 'starter-water' : 'starter-fire', 'standard-0', 'standard-3', 'rare-26', 'legendary-7', 'legendary-9', 'standard-1'].map(id => createOwnedPet(id, { origin: id.startsWith('starter-') ? 'starter' : 'wild' }));
    await kv.set('save:' + name, { _saveVersion: 1, _saveAt: Date.now(), _regenAt: Date.now(), creatorItems: [], creatorJutsus: [], character: {
        name, nickname: 'Kaito', level: 30, village: 'Ashen Leaf Village', element: 'Fire', ryo: 25000, hp: 820, maxHp: 1000, chakra: 86, maxChakra: 100, stamina: 94, maxStamina: 100,
        stats: { strength: 70, intelligence: 70, agility: 70, defense: 70 }, equipment: {}, inventory: [], itemStacks: [], tileCards: [], pets, activePetId: pets[0].id, jutsus: [],
    } });
    if (rippleSeal) {
        const { prepareChampionship } = await import('../api/festival/_rally.js');
        const save = await kv.get<any>('save:' + name);
        save.character.level = 17;
        save.character.village = 'Stormveil Village';
        save.character = prepareChampionship(save.character, name, pets[0].id, Date.now() - (expiredReady ? 86400000 : 0));
        // The saved partner must be selected even when it is not first in the yard.
        save.character.pets = [...pets.slice(1), pets[0]];
        // A faithful saved, unstarted race: no altered positions or time scale.
        save.character.sunscarRally.current.tracks[0] = 'scorpions-spine';
        await kv.set('save:' + name, save);
    }
}
await reset();
app.get('/__qa/session', (_req, res) => res.json({ name, token: issuePlayerToken(name) }));
app.post('/__qa/reset', async (req, res) => { await reset(req.body?.rippleSeal === true, req.body?.expiredReady === true); res.json({ ok: true }); });
app.post('/__qa/encounter', async (req, res) => {
    const { caravanEvent } = await import('../shared/sunscar/caravan-events.js');
    const event = caravanEvent(String(req.body.eventId));
    const save = await kv.get<any>('save:' + name), run = save?.character.sunscarCaravan?.current;
    if (!run || run.result) { res.status(409).json({ error: 'Start an expedition first.' }); return; }
    const node = run.map.find((n: any) => n.id === run.available[0]) ?? run.map[0];
    node.eventId = event.id; node.kind = event.kind; node.revealed = true;
    run.currentNodeId = node.id; run.visited = [node.id]; run.status = 'encounter'; run.available = []; run.version++;
    if (Number.isInteger(req.body.supplies)) run.supplies = Math.max(0, Math.min(30, req.body.supplies));
    for (const field of ['stamina', 'chakra', 'hp'] as const) {
        if (Number.isInteger(req.body[field])) save.character[field] = Math.max(0, Math.min(save.character[`max${field[0].toUpperCase()}${field.slice(1)}`], req.body[field]));
    }
    if (Number.isInteger(req.body.cargo)) run.cargo = Math.max(1, Math.min(100, req.body.cargo));
    if (req.body.contractId) {
        const { CARAVAN_CONTRACTS } = await import('../shared/sunscar/caravan-contracts.js');
        const { generateCaravanMap } = await import('../shared/sunscar/caravan-map.js');
        const contract = CARAVAN_CONTRACTS.find(c => c.id === req.body.contractId);
        if (!contract) { res.status(400).json({ error: 'Unknown fixture contract.' }); return; }
        const { caravanBaseReward } = await import('../api/festival/_caravan.js');
        run.baseReward = caravanBaseReward(save.character, contract);
        run.contract = contract; run.map = generateCaravanMap(run.seed, contract, run.weather);
        run.currentNodeId = null; run.visited = []; run.status = 'travel'; run.available = run.map.filter((n: any) => n.layer === 0).map((n: any) => n.id);
    }
    if (req.body.tracker) {
        const tracker = createOwnedPet('starter-wind', { origin: 'starter' });
        save.character.pets.push(tracker); run.selectedPetId = tracker.id; run.tools.feed = 1;
    }
    save._regenAt = Date.now(); save._saveAt = Date.now();
    save._saveVersion++; await kv.set('save:' + name, save); res.json({ ok: true });
});
// Controlled initial positions for browser coverage of the real combat actions
// and settlement. This standalone memory server is never a production route.
app.post('/__qa/combat-fixture', async (req, res) => {
    const save = await kv.get<any>('save:' + name);
    const id = save?.character.sunscarCaravan?.current?.combat?.sessionId;
    if (id?.startsWith('caravan-tower:')) {
        const { readSession, writeSession } = await import('../api/towers/_tower-store.js');
        const { towerNeighbors } = await import('../api/towers/_engine.js');
        const battle = await readSession(id);
        const escort = battle?.actors.find(a => a.ownerSlug === name && a.hp > 0);
        const enemies = battle?.actors.filter(a => a.side === 'enemy' && a.hp > 0) ?? [];
        const [raider, ...rest] = enemies;
        if (!battle?.caravanAmbush || battle.status !== 'active' || !escort || !raider) {
            res.status(409).json({ error: 'Open an ambush first.' }); return;
        }
        const { width, height, blockedTiles, hazardTiles } = battle.map;
        const reserved = new Set([...blockedTiles, ...hazardTiles, ...rest.map(a => a.pos)]);
        const beside = towerNeighbors(escort.pos, width, height).find(tile => !reserved.has(tile));
        if (beside === undefined) { res.status(409).json({ error: 'No open tile beside the escort.' }); return; }
        raider.pos = beside;
        if (req.body.scenario === 'victory') {
            for (const enemy of rest) enemy.hp = 0;
            raider.hp = 1;
            raider.shield = 0;
        } else if (req.body.scenario === 'defeat') {
            escort.hp = 1;
            escort.shield = 0;
        } else { res.status(400).json({ error: 'Choose a fixture.' }); return; }
        await writeSession(battle);
        res.json({ ok: true });
        return;
    }
    const { readSoloPveSession, writeSoloPveSession } = await import('../api/solo-pve/_store.js');
    const session = id ? await readSoloPveSession(id) : null;
    if (!session || session.outcome) { res.status(409).json({ error: 'Open a battle first.' }); return; }
    session.player.pos = 62; session.enemy.pos = 63;
    if (req.body.scenario === 'victory') { session.enemy.hp = 1; session.enemy.shield = 0; }
    else if (req.body.scenario === 'defeat') { session.player.hp = 1; session.player.shield = 0; }
    else { res.status(400).json({ error: 'Choose a fixture.' }); return; }
    await writeSoloPveSession(session);
    res.json({ ok: true });
});
for (const [path, source] of [
    ['/festival/rally', '../api/festival/rally.js'], ['/festival/caravan', '../api/festival/caravan.js'], ['/festival/exchange', '../api/festival/exchange.js'],
    ['/festival/black-market', '../api/festival/black-market.js'],
    ['/pet/encounter-start', '../api/pet/encounter-start.js'], ['/pet/befriend', '../api/pet/befriend.js'], ['/pet/encounter-decline', '../api/pet/encounter-decline.js'],
    ['/towers/state', '../api/towers/state.js'], ['/towers/action', '../api/towers/action.js'],
    ['/solo-pve/state', '../api/solo-pve/state.js'], ['/solo-pve/action', '../api/solo-pve/action.js'], ['/pve/fight-outcome', '../api/pve/fight-outcome.js'],
] as const) {
    const module = await import(source), handler = typeof module.default === 'function' ? module.default : module.default.default;
    app.all('/api' + path, async (req, res) => { await handler(req as never, res as never); });
}
app.use(express.static(fileURLToPath(new URL('../.tmp/sunscar-modes-qa-dist/', import.meta.url))));
app.use(express.static(fileURLToPath(new URL('../shinobij.client/public/', import.meta.url))));
const port = Number(process.env.SUNSCAR_QA_PORT || 5199);
app.listen(port, '127.0.0.1', () => console.log(`Sunscar modes QA: http://127.0.0.1:${port}/sunscar-modes-qa.html`));
