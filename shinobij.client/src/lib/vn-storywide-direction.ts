import type { CreatorEvent, VnActorPose, VnCinematicDirection } from "../types/vn";
import { storyLeadershipPortrait } from "../data/storywide-leadership-portraits.ts";

type VnPage = NonNullable<CreatorEvent["vnPages"]>[number];

export type StoryVillageKey = "stormveil" | "ashen" | "frostfang" | "moonshadow";
export type StorySceneFamily = "civic" | "intimate" | "threshold" | "sanctum";
export type StorySceneVariant = "standard" | "crisis" | "aftermath";

export const STORYWIDE_ENVIRONMENTS: Record<StoryVillageKey, Record<StorySceneFamily, string>> = {
    stormveil: {
        civic: "/scenes/story/cinematic/storywide/stormveil-civic.webp",
        intimate: "/scenes/story/cinematic/storywide/stormveil-intimate.webp",
        threshold: "/scenes/story/cinematic/storywide/stormveil-threshold.webp",
        sanctum: "/scenes/story/cinematic/storywide/stormveil-sanctum.webp",
    },
    ashen: {
        civic: "/scenes/story/cinematic/storywide/ashen-civic.webp",
        intimate: "/scenes/story/cinematic/storywide/ashen-intimate.webp",
        threshold: "/scenes/story/cinematic/storywide/ashen-threshold.webp",
        sanctum: "/scenes/story/cinematic/storywide/ashen-sanctum.webp",
    },
    frostfang: {
        civic: "/scenes/story/cinematic/storywide/frostfang-civic.webp",
        intimate: "/scenes/story/cinematic/storywide/frostfang-intimate.webp",
        threshold: "/scenes/story/cinematic/storywide/frostfang-threshold.webp",
        sanctum: "/scenes/story/cinematic/storywide/frostfang-sanctum.webp",
    },
    moonshadow: {
        civic: "/scenes/story/cinematic/storywide/moonshadow-civic.webp",
        intimate: "/scenes/story/cinematic/storywide/moonshadow-intimate.webp",
        threshold: "/scenes/story/cinematic/storywide/moonshadow-threshold.webp",
        sanctum: "/scenes/story/cinematic/storywide/moonshadow-sanctum.webp",
    },
};

export const STORYWIDE_ENVIRONMENT_VARIANTS: Record<
    StoryVillageKey,
    Record<Exclude<StorySceneVariant, "standard">, string>
> = {
    stormveil: {
        crisis: "/scenes/story/cinematic/storywide/stormveil-blackout.webp",
        aftermath: "/scenes/story/cinematic/storywide/stormveil-aftermath.webp",
    },
    ashen: {
        crisis: "/scenes/story/cinematic/storywide/ashen-ashfall.webp",
        aftermath: "/scenes/story/cinematic/storywide/ashen-aftermath.webp",
    },
    frostfang: {
        crisis: "/scenes/story/cinematic/storywide/frostfang-whiteout.webp",
        aftermath: "/scenes/story/cinematic/storywide/frostfang-aftermath.webp",
    },
    moonshadow: {
        crisis: "/scenes/story/cinematic/storywide/moonshadow-blackout.webp",
        aftermath: "/scenes/story/cinematic/storywide/moonshadow-aftermath.webp",
    },
};

const STORMVEIL_CLIMAX = "/scenes/story/cinematic/storywide/stormveil-climax-blank-board.webp";
const ASHEN_CLIMAX = "/scenes/story/cinematic/storywide/ashen-climax-rootfire.webp";
const FROSTFANG_CLIMAX = "/scenes/story/cinematic/storywide/frostfang-climax-meter-zero.webp";
const MOONSHADOW_CLIMAX = "/scenes/story/cinematic/storywide/moonshadow-climax-black-glass.webp";

export const STORYWIDE_CLIMAX_ENVIRONMENTS: Record<StoryVillageKey, string> = {
    stormveil: STORMVEIL_CLIMAX,
    ashen: ASHEN_CLIMAX,
    frostfang: FROSTFANG_CLIMAX,
    moonshadow: MOONSHADOW_CLIMAX,
};

/**
 * Event-specific paintings for narrative VNs outside the four village chapter
 * families. Keeping these keyed by event id prevents a road, rift, tutorial, or
 * roaming side story from falling back to a generic biome or a low-resolution
 * legacy painting on later pages.
 */
