import type { DuelChallenge } from "../../../App";
import { GiColiseum } from "../../../components/icons/LightweightGameIcons";

type SparRequestsProps = {
    requests: DuelChallenge[];
    pet?: boolean;
    onAccept?: (challenge: DuelChallenge) => void;
    onDecline: (challenge: DuelChallenge) => void;
};

export function SparRequests({ requests, pet, onAccept, onDecline }: SparRequestsProps) {
    return requests.map(challenge => (
        <div className="summary-box" key={challenge.id}>
            <strong>{challenge.fromName}</strong>
            {pet ? (challenge.arenaMatch ? " invited you to Warfront." : " sent a retired pet challenge. Start a new spar in Pet Arena.") : <p>Casual spar request to {challenge.toName}</p>}
            <div className="menu">
                {(!pet || challenge.arenaMatch) && <button disabled={!onAccept} onClick={() => onAccept?.(challenge)}>
                    {pet ? <><GiColiseum aria-hidden="true" /> Choose Warfront team</> : "Accept spar"}
                </button>}
                <button className="danger-button" onClick={() => onDecline(challenge)}>Decline</button>
            </div>
        </div>
    ));
}
