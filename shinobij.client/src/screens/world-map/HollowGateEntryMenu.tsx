import { useEffect, useState } from 'react';
import type { HollowGateEventConfig } from '../../types/character';
import { GameArtIcon } from '../../components/GameArtIcon';
import { Modal } from '../../components/ui/Modal';
import { ExpeditionHeading } from '../../components/underground/ExpeditionUI';
import '../../components/shrine.css';
import { TrailInvite } from '../../components/TrailInvite';

/** The map owns admission and overlay state; this leaf renders the gate choices. */
export function HollowGateEntryMenu({ playerName, hollowGateEventConfig, onEnterHollowGateEvent, onEnterHollowGate, onEnterCatacombs, onClose, onShowAttunement }: {
    playerName: string;
    hollowGateEventConfig?: HollowGateEventConfig | null;
    onEnterHollowGateEvent?: (config: HollowGateEventConfig) => void;
    onEnterHollowGate?: (relayCode?: string) => void;
    onEnterCatacombs: () => void;
    onClose: () => void;
    onShowAttunement: () => void;
}) {
    // What the server says of this player's Catacombs: a run still open (and when it ends), or the mode closed.
    const [catacombs, setCatacombs] = useState<{ inRun?: boolean; minutes?: number; closed?: boolean }>({});
    useEffect(() => {
        let alive = true;
        void import('../../lib/catacombs-api').then((api) => api.fetchCatacombsParty(playerName))
            .then(({ entry }) => { if (alive) setCatacombs({
                inRun: !!entry.activeRunId, closed: entry.closed,
                minutes: entry.activeRunEndsAt ? Math.max(1, Math.round((entry.activeRunEndsAt - Date.now()) / 60_000)) : 0,
            }); })
            .catch(() => { /* offline: the plain entry still leads in */ });
        return () => { alive = false; };
    }, [playerName]);
    const inRun = !!catacombs.inRun;
    const [relayCode, setRelayCode] = useState('');
    const event = hollowGateEventConfig;
    const floors = Math.max(1, event?.maxFloor ?? 1);
    return (
        <Modal open bare ariaLabel="The Hollow Gate" onClose={onClose} size="md" className="shrine-entry">
            <section className="expedition-ui shrine-doors">
                <header>
                    <ExpeditionHeading label="Shrine of the broken torii" icon="gate">The Hollow Gate</ExpeditionHeading>
                </header>
                {event?.active && (
                    <button type="button" className="shrine-route" onClick={() => { onClose(); onEnterHollowGateEvent?.(event); }}>
                        <GameArtIcon kind="crown" size={31} />
                        <span>Event · {event.label || "Event Gate"}
                            <small>{floors} {floors === 1 ? "floor" : "floors"}{event.bossName && " · " + event.bossName}
                                {event.keyCost === 0 ? " · Free entry" : " · 1 Key"}</small>
                        </span>
                    </button>
                )}
                <TrailInvite player={playerName} value={relayCode} change={setRelayCode} />
                <div className="shrine-admission expedition-actions">
                    <span><GameArtIcon kind="key" size={24} /> 1 Hollow Gate Key per player</span>
                    <button type="button" onClick={() => { onClose(); onEnterHollowGate?.(relayCode || undefined); }}>
                        {relayCode ? 'Enter with party' : 'Enter the shrine'}
                    </button>
                </div>
                <button type="button" className="shrine-route shrine-crypt" data-testid="hollow-gate-catacombs"
                    onClick={() => { onClose(); onEnterCatacombs(); }}>
                    <span>{inRun ? "Return to your Catacombs run" : "The Catacombs"}
                        <small>{inRun ? "Run in progress" + (catacombs.minutes ? " · about " + catacombs.minutes + " min left" : "")
                            : catacombs.closed ? "Closed for now" : "Party of 2 or 3 · Level 50 · 30 minutes"}</small>
                    </span>
                </button>
                <footer className="expedition-actions">
                    <button type="button" className="secondary" onClick={() => { onClose(); onShowAttunement(); }}>
                        <GameArtIcon kind="hollowShard" size={24} /> Shrine attunement
                    </button>
                    <button type="button" className="secondary" onClick={onClose}>Cancel</button>
                </footer>
            </section>
        </Modal>
    );
}
