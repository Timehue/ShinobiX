import { useEffect } from "react";
import { lazyWithRetry } from "../lib/lazyWithRetry";
import { useEndlessTowerActions, type EndlessTowerActionsOptions } from "../lib/use-endless-tower-actions";
import type { GameItem, Jutsu, SavedBloodline } from "../types/combat";
import { EndlessTowerLobby } from "./EndlessTowerLobby";

const EndlessTowerFight = lazyWithRetry(() => import("./EndlessTowerFight").then(m => ({ default: m.EndlessTowerFight })));

type Props = EndlessTowerActionsOptions & {
    sharedImages?: Record<string, string>;
    savedBloodlines: SavedBloodline[];
    creatorJutsus: Jutsu[];
    creatorItems: GameItem[];
    onBattleChange: (active: boolean) => void;
    onHospital: () => void;
    onBack: () => void;
};

/** The server retains the run. Only the current visit can present its combat screen. */
export function EndlessTower(props: Props) {
    const { character, onBattleChange } = props;
    const { endlessFight, startEndlessBattle, settleEndlessFight, nextEndlessWave, bankEndlessRewards, closeEndlessFight }
        = useEndlessTowerActions(props);
    const fighting = !!endlessFight;
    useEffect(() => {
        onBattleChange(fighting);
        return () => { if (fighting) onBattleChange(false); };
    }, [fighting, onBattleChange]);

    if (!endlessFight) return (
        <EndlessTowerLobby character={character} onEnter={startEndlessBattle} onBank={bankEndlessRewards} onBack={props.onBack} />
    );
    return (
        <EndlessTowerFight
            character={character}
            fight={endlessFight}
            sharedImages={props.sharedImages}
            savedBloodlines={props.savedBloodlines}
            creatorJutsus={props.creatorJutsus}
            creatorItems={props.creatorItems}
            settle={settleEndlessFight}
            onNext={nextEndlessWave}
            onBank={bankEndlessRewards}
            onClose={closeEndlessFight}
            onHospital={props.onHospital}
        />
    );
}
