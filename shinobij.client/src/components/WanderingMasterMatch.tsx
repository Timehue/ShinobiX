/*
 * A match at the Wandering Master's table, at cards or with companions. Both
 * are the game's own fight screens, bound to a match the server already opened
 * (api/world/_wandering-master.ts): this file only loads it, covers the world
 * with it, and says when it is over. The server reads the result itself.
 * Loaded when a match opens, never with the sector.
 */
import { useEffect, useState } from 'react';
import '../styles/battle-skin.css';
import { CardClashDuel } from '../screens/CardClashDuel';
import { fetchShowdownState, forfeitShowdown, submitShowdownTurn, type ShowdownStateView } from '../lib/pet-showdown-api';
import { warmShowdownModels } from '../lib/pet-model-preload';
import type { Character } from '../types/character';
import type { MasterTable } from '../../../shared/wandering-master';
import { CombatInstance } from './CombatInstance';
import { PetShowdownBattle } from './PetShowdownBattle';

export default function WanderingMasterMatch({ character, sharedImages, match, onSettle, onClose }: {
    character: Character; sharedImages: Record<string, string>;
    match: { id: string; table: MasterTable; name: string };
    /** Ask the server to read the end of the match into the bout. */
    onSettle: () => Promise<unknown>;
    /** Back to the sector. A match left early stays open on the server. */
    onClose: () => void;
}) {
    const me = character.name;
    const [state, setState] = useState<ShowdownStateView | null>(null);
    const [gone, setGone] = useState(false);
    useEffect(() => {
        if (match.table !== 'pets') return;
        let alive = true;
        void fetchShowdownState(me, match.id).then(async (next) => {
            if (next && !next.finished) await warmShowdownModels(next, character.pets ?? []);
            if (!alive) return;
            if (next) setState(next); else setGone(true);
        }).catch(() => { if (alive) setGone(true); });
        return () => { alive = false; };
        // The companions are read once, when the match opens.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [match.table, match.id, me]);
    const end = () => onSettle().then(onClose, onClose);

    if (match.table === 'cards') {
        // The duel draws in place, so it is lifted over the world here. The companion battle lifts itself.
        // Genzo's portrait carries no name of its own; the other two carry theirs.
        const face = /rokuro|toma/i.exec(match.name)?.[0].toLowerCase();
        const frame = { tableDuel: match.name, opponentAvatar: `/portraits/wandering-master${face ? `-${face}` : ''}.webp` };
        return <CombatInstance><div className="master-card-match" data-master-match="cards" style={{ position: 'fixed', inset: 0, overflowY: 'auto', background: '#111' }}>
            <CardClashDuel character={character} creatorCards={[]} hollowGateCardMatchId={match.id} {...frame}
                onDungeonWin={end} onDungeonLose={end} onDungeonDraw={end} onDungeonLeave={onClose} />
        </div></CombatInstance>;
    }
    if (!state) {
        return <CombatInstance><div className="card cinematic-card" role="status" data-master-match="loading">
            <h2>{match.name}</h2>
            <p>{gone ? 'The match could not be opened.' : 'The companions are taking their places.'}</p>
            <button type="button" onClick={() => void end()}>Go back</button>
        </div></CombatInstance>;
    }
    return <PetShowdownBattle initialState={state} playerPets={character.pets ?? []} sharedImages={sharedImages} eventLabel={match.name}
        submitTurn={(commands, round) => submitShowdownTurn(me, match.id, commands, round)}
        onFinished={() => { void onSettle().catch(() => undefined); }}
        onForfeit={() => { void forfeitShowdown(me, match.id).then(end, end); }}
        onExit={() => { void end(); }} hideRematch onRematch={() => undefined} />;
}
