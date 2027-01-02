import { useLayoutEffect, useRef, useState } from "react";
import { gameConfirm } from "../components/GameAlert";
import { pendingTreasuryGifts, postTreasuryGift, type TreasuryGift, type TreasuryOwner } from "./treasury-gifts";

export function useTreasuryGifts(owner: TreasuryOwner, open: boolean, taxLabel: string) {
    const { kind, player, name } = owner;
    const visit = useRef(0);
    const lock = useRef(false);
    const approval = useRef<AbortController | null>(null);
    const [busy, setBusy] = useState<"" | "currency" | "item">("");
    useLayoutEffect(() => () => {
        visit.current++;
        approval.current?.abort();
    }, [kind, player, name]);
    useLayoutEffect(() => { if (!open) approval.current?.abort(); }, [open]);
    const pending = open && !busy ? pendingTreasuryGifts(owner) : [];

    async function send(gift: TreasuryGift, label: string, retryId?: string) {
        if (!open || lock.current) return;
        const epoch = visit.current;
        const currency = "currency" in gift;
        const description = currency ? `${gift.amount.toLocaleString()} ${label}` : label;
        const taxed = currency && gift.currency !== "honorSeals";
        const net = taxed ? Math.max(1, Math.floor(gift.amount * (1 - Number.parseInt(taxLabel, 10) / 100))) : 0;
        const levy = taxed ? ` They receive ${net.toLocaleString()} after the ${taxLabel} transit levy.` : "";
        const retry = retryId ? " This finishes the original gift if it has not already arrived." : "";
        const action = retryId ? "Retry" : "Send";
        lock.current = true;
        approval.current = new AbortController();
        setBusy(currency ? "currency" : "item");
        try {
            const confirmed = await gameConfirm(`${action} ${description} from the ${kind} treasury to ${gift.recipientName}?${levy}${retry}`, { confirmLabel: action, signal: approval.current.signal });
            if (!confirmed || visit.current !== epoch) return;
            const result = await postTreasuryGift(owner, gift, retryId);
            if (visit.current === epoch) return result;
        } catch (error) {
            if (visit.current === epoch) alert(error instanceof Error ? error.message : "Transfer unconfirmed. Check the pending gift.");
        } finally {
            approval.current = null;
            lock.current = false;
            setBusy("");
        }
    }
    return { send, pending, busy };
}
