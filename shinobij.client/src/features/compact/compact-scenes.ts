import type { CreatorEvent } from '../../types/vn';
import type { CompactCampaign } from '../../../../shared/compact-case';
import { COMPACT_HIDEOUTS } from '../../../../shared/compact-hideouts';
import {
    COMPACT_STORY, COMPACT_DISPATCH, COMPACT_FINAL_CONFRONTATION, COMPACT_GATE_SCENE, COMPACT_INTENT_SCENE,
    compactConclusion, compactOpening, compactCoverEcho, compactDispositionEcho, type CompactChapter, type CompactLine,
} from '../../../../shared/compact-story';

export type Scene = { kind: 'cameo' | 'memory' | 'opening' | 'boss' | 'intent' | 'aftermath' }
    | { kind: 'chapter' | 'conclusion' | 'replay'; chapter: CompactChapter };
const road = '/scenes/story/story-road-border-smoke.webp';
const hall = '/scenes/story/cinematic/ashen-register-hall-wide.webp';
const orders = '/scenes/story/cinematic/ashen-annex-charts.webp';
const stair = '/scenes/story/cinematic/ashen-annex-steps.webp';
const chapterSites: Partial<Record<CompactChapter, string>> = {
    15: 'Northroad Saddle', 25: 'The wagon yard', 35: 'Ashbrook Hills', 75: 'The old mill',
};

export function compactScene(scene: Scene, state: CompactCampaign, player: string): CreatorEvent {
    const ledger = state.story;
    const chapter = 'chapter' in scene ? scene.chapter : ledger?.chapter ?? 15;
    const beat = COMPACT_STORY[chapter];
    let title = beat.title;
    // Journal entries keep their own setting after the player travels or the weekly ruler changes.
    let location = beat.clan ? COMPACT_HIDEOUTS[beat.clan].location : chapterSites[chapter] ?? 'Cinderhold';
    let image = chapter === 65 ? hall : chapter === 85 ? orders : chapter === 50 || chapter === 100 ? stair : road;
    let lines: readonly CompactLine[];
    if (scene.kind === 'cameo' || scene.kind === 'memory') {
        title = 'The wrong dispatch';
        location = 'Academy yard';
        image = orders;
        lines = COMPACT_DISPATCH;
    } else if (scene.kind === 'opening') {
        lines = compactOpening(player, state.impression);
    } else if (scene.kind === 'intent') {
        lines = COMPACT_INTENT_SCENE;
    } else if (scene.kind === 'boss') {
        const hold = COMPACT_HIDEOUTS[state.operation?.clan ?? 'caldera'];
        title = state.operation?.purpose === 'outpost' ? 'Behind the gate' : hold.title;
        location = hold.location;
        image = hall;
        lines = state.operation?.purpose === 'outpost' ? COMPACT_GATE_SCENE
            : state.operation?.purpose === 'finale' ? COMPACT_FINAL_CONFRONTATION
                : [{ speaker: hold.commander, text: hold.confrontation, portrait: hold.portrait }];
    } else if (scene.kind === 'aftermath' || !ledger) {
        location = 'Cinderhold';
        lines = [{ speaker: 'Narrator', text: 'The duplicate order is dry at last. Under it, a list of families struck off the ration ledger.' }];
    } else {
        const intro = chapter === 15 ? compactOpening(player, state.impression)
            : chapter === 35 ? [compactDispositionEcho(state.disposition), ...beat.intro]
                : chapter === 75 ? [compactCoverEcho(ledger), ...beat.intro] : beat.intro;
        const close = compactConclusion(chapter, ledger, state.disposition);
        const middle = chapter === 50 ? COMPACT_GATE_SCENE : chapter === 100 ? COMPACT_FINAL_CONFRONTATION
            : chapter === 85 && ledger.intent ? COMPACT_INTENT_SCENE : [];
        lines = scene.kind === 'conclusion' ? close : scene.kind === 'replay' ? [...intro, ...middle, ...close] : intro;
    }
    return {
        id: `compact-${scene.kind}-${chapter}`, name: title, icon: '◇', biome: 'volcano', eventKind: 'visualNovel', trigger: 'manual',
        levelReq: 1, xpReward: 0, ryoReward: 0, staminaReward: 0, dialogue: lines.map(line => line.text),
        vnPages: lines.map((line, i) => ({
            id: `compact-line-${i}`, title, scene: location, speaker: line.speaker, image,
            dialogue: [line.text], lines: [{ speaker: line.speaker, text: line.text }],
            // The reader also primes the next page. Keep unnamed/offscreen
            // voices out of its portrait slot, without changing their speaker label.
            ...(line.portrait ? { rightName: line.speaker, rightImage: line.portrait }
                : { rightName: 'Narrator', offscreenVoices: line.speaker !== 'Player' }),
            cinematic: { mode: 'cinematic', tone: scene.kind === 'boss' ? 'danger' : scene.kind === 'conclusion' ? 'warm' : 'neutral',
                atmosphere: 'embers', transition: i === 0 ? 'crossfade' : 'cut', cue: i === 0 ? 'paper' : 'none' },
        })),
    };
}
