import { useState } from 'react';
import { JOURNEY_PARTY_SIZE, JOURNEY_ROADS, earnedJourneyLevel, fenBoutDue, fenWaitsText, type JourneyChoice, type JourneyProgress } from '../../../../shared/first-pact-journey';
import { journeyMemberXp, journeyTrainingLimit } from '../../../../shared/first-pact-experience';
import { JourneyExperienceBar } from './JourneyExperience';
import { ShrineImprints } from './JourneyInsignia';
import { journeyArea } from '../../../../shared/first-pact-journey-world';
import { WILD_SLOTS, meadowSlot } from '../../../../shared/first-pact-meadows';
import { HABITATS } from '../../../../shared/first-pact-wildlife';
import { PET_SCENIC_PORTRAITS } from '../../lib/pet-portrait-assets.generated';
import { FRONTIER_AREAS } from '../../../../shared/first-pact-frontier';
import { wildAreaBand, wildSlotLevel } from '../../../../shared/first-pact-wild-levels';
import { initialTextSpeed, nextTextSpeed, saveTextSpeed } from '../../lib/vn-typewriter';
import { currentDestination, encounterSite, openItinerary, type AtlasMark } from './journey-directions';
import { journeySpecies } from './journey-follower';
import { FIELD_ARTS, fieldArt, fieldNoteProgress } from '../../../../shared/first-pact-journey';
import type { FieldOptions } from './use-journey-options';
import { FieldRecords, type RecordProps } from './JourneyRecords';
import { JourneyAudio } from './JourneyCard';
import { useJourneySky } from './JourneySky';
import { wildTitle } from '../../../../shared/first-pact-sky';

export type MenuPage = 'companions' | 'camp' | 'bag' | 'shop' | 'guide' | 'atlas' | 'journal' | 'settings' | 'exit';
type Mark = (area?: string, site?: string) => void;
type Props = {
    journey: JourneyProgress;
    sealCount: number;
    choices: JourneyChoice[];
    marked?: AtlasMark;
    mark: Mark;
    open: (page: MenuPage) => void;
};

export function JourneyMenu({ journey: j, sealCount, choices, mark, marked, open, portrait, selected }: Props & {
    portrait: (choice: JourneyChoice | undefined) => string | undefined;
    selected?: MenuPage;
}) {
    const area = journeyArea(j.position.area)!;
    const district = JOURNEY_ROADS[area.district];
    const goal = currentDestination(j);
    const pin = marked?.area.id === goal.area && marked.site?.id === goal.site && !marked.animal;
    // Nothing to mark on the road underfoot. The guide lists its animals.
    const look = !goal.site && goal.area === area.id;
    const lead = choices.find(o => o.key === j.party[0]);
    const leadImage = portrait(lead);
    const member = lead && j.members.find(row => row.key === lead.key);
    const place = area.kind === 'home' || area.kind === 'bank' ? 'slipway-dawn'
        : district ? district.id + '-challenge' : 'avatar-challenge';
    const entries: { id: MenuPage; title: string; icon: string; note?: string }[] = [
        ...(j.party.length && !j.lobbyReturn ? [{ id: 'companions' as const, title: 'Party', icon: 'petHome', note: j.party.length + ' / ' + JOURNEY_PARTY_SIZE }] : []),
        { id: 'bag', title: 'Bag', icon: 'supply', note: sealCount + (sealCount === 1 ? ' seal' : ' seals') },
        { id: 'shop', title: 'Road shop', icon: 'shop' },
        ...(j.party.length && !j.lobbyReturn ? [{id:'camp' as const,title:'Camp',icon:'scroll',note:'Fish & craft'}] : []),
        { id: 'guide', title: 'Field guide', icon: 'petTamer' },
        { id: 'atlas', title: 'Atlas', icon: 'map' },
        { id: 'journal', title: 'Journal', icon: 'scroll' },
        { id: 'settings', title: 'Options', icon: 'upgrades' },
        { id: 'exit', title: 'Tower', icon: 'gate' },
    ];
    const active = entries.some(row => row.id === selected) ? selected : entries[0].id;
    return <><h2 className="pact-menu-title">Travel menu</h2>
    <section className="pact-menu" aria-label="Journey menu">
        <div className="pact-card">
            <header style={{ backgroundImage: 'linear-gradient(0deg, #16100ef0 0%, #17110b66 44%, transparent 88%), url("/scenes/story/first-pact-' + place + '-v1.webp")' }}>
                <span>{j.camp?.display??'First Pact'}</span><h2>{area.name}</h2>
            </header>
            {lead && <div className="pact-lead">
                {leadImage && <img src={leadImage} width="54" height="54" alt=""/>}
                <div><small>Lead companion</small><strong>{lead.name}</strong></div>
            </div>}
            {member && <div className="pact-quick-xp">
                <strong>Lv {member.level}</strong>
                <JourneyExperienceBar level={member.level} xp={journeyMemberXp(member)}
                    limit={journeyTrainingLimit(earnedJourneyLevel(j), !!j.finalists)}/>
            </div>}
            <ShrineImprints journey={j}/>
            <div className="pact-goal">
                <small>Next stop</small>
                <h3>{goal.title}</h3><p>{goal.action}</p>
                <button type="button" onClick={() => look ? open('guide') : pin ? mark() : mark(goal.area, goal.site)}>
                    {look ? 'Open field guide' : pin ? 'Clear route' : 'Show route'}
                </button>
            </div>
        </div>
        <nav aria-label="Field commands">{entries.map(row =>
            <button key={row.id} type="button" data-pact-start={row.id === active || undefined} onClick={() => open(row.id)}>
                <img src={'/ui/icon-96/' + row.icon + '.webp'} width="36" height="36" alt=""/>
                <strong>{row.title}</strong><small>{row.note}</small>
            </button>
        )}</nav>
    </section></>;
}

