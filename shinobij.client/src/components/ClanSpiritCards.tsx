/*
 * The four clan spirits as cards in the fight's jutsu bar (no new panel), in
 * the same card markup as the jutsu and weapon cards. Shown only to a fighter
 * whose clan won a Summoning Contract. Picking one arms the summon; the fighter
 * confirms by clicking their own ninja, like the pet. Each call spends one of the
 * contract's uses; the badge shows the uses left.
 */
import { CLAN_SPIRIT_INFO, CLAN_SPIRIT_FIELD_ROUNDS, CLAN_SPIRIT_SUMMON_AP } from "../../../shared/clan-spirits";
import { clanSpiritArtFor } from "../../../shared/clan-spirit-art";
import { CLAN_SCROLL_USES } from "../../../shared/clan-jutsu";

type Props = {
    armedId: string | null;
    disabled: boolean;
    /** why the cards are disabled: shown on the card (touch has no tooltip) */
    reason: string | null;
    /** uses left of the contract, or null when the server sealed none */
    uses: number | null;
    onPick: (id: string) => void;
};

export function ClanSpiritCards({ armedId, disabled, reason, uses, onPick }: Props) {
    return (
        <>
            {CLAN_SPIRIT_INFO.map(spirit => {
                const armed = armedId === spirit.id;
                const art = clanSpiritArtFor(spirit.id).portrait;
                return (
                    <div key={spirit.id} className={`combat-jutsu-card-wrap clan-spirit-card${armed ? " selected-action" : ""}`}>
                        {uses !== null && <span className="combat-cd-badge">{uses}/{CLAN_SCROLL_USES}</span>}
                        <button type="button"
                            className={`combat-jutsu-button${armed ? " selected-action" : ""}`}
                            aria-pressed={armed}
                            disabled={disabled}
                            title={`${spirit.name}, ${spirit.title}. ${spirit.blurb} ${CLAN_SPIRIT_SUMMON_AP} AP, ${CLAN_SPIRIT_FIELD_ROUNDS} rounds, once per fight. Each call uses 1 of the contract's ${CLAN_SCROLL_USES} uses.${reason ? ` ${reason}` : ""}`}
                            onClick={() => onPick(spirit.id)}>
                            <span className="combat-jutsu-thumb"><img src={art} alt="" draggable={false} /></span>
                            <span className="combat-jutsu-name">{spirit.name}</span>
                            <span className="combat-jutsu-info">{reason ?? `${CLAN_SPIRIT_SUMMON_AP} AP | Spirit | ${CLAN_SPIRIT_FIELD_ROUNDS} rounds`}</span>
                        </button>
                    </div>
                );
            })}
        </>
    );
}
