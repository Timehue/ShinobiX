import { useEffect, useState } from "react";
import { TriggeredVisualNovel } from "../../components/TriggeredVisualNovel";
import { ActiveStoryVisualNovel } from "../../components/ActiveStoryVisualNovel";
import { storylines } from "../../data/storylines";
import { storyRoadEvents } from "../../data/story-road-events";
import { hollowRifts } from "../../data/hollow-rifts";
import { hiddenDungeonVnEvent } from "../../data/vn-events";
import { defaultAncientChestVn, defaultPetEncounterVn } from "../../data/default-vn-events";
import { storyToCreatorEvent } from "../../lib/story-trigger";
import { roadEventToCreatorEvent } from "../../lib/story-road-events";
import { riftIntroEvent } from "../../lib/hollow-rifts";
import { scribeIntroEvent } from "../../lib/chronicle-scribe";
import { buildPetEncounterVn } from "../../lib/pet-encounter-vn";
import type { Character } from "../../types/character";
import type { CreatorEvent, VnActorPose } from "../../types/vn";
import { resolveStorywideDirection, STORYWIDE_ENVIRONMENTS, type StorySceneVariant, type StoryVillageKey } from "../../lib/vn-storywide-direction";
import { overlayVnImages } from '../../lib/vn-shared-artwork';
import { RETIRED_VN_ART } from '../../lib/vn-retired-artwork';
import { DungeonEncounter } from '../../screens/Dungeon';
import { previewAvatarSource } from './preview-avatar-source';

type PreviewCast = {
    left: string;
    right: string;
};

const VILLAGES: readonly StoryVillageKey[] = ["stormveil", "ashen", "frostfang", "moonshadow"];
const VARIANTS: readonly StorySceneVariant[] = ["standard", "crisis", "aftermath"];
const CHAPTERS = ["semantic", "pale-pack", "elder-sova", "road", "rift", "scribe", "dungeon", "pet", "chest"] as const;

const CAST: Record<StoryVillageKey, PreviewCast> = {
    stormveil: { left: "Mira Volt", right: "Kage Raiko Veyr" },
    ashen: { left: "Kage Hoshina Enju", right: "Toma Reed" },
    frostfang: { left: "Captain Yura", right: "Kage Kael Whitefang" },
    moonshadow: { left: "Nyx", right: "Kage Sable Nocturne" },
};

const HOLLOW_ACTORS: Record<StoryVillageKey, string> = {
    stormveil: "/portraits/cinematic/storywide/kage-raiko-veyr-hollow.webp",
    ashen: "/portraits/cinematic/storywide/kage-hoshina-enju-hollow-canon.webp",
    frostfang: "/portraits/cinematic/storywide/kage-kael-whitefang-hollow.webp",
    moonshadow: "/portraits/cinematic/storywide/kage-sable-nocturne-hollow.webp",
};

const VILLAGE_DETAILS: Record<StoryVillageKey, {
    eventId: string;
    name: string;
    biome: CreatorEvent["biome"];
}> = {
    stormveil: { eventId: "story-stormveil-village-preview", name: "Stormveil Village", biome: "forest" },
    ashen: { eventId: "story-ashen-leaf-village-preview", name: "Ashen Leaf Village", biome: "volcano" },
    frostfang: { eventId: "story-frostfang-village-preview", name: "Frostfang Village", biome: "snow" },
    moonshadow: { eventId: "story-moonshadow-village-preview", name: "Moonshadow Village", biome: "shadow" },
};

const PLAYER_AVATAR_SHAPES = ["none", "square", "wide", "tall"] as const;
type PlayerAvatarShape = typeof PLAYER_AVATAR_SHAPES[number];

function qaAvatar(shape: PlayerAvatarShape): string {
    if (shape === "none") return "";
    const dimensions = shape === "wide" ? [1200, 600] : shape === "tall" ? [700, 1200] : [900, 900];
    const [width, height] = dimensions;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#172334"/><circle cx="${width / 2}" cy="${height * .34}" r="${Math.min(width, height) * .19}" fill="#d7b18b"/><path d="M${width * .22} ${height} Q${width * .5} ${height * .5} ${width * .78} ${height}Z" fill="#315273"/><path d="M${width * .3} ${height * .27} Q${width * .5} ${height * .02} ${width * .7} ${height * .27} L${width * .61} ${height * .14} L${width * .48} ${height * .25} L${width * .4} ${height * .12}Z" fill="#0b1018"/></svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function qaCharacter(shape: PlayerAvatarShape): Character {
    const portrait = new URLSearchParams(window.location.search).get("avatarSource");
    const localPortrait = previewAvatarSource(portrait);
    return {
        name: "QA Shinobi",
        avatarImage: localPortrait || qaAvatar(shape),
        storyTraits: [],
        pets: [],
    } as unknown as Character;
}