export function JourneyOptions({ options }: { options: FieldOptions }) {
    const [speed, setSpeed] = useState(initialTextSpeed);
    return <section className="pact-settings">
        <h2>Options</h2>
        <p>Saved on this device.</p>
        <div className="pact-preferences">
            {([
                ['running','Travel speed','Run','Walk'], ['wide','Camera','Wide','Close'],
                ['companion','Walking companion','Show','Hide'], ['trail','Path dots','Show','Hide'],
                ['hints','Control hints','Show','Hide'], ['sprites','Battle view','2D sprites','3D models'],
            ] as const).map(([id,name,on,off],i)=>
                <button key={id} type="button" aria-pressed={options[id]} onClick={()=>options.toggle(id)} data-pact-start={i===0||undefined}>
                    <span>{name}</span><strong>{options[id]?on:off}</strong>
                </button>)}
            <button type="button" onClick={() => { const next = nextTextSpeed(speed); setSpeed(next); saveTextSpeed(next); }}>
                <span>Text speed</span><strong>{{ normal: 'Normal', fast: 'Fast', instant: 'Instant' }[speed]}</strong>
            </button>
        </div>
        <JourneyAudio/>
        <h3>Controls</h3>
        <p>Tap to walk or talk. When someone is speaking, tap anywhere to read on. Slide across the pad to turn and lift to stop. Tap your companion for the party or the minimap for the atlas.</p>
        <table><thead><tr><th>Action</th><th>Keys</th><th>Controller</th></tr></thead>
            <tbody>{[
                ['Move / select','Arrows or WASD','Stick or D-pad'], ['Talk / confirm','Z or E','A'],
                ['Back / stop','X or Esc','B'],['Travel menu','M','Start'], ['Bag / Beast Seals','B','X'],
                ['Party','P','Y'], ['Change pace','Hold Shift','Hold LT'], ['Follow mark','R','RT'],
                ['Field guide','G','Menu'],['Journal','J','Menu'],
            ].map(([action,keys,pad])=><tr key={action}><th scope="row">{action}</th><td>{keys}</td><td>{pad}</td></tr>)}</tbody>
        </table>
    </section>;
}

