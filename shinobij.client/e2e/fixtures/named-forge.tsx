import '../../src/index.css';
// The signed-in sheet the real game loads with this screen (the Crafter's opaque panel).
import '../../src/styles/signed-in';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { GameAlertHost, GameConfirmHost } from '../../src/components/GameAlert';
import { GameToastHost } from '../../src/components/GameToast';
import { CentralHub } from '../../src/screens/CentralHub';
import type { Character } from '../../src/types/character';
import type { GameItem } from '../../src/types/combat';

sessionStorage.setItem('centralHub.initialPanel', 'crafter');
const query = new URLSearchParams(location.search);
// ?schematics=1 adds what the schematic builds need (shared/schematic-recipes.ts):
// a legendary weapon schematic, a rare armor one, two Stat Seals and the gathered materials.
const schematicStacks = query.has('schematics') ? [
    { itemId: 'schematic-legendary-weapon', count: 2 }, { itemId: 'schematic-legendary-weapon-absorb', count: 1 },
    { itemId: 'schematic-rare-armor', count: 1 }, { itemId: 'schematic-stat-seal', count: 2 },
    { itemId: 'gather-timber-pristine', count: 120 }, { itemId: 'gather-binding-fiber', count: 120 },
    { itemId: 'gather-heartwood-bark', count: 10 },
] : [];
const conversions = query.get('conversions');
const conversionStacks = conversions === 'ready' ? [
    { itemId: 'dungeon-legendary-fragment', count: 5 }, { itemId: 'dungeon-key', count: 5 },
    { itemId: 'elemental-shard', count: 10 },
] : conversions === 'spent' ? [
    { itemId: 'hollow-gate-key', count: 2 }, { itemId: 'elemental-core', count: 1 },
] : [];
const initial = {
    name: 'ForgeQA', level: 100, village: 'Mist', element: 'Water', elements: ['Water'],
    hp: 1000, maxHp: 1000, chakra: 1000, maxChakra: 1000, stamina: 1000, maxStamina: 1000,
    ryo: Number(query.get('ryo') ?? 10000), fateShards: Number(query.get('shards') ?? 200),
    boneCharms: 5000, auraStones: 5000, mythicSeals: 5000,
    // Enough for two rolls of each kind (shared/named-forge-materials.ts).
    inventory: [], itemStacks: [
        { itemId: 'gather-iron-sand-pristine', count: 100 }, { itemId: 'hunt-legendary-material', count: 10 },
        { itemId: 'hunt-titan-bone', count: 5 }, { itemId: 'hunt-ancient-beast-core', count: 5 },
        { itemId: 'hunt-shadow-pelt', count: 20 }, { itemId: 'gather-rime-crystal-superior', count: 10 },
        { itemId: 'dungeon-legendary-relic', count: conversions === 'spent' ? 6 : 5 }, ...schematicStacks, ...conversionStacks,
    ], equipment: {}, stats: {}, jutsuMastery: [], claimedAwakenings: [],
    equippedJutsuIds: [], learnedJutsuIds: [], completedMissions: [], onboardingStep: 'done',
} as Character;

export function Fixture() {
    const [character, setCharacter] = useState(initial);
    const [creatorItems, setCreatorItems] = useState<GameItem[]>([]);
    const [triggeredEvents, setTriggeredEvents] = useState<string[]>([]);
    const [saveVersion, setSaveVersion] = useState(1);
    const [leftHub, setLeftHub] = useState(false);
    const [session] = useState(() => new AbortController());
    useEffect(() => {
        if (!conversions && !query.has('depart')) return;
        const leave = () => {
            if (query.get('depart') === 'logout') session.abort();
            setLeftHub(true);
        };
        window.addEventListener('popstate', leave);
        return () => window.removeEventListener('popstate', leave);
    }, [session]);
    return <>{conversions && <><GameAlertHost /><GameConfirmHost /><GameToastHost /></>}{leftHub ? <p data-testid="left-hub">Left the hub</p> : <CentralHub character={character} updateCharacter={setCharacter} setScreen={() => undefined}
        savedBloodlines={[]} triggeredEvents={triggeredEvents} setTriggeredEvents={setTriggeredEvents}
        onStartDungeon={() => undefined} onOpenBloodlineMaker={() => undefined}
        creatorItems={creatorItems} setCreatorItems={setCreatorItems} playableAis={[]}
        isCurrentSession={() => !session.signal.aborted}
        onVersionedCharacter={(next, version) => {
            if (session.signal.aborted || typeof version !== 'number' || version <= saveVersion) return false;
            setCharacter(next);
            setSaveVersion(version);
            return true;
        }}
    />}<pre hidden data-testid="forge-state">{JSON.stringify({ character, creatorItems, saveVersion })}</pre></>;
}

createRoot(document.getElementById('root')!).render(<Fixture />);
