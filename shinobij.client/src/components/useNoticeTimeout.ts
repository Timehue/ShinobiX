import { useEffect, useEffectEvent, useState } from "react";

// A player can reach Dismiss just as a notice is about to expire. Give them
// the full reading time again after both pointer and keyboard have moved on.
// Background updates can replace onClose without extending the countdown.
export function useNoticeTimeout(text: string, kicker: string, delay: number, onClose: () => void) {
    const dismiss = useEffectEvent(onClose);
    const [focused, setFocused] = useState(false);
    const [hovered, setHovered] = useState(false);

    useEffect(() => {
        if (focused || hovered) return;
        const timer = setTimeout(() => dismiss(), delay);
        return () => clearTimeout(timer);
    }, [text, kicker, delay, focused, hovered]);

    return {
        onFocus: () => setFocused(true),
        onBlur: () => setFocused(false),
        onPointerEnter: () => setHovered(true),
        onPointerLeave: () => setHovered(false),
        onPointerCancel: () => setHovered(false),
    };
}
