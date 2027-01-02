import { useCallback, type ComponentProps } from 'react';
import type { SoloPveSession } from '../lib/solo-pve-api';
import { fetchHuntCombatState, huntSessionForTower, settleGroupStoryFight, submitHuntCombatAction } from '../lib/hunt-combat-api';
import type { MissionArenaFight } from './MissionArenaFight';
import { BattleTowerFight } from './BattleTowerFight';

type Props = ComponentProps<typeof MissionArenaFight> & { sealedSession: SoloPveSession };

/** Same story receipt and authenticated Solo-PvE transport; the multi-actor
 * battlefield provides individual targeting, dossiers, HP and turn order. */
export default function StoryTwinFight({ sealedSession, character, sharedImages, storyTheme, renderResult,
    settleFn, outcomeFn, onExit, onRecordBattle }: Props) {
    const settle = useCallback((runId: string, playerName: string) =>
        settleGroupStoryFight(runId, playerName, settleFn, outcomeFn), [settleFn, outcomeFn]);
    const source = sealedSession.encounter.sourceId;
    return <BattleTowerFight character={character} sharedImages={sharedImages} runId={sealedSession.sessionId}
        initialSession={huntSessionForTower(sealedSession)} stateFn={fetchHuntCombatState} actionRetryFn={submitHuntCombatAction}
        settleFn={settle} settleOnAnyDone variant={sealedSession.huntCombat?.purpose === 'narrative-group' ? 'narrative-group' : 'story-trial'} storyTheme={{ ...storyTheme,
            bossName: storyTheme?.bossName ?? sealedSession.enemy.name,
            ...(sealedSession.huntCombat?.purpose === 'story-twins' && typeof source === 'string' && source ? { backdropImage: `/scenes/story/${source.replace('story-ai-', 'story-')}-twins.webp` } : {}) }} renderResult={renderResult}
        onRecordBattle={onRecordBattle} onExit={onExit} />;
}