export const SIDE_STORY_ENVIRONMENTS: Readonly<Record<string, string>> = {
    "story-road-alliance-drill": "/scenes/story/cinematic/side-stories/story-road-alliance-drill.webp",
    "story-road-black-bridge": "/scenes/story/cinematic/side-stories/story-road-black-bridge.webp",
    "story-road-border-smoke": "/scenes/story/cinematic/side-stories/story-road-border-smoke.webp",
    "story-road-emergency-powers": "/scenes/story/cinematic/side-stories/story-road-emergency-powers.webp",
    "story-road-fifth-anchor": "/scenes/story/cinematic/side-stories/story-road-fifth-anchor.webp",
    "story-road-four-seals-one-gate": "/scenes/story/cinematic/side-stories/story-road-four-seals-one-gate.webp",
    "story-road-last-road": "/scenes/story/cinematic/side-stories/story-road-last-road.webp",
    "story-road-legacy-without-a-name": "/scenes/story/cinematic/side-stories/story-road-legacy-without-a-name.webp",
    "story-road-rival-who-keeps-losing": "/scenes/story/cinematic/side-stories/story-road-rival-who-keeps-losing.webp",
    "story-road-seat-of-scars": "/scenes/story/cinematic/side-stories/story-road-seat-of-scars.webp",
    "story-road-second-teacher": "/scenes/story/cinematic/side-stories/story-road-second-teacher.webp",
    "story-road-shrine-of-two-flags": "/scenes/story/cinematic/side-stories/story-road-shrine-of-two-flags.webp",
    "story-road-three-footprints": "/scenes/story/cinematic/side-stories/story-road-three-footprints.webp",
    "story-road-unsworn-ledger": "/scenes/story/cinematic/side-stories/story-road-unsworn-ledger.webp",
    "story-road-withheld-cache": "/scenes/story/cinematic/side-stories/story-road-withheld-cache.webp",
    "rift-descend-beast-warren": "/scenes/story/cinematic/side-stories/rift-descend-beast-warren.webp",
    "rift-descend-engine-echo": "/scenes/story/cinematic/side-stories/rift-descend-engine-echo.webp",
    "rift-descend-gate-heir": "/scenes/story/cinematic/side-stories/rift-descend-gate-heir.webp",
    "rift-descend-hollow-name": "/scenes/story/cinematic/side-stories/rift-descend-hollow-name.webp",
    "rift-descend-hollow-stalker": "/scenes/story/cinematic/side-stories/rift-descend-hollow-stalker.webp",
    "rift-descend-legacy-echo": "/scenes/story/cinematic/side-stories/rift-descend-legacy-echo.webp",
    "rift-descend-mirror-shard": "/scenes/story/cinematic/side-stories/rift-descend-mirror-shard.webp",
    "rift-giver-beast-warren": "/scenes/story/cinematic/side-stories/rift-giver-beast-warren.webp",
    "rift-giver-engine-echo": "/scenes/story/cinematic/side-stories/rift-giver-engine-echo.webp",
    "rift-giver-gate-heir": "/scenes/story/cinematic/side-stories/rift-giver-gate-heir.webp",
    "rift-giver-hollow-name": "/scenes/story/cinematic/side-stories/rift-giver-hollow-name.webp",
    "rift-giver-hollow-stalker": "/scenes/story/cinematic/side-stories/rift-giver-hollow-stalker.webp",
    "rift-giver-legacy-echo": "/scenes/story/cinematic/side-stories/rift-giver-legacy-echo.webp",
    "rift-giver-mirror-shard": "/scenes/story/cinematic/side-stories/rift-giver-mirror-shard.webp",
    "legacy-sage-offer": "/scenes/story/cinematic/side-stories/legacy-sage-offer.webp",
    "chronicle-scribe": "/scenes/story/cinematic/side-stories/chronicle-scribe.webp",
    "builtin-awakening-lv2": "/scenes/story/cinematic/side-stories/builtin-awakening-lv2.webp",
    "builtin-aura-sphere-lv9": "/scenes/story/cinematic/side-stories/builtin-aura-sphere-lv9.webp",
    "builtin-hidden-dungeon": "/scenes/story/cinematic/side-stories/builtin-hidden-dungeon.webp",
    // The five Elemental Relic Dungeons keep their craft-dungeon ids; each has its own gate painting.
    "craft-dungeon-forest": "/scenes/story/cinematic/side-stories/relic-wind-intro-v1.webp",
    "craft-dungeon-snow": "/scenes/story/cinematic/side-stories/relic-water-intro-v1.webp",
    "craft-dungeon-volcano": "/scenes/story/cinematic/side-stories/relic-fire-intro-v1.webp",
    "craft-dungeon-shadow": "/scenes/story/cinematic/side-stories/relic-lightning-intro-v1.webp",
    "craft-dungeon-central": "/scenes/story/cinematic/side-stories/relic-earth-intro-v1.webp",
    "sys-pet-encounter": "/scenes/story/cinematic/side-stories/sys-pet-encounter.webp",
    "sys-ancient-chest": "/scenes/story/cinematic/side-stories/sys-ancient-chest.webp",
};

