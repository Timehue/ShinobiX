import type { StarterWorldModel } from '../../../../shared/player-model-ref';
import { WorldStandingFigure } from '../../components/WorldStandingFigure';
import { onShrineFloor } from '../../lib/held-movement-keys';
import { resolveOwnAvatar } from '../../lib/own-avatar';
import { starterModel } from '../../lib/player-model';
import { sharedAvatarFor } from '../../lib/shared-avatar';
import { shrineFigurePositions } from '../../lib/shrine-figure-positions';
import { formatPetTimer } from '../../lib/utils';
import type { Character } from '../../types/character';
import './shrine-courtyard.css';

type Visitor = {
    name: string; displayName: string; starterWorldModel?: StarterWorldModel; tile: number;
    village?: string; clan?: string; inBattle?: boolean;
};

const floorTiles = Array.from({ length: 144 }, (_, tile) => tile);

export function ShrineHeader({ clan, sector, closesAt, now, locked, leave }: {
    clan?: boolean; sector?: number; closesAt: number; now: number; locked: boolean; leave: () => void;
}) {
    return <header className="war-shrine-header">
        <img src="/ui/village-war/war-shrine-landmark-gold-v1.webp" alt="" draggable={false} />
        <div className="war-shrine-title">
            <span>{clan ? 'Clan war' : 'Village war'} · Sector {sector}</span>
            <h2>Golden War Shrine</h2>
        </div>
        <p className="war-shrine-window" role="timer">{now >= closesAt ? 'This scoring window is complete.' :
            <>The shrine window closes in <strong>{formatPetTimer(closesAt - now)}</strong>.</>}</p>
        <button type="button" className="war-shrine-leave" aria-label="Leave shrine" disabled={locked} onClick={leave}>Leave</button>
    </header>;
}

export function ShrineCourtyard({ clan, character, sharedImages, players, me, stepping, disabled, walk }: {
    clan?: boolean; character: Character; sharedImages: Record<string, string>; players: Visitor[];
    me?: Visitor; stepping: number | null; disabled: boolean; walk: (tile: number) => void;
}) {
    const avatar = resolveOwnAvatar(character, sharedImages);
    const allied = (player: Visitor) => clan ? player.clan === character.clan : player.village === character.village;
    const rivals = players.filter(player => !allied(player)).length;
    return <div className="shrine-courtyard">
        <div className={clan ? 'war-shrine-floor clan-shrine-floor' : 'war-shrine-floor'}
            tabIndex={0} role="group" aria-label={clan ? 'Shrine courtyard' : 'Shrine floor'} aria-describedby="shrine-movement">
            <img className="war-shrine-floor-art" src="/ui/village-war/war-shrine-floor-gold-v1.webp"
                draggable={false} alt="Overhead golden shrine courtyard with a central seal and stone paths" />
            <div className={clan ? 'war-shrine-tiles clan-shrine-tiles' : 'war-shrine-tiles'}>
                {floorTiles.map(tile => <button type="button" key={tile} tabIndex={-1}
                    aria-label={`Walk to ${clan ? '' : 'shrine '}tile ${tile % 12 + 1}, ${Math.floor(tile / 12) + 1}`}
                    disabled={!me || disabled || !onShrineFloor(tile)} onClick={() => walk(tile)} />)}
            </div>
            {shrineFigurePositions(players, me, stepping).map(({ player, left, top, label, others, labelSpace }) => {
                const own = player === me, ally = allied(player);
                const portrait = own ? avatar : sharedAvatarFor(sharedImages, player.displayName);
                const kind = starterModel(portrait || '', own ? character.starterWorldModel ?? player.starterWorldModel : player.starterWorldModel);
                return <span key={player.name}
                    className={`war-shrine-player ${clan ? 'clan-shrine-player' : ''} ${ally ? 'is-ally' : 'is-enemy is-rival'}${own ? ' is-self' : ''}`}
                    style={{ left: `${left}%`, top: `${top}%` }}>
                    <WorldStandingFigure accountName={player.name} kind={kind} />
                    {label && <small data-align={label} style={{ maxWidth: `min(${Math.min(24,labelSpace)}cqi, 128px)` }}>
                        <span>{own ? 'You' : others ? `+${others}` : player.displayName}</span>
                    </small>}
                </span>;
            })}
        </div>
        <div className="shrine-floor-footer">
            <details className="shrine-visitors">
                <summary>Players inside · {players.length}</summary>
                <ul>{players.map(player => <li key={player.name} className={allied(player) ? 'is-ally' : 'is-enemy'}>
                    <strong>{player === me ? 'You' : player.displayName}</strong>
                    <span>{clan ? player.clan : player.village}{player.inBattle ? ' · Fighting' : ''}</span>
                </li>)}</ul>
                <p>{rivals} {rivals === 1 ? 'rival' : 'rivals'} inside</p>
            </details>
            <p id="shrine-movement" className="war-shrine-input-hint">Tap a tile to walk<span>, or use WASD or the arrow keys</span>.</p>
        </div>
    </div>;
}