function parameter<T extends string>(name: string, allowed: readonly T[], fallback: T): T {
    const candidate = new URLSearchParams(window.location.search).get(name);
    return allowed.includes(candidate as T) ? candidate as T : fallback;
}

function semanticLine(variant: StorySceneVariant): string {
    if (variant === "crisis") {
        return "Alarm bells answer a blackout. The village is under attack, but the line still holds.";
    }
    if (variant === "aftermath") {
        return "After the battle, recovery crews repair the wreckage and count who returned.";
    }
    return "The civic hall keeps its composure while the village decides what the silence means.";
}

function actorPose(variant: StorySceneVariant): VnActorPose {
    if (variant === "crisis") return "tense";
    if (variant === "aftermath") return "injured";
    return "neutral";
}

function previewEvent(village: StoryVillageKey, variant: StorySceneVariant, hollow: boolean, playerAvatar: PlayerAvatarShape): CreatorEvent {
    const cast = CAST[village];
    const details = VILLAGE_DETAILS[village];
    const pose = actorPose(variant);
    const playerOnStage = playerAvatar !== "none";
    const leftName = playerOnStage ? "Player" : cast.left;
    const middlePage = {
        title: `${details.name} · ${variant}`,
        scene: "The civic hall, with clear foreground space for both speakers",
        speaker: leftName,
        dialogue: [
            semanticLine(variant),
            `${cast.right}: No one calls this victory. They call it the morning after and begin counting.`,
            `${leftName}: The record will be clean. The people who lived it will know better.`,
        ],
        leftName,
        rightName: cast.right,
        rightImage: hollow ? HOLLOW_ACTORS[village] : undefined,
        cinematic: {
            leftActorPose: pose,
            rightActorPose: pose,
            ambience: "none" as const,
            cue: "none" as const,
        },
    };

    const event: CreatorEvent = {
        // The Hollow variant represents a level-100 reckoning so it also
        // exercises the shared finale score route, not only the actor cutout.
        id: hollow ? details.eventId.replace("-preview", "-100-preview") : details.eventId,
        name: `${details.name} Cinematic QA`,
        biome: details.biome,
        village: details.name,
        icon: "◆",
        eventKind: "visualNovel",
        trigger: "manual",
        vnTitle: "Cinematic Integration QA",
        vnScene: middlePage.scene,
        vnSpeaker: leftName,
        image: "",
        vnPages: [
            {
                ...middlePage,
                title: `${details.name} · opening`,
                dialogue: ["The chapter opens on the village."],
            },
            middlePage,
            {
                ...middlePage,
                title: `${details.name} · ending`,
                dialogue: ["The chapter closes without losing what happened here."],
            },
        ],
        levelReq: 1,
        xpReward: 0,
        ryoReward: 0,
        staminaReward: 0,
        dialogue: middlePage.dialogue,
    };
    // This fixture has no chapter file of its own. Use the village direction
    // for the sample and a published establishing shot for its bookends.
    return { ...event, vnPages: event.vnPages?.map((page, index) => ({
        ...page, image: resolveStorywideDirection(event, page, index)?.backgroundImage
            ?? STORYWIDE_ENVIRONMENTS[village].threshold,
    })) };
}

function palePackEvent(): CreatorEvent {
    const chapters = storylines["Frostfang Village"] ?? [];
    const index = chapters.findIndex((chapter) => chapter.levelReq === 35);
    if (index < 0) throw new Error("Cinematic VN QA could not find The Pale Pack chapter");
    return storyToCreatorEvent(chapters[index], "Frostfang Village", index);
}

