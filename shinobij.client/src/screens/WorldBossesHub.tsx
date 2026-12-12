import { BattleTowerFight } from './BattleTowerFight';
import { fetchTowerState, TowerStateApiError, type TowerSession } from '../lib/towers-api';
import { weeklyBossFigure } from '../lib/weekly-boss-art';
import { setScreenFightActive } from '../lib/screen-guards';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Character, PlayerRecord, VersionedCharacterCommit, BattleHistoryEntry } from '../types/character';
import type { GameItem, SavedBloodline } from '../types/combat';
import type { CreatorAi } from '../types/creator-ai';
import type { Screen } from '../types/core';
import { buildHostLoadout } from '../lib/host-loadout';
import { WeeklyBossArena } from './WeeklyBossArena';
import { WorldBossEvent } from './WorldBossEvent';
import { WorldBossTabs, type WorldBossTab } from '../components/WorldBossTabs';
import { peekWeeklyBossLaunch } from '../lib/weekly-boss-launch';
import { clearWorldBossEventReturn, peekWorldBossEventReturn, worldBossEntryTab, worldBossTabStorageKey } from '../lib/world-boss-hub-navigation';

// A terminal practice session has no payout or physical outcome to claim.
async function practiceComplete() { return { settled: true }; }

// The room belongs to one spawn. A participant may still finish a practice
// fight after the next spawn replaces it, using only a server-checked run ID.
function PracticeReturn({ storageKey, player, onEnter }: {
    storageKey: string; player: string; onEnter: (session: TowerSession) => void;
}) {
    const [runId, setRunId] = useState(() => {
        try { return sessionStorage.getItem(storageKey); } catch { return null; }
    });
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const pending = useRef<AbortController | null>(null);
    useEffect(() => () => pending.current?.abort(), []);
    if (!runId) return null;

    async function resume(id: string) {
        const controller = new AbortController();
        pending.current = controller;
        setBusy(true);
        setError('');
        try {
            const session = await fetchTowerState(id, player, controller.signal);
            if (controller.signal.aborted) return;
            if (session.towerId === 'weekly-practice' && session.status === 'active') {
                onEnter(session);
                return;
            }
        } catch (e) {
            if (controller.signal.aborted) return;
            if (!(e instanceof TowerStateApiError) || ![403, 404, 410].includes(e.status)) {
                setError('Could not reconnect. Try again.');
                setBusy(false);
                return;
            }
        }
        try { sessionStorage.removeItem(storageKey); } catch { /* session storage unavailable */ }
        setRunId(null);
    }
    return <div className="weekly-practice">
        <button disabled={busy} onClick={() => void resume(runId)}>{busy ? 'Reconnecting…' : 'Resume co-op practice'}</button>
        {error && <p role="alert">{error}</p>}
    </div>;
}

export function WorldBossesHub({
    character,
    currentSector,
    creatorItems,
    savedBloodlines,
    onVersionedCharacter,
    creatorAis,
    setScreen,
    playerRoster,
    sharedImages,
    onRecordBattle,
    onBack,
}: {
    character: Character;
    currentSector: number;
    creatorItems: GameItem[];
    savedBloodlines: SavedBloodline[];
    onVersionedCharacter: VersionedCharacterCommit;
    creatorAis: CreatorAi[];
    setScreen: (screen: Screen) => void;
    playerRoster: PlayerRecord[];
    sharedImages?: Record<string, string>;
    onRecordBattle?: (entry: BattleHistoryEntry) => void;
    onBack: () => void;
    bossBackLabel?: string;
}) {
    const tabStorageKey = worldBossTabStorageKey(character.name);
    const [worldReturn] = useState(() => peekWorldBossEventReturn(character.name));
    const [activeTab, setActiveTab] = useState<WorldBossTab>(() => {
        try {
            return worldBossEntryTab(sessionStorage.getItem(tabStorageKey), !!peekWeeklyBossLaunch(), !!worldReturn);
        } catch {
            return worldBossEntryTab(null, !!peekWeeklyBossLaunch(), !!worldReturn);
        }
    });
    useEffect(() => { clearWorldBossEventReturn(worldReturn); }, [worldReturn]);
    const selectTab = useCallback((tab: WorldBossTab) => {
        setActiveTab(tab);
        try { sessionStorage.setItem(tabStorageKey, tab); } catch { /* keep the tab switch available */ }
    }, [tabStorageKey]);
    const tabBar = <WorldBossTabs active={activeTab} onSelect={selectTab} />;
    // Hoisted above the early return (hooks must run unconditionally); the
    // loadout only changes with these inputs, not on each idle-regen render.
    // The same builder as Towers, Clan Hall and World Crisis, so the boss queue
    // also posts its items without inline forge art.
    const hostLoadout = useMemo(() => buildHostLoadout(character, savedBloodlines, creatorItems), [character, savedBloodlines, creatorItems]);

    const practiceKey = 'weeklyPractice.run.' + character.name.toLowerCase();
    const [practice, setPractice] = useState<TowerSession | null>(null);
    useEffect(() => {
        if (!practice) return;
        try { sessionStorage.setItem(practiceKey, practice.runId); } catch { /* the active room also supports recovery */ }
        setScreenFightActive('weeklyBoss', true);
        return () => setScreenFightActive('weeklyBoss', false);
    }, [practice, practiceKey]);

    if (practice) {
        const exitPractice = () => {
            try { sessionStorage.removeItem(practiceKey); } catch { /* no stored run */ }
            setPractice(null);
        };
        return <BattleTowerFight character={character} sharedImages={sharedImages} initialSession={practice}
            runId={practice.runId} resumeFrom="Weekly Boss → Co-op practice"
            enemyAvatarOverride={weeklyBossFigure(String(practice.actors.find(a => a.id === practice.phaseState.bossId)?.character.visual))}
            onExit={exitPractice} onLeaveActive={() => setPractice(null)}
            settleOnAnyDone settleFn={practiceComplete} />;
    }

    if (activeTab === 'weekly') {
        return <WeeklyBossArena
            character={character}
            onVersionedCharacter={onVersionedCharacter}
            creatorAis={creatorAis}
            setScreen={screen => screen === 'centralHub' ? onBack() : setScreen(screen)}
            playerRoster={playerRoster}
            sharedImages={sharedImages}
            worldBossTabs={<>{tabBar}<PracticeReturn key={practiceKey} storageKey={practiceKey} player={character.name} onEnter={setPractice} /></>}
            onPractice={setPractice}
            screenGuardKey="weeklyBoss"
        />;
    }

    return <WorldBossEvent
        character={character}
        currentSector={currentSector}
        hostLoadout={hostLoadout}
        sharedImages={sharedImages}
        onVersionedCharacter={onVersionedCharacter}
        onRecordBattle={onRecordBattle}
        onBack={onBack}
        backLabel="Central"
        worldBossTabs={tabBar}
    />;
}
