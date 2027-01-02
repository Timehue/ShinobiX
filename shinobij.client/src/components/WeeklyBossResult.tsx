import React from 'react';
import { BattleResultDialog } from "./BattleResultDialog";

export function WeeklyBossResult({settleState, settleResult, onRetry, onExit, exitLabel}: {
    settleState:'idle'|'pending'|'settled'|'failed';
    settleResult:unknown;
    onRetry:()=>void;
    onExit:()=>void;
    exitLabel:string;
}): React.JSX.Element {
    const receipt=settleResult as {dealt?:number}|null;
    const confirmed=settleState==='settled';

    return <BattleResultDialog step={settleState} title={confirmed ? 'Damage recorded' : 'Assault ended'}>
        {confirmed && typeof receipt?.dealt==='number' ? <>
            <p role="status">You dealt <strong>{receipt.dealt.toLocaleString()}</strong> damage this run. Your contribution is banked to this week&apos;s leaderboard.</p>
            <p>Boss health: <strong>Unlimited</strong>. Use your remaining attempts before the event timer ends.</p>
        </> : settleState==='failed' ? <p role="status">Your damage hasn&apos;t been confirmed. Press Retry saving result to record this attempt.</p> : <p role="status">Saving your damage to this week&apos;s leaderboard…</p>}
        {settleState==='failed' && <button onClick={onRetry}>Retry saving result</button>}
        <button disabled={!confirmed} onClick={onExit}>{exitLabel}</button>
        {settleState==='failed' && <button onClick={onExit}>Leave without confirmation</button>}
    </BattleResultDialog>;
}
