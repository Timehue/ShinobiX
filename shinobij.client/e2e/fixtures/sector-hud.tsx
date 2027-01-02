/* Development-only component boundary fixture; never imported by the game entry. */
import { useLayoutEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { SectorTracesModal } from '../../src/components/SectorTraces';
import { useSectorTraces } from '../../src/lib/use-sector-traces';
import { SectorHud } from '../../src/components/SectorHud';
import { SectorPeers } from '../../src/components/SectorPeers';
import { WorldSectorCanvas } from '../../src/components/WorldSectorCanvas';
import { projectSectorPlayers } from '../../src/lib/sector-player-roster';
import { useSectorPlayerAction } from '../../src/lib/use-sector-player-action';
import type { PlayerRecord } from '../../src/types/character';
import type { WorldSectorCommandPanelProps } from '../../src/components/WorldSectorCommandPanel.types';
import { sectorExits as roadExitsForSector } from '../../../shared/sector-links';
import { isPlayerModel } from '../../../shared/player-model-ref';
import { sectorBackgroundImage } from '../../src/screens/world-map/sector-art';
import '../../src/index.css';
import '../../src/styles/veiled-steel.css';
import '../../src/styles/layout/adaptive-stages.css';

const fixtureMode = new URLSearchParams(location.search);
const stagedModel = {assetId:fixtureMode.get('assetId'),version:fixtureMode.get('version')};
const reportModel = isPlayerModel(stagedModel) ? stagedModel : {assetId:'a'.repeat(32),version:'b'.repeat(64)};
type Settings = { sector: number; tile: number; peerTile: number; present: boolean; depleted: boolean; suspended: boolean; contest: boolean; blocked: boolean; broken: boolean; pending: boolean; hunt: boolean; vista: boolean; fighting: boolean; awake: boolean };
const events: string[] = [];
let finish: () => void = () => {};
declare global { interface Window { sectorFixture: {
    configure: (settings: Partial<Settings>) => void; events: string[]; finish: () => void;
} } }

export function Fixture() {
    const [settings, setSettings] = useState<Settings>({sector:22,tile:78,peerTile:78,present:true,depleted:false,suspended:false,contest:true,blocked:false,broken:false,pending:false,hunt:true,vista:false,fighting:false,awake:false});
    useLayoutEffect(() => { window.sectorFixture = {configure: next=>setSettings(prev=>({...prev,...next})), events, finish:()=>finish()}; });
    const [endsAt] = useState(() => Date.now()+3_600_000);
    const contest = settings.contest ? {id:'fixture-war',sector:settings.sector,winCondition:'card' as const,attackerVillage:'Stormveil Village',defenderVillage:'Ashen Leaf Village',endsAt,garrisonReady:true}:null;
    const target = (name: string, sleeping = false) => ({name,level:46,currentSector:settings.sector,inBattle:settings.fighting&&!sleeping,village:'Ashen Leaf Village',specialty:'Ninjutsu',character:{
        avatarImage:settings.broken?'/fixture-broken.webp':'/portraits/corvo-latch.webp',
        ...(!sleeping && fixtureMode.has('model-report') ? {playerModel:reportModel} : {}),
    },__sleeping:sleeping&&!settings.awake} as PlayerRecord & {__sleeping:boolean});
    const players = projectSectorPlayers([target('A Very Long Shinobi Name From the Northern Watch'),target('SleepingNinja',true)],{
        sector:settings.sector,village:'Stormveil Village',images:{},contest,blockedReason:settings.blocked?'Progress-changing web actions are temporarily paused.':undefined,
    });
    const action = async (p:PlayerRecord, verb:string) => {
        events.push(`${verb}:${p.name}`);
        if(settings.pending) await new Promise<void>(resolve=>{finish=resolve;});
        events.push(`reconciled:${p.name}`);
    };
    const playerAction = useSectorPlayerAction({sector:settings.sector,present:settings.present,rows:()=>players,
        attack:p=>action(p,'attack'),strike:p=>action(p,'strike'),spectate:async(p,isCurrent)=>{await action(p,'spectate');events.push(isCurrent()?'spectator-opened':'spectator-cancelled');}});
    const note = (name:string) => () => {events.push(name);};
    const props:WorldSectorCommandPanelProps = {
        dailyExplores: new URLSearchParams(location.search).has('capped') ? 100 : 0,
        sector:settings.sector,present:settings.present,biome:'shadow',weather:'clear',
        territory:{isLive:true,isOwned:true,ownerLabel:'Northern Watch (Stormveil)',rebuildMinsLeft:0,controlScore:450,hp:900,breached:false,breachMinsLeft:0,rewardsSuspended:false,guards:['River Guard'],enemyControlled:true},
        gathering:{hydrated:true,exploresUsed:settings.depleted?1500:25,exploresCap:1500,chestsUsed:3,chestsCap:225},
        contract:{contract:{sector:settings.sector,day:'2026-09-19',target:8,ryo:288,nightOnly:false},progress:8,claimed:false,claimable:true,acceptingWork:true},contractBusy:false,
        villageWarAdmissionOpen:!settings.blocked,traces:null,sectorContest:contest,sectorGarrisonReady:true,
        players:settings.present?players:[],hunt:settings.hunt?{targetName:'Trail Beast',progress:2,requiredTracks:3,ready:false}:null,
        onRaidEnemyVillage:note('raid-village'),onRaidControlledSector:note('raid-sector'),onOpenSigns:note('signs'),onOpenShrine:note('shrine'),
        onOpenSectorContest:note('contest'),onFightSectorGarrison:note('garrison'),onClaimContract:note('claim'),
        onExplore:note('explore'),onFindRicherGround:note('richer'),onHunt:note('hunt'),
    };
    return <div className="map-instance" style={{maxWidth:900,margin:'12px auto'}}><div className="instance-frame sector-instance-frame">
        <WorldSectorCanvas sector={settings.sector} biome="shadow" weather="clear" ambienceBiome="shadow"
            playerTile={settings.tile} playerName="FixtureViewer" playerAvatarImage="" suspended={settings.suspended}
            isCurrent={settings.present} enterDirection={null} regionSplash={null} onRegionSplashDone={()=>{}}
            mapImage={settings.vista?undefined:`/sector-map/s${settings.sector}.webp`} sceneImage={sectorBackgroundImage(settings.sector)} roadExits={roadExitsForSector(settings.sector)}
            showLivePeers={false} players={[]} sharedImages={{}} sleeperPeers={[]}
            onSelectTile={note('tile')} onCrossExit={note('exit')}
            overlayLayer={new URLSearchParams(location.search).has('motion') ? <SectorPeers sector={settings.sector}
                peers={[{name:'WalkingPeer',level:40,tile:settings.peerTile,sleeping:false}]} /> : null} encounterLayer={null}
            hudLayer={<SectorHud {...props} rosterState="current" playerAction={playerAction} onPlayerAction={playerAction.run}/>} />
    </div></div>;
}
function TracesFixture() {
    const [sector, setSector] = useState(15);
    const [player, setPlayer] = useState("Pine");
    const [ryo, setRyo] = useState(fixtureMode.has("spent") ? 0 : 1000);
    const view = useSectorTraces(sector, player);
    return <>
        <button onClick={() => setSector(sector === 15 ? 4 : 15)}>Travel</button>
        <button onClick={() => setPlayer("Briar")}>Switch player</button>
        <button onClick={() => view.open({ view: "shrine" })}>Open shrine</button>
        <button onClick={() => view.open({ view: "signs" })}>Trail signs</button>
        <output data-testid="shrine-total">{view.traces?.shrine?.total ?? "loading"}</output>
        <output data-testid="sparks">{view.traces?.mySparked.join()}</output>
        <output data-testid="balance">{ryo}</output>
        {view.modal && view.traces && <SectorTracesModal traces={view.traces} state={view.modal} playerName={player}
            playerRyo={ryo} sectorIsCurrent playerTile={78} onClose={() => view.setModal(null)}
            onTraces={view.setTraces} beginWalletReceipt={() => receipt => {
                if ("ryo" in receipt) setRyo(receipt.ryo);
                return true;
            }} />}
    </>;
}

const root = createRoot(document.getElementById('root')!);
if (fixtureMode.has('traces')) {
    // The world screen owns the shrine sheet, including the artwork and scroll bounds.
    void import('../../src/styles/index/29-clan-exchange-storefront.css').then(() => root.render(<TracesFixture />));
} else if (fixtureMode.has('staff-model-report')) {
    void import('../../src/screens/ModerationPanel').then(({ ModerationPanel }) =>
        root.render(<ModerationPanel adminPw="qa-model-review-password" />));
} else root.render(<Fixture/>);
