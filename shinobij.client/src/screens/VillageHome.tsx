import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BASE_RESIDENCE as base, HOME_UNIT, homeRate, homeRemaining, sameTarget, type HomeSkill, type HomeTarget } from "../../../shared/residence";
import type { BeginCharacterSync, Character, PlayerRecord, VersionedCharacterCommit } from "../types/character";
import type { ActiveJutsuTraining, Jutsu, SavedBloodline } from "../types/combat";
import { starterModel } from "../lib/player-model";
import { ResidenceCourt } from "../components/ResidenceCourt";
import { ResidenceChat } from "../components/ResidenceChat";
import { residencePreference } from "../lib/residence-preferences";
import { facilityThumb } from "../lib/facility-thumbs";
import { ResidenceJournal, ResidenceSpectate } from "../components/ResidenceRooms";
import { petCombatModel } from "../lib/pet-3d-models";
import { petPoseImage } from "../lib/pet-battle-anim";
import { residenceChoices, skillNames, stations, stationFor, timeText, type Station } from "../lib/residence-scenes";
import { useResidence } from "../lib/use-residence";
import { courtyardSound } from "../lib/residence-sound";
import "../styles/residence.css";

type Props = {
    fromFirstPact?: boolean;
    character: Character; syncing: BeginCharacterSync; commit: VersionedCharacterCommit; spectating: boolean; lesson: ActiveJutsuTraining | null;
    jutsus: Jutsu[]; bloodlines: SavedBloodline[]; images: Record<string,string>; roster: PlayerRecord[];
    leave: () => void; watch: (id: string) => void; practiceSlot: HTMLDivElement | null;
};
type Room = "Home" | "Chat" | "Spectate" | "Journal";
const rooms: Room[] = ["Home", "Chat", "Spectate", "Journal"];
const roomIcons = {
    Chat: "/ui/icon-96/clanChat.webp", Spectate: "/ui/icon-96/arena.webp", Journal: "/ui/icon-96/logbook.webp",
};
const skillIcons: Record<HomeSkill,string> = {
    jutsu: "scroll", pet: "petHome", hunter: "roleTracker",
    mining: "mining", harvesting: "harvesting", fishing: "fishing",
    vanguard: "vanguard", healer: "healer", petTamer: "petTamer",
};

