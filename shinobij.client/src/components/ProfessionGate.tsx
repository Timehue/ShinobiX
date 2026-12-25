import { Suspense, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { usePriorityNativeModal } from "../lib/use-priority-native-modal";
import { ScreenErrorBoundary } from "./ScreenErrorBoundary";
import { ScreenLoadingFallback } from "./ScreenLoadingFallback";
import "./ProfessionGate.css";

/** This required choice can load while the destination underneath it is pending. */
export function ProfessionGate({ children }: { children: ReactNode }) {
    const dialog = useRef<HTMLDialogElement>(null);
    usePriorityNativeModal(dialog);
    return createPortal(
        <dialog ref={dialog} className="profession-gate" aria-label="Choose a profession"
            onCancel={event => event.preventDefault()}>
            <ScreenErrorBoundary>
                <Suspense fallback={<ScreenLoadingFallback screen="professionPicker" />}>
                    {children}
                </Suspense>
            </ScreenErrorBoundary>
        </dialog>,
        document.body,
    );
}
