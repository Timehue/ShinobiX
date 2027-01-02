/*
 * The Unmapped Coast: the second world, across the sea (level 75 or higher).
 *
 * WorldMap hands the screen to this module whenever the player stands in a
 * coast sector (ids 101 to 150). It draws two things: the coast's atlas, and
 * the sector the player is in, with its painted floor, its sites and its
 * trails. The map itself comes from the server (/api/coast/world), so nothing
 * of the coast is carried in the bundle.
 *
 * Walking uses the server's continuous-world cursor. The atlas and the boat use timed travel.
 */
import { lazy, Suspense, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Character, PlayerRecord } from "../../types/character";
import type { Pet } from "../../types/pet";
import { findSectorSpectatorBattle } from "../../lib/sector-spectate";
import type { Biome, Screen } from "../../types/core";
import { ModalDialogScrim } from "../../components/ModalDialogScrim";
import { QuestLinesPanel } from "../../components/QuestLinesPanel";
import { resolveOwnAvatar } from "../../lib/own-avatar";
import { getLocalSectorTile, setLocalSectorTile } from "../../lib/presence-store";
import { requestContinuousWorldWalk } from "../../lib/continuous-world-control";

import {
    coastTravel, finishQuestGather, loadCoastWorld, loadQuestLines, questLineAction, questRefusal, resumableQuestGather,
    type CoastSector, type CoastSite, type CoastWorld as CoastWorldData, type QuestLinesList,
} from "../../lib/quest-lines-api";
import { COAST_LANDING_SECTOR, HOME_HARBOR_SECTOR, coastRegionOf } from "../../../../shared/world-maps";
import { sectorName } from "../../../../shared/sector-geo";
import { setSectorTravelIntent, takeSectorTravelIntent } from "../../lib/sector-return";
import { COAST_HIDEOUT_SITES, coastFactionAtSite } from "../../../../shared/coast-factions";
import { EXPEDITION_AT } from "../../lib/coast-run-floor";
import { TIDE_RUN_SITES } from "../../../../shared/coast-tide-run";
import { HILLS } from "../../../../shared/coast-hill";
import { coastPropPieces, isCoastActivitySite } from "../../../../shared/coast-world-rules";
import { ContinuousWorldSector } from "../../components/ContinuousWorldSector";
import { visiblePoll } from "../../lib/poll";
import type { CoastJob } from "../../../../shared/coast-work";
import { CoastWatch } from "./CoastWatch";
import { CoastWorkRoutes } from "./CoastWorkRoutes";
import { CoastWorkDialog } from "./CoastWorkDialog";
import { WorldCrossing } from "../../lib/world-player-position";
import { openBuildingCounter } from "../../lib/sector-building-counter";
import { CoastWeather } from "./CoastWeather";
import { SectorHudFrame } from "../../components/SectorHudFrame";
import { CoastNearby } from "./CoastNearby";
import type { GameItem } from "../../types/combat";
import { FindPeople } from "../../components/FieldContacts";
import { NpcCast } from "../../components/NpcCast";
import { coastRole, receptionFor } from "./coast-duty";
import { CoastHarbor } from "./CoastHarbor";
import { CoastFigure, CoastPatrols } from "./CoastPatrols";
import { GameArtIcon } from "../../components/GameArtIcon";
import CoastExplore from "./CoastExplore";
import CoastWhistleDen, { CoastDenBeast } from "./CoastWhistleDen";
import { useWhistleDen } from "./coast-whistle-den";
import { CoastClanPanel } from "./CoastClan";
import { CoastRematch } from "./CoastRematch";
import { useCoastGround } from "./coast-service";
import { CoastFieldBoundary } from "./CoastFieldBoundary";
import { CoastPlotArt } from "./CoastPlotArt";
import { atlasPlate, plotPaint } from "./coast-plot";
import { coastAtlasGoals } from "./coast-atlas-goals";
import "./CoastWorld.css";


import { coastDoorSign, coastPosts } from "./coast-posts";
import { coastPatrolMask, footprintStyle } from "./coast-grid";
import { coastFigureMarker } from "../../lib/npc-quest-marker";

const ResourceWorld = lazy(() => import("../../components/ResourceWorld").then(module => ({ default: module.ResourceWorld })));
const WildPetBinding = lazy(() => import("../../components/WildPetBinding").then(module => ({ default: module.WildPetBinding })));
const SectorBuildings = lazy(() => import("../../components/SectorBuildings").then(module => ({ default: module.SectorBuildings })));
const StairHouses = lazy(() => import("./StairHouses"));
const CoastScout = lazy(() => import("./CoastScout"));
const CoastInterior = lazy(() => import("./CoastInterior"));
const CoastLandingPlans = lazy(() => import("./CoastLandingPlans"));
const CoastExpedition = lazy(() => import("./CoastExpedition"));
const CoastTideRun = lazy(() => import("../../components/CoastTideRun"));
const CoastHill = lazy(() => import("../../components/CoastHill"));
/** The hideouts, the Tide Run camp and slip, and the hills are painted sites of their own (Waves 2 and 4). */
const isHill = (siteId: string) => HILLS.some(hill => hill.id === siteId);
const brokerAt = (siteId: string) => coastFactionAtSite(siteId);
const isTideSite = (siteId: string) => TIDE_RUN_SITES[siteId] !== undefined;
/** Where Tide Run fights happen: the camp, the slip, and the hideouts a raided chest is carried to. */
const tideRunSectorAt = (siteId: string): number | undefined => TIDE_RUN_SITES[siteId] ?? (Object.values(COAST_HIDEOUT_SITES).includes(siteId) ? Number(siteId.split("-").pop()) : undefined);
const CoastBroker = lazy(() => import("./CoastBroker"));

const entering = <p role="status">Entering…</p>;

export type CoastWorldProps = Readonly<{
    character: Character;
    /** The coast sector the player stands in. */
    sector: number;
    setCurrentSector: (sector: number) => void;
    setCurrentBiome: (biome: Biome) => void;
    setScreen: (screen: Screen) => void;
    onVersionedCharacter: (character: Character, version: unknown) => boolean;
    setTravelingUntil: (until: number) => void;
    setPendingTravel: (travel: { destinationSector: number; arrivalAt: number } | null) => void;
    capturePvpCreateScope: (ownerName: string) => { isCurrent: () => boolean };
    creatorItems: GameItem[];
    sharedImages?: Record<string, string>;
    /** The home map's world attack and spectating (WorldMap passes all of its props through). */
    sectorAttackPlayer?: (opponent: PlayerRecord) => void | Promise<void>;
    setPvpBattleId?: (id: string) => void;
    setPvpRole?: (role: "p1" | "p2") => void;
    setPvpBattleContext?: (context: { spectatingFromSector: number }) => void;
}>;


