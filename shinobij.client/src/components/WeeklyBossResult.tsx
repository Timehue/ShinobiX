import React from 'react';

export function WeeklyBossResult({settleState, settleResult, onRetry, onExit, exitLabel}: {
    settleState:'idle'|'pending'|'settled'|'failed';
    settleResult:unknown;
    onRetry:()=>void;
    onExit:()=>void;
    exitLabel:string;
}): React.JSX.Element {
    const receipt=settleResult as {dealt?:number; scoreExpired?:boolean; closed?:boolean; attemptsUsed?:number}|null;
    const expired = settleState === 'settled' && receipt?.scoreExpired === true;
    const dealt = receipt?.dealt;
    const confirmed = settleState === 'settled' && !expired && typeof dealt === 'number' && Number.isSafeInteger(dealt) && dealt >= 0;
    const failed = settleState === 'failed' || (settleState === 'settled' && !expired && !confirmed);

    return <div className="battle-ended-overlay"><div className="card battle-ended-card" role="dialog" aria-modal="true" aria-labelledby="weekly-boss-result-title">
        <h2 id="weekly-boss-result-title">{confirmed ? 'Damage recorded' : 'Assault ended'}</h2>
        {expired ? <p>The event ended before this attempt reached the leaderboard. No new points were added.</p> : confirmed ? <>
            <p>You dealt <strong>{dealt.toLocaleString()}</strong> damage this run. {dealt > 0 ? "Your contribution is banked to this week's leaderboard." : "No points were added to the leaderboard."}</p>
            <p>Boss health: <strong>Unlimited</strong>. {receipt?.closed ? 'This event has ended.' : (receipt?.attemptsUsed ?? 0) >= 3 ? 'You used all three attempts.' : 'Use your remaining attempts before the event timer ends.'}</p>
        </> : failed ? <p>Your damage hasn&apos;t been confirmed. Press Retry saving result to record this attempt.</p> : <p>Saving your damage to this week&apos;s leaderboard…</p>}
        {failed && <button className="start-primary-btn" onClick={onRetry}>Retry saving result</button>}
        <button className="start-primary-btn" disabled={!confirmed && !expired} onClick={onExit}>{exitLabel}</button>
        {failed && <button className="start-primary-btn start-primary-btn--muted" onClick={onExit}>Leave without confirmation</button>}
    </div></div>;
}
