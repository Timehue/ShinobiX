import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { capturePlayerSession } from '../authFetch';
import { isPlayerModel, matchesModelSelection, type PlayerModel } from '../lib/player-model';
import { readPlayerSaveSnapshot } from '../lib/save-api';
import { visiblePoll } from '../lib/poll';
import { recentModelRequest, rememberModelRequest, modelRequestOutcome } from '../lib/model-request-receipt';
import { useSectorModelArtBase, useWorldModelCreationAvailable } from '../lib/sector-obstacles';
import type { Character, VersionedCharacterCommit } from '../types/character';
import { Modal } from './ui/Modal';
import { ProfileModelPreview } from './ProfileModelPreview';
import { ProfileCombatPreview } from './ProfileCombatPreview';
import { ProfileModelCreation } from './ProfileModelCreation';
// A check the server finishes once the player closes the window, or how the last one ended.
import { checkText } from '../lib/model-check-text';
import { isPendingModelJob, isEndedModelJob, modelJobStages, modelMonthPattern as monthPattern,
    type PendingModelJob, type EndedModelJob } from '../../../shared/avatar-model-job';
import { readPlayerModelSlots } from '../../../shared/player-model-ref';
import { isModelWeapon, MODEL_MEDALLIONS, type ModelWeapon } from '../../../shared/model-medallions';

