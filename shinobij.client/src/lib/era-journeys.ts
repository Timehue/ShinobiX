import type { Character } from '../types/character';
import { ERA_CHAPTERS, type EraChapterProgress } from '../../../shared/era-chapters';

function readableChapter(chapter: EraChapterProgress) {
    if (typeof chapter?.eraId !== 'string' || !chapter.eraId || typeof chapter.available !== 'boolean' || typeof chapter.ready !== 'boolean'
        || [chapter.startedAt, chapter.completedAt, chapter.legacyCompletedAt].some(at => at != null && !Number.isFinite(at))
        || [chapter.routeId, chapter.blockedReason, chapter.historicalRouteId].some(text => text != null && typeof text !== 'string')
        || !Array.isArray(chapter.objectives) || !chapter.objectives.every(goal =>
            typeof goal?.label === 'string' && Number.isFinite(goal.required) && Number.isFinite(goal.current) && typeof goal.done === 'boolean')) return false;
    const campaign = chapter.campaign;
    return campaign == null || (Array.isArray(campaign.stages) && Number.isSafeInteger(campaign.stageIndex)
        && campaign.stageIndex >= 0 && campaign.stageIndex <= campaign.stages.length
        && typeof campaign.briefing === 'string' && (campaign.recentConclusion == null || typeof campaign.recentConclusion === 'string')
        && campaign.stages.every(stage => typeof stage?.name === 'string' && typeof stage.done === 'boolean'
            && Array.isArray(stage.objectives) && stage.objectives.every(goal => typeof goal?.label === 'string' && Number.isFinite(goal.required))));
}

export async function fetchEraChapters(playerName: string, fetcher: typeof fetch = fetch): Promise<EraChapterProgress[]> {
    const response = await fetcher(`/api/eras/journey?playerName=${encodeURIComponent(playerName)}`, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(15_000) });
    const data = await response.json();
    if (!response.ok || !Array.isArray(data?.chapters) || !data.chapters.every(readableChapter)) {
        throw new Error(typeof data?.error === 'string' && data.error || 'Your chapter records could not be loaded.');
    }
    return data.chapters;
}

export async function sealEraChapter(playerName: string, eraId: string, action: 'start' | 'complete', routeId?: string, fetcher: typeof fetch = fetch) {
    const response = await fetcher('/api/eras/journey', { method: 'POST', signal: AbortSignal.timeout(25_000), credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ playerName, eraId, action, ...(routeId ? { routeId } : {}) }) });
    const data = await response.json();
    if (!response.ok || data?.ok !== true) throw new Error(typeof data?.error === 'string' && data.error || 'Your chapter could not be recorded.');
    const version = data._saveVersion;
    const chapter = ERA_CHAPTERS.find(item => item.eraId === eraId);
    const route = chapter?.routes.find(item => item.id === data.chapter?.routeId);
    const record = data.character?.eraJourneys?.[eraId];
    if (!chapter || !route || !readableChapter(data.chapter) || data.chapter.eraId !== eraId || data.character?.name !== playerName
        || !Number.isSafeInteger(version) || version <= 0 || record?.routeId !== route.id
        || (route.stages && (record.version !== 2 || !Number.isInteger(record.stageIndex) || record.stageIndex < 0 || record.stageIndex > route.stages.length
            || data.chapter.campaign?.stageIndex !== record.stageIndex
            || data.chapter.startedAt !== record.startedAt || data.chapter.completedAt !== (record.completedAt ?? null)
            || (action === 'complete' && record.stageIndex !== route.stages.length)))
        || (action === 'start' && routeId !== route.id)
        || (action === 'complete' && (!record?.completedAt || !Array.isArray(data.character.serverTitles) || !data.character.serverTitles.includes(chapter.rewardTitle)))) {
        throw new Error('The Hall response could not be verified. Refresh your record and try again.');
    }
    return { chapter: data.chapter as EraChapterProgress, character: data.character as Character, saveVersion: version };
}