const ART = "/coast-map/";
const TOOL = { harvesting: "harvest kama", mining: "pickaxe", fishing: "fishing kunai" } as const;
const WORK = { harvesting: "Harvest", mining: "Mine", fishing: "Fish", woodcutting: "Fell" } as const;
// A tree to fell shows the same Pine Timber bundle that marks one on the mainland.
const MARKER = { harvesting: ART + "markers/harvest-v1.webp", mining: ART + "markers/mine-v1.webp", fishing: ART + "markers/fish-v1.webp", woodcutting: "/items/gather-timber-v1.webp" } as const;

const pause = (ms: number) => new Promise<void>(resolve => { window.setTimeout(resolve, ms); });
const clock = () => Date.now();

/**
 * The player's tile, outside React state. Walking crosses a tile several times a
 * second; as CoastWorld state each crossing re-rendered the whole sector (every
 * figure, site, patrol and the HUD). Only the views that use the tile read it.
 */
type TileStore = { get: () => number; set: (tile: number) => void; subscribe: (listener: () => void) => () => void };
function tileStore(initial: number): TileStore {
    let tile = initial;
    const listeners = new Set<() => void>();
    return {
        get: () => tile,
        set: next => { if (next === tile) return; tile = next; listeners.forEach(listener => listener()); },
        subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    };
}
// Stable values for the sector view's props, so its peer layer is not handed a new one on every tile.
const NO_IMAGES: Record<string, string> = {};
type CoastStop = { sector: number; tile: number; arrive: () => void };
const NO_SLEEPERS: never[] = [];
/**
 * Renders its children with the current tile, and is the only thing that re-renders when it changes.
 * Plain state, not useSyncExternalStore: a store update renders on its own synchronous pass,
 * one more commit per tile than the walker's other updates, which this batches with.
 */
function AtTile({ tiles, children }: { tiles: TileStore; children: (tile: number) => ReactNode }) {
    const [tile, setTile] = useState(tiles.get);
    // `tiles` lives as long as CoastWorld, so the state's first value is the store's.
    useEffect(() => tiles.subscribe(() => setTile(tiles.get())), [tiles]);
    return children(tile);
}

