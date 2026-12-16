import { useContext, useEffect, useRef, useState } from 'react';
import type { Character, VersionedCharacterCommit } from '../../types/character';
import { WorldCrossing, WorldPlayerPosition } from '../../lib/world-player-position';
import { lifeWorkMarker } from '../../lib/life-work-marker';
import { serverNow } from '../../lib/server-clock';
import { Modal } from '../../components/ui/Modal';
import { lifeRestTile } from '../../../../shared/sector-life';
import { compactStoryLeads, compactStorySite, compactStoryEvidenceReady } from '../../../../shared/compact-campaign';
import { compactCycleOf, compactWorldLeads, compactWorldReady, compactWorldService } from '../../../../shared/compact-world';
import { COMPACT_HIDEOUTS } from '../../../../shared/compact-hideouts';
import { fetchCompact, rememberCompactJournal, type Action } from './compact-client';
import './compact.css';

/** A private road contact, never a roaming or claimable world NPC. The board
 * remains usable when another sprite overlaps the same patch of ground. */
export default function CompactFieldContact({ character, sector, tile, commit, openLogbook }: {
    character: Character; sector: number; tile: number; commit: VersionedCharacterCommit; openLogbook: () => void;
}) {
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState('');
    const live = useRef<AbortController | null>(null);
    const crossing = useContext(WorldCrossing);
    const position = useContext(WorldPlayerPosition)?.current;
    useEffect(() => () => live.current?.abort(), []);
    const state = character.compactCase;
    if (!state || state.operation || state.encounter) return null;
    const world = state.phase === 'complete' && state.world?.cycle === compactCycleOf(serverNow()) ? state.world : undefined;
    const def = COMPACT_HIDEOUTS[world?.ruler ?? 'caldera'];
    const rival = state.story && compactStorySite(state.story) === sector && (state.phase === 'rival'
        || state.phase === 'decision' && state.story.chapter === 35);
    const operative = world && !world.contact && !world.clues.who && def.contactSector === sector;
    const leads = world && world.contact !== 'pending' ? compactWorldLeads(world.ruler).filter(lead =>
        !world.clues[lead.role] || lead.id.endsWith('-service') && !compactWorldService(world))
        : state.phase === 'investigation' ? compactStoryLeads(state).filter(lead => !state.clues[lead.role]) : [];
    const here = leads.filter(lead => lead.sector === sector);
    const gate = def.sector === sector && (world ? compactWorldReady(world) && world.contact !== 'pending'
        : state.phase === 'investigation' && compactStoryEvidenceReady(state));
    const hasLead = !!(rival || operative || here.length || gate);
    if (!hasLead && !open) return null;
    const point = position?.sector === sector ? position : { col: tile % 12, row: Math.floor(tile / 12) };
    const marker = lifeWorkMarker(lifeRestTile(sector, 9), point, [point], false);
    const title = rival ? 'Ritsu' : operative ? def.operative : gate ? def.title : 'Compact evidence';
    const journal = () => {
        rememberCompactJournal(character.name, true);
        setOpen(false);
        openLogbook();
    };
    const submit = async (action: Action) => {
        if (live.current) return;
        const controller = new AbortController();
        live.current = controller;
        setBusy(true);
        try {
            const reply = await fetchCompact(character.name, controller.signal, action, state.revision);
            if (reply.character) commit(reply.character, reply._saveVersion);
            if (reply.session || reply.case.phase === 'chapter-end') journal();
            else setNotice(reply.message ?? 'The case is up to date.');
        } catch (error) {
            if (!controller.signal.aborted) setNotice(error instanceof Error ? error.message : 'Reopen the Logbook to recover.');
        } finally {
            live.current = null;
            if (!controller.signal.aborted) setBusy(false);
        }
    };
    return <>
        {hasLead && <button type="button" inert={crossing} className="compact-road-marker" style={marker.style}
            onClick={() => { setOpen(true); setNotice(''); }} title={title} aria-label={'The Compact: ' + title}>
            {rival || operative ? <img src={rival ? '/portraits/wanderer-courier.webp' : '/npc-portraits/' + def.operative.toLowerCase() + '.avif'} alt="" /> : '◆'}
        </button>}
        {open && <Modal open onClose={() => setOpen(false)} title={title} size="sm" disableBackdropClose={busy}>
            <div className="compact-field-contact">
                {notice && <p role="status">{notice}</p>}
                {rival && <><p>Ritsu waits by the blue wagon.</p>{state.phase === 'rival'
                    ? <button disabled={busy} onClick={() => void submit({ type: 'start-fight', kind: 'rival' })}>Duel Ritsu</button>
                    : <button disabled={busy} onClick={journal}>Hear the courier’s terms</button>}</>}
                {operative && <><p>{def.contact}</p><button disabled={busy} onClick={() => void submit({ type: 'start-fight', kind: 'operative' })}>
                    Confront {def.operative}</button></>}
                {here.map(lead => <div key={lead.id}><p>{lead.landmark}</p>
                    <button disabled={busy} onClick={() => void submit({ type: world ? 'world-inspect' : 'inspect', leadId: lead.id })}>{lead.action}</button>
                </div>)}
                <button disabled={busy} onClick={journal}>{gate ? 'Choose an entrance' : 'Open the case'}</button>
            </div>
        </Modal>}
    </>;
}