export const STORYWIDE_ACTORS: Record<string, string> = {
    "mira volt": storyLeadershipPortrait("mira volt"),
    "kage raiko veyr": storyLeadershipPortrait("kage raiko veyr"),
    "raiko veyr": storyLeadershipPortrait("kage raiko veyr"),
    "elder vanta": storyLeadershipPortrait("elder vanta"),
    "ledger clerk": "/portraits/cinematic/storywide/ledger-clerk.webp",
    "tempest guard captain": storyLeadershipPortrait("tempest guard captain"),
    "joren pike": "/portraits/cinematic/storywide/joren-pike.webp",
    "rebel medic": "/portraits/cinematic/storywide/rebel-medic-plain-band-v2.webp",
    "toma reed": storyLeadershipPortrait("toma reed"),
    "registry duty clerk": storyLeadershipPortrait("registry duty clerk"),
    "elder mori": storyLeadershipPortrait("elder mori"),
    "kite harrow": "/portraits/cinematic/kite-harrow.webp",
    imera: "/portraits/cinematic/storywide/imera.webp",
    "sera reed": "/portraits/cinematic/storywide/sera-reed.webp",
    "first flame avatar": "/portraits/cinematic/storywide/first-flame-avatar.webp",
    "kage hoshina enju": storyLeadershipPortrait("kage hoshina enju"),
    "hoshina enju": storyLeadershipPortrait("kage hoshina enju"),
    "captain yura": storyLeadershipPortrait("captain yura"),
    "pale pack runner": "/portraits/cinematic/storywide/pale-pack-runner.webp",
    "frost seal echo": "/portraits/cinematic/storywide/frost-seal-echo.webp",
    "seal-keeper vess": storyLeadershipPortrait("seal-keeper vess"),
    "kage kael whitefang": storyLeadershipPortrait("kage kael whitefang"),
    "kael whitefang": storyLeadershipPortrait("kage kael whitefang"),
    "elder sova": storyLeadershipPortrait("elder sova"),
    nyx: storyLeadershipPortrait("nyx"),
    "hollow moon": "/portraits/cinematic/storywide/hollow-moon.webp",
    "veil adaza": "/portraits/cinematic/storywide/veil-adaza-clean-alpha-v1.webp",
    "shrine witness": "/portraits/cinematic/storywide/shrine-witness.webp",
    "veiled hand collector": "/portraits/cinematic/storywide/veiled-hand-collector.webp",
    "kage sable nocturne": storyLeadershipPortrait("kage sable nocturne"),
    "sable nocturne": storyLeadershipPortrait("kage sable nocturne"),
    "shade-master iro": storyLeadershipPortrait("shade master iro"),
    "shade master iro": storyLeadershipPortrait("shade master iro"),
    "adjutant denn": "/portraits/cinematic/side-stories/adjutant-denn.webp",
    "amra tull": "/portraits/cinematic/side-stories/amra-tull.webp",
    "anji vesk": "/portraits/cinematic/side-stories/anji-vesk.webp",
    "bellis crane": "/portraits/cinematic/side-stories/bellis-crane.webp",
    bracken: "/portraits/cinematic/side-stories/bracken.webp",
    "captain hela dray": "/portraits/cinematic/side-stories/captain-hela-dray.webp",
    "captain joss arne": "/portraits/cinematic/side-stories/captain-joss-arne.webp",
    "corvo latch": "/portraits/cinematic/side-stories/corvo-latch.webp",
    "deni cros": "/portraits/cinematic/side-stories/deni-cros.webp",
    "emissary corvane": "/portraits/cinematic/side-stories/emissary-corvane.webp",
    "foreman dray": "/portraits/cinematic/side-stories/foreman-dray.webp",
    "hob setter": "/portraits/cinematic/side-stories/hob-setter.webp",
    "instructor havek": "/portraits/cinematic/side-stories/instructor-havek.webp",
    meru: "/portraits/cinematic/side-stories/meru.webp",
    "oren slate": "/portraits/cinematic/side-stories/oren-slate.webp",
    "pell marrow": "/portraits/cinematic/side-stories/pell-marrow.webp",
    petra: "/portraits/cinematic/side-stories/petra.webp",
    "proctor hasse": "/portraits/cinematic/side-stories/proctor-hasse.webp",
    "registrar corin vell": "/portraits/cinematic/side-stories/registrar-corin-vell.webp",
    sefa: "/portraits/cinematic/side-stories/sefa.webp",
    serel: "/portraits/cinematic/side-stories/serel.webp",
    "sergeant aldis rime": "/portraits/cinematic/side-stories/sergeant-aldis-rime.webp",
    "sergeant brekka": "/portraits/cinematic/side-stories/sergeant-brekka.webp",
    "sergeant venn": "/portraits/cinematic/side-stories/sergeant-venn.webp",
    suma: "/portraits/cinematic/side-stories/suma.webp",
    umi: "/portraits/cinematic/side-stories/umi.webp",
    "undersecretary corvel": "/portraits/cinematic/side-stories/undersecretary-corvel.webp",
    verah: "/portraits/cinematic/side-stories/verah.webp",
    "wandering sage": "/portraits/cinematic/side-stories/wandering-sage.webp",
    "warden suvi rell": "/portraits/cinematic/side-stories/warden-suvi-rell.webp",
    "senna graveward": "/portraits/cinematic/side-stories/senna-graveward.webp",
    "scout vessa": "/portraits/cinematic/side-stories/scout-vessa-clean-alpha-v1.webp",
    "houndmaster bel": "/portraits/cinematic/side-stories/houndmaster-bel-clean-alpha-v1.webp",
    "recorder sann": "/portraits/cinematic/side-stories/recorder-sann.webp",
    "keeper oru": "/portraits/cinematic/side-stories/keeper-oru.webp",
    "broker nemo": "/portraits/cinematic/side-stories/broker-nemo.webp",
    "the unremembered": "/portraits/cinematic/side-stories/the-unremembered.webp",
    "hollow stalker": "/portraits/cinematic/side-stories/hollow-stalker.webp",
    "warren alpha": "/portraits/cinematic/side-stories/warren-alpha.webp",
    "engine-echo": "/portraits/cinematic/side-stories/engine-echo.webp",
    "the hollowed name": "/portraits/cinematic/side-stories/the-hollowed-name.webp",
    "mirror-shard warden": "/portraits/cinematic/side-stories/mirror-shard-warden.webp",
    "hollow gate heir": "/portraits/cinematic/side-stories/hollow-gate-heir.webp",
    "scribe ihara": "/portraits/cinematic/side-stories/scribe-ihara.webp",
    "village elder": "/portraits/cinematic/side-stories/village-elder.webp",
    "dungeon warden": "/portraits/cinematic/side-stories/dungeon-warden.webp",
    // The Elemental Relic Dungeon bosses (scripts/gen-elemental-dungeon-art.mjs).
    "cinder warden": "/portraits/cinematic/relic/cinder-warden.webp",
    "drowned warden": "/portraits/cinematic/relic/drowned-warden.webp",
    "howling warden": "/portraits/cinematic/relic/howling-warden.webp",
    "bedrock warden": "/portraits/cinematic/relic/bedrock-warden.webp",
    "thunder warden": "/portraits/cinematic/relic/thunder-warden.webp",
};

export type StoryCharacterGender = "woman" | "man" | "entity" | "unspecified";

/*
 * Canon ledger for visual direction. Keep aliases here as well as in the actor
 * map so a future portrait pass cannot infer a different character identity
 * from a title spelling or a masked/androgynous cutout.
 */