export function CoastWorld({ character, sector, setCurrentSector, setCurrentBiome, setScreen, onVersionedCharacter, setTravelingUntil, setPendingTravel, sharedImages, creatorItems,
    capturePvpCreateScope, sectorAttackPlayer, setPvpBattleId, setPvpRole, setPvpBattleContext }: CoastWorldProps) {
    const [world, setWorld] = useState<CoastWorldData | null>(null);
    const [failed, setFailed] = useState(false);
    const [atlasOpen, setAtlasOpen] = useState(false);
    const [homeTrip, setHomeTrip] = useState<number | null>(null);
    const pendingStop = useRef<CoastStop | null>(null);
    const atlasFrame = useRef<HTMLDivElement>(null);
    const [tiles] = useState(() => tileStore(getLocalSectorTile()));
    const [siteId, setSiteId] = useState<string | null>(null);
    const [view, setView] = useState<"entry" | "room" | "plans" | "expedition" | "broker" | "tide" | "hill">("entry");
    /** An expedition fight is on screen: the sheet fills the window and is not closed from under it. */
    const [siteFight, setSiteFight] = useState(false);
    const [jobId, setJobId] = useState<string | null>(null);
    const [nodeId, setNodeId] = useState<string | null>(null);
    const [status, setStatus] = useState("");
    const [busy, setBusy] = useState<{ kind: "travel" | "gather"; label: string } | null>(null);
    const questRequest = useRef(0);
    const [quests, setQuests] = useState<QuestLinesList | null>(null);
    /** A Tracked Whistle's beast, met at its den: the encounter takes the whole screen, as on the main world map. */
    const [denBeast, setDenBeast] = useState<{ token: string; pet: Pet } | null>(null);
    const den = useWhistleDen(character, sector, (token, pet) => setDenBeast({ token, pet }));

    const [questKey, setQuestKey] = useState(0);
    const alive = useRef(true);
    const tripInFlight = useRef(false);
    useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        let current = true;
        void loadCoastWorld().then(next => {
            if (!current) return;
            setWorld(next);
            setFailed(!next);
            // A direction from Pets or the logbook starts with a real boat
            // crossing. Canceling here must not trigger a later mainland trip.
            if (next) setHomeTrip(takeSectorTravelIntent(character.name));
        });
        return () => { current = false; };
    }, [attempt, character.name]);
    const load = () => { setFailed(false); setAttempt(count => count + 1); };

    // Narrow screens pan a wider atlas. Start at the player pin without
    // resetting their pan when the quest or holdings data refreshes.
    useEffect(() => {
        const frame = atlasFrame.current;
        const point = world?.points.find(entry => entry.sector === sector);
        if (!atlasOpen || !world || !frame || !point) return;
        frame.scrollLeft = frame.scrollWidth * point.x / world.atlas.width - frame.clientWidth / 2;
    }, [atlasOpen, sector, world]);

    useEffect(() => {
        let active = true;
        const revision = questRequest.current;
        void loadQuestLines(character.name).then(next => {
            if (active && revision === questRequest.current && next) setQuests(next);
        });
        return () => { active = false; };
    }, [character.name, sector, questKey, atlasOpen]);

    const layout: CoastSector | undefined = world?.sectors[sector];
    const patrolMask = useMemo(() => layout && coastPatrolMask(layout.actorMask ?? layout.mask, layout.exits), [layout]);
    const site = layout?.sites.find(entry => entry.id === siteId) ?? null;
    const leader = quests?.coast.leaders?.find(person => person.sector === sector);
    const entryQuest = site?.requiresQuest ? quests?.lines.find(line => line.id === site.requiresQuest) : undefined;
    const entryLocked = !!site?.requiresQuest && entryQuest?.state !== "done";
    const questSite = site ? quests?.sites.find(entry => entry.id === site.id) : undefined;
    const resumeWork = site && resumableQuestGather(character, site.id);
    const refillAt = questSite?.remaining === 0 ? questSite.refillAt : 0;
    useEffect(() => {
        if (!refillAt) return;
        const timer = window.setTimeout(() => setQuestKey(key => key + 1), Math.max(0, refillAt - clock()) + 250);
        return () => window.clearTimeout(timer);
    }, [refillAt, site?.id]);
    const ground = useCoastGround(atlasOpen || layout?.contestable ? JSON.stringify([character.name, character.clan, sector, atlasOpen]) : "");
    const refreshGround = useEffectEvent(ground.reload);
    useEffect(() => {
        if (layout?.contestable && !atlasOpen && !site) return visiblePoll(() => refreshGround(), 120_000);
    }, [sector, layout?.contestable, atlasOpen, site]);
    const areas = ground.lands.data?.sectors;
    const area = areas?.find(row => row.sector === sector);
    const plot = plotPaint(sector, ground.base.data);
    const isPlot = (id: string) => id.endsWith("-plot-" + sector);
    const entryScene = site && ((isPlot(site.id) && plot.scene) || (site.scene && ART + site.scene));

    // Close a site's sheet as soon as authority moves to another sector.
    const [placedIn, setPlacedIn] = useState<number | null>(null);
    if (layout && placedIn !== sector) {
        setPlacedIn(sector);
        setJobId(null);
        setNodeId(layout.resources?.find(node => node.id === character.resourceGathering?.active?.nodeId)?.id ?? null);
        setView("entry");
        setSiteId(null);
        setStatus("");
    }

    useEffect(() => {
        if (!layout) return;
        setCurrentBiome(layout.biome as Biome);
    }, [layout, sector, setCurrentBiome]);

    function enterTown() {
        if (busy) return;
        setScreen("clanTown");
    }

    function leaveSite() {
        if (site?.duty) setQuestKey(key => key + 1);
        setSiteId(null);
        setView("entry");
    }

    function visit(target: CoastSite) {
        if (busy) return;
        if (!requestContinuousWorldWalk(sector, target.approach, () => setSiteId(target.id))) {
            setStatus("Connecting to the coast. Try again in a moment.");
        }
    }

    /** A timed crossing: the boat, or a pin on the atlas. The server mints the wait. */
    async function travel(destination: number, label: string, continueTo?: number | CoastStop) {
        if (busy || tripInFlight.current) return;
        const scope = capturePvpCreateScope(character.name);
        if (!scope.isCurrent()) return;
        tripInFlight.current = true;
        setBusy({ kind: "travel", label });
        setStatus("");
        try {
            const reply = await coastTravel({ destinationSector: destination });
            if (!scope.isCurrent()) return;
            if (!reply.ok) { if (alive.current) setStatus(reply.error); return; }
            const arrivalAt = clock() + reply.travelMs;
            if (reply.travelMs > 0) {
                setPendingTravel({ destinationSector: destination, arrivalAt });
                setTravelingUntil(arrivalAt);
                await pause(reply.travelMs);
            }
            // The trip survives closing this screen, but belongs to the session
            // that boarded. A later sign-in must keep its own position and timer.
            if (!scope.isCurrent()) return;
            if (reply.arrivalTile !== undefined) setLocalSectorTile(reply.arrivalTile);
            setPendingTravel(null);
            setTravelingUntil(0);
            if (alive.current && continueTo) {
                if (typeof continueTo === "number") setSectorTravelIntent(character.name, continueTo);
                else pendingStop.current = continueTo;
            }
            setCurrentSector(destination);
            if (alive.current) setAtlasOpen(false);
        } finally {
            tripInFlight.current = false;
            if (alive.current) setBusy(null);
        }
    }

    async function gather(target: CoastSite) {
        if (busy || !target.gather) return;
        setBusy({ kind: "gather", label: WORK[target.gather] });
        setStatus("");
        const scope = capturePvpCreateScope(character.name);
        const done = await finishQuestGather(character, target.id, onVersionedCharacter, pause, scope.isCurrent);
        if (!alive.current) return;
        setBusy(null);
        if (!scope.isCurrent()) return;
        const receipt = done.receipt;
        setStatus(!done.ok ? done.error ?? ""
            : receipt?.outcome === "success" ? `The work paid off. You have ${(receipt.count ?? 1) > 1 ? receipt.count : "one"} more.${receipt.toolBroke ? " Your tool broke on the last stroke." : ""}`
            : `Nothing came of that attempt.${receipt?.toolBroke ? " Your tool broke." : ""}`);
        setQuestKey(key => key + 1);
    }

    /** The clues a quest step asks for inside this site, each examined on the server, which keeps what was found. */
    function siteClues(target: CoastSite) {
        const line = quests?.lines.find(entry => entry.state === "active" && entry.stage?.clues?.length
            && entry.stage.place?.sector === sector && entry.stage.place.name === target.name);
        const stage = line?.stage;
        if (!line || !stage) return undefined;
        return stage.clues?.map(clue => ({ floor: clue.floor, station: clue.station, examine: async () => {
            const reply = await questLineAction(character.name, "examine", line.id, {
                clueKey: clue.key, expectedStage: stage.index, expectedAt: stage.at,
            });
            if (reply.character) onVersionedCharacter(reply.character, reply._saveVersion);
            if (alive.current && (reply.ok || reply.reason === "stage-changed")) setQuestKey(key => key + 1);
            const talk = Array.isArray(reply.talk) ? reply.talk as { speaker: string; text: string }[] : [];
            return { order: reply.reason === "clue-order", text: reply.ok ? talk.map(say => (say.speaker ? `${say.speaker}: ` : "") + say.text).join(" ") : questRefusal(reply) };
        } }));
    }

    const atlasGoals = atlasOpen ? coastAtlasGoals(quests) : null;
    const avatar = resolveOwnAvatar(character, sharedImages);
    const questPanel = (target?: CoastSite) => <QuestLinesPanel
        key={character.name + ":" + (target?.id ?? sector)} playerName={character.name} mode="sector" sector={sector}
        onVersionedCharacter={onVersionedCharacter} onLoaded={next => { questRequest.current++; setQuests(next); }}
        refreshKey={questKey} character={character} sharedImages={sharedImages} site={target} keeper={target && keeperOf(target)} />;
    // The keeper who works this site's counter, by name ("Orito"): the site's own hand-in is a report to them.
    const keeperOf = (target: CoastSite) => {
        const name = quests?.coast.figures?.find(figure => figure.site === target.id && figure.room && !figure.boss)?.label.split(",")[0];
        return name ? { name, site: target.name } : undefined;
    };
    // A one-room site names its room ("Enter the writing room") so it cannot be mistaken for the quest hand-in.
    const roomLabel = (target: CoastSite) => {
        const title = target.floors?.length === 1 ? target.floors[0].title : "";
        return title.startsWith(target.name + " ") ? "Enter the " + title.slice(target.name.length + 1) : "Enter " + target.name;
    };

    if (denBeast) {
        return <Suspense fallback={<p role="status">Preparing encounter…</p>}><WildPetBinding
            character={character}
            token={denBeast.token}
            pet={denBeast.pet}
            sharedImages={sharedImages ?? {}}
            onVersionedCharacter={onVersionedCharacter}
            onResolved={(outcome, destination) => {
                setStatus(outcome === "captured"
                    ? `${denBeast.pet.name} joined ${destination === "sanctuary" ? "your Sanctuary" : "your companions"}.`
                    : "The wild encounter has ended.");
                setDenBeast(null);
                den.reload();
            }}
        /></Suspense>;
    }
    if (!world || !layout || !patrolMask) {
        return (
            <section className="coast-world coast-world--waiting">
                <p role="status">{failed ? "The coast's charts could not be read." : "Reading the coast's charts…"}</p>
                {failed && <button type="button" onClick={load}>Try again</button>}
                <button type="button" onClick={() => setScreen("village")}>Return to your village</button>
            </section>
        );
    }

    const region = coastRegionOf(sector);
    const openRegion = quests?.coast.region ?? 0;
    const resources = layout.resources ?? [];
    const selectedNode = resources.find(node => node.id === (nodeId ?? character.resourceGathering?.active?.nodeId));
    const siteNode = resources.find(node => node.siteId === site?.id);
    function walkToWork(at: number, arrived: () => void) {
        // Let the sheet release its movement lock before assigning a destination.
        requestAnimationFrame(() => {
            if (alive.current && !requestContinuousWorldWalk(sector, at, arrived)) setStatus("Connecting to the coast. Try again in a moment.");
        });
    }
    function workNode(node: NonNullable<CoastSector["resources"]>[number]) {
        if (busy) return;
        leaveSite();
        walkToWork(node.approach, () => setNodeId(node.id));
    }
    const jobs = world.jobs ?? [];
    const progress = quests?.coastWork ?? {};
    const selectedJob = jobs.find(job => job.id === jobId);
    const localJobs = jobs.filter(job => job.steps[0].sector === sector);
    const workPoints = jobs.filter(job => job.steps[progress[job.id] ?? 0]?.sector === sector && (progress[job.id] ?? 0) > 0);
    const posts = coastPosts(sector, layout, quests?.coast, jobs, progress);
    const jobDone = (job: CoastJob) => (progress[job.id] ?? 0) >= job.steps.length;
    function meet(job: CoastJob, at: number) {
        setJobId(null);
        walkToWork(at, () => setJobId(job.id));
    }
    function openRack() {
        leaveSite();
        walkToWork(102, () => openBuildingCounter({ buildingId: "saltstair-net-rack" }));
    }
    const isOpen = (at: number) => !!world.sectors[at] && coastRegionOf(at) <= openRegion && !quests?.coast.sealed?.includes(at);
    const present = busy?.kind !== "travel";
    /** True where a quest can be taken or moved on: a whole sector for the atlas, or one site in the sector the player stands in. */
    const questHere = (at: number, siteId?: string) => !!quests?.coast.places?.some(place => place.sector === at && (!siteId || place.site === siteId));

    // A gather step's own site here (Wrack Strand's strand for the Cord): "Quest step here" opens that site,
    // whose quest button credits the step, not Sector Info, whose ordinary node would not.
    const questGatherSite = layout.sites.find(entry => quests?.sites.some(q => q.id === entry.id && q.sector === sector
        &&quests.lines.some(line => line.id === q.questId && line.state === "active" && line.stage?.kind === "gather")));
    const statusLine = <p className="coast-world-status" role="status">{busy ? `${busy.label}…` : status}</p>;
    const questMark = <GameArtIcon kind="scroll" size={28} className="coast-quest-mark" title="A quest has something for you here" />;
    const clanPanel = <CoastClanPanel ground={ground} key={sector} plot={site?.id === "saltstair-plot-108"}
        character={character} sector={sector} commit={onVersionedCharacter} enter={busy ? undefined : enterTown} />;
    const reception = receptionFor(character, quests?.lines ?? [], leader ? coastFactionAtSite(leader.site) : null);
    const boatAt = (s: { id: string; boat?: boolean }) => s.boat || (s.id === "brackwater-dock-116" && quests?.coast.docks?.some(dock => dock.sector === sector));
    const localBoat = layout.sites.find(boatAt);
    const port = quests?.coast.docks?.find(d => d.sector === 116 && region >= 2 && isOpen(d.sector))?.sector ?? COAST_LANDING_SECTOR;
    const mainland = homeTrip && sectorName(homeTrip) + " (" + homeTrip + ")";
    const boatArt = "/coast-map/boats/shuttered-boat-coast-v1.webp";
    const settlement = layout.sites.find(entry => entry.id === "saltstair-houses-105");
    if (settlement && site === settlement) return <Suspense fallback={entering}>
        <StairHouses site={site} character={character} creatorItems={creatorItems} avatar={avatar} leave={leaveSite}
            onVersionedCharacter={onVersionedCharacter} people={quests?.coast.people?.filter(person => person.sector === sector) ?? []} />
    </Suspense>;
    // Built once per CoastWorld render: a tile change re-renders the sector view, not these.
    const overlay = <>
        <CoastHarbor key={"tide-" + sector} sector={sector} landedCatch={progress["mend-the-mesh"] >= 3} />
        {!site && <CoastWatch key={"watch-" + sector} sector={sector} inspect={setStatus} />}
        {layout.exits.map(({ id, tile, direction, destinationSector, destinationTile }) => {
            const destination = world.sectors[destinationSector];
            const label = `Follow the ${direction} trail to ${destination?.name ?? destinationSector}`;
            const refusal = !quests ? "The coast charts are still loading. Try again in a moment."
                : isOpen(destinationSector) ? undefined
                    : quests.coast.sealed?.includes(destinationSector) ? "This route is sealed by a Coast story choice."
                        : "That region of the coast is not open to you yet.";
            return <button key={id} type="button" className="coast-site coast-trail" style={footprintStyle(tile % 12, Math.floor(tile / 12), 1)}
                title={refusal ? `${label}. ${refusal}` : label} aria-label={label} aria-description={refusal}
                disabled={!!busy || !destination}
                onClick={event => {
                    event.stopPropagation();
                    if (refusal) setStatus(refusal);
                    else if (!requestContinuousWorldWalk(destinationSector, destinationTile)) setStatus("Connecting to the coast. Try again in a moment.");
                }} />;
        })}
        {layout.sites.map(entry => {
            const [x, y, size] = entry.footprint;
            const { x: roofX, y: roofY } = coastDoorSign(layout, entry);
            return (
                <button key={entry.id} type="button" className="coast-site" data-site={entry.id} title={entry.name} aria-label={`${entry.verb}: ${entry.name}`}
                    style={footprintStyle(x, y, size)}
                    onClick={event => { event.stopPropagation(); void visit(entry); }}>
                    {!!entry.floors?.length &&
                        <span className="coast-door-label" style={{ left: `${(roofX - x) / size * 100}%`, top: `${(roofY - y) / size * 100}%` }}>{entry.name}</span>}
                    {isPlot(entry.id) && <CoastPlotArt paint={plot} area={area} />}
                    {entry.gather && !resources.some(node => node.siteId === entry.id) && <img src={MARKER[entry.gather ?? "fishing"]} alt="" draggable={false} />}
                    {/* The boat that sails home, moored where the player lands, so it reads as the thing to click. */}
                    {boatAt(entry) && <span className="coast-mooring" aria-hidden="true">
                        <img className="coast-site-boat" src={boatArt} alt="" draggable={false} />
                    </span>}
                    {questHere(sector, entry.id) && questMark}
                </button>
            );
        })}
        {quests && localJobs.map(job => {
            const done = jobDone(job);
            const post = posts.get(job.id);
            return post && <CoastFigure worker key={job.id} {...post} speakingTile={job.steps[0].tile}
                prop={{ kind: job.prop, done }} model={job.model} disabled={!!busy}
                label={job.worker + " · " + (done ? job.finished : job.working)} pick={() => meet(job, job.steps[0].tile)} />;
        })}
        {workPoints.map(job => {
            const point = job.steps[progress[job.id]];
            return <WorldCrossing.Consumer key={job.id}>{crossing =>
                <button type="button" inert={crossing} className="coast-site coast-work-point" title={point.action} aria-label={point.action}
                    style={footprintStyle(point.tile % 12, Math.floor(point.tile / 12), .65)} onClick={() => meet(job, point.tile)}>◇</button>
            }</WorldCrossing.Consumer>;
        })}
        {resources.map(node => <button key={node.id} className="coast-site" type="button"
            aria-label={node.name} style={footprintStyle(node.target % 12, Math.floor(node.target / 12), 1)}
            onClick={event => { event.stopPropagation(); workNode(node); }}><img src={MARKER[node.activity]} alt="" /></button>)}
        {sector === 101 && <Suspense fallback={null}><AtTile tiles={tiles}>{tile => <SectorBuildings character={character} sector={sector} tile={tile}
            commit={onVersionedCharacter} walk={requestContinuousWorldWalk} directRoadWalking={false} onAtlas={() => setAtlasOpen(true)} />}</AtTile></Suspense>}
        <CoastPatrols mask={patrolMask} key={"patrols-" + sector} sector={sector} disabled={!!busy} notify={setStatus} />
        <CoastDenBeast den={den} mask={patrolMask} disabled={!!busy} sharedImages={sharedImages} />
        {(quests?.coast.rematchSectors?.includes(sector) ?? quests?.coast.rematchSector === sector) && <CoastRematch key={JSON.stringify([character.name, character.clan, sector])} sector={sector} character={character}
            disabled={!!busy} commit={onVersionedCharacter} notify={setStatus} />}
        {/* The keepers at their counters, and the boss a quest has brought the player to: choosing one goes to its place. */}
        {quests?.coast.figures?.filter(figure => figure.sector === sector && posts.has(figure.label)).map(figure => (
            <CoastFigure duty={{ hostile: figure.boss }} marker={figure.boss || questHere(sector, figure.site) ? coastFigureMarker(figure) : undefined} key={figure.label} {...posts.get(figure.label)!} model={figure.model} prop={figure.site === "saltstair-dock-101" ? { kind: "net", done: false } : undefined} label={figure.site === "saltstair-dock-101" ? figure.label + " · Tending the net rack" : figure.label} disabled={!!busy}
                pick={() => { const place = layout.sites.find(entry => entry.id === figure.site); if (place) void visit(place); }} />
        ))}
        {leader && posts.has(leader.id) && <CoastFigure duty={{ ...reception, leader: true }} key={leader.id} model={leader.standing}
            {...posts.get(leader.id)!} label={leader.name + ", " + leader.title + " · " + leader.faction} disabled={!!busy}
            pick={() => { const post = layout.sites.find(entry => entry.id === leader.site); if (post) visit(post); }} />}
        {/* The people of the coast (api/quests/_coast-residents.ts). Choosing one shows the line the server picked for this player. */}
        {quests?.coast.people?.filter(person => !settlement && person.sector === sector && posts.has(person.label) && (sector !== 146 || ground.base.data?.landing?.sector === sector) && !localJobs.some(job => job.resident === person.label)).map(person => (
            <CoastFigure duty={{ ...(/^(coast-|bounty-hunter)/.test(person.model) ? reception : {}), job: coastRole(sector, person.model) }}
                prop={person.label === "A fisher on the rocks" && progress["mend-the-mesh"] >= 3 ? { kind: "net", done: true } : undefined} key={person.label} {...posts.get(person.label)!} model={person.model} label={person.label} disabled={!!busy}
                pick={() => setStatus(person.label + ": " + person.say)} />
        ))}
    </>;
    const goTo = (at: number, stop?: CoastStop) => {
        if (busy || !isOpen(at)) return;
        if (at !== sector) void travel(at, "Travelling to " + world.sectors[at].name, stop);
        else if (atlasOpen) {
            pendingStop.current = stop ?? null;
            setAtlasOpen(false);
        } else if (stop) walkToWork(stop.tile, stop.arrive);
    };
    const directions = (close?: () => void) => {
        // A hidden map has no walker. Keep the selected counter or work step
        // until the field returns, after a successful crossing if needed.
        const route = (at: number, tile: number, arrive: () => void) => () => {
            close?.();
            goTo(at, { sector: at, tile, arrive });
        };
        const counter = (id: string, at: number, name: string, title?: string) => {
            const place = world.sectors[at].sites.find(s => s.id === id);
            return { name, sector: at, topic: title ?? place?.name ?? "Quest contact",
                walk: place && route(at, place.approach, () => setSiteId(id)) };
        };
        return <FindPeople current={sector} travel={at => { close?.(); goTo(at); }} nameAt={at => world.sectors[at]?.name} errands={[
            ...(quests?.coast.figures ?? []).filter(p => isOpen(p.sector)).map(p => counter(p.site, p.sector, p.label.split(",")[0])),
            ...(quests?.coast.leaders ?? []).filter(p => isOpen(p.sector)).map(p => counter(p.site, p.sector, p.name + " · " + p.faction, p.title)),
            ...jobs.flatMap(job => {
                const index = progress[job.id] ?? 0;
                const point = job.steps[index];
                if (!point || !isOpen(point.sector)) return [];
                return [{ name: job.worker, sector: point.sector, topic: index ? point.action : job.title,
                    walk: route(point.sector, point.tile, () => setJobId(job.id)) }];
            }),
        ]} />;
    };
    const hud = (
        <SectorHudFrame sector={sector} present={present} biome={layout.biome as Biome} chatName={character.name}
            weather={layout.contestable && !areas ? (ground.lands.error ? "Weather unavailable" : "Reading weather…") :
                <CoastWeather sector={sector} biome={layout.biome} area={area} />}
            name={layout.name} region={world.regions[region - 1]} questHere={questHere(sector)}
            onQuestStep={questGatherSite && !busy ? () => visit(questGatherSite) : undefined}
            explore={<CoastWhistleDen den={den} disabled={!!busy}>
                <CoastExplore key={sector} character={character} sector={sector} commit={onVersionedCharacter} disabled={!!busy} />
            </CoastWhistleDen>}
            nearby={<CoastNearby sector={sector} name={character.name} village={character.village} images={sharedImages} present={present}
                attack={busy ? undefined : sectorAttackPlayer}
                spectate={!busy && setPvpBattleId && setPvpRole && setPvpBattleContext ? async (target, isCurrent) => {
                    const battleId = await findSectorSpectatorBattle(target.name, character.name);
                    if (!isCurrent()) throw new Error("This player is no longer available to spectate.");
                    setPvpBattleContext({ spectatingFromSector: sector });
                    setPvpBattleId(battleId); setPvpRole("p1"); setScreen("pvpBattle");
                } : undefined} />}
            context={<><button type="button" onClick={() => setAtlasOpen(true)}>Coast map</button>
                {mainland && <>
                    <button type="button" disabled={!!busy} onClick={() => localBoat ? visit(localBoat) : goTo(port)}>
                        {localBoat ? "Walk to the boat" : "Travel to " + world.sectors[port].name} for {mainland}
                    </button>
                    <button type="button" disabled={!!busy} onClick={() => setHomeTrip(null)}>Clear route</button>
                </>}
                {settlement && <button type="button" disabled={!!busy} onClick={() => void visit(settlement)}>Enter {settlement.name}</button>}
                {statusLine}</>}
            details={close => <div className="coast-side">
                {directions(close)}
                {layout.contestable && !site && clanPanel}
                {!site && questPanel()}
                <section>
                    <h3>Places</h3>
                    <div className="coast-list">
                        {sector === 101 && <button type="button" onClick={openRack}>Help the boatwright <span>Saltstair net rack</span></button>}
                        {quests && localJobs.map(job => <button type="button" key={job.id} onClick={() => meet(job, job.steps[0].tile)}>{job.worker}<span>{jobDone(job) ? job.finished : job.working}</span></button>)}
                        {workPoints.map(job => <button type="button" key={job.id} onClick={() => meet(job, job.steps[progress[job.id]].tile)}>{job.steps[progress[job.id]].action}</button>)}
                        {resources.map(node => <button key={node.id} type="button" disabled={!!busy} onClick={() => workNode(node)}>{WORK[node.activity]} <span>{node.name}</span></button>)}
                        {layout.sites.map(entry => <button key={entry.id} type="button" disabled={!!busy} onClick={() => visit(entry)}>{entry.verb} <span>{entry.name}</span></button>)}
                    </div>
                </section>
                <button type="button" onClick={() => setScreen("village")}>Return to your home village</button>
            </div>} />
    );
    const workRoutes = <CoastWorkRoutes world={world} quests={quests} sector={sector} inWhitecrown={region === 4} busy={!!busy} go={goTo} />;
    return (
        <NpcCast><div className={atlasOpen ? "coast-world" : "map-instance"} aria-busy={busy ? true : undefined}>
            {atlasOpen && <header className="coast-world-head"><h2>Coast map</h2>
                {directions()}
                <button type="button" onClick={() => setAtlasOpen(false)}>Sector</button></header>}
            {atlasOpen ? (
                <section className="coast-atlas" aria-label="Map of the Unmapped Coast">
                    {region === 4 && <><p>{world.twinWardTraining}</p>{workRoutes}</>}
                    {!!atlasGoals?.size && <div className="coast-atlas-goals">
                        <h3>Active quest destinations</h3>
                        <ul>{[...atlasGoals].map(([at, goals]) => goals.map(goal => <li key={at + ":" + goal.questId}>
                            <button type="button" disabled={!!busy || !isOpen(at)} onClick={() => goTo(at)}>Sector {at}{world.sectors[at] ? " · " + world.sectors[at].name : ""}</button> · {goal.text}
                        </li>))}</ul>
                    </div>}
                    <div className="coast-atlas-frame" ref={atlasFrame}><div className="coast-atlas-canvas">
                        <img src={ART + world.atlas.image} alt="" draggable={false} />
                        {/* The player's boat, in the water at the end of the Saltstair pier painted on the map. */}
                        {quests?.coast.boat && <img className="coast-atlas-boat" src={boatArt} alt="" draggable={false}
                            style={{ left: `${817 / world.atlas.width * 100}%`, top: `${752 / world.atlas.height * 100}%` }} />}
                        {world.points.map(point => {
                            const destination = world.sectors[point.sector];
                            const reachable = isOpen(point.sector);
                            const name = destination?.name ?? "Uncharted";
                            const label = point.sector === sector ? `You are here, ${name}` : reachable ? `Travel to ${name}` : `${name}, not open to you yet`;
                            const holding = areas?.find(row => row.sector === point.sector);
                            const goals = atlasGoals?.get(point.sector)?.map(goal => goal.text) ?? [];
                            const state = atlasPlate(point.sector === sector, !!quests?.coast.sealed?.includes(point.sector), reachable, holding);
                            return (
                                <button key={point.sector} type="button" disabled={!reachable || !!busy || point.sector === sector}
                                    className="coast-pin"
                                    style={{ left: `${point.x / world.atlas.width * 100}%`, top: `${point.y / world.atlas.height * 100}%` }}
                                    title={[`Sector ${point.sector}`, label, ...goals].join(" · ")}
                                    aria-description={[`Sector ${point.sector}`, state, holding?.holder?.clan, holding?.contest?.phase, ...goals].filter(Boolean).join(" · ")}
                                    aria-label={label}
                                    onClick={() => void travel(point.sector, `Travelling to ${name}`)}>
                                    <img src={ART + "markers/atlas-" + state + "-v1.webp"} alt="" /><span>{point.sector}</span>
                                    {questHere(point.sector) && questMark}
                                </button>
                            );
                        })}
                    </div></div>
                    {region !== 4 && workRoutes}
                    {statusLine}
                </section>
            ) : (
                <div className="instance-frame sector-instance-frame"><AtTile tiles={tiles}>{tile => <ContinuousWorldSector key={character.name} space={world.space} sector={sector} playerTile={tile}
                    foreground={layout.foreground && coastPropPieces(layout.foreground)}
                    contactMask={layout.mask} weather={area?.sky?.fixed ? area.sky.weather : undefined}
                    biome={layout.biome as Biome} playerName={character.name} playerAvatarImage={avatar || ""}
                    playerModel={character.playerModel} starterWorldModel={character.starterWorldModel} paused={!!site || !!busy || !!selectedNode || !!selectedJob}
                    inspectTile={at => { const place = layout.sites.find(entry => entry.approach === at); if (place) visit(place); }}
                    worldMovementBlocked={() => !!busy || !!site || !!selectedNode || !!selectedJob} sharedImages={sharedImages ?? NO_IMAGES} sleeperPeers={NO_SLEEPERS} showLivePeers
                    onWalkReady={() => {
                        const stop = pendingStop.current;
                        pendingStop.current = null;
                        if (stop?.sector === sector) walkToWork(stop.tile, stop.arrive);
                    }}
                    onWorldAuthority={(next, at) => {
                        setLocalSectorTile(at); tiles.set(at);
                        if (next !== sector) setCurrentSector(next);
                    }} overlayLayer={overlay}>{hud}</ContinuousWorldSector>}</AtTile>
                </div>
            )}

            {selectedJob && <AtTile tiles={tiles}>{tile => <CoastWorkDialog key={selectedJob.id} job={selectedJob} index={progress[selectedJob.id] ?? 0}
                speech={quests?.coast.people?.find(person => person.label === selectedJob.resident)?.say}
                character={character} sector={sector} tile={tile} close={() => setJobId(null)} walk={at => meet(selectedJob, at)}
                commit={onVersionedCharacter} update={next => {
                    // Work is permanent. A late reply cannot replace a newer job
                    // or rewind another worker's progress from an older snapshot.
                    questRequest.current++;
                    const id = selectedJob.id;
                    if (next !== undefined) setQuests(current => current && next > (current.coastWork?.[id] ?? 0)
                        ? { ...current, coastWork: { ...current.coastWork, [id]: next } } : current);
                    setQuestKey(key => key + 1);
                }} />}</AtTile>}
            {selectedNode && <Suspense fallback={entering}><AtTile tiles={tiles}>{tile => <ResourceWorld key={selectedNode.id} coastNode={selectedNode} onLeave={() => setNodeId(null)}
                character={character} sector={sector} tile={tile} commit={onVersionedCharacter} walk={requestContinuousWorldWalk} onContest={sectorAttackPlayer} />}</AtTile></Suspense>}
            {site && createPortal(
                <ModalDialogScrim label={site.name} onBackdrop={siteFight ? () => undefined : leaveSite} onEscape={siteFight ? () => undefined : leaveSite}>
                    <div className={siteFight ? "card coast-site-sheet is-fight" : "card coast-site-sheet"} onClick={event => event.stopPropagation()}>
                        {view === "room" && site.floors?.length && EXPEDITION_AT[site.id] ? <Suspense fallback={entering}>
                    <CoastScout key={character.name + site.id} player={character} avatar={avatar} floors={site.floors}
                        expedition={EXPEDITION_AT[site.id]} name={site.name} clues={siteClues(site)} leave={leaveSite}
                        prepare={() => setView("expedition")} />
                </Suspense> : view === "room" && site.floors?.length ? <Suspense fallback={entering}>
                            <CoastInterior player={character} commit={onVersionedCharacter} key={character.name + site.id} dutySite={site} floors={site.floors} avatar={avatar} leave={leaveSite}
                                keeper={quests?.coast.figures?.find(figure => figure.site === site.id && figure.room)} clues={siteClues(site)} />
                        </Suspense> : view === "plans" ? <Suspense fallback={<p role="status">Opening plans…</p>}>
                            <CoastLandingPlans player={character} avatar={avatar} leave={leaveSite} />
                        </Suspense> : view === "expedition" && EXPEDITION_AT[site.id] ? <Suspense fallback={<div className="coast-site-body"><p role="status">Asking the keeper…</p></div>}>
                            <CoastExpedition character={character} sharedImages={sharedImages} sectors={world.sectors} avatar={avatar} expedition={EXPEDITION_AT[site.id]} leave={() => setView("entry")} onFight={setSiteFight} />
                        </Suspense> : view === "tide" && tideRunSectorAt(site.id) !== undefined ? <div className="coast-site-body"><Suspense fallback={<p role="status">Reading the tide…</p>}>
                            <p className="coast-world-eyebrow">{site.name}</p>
                            <CoastTideRun playerName={character.name} level={character.level ?? 1} sector={tideRunSectorAt(site.id)} />
                            <button type="button" onClick={() => setView("entry")}>Back</button>
                        </Suspense></div> : view === "hill" && isHill(site.id) ? <div className="coast-site-body"><Suspense fallback={<p role="status">Looking over the hills…</p>}>
                            <p className="coast-world-eyebrow">{site.name}</p>
                            <CoastHill key={character.name} character={character} commit={onVersionedCharacter} />
                            <button type="button" onClick={() => setView("entry")}>Back</button>
                        </Suspense></div> : view === "broker" && brokerAt(site.id) ? <div className="coast-site-body"><Suspense fallback={<p role="status">Finding the broker…</p>}>
                            <CoastBroker character={character} faction={brokerAt(site.id)!} commit={onVersionedCharacter} sharedImages={sharedImages} leave={() => setView("entry")} />
                        </Suspense></div> : <>
                        {entryScene && <div className="coast-entry-art"><img className="coast-site-scene" src={entryScene} alt="" />
                            {isPlot(site.id) && <CoastPlotArt paint={{ ...plot, main: plot.scene ? undefined : plot.main }} area={area} />}</div>}
                        <div className="coast-site-body">
                            <p className="coast-world-eyebrow">{site.role}</p>
                            <h3>{site.name}</h3>
                            {leader?.site === site.id && <section className="coast-leader" aria-label={leader.faction + " leader"}>
                                <span className="coast-leader-face" data-post={leader.id}><img src={leader.portrait} alt={leader.name} /></span>
                                <div><strong>{leader.name}, {leader.title}</strong><small>{leader.faction}</small><p>“{leader.brief}”</p></div>
                            </section>}
                            <p>{site.description}</p>
                            {quests?.notebook?.[site.id]?.result && <p>{quests.notebook[site.id].result}</p>}
                            {site.workshop && <p><strong>{site.workshop.worker}</strong> · {site.workshop.title}</p>}
                            {entryLocked && <p>{entryQuest ? `Complete ${entryQuest.title} to enter.` : "The breach opens after the first Crossing War quest."}</p>}
                            {!!site.floors?.length && <button type="button" disabled={entryLocked} onClick={() => setView("room")}>{roomLabel(site)}</button>}
                            {isPlot(site.id) && clanPanel}
                            {site.id === "saltstair-plot-108" && <button type="button" onClick={() => setView("plans")}>View building plans</button>}
                            {EXPEDITION_AT[site.id] && <button type="button" disabled={entryLocked} onClick={() => setView("expedition")}>Set out on an expedition</button>}
                            {brokerAt(site.id) && <button type="button" onClick={() => setView("broker")}>Speak with the broker</button>}
                            {tideRunSectorAt(site.id) !== undefined && <button type="button" onClick={() => setView("tide")}>{isTideSite(site.id) ?"The Tide Run" : "The Tide Run: a raided chest"}</button>}
                            {isHill(site.id) && <button type="button" onClick={() => setView("hill")}>King of the Hill</button>}
                            {site.gather && (questSite ? (
                                <div className="coast-gather">
                                    <p>You hold {questSite.have}{questSite.kept ? "" : " of " + questSite.need}. You have {questSite.remaining} of 3 attempts here before it must rest. It takes a {TOOL[site.gather]} and skill level {questSite.level}.</p>
                                    {refillAt > 0 && <p className="hint">Attempts reset at <time dateTime={new Date(refillAt).toISOString()}>{new Date(refillAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</time> (your time).</p>}
                                    <button type="button" disabled={!!busy || (!resumeWork && questSite.remaining < 1)} onClick={() => void gather(site)}>
                                        {busy?.kind === "gather" ? "Working…" : resumeWork ? "Finish quest work"
                                            : site.id === "saltstair-harvest-102" ? "Harvest Wrack Cord" : WORK[site.gather] + " quest material"}
                                    </button>
                                </div>
                            ) : <p className="hint">Story materials become available when a quest sends you here.</p>)}
                            {siteNode && <button type="button" disabled={!!busy} onClick={() => workNode(siteNode)}>{WORK[siteNode.activity]} {siteNode.name}</button>}
                            {(!isCoastActivitySite(site.role) || questHere(sector, site.id)) && questPanel(site)}
                            {site.boat && <section><h4>The boatwright’s crew</h4><p>The crew needs binding fibre from Wrack Strand (102), ore from Splitstone Seam (103), and fish from Needle Shoal (104). The net mender at the shoal can use a second pair of hands.</p><button type="button" onClick={openRack}>Visit the net rack</button></section>}
                            {boatAt(site) && homeTrip && homeTrip !== HOME_HARBOR_SECTOR && <button type="button" disabled={!!busy}
                                onClick={() => { setSiteId(null); void travel(HOME_HARBOR_SECTOR, "Sailing home", homeTrip); }}>
                                Sail to the Western Piers and continue to {mainland}
                            </button>}
                            {boatAt(site) && <button type="button" disabled={!!busy} onClick={() => { setSiteId(null); void travel(HOME_HARBOR_SECTOR, "Sailing home"); }}><img className="coast-slip-boat" src={boatArt} alt="" />Sail home to the Western Piers</button>}
                            {statusLine}
                            <button type="button" onClick={leaveSite}>Leave</button>
                        </div></>}
                    </div>
                </ModalDialogScrim>,
                document.body,
            )}
        </div></NpcCast>
    );
}

export default function CoastMap(props: CoastWorldProps) {
    const field = <CoastWorld key={props.character.name} {...props} />;
    return props.character.clan ? <CoastFieldBoundary key={props.character.name + "/" + props.character.clan} resume={() => props.setScreen("clanTown")}>{field}</CoastFieldBoundary> : field;
}
