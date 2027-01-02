import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {WeeklyBossResult} from './WeeklyBossResult';
function render(state:'pending'|'failed'|'settled', receipt:unknown=null){
    return renderToStaticMarkup(createElement(WeeklyBossResult,{settleState:state,settleResult:receipt,onRetry(){},onExit(){},exitLabel:'Return to World Map'}));
}
test('an unconfirmed weekly result offers retry and does not present the normal return as ready',()=>{
    assert.match(render('pending'),/<button[^>]*disabled=""[^>]*>Return to World Map/);
    const failed=render('failed');
    assert.match(failed,/Retry saving result/);assert.match(failed,/Leave without confirmation/);
    assert.match(failed,/<button[^>]*disabled=""[^>]*>Return to World Map/);
    assert.doesNotMatch(failed,/Damage recorded/);
});
test('weekly results show an uncapped score without a defeat claim even with legacy health data',()=>{
    const paid=render('settled',{dealt:17127,boss:{hpRemaining:0,broken:true}});
    assert.match(paid,/17,127/);assert.match(paid,/Damage recorded/);
    assert.match(paid,/Unlimited/);assert.doesNotMatch(paid,/Broken|0 HP|Falters/);
    assert.doesNotMatch(paid,/disabled=""|taken off/);
});

test('closed and zero-damage receipts never promise another fight or a leaderboard place', () => {
    const closed = render('settled', { dealt: 12, closed: true });
    assert.match(closed, /event has ended/);
    assert.doesNotMatch(closed, /Use your remaining attempts/);
    const zero = render('settled', { dealt: 0 });
    assert.match(zero, /No points were added/);
    assert.doesNotMatch(zero, /contribution is banked/);
    const last = render('settled', { dealt: 7, attemptsUsed: 3 });
    assert.match(last, /used all three attempts/);
    assert.doesNotMatch(last, /Use your remaining attempts/);
});

test('a closed event refusal is final and never claims new damage or offers another submission', () => {
    const result = render('settled', { scoreExpired: true });
    assert.match(result, /event ended before/);
    assert.doesNotMatch(result, /Retry saving|Damage recorded|Saving your|disabled=""/);
});

test('an incomplete final receipt can be retried without a false damage confirmation', () => {
    for (const receipt of [null, {}, { dealt: -1 }, { dealt: 0.25 }]) {
        const result = render('settled', receipt);
        assert.match(result, /Retry saving result/);
        assert.doesNotMatch(result, /Damage recorded|Saving your damage/);
    }
});
