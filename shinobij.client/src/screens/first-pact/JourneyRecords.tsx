import { useEffect, useState } from 'react';
import { JOURNEY_ROADS, type JourneyChoice, type JourneyProgress } from '../../../../shared/first-pact-journey';
import { FIELD_MARKS, supplyWords, waitingMarks, type RegionRecord, type TechniqueRecord } from '../../../../shared/first-pact-records';
import { journeyArea } from '../../../../shared/first-pact-journey-world';
import { WILD_BANDS, wildAreaBand } from '../../../../shared/first-pact-wild-levels';
import { PET_SCENIC_PORTRAITS } from '../../lib/pet-portrait-assets.generated';
import { PET_FIELD_NOTES } from '../../data/pet-field-notes';
import { playPetCry } from '../../lib/pet-cry';
import { closestWildTrack } from './journey-directions';
import { journeySpecies } from './journey-follower';

export type FieldLedger = { regions: RegionRecord[]; techniques: TechniqueRecord[] };
export type RecordProps = {
    records?: () => Promise<FieldLedger>;
    claim?: () => Promise<unknown>;
    busy?: boolean;
};
type Props = RecordProps & { journey: JourneyProgress; choices: JourneyChoice[]; mark: (area?: string, site?: string) => void };

const day = (at: number) => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const times = (count: number) => count === 1 ? 'once' : count + ' times';

/** Lowest and highest wild level on a district's feeding grounds by day. */
function wildRange(district: number) {
    const levels = Object.keys(WILD_BANDS).flatMap(id => journeyArea(id)?.district === district ? wildAreaBand(id) ?? [] : []);
    return Math.min(...levels) + '–' + Math.max(...levels);
}

export function FieldRecords({ journey, choices, mark, records, claim, busy }: Props) {
    const [open, setOpen] = useState(false);
    const [selected, select] = useState('');
    const [ledger, setLedger] = useState<FieldLedger>();
    const [failed, setFailed] = useState(false);
    const pages = Object.entries(journey.sightings ?? {}).sort(([,a],[,b]) => a.name.localeCompare(b.name));
    const bound = pages.filter(([,record]) => record.bound > 0).length;
    useEffect(() => {
        if (!open || !records) return;
        let current = true;
        records().then(data => {
            if (!current) return;
            // A reply without the district pages, such as one from an older server, must not take the screen down.
            const whole = Array.isArray(data?.regions) && Array.isArray(data.techniques);
            if (whole) setLedger(data);
            setFailed(!whole);
        }, () => { if (current) setFailed(true); });
        return () => { current = false; };
    }, [open, records, bound]);
    if (!pages.length) return null;
    const nextMark = FIELD_MARKS.find(entry => entry.count > bound)?.count;
    const ready = waitingMarks(journey)[0];
    const index = Math.max(0, pages.findIndex(([id]) => id === selected));
    const [id, record] = pages[index];
    const info = journeySpecies(id);
    const track = open && closestWildTrack(journey, id);
    const change = (step: number) => select(pages[(index + step + pages.length) % pages.length][0]);
    const partner = info?.weakTo && journey.party.map(key => choices.find(choice => choice.key === key))
        .find(choice => choice && !choice.disabled && journeySpecies(choice.species)?.element === info.weakTo);
    return <details className="pact-sightings" onToggle={event => { if (event.target === event.currentTarget) setOpen(event.currentTarget.open); }}>
        <summary>Field records · {pages.length} seen · {bound} bound</summary>
        {open && <>
            <p>{nextMark ? <>Next field mark · {bound}/{nextMark} species bound</> : 'Master tracker · 100 species bound'}
                {bound < pages.length && <button type="button" onClick={() => {
                    const ordered = [...pages.slice(index + 1), ...pages.slice(0, index + 1)];
                    select(ordered.find(([, entry]) => !entry.bound)![0]);
                }}>Next unbound species</button>}</p>
            {ready && claim && <p className="pact-mark-ready">
                <span><strong>{ready.count === 1 ? 'First pact' : ready.count + ' species bound'}</strong> · {supplyWords(ready)}</span>
                <button type="button" disabled={busy} onClick={() => void claim()}>Collect supplies</button>
            </p>}
            {pages.length > 1 && <div className="pact-turn-page">
                <button type="button" aria-label="Previous species" onClick={() => change(-1)}>‹</button>
                <select aria-label="Recorded species" data-gamepad-horizontal-select="true" value={id} onChange={event => select(event.target.value)}>
                    {pages.map(([key, entry]) => <option key={key} value={key}>{entry.name}{entry.bound > 0 ? ' · Bound' : ''}</option>)}
                </select>
                <button type="button" aria-label="Next species" onClick={() => change(1)}>›</button>
            </div>}
            <article className="pact-species" aria-live="polite" aria-label={record.name}>
                <img key={id} src={PET_SCENIC_PORTRAITS[id] || '/ui/icon-96/petTamer.webp'} alt="" width="200" height="200"/>
                <header>
                    <small>{index + 1} / {pages.length}{info && ' · ' + info.rarity}</small>
                    <h3>{record.name}</h3>
                    {info && <strong><img key={info.element} src={'/ui/icon-96/element' + info.element + '.webp'} alt="" width="24" height="24"/>
                        {info.element} · {info.role}</strong>}
                </header>
                <div>
                    {PET_FIELD_NOTES[id] && <p className="pact-lore">{PET_FIELD_NOTES[id]}</p>}
                    <dl>{([['Seen',record.seen],['Bound',record.bound],['Defeated',record.defeated]] as const).map(([label, count]) =>
                        <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl>
                    {record.first && <p>First bound at {journeyArea(record.first.area)?.name ?? 'an old road'} on {day(record.first.at)}.</p>}
                    {!!record.elders && <p>You have met an elder {times(record.elders)}.</p>}
                    {!!record.colors && <p>You have met a chromatic one {times(record.colors)}.</p>}
                    {info?.weakTo && <p>{info.weakTo} arts hit it harder. Its {info.element} arts are strong against {info.strongAgainst}.</p>}
                    {partner && <p className="pact-scout">Try {partner.name} for {info?.weakTo} arts.</p>}
                    <button type="button" onClick={() => playPetCry(id)}>Hear its call</button>
                    {track ? <button type="button" onClick={() => mark(track.area.id, 'tracks-' + track.slot + '-' + id)}>
                        Track on {track.area.name} · Lv {track.level}
                    </button> : <p className="pact-guide-tip">No fresh tracks on the roads you’ve visited today.</p>}
                </div>
            </article>
            {failed && <p role="status">The regional pages could not be loaded. Close this record and open it again.</p>}
            {ledger && <>
                <h3>By district</h3>
                <ul className="pact-regions">{ledger.regions.map(row => <li key={row.district}>
                    <strong>{JOURNEY_ROADS[row.district].town}</strong>
                    <span>{row.seen} seen · {row.bound} bound · {row.total} live here · wild Lv {wildRange(row.district)}</span>
                </li>)}</ul>
                <details className="journey-directions"><summary>Techniques learned · {ledger.techniques.length}</summary>
                    {ledger.techniques.map(row => <p key={row.name}>
                        <strong>{row.name} · {row.element}{row.signature ? ' · Signature' : ''}</strong> {row.effect} <small>{row.known.join(', ')}</small>
                    </p>)}
                </details>
            </>}
        </>}
    </details>;
}