export const STORYWIDE_CHARACTER_GENDERS: Readonly<Record<string, StoryCharacterGender>> = {
    "mira volt": "woman",
    "kage raiko veyr": "man",
    "raiko veyr": "man",
    "elder vanta": "man",
    "ledger clerk": "man",
    "tempest guard captain": "man",
    "joren pike": "man",
    "rebel medic": "man",
    "toma reed": "man",
    "registry duty clerk": "woman",
    "elder mori": "man",
    "kite harrow": "woman",
    imera: "woman",
    "sera reed": "woman",
    "first flame avatar": "entity",
    "kage hoshina enju": "woman",
    "hoshina enju": "woman",
    "captain yura": "woman",
    "pale pack runner": "woman",
    "frost seal echo": "entity",
    "seal-keeper vess": "man",
    "kage kael whitefang": "man",
    "kael whitefang": "man",
    "elder sova": "woman",
    nyx: "woman",
    "hollow moon": "entity",
    "veil adaza": "woman",
    "shrine witness": "woman",
    "veiled hand collector": "unspecified",
    "kage sable nocturne": "woman",
    "sable nocturne": "woman",
    "shade-master iro": "man",
    "shade master iro": "man",
    "adjutant denn": "man",
    "amra tull": "woman",
    "anji vesk": "woman",
    "bellis crane": "man",
    bracken: "man",
    "captain hela dray": "woman",
    "captain joss arne": "man",
    "corvo latch": "man",
    "deni cros": "man",
    "emissary corvane": "man",
    "foreman dray": "man",
    "hob setter": "man",
    "instructor havek": "man",
    meru: "woman",
    "oren slate": "man",
    "pell marrow": "woman",
    petra: "woman",
    "proctor hasse": "man",
    "registrar corin vell": "man",
    sefa: "woman",
    serel: "woman",
    "sergeant aldis rime": "man",
    "sergeant brekka": "woman",
    "sergeant venn": "man",
    suma: "woman",
    umi: "woman",
    "undersecretary corvel": "man",
    verah: "woman",
    "wandering sage": "man",
    "warden suvi rell": "woman",
    "senna graveward": "woman",
    "scout vessa": "woman",
    "houndmaster bel": "woman",
    "recorder sann": "unspecified",
    "keeper oru": "unspecified",
    "broker nemo": "unspecified",
    "the unremembered": "entity",
    "hollow stalker": "entity",
    "warren alpha": "entity",
    "engine-echo": "entity",
    "the hollowed name": "entity",
    "mirror-shard warden": "entity",
    "hollow gate heir": "entity",
    "scribe ihara": "woman",
    "village elder": "unspecified",
    "dungeon warden": "unspecified",
    "cinder warden": "unspecified",
    "drowned warden": "unspecified",
    "howling warden": "unspecified",
    "bedrock warden": "unspecified",
    "thunder warden": "unspecified",
};

export const STORYWIDE_ACTOR_VARIANTS: Record<string, Partial<Record<VnActorPose, string>>> = {
    "instructor havek": {
        tense: "/portraits/cinematic/side-stories/instructor-havek-empty-hand-v1.webp",
    },
    "mira volt": {
        neutral: storyLeadershipPortrait("mira volt", "neutral"),
        tense: STORYWIDE_ACTORS["mira volt"],
        grieving: "/portraits/cinematic/storywide/mira-volt-grieving.webp",
    },
    "toma reed": {
        resolute: "/portraits/cinematic/storywide/toma-reed-resolute.webp",
    },
    "elder vanta": {
        solemn: "/portraits/cinematic/storywide/elder-vanta-solemn.webp",
    },
    "elder mori": {
        solemn: "/portraits/cinematic/storywide/elder-mori-solemn.webp",
    },
    "kage hoshina enju": {
        tense: "/portraits/cinematic/storywide/kage-hoshina-enju-tense-canon.webp",
    },
    "hoshina enju": {
        tense: "/portraits/cinematic/storywide/kage-hoshina-enju-tense-canon.webp",
    },
    "captain yura": {
        injured: "/portraits/cinematic/storywide/captain-yura-injured.webp",
        defiant: "/portraits/cinematic/storywide/captain-yura-defiant.webp",
        resolute: "/portraits/cinematic/storywide/captain-yura-wrist-bound-v1.webp",
    },
    "elder sova": {
        solemn: "/portraits/cinematic/storywide/elder-sova-solemn-canon.webp",
    },
    nyx: {
        neutral: storyLeadershipPortrait("nyx", "neutral"),
        tense: STORYWIDE_ACTORS.nyx,
        resolute: "/portraits/cinematic/storywide/nyx-resolute.webp",
    },
    "kage sable nocturne": {
        neutral: storyLeadershipPortrait("kage sable nocturne", "neutral"),
        tense: storyLeadershipPortrait("kage sable nocturne", "neutral"),
    },
    "sable nocturne": {
        neutral: storyLeadershipPortrait("kage sable nocturne", "neutral"),
        tense: storyLeadershipPortrait("kage sable nocturne", "neutral"),
    },
    "shade-master iro": {
        tense: "/portraits/cinematic/storywide/shade-master-iro-tense.webp",
        solemn: "/portraits/cinematic/storywide/shade-master-iro-solemn.webp",
    },
    "shade master iro": {
        tense: "/portraits/cinematic/storywide/shade-master-iro-tense.webp",
        solemn: "/portraits/cinematic/storywide/shade-master-iro-solemn.webp",
    },
};

/*
 * Hand-authored hero beats. Ordinary pages use a quiet, mostly static baseline;
 * these pages earn the camera move, impact, semantic cue, and expression swap.
 */
