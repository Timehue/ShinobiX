import { playPetSfx, primePetSfx } from "../../lib/pet-sfx";
import { HollowGateEventDialog } from './HollowGateEventDialog';

type HollowGateBossCinematicProps = {
    mode: "entrance" | "victory";
    title: string;
    eyebrow: string;
    body: string;
    runSummary?: string;
    image: string;
    actionLabel: string;
    onContinue: () => void;
    onEmergencyForfeit: () => void;
    exitPending?: boolean;
    /** An optional second choice, such as taking the deep stair. */
    secondaryLabel?: string;
    onSecondary?: () => void;
};

export function HollowGateBossCinematic({
    mode,
    title,
    eyebrow,
    body,
    runSummary,
    image,
    actionLabel,
    onContinue,
    onEmergencyForfeit,
    exitPending = false,
    secondaryLabel,
    onSecondary,
}: HollowGateBossCinematicProps) {
    const continueWithSting = () => {
        primePetSfx();
        playPetSfx(mode === "victory" ? "victory" : "crit");
        onContinue();
    };

    return (
        <HollowGateEventDialog className="hg-boss-dialog" mode={mode} titleId={`hg-boss-${mode}-title`} descriptionId={`hg-boss-${mode}-body`} busy={exitPending}>
            <section
                className="hg-boss-cinematic"
            >
                <img className="hg-boss-cinematic__art" src={image} alt="" />
                <div className="hg-boss-cinematic__veil" aria-hidden="true" />
                <div className="hg-boss-cinematic__embers" aria-hidden="true" />
                <div className="hg-boss-cinematic__copy">
                    <p className="hg-boss-cinematic__eyebrow">{eyebrow}</p>
                    <h2 id={`hg-boss-${mode}-title`}>{title}</h2>
                    <p id={`hg-boss-${mode}-body`}>{body}</p>
                    {runSummary && <details className="hg-run-summary">
                        <summary>Floor summary</summary>
                        <dl>{runSummary.split('\n').map(line => {
                            const split = line.indexOf(': ');
                            return split < 0 ? null : <div key={line}>
                                <dt>{line.slice(0, split)}</dt><dd>{line.slice(split + 2)}</dd>
                            </div>;
                        })}</dl>
                    </details>}
                    <div className="hg-boss-cinematic__actions">
                        <button autoFocus disabled={exitPending} className="hg-boss-cinematic__primary" onClick={continueWithSting}>
                            {actionLabel}
                        </button>
                        {secondaryLabel && onSecondary && (
                            <button type="button" disabled={exitPending} onClick={onSecondary}>{secondaryLabel}</button>
                        )}
                        <button
                            className="danger-button"
                            type="button"
                            disabled={exitPending}
                            onClick={onEmergencyForfeit}
                            title="Ends the run as a defeat if the encounter cannot continue."
                        >
                            {exitPending ? "Settling run…" : "Emergency forfeit"}
                        </button>
                    </div>
                </div>
            </section>
        </HollowGateEventDialog>
    );
}