export default function VillageHome({ character, syncing, commit, spectating, practiceSlot, lesson, jutsus, bloodlines, images, roster, leave, watch, fromFirstPact }: Props) {
    const { home, active, clock, train, stop, busy, message } = useResidence(character, syncing, commit);
    const choices = useMemo(() => residenceChoices(character, bloodlines, jutsus, lesson), [character, bloodlines, jutsus, lesson]);
    const [room, setRoom] = useState<Room>(spectating ? "Spectate" : "Home");
    const [selection, setSelection] = useState<HomeSkill | "all">();
    const [targetId, setId] = useState("");
    const [cinemaIntent, setCinema] = useState<HomeTarget>();
    const cinematic = !!active && !!cinemaIntent && sameTarget(active, cinemaIntent);
    const spectator = useRef(watch);
    useEffect(() => { spectator.current = watch; }, [watch]);
    const openFight = useMemo(() => (id: string) => spectator.current(id), []);
    useEffect(() => {
        if (!spectating && residencePreference("sound")) return courtyardSound(character.village === "Stormveil Village");
    }, [character.village, spectating]);
    useEffect(() => {
        if (!cinematic) return;
        const key = (e: KeyboardEvent) => { if (e.key === "Escape") setCinema(undefined); };
        window.addEventListener("keydown", key);
        return () => window.removeEventListener("keydown", key);
    }, [cinematic]);
    const live = active ? choices.find(c => sameTarget(c, active)) : undefined;
    // Keep the pet and jutsu empty states available before the first unlock.
    const available = (k: HomeSkill) => k === "pet" || k === "jutsu" || choices.some(c => c.skill === k);
    const requested = selection === "all" ? undefined : selection ?? active?.skill;
    const skill = requested && available(requested) ? requested : undefined;
    const options = choices.filter(c => c.skill === skill);
    const selected = options.find(c => c.id === (targetId || active?.id)) ?? options.find(c => !c.blocked) ?? options[0];
    const practicing = active && selected && sameTarget(active, selected);
    const station = skill ? stationFor(skill) : undefined;
    const stationSkills = station?.skills.filter(available) ?? [];
    const social = stations.find(s => s.social === room);
    const actionStation = active ? stationFor(active.skill) : social ?? station;
    const companion = base.roamingSlots > 0 ? character.pets.filter(p => !p.expedition && !p.training).find(p => p.id === (active?.skill === "pet" ? active.id : character.activePetId))
        ?? character.pets.find(p => !p.expedition && !p.training) : undefined;
    const row = active && home.rows.find(r => sameTarget(r, active));
    const elapsed = active ? Math.max(0, clock - active.cursor) : 0;
    const remaining = Math.max(0, homeRemaining(home) - elapsed);
    const next = active ? Math.max(0, Math.ceil((HOME_UNIT - (row?.fraction ?? 0)) / homeRate(active.hidden)) - elapsed) : 0;
    const rate = homeRate(active?.hidden ?? false) / 100;
    const finished = !remaining || home.earned >= base.xpLimit;
    const savedFraction = selected ? home.rows.find(r => sameTarget(r, selected))?.fraction ?? 0 : 0;
    const pendingUnits = active && selected && sameTarget(active, selected)
        ? Math.min(elapsed, homeRemaining(home)) * homeRate(active.hidden) : 0;
    const projected = Math.min(base.xpLimit - home.earned,
        Math.floor((remaining * homeRate(false) + savedFraction + pendingUnits) / HOME_UNIT));
    function choose(nextSkill: HomeSkill) {
        setRoom("Home");
        setSelection(nextSkill);
        setId("");
    }
    function enter(s: Station) {
        if (s.social) { setRoom(s.social); return; }
        const skills = s.skills.filter(available);
        if (skills.length) choose(skills.find(k => k === active?.skill) ?? skills[0]);
    }
    const status = <div className="rh-status">
        <div><small>{active && <i className="rh-dot" />}{active ? "Practicing" : "Today's practice"}</small>
            <strong>{active ? live?.label ?? skillNames[active.skill] : finished ? "Complete" : "At rest"}</strong></div>
        <div><small>Time left</small><strong>{timeText(remaining)}</strong></div>
        <div><small>Earned</small><strong>{home.earned} / {base.xpLimit} XP</strong></div>
        {active && <div><small>Next XP</small><strong>{next ? timeText(next) : "Saving…"}</strong></div>}
        {active && <button className="rh-stop" disabled={busy} onClick={stop}>{spectating ? 'Stop practice' : 'Stop'}</button>}
    </div>;
    function begin(target: HomeTarget) {
        setCinema(residencePreference("cinematic") ? target : undefined);
        train(target);
    }
    const showMenus = !spectating && !cinematic;
    return <>
        {spectating && active && practiceSlot && createPortal(status, practiceSlot)}
        <section className={"rh-home" + (cinematic ? " rh-cinema" : "")} aria-label="Village Home" hidden={spectating}>
            <div className="rh-view">
                {!spectating && <div className="rh-scene">
                    {showMenus && <header className="rh-title">
                        <button className="rh-back" onClick={leave} title="Leaving ends practice">‹ {fromFirstPact?'First Pact':'Village'}</button>
                        <h2><img src="/ui/ink/home-small.webp" alt="Home" /></h2>
                        <small>{character.village}</small>
                    </header>}
                    <ResidenceCourt equipped={character.playerModel} starter={starterModel(character.avatarImage || "", character.starterWorldModel)}
                        stations={stations.filter(s => s.social || s.skills.some(available))}
                        village={character.village} current={actionStation} preview={social ?? station} activity={live}
                        xpProgress={Math.max(0, 1 - next * homeRate(active?.hidden ?? false) / HOME_UNIT)}
                        select={enter} cinematic={cinematic} hour={new Date(clock).getHours()}
                        pet={companion ? petPoseImage(companion, images) : ""} model={companion && petCombatModel(companion)?.visualId} />
                    {cinematic ? <button className="rh-return" aria-label="Show menus" onClick={() => setCinema(undefined)} /> : status}
                </div>}
                <div className="rh-panel" hidden={!showMenus}>
                    {showMenus && <nav aria-label="Home rooms">{rooms.map(r =>
                        <button aria-pressed={room === r} key={r} onClick={() => setRoom(r)}>
                            <img width="28" height="28" src={r === "Home" ? facilityThumb(character.village, "village-home") : roomIcons[r]} alt="" />{r}
                        </button>)}</nav>}
                    {showMenus && message && <p role="status" className="rh-notice">{message}</p>}
                    <ResidenceChat open={showMenus && room === "Chat"} character={character} images={images} roster={roster} />
                    {showMenus && room === "Spectate" && <ResidenceSpectate name={character.name} watch={openFight} />}
                    {showMenus && room === "Journal" && <ResidenceJournal choices={choices} home={home} />}
                    {showMenus && room === "Home" && <div className="rh-practice" key={station?.name ?? "all"}>
                        <div className="rh-line">
                            {station ? <button className="rh-link" onClick={() => setSelection("all")}>‹ All activities</button>
                                : <h3>Choose a practice</h3>}
                            <span>{rate} XP/h</span>
                        </div>
                        {!station && <div className="rh-list">{(Object.keys(skillIcons) as HomeSkill[]).filter(available).map(k =>
                            <button key={k} onClick={() => choose(k)} title={stationFor(k).name}
                                className={k === character.profession ? "rh-profession" : undefined}
                                aria-current={active?.skill === k ? "true" : undefined}>
                                <img src={`/ui/icon-96/${skillIcons[k]}.webp`} alt="" width="42" height="42" />
                                <strong>{skillNames[k]}</strong>
                            </button>)}</div>}
                        {station && skill && <>
                            <div className="rh-focus">
                                <img width="54" height="54" src={`/ui/icon-96/${skillIcons[skill]}.webp`} alt="" />
                                <div><small>{station.name}</small><h3>{skillNames[skill]}</h3></div>
                            </div>
                            {stationSkills.length > 1 && <div className="rh-switch">{stationSkills.map(k =>
                                <button key={k} aria-pressed={k === skill} onClick={() => choose(k)}>{skillNames[k]}</button>)}</div>}
                            {(skill === "pet" || skill === "jutsu") && options.length > 0 && <label className="rh-select">
                                {skill === "pet" ? "Companion" : "Learned jutsu"}
                                <select value={selected?.id} onChange={e => setId(e.target.value)}>
                                    {options.map(o => <option key={o.id} value={o.id}>{o.label} · Lv. {o.level}{o.blocked ? " · " + o.blocked : ""}</option>)}
                                </select></label>}
                            {!selected && <p>{skill === "pet" ? "Add a companion to your squad to train." : "Learn an available jutsu in the training hall first."}</p>}
                            {selected && <>
                                <div className="rh-progress">
                                    <div className="rh-line">
                                        <strong>{skill === "hunter" ? "Field guide" : skill === "pet" || skill === "jutsu" ? selected.label : "Level progress"}</strong>
                                        <span>Lv. {selected.level}</span>
                                    </div>
                                    {selected.needed > 0 && Number.isFinite(selected.needed) && <>
                                        <progress max={selected.needed} value={selected.xp} aria-label="Level progress" />
                                        <small>{selected.xp.toLocaleString()} / {selected.needed.toLocaleString()} XP</small>
                                    </>}
                                </div>
                                {skill === "hunter" && <p>Field guide XP unlocks illustrations and trophies. Hunter ranks require materials.</p>}
                                {selected.blocked ? <p>{selected.blocked}</p> : <div className="rh-action">
                                    {practicing ? <strong><i className="rh-dot" />Practicing</strong>
                                        : <button className="rh-primary" disabled={busy || finished}
                                            onClick={() => begin({ skill: selected.skill, id: selected.id })}>
                                            {busy ? "Saving…" : finished ? "Daily limit reached" : active ? "Switch practice" : "Start practice"}
                                        </button>}
                                    {!finished && <small>Up to {projected} more XP today with Home visible.</small>}
                                </div>}
                            </>}
                        </>}
                        <div className="rh-help">
                            <p>Chat and spectate while you train. Leaving Home ends practice.</p>
                            <details><summary>{base.minutes / 60} hours daily · {homeRate(true) / 100} XP/h in the background</summary>
                                <p>Keep Home open when you lock your phone. Return to this tab to collect XP. Both rates use the same daily time, which resets at midnight UTC.</p>
                            </details>
                        </div>
                    </div>}
                </div>
            </div>
        </section>
    </>;
}
