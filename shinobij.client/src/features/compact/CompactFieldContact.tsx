import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Character, VersionedCharacterCommit } from '../../types/character';
import { WorldCrossing, WorldPlayerPosition } from '../../lib/world-player-position';
import { lifeWorkMarker } from '../../lib/life-work-marker';
import { serverNow } from '../../lib/server-clock';
import { Modal } from '../../components/ui/Modal';
import { lifeRestTile } from '../../../../shared/sector-life';
import { compactStoryLeads, compactStorySite, compactStoryEvidenceReady } from '../../../../shared/compact-campaign';
import { compactCycleOf, compactWorldLeads, compactWorldReady, compactWorldService, COMPACT_CHECKPOINT_WATCH,
    type CompactCheckpoint } from '../../../../shared/compact-world';
import { COMPACT_CHECKPOINT_SECTOR, COMPACT_CHECKPOINT_TILE } from '../../../../shared/compact-entry';
import { COMPACT_HIDEOUTS } from '../../../../shared/compact-hideouts';
import { fetchCompact, type Action } from './compact-client';
import { rememberCompactJournal } from './compact-journal-state';
import { watchCompactCheckpoint } from './compact-checkpoint';
import { CompactDispatch } from './CompactDispatch';
import { WorldStandingFigure } from '../../components/WorldStandingFigure';
import './compact.css';

// Existing props only. These do not add loot or change any live NPC.
const CHECKPOINT_PROPS = {
    caldera: '/underground/war-dispatch-v1.webp',
    iron: '/items/event-struck-nameplate.webp',
    census: '/items/event-sealed-file.webp',
};

function useCheckpoint(name: string, sector: number) {
    const [view, setView] = useState<CompactCheckpoint | null>(null);
    useEffect(() => {
        if (sector === COMPACT_CHECKPOINT_SECTOR) return watchCompactCheckpoint(name, setView);
    }, [name, sector]);
    return sector === COMPACT_CHECKPOINT_SECTOR ? view : null;
}

/** A private road contact, never a roaming or claimable world NPC. The board
 * remains usable when another sprite overlaps the same patch of ground. */