export const MAJOR_STORY_DIRECTIONS: Readonly<Record<string, VnCinematicDirection>> = {
    "stormveil:the kage in the square": { shot: "wide", focus: "left", backgroundMotion: "push", transition: "crossfade", tone: "warm", atmosphere: "rain", impact: "soft", cue: "reveal" },
    "stormveil:vanta reads the wax": { shot: "detail", focus: "left", backgroundMotion: "none", tone: "elegy", atmosphere: "rain", leftActorPose: "solemn", cue: "paper" },
    "stormveil:eleven pipes": { shot: "wide", focus: "center", backgroundMotion: "push", transition: "dip-black", tone: "hollow", atmosphere: "motes", impact: "soft", cue: "reveal" },
    "stormveil:the missing chalk line": { shot: "close", focus: "left", backgroundMotion: "none", tone: "elegy", atmosphere: "motes", cue: "reveal" },
    "stormveil:the rescued slates": { shot: "wide", focus: "center", backgroundMotion: "drift", tone: "elegy", atmosphere: "rain", leftActorPose: "grieving", cue: "paper" },
    "stormveil:the routing mark": { shot: "detail", focus: "center", backgroundMotion: "push", tone: "danger", atmosphere: "rain", cue: "omen" },
    "stormveil:fees waived": { shot: "wide", focus: "center", backgroundMotion: "push", transition: "dip-black", tone: "danger", atmosphere: "rain", titleCard: true, cue: "omen" },
    "stormveil:the surge valve": { shot: "wide", focus: "center", backgroundMotion: "push", transition: "whip", tone: "danger", atmosphere: "rain", impact: "heavy", cue: "battle" },
    "stormveil:the village climbs": { shot: "wide", focus: "center", backgroundMotion: "pan-right", transition: "dip-black", tone: "elegy", atmosphere: "rain", titleCard: true, cue: "title" },
    "stormveil:the man becoming weather": { shot: "close", focus: "left", backgroundMotion: "push", tone: "danger", atmosphere: "rain", leftActorPose: "tense", impact: "soft", cue: "reveal" },
    "stormveil:mira reads her mother's grievance": { shot: "close", focus: "left", backgroundMotion: "none", transition: "crossfade", tone: "elegy", atmosphere: "rain", leftActorPose: "grieving", cue: "reveal" },
    "stormveil:vanta opens the books": { shot: "medium", focus: "left", backgroundMotion: "drift", tone: "elegy", atmosphere: "rain", leftActorPose: "solemn", cue: "paper" },
    "stormveil:the blank board": { backgroundImage: STORMVEIL_CLIMAX, shot: "wide", focus: "center", backgroundMotion: "push", transition: "whiteout", tone: "danger", atmosphere: "rain", rightActorPose: "tense", impact: "heavy", cue: "battle" },

    "ashen:mori counts": { shot: "detail", focus: "left", backgroundMotion: "none", tone: "elegy", atmosphere: "motes", leftActorPose: "solemn", cue: "paper" },
    "ashen:aren reed": { shot: "close", focus: "left", backgroundMotion: "none", tone: "elegy", atmosphere: "motes", leftActorPose: "resolute", cue: "reveal" },
    "ashen:the second feeding": { shot: "wide", focus: "center", backgroundMotion: "push", transition: "dip-black", tone: "hollow", atmosphere: "embers", impact: "soft", cue: "omen" },
    "ashen:the question": { shot: "close", focus: "left", backgroundMotion: "none", tone: "elegy", atmosphere: "motes", leftActorPose: "tense", cue: "reveal" },
    "ashen:the manifest under the ash": { shot: "detail", focus: "center", backgroundMotion: "none", tone: "cold", atmosphere: "embers", cue: "paper" },
    "ashen:the bellows": { shot: "wide", focus: "center", backgroundMotion: "push", transition: "dip-black", tone: "danger", atmosphere: "embers", impact: "soft", cue: "omen" },
    "ashen:the detainment lists": { shot: "wide", focus: "left", backgroundMotion: "push", transition: "dip-black", tone: "danger", atmosphere: "embers", titleCard: true, cue: "omen" },
    "ashen:the detention rows": { shot: "wide", focus: "center", backgroundMotion: "push", transition: "whip", tone: "danger", atmosphere: "embers", impact: "heavy", cue: "battle" },
    "ashen:frost-fall": { shot: "wide", focus: "center", backgroundMotion: "push", transition: "dip-black", tone: "elegy", atmosphere: "embers", titleCard: true, cue: "title" },
    "ashen:the vessel": { shot: "close", focus: "left", backgroundMotion: "push", tone: "danger", atmosphere: "embers", leftActorPose: "tense", impact: "soft", cue: "reveal" },
    "ashen:this part is ours": { shot: "close", focus: "left", backgroundMotion: "none", tone: "warm", atmosphere: "motes", leftActorPose: "resolute", cue: "reveal" },
    "ashen:mori reads the pattern": { shot: "medium", focus: "left", backgroundMotion: "drift", tone: "elegy", atmosphere: "embers", leftActorPose: "solemn", cue: "paper" },
    "ashen:the shears on the anvil": { backgroundImage: ASHEN_CLIMAX, shot: "wide", focus: "center", backgroundMotion: "push", transition: "whiteout", tone: "danger", atmosphere: "embers", rightActorPose: "tense", impact: "heavy", cue: "battle" },

    "frostfang:the corrected man": { shot: "close", focus: "left", backgroundMotion: "push", tone: "cold", atmosphere: "snow", impact: "soft", cue: "reveal" },
    "frostfang:the deep script": { shot: "detail", focus: "center", backgroundMotion: "push", tone: "hollow", atmosphere: "snow", cue: "reveal" },
    "frostfang:the struck names": { backgroundImage: "/scenes/story/cinematic/storywide/frostfang-pale-pack-cavern-interior.webp", shot: "wide", focus: "right", backgroundMotion: "push", backgroundPosition: "50% 50%", transition: "dip-black", tone: "warm", atmosphere: "motes", actorEntrance: "fade", ambience: "interior", cue: "title" },
    "frostfang:yura's roster-mate": { backgroundImage: "/scenes/story/cinematic/storywide/frostfang-pale-pack-cavern-interior.webp", shot: "medium", focus: "right", backgroundMotion: "none", backgroundPosition: "48% 50%", transition: "crossfade", tone: "elegy", atmosphere: "motes", actorEntrance: "none", ambience: "interior", cue: "reveal" },
    "frostfang:returned to the count": { backgroundImage: "/scenes/story/cinematic/storywide/frostfang-pale-pack-cavern-mouth.webp", shot: "wide", focus: "center", backgroundMotion: "push", backgroundPosition: "50% 48%", transition: "dip-black", tone: "danger", atmosphere: "snow", ambience: "road", cue: "omen" },
    "frostfang:the captain's arithmetic": { backgroundImage: "/scenes/story/cinematic/storywide/frostfang-pale-pack-cavern-mouth.webp", shot: "close", focus: "right", backgroundMotion: "none", backgroundPosition: "47% 48%", transition: "crossfade", tone: "elegy", atmosphere: "snow", actorEntrance: "none", ambience: "road", cue: "reveal" },
    "frostfang:one bell": { backgroundImage: "/scenes/story/cinematic/storywide/frostfang-pale-pack-cavern-mouth.webp", shot: "wide", focus: "right", backgroundMotion: "push", backgroundPosition: "50% 48%", transition: "dip-black", tone: "danger", atmosphere: "snow", actorEntrance: "fade", impact: "soft", ambience: "road", cue: "decision" },
    "frostfang:the pen gets lighter": { shot: "close", focus: "left", backgroundMotion: "none", tone: "elegy", atmosphere: "motes", leftActorPose: "defiant", cue: "reveal" },
    "frostfang:the confiscated kits": { shot: "detail", focus: "left", backgroundMotion: "drift", tone: "elegy", atmosphere: "snow", cue: "paper" },
    "frostfang:her own name": { leftActorPose: "resolute" },
    "frostfang:the stair held by choice": { leftActorPose: "resolute" },
    "frostfang:self-injury, filed": { shot: "wide", focus: "center", backgroundMotion: "push", transition: "dip-black", tone: "danger", atmosphere: "snow", impact: "soft", cue: "omen" },
    "frostfang:the white silence": { shot: "wide", focus: "center", backgroundMotion: "push", transition: "dip-black", tone: "cold", atmosphere: "snow", titleCard: true, cue: "omen" },
    "frostfang:the alpha guard": { shot: "wide", focus: "center", backgroundMotion: "push", transition: "whip", tone: "danger", atmosphere: "snow", impact: "heavy", cue: "battle" },
    "frostfang:the open ledgers": { shot: "wide", focus: "center", backgroundMotion: "pan-left", transition: "dip-black", tone: "cold", atmosphere: "snow", titleCard: true, cue: "title" },
    "frostfang:the man fused to the door": { shot: "close", focus: "left", backgroundMotion: "push", tone: "danger", atmosphere: "snow", leftActorPose: "tense", impact: "soft", cue: "reveal" },
    "frostfang:she answers his roll": { shot: "close", focus: "left", backgroundMotion: "none", tone: "cold", atmosphere: "snow", leftActorPose: "resolute", cue: "reveal" },
    "frostfang:the litany, backwards": { shot: "medium", focus: "left", backgroundMotion: "drift", tone: "elegy", atmosphere: "snow", leftActorPose: "solemn", cue: "paper" },
    "frostfang:the meter at zero": { backgroundImage: FROSTFANG_CLIMAX, shot: "wide", focus: "center", backgroundMotion: "push", transition: "whiteout", tone: "danger", atmosphere: "snow", rightActorPose: "tense", impact: "heavy", cue: "battle" },

    "moonshadow:the kage's mercy": { shot: "close", focus: "left", backgroundMotion: "none", tone: "elegy", atmosphere: "motes", cue: "reveal" },
    "moonshadow:the prepaid buyer": { shot: "wide", focus: "center", backgroundMotion: "push", transition: "dip-black", tone: "hollow", atmosphere: "mist", cue: "omen" },
    "moonshadow:the counterparty": { shot: "wide", focus: "center", backgroundMotion: "push", transition: "dip-black", tone: "hollow", atmosphere: "mist", impact: "soft", cue: "reveal" },
    "moonshadow:the report she kept": { shot: "detail", focus: "left", backgroundMotion: "none", tone: "elegy", atmosphere: "motes", cue: "paper" },
    "moonshadow:the copied names": { shot: "detail", focus: "center", backgroundMotion: "drift", tone: "elegy", atmosphere: "mist", cue: "paper" },
    "moonshadow:naming it": { shot: "close", focus: "left", backgroundMotion: "none", tone: "elegy", atmosphere: "motes", leftActorPose: "resolute", cue: "reveal" },
    "moonshadow:the night of open files": { shot: "wide", focus: "center", backgroundMotion: "pan-right", transition: "dip-black", tone: "hollow", atmosphere: "mist", titleCard: true, cue: "omen" },
    "moonshadow:the veiled hand grandmaster": { shot: "wide", focus: "center", backgroundMotion: "push", transition: "whip", tone: "danger", atmosphere: "mist", impact: "heavy", cue: "battle" },
    "moonshadow:the black moon": { shot: "wide", focus: "center", backgroundMotion: "push", transition: "dip-black", tone: "hollow", atmosphere: "mist", titleCard: true, cue: "title" },
    "moonshadow:the woman and the tank": { shot: "close", focus: "left", backgroundMotion: "push", tone: "hollow", atmosphere: "mist", leftActorPose: "tense", impact: "soft", cue: "reveal" },
    "moonshadow:her own name": { shot: "close", focus: "left", backgroundMotion: "none", tone: "elegy", atmosphere: "motes", leftActorPose: "resolute", cue: "reveal" },
    "moonshadow:iro reads the manifest": { shot: "medium", focus: "left", backgroundMotion: "drift", tone: "elegy", atmosphere: "mist", leftActorPose: "solemn", cue: "paper" },
    "moonshadow:the glass and the notice": { backgroundImage: MOONSHADOW_CLIMAX, shot: "wide", focus: "center", backgroundMotion: "push", transition: "whiteout", tone: "danger", atmosphere: "mist", rightActorPose: "tense", impact: "heavy", cue: "battle" },
};

