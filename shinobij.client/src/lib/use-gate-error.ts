import { useCallback, useId, useState } from "react";

/** Tie each local warning to its input. A server message can describe
 * the whole request without identifying either field as incorrect. */
export function useGateError<Field extends string>() {
    const [error, setError] = useState<{ message: string; field?: Field }>();
    const id = useId();

    // A repeat submission should reveal the warning again. Keep this
    // callback stable on other renders so typing never moves the caret.
    const focusError = useCallback((node: HTMLElement | null) => {
        if (!error || !node) return;
        node.focus({ preventScroll: true });
        node.scrollIntoView({ block: "center", behavior: "instant" });
    }, [error]);

    function invalidField(field: Field) {
        if (error?.field === field) {
            return { ref: focusError, "aria-invalid": true, "aria-describedby": id };
        }
        return undefined;
    }

    return {
        error,
        setError,
        invalidField,
        alertProps: {
            id,
            role: "alert",
            className: "start-hint gate-error",
            ...(!error?.field && { tabIndex: -1, ref: focusError }),
        },
    };
}
