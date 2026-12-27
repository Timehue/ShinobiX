import type { CSSProperties } from 'react';
import { journeyNextXp, type wildLevelForecast, type JourneyExperience } from '../../../../shared/first-pact-experience';
import { SHOWDOWN_ELEMENT_BEATS } from '../../../../shared/pet-showdown-contract';

type Forecast = ReturnType<typeof wildLevelForecast>;
export function WildTrainingPreview({ forecast, element, opponent }: { forecast: Forecast; element?: string; opponent?: string }) {
    const { level, xp, levelUp, above } = forecast;
    const advantage = element && opponent && SHOWDOWN_ELEMENT_BEATS[element] === opponent;
    const danger = element && opponent && SHOWDOWN_ELEMENT_BEATS[opponent] === element;
    return <div className="pact-wild-forecast" aria-live="polite">
        <span>Wild Lv {level}</span>
        <strong>{xp ? '+' + xp.toLocaleString('en-US') + ' XP on a win' : 'Training limit reached'}</strong>
        {levelUp && <small>A win earns a level.</small>}
        {above >= 5 && <small>It is {above} levels above this companion.</small>}
        {advantage && <small className="pact-advantage">Your {element} arts hit {opponent} harder.</small>}
        {danger && <small>Watch for {opponent} arts. They hit {element} harder.</small>}
    </div>;
}

/** Forecast for a fighter. Reserves have to enter the field to earn it.
 * Only the solid part of the bar is already earned. */
export function JourneyWinPreview({ gain, reserve }: { gain?: JourneyExperience; reserve?: boolean }) {
    if (!gain) return null;
    const levelUp = gain.to > gain.from;
    const award = '+' + gain.gained.toLocaleString('en-US') + ' XP';
    if (reserve) return <small className="pact-reserve-xp">
        {levelUp ? 'Lv ' + gain.from + ' → ' + gain.to : award} on win
    </small>;
    const max = journeyNextXp(gain.from);
    return <span className="pact-win-xp">
        <b>{award} on win{levelUp && ' · Lv ' + gain.to}</b>
        <span className="pact-win-track" role="meter" aria-label="Current journey XP"
            aria-valuemin={0} aria-valuemax={max} aria-valuenow={gain.before}>
            <i style={{ width: 100 * gain.before / max + '%' }}/>
            <i style={{ width: 100 * Math.min(gain.gained,max - gain.before) / max + '%' }}/>
        </span>
    </span>;
}

export function JourneyExperienceBar({ level, xp, limit, gain }: {
    level: number; xp: number; limit: number; gain?: JourneyExperience;
}) {
    const max = journeyNextXp(level);
    const capped = level >= limit;
    const percentage = capped ? 100 : Math.floor(100 * xp / max);
    const value = capped ? level >= 100 ? 'Max level' : level === 99 ? 'Win the final' : 'Route limit'
        : xp.toLocaleString('en-US') + ' / ' + max.toLocaleString('en-US');
    const leveled = gain && gain.to > gain.from;
    const start = gain ? 100 * gain.before / journeyNextXp(gain.from) : percentage;
    return <div className="pact-xp" data-gain={gain && (leveled && !capped ? 'level' : 'xp')}>
        <b>XP</b>
        <div role="meter" aria-label="Journey experience" aria-valuemin={0} aria-valuemax={max}
            aria-valuenow={capped ? max : xp} aria-valuetext={value}>
            <i style={{width: percentage + '%', '--pact-before': start + '%'} as CSSProperties}/>
        </div>
        <span>{value}</span>
    </div>;
}