type Owned = PlayerModel & { month: string; combatWeapon?: ModelWeapon };
const retryMessage = 'Could not check model progress. Retrying…';
function monthLabel(month: string) {
    return new Date(month + '-01T00:00:00Z').toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function ProfileWorldModel({ character, canUploadAvatar, onVersionedCharacter, children }: {
    character: Character; canUploadAvatar: boolean; onVersionedCharacter: VersionedCharacterCommit;
    children: (makeModel: ReactNode, equipModel: ReactNode) => ReactNode;
}) {
    const [sameSession] = useState(capturePlayerSession);
    const enabled = useSectorModelArtBase();
    const creationEnabled = useWorldModelCreationAvailable();
    const equipped = isPlayerModel(character.playerModel) ? character.playerModel.assetId : '';
    const [view, setView] = useState<'create' | 'library' | null>(null);
    const open = view !== null;
    const [models, setModels] = useState<Owned[]>([]);
    const [pending, setPending] = useState<PendingModelJob | null>(null);
    const [ended, setEnded] = useState<EndedModelJob | null>(null);
    const [before, setBefore] = useState<string | null>(null);
    const [selected, select] = useState(equipped);
    const slots = readPlayerModelSlots(character.playerModelSlots, character.playerModel);
    const [selectedSlot, setSlot] = useState<1 | 2>(1);
    const slot = canUploadAvatar ? selectedSlot : 1;
    const accessibleSlots = canUploadAvatar ? slots : slots.slice(0, 1);
    const selectedModel = models.find(m => m.assetId === selected) ??
        accessibleSlots.find(m => m?.assetId === selected) ?? (selected === equipped ? character.playerModel : undefined);
    const selection = selected ? selectedModel : null;
    const [busy, setBusy] = useState(false);
    const [creationAvailable, setCreationAvailable] = useState(false);
    const [check, setCheck] = useState('');
    const [message, setMessage] = useState('');
    const request = useRef<AbortController | null>(null);
    const opener = useRef<HTMLButtonElement>(null);
    const browsing = useRef(false);
    const showReady = useCallback((model: Owned, receipt: boolean) => {
        setView(current => current && 'library');
        setCheck('');
        setEnded(null);
        if (!browsing.current) select(model.assetId);
        setMessage((receipt ? 'Your new world model' : 'This month’s model') + ' is ready to preview and equip.' +
            (receipt && isModelWeapon(model.combatWeapon) ? ' Spent one ' + MODEL_MEDALLIONS[model.combatWeapon].name + ' Medallion.' : ''));
    }, []);
    useEffect(() => () => { request.current?.abort(); }, []);
    const jobId = pending?.id;
    const jobMonth = pending?.month;
    useEffect(() => {
        if (!open || !jobId || !jobMonth) return;
        const controller = new AbortController();
        const stop = visiblePoll(async () => {
            if (!sameSession()) return;
            try {
                const res = await fetch('/api/avatar-model/jobs/' + jobId, {
                    headers: { 'x-player-name': character.name }, cache: 'no-store',
                    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]),
                });
                if (controller.signal.aborted || !sameSession()) return;
                if (res.status === 404 || res.status === 401) {
                    setPending(null);
                    setMessage('Model request unavailable. Reopen your library to refresh it.');
                    return;
                }
                if (!res.ok) throw new Error();
                const job = await res.json();
                if (controller.signal.aborted || !sameSession()) return;
                if (job.id !== jobId || job.month !== jobMonth) throw new Error();
                if (isPendingModelJob(job)) {
                    setPending(job);
                    setMessage(current => current === retryMessage ? '' : current);
                } else if (job.state === 'ready' && isPlayerModel(job.model)) {
                    const weapon: ModelWeapon | undefined = isModelWeapon(job.combatWeapon) ? job.combatWeapon : undefined;
                    const owned = { ...job.model, month: job.month, combatWeapon: weapon };
                    setModels(current => [owned, ...current.filter(m => m.assetId !== owned.assetId)]);
                    setPending(null);
                    rememberModelRequest(character.name, null);
                    showReady(owned, true);
                    return;
                } else if (isEndedModelJob(job)) {
                    setPending(null);
                    setEnded(job);
                    setMessage('');
                    return;
                } else throw new Error();
            } catch {
                if (!controller.signal.aborted && sameSession()) setMessage(retryMessage);
            }
        }, 12_000, 0.1);
        return () => {
            stop();
            controller.abort();
        };
    }, [open, jobId, jobMonth, character.name, sameSession, showReady]);
    // While the server finishes a check, refresh until the model starts (or the check ends).
    useEffect(() => {
        if (!open || check !== 'checking') return;
        return visiblePoll(() => change('list'), 15_000, 0.1);
    }, [open, check]); // eslint-disable-line react-hooks/exhaustive-deps
    async function change(action: 'list' | 'older' | 'equip', opening?: 'create' | 'library') {
        if (request.current || !sameSession()) return;
        const controller = new AbortController();
        request.current = controller;
        setBusy(true);
        setMessage('');
        try {
            const options = { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]),
                headers: { 'x-player-name': character.name, 'Content-Type': 'application/json' }, cache: 'no-store' as const };
            if (action === 'equip') {
                const res = await fetch('/api/avatar-model/equip?snapshot=1', {
                    ...options, method: 'POST', body: JSON.stringify({ assetId: selected || null,
                        ...(selected && slot === 2 ? { slot } : {}) }),
                });
                if (!res.ok) throw new Error(res.status === 404 ? 'That model is unavailable. Reopen the list to refresh it.' : 'Could not confirm the change. You can retry.');
                const save = await readPlayerSaveSnapshot<{ character: Character }>(await res.json(), character.name);
                if (controller.signal.aborted || !sameSession()) return;
                if (!Number.isSafeInteger(save._saveVersion) || !matchesModelSelection(save.character, selection, slot) || onVersionedCharacter(save.character, save._saveVersion) === false)
                    throw new Error('Your character changed. Reopen your profile to check the equipped model.');
                setMessage(selected ? 'World model equipped.' : 'Default character equipped.');
            } else {
                const search = new URLSearchParams();
                const recent = recentModelRequest(character.name);
                if (action === 'older' && before) search.set('before', before);
                else if (recent) search.set('recent', recent);
                const url = '/api/avatar-model/models' + (search.size ? '?' + search.toString() : '');
                const res = await fetch(url, options);
                if (!res.ok) throw new Error('Could not load your models. Reopen the list to try again.');
                const page = await res.json();
                if (!Array.isArray(page.models) || !page.models.every((m: Owned) => isPlayerModel(m) && monthPattern.test(m.month)) ||
                    !(page.before === null || typeof page.before === 'string' && monthPattern.test(page.before))) throw new Error('Could not read the model list.');
                if (controller.signal.aborted || !sameSession()) return;
                if (page.pending !== undefined && !isPendingModelJob(page.pending)) throw new Error('Could not read model progress.');
                if (page.ended !== undefined && !isEndedModelJob(page.ended)) throw new Error('Could not read the model result.');
                if (action === 'list') {
                    setCreationAvailable(page.creationAvailable === true);
                    setCheck(Object.hasOwn(checkText, page.check) ? page.check : '');
                    setEnded(page.ended ?? null);
                    rememberModelRequest(character.name, page.pending?.id ?? page.ended?.id ?? null);
                    // A request can finish while the player is away. Preview it
                    // without replacing their equipped model or chosen slot.
                    if (page.pending) setView(current => current && 'library');
                    else if (!page.ended && !page.check) {
                        const ready = recent && page.recentAssetId &&
                            page.models.find((m: Owned) => m.assetId === page.recentAssetId);
                        if (ready) showReady(ready, true);
                        else if ((opening === 'create' || check === 'checking') && !page.creationAvailable &&
                            page.models[0]?.month === new Date().toISOString().slice(0, 7)) showReady(page.models[0], false);
                    }
                }
                if (action === 'list' || page.pending) setPending(page.pending ?? null);
                setModels(current => action === 'older' ? [...current, ...page.models.filter((m: Owned) =>
                    !current.some(existing => m.assetId === existing.assetId))] : page.models);
                setBefore(page.before);
            }
        } catch (error) {
            if (!controller.signal.aborted && sameSession()) setMessage(error instanceof Error ? error.message : 'Could not reach the game server.');
        } finally {
            request.current = null;
            if (!controller.signal.aborted) {
                setBusy(false);
                if (!sameSession()) setMessage('Your session changed. Reopen your profile to check your model.');
            }
        }
    }
    function openPanel(next: 'create' | 'library', button: HTMLButtonElement) {
        opener.current = button;
        browsing.current = false;
        setView(next);
        if (request.current) return;
        setSlot(canUploadAvatar && equipped && slots[1]?.assetId === equipped ? 2 : 1);
        select(equipped || slots[0]?.assetId || '');
        setModels([]);
        setBefore(null);
        setPending(null);
        setEnded(null);
        setCreationAvailable(false);
        setCheck('');
        void change('list', next);
    }

    const makeModel = enabled && creationEnabled && canUploadAvatar &&
        <button type="button" className="sic-avatar-upload-button" aria-haspopup="dialog"
            onClick={event => openPanel('create', event.currentTarget)}>Make Model</button>;
    const slotCount = canUploadAvatar ? 2 : 1;
    const equipModel = (enabled || equipped) &&
        <div className="sic-stat">
            <span>World model</span>
            <strong>{slots.slice(0, slotCount).filter(Boolean).length}/{slotCount} slots saved</strong>
            <button type="button" className="profile-equip-model" aria-haspopup="dialog"
                onClick={event => openPanel('library', event.currentTarget)}>Equip Model</button>
        </div>;
    return <>
        {children(makeModel, equipModel)}
        <Modal open={open} size={view === 'create' ? 'md' : 'sm'} title={view === 'create' ? 'Make Model' : 'World model'}
            onClose={() => setView(null)} returnFocusRef={opener}>
          {open && <div className="profile-model-controls">
            {pending && <small role="status">{monthLabel(pending.month)} model · {modelJobStages[pending.state]}
                {pending.combatWeapon && ' · ' + MODEL_MEDALLIONS[pending.combatWeapon].name}</small>}
            {pending && <p>You can keep playing. Open <strong>Equip Model</strong> to check back.
                {pending.combatWeapon && ' We’ll use your medallion when the model is ready.'}</p>}
            {ended && <small role="status">{modelRequestOutcome(ended)}</small>}
            {check && !pending && <small role="status">{checkText[check]}</small>}
            {view === 'create' && creationAvailable && !pending && check !== 'checking' && <ProfileModelCreation name={character.name} backpack={character} onCreated={id => {
                if (id) rememberModelRequest(character.name, id);
                setCreationAvailable(false);
                setEnded(null);
                setView('library');
                void change('list', 'create');
            }} />}
            {view === 'create' && !creationAvailable && !pending && !busy && !message &&
                <p>Model creation is currently unavailable for this account.</p>}
            {view === 'library' && <>
            {canUploadAvatar && <div className="profile-model-slots" role="group" aria-label="Saved model slots">
                {([1, 2] as const).map(number => <button key={number} type="button" aria-pressed={slot === number}
                    disabled={busy} onClick={() => { browsing.current = true; setSlot(number); select(slots[number - 1]?.assetId ?? ''); }}>
                    Slot {number}{slots[number - 1] ? ' · saved' : ''}
                </button>)}
            </div>}
            <label>World character
                <select value={selected} disabled={busy} onChange={event => { browsing.current = true; select(event.target.value); }}>
                    <option value="">Default character</option>
                    {equipped && !models.some(m => m.assetId === equipped) && !accessibleSlots.some(m => m?.assetId === equipped) &&
                        <option value={equipped}>Current custom model</option>}
                    {accessibleSlots.map((model, index) => model && !models.some(m => m.assetId === model.assetId) &&
                        <option key={model.assetId} value={model.assetId}>Saved in Slot {index + 1}</option>)}
                    {models.map(m => <option key={m.assetId} value={m.assetId}>{monthLabel(m.month)}
                        {isModelWeapon(m.combatWeapon) ? ' · ' + MODEL_MEDALLIONS[m.combatWeapon].name : ''}</option>)}
                </select>
            </label>
            {before && <button type="button" disabled={busy} onClick={() => void change('older')}>Load older models</button>}
            {enabled && (!selected || selectedModel) &&
                <ProfileModelPreview key={selected} artBase={enabled} avatar={character.avatarImage || ''}
                    starterWorldModel={character.starterWorldModel} model={selected ? selectedModel : undefined} self />}
            {enabled && selected && selectedModel && <ProfileCombatPreview key={'combat-' + selected} model={selectedModel} />}
            <button type="button" disabled={busy || selection === undefined || matchesModelSelection(character, selection, slot)}
                onClick={() => void change('equip')}>Equip</button>
            </>}
            {(busy || message) && <small role="status">{busy ? 'Updating…' : message}</small>}
          </div>}
        </Modal>
    </>;
}
