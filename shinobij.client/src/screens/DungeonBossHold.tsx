import { useState } from "react";
import type { Character } from "../types/character";
import type { TileCard } from "../data/tile-cards";
import { CardClashDuel } from "./CardClashDuel";
import { ExpeditionHeading } from '../components/underground/ExpeditionUI';
import { DungeonPetBattle } from "./Dungeon";

/**
 * An Elemental Relic Dungeon boss fight that has paused on a Hold
 * (api/solo-pve/_boss-hold.ts). The fight waits on the server until the run's
 * Card or beast duel is won; this screen runs that duel and then asks the
 * fight to go on. A lost duel comes back here for another try: the server opens
 * a fresh duel each time, and the boss fight keeps waiting.
 *
 * Nothing here decides an outcome. The duel's server records the win on the
 * run, and the boss fight's own server breaks the Hold when it reads it.
 */
export default function DungeonBossHold({ hold, bossName, character, creatorCards, sharedImages, onVersionedCharacter, onResume, onGiveUp }: {
    hold: { name: string; proof: "card" | "pet"; runToken: string };
    bossName: string;
    character: Character;
    creatorCards: TileCard[];
    sharedImages: Record<string, string>;
    onVersionedCharacter: (character: Character, saveVersion: number) => boolean;
    /** Re-read the boss fight; the server breaks the Hold once the duel is won
     * and charges each lost duel's HP. */
    onResume: () => void;
    /** Leave the boss fight. The fight host scores that as a forfeit. */
    onGiveUp: () => void;
}) {
    const [dueling, setDueling] = useState(false);
    // Each new try remounts the duel, so a lost one never resumes itself.
    const [attempt, setAttempt] = useState(0);
    const [lost, setLost] = useState(false);
    // Re-read the fight after a loss too: the server charges the lost duel's
    // HP there, and a charge that knocks the player out ends the fight.
    const backToPrompt = () => { setDueling(false); setLost(true); setAttempt((n) => n + 1); onResume(); };
    const won = () => { setDueling(false); setLost(false); onResume(); };
    const card = hold.proof === "card";

    if (dueling && card) {
        return <CardClashDuel key={`hold-card-${attempt}`} character={character} creatorCards={creatorCards}
            dungeonRunToken={hold.runToken} dungeonSlot="hold" onVersionedCharacter={onVersionedCharacter}
            onDungeonWin={won} onDungeonLose={backToPrompt} onDungeonLeave={() => setDueling(false)} />;
    }
    if (dueling) {
        return <DungeonPetBattle key={`hold-pet-${attempt}`} character={character}
            encounter={{ kind: "dungeon-seal", runToken: hold.runToken, slot: "hold" }} enemyOwner={bossName}
            onVersionedCharacter={onVersionedCharacter} onWin={won} onLeave={backToPrompt} onCancel={() => setDueling(false)} sharedImages={sharedImages} />;
    }
    const duel = card ? "Card duel" : "beast duel";
    return (
        <div className="card expedition-ui expedition-sheet dungeon-boss-hold" role="dialog" aria-labelledby="dungeon-boss-hold-title">
            <ExpeditionHeading id="dungeon-boss-hold-title" icon={card ? 'cardHall' : 'petTamer'} label={bossName}>
                The {hold.name} rises
            </ExpeditionHeading>
            <p>Win the {duel} to break it, and the fight goes on. Each lost duel costs 20% of your max HP.</p>
            {lost && <p className="hint" role="status">You lost that duel. You can try again.</p>}
            <div className="expedition-actions">
                <button className="danger-button" onClick={onGiveUp}>Give up the fight</button>
                <button className="admin-button" onClick={() => setDueling(true)}>Start the {duel}</button>
            </div>
        </div>
    );
}
