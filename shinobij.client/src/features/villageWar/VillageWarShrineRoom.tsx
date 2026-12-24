import { ShrineCourtyard, ShrineHeader } from '../warShrine/ShrineCourtyard';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { shrineRules, type CampaignObjective, type VillageCampaignVersion } from '../../../../shared/village-war-campaign';
import { ShrineControlTimes } from './ShrineControlTimes';
import type { Character, VersionedCharacterCommit } from '../../types/character';
import { campaignRequest, type CampaignBattle, type CampaignResponse } from '../../lib/village-war-campaign';
import { visiblePoll } from '../../lib/poll';
import { shrineKeyStep, shrineTileToward, shrineApproachStep, useHeldMovementKey } from '../../lib/held-movement-keys';
import './war-shrine-room.css';
const Battle = lazy(() => import('./VillageCampaignBattle'));
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);

export function VillageWarShrineRoom({ character, warId, objective, sharedImages, onVersionedCharacter, onExit, campaignVersion = 2 }: {
    character: Character; warId: string; objective: CampaignObjective; sharedImages: Record<string, string>;
    campaignVersion?: VillageCampaignVersion;
    onVersionedCharacter: VersionedCharacterCommit; onExit: () => void;
}) {
    const [room, setRoom] = useState<CampaignResponse['room']>();
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [battle, setBattle] = useState<CampaignBattle | null>(null);
    const [now, setNow] = useState(() => Date.now());
    const alive = useRef(false), pending = useRef(false), polling = useRef(false), entered = useRef(false), walking = useRef(false);
    const current = useRef<CampaignResponse['room']>(undefined);
    const leaveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const leaving = useRef(false), offset = useRef(0);
    const [villages, setVillages] = useState<string[]>([]);
    // A walk is one sealed step per tile. `goal` is the latest tile asked for,
    // so a tap mid-walk turns the walk instead of being dropped. `stepping` is
    // the tile the step in flight is moving to: the avatar shows there at once
    // rather than a full round trip later. `steps` counts the steps sent, so a
    // poll reply that left before a step cannot pull the avatar back.
    const goal = useRef<number | null>(null), steps = useRef(0);
    const [stepping, setStepping] = useState<number | null>(null);
    const dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const element = dialog.current;
        if (!element || battle) return;
        element.showModal();
        // Start on the floor, so the arrow keys walk at once (on a button they move focus).
        element.querySelector<HTMLElement>('[role=group]')?.focus({ preventScroll: true });
        return () => element.close();
    }, [battle]);
    const adopt = useCallback((response: CampaignResponse) => {
        if (!response.room || !alive.current || leaving.current) return;
        current.current = response.room;
        offset.current = response.room.serverNow - Date.now();
        setRoom(response.room);
        setNow(response.room.serverNow);
        if (response.campaign?.scores) setVillages(Object.keys(response.campaign.scores));
        setError('');
    }, []);
    useEffect(() => {
        clearTimeout(leaveTimer.current);
        alive.current = true;
        // A battle takes both participants away from the map. Cleanup may
        // release an idle visit only, including when the defender auto-opens.
        const depart = () => campaignRequest(character.name, warId, 'shrine-leave', { objectiveId: objective.id, ifIdle: true }).catch(() => undefined);
        const stop = visiblePoll(async () => {
            if (leaving.current || pending.current || polling.current) return;
            polling.current = true;
            const sent = steps.current;
            try {
                const response = await campaignRequest(character.name, warId, entered.current ? 'shrine-state' : 'shrine-enter', { objectiveId: objective.id });
                if (!alive.current || leaving.current) {
                    if (!entered.current && response.room) void depart();
                    return;
                }
                entered.current = !!response.room;
                if (steps.current === sent && !pending.current) adopt(response);
            } catch (reason) { if (alive.current) setError(reason instanceof Error ? reason.message : 'The shrine could not be reached.'); }
            finally { polling.current = false; }
        }, 5_000, 0.1, { immediate: true });
        const timer = setInterval(() => setNow(Date.now() + offset.current), 1000);
        return () => {
            alive.current = false;
            stop();
            clearInterval(timer);
            // A remount in Strict Mode keeps this same visit.
            if (!leaving.current && entered.current) leaveTimer.current = setTimeout(() => void depart(), 0);
        };
    }, [character.name, warId, objective.id, adopt]);
    const mine = slug(character.name), me = room?.players.find(p => p.name === mine);
    const target = room?.objective ?? objective;
    const rules = shrineRules({ version: campaignVersion });
    const closed = now >= target.closesAt, locked = busy || stepping !== null;
    // A held movement key walks on, one tile per answered step, without waiting out the OS key repeat's delay.
    const held = useHeldMovementKey();
    const enemies = room?.players.filter(p => p.village !== character.village) ?? [];
    const bonusLeft = Math.max(0, target.limit - target.bouts);
    /** `quiet` leaves the floor tiles enabled, so a tap can turn the walk and a step does not re-render
     *  all 144 of them twice. Every other control waits on `stepping` instead, as it waited on `busy`. */
    async function act(action: string, extra: Record<string, unknown> = {}, quiet = false) {
        if (pending.current) return;
        pending.current = true; if (!quiet) setBusy(true);
        try { const response = await campaignRequest(character.name, warId, action, { objectiveId: objective.id, ...extra }); adopt(response); return response; }
        // A refused step (the window just closed, a fight began) only ends the walk. The next
        // poll shows what changed, or the connection error, so walking never raises a banner.
        catch (reason) { if (alive.current && !quiet) setError(reason instanceof Error ? reason.message : 'Shrine action failed.'); }
        finally { pending.current = false; if (alive.current && !quiet) setBusy(false); }
    }
    async function walkTo(tile: number) {
        if (busy || error || !entered.current || closed || me?.inBattle) return;
        goal.current = tile;
        if (walking.current) return;
        walking.current = true;
        try { while (alive.current && goal.current !== null) {
            const from = current.current?.players.find(p => p.name === mine)?.tile;
            if (from === undefined || goal.current === null) return;
            // At the goal, a key still held walks on one more tile.
            const target: number = from !== goal.current ? goal.current : shrineTileToward(held.current, from);
            if (target < 0) return;
            goal.current = target;
            const next = shrineApproachStep(from, target);
            if (next < 0) return;
            setStepping(next); steps.current++;
            const reply = await act('shrine-step', { tile: next }, true);
            if (reply?.room?.players.find(player => player.name === mine)?.tile !== next) return;
        } } finally { walking.current = false; goal.current = null; if (alive.current) setStepping(null); }
    }
    async function leave() {
        if (leaving.current || locked || me?.inBattle) return;
        goal.current = null;
        leaving.current = true;
        if (!entered.current) { onExit(); return; }
        const response = await act('shrine-leave');
        if (response || error || closed) onExit();
        else leaving.current = false;
    }
    if (battle) return <Suspense fallback={<p>Opening shrine combat…</p>}><Battle character={character} warId={warId} run={battle}
        sharedImages={sharedImages} onVersionedCharacter={onVersionedCharacter} onBack={() => setBattle(null)} /></Suspense>;
    return <dialog ref={dialog} className='war-shrine-dialog' aria-label='Golden shrine interior'
        onCancel={event => { event.preventDefault(); if (!locked && !me?.inBattle) void leave(); }}>
        <section className='war-shrine-room' aria-label='Golden war shrine room' onKeyDown={event => {
            // Anywhere in the room, so WASD and the arrows work without first focusing the floor.
            const tile = me ? shrineKeyStep(event, held, stepping ?? me.tile) : -1;
            if (tile >= 0) void walkTo(tile);
        }}>
        <ShrineHeader sector={objective.sector} closesAt={target.closesAt} now={now}
            locked={locked || !!me?.inBattle} leave={() => void leave()} />
        {error && <div className="shrine-warning"><p role="alert">{error}</p>
            {!closed && <button type="button" disabled={locked || !!me?.inBattle}
                onClick={async () => { const response = await act('shrine-enter'); if (response?.room) entered.current = true; }}>Re-enter shrine</button>}
        </div>}
        <div className="war-shrine-room-body">
        <ShrineCourtyard character={character} sharedImages={sharedImages} players={room?.players ?? []} me={me}
            stepping={stepping} disabled={busy || closed || !!me?.inBattle || !!error} walk={tile => void walkTo(tile)} />
        <aside className="shrine-command" aria-label="Shrine control">
        {!room && !error && <p role="status">Entering the golden shrine…</p>}
        <div className="shrine-section-title"><h3>Territory control</h3><span>{rules.controlBonus.toLocaleString()} pts</span></div>
        <p className='war-shrine-control' data-contested={enemies.length > 0 && !closed || undefined} role='status'>{target.bonusSettled ? target.bonusWinner
            ? `${target.bonusWinner} held the most uncontested time and earned ${rules.controlBonus.toLocaleString()} War Points.` : 'Uncontested time was tied or zero. No window bonus was awarded.'
            : enemies.length ? 'Both villages are inside. The shrine is contested.'
                : me && target.controlVillage === character.village ? 'Your village controls the shrine and is adding uncontested time.' : 'Hold the shrine uncontested to add time for your village.'}</p>
        <ShrineControlTimes objective={target} villages={[...new Set([character.village, ...villages, ...Object.keys(target.controlTimeMs ?? {}), ...(room?.players.map(p => p.village) ?? [])])]} />
        <section className="shrine-battles">
        <div className="shrine-section-title"><h3>Shinobi PvP</h3><span>{target.bouts}/{target.limit} {campaignVersion === 3 ? 'bonus wins' : 'scored wins'}</span></div>
        <p className="shrine-incentive">{closed ? 'Combat is closed for this window.'
            : bonusLeft > 0 ? `+${rules.winPoints} ${campaignVersion === 3 ? 'extra ' : ''}War Points per victory`
            : campaignVersion === 3 ? 'Bonus cap reached. Role points still count.' : 'Score cap reached. Combat remains open.'}</p>
        {!closed && room && !enemies.length && <p className="shrine-wait">No rivals inside. Hold the courtyard to build control time.</p>}
        {enemies.length > 0 && <div className='war-shrine-opponents'>{enemies.map(player => <button key={player.name} type="button"
            disabled={!me || locked || closed || !!me.inBattle || player.inBattle}
            onClick={async () => { const response = await act('start', { target: player.name }); if (alive.current && response?.runId) setBattle(response); }}>
            {player.inBattle ? `${player.displayName} is fighting` : `Fight ${player.displayName}`}</button>)}</div>}
        </section>
        <details className='war-shrine-rules'><summary>How Scoring Works</summary>
            <p>The first {target.limit} enemy-player victories inside earn {rules.winPoints} {campaignVersion === 3 ? 'extra War Points' : 'War Points'} each, shared across both villages. Combat stays open until the window closes.</p>
            {campaignVersion === 3 && <p>Every victory also awards normal role points and deducts the defeated player's role penalty from the enemy score, down to zero. These continue after the extra-point cap: Kage wins earn 30, Elder 20, Anbu 15 and villager 5 points; losing a Kage costs 50 and an Elder 20.</p>}
            <p>The village with the most uncontested time across the window earns {rules.controlBonus.toLocaleString()} points at closing, even if it has left. Empty and contested time does not count. Tied or zero totals award no bonus.</p>
        </details></aside></div>
    </section></dialog>;
}