function elderSovaEvent(): CreatorEvent {
    const chapters = storylines["Frostfang Village"] ?? [];
    const index = chapters.findIndex((chapter) => chapter.levelReq === 50);
    if (index < 0) throw new Error("Cinematic VN QA could not find Elder Sova's rank trial chapter");
    return storyToCreatorEvent(chapters[index], "Frostfang Village", index);
}

function sideStoryEvent(chapter: Exclude<typeof CHAPTERS[number], "semantic" | "pale-pack" | "elder-sova">): CreatorEvent {
    if (chapter === "road") {
        const road = storyRoadEvents.find((candidate) => candidate.id === "story-road-border-smoke");
        if (!road) throw new Error("Cinematic VN QA could not find Border Smoke");
        return roadEventToCreatorEvent(road, "forest");
    }
    if (chapter === "rift") {
        const rift = hollowRifts.find((candidate) => candidate.slug === "legacy-echo");
        if (!rift) throw new Error("Cinematic VN QA could not find Legacy Echo");
        return riftIntroEvent(rift, 20, "shadow");
    }
    if (chapter === "scribe") return scribeIntroEvent("forest");
    if (chapter === "pet") {
        const petImage = "/pet-poses/generic-ai-pet-guardhound-idle.webp";
        return buildPetEncounterVn(defaultPetEncounterVn, { name: "Guard Hound" }, petImage);
    }
    if (chapter === "chest") return defaultAncientChestVn;
    return hiddenDungeonVnEvent;
}

function PresetVnPreview() {
    const village = parameter("village", VILLAGES, "moonshadow");
    const variant = parameter("state", VARIANTS, "crisis");
    const playerAvatar = parameter("avatar", PLAYER_AVATAR_SHAPES, "none");
    const chapter = parameter("chapter", CHAPTERS, "semantic");
    const hollow = new URLSearchParams(window.location.search).get("hollow") === "1";
    const initialPage = chapter === "pale-pack" ? 4 : chapter === "road" ? 1 : chapter === "semantic" ? 1 : 0;
    const [pageIndex, setPageIndex] = useState(initialPage);
    const [lineIndex, setLineIndex] = useState(0);
    const event = chapter === "pale-pack"
        ? palePackEvent()
        : chapter === "elder-sova"
            ? elderSovaEvent()
            : chapter === "semantic"
                ? previewEvent(village, variant, hollow, playerAvatar)
                : sideStoryEvent(chapter);

    return (
        <TriggeredVisualNovel
            event={event}
            character={qaCharacter(playerAvatar)}
            pageIndex={pageIndex}
            lineIndex={lineIndex}
            setPageIndex={setPageIndex}
            setLineIndex={setLineIndex}
            onCancel={() => {
                setPageIndex(initialPage);
                setLineIndex(0);
            }}
            onComplete={() => {
                setPageIndex(initialPage);
                setLineIndex(0);
            }}
            onBattle={() => {}}
        />
    );
}

