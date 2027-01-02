/** Isolated input and rendering tests. No saves, paid starts, or real combats. */
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createPortal } from 'react-dom';
import world from '../../../shared/coast-world.json';
import { COAST_REGION_LEVELS } from '../../../shared/world-maps';
import { COAST_EXPEDITIONS, COAST_EXPEDITION_RUNS_PER_DAY, COAST_INFAMY, COAST_BOONS, COAST_SHOP, coastInfamyOf, coastRunDurationMs, coastExpeditionFoes, coastExpeditionRanks, coastOpeningSpoils,
    type CoastExpeditionRoute, type CoastExpeditionStage } from '../../../shared/coast-expeditions';
import { coastRunBrief } from '../../../shared/coast-run-brief';
import { COAST_WARLORD_RUNS, isCoastWarlordRun } from '../../../shared/coast-warlord-trials';
import type { Character } from '../../src/types/character';
import type { CoastWorld } from '../../src/lib/quest-lines-api';
import '../../src/index.css';
import '../../src/screens/world-map/CoastWorld.css';
import { ModalDialogScrim } from '../../src/components/ModalDialogScrim';
import { coastRunFloors } from '../../src/lib/coast-run-floor';
import CoastScout from '../../src/screens/world-map/CoastScout';
import CoastExpedition from '../../src/screens/world-map/CoastExpedition';

