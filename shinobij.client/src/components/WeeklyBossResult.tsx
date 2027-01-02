import React from 'react';
import { BattleResultDialog } from "./BattleResultDialog";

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

    return <BattleResultDialog step={settleState} title={confirmed ? 'Damage recorded' : 'Assault ended'}>
        {expired ? <p role="status">The event ended before this attempt reached the leaderboard. No new points were added.</p> : confirmed ? <>
            <p role="status">You dealt <strong>{dealt.toLocaleString()}</strong> damage this run. {dealt > 0 ? "Your contribution is banked to this week's leaderboard." : "No points were added to the leaderboard."}</p>
            <p>Boss health: <strong>Unlimited</strong>. {receipt?.closed ? 'This event has ended.' : (receipt?.attemptsUsed ?? 0) >= 3 ? 'You used all three attempts.' : 'Use your remaining attempts before the event timer ends.'}</p>
        </> : failed ? <p role="status">Your damage hasn&apos;t been confirmed. Press Retry saving result to record this attempt.</p> : <p role="status">Saving your damage to this week&apos;s leaderboard…</p>}
        {failed && <button onClick={onRetry}>Retry saving result</button>}
        <button disabled={!confirmed && !expired} onClick={onExit}>{exitLabel}</button>
        {failed && <button onClick={onExit}>Leave without confirmation</button>}
    </BattleResultDialog>;
}