const FAMILY_KEYWORDS: Record<StorySceneFamily, readonly string[]> = {
    sanctum: [
        "altar", "buried", "cellar", "chamber", "cistern", "crypt", "engine", "glacier",
        "kiln", "mirror", "rootfire", "seal", "shrine", "underground", "vault",
    ],
    civic: [
        "archive", "council", "court", "desk", "hearing", "hall", "ledger", "office",
        "register", "registry", "roll", "tower",
    ],
    intimate: [
        "annex", "bedside", "clinic", "family", "home", "house", "infirmary", "kitchen",
        "library", "room", "sickbed", "workbench", "workshop",
    ],
    threshold: [
        "border", "bridge", "cliff", "coast", "dock", "gate", "market", "orchard", "pass",
        "path", "ridge", "road", "square", "steps", "street", "terrace", "trail", "yard",
    ],
};

const DEFAULT_FAMILY_CYCLE: readonly StorySceneFamily[] = ["civic", "intimate", "threshold", "sanctum"];

function normalizedStoryText(event: CreatorEvent, page: VnPage): string {
    return [
        event.id,
        event.name,
        event.village,
        event.vnTitle,
        event.vnScene,
        page.title,
        page.scene,
        page.speaker,
        ...page.dialogue,
        ...(page.lines?.map((line) => line.text) ?? []),
    ].filter(Boolean).join(" ").toLowerCase();
}