const params = new URLSearchParams(location.search);
const expedition = params.get('run') ?? 'emptied-garrison';
const def = COAST_EXPEDITIONS[expedition] ?? COAST_WARLORD_RUNS[expedition]!;
const trial = isCoastWarlordRun(def.id);
const sector = def.sector;
const site = world.layouts[String(sector) as keyof typeof world.layouts];
const sectors = { [sector]: { ...site, sites: Object.values(site.sites) } } as unknown as CoastWorld['sectors'];
const me = 'journey';
const member = params.has('guest');
const outfit = params.get('outfit');
const runsPerDay = COAST_EXPEDITION_RUNS_PER_DAY;
const runsToday = params.has('spent') ? runsPerDay : 0;
const level = params.has('underLevel') ? COAST_REGION_LEVELS[0][0] : 100;
let wrongParty = params.has('wrongParty');
let gateUnavailable = params.has('gateUnavailable');
const terminal = (window as unknown as { coastBattle?: { session: { runId: string }; character: Character } }).coastBattle;
let fightId = terminal?.session.runId ?? null;
const character = {
    ...terminal?.character,
    name: me, level, coastPledge: params.has('pledged') ? { faction: 'nameless' } : undefined,
    starterWorldModel: params.get('starter') === 'two' ? 'starter-two' : 'starter-one',
    playerModel: outfit ? { assetId: 'a'.repeat(32), version: outfit } : undefined,
} as Character;
const party = member || params.has('party');
const members = [{ slug: me, displayName: 'Journey', hpPct: params.has('full') ? 100 : 88 }];
if (party) members.push({ slug: 'tama', displayName: 'Tama', hpPct: params.has('full') ? 100 : 60 });
let infamyIds = [params.has('extra') ? 'reinforcements' : 'elites'];
let end = params.get('end');
let startedAt = Date.now() - (end ? 648_000 : 0);
let revealed = false;
let spoils = 70;
const ttl = Number(params.get('ttl'));
let gate = params.has('scout') || params.get('stage') === 'gate';
let stage = (gate ? 'route' : params.get('stage') || 'route') as CoastExpeditionStage;
const fightIndex = Number(params.get('fight') ?? 0);
let route = (params.get('route') ?? 'intercept') as CoastExpeditionRoute;
let pick = '', sprint = 0;
const files = window.fetch.bind(window);
window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (!url.pathname.startsWith('/api/')) return files(input, init);
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
    switch (url.pathname) {
        case '/api/towers/state': return Response.json({ session: terminal?.session });
        case '/api/world/sector-layout': return Response.json({ obstaclesEnabled: true, playerGaitsEnabled: !params.has('legacy'), modelArtBase: outfit ? '/coast-figure-test' : null });
        case '/api/player/world-move':
            if (body.action === 'start-run') sprint = Date.now() + 20_000;
            if (body.action === 'stop-run') sprint = 0;
            return Response.json({ ok: true, run: { endsAt: sprint, readyAt: sprint, serverTime: Date.now() } });
        case '/api/coast/expedition-party': {
            const slug = wrongParty ? 'tama' : me;
            wrongParty = false;
            const invitations = document.body.dataset.invited === 'true'
                ? [{ partyId: 'camp', hostSlug: 'tama', hostDisplayName: 'Tama', memberCount: 1 }] : [];
            return Response.json({ party: null, invitations, rallies: [],
                entry: { slug, minLevel: COAST_REGION_LEVELS[0][0], level, runsToday, runsPerDay,
                    activeRunId: gate || end ? null : 'local-coast', pledge: character.coastPledge?.faction ?? null, rallyFaction: 'banner' } });
        }
        case '/api/coast/expedition': {
            if (body.action === 'state') document.body.dataset.runReads = String(Number(document.body.dataset.runReads ?? 0) + 1);
            if (gateUnavailable && body.action === 'state') {
                gateUnavailable = false;
                return Response.json({ error: 'The keeper is busy.' }, { status: 503 });
            }
            if (body.action !== 'state') document.body.dataset.command = body.action;
            if (body.action === 'start') {
                gate = false;
                startedAt = Date.now();
                infamyIds = body.infamy;
            }
            const infamy = coastInfamyOf(infamyIds)?.infamy ?? 0;
            const endsAt = startedAt + (ttl || coastRunDurationMs(infamyIds));
            if (body.action === 'bank') end = 'banked';
            if (!gate && !end && Date.now() > endsAt) end = 'expired';
            if (body.action === 'reveal') { revealed = true; spoils -= 10; }
            if (stage === 'route' && document.body.dataset.leaderMoved === 'true') stage = 'act1';
            if (body.action === 'shop') {
                const purchase = COAST_SHOP.find(item => item.id === body.item)!;
                const restore = purchase.healPct;
                spoils -= purchase.spoils;
                for (const m of members) m.hpPct = Math.min(100, m.hpPct + restore);
            }
            if (body.action === 'route') { stage = 'act1'; route = body.route; }
            if (body.action === 'continue') stage = stage === 'check1' ? 'shrine' : stage === 'check2' ? 'act3' : 'champion';
            if (body.action === 'boon' || body.action === 'favour') stage = 'act2';
            if (body.action === 'advise') pick = body.option;
            if (body.action === 'fight' && !fightId) return Response.json({ error: 'This local route stops before combat.' }, { status: 409 });
            let outcome;
            if (body.action === 'settle' && terminal) {
                // Playwright controls when the keeper answers and whether the fight has closed.
                outcome = (await (await files(input, init)).json()).outcome;
                if (outcome !== 'pending') {
                    fightId = null;
                    stage = 'check1';
                    spoils += 15;
                }
            }
            if (end) stage = 'over';
            const foe = coastExpeditionFoes(def, stage, route)[fightIndex];
            const decide = stage === 'shrine' || stage === 'route' || stage.startsWith('check');
            const run = {
                id: 'local-coast', expedition, name: def.name, keeper: def.keeper, trial, status: end ? 'over' : 'active',
                end, endedAt: end ? Date.now() : undefined, cleared: params.has('cleared'), routeName: def.routes[route].name,
                paid: end === 'banked' ? { tideCoins: trial ? 0 : spoils, standing: 0, faction: null } : null,
                stage, route: stage === 'route' ? null : route, bypass: !!def.routes[route].pouch, fightIndex,
                level: 100, infamy, infamyIds, spoils, bankWorth: { tideCoins: spoils, standing: 0 },
                startedAt, now: Date.now(), endsAt, members, leader: member ? 'tama' : me,
                boons: stage === 'act2' ? [COAST_BOONS[0]] : [],
                advice: party && decide ? { decision: stage,
                    allowed: stage.startsWith('check') ? ['bank', 'continue', ...members.some(m => m.hpPct < 100) ? ['rest'] : []] : undefined,
                    picks: pick ? [{ slug: me, option: pick }] : [] } : null,
                routes: stage === 'route' ? Object.entries(def.routes).map(([id, value]) => ({ id,
                    name: value.name, detail: value.detail, pledge: value.pledge, fights: value.foes.length, spoils: coastOpeningSpoils(value, infamy), bypass: !!value.pouch })) : null,
                shrine: stage === 'shrine' ? { offers: COAST_BOONS.slice(0, revealed ? 5 : params.has('page') ? 4 : 3), revealed, more: params.has('page') ? 1 : 2 } : null,
                shop: COAST_SHOP.map(item => ({ ...item, left: 1 })),
                nextFight: foe && { key: foe.key, name: foe.name, situation: foe.situation, ...coastExpeditionRanks(foe.count, infamyIds), visual: foe.visual },
                prep: [], freight: null, fightId, beaten: params.has('cleared') ? 6 : 1,
            };
            return Response.json({ ok: true, fightId, foe: foe?.name, outcome, run: gate ? null : run, infamy: COAST_INFAMY, runsLeft: runsPerDay - runsToday,
                runsPerDay, expeditions: [coastRunBrief(def)] });
        }
        default: return Response.json({ ok: true });
    }
};
const leave = () => { document.body.dataset.left = 'true'; };
function Journey({ onFight }: { onFight: (active: boolean) => void }) {
    const [scout, setScout] = useState(params.has('scout'));
    return scout ? <CoastScout player={character} name={def.name} expedition={expedition}
        floors={coastRunFloors(sectors, expedition, sector)!} prepare={() => setScout(false)} leave={leave} />
        : <CoastExpedition character={character} onFight={onFight} expedition={params.get('gate') ?? expedition} sectors={sectors} leave={leave} />;
}
// CoastWorld portals its sheet to the body so the combat layer can take focus.
export function CoastFixture() {
    const [fighting, setFighting] = useState(false);
    const dismiss = fighting ? () => undefined : leave;
    return createPortal(
        <ModalDialogScrim label={def.name} onBackdrop={dismiss} onEscape={dismiss}>
            <div className={fighting ? 'card coast-site-sheet is-fight' : 'card coast-site-sheet'} onClick={event => event.stopPropagation()}>
                <Journey onFight={setFighting} />
            </div>
        </ModalDialogScrim>, document.body);
}
createRoot(document.getElementById('root')!).render(<CoastFixture />);
