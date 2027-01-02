import { useCallback, useEffect, useState } from 'react';
import { useAdminView } from '../lib/use-admin-view';
import { WORLD_BOSS_DEFINITIONS, worldBossRoute, type WorldBossEventStatus, type WorldBossId } from '../../../shared/world-boss-event';
import { CINDERHOLD_SECTORS, PLAYABLE_WILD_SECTOR_IDS, sectorName, VILLAGE_OUTSKIRTS } from '../../../shared/sector-geo';
import { gameConfirm } from './GameAlert';
import './AdminWorldBossControlPanel.css';

type AdminWorldBossEvent = {
    eventId: string;
    bossId: WorldBossId;
    bossName: string;
    status: WorldBossEventStatus;
    startedAt: number;
    endsAt: number;
    hp: number;
    hpMax: number;
    spawnSector?: number;
    targetVillage?: string;
    currentSector?: number | null;
    targetSector?: number | null;
    destinationReached?: boolean;
};

type EventSnapshot = { event: AdminWorldBossEvent | null; active: boolean; stopped?: boolean };

function validSnapshot(raw: unknown): raw is EventSnapshot {
    const data = raw as EventSnapshot | null;
    if (!data || typeof data.active !== 'boolean') return false;
    const event = data.event;
    if (event === null) return !data.active;
    return !!event && typeof event.eventId === 'string' && !!event.eventId
        && WORLD_BOSS_DEFINITIONS.some(boss => boss.id === event.bossId)
        && typeof event.bossName === 'string' && !!event.bossName
        && ['roaming', 'final-stand', 'victory', 'retreated', 'stopped'].includes(event.status)
        && Number.isSafeInteger(event.hp) && Number.isSafeInteger(event.hpMax)
        && event.hpMax > 0 && event.hp >= 0 && event.hp <= event.hpMax
        && Number.isSafeInteger(event.startedAt) && Number.isSafeInteger(event.endsAt) && event.endsAt > event.startedAt
        && data.active === (['roaming', 'final-stand'].includes(event.status) && event.hp > 0)
        && (event.targetVillage === undefined || typeof event.targetVillage === 'string')
        && [event.spawnSector, event.currentSector, event.targetSector].every(s => s == null || Number.isInteger(s));
}

const endpoint = '/api/admin/world-boss-event';