export function storyVillageKey(event: CreatorEvent, page?: VnPage): StoryVillageKey | null {
    const text = [
        event.id,
        event.name,
        event.village,
        event.vnTitle,
        event.vnScene,
        page?.title,
        page?.scene,
        page?.speaker,
    ].filter(Boolean).join(" ").toLowerCase();

    if (text.includes("stormveil") || text.includes("mira volt") || text.includes("raiko veyr") || text.includes("elder vanta")) return "stormveil";
    if (text.includes("ashen leaf") || text.includes("toma reed") || text.includes("hoshina enju") || text.includes("elder mori")) return "ashen";
    if (text.includes("frostfang") || text.includes("captain yura") || text.includes("kael whitefang") || text.includes("elder sova")) return "frostfang";
    if (text.includes("moonshadow") || text.includes("sable nocturne") || text.includes("shade-master iro") || /\bnyx\b/.test(text)) return "moonshadow";

    if (!event.id.startsWith("story-")) return null;
    if (event.biome === "forest") return "stormveil";
    if (event.biome === "volcano") return "ashen";
    if (event.biome === "snow") return "frostfang";
    if (event.biome === "shadow") return "moonshadow";
    return null;
}

export function resolveStorySceneFamily(event: CreatorEvent, page: VnPage, pageIndex: number): StorySceneFamily {
    const text = normalizedStoryText(event, page);
    for (const family of ["sanctum", "civic", "intimate", "threshold"] as const) {
        if (FAMILY_KEYWORDS[family].some((keyword) => text.includes(keyword))) return family;
    }
    return DEFAULT_FAMILY_CYCLE[Math.abs(pageIndex) % DEFAULT_FAMILY_CYCLE.length];
}

const AFTERMATH_PATTERNS = [
    /\baftermath\b/,
    /\bafter (?:the )?(?:attack|battle|blizzard|breach|fight|fire|siege|storm)\b/,
    /\b(?:rebuild|rebuilding|recovery|repair|ruins?|wreckage)\b/,
    /\b(?:battle|storm|siege) (?:is|was) over\b/,
] as const;

const CRISIS_PATTERNS = [
    /\b(?:alarm|ambush|ashfall|attack|battle|blackout|blizzard|breach|eruption|execution|fire|invasion|siege|storm|whiteout)\b/,
    /\bunder attack\b/,
    /\b(?:burning|collapsing|evacuate|evacuation)\b/,
] as const;

const INJURY_PATTERNS = [
    /\b(?:bandaged|bleeding|bloodied|bruised|hurt|injured|limping|scarred|wounded)\b/,
    /\b(?:broken|cracked) (?:arm|bone|rib|shoulder)\b/,
] as const;

const TENSION_PATTERNS = [
    ...CRISIS_PATTERNS,
    /\b(?:betrayal|danger|duel|enemy|executioner|fight|guardian|hostage|kill|threat|trial)\b/,
    /\bweapons? drawn\b/,
] as const;

export function resolveStorySceneVariant(event: CreatorEvent, page: VnPage): StorySceneVariant {
    const text = normalizedStoryText(event, page);
    if (AFTERMATH_PATTERNS.some((pattern) => pattern.test(text))) return "aftermath";
    if (CRISIS_PATTERNS.some((pattern) => pattern.test(text))) return "crisis";
    return "standard";
}

