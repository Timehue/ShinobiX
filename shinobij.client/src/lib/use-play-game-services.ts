import { useEffect, useLayoutEffect, useRef } from "react";
import type { GameConfirmOptions } from "../components/GameAlert";
import type { GameToastOptions } from "../components/GameToast";
import type { Character, VersionedCharacterCommit } from "../types/character";
import {
    claimPlayRewardPurchase,
    describePlayRewardBundle,
    onPlayRewardPurchases,
    playRewardLabelForProduct,
    recordServerConfirmedPlayEvent,
    type PlayRewardPurchase,
} from "./google-play-games";

type Confirm = (message: string, options?: GameConfirmOptions) => Promise<boolean>;
type Toast = (message: string, options?: GameToastOptions) => void;

/** Keep Play Games callbacks at the app boundary while the native bridge owns receipts. */
export function usePlayGameServices(
    character: Character | null,
    commitVersionedCharacter: VersionedCharacterCommit,
    confirm: Confirm,
    toast: Toast,
): void {
    const sessionRef = useRef<{ owner: string } | null>(null);
    const commitRef = useRef(commitVersionedCharacter);
    const confirmRef = useRef(confirm);
    const toastRef = useRef(toast);
    const pendingPurchasesRef = useRef<PlayRewardPurchase[]>([]);
    const activeTokensRef = useRef(new Set<string>());
    const claimBusyRef = useRef(false);
    const drainPurchasesRef = useRef<(() => Promise<void>) | null>(null);

    const playerName = character?.name;
    const currentProgress = character?.level;
    useEffect(() => {
        if (!playerName || typeof currentProgress !== "number"
            || !Number.isSafeInteger(currentProgress) || currentProgress < 1) return;
        void recordServerConfirmedPlayEvent("progress_update", { currentProgress });
    }, [playerName, currentProgress]);

    // Leaving the app screen or switching accounts invalidates both the
    // outstanding prompt and any reply, even on a return to the same name.
    useLayoutEffect(() => {
        sessionRef.current = playerName ? { owner: playerName } : null;
        return () => { sessionRef.current = null; };
    }, [playerName]);

    async function drainPurchases(): Promise<void> {
        const session = sessionRef.current;
        if (claimBusyRef.current || !session) return;
        const { owner } = session;
        claimBusyRef.current = true;
        try {
            while (sessionRef.current === session && pendingPurchasesRef.current.length > 0) {
                const purchase = pendingPurchasesRef.current.shift()!;
                const expectedLabel = playRewardLabelForProduct(purchase.productId);
                if (!expectedLabel) continue;
                activeTokensRef.current.add(purchase.purchaseToken);
                try {
                    const confirmed = await confirmRef.current(
                        `Claim “${expectedLabel}” for ${owner}?`,
                        { title: "Play Games Reward", confirmLabel: "Claim reward", cancelLabel: "Later" },
                    );
                    if (!confirmed || sessionRef.current !== session) continue;
                    const result = await claimPlayRewardPurchase(owner, purchase);
                    if (sessionRef.current !== session) return;
                    const updatedCharacter = result.character as Character | undefined;
                    if (!updatedCharacter || !commitRef.current(updatedCharacter, result.saveVersion)) {
                        throw new Error("The reward was delivered, but this screen could not safely refresh your save. Reopen the game to sync it.");
                    }
                    toastRef.current(result.bundle
                        ? result.alreadyOwned
                            ? `Your ${expectedLabel} was already opened.`
                            : `${expectedLabel} opened: ${describePlayRewardBundle(result.bundle)}.`
                        : result.ryo
                        ? result.alreadyOwned
                            ? `This ${result.ryo.toLocaleString()} Ryo reward was already delivered.`
                            : `${result.ryo.toLocaleString()} Ryo added to your wallet.`
                        : result.alreadyOwned
                            ? `${expectedLabel} is already in your title collection.`
                            : `${expectedLabel} added to your title collection.`, { kind: "success" });
                    if (!result.acknowledged) {
                        toastRef.current("Google Play receipt confirmation will retry when the game reconnects.", { kind: "info" });
                    }
                } catch (error) {
                    if (sessionRef.current !== session) return;
                    window.alert(error instanceof Error ? error.message : "The Play reward could not be claimed. Reopen the game to retry.");
                } finally {
                    activeTokensRef.current.delete(purchase.purchaseToken);
                }
            }
        } finally {
            claimBusyRef.current = false;
            if (pendingPurchasesRef.current.length > 0 && sessionRef.current) {
                queueMicrotask(() => { void drainPurchasesRef.current?.(); });
            }
        }
    }

    useLayoutEffect(() => {
        commitRef.current = commitVersionedCharacter;
        confirmRef.current = confirm;
        toastRef.current = toast;
        drainPurchasesRef.current = drainPurchases;
    });

    useEffect(() => onPlayRewardPurchases((purchase) => {
        if (activeTokensRef.current.has(purchase.purchaseToken)) return;
        if (pendingPurchasesRef.current.some((queued) => queued.purchaseToken === purchase.purchaseToken)) return;
        pendingPurchasesRef.current.push(purchase);
        queueMicrotask(() => { void drainPurchasesRef.current?.(); });
    }), []);

    useEffect(() => {
        queueMicrotask(() => { void drainPurchasesRef.current?.(); });
    }, [playerName]);
}