export default function CompactFieldContact({ character, sector, tile, commit, openLogbook, onSceneActive }: {
    onSceneActive?: (active: boolean) => void;
    character: Character; sector: number; tile: number; commit: VersionedCharacterCommit; openLogbook: () => void;
}) {
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState('');
    const live = useRef<AbortController | null>(null);
    const dismissed = useRef(false);
    const crossing = useContext(WorldCrossing);
    const position = useContext(WorldPlayerPosition)?.current;
    const watch = useCheckpoint(character.name, sector);
    useLayoutEffect(() => {
        if (!open) return;
        onSceneActive?.(true);
        return () => onSceneActive?.(false);
    }, [open, onSceneActive]);
    useEffect(() => () => live.current?.abort(), []);
    const saved = character.compactCase;
    const state = saved && !saved.operation && !saved.encounter ? saved : undefined;
    const world = state?.phase === 'complete' && state.world?.cycle === (watch?.cycle ?? compactCycleOf(serverNow()))
        && (!watch || watch.ruler === state.world.ruler) ? state.world : undefined;
    const def = COMPACT_HIDEOUTS[world?.ruler ?? 'caldera'];
    const rival = state?.story && compactStorySite(state.story) === sector && (state.phase === 'rival'
        || state.phase === 'decision' && state.story.chapter === 35);
    const operative = world && !world.contact && !world.clues.who && def.contactSector === sector;
    const leads = world && world.contact !== 'pending' ? compactWorldLeads(world.ruler).filter(lead =>
        !world.clues[lead.role] || lead.id.endsWith('-service') && !compactWorldService(world))
        : state?.phase === 'investigation' ? compactStoryLeads(state).filter(lead => !state.clues[lead.role]) : [];
    const here = leads.filter(lead => lead.sector === sector);
    const gate = def.sector === sector && (world ? compactWorldReady(world) && world.contact !== 'pending'
        : state?.phase === 'investigation' && compactStoryEvidenceReady(state));
    const dispatch = sector === COMPACT_CHECKPOINT_SECTOR && world?.contact !== 'pending' ? world : undefined;
    const duty = watch && COMPACT_CHECKPOINT_WATCH[watch.ruler];
    const hasLead = !!(rival || operative || here.length || gate || dispatch);
    if (!duty && !hasLead && !open) return null;
    const point = position?.sector === sector ? position : { col: tile % 12, row: Math.floor(tile / 12) };
    const watchControl = duty && !rival && !operative;
    const post = lifeWorkMarker(COMPACT_CHECKPOINT_TILE, point, [], false);
    const marker = lifeWorkMarker(watchControl ? COMPACT_CHECKPOINT_TILE : lifeRestTile(sector, 9), point, [point], false);
    const title = rival ? 'Ritsu' : operative ? def.operative : gate ? def.title : dispatch && duty ? duty.title : here.length ? 'Compact evidence'
        : duty?.title ?? 'Northroad dispatch';
    const journal = () => {
        rememberCompactJournal(character.name, true);
        setOpen(false);
        openLogbook();
    };
    const submit = async (action: Action) => {
        if (live.current || !state) return;
        const controller = new AbortController();
        live.current = controller;
        dismissed.current = false;
        setBusy(true);
        try {
            const reply = await fetchCompact(character.name, controller.signal, action, state.revision);
            if (controller.signal.aborted) return;
            if (reply.character) commit(reply.character, reply._saveVersion);
            // Keep the save even when the player closed the prompt, but do not
            // take them off the map. The Logbook owns resume and repair when
            // the case already has an encounter but its board is not ready.
            if (dismissed.current) return;
            if (reply.case.encounter || reply.case.phase === 'chapter-end') journal();
            else setNotice(reply.message ?? 'The case is up to date.');
        } catch (error) {
            if (!controller.signal.aborted && !dismissed.current) setNotice(error instanceof Error ? error.message : 'Something went wrong. Reopen the Logbook and try again.');
        } finally {
            live.current = null;
            if (!controller.signal.aborted) setBusy(false);
        }
    };
    return <>
        {watch && <span className="compact-duty-post" data-watch={watch.ruler} style={post.style} aria-hidden="true">
            <WorldStandingFigure kind={watch.ruler === 'census' ? 'starter-two' : 'starter-one'} />
            <img className="compact-duty-standard" src={CHECKPOINT_PROPS[watch.ruler]} alt="" />
        </span>}
        {(hasLead || duty) && <button type="button" inert={crossing} className={`compact-road-marker${watchControl ? ' compact-duty-marker' : ''}${rival ? ' compact-rival-marker' : ''}`} style={marker.style}
            data-watch={watch?.ruler}
            onClick={() => { setOpen(true); setNotice(''); }} title={title} aria-label={'The Compact: ' + title}>
            {rival ? <WorldStandingFigure kind="ritsu" />
                : operative ? <img src={'/npc-portraits/' + def.operative.toLowerCase() + '.avif'} alt="" /> : '◆'}
        </button>}
        {open && <Modal open onClose={() => { dismissed.current = true; setOpen(false); }} title={title} size="sm" disableBackdropClose={busy}>
            <div className="compact-field-contact">
                {notice && <p role="status">{notice}</p>}
                {duty && watch && <div className="compact-duty-report">
                    <img src={CHECKPOINT_PROPS[watch.ruler]} alt="" /><p>{duty.sight}</p>
                </div>}
                {rival && <><p>{state?.story?.chapter === 35 ? 'Ritsu waits by the blue wagon.' : 'Ritsu waits at the split-flame toll post.'}</p>{state?.phase === 'rival'
                    ? <button disabled={busy} onClick={() => void submit({ type: 'start-fight', kind: 'rival' })}>Duel Ritsu</button>
                    : <button disabled={busy} onClick={journal}>Hear the courier’s terms</button>}</>}
                {operative && <><p>{def.contact}</p><button disabled={busy} onClick={() => void submit({ type: 'start-fight', kind: 'operative' })}>
                    Confront {def.operative}</button></>}
                {here.map(lead => <div key={lead.id}><p>{lead.landmark}</p>
                    <button disabled={busy} onClick={() => void submit({ type: world ? 'world-inspect' : 'inspect', leadId: lead.id })}>{lead.action}</button>
                </div>)}
                {dispatch && state?.story?.ending && <CompactDispatch board={dispatch} ending={state.story.ending}
                    here busy={busy} act={action => void submit(action)} />}
                {hasLead && <button disabled={busy} onClick={journal}>{gate ? 'Choose an entrance' : 'Open the case'}</button>}
            </div>
        </Modal>}
    </>;
}