export function resolveStoryActorPose(event: CreatorEvent, page: VnPage, actorName?: string): VnActorPose {
    // Only stage directions establish physical condition. Dialogue may discuss
    // someone absent, an old injury, or an event that has not happened yet.
    const text = page.scene.toLowerCase();
    if (actorName) {
        const key = actorName.trim().toLowerCase();
        if (!key || key === "player" || key === "narrator") return "neutral";
        if (event.id === 'story-road-second-teacher' && page.title === 'The Mask in the Yard' && key === 'instructor havek') return 'tense';
        const names = [key, key.replace(/^(?:captain|elder|kage|seal-keeper|shade-master)\s+/, "")];
        const escaped = names.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
        const subject = `(?:${escaped})(?:'s)?(?:,|\\s)+(?:is |stands |sits |waits |remains )?`;
        if (new RegExp(`${subject}(?:wounded|injured|bandaged|bleeding|bloodied|bruised|limping)\\b`).test(text)) return "injured";
        if (new RegExp(`${subject}(?:tense|braced|weapons? drawn)\\b`).test(text)) return "tense";
        return "neutral";
    }
    if (INJURY_PATTERNS.some((pattern) => pattern.test(text))) return "injured";
    if (TENSION_PATTERNS.some((pattern) => pattern.test(text))) return "tense";
    return "neutral";
}

function villageDirection(
    village: StoryVillageKey,
    family: StorySceneFamily,
    variant: StorySceneVariant,
): VnCinematicDirection {
    const atmosphere = village === "ashen" ? "embers"
        : village === "frostfang" ? "snow"
            : village === "moonshadow" ? "mist"
                : "rain";
    const tone = village === "ashen" ? "warm"
        : village === "frostfang" ? "cold"
            : village === "moonshadow" ? "hollow"
                : "neutral";
    const ambience = family === "threshold" ? "village"
        : family === "sanctum" ? "hollow"
            : "interior";

    return {
        backgroundImage: variant === "standard"
            ? STORYWIDE_ENVIRONMENTS[village][family]
            : STORYWIDE_ENVIRONMENT_VARIANTS[village][variant],
        shot: family === "intimate" ? "medium" : family === "sanctum" ? "close" : "wide",
        focus: "speaker",
        // Motion is punctuation, not wallpaper. Ordinary dialogue holds still;
        // crises and aftermaths earn a restrained move.
        backgroundMotion: variant === "crisis" ? "push" : variant === "aftermath" ? "drift" : "none",
        backgroundPosition: "50% 50%",
        transition: variant === "crisis" ? "dip-black" : "crossfade",
        tone: variant === "crisis" || family === "sanctum"
            ? "danger"
            : variant === "aftermath"
                ? "elegy"
                : tone,
        atmosphere,
        actorEntrance: "none",
        impact: "none",
        ambience,
        cue: "none",
    };
}

/**
 * Automatic story direction is intentionally a baseline. The chapter's
 * authored opening and ending paintings stay intact; reusable village scene
 * families stage the intermediate pages. Admin-authored event/page/line
 * direction is merged after this and always wins.
 */
export function resolveStorywideDirection(
    event: CreatorEvent,
    page: VnPage,
    pageIndex: number,
): VnCinematicDirection | undefined {
    if (!isPremiumVnEvent(event.id)) return undefined;
    const pageCount = event.vnPages?.length ?? 1;
    const opening = pageIndex === 0;
    const ending = pageIndex === pageCount - 1;
    const sideStoryEnvironment = SIDE_STORY_ENVIRONMENTS[event.id];
    if (sideStoryEnvironment) {
        const riftLike = event.id.startsWith("rift-")
            || event.id.includes("dungeon")
            || event.id === "legacy-sage-offer";
        const atmosphere = riftLike ? "mist"
            : event.biome === "snow" ? "snow"
                : event.biome === "volcano" ? "embers"
                    : "motes";
        return {
            backgroundImage: sideStoryEnvironment,
            shot: opening ? "wide" : "medium",
            focus: "speaker",
            backgroundMotion: opening ? "push" : "none",
            backgroundPosition: "50% 50%",
            transition: opening || ending ? "dip-black" : "crossfade",
            tone: riftLike ? "hollow" : "neutral",
            atmosphere,
            actorEntrance: opening ? "fade" : "none",
            impact: "none",
            titleCard: opening,
            ambience: riftLike ? "hollow" : event.id.startsWith("story-road-") ? "road" : "interior",
            cue: opening ? "title" : ending ? "decision" : "none",
        };
    }
    const village = storyVillageKey(event, page);
    const major = village ? MAJOR_STORY_DIRECTIONS[`${village}:${page.title.trim().toLowerCase()}`] : undefined;

    if (opening || ending || !village) {
        const baseline: VnCinematicDirection = {
            shot: opening ? "wide" : "medium",
            focus: "speaker",
            backgroundMotion: opening ? "push" : "drift",
            transition: opening || ending ? "dip-black" : "crossfade",
            actorEntrance: opening ? "fade" : "none",
            titleCard: opening,
            ambience: opening ? "village" : "auto",
            cue: opening ? "title" : "none",
        };
        return major ? { ...baseline, ...major } : baseline;
    }

    const baseline = villageDirection(
        village,
        resolveStorySceneFamily(event, page, pageIndex),
        resolveStorySceneVariant(event, page),
    );
    return major ? { ...baseline, ...major } : baseline;
}

export function isPremiumVnEvent(eventId: string): boolean {
    return eventId.startsWith("story-")
        || Object.prototype.hasOwnProperty.call(SIDE_STORY_ENVIRONMENTS, eventId);
}

export function resolveStorywideActorImage(
    eventId: string,
    actorName: string,
    pose: VnActorPose = "neutral",
): string | undefined {
    // Aftermaths need the same identities as their rift introductions without
    // opting into premium sound cues or other presentation behavior.
    if (!isPremiumVnEvent(eventId) && !eventId.startsWith('rift-first-clear-')) return undefined;
    const key = actorName.trim().toLowerCase();
    const variants = STORYWIDE_ACTOR_VARIANTS[key];
    return variants?.[pose]
        ?? (pose === "injured" ? variants?.tense : undefined)
        ?? variants?.neutral
        ?? STORYWIDE_ACTORS[key];
}