// Uses the real reader and real content, without an account or reward writes.
function StoryArtPreview({ eventKey }: { eventKey: string }) {
    const params = new URLSearchParams(window.location.search);
    const [event, setEvent] = useState<CreatorEvent>();
    const [error, setError] = useState("");
    const [pageIndex, setPageIndex] = useState(Math.max(0, Number(params.get("page")) || 0));
    const [lineIndex, setLineIndex] = useState(Math.max(0, Number(params.get("line")) || 0));
    const [character, setCharacter] = useState<Character | null>(() => ({
        ...qaCharacter(parameter("avatar", PLAYER_AVATAR_SHAPES, "none")), storyTraits: params.getAll("trait"),
    }));
    const [paused, setPaused] = useState("");
    useEffect(() => {
        let active = true;
        void import("./art-audit-catalog").then((module) => module.artAuditCatalog()).then((entries) => {
            if (!active) return;
            const entry = entries.find((candidate) => candidate.key === eventKey);
            if (entry) {
                const legacyArt = new URLSearchParams(window.location.search).get('legacyArt') === '1';
                const images = Object.fromEntries(Object.keys(RETIRED_VN_ART).map(id => [id, `/api/img?id=${encodeURIComponent(id)}`]));
                setEvent(legacyArt ? overlayVnImages(entry.event, entry.event.id, images) : entry.event);
            }
            else setError(`Unknown story: ${eventKey}`);
        }).catch((reason: unknown) => { if (active) setError(String(reason)); });
        return () => { active = false; };
    }, [eventKey]);
    if (!event) return <p role="status">{error || "Loading story artwork preview…"}</p>;
    if (!character) return <p role="status">Preview character cleared</p>;
    if (paused) return <section aria-label="Story artwork QA return" data-testid="vn-qa-return">
        <p role="status">Preview paused: {paused}</p>
        <output data-testid="vn-qa-save">{JSON.stringify({ scene: character.storyScene, choices: character.storyChoices, traits: character.storyTraits })}</output>
        <button onClick={() => {
            // Round-trip the actual production save fields while the reader is
            // unmounted. This fixture never touches account storage or APIs.
            const restored = JSON.parse(JSON.stringify(character)) as Character;
            setCharacter(restored);
            setPageIndex(restored.storyScene?.pageIndex ?? pageIndex);
            setLineIndex(restored.storyScene?.lineIndex ?? lineIndex);
            setPaused("");
        }}>Resume preview</button>
    </section>;
    const readerProps = { event, character,
        pageIndex, lineIndex,
        setPageIndex, setLineIndex, onCancel: () => setPaused("exit"),
        onComplete: () => setPaused("complete"), onBattle: () => setPaused("battle handoff"),
    };
    if (params.get('reader') === 'dungeon') {
        const sharedImages: Record<string, string> = params.get('dungeonArt') === '1' ? {
            [`event:${event.id}:backdrop`]: '/scenes/story/cinematic/side-stories/craft-dungeon-forest.webp',
            [`event:${event.id}:tilescene`]: '/scenes/story/cinematic/side-stories/craft-dungeon-central.webp',
            [`event:${event.id}:warden`]: '/portraits/cinematic/side-stories/dungeon-warden.webp?custom=1',
            ['avatar:' + character.name.trim().toLowerCase()]: qaAvatar('square'),
        } : params.get('dungeonArt') === 'shared' ? {
            // The live slot link, so a QA run can serve retired, new or missing bytes.
            [`event:${event.id}:backdrop`]: `/api/img?id=${encodeURIComponent(`event:${event.id}:backdrop`)}&v=qa`,
        } : {};
        const proof = { token: 'art-preview', startedAt: 0,
            ...(pageIndex > 0 ? { combatAuthorityVersion: 1 as const, wardenDefeated: true, wardenProofId: 'previewwarden' } : {}),
            ...(pageIndex > 1 ? { cardAuthorityVersion: 1 as const, cardDefeated: true, cardLastOutcome: 'player' as const, cardSettledAt: 1, cardDefeatedAt: 1, cardProofId: 'previewcards', cardLastProofId: 'previewcards' } : {}),
        };
        return <DungeonEncounter event={event} character={{ ...character, activeDungeonRun: character.activeDungeonRun ?? proof }} creatorCards={[]}
            sharedImages={sharedImages}
            dungeonRunToken="art-preview" onVersionedCharacter={(next) => {
                if (next.name !== character.name || next.activeDungeonRun?.token !== 'art-preview') return false;
                setCharacter(next); return true;
            }} lineIndex={lineIndex} setLineIndex={setLineIndex}
            onStartAiFight={() => setPaused('warden fight')} onTileWin={() => {}} onPetWin={() => {}}
            onClaimReward={() => {}} onLeave={() => setPaused('dungeon exit')} />;
    }
    if (params.get("replay") !== "1") return <ActiveStoryVisualNovel {...readerProps}
        setCharacter={setCharacter} onFinaleLane={() => {}} onEpilogueExit={() => setPaused("epilogue exit")} sharedImages={{}} />;
    return <TriggeredVisualNovel {...readerProps} readOnlyReplay />;
}

export function CinematicVnPreview() {
    // The QA sweep changes routes without reloading the entire game for each
    // page. Remount the real reader so no prior scene state leaks into a case.
    const [search, setSearch] = useState(window.location.search);
    useEffect(() => {
        const navigate = () => setSearch(window.location.search);
        window.addEventListener('popstate', navigate);
        return () => window.removeEventListener('popstate', navigate);
    }, []);
    const eventKey = new URLSearchParams(search).get("event");
    return <div data-vn-preview-route={search} key={search}>
        {eventKey ? <StoryArtPreview eventKey={eventKey} /> : <PresetVnPreview />}
    </div>;
}
