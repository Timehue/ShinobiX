import { useRef, useState } from 'react';
import { makeId } from '../../lib/utils';
import { playPetSfx } from '../../lib/pet-sfx';
import { requireServerSettlement } from '../../lib/server-settlement-gate';
import { purchaseShopItem } from '../../lib/shop-purchase-api';
import type { Character } from '../../types/character';
import type { Pet } from '../../types/pet';
import { journeyTreat, orderError, treatXp, type JourneySupply } from './journey-supplies';

type Order = { itemId: string; qty: number; requestId: string };
type Receipt = { id: string; quantity: number; total: number };
type Treat = { petId: string; name: string; requestId: string };

// The order belongs to the journey. Closing a sheet during a slow purchase must
// neither interrupt delivery nor let a second press debit the same order twice.
export function useJourneyOrder(character: Character, commit?: (next: Character, version: number) => boolean) {
    const sending = useRef(false);
    const [busy, setBusy] = useState(false);
    const [unconfirmed, setUnconfirmed] = useState<Order>();
    const [receipt, setReceipt] = useState<Receipt>();
    const [error, setError] = useState('');
    const [pendingTreat, setPendingTreat] = useState<Treat>();
    const [given, setGiven] = useState('');
    function clear() {
        setReceipt(undefined);
        setGiven('');
        setError('');
    }
    async function feed(pet?: Pet) {
        if (sending.current || unconfirmed) return;
        if (!pendingTreat && (!pet || journeyTreat(pet,Date.now()).reason)) return;
        const treat = pendingTreat ?? {
            petId: pet!.id, name: pet!.nickname || pet!.name, requestId:'pet-'+makeId().replace(/[^A-Za-z0-9_-]/g, ''),
        };
        sending.current = true;
        setBusy(true);
        clear();
        try {
            const response = await fetch('/api/pet/progress', {
                method:'POST', headers:{ 'Content-Type':'application/json' }, signal:AbortSignal.timeout(20_000),
                body:JSON.stringify({playerName:character.name, action:'feed', itemId:'pet-treat', petId:treat.petId, requestId:treat.requestId}),
            });
            const data = await response.json();
            if (!response.ok && response.status < 500 && typeof data?.error === 'string') {
                setPendingTreat(undefined);
                setError(data.error);
                playPetSfx('uiDenied');
                return;
            }
            if (!response.ok || data?.character?.name !== character.name || !Number.isSafeInteger(data?._saveVersion)
                || data.pet?.id !== treat.petId) {
                setPendingTreat(treat);
                return;
            }
            commit?.(data.character, data._saveVersion);
            setPendingTreat(undefined);
            setGiven(treat.name + ' ate a Treat and gained ' + treatXp + ' real-world XP.');
            playPetSfx('uiConfirm');
        } catch {
            setPendingTreat(treat);
        } finally {
            sending.current = false;
            setBusy(false);
        }
    }
    async function rename(pet: Pet, nickname: string) {
        if (sending.current) return false;
        sending.current = true;
        setBusy(true);
        clear();
        try {
            const response = await fetch('/api/pet/progress', {
                method:'POST', headers:{ 'Content-Type':'application/json' }, signal:AbortSignal.timeout(20_000),
                body:JSON.stringify({playerName:character.name, action:'nickname', petId:pet.id, nickname, requestId:'pet-'+makeId().replace(/[^A-Za-z0-9_-]/g, '')}),
            });
            const data = await response.json();
            if (!response.ok || data?.character?.name !== character.name || !Number.isSafeInteger(data?._saveVersion)) {
                setError(typeof data?.error === 'string' ? data.error : 'The new name was not saved. Try again.');
                return false;
            }
            commit?.(data.character, data._saveVersion);
            playPetSfx('uiConfirm');
            return true;
        } catch {
            setError('The new name could not be confirmed. Reopen Party to check before you try again.');
            return false;
        } finally {
            sending.current = false;
            setBusy(false);
        }
    }
    async function buy(line: JourneySupply, quantity: number) {
        if (sending.current || !requireServerSettlement('shopPurchase', setError)) return;
        if (!unconfirmed && (!line.stocked || !Number.isInteger(quantity) || quantity < 1 || quantity > line.maximum)) return;
        const order = unconfirmed ?? { requestId: makeId().replaceAll('.', '-'), itemId: line.item.id, qty: quantity };
        sending.current = true;
        setBusy(true);
        clear();
        try {
            const { response, result } = await purchaseShopItem({ playerName: character.name, ...order });
            if (!response.ok && response.status < 500 && result?.error) {
                setError(orderError(result.error));
                setUnconfirmed(undefined);
                playPetSfx('uiDenied');
                return;
            }
            if (!result?.character || result.purchase.currency !== 'ryo') {
                setUnconfirmed(order);
                return;
            }
            const { id, qty, totalCost } = result.purchase;
            setUnconfirmed(undefined);
            setReceipt({ id, quantity: qty, total: totalCost });
            commit?.(result.character, result._saveVersion);
            playPetSfx('sealClose');
        } catch {
            // A lost acknowledgement can be replayed by request ID. Never infer a new
            // wallet or inventory from the requested quantity.
            setUnconfirmed(order);
        } finally {
            sending.current = false;
            setBusy(false);
        }
    }
    return { buy, rename, busy, unconfirmed, receipt, error, clear, feed, pendingTreat, given };
}
