import { useMemo } from "react";
import type { Pet } from "../types/pet";
import { petDisplayName } from "../lib/pet";
import { petLevelProgress } from "../lib/pet-level-progress";

export function PetLevelProgress({ pet }: { pet: Pet }) {
    const { level, capped, current, target, remaining, points, milestone } = useMemo(() => petLevelProgress(pet), [pet]);
    return <div className="pet-level-progress">
        <div className="pet-level-progress-heading">
            <strong>Level {level}</strong>
            <span className="pet-xp-line">XP {capped ? "MAX" : `${current}/${target}`}</span>
        </div>
        <progress aria-label={`${petDisplayName(pet)} level progress`} max={target} value={current}
            aria-valuetext={capped ? "Max level" : `${remaining} XP to level ${level + 1}`} />
        {!capped && <span>{remaining.toLocaleString()} XP to level {level + 1} · +{points} Growth Points</span>}
        {milestone && <span className="pet-level-milestone">
            <strong>Lv {milestone.level} · {milestone.names.join(" · ")}</strong>
            {milestone.level > level + 1 && <> · {milestone.xp.toLocaleString()} XP away</>}
        </span>}
    </div>;
}