export function AdminWorldBossControlPanel({ adminPw }: { adminPw: string }) {
    const { view, request, busy, message } = useAdminView<EventSnapshot>(adminPw);
    const event = view?.event;
    const active = view?.active;
    const [hpMax, setHpMax] = useState('600000');
    const [spawnSector, setSpawnSector] = useState('42');
    const [targetVillage, setTargetVillage] = useState(Object.keys(VILLAGE_OUTSKIRTS)[0] ?? 'Stormveil Village');
    const hp = Number(hpMax);
    const validHp = Number.isSafeInteger(hp) && hp >= 100_000 && hp <= 3_000_000;
    const validRoute = !!worldBossRoute(Number(spawnSector), targetVillage);
    const locked = busy || !view || active;

    const refresh = useCallback(() => request(async signal => {
        const response = await fetch(endpoint, {
            headers: { 'x-admin-password': adminPw }, cache: 'no-store', signal,
        });
        const data = await response.json().catch(() => null);
        if (!response.ok || !validSnapshot(data)) throw new Error(data?.error ?? 'World boss controls are unavailable.');
        return data;
    }), [adminPw, request]);

    useEffect(() => {
        if (!adminPw) return;
        const initial = window.setTimeout(() => { void refresh(); }, 0);
        const poll = window.setInterval(() => { void refresh(); }, 20_000);
        return () => {
            window.clearTimeout(initial);
            window.clearInterval(poll);
        };
    }, [adminPw, refresh]);

    function act(action: 'start' | 'stop', bossId: WorldBossId) {
        const definition = WORLD_BOSS_DEFINITIONS.find(boss => boss.id === bossId);
        if (!definition || busy || !view) return;
        const start = action === 'start';
        if (start ? active || !validHp || !validRoute : !active || event?.bossId !== bossId) return;

        const sector = Number(spawnSector);
        const destination = `sector ${sector} · ${sectorName(sector) ?? 'Wilderness'}, heading for ${targetVillage}`;
        const question = start
            ? `Release ${definition.name} in ${destination}, with ${hp.toLocaleString()} shared HP?`
            : `Stop ${event?.bossName}? This closes the event and queue. Already formed fights can finish, but their damage will not affect the stopped event.`;

        void request(async signal => {
            const response = await fetch(endpoint, {
                method: 'POST', signal,
                headers: { 'Content-Type': 'application/json', 'x-admin-password': adminPw },
                body: JSON.stringify(start
                    ? { action, bossId, hpMax: hp, spawnSector: sector, targetVillage }
                    : { action, bossId, eventId: event?.eventId }),
            });
            const data = await response.json().catch(() => null);
            if (!response.ok || data?.ok !== true || !validSnapshot(data)) {
                throw new Error(data?.error ?? 'Missing world boss confirmation.');
            }
            const next = data.event;
            const matches = start
                ? data.active && next?.eventId !== event?.eventId && next?.hpMax === hp
                    && next.spawnSector === sector && next.targetVillage === targetVillage
                : !data.active && next?.eventId === event?.eventId && typeof data.stopped === 'boolean'
                    && (!data.stopped || next?.status === 'stopped');
            if (!matches || next?.bossId !== bossId) throw new Error('The event changed during the operation.');
            return data;
        }, result => start
            ? `${definition.name} released in ${destination}.`
            : result.stopped ? 'The active world boss event has stopped.' : 'That event was already closed.',
        signal => gameConfirm(question, start
            ? { title: 'Release World Boss', confirmLabel: 'Release Boss', signal }
            : { title: 'Stop World Boss', confirmLabel: 'Stop Boss', danger: true, signal }));
    }

    return <section className="admin-world-boss-control-panel">
        <div className="admin-world-boss-control-panel__heading">
            <div>
                <span className="admin-world-boss-control-panel__eyebrow">FIELD OPERATIONS</span>
                <h3>Roaming World Bosses</h3>
                <p>Choose where a boss appears and which village it targets, then release or stop the event. One roaming world boss can be active at a time.</p>
            </div>
            <button type="button" onClick={() => void refresh()} disabled={!adminPw || busy || (!view && !message)}>Refresh</button>
        </div>

        {event && <div className={'admin-world-boss-live-status' + (active ? ' is-active' : '')}>
            <span className="admin-world-boss-live-status__dot" />
            <div>
                <strong>{active ? 'LIVE' : 'LAST EVENT'} · {event.bossName}</strong>
                <span>
                    {event.status} · {event.hp.toLocaleString()} / {event.hpMax.toLocaleString()} HP
                    {' · current sector '}{event.currentSector ?? 'unknown'}
                    {' · spawn '}{event.spawnSector ?? 'legacy'}
                    {' → '}{event.targetVillage ?? 'nearest village'}
                    {event.targetSector ? ` (sector ${event.targetSector})` : ''}
                    {event.destinationReached ? ' · arrived' : ''}
                    {' · closes '}{new Date(event.endsAt).toLocaleString()}
                </span>
            </div>
        </div>}

        <div className="admin-world-boss-settings">
            <label className="admin-world-boss-setting">
                Starting shared HP
                <input type="number" min={100000} max={3000000} step={1} aria-invalid={!validHp} value={hpMax} onChange={input => setHpMax(input.target.value)} disabled={locked} />
                <small>{validHp ? '100,000–3,000,000 · default 600,000' : 'Enter a whole number from 100,000 to 3,000,000.'}</small>
            </label>
            <label className="admin-world-boss-setting">
                Spawn sector
                <select value={spawnSector} onChange={input => setSpawnSector(input.target.value)} disabled={locked}>
                    {PLAYABLE_WILD_SECTOR_IDS.filter(sector => !CINDERHOLD_SECTORS.includes(sector)).map(sector => <option key={sector} value={sector}>Sector {sector} · {sectorName(sector) ?? 'Wilderness'}</option>)}
                </select>
                <small>The event begins at this sector and follows connected roads.</small>
            </label>
            <label className="admin-world-boss-setting">
                Destination village
                <select value={targetVillage} onChange={input => setTargetVillage(input.target.value)} disabled={locked}>
                    {Object.keys(VILLAGE_OUTSKIRTS).map(village => <option key={village} value={village}>{village}</option>)}
                </select>
                <small>{validRoute ? 'The boss advances toward this village’s outskirts.' : 'Select a village reachable from this sector.'}</small>
            </label>
        </div>

        <div className="admin-world-boss-choice-grid">
            {WORLD_BOSS_DEFINITIONS.map(boss => {
                const isCurrent = event?.bossId === boss.id && active;
                return <article className={'admin-world-boss-choice' + (isCurrent ? ' is-current' : '')} key={boss.id}>
                    <img src={boss.keyArt} alt="" />
                    <div className="admin-world-boss-choice__copy">
                        <span>{boss.roleLabel}</span>
                        <strong>{boss.name}</strong>
                    <small>{boss.traitName} · {boss.traitDescription}</small>
                    <small>{isCurrent ? 'Currently roaming' : !view ? 'Waiting for event status' : active ? 'Another boss is active' : 'Ready for release'}</small>
                    </div>
                    {isCurrent
                        ? <button type="button" className="danger-button" disabled={busy} onClick={() => void act('stop', boss.id)}>Stop Active Boss</button>
                        : <button type="button" disabled={locked || !validHp || !validRoute} onClick={() => void act('start', boss.id)}>Release</button>}
                </article>;
            })}
        </div>
        {message && <p className={'admin-world-boss-message' + (!view && !busy ? ' is-error' : '')} role={!view && !busy ? 'alert' : 'status'}>{message}</p>}
    </section>;
}
