/*
 * A Catacombs mob fought with cards or with companions. Both are the game's
 * own fight screens, bound to a fight the server already opened
 * (api/catacombs/_mob-fight.ts): this file only loads it and reports the end.
 * Loaded when such a fight opens, never with the floor.
 */
import { useEffect, useState } from "react";
import { CardClashDuel } from "../../screens/CardClashDuel";
import { PetShowdownBattle } from "../../components/PetShowdownBattle";
import { fetchShowdownState, forfeitShowdown, submitShowdownTurn, type ShowdownStateView } from "../../lib/pet-showdown-api";
import { warmShowdownModels } from "../../lib/pet-model-preload";
import type { CatacombsMobFight as Fight } from "../../lib/catacombs-api";
import type { Character } from "../../types/character";
import type { TileCard } from "../../data/tile-cards";

export function CatacombsMobFight({ character, creatorCards, sharedImages, fight, onSettle, onClose }: {
    character: Character; creatorCards: TileCard[]; sharedImages: Record<string, string>; fight: Fight;
    /** Ask the server to write the fight's result back to the run. */
    onSettle: () => Promise<unknown>;
    /** Back to the floor. The fight stays open on the server until it is settled. */
    onClose: () => void;
}) {
    const me = character.name;
    const [state, setState] = useState<ShowdownStateView | null>(null);
    const [gone, setGone] = useState(false);
    useEffect(() => {
        if (fight.kind !== "pet") return;
        let alive = true;
        void fetchShowdownState(me, fight.id).then(async (next) => {
            if (next && !next.finished) await warmShowdownModels(next, character.pets ?? []);
            if (!alive) return;
            if (next) setState(next); else setGone(true);
        }).catch(() => { if (alive) setGone(true); });
        return () => { alive = false; };
        // The companions are read once, when the fight opens.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fight.kind, fight.id, me]);
    const end = () => onSettle().then(onClose, onClose);

    if (fight.kind === "card") {
        return <CardClashDuel character={character} creatorCards={creatorCards} hollowGateCardMatchId={fight.id} catacombsMob={fight.name}
            onDungeonWin={end} onDungeonLose={end} onDungeonDraw={end} onDungeonLeave={onClose} />;
    }
    if (!state) {
        return (
            <div className="card cinematic-card" role="status">
                <h2>{fight.name}</h2>
                {gone && <button onClick={() => void end()}>Continue</button>}
            </div>
        );
    }
    return <PetShowdownBattle initialState={state} playerPets={character.pets ?? []} sharedImages={sharedImages} eventLabel={fight.name}
        submitTurn={(commands, round) => submitShowdownTurn(me, fight.id, commands, round)}
        onFinished={() => { void onSettle().catch(() => undefined); }}
        onForfeit={() => { void forfeitShowdown(me, fight.id).then(end, end); }}
        onExit={() => { void end(); }} hideRematch onRematch={() => undefined} />;
}