export function JourneyGuide({ journey: j, choices, mark, marked, open, sealCount, ...ledger }: Props & RecordProps) {
    const area = journeyArea(j.position.area)!;
    const animals = (area.kind === 'road' || area.frontier) && j.wildVisit?.templates ? Array.from({ length: WILD_SLOTS }, (_, slot) =>
        meadowSlot(area.id, slot, j.wildVisit?.rareSlots, j.wildVisit?.templates)!) : [];
    const sky = useJourneySky(area.district);
    const available = animals.filter(pet => !j.wildVisit?.slots[pet.slot]);
    const band = animals.length ? wildAreaBand(area.id, j.wildVisit?.night) : undefined;
    // A great visitor takes his clearing, and tracks drawn before the final do not hold him.
    const far = available.find(pet => pet.slot === WILD_SLOTS - 1);
    const veteran = !!j.finalists && area.district < JOURNEY_ROADS.length && !!far && !/^(legendary|mythic)-/.test(far.template)
        && wildSlotLevel(area.id, far.slot, j.wildVisit)! >= 92;
    const sheltered = ['cave', 'ruin', 'mine'].includes(FRONTIER_AREAS.get(area.id)?.look ?? '');
    const road = JOURNEY_ROADS[Math.min(area.district, JOURNEY_ROADS.length - 1)];
    const nearby = road.id + '-road';
    const partners = JOURNEY_ROADS.filter(r => j.cleared.includes(r.id + '-habitat')).length;
    return <section className="pact-guide">
        <header className="pact-heading"><span>{area.name}</span><h2>Field guide</h2>
            <strong>{sealCount} Beast {sealCount === 1 ? 'Seal' : 'Seals'}</strong>
        </header>
        <p className="pact-guide-tip"><strong>{sky.night ? 'Night' : 'Day'} · {sky.name}</strong>
            {sky.night ? ' Night animals are out, and the clearings hold a new set.' + (sheltered ? '' : ' They run a little stronger than the day’s.')
                : ' Night animals stay in the caves until dark.'}
            {veteran && ' Since the tournament, an old veteran has settled in the far clearing.'}
            {sky.favors && ' ' + sky.favors + ' companions are easier to find in this weather.'}</p>
        <FieldRecords journey={j} choices={choices} mark={mark} {...ledger}/>
        <details className="pact-sightings">
            <summary>Field arts · {Object.keys(j.fieldFinds??{}).length} discoveries</summary>
            <p>Visit a field note and search with a traveling companion. No scroll or move slot is needed.</p>
            <p>Each discovery earns a quarter level of XP. Finish all five at one note for an extra quarter level for everyone traveling below the training limit.</p>
            <div className="pact-lines">
                {JOURNEY_ROADS.map(route => {
                    const id = route.id+'-road';
                    const note = fieldNoteProgress(j,id);
                    if (!note.found && id!==area.id && !openItinerary(j,id)) return null;
                    const pinned = marked?.area.id===id && marked.site?.id==='field-note';
                    return <button key={id} type="button" aria-pressed={pinned}
                        onClick={() => pinned ? mark() : mark(id,'field-note')}>
                        <span><strong>{route.road} · {note.found}/{note.total}</strong>
                            <small>{note.remaining.join(' · ') || 'Complete'}</small></span>
                        {pinned ? 'Unmark' : 'Mark note'}
                    </button>;
                })}
            </div>
            {Object.entries(FIELD_ARTS).map(([element,[name,action]])=>{
                const partner=choices.find(c=>!c.disabled&&j.party.includes(c.key)&&journeySpecies(c.species)?.element===element);
                return <p key={element}><strong>{element} · {name}</strong> — {action}. {partner?.name??'No partner in party'}</p>;
            })}
            {Object.entries(j.fieldFinds??{}).map(([id,find])=><p key={id}>
                <strong>{journeyArea(id.split('/')[0])?.name} · {find.name}</strong> {fieldArt(find.element)?.[2]}
            </p>)}
        </details>
        {animals.length > 0 ? <>
            <h3>Wild tracks · {available.length} left{band && ' · Lv ' + band.join('–')}</h3>
            <p>Choose a trail, then approach the animal at the clearing. Territorial animals may approach you.</p>
            <div className="pact-lines">
                {animals.map(pet => {
                    const visited = !!j.wildVisit?.slots[pet.slot];
                    const owned = choices.some(o => o.owned && o.species === pet.template);
                    const image = PET_SCENIC_PORTRAITS[pet.template];
                    const tracked = marked?.area.id === area.id && marked.animal?.slot === pet.slot;
                    return <button type="button" key={pet.slot} aria-pressed={tracked} disabled={visited}
                        onClick={() => tracked ? mark() : mark(area.id, 'tracks-' + pet.slot + '-' + pet.template)}>
                        <img src={image || '/ui/icon-96/petTamer.webp'} alt="" width="46" height="46"/>
                        <span><strong>{wildTitle(pet.name, pet.slot, j.wildVisit)}{pet.rarity === 'rare' && <em>Rare</em>}</strong>
                            <small>Lv {wildSlotLevel(area.id, pet.slot, j.wildVisit)} · {pet.terrain} · {pet.disposition}{owned && ' · Owned'}
                                {j.sightings?.[pet.template]?.bound ? ' · Bound' : ''}</small></span>
                        <b>{visited ? 'Visited' : tracked ? 'Clear' : 'Track'}</b>
                    </button>;
                })}
            </div>
        </> : <div className="pact-tracks">
            <h3>Find wild companions</h3>
            <p>Look for moving animals along the six roads. Your guide lists the tracks on the road you’re exploring.</p>
            {openItinerary(j, nearby) && <button type="button" onClick={() => mark(nearby)}>Mark {road.road}</button>}
        </div>}
        <p className="pact-guide-tip">Weaken HP and Resolve, then use a Beast Seal before the animal falls. A pact earns the same journey XP as a knockout. Wild searches reset at midnight UTC.</p>
        <button onClick={() => open('shop')} type="button">{sealCount ? 'Stock up on Beast Seals' : 'Get a Beast Seal'}</button>
        <details className="pact-sightings">
            <summary>Fen’s rope · {JOURNEY_ROADS.filter(r=>j.cleared.includes(r.id+'-spur-b')).length} / {JOURNEY_ROADS.length} knots</summary>
            <p>Fen ties a knot after each road where you beat him. Find him again at the Court.</p>
            <div className="pact-lines">{JOURNEY_ROADS.map((r,index)=>{
                const id=r.id+'-road', won=j.cleared.includes(r.id+'-spur-b');
                const fen=encounterSite(journeyArea(id),r.id+'-spur-b',j), due=fenBoutDue(j,r.id);
                const pinned=!!fen && marked?.area.id===id && marked.site?.id===fen.id;
                if(!won && id!==area.id && !openItinerary(j,id))return null;
                return <button type="button" key={id} disabled={!fen} aria-pressed={pinned}
                    onClick={()=>pinned?mark():mark(id,fen?.id)}>
                    <span><strong>{r.road}{!due && ' · '+r.handlers[2].site}</strong>
                        <small>{!fen?index?'Win against '+r.handlers[0].name+' first':'Earn the first seal':due?fenWaitsText(r.id):won?'Knot tied · Practice':r.handlers[2].lesson}</small></span>
                    {fen && <b>{pinned?'Clear':'Track'}</b>}
                </button>;
            })}</div>
        </details>
        <h3>Habitat partners · {partners} / {JOURNEY_ROADS.length}</h3>
        <p>Watch a local animal, then win a friendly bout in its habitat to invite it along.</p>
        <div className="pact-lines">{JOURNEY_ROADS.map(r => {
            const habitat = HABITATS[r.id];
            const home = journeyArea(habitat.area)!;
            const met = j.cleared.includes(r.id + '-habitat');
            const seen = j.wildlife?.[habitat.area];
            const accessible = openItinerary(j, habitat.area);
            const site = home.sites.find(s => s.kind === 'animal');
            return <button key={r.id} type="button" disabled={!accessible}
                onClick={() => mark(habitat.area, site?.id)}>
                <img src={accessible && PET_SCENIC_PORTRAITS[habitat.template] || '/ui/icon-96/logbook.webp'} alt="" width="44" height="44"/>
                <span><strong>{accessible ? habitat.partner : r.town}</strong>
                    <small>{accessible ? home.name : 'Continue your journey'}</small></span>
                <b>{met ? 'Joined' : !accessible ? 'Locked' : seen ? 'Spar' : 'Find'}</b>
            </button>;
        })}</div>
    </section>;
}
