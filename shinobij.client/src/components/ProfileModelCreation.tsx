import { useEffect, useRef, useState } from 'react';
import { modelJobIdPattern } from '../../../shared/avatar-model-job';
import { capturePlayerSession } from '../authFetch';
import { checkText } from '../lib/model-check-text';
import { MODEL_MEDALLIONS, MODEL_WEAPONS, type ModelWeapon } from '../../../shared/model-medallions';
import { heldUnits } from '../../../shared/stacked-materials';
import { useOwnAvatar } from '../lib/own-avatar';
import { SmallPortrait } from './SmallPortrait';
import type { Character } from '../types/character';

type Read = { summary: string; readToken: string };

/** Every 429 from the check or the start, in words a player can act on. */
function limitMessage(result: { error?: unknown; code?: unknown }) {
    if (result.code === 'RATE_LIMITED') return 'Too many tries at once. Wait a minute, then retry.';
    if (result.error === 'limit') return 'You have used today\'s portrait checks. Try again tomorrow (UTC).';
    if (result.error === 'daily') return 'Today\'s models are all taken. Try again tomorrow (UTC). Your model for this month is still yours.';
    return 'Model making is full for this month. Your model for this month is still yours.';
}

/** Starts from the authenticated saved portrait. An accepted portrait is submitted at once and uses the monthly slot. */
export function ProfileModelCreation({ name, backpack, onCreated }: {
    name: string; backpack: Pick<Character, 'inventory' | 'itemStacks' | 'avatarImage'>; onCreated: (id: string | null) => void;
}) {
    const [sameSession] = useState(capturePlayerSession);
    const picture = useOwnAvatar(backpack);
    const [weapon, chooseWeapon] = useState<ModelWeapon>();
    const selected = weapon && MODEL_MEDALLIONS[weapon];
    const missing = selected && !heldUnits(backpack, selected.id);
    const [read, setRead] = useState<Read | null>(null);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [startedAt, setStartedAt] = useState(0);
    const [now, setNow] = useState(0);
    const active = useRef<AbortController | null>(null);
    useEffect(() => () => active.current?.abort(), []);
    // A visible clock while the check runs, so a multi-minute wait reads as progress, not a hang.
    useEffect(() => {
        if (!busy) return;
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, [busy]);
    const elapsed = busy && now > startedAt ? Math.floor((now - startedAt) / 1000) : 0;

    async function submit() {
        if (active.current || missing || !sameSession()) return;
        const controller = new AbortController();
        active.current = controller;
        setBusy(true);
        // A failed submission keeps its accepted check, so the retry goes straight to the job.
        let accepted = read;
        setMessage(accepted ? 'Starting your model…' : checkText.checking);
        setStartedAt(Date.now());
        try {
            const headers = { 'Content-Type': 'application/json', 'x-player-name': name };
            // The server finishes the check and starts the model itself (up to two hours), so a page that
            // stops waiting here, or closes, loses nothing.
            const deadline = Date.now() + 30 * 60_000;
            for (;;) {
                const res = await fetch('/api/avatar-model/' + (accepted ? 'jobs' : 'read'), {
                    method: 'POST', headers, cache: 'no-store',
                    body: JSON.stringify(accepted ? { readToken: accepted.readToken, idempotencyKey: accepted.readToken }
                        : weapon ? { combatWeapon: weapon } : {}),
                    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(120_000)]),
                });
                const result = await res.json();
                if (controller.signal.aborted || !sameSession()) return;
                // The server finishes a started check and starts the model without this page (_auto-start.ts), so a
                // busy or briefly failing server means wait, never "it failed" (Mayari, 2026-11-25: an error was
                // shown while the check passed and the model built).
                const brief = res.status === 503 && (result.error === 'unavailable' || result.error === 'busy');
                if (!res.ok && !(brief && Date.now() < deadline)) {
                    if (result.error === 'read-expired') setRead(null);
                    if (result.error === 'medallion') {
                        setRead(null);
                        throw new Error('That medallion is missing. Refresh your backpack and try again.');
                    }
                    if (result.error === 'choice-locked') throw new Error('A portrait check has already started with another choice. Reopen World model to check its progress.');
                    if (result.error === 'weapon-unavailable') throw new Error('Weapon painting is unavailable. You still have your medallion and monthly model.');
                    // The server may have started the model between two portrait checks.
                    // Let the library identify the owner's job instead of submitting again.
                    if (res.status === 409 && result.error === 'quota') {
                        onCreated(null);
                        return;
                    }
                    if (res.status === 429) throw new Error(limitMessage(result));
                    if (result.error === 'read-expired') throw new Error('Your portrait check expired or your portrait changed. Check it again.');
                    if (result.error === 'failed') throw new Error(checkText.failed);
                    throw new Error('Something went wrong on our side. You can retry.');
                }
                if (res.ok && accepted && typeof result.jobId === 'string' && modelJobIdPattern.test(result.jobId)) {
                    onCreated(result.jobId);
                    return;
                }
                if (res.ok && !accepted && result.state === 'ready' && typeof result.summary === 'string' &&
                    typeof result.readToken === 'string' && modelJobIdPattern.test(result.readToken)) {
                    accepted = { summary: result.summary, readToken: result.readToken };
                    setRead(accepted);
                    setMessage('Accepted. Starting your model…');
                    continue;
                }
                if (res.ok && !accepted && result.state === 'declined') {
                    setMessage(checkText.declined);
                    return;
                }
                // A busy server is waited out like a pending check.
                if (!brief && (accepted || result.state !== 'pending')) throw new Error(checkText.failed);
                if (Date.now() >= deadline) throw new Error(checkText.checking);
                await new Promise<void>(resolve => {
                    const finish = () => { clearTimeout(timer); controller.signal.removeEventListener('abort', finish); resolve(); };
                    const timer = setTimeout(finish, 5000);
                    controller.signal.addEventListener('abort', finish, { once: true });
                });
                if (controller.signal.aborted || !sameSession()) return;
            }
        } catch (error) {
            if (!controller.signal.aborted) setMessage(error instanceof Error && error.name === 'Error' ? error.message : 'Connection interrupted. You can retry.');
        } finally {
            active.current = null;
            if (!controller.signal.aborted) {
                setBusy(false);
                if (!sameSession()) {
                    setRead(null);
                    setMessage('Your session changed. Reopen your profile to check your model.');
                }
            }
        }
    }
    return <div className="model-maker">
        <div className="model-picture">
            {picture && <span><SmallPortrait src={picture} name={name} alt="Your current portrait" loading="eager" /></span>}
            <p>Use a portrait that shows one character’s face and outfit. To change it, choose <strong>Upload avatar</strong> in Profile.</p>
        </div>
        {read && <p>{read.summary}</p>}
        <fieldset className="model-weapon-choice" aria-label="Combat weapon" disabled={busy || !!read}>
            <legend>How do you want to fight?</legend>
            <p>Your weapon stays with this model and only changes combat animations.</p>
            <div>
                <button type="button" aria-pressed={!weapon} onClick={() => chooseWeapon(undefined)}>
                    <img alt="" src="/badges/legacy-calloused-fist.webp" />
                    <strong>Unarmed</strong><small>No medallion needed</small>
                </button>
                {MODEL_WEAPONS.map(key => {
                    const { name, id, strike } = MODEL_MEDALLIONS[key];
                    const count = heldUnits(backpack, id);
                    return <button key={key} type="button" disabled={!count} aria-pressed={key === weapon}
                        aria-label={`${name} Medallion, ${count} owned`} aria-description={`Use ${strike}.`} onClick={() => chooseWeapon(key)}>
                        <img alt="" src={`/items/${id}-v1.webp`} />
                        <strong>{name}</strong><span>{strike.replace(/^an? /, '')}</span><small>{count} owned</small>
                    </button>;
                })}
            </div>
        </fieldset>
        {selected && <details className="model-weapon-examples">
            <summary>{selected.name} design examples</summary>
            <img key={weapon} src={`/combat/medallions/${weapon}-v1.webp`} width={704} height={208} loading="lazy"
                alt={`${selected.name} designs echo the ice crystals and copper feathers on two characters’ armor.`} />
        </details>}
        <p className="model-weapon-note" aria-live="polite">{selected
            ? <>We’ll design your weapon to match your portrait. You’ll spend <strong>one {selected.name} Medallion</strong> only when your model is ready.</>
            : <>Your basic attack is a punch. Find medallions in Relic Dungeons or earn them from weekly and world bosses.</>}</p>
        <p><small>One model per month (UTC). You can’t cancel once you start. Failed attempts don’t count.</small></p>
        <button type="button" disabled={busy || !!missing} onClick={() => void submit()}>{busy ? read ? 'Starting…' : 'Checking…' : read ? 'Retry' : 'Check portrait'}</button>
        {message && <small role="status">{message}</small>}
        {elapsed > 0 && <small aria-hidden="true"> {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}</small>}
    </div>;
}
