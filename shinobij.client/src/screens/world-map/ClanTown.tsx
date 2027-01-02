import { useEffect, useRef, useState } from "react";
import type { Character } from "../../types/character";
import type { Screen } from "../../types/core";
import { ClanImageMark } from "../../components/Marks";
import { DayNightSky } from "../../components/DayNightSky";
import { SceneAmbience } from "../../components/SceneAmbience";
import { clanSlug, fetchClanData } from "../../lib/clan-api";
import { capturePlayerSession } from "../../authFetch";
import { coastCrestArt } from "../../lib/coast-faction-art";
import { COAST_FACTION_NAMES, type CoastFaction } from "../../../../shared/coast-factions";
import { FACILITY_PRESENTATION, type FacilityId } from "../../lib/facility-presentation";
import { VillageFacilityTile } from "../../components/VillageFacilityTile";
import { coastMessage, coastPost, type Landing } from "./coast-service";
import { changeTownPresence } from "./clan-town-presence";
import CoastLandingPlans from "./CoastLandingPlans";
import "./ClanTown.css";

type Town = NonNullable<Landing["landing"]> & { town: FacilityId[] };
type Status = { inTown: boolean; clan: string; landing: Town | null };
type Props = { character: Character; sector: number; leave: () => void; open: (screen: Screen) => void };
const positions = [
    [[24,54],[80,58]],
    [[17,50],[84,63],[53,45],[33,63],[68,51]],
    [[47,38],[73,57],[22,43],[15,65],[75,35],[52,68],[33,63],[88,70]],
];

// Entry and each facility visit use a fresh status. A town can close or
// change hands between those reads, even in the same sector.
function visitingTown(state: Status, clan: Character["clan"], sector: number): state is Status & { landing: Town } {
    const town = state.landing;
    return state.inTown === true && !!clan && typeof state.clan === "string" && !!state.clan.trim()
        && clanSlug(state.clan) === clanSlug(clan)
        && town?.sector === sector && town.status === "active"
        && Number.isInteger(town.tier) && town.tier > 0 && typeof town.name === "string" && !!town.name.trim()
        && Array.isArray(town.town) && town.town.some(id => typeof id === "string" && Object.hasOwn(FACILITY_PRESENTATION, id))
        && (town.works == null || (Array.isArray(town.works) && town.works.every(work =>
            work && typeof work.id === "string" && typeof work.name === "string" && typeof work.built === "boolean")));
}

export default function ClanTown({ character, sector, leave, open }: Props) {
    const [town, setTown] = useState<Town | null>(null);
    const [clan, setClan] = useState("");
    const [image, setImage] = useState("");
    /** The coast faction the clan flies (api/coast/_banner.ts), shown as its crest on the town standard. */
    const [faction, setFaction] = useState<CoastFaction | null>(null);
    const [error, setError] = useState("");
    const [attempt, retry] = useState(0);
    const [room, setRoom] = useState(false);
    const [busy, setBusy] = useState(false);
    const gate = useRef(false);
    const mounted = useRef(false);
    useEffect(() => {
        mounted.current = true;
        return () => { mounted.current = false; };
    }, []);
    useEffect(() => {
        if (room) return;
        let active = true;
        const current = capturePlayerSession();
        const visiting = () => active && current();
        async function arrive() {
            try {
                const entered = await changeTownPresence("town-enter");
                if (!visiting()) return;
                const state = await coastPost<Status>("landing", { action: "status" });
                if (!visiting()) return;
                if (entered.sector !== sector || !visitingTown(state, character.clan, sector)) {
                    setError("Your visit has ended. Return to the sector to enter again.");
                    return;
                }
                setClan(state.clan);
                setTown(state.landing);
                const record = await fetchClanData(state.clan);
                if (!visiting()) return;
                setImage(record?.image ?? "");
                // The banner the clan flies is server-owned; the faction record reads it for this player's clan.
                const faction = await fetch("/api/coast/faction", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ playerName: character.name, action: "state" }), signal: AbortSignal.timeout(12_000) })
                    .then(response => response.json()).catch(() => null) as { banner?: { banner?: unknown } } | null;
                const flown = faction?.banner?.banner;
                if (visiting()) setFaction(typeof flown === "string" && Object.hasOwn(COAST_FACTION_NAMES, flown) ? flown as CoastFaction : null);
            } catch (cause) { if (visiting()) setError(coastMessage(cause)); }
        }
        void arrive();
        return () => { active = false; };
    }, [sector, character.name, character.clan, attempt, room]);

    async function choose(id?: FacilityId | "interior") {
        if (gate.current) return;
        const current = capturePlayerSession();
        const visiting = () => mounted.current && current();
        gate.current = true;
        setBusy(true);
        setError("");
        try {
            if (!id) {
                await changeTownPresence("town-leave");
                if (visiting()) leave();
            } else {
                const state = await coastPost<Status>("landing", { action: "status" });
                if (!visiting()) return;
                if (visitingTown(state, character.clan, sector)) {
                    const landing = state.landing;
                    if (id === "interior") { setTown(landing); setRoom(true); return; }
                    if (landing.town.includes(id)) { open(FACILITY_PRESENTATION[id].screen); return; }
                }
                setTown(null);
                setError("This facility is closed. Return to the sector to enter again.");
            }
        } catch (cause) { if (visiting()) setError(coastMessage(cause)); }
        finally { gate.current = false; if (visiting()) setBusy(false); }
    }

    if (room && town) return <section className="card clan-town"><CoastLandingPlans player={character} tier={town.tier} avatar={character.avatarImage} leave={() => { setTown(null); setError(""); setRoom(false); }} /></section>;
    const mark = <ClanImageMark name={clan} image={image} />;
    return <section className="clan-town" aria-label="Clan town">
        {town && <><header className="stairs-header">{mark}<div><small>{clan} · Sector {sector}</small><h2>{town.name}</h2></div></header>
            <div className="clan-town-map">
                <div className="clan-town-paint" style={{ backgroundImage: "url(/coast-map/town/tier-" + town.tier + ".webp)" }}>
                    <DayNightSky className="amb-under" /><SceneAmbience className="amb-under" biome="forest" />
                    <span className="clan-town-standard" aria-hidden="true">{mark}
                        {faction && <img src={coastCrestArt(faction)} alt="" width={34} height={34} style={{ display: "block", width: "clamp(20px,3vw,34px)", height: "auto", marginTop: 3 }} />}</span>
                </div>
                <nav className="clan-town-tiles" aria-label="Town facilities">{town.town.map((id, index) => {
                    if (typeof id !== "string" || !Object.hasOwn(FACILITY_PRESENTATION, id)) return null;
                    return <VillageFacilityTile key={id} id={id} village={character.village} position={positions[town.tier - 1]?.[index]}
                        disabled={busy} enter={() => void choose(id)} />;
                })}</nav>
            </div>
            <div className="clan-town-works">{town.works?.filter(work => work.built).map(work => <figure key={work.id}>
                <img src={"/coast-map/landing/" + work.id + "-v1.webp"} alt="" /><figcaption>{work.name}</figcaption>
            </figure>)}</div></>}
        {error ? <p role="status">{error}</p> : !town && <p role="status">Entering the clan town…</p>}
        <footer>{town && <button type="button" disabled={busy} onClick={() => void choose("interior")}>Walk inside the hall</button>}
            {error && !town && <button type="button" disabled={busy} onClick={() => { setError(""); retry(n => n + 1); }}>Try again</button>}
            {(town || error) && <button type="button" disabled={busy} onClick={() => void choose()}>Walk out to sector {sector}</button>}
        </footer>
    </section>;
}
